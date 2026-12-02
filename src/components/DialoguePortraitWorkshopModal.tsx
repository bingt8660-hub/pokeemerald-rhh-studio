import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Code2,
  Copy,
  Crosshair,
  Download,
  FlipHorizontal2,
  Globe,
  Image as ImageIcon,
  Link2,
  Map as MapIcon,
  MapPin,
  RotateCcw,
  ScrollText,
  Search,
  Sparkles,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { npcBitmapToCanvas, renderMetatileAtlas, unpackBlock } from '../rom/canvasRenderer';
import { findUnsupportedGbaChars, isStudioChineseLoaded } from '../rom/chineseCharmap';
import { b64ToUint8, uint8ToB64 } from '../rom/globalBackup';
import { getObjGfxCnLabel } from '../rom/i18nCn';
import type { RhhRomEngine } from '../rom/rhhRomEngine';
import {
  decodeImageFileToRgba,
  exportIndexedSheetToPngBlob,
  fitRgbaToCanvas,
  quantizeRgbaToIndexed16,
  renderIndexedToRgba,
  snapGbaRgb,
} from '../rom/spriteCodec';
import type {
  DialoguePortraitEntry,
  DialoguePortraitSide,
  EditableMapState,
  ObjectEventData,
  RgbColor,
  RhhManifest,
  StudioUiDefaultsCatalog,
  StudioUiThemePatch,
} from '../rom/types';

export interface PortraitWorkshopTargetNpc {
  mapGroup: number;
  mapNum: number;
  localId: number;
  npcIndex: number;
  graphicsId: number;
  mapLabel: string;
}

export interface DialoguePortraitWorkshopModalProps {
  manifest: RhhManifest;
  activeMap: EditableMapState;
  engine?: RhhRomEngine;
  initialTargetNpc?: PortraitWorkshopTargetNpc | null;
  uiDefaults: StudioUiDefaultsCatalog | null;
  uiTheme: StudioUiThemePatch;
  portraits: Record<number, DialoguePortraitEntry>; // key: slotId (1..24)
  onSavePortrait: (entry: DialoguePortraitEntry) => void;
  onDeletePortrait: (slotId: number) => void;
  onOpenSourceIde: (filePath: string, searchQuery?: string) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

const TOTAL_SLOTS = 24;
const PORTRAIT_W = 64;
const PORTRAIT_H = 64;
const PORTRAIT_PIXELS_LEN = PORTRAIT_W * PORTRAIT_H;

const GBA_W = 240;
const GBA_H = 160;
const PREVIEW_SCALE = 2;
const ARROW_OFFSETS = [0, 1, 2, 1];
const MAX_RAW_DIM = 768;

type SlotFilterMode = 'all' | 'enabled' | 'active_map';
type MatteMode = 'alpha' | 'corners';
type FitMode = 'bottom' | 'center' | 'cover';
type ScaleStyle = 'nearest' | 'smooth';
type BindMode = 'exact_npc' | 'npc' | 'script';

interface RawUploadImage {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  fileName: string;
}

interface PortraitDraft {
  slotId: number;
  enabled: boolean;
  speakerName: string;
  bindMode: BindMode;
  boundGraphicsId: number | null;
  boundGraphicsMacro?: string;
  boundMapGroup: number | null;
  boundMapNum: number | null;
  boundLocalId: number | null;
  boundMapLabel?: string;
  side: DialoguePortraitSide;
  hFlip: boolean;
  yOffset: number;
  hasPortrait: boolean;
  pixels: Uint8Array | null;
  palette: RgbColor[] | null;
}

interface DialogueThemeColors {
  id: number;
  nameZh: string;
  bg: string;
  borderOuter: string;
  borderInner: string;
  innerTrim: string;
  text: string;
  shadow: string;
  accent: string;
  isDark: boolean;
}

interface BuiltinPresetPortrait {
  key: string;
  title: string;
  tag: string;
  suggestedName: string;
  sampleLine: string;
  pixels: Uint8Array;
  palette: RgbColor[];
}

interface GfxCatalogOption {
  id: number;
  name: string;
  label: string;
  shortLabel: string;
  isCustom: boolean;
}

const FALLBACK_DIALOGUE_THEMES: DialogueThemeColors[] = [
  {
    id: 0,
    nameZh: '经典丰缘绿',
    bg: '#F8F8F8',
    borderOuter: '#48A878',
    borderInner: '#98E0B8',
    innerTrim: '#306858',
    text: '#484850',
    shadow: '#C8D0D8',
    accent: '#28B870',
    isDark: false,
  },
  {
    id: 1,
    nameZh: '剑盾黑曜鎏金',
    bg: '#182028',
    borderOuter: '#D0A030',
    borderInner: '#F8D868',
    innerTrim: '#685020',
    text: '#F8F8F0',
    shadow: '#10141C',
    accent: '#F8C838',
    isDark: true,
  },
  {
    id: 2,
    nameZh: '翡翠赛博霓虹',
    bg: '#102628',
    borderOuter: '#20D0A0',
    borderInner: '#78F8D8',
    innerTrim: '#187060',
    text: '#E8FFF8',
    shadow: '#081818',
    accent: '#30F0B8',
    isDark: true,
  },
  {
    id: 3,
    nameZh: '晴空现代蔚蓝',
    bg: '#F8FCFF',
    borderOuter: '#3888E8',
    borderInner: '#90C8F8',
    innerTrim: '#205090',
    text: '#283850',
    shadow: '#C0D4E8',
    accent: '#3090F8',
    isDark: false,
  },
];

const QUICK_SAMPLE_LINES = [
  '你好呀！今天的冒险就从这里开始吧！',
  '喵呜~ 无边框透明立绘配铭牌，太帅啦！',
  '前方的道路充满挑战，准备好出发了吗？',
  '给你一枚徽章，去挑战宝可梦联盟吧！',
];

function rgbToHex(c: RgbColor): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(c[0])}${h(c[1])}${h(c[2])}`;
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 128;
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return r * 0.299 + g * 0.587 + b * 0.114;
}

function decodePortraitPixels(b64?: string): Uint8Array | null {
  if (!b64) return null;
  try {
    const raw = b64ToUint8(b64);
    if (raw.length === PORTRAIT_PIXELS_LEN) return raw;
  } catch {
    return null;
  }
  return null;
}

function normalizePalette16(pal?: RgbColor[]): RgbColor[] | null {
  if (!pal || pal.length === 0) return null;
  return Array.from({ length: 16 }, (_, i) => {
    const c = pal[i] || (i === 0 ? [115, 197, 164] : [0, 0, 0]);
    return [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0] as RgbColor;
  });
}

function getShortObjGfxLabel(id: number, macro: string): string {
  const key = macro.replace(/^OBJ_EVENT_GFX_/, '');
  const customM = /^STUDIO_CUSTOM_(\d+)$/.exec(key);
  if (customM) return `原创角色 #${customM[1]}`;
  const full = getObjGfxCnLabel(id, macro).replace(/^#\d+\s+/, '');
  // Shorten verbose trailing parentheticals for compact badges
  return full.replace(/\s*\([^)]*\)$/, '').trim() || key;
}

// ==================== 4 BUILT-IN 64x64 TRANSPARENT PIXEL PORTRAIT PRESETS ====================

class PixelArtBuilder64 {
  public readonly pixels = new Uint8Array(PORTRAIT_PIXELS_LEN);

  public px(x: number, y: number, c: number) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= PORTRAIT_W || iy < 0 || iy >= PORTRAIT_H) return;
    this.pixels[iy * PORTRAIT_W + ix] = c & 0x0f;
  }

  public get(x: number, y: number): number {
    if (x < 0 || x >= PORTRAIT_W || y < 0 || y >= PORTRAIT_H) return 0;
    return this.pixels[y * PORTRAIT_W + x];
  }

  public rect(x: number, y: number, w: number, h: number, c: number) {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        this.px(x + dx, y + dy, c);
      }
    }
  }

  public ellipse(cx: number, cy: number, rx: number, ry: number, c: number) {
    const x0 = Math.max(0, Math.floor(cx - rx - 1));
    const x1 = Math.min(PORTRAIT_W - 1, Math.ceil(cx + rx + 1));
    const y0 = Math.max(0, Math.floor(cy - ry - 1));
    const y1 = Math.min(PORTRAIT_H - 1, Math.ceil(cy + ry + 1));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        if (nx * nx + ny * ny <= 1) {
          this.pixels[y * PORTRAIT_W + x] = c & 0x0f;
        }
      }
    }
  }

  public tri(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    x3: number,
    y3: number,
    c: number
  ) {
    const minX = Math.max(0, Math.floor(Math.min(x1, x2, x3)));
    const maxX = Math.min(PORTRAIT_W - 1, Math.ceil(Math.max(x1, x2, x3)));
    const minY = Math.max(0, Math.floor(Math.min(y1, y2, y3)));
    const maxY = Math.min(PORTRAIT_H - 1, Math.ceil(Math.max(y1, y2, y3)));
    const sign = (px: number, py: number, ax: number, ay: number, bx: number, by: number) =>
      (px - bx) * (ay - by) - (ax - bx) * (py - by);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const d1 = sign(x, y, x1, y1, x2, y2);
        const d2 = sign(x, y, x2, y2, x3, y3);
        const d3 = sign(x, y, x3, y3, x1, y1);
        const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
        const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
        if (!(hasNeg && hasPos)) {
          this.pixels[y * PORTRAIT_W + x] = c & 0x0f;
        }
      }
    }
  }

  public line(x0: number, y0: number, x1: number, y1: number, c: number) {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      this.px(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, c);
    }
  }

  public addOutline(outlineColor: number) {
    const copy = new Uint8Array(this.pixels);
    for (let y = 0; y < PORTRAIT_H; y++) {
      for (let x = 0; x < PORTRAIT_W; x++) {
        if (copy[y * PORTRAIT_W + x] !== 0) continue;
        const touches =
          (x > 0 && copy[y * PORTRAIT_W + (x - 1)] !== 0) ||
          (x + 1 < PORTRAIT_W && copy[y * PORTRAIT_W + (x + 1)] !== 0) ||
          (y > 0 && copy[(y - 1) * PORTRAIT_W + x] !== 0) ||
          (y + 1 < PORTRAIT_H && copy[(y + 1) * PORTRAIT_W + x] !== 0);
        if (touches) {
          this.pixels[y * PORTRAIT_W + x] = outlineColor & 0x0f;
        }
      }
    }
  }
}

function makeSnappedPalette(raw: RgbColor[]): RgbColor[] {
  const out: RgbColor[] = [];
  for (let i = 0; i < 16; i++) {
    const c = raw[i] || [0, 0, 0];
    out.push(i === 0 ? [115, 197, 164] : snapGbaRgb(c[0], c[1], c[2]));
  }
  return out;
}

function drawAnimeEyes(
  b: PixelArtBuilder64,
  leftX: number,
  rightX: number,
  y: number,
  opts: {
    outline: number;
    sclera: number;
    irisDark: number;
    irisBright: number;
    blush?: number;
    sharp?: boolean;
  }
) {
  const drawOne = (ex: number, isRight: boolean) => {
    // Upper lash
    b.rect(ex, y, 6, 1, opts.outline);
    if (!opts.sharp) {
      b.px(isRight ? ex + 5 : ex, y + 1, opts.outline);
    }
    // Sclera & iris
    b.rect(ex + 1, y + 1, 4, 4, opts.sclera);
    b.rect(ex + 1, y + 1, 4, 4, opts.irisDark);
    b.rect(ex + 2, y + 2, 2, 3, opts.irisBright);
    // Pupil center
    b.rect(ex + 2, y + 2, 2, 2, opts.outline);
    // Bright iris lower crescent
    b.rect(ex + 2, y + 4, 2, 1, opts.irisBright);
    // Crisp white specular highlights
    b.px(ex + 1, y + 1, opts.sclera);
    b.px(ex + 2, y + 1, opts.sclera);
    b.px(ex + 4, y + 3, opts.sclera);
    // Outer sclera sliver
    if (isRight) {
      b.rect(ex + 5, y + 2, 1, 2, opts.sclera);
    } else {
      b.rect(ex, y + 2, 1, 2, opts.sclera);
    }
  };
  drawOne(leftX, false);
  drawOne(rightX, true);
  if (opts.blush !== undefined) {
    b.rect(leftX - 1, y + 6, 3, 1, opts.blush);
    b.rect(rightX + 4, y + 6, 3, 1, opts.blush);
  }
}

let cachedBuiltinPresets: BuiltinPresetPortrait[] | null = null;

