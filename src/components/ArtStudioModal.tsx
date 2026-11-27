import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Palette,
  Pause,
  Play,
  Search,
  Sparkles,
  Upload,
  User,
  X,
} from 'lucide-react';
import { getObjGfxCnLabel } from '../rom/i18nCn';
import type { RhhRomEngine } from '../rom/rhhRomEngine';
import {
  decodeImageFileToRgba,
  exportIndexedSheetToPngBlob,
  extractStripFrame,
  fitRgbaToCanvas,
  importNpcSheetRgba,
  importPokemonPartyIconRgba,
  quantizeRgbaToIndexed16,
  renderIndexedToRgba,
  shiftPaletteHue,
  snapGbaRgb,
  writeStripFrame,
  type NpcImportMode,
} from '../rom/spriteCodec';
import type {
  NpcSpriteSheetData,
  PokemonSpriteSetData,
  RgbColor,
  RhhManifest,
  SpeciesEntry,
} from '../rom/types';
import { PixelSpriteCanvas } from './PixelSpriteCanvas';

export interface ArtStudioModalProps {
  engine: RhhRomEngine;
  manifest: RhhManifest;
  speciesList: SpeciesEntry[];
  initialTab: 'npc' | 'pokemon';
  initialNpcGfxId?: number;
  initialSpeciesId?: number;
  onSpritesUpdated: () => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

type Direction4 = 'down' | 'up' | 'left' | 'right';
type PkmnSubTab = 'front' | 'back' | 'icon' | 'overworld' | 'palette';

const NPC_FRAME_LABELS = [
  '0:下站',
  '1:上站',
  '2:左站',
  '3:下步L',
  '4:下步R',
  '5:上步L',
  '6:上步R',
  '7:左步L',
  '8:左步R',
];

const OW_FRAME_LABELS = ['0:下站', '1:下走', '2:上站', '3:上走', '4:左站', '5:左走'];

const QUICK_SPECIES_IDS = [25, 906, 384, 282, 6, 150, 448, 1007]; // Pikachu, Sprigatito, Rayquaza, Gardevoir, Charizard, Mewtwo, Lucario, Koraidon

const ICON_PALETTE_NAMES = [
  '0号色板 (红/粉/暖色)',
  '1号色板 (青/蓝/冷色)',
  '2号色板 (黄/橙/金棕)',
  '3号色板 (褐/灰/岩土)',
  '4号色板 (翠绿/草系)',
  '5号色板 (紫/暗影/粉)',
];

function drawRgbaToCanvas(
  canvas: HTMLCanvasElement | null,
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  scale: number
) {
  if (!canvas) return;
  const tmp = document.createElement('canvas');
  tmp.width = w;
  tmp.height = h;
  const tCtx = tmp.getContext('2d');
  if (!tCtx) return;
  tCtx.putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), 0, 0);

  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(tmp, 0, 0, canvas.width, canvas.height);
}

