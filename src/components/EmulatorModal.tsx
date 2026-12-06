import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Nostalgist } from 'nostalgist';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  FastForward,
  Gamepad2,
  MapPin,
  Pause,
  Pencil,
  Play,
  Repeat,
  RotateCcw,
  Save,
  Swords,
  Trash2,
  Volume2,
  VolumeX,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  type EmulatorStateSlotRecord,
  deleteEmulatorStateSlotFromDb,
  loadEmulatorSramFromDb,
  loadEmulatorStateSlotFromDb,
  resolvePublicUrl,
  saveEmulatorSramToDb,
  saveEmulatorStateSlotToDb,
  updateEmulatorStateSlotNoteInDb,
} from '../rom/romStorage';

const SRAM_DIR = '/home/web_user/retroarch/userdata/saves/mGBA';
const SRAM_PATH = `${SRAM_DIR}/pokeemerald-rhh-edited.srm`;
const SAVE_SLOTS = [1, 2, 3, 4, 5, 6] as const;
const MIN_IMPORT_SRAM_BYTES = 8 * 1024;
const MAX_IMPORT_SRAM_BYTES = 256 * 1024;
const THUMB_WIDTH = 160;
const THUMB_HEIGHT = 107;
const THUMB_JPEG_QUALITY = 0.72;
const MAX_THUMB_DATA_URL_LEN = 64 * 1024;
const SCREENSHOT_TIMEOUT_MS = 1200;
const PNG_SCREENSHOT_TIMEOUT_MS = 2000;
const AUTO_A_INTERVAL_MS = 140;
const AUTO_A_HOLD_MS = 55;
const SOFT_RESET_HOLD_MS = 220;
const DELETE_CONFIRM_TIMEOUT_MS = 3500;
const MAX_NOTE_LENGTH = 48;

type DebugFlagKey =
  | 'DEBUG_OVERWORLD_MENU'
  | 'DEBUG_BATTLE_MENU'
  | 'DEBUG_POKEMON_SPRITE_VISUALIZER';

const DEBUG_FLAG_ITEMS: ReadonlyArray<{
  key: DebugFlagKey;
  title: string;
  desc: string;
}> = [
  {
    key: 'DEBUG_OVERWORLD_MENU',
    title: '大地图调试台',
    desc: 'R+Start 瞬移 / 刷精灵 / 改旗标 / 穿墙',
  },
  {
    key: 'DEBUG_BATTLE_MENU',
    title: '战斗调试台',
    desc: '对战按 Select 调血量 / 必闪 / 改技能',
  },
  {
    key: 'DEBUG_POKEMON_SPRITE_VISUALIZER',
    title: '精灵贴图调试器',
    desc: '属性页按 Select 预览动作与色违贴图',
  },
];

interface EmscriptenFsLike {
  analyzePath?: (path: string) => { exists?: boolean };
  stat?: (path: string) => unknown;
  readdir?: (path: string) => string[];
  readFile: (path: string) => Uint8Array;
}

interface RetroArchCmdModule {
  _cmd_savefiles?: () => void;
}

interface SlotMeta {
  updatedAt: number;
  mapLabel?: string;
  thumbnailDataUrl?: string;
  note?: string;
  sizeBytes?: number;
}

type EmulatorStatus = 'loading' | 'running' | 'paused' | 'error';

type FlushSramOutcome =
  | { status: 'saved' }
  | { status: 'unchanged' }
  | { status: 'empty' }
  | { status: 'skipped' }
  | { status: 'error'; message: string };

/**
 * Only treat SRAM/Flash buffers >= 4KB containing real data (not all 0x00 and not all 0xFF)
 * as valid battery saves, so a fresh uninitialized Flash never overwrites an existing save.
 */
function isNonEmptySram(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 4096) return false;
  // Exclude optional trailing RTC footer (e.g., 16 bytes after 128KB Flash) when checking for real save data.
  const scanLen =
    bytes.byteLength > 131072 && bytes.byteLength <= 131072 + 64 ? 131072 : bytes.byteLength;
  let hasNonZero = false;
  let hasNonFF = false;
  let hasDataByte = false;
  for (let i = 0; i < scanLen; i++) {
    const b = bytes[i];
    if (b !== 0x00) hasNonZero = true;
    if (b !== 0xff) hasNonFF = true;
    if (b !== 0x00 && b !== 0xff) {
      hasDataByte = true;
      break;
    }
  }
  return hasNonZero && hasNonFF && hasDataByte;
}