function getBuiltinPortraitPresets(): BuiltinPresetPortrait[] {
  if (cachedBuiltinPresets) return cachedBuiltinPresets;

  // 1. 神秘猫猫导师 (Silver-white mystic cat sage with jade cloak, golden eyes & bell)
  const cat = new PixelArtBuilder64();
  const catPal = makeSnappedPalette([
    [115, 197, 164], // 0 transparent
    [28, 30, 44],    // 1 dark outline
    [252, 248, 252], // 2 pure white fur / sparkle
    [224, 224, 236], // 3 silver-white fur
    [176, 180, 200], // 4 cool fur shadow
    [248, 168, 192], // 5 pink inner ear & blush
    [24, 72, 64],    // 6 deep jade cloak shadow
    [36, 128, 102],  // 7 mystic emerald cloak
    [76, 196, 152],  // 8 bright mint scarf highlight
    [248, 176, 40],  // 9 amber-gold eyes & bell
    [255, 236, 136], // 10 bright gold highlight
    [168, 104, 24],  // 11 warm gold shadow
    [52, 56, 84],    // 12 inner dark tunic
    [116, 236, 208], // 13 glowing rune cyan
    [216, 112, 144], // 14 deep pink
    [92, 100, 128],  // 15 slate accent
  ]);
  // Shoulders & mystic emerald cloak (flush bottom at y=63)
  cat.ellipse(32, 60, 22, 16, 6);
  cat.ellipse(32, 61, 19, 14, 7);
  cat.ellipse(32, 63, 12, 11, 12);
  // Cloak folds & rune trim
  cat.line(18, 52, 14, 63, 8);
  cat.line(46, 52, 50, 63, 8);
  cat.line(23, 55, 22, 63, 6);
  cat.line(41, 55, 42, 63, 6);
  cat.rect(24, 58, 2, 2, 13);
  cat.rect(38, 58, 2, 2, 13);
  // Fluffy cat hood / back ears
  cat.ellipse(32, 28, 17, 16, 7);
  cat.ellipse(32, 27, 16, 15, 8);
  // Pointed cat ears!
  cat.tri(14, 22, 15, 5, 27, 15, 3);
  cat.tri(50, 22, 49, 5, 37, 15, 3);
  cat.tri(16, 20, 17, 9, 24, 15, 5);
  cat.tri(48, 20, 47, 9, 40, 15, 5);
  cat.px(18, 12, 14);
  cat.px(46, 12, 14);
  // Cat face
  cat.ellipse(32, 29, 14, 12, 4);
  cat.ellipse(32, 28, 13, 11, 3);
  cat.ellipse(32, 29, 11, 9, 2);
  // Forehead tuft & mystic gem
  cat.tri(29, 16, 32, 22, 35, 16, 2);
  cat.rect(31, 18, 2, 3, 13);
  cat.px(31, 18, 2);
  // Glowing golden cat eyes
  drawAnimeEyes(cat, 22, 36, 26, {
    outline: 1,
    sclera: 2,
    irisDark: 11,
    irisBright: 9,
    blush: 5,
  });
  cat.px(24, 30, 10);
  cat.px(38, 30, 10);
  // Tiny pink nose + cute :3 mouth
  cat.rect(31, 32, 2, 1, 14);
  cat.px(30, 34, 1);
  cat.px(31, 35, 1);
  cat.px(32, 34, 1);
  cat.px(33, 35, 1);
  cat.px(34, 34, 1);
  // Whiskers
  cat.line(16, 31, 20, 32, 4);
  cat.line(16, 34, 20, 34, 4);
  cat.line(44, 32, 48, 31, 4);
  cat.line(44, 34, 48, 34, 4);
  // Emerald mystic scarf + golden bell
  cat.ellipse(32, 45, 16, 6, 6);
  cat.ellipse(32, 44, 15, 5, 7);
  cat.rect(20, 42, 24, 2, 8);
  cat.tri(37, 46, 46, 48, 43, 60, 7);
  cat.line(40, 48, 43, 58, 8);
  // Golden bell at collar
  cat.ellipse(32, 49, 4, 4, 11);
  cat.ellipse(32, 48, 3, 3, 9);
  cat.px(31, 47, 10);
  cat.rect(30, 49, 4, 1, 11);
  cat.px(32, 50, 1);
  cat.addOutline(1);
  // Floating tiny magic sparkles (borderless!)
  cat.px(10, 18, 13);
  cat.px(9, 19, 2);
  cat.px(11, 19, 2);
  cat.px(10, 20, 13);
  cat.px(54, 24, 10);
  cat.px(53, 25, 2);
  cat.px(55, 25, 2);
  cat.px(54, 26, 10);

  // 2. 红发冒险少女 (Crimson-haired Hoenn adventurer girl with bandana & bright green eyes)
  const girl = new PixelArtBuilder64();
  const girlPal = makeSnappedPalette([
    [115, 197, 164], // 0 transparent
    [40, 24, 32],    // 1 warm dark outline
    [255, 224, 196], // 2 bright skin
    [240, 196, 164], // 3 skin mid/shadow
    [248, 140, 148], // 4 rosy blush / mouth
    [144, 24, 44],   // 5 deep crimson hair shadow
    [208, 48, 64],   // 6 crimson hair base
    [248, 96, 104],  // 7 bright coral-red hair
    [255, 168, 160], // 8 hair specular highlight
    [248, 252, 255], // 9 crisp white bandana / eye shine
    [188, 204, 220], // 10 white cloth shadow
    [24, 128, 80],   // 11 emerald eyes / badge
    [72, 216, 136],  // 12 bright emerald eye gleam
    [44, 56, 88],    // 13 backpack straps / dark collar
    [248, 196, 64],  // 14 golden jacket trim
    [232, 80, 72],   // 15 adventure jacket coral
  ]);
  // Back crimson hair + bouncy side ponytail
  girl.ellipse(32, 29, 17, 18, 5);
  girl.ellipse(48, 28, 7, 11, 5);
  girl.ellipse(47, 26, 6, 9, 6);
  girl.ellipse(46, 24, 3, 5, 7);
  // Shoulders & coral-white adventure jacket
  girl.ellipse(32, 61, 20, 15, 15);
  girl.ellipse(32, 62, 16, 14, 9);
  girl.rect(28, 48, 8, 16, 10);
  girl.rect(31, 49, 2, 15, 14); // golden zipper
  // Backpack straps
  girl.rect(18, 49, 4, 15, 13);
  girl.rect(42, 49, 4, 15, 13);
  girl.rect(19, 55, 2, 2, 14);
  girl.rect(43, 55, 2, 2, 14);
  // Jacket collar
  girl.tri(24, 46, 28, 52, 21, 52, 15);
  girl.tri(40, 46, 36, 52, 43, 52, 15);
  // Neck & chin shadow
  girl.rect(29, 40, 6, 8, 3);
  girl.rect(30, 42, 4, 6, 2);
  // Face
  girl.ellipse(32, 29, 12, 13, 3);
  girl.ellipse(32, 28, 11, 12, 2);
  // Side hair locks framing cheeks
  girl.tri(17, 20, 21, 20, 18, 45, 5);
  girl.tri(18, 22, 21, 22, 20, 42, 6);
  girl.tri(43, 20, 47, 20, 46, 45, 5);
  girl.tri(43, 22, 46, 22, 44, 42, 6);
  // Top crimson hair crown
  girl.ellipse(32, 17, 15, 10, 6);
  girl.ellipse(31, 15, 13, 7, 7);
  girl.rect(24, 12, 14, 2, 8);
  // White adventurer bandana with emerald emblem
  girl.ellipse(32, 17, 14, 4, 10);
  girl.ellipse(32, 16, 14, 3, 9);
  girl.ellipse(32, 16, 3, 2, 11);
  girl.px(32, 15, 12);
  // Ribbon knot on left side
  girl.tri(18, 15, 11, 10, 14, 19, 9);
  girl.tri(18, 17, 12, 21, 16, 24, 10);
  // Front layered bangs over forehead
  girl.tri(20, 17, 25, 17, 22, 25, 6);
  girl.tri(25, 17, 32, 17, 29, 25, 7);
  girl.tri(32, 17, 39, 17, 35, 24, 6);
  girl.tri(38, 17, 44, 17, 42, 25, 7);
  girl.px(28, 20, 8);
  girl.px(35, 19, 8);
  // Energetic emerald eyes + cheerful smile
  drawAnimeEyes(girl, 22, 36, 26, {
    outline: 1,
    sclera: 9,
    irisDark: 11,
    irisBright: 12,
    blush: 4,
  });
  girl.px(32, 32, 3); // cute nose dot
  // Cheerful smile
  girl.rect(29, 35, 6, 1, 1);
  girl.rect(30, 36, 4, 2, 4);
  girl.rect(31, 36, 2, 1, 9);
  girl.addOutline(1);

  // 3. 银发冠军青年 (Cool silver-blue haired champion with high-collar navy coat & crimson cravat)
  const champ = new PixelArtBuilder64();
  const champPal = makeSnappedPalette([
    [115, 197, 164], // 0 transparent
    [20, 24, 40],    // 1 midnight outline
    [250, 224, 200], // 2 fair skin
    [224, 188, 164], // 3 skin shadow
    [76, 96, 124],   // 4 steel-silver hair dark
    [136, 164, 196], // 5 silver-blue hair mid
    [196, 218, 240], // 6 silver hair bright
    [244, 250, 255], // 7 crisp shine / white shirt
    [28, 40, 68],    // 8 midnight coat dark
    [48, 68, 112],   // 9 navy coat base
    [88, 116, 168],  // 10 coat lapel highlight
    [32, 104, 216],  // 11 sapphire eye dark
    [96, 184, 255],  // 12 sapphire eye gleam
    [176, 28, 52],   // 13 crimson cravat dark
    [232, 68, 84],   // 14 crimson cravat bright
    [248, 208, 88],  // 15 gold champion pin
  ]);
  // Broad sharp coat shoulders (flush bottom at y=63)
  champ.ellipse(32, 62, 23, 17, 8);
  champ.ellipse(32, 63, 21, 15, 9);
  // High upturned champion collar
  champ.tri(16, 47, 25, 43, 26, 56, 8);
  champ.tri(48, 47, 39, 43, 38, 56, 8);
  champ.line(18, 47, 25, 56, 10);
  champ.line(46, 47, 39, 56, 10);
  // Lapels & silver trim
  champ.tri(24, 49, 32, 62, 19, 63, 10);
  champ.tri(40, 49, 32, 62, 45, 63, 10);
  champ.tri(25, 51, 32, 62, 21, 63, 9);
  champ.tri(39, 51, 32, 62, 43, 63, 9);
  // White shirt V + crimson cravat + gold champion pin
  champ.tri(27, 47, 37, 47, 32, 60, 7);
  champ.tri(29, 49, 35, 49, 32, 59, 13);
  champ.tri(30, 50, 34, 50, 32, 57, 14);
  champ.rect(31, 51, 2, 2, 15);
  champ.px(31, 51, 7);
  // Metallic shoulder pins
  champ.rect(20, 56, 3, 2, 15);
  champ.rect(41, 56, 3, 2, 15);
  // Neck & angular jawline
  champ.rect(28, 40, 8, 9, 3);
  champ.rect(29, 41, 6, 7, 2);
  // Back spiky silver hair
  champ.ellipse(32, 24, 16, 15, 4);
  champ.tri(14, 24, 19, 14, 19, 34, 4);
  champ.tri(50, 24, 45, 14, 45, 34, 4);
  // Face
  champ.ellipse(32, 29, 11, 12, 3);
  champ.ellipse(32, 28, 10, 11, 2);
  champ.tri(26, 37, 38, 37, 32, 42, 2);
  // Swept silver hair crown & asymmetric bangs
  champ.ellipse(32, 15, 15, 9, 5);
  champ.ellipse(31, 13, 13, 6, 6);
  champ.rect(24, 10, 13, 2, 7);
  // Spiky hair locks
  champ.tri(17, 16, 23, 15, 19, 28, 5);
  champ.tri(22, 15, 30, 14, 25, 25, 6);
  champ.tri(29, 14, 38, 15, 33, 27, 6);
  champ.tri(31, 15, 35, 15, 33, 25, 7);
  champ.tri(38, 15, 46, 17, 45, 28, 5);
  // Sharp confident eyebrows
  champ.line(22, 24, 28, 25, 4);
  champ.line(36, 25, 42, 24, 4);
  // Sharp sapphire eyes
  drawAnimeEyes(champ, 22, 36, 26, {
    outline: 1,
    sclera: 7,
    irisDark: 11,
    irisBright: 12,
    sharp: true,
  });
  champ.px(32, 33, 3);
  // Cool confident smirk
  champ.line(29, 36, 34, 36, 1);
  champ.px(35, 35, 1);
  champ.addOutline(1);

  // 4. 元气博士 (Warm friendly professor with glasses, tousled brown hair & crisp white lab coat)
  const prof = new PixelArtBuilder64();
  const profPal = makeSnappedPalette([
    [115, 197, 164], // 0 transparent
    [36, 28, 28],    // 1 warm outline
    [252, 220, 190], // 2 warm skin
    [224, 180, 148], // 3 skin shadow
    [84, 48, 28],    // 4 chestnut hair dark
    [136, 80, 44],   // 5 chestnut hair base
    [184, 118, 68],  // 6 chestnut hair light
    [224, 164, 108], // 7 hair highlight
    [248, 252, 255], // 8 crisp lab coat white
    [200, 214, 226], // 9 lab coat shadow
    [28, 128, 116],  // 10 teal polo shirt dark
    [56, 184, 160],  // 11 teal polo shirt bright
    [56, 72, 92],    // 12 glasses rim slate
    [192, 240, 255], // 13 glasses cyan lens tint
    [232, 72, 72],   // 14 pocket pen red / mouth
    [248, 160, 148], // 15 warm blush
  ]);
  // Lab coat torso (flush bottom at y=63)
  prof.ellipse(32, 62, 22, 16, 9);
  prof.ellipse(32, 63, 21, 15, 8);
  // Inner teal polo shirt V
  prof.tri(24, 46, 40, 46, 32, 63, 10);
  prof.tri(26, 47, 38, 47, 32, 61, 11);
  // Crisp lab coat lapels
  prof.tri(24, 46, 29, 62, 19, 58, 9);
  prof.tri(40, 46, 35, 62, 45, 58, 9);
  prof.tri(24, 47, 28, 60, 20, 56, 8);
  prof.tri(40, 47, 36, 60, 44, 56, 8);
  // Pocket + pens
  prof.rect(38, 56, 8, 6, 9);
  prof.rect(39, 57, 6, 5, 8);
  prof.rect(40, 53, 2, 4, 14);
  prof.rect(43, 54, 2, 3, 10);
  // Neck
  prof.rect(28, 40, 8, 8, 3);
  prof.rect(29, 41, 6, 6, 2);
  // Tousled chestnut back hair
  prof.ellipse(32, 22, 16, 14, 4);
  prof.tri(14, 18, 20, 11, 20, 25, 5);
  prof.tri(50, 17, 44, 11, 44, 25, 5);
  // Face
  prof.ellipse(32, 29, 12, 12, 3);
  prof.ellipse(32, 28, 11, 11, 2);
  // Tousled hair crown & bangs
  prof.ellipse(32, 14, 15, 8, 5);
  prof.ellipse(31, 12, 13, 6, 6);
  prof.rect(25, 10, 11, 2, 7);
  prof.tri(20, 15, 26, 15, 22, 23, 5);
  prof.tri(26, 14, 33, 14, 30, 22, 6);
  prof.tri(33, 14, 40, 15, 36, 22, 5);
  prof.tri(39, 15, 45, 17, 43, 24, 6);
  // Friendly eyebrows
  prof.line(22, 23, 27, 22, 4);
  prof.line(37, 22, 42, 23, 4);
  // Round tinted glasses with smiling eyes inside
  prof.rect(21, 25, 8, 7, 12);
  prof.rect(35, 25, 8, 7, 12);
  prof.rect(29, 27, 6, 1, 12); // bridge
  prof.rect(22, 26, 6, 5, 13);
  prof.rect(36, 26, 6, 5, 13);
  // Smiling warm eyes behind lenses
  prof.rect(23, 27, 4, 3, 1);
  prof.rect(37, 27, 4, 3, 1);
  prof.px(24, 27, 8);
  prof.px(38, 27, 8);
  // Diagonal white glass shine
  prof.px(22, 26, 8);
  prof.px(27, 30, 8);
  prof.px(36, 26, 8);
  prof.px(41, 30, 8);
  // Warm rosy cheeks + big friendly smile
  prof.rect(21, 33, 3, 1, 15);
  prof.rect(40, 33, 3, 1, 15);
  prof.px(32, 32, 3);
  prof.rect(28, 35, 8, 1, 1);
  prof.rect(29, 36, 6, 2, 14);
  prof.rect(30, 36, 4, 1, 8);
  prof.addOutline(1);

  cachedBuiltinPresets = [
    {
      key: 'cat_mentor',
      title: '神秘猫猫导师',
      tag: '奇幻萌系',
      suggestedName: '猫猫导师',
      sampleLine: '喵呜~ 这张透明立绘直接悬浮在对话框上，帅不帅呀？',
      pixels: cat.pixels,
      palette: catPal,
    },
    {
      key: 'crimson_girl',
      title: '红发冒险少女',
      tag: '热血劲敌',
      suggestedName: '小绯',
      sampleLine: '出发吧！前方就是新的道馆和未知的宝可梦在等着我们！',
      pixels: girl.pixels,
      palette: girlPal,
    },
    {
      key: 'silver_champ',
      title: '银发冠军青年',
      tag: '高冷冠军',
      suggestedName: '星澜',
      sampleLine: '能走到这里的训练家可不多见……让我见识一下你的实力吧。',
      pixels: champ.pixels,
      palette: champPal,
    },
    {
      key: 'genki_prof',
      title: '元气博士',
      tag: '博士导师',
      suggestedName: '白杨博士',
      sampleLine: '欢迎来到宝可梦的世界！选一只最初的伙伴开启旅程吧！',
      pixels: prof.pixels,
      palette: profPal,
    },
  ];
  return cachedBuiltinPresets;
}

// ==================== SMART MATTING, AUTO-TRIM & 64x64 RESIZE PIPELINE ====================

function clampRawUploadImage(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): { rgba: Uint8ClampedArray; width: number; height: number } {
  const maxDim = Math.max(width, height);
  if (maxDim <= MAX_RAW_DIM) return { rgba, width, height };
  const scale = MAX_RAW_DIM / maxDim;
  const nw = Math.max(1, Math.round(width * scale));
  const nh = Math.max(1, Math.round(height * scale));
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = width;
  srcCanvas.height = height;
  const sCtx = srcCanvas.getContext('2d');
  if (!sCtx) return { rgba, width, height };
  sCtx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);

  const dstCanvas = document.createElement('canvas');
  dstCanvas.width = nw;
  dstCanvas.height = nh;
  const dCtx = dstCanvas.getContext('2d');
  if (!dCtx) return { rgba, width, height };
  dCtx.imageSmoothingEnabled = true;
  dCtx.imageSmoothingQuality = 'high';
  dCtx.drawImage(srcCanvas, 0, 0, nw, nh);
  return { rgba: dCtx.getImageData(0, 0, nw, nh).data, width: nw, height: nh };
}

function removeCornerBackground(
  srcRgba: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(srcRgba);
  if (width <= 0 || height <= 0) return out;

  const corners: [number, number][] = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
  ];
  const seeds: [number, number, number][] = [];
  for (const [cx, cy] of corners) {
    const off = (cy * width + cx) * 4;
    if (out[off + 3] >= 128) {
      seeds.push([out[off], out[off + 1], out[off + 2]]);
    }
  }
  if (seeds.length === 0) return out;

  const tolSq = tolerance * tolerance * 3;
  const matchesSeed = (off: number): boolean => {
    if (out[off + 3] < 128) return true;
    const r = out[off];
    const g = out[off + 1];
    const b = out[off + 2];
    for (let i = 0; i < seeds.length; i++) {
      const dr = r - seeds[i][0];
      const dg = g - seeds[i][1];
      const db = b - seeds[i][2];
      if (dr * dr + dg * dg + db * db <= tolSq) return true;
    }
    return false;
  };

  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  const tryPush = (x: number, y: number) => {
    const idx = y * width + x;
    if (visited[idx]) return;
    if (!matchesSeed(idx * 4)) return;
    visited[idx] = 1;
    queue[tail++] = idx;
  };

  for (let x = 0; x < width; x++) {
    tryPush(x, 0);
    tryPush(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    tryPush(0, y);
    tryPush(width - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    out[idx * 4 + 3] = 0;
    const x = idx % width;
    const y = (idx - x) / width;
    if (x > 0) tryPush(x - 1, y);
    if (x + 1 < width) tryPush(x + 1, y);
    if (y > 0) tryPush(x, y - 1);
    if (y + 1 < height) tryPush(x, y + 1);
  }

  return out;
}

function trimTransparentMargins(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): { rgba: Uint8ClampedArray; width: number; height: number } {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] >= 128) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return { rgba, width, height };
  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  if (cw === width && ch === height) return { rgba, width, height };
  const out = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const sStart = ((minY + y) * width + minX) * 4;
    out.set(rgba.subarray(sStart, sStart + cw * 4), y * cw * 4);
  }
  return { rgba: out, width: cw, height: ch };
}

function resizeRgbaCoverNearest(
  srcRgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  if (srcW <= 0 || srcH <= 0) return out;
  const scale = Math.max(dstW / srcW, dstH / srcH);
  const drawW = Math.max(1, Math.round(srcW * scale));
  const drawH = Math.max(1, Math.round(srcH * scale));
  const offX = Math.floor((dstW - drawW) / 2);
  const offY = Math.floor((dstH - drawH) * 0.18); // slight top bias to protect character's head

  for (let dy = 0; dy < dstH; dy++) {
    const ry = dy - offY;
    if (ry < 0 || ry >= drawH) continue;
    const sy = Math.min(srcH - 1, Math.floor((ry * srcH) / drawH));
    for (let dx = 0; dx < dstW; dx++) {
      const rx = dx - offX;
      if (rx < 0 || rx >= drawW) continue;
      const sx = Math.min(srcW - 1, Math.floor((rx * srcW) / drawW));
      const sOff = (sy * srcW + sx) * 4;
      const dOff = (dy * dstW + dx) * 4;
      out[dOff] = srcRgba[sOff];
      out[dOff + 1] = srcRgba[sOff + 1];
      out[dOff + 2] = srcRgba[sOff + 2];
      out[dOff + 3] = srcRgba[sOff + 3];
    }
  }
  return out;
}

function resizeRgbaSmooth(
  srcRgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  fitMode: FitMode
): Uint8ClampedArray {
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const sCtx = srcCanvas.getContext('2d');
  if (!sCtx) return fitRgbaToCanvas(srcRgba, srcW, srcH, dstW, dstH, fitMode === 'bottom');
  sCtx.putImageData(new ImageData(new Uint8ClampedArray(srcRgba), srcW, srcH), 0, 0);

  const dstCanvas = document.createElement('canvas');
  dstCanvas.width = dstW;
  dstCanvas.height = dstH;
  const dCtx = dstCanvas.getContext('2d');
  if (!dCtx) return fitRgbaToCanvas(srcRgba, srcW, srcH, dstW, dstH, fitMode === 'bottom');

  dCtx.clearRect(0, 0, dstW, dstH);
  dCtx.imageSmoothingEnabled = true;
  dCtx.imageSmoothingQuality = 'high';

  const scale =
    fitMode === 'cover'
      ? Math.max(dstW / srcW, dstH / srcH)
      : Math.min(dstW / srcW, dstH / srcH);
  const drawW = Math.max(1, Math.round(srcW * scale));
  const drawH = Math.max(1, Math.round(srcH * scale));
  const offX = Math.floor((dstW - drawW) / 2);
  const offY =
    fitMode === 'bottom'
      ? dstH - drawH
      : fitMode === 'cover'
        ? Math.floor((dstH - drawH) * 0.18)
        : Math.floor((dstH - drawH) / 2);

  dCtx.drawImage(srcCanvas, offX, offY, drawW, drawH);
  const out = dCtx.getImageData(0, 0, dstW, dstH).data;
  // Crisp GBA 1-bit transparency threshold so transparent edges have no foggy halo
  for (let i = 0; i < dstW * dstH; i++) {
    const off = i * 4;
    if (out[off + 3] < 128) {
      out[off + 3] = 0;
    } else {
      out[off + 3] = 255;
    }
  }
  return out;
}

function processRawPortraitToGba64(
  raw: RawUploadImage,
  opts: {
    matteMode: MatteMode;
    matteTolerance: number;
    fitMode: FitMode;
    scaleStyle: ScaleStyle;
    autoTrim: boolean;
  }
): { pixels: Uint8Array; palette: RgbColor[] } {
  let workingRgba = raw.rgba;
  let w = raw.width;
  let h = raw.height;

  if (opts.matteMode === 'corners') {
    workingRgba = removeCornerBackground(workingRgba, w, h, opts.matteTolerance);
  }
  if (opts.autoTrim) {
    const trimmed = trimTransparentMargins(workingRgba, w, h);
    workingRgba = trimmed.rgba;
    w = trimmed.width;
    h = trimmed.height;
  }

  let fitted64: Uint8ClampedArray;
  if (opts.scaleStyle === 'smooth') {
    fitted64 = resizeRgbaSmooth(workingRgba, w, h, PORTRAIT_W, PORTRAIT_H, opts.fitMode);
  } else if (opts.fitMode === 'cover') {
    fitted64 = resizeRgbaCoverNearest(workingRgba, w, h, PORTRAIT_W, PORTRAIT_H);
  } else {
    fitted64 = fitRgbaToCanvas(
      workingRgba,
      w,
      h,
      PORTRAIT_W,
      PORTRAIT_H,
      opts.fitMode === 'bottom'
    );
  }

  return quantizeRgbaToIndexed16(fitted64, PORTRAIT_W, PORTRAIT_H, {
    useTopLeftAsTransparent: false,
  });
}

// ==================== 240x160 GBA LIVE PREVIEW SCENE RENDERER ====================

