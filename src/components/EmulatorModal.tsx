import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Nostalgist } from 'nostalgist';
import { Download, FastForward, Gamepad2, Pause, Play, Save, X, Zap } from 'lucide-react';
import {
  loadEmulatorSramFromDb,
  loadEmulatorStateSlotFromDb,
  resolvePublicUrl,
  saveEmulatorSramToDb,
  saveEmulatorStateSlotToDb,
} from '../rom/romStorage';

const SRAM_DIR = '/home/web_user/retroarch/userdata/saves/mGBA';
const SRAM_PATH = `${SRAM_DIR}/pokeemerald-rhh-edited.srm`;
const SAVE_SLOTS = [1, 2, 3] as const;
const MIN_IMPORT_SRAM_BYTES = 8 * 1024;
const MAX_IMPORT_SRAM_BYTES = 256 * 1024;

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
  onNotify: (msg: string) => void;
  onClose: () => void;
}

export const EmulatorModal: React.FC<EmulatorModalProps> = ({
  patchedRomBytes,
  activeMapLabel,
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
  const saveSlotsRef = useRef<Record<number, Blob>>({});
  const lastSavedSramHashRef = useRef<number | null>(null);
  const flushInFlightRef = useRef<Promise<FlushSramOutcome> | null>(null);
  const statusRef = useRef<EmulatorStatus>('loading');
  const activeMapLabelRef = useRef(activeMapLabel);

  const [status, setStatus] = useState<EmulatorStatus>('loading');
  const [errMsg, setErrMsg] = useState('');
  const [fastForward, setFastForward] = useState(false);
  const [bootEpoch, setBootEpoch] = useState(0);
  const [slotMeta, setSlotMeta] = useState<Record<number, SlotMeta>>({});
  const [sramUpdatedAt, setSramUpdatedAt] = useState<number | null>(null);
  const [stateBusy, setStateBusy] = useState(false);
  const [sramBusy, setSramBusy] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  const updateStatus = useCallback((next: EmulatorStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  useEffect(() => {
    activeMapLabelRef.current = activeMapLabel;
  }, [activeMapLabel]);

  useEffect(() => {
    mountedRef.current = true;
    closingRef.current = false;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const safeExitEmulator = useCallback(() => {
    const emu = emuRef.current;
    if (!emu || exitedRef.current) return;
    exitedRef.current = true;
    emuRef.current = null;
    try {
      emu.exit({ removeCanvas: false });
    } catch {
      // Ignore exit errors if emulator is already torn down
    }
  }, []);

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
            nextMeta[rec.slot] = {
              updatedAt: rec.updatedAt,
              mapLabel: rec.mapLabel,
            };
          }
        }
        saveSlotsRef.current = nextSlots;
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
  }, [flushSramToDb, onClose, safeExitEmulator]);

  const bindBtn = (btn: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      emuRef.current?.pressDown(btn);
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.preventDefault();
      emuRef.current?.pressUp(btn);
    },
    onPointerLeave: () => emuRef.current?.pressUp(btn),
    onPointerCancel: () => emuRef.current?.pressUp(btn),
  });

  const triggerQuickstart = async () => {
    if (!emuRef.current) return;
    await emuRef.current.press({ button: 'select', time: 140 });
    onNotify('已发送 Select 键（在标题画面可直接跳过博士进入未白镇！）');
  };

  const triggerRhhDebugWarp = () => {
    const emu = emuRef.current;
    if (!emu) return;
    emu.pressDown('r');
    setTimeout(() => {
      emu.pressDown('start');
      setTimeout(() => {
        emu.pressUp('start');
        emu.pressUp('r');
      }, 120);
    }, 60);
    onNotify('已呼出 RHH 调试菜单！选择 Utility -> Warp to Map 即可瞬移至任意地图测试修改效果');
  };

  // Safeguard 4: Persistent instant save-state slots (#1 / #2 / #3)
  const handleSaveStateSlot = async (slot: number) => {
    const emu = emuRef.current;
    if (!emu || statusRef.current !== 'running' || stateBusyRef.current || closingRef.current) return;
    stateBusyRef.current = true;
    setStateBusy(true);
    try {
      const { state } = await emu.saveState();
      const bytes = new Uint8Array(await state.arrayBuffer());
      await saveEmulatorStateSlotToDb(slot, bytes, activeMapLabel);
      const blob = new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' });
      saveSlotsRef.current[slot] = blob;
      if (mountedRef.current) {
        setSlotMeta((prev) => ({
          ...prev,
          [slot]: { updatedAt: Date.now(), mapLabel: activeMapLabel },
        }));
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
          if (mountedRef.current) {
            setSlotMeta((prev) => ({
              ...prev,
              [slot]: { updatedAt: rec.updatedAt, mapLabel: rec.mapLabel },
            }));
          }
        }
      }
      if (!blob) {
        onNotify(`⚠️ 即时槽位 #${slot} 暂无存档`);
        return;
      }
      await emu.loadState(blob);
      onNotify(`✅ 已读取即时状态 #${slot}`);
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

  return (
    <div className="modal-overlay" onClick={() => void handleClose()}>
      <div
        className="modal-window"
        style={{ width: 'min(520px, 100%)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-head" style={{ height: 42, padding: '0 12px' }}>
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

        <div className="panel-body" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* GBA Screen */}
          <div
            style={{
              width: '100%',
              aspectRatio: '3 / 2',
              background: '#000',
              borderRadius: 6,
              border: '1px solid var(--border-strong)',
              overflow: 'hidden',
              position: 'relative',
            }}
          >
            <canvas key={bootEpoch} ref={canvasRef} width={240} height={160} />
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
              <div style={{ padding: 16, color: 'var(--accent-danger)', fontSize: 12 }}>{errMsg}</div>
            )}
          </div>

          {/* Quick Helpers */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 6,
              minWidth: 0,
            }}
          >
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
              <button
                className="btn btn-sm"
                disabled={(status !== 'running' && status !== 'paused') || isClosing}
                onClick={() => {
                  const emu = emuRef.current;
                  if (!emu) return;
                  if (status === 'running') {
                    triggerCmdSavefilesSync(emu);
                    emu.pause();
                    updateStatus('paused');
                    void flushSramToDb(false);
                  } else {
                    emu.resume();
                    updateStatus('running');
                  }
                }}
              >
                {status === 'paused' ? <Play size={12} /> : <Pause size={12} />}
                {status === 'paused' ? '继续' : '暂停'}
              </button>
              <button
                className={`btn btn-sm ${fastForward ? 'active' : ''}`}
                disabled={status !== 'running' || isClosing}
                onClick={() => {
                  emuRef.current?.sendCommand('FAST_FORWARD');
                  setFastForward(!fastForward);
                }}
              >
                <FastForward size={12} /> 加速
              </button>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
              <button
                className="btn btn-sm btn-primary"
                disabled={status !== 'running' || isClosing}
                onClick={() => void triggerQuickstart()}
                title="在标题画面按 Select 立即跳过开场进入大地图"
              >
                <Zap size={12} /> 标题快进开档
              </button>
              <button
                className="btn btn-sm btn-amber"
                disabled={status !== 'running' || isClosing}
                onClick={triggerRhhDebugWarp}
              >
                R+Start 瞬移调试台
              </button>
            </div>
          </div>

          {/* Tactile Mobile & Mouse GBA Gamepad (2-row layout fits 320px+ portrait phones) */}
          <div
            style={{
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

          {/* Save State Bar (#1 / #2 / #3 persisted in IndexedDB) */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
              flexWrap: 'wrap',
              minWidth: 0,
            }}
          >
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center', minWidth: 0 }}>
              {SAVE_SLOTS.map((slot) => {
                const meta = slotMeta[slot];
                return (
                  <span key={slot} style={{ display: 'inline-flex', gap: 3 }}>
                    <button
                      className="btn btn-sm"
                      disabled={status !== 'running' || stateBusy || isClosing}
                      onClick={() => void handleSaveStateSlot(slot)}
                      title={`保存即时状态到永久槽位 #${slot}`}
                    >
                      <Save size={11} /> 存#{slot}
                    </button>
                    <button
                      className="btn btn-sm"
                      disabled={status !== 'running' || !meta || stateBusy || isClosing}
                      style={
                        meta
                          ? { borderColor: 'var(--accent-jade)', color: 'var(--accent-jade-bright)' }
                          : undefined
                      }
                      onClick={() => void handleLoadStateSlot(slot)}
                      title={
                        meta
                          ? `读取槽位 #${slot}（保存于 ${formatClockTime(meta.updatedAt)}${meta.mapLabel ? ` · ${meta.mapLabel}` : ''}）`
                          : `槽位 #${slot} 暂无存档`
                      }
                    >
                      读#{slot}
                    </button>
                  </span>
                );
              })}
            </div>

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

          {/* Battery Save (SRAM) Status & Actions Bar */}
          <div
            style={{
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