/** Fast 32-bit FNV-1a hash for SRAM change detection. */
function hashBytes(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.byteLength; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function formatClockTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function formatFileTimestamp(ts: number): string {
  const d = new Date(ts);
  const yyyy = String(d.getFullYear());
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${yyyy}${mo}${dd}-${hh}${mm}${ss}`;
}

function toSlotMeta(rec: EmulatorStateSlotRecord): SlotMeta {
  return {
    updatedAt: rec.updatedAt,
    mapLabel: rec.mapLabel,
    thumbnailDataUrl: rec.thumbnailDataUrl,
    note: rec.note,
    sizeBytes: rec.bytes.byteLength,
  };
}

function toSafeJpegDataUrl(canvas: HTMLCanvasElement): string | undefined {
  try {
    const url = canvas.toDataURL('image/jpeg', THUMB_JPEG_QUALITY);
    if (url.startsWith('data:image/') && url.length <= MAX_THUMB_DATA_URL_LEN) {
      return url;
    }
  } catch {
    // Ignore tainted canvas or encoding errors
  }
  return undefined;
}

function hasVisibleAlpha(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  try {
    const { data } = ctx.getImageData(0, 0, width, height);
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] !== 0) return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function captureScreenshotBlobWithTimeout(
  emu: Nostalgist,
  timeoutMs: number
): Promise<Blob | null> {
  let timer: number | null = null;
  try {
    const shotPromise = Promise.resolve()
      .then(() => emu.screenshot())
      .then((blob) => (blob && blob.size > 0 ? blob : null))
      .catch(() => null);
    const timeoutPromise = new Promise<null>((resolve) => {
      timer = window.setTimeout(() => resolve(null), timeoutMs);
    });
    return await Promise.race([shotPromise, timeoutPromise]);
  } catch {
    return null;
  } finally {
    if (timer !== null) {
      window.clearTimeout(timer);
    }
  }
}

async function drawBlobToThumbnailDataUrl(blob: Blob): Promise<string | undefined> {
  const offscreen = document.createElement('canvas');
  offscreen.width = THUMB_WIDTH;
  offscreen.height = THUMB_HEIGHT;
  const ctx = offscreen.getContext('2d');
  if (!ctx) return undefined;

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      try {
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, THUMB_WIDTH, THUMB_HEIGHT);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(bitmap, 0, 0, THUMB_WIDTH, THUMB_HEIGHT);
        return toSafeJpegDataUrl(offscreen);
      } finally {
        bitmap.close();
      }
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  return await new Promise<string | undefined>((resolve) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    let settled = false;
    const finish = (result: string | undefined) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      URL.revokeObjectURL(objectUrl);
      resolve(result);
    };
    const timer = window.setTimeout(() => finish(undefined), 1000);
    img.onload = () => {
      try {
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, THUMB_WIDTH, THUMB_HEIGHT);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0, THUMB_WIDTH, THUMB_HEIGHT);
        finish(toSafeJpegDataUrl(offscreen));
      } catch {
        finish(undefined);
      }
    };
    img.onerror = () => finish(undefined);
    img.src = objectUrl;
  });
}

function drawCanvasToThumbnailDataUrl(canvasEl: HTMLCanvasElement | null): string | undefined {
  if (!canvasEl || canvasEl.width === 0 || canvasEl.height === 0) return undefined;
  try {
    const offscreen = document.createElement('canvas');
    offscreen.width = THUMB_WIDTH;
    offscreen.height = THUMB_HEIGHT;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return undefined;
    ctx.clearRect(0, 0, THUMB_WIDTH, THUMB_HEIGHT);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(canvasEl, 0, 0, THUMB_WIDTH, THUMB_HEIGHT);
    if (!hasVisibleAlpha(ctx, THUMB_WIDTH, THUMB_HEIGHT)) {
      return undefined;
    }
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, THUMB_WIDTH, THUMB_HEIGHT);
    return toSafeJpegDataUrl(offscreen);
  } catch {
    return undefined;
  }
}

async function captureCanvasPngBlob(canvasEl: HTMLCanvasElement | null): Promise<Blob | null> {
  if (!canvasEl || canvasEl.width === 0 || canvasEl.height === 0) return null;
  try {
    const offscreen = document.createElement('canvas');
    offscreen.width = canvasEl.width;
    offscreen.height = canvasEl.height;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, offscreen.width, offscreen.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(canvasEl, 0, 0);
    if (!hasVisibleAlpha(ctx, offscreen.width, offscreen.height)) {
      return null;
    }
    return await new Promise<Blob | null>((resolve) => {
      offscreen.toBlob((blob) => resolve(blob && blob.size > 0 ? blob : null), 'image/png');
    });
  } catch {
    return null;
  }
}

/**
 * Best-effort GBA screenshot thumbnail compressor (160x107 pixelated JPEG).
 * Always resolves to `undefined` on error/timeout so save-state persistence is never blocked.
 */
async function captureThumbnailDataUrl(
  emu: Nostalgist,
  canvasEl: HTMLCanvasElement | null,
  skipEmuScreenshot = false
): Promise<string | undefined> {
  try {
    if (!skipEmuScreenshot) {
      const blob = await captureScreenshotBlobWithTimeout(emu, SCREENSHOT_TIMEOUT_MS);
      if (blob) {
        const fromShot = await drawBlobToThumbnailDataUrl(blob);
        if (fromShot) return fromShot;
      }
    }
  } catch {
    // Fall through to canvas fallback
  }
  return drawCanvasToThumbnailDataUrl(canvasEl);
}

function triggerCmdSavefilesSync(emu: Nostalgist): void {
  try {
    const mod = emu.getEmscriptenModule() as unknown as RetroArchCmdModule | undefined;
    mod?._cmd_savefiles?.();
  } catch {
    // Ignore when module is not ready or already tearing down
  }
}

function readSramFromMemfsSync(emu: Nostalgist): Uint8Array | null {
  try {
    const fs = emu.getEmscriptenFS() as EmscriptenFsLike | undefined;
    if (!fs || typeof fs.readFile !== 'function') return null;

    const pathExists = (path: string): boolean => {
      try {
        if (typeof fs.analyzePath === 'function') {
          return Boolean(fs.analyzePath(path)?.exists);
        }
        if (typeof fs.stat === 'function') {
          fs.stat(path);
          return true;
        }
      } catch {
        return false;
      }
      return false;
    };

    let targetPath: string | null = pathExists(SRAM_PATH) ? SRAM_PATH : null;

    // Fallback: scan /home/web_user/retroarch/userdata/saves/mGBA for any .srm file
    if (!targetPath && pathExists(SRAM_DIR) && typeof fs.readdir === 'function') {
      try {
        const entries = fs.readdir(SRAM_DIR);
        const srmName =
          entries.find((name) => name !== '.' && name !== '..' && name.toLowerCase().endsWith('.srm')) ??
          entries.find((name) => name !== '.' && name !== '..' && name.toLowerCase().endsWith('.sav'));
        if (srmName) {
          targetPath = `${SRAM_DIR}/${srmName}`;
        }
      } catch {
        // Ignore directory listing errors
      }
    }

    if (!targetPath) return null;
    const raw = fs.readFile(targetPath);
    if (!raw || raw.byteLength === 0) return null;
    return new Uint8Array(raw);
  } catch {
    return null;
  }
}

/**
 * Non-blocking SRAM capture directly from Emscripten MEMFS without ever calling nostalgist's
 * saveSRAM() (which unlinks the file and polls up to 60s).
 */
async function captureSramBytes(
  emu: Nostalgist,
  options?: { flush?: boolean; waitMs?: number }
): Promise<Uint8Array | null> {
  const shouldFlush = options?.flush ?? true;
  const waitMs = options?.waitMs ?? 40;
  if (shouldFlush) {
    triggerCmdSavefilesSync(emu);
    if (waitMs > 0) {
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, waitMs);
      });
    }
  }
  return readSramFromMemfsSync(emu);
}

interface EmulatorModalProps {
  patchedRomBytes: Uint8Array;
  activeMapLabel: string;
  activeMapGroup?: number;
  activeMapNum?: number;
  debugFlags?: {
    DEBUG_OVERWORLD_MENU?: boolean;
    DEBUG_BATTLE_MENU?: boolean;
    DEBUG_POKEMON_SPRITE_VISUALIZER?: boolean;
  };
  onToggleDebugFlag?: (
    key: 'DEBUG_OVERWORLD_MENU' | 'DEBUG_BATTLE_MENU' | 'DEBUG_POKEMON_SPRITE_VISUALIZER',
    value: boolean
  ) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

export const EmulatorModal: React.FC<EmulatorModalProps> = ({
  patchedRomBytes,
  activeMapLabel,
  activeMapGroup,
  activeMapNum,
  debugFlags,
  onToggleDebugFlag,
  onNotify,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sramFileInputRef = useRef<HTMLInputElement | null>(null);
  const emuRef = useRef<Nostalgist | null>(null);
  const exitedRef = useRef(false);
  const closingRef = useRef(false);
  const mountedRef = useRef(true);
  const importingSramRef = useRef(false);
  const stateBusyRef = useRef(false);
  const sramBusyRef = useRef(false);
  const screenshotBusyRef = useRef(false);
  const saveSlotsRef = useRef<Record<number, Blob>>({});
  const slotMetaRef = useRef<Record<number, SlotMeta>>({});
  const pressedButtonsRef = useRef<Set<string>>(new Set());
  const comboTimersRef = useRef<Set<number>>(new Set());
  const confirmDeleteTimerRef = useRef<number | null>(null);
  const lastSavedSramHashRef = useRef<number | null>(null);
  const flushInFlightRef = useRef<Promise<FlushSramOutcome> | null>(null);
  const statusRef = useRef<EmulatorStatus>('loading');
  const activeMapLabelRef = useRef(activeMapLabel);

  const [status, setStatus] = useState<EmulatorStatus>('loading');
  const [errMsg, setErrMsg] = useState('');
  const [fastForward, setFastForward] = useState(false);
  const [autoA, setAutoA] = useState(false);
  const [muted, setMuted] = useState(false);
  const [shotBusy, setShotBusy] = useState(false);
  const [bootEpoch, setBootEpoch] = useState(0);
  const [slotMeta, setSlotMeta] = useState<Record<number, SlotMeta>>({});
  const [galleryExpanded, setGalleryExpanded] = useState(false);
  const [debugPanelExpanded, setDebugPanelExpanded] = useState(false);
  const [editingNoteSlot, setEditingNoteSlot] = useState<number | null>(null);
  const [editingNoteDraft, setEditingNoteDraft] = useState('');
  const [confirmDeleteSlot, setConfirmDeleteSlot] = useState<number | null>(null);
  const [sramUpdatedAt, setSramUpdatedAt] = useState<number | null>(null);
  const [stateBusy, setStateBusy] = useState(false);
  const [sramBusy, setSramBusy] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  const updateStatus = useCallback((next: EmulatorStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const clearComboTimers = useCallback(() => {
    for (const timerId of comboTimersRef.current) {
      window.clearTimeout(timerId);
    }
    comboTimersRef.current.clear();
  }, []);

  const scheduleTimer = useCallback((fn: () => void, delayMs: number) => {
    const timerId = window.setTimeout(() => {
      comboTimersRef.current.delete(timerId);
      fn();
    }, delayMs);
    comboTimersRef.current.add(timerId);
    return timerId;
  }, []);

  const clearConfirmDeleteTimer = useCallback(() => {
    if (confirmDeleteTimerRef.current !== null) {
      window.clearTimeout(confirmDeleteTimerRef.current);
      confirmDeleteTimerRef.current = null;
    }
  }, []);

  const releaseAllVirtualButtons = useCallback(() => {
    clearComboTimers();
    const emu = emuRef.current;
    const held = Array.from(pressedButtonsRef.current);
    pressedButtonsRef.current.clear();
    if (!emu || exitedRef.current) return;
    const toRelease = new Set<string>(held);
    toRelease.add('a');
    for (const btn of toRelease) {
      try {
        emu.pressUp(btn);
      } catch {
        // Ignore release errors during emulator teardown
      }
    }
  }, [clearComboTimers]);

  useEffect(() => {
    activeMapLabelRef.current = activeMapLabel;
  }, [activeMapLabel]);

  useEffect(() => {
    slotMetaRef.current = slotMeta;
  }, [slotMeta]);

  useEffect(() => {
    mountedRef.current = true;
    closingRef.current = false;
    return () => {
      mountedRef.current = false;
      clearConfirmDeleteTimer();
      releaseAllVirtualButtons();
    };
  }, [clearConfirmDeleteTimer, releaseAllVirtualButtons]);

  const safeExitEmulator = useCallback(() => {
    releaseAllVirtualButtons();
    const emu = emuRef.current;
    if (!emu || exitedRef.current) return;
    exitedRef.current = true;
    emuRef.current = null;
    try {
      emu.exit({ removeCanvas: false });
    } catch {
      // Ignore exit errors if emulator is already torn down
    }
  }, [releaseAllVirtualButtons]);

  const flushSramToDb = useCallback(async (forceFlushCmd: boolean): Promise<FlushSramOutcome> => {
    if (importingSramRef.current) {
      return { status: 'skipped' };
    }
    if (flushInFlightRef.current) {
      if (!forceFlushCmd) {
        return { status: 'skipped' };
      }
      try {
        await flushInFlightRef.current;
      } catch {
        // Proceed with fresh forced capture
      }
      if (importingSramRef.current) {
        return { status: 'skipped' };
      }
    }

    const run = async (): Promise<FlushSramOutcome> => {
      const emu = emuRef.current;
      const curStatus = statusRef.current;
      if (!emu || exitedRef.current || (curStatus !== 'running' && curStatus !== 'paused')) {
        return { status: 'skipped' };
      }

      const bytes = await captureSramBytes(emu, {
        flush: forceFlushCmd,
        waitMs: forceFlushCmd ? 40 : 0,
      });
      if (!bytes || !isNonEmptySram(bytes)) {
        return { status: 'empty' };
      }

      const hash = hashBytes(bytes);
      if (hash === lastSavedSramHashRef.current) {
        return { status: 'unchanged' };
      }

      try {
        await saveEmulatorSramToDb(bytes, activeMapLabelRef.current);
        lastSavedSramHashRef.current = hash;
        if (mountedRef.current) {
          setSramUpdatedAt(Date.now());
        }
        return { status: 'saved' };
      } catch (err: unknown) {
        return {
          status: 'error',
          message: err instanceof Error ? err.message : String(err),
        };
      }
    };

    const promise = run();
    flushInFlightRef.current = promise;
    try {
      return await promise;
    } finally {
      if (flushInFlightRef.current === promise) {
        flushInFlightRef.current = null;
      }
    }
  }, []);

  // Boot emulator with persisted SRAM injected and persisted save-state slots preloaded
  useEffect(() => {
    let cancelled = false;

    async function boot() {
      if (!canvasRef.current) return;
      try {
        updateStatus('loading');
        setErrMsg('');
        setFastForward(false);
        setAutoA(false);
        setMuted(false);
        setConfirmDeleteSlot(null);
        setEditingNoteSlot(null);
        setEditingNoteDraft('');
        exitedRef.current = false;

        const [savedSram, ...loadedSlots] = await Promise.all([
          loadEmulatorSramFromDb(),
          ...SAVE_SLOTS.map((slot) => loadEmulatorStateSlotFromDb(slot)),
        ]);

        if (cancelled || !canvasRef.current) return;

        const nextSlots: Record<number, Blob> = {};
        const nextMeta: Record<number, SlotMeta> = {};
        for (const rec of loadedSlots) {
          if (rec && rec.bytes.byteLength > 0) {
            nextSlots[rec.slot] = new Blob([new Uint8Array(rec.bytes)], {
              type: 'application/octet-stream',
            });
            nextMeta[rec.slot] = toSlotMeta(rec);
          }
        }
        saveSlotsRef.current = nextSlots;
        slotMetaRef.current = nextMeta;
        setSlotMeta(nextMeta);

        let sramFile: File | undefined;
        if (savedSram && isNonEmptySram(savedSram.bytes)) {
          lastSavedSramHashRef.current = hashBytes(savedSram.bytes);
          setSramUpdatedAt(savedSram.updatedAt);
          sramFile = new File([new Uint8Array(savedSram.bytes)], 'pokeemerald-rhh-edited.srm', {
            type: 'application/octet-stream',
          });
        } else {
          lastSavedSramHashRef.current = null;
          setSramUpdatedAt(null);
        }

        const romCopy = new Uint8Array(patchedRomBytes.byteLength);
        romCopy.set(patchedRomBytes);
        const romFile = new File([romCopy], 'pokeemerald-rhh-edited.gba', {
          type: 'application/octet-stream',
        });

        const instance = await Nostalgist.launch({
          element: canvasRef.current,
          core: {
            name: 'mgba',
            js: resolvePublicUrl('cores/mgba_libretro.js'),
            wasm: resolvePublicUrl('cores/mgba_libretro.wasm'),
          },
          rom: romFile,
          ...(sramFile ? { sram: sramFile } : {}),
          respondToGlobalEvents: true,
          style: {
            position: 'absolute',
            top: '0',
            left: '0',
            width: '100%',
            height: '100%',
            display: 'block',
            imageRendering: 'pixelated',
          },
          retroarchConfig: {
            video_smooth: false,
            savestate_thumbnail_enable: false,
            autosave_interval: '3',
            audio_enable: true,
            input_player1_a: 'x',
            input_player1_b: 'z',
            input_player1_l: 'a',
            input_player1_r: 's',
            input_player1_start: 'enter',
            input_player1_select: 'rshift',
            input_player1_up: 'up',
            input_player1_down: 'down',
            input_player1_left: 'left',
            input_player1_right: 'right',
          },
        });

        if (cancelled) {
          try {
            instance.exit({ removeCanvas: false });
          } catch {
            // ignore
          }
          return;
        }
        emuRef.current = instance;
        exitedRef.current = false;
        importingSramRef.current = false;
        updateStatus('running');
      } catch (err: unknown) {
        importingSramRef.current = false;
        if (!cancelled) {
          setAutoA(false);
          updateStatus('error');
          setErrMsg(err instanceof Error ? err.message : String(err));
        }
      }
    }

    void boot();
    return () => {
      cancelled = true;
      safeExitEmulator();
    };
  }, [patchedRomBytes, bootEpoch, safeExitEmulator, updateStatus]);

  // Safeguard 1: Periodic active SRAM sync every 3s while running.
  // Single-threaded mGBA WASM has no pthreads, so RetroArch's autosave_interval thread does not run;
  // calling _cmd_savefiles() explicitly flushes 128KB Flash into MEMFS (<0.5ms), and we only write IndexedDB when the hash changes.
  useEffect(() => {
    if (status !== 'running') return;
    const timer = window.setInterval(() => {
      void flushSramToDb(true);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [status, flushSramToDb]);

  // Safeguard 2: Synchronous emergency SRAM flush on tab hide / page unload / refresh
  useEffect(() => {
    const emergencyFlush = () => {
      if (importingSramRef.current) return;
      const emu = emuRef.current;
      const curStatus = statusRef.current;
      if (!emu || exitedRef.current || (curStatus !== 'running' && curStatus !== 'paused')) return;
      triggerCmdSavefilesSync(emu);
      const bytes = readSramFromMemfsSync(emu);
      if (!bytes || !isNonEmptySram(bytes)) return;
      const hash = hashBytes(bytes);
      if (hash === lastSavedSramHashRef.current) return;
      const mapLabel = activeMapLabelRef.current;
      void saveEmulatorSramToDb(bytes, mapLabel)
        .then(() => {
          lastSavedSramHashRef.current = hash;
          if (mountedRef.current) {
            setSramUpdatedAt(Date.now());
          }
        })
        .catch(() => {
          // Best-effort emergency write during hide/pagehide
        });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        emergencyFlush();
      }
    };

    const handlePageHide = () => {
      emergencyFlush();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, []);

  // Safeguard 3: Safe modal close with mutex lock and SRAM flush before exit
  const handleClose = useCallback(async () => {
    if (closingRef.current) return;
    closingRef.current = true;
    setIsClosing(true);
    setAutoA(false);
    clearConfirmDeleteTimer();
    releaseAllVirtualButtons();
    try {
      const curStatus = statusRef.current;
      if (emuRef.current && !exitedRef.current && (curStatus === 'running' || curStatus === 'paused')) {
        await flushSramToDb(true);
      }
    } catch {
      // Never block closing the modal even if SRAM flush fails
    } finally {
      safeExitEmulator();
      onClose();
    }
  }, [clearConfirmDeleteTimer, flushSramToDb, onClose, releaseAllVirtualButtons, safeExitEmulator]);

  // Turbo Auto-A loop (taps 'a' every 140ms). Always releases 'a' on stop/pause/error/close/unmount.
  useEffect(() => {
    if (!autoA || status !== 'running' || isClosing) {
      const emu = emuRef.current;
      if (emu && !exitedRef.current) {
        try {
          emu.pressUp('a');
        } catch {
          // ignore
        }
      }
      return;
    }

    let releaseTimer: number | null = null;
    const tapA = () => {
      const emu = emuRef.current;
      if (!emu || exitedRef.current || statusRef.current !== 'running' || closingRef.current) {
        return;
      }
      try {
        emu.pressDown('a');
      } catch {
        return;
      }
      if (releaseTimer !== null) {
        window.clearTimeout(releaseTimer);
      }
      releaseTimer = window.setTimeout(() => {
        releaseTimer = null;
        const curEmu = emuRef.current;
        if (!curEmu || exitedRef.current) return;
        try {
          curEmu.pressUp('a');
        } catch {
          // ignore
        }
      }, AUTO_A_HOLD_MS);
    };

    tapA();
    const interval = window.setInterval(tapA, AUTO_A_INTERVAL_MS);
    return () => {
      window.clearInterval(interval);
      if (releaseTimer !== null) {
        window.clearTimeout(releaseTimer);
        releaseTimer = null;
      }
      const emu = emuRef.current;
      if (emu && !exitedRef.current) {
        try {
          emu.pressUp('a');
        } catch {
          // ignore
        }
      }
    };
  }, [autoA, status, isClosing]);

  // Auto-disarm two-click delete confirmation after a short grace window
  useEffect(() => {
    clearConfirmDeleteTimer();
    if (confirmDeleteSlot === null) return;
    confirmDeleteTimerRef.current = window.setTimeout(() => {
      confirmDeleteTimerRef.current = null;
      if (mountedRef.current) {
        setConfirmDeleteSlot(null);
      }
    }, DELETE_CONFIRM_TIMEOUT_MS);
    return clearConfirmDeleteTimer;
  }, [confirmDeleteSlot, clearConfirmDeleteTimer]);

  // Release any held virtual buttons if the window loses focus or tab becomes hidden
  useEffect(() => {
    const handleBlur = () => releaseAllVirtualButtons();
    const handleHide = () => {
      if (document.visibilityState === 'hidden') {
        releaseAllVirtualButtons();
      }
    };
    window.addEventListener('blur', handleBlur);
    document.addEventListener('visibilitychange', handleHide);
    return () => {
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('visibilitychange', handleHide);
    };
  }, [releaseAllVirtualButtons]);

  const bindBtn = (btn: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      const emu = emuRef.current;
      if (!emu || exitedRef.current || statusRef.current !== 'running') return;
      pressedButtonsRef.current.add(btn);
      try {
        emu.pressDown(btn);
      } catch {
        pressedButtonsRef.current.delete(btn);
      }
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.preventDefault();
      pressedButtonsRef.current.delete(btn);
      try {
        emuRef.current?.pressUp(btn);
      } catch {
        // ignore
      }
    },
    onPointerLeave: () => {
      if (!pressedButtonsRef.current.has(btn)) return;
      pressedButtonsRef.current.delete(btn);
      try {
        emuRef.current?.pressUp(btn);
      } catch {
        // ignore
      }
    },
    onPointerCancel: () => {
      pressedButtonsRef.current.delete(btn);
      try {
        emuRef.current?.pressUp(btn);
      } catch {
        // ignore
      }
    },
  });

  const pressSingleButton = (btn: string, holdMs: number): boolean => {
    const emu = emuRef.current;
    if (!emu || exitedRef.current || statusRef.current !== 'running' || closingRef.current) {
      return false;
    }
    pressedButtonsRef.current.add(btn);
    try {
      emu.pressDown(btn);
    } catch {
      pressedButtonsRef.current.delete(btn);
      return false;
    }
    scheduleTimer(() => {
      pressedButtonsRef.current.delete(btn);
      if (emuRef.current === emu && !exitedRef.current) {
        try {
          emu.pressUp(btn);
        } catch {
          // ignore
        }
      }
    }, holdMs);
    return true;
  };

  const triggerQuickstart = () => {
    if (!pressSingleButton('select', 140)) return;
    onNotify('已发送 Select 键（在标题画面可直接跳过博士进入未白镇！）');
  };

  const triggerBattleDebug = () => {
    if (!pressSingleButton('select', 140)) return;
    onNotify('⚔️ 已发送 Select 键（战斗中呼出 RHH 战斗调试台；属性页可开精灵贴图调试器）');
  };

  const triggerRhhDebugWarp = () => {
    const emu = emuRef.current;
    if (!emu || exitedRef.current || statusRef.current !== 'running' || closingRef.current) return;
    pressedButtonsRef.current.add('r');
    try {
      emu.pressDown('r');
    } catch {
      pressedButtonsRef.current.delete('r');
      return;
    }
    scheduleTimer(() => {
      if (emuRef.current !== emu || exitedRef.current || statusRef.current !== 'running') {
        pressedButtonsRef.current.delete('r');
        return;
      }
      pressedButtonsRef.current.add('start');
      try {
        emu.pressDown('start');
      } catch {
        pressedButtonsRef.current.delete('start');
      }
      scheduleTimer(() => {
        pressedButtonsRef.current.delete('start');
        pressedButtonsRef.current.delete('r');
        if (emuRef.current === emu && !exitedRef.current) {
          try {
            emu.pressUp('start');
            emu.pressUp('r');
          } catch {
            // ignore
          }
        }
      }, 120);
    }, 60);

    if (activeMapGroup !== undefined && activeMapNum !== undefined) {
      onNotify(
        `已呼出 RHH 调试菜单！Utility → Warp to Map 输入 组 ${activeMapGroup} · 号 ${activeMapNum}（${activeMapLabel}）`
      );
    } else {
      onNotify('已呼出 RHH 调试菜单！选择 Utility -> Warp to Map 即可瞬移至任意地图测试修改效果');
    }
  };

  const triggerSoftReset = () => {
    const emu = emuRef.current;
    if (!emu || exitedRef.current || statusRef.current !== 'running' || closingRef.current) return;
    const wasAutoA = autoA;
    if (wasAutoA) {
      setAutoA(false);
    }
    const combo = ['a', 'b', 'start', 'select'] as const;
    const executeCombo = () => {
      if (emuRef.current !== emu || exitedRef.current || statusRef.current !== 'running' || closingRef.current) {
        return;
      }
      for (const btn of combo) {
        pressedButtonsRef.current.add(btn);
        try {
          emu.pressDown(btn);
        } catch {
          pressedButtonsRef.current.delete(btn);
        }
      }
      scheduleTimer(() => {
        for (const btn of combo) {
          pressedButtonsRef.current.delete(btn);
          if (emuRef.current === emu && !exitedRef.current) {
            try {
              emu.pressUp(btn);
            } catch {
              // ignore
            }
          }
        }
      }, SOFT_RESET_HOLD_MS);
    };
    if (wasAutoA) {
      // Wait briefly so the autoA effect cleanup pressUp('a') finishes before holding the 4-button combo
      scheduleTimer(executeCombo, 40);
    } else {
      executeCombo();
    }
    onNotify('🔄 已触发 GBA 软重启（A+B+Start+Select）');
  };

  const handleToggleMute = () => {
    const emu = emuRef.current;
    if (!emu || exitedRef.current || statusRef.current !== 'running' || closingRef.current) return;
    emu.sendCommand('MUTE');
    setMuted((prev) => !prev);
  };

  const handleCapturePngScreenshot = async () => {
    const emu = emuRef.current;
    if (
      !emu ||
      exitedRef.current ||
      statusRef.current !== 'running' ||
      screenshotBusyRef.current ||
      closingRef.current
    ) {
      return;
    }
    screenshotBusyRef.current = true;
    setShotBusy(true);
    try {
      let pngBlob = await captureScreenshotBlobWithTimeout(emu, PNG_SCREENSHOT_TIMEOUT_MS);
      if (!pngBlob) {
        pngBlob = await captureCanvasPngBlob(canvasRef.current);
      }
      if (!pngBlob) {
        onNotify('⚠️ 截屏失败或超时，请稍后重试');
        return;
      }
      const fileName = `rhh-emerald-${formatFileTimestamp(Date.now())}.png`;
      const url = URL.createObjectURL(pngBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      onNotify(`📷 已下载实机截屏 ${fileName}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onNotify(`❌ 截屏失败：${msg}`);
    } finally {
      screenshotBusyRef.current = false;
      if (mountedRef.current) {
        setShotBusy(false);
      }
    }
  };

  // Safeguard 4: Persistent instant save-state slots (#1 ~ #6 with thumbnail & note)
  const handleSaveStateSlot = async (slot: number) => {
    const emu = emuRef.current;
    if (!emu || statusRef.current !== 'running' || stateBusyRef.current || closingRef.current) return;
    stateBusyRef.current = true;
    setStateBusy(true);
    try {
      const { state } = await emu.saveState();
      const bytes = new Uint8Array(await state.arrayBuffer());

      // Best-effort thumbnail capture — never blocks or fails state persistence
      let thumbnailDataUrl: string | undefined;
      const acquiredShotLock = !screenshotBusyRef.current;
      if (acquiredShotLock) {
        screenshotBusyRef.current = true;
      }
      try {
        thumbnailDataUrl = await captureThumbnailDataUrl(
          emu,
          canvasRef.current,
          !acquiredShotLock
        );
      } catch {
        thumbnailDataUrl = undefined;
      } finally {
        if (acquiredShotLock) {
          screenshotBusyRef.current = false;
        }
      }

      const existingNote = slotMetaRef.current[slot]?.note;
      const savedAt = Date.now();
      await saveEmulatorStateSlotToDb(slot, bytes, activeMapLabel, thumbnailDataUrl, existingNote);
      const blob = new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' });
      saveSlotsRef.current[slot] = blob;
      const nextEntry: SlotMeta = {
        updatedAt: savedAt,
        mapLabel: activeMapLabel,
        thumbnailDataUrl,
        note: existingNote,
        sizeBytes: bytes.byteLength,
      };
      slotMetaRef.current = { ...slotMetaRef.current, [slot]: nextEntry };
      if (mountedRef.current) {
        setSlotMeta((prev) => ({ ...prev, [slot]: nextEntry }));
        setConfirmDeleteSlot((prev) => (prev === slot ? null : prev));
      }
      onNotify(`✅ 已永久保存即时状态 #${slot}（关闭页面也不会丢失）`);
      void flushSramToDb(true);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onNotify(`❌ 保存即时状态 #${slot} 失败：${msg}`);
    } finally {
      stateBusyRef.current = false;
      if (mountedRef.current) {
        setStateBusy(false);
      }
    }
  };

  const handleLoadStateSlot = async (slot: number) => {
    const emu = emuRef.current;
    if (!emu || statusRef.current !== 'running' || stateBusyRef.current || closingRef.current) return;
    stateBusyRef.current = true;
    setStateBusy(true);
    try {
      let blob = saveSlotsRef.current[slot];
      if (!blob) {
        const rec = await loadEmulatorStateSlotFromDb(slot);
        if (rec && rec.bytes.byteLength > 0) {
          blob = new Blob([new Uint8Array(rec.bytes)], { type: 'application/octet-stream' });
          saveSlotsRef.current[slot] = blob;
          const entry = toSlotMeta(rec);
          slotMetaRef.current = { ...slotMetaRef.current, [slot]: entry };
          if (mountedRef.current) {
            setSlotMeta((prev) => ({ ...prev, [slot]: entry }));
          }
        }
      }
      if (!blob) {
        onNotify(`⚠️ 即时槽位 #${slot} 暂无存档`);
        return;
      }
      await emu.loadState(blob);
      const label = slotMetaRef.current[slot]?.note;
      onNotify(label ? `✅ 已读取即时状态 #${slot}（${label}）` : `✅ 已读取即时状态 #${slot}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onNotify(
        `⚠️ 读取即时状态 #${slot} 失败（${msg}）。若刚改过 ROM，建议改用游戏内「继续游戏」电池存档！`
      );
    } finally {
      stateBusyRef.current = false;
      if (mountedRef.current) {
        setStateBusy(false);
      }
    }
  };

  const handleStartEditNote = (slot: number) => {
    if (stateBusyRef.current || closingRef.current) return;
    const meta = slotMetaRef.current[slot];
    if (!meta) return;
    setConfirmDeleteSlot(null);
    setEditingNoteSlot(slot);
    setEditingNoteDraft(meta.note ?? '');
  };

  const handleCancelEditNote = () => {
    setEditingNoteSlot(null);
    setEditingNoteDraft('');
  };

  const handleSaveSlotNote = async (slot: number) => {
    if (stateBusyRef.current || closingRef.current) return;
    stateBusyRef.current = true;
    setStateBusy(true);
    try {
      const cleanNote = editingNoteDraft.trim().slice(0, MAX_NOTE_LENGTH);
      const updated = await updateEmulatorStateSlotNoteInDb(slot, cleanNote);
      if (!updated) {
        onNotify(`⚠️ 槽位 #${slot} 不存在或已被删除`);
      } else {
        const prevEntry = slotMetaRef.current[slot];
        if (prevEntry) {
          const nextEntry: SlotMeta = {
            ...prevEntry,
            note: cleanNote || undefined,
          };
          slotMetaRef.current = { ...slotMetaRef.current, [slot]: nextEntry };
          if (mountedRef.current) {
            setSlotMeta((prev) => (prev[slot] ? { ...prev, [slot]: nextEntry } : prev));
          }
        }
        onNotify(cleanNote ? `✅ 已保存槽位 #${slot} 备注：${cleanNote}` : `✅ 已清空槽位 #${slot} 备注`);
      }
      if (mountedRef.current) {
        setEditingNoteSlot(null);
        setEditingNoteDraft('');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onNotify(`❌ 保存槽位 #${slot} 备注失败：${msg}`);
    } finally {
      stateBusyRef.current = false;
      if (mountedRef.current) {
        setStateBusy(false);
      }
    }
  };

  const handleDeleteStateSlot = async (slot: number) => {
    if (stateBusyRef.current || closingRef.current) return;
    if (!slotMetaRef.current[slot]) return;
    if (confirmDeleteSlot !== slot) {
      setConfirmDeleteSlot(slot);
      onNotify(`⚠️ 再次点击「确认?」将永久删除槽位 #${slot}`);
      return;
    }
    stateBusyRef.current = true;
    setStateBusy(true);
    clearConfirmDeleteTimer();
    try {
      await deleteEmulatorStateSlotFromDb(slot);
      delete saveSlotsRef.current[slot];
      const nextMetaMap = { ...slotMetaRef.current };
      delete nextMetaMap[slot];
      slotMetaRef.current = nextMetaMap;
      if (mountedRef.current) {
        setSlotMeta(nextMetaMap);
        setConfirmDeleteSlot(null);
        if (editingNoteSlot === slot) {
          setEditingNoteSlot(null);
          setEditingNoteDraft('');
        }
      }
      onNotify(`🗑️ 已删除即时存档槽位 #${slot}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onNotify(`❌ 删除即时存档槽位 #${slot} 失败：${msg}`);
    } finally {
      stateBusyRef.current = false;
      if (mountedRef.current) {
        setStateBusy(false);
      }
    }
  };

  const handleManualSramSave = async () => {
    if (sramBusyRef.current || closingRef.current) return;
    sramBusyRef.current = true;
    setSramBusy(true);
    try {
      const res = await flushSramToDb(true);
      if (res.status === 'saved') {
        onNotify('✅ 电池存档已立即永久写入本地数据库！');
      } else if (res.status === 'unchanged') {
        onNotify('✅ 当前电池存档已是最新，已安全永久保存');
      } else if (res.status === 'empty') {
        onNotify('⚠️ 尚未检测到游戏内电池存档，请先在游戏内按 Start → 保存（SAVE）');
      } else if (res.status === 'error') {
        onNotify(`❌ 保存电池存档失败：${res.message}`);
      }
    } finally {
      sramBusyRef.current = false;
      if (mountedRef.current) {
        setSramBusy(false);
      }
    }
  };

  const handleExportSram = async () => {
    if (sramBusyRef.current || closingRef.current) return;
    sramBusyRef.current = true;
    setSramBusy(true);
    try {
      let exportBytes: Uint8Array | null = null;
      const emu = emuRef.current;
      const curStatus = statusRef.current;
      if (emu && !exitedRef.current && (curStatus === 'running' || curStatus === 'paused')) {
        const memBytes = await captureSramBytes(emu, {
          flush: true,
          waitMs: 40,
        });
        if (memBytes && isNonEmptySram(memBytes)) {
          exportBytes = memBytes;
          const hash = hashBytes(memBytes);
          if (hash !== lastSavedSramHashRef.current) {
            try {
              await saveEmulatorSramToDb(memBytes, activeMapLabel);
              lastSavedSramHashRef.current = hash;
              if (mountedRef.current) {
                setSramUpdatedAt(Date.now());
              }
            } catch {
              // Still allow downloading even if DB write fails
            }
          }
        }
      }

      if (!exportBytes) {
        const dbRec = await loadEmulatorSramFromDb();
        if (dbRec && isNonEmptySram(dbRec.bytes)) {
          exportBytes = dbRec.bytes;
        }
      }

      if (!exportBytes) {
        onNotify('⚠️ 还没有可导出的电池存档，请先在游戏内按 Start → 保存（SAVE）');
        return;
      }

      const copy = new Uint8Array(exportBytes.byteLength);
      copy.set(exportBytes);
      const url = URL.createObjectURL(new Blob([copy], { type: 'application/octet-stream' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'pokeemerald-rhh-save.sav';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      onNotify(`📤 已导出电池存档 pokeemerald-rhh-save.sav（${Math.round(copy.byteLength / 1024)} KB）`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onNotify(`❌ 导出电池存档失败：${msg}`);
    } finally {
      sramBusyRef.current = false;
      if (mountedRef.current) {
        setSramBusy(false);
      }
    }
  };

  const handleImportSramFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || sramBusyRef.current || closingRef.current) return;

    sramBusyRef.current = true;
    setSramBusy(true);
    importingSramRef.current = true;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.byteLength < MIN_IMPORT_SRAM_BYTES || bytes.byteLength > MAX_IMPORT_SRAM_BYTES) {
        importingSramRef.current = false;
        onNotify(
          `❌ 存档大小不合法（${bytes.byteLength} 字节），仅支持 8KB ~ 256KB 的 .sav / .srm 文件`
        );
        return;
      }
      if (!isNonEmptySram(bytes)) {
        importingSramRef.current = false;
        onNotify('❌ 该存档文件内容为空白（全 0x00 或全 0xFF），已取消导入以保护现有存档');
        return;
      }

      // Wait for any in-flight autosave so imported SRAM is guaranteed to be the final DB state
      if (flushInFlightRef.current) {
        try {
          await flushInFlightRef.current;
        } catch {
          // ignore
        }
      }

      await saveEmulatorSramToDb(bytes, activeMapLabel);
      lastSavedSramHashRef.current = hashBytes(bytes);
      if (mountedRef.current) {
        setSramUpdatedAt(Date.now());
      }
      onNotify(
        `📥 已导入电池存档 ${file.name}（${Math.round(bytes.byteLength / 1024)} KB），正在重启模拟器加载...`
      );
      safeExitEmulator();
      if (mountedRef.current) {
        setBootEpoch((prev) => prev + 1);
      }
    } catch (err: unknown) {
      importingSramRef.current = false;
      const msg = err instanceof Error ? err.message : String(err);
      onNotify(`❌ 导入电池存档失败：${msg}`);
    } finally {
      sramBusyRef.current = false;
      if (mountedRef.current) {
        setSramBusy(false);
      }
    }
  };

  const hasMapCoords = activeMapGroup !== undefined && activeMapNum !== undefined;
  const usedSlotCount = SAVE_SLOTS.reduce((acc, slot) => acc + (slotMeta[slot] ? 1 : 0), 0);
  const enabledDebugCount = DEBUG_FLAG_ITEMS.reduce(
    (acc, item) => acc + (debugFlags?.[item.key] ? 1 : 0),
    0
  );

  return (
    <div className="modal-overlay" onClick={() => void handleClose()}>
      <div
        className="modal-window"
        style={{ width: 'min(540px, 100%)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-head" style={{ height: 42, padding: '0 12px', flexShrink: 0 }}>
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              color: 'var(--text-primary)',
              minWidth: 0,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            <Gamepad2 size={16} color="var(--accent-jade-bright)" style={{ flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
              mGBA 真机实测 · 已注入最新地图修改
            </span>
          </span>
          <button
            className="btn btn-sm btn-icon"
            disabled={isClosing}
            onClick={() => void handleClose()}
            title="安全存盘并关闭"
          >
            <X size={15} />
          </button>
        </div>

        {/* Pinned GBA Screen Bezel (kept outside scrollable .panel-body with flexShrink: 0 so mobile flexbox can never collapse height to 0) */}
        <div
          style={{
            flexShrink: 0,
            padding: '8px 10px 6px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-panel)',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 'min(100%, calc(42vh * 1.5))',
              margin: '0 auto',
              aspectRatio: '3 / 2',
              background: '#000',
              borderRadius: 6,
              border: '1px solid var(--border-strong)',
              overflow: 'hidden',
              position: 'relative',
            }}
          >
            <canvas
              key={bootEpoch}
              ref={canvasRef}
              width={240}
              height={160}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                height: '100%',
                display: 'block',
                imageRendering: 'pixelated',
              }}
            />
            {status === 'loading' && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'rgba(6,10,9,0.88)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 12,
                  textAlign: 'center',
                  color: 'var(--accent-jade-bright)',
                  fontWeight: 600,
                }}
              >
                正在启动 mGBA WebAssembly 并注入修改后的 32MB RHH ROM...
              </div>
            )}
            {status === 'error' && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  padding: 16,
                  overflowY: 'auto',
                  background: 'rgba(6,10,9,0.92)',
                  color: 'var(--accent-danger)',
                  fontSize: 12,
                }}
              >
                {errMsg}
              </div>
            )}
          </div>
        </div>

        <div className="panel-body" style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 9 }}>
          {/* Tactile Mobile & Mouse GBA Gamepad (2-row layout fits 320px+ portrait phones, directly under screen) */}
          <div
            style={{
              flexShrink: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              padding: '10px 12px',
              background: 'var(--bg-elevated)',
              borderRadius: 8,
              border: '1px solid var(--border-default)',
              userSelect: 'none',
              touchAction: 'none',
            }}
          >
            {/* Top Shoulder & System Row */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <button className="btn btn-sm mono" style={{ width: 62 }} {...bindBtn('l')}>
                L
              </button>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn-sm mono" {...bindBtn('select')}>
                  SELECT
                </button>
                <button className="btn btn-sm mono" {...bindBtn('start')}>
                  START
                </button>
              </div>
              <button className="btn btn-sm mono" style={{ width: 62 }} {...bindBtn('r')}>
                R
              </button>
            </div>

            {/* Bottom D-Pad & A/B Row */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 36px)',
                  gridTemplateRows: 'repeat(3, 34px)',
                  gap: 3,
                }}
              >
                <div />
                <button className="btn" style={{ padding: 0 }} {...bindBtn('up')}>
                  ▲
                </button>
                <div />
                <button className="btn" style={{ padding: 0 }} {...bindBtn('left')}>
                  ◀
                </button>
                <div />
                <button className="btn" style={{ padding: 0 }} {...bindBtn('right')}>
                  ▶
                </button>
                <div />
                <button className="btn" style={{ padding: 0 }} {...bindBtn('down')}>
                  ▼
                </button>
                <div />
              </div>

              <div
                className="desktop-only"
                style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'center', lineHeight: 1.5 }}
              >
                测试地图: <b style={{ color: 'var(--text-primary)' }}>{activeMapLabel}</b>
                <br />
                键盘: 方向键 · X=A · Z=B
              </div>

              <div style={{ display: 'flex', gap: 12, alignItems: 'center', paddingRight: 4 }}>
                <button
                  className="btn mono"
                  style={{ width: 46, height: 46, borderRadius: '50%', marginTop: 18, fontWeight: 700 }}
                  {...bindBtn('b')}
                >
                  B
                </button>
                <button
                  className="btn btn-primary mono"
                  style={{ width: 46, height: 46, borderRadius: '50%', marginBottom: 10, fontWeight: 700 }}
                  {...bindBtn('a')}
                >
                  A
                </button>
              </div>
            </div>
          </div>

          {/* Test Cheat Bar & Debug Quick Tools */}
          <div
            style={{
              flexShrink: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
              padding: '8px 10px',
              background: 'var(--bg-elevated)',
              borderRadius: 8,
              border: '1px solid var(--border-default)',
              minWidth: 0,
            }}
          >
            {hasMapCoords && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 6,
                  padding: '6px 8px',
                  borderRadius: 6,
                  background: 'hsla(199, 86%, 58%, 0.1)',
                  border: '1px solid hsla(199, 86%, 58%, 0.28)',
                  color: 'var(--text-primary)',
                  fontSize: 11.5,
                  lineHeight: 1.4,
                  wordBreak: 'break-word',
                }}
              >
                <MapPin
                  size={13}
                  color="var(--accent-sky)"
                  style={{ flexShrink: 0, marginTop: 2 }}
                />
                <div style={{ minWidth: 0 }}>
                  <span>
                    当前编辑图：
                    <span
                      className="mono"
                      style={{ color: 'var(--accent-sky)', fontWeight: 700 }}
                    >
                      组 {activeMapGroup} · 号 {activeMapNum}
                    </span>
                    （{activeMapLabel}） — 按「R+Start 瞬移调试台」→ Warp to Map 输入即可空降！
                  </span>
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>
                    路径提示：Utility → Warp to Map → 依次输入 Group {activeMapGroup} / Num{' '}
                    {activeMapNum}
                  </div>
                </div>
              </div>
            )}

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 5,
                minWidth: 0,
              }}
            >
              <button
                className="btn btn-sm"
                disabled={(status !== 'running' && status !== 'paused') || isClosing}
                onClick={() => {
                  const emu = emuRef.current;
                  if (!emu) return;
                  if (status === 'running') {
                    setAutoA(false);
                    releaseAllVirtualButtons();
                    triggerCmdSavefilesSync(emu);
                    emu.pause();
                    updateStatus('paused');
                    void flushSramToDb(false);
                  } else {
                    emu.resume();
                    updateStatus('running');
                  }
                }}
                title={status === 'paused' ? '继续运行模拟器' : '暂停模拟器并同步电池存档'}
              >
                {status === 'paused' ? <Play size={12} /> : <Pause size={12} />}
                {status === 'paused' ? '继续' : '暂停'}
              </button>

              <button
                className={`btn btn-sm ${fastForward ? 'active' : ''}`}
                disabled={status !== 'running' || isClosing}
                onClick={() => {
                  emuRef.current?.sendCommand('FAST_FORWARD');
                  setFastForward((prev) => !prev);
                }}
                title="切换 mGBA 快进加速"
              >
                <FastForward size={12} /> ⚡ 加速
              </button>

              <button
                className={`btn btn-sm ${autoA ? 'active' : ''}`}
                disabled={status !== 'running' || isClosing}
                onClick={() => setAutoA((prev) => !prev)}
                title="每 140ms 自动连发 A 键，适合跳过长剧情与开场对话（暂停/关闭自动停止）"
              >
                <Repeat size={12} /> 连发 A{autoA ? '·开' : ''}
              </button>

              <button
                className="btn btn-sm"
                disabled={status !== 'running' || isClosing}
                style={
                  muted
                    ? {
                        background: 'var(--accent-amber-soft)',
                        borderColor: 'hsla(38, 92%, 56%, 0.4)',
                        color: 'var(--accent-amber)',
                      }
                    : undefined
                }
                onClick={handleToggleMute}
                title={muted ? '当前已静音，点击恢复声音' : '当前有声，点击切换静音'}
              >
                {muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                {muted ? '静音' : '有声'}
              </button>

              <button
                className="btn btn-sm"
                disabled={status !== 'running' || shotBusy || isClosing}
                onClick={() => void handleCapturePngScreenshot()}
                title="截取当前 240×160 GBA 实机画面并下载 PNG 文件"
              >
                <Camera size={12} /> {shotBusy ? '截屏中...' : '截屏 PNG'}
              </button>

              <button
                className="btn btn-sm"
                disabled={status !== 'running' || isClosing}
                onClick={triggerSoftReset}
                title="模拟 GBA 同时按住 A+B+Start+Select 220ms 软重启（不丢存档与内存）"
              >
                <RotateCcw size={12} /> 软重启
              </button>

              <button
                className="btn btn-sm btn-primary"
                disabled={status !== 'running' || isClosing}
                onClick={triggerQuickstart}
                title="在标题画面按 Select 立即跳过开场进入大地图"
              >
                <Zap size={12} /> 标题快进开档
              </button>

              <button
                className="btn btn-sm btn-amber"
                disabled={status !== 'running' || isClosing}
                onClick={triggerRhhDebugWarp}
                title="发送 R+Start 呼出 RHH 大地图调试台（瞬移/刷精灵/穿墙）"
              >
                R+Start 瞬移调试台
              </button>

              <button
                className="btn btn-sm"
                disabled={status !== 'running' || isClosing}
                style={{
                  borderColor: 'hsla(199, 86%, 58%, 0.35)',
                  color: 'var(--accent-sky)',
                }}
                onClick={triggerBattleDebug}
                title="在战斗中一键发送 Select 打开 RHH 战斗调试菜单"
              >
                <Swords size={12} /> Select 战斗调试
              </button>
            </div>

            {onToggleDebugFlag && (
              <div
                style={{
                  borderTop: '1px solid var(--border-subtle)',
                  paddingTop: 6,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <button
                  type="button"
                  onClick={() => setDebugPanelExpanded((prev) => !prev)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    width: '100%',
                    padding: '2px 2px',
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    fontSize: 11.5,
                    fontFamily: 'var(--font-sans)',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 600 }}>
                    <Wrench size={12} color="var(--accent-amber)" />
                    RHH 调试菜单编译开关
                    <span
                      className="badge"
                      style={
                        enabledDebugCount > 0
                          ? {
                              color: 'var(--accent-amber)',
                              borderColor: 'hsla(38, 92%, 56%, 0.38)',
                            }
                          : undefined
                      }
                    >
                      已开 {enabledDebugCount}/{DEBUG_FLAG_ITEMS.length}
                    </span>
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 11 }}>
                    {debugPanelExpanded ? '收起' : '展开'}
                    {debugPanelExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </span>
                </button>

                {debugPanelExpanded && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5,
                      padding: '6px 8px',
                      borderRadius: 6,
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        flexWrap: 'wrap',
                        fontSize: 10.5,
                        color: 'var(--text-muted)',
                      }}
                    >
                      <span>下次点击「源码合体」推送云编译时生效；正式发布改版前可一键关闭！</span>
                      {enabledDebugCount > 0 && (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          style={{ height: 22, padding: '0 6px', fontSize: 10.5 }}
                          onClick={() => {
                            for (const item of DEBUG_FLAG_ITEMS) {
                              if (debugFlags?.[item.key]) {
                                onToggleDebugFlag(item.key, false);
                              }
                            }
                            onNotify('🛠️ 已关闭全部 3 项 RHH 调试菜单编译开关（下次源码合体生效）');
                          }}
                        >
                          一键全关
                        </button>
                      )}
                    </div>

                    {DEBUG_FLAG_ITEMS.map((item) => {
                      const checked = Boolean(debugFlags?.[item.key]);
                      return (
                        <label
                          key={item.key}
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: 8,
                            padding: '5px 6px',
                            borderRadius: 5,
                            background: checked ? 'var(--bg-active)' : 'var(--bg-input)',
                            border: `1px solid ${checked ? 'hsla(156, 68%, 41%, 0.45)' : 'var(--border-subtle)'}`,
                            cursor: 'pointer',
                            fontSize: 11.5,
                            lineHeight: 1.35,
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => onToggleDebugFlag(item.key, e.target.checked)}
                            style={{
                              marginTop: 2,
                              accentColor: 'var(--accent-jade-bright)',
                              cursor: 'pointer',
                              flexShrink: 0,
                            }}
                          />
                          <span style={{ minWidth: 0 }}>
                            <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                              {item.title}
                            </span>{' '}
                            <span
                              className="mono"
                              style={{ fontSize: 10, color: 'var(--text-muted)' }}
                            >
                              {item.key}
                            </span>
                            <span
                              style={{
                                display: 'block',
                                fontSize: 10.5,
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {item.desc}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 6-Slot Persistent Save State Gallery (IndexedDB, compatible with legacy #1~#3) */}
          <div style={{ flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
                flexWrap: 'wrap',
                padding: '6px 9px',
                background: 'var(--bg-elevated)',
                borderRadius: 7,
                border: '1px solid var(--border-default)',
                minWidth: 0,
              }}
            >
              <button
                type="button"
                onClick={() => setGalleryExpanded((prev) => !prev)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: 0,
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-primary)',
                  fontFamily: 'var(--font-sans)',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  minWidth: 0,
                }}
                title={galleryExpanded ? '收起 6 槽即时存档画廊' : '展开 6 槽即时存档画廊'}
              >
                <Save size={13} color="var(--accent-jade-bright)" style={{ flexShrink: 0 }} />
                <span>永久即时存档</span>
                <span
                  className="badge"
                  style={
                    usedSlotCount > 0
                      ? {
                          color: 'var(--accent-jade-bright)',
                          borderColor: 'hsla(156, 68%, 41%, 0.4)',
                        }
                      : undefined
                  }
                >
                  {usedSlotCount}/{SAVE_SLOTS.length}
                </span>
                <span
                  aria-hidden="true"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}
                >
                  {SAVE_SLOTS.map((slot) => (
                    <span
                      key={slot}
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: slotMeta[slot]
                          ? 'var(--accent-jade-bright)'
                          : 'var(--border-strong)',
                      }}
                    />
                  ))}
                </span>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 2,
                    fontSize: 11,
                    fontWeight: 500,
                    color: 'var(--text-secondary)',
                  }}
                >
                  {galleryExpanded ? '收起' : '展开画廊'}
                  {galleryExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </span>
              </button>

              <button
                className="btn btn-sm"
                onClick={() => {
                  const copy = new Uint8Array(patchedRomBytes.byteLength);
                  copy.set(patchedRomBytes);
                  const url = URL.createObjectURL(new Blob([copy], { type: 'application/octet-stream' }));
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'pokeemerald-rhh-custom.gba';
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1500);
                }}
              >
                <Download size={12} /> 下载当前测试 .gba
              </button>
            </div>

            {galleryExpanded && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))',
                  gap: 8,
                  minWidth: 0,
                }}
              >
                {SAVE_SLOTS.map((slot) => {
                  const meta = slotMeta[slot];
                  const isEditingNote = editingNoteSlot === slot;
                  const isConfirmDelete = confirmDeleteSlot === slot;
                  const sizeKb = meta?.sizeBytes ? Math.round(meta.sizeBytes / 1024) : null;
                  const slotTooltip = meta
                    ? `槽位 #${slot} · ${formatClockTime(meta.updatedAt)}${meta.mapLabel ? ` · ${meta.mapLabel}` : ''}${sizeKb !== null ? ` · ${sizeKb} KB` : ''}${meta.note ? ` · 备注：${meta.note}` : ''}`
                    : `槽位 #${slot} · 空槽位`;

                  return (
                    <div
                      key={slot}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        background: 'var(--bg-elevated)',
                        borderRadius: 7,
                        border: `1px solid ${meta ? 'hsla(156, 68%, 41%, 0.36)' : 'var(--border-default)'}`,
                        overflow: 'hidden',
                        minWidth: 0,
                      }}
                    >
                      {/* Pixel-art 3:2 GBA thumbnail */}
                      <div
                        title={slotTooltip}
                        style={{
                          position: 'relative',
                          flexShrink: 0,
                          width: '100%',
                          aspectRatio: '3 / 2',
                          background: meta ? '#050807' : 'var(--bg-input)',
                          borderBottom: '1px solid var(--border-subtle)',
                          overflow: 'hidden',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {meta?.thumbnailDataUrl ? (
                          <img
                            src={meta.thumbnailDataUrl}
                            alt={`即时存档槽位 #${slot} 画面缩略图`}
                            style={{
                              width: '100%',
                              height: '100%',
                              objectFit: 'cover',
                              display: 'block',
                              imageRendering: 'pixelated',
                            }}
                          />
                        ) : meta ? (
                          <div
                            style={{
                              padding: '0 8px',
                              textAlign: 'center',
                              fontSize: 10,
                              lineHeight: 1.35,
                              color: 'var(--text-muted)',
                            }}
                          >
                            旧存档 · 再次保存即生成缩略图
                          </div>
                        ) : (
                          <div
                            style={{
                              fontSize: 10.5,
                              color: 'var(--text-muted)',
                              opacity: 0.72,
                            }}
                          >
                            空槽位
                          </div>
                        )}

                        <span
                          className="mono"
                          style={{
                            position: 'absolute',
                            top: 4,
                            left: 4,
                            padding: '1px 5px',
                            borderRadius: 4,
                            fontSize: 10,
                            fontWeight: 700,
                            background: 'rgba(6, 10, 9, 0.82)',
                            border: `1px solid ${meta ? 'hsla(156, 74%, 52%, 0.48)' : 'var(--border-default)'}`,
                            color: meta ? 'var(--accent-jade-bright)' : 'var(--text-muted)',
                            lineHeight: 1.35,
                          }}
                        >
                          #{slot}
                        </span>

                        {meta && (
                          <span
                            className="mono"
                            style={{
                              position: 'absolute',
                              top: 4,
                              right: 4,
                              padding: '1px 4px',
                              borderRadius: 4,
                              fontSize: 9.5,
                              background: 'rgba(6, 10, 9, 0.82)',
                              border: '1px solid var(--border-subtle)',
                              color: 'var(--text-secondary)',
                              lineHeight: 1.35,
                            }}
                          >
                            {formatClockTime(meta.updatedAt)}
                          </span>
                        )}
                      </div>

                      {/* Map label, inline editable note, and compact actions */}
                      <div
                        style={{
                          padding: 6,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                          flex: 1,
                          minWidth: 0,
                        }}
                      >
                        <div
                          title={meta ? (meta.mapLabel ?? '未记录地图') : '点击下方「存」写入当前画面与状态'}
                          style={{
                            fontSize: 10.5,
                            color: meta ? 'var(--text-secondary)' : 'var(--text-muted)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            lineHeight: 1.3,
                          }}
                        >
                          {meta ? (meta.mapLabel || '未记录地图') : '暂无存档 · 点「存」记录'}
                        </div>

                        {isEditingNote ? (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 3,
                              minWidth: 0,
                            }}
                          >
                            <input
                              type="text"
                              className="input"
                              value={editingNoteDraft}
                              maxLength={MAX_NOTE_LENGTH}
                              placeholder="如：打烈空坐前"
                              autoFocus
                              disabled={stateBusy || isClosing}
                              onChange={(e) => setEditingNoteDraft(e.target.value)}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleSaveSlotNote(slot);
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  handleCancelEditNote();
                                }
                              }}
                              onKeyUp={(e) => e.stopPropagation()}
                              style={{
                                height: 22,
                                padding: '0 5px',
                                fontSize: 10.5,
                                flex: 1,
                                minWidth: 0,
                              }}
                            />
                            <button
                              type="button"
                              className="btn btn-primary"
                              disabled={stateBusy || isClosing}
                              onClick={() => void handleSaveSlotNote(slot)}
                              title="保存备注 (Enter)"
                              style={{ width: 22, height: 22, padding: 0, flexShrink: 0 }}
                            >
                              <Check size={11} />
                            </button>
                            <button
                              type="button"
                              className="btn"
                              disabled={stateBusy || isClosing}
                              onClick={handleCancelEditNote}
                              title="取消 (Esc)"
                              style={{ width: 22, height: 22, padding: 0, flexShrink: 0 }}
                            >
                              <X size={11} />
                            </button>
                          </div>
                        ) : meta ? (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 3,
                              minHeight: 22,
                              minWidth: 0,
                            }}
                          >
                            <button
                              type="button"
                              disabled={stateBusy || isClosing}
                              onClick={() => handleStartEditNote(slot)}
                              title={meta.note ? `备注：${meta.note}（点击编辑）` : '点击添加备注'}
                              style={{
                                flex: 1,
                                minWidth: 0,
                                padding: 0,
                                background: 'transparent',
                                border: 'none',
                                textAlign: 'left',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                fontSize: 11,
                                fontFamily: 'var(--font-sans)',
                                fontWeight: meta.note ? 600 : 400,
                                color: meta.note ? 'var(--text-primary)' : 'var(--text-muted)',
                                cursor: stateBusy || isClosing ? 'not-allowed' : 'pointer',
                              }}
                            >
                              {meta.note || '添加备注...'}
                            </button>
                            <button
                              type="button"
                              className="btn"
                              disabled={stateBusy || isClosing}
                              onClick={() => handleStartEditNote(slot)}
                              title={`编辑槽位 #${slot} 备注`}
                              style={{
                                width: 20,
                                height: 20,
                                padding: 0,
                                borderColor: 'transparent',
                                background: 'transparent',
                                color: 'var(--text-secondary)',
                                flexShrink: 0,
                              }}
                            >
                              <Pencil size={10} />
                            </button>
                          </div>
                        ) : (
                          <div
                            style={{
                              fontSize: 10,
                              color: 'var(--text-muted)',
                              opacity: 0.65,
                              minHeight: 22,
                              display: 'flex',
                              alignItems: 'center',
                            }}
                          >
                            支持画面缩略图与备注
                          </div>
                        )}

                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '1fr 1fr auto',
                            gap: 4,
                            marginTop: 'auto',
                          }}
                        >
                          <button
                            type="button"
                            className="btn"
                            disabled={status !== 'running' || stateBusy || isClosing}
                            onClick={() => void handleSaveStateSlot(slot)}
                            title={
                              meta
                                ? `覆盖保存即时状态到永久槽位 #${slot}（保留备注）`
                                : `保存即时状态到永久槽位 #${slot}`
                            }
                            style={{ height: 24, padding: '0 4px', fontSize: 11 }}
                          >
                            存
                          </button>
                          <button
                            type="button"
                            className="btn"
                            disabled={status !== 'running' || !meta || stateBusy || isClosing}
                            onClick={() => void handleLoadStateSlot(slot)}
                            title={
                              meta
                                ? `读取槽位 #${slot}（${formatClockTime(meta.updatedAt)}）`
                                : `槽位 #${slot} 暂无存档`
                            }
                            style={
                              meta
                                ? {
                                    height: 24,
                                    padding: '0 4px',
                                    fontSize: 11,
                                    background: 'var(--bg-active)',
                                    borderColor: 'var(--accent-jade)',
                                    color: 'var(--accent-jade-bright)',
                                    fontWeight: 600,
                                  }
                                : { height: 24, padding: '0 4px', fontSize: 11 }
                            }
                          >
                            读
                          </button>
                          <button
                            type="button"
                            className={`btn ${isConfirmDelete ? 'btn-danger' : ''}`}
                            disabled={!meta || stateBusy || isClosing}
                            onClick={() => void handleDeleteStateSlot(slot)}
                            title={
                              isConfirmDelete
                                ? `再次点击确认永久删除槽位 #${slot}`
                                : `删除槽位 #${slot} 存档`
                            }
                            style={{ height: 24, padding: '0 5px', fontSize: 10.5, gap: 2 }}
                          >
                            {isConfirmDelete ? (
                              '确认?'
                            ) : (
                              <>
                                <Trash2 size={10} /> 删
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Battery Save (SRAM) Status & Actions Bar */}
          <div
            style={{
              flexShrink: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              padding: '7px 9px',
              background: 'var(--bg-elevated)',
              borderRadius: 7,
              border: '1px solid var(--border-default)',
              minWidth: 0,
            }}
          >
            <div
              style={{
                fontSize: 11.5,
                lineHeight: 1.35,
                color: sramUpdatedAt !== null ? 'var(--accent-jade-bright)' : 'var(--text-secondary)',
                wordBreak: 'break-word',
              }}
            >
              {sramUpdatedAt !== null
                ? `💾 电池存档已永久保存 (${formatClockTime(sramUpdatedAt)})`
                : '💡 游戏内 Start→保存 会自动永久存档（关闭页面不丢）'}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
              <button
                className="btn btn-sm"
                disabled={(status !== 'running' && status !== 'paused') || sramBusy || isClosing}
                onClick={() => void handleManualSramSave()}
                title="立即将当前游戏内电池存档（.srm）持久化写入浏览器数据库"
              >
                💾 立即存盘
              </button>
              <button
                className="btn btn-sm"
                disabled={sramBusy || isClosing}
                onClick={() => void handleExportSram()}
                title="导出兼容 mGBA / VisualBoyAdvance 的 .sav 电池存档文件"
              >
                📤 导出 .sav
              </button>
              <button
                className="btn btn-sm"
                disabled={status === 'loading' || sramBusy || isClosing}
                onClick={() => sramFileInputRef.current?.click()}
                title="导入外部 .sav 或 .srm 电池存档（8KB~256KB）并重启模拟器加载"
              >
                📥 导入 .sav
              </button>
              <input
                ref={sramFileInputRef}
                type="file"
                accept=".sav,.srm,application/octet-stream"
                style={{ display: 'none' }}
                onChange={(e) => void handleImportSramFile(e)}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