function rgbToHex(c: RgbColor): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(c[0])}${h(c[1])}${h(c[2])}`;
}

function hexToRgb(hex: string): RgbColor {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0, 0, 0];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function extractVerticalSlice(
  pixels: Uint8Array,
  w: number,
  sliceH: number,
  sliceIdx: number
): Uint8Array {
  const start = sliceIdx * w * sliceH;
  return new Uint8Array(pixels.subarray(start, start + w * sliceH));
}

function writeVerticalSlice(
  pixels: Uint8Array,
  w: number,
  sliceH: number,
  sliceIdx: number,
  slicePixels: Uint8Array
): Uint8Array {
  const next = new Uint8Array(pixels);
  next.set(slicePixels.subarray(0, w * sliceH), sliceIdx * w * sliceH);
  return next;
}

const FrameThumbCanvas: React.FC<{
  pixels: Uint8Array;
  width: number;
  height: number;
  palette: RgbColor[];
  scale?: number;
}> = ({ pixels, width, height, palette, scale = 2 }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const rgba = renderIndexedToRgba(pixels, width, height, palette);
    drawRgbaToCanvas(ref.current, rgba, width, height, scale);
  }, [pixels, width, height, palette, scale]);
  return <canvas ref={ref} className="pixelated" style={{ display: 'block' }} />;
};

export const ArtStudioModal: React.FC<ArtStudioModalProps> = ({
  engine,
  manifest,
  speciesList,
  initialTab,
  initialNpcGfxId,
  initialSpeciesId,
  onSpritesUpdated,
  onNotify,
  onClose,
}) => {
  const [tab, setTab] = useState<'npc' | 'pokemon'>(initialTab);

  // ==================== TAB 1: NPC 4-DIRECTION WORKSHOP ====================
  const npcCatalog = useMemo(() => {
    const customItems: { id: number; name: string; label: string; isCustom: boolean }[] = [];
    const customIdSet = new Set<number>();
    for (let slot = 1; slot <= 16; slot++) {
      const id = engine.getCustomNpcSlotId(slot);
      customIdSet.add(id);
      const name = `OBJ_EVENT_GFX_STUDIO_CUSTOM_${slot}`;
      customItems.push({
        id,
        name,
        label: getObjGfxCnLabel(id, name),
        isCustom: true,
      });
    }
    const vanillaItems = manifest.constants.objectGfx
      .filter((g) => !customIdSet.has(g.id) && !g.name.includes('STUDIO_CUSTOM_'))
      .map((g) => ({
        id: g.id,
        name: g.name,
        label: getObjGfxCnLabel(g.id, g.name),
        isCustom: false,
      }));
    return [...customItems, ...vanillaItems];
  }, [engine, manifest]);

  const resolveInitialNpcId = () => {
    if (initialNpcGfxId !== undefined && !(initialNpcGfxId & 0x4000)) {
      return initialNpcGfxId;
    }
    return engine.getCustomNpcSlotId(1);
  };

  const [selectedNpcId, setSelectedNpcId] = useState<number>(resolveInitialNpcId);
  const [npcSearch, setNpcSearch] = useState<string>('');
  const [npcSheet, setNpcSheet] = useState<NpcSpriteSheetData>(() =>
    engine.readNpcSpriteSheet(resolveInitialNpcId())
  );
  const [npcFrameIdx, setNpcFrameIdx] = useState<number>(0);
  const [npcCopiedFrame, setNpcCopiedFrame] = useState<Uint8Array | null>(null);
  const [npcDirty, setNpcDirty] = useState<boolean>(false);
  const [npcDir, setNpcDir] = useState<Direction4>('down');
  const [npcPlaying, setNpcPlaying] = useState<boolean>(true);
  const [npcAnimTick, setNpcAnimTick] = useState<number>(0);
  const [npcImportMode, setNpcImportMode] = useState<NpcImportMode>('rpgmaker_3x4');
  const [npcKeyTopLeft, setNpcKeyTopLeft] = useState<boolean>(true);
  const [npcLockVanillaPal, setNpcLockVanillaPal] = useState<boolean>(() => npcSheet.isSharedPalette);
  const npcAnimCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const npcFileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredNpcList = useMemo(() => {
    const q = npcSearch.trim().toLowerCase();
    if (!q) return npcCatalog;
    const qNoHash = q.replace(/^#/, '');
    return npcCatalog.filter(
      (x) =>
        x.label.toLowerCase().includes(q) ||
        x.name.toLowerCase().includes(q) ||
        String(x.id) === qNoHash ||
        String(x.id).includes(qNoHash)
    );
  }, [npcCatalog, npcSearch]);

  const loadNpcIntoEditor = (gid: number) => {
    const item = npcCatalog.find((x) => x.id === gid);
    const loaded = engine.readNpcSpriteSheet(gid, item?.name);
    setSelectedNpcId(gid);
    setNpcSheet(loaded);
    setNpcFrameIdx(0);
    setNpcDirty(false);
    setNpcLockVanillaPal(loaded.isSharedPalette);
  };

  // Animation ticker for both NPC walk preview and Pokémon icon/follower preview
  useEffect(() => {
    if (!npcPlaying) return;
    const timer = window.setInterval(() => {
      setNpcAnimTick((t) => (t + 1) % 4);
    }, 220);
    return () => window.clearInterval(timer);
  }, [npcPlaying]);

  // Draw NPC animated 4-direction preview
  useEffect(() => {
    if (tab !== 'npc') return;
    const fc = npcSheet.frameCount;
    let fIdx = 0;
    let flipX = false;
    if (fc >= 9) {
      const cycle = [0, 1, 0, 2]; // idle -> left step -> idle -> right step
      const step = npcPlaying ? cycle[npcAnimTick] : 0;
      if (npcDir === 'down') {
        fIdx = step === 0 ? 0 : step === 1 ? 3 : 4;
      } else if (npcDir === 'up') {
        fIdx = step === 0 ? 1 : step === 1 ? 5 : 6;
      } else if (npcDir === 'left') {
        fIdx = step === 0 ? 2 : step === 1 ? 7 : 8;
      } else {
        fIdx = step === 0 ? 2 : step === 1 ? 7 : 8;
        flipX = true;
      }
    } else if (fc >= 3) {
      fIdx = npcDir === 'up' ? 1 : npcDir === 'left' || npcDir === 'right' ? 2 : 0;
      flipX = npcDir === 'right';
    }
    const framePix = extractStripFrame(
      npcSheet.pixels,
      npcSheet.width,
      npcSheet.frameWidth,
      npcSheet.frameHeight,
      Math.min(fIdx, fc - 1),
      flipX
    );
    const rgba = renderIndexedToRgba(framePix, npcSheet.frameWidth, npcSheet.frameHeight, npcSheet.palette);
    drawRgbaToCanvas(npcAnimCanvasRef.current, rgba, npcSheet.frameWidth, npcSheet.frameHeight, 4);
  }, [tab, npcSheet, npcDir, npcPlaying, npcAnimTick]);

  const activeNpcFramePixels = useMemo(
    () =>
      extractStripFrame(
        npcSheet.pixels,
        npcSheet.width,
        npcSheet.frameWidth,
        npcSheet.frameHeight,
        Math.min(npcFrameIdx, Math.max(0, npcSheet.frameCount - 1)),
        false
      ),
    [npcSheet, npcFrameIdx]
  );

  const handleNpcPngUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { rgba, width, height } = await decodeImageFileToRgba(file);
      const shouldLockPal = npcSheet.isSharedPalette && npcLockVanillaPal && !npcSheet.writePalette;
      const imported = importNpcSheetRgba(rgba, width, height, npcImportMode, {
        useTopLeftAsTransparent: npcKeyTopLeft,
        lockedPalette: shouldLockPal ? npcSheet.palette : undefined,
        frameW: npcSheet.frameWidth,
        frameH: npcSheet.frameHeight,
      });

      setNpcSheet((prev) => ({
        ...prev,
        frameCount: 9,
        width: imported.width,
        height: imported.height,
        pixels: imported.pixels,
        palette: shouldLockPal ? prev.palette : imported.palette,
        writePalette: prev.customSlotNumber !== undefined ? true : !shouldLockPal,
      }));
      setNpcFrameIdx(0);
      setNpcDirty(true);
      onNotify(`已成功导入「${file.name}」(${width}×${height}) 并转换为 GBA 9 帧四向行走图！请点下方绿色保存按钮生效~`);
    } catch (err: any) {
      onNotify(`导入 PNG 失败：${err?.message || String(err)}`);
    }
  };

  const handleSaveNpcSheet = () => {
    engine.applyNpcSpriteSheet(npcSheet);
    setNpcDirty(false);
    onSpritesUpdated();
    const isCustom = npcSheet.customSlotNumber !== undefined;
    onNotify(
      isCustom
        ? `✅ 已保存「原创自定义角色 #${npcSheet.customSlotNumber}」四向图！地图画布已实时刷新，点「源码合体」即可永久写入 ROM！`
        : `✅ 已保存「${npcSheet.graphicsName}」四向图并热更新到 ROM！点「实机运行」即可看到效果！`
    );
  };

  const handleExportNpcPng = async () => {
    try {
      const blob = await exportIndexedSheetToPngBlob(
        npcSheet.pixels,
        npcSheet.width,
        npcSheet.height,
        npcSheet.palette
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${npcSheet.graphicsName.toLowerCase()}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      onNotify(`已导出 ${npcSheet.graphicsName.toLowerCase()}.png (${npcSheet.width}×${npcSheet.height})！`);
    } catch (err: any) {
      onNotify(`导出失败：${err?.message || String(err)}`);
    }
  };

  // ==================== TAB 2: POKEMON SPRITE WORKSHOP ====================
  const monIconPalettes = useMemo(() => engine.readMonIconPalettes(), [engine]);

  const speciesById = useMemo(() => {
    const m = new Map<number, SpeciesEntry>();
    for (const s of speciesList) m.set(s.id, s);
    return m;
  }, [speciesList]);

  const initialSpId =
    initialSpeciesId && initialSpeciesId > 0 ? initialSpeciesId : 25; // Default Pikachu

  const [selectedSpeciesId, setSelectedSpeciesId] = useState<number>(initialSpId);
  const [speciesSearch, setSpeciesSearch] = useState<string>('');
  const [pkmnSubTab, setPkmnSubTab] = useState<PkmnSubTab>('front');
  const [pkmnSet, setPkmnSet] = useState<PokemonSpriteSetData | null>(() => {
    const sp = speciesList.find((s) => s.id === initialSpId);
    return engine.readPokemonSpriteSet(initialSpId, sp?.macro || `SPECIES_${initialSpId}`);
  });
  const [pkmnPreviewShiny, setPkmnPreviewShiny] = useState<boolean>(false);
  const [frontFrameIdx, setFrontFrameIdx] = useState<number>(0);
  const [iconFrameIdx, setIconFrameIdx] = useState<number>(0);
  const [owFrameIdx, setOwFrameIdx] = useState<number>(0);
  const [owDir, setOwDir] = useState<Direction4>('down');
  const [pkmnKeyTopLeft, setPkmnKeyTopLeft] = useState<boolean>(true);
  const [pkmnExtractPalette, setPkmnExtractPalette] = useState<boolean>(true);
  const [shinyHueShift, setShinyHueShift] = useState<number>(45);
  const [pkmnUnsaved, setPkmnUnsaved] = useState<boolean>(false);

  const pkmnFileInputRef = useRef<HTMLInputElement | null>(null);
  const pkmnFrontNormalRef = useRef<HTMLCanvasElement | null>(null);
  const pkmnFrontShinyRef = useRef<HTMLCanvasElement | null>(null);
  const pkmnBackNormalRef = useRef<HTMLCanvasElement | null>(null);
  const pkmnBackShinyRef = useRef<HTMLCanvasElement | null>(null);
  const pkmnIconBounceRef = useRef<HTMLCanvasElement | null>(null);
  const pkmnOwAnimRef = useRef<HTMLCanvasElement | null>(null);

  const filteredSpecies = useMemo(() => {
    const q = speciesSearch.trim().toLowerCase();
    if (!q) return speciesList.slice(0, 60);
    const qNoHash = q.replace(/^#/, '');
    const exactId = /^\d+$/.test(qNoHash) ? parseInt(qNoHash, 10) : -1;
    const matches = speciesList.filter(
      (s) =>
        s.cn.toLowerCase().includes(q) ||
        s.en.toLowerCase().includes(q) ||
        s.macro.toLowerCase().includes(q) ||
        String(s.id) === qNoHash ||
        (exactId >= 0 && String(s.id).includes(qNoHash))
    );
    if (exactId >= 0) {
      matches.sort((a, b) => (a.id === exactId ? -1 : b.id === exactId ? 1 : a.id - b.id));
    }
    return matches.slice(0, 60);
  }, [speciesList, speciesSearch]);

  const loadSpeciesIntoEditor = (spId: number) => {
    const sp = speciesById.get(spId);
    const loaded = engine.readPokemonSpriteSet(spId, sp?.macro || `SPECIES_${spId}`);
    setSelectedSpeciesId(spId);
    setPkmnSet(loaded);
    setFrontFrameIdx(0);
    setIconFrameIdx(0);
    setOwFrameIdx(0);
    setPkmnUnsaved(false);
  };

  // Draw live Pokémon previews (normal/shiny battle + bouncing icon + walking follower)
  useEffect(() => {
    if (tab !== 'pokemon' || !pkmnSet) return;
    const f0 = extractVerticalSlice(pkmnSet.front.pixels, 64, 64, 0);
    drawRgbaToCanvas(
      pkmnFrontNormalRef.current,
      renderIndexedToRgba(f0, 64, 64, pkmnSet.normalPal),
      64,
      64,
      2
    );
    drawRgbaToCanvas(
      pkmnFrontShinyRef.current,
      renderIndexedToRgba(f0, 64, 64, pkmnSet.shinyPal),
      64,
      64,
      2
    );
    drawRgbaToCanvas(
      pkmnBackNormalRef.current,
      renderIndexedToRgba(pkmnSet.back.pixels, 64, 64, pkmnSet.normalPal),
      64,
      64,
      2
    );
    drawRgbaToCanvas(
      pkmnBackShinyRef.current,
      renderIndexedToRgba(pkmnSet.back.pixels, 64, 64, pkmnSet.shinyPal),
      64,
      64,
      2
    );

    const iconF = npcAnimTick % 2;
    const iconSlice = extractVerticalSlice(pkmnSet.icon.pixels, 32, 32, iconF);
    const iconPal = monIconPalettes[pkmnSet.icon.palIndex] || monIconPalettes[0];
    drawRgbaToCanvas(
      pkmnIconBounceRef.current,
      renderIndexedToRgba(iconSlice, 32, 32, iconPal),
      32,
      32,
      2
    );

    if (pkmnSet.overworld) {
      const ow = pkmnSet.overworld;
      const step = npcPlaying ? npcAnimTick % 2 : 0;
      let fIdx = 0;
      let flipX = false;
      if (ow.frameCount >= 6) {
        if (owDir === 'down') fIdx = step;
        else if (owDir === 'up') fIdx = 2 + step;
        else if (owDir === 'left') fIdx = 4 + step;
        else {
          fIdx = 4 + step;
          flipX = true;
        }
      }
      const owSlice = extractStripFrame(
        ow.pixels,
        ow.width,
        ow.frameWidth,
        ow.frameHeight,
        Math.min(fIdx, ow.frameCount - 1),
        flipX
      );
      const owPal = pkmnPreviewShiny ? ow.shinyPal : ow.normalPal;
      drawRgbaToCanvas(
        pkmnOwAnimRef.current,
        renderIndexedToRgba(owSlice, ow.frameWidth, ow.frameHeight, owPal),
        ow.frameWidth,
        ow.frameHeight,
        3
      );
    }
  }, [tab, pkmnSet, monIconPalettes, npcAnimTick, npcPlaying, owDir, pkmnPreviewShiny]);

  const handlePokemonPngUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !pkmnSet) return;

    try {
      const { rgba, width, height } = await decodeImageFileToRgba(file);

      if (pkmnSubTab === 'front') {
        if (pkmnSet.front.height === 128 && height >= width * 1.7) {
          // Imported full 64x128 dual-frame front sheet
          const fitted = fitRgbaToCanvas(rgba, width, height, 64, 128, false);
          const q = quantizeRgbaToIndexed16(fitted, 64, 128, {
            useTopLeftAsTransparent: pkmnKeyTopLeft,
            lockedPalette: pkmnExtractPalette ? undefined : pkmnSet.normalPal,
          });
          setPkmnSet((prev) =>
            prev
              ? {
                  ...prev,
                  front: { ...prev.front, pixels: q.pixels, dirty: true },
                  normalPal: pkmnExtractPalette ? q.palette : prev.normalPal,
                  normalPalDirty: prev.normalPalDirty || pkmnExtractPalette,
                }
              : null
          );
        } else {
          // Single 64x64 frame -> write into current frame (or both frames if frame 0)
          const fitted = fitRgbaToCanvas(rgba, width, height, 64, 64, true);
          const q = quantizeRgbaToIndexed16(fitted, 64, 64, {
            useTopLeftAsTransparent: pkmnKeyTopLeft,
            lockedPalette: pkmnExtractPalette ? undefined : pkmnSet.normalPal,
          });
          setPkmnSet((prev) => {
            if (!prev) return null;
            let nextPix: Uint8Array;
            if (prev.front.height === 128) {
              nextPix = writeVerticalSlice(prev.front.pixels, 64, 64, frontFrameIdx, q.pixels);
              if (frontFrameIdx === 0) {
                nextPix = writeVerticalSlice(nextPix, 64, 64, 1, q.pixels);
              }
            } else {
              nextPix = q.pixels;
            }
            return {
              ...prev,
              front: { ...prev.front, pixels: nextPix, dirty: true },
              normalPal: pkmnExtractPalette ? q.palette : prev.normalPal,
              normalPalDirty: prev.normalPalDirty || pkmnExtractPalette,
            };
          });
        }
        setPkmnUnsaved(true);
        onNotify(`已导入正面贴图「${file.name}」！如果正反面颜色统一，导入背面图时可取消勾选「提取新色板」沿用同色板~`);
      } else if (pkmnSubTab === 'back') {
        const fitted = fitRgbaToCanvas(rgba, width, height, 64, 64, true);
        const q = quantizeRgbaToIndexed16(fitted, 64, 64, {
          useTopLeftAsTransparent: pkmnKeyTopLeft,
          lockedPalette: pkmnExtractPalette ? undefined : pkmnSet.normalPal,
        });
        setPkmnSet((prev) =>
          prev
            ? {
                ...prev,
                back: { ...prev.back, pixels: q.pixels, dirty: true },
                normalPal: pkmnExtractPalette ? q.palette : prev.normalPal,
                normalPalDirty: prev.normalPalDirty || pkmnExtractPalette,
              }
            : null
        );
        setPkmnUnsaved(true);
        onNotify(`已导入背面贴图「${file.name}」(64×64)！`);
      } else if (pkmnSubTab === 'icon') {
        const res = importPokemonPartyIconRgba(rgba, width, height, monIconPalettes, {
          useTopLeftAsTransparent: pkmnKeyTopLeft,
        });
        setPkmnSet((prev) =>
          prev
            ? {
                ...prev,
                icon: { ...prev.icon, pixels: res.pixels, palIndex: res.palIndex, dirty: true },
              }
            : null
        );
        setPkmnUnsaved(true);
        onNotify(`已自动生成 32×64 跳动双帧队伍小图标，并智能匹配到 ${ICON_PALETTE_NAMES[res.palIndex]}！`);
      } else if (pkmnSubTab === 'overworld' && pkmnSet.overworld) {
        const ow = pkmnSet.overworld;
        const isFullStrip = width >= height * 3.5;
        if (isFullStrip) {
          const fitted =
            width === ow.width && height === ow.height
              ? rgba
              : fitRgbaToCanvas(rgba, width, height, ow.width, ow.height, false);
          const q = quantizeRgbaToIndexed16(fitted, ow.width, ow.height, {
            useTopLeftAsTransparent: pkmnKeyTopLeft,
            lockedPalette: pkmnExtractPalette ? undefined : ow.normalPal,
          });
          setPkmnSet((prev) =>
            prev?.overworld
              ? {
                  ...prev,
                  overworld: {
                    ...prev.overworld,
                    pixels: q.pixels,
                    normalPal: pkmnExtractPalette ? q.palette : prev.overworld.normalPal,
                    dirty: true,
                    palDirty: prev.overworld.palDirty || pkmnExtractPalette,
                  },
                }
              : prev
          );
          onNotify(`已导入整条跟随四向图 (${ow.width}×${ow.height})！`);
        } else {
          // Single frame -> place into active frame
          const fitted = fitRgbaToCanvas(rgba, width, height, ow.frameWidth, ow.frameHeight, true);
          const q = quantizeRgbaToIndexed16(fitted, ow.frameWidth, ow.frameHeight, {
            useTopLeftAsTransparent: pkmnKeyTopLeft,
            lockedPalette: pkmnExtractPalette ? undefined : ow.normalPal,
          });
          setPkmnSet((prev) => {
            if (!prev?.overworld) return prev;
            const nextStrip = writeStripFrame(
              prev.overworld.pixels,
              prev.overworld.width,
              prev.overworld.frameWidth,
              prev.overworld.frameHeight,
              owFrameIdx,
              q.pixels
            );
            return {
              ...prev,
              overworld: {
                ...prev.overworld,
                pixels: nextStrip,
                normalPal: pkmnExtractPalette ? q.palette : prev.overworld.normalPal,
                dirty: true,
                palDirty: prev.overworld.palDirty || pkmnExtractPalette,
              },
            };
          });
          onNotify(`已将图片导入跟随图第 ${owFrameIdx} 帧！`);
        }
        setPkmnUnsaved(true);
      }
    } catch (err: any) {
      onNotify(`导入宝可梦 PNG 失败：${err?.message || String(err)}`);
    }
  };

  const handleSavePokemonSet = () => {
    if (!pkmnSet) return;
    engine.applyPokemonSpriteSet(pkmnSet);
    setPkmnUnsaved(false);
    onSpritesUpdated();
    const sp = speciesById.get(pkmnSet.speciesId);
    onNotify(
      `✅ 已保存「${sp ? sp.cn : pkmnSet.speciesMacro}」全部贴图改动并热写入 32MB ROM！点「实机运行」立即可测试，点「源码合体」永久编译！`
    );
  };

  const handleExportPokemonPng = async () => {
    if (!pkmnSet) return;
    try {
      let pix: Uint8Array;
      let w: number;
      let h: number;
      let pal: RgbColor[];
      let suffix: string;
      if (pkmnSubTab === 'back') {
        pix = pkmnSet.back.pixels;
        w = 64;
        h = 64;
        pal = pkmnPreviewShiny ? pkmnSet.shinyPal : pkmnSet.normalPal;
        suffix = 'back';
      } else if (pkmnSubTab === 'icon') {
        pix = pkmnSet.icon.pixels;
        w = 32;
        h = 64;
        pal = monIconPalettes[pkmnSet.icon.palIndex] || monIconPalettes[0];
        suffix = 'icon';
      } else if (pkmnSubTab === 'overworld' && pkmnSet.overworld) {
        pix = pkmnSet.overworld.pixels;
        w = pkmnSet.overworld.width;
        h = pkmnSet.overworld.height;
        pal = pkmnPreviewShiny ? pkmnSet.overworld.shinyPal : pkmnSet.overworld.normalPal;
        suffix = 'overworld';
      } else {
        pix = pkmnSet.front.pixels;
        w = pkmnSet.front.width;
        h = pkmnSet.front.height;
        pal = pkmnPreviewShiny ? pkmnSet.shinyPal : pkmnSet.normalPal;
        suffix = 'front';
      }
      const blob = await exportIndexedSheetToPngBlob(pix, w, h, pal);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${pkmnSet.speciesMacro.toLowerCase()}_${suffix}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      onNotify(`已导出 ${pkmnSet.speciesMacro.toLowerCase()}_${suffix}.png (${w}×${h})！`);
    } catch (err: any) {
      onNotify(`导出失败：${err?.message || String(err)}`);
    }
  };

  const selectedSpeciesInfo = speciesById.get(selectedSpeciesId);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-window"
        style={{ width: 'min(1060px, 100%)', maxHeight: '94vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="panel-head" style={{ height: 46, padding: '0 14px' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-primary)', fontSize: 14 }}>
            <Palette size={17} color="var(--accent-jade-bright)" />
            美术贴图工坊 · 人物四向行走图 &amp; 1~9世代宝可梦正反/小图标/跟随图
          </span>
          <button className="btn btn-sm btn-icon" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        {/* Main 2-Tab Bar */}
        <div
          style={{
            padding: '8px 14px',
            borderBottom: '1px solid var(--border-default)',
            background: 'var(--bg-rail)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              className={`btn btn-sm ${tab === 'npc' ? 'active' : ''}`}
              id="art-tab-npc"
              onClick={() => setTab('npc')}
            >
              <User size={14} /> 1. 人物四向行走图工坊
              {engine.editedNpcSprites.size > 0 && (
                <span className="badge" style={{ color: 'var(--accent-amber)' }}>
                  已改 {engine.editedNpcSprites.size}
                </span>
              )}
            </button>
            <button
              className={`btn btn-sm ${tab === 'pokemon' ? 'active' : ''}`}
              id="art-tab-pokemon"
              onClick={() => setTab('pokemon')}
            >
              <Sparkles size={14} /> 2. 宝可梦正反图 &amp; 队伍小图标工坊
              {engine.editedPokemonSprites.size > 0 && (
                <span className="badge" style={{ color: 'var(--accent-amber)' }}>
                  已改 {engine.editedPokemonSprites.size}
                </span>
              )}
            </button>
          </div>
          <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
            改完直接热写入 32MB ROM（立即可实机测试），点顶部「源码合体」自动转 PNG+.pal 写入反编译仓！
          </span>
        </div>

        {/* ==================== TAB 1: NPC 4-DIRECTION WORKSHOP ==================== */}
        {tab === 'npc' && (
          <div className="panel-body" style={{ padding: 14 }}>
            <div className="art-studio-layout">
              {/* Left Column: Searchable NPC & 16 Custom Slots Selector */}
              <div className="card-box art-studio-picker" style={{ gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontWeight: 600, fontSize: 13 }}>选择角色 / 原创独立槽位</span>
                  <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                    {npcSearch.trim() ? `匹配 ${filteredNpcList.length} 项` : `共 ${npcCatalog.length} 个`}
                  </span>
                </div>
                <div style={{ position: 'relative' }}>
                  <Search size={13} style={{ position: 'absolute', left: 8, top: 9, color: 'var(--text-muted)' }} />
                  <input
                    className="input"
                    style={{ paddingLeft: 26, paddingRight: npcSearch ? 28 : 8 }}
                    placeholder="搜 原创 / 祐树 / 小遥 / 博士 / #7 (回车切换)"
                    value={npcSearch}
                    onChange={(e) => setNpcSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && filteredNpcList.length > 0) {
                        loadNpcIntoEditor(filteredNpcList[0].id);
                      }
                    }}
                  />
                  {npcSearch && (
                    <button
                      type="button"
                      onClick={() => setNpcSearch('')}
                      aria-label="清空搜索"
                      style={{
                        position: 'absolute',
                        right: 4,
                        top: 4,
                        width: 22,
                        height: 22,
                        border: 'none',
                        borderRadius: 4,
                        background: 'var(--bg-elevated)',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                <div className="art-studio-picker-list">
                  {filteredNpcList.map((item) => {
                    const isEdited = engine.editedNpcSprites.has(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`map-tree-btn ${selectedNpcId === item.id ? 'active' : ''}`}
                        onClick={() => loadNpcIntoEditor(item.id)}
                      >
                        <span
                          style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            color: item.isCustom ? 'var(--accent-amber)' : undefined,
                            fontWeight: item.isCustom ? 600 : undefined,
                          }}
                        >
                          {item.label}
                        </span>
                        {isEdited && (
                          <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                            已改
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {filteredNpcList.length === 0 && (
                    <div style={{ padding: 14, textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
                      未找到「{npcSearch}」，换个关键词或编号试试~
                    </div>
                  )}
                </div>
              </div>

            {/* Right Column: Live 4-Dir Preview + 9-Frame Strip + Pixel Editor + PNG Importer */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {/* Top Row: Live Animated 4-Direction Preview & Smart PNG Importer */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                  gap: 12,
                }}
              >
                {/* Live 4-Direction Walk Preview Card */}
                <div className="card-box" style={{ gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>实时四向行走动画预览</span>
                    <button
                      className="btn btn-sm"
                      onClick={() => setNpcPlaying((p) => !p)}
                    >
                      {npcPlaying ? <Pause size={12} /> : <Play size={12} />}
                      {npcPlaying ? '暂停' : '播放'}
                    </button>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <div
                      style={{
                        width: 92,
                        height: 142,
                        borderRadius: 8,
                        background:
                          'repeating-conic-gradient(#1f2b27 0% 25%, #16201d 0% 50%) 50% / 14px 14px',
                        border: '1px solid var(--border-strong)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <canvas ref={npcAnimCanvasRef} className="pixelated" />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                        切换预览方向 (右向自动水平镜像左向):
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 5 }}>
                        {(
                          [
                            ['down', '↓ 朝下走'],
                            ['up', '↑ 朝上走'],
                            ['left', '← 朝左走'],
                            ['right', '→ 朝右走'],
                          ] as [Direction4, string][]
                        ).map(([d, lbl]) => (
                          <button
                            key={d}
                            className={`btn btn-sm ${npcDir === d ? 'active' : ''}`}
                            onClick={() => setNpcDir(d)}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                      <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {npcSheet.graphicsName} ({npcSheet.width}×{npcSheet.height}, {npcSheet.frameCount}帧)
                      </div>
                    </div>
                  </div>
                </div>

                {/* Smart PNG Importer & Backup Export Card */}
                <div className="card-box" style={{ gap: 8 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>
                    📤 一键导入外部四向行走图 PNG
                  </div>
                  <div>
                    <label className="field-lbl">上传图片排版格式</label>
                    <select
                      className="select"
                      value={npcImportMode}
                      onChange={(e) => setNpcImportMode(e.target.value as NpcImportMode)}
                    >
                      <option value="rpgmaker_3x4">RPG Maker 3列×4行 (自动转 GBA 9帧!)</option>
                      <option value="rpgmaker_4x4">RPG Maker 4列×4行 (自动转 GBA 9帧!)</option>
                      <option value="gba_strip">GBA 原生 144×32 九帧横条</option>
                      <option value="single_frame">单张人物立绘 (自动填充全部帧)</option>
                    </select>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={npcKeyTopLeft}
                        onChange={(e) => setNpcKeyTopLeft(e.target.checked)}
                      />
                      将图片左上角纯色底自动抠为透明
                    </label>
                    {npcSheet.isSharedPalette && (
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          cursor: 'pointer',
                          color: 'var(--accent-amber)',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={npcLockVanillaPal}
                          onChange={(e) => setNpcLockVanillaPal(e.target.checked)}
                        />
                        锁定原版共享色板（防串色；自由换色请选左侧 ★原创槽位）
                      </label>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 'auto' }}>
                    <input
                      ref={npcFileInputRef}
                      type="file"
                      accept="image/png,image/webp,image/gif"
                      style={{ display: 'none' }}
                      onChange={(e) => void handleNpcPngUpload(e)}
                    />
                    <button
                      className="btn btn-sm btn-amber"
                      style={{ flex: 1 }}
                      onClick={() => npcFileInputRef.current?.click()}
                    >
                      <Upload size={13} /> 上传 PNG 替换整套四向图
                    </button>
                    <button className="btn btn-sm" onClick={() => void handleExportNpcPng()}>
                      <Download size={13} /> 导出 PNG
                    </button>
                  </div>
                </div>
              </div>

              {/* 9-Frame Strip Selector */}
              <div className="card-box" style={{ gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                  <span style={{ fontWeight: 600, fontSize: 12.5 }}>
                    点选要精修的单帧 (当前：第 {npcFrameIdx} 帧 · {NPC_FRAME_LABELS[npcFrameIdx] || `帧 ${npcFrameIdx}`})
                  </span>
                  <div style={{ display: 'flex', gap: 5 }}>
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        setNpcCopiedFrame(new Uint8Array(activeNpcFramePixels));
                        onNotify(`已复制第 ${npcFrameIdx} 帧像素，切到目标帧点「粘贴到本帧」即可！`);
                      }}
                    >
                      <Copy size={12} /> 复制当前帧
                    </button>
                    <button
                      className="btn btn-sm"
                      disabled={!npcCopiedFrame || npcCopiedFrame.length !== activeNpcFramePixels.length}
                      onClick={() => {
                        if (!npcCopiedFrame) return;
                        setNpcSheet((prev) => ({
                          ...prev,
                          pixels: writeStripFrame(
                            prev.pixels,
                            prev.width,
                            prev.frameWidth,
                            prev.frameHeight,
                            npcFrameIdx,
                            npcCopiedFrame
                          ),
                        }));
                        setNpcDirty(true);
                      }}
                    >
                      粘贴到本帧
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4 }}>
                  {Array.from({ length: npcSheet.frameCount }, (_, fIdx) => {
                    const fPix = extractStripFrame(
                      npcSheet.pixels,
                      npcSheet.width,
                      npcSheet.frameWidth,
                      npcSheet.frameHeight,
                      fIdx,
                      false
                    );
                    const active = npcFrameIdx === fIdx;
                    return (
                      <button
                        key={fIdx}
                        type="button"
                        onClick={() => setNpcFrameIdx(fIdx)}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 4,
                          padding: 6,
                          borderRadius: 6,
                          border: active
                            ? '2px solid var(--accent-jade-bright)'
                            : '1px solid var(--border-default)',
                          background: active ? 'var(--bg-active)' : 'var(--bg-input)',
                          color: 'var(--text-primary)',
                          cursor: 'pointer',
                          flexShrink: 0,
                        }}
                      >
                        <FrameThumbCanvas
                          pixels={fPix}
                          width={npcSheet.frameWidth}
                          height={npcSheet.frameHeight}
                          palette={npcSheet.palette}
                          scale={2}
                        />
                        <span style={{ fontSize: 10.5, whiteSpace: 'nowrap' }}>
                          {NPC_FRAME_LABELS[fIdx] || `帧 ${fIdx}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Pixel Editor for Active Frame */}
              <div className="card-box">
                <PixelSpriteCanvas
                  width={npcSheet.frameWidth}
                  height={npcSheet.frameHeight}
                  pixels={activeNpcFramePixels}
                  palette={npcSheet.palette}
                  key={`npc-${npcSheet.graphicsId}-${npcFrameIdx}`}
                  allowPaletteEdit={npcSheet.customSlotNumber !== undefined || npcSheet.writePalette}
                  paletteHint={
                    npcSheet.isSharedPalette && !npcSheet.writePalette
                      ? '💡 该原版 NPC 与其他角色共用 16 色板，已默认保护色板以防其他 NPC 变色。想自由配色请选左侧「★ 原创自定义角色 #1..16」，或在下方解锁覆盖原版色板。'
                      : npcSheet.customSlotNumber !== undefined
                        ? `✨ 独立专属 16 色板 (OBJ_EVENT_PAL_TAG_STUDIO_CUSTOM_${npcSheet.customSlotNumber})：怎么改色都不会影响任何其他 NPC！`
                        : undefined
                  }
                  onChangePixels={(nextFramePix) => {
                    setNpcSheet((prev) => ({
                      ...prev,
                      pixels: writeStripFrame(
                        prev.pixels,
                        prev.width,
                        prev.frameWidth,
                        prev.frameHeight,
                        npcFrameIdx,
                        nextFramePix
                      ),
                    }));
                    setNpcDirty(true);
                  }}
                  onChangePalette={(nextPal) => {
                    setNpcSheet((prev) => ({
                      ...prev,
                      palette: nextPal,
                      writePalette: true,
                    }));
                    setNpcDirty(true);
                  }}
                />

                {npcSheet.isSharedPalette && (
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 12,
                      color: 'var(--accent-amber)',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={npcSheet.writePalette}
                      onChange={(e) => {
                        setNpcSheet((prev) => ({ ...prev, writePalette: e.target.checked }));
                        setNpcLockVanillaPal(!e.target.checked);
                        setNpcDirty(true);
                      }}
                    />
                    解锁并覆盖此原版共享色板 (同时会影响其他共用此色板的原版角色)
                  </label>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 4 }}>
                  <button
                    className="btn btn-primary"
                    id="btn-save-npc-sprite"
                    style={{ height: 38, padding: '0 18px' }}
                    onClick={handleSaveNpcSheet}
                  >
                    <CheckCircle2 size={15} />
                    {npcDirty ? '保存四向图并立刻生效 (写入ROM并待源码合体)' : '应用当前四向图到 ROM 与工程'}
                  </button>
                </div>
              </div>
            </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 2: POKEMON SPRITE WORKSHOP ==================== */}
        {tab === 'pokemon' && (
          <div className="panel-body" style={{ padding: 14 }}>
            <div className="art-studio-layout">
              {/* Left Column: Gen 1-9 Chinese Pokémon Picker */}
              <div className="card-box art-studio-picker" style={{ gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontWeight: 600, fontSize: 13 }}>
                    选择宝可梦 (1~9世代)
                  </span>
                  <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                    {speciesSearch.trim() ? `匹配 ${filteredSpecies.length} 只` : `共 ${speciesList.length} 种`}
                  </span>
                </div>
                <div style={{ position: 'relative' }}>
                  <Search size={13} style={{ position: 'absolute', left: 8, top: 9, color: 'var(--text-muted)' }} />
                  <input
                    className="input"
                    style={{ paddingLeft: 26, paddingRight: speciesSearch ? 28 : 8 }}
                    placeholder="搜中文/英文/编号 (皮卡丘 / 111 / 新叶喵)"
                    value={speciesSearch}
                    onChange={(e) => setSpeciesSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && filteredSpecies.length > 0) {
                        loadSpeciesIntoEditor(filteredSpecies[0].id);
                      }
                    }}
                  />
                  {speciesSearch && (
                    <button
                      type="button"
                      onClick={() => setSpeciesSearch('')}
                      aria-label="清空搜索"
                      style={{
                        position: 'absolute',
                        right: 4,
                        top: 4,
                        width: 22,
                        height: 22,
                        border: 'none',
                        borderRadius: 4,
                        background: 'var(--bg-elevated)',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                {/* Popular Quick Picks */}
                {!speciesSearch.trim() && (
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {QUICK_SPECIES_IDS.map((id) => {
                      const sp = speciesById.get(id);
                      if (!sp) return null;
                      return (
                        <button
                          key={id}
                          type="button"
                          className={`btn btn-sm ${selectedSpeciesId === id ? 'active' : ''}`}
                          style={{ height: 23, fontSize: 11, padding: '0 6px' }}
                          onClick={() => loadSpeciesIntoEditor(id)}
                        >
                          {sp.cn}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="art-studio-picker-list">
                  {filteredSpecies.map((sp) => {
                    const isEdited = engine.editedPokemonSprites.has(sp.id);
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        className={`map-tree-btn ${selectedSpeciesId === sp.id ? 'active' : ''}`}
                        onClick={() => loadSpeciesIntoEditor(sp.id)}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          #{sp.id} {sp.cn}{' '}
                          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{sp.en}</span>
                        </span>
                        {isEdited && (
                          <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                            已改
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {filteredSpecies.length === 0 && (
                    <div style={{ padding: 14, textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
                      未找到「{speciesSearch}」，换个中文名、英文名或图鉴编号试试~
                    </div>
                  )}
                </div>
              </div>

            {/* Right Column: Pokémon Sprite Editor */}
            {!pkmnSet ? (
              <div className="card-box" style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
                无法从当前 ROM 读取该宝可梦贴图数据（请确认加载了 RHH 拓展版 ROM）。
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {/* Species Header + Live Overview Preview Strip */}
                <div className="card-box" style={{ gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 15 }}>
                        #{pkmnSet.speciesId} {selectedSpeciesInfo ? `${selectedSpeciesInfo.cn} · ${selectedSpeciesInfo.en}` : pkmnSet.speciesMacro}
                      </div>
                      <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {pkmnSet.speciesMacro} · 正面 {pkmnSet.front.width}×{pkmnSet.front.height} · 背面 64×64 · 小图标 32×64 (色板 #{pkmnSet.icon.palIndex})
                      </div>
                    </div>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={pkmnPreviewShiny}
                        onChange={(e) => setPkmnPreviewShiny(e.target.checked)}
                      />
                      ✨ 编辑器用闪光色预览
                    </label>
                  </div>

                  {/* Live Side-by-Side Thumbnails */}
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                    <div style={{ textAlign: 'center' }}>
                      <div
                        style={{
                          padding: 4,
                          borderRadius: 6,
                          background: 'var(--bg-app)',
                          border: '1px solid var(--border-default)',
                        }}
                      >
                        <canvas ref={pkmnFrontNormalRef} className="pixelated" style={{ width: 76, height: 76 }} />
                      </div>
                      <span style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>正面(普通)</span>
                    </div>
                    <div style={{ textAlign: 'center' }}>
                      <div
                        style={{
                          padding: 4,
                          borderRadius: 6,
                          background: 'var(--bg-app)',
                          border: '1px solid hsla(38, 92%, 56%, 0.45)',
                        }}
                      >
                        <canvas ref={pkmnFrontShinyRef} className="pixelated" style={{ width: 76, height: 76 }} />
                      </div>
                      <span style={{ fontSize: 10.5, color: 'var(--accent-amber)' }}>正面(闪光)</span>
                    </div>
                    <div style={{ textAlign: 'center' }}>
                      <div
                        style={{
                          padding: 4,
                          borderRadius: 6,
                          background: 'var(--bg-app)',
                          border: '1px solid var(--border-default)',
                        }}
                      >
                        <canvas ref={pkmnBackNormalRef} className="pixelated" style={{ width: 76, height: 76 }} />
                      </div>
                      <span style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>背面(普通)</span>
                    </div>
                    <div style={{ textAlign: 'center' }}>
                      <div
                        style={{
                          padding: 4,
                          borderRadius: 6,
                          background: 'var(--bg-app)',
                          border: '1px solid hsla(38, 92%, 56%, 0.45)',
                        }}
                      >
                        <canvas ref={pkmnBackShinyRef} className="pixelated" style={{ width: 76, height: 76 }} />
                      </div>
                      <span style={{ fontSize: 10.5, color: 'var(--accent-amber)' }}>背面(闪光)</span>
                    </div>
                    <div style={{ textAlign: 'center' }}>
                      <div
                        style={{
                          padding: 4,
                          borderRadius: 6,
                          background: 'var(--bg-app)',
                          border: '1px solid var(--border-default)',
                          width: 76,
                          height: 76,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <canvas ref={pkmnIconBounceRef} className="pixelated" />
                      </div>
                      <span style={{ fontSize: 10.5, color: 'var(--accent-jade-bright)' }}>队伍小图标</span>
                    </div>
                    {pkmnSet.overworld && (
                      <div style={{ textAlign: 'center' }}>
                        <div
                          style={{
                            padding: 4,
                            borderRadius: 6,
                            background: 'var(--bg-app)',
                            border: '1px solid var(--border-default)',
                            width: 84,
                            height: 76,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <canvas ref={pkmnOwAnimRef} className="pixelated" style={{ maxWidth: 76, maxHeight: 68 }} />
                        </div>
                        <span style={{ fontSize: 10.5, color: 'var(--accent-sky)' }}>跟随四向图</span>
                      </div>
                    )}
                  </div>

                  {/* Sub-Tab Selector */}
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {(
                      [
                        ['front', '⚔️ 正面图'],
                        ['back', '🛡️ 背面图'],
                        ['icon', '🐾 队伍小图标'],
                        ['overworld', '🚶 跟随四向图'],
                        ['palette', '✨ 普通/闪光色板'],
                      ] as [PkmnSubTab, string][]
                    ).map(([st, lbl]) => (
                      <button
                        key={st}
                        className={`btn btn-sm ${pkmnSubTab === st ? 'active' : ''}`}
                        disabled={st === 'overworld' && !pkmnSet.overworld}
                        onClick={() => setPkmnSubTab(st)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Shared PNG Upload / Export Toolbar for active sub-tab */}
                {pkmnSubTab !== 'palette' && (
                  <div
                    className="card-box"
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12 }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={pkmnKeyTopLeft}
                          onChange={(e) => setPkmnKeyTopLeft(e.target.checked)}
                        />
                        左上角底色自动抠透明
                      </label>
                      {pkmnSubTab !== 'icon' && (
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={pkmnExtractPalette}
                            onChange={(e) => setPkmnExtractPalette(e.target.checked)}
                          />
                          导入时重新提取 16 色板（导入背面图想共用正面色板可取消）
                        </label>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        ref={pkmnFileInputRef}
                        type="file"
                        accept="image/png,image/webp,image/gif"
                        style={{ display: 'none' }}
                        onChange={(e) => void handlePokemonPngUpload(e)}
                      />
                      <button
                        className="btn btn-sm btn-amber"
                        onClick={() => pkmnFileInputRef.current?.click()}
                      >
                        <Upload size={13} />
                        {pkmnSubTab === 'icon'
                          ? '上传 PNG 自动生成跳动小图标'
                          : pkmnSubTab === 'front'
                            ? '上传 PNG 替换正面图'
                            : pkmnSubTab === 'back'
                              ? '上传 PNG 替换背面图'
                              : '上传 PNG 替换跟随图'}
                      </button>
                      <button className="btn btn-sm" onClick={() => void handleExportPokemonPng()}>
                        <Download size={13} /> 导出 PNG
                      </button>
                    </div>
                  </div>
                )}

                {/* Sub-Tab 1: Front Pic Editor */}
                {pkmnSubTab === 'front' && (
                  <div className="card-box">
                    {pkmnSet.front.height === 128 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            className={`btn btn-sm ${frontFrameIdx === 0 ? 'active' : ''}`}
                            onClick={() => setFrontFrameIdx(0)}
                          >
                            正面第 1 帧 (静止 64×64)
                          </button>
                          <button
                            className={`btn btn-sm ${frontFrameIdx === 1 ? 'active' : ''}`}
                            onClick={() => setFrontFrameIdx(1)}
                          >
                            正面第 2 帧 (登场动画 64×64)
                          </button>
                        </div>
                        <button
                          className="btn btn-sm"
                          onClick={() => {
                            const f0 = extractVerticalSlice(pkmnSet.front.pixels, 64, 64, 0);
                            setPkmnSet((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    front: {
                                      ...prev.front,
                                      pixels: writeVerticalSlice(prev.front.pixels, 64, 64, 1, f0),
                                      dirty: true,
                                    },
                                  }
                                : null
                            );
                            setPkmnUnsaved(true);
                            onNotify('已把第 1 帧复制到第 2 帧！');
                          }}
                        >
                          <Copy size={12} /> 复制第1帧到第2帧
                        </button>
                      </div>
                    )}

                    <PixelSpriteCanvas
                      width={64}
                      height={64}
                      pixels={
                        pkmnSet.front.height === 128
                          ? extractVerticalSlice(pkmnSet.front.pixels, 64, 64, frontFrameIdx)
                          : pkmnSet.front.pixels
                      }
                      palette={pkmnPreviewShiny ? pkmnSet.shinyPal : pkmnSet.normalPal}
                      key={`pkmn-front-${pkmnSet.speciesId}-${frontFrameIdx}`}
                      allowPaletteEdit={true}
                      onChangePixels={(nextPix) => {
                        setPkmnSet((prev) => {
                          if (!prev) return null;
                          const merged =
                            prev.front.height === 128
                              ? writeVerticalSlice(prev.front.pixels, 64, 64, frontFrameIdx, nextPix)
                              : nextPix;
                          return { ...prev, front: { ...prev.front, pixels: merged, dirty: true } };
                        });
                        setPkmnUnsaved(true);
                      }}
                      onChangePalette={(nextPal) => {
                        setPkmnSet((prev) => {
                          if (!prev) return null;
                          return pkmnPreviewShiny
                            ? { ...prev, shinyPal: nextPal, shinyPalDirty: true }
                            : { ...prev, normalPal: nextPal, normalPalDirty: true };
                        });
                        setPkmnUnsaved(true);
                      }}
                    />
                  </div>
                )}

                {/* Sub-Tab 2: Back Pic Editor */}
                {pkmnSubTab === 'back' && (
                  <div className="card-box">
                    <PixelSpriteCanvas
                      width={64}
                      height={64}
                      pixels={pkmnSet.back.pixels}
                      palette={pkmnPreviewShiny ? pkmnSet.shinyPal : pkmnSet.normalPal}
                      key={`pkmn-back-${pkmnSet.speciesId}`}
                      allowPaletteEdit={true}
                      onChangePixels={(nextPix) => {
                        setPkmnSet((prev) =>
                          prev ? { ...prev, back: { ...prev.back, pixels: nextPix, dirty: true } } : null
                        );
                        setPkmnUnsaved(true);
                      }}
                      onChangePalette={(nextPal) => {
                        setPkmnSet((prev) => {
                          if (!prev) return null;
                          return pkmnPreviewShiny
                            ? { ...prev, shinyPal: nextPal, shinyPalDirty: true }
                            : { ...prev, normalPal: nextPal, normalPalDirty: true };
                        });
                        setPkmnUnsaved(true);
                      }}
                    />
                  </div>
                )}

                {/* Sub-Tab 3: Party Icon Editor (32x64 2-frame bounce + 3 GBA icon palettes) */}
                {pkmnSubTab === 'icon' && (
                  <div className="card-box" style={{ gap: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          className={`btn btn-sm ${iconFrameIdx === 0 ? 'active' : ''}`}
                          onClick={() => setIconFrameIdx(0)}
                        >
                          小图标第 1 帧 (常规 32×32)
                        </button>
                        <button
                          className={`btn btn-sm ${iconFrameIdx === 1 ? 'active' : ''}`}
                          onClick={() => setIconFrameIdx(1)}
                        >
                          小图标第 2 帧 (跳起 32×32)
                        </button>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: 12 }}>队伍图标共用色板:</span>
                        <select
                          className="select"
                          style={{ width: 175, height: 28 }}
                          value={pkmnSet.icon.palIndex}
                          onChange={(e) => {
                            const pi = parseInt(e.target.value, 10) || 0;
                            setPkmnSet((prev) =>
                              prev
                                ? { ...prev, icon: { ...prev.icon, palIndex: pi, dirty: true } }
                                : null
                            );
                            setPkmnUnsaved(true);
                          }}
                        >
                          {ICON_PALETTE_NAMES.map((lbl, i) => (
                            <option key={i} value={i}>
                              {lbl}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <PixelSpriteCanvas
                      width={32}
                      height={32}
                      pixels={extractVerticalSlice(pkmnSet.icon.pixels, 32, 32, iconFrameIdx)}
                      palette={monIconPalettes[pkmnSet.icon.palIndex] || monIconPalettes[0]}
                      key={`pkmn-icon-${pkmnSet.speciesId}-${iconFrameIdx}`}
                      allowPaletteEdit={false}
                      paletteHint="💡 宝可梦队伍/电脑箱子小图标在 RHH 拓展版中固定使用上述 6 套标准通用色板（不可单独改动色值，但可自由切换 0~5 号色板）。"
                      onChangePixels={(nextPix) => {
                        setPkmnSet((prev) =>
                          prev
                            ? {
                                ...prev,
                                icon: {
                                  ...prev.icon,
                                  pixels: writeVerticalSlice(prev.icon.pixels, 32, 32, iconFrameIdx, nextPix),
                                  dirty: true,
                                },
                              }
                            : null
                        );
                        setPkmnUnsaved(true);
                      }}
                    />
                  </div>
                )}

                {/* Sub-Tab 4: Overworld Follower 6-Frame Editor */}
                {pkmnSubTab === 'overworld' && pkmnSet.overworld && (
                  <div className="card-box" style={{ gap: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                      <span style={{ fontWeight: 600, fontSize: 12.5 }}>
                        跟随精灵四向帧 ({pkmnSet.overworld.width}×{pkmnSet.overworld.height}, {pkmnSet.overworld.frameCount}帧)
                      </span>
                      <div style={{ display: 'flex', gap: 4 }}>
                        {(
                          [
                            ['down', '↓'],
                            ['up', '↑'],
                            ['left', '←'],
                            ['right', '→'],
                          ] as [Direction4, string][]
                        ).map(([d, arrow]) => (
                          <button
                            key={d}
                            className={`btn btn-sm ${owDir === d ? 'active' : ''}`}
                            onClick={() => setOwDir(d)}
                          >
                            {arrow}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4 }}>
                      {Array.from({ length: pkmnSet.overworld.frameCount }, (_, fIdx) => {
                        const ow = pkmnSet.overworld!;
                        const fPix = extractStripFrame(ow.pixels, ow.width, ow.frameWidth, ow.frameHeight, fIdx, false);
                        return (
                          <button
                            key={fIdx}
                            type="button"
                            onClick={() => setOwFrameIdx(fIdx)}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              gap: 4,
                              padding: 6,
                              borderRadius: 6,
                              border:
                                owFrameIdx === fIdx
                                  ? '2px solid var(--accent-jade-bright)'
                                  : '1px solid var(--border-default)',
                              background: owFrameIdx === fIdx ? 'var(--bg-active)' : 'var(--bg-input)',
                              color: 'var(--text-primary)',
                              cursor: 'pointer',
                              flexShrink: 0,
                            }}
                          >
                            <FrameThumbCanvas
                              pixels={fPix}
                              width={ow.frameWidth}
                              height={ow.frameHeight}
                              palette={pkmnPreviewShiny ? ow.shinyPal : ow.normalPal}
                              scale={2}
                            />
                            <span style={{ fontSize: 10.5 }}>{OW_FRAME_LABELS[fIdx] || `帧 ${fIdx}`}</span>
                          </button>
                        );
                      })}
                    </div>

                    <PixelSpriteCanvas
                      width={pkmnSet.overworld.frameWidth}
                      height={pkmnSet.overworld.frameHeight}
                      pixels={extractStripFrame(
                        pkmnSet.overworld.pixels,
                        pkmnSet.overworld.width,
                        pkmnSet.overworld.frameWidth,
                        pkmnSet.overworld.frameHeight,
                        owFrameIdx,
                        false
                      )}
                      palette={pkmnPreviewShiny ? pkmnSet.overworld.shinyPal : pkmnSet.overworld.normalPal}
                      key={`pkmn-ow-${pkmnSet.speciesId}-${owFrameIdx}`}
                      allowPaletteEdit={true}
                      onChangePixels={(nextPix) => {
                        setPkmnSet((prev) => {
                          if (!prev?.overworld) return prev;
                          return {
                            ...prev,
                            overworld: {
                              ...prev.overworld,
                              pixels: writeStripFrame(
                                prev.overworld.pixels,
                                prev.overworld.width,
                                prev.overworld.frameWidth,
                                prev.overworld.frameHeight,
                                owFrameIdx,
                                nextPix
                              ),
                              dirty: true,
                            },
                          };
                        });
                        setPkmnUnsaved(true);
                      }}
                      onChangePalette={(nextPal) => {
                        setPkmnSet((prev) => {
                          if (!prev?.overworld) return prev;
                          return {
                            ...prev,
                            overworld: pkmnPreviewShiny
                              ? { ...prev.overworld, shinyPal: nextPal, palDirty: true }
                              : { ...prev.overworld, normalPal: nextPal, palDirty: true },
                          };
                        });
                        setPkmnUnsaved(true);
                      }}
                    />
                  </div>
                )}

                {/* Sub-Tab 5: Normal & Shiny 16-Color Palette Workshop */}
                {pkmnSubTab === 'palette' && (
                  <div className="card-box" style={{ gap: 12 }}>
                    <div
                      style={{
                        padding: 10,
                        borderRadius: 7,
                        background: 'var(--bg-input)',
                        border: '1px solid hsla(38, 92%, 56%, 0.4)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--accent-amber)' }}>
                        ✨ 一键生成炫酷闪光色板 (按色相偏移自动算色)
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 12 }}>色相旋转角度:</span>
                        <input
                          type="range"
                          min={-180}
                          max={180}
                          value={shinyHueShift}
                          onChange={(e) => setShinyHueShift(parseInt(e.target.value, 10) || 0)}
                          style={{ flex: 1, minWidth: 140 }}
                        />
                        <span className="badge">{shinyHueShift}°</span>
                        <button
                          className="btn btn-sm btn-amber"
                          onClick={() => {
                            setPkmnSet((prev) => {
                              if (!prev) return null;
                              const newShiny = shiftPaletteHue(prev.normalPal, shinyHueShift, 1.15);
                              return {
                                ...prev,
                                shinyPal: newShiny,
                                shinyPalDirty: true,
                                overworld: prev.overworld
                                  ? {
                                      ...prev.overworld,
                                      shinyPal: shiftPaletteHue(prev.overworld.normalPal, shinyHueShift, 1.15),
                                      palDirty: true,
                                    }
                                  : null,
                              };
                            });
                            setPkmnUnsaved(true);
                            onNotify(`已按 ${shinyHueShift}° 色相偏移生成全新闪光色板（含跟随闪光）！`);
                          }}
                        >
                          <Sparkles size={13} /> 一键生成闪光色板
                        </button>
                      </div>
                    </div>

                    {/* Editable Normal 16-Color Grid */}
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 12.5, marginBottom: 6 }}>
                        普通形态 16 色板 (点击色块微调颜色)
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, minmax(0, 1fr))', gap: 6 }}>
                        {pkmnSet.normalPal.map((c, idx) => (
                          <label
                            key={idx}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              gap: 2,
                              fontSize: 10.5,
                              cursor: idx === 0 ? 'default' : 'pointer',
                            }}
                          >
                            <input
                              type="color"
                              disabled={idx === 0}
                              value={rgbToHex(c)}
                              onChange={(e) => {
                                const snapped = snapGbaRgb(...hexToRgb(e.target.value));
                                setPkmnSet((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        normalPal: prev.normalPal.map((old, i) => (i === idx ? snapped : old)),
                                        normalPalDirty: true,
                                      }
                                    : null
                                );
                                setPkmnUnsaved(true);
                              }}
                              style={{
                                width: '100%',
                                height: 28,
                                border: '1px solid var(--border-strong)',
                                borderRadius: 4,
                                padding: 0,
                                background: 'transparent',
                                opacity: idx === 0 ? 0.35 : 1,
                              }}
                            />
                            <span className="mono">{idx === 0 ? '透0' : `#${idx}`}</span>
                          </label>
                        ))}
                      </div>
                    </div>

                    {/* Editable Shiny 16-Color Grid */}
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 12.5, color: 'var(--accent-amber)', marginBottom: 6 }}>
                        ✨ 闪光形态 16 色板 (点击色块微调闪光色)
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, minmax(0, 1fr))', gap: 6 }}>
                        {pkmnSet.shinyPal.map((c, idx) => (
                          <label
                            key={idx}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              gap: 2,
                              fontSize: 10.5,
                              cursor: idx === 0 ? 'default' : 'pointer',
                            }}
                          >
                            <input
                              type="color"
                              disabled={idx === 0}
                              value={rgbToHex(c)}
                              onChange={(e) => {
                                const snapped = snapGbaRgb(...hexToRgb(e.target.value));
                                setPkmnSet((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        shinyPal: prev.shinyPal.map((old, i) => (i === idx ? snapped : old)),
                                        shinyPalDirty: true,
                                      }
                                    : null
                                );
                                setPkmnUnsaved(true);
                              }}
                              style={{
                                width: '100%',
                                height: 28,
                                border: '1px solid hsla(38, 92%, 56%, 0.5)',
                                borderRadius: 4,
                                padding: 0,
                                background: 'transparent',
                                opacity: idx === 0 ? 0.35 : 1,
                              }}
                            />
                            <span className="mono">{idx === 0 ? '透0' : `#${idx}`}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Bottom Save Button */}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    className="btn btn-primary"
                    id="btn-save-pokemon-sprite"
                    style={{ height: 38, padding: '0 18px' }}
                    onClick={handleSavePokemonSet}
                  >
                    <CheckCircle2 size={15} />
                    {pkmnUnsaved
                      ? '保存此宝可梦贴图并立刻生效 (写入ROM并待源码合体)'
                      : '应用此宝可梦贴图到 ROM 与工程'}
                  </button>
                </div>
              </div>
            )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