function drawHoennPreviewBackdrop(ctx: CanvasRenderingContext2D, animTick: number) {
  // Soft Hoenn meadow grass
  ctx.fillStyle = '#7CD07C';
  ctx.fillRect(0, 0, GBA_W, GBA_H);

  // Crisp subtle 16x16 Hoenn grass tile pattern
  for (let ty = 0; ty < 10; ty++) {
    for (let tx = 0; tx < 15; tx++) {
      const gx = tx * 16;
      const gy = ty * 16;
      if ((tx + ty) % 2 === 0) {
        ctx.fillStyle = '#72C672';
        ctx.fillRect(gx + 3, gy + 4, 2, 1);
        ctx.fillRect(gx + 11, gy + 11, 2, 1);
      } else {
        ctx.fillStyle = '#8CE086';
        ctx.fillRect(gx + 6, gy + 7, 2, 1);
        ctx.fillRect(gx + 12, gy + 2, 1, 2);
      }
    }
  }

  // Sunlit sandy town path across middle & leading north
  ctx.fillStyle = '#CFB47A';
  ctx.fillRect(0, 68, GBA_W, 28);
  ctx.fillRect(108, 44, 26, 30);
  ctx.fillStyle = '#ECE2B6';
  ctx.fillRect(0, 70, GBA_W, 24);
  ctx.fillRect(110, 44, 22, 30);
  ctx.fillStyle = '#DFD09A';
  for (let px = 10; px < 230; px += 20) {
    ctx.fillRect(px, 75, 4, 2);
    ctx.fillRect(px + 8, 86, 3, 2);
  }

  // Cozy Hoenn gabled house centered in upper background (visible for both left & right portraits!)
  ctx.fillStyle = 'rgba(32, 56, 44, 0.28)';
  ctx.fillRect(93, 45, 56, 5);
  ctx.fillStyle = '#F2EAD6';
  ctx.fillRect(94, 24, 52, 23);
  ctx.fillStyle = '#DCD0B8';
  ctx.fillRect(94, 43, 52, 4);
  // Roof
  ctx.fillStyle = '#B83C3C';
  ctx.fillRect(91, 6, 58, 20);
  ctx.fillStyle = '#E0564A';
  ctx.fillRect(93, 8, 54, 14);
  ctx.fillStyle = '#F27C6C';
  ctx.fillRect(93, 10, 54, 2);
  ctx.fillRect(93, 16, 54, 2);
  ctx.fillStyle = '#8C2828';
  ctx.fillRect(91, 24, 58, 2);
  // Windows & Door
  ctx.fillStyle = '#385878';
  ctx.fillRect(99, 29, 10, 9);
  ctx.fillRect(131, 29, 10, 9);
  ctx.fillStyle = '#8ADAF8';
  ctx.fillRect(100, 30, 8, 7);
  ctx.fillRect(132, 30, 8, 7);
  ctx.fillStyle = '#EAFAFF';
  ctx.fillRect(101, 31, 3, 2);
  ctx.fillRect(133, 31, 3, 2);
  ctx.fillStyle = '#784A2A';
  ctx.fillRect(114, 31, 12, 16);
  ctx.fillStyle = '#AA6C3C';
  ctx.fillRect(116, 33, 8, 14);
  ctx.fillStyle = '#F8DA48';
  ctx.fillRect(122, 39, 2, 2);

  // Hoenn evergreen trees framing top corners
  const drawTree = (tx: number, ty: number) => {
    ctx.fillStyle = 'rgba(28, 60, 40, 0.35)';
    ctx.fillRect(tx + 2, ty + 18, 14, 5);
    ctx.fillStyle = '#1E5834';
    ctx.fillRect(tx + 1, ty + 5, 16, 14);
    ctx.fillStyle = '#2E7E46';
    ctx.fillRect(tx + 2, ty + 3, 14, 13);
    ctx.fillStyle = '#4AA65A';
    ctx.fillRect(tx + 3, ty + 2, 12, 8);
    ctx.fillStyle = '#74CC70';
    ctx.fillRect(tx + 5, ty + 3, 6, 4);
    ctx.fillStyle = '#684828';
    ctx.fillRect(tx + 7, ty + 18, 4, 4);
  };
  drawTree(10, 12);
  drawTree(34, 8);
  drawTree(188, 10);
  drawTree(212, 14);
  drawTree(64, 18);
  drawTree(160, 18);

  // Gentle wooden fence & flowers
  ctx.fillStyle = '#A87440';
  ctx.fillRect(58, 56, 26, 3);
  ctx.fillRect(156, 56, 26, 3);
  ctx.fillStyle = '#7C5028';
  ctx.fillRect(60, 54, 3, 9);
  ctx.fillRect(78, 54, 3, 9);
  ctx.fillRect(159, 54, 3, 9);
  ctx.fillRect(177, 54, 3, 9);

  const flowerShift = animTick % 2;
  const flowers: [number, number, string][] = [
    [82, 99, '#F85868'],
    [94, 103, '#F8D848'],
    [142, 100, '#F8F8F8'],
    [154, 103, '#F86878'],
    [74, 44, '#F8D848'],
    [164, 44, '#F85868'],
  ];
  for (const [fx, fy, col] of flowers) {
    ctx.fillStyle = '#388848';
    ctx.fillRect(fx + 1, fy + 3, 2, 2);
    ctx.fillStyle = col;
    ctx.fillRect(fx + flowerShift, fy, 4, 3);
    ctx.fillStyle = '#FFF8A8';
    ctx.fillRect(fx + 1 + flowerShift, fy + 1, 2, 1);
  }

  // Two cute tiny overworld sprites conversing in center road (x=104 & x=124)
  const bob = animTick % 4 === 2 ? 1 : 0;
  const drawMiniTrainer = (px: number, py: number, hatColor: string, shirtColor: string) => {
    ctx.fillStyle = 'rgba(24, 40, 32, 0.32)';
    ctx.fillRect(px + 2, py + 19, 10, 3);
    ctx.fillStyle = '#202028';
    ctx.fillRect(px + 2, py, 10, 6);
    ctx.fillStyle = hatColor;
    ctx.fillRect(px + 3, py + 1, 8, 4);
    ctx.fillStyle = '#F8D0A8';
    ctx.fillRect(px + 3, py + 5, 8, 5);
    ctx.fillStyle = '#202028';
    ctx.fillRect(px + 4, py + 7, 2, 2);
    ctx.fillRect(px + 8, py + 7, 2, 2);
    ctx.fillStyle = '#202028';
    ctx.fillRect(px + 2, py + 10, 10, 6);
    ctx.fillStyle = shirtColor;
    ctx.fillRect(px + 3, py + 10, 8, 5);
    ctx.fillStyle = '#304880';
    ctx.fillRect(px + 4, py + 15, 6, 3);
    ctx.fillStyle = '#D84040';
    ctx.fillRect(px + 4, py + 18, 2, 2);
    ctx.fillRect(px + 8, py + 18, 2, 2);
  };
  drawMiniTrainer(100, 68 + bob, '#F8F8F8', '#E04444');
  drawMiniTrainer(124, 68, '#40B880', '#4888E8');
}

function drawGbaDialogueBox1x(
  ctx: CanvasRenderingContext2D,
  theme: DialogueThemeColors
) {
  // Strictly GBA coordinates: x = 8..232 (w=224), y = 112..160 (h=48, bottom shadow to 160)
  const x = 8;
  const y = 112;
  const w = 224;
  const h = 47;

  // Soft 1px drop shadow at bottom
  ctx.fillStyle = 'rgba(10, 18, 16, 0.42)';
  ctx.fillRect(x + 2, y + h, w - 4, 1);

  // Outer pixel frame (cut 1px corners for authentic GBA rounded frame)
  ctx.fillStyle = theme.borderOuter;
  ctx.fillRect(x + 2, y, w - 4, h);
  ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
  ctx.fillRect(x, y + 2, w, h - 4);

  // Inner colored bevel frame
  ctx.fillStyle = theme.borderInner;
  ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
  ctx.fillRect(x + 3, y + 1, w - 6, h - 2);

  // Crisp inner trim outline
  ctx.fillStyle = theme.innerTrim;
  ctx.fillRect(x + 4, y + 4, w - 8, h - 8);

  // Main interior fill
  ctx.fillStyle = theme.bg;
  ctx.fillRect(x + 5, y + 5, w - 10, h - 10);

  // Subtle top highlight / bottom depth bar inside box
  ctx.fillStyle = theme.isDark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.7)';
  ctx.fillRect(x + 5, y + 5, w - 10, 2);
  ctx.fillStyle = theme.isDark ? 'rgba(0,0,0,0.22)' : 'rgba(0,0,0,0.06)';
  ctx.fillRect(x + 5, y + h - 7, w - 10, 2);

  // Tiny corner accent diamonds
  ctx.fillStyle = theme.accent;
  ctx.fillRect(x + 2, y + 2, 2, 2);
  ctx.fillRect(x + w - 4, y + 2, 2, 2);
  ctx.fillRect(x + 2, y + h - 4, 2, 2);
  ctx.fillRect(x + w - 4, y + h - 4, 2, 2);
}

function blitBorderlessPortrait1x(
  dstRgba: Uint8ClampedArray,
  pixels: Uint8Array,
  palette: RgbColor[],
  dstX: number,
  dstY: number,
  hFlip: boolean
) {
  for (let py = 0; py < PORTRAIT_H; py++) {
    const gy = dstY + py;
    if (gy < 0 || gy >= GBA_H) continue;
    for (let px = 0; px < PORTRAIT_W; px++) {
      const gx = dstX + px;
      if (gx < 0 || gx >= GBA_W) continue;
      const sx = hFlip ? PORTRAIT_W - 1 - px : px;
      const idx = pixels[py * PORTRAIT_W + sx] & 0x0f;
      if (idx === 0) continue; // 100% transparent, zero box!
      const c = palette[idx] || [0, 0, 0];
      const off = (gy * GBA_W + gx) * 4;
      dstRgba[off] = c[0];
      dstRgba[off + 1] = c[1];
      dstRgba[off + 2] = c[2];
      dstRgba[off + 3] = 255;
    }
  }
}

function wrapDialogueForPreview(text: string, maxUnitsPerLine = 26): [string, string] {
  const clean = (text || '').replace(/\r/g, '').trim();
  if (!clean) return ['你好呀！今天的冒险', '就从这里开始吧！'];
  const explicit = clean.split('\n').map((s) => s.trim()).filter(Boolean);
  const lines: string[] = [];
  for (const para of explicit) {
    let cur = '';
    let units = 0;
    for (const ch of para) {
      const u = ch.charCodeAt(0) > 0x7f ? 2 : 1;
      if (units + u > maxUnitsPerLine && cur.length > 0) {
        lines.push(cur);
        cur = ch;
        units = u;
        if (lines.length >= 2) break;
      } else {
        cur += ch;
        units += u;
      }
    }
    if (cur && lines.length < 2) lines.push(cur);
    if (lines.length >= 2) break;
  }
  return [lines[0] || '', lines[1] || ''];
}

function drawNameplate2x(
  ctx: CanvasRenderingContext2D,
  speakerName: string,
  hasPortrait: boolean,
  side: DialoguePortraitSide,
  theme: DialogueThemeColors
) {
  const trimmed = speakerName.trim();
  if (!trimmed) return;

  const nameFont = '700 17px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.save();
  ctx.font = nameFont;
  const textWidth2x = ctx.measureText(trimmed).width;
  // Convert to GBA 1x coords, add crisp horizontal padding + tiny accent pip room
  const rawGbaW = Math.ceil(textWidth2x / PREVIEW_SCALE) + 18;
  const maxGbaW = hasPortrait ? 148 : 164;
  const gbaW = Math.max(44, Math.min(maxGbaW, rawGbaW));
  const gbaH = 16; // y = 104..120 strictly!
  const gbaY = 104;

  let gbaX: number;
  if (!hasPortrait) {
    gbaX = 8; // sits flush above dialogue box left edge
  } else if (side === 'left') {
    gbaX = 72; // right beside left portrait (x=6..70)
  } else {
    gbaX = Math.max(8, 168 - gbaW); // right edge stops at x=168, beside right portrait (x=170..234)
  }

  const x = gbaX * PREVIEW_SCALE;
  const y = gbaY * PREVIEW_SCALE;
  const w = gbaW * PREVIEW_SCALE;
  const h = gbaH * PREVIEW_SCALE;
  const cut = 6; // chamfered/pill pixel corners (3 GBA px)

  const traceChamferPath = (rx: number, ry: number, rw: number, rh: number, c: number) => {
    ctx.beginPath();
    ctx.moveTo(rx + c, ry);
    ctx.lineTo(rx + rw - c, ry);
    ctx.lineTo(rx + rw, ry + c);
    ctx.lineTo(rx + rw, ry + rh - c);
    ctx.lineTo(rx + rw - c, ry + rh);
    ctx.lineTo(rx + c, ry + rh);
    ctx.lineTo(rx, ry + rh - c);
    ctx.lineTo(rx, ry + c);
    ctx.closePath();
  };

  // Subtle shadow onto dialogue box edge
  ctx.fillStyle = 'rgba(8, 14, 16, 0.36)';
  traceChamferPath(x + 2, y + 3, w, h, cut);
  ctx.fill();

  // Outer border matching field_name_box / active theme
  ctx.fillStyle = theme.borderOuter;
  traceChamferPath(x, y, w, h, cut);
  ctx.fill();

  // Inner bevel rim
  ctx.fillStyle = theme.borderInner;
  traceChamferPath(x + 2, y + 2, w - 4, h - 4, Math.max(2, cut - 2));
  ctx.fill();

  // Inner capsule background
  ctx.fillStyle = theme.innerTrim;
  traceChamferPath(x + 4, y + 4, w - 8, h - 8, Math.max(2, cut - 3));
  ctx.fill();

  ctx.fillStyle = theme.bg;
  traceChamferPath(x + 6, y + 6, w - 12, h - 12, 2);
  ctx.fill();

  // Accent bar on the side closest to the portrait (or left side when no portrait)
  ctx.fillStyle = theme.accent;
  if (hasPortrait && side === 'right') {
    ctx.fillRect(x + w - 10, y + 8, 4, h - 16);
  } else {
    ctx.fillRect(x + 6, y + 8, 4, h - 16);
  }

  // Centered speaker name text with crisp GBA drop shadow
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 8, y + 4, w - 16, h - 8);
  ctx.clip();

  const availW = w - 20;
  let fontPx = 17;
  if (textWidth2x > availW && textWidth2x > 0) {
    fontPx = Math.max(12, Math.floor((17 * availW) / textWidth2x));
  }
  ctx.font = `700 ${fontPx}px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const centerX = x + w / 2 + (hasPortrait && side === 'right' ? -1 : 1);
  const centerY = y + h / 2 + 1;

  ctx.fillStyle = theme.shadow;
  ctx.fillText(trimmed, centerX + 2, centerY + 2);
  ctx.fillStyle = theme.text;
  ctx.fillText(trimmed, centerX, centerY);
  ctx.restore();
  ctx.restore();
}

// ==================== LIGHTWEIGHT TRANSPARENT PORTRAIT THUMBNAIL ====================

interface PortraitThumbCanvasProps {
  pixels: Uint8Array;
  palette: RgbColor[];
  displaySize: number;
  hFlip?: boolean;
}

const PortraitThumbCanvas: React.FC<PortraitThumbCanvasProps> = React.memo(
  ({ pixels, palette, displaySize, hFlip = false }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = PORTRAIT_W;
      canvas.height = PORTRAIT_H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const rgba = renderIndexedToRgba(pixels, PORTRAIT_W, PORTRAIT_H, palette, {
        flipX: hFlip,
        showBgColor: false,
      });
      ctx.clearRect(0, 0, PORTRAIT_W, PORTRAIT_H);
      ctx.putImageData(
        new ImageData(new Uint8ClampedArray(rgba), PORTRAIT_W, PORTRAIT_H),
        0,
        0
      );
    }, [pixels, palette, hFlip]);

    return (
      <canvas
        ref={canvasRef}
        className="pixelated"
        style={{
          width: displaySize,
          height: displaySize,
          display: 'block',
          flexShrink: 0,
        }}
      />
    );
  }
);

// ==================== v7.1: EXACT MAP NPC HELPERS & INTERACTIVE MINIMAP PICKER ====================

function isExactNpcBound(entry?: {
  boundMapGroup?: number | null;
  boundMapNum?: number | null;
  boundLocalId?: number | null;
} | null): entry is { boundMapGroup: number; boundMapNum: number; boundLocalId: number } {
  return (
    entry != null &&
    typeof entry.boundMapGroup === 'number' &&
    typeof entry.boundMapNum === 'number' &&
    typeof entry.boundLocalId === 'number'
  );
}

function getEffectiveNpcLocalId(ev: ObjectEventData, index: number): number {
  return ev.localId >= 1 && ev.localId <= 255 ? ev.localId : Math.max(1, Math.min(255, index + 1));
}

function lookupMapLabelInManifest(manifest: RhhManifest, group: number, num: number): string {
  const grp = manifest.groups.find((g) => g.index === group);
  const mp = grp?.maps.find((m) => m.num === num);
  return mp ? mp.label || mp.name : `(${group}, ${num})`;
}

function getNpcEventShortLabel(
  ev: ObjectEventData,
  gfxById: Map<number, GfxCatalogOption>
): string {
  if ((ev.graphicsId & 0x4000) !== 0) {
    const spId = ev.graphicsId & 0x0fff;
    const isShiny = (ev.graphicsId & 0x2000) !== 0;
    return `🐾 宝可梦 #${spId}${isShiny ? ' [闪光]' : ''}`;
  }
  const opt = gfxById.get(ev.graphicsId);
  if (opt) return opt.shortLabel;
  return getShortObjGfxLabel(ev.graphicsId, `OBJ_EVENT_GFX_${ev.graphicsId}`);
}

function decodeNpcSpriteWithFallback(
  engine: RhhRomEngine | undefined,
  graphicsId: number,
  movementType: number
) {
  if (!engine) return null;
  try {
    let bmp = engine.decodeNpcSprite(graphicsId, movementType);
    if (!bmp && graphicsId >= 240 && (graphicsId & 0x4000) === 0) {
      bmp = engine.decodeNpcSprite(0, movementType);
    }
    return bmp;
  } catch {
    return null;
  }
}

function drawMinimapPillBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  anchorX: number,
  anchorY: number,
  canvasW: number,
  canvasH: number,
  bgColor: string,
  borderColor: string,
  textColor = '#ffffff'
) {
  ctx.save();
  ctx.font = '700 10px "Noto Sans SC", "JetBrains Mono", sans-serif';
  const textW = ctx.measureText(text).width;
  const boxW = Math.ceil(textW + 10);
  const boxH = 16;
  let bx = Math.round(anchorX - boxW / 2);
  let by = Math.round(anchorY - boxH - 4);
  if (bx < 2) bx = 2;
  if (bx + boxW > canvasW - 2) bx = Math.max(2, canvasW - boxW - 2);
  if (by < 2) by = Math.min(canvasH - boxH - 2, Math.round(anchorY + 14));
  if (by + boxH > canvasH - 2) by = Math.max(2, canvasH - boxH - 2);

  ctx.fillStyle = bgColor;
  ctx.fillRect(bx, by, boxW, boxH);
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1;
  ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1);
  ctx.fillStyle = textColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + 5, by + boxH / 2 + 0.5);
  ctx.restore();
}

const activeMapMinimapCache = new WeakMap<
  EditableMapState,
  { canvas: HTMLCanvasElement; tilePx: number }
>();

function getOrRenderActiveMapMinimapBase(
  map: EditableMapState
): { canvas: HTMLCanvasElement; tilePx: number } | null {
  const cached = activeMapMinimapCache.get(map);
  if (cached) return cached;
  try {
    const w = Math.max(1, map.width);
    const h = Math.max(1, map.height);
    const maxDim = Math.max(w, h);
    const tilePx = maxDim <= 14 ? 32 : maxDim <= 32 ? 16 : maxDim <= 48 ? 12 : 10;
    const atlas = renderMetatileAtlas(map.primaryTileset, map.secondaryTileset);
    const offscreen = document.createElement('canvas');
    offscreen.width = w * tilePx;
    offscreen.height = h * tilePx;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#070b0a';
    ctx.fillRect(0, 0, offscreen.width, offscreen.height);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const word = map.blockdata[y * w + x] || 0;
        const { metatileId } = unpackBlock(word);
        const ax = (metatileId % 8) * 16;
        const ay = Math.floor(metatileId / 8) * 16;
        ctx.drawImage(atlas.canvas, ax, ay, 16, 16, x * tilePx, y * tilePx, tilePx, tilePx);
      }
    }
    const entry = { canvas: offscreen, tilePx };
    activeMapMinimapCache.set(map, entry);
    return entry;
  } catch {
    return null;
  }
}

interface NpcMiniSpriteCanvasProps {
  engine?: RhhRomEngine;
  graphicsId: number;
  movementType?: number;
  size?: number;
}

const NpcMiniSpriteCanvas: React.FC<NpcMiniSpriteCanvasProps> = React.memo(
  ({ engine, graphicsId, movementType = 0, size = 34 }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const bmp = useMemo(
      () => decodeNpcSpriteWithFallback(engine, graphicsId, movementType),
      [engine, graphicsId, movementType]
    );

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas || !bmp) return;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, size, size);
      const spCanvas = npcBitmapToCanvas(bmp);
      const scale = Math.min((size - 4) / bmp.width, (size - 4) / bmp.height, 2);
      const dw = Math.max(1, Math.round(bmp.width * scale));
      const dh = Math.max(1, Math.round(bmp.height * scale));
      ctx.drawImage(spCanvas, Math.floor((size - dw) / 2), size - dh - 2, dw, dh);
    }, [bmp, size]);

    if (!bmp) {
      return (
        <div
          style={{
            width: size,
            height: size,
            borderRadius: 6,
            background: 'var(--bg-app)',
            border: '1px solid var(--border-default)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--text-muted)',
            flexShrink: 0,
          }}
        >
          <User size={Math.max(12, Math.floor(size * 0.45))} />
        </div>
      );
    }

    return (
      <canvas
        ref={canvasRef}
        className="pixelated"
        style={{
          width: size,
          height: size,
          borderRadius: 6,
          background: 'repeating-conic-gradient(#1f2b27 0% 25%, #16201d 0% 50%) 50% / 8px 8px',
          border: '1px solid var(--border-default)',
          display: 'block',
          flexShrink: 0,
        }}
      />
    );
  }
);

interface ActiveMapNpcPickerCanvasProps {
  activeMap: EditableMapState;
  engine?: RhhRomEngine;
  selectedLocalId: number | null;
  exactSlotByLocalId: Map<number, number[]>;
  gfxById: Map<number, GfxCatalogOption>;
  onPickNpc: (ev: ObjectEventData, idx: number) => void;
  onEmptyMapClick: () => void;
}

const ActiveMapNpcPickerCanvas: React.FC<ActiveMapNpcPickerCanvasProps> = ({
  activeMap,
  engine,
  selectedLocalId,
  exactSlotByLocalId,
  gfxById,
  onPickNpc,
  onEmptyMapClick,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrollBoxRef = useRef<HTMLDivElement | null>(null);
  const [hoveredNpcIdx, setHoveredNpcIdx] = useState<number>(-1);

  const baseMap = useMemo(() => getOrRenderActiveMapMinimapBase(activeMap), [activeMap]);

  // Auto-center scrollable viewport onto the selected NPC when target changes
  useEffect(() => {
    const box = scrollBoxRef.current;
    if (!box || !baseMap || selectedLocalId === null) return;
    const idx = activeMap.objectEvents.findIndex(
      (ev, i) => getEffectiveNpcLocalId(ev, i) === selectedLocalId
    );
    if (idx < 0) return;
    const ev = activeMap.objectEvents[idx];
    const targetX = (ev.x + 0.5) * baseMap.tilePx;
    const targetY = (ev.y + 0.5) * baseMap.tilePx;
    const nextLeft = Math.max(0, Math.round(targetX - box.clientWidth / 2));
    const nextTop = Math.max(0, Math.round(targetY - box.clientHeight / 2));
    box.scrollTo({ left: nextLeft, top: nextTop, behavior: 'smooth' });
  }, [activeMap.objectEvents, baseMap, selectedLocalId]);

  // Animated interactive minimap canvas loop (real metatiles + real NPC sprites + pulsing selection)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !baseMap) return;
    const { canvas: baseCanvas, tilePx } = baseMap;
    canvas.width = baseCanvas.width;
    canvas.height = baseCanvas.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sortedIndices = activeMap.objectEvents
      .map((_, i) => i)
      .sort((a, b) => activeMap.objectEvents[a].y - activeMap.objectEvents[b].y || a - b);

    const spriteScale = tilePx / 16;
    let rafId = 0;

    const drawFrame = (nowMs: number) => {
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(baseCanvas, 0, 0);

      const pulse = 0.5 + 0.5 * Math.sin(nowMs / 210);

      // Pass 1: Draw all NPC tiles + real decoded pixel walking sprites (painter's Y order)
      for (const i of sortedIndices) {
        const ev = activeMap.objectEvents[i];
        const localId = getEffectiveNpcLocalId(ev, i);
        const isSelected = selectedLocalId !== null && localId === selectedLocalId;
        const isHovered = i === hoveredNpcIdx;
        const otherSlots = exactSlotByLocalId.get(localId) || [];
        const hasOtherExact = otherSlots.length > 0;

        const tx = ev.x * tilePx;
        const ty = ev.y * tilePx;

        // Subtle clickable ground pad under each NPC
        ctx.fillStyle = isSelected
          ? `rgba(41, 227, 154, ${0.28 + pulse * 0.24})`
          : isHovered
            ? 'rgba(56, 189, 248, 0.34)'
            : hasOtherExact
              ? 'rgba(167, 139, 250, 0.32)'
              : 'rgba(15, 23, 42, 0.32)';
        ctx.fillRect(tx, ty, tilePx, tilePx);

        const bmp = decodeNpcSpriteWithFallback(engine, ev.graphicsId, ev.movementType);
        let boxX = tx;
        let boxY = ty;
        let boxW = tilePx;
        let boxH = tilePx;

        if (bmp) {
          const spCanvas = npcBitmapToCanvas(bmp);
          const drawW = Math.max(8, Math.round(bmp.width * spriteScale));
          const drawH = Math.max(8, Math.round(bmp.height * spriteScale));
          const dx = Math.round(tx + (tilePx - drawW) / 2);
          const dy = Math.round(ty + tilePx - drawH);
          ctx.drawImage(spCanvas, dx, dy, drawW, drawH);
          boxX = Math.min(tx, dx);
          boxY = Math.min(ty, dy);
          boxW = Math.max(tilePx, drawW);
          boxH = Math.max(tilePx, drawH);
        } else {
          ctx.fillStyle = isSelected ? '#10b981' : hasOtherExact ? '#8b5cf6' : '#f59e0b';
          ctx.fillRect(tx + 2, ty + 2, Math.max(4, tilePx - 4), Math.max(4, tilePx - 4));
        }

        // Highlight outline for selected / hovered / already-bound NPCs
        if (isSelected) {
          ctx.save();
          ctx.shadowColor = pulse > 0.5 ? '#22d3ee' : '#c084fc';
          ctx.shadowBlur = 7 + pulse * 5;
          ctx.strokeStyle = pulse > 0.5 ? '#22d3ee' : '#facc15';
          ctx.lineWidth = 2.5;
          ctx.strokeRect(boxX - 2, boxY - 2, boxW + 4, boxH + 4);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1;
          ctx.strokeRect(boxX - 0.5, boxY - 0.5, boxW + 1, boxH + 1);
          ctx.restore();
        } else if (isHovered) {
          ctx.save();
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2;
          ctx.strokeRect(boxX - 1.5, boxY - 1.5, boxW + 3, boxH + 3);
          ctx.restore();
        } else if (hasOtherExact) {
          ctx.save();
          ctx.strokeStyle = 'rgba(196, 181, 253, 0.9)';
          ctx.lineWidth = 1.4;
          ctx.strokeRect(tx + 0.5, ty + 0.5, tilePx - 1, tilePx - 1);
          ctx.restore();
        }
      }

      // Pass 2: Floating badges (drawn above all sprites so never occluded!)
      for (const i of sortedIndices) {
        const ev = activeMap.objectEvents[i];
        const localId = getEffectiveNpcLocalId(ev, i);
        const isSelected = selectedLocalId !== null && localId === selectedLocalId;
        const isHovered = i === hoveredNpcIdx;
        const otherSlots = exactSlotByLocalId.get(localId) || [];
        if (isSelected || isHovered || otherSlots.length === 0) continue;

        const anchorX = (ev.x + 0.5) * tilePx;
        const anchorY = ev.y * tilePx - Math.max(4, Math.round(tilePx * 0.4));
        drawMinimapPillBadge(
          ctx,
          `#${otherSlots[0]}`,
          anchorX,
          anchorY,
          canvas.width,
          canvas.height,
          'rgba(109, 40, 217, 0.92)',
          '#c4b5fd',
          '#f5f3ff'
        );
      }

      if (hoveredNpcIdx >= 0 && hoveredNpcIdx < activeMap.objectEvents.length) {
        const ev = activeMap.objectEvents[hoveredNpcIdx];
        const localId = getEffectiveNpcLocalId(ev, hoveredNpcIdx);
        if (selectedLocalId === null || localId !== selectedLocalId) {
          const anchorX = (ev.x + 0.5) * tilePx;
          const anchorY = ev.y * tilePx - Math.max(6, Math.round(tilePx * 0.6));
          drawMinimapPillBadge(
            ctx,
            `点击绑定 #${localId}`,
            anchorX,
            anchorY,
            canvas.width,
            canvas.height,
            'rgba(12, 74, 110, 0.94)',
            '#38bdf8',
            '#e0f2fe'
          );
        }
      }

      if (selectedLocalId !== null) {
        const selIdx = activeMap.objectEvents.findIndex(
          (ev, i) => getEffectiveNpcLocalId(ev, i) === selectedLocalId
        );
        if (selIdx >= 0) {
          const ev = activeMap.objectEvents[selIdx];
          const anchorX = (ev.x + 0.5) * tilePx;
          const anchorY = ev.y * tilePx - Math.max(8, Math.round(tilePx * 0.75));
          drawMinimapPillBadge(
            ctx,
            `当前目标 #${selectedLocalId}`,
            anchorX,
            anchorY,
            canvas.width,
            canvas.height,
            'rgba(6, 78, 59, 0.96)',
            pulse > 0.5 ? '#22d3ee' : '#facc15',
            '#ecfdf5'
          );
        }
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [activeMap.objectEvents, baseMap, engine, exactSlotByLocalId, hoveredNpcIdx, selectedLocalId]);

  const findNearestNpcIndex = (e: React.MouseEvent<HTMLCanvasElement>): number => {
    const canvas = canvasRef.current;
    if (!canvas || !baseMap || activeMap.objectEvents.length === 0) return -1;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return -1;
    const cx = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const cy = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const tileX = cx / baseMap.tilePx;
    const tileY = cy / baseMap.tilePx;

    let bestIdx = -1;
    let bestDist = 1.65;
    for (let i = 0; i < activeMap.objectEvents.length; i++) {
      const ev = activeMap.objectEvents[i];
      const dTile = Math.hypot(tileX - (ev.x + 0.5), tileY - (ev.y + 0.5));
      const dSprite = Math.hypot(tileX - (ev.x + 0.5), tileY - (ev.y + 0.15));
      const dist = Math.min(dTile, dSprite);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const hitIdx = findNearestNpcIndex(e);
    setHoveredNpcIdx((prev) => (prev === hitIdx ? prev : hitIdx));
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const hitIdx = findNearestNpcIndex(e);
    if (hitIdx >= 0) {
      onPickNpc(activeMap.objectEvents[hitIdx], hitIdx);
    } else {
      onEmptyMapClick();
    }
  };

  const hoveredEv =
    hoveredNpcIdx >= 0 && hoveredNpcIdx < activeMap.objectEvents.length
      ? activeMap.objectEvents[hoveredNpcIdx]
      : null;
  const hoveredLocalId = hoveredEv ? getEffectiveNpcLocalId(hoveredEv, hoveredNpcIdx) : null;

  if (!baseMap) {
    return (
      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', padding: 10 }}>
        暂无法渲染迷你地图底图，请直接从下方 NPC 快捷列表点选目标 NPC。
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div
        ref={scrollBoxRef}
        style={{
          maxHeight: 330,
          overflow: 'auto',
          borderRadius: 8,
          background: '#080d0c',
          border: '1px solid hsla(165, 24%, 42%, 0.38)',
          padding: 8,
          boxShadow: 'inset 0 2px 12px rgba(0,0,0,0.75)',
        }}
      >
        <canvas
          ref={canvasRef}
          className="pixelated"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoveredNpcIdx(-1)}
          onClick={handleClick}
          style={{
            width: baseMap.canvas.width,
            maxWidth: '100%',
            height: 'auto',
            display: 'block',
            margin: '0 auto',
            borderRadius: 4,
            cursor: hoveredNpcIdx >= 0 ? 'pointer' : 'crosshair',
          }}
        />
      </div>

      {/* Hover / Interactive Map Legend Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 6,
          fontSize: 11,
          color: hoveredEv ? 'var(--accent-sky)' : 'var(--text-secondary)',
        }}
      >
        <span>
          {hoveredEv && hoveredLocalId !== null
            ? `🖱️ 悬停：NPC #${hoveredLocalId} · ${getNpcEventShortLabel(hoveredEv, gfxById)} (${hoveredEv.x}, ${hoveredEv.y}) — 点击立即绑定！`
            : '🖱️ 直接点击地图上任意 NPC 行走图（或点下方快捷卡片）即可 1 秒精确绑定'}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: 2,
                background: '#22d3ee',
                border: '1px solid #facc15',
              }}
            />
            当前目标
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: 2,
                background: '#7c3aed',
                border: '1px solid #c4b5fd',
              }}
            />
            其他槽位已绑
          </span>
        </div>
      </div>
    </div>
  );
};

function createDraftFromEntry(
  slotId: number,
  entry: DialoguePortraitEntry | undefined,
  defaultBoundId: number | null,
  gfxByMacro: Map<string, GfxCatalogOption>
): PortraitDraft {
  if (!entry) {
    return {
      slotId,
      enabled: false,
      speakerName: '',
      bindMode: defaultBoundId !== null ? 'npc' : 'script',
      boundGraphicsId: defaultBoundId,
      boundGraphicsMacro: undefined,
      boundMapGroup: null,
      boundMapNum: null,
      boundLocalId: null,
      boundMapLabel: undefined,
      side: 'left',
      hFlip: false,
      yOffset: 0,
      hasPortrait: false,
      pixels: null,
      palette: null,
    };
  }
  const pixels = entry.hasPortrait ? decodePortraitPixels(entry.pixelsBase64) : null;
  const palette = entry.hasPortrait ? normalizePalette16(entry.palette) : null;
  const hasExact = isExactNpcBound(entry);
  const resolvedBoundId = hasExact
    ? null
    : entry.boundGraphicsMacro && gfxByMacro.has(entry.boundGraphicsMacro)
      ? gfxByMacro.get(entry.boundGraphicsMacro)!.id
      : entry.boundGraphicsId;
  return {
    slotId,
    enabled: Boolean(entry.enabled),
    speakerName: entry.speakerName || '',
    bindMode: hasExact ? 'exact_npc' : resolvedBoundId !== null ? 'npc' : 'script',
    boundGraphicsId: resolvedBoundId,
    boundGraphicsMacro: hasExact ? undefined : entry.boundGraphicsMacro,
    boundMapGroup: hasExact ? entry.boundMapGroup : null,
    boundMapNum: hasExact ? entry.boundMapNum : null,
    boundLocalId: hasExact ? entry.boundLocalId : null,
    boundMapLabel: hasExact ? entry.boundMapLabel : undefined,
    side: entry.side === 'right' ? 'right' : 'left',
    hFlip: Boolean(entry.hFlip),
    yOffset: Math.max(-12, Math.min(12, Math.round(entry.yOffset || 0))),
    hasPortrait: Boolean(entry.hasPortrait && pixels && palette),
    pixels,
    palette,
  };
}

// ==================== MAIN MODAL COMPONENT ====================

export const DialoguePortraitWorkshopModal: React.FC<DialoguePortraitWorkshopModalProps> = ({
  manifest,
  activeMap,
  engine,
  initialTargetNpc,
  uiDefaults,
  uiTheme,
  portraits,
  onSavePortrait,
  onDeletePortrait,
  onOpenSourceIde,
  onNotify,
  onClose,
}) => {
  const builtinPresets = useMemo(() => getBuiltinPortraitPresets(), []);

  // 1. Build NPC graphics catalog: Custom Slots #1..#16 + all manifest.constants.objectGfx
  const { customGfxOptions, vanillaGfxOptions, gfxById, gfxByMacro } = useMemo(() => {
    const customList: GfxCatalogOption[] = [];
    const customIdSet = new Set<number>();
    const nativeStart = manifest.tables.studioCustomGfxStartId ?? -1;
    const customCount = manifest.tables.studioCustomGfxCount ?? 16;

    for (let slot = 1; slot <= customCount; slot++) {
      const id = nativeStart >= 0 ? nativeStart + (slot - 1) : 500 + (slot - 1);
      const name = `OBJ_EVENT_GFX_STUDIO_CUSTOM_${slot}`;
      customIdSet.add(id);
      customList.push({
        id,
        name,
        label: getObjGfxCnLabel(id, name),
        shortLabel: `原创角色 #${slot}`,
        isCustom: true,
      });
    }

    const vanillaList: GfxCatalogOption[] = manifest.constants.objectGfx
      .filter((g) => !customIdSet.has(g.id) && !g.name.includes('STUDIO_CUSTOM_'))
      .map((g) => ({
        id: g.id,
        name: g.name,
        label: getObjGfxCnLabel(g.id, g.name),
        shortLabel: getShortObjGfxLabel(g.id, g.name),
        isCustom: false,
      }));

    const byId = new Map<number, GfxCatalogOption>();
    const byMacro = new Map<string, GfxCatalogOption>();
    for (const item of [...customList, ...vanillaList]) {
      byId.set(item.id, item);
      byMacro.set(item.name, item);
    }

    return {
      customGfxOptions: customList,
      vanillaGfxOptions: vanillaList,
      gfxById: byId,
      gfxByMacro: byMacro,
    };
  }, [manifest]);

  // 2. Deduplicated NPC appearances currently present on `activeMap`
  const { activeMapGfxList, activeMapGfxIdSet, activeMapGfxMacroSet } = useMemo(() => {
    const counts = new Map<number, number>();
    for (const ev of activeMap.objectEvents) {
      if ((ev.graphicsId & 0x4000) !== 0) continue; // skip static overworld Pokémon species
      counts.set(ev.graphicsId, (counts.get(ev.graphicsId) || 0) + 1);
    }
    const idSet = new Set<number>();
    const macroSet = new Set<string>();
    const list: (GfxCatalogOption & { count: number })[] = [];

    for (const [id, count] of counts.entries()) {
      idSet.add(id);
      const known = gfxById.get(id);
      const name = known?.name || `OBJ_EVENT_GFX_${id}`;
      macroSet.add(name);
      list.push({
        id,
        name,
        label: known?.label || getObjGfxCnLabel(id, name),
        shortLabel: known?.shortLabel || getShortObjGfxLabel(id, name),
        isCustom: Boolean(known?.isCustom || name.includes('STUDIO_CUSTOM_')),
        count,
      });
    }
    list.sort((a, b) => b.count - a.count || a.id - b.id);
    return {
      activeMapGfxList: list,
      activeMapGfxIdSet: idSet,
      activeMapGfxMacroSet: macroSet,
    };
  }, [activeMap.objectEvents, gfxById]);

  const defaultSuggestedGfxId =
    activeMapGfxList[0]?.id ?? customGfxOptions[0]?.id ?? vanillaGfxOptions[0]?.id ?? null;

  const activeMapGroup = activeMap.group;
  const activeMapNum = activeMap.num;

  // v7.1: Initial slot & target NPC direct-entry resolution
  const initialLaunch = useMemo(() => {
    let slotId = 1;
    let matchedExistingExactSlotId: number | null = null;
    let autoPrefilledNewExact = false;

    if (initialTargetNpc) {
      // 1. Check if any slot already exact-binds (mapGroup, mapNum, localId)
      for (let s = 1; s <= TOTAL_SLOTS; s++) {
        const p = portraits[s];
        if (
          p?.enabled &&
          isExactNpcBound(p) &&
          p.boundMapGroup === initialTargetNpc.mapGroup &&
          p.boundMapNum === initialTargetNpc.mapNum &&
          p.boundLocalId === initialTargetNpc.localId
        ) {
          slotId = s;
          matchedExistingExactSlotId = s;
          break;
        }
      }
      // 2. Otherwise pick first free/unconfigured slot (fallback #1 if all 24 full)
      if (matchedExistingExactSlotId === null) {
        autoPrefilledNewExact = true;
        for (let s = 1; s <= TOTAL_SLOTS; s++) {
          if (!portraits[s] || !portraits[s].enabled) {
            slotId = s;
            break;
          }
        }
      }
    } else {
      // Default launch: first exact-bound on activeMap -> global-bound on activeMap -> first enabled -> #1
      let picked = false;
      for (let s = 1; s <= TOTAL_SLOTS; s++) {
        const p = portraits[s];
        if (
          p?.enabled &&
          isExactNpcBound(p) &&
          p.boundMapGroup === activeMapGroup &&
          p.boundMapNum === activeMapNum
        ) {
          slotId = s;
          picked = true;
          break;
        }
      }
      if (!picked) {
        for (let s = 1; s <= TOTAL_SLOTS; s++) {
          const p = portraits[s];
          if (!p?.enabled || isExactNpcBound(p)) continue;
          if (
            (p.boundGraphicsId !== null && activeMapGfxIdSet.has(p.boundGraphicsId)) ||
            (p.boundGraphicsMacro && activeMapGfxMacroSet.has(p.boundGraphicsMacro))
          ) {
            slotId = s;
            picked = true;
            break;
          }
        }
      }
      if (!picked) {
        for (let s = 1; s <= TOTAL_SLOTS; s++) {
          if (portraits[s]?.enabled) {
            slotId = s;
            break;
          }
        }
      }
    }

    return {
      slotId,
      matchedExistingExactSlotId,
      autoPrefilledNewExact,
    };
  }, [
    initialTargetNpc,
    portraits,
    activeMapGroup,
    activeMapNum,
    activeMapGfxIdSet,
    activeMapGfxMacroSet,
  ]);

  // If opened from a map NPC that currently hits a global shared appearance slot, keep a quick shortcut to it
  const initialTargetGlobalSlot = useMemo<DialoguePortraitEntry | null>(() => {
    if (!initialTargetNpc) return null;
    const targetMacro = gfxById.get(initialTargetNpc.graphicsId)?.name;
    for (let s = 1; s <= TOTAL_SLOTS; s++) {
      const p = portraits[s];
      if (!p?.enabled || isExactNpcBound(p) || p.boundGraphicsId === null) continue;
      if (
        p.boundGraphicsId === initialTargetNpc.graphicsId ||
        (Boolean(targetMacro) && p.boundGraphicsMacro === targetMacro)
      ) {
        return p;
      }
    }
    return null;
  }, [initialTargetNpc, gfxById, portraits]);

  // Left slot list filters
  const [slotFilter, setSlotFilter] = useState<SlotFilterMode>('all');
  const [slotSearch, setSlotSearch] = useState<string>('');
  const [selectedSlotId, setSelectedSlotId] = useState<number>(() => initialLaunch.slotId);

  // Right editing draft & unsaved guard
  const [draft, setDraft] = useState<PortraitDraft>(() => {
    const base = createDraftFromEntry(
      initialLaunch.slotId,
      portraits[initialLaunch.slotId],
      defaultSuggestedGfxId,
      gfxByMacro
    );
    if (initialTargetNpc && initialLaunch.autoPrefilledNewExact) {
      return {
        ...base,
        enabled: true,
        bindMode: 'exact_npc',
        boundGraphicsId: null,
        boundGraphicsMacro: undefined,
        boundMapGroup: initialTargetNpc.mapGroup,
        boundMapNum: initialTargetNpc.mapNum,
        boundLocalId: initialTargetNpc.localId,
        boundMapLabel: initialTargetNpc.mapLabel || activeMap.label || activeMap.name,
      };
    }
    return base;
  });
  const [localDirty, setLocalDirty] = useState<boolean>(false);

  // Raw uploaded image & live smart-matting options
  const [rawUpload, setRawUpload] = useState<RawUploadImage | null>(null);
  const [matteMode, setMatteMode] = useState<MatteMode>('alpha');
  const [matteTolerance, setMatteTolerance] = useState<number>(32);
  const [fitMode, setFitMode] = useState<FitMode>('bottom');
  const [scaleStyle, setScaleStyle] = useState<ScaleStyle>('smooth');
  const [autoTrim, setAutoTrim] = useState<boolean>(true);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // NPC binding dropdown search
  const [gfxSearch, setGfxSearch] = useState<string>('');

  // Live GBA Preview controls
  const [sampleDialogue, setSampleDialogue] = useState<string>(QUICK_SAMPLE_LINES[0]);
  const [previewThemeOverride, setPreviewThemeOverride] = useState<number | 'follow'>('follow');
  const [animTick, setAnimTick] = useState<number>(0);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Gentle animation loop for swaying flowers & red dialogue advance arrow ▼
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    const step = (now: number) => {
      if (now - lastTime >= 220) {
        lastTime = now;
        setAnimTick((t) => (t + 1) & 0xff);
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Build available dialogue preview themes from uiDefaults + current uiTheme
  const dialogueThemeOptions = useMemo<DialogueThemeColors[]>(() => {
    if (uiDefaults && uiDefaults.dialoguePresets.length > 0) {
      return uiDefaults.dialoguePresets.map((p) => {
        const isCurrentStyle = p.id === (uiTheme.dialogueStyle ?? 0);
        const customPal =
          isCurrentStyle && uiTheme.dialogueMessageBox?.palette?.length === 16
            ? uiTheme.dialogueMessageBox.palette
            : null;
        const bg = customPal ? rgbToHex(customPal[12]) : p.previewColors.bg;
        return {
          id: p.id,
          nameZh: p.nameZh || p.name,
          bg,
          borderOuter: customPal ? rgbToHex(customPal[13]) : p.previewColors.borderOuter,
          borderInner: customPal ? rgbToHex(customPal[14]) : p.previewColors.borderInner,
          innerTrim: customPal ? rgbToHex(customPal[11]) : p.previewColors.innerTrim,
          text: customPal ? rgbToHex(customPal[2]) : p.previewColors.text,
          shadow: customPal ? rgbToHex(customPal[3]) : p.previewColors.shadow,
          accent: p.previewColors.accent,
          isDark: hexLuminance(bg) < 120,
        };
      });
    }
    return FALLBACK_DIALOGUE_THEMES;
  }, [uiDefaults, uiTheme]);

  const activeDialogueTheme = useMemo<DialogueThemeColors>(() => {
    const targetId =
      previewThemeOverride === 'follow' ? (uiTheme.dialogueStyle ?? 0) : previewThemeOverride;
    return (
      dialogueThemeOptions.find((t) => t.id === targetId) ||
      dialogueThemeOptions[0] ||
      FALLBACK_DIALOGUE_THEMES[0]
    );
  }, [dialogueThemeOptions, previewThemeOverride, uiTheme.dialogueStyle]);

  // Decode thumbnail buffers for all 24 slots once per `portraits` change
  const slotThumbMap = useMemo(() => {
    const map = new Map<number, { pixels: Uint8Array; palette: RgbColor[]; hFlip: boolean }>();
    for (let s = 1; s <= TOTAL_SLOTS; s++) {
      const entry = portraits[s];
      if (!entry?.hasPortrait) continue;
      const pixels = decodePortraitPixels(entry.pixelsBase64);
      const palette = normalizePalette16(entry.palette);
      if (pixels && palette) {
        map.set(s, { pixels, palette, hFlip: Boolean(entry.hFlip) });
      }
    }
    return map;
  }, [portraits]);

  // Render live 240x160 GBA Preview (2x crisp 480x320 Canvas)
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    canvas.width = GBA_W * PREVIEW_SCALE;
    canvas.height = GBA_H * PREVIEW_SCALE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 1. Compose pixel-exact 240x160 layer
    const off = document.createElement('canvas');
    off.width = GBA_W;
    off.height = GBA_H;
    const oCtx = off.getContext('2d');
    if (!oCtx) return;

    drawHoennPreviewBackdrop(oCtx, animTick);
    drawGbaDialogueBox1x(oCtx, activeDialogueTheme);

    if (draft.hasPortrait && draft.pixels && draft.palette) {
      const imgData = oCtx.getImageData(0, 0, GBA_W, GBA_H);
      const dstX = draft.side === 'left' ? 6 : 170;
      const dstY = 52 + draft.yOffset;
      blitBorderlessPortrait1x(
        imgData.data,
        draft.pixels,
        draft.palette,
        dstX,
        dstY,
        draft.hFlip
      );
      oCtx.putImageData(imgData, 0, 0);
    }

    // 2. Crisp 2x blit onto visible preview canvas
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(off, 0, 0, canvas.width, canvas.height);

    // 3. Draw Speaker Nameplate UI right beside the portrait (strictly y=104..120 in GBA coords)
    drawNameplate2x(
      ctx,
      draft.speakerName,
      Boolean(draft.hasPortrait && draft.pixels && draft.palette),
      draft.side,
      activeDialogueTheme
    );

    // 4. Draw Dialogue Box sample lines (mixed Chinese/English)
    const [line1, line2] = wrapDialogueForPreview(sampleDialogue, 25);
    const dlgFont = '700 18px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.font = dlgFont;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    const drawDlgText = (txt: string, x: number, y: number) => {
      if (!txt) return;
      ctx.fillStyle = activeDialogueTheme.shadow;
      ctx.fillText(txt, x + 2, y + 2);
      ctx.fillStyle = activeDialogueTheme.text;
      ctx.fillText(txt, x, y);
    };
    drawDlgText(line1, 36, 268);
    drawDlgText(line2, 36, 297);

    // 5. Animated red GBA advance arrow ▼
    const arrowY = 286 + ARROW_OFFSETS[animTick % ARROW_OFFSETS.length] * 2;
    ctx.fillStyle = '#E83848';
    ctx.beginPath();
    ctx.moveTo(432, arrowY);
    ctx.lineTo(446, arrowY);
    ctx.lineTo(439, arrowY + 10);
    ctx.closePath();
    ctx.fill();
  }, [
    animTick,
    activeDialogueTheme,
    draft.hasPortrait,
    draft.pixels,
    draft.palette,
    draft.side,
    draft.hFlip,
    draft.yOffset,
    draft.speakerName,
    sampleDialogue,
  ]);

  // Filtered 24 slots for left list (supports both exact-NPC and global-GFX bindings on activeMap)
  const { visibleSlots, enabledCount, activeMapLinkedCount } = useMemo(() => {
    let enabledCnt = 0;
    let mapLinkedCnt = 0;
    const q = slotSearch.trim().toLowerCase();
    const list: number[] = [];

    for (let slotId = 1; slotId <= TOTAL_SLOTS; slotId++) {
      const entry = portraits[slotId];
      const isEnabled = Boolean(entry?.enabled);
      const exactBound = Boolean(entry && isExactNpcBound(entry));
      let onMap = false;
      if (entry && entry.enabled) {
        if (isExactNpcBound(entry)) {
          onMap = entry.boundMapGroup === activeMap.group && entry.boundMapNum === activeMap.num;
        } else if (entry.boundGraphicsId !== null) {
          if (activeMapGfxIdSet.has(entry.boundGraphicsId)) {
            onMap = true;
          } else if (
            entry.boundGraphicsMacro &&
            activeMapGfxMacroSet.has(entry.boundGraphicsMacro)
          ) {
            onMap = true;
          } else {
            const opt = gfxById.get(entry.boundGraphicsId);
            onMap = Boolean(opt && activeMapGfxMacroSet.has(opt.name));
          }
        }
      }
      if (isEnabled) enabledCnt++;
      if (onMap) mapLinkedCnt++;

      if (slotFilter === 'enabled' && !isEnabled) continue;
      if (slotFilter === 'active_map' && !onMap) continue;

      if (q) {
        const gfxOpt =
          entry && !exactBound && entry.boundGraphicsId !== null
            ? (entry.boundGraphicsMacro ? gfxByMacro.get(entry.boundGraphicsMacro) : undefined) ||
              gfxById.get(entry.boundGraphicsId)
            : undefined;
        const exactMapName =
          entry && isExactNpcBound(entry)
            ? entry.boundMapLabel ||
              lookupMapLabelInManifest(manifest, entry.boundMapGroup, entry.boundMapNum)
            : '';
        const haystack = [
          `#${slotId}`,
          String(slotId),
          entry?.speakerName || '',
          entry?.boundGraphicsMacro || '',
          gfxOpt?.label || '',
          gfxOpt?.name || '',
          exactMapName,
          entry && isExactNpcBound(entry) ? `npc #${entry.boundLocalId} #${entry.boundLocalId}` : '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) continue;
      }
      list.push(slotId);
    }

    return {
      visibleSlots: list,
      enabledCount: enabledCnt,
      activeMapLinkedCount: mapLinkedCnt,
    };
  }, [
    portraits,
    slotFilter,
    slotSearch,
    activeMap.group,
    activeMap.num,
    activeMapGfxIdSet,
    activeMapGfxMacroSet,
    gfxById,
    gfxByMacro,
    manifest,
  ]);

  // Index OTHER enabled slots exact-bound to activeMap (for minimap #slot badges & NPC cards)
  const { exactSlotByLocalIdOnActiveMap, globalSlotByGfxId } = useMemo(() => {
    const exactMap = new Map<number, number[]>();
    const globalMap = new Map<number, number>();
    for (let s = 1; s <= TOTAL_SLOTS; s++) {
      const p = portraits[s];
      if (!p?.enabled) continue;
      if (isExactNpcBound(p)) {
        if (
          s !== selectedSlotId &&
          p.boundMapGroup === activeMap.group &&
          p.boundMapNum === activeMap.num
        ) {
          const prev = exactMap.get(p.boundLocalId) || [];
          prev.push(s);
          exactMap.set(p.boundLocalId, prev);
        }
      } else if (p.boundGraphicsId !== null) {
        if (!globalMap.has(p.boundGraphicsId)) {
          globalMap.set(p.boundGraphicsId, s);
        }
        if (p.boundGraphicsMacro) {
          const opt = gfxByMacro.get(p.boundGraphicsMacro);
          if (opt && !globalMap.has(opt.id)) {
            globalMap.set(opt.id, s);
          }
        }
      }
    }
    return { exactSlotByLocalIdOnActiveMap: exactMap, globalSlotByGfxId: globalMap };
  }, [portraits, selectedSlotId, activeMap.group, activeMap.num, gfxByMacro]);

  // Filtered NPC dropdown options for Card 3 (global graphics mode)
  const filteredGfxGroups = useMemo(() => {
    const q = gfxSearch.trim().toLowerCase();
    const matches = (opt: GfxCatalogOption) => {
      if (!q) return true;
      return (
        opt.label.toLowerCase().includes(q) ||
        opt.name.toLowerCase().includes(q) ||
        opt.shortLabel.toLowerCase().includes(q) ||
        String(opt.id).includes(q)
      );
    };
    return {
      activeMapOpts: activeMapGfxList.filter(matches),
      customOpts: customGfxOptions.filter(matches),
      vanillaOpts: vanillaGfxOptions.filter(matches),
    };
  }, [gfxSearch, activeMapGfxList, customGfxOptions, vanillaGfxOptions]);

  // Check if another enabled slot exact-binds the same (mapGroup, mapNum, localId)
  const duplicateExactBindingSlot = useMemo(() => {
    if (
      draft.bindMode !== 'exact_npc' ||
      draft.boundMapGroup === null ||
      draft.boundMapNum === null ||
      draft.boundLocalId === null
    ) {
      return null;
    }
    for (let s = 1; s <= TOTAL_SLOTS; s++) {
      if (s === selectedSlotId) continue;
      const other = portraits[s];
      if (!other?.enabled || !isExactNpcBound(other)) continue;
      if (
        other.boundMapGroup === draft.boundMapGroup &&
        other.boundMapNum === draft.boundMapNum &&
        other.boundLocalId === draft.boundLocalId
      ) {
        return other;
      }
    }
    return null;
  }, [
    draft.bindMode,
    draft.boundMapGroup,
    draft.boundMapNum,
    draft.boundLocalId,
    portraits,
    selectedSlotId,
  ]);

  // Check if another enabled global-graphics slot already binds the same NPC graphics ID
  const duplicateBindingSlot = useMemo(() => {
    if (draft.bindMode !== 'npc' || draft.boundGraphicsId === null) return null;
    const selectedMacro = gfxById.get(draft.boundGraphicsId)?.name;
    for (let s = 1; s <= TOTAL_SLOTS; s++) {
      if (s === selectedSlotId) continue;
      const other = portraits[s];
      if (!other?.enabled || isExactNpcBound(other) || other.boundGraphicsId === null) continue;
      if (
        other.boundGraphicsId === draft.boundGraphicsId ||
        (selectedMacro && other.boundGraphicsMacro === selectedMacro)
      ) {
        return other;
      }
    }
    return null;
  }, [draft.bindMode, draft.boundGraphicsId, gfxById, portraits, selectedSlotId]);

  // Speaker name unsupported GBA character detection
  const unsupportedNameChars = useMemo(() => {
    if (!draft.speakerName.trim()) return [];
    if (!isStudioChineseLoaded()) return [];
    return findUnsupportedGbaChars(draft.speakerName);
  }, [draft.speakerName]);

  // Unsaved draft confirmation helper
  const confirmDiscardUnsaved = (): boolean => {
    if (!localDirty) return true;
    return window.confirm(
      `槽位 #${selectedSlotId} 还有未保存的修改，确定放弃当前草稿吗？\n（点「取消」留在这里，可先点底部「✅ 保存此角色立绘与姓名牌」）`
    );
  };

  const handleSelectSlot = (nextSlotId: number) => {
    if (nextSlotId === selectedSlotId) return;
    if (!confirmDiscardUnsaved()) return;
    setSelectedSlotId(nextSlotId);
    setDraft(
      createDraftFromEntry(nextSlotId, portraits[nextSlotId], defaultSuggestedGfxId, gfxByMacro)
    );
    setRawUpload(null);
    setLocalDirty(false);
  };

  const handleRestoreSavedSlot = () => {
    setDraft(
      createDraftFromEntry(
        selectedSlotId,
        portraits[selectedSlotId],
        defaultSuggestedGfxId,
        gfxByMacro
      )
    );
    setRawUpload(null);
    setLocalDirty(false);
    onNotify(`↺ 已恢复槽位 #${selectedSlotId} 上次保存的状态。`);
  };

  const handlePickActiveMapNpc = (ev: ObjectEventData, idx: number) => {
    const localId = getEffectiveNpcLocalId(ev, idx);
    const mapLabel = activeMap.label || activeMap.name;
    setDraft((prev) => ({
      ...prev,
      bindMode: 'exact_npc',
      boundMapGroup: activeMap.group,
      boundMapNum: activeMap.num,
      boundLocalId: localId,
      boundMapLabel: mapLabel,
    }));
    setLocalDirty(true);
    onNotify(
      `🎯 已选中「${mapLabel}」NPC #${localId}（${getNpcEventShortLabel(ev, gfxById)}），点击保存即可仅对此 NPC 生效！`
    );
  };

  const guardedClose = () => {
    if (!confirmDiscardUnsaved()) return;
    onClose();
  };

  const guardedOpenSourceIde = () => {
    if (!confirmDiscardUnsaved()) return;
    onOpenSourceIde('src/data/studio_dialogue_portraits.h');
  };

  // Re-quantize from raw uploaded image whenever smart matting/fit/scale options change
  const applyRawWithOptions = (
    raw: RawUploadImage,
    nextOpts: {
      matteMode: MatteMode;
      matteTolerance: number;
      fitMode: FitMode;
      scaleStyle: ScaleStyle;
      autoTrim: boolean;
    }
  ) => {
    const q = processRawPortraitToGba64(raw, nextOpts);
    setDraft((prev) => ({
      ...prev,
      hasPortrait: true,
      pixels: q.pixels,
      palette: q.palette,
    }));
    setLocalDirty(true);
  };

  const handleImageFile = async (file: File) => {
    try {
      const decoded = await decodeImageFileToRgba(file);
      const clamped = clampRawUploadImage(decoded.rgba, decoded.width, decoded.height);
      const raw: RawUploadImage = {
        rgba: clamped.rgba,
        width: clamped.width,
        height: clamped.height,
        fileName: file.name,
      };
      // If user uploads an already pixel-perfect 64x64 sprite, default to nearest + no autoTrim
      const isNative64 = decoded.width === 64 && decoded.height === 64;
      const nextScaleStyle: ScaleStyle = isNative64 ? 'nearest' : scaleStyle;
      const nextAutoTrim = isNative64 ? false : autoTrim;
      if (isNative64) {
        setScaleStyle('nearest');
        setAutoTrim(false);
      }
      setRawUpload(raw);
      applyRawWithOptions(raw, {
        matteMode,
        matteTolerance,
        fitMode,
        scaleStyle: nextScaleStyle,
        autoTrim: nextAutoTrim,
      });
      onNotify(
        `🎭 已将 ${file.name} (${decoded.width}×${decoded.height}) 自动转换为 64×64 GBA 无边框 15 色立绘！`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onNotify(`读取人物立绘失败：${msg}`);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void handleImageFile(file);
  };

  const handleDropFile = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify('请拖入 PNG / WebP / JPG 格式的人物立绘图片~');
      return;
    }
    void handleImageFile(file);
  };

  const handleUpdateMatteOption = (partial: {
    matteMode?: MatteMode;
    matteTolerance?: number;
    fitMode?: FitMode;
    scaleStyle?: ScaleStyle;
    autoTrim?: boolean;
  }) => {
    const next = {
      matteMode: partial.matteMode ?? matteMode,
      matteTolerance: partial.matteTolerance ?? matteTolerance,
      fitMode: partial.fitMode ?? fitMode,
      scaleStyle: partial.scaleStyle ?? scaleStyle,
      autoTrim: partial.autoTrim ?? autoTrim,
    };
    if (partial.matteMode !== undefined) setMatteMode(partial.matteMode);
    if (partial.matteTolerance !== undefined) setMatteTolerance(partial.matteTolerance);
    if (partial.fitMode !== undefined) setFitMode(partial.fitMode);
    if (partial.scaleStyle !== undefined) setScaleStyle(partial.scaleStyle);
    if (partial.autoTrim !== undefined) setAutoTrim(partial.autoTrim);

    if (rawUpload) {
      applyRawWithOptions(rawUpload, next);
    }
  };

  const handleApplyBuiltinPreset = (preset: BuiltinPresetPortrait) => {
    setRawUpload(null);
    setDraft((prev) => ({
      ...prev,
      hasPortrait: true,
      pixels: new Uint8Array(preset.pixels),
      palette: preset.palette.map((c) => [c[0], c[1], c[2]] as RgbColor),
      speakerName: prev.speakerName.trim() ? prev.speakerName : preset.suggestedName,
    }));
    setSampleDialogue(preset.sampleLine);
    setLocalDirty(true);
    onNotify(`✨ 已一键载入示范立绘「${preset.title}」，可直接预览或再微调位置！`);
  };

  const handleExportPortraitPng = async () => {
    if (!draft.hasPortrait || !draft.pixels || !draft.palette) {
      onNotify('当前槽位还没有立绘头像，先上传或点选示范立绘再导出吧~');
      return;
    }
    try {
      const blob = await exportIndexedSheetToPngBlob(
        draft.pixels,
        PORTRAIT_W,
        PORTRAIT_H,
        draft.palette
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = (draft.speakerName.trim() || `slot_${selectedSlotId}`).replace(
        /[^\w\u4e00-\u9fa5-]+/g,
        '_'
      );
      a.download = `dialogue_portrait_${selectedSlotId}_${safeName}_64x64.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      onNotify(`📤 已导出 64×64 透明立绘 PNG（槽位 #${selectedSlotId}）！`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onNotify(`导出 PNG 失败：${msg}`);
    }
  };

  const handleClearPortraitImage = () => {
    setRawUpload(null);
    setDraft((prev) => ({
      ...prev,
      hasPortrait: false,
      pixels: null,
      palette: null,
    }));
    setLocalDirty(true);
    onNotify('🗑️ 已清空立绘图片（仍保留姓名牌配置，可单独显示人物铭牌！）');
  };

  const scriptSnippet = `setvar VAR_0x8004, ${selectedSlotId}\nspecial Studio_SetDialoguePortrait`;

  const handleCopyScriptSnippet = async () => {
    try {
      await navigator.clipboard.writeText(scriptSnippet);
      onNotify(`📋 已复制槽位 #${selectedSlotId} 的剧情呼出脚本代码！`);
    } catch {
      onNotify('浏览器未授权剪贴板，请手动选中上方 2 行代码复制~');
    }
  };

  const handleSaveCurrentSlot = () => {
    const trimmedName = draft.speakerName.trim();
    const hasValidPortrait = Boolean(draft.hasPortrait && draft.pixels && draft.palette);

    if (!hasValidPortrait && !trimmedName) {
      onNotify('⚠️ 请至少上传/选择一张人物立绘，或填写人物姓名后再保存！');
      return;
    }
    if (unsupportedNameChars.length > 0) {
      onNotify(
        `⚠️ 人物姓名包含 GBA 中文字库暂不支持的字符：${unsupportedNameChars.join('、')}，请先替换后再保存！`
      );
      return;
    }

    let boundId: number | null = null;
    let boundMacro: string | undefined;
    let boundMapGroup: number | undefined;
    let boundMapNum: number | undefined;
    let boundLocalId: number | undefined;
    let boundMapLabel: string | undefined;

    if (draft.bindMode === 'exact_npc') {
      if (
        draft.boundMapGroup === null ||
        draft.boundMapNum === null ||
        draft.boundLocalId === null
      ) {
        onNotify(
          '⚠️ 请在下方当前地图画布或 NPC 列表中点选 1 个目标 NPC，或切换为「按外观全图共享」/「剧情脚本专用槽」！'
        );
        return;
      }
      boundMapGroup = Math.max(0, Math.min(254, Math.trunc(draft.boundMapGroup)));
      boundMapNum = Math.max(0, Math.min(254, Math.trunc(draft.boundMapNum)));
      boundLocalId = Math.max(1, Math.min(255, Math.trunc(draft.boundLocalId)));
      const fallbackLabel =
        boundMapGroup === activeMap.group && boundMapNum === activeMap.num
          ? activeMap.label || activeMap.name
          : lookupMapLabelInManifest(manifest, boundMapGroup, boundMapNum);
      const rawLabel = (draft.boundMapLabel?.trim() || fallbackLabel).slice(0, 80);
      boundMapLabel = rawLabel || undefined;
    } else if (draft.bindMode === 'npc') {
      if (draft.boundGraphicsId === null) {
        onNotify('⚠️ 请在下方选择一个要自动绑定的 NPC 外观，或切换其他绑定模式！');
        return;
      }
      boundId = draft.boundGraphicsId;
      boundMacro = gfxById.get(boundId)?.name || draft.boundGraphicsMacro;
    }

    const savedEntry: DialoguePortraitEntry = {
      slotId: selectedSlotId,
      enabled: true,
      speakerName: trimmedName,
      boundGraphicsId: boundId,
      boundGraphicsMacro: boundMacro,
      ...(boundMapGroup !== undefined && boundMapNum !== undefined && boundLocalId !== undefined
        ? {
            boundMapGroup,
            boundMapNum,
            boundLocalId,
            ...(boundMapLabel ? { boundMapLabel } : {}),
          }
        : {}),
      side: draft.side,
      hFlip: draft.hFlip,
      yOffset: Math.max(-12, Math.min(12, Math.round(draft.yOffset))),
      hasPortrait: hasValidPortrait,
      pixelsBase64: hasValidPortrait && draft.pixels ? uint8ToB64(draft.pixels) : undefined,
      palette:
        hasValidPortrait && draft.palette
          ? draft.palette.map((c) => [c[0], c[1], c[2]] as RgbColor)
          : undefined,
    };

    onSavePortrait(savedEntry);
    setDraft((prev) => ({
      ...prev,
      enabled: true,
      speakerName: trimmedName,
      boundGraphicsId: boundId,
      boundGraphicsMacro: boundMacro,
      boundMapGroup: boundMapGroup ?? null,
      boundMapNum: boundMapNum ?? null,
      boundLocalId: boundLocalId ?? null,
      boundMapLabel,
    }));
    setLocalDirty(false);
    const labelStr = trimmedName ? `「${trimmedName}」` : '';
    const scopeHint =
      boundLocalId !== undefined
        ? `（已精确绑定至「${boundMapLabel || `(${boundMapGroup}, ${boundMapNum})`}」NPC #${boundLocalId}）`
        : '';
    onNotify(
      `✅ 槽位 #${selectedSlotId}${labelStr} 已保存${scopeHint}！点击顶部「源码合体」推送云编译即可实机生效！`
    );
  };

  const handleDeleteCurrentSlot = () => {
    const existing = portraits[selectedSlotId];
    const ok = window.confirm(
      `确定要删除 / 停用槽位 #${selectedSlotId}${existing?.speakerName ? `「${existing.speakerName}」` : ''} 吗？\n删除后将清空该槽位的立绘、姓名牌与绑定关系。`
    );
    if (!ok) return;
    onDeletePortrait(selectedSlotId);
    setDraft(createDraftFromEntry(selectedSlotId, undefined, defaultSuggestedGfxId, gfxByMacro));
    setRawUpload(null);
    setLocalDirty(false);
    onNotify(`🗑️ 已删除/停用角色立绘槽位 #${selectedSlotId}。`);
  };

  const selectedGfxOption =
    draft.boundGraphicsId !== null ? gfxById.get(draft.boundGraphicsId) : undefined;
  const isDraftBoundToActiveMap =
    draft.bindMode === 'npc' &&
    draft.boundGraphicsId !== null &&
    (activeMapGfxIdSet.has(draft.boundGraphicsId) ||
      Boolean(selectedGfxOption && activeMapGfxMacroSet.has(selectedGfxOption.name)));

  const draftHasExactTarget =
    draft.boundMapGroup !== null && draft.boundMapNum !== null && draft.boundLocalId !== null;
  const isDraftExactOnActiveMap =
    draft.bindMode === 'exact_npc' &&
    draftHasExactTarget &&
    draft.boundMapGroup === activeMap.group &&
    draft.boundMapNum === activeMap.num;
  const isDraftExactOnOtherMap =
    draft.bindMode === 'exact_npc' && draftHasExactTarget && !isDraftExactOnActiveMap;
  const draftExactMapDisplayName = draftHasExactTarget
    ? draft.boundMapLabel?.trim() ||
      lookupMapLabelInManifest(manifest, draft.boundMapGroup!, draft.boundMapNum!)
    : '';
  const draftSelectedLocalIdOnActiveMap = isDraftExactOnActiveMap ? draft.boundLocalId : null;
  const draftSelectedActiveMapNpcIdx =
    draftSelectedLocalIdOnActiveMap !== null
      ? activeMap.objectEvents.findIndex(
          (ev, i) => getEffectiveNpcLocalId(ev, i) === draftSelectedLocalIdOnActiveMap
        )
      : -1;
  const draftSelectedActiveMapNpc =
    draftSelectedActiveMapNpcIdx >= 0
      ? activeMap.objectEvents[draftSelectedActiveMapNpcIdx]
      : null;

  return (
    <div className="modal-overlay" onClick={guardedClose}>
      <div
        className="modal-window"
        style={{ width: 'min(1140px, 100%)', maxHeight: '94vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* ==================== TOP MODAL HEADER ==================== */}
        <div className="panel-head" style={{ minHeight: 46, padding: '6px 14px', flexShrink: 0 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              color: 'var(--text-primary)',
              fontSize: 14,
              minWidth: 0,
              flex: 1,
              flexWrap: 'wrap',
            }}
          >
            <Sparkles size={17} color="var(--accent-jade-bright)" style={{ flexShrink: 0 }} />
            <span style={{ fontWeight: 700 }}>角色立绘与姓名牌工坊</span>
            <span
              className="badge"
              style={{
                color: enabledCount > 0 ? 'var(--accent-jade-bright)' : 'var(--text-secondary)',
                borderColor:
                  enabledCount > 0 ? 'hsla(156, 74%, 52%, 0.38)' : 'var(--border-subtle)',
              }}
            >
              已启用 {enabledCount} / {TOTAL_SLOTS} 槽
            </span>
            {activeMapLinkedCount > 0 && (
              <span
                className="badge"
                style={{
                  color: 'var(--accent-jade-bright)',
                  background: 'hsla(156, 68%, 41%, 0.16)',
                  borderColor: 'hsla(156, 74%, 52%, 0.42)',
                }}
              >
                📍 本图联动 {activeMapLinkedCount} 个
              </span>
            )}
            {localDirty && (
              <span
                className="badge"
                style={{
                  color: 'var(--accent-amber)',
                  borderColor: 'hsla(38, 92%, 56%, 0.45)',
                }}
              >
                未保存草稿
              </span>
            )}
          </div>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            onClick={guardedClose}
            aria-label="关闭"
          >
            <X size={15} />
          </button>
        </div>

        {/* ==================== MAIN SCROLLABLE WORKSPACE ==================== */}
        <div className="panel-body" style={{ padding: 12, overflowX: 'hidden' }}>
          <div className="art-studio-layout">
            {/* ==================== LEFT: 24 PORTRAIT SLOTS SIDEBAR ==================== */}
            <div
              className="art-studio-picker card-box"
              style={{ padding: 8, gap: 8, background: 'var(--bg-rail)' }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                }}
              >
                <span style={{ fontWeight: 700, fontSize: 12.5, color: 'var(--text-primary)' }}>
                  角色槽位列表（#1 ~ #{TOTAL_SLOTS}）
                </span>
                <span className="badge">64×64 无边框</span>
              </div>

              {/* Filter Tabs */}
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`btn btn-sm ${slotFilter === 'all' ? 'active' : ''}`}
                  style={{ flex: '1 1 auto', height: 25, fontSize: 11, padding: '0 6px' }}
                  onClick={() => setSlotFilter('all')}
                >
                  全部 24 槽
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${slotFilter === 'enabled' ? 'active' : ''}`}
                  style={{ flex: '1 1 auto', height: 25, fontSize: 11, padding: '0 6px' }}
                  onClick={() => setSlotFilter('enabled')}
                >
                  已启用 ({enabledCount})
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${slotFilter === 'active_map' ? 'active' : ''}`}
                  style={{ flex: '1 1 auto', height: 25, fontSize: 11, padding: '0 6px' }}
                  onClick={() => setSlotFilter('active_map')}
                >
                  本图联动 ({activeMapLinkedCount})
                </button>
              </div>

              {/* Slot Search Input */}
              <div style={{ position: 'relative' }}>
                <Search
                  size={13}
                  style={{
                    position: 'absolute',
                    left: 8,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-muted)',
                    pointerEvents: 'none',
                  }}
                />
                <input
                  type="text"
                  className="input"
                  value={slotSearch}
                  onChange={(e) => setSlotSearch(e.target.value)}
                  placeholder="搜槽位号 / 角色姓名 / 地图名 / NPC..."
                  style={{ paddingLeft: 26, height: 28, fontSize: 12 }}
                />
              </div>

              {/* Scrollable 24 Slot Cards */}
              <div className="art-studio-picker-list" style={{ gap: 4 }}>
                {visibleSlots.length === 0 ? (
                  <div
                    style={{
                      padding: '18px 10px',
                      textAlign: 'center',
                      fontSize: 11.5,
                      color: 'var(--text-muted)',
                    }}
                  >
                    当前筛选下暂无匹配槽位
                  </div>
                ) : (
                  visibleSlots.map((slotId) => {
                    const saved = portraits[slotId];
                    const isSelected = slotId === selectedSlotId;
                    const thumb =
                      isSelected && draft.hasPortrait && draft.pixels && draft.palette
                        ? {
                            pixels: draft.pixels,
                            palette: draft.palette,
                            hFlip: draft.hFlip,
                          }
                        : !isSelected
                          ? slotThumbMap.get(slotId)
                          : undefined;

                    const displayName = isSelected
                      ? draft.speakerName.trim()
                      : saved?.speakerName?.trim() || '';
                    const isEnabled = Boolean(saved?.enabled);

                    const exactTarget = isSelected
                      ? draft.bindMode === 'exact_npc' &&
                        draft.boundMapGroup !== null &&
                        draft.boundMapNum !== null &&
                        draft.boundLocalId !== null
                        ? {
                            mapGroup: draft.boundMapGroup,
                            mapNum: draft.boundMapNum,
                            localId: draft.boundLocalId,
                            mapLabel:
                              draft.boundMapLabel?.trim() ||
                              lookupMapLabelInManifest(
                                manifest,
                                draft.boundMapGroup,
                                draft.boundMapNum
                              ),
                          }
                        : null
                      : saved && isExactNpcBound(saved)
                        ? {
                            mapGroup: saved.boundMapGroup,
                            mapNum: saved.boundMapNum,
                            localId: saved.boundLocalId,
                            mapLabel:
                              saved.boundMapLabel?.trim() ||
                              lookupMapLabelInManifest(
                                manifest,
                                saved.boundMapGroup,
                                saved.boundMapNum
                              ),
                          }
                        : null;

                    const boundId = exactTarget
                      ? null
                      : isSelected
                        ? draft.bindMode === 'npc'
                          ? draft.boundGraphicsId
                          : null
                        : saved?.boundGraphicsId ?? null;
                    const boundMacro = exactTarget
                      ? undefined
                      : isSelected
                        ? boundId !== null
                          ? gfxById.get(boundId)?.name || draft.boundGraphicsMacro
                          : undefined
                        : saved?.boundGraphicsMacro;

                    const isExactOnActiveMap =
                      exactTarget !== null &&
                      exactTarget.mapGroup === activeMap.group &&
                      exactTarget.mapNum === activeMap.num;
                    const isGfxOnActiveMap =
                      !exactTarget &&
                      boundId !== null &&
                      (activeMapGfxIdSet.has(boundId) ||
                        Boolean(boundMacro && activeMapGfxMacroSet.has(boundMacro)));
                    const onMap = isExactOnActiveMap || isGfxOnActiveMap;

                    let bindingBadgeText = '';
                    let bindingBadgeTone: 'exact' | 'npc' | 'script' = 'script';
                    if (exactTarget && (isEnabled || isSelected)) {
                      bindingBadgeText = `🎯 地图NPC #${exactTarget.localId} · ${exactTarget.mapLabel}`;
                      bindingBadgeTone = 'exact';
                    } else if (boundId !== null && (isEnabled || isSelected)) {
                      const opt =
                        (boundMacro ? gfxByMacro.get(boundMacro) : undefined) ||
                        gfxById.get(boundId);
                      bindingBadgeText = `🌐 ${opt ? opt.shortLabel : `#${boundId}`}`;
                      bindingBadgeTone = 'npc';
                    } else if (isEnabled || (isSelected && (displayName || thumb))) {
                      bindingBadgeText = '📜 脚本专用';
                      bindingBadgeTone = 'script';
                    }

                    return (
                      <button
                        key={slotId}
                        type="button"
                        onClick={() => handleSelectSlot(slotId)}
                        style={{
                          width: '100%',
                          textAlign: 'left',
                          padding: '6px 7px',
                          borderRadius: 7,
                          border: isSelected
                            ? '1px solid var(--accent-jade-bright)'
                            : isEnabled
                              ? '1px solid var(--border-default)'
                              : '1px solid transparent',
                          background: isSelected
                            ? 'var(--bg-active)'
                            : isEnabled
                              ? 'var(--bg-elevated)'
                              : 'transparent',
                          color: 'var(--text-primary)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          cursor: 'pointer',
                          flexShrink: 0,
                          transition: 'background 0.12s ease, border-color 0.12s ease',
                        }}
                      >
                        {/* Borderless transparent portrait thumbnail (NO box frame!) */}
                        {thumb ? (
                          <div
                            style={{
                              width: 38,
                              height: 38,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                              background: 'transparent',
                            }}
                          >
                            <PortraitThumbCanvas
                              pixels={thumb.pixels}
                              palette={thumb.palette}
                              displaySize={38}
                              hFlip={thumb.hFlip}
                            />
                          </div>
                        ) : (
                          <div
                            style={{
                              width: 38,
                              height: 38,
                              borderRadius: 6,
                              border: '1px dashed var(--border-strong)',
                              background: 'rgba(255,255,255,0.02)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: 'var(--text-muted)',
                              fontSize: 10.5,
                              flexShrink: 0,
                            }}
                          >
                            <User size={15} opacity={0.5} />
                          </div>
                        )}

                        <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 5,
                              minWidth: 0,
                            }}
                          >
                            <span
                              className="mono"
                              style={{
                                fontSize: 10.5,
                                fontWeight: 700,
                                color: isSelected
                                  ? 'var(--accent-jade-bright)'
                                  : 'var(--text-muted)',
                                flexShrink: 0,
                              }}
                            >
                              #{slotId}
                            </span>
                            <span
                              style={{
                                fontSize: 12.5,
                                fontWeight: displayName ? 700 : 500,
                                color: displayName
                                  ? 'var(--text-primary)'
                                  : 'var(--text-muted)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {displayName || '未配置槽位'}
                            </span>
                            {isSelected && localDirty && (
                              <span
                                style={{
                                  width: 6,
                                  height: 6,
                                  borderRadius: '50%',
                                  background: 'var(--accent-amber)',
                                  flexShrink: 0,
                                }}
                                title="未保存修改"
                              />
                            )}
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                            {bindingBadgeText ? (
                              <span
                                className="badge"
                                style={{
                                  fontSize: 10,
                                  padding: '0 5px',
                                  maxWidth: '100%',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                  color:
                                    bindingBadgeTone === 'exact'
                                      ? '#5eead4'
                                      : bindingBadgeTone === 'npc'
                                        ? 'var(--accent-sky)'
                                        : 'var(--text-secondary)',
                                  borderColor:
                                    bindingBadgeTone === 'exact'
                                      ? 'hsla(170, 76%, 54%, 0.42)'
                                      : undefined,
                                }}
                                title={bindingBadgeText}
                              >
                                {bindingBadgeText}
                              </span>
                            ) : (
                              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                                点击配置立绘与铭牌
                              </span>
                            )}
                            {onMap && (isEnabled || isSelected) && (
                              <span
                                className="badge"
                                style={{
                                  fontSize: 10,
                                  padding: '0 5px',
                                  color: '#4ef5a8',
                                  background: 'hsla(156, 74%, 42%, 0.22)',
                                  borderColor: 'hsla(156, 74%, 52%, 0.45)',
                                }}
                              >
                                {isExactOnActiveMap ? '📍 本图专属' : '📍 本图有此NPC'}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* ==================== RIGHT: LIVE PREVIEW + 3 CONFIG CARDS ==================== */}
            <div
              style={{
                minWidth: 0,
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              {/* v7.1: Direct-Entry Target NPC Guidance Banner */}
              {initialTargetNpc && (
                <div
                  style={{
                    padding: '9px 12px',
                    borderRadius: 9,
                    background:
                      'linear-gradient(135deg, hsla(164, 48%, 14%, 0.96), hsla(188, 42%, 12%, 0.96))',
                    border: '1px solid hsla(165, 76%, 52%, 0.5)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <NpcMiniSpriteCanvas
                    engine={engine}
                    graphicsId={initialTargetNpc.graphicsId}
                    size={38}
                  />
                  <div
                    style={{
                      flex: '1 1 220px',
                      minWidth: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div
                      style={{
                        fontSize: 12.5,
                        fontWeight: 700,
                        color: '#ecfdf5',
                        lineHeight: 1.45,
                      }}
                    >
                      🎯 正在为「{initialTargetNpc.mapLabel}」的 NPC #{initialTargetNpc.localId}{' '}
                      配置专属无边框头像 &amp; 姓名牌 — 上传 PNG 填好名字后点击保存即可！
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span
                        className="badge"
                        style={{
                          color: '#5eead4',
                          borderColor: 'hsla(170, 76%, 54%, 0.45)',
                        }}
                      >
                        {initialLaunch.matchedExistingExactSlotId !== null
                          ? `已定位专属槽位 #${initialLaunch.matchedExistingExactSlotId}`
                          : `已自动预选空闲槽位 #${initialLaunch.slotId}（精确单 NPC 模式）`}
                      </span>
                      {initialTargetGlobalSlot &&
                        initialTargetGlobalSlot.slotId !== selectedSlotId && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ height: 22, fontSize: 10.5, padding: '0 7px' }}
                            onClick={() => handleSelectSlot(initialTargetGlobalSlot.slotId)}
                          >
                            也可编辑外观共享槽 #{initialTargetGlobalSlot.slotId}{' '}
                            <ArrowRight size={11} />
                          </button>
                        )}
                    </div>
                  </div>
                </div>
              )}

              {/* -------- LIVE 240x160 GBA PREVIEW CARD -------- */}
              <div
                className="card-box"
                style={{
                  background:
                    'linear-gradient(145deg, hsla(168, 16%, 12%, 0.98), hsla(175, 22%, 8%, 0.98))',
                  borderColor: 'hsla(156, 68%, 48%, 0.34)',
                  gap: 10,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        background: 'var(--accent-jade-bright)',
                        boxShadow: '0 0 8px var(--accent-jade-bright)',
                        flexShrink: 0,
                      }}
                    />
                    <span style={{ fontWeight: 700, fontSize: 13 }}>
                      实时 240×160 GBA 实机对话效果预览（槽位 #{selectedSlotId}）
                    </span>
                    <span className="badge" style={{ color: 'var(--accent-sky)' }}>
                      无边框透明悬浮
                    </span>
                  </div>

                  {/* Quick preview theme switcher (non-destructive, defaults to current uiTheme) */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${previewThemeOverride === 'follow' ? 'active' : ''}`}
                      style={{ height: 23, fontSize: 10.5, padding: '0 7px' }}
                      onClick={() => setPreviewThemeOverride('follow')}
                      title="自动跟随「UI 主题工坊」当前生效的对话框配色"
                    >
                      跟随主题({dialogueThemeOptions.find((t) => t.id === (uiTheme.dialogueStyle ?? 0))?.nameZh || '默认'})
                    </button>
                    {dialogueThemeOptions.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className={`btn btn-sm ${previewThemeOverride === t.id ? 'active' : ''}`}
                        style={{
                          height: 23,
                          fontSize: 10.5,
                          padding: '0 6px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                        onClick={() => setPreviewThemeOverride(t.id)}
                        title={`仅在预览窗试看「${t.nameZh}」对话框底色效果`}
                      >
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: 2,
                            background: t.bg,
                            border: `1.5px solid ${t.borderOuter}`,
                          }}
                        />
                        {t.nameZh.slice(0, 2)}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-start' }}>
                  {/* 240x160 Crisp 2x GBA Screen */}
                  <div
                    style={{
                      flex: '1 1 300px',
                      maxWidth: 496,
                      minWidth: 0,
                      padding: 7,
                      borderRadius: 10,
                      background: '#090e0d',
                      border: '2px solid hsla(165, 18%, 45%, 0.35)',
                      boxShadow: 'inset 0 2px 10px rgba(0,0,0,0.85), 0 8px 20px rgba(0,0,0,0.45)',
                    }}
                  >
                    <canvas
                      ref={previewCanvasRef}
                      className="pixelated"
                      style={{
                        width: '100%',
                        maxWidth: 480,
                        height: 'auto',
                        aspectRatio: '3 / 2',
                        display: 'block',
                        margin: '0 auto',
                        borderRadius: 4,
                      }}
                    />
                  </div>

                  {/* Right Side: Live Sample Dialogue Tester & Coordinate Readout */}
                  <div
                    style={{
                      flex: '1 1 210px',
                      minWidth: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div>
                      <label className="field-lbl" htmlFor="portrait-sample-dialogue">
                        💬 试写对话台词（实时预览排版效果）
                      </label>
                      <textarea
                        id="portrait-sample-dialogue"
                        className="input"
                        rows={2}
                        value={sampleDialogue}
                        onChange={(e) => setSampleDialogue(e.target.value)}
                        placeholder="输入任意中英文试写台词..."
                        style={{ minHeight: 52, fontSize: 12 }}
                      />
                    </div>

                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {QUICK_SAMPLE_LINES.map((line, idx) => (
                        <button
                          key={idx}
                          type="button"
                          className="btn btn-sm"
                          style={{
                            height: 22,
                            fontSize: 10.5,
                            padding: '0 6px',
                            color: 'var(--text-secondary)',
                          }}
                          onClick={() => setSampleDialogue(line)}
                        >
                          例句 {idx + 1}
                        </button>
                      ))}
                    </div>

                    <div
                      style={{
                        padding: '7px 9px',
                        borderRadius: 7,
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        fontSize: 11.5,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ color: 'var(--text-muted)' }}>立绘实机坐标</span>
                        <span className="mono" style={{ color: 'var(--accent-jade-bright)' }}>
                          {draft.hasPortrait
                            ? `x=${draft.side === 'left' ? '6..70' : '170..234'}, y=${52 + draft.yOffset}..${116 + draft.yOffset}`
                            : '仅显示姓名牌（无立绘）'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ color: 'var(--text-muted)' }}>姓名铭牌位置</span>
                        <span className="mono" style={{ color: 'var(--accent-sky)' }}>
                          {draft.speakerName.trim()
                            ? !draft.hasPortrait
                              ? '对话框左上 (x=8起)'
                              : draft.side === 'left'
                                ? '头像右侧紧贴 (x=72起)'
                                : '头像左侧紧贴 (止x=168)'
                            : '未填写姓名（隐藏）'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ color: 'var(--text-muted)' }}>触发方式</span>
                        <span
                          style={{
                            fontWeight: 600,
                            color:
                              draft.bindMode === 'exact_npc'
                                ? '#5eead4'
                                : draft.bindMode === 'npc'
                                  ? 'var(--accent-sky)'
                                  : 'var(--accent-amber)',
                          }}
                        >
                          {draft.bindMode === 'exact_npc'
                            ? draftHasExactTarget
                              ? `🎯 仅「${draftExactMapDisplayName}」NPC #${draft.boundLocalId}`
                              : '🎯 精确单 NPC（待点选）'
                            : draft.bindMode === 'npc'
                              ? `🌐 外观共享 ${selectedGfxOption ? selectedGfxOption.shortLabel : '未选'}`
                              : `📜 剧情脚本 #${selectedSlotId}`}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* ==================== CARD 1: UPLOAD BORDERLESS PNG PORTRAIT ==================== */}
              <div className="card-box" style={{ gap: 10 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <ImageIcon size={15} color="var(--accent-jade-bright)" />
                    <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                      1. 🎭 上传无边框 PNG 人物头像（64×64 · 自动去底 &amp; 15 色 GBA 量化）
                    </span>
                  </div>
                  <span className="badge">0 号色完全透明</span>
                </div>

                {/* Upload Dropzone + Current 64x64 Transparent Preview + Actions */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragOver(true);
                  }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={handleDropFile}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 12,
                    padding: 10,
                    borderRadius: 8,
                    border: isDragOver
                      ? '1.5px dashed var(--accent-jade-bright)'
                      : '1px dashed var(--border-strong)',
                    background: isDragOver
                      ? 'hsla(156, 68%, 41%, 0.14)'
                      : 'var(--bg-input)',
                    transition: 'border-color 0.15s ease, background 0.15s ease',
                  }}
                >
                  {/* Transparent Checkerboard Preview of 64x64 Result */}
                  <div
                    style={{
                      width: 72,
                      height: 72,
                      borderRadius: 8,
                      flexShrink: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundImage:
                        'linear-gradient(45deg, rgba(255,255,255,0.06) 25%, transparent 25%), linear-gradient(-45deg, rgba(255,255,255,0.06) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.06) 75%), linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.06) 75%)',
                      backgroundSize: '12px 12px',
                      backgroundPosition: '0 0, 0 6px, 6px -6px, -6px 0px',
                      border: '1px solid var(--border-default)',
                    }}
                  >
                    {draft.hasPortrait && draft.pixels && draft.palette ? (
                      <PortraitThumbCanvas
                        pixels={draft.pixels}
                        palette={draft.palette}
                        displaySize={64}
                        hFlip={draft.hFlip}
                      />
                    ) : (
                      <span style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'center' }}>
                        暂无头像
                      </span>
                    )}
                  </div>

                  {/* Upload Controls */}
                  <div style={{ flex: '1 1 200px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ whiteSpace: 'normal', height: 'auto', minHeight: 32, padding: '6px 12px' }}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Upload size={14} /> 上传 PNG / WebP / JPG 人物头像
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ height: 32 }}
                        disabled={!draft.hasPortrait || !draft.pixels}
                        onClick={() => void handleExportPortraitPng()}
                      >
                        <Download size={13} /> 📤 导出 64×64 PNG
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        style={{ height: 32 }}
                        disabled={!draft.hasPortrait}
                        onClick={handleClearPortraitImage}
                      >
                        <Trash2 size={13} /> 🗑️ 清空头像（仅留姓名牌）
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/webp,image/jpeg"
                        style={{ display: 'none' }}
                        onChange={handleFileInputChange}
                      />
                    </div>

                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                      {rawUpload ? (
                        <span>
                          已载入原图 <b className="mono">{rawUpload.fileName}</b>（{rawUpload.width}×
                          {rawUpload.height}），切换下方抠图/缩放选项可<b>实时无损重算</b>！
                        </span>
                      ) : (
                        <span>
                          支持直接拖入任意尺寸 PNG / WebP / JPG 半身像，自动转为 GBA 4bpp（15 色 + 0 号透明），彻底无方框！
                        </span>
                      )}
                    </div>

                    {/* 15-color GBA Palette Swatches Preview */}
                    {draft.hasPortrait && draft.palette && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 10.5, color: 'var(--text-muted)', marginRight: 2 }}>
                          GBA 16色板:
                        </span>
                        <span
                          title="色号 #0：完全透明"
                          style={{
                            width: 14,
                            height: 14,
                            borderRadius: 3,
                            border: '1px solid var(--border-strong)',
                            background:
                              'repeating-conic-gradient(#555 0% 25%, #222 0% 50%) 50% / 6px 6px',
                            display: 'inline-block',
                          }}
                        />
                        {draft.palette.slice(1).map((col, idx) => (
                          <span
                            key={idx + 1}
                            title={`色号 #${idx + 1}: ${rgbToHex(col)}`}
                            style={{
                              width: 14,
                              height: 14,
                              borderRadius: 3,
                              background: rgbToHex(col),
                              border: '1px solid rgba(255,255,255,0.2)',
                              display: 'inline-block',
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Smart Matting & Framing Options */}
                <div
                  style={{
                    padding: '9px 10px',
                    borderRadius: 7,
                    background: 'var(--bg-rail)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 6,
                    }}
                  >
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>
                      🪄 智能抠图与构图选项
                    </span>
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        fontSize: 11.5,
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={autoTrim}
                        onChange={(e) => handleUpdateMatteOption({ autoTrim: e.target.checked })}
                      />
                      自动裁掉多余透明留白
                    </label>
                  </div>

                  {/* Row 1: Transparency Handling */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <span className="field-lbl" style={{ marginBottom: 0 }}>
                      透明去底处理
                    </span>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                        gap: 6,
                      }}
                    >
                      <button
                        type="button"
                        className={`btn btn-sm ${matteMode === 'alpha' ? 'active' : ''}`}
                        style={{
                          whiteSpace: 'normal',
                          height: 'auto',
                          minHeight: 30,
                          padding: '5px 8px',
                          fontSize: 11.5,
                        }}
                        onClick={() => handleUpdateMatteOption({ matteMode: 'alpha' })}
                      >
                        保留原图 PNG 透明通道（推荐）
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${matteMode === 'corners' ? 'active' : ''}`}
                        style={{
                          whiteSpace: 'normal',
                          height: 'auto',
                          minHeight: 30,
                          padding: '5px 8px',
                          fontSize: 11.5,
                        }}
                        onClick={() => handleUpdateMatteOption({ matteMode: 'corners' })}
                      >
                        自动抠除四角纯色背景（白底/绿幕）
                      </button>
                    </div>

                    {matteMode === 'corners' && (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          flexWrap: 'wrap',
                          padding: '4px 6px',
                          borderRadius: 5,
                          background: 'var(--bg-input)',
                        }}
                      >
                        <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                          抠图容差:
                        </span>
                        <input
                          type="range"
                          min={12}
                          max={80}
                          step={2}
                          value={matteTolerance}
                          onChange={(e) =>
                            handleUpdateMatteOption({ matteTolerance: Number(e.target.value) })
                          }
                          style={{ flex: '1 1 120px', minWidth: 90 }}
                        />
                        <span className="badge mono">{matteTolerance}</span>
                      </div>
                    )}
                  </div>

                  {/* Row 2: Fit Mode + Scale Style */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                      gap: 8,
                    }}
                  >
                    <div>
                      <span className="field-lbl">缩放适配构图</span>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {(
                          [
                            ['bottom', '底部贴合居中（半身像最佳）'],
                            ['center', '完整居中显示'],
                            ['cover', '铺满裁切'],
                          ] as [FitMode, string][]
                        ).map(([modeKey, label]) => (
                          <button
                            key={modeKey}
                            type="button"
                            className={`btn btn-sm ${fitMode === modeKey ? 'active' : ''}`}
                            style={{
                              flex: '1 1 auto',
                              whiteSpace: 'normal',
                              height: 'auto',
                              minHeight: 28,
                              padding: '4px 7px',
                              fontSize: 11,
                            }}
                            onClick={() => handleUpdateMatteOption({ fitMode: modeKey })}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="field-lbl">像素化缩放风格</span>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className={`btn btn-sm ${scaleStyle === 'nearest' ? 'active' : ''}`}
                          style={{
                            flex: '1 1 auto',
                            whiteSpace: 'normal',
                            height: 'auto',
                            minHeight: 28,
                            padding: '4px 7px',
                            fontSize: 11,
                          }}
                          onClick={() => handleUpdateMatteOption({ scaleStyle: 'nearest' })}
                        >
                          清晰像素邻近缩放
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${scaleStyle === 'smooth' ? 'active' : ''}`}
                          style={{
                            flex: '1 1 auto',
                            whiteSpace: 'normal',
                            height: 'auto',
                            minHeight: 28,
                            padding: '4px 7px',
                            fontSize: 11,
                          }}
                          onClick={() => handleUpdateMatteOption({ scaleStyle: 'smooth' })}
                        >
                          平滑插值（高清二次元立绘）
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 4 Built-in Zero-Barrier Transparent Pixel Portrait Presets */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    ✨ 零门槛自带示范立绘（没准备 PNG？点一下立刻试用透明像素头像！）
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(128px, 1fr))',
                      gap: 8,
                    }}
                  >
                    {builtinPresets.map((preset) => (
                      <button
                        key={preset.key}
                        type="button"
                        onClick={() => handleApplyBuiltinPreset(preset)}
                        style={{
                          padding: '7px 8px',
                          borderRadius: 8,
                          border: '1px solid var(--border-default)',
                          background: 'var(--bg-input)',
                          color: 'var(--text-primary)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          cursor: 'pointer',
                          textAlign: 'left',
                          minWidth: 0,
                          transition: 'border-color 0.14s ease, background 0.14s ease',
                        }}
                      >
                        <PortraitThumbCanvas
                          pixels={preset.pixels}
                          palette={preset.palette}
                          displaySize={40}
                        />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              fontSize: 12,
                              fontWeight: 700,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {preset.title}
                          </div>
                          <div style={{ fontSize: 10.5, color: 'var(--accent-jade-bright)' }}>
                            {preset.tag}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* ==================== CARD 2: SPEAKER NAMEPLATE UI & PLACEMENT ==================== */}
              <div className="card-box" style={{ gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                    2. 🏷️ 人物姓名小 UI &amp; 摆放位置
                  </span>
                  <span className="badge">支持 4,006 简体中文</span>
                </div>

                {/* Speaker Name Input */}
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 6,
                      flexWrap: 'wrap',
                      marginBottom: 4,
                    }}
                  >
                    <label className="field-lbl" htmlFor="portrait-speaker-name" style={{ marginBottom: 0 }}>
                      人物姓名（实时渲染在头像旁边的精致铭牌里；留空则隐藏铭牌）
                    </label>
                    <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      {draft.speakerName.trim().length} 字 · 建议 1~6 个汉字最佳居中
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      id="portrait-speaker-name"
                      type="text"
                      className="input"
                      maxLength={18}
                      value={draft.speakerName}
                      onChange={(e) => {
                        setDraft((prev) => ({ ...prev, speakerName: e.target.value }));
                        setLocalDirty(true);
                      }}
                      placeholder="例如：小遥、猫猫导师、大吾、小田卷博士..."
                    />
                    {draft.speakerName && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ height: 31, flexShrink: 0 }}
                        onClick={() => {
                          setDraft((prev) => ({ ...prev, speakerName: '' }));
                          setLocalDirty(true);
                        }}
                      >
                        清空
                      </button>
                    )}
                  </div>

                  {unsupportedNameChars.length > 0 && (
                    <div
                      style={{
                        marginTop: 6,
                        padding: '6px 9px',
                        borderRadius: 6,
                        background: 'var(--accent-amber-soft)',
                        border: '1px solid hsla(38, 92%, 56%, 0.45)',
                        color: 'var(--accent-amber)',
                        fontSize: 11.5,
                      }}
                    >
                      ⚠️ 检测到 GBA 中文字库暂不支持的生僻字：
                      <b>{unsupportedNameChars.join('、')}</b>（请替换为常用汉字或字母以确保实机正常显示）
                    </div>
                  )}
                </div>

                {/* Side Placement Two-Choice Buttons */}
                <div>
                  <span className="field-lbl">头像与姓名牌摆放方位</span>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                      gap: 8,
                    }}
                  >
                    <button
                      type="button"
                      className={`btn ${draft.side === 'left' ? 'active' : ''}`}
                      style={{
                        whiteSpace: 'normal',
                        height: 'auto',
                        minHeight: 36,
                        padding: '7px 10px',
                        fontSize: 12,
                      }}
                      onClick={() => {
                        setDraft((prev) => ({ ...prev, side: 'left' }));
                        setLocalDirty(true);
                      }}
                    >
                      ⬅️ 头像在左 · 姓名牌在旁（经典）
                    </button>
                    <button
                      type="button"
                      className={`btn ${draft.side === 'right' ? 'active' : ''}`}
                      style={{
                        whiteSpace: 'normal',
                        height: 'auto',
                        minHeight: 36,
                        padding: '7px 10px',
                        fontSize: 12,
                      }}
                      onClick={() => {
                        setDraft((prev) => ({ ...prev, side: 'right' }));
                        setLocalDirty(true);
                      }}
                    >
                      ➡️ 头像在右 · 姓名牌在旁
                    </button>
                  </div>
                </div>

                {/* Horizontal Flip + Vertical Y Offset Controls */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                    gap: 10,
                    alignItems: 'center',
                  }}
                >
                  {/* H-Flip Switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draft.hFlip}
                    className={`btn ${draft.hFlip ? 'active' : ''}`}
                    style={{
                      justifyContent: 'space-between',
                      whiteSpace: 'normal',
                      height: 'auto',
                      minHeight: 36,
                      padding: '6px 10px',
                    }}
                    onClick={() => {
                      setDraft((prev) => ({ ...prev, hFlip: !prev.hFlip }));
                      setLocalDirty(true);
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <FlipHorizontal2 size={14} /> ↔️ 水平镜像翻转头像
                    </span>
                    <span className="badge">{draft.hFlip ? '已翻转' : '原方向'}</span>
                  </button>

                  {/* Y-Offset Fine-Tuning Slider */}
                  <div
                    style={{
                      padding: '6px 9px',
                      borderRadius: 7,
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                        ↕️ 上下贴合微调 (-12 ~ +12 px)
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                        <span className="badge mono" style={{ color: 'var(--accent-jade-bright)' }}>
                          {draft.yOffset > 0 ? `+${draft.yOffset}` : draft.yOffset} px
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ height: 22, fontSize: 10.5, padding: '0 6px' }}
                          disabled={draft.yOffset === 0}
                          onClick={() => {
                            setDraft((prev) => ({ ...prev, yOffset: 0 }));
                            setLocalDirty(true);
                          }}
                        >
                          <RotateCcw size={10} /> 复归 0
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={1}
                      value={draft.yOffset}
                      onChange={(e) => {
                        setDraft((prev) => ({ ...prev, yOffset: Number(e.target.value) }));
                        setLocalDirty(true);
                      }}
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>
              </div>

              {/* ==================== CARD 3: BIND TO MAP NPC / SCRIPT TRIGGER ==================== */}
              <div className="card-box" style={{ gap: 10 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Link2 size={15} color="var(--accent-jade-bright)" />
                    <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                      3. 🎯 绑定地图 NPC / 外观 / 剧情脚本（C 引擎自动生效）
                    </span>
                  </div>
                  <span className="badge" style={{ color: '#5eead4' }}>
                    优先级：单NPC &gt; 全局外观
                  </span>
                </div>

                {/* 3-Mode Selector: exact_npc / npc / script */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
                    gap: 8,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setDraft((prev) => {
                        if (
                          prev.boundMapGroup !== null &&
                          prev.boundMapNum !== null &&
                          prev.boundLocalId !== null
                        ) {
                          return { ...prev, bindMode: 'exact_npc' };
                        }
                        if (initialTargetNpc) {
                          return {
                            ...prev,
                            bindMode: 'exact_npc',
                            boundMapGroup: initialTargetNpc.mapGroup,
                            boundMapNum: initialTargetNpc.mapNum,
                            boundLocalId: initialTargetNpc.localId,
                            boundMapLabel:
                              initialTargetNpc.mapLabel || activeMap.label || activeMap.name,
                          };
                        }
                        if (activeMap.objectEvents.length > 0) {
                          const firstEv = activeMap.objectEvents[0];
                          return {
                            ...prev,
                            bindMode: 'exact_npc',
                            boundMapGroup: activeMap.group,
                            boundMapNum: activeMap.num,
                            boundLocalId: getEffectiveNpcLocalId(firstEv, 0),
                            boundMapLabel: activeMap.label || activeMap.name,
                          };
                        }
                        return { ...prev, bindMode: 'exact_npc' };
                      });
                      setLocalDirty(true);
                    }}
                    style={{
                      padding: '9px 10px',
                      borderRadius: 8,
                      border:
                        draft.bindMode === 'exact_npc'
                          ? '1.5px solid #2dd4bf'
                          : '1px solid var(--border-default)',
                      background:
                        draft.bindMode === 'exact_npc'
                          ? 'hsla(170, 56%, 22%, 0.34)'
                          : 'var(--bg-input)',
                      color: 'var(--text-primary)',
                      textAlign: 'left',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        fontWeight: 700,
                        fontSize: 12.5,
                      }}
                    >
                      <Crosshair size={13} color="#2dd4bf" />
                      🎯 精确绑定地图单个 NPC
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                      仅对此地图这 <b>1 个指定 NPC</b> 生效（含定点宝可梦），不影响同外观路人，<b>最高优先级</b>！
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const fallbackGfx =
                        draftSelectedActiveMapNpc &&
                        (draftSelectedActiveMapNpc.graphicsId & 0x4000) === 0
                          ? draftSelectedActiveMapNpc.graphicsId
                          : defaultSuggestedGfxId;
                      setDraft((prev) => ({
                        ...prev,
                        bindMode: 'npc',
                        boundGraphicsId: prev.boundGraphicsId ?? fallbackGfx,
                        boundGraphicsMacro:
                          prev.boundGraphicsMacro ??
                          (fallbackGfx !== null ? gfxById.get(fallbackGfx)?.name : undefined),
                      }));
                      setLocalDirty(true);
                    }}
                    style={{
                      padding: '9px 10px',
                      borderRadius: 8,
                      border:
                        draft.bindMode === 'npc'
                          ? '1.5px solid var(--accent-sky)'
                          : '1px solid var(--border-default)',
                      background:
                        draft.bindMode === 'npc'
                          ? 'hsla(199, 86%, 58%, 0.14)'
                          : 'var(--bg-input)',
                      color: 'var(--text-primary)',
                      textAlign: 'left',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        fontWeight: 700,
                        fontSize: 12.5,
                      }}
                    >
                      <Globe size={13} color="var(--accent-sky)" />
                      🌐 按 NPC 外观全图共享
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                      全游戏所有使用相同 <code>OBJ_EVENT_GFX_*</code> 行走图的 NPC 自动共享立绘 + 姓名牌。
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setDraft((prev) => ({ ...prev, bindMode: 'script' }));
                      setLocalDirty(true);
                    }}
                    style={{
                      padding: '9px 10px',
                      borderRadius: 8,
                      border:
                        draft.bindMode === 'script'
                          ? '1.5px solid var(--accent-amber)'
                          : '1px solid var(--border-default)',
                      background:
                        draft.bindMode === 'script'
                          ? 'hsla(38, 92%, 56%, 0.14)'
                          : 'var(--bg-input)',
                      color: 'var(--text-primary)',
                      textAlign: 'left',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        fontWeight: 700,
                        fontSize: 12.5,
                      }}
                    >
                      <ScrollText size={13} color="var(--accent-amber)" />
                      📜 剧情脚本专用槽
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                      不自动绑定地图 NPC，可在剧情过场 / 积木中通过 <code>special</code> 按需呼出差分立绘。
                    </div>
                  </button>
                </div>

                {/* Mode 1 Details: Interactive Current-Map NPC Canvas + Quick Avatar Card List */}
                {draft.bindMode === 'exact_npc' ? (
                  <div
                    style={{
                      padding: '10px 11px',
                      borderRadius: 8,
                      background: 'var(--bg-rail)',
                      border: '1px solid hsla(170, 72%, 48%, 0.32)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    {/* Cross-Map Exact Binding Preservation Card */}
                    {isDraftExactOnOtherMap && (
                      <div
                        style={{
                          padding: '9px 10px',
                          borderRadius: 7,
                          background: 'hsla(215, 42%, 16%, 0.72)',
                          border: '1px solid hsla(199, 86%, 58%, 0.48)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 6,
                            flexWrap: 'wrap',
                          }}
                        >
                          <span
                            style={{
                              fontSize: 12,
                              fontWeight: 700,
                              color: '#bae6fd',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                            }}
                          >
                            <MapIcon size={13} color="#38bdf8" />
                            已绑定至地图：{draftExactMapDisplayName} · NPC #{draft.boundLocalId}
                          </span>
                          <span className="badge mono" style={{ color: '#7dd3fc' }}>
                            Group {draft.boundMapGroup}, Map {draft.boundMapNum}, LocalID #
                            {draft.boundLocalId}
                          </span>
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                          该槽位绑定在另一张地图上，<b>不会误清空</b>；如果只需修改头像/姓名牌，直接点底部保存即可。若想改绑到当前地图「
                          {activeMap.label || activeMap.name}」，点击下方地图上的任意 NPC 即可切换。
                        </div>
                      </div>
                    )}

                    {/* Exact-NPC Conflict Warning */}
                    {duplicateExactBindingSlot && (
                      <div
                        style={{
                          padding: '7px 10px',
                          borderRadius: 7,
                          background: 'var(--accent-amber-soft)',
                          border: '1px solid hsla(38, 92%, 56%, 0.46)',
                          color: 'var(--accent-amber)',
                          fontSize: 11.5,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          flexWrap: 'wrap',
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flex: '1 1 200px' }}>
                          <AlertTriangle size={13} style={{ flexShrink: 0 }} />
                          <span>
                            槽位 #{duplicateExactBindingSlot.slotId}
                            {duplicateExactBindingSlot.speakerName
                              ? `「${duplicateExactBindingSlot.speakerName}」`
                              : ''}{' '}
                            已绑定此 NPC，生效时将按槽位号顺序优先（较小槽位号优先）。
                          </span>
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm btn-amber"
                          style={{ height: 24, fontSize: 11, padding: '0 8px', flexShrink: 0 }}
                          onClick={() => handleSelectSlot(duplicateExactBindingSlot.slotId)}
                        >
                          跳去编辑槽位 #{duplicateExactBindingSlot.slotId} <ArrowRight size={11} />
                        </button>
                      </div>
                    )}

                    {/* Active Map Header & Selected Target Readout */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: 12,
                          fontWeight: 700,
                          color: '#5eead4',
                        }}
                      >
                        <MapPin size={13} />
                        🗺️ 在当前地图「{activeMap.label || activeMap.name}」点选 NPC（共{' '}
                        {activeMap.objectEvents.length} 个）
                      </div>
                      {isDraftExactOnActiveMap && draft.boundLocalId !== null && (
                        <span
                          className="badge"
                          style={{
                            color: '#4ef5a8',
                            background: 'hsla(156, 74%, 42%, 0.22)',
                            borderColor: 'hsla(156, 74%, 52%, 0.5)',
                          }}
                        >
                          🎯 当前目标：NPC #{draft.boundLocalId}
                          {draftSelectedActiveMapNpc
                            ? ` · ${getNpcEventShortLabel(draftSelectedActiveMapNpc, gfxById)} (${draftSelectedActiveMapNpc.x}, ${draftSelectedActiveMapNpc.y})`
                            : ''}
                        </span>
                      )}
                    </div>

                    {activeMap.objectEvents.length > 0 ? (
                      <>
                        {/* Interactive Minimap Canvas */}
                        <ActiveMapNpcPickerCanvas
                          activeMap={activeMap}
                          engine={engine}
                          selectedLocalId={draftSelectedLocalIdOnActiveMap}
                          exactSlotByLocalId={exactSlotByLocalIdOnActiveMap}
                          gfxById={gfxById}
                          onPickNpc={handlePickActiveMapNpc}
                          onEmptyMapClick={() =>
                            onNotify('请点击地图上有 NPC 行走图的位置，或从下方快捷卡片选择目标 NPC~')
                          }
                        />

                        {/* Quick NPC Avatar Cards Grid */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                            ⚡ 本图全部 NPC 快捷头像卡片（手机小屏 / NPC 密集时点卡片 1 秒精准选中）：
                          </div>
                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: 'repeat(auto-fill, minmax(168px, 1fr))',
                              gap: 6,
                              maxHeight: 220,
                              overflowY: 'auto',
                              paddingRight: 2,
                            }}
                          >
                            {activeMap.objectEvents.map((ev, idx) => {
                              const localId = getEffectiveNpcLocalId(ev, idx);
                              const isTarget =
                                isDraftExactOnActiveMap && draft.boundLocalId === localId;
                              const otherExactSlots =
                                exactSlotByLocalIdOnActiveMap.get(localId) || [];
                              const globalSlotId =
                                (ev.graphicsId & 0x4000) === 0
                                  ? globalSlotByGfxId.get(ev.graphicsId)
                                  : undefined;
                              const shortNpcLabel = getNpcEventShortLabel(ev, gfxById);

                              return (
                                <button
                                  key={`${localId}-${idx}`}
                                  type="button"
                                  onClick={() => handlePickActiveMapNpc(ev, idx)}
                                  style={{
                                    padding: '6px 7px',
                                    borderRadius: 7,
                                    border: isTarget
                                      ? '1.5px solid #22d3ee'
                                      : otherExactSlots.length > 0
                                        ? '1px solid hsla(262, 76%, 68%, 0.45)'
                                        : '1px solid var(--border-default)',
                                    background: isTarget
                                      ? 'hsla(172, 54%, 19%, 0.5)'
                                      : 'var(--bg-input)',
                                    color: 'var(--text-primary)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 7,
                                    cursor: 'pointer',
                                    textAlign: 'left',
                                    minWidth: 0,
                                    transition: 'border-color 0.12s ease, background 0.12s ease',
                                  }}
                                >
                                  <NpcMiniSpriteCanvas
                                    engine={engine}
                                    graphicsId={ev.graphicsId}
                                    movementType={ev.movementType}
                                    size={34}
                                  />
                                  <div
                                    style={{
                                      minWidth: 0,
                                      flex: 1,
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: 2,
                                    }}
                                  >
                                    <div
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: 4,
                                      }}
                                    >
                                      <span
                                        className="mono"
                                        style={{
                                          fontSize: 11,
                                          fontWeight: 700,
                                          color: isTarget ? '#5eead4' : 'var(--text-primary)',
                                        }}
                                      >
                                        #{localId}
                                      </span>
                                      <span
                                        className="mono"
                                        style={{ fontSize: 10, color: 'var(--text-muted)' }}
                                      >
                                        ({ev.x},{ev.y})
                                      </span>
                                    </div>
                                    <div
                                      style={{
                                        fontSize: 11,
                                        color: 'var(--text-secondary)',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        whiteSpace: 'nowrap',
                                      }}
                                      title={shortNpcLabel}
                                    >
                                      {shortNpcLabel}
                                    </div>
                                    <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                                      {isTarget ? (
                                        <span
                                          className="badge"
                                          style={{
                                            fontSize: 9.5,
                                            padding: '0 4px',
                                            color: '#22d3ee',
                                            borderColor: 'hsla(188, 86%, 53%, 0.5)',
                                          }}
                                        >
                                          🎯 当前目标
                                        </span>
                                      ) : otherExactSlots.length > 0 ? (
                                        <span
                                          className="badge"
                                          style={{
                                            fontSize: 9.5,
                                            padding: '0 4px',
                                            color: '#d8b4fe',
                                            borderColor: 'hsla(270, 76%, 68%, 0.45)',
                                          }}
                                        >
                                          🎯 已绑 #{otherExactSlots[0]}
                                        </span>
                                      ) : globalSlotId !== undefined ? (
                                        <span
                                          className="badge"
                                          style={{
                                            fontSize: 9.5,
                                            padding: '0 4px',
                                            color: 'var(--accent-sky)',
                                            borderColor: 'hsla(199, 86%, 58%, 0.4)',
                                          }}
                                        >
                                          🌐 共享 #{globalSlotId}
                                        </span>
                                      ) : (
                                        <span style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>
                                          未绑定
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </>
                    ) : (
                      <div
                        style={{
                          padding: '12px 10px',
                          borderRadius: 7,
                          background: 'var(--bg-input)',
                          border: '1px dashed var(--border-strong)',
                          fontSize: 11.5,
                          color: 'var(--text-muted)',
                          lineHeight: 1.5,
                        }}
                      >
                        当前地图「{activeMap.label || activeMap.name}」暂无 NPC 事件。可先回到主地图编辑器放置 NPC，或切换为「🌐 按 NPC 外观全图共享」/「📜 剧情脚本专用槽」。
                      </div>
                    )}
                  </div>
                ) : draft.bindMode === 'npc' ? (
                  /* Mode 2 Details: Searchable Grouped NPC Appearance Picker */
                  <div
                    style={{
                      padding: '9px 10px',
                      borderRadius: 8,
                      background: 'var(--bg-rail)',
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    {/* Quick 1-tap chips for NPCs currently on activeMap */}
                    {activeMapGfxList.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 5,
                            fontSize: 11.5,
                            color: 'var(--accent-jade-bright)',
                            fontWeight: 600,
                          }}
                        >
                          <MapPin size={12} />
                          当前地图「{activeMap.label || activeMap.name}」正在使用的 NPC 外观（点一下直接绑定）：
                        </div>
                        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                          {activeMapGfxList.map((opt) => {
                            const isPicked = draft.boundGraphicsId === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                className={`btn btn-sm ${isPicked ? 'active' : ''}`}
                                style={{
                                  height: 'auto',
                                  minHeight: 25,
                                  padding: '3px 8px',
                                  fontSize: 11,
                                  whiteSpace: 'normal',
                                }}
                                onClick={() => {
                                  setDraft((prev) => ({
                                    ...prev,
                                    boundGraphicsId: opt.id,
                                    boundGraphicsMacro: opt.name,
                                  }));
                                  setLocalDirty(true);
                                }}
                              >
                                📍 {opt.shortLabel} ({opt.count}个NPC)
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Search filter for dropdown */}
                    <div style={{ position: 'relative' }}>
                      <Search
                        size={13}
                        style={{
                          position: 'absolute',
                          left: 8,
                          top: '50%',
                          transform: 'translateY(-50%)',
                          color: 'var(--text-muted)',
                          pointerEvents: 'none',
                        }}
                      />
                      <input
                        type="text"
                        className="input"
                        value={gfxSearch}
                        onChange={(e) => setGfxSearch(e.target.value)}
                        placeholder="搜索全部 NPC 外观（中文名 / 宏名 / 编号，如 小遥、博士、原创角色）..."
                        style={{ paddingLeft: 26, height: 29, fontSize: 12 }}
                      />
                    </div>

                    {/* Categorized Select Dropdown */}
                    <div>
                      <label className="field-lbl" htmlFor="portrait-bind-gfx-select">
                        选择绑定的 NPC 外观常量（OBJ_EVENT_GFX_*）
                      </label>
                      <select
                        id="portrait-bind-gfx-select"
                        className="select"
                        value={draft.boundGraphicsId ?? ''}
                        onChange={(e) => {
                          const rawVal = e.target.value;
                          if (!rawVal) return;
                          const nextId = Number(rawVal);
                          const opt = gfxById.get(nextId);
                          setDraft((prev) => ({
                            ...prev,
                            boundGraphicsId: nextId,
                            boundGraphicsMacro: opt?.name,
                          }));
                          setLocalDirty(true);
                        }}
                      >
                        <option value="" disabled>
                          -- 请选择要自动绑定的 NPC 外观 --
                        </option>
                        {draft.boundGraphicsId !== null &&
                          selectedGfxOption &&
                          !filteredGfxGroups.activeMapOpts.some((o) => o.id === draft.boundGraphicsId) &&
                          !filteredGfxGroups.customOpts.some((o) => o.id === draft.boundGraphicsId) &&
                          !filteredGfxGroups.vanillaOpts.some((o) => o.id === draft.boundGraphicsId) && (
                            <optgroup label="当前已选外观">
                              <option value={selectedGfxOption.id}>{selectedGfxOption.label}</option>
                            </optgroup>
                          )}
                        {filteredGfxGroups.activeMapOpts.length > 0 && (
                          <optgroup
                            label={`📍 当前地图「${activeMap.label || activeMap.name}」正在使用的 NPC 外观 (${filteredGfxGroups.activeMapOpts.length})`}
                          >
                            {filteredGfxGroups.activeMapOpts.map((opt) => (
                              <option key={`map-${opt.id}`} value={opt.id}>
                                📍 {opt.label}（本图 {opt.count} 个 NPC 在用）
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {filteredGfxGroups.customOpts.length > 0 && (
                          <optgroup
                            label={`⭐ 原创角色槽 #1 ~ #${customGfxOptions.length}（OBJ_EVENT_GFX_STUDIO_CUSTOM_1..16）`}
                          >
                            {filteredGfxGroups.customOpts.map((opt) => (
                              <option key={`custom-${opt.id}`} value={opt.id}>
                                ⭐ {opt.label}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {filteredGfxGroups.vanillaOpts.length > 0 && (
                          <optgroup
                            label={`🧩 全部游戏 NPC 外观 (${filteredGfxGroups.vanillaOpts.length})`}
                          >
                            {filteredGfxGroups.vanillaOpts.map((opt) => (
                              <option key={`vanilla-${opt.id}`} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {filteredGfxGroups.activeMapOpts.length === 0 &&
                          filteredGfxGroups.customOpts.length === 0 &&
                          filteredGfxGroups.vanillaOpts.length === 0 && (
                            <option value="__no_match__" disabled>
                              未找到匹配的 NPC 外观，请尝试其他搜索词
                            </option>
                          )}
                      </select>
                    </div>

                    {/* Active Binding Status & Duplicate Warning */}
                    {selectedGfxOption && (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: 6,
                          fontSize: 11.5,
                        }}
                      >
                        <span className="mono" style={{ color: 'var(--text-secondary)', wordBreak: 'break-all' }}>
                          当前宏：{selectedGfxOption.name} (ID {selectedGfxOption.id})
                        </span>
                        {isDraftBoundToActiveMap && (
                          <span
                            className="badge"
                            style={{
                              color: '#4ef5a8',
                              background: 'hsla(156, 74%, 42%, 0.22)',
                              borderColor: 'hsla(156, 74%, 52%, 0.45)',
                            }}
                          >
                            📍 当前编辑地图上存在此 NPC
                          </span>
                        )}
                      </div>
                    )}

                    {duplicateBindingSlot && (
                      <div
                        style={{
                          padding: '6px 9px',
                          borderRadius: 6,
                          background: 'var(--accent-amber-soft)',
                          border: '1px solid hsla(38, 92%, 56%, 0.42)',
                          color: 'var(--accent-amber)',
                          fontSize: 11.5,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          flexWrap: 'wrap',
                        }}
                      >
                        <span>
                          ⚠️ 提示：槽位 #{duplicateBindingSlot.slotId}
                          {duplicateBindingSlot.speakerName
                            ? `「${duplicateBindingSlot.speakerName}」`
                            : ''}
                          也绑定了相同 NPC 外观，同一外观在实机上将优先命中编号较小的启用槽位。
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm btn-amber"
                          style={{ height: 24, fontSize: 11, padding: '0 8px', flexShrink: 0 }}
                          onClick={() => handleSelectSlot(duplicateBindingSlot.slotId)}
                        >
                          跳去编辑 #{duplicateBindingSlot.slotId} <ArrowRight size={11} />
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  /* Mode 3 Details: Copyable 2-Line Script Trigger Snippet */
                  <div
                    style={{
                      padding: '9px 10px',
                      borderRadius: 8,
                      background: 'var(--bg-rail)',
                      border: '1px solid hsla(38, 92%, 56%, 0.35)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 6,
                      }}
                    >
                      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-amber)' }}>
                        📜 脚本手动呼出代码（写在 msgbox 对话指令之前即可）：
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm btn-amber"
                        onClick={() => void handleCopyScriptSnippet()}
                      >
                        <Copy size={12} /> 复制 2 行脚本代码
                      </button>
                    </div>
                    <pre
                      className="mono"
                      style={{
                        margin: 0,
                        padding: '8px 10px',
                        borderRadius: 6,
                        background: 'var(--bg-app)',
                        border: '1px solid var(--border-default)',
                        color: 'var(--accent-jade-bright)',
                        fontSize: 12,
                        lineHeight: 1.55,
                        overflowX: 'auto',
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-word',
                      }}
                    >
                      {scriptSnippet}
                    </pre>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                      💡 <b>零代码快捷用法：</b>保存此槽位后，也可直接在主界面顶部
                      <b style={{ color: 'var(--text-primary)' }}>「🧭 剧情与世界 → 剧情脚本积木」</b>
                      里直接下拉勾选本角色，自动生成呼出立绘与姓名牌的完整剧情脚本！
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ==================== BOTTOM ACTION BAR ==================== */}
        <div
          style={{
            padding: '10px 14px',
            borderTop: '1px solid var(--border-default)',
            background: 'var(--bg-rail)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              style={{ whiteSpace: 'normal', height: 'auto', minHeight: 29, padding: '4px 9px' }}
              onClick={handleDeleteCurrentSlot}
            >
              <Trash2 size={13} /> 🗑️ 删除/停用此槽位
            </button>
            {localDirty && (
              <button
                type="button"
                className="btn btn-sm"
                style={{ whiteSpace: 'normal', height: 'auto', minHeight: 29, padding: '4px 9px' }}
                onClick={handleRestoreSavedSlot}
              >
                <RotateCcw size={13} /> 还原上次保存
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              style={{ whiteSpace: 'normal', height: 'auto', minHeight: 29, padding: '4px 9px' }}
              onClick={guardedOpenSourceIde}
            >
              <Code2 size={13} /> 去源码工坊看 studio_dialogue_portraits.h
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-sm" onClick={guardedClose}>
              关闭
            </button>
            <button
              type="button"
              className="btn btn-primary"
              style={{ whiteSpace: 'normal', height: 'auto', minHeight: 33, padding: '6px 12px' }}
              onClick={handleSaveCurrentSlot}
            >
              <CheckCircle2 size={14} /> ✅ 保存此角色立绘与姓名牌
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
