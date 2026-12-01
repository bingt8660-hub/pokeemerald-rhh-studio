import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Compass,
  Download,
  Frame,
  MessageSquare,
  Paintbrush,
  Palette,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { b64ToUint8, uint8ToB64 } from '../rom/globalBackup';
import {
  decodeImageFileToRgba,
  exportIndexedSheetToPngBlob,
  fitRgbaToCanvas,
  quantizeRgbaToIndexed16,
  renderIndexedToRgba,
  snapGbaRgb,
} from '../rom/spriteCodec';
import type {
  RgbColor,
  StudioUiDefaultIcon,
  StudioUiDefaultsCatalog,
  StudioUiDialoguePreset,
  StudioUiThemePatch,
} from '../rom/types';
import { PixelSpriteCanvas } from './PixelSpriteCanvas';

export interface UiThemeWorkshopModalProps {
  uiDefaults: StudioUiDefaultsCatalog;
  uiTheme: StudioUiThemePatch;
  uiThemeDirty: boolean;
  chineseFontEnabled: boolean;
  onSaveUiTheme: (next: StudioUiThemePatch) => void;
  onResetUiTheme: () => void;
  onOpenSourceIde: (filePath: string, searchQuery?: string) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

const GBA_W = 240;
const GBA_H = 160;
const PREVIEW_SCALE = 2;

const CLASSIC_START_MENU_ITEMS = [
  { key: 'pokedex', zh: '图鉴', en: 'POKéDEX' },
  { key: 'pokemon', zh: '宝可梦', en: 'POKéMON' },
  { key: 'bag', zh: '背包', en: 'BAG' },
  { key: 'pokenav', zh: '领航员', en: 'POKéNAV' },
  { key: 'player', zh: '训练家', en: 'BRENDAN' },
  { key: 'save', zh: '存档', en: 'SAVE' },
  { key: 'option', zh: '设置', en: 'OPTION' },
  { key: 'exit', zh: '退出', en: 'EXIT' },
] as const;

const SWSH_SHORT_LABELS: Record<string, { zh: string; en: string }> = {
  pokedex: { zh: '图鉴', en: 'Pokédex' },
  pokemon: { zh: '宝可梦', en: 'Party' },
  bag: { zh: '背包', en: 'Bag' },
  pokenav: { zh: '领航员', en: 'PokéNav' },
  player: { zh: '训练家', en: 'Trainer' },
  save: { zh: '存档', en: 'Save' },
  option: { zh: '设置', en: 'Options' },
  exit: { zh: '退出', en: 'Exit' },
  dexnav: { zh: '导航搜宠', en: 'DexNav' },
  debug: { zh: '调试', en: 'Debug' },
};

const PRESET_ZH_DESC: Record<string, string> = {
  classic: '经典丰缘绿宝石清新薄荷绿边框配雪白内底，原汁原味掌机质感。',
  swsh_dark_gold: '伽勒尔冠军赛黑曜石暗底搭配耀目鎏金边框与象牙白字体，高级感拉满。',
  emerald_neon: '未来赛博翡翠半透明深青玻璃底，搭配荧光青绿双色描边，酷炫科技风。',
  sky_modern: '清澈雪白底面搭配晴空蔚蓝圆角双边框与深海墨蓝字，明快现代耐看。',
};

const DIALOGUE_KEY_SLOTS: {
  idx: number;
  label: string;
  desc: string;
  syncAlso?: number;
}[] = [
  { idx: 13, label: '外边框主色', desc: '色号 #13' },
  { idx: 14, label: '内边框渐变', desc: '色号 #14' },
  { idx: 11, label: '内嵌饰边', desc: '色号 #11' },
  { idx: 12, label: '对话框底色', desc: '色号 #12 (同步#1)', syncAlso: 1 },
  { idx: 2, label: '文字主色', desc: '色号 #2' },
  { idx: 3, label: '文字阴影', desc: '色号 #3' },
];

const BOUNCE_OFFSETS = [0, -1, -2, -1];
const ARROW_OFFSETS = [0, 1, 2, 1];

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

function clonePalette16(pal: RgbColor[] | undefined, fallback: RgbColor[]): RgbColor[] {
  const src = pal && pal.length >= 16 ? pal : fallback;
  return Array.from({ length: 16 }, (_, i) => {
    const c = src[i] || fallback[i] || [0, 0, 0];
    return [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0] as RgbColor;
  });
}

function decodeIndexedWithFallback(b64: string | undefined, expectedLen: number, fallback: number[]): Uint8Array {
  if (b64) {
    try {
      const decoded = b64ToUint8(b64);
      if (decoded.length === expectedLen) return decoded;
    } catch {
      // Fallback to catalog default pixels if corrupted
    }
  }
  const out = new Uint8Array(expectedLen);
  for (let i = 0; i < Math.min(expectedLen, fallback.length); i++) {
    out[i] = fallback[i] & 0x0f;
  }
  return out;
}

function pixelsEqual(a: Uint8Array, b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if ((a[i] & 0x0f) !== (b[i] & 0x0f)) return false;
  }
  return true;
}

function rgbLuminance(c: RgbColor): number {
  return c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;
}

/**
 * Draws an 8x8 tile slice from an indexed pixel sheet directly onto an ImageData buffer (240x160).
 */
function blitIndexedTile(
  dstRgba: Uint8ClampedArray,
  dstW: number,
  dstH: number,
  dstX: number,
  dstY: number,
  srcPixels: Uint8Array,
  srcW: number,
  tileCol: number,
  tileRow: number,
  palette: RgbColor[],
  flipY = false
) {
  const sx0 = tileCol * 8;
  const sy0 = tileRow * 8;
  for (let py = 0; py < 8; py++) {
    const dy = dstY + py;
    if (dy < 0 || dy >= dstH) continue;
    const sy = sy0 + (flipY ? 7 - py : py);
    for (let px = 0; px < 8; px++) {
      const dx = dstX + px;
      if (dx < 0 || dx >= dstW) continue;
      const idx = srcPixels[sy * srcW + (sx0 + px)] & 0x0f;
      if (idx === 0) continue;
      const c = palette[idx] || [0, 0, 0];
      const off = (dy * dstW + dx) * 4;
      dstRgba[off] = c[0];
      dstRgba[off + 1] = c[1];
      dstRgba[off + 2] = c[2];
      dstRgba[off + 3] = 255;
    }
  }
}

/**
 * Blits an indexed sprite (e.g. 16x16 Start Menu icon) onto an ImageData buffer (240x160).
 */
function blitIndexedSprite(
  dstRgba: Uint8ClampedArray,
  dstW: number,
  dstH: number,
  dstX: number,
  dstY: number,
  srcPixels: Uint8Array,
  srcW: number,
  srcH: number,
  palette: RgbColor[]
) {
  for (let py = 0; py < srcH; py++) {
    const dy = dstY + py;
    if (dy < 0 || dy >= dstH) continue;
    for (let px = 0; px < srcW; px++) {
      const dx = dstX + px;
      if (dx < 0 || dx >= dstW) continue;
      const idx = srcPixels[py * srcW + px] & 0x0f;
      if (idx === 0) continue;
      const c = palette[idx] || [0, 0, 0];
      const off = (dy * dstW + dx) * 4;
      dstRgba[off] = c[0];
      dstRgba[off + 1] = c[1];
      dstRgba[off + 2] = c[2];
      dstRgba[off + 3] = 255;
    }
  }
}

/**
 * Renders the authentic pokeemerald 56x16 (7x2 tiles) message box 9-slice at bottom of 240x160 screen.
 */
function drawDialogueBox9Slice(
  dstRgba: Uint8ClampedArray,
  mbPixels: Uint8Array,
  mbW: number,
  mbPalette: RgbColor[]
) {
  const topY = 112; // tile row 14 (height 6 tiles = 48px -> y=112..159)
  const cols = 30;
  // Top border row (y=112)
  blitIndexedTile(dstRgba, GBA_W, GBA_H, 0, topY, mbPixels, mbW, 1, 0, mbPalette, false);
  blitIndexedTile(dstRgba, GBA_W, GBA_H, 8, topY, mbPixels, mbW, 3, 0, mbPalette, false);
  for (let tc = 2; tc <= cols - 3; tc++) {
    blitIndexedTile(dstRgba, GBA_W, GBA_H, tc * 8, topY, mbPixels, mbW, 4, 0, mbPalette, false);
  }
  blitIndexedTile(dstRgba, GBA_W, GBA_H, (cols - 2) * 8, topY, mbPixels, mbW, 5, 0, mbPalette, false);
  blitIndexedTile(dstRgba, GBA_W, GBA_H, (cols - 1) * 8, topY, mbPixels, mbW, 6, 0, mbPalette, false);

  // Middle 4 rows (y=120..151)
  for (let tr = 1; tr <= 4; tr++) {
    const ry = topY + tr * 8;
    blitIndexedTile(dstRgba, GBA_W, GBA_H, 0, ry, mbPixels, mbW, 0, 1, mbPalette, false);
    for (let tc = 1; tc <= cols - 2; tc++) {
      blitIndexedTile(dstRgba, GBA_W, GBA_H, tc * 8, ry, mbPixels, mbW, 2, 1, mbPalette, false);
    }
    blitIndexedTile(dstRgba, GBA_W, GBA_H, (cols - 1) * 8, ry, mbPixels, mbW, 3, 1, mbPalette, false);
  }

  // Bottom border row (y=152, V-flipped top row)
  const botY = topY + 5 * 8;
  blitIndexedTile(dstRgba, GBA_W, GBA_H, 0, botY, mbPixels, mbW, 1, 0, mbPalette, true);
  blitIndexedTile(dstRgba, GBA_W, GBA_H, 8, botY, mbPixels, mbW, 3, 0, mbPalette, true);
  for (let tc = 2; tc <= cols - 3; tc++) {
    blitIndexedTile(dstRgba, GBA_W, GBA_H, tc * 8, botY, mbPixels, mbW, 4, 0, mbPalette, true);
  }
  blitIndexedTile(dstRgba, GBA_W, GBA_H, (cols - 2) * 8, botY, mbPixels, mbW, 5, 0, mbPalette, true);
  blitIndexedTile(dstRgba, GBA_W, GBA_H, (cols - 1) * 8, botY, mbPixels, mbW, 6, 0, mbPalette, true);
}

/**
 * Renders the 24x24 (3x3 tiles) window frame 9-slice for the Start Menu box.
 */
function drawWindowFrame9Slice(
  dstRgba: Uint8ClampedArray,
  x0: number,
  y0: number,
  tilesW: number,
  tilesH: number,
  framePixels: Uint8Array,
  frameW: number,
  framePalette: RgbColor[]
) {
  for (let tr = 0; tr < tilesH; tr++) {
    const srcRow = tr === 0 ? 0 : tr === tilesH - 1 ? 2 : 1;
    for (let tc = 0; tc < tilesW; tc++) {
      const srcCol = tc === 0 ? 0 : tc === tilesW - 1 ? 2 : 1;
      blitIndexedTile(
        dstRgba,
        GBA_W,
        GBA_H,
        x0 + tc * 8,
        y0 + tr * 8,
        framePixels,
        frameW,
        srcCol,
        srcRow,
        framePalette,
        false
      );
    }
  }
}

/**
 * Draws a crisp Littleroot Town emerald pixel backdrop (240x160) with grass, path, trees, house corner,
 * protagonist sprite, and a tiny partner silhouette.
 */
function drawLittlerootBackdrop(ctx: CanvasRenderingContext2D, animTick: number) {
  // Base lush Hoenn grass
  ctx.fillStyle = '#78D078';
  ctx.fillRect(0, 0, GBA_W, GBA_H);

  // Subtle 16x16 grass texture & grass blades
  for (let ty = 0; ty < 10; ty++) {
    for (let tx = 0; tx < 15; tx++) {
      const gx = tx * 16;
      const gy = ty * 16;
      if ((tx + ty) % 2 === 0) {
        ctx.fillStyle = '#70C870';
        ctx.fillRect(gx + 2, gy + 3, 2, 1);
        ctx.fillRect(gx + 10, gy + 11, 2, 1);
      } else {
        ctx.fillStyle = '#88DC80';
        ctx.fillRect(gx + 5, gy + 7, 2, 1);
        ctx.fillRect(gx + 12, gy + 2, 1, 2);
      }
    }
  }

  // Warm sand path (horizontal town road + north exit toward Route 101)
  ctx.fillStyle = '#D0B478';
  ctx.fillRect(0, 68, GBA_W, 30);
  ctx.fillRect(58, 0, 26, 74);
  ctx.fillStyle = '#EAE0B0';
  ctx.fillRect(0, 70, GBA_W, 26);
  ctx.fillRect(60, 0, 22, 74);
  // Path stone speckles
  ctx.fillStyle = '#DFD098';
  for (let px = 8; px < 220; px += 22) {
    ctx.fillRect(px, 75, 4, 2);
    ctx.fillRect(px + 9, 87, 3, 2);
  }
  ctx.fillRect(65, 16, 4, 2);
  ctx.fillRect(72, 38, 3, 2);
  ctx.fillRect(64, 54, 4, 2);

  // Classic Littleroot house corner (top-left)
  ctx.fillStyle = '#405048';
  ctx.fillRect(10, 44, 42, 6); // ground shadow
  ctx.fillStyle = '#F0E8D4';
  ctx.fillRect(10, 24, 40, 22); // cream wall
  ctx.fillStyle = '#D8CCB4';
  ctx.fillRect(10, 42, 40, 4); // wall trim
  // Red-orange gabled roof
  ctx.fillStyle = '#B83838';
  ctx.fillRect(8, 6, 44, 20);
  ctx.fillStyle = '#E05448';
  ctx.fillRect(10, 8, 40, 14);
  ctx.fillStyle = '#F07868';
  ctx.fillRect(10, 10, 40, 2);
  ctx.fillRect(10, 16, 40, 2);
  // Roof eaves shadow
  ctx.fillStyle = '#902828';
  ctx.fillRect(8, 24, 44, 2);
  // Window + Door
  ctx.fillStyle = '#385878';
  ctx.fillRect(15, 29, 10, 9);
  ctx.fillStyle = '#88D8F8';
  ctx.fillRect(16, 30, 8, 7);
  ctx.fillStyle = '#E8F8FF';
  ctx.fillRect(17, 31, 3, 2);
  ctx.fillStyle = '#784828';
  ctx.fillRect(32, 31, 11, 15);
  ctx.fillStyle = '#A86838';
  ctx.fillRect(34, 33, 7, 13);
  ctx.fillStyle = '#F8D848';
  ctx.fillRect(39, 39, 2, 2);

  // Wooden signpost beside road (placed safely left of the widened SwSh menu)
  ctx.fillStyle = '#504028';
  ctx.fillRect(78, 56, 4, 12);
  ctx.fillStyle = '#A87038';
  ctx.fillRect(73, 47, 14, 10);
  ctx.fillStyle = '#D09858';
  ctx.fillRect(74, 48, 12, 8);
  ctx.fillStyle = '#704820';
  ctx.fillRect(76, 50, 8, 1);
  ctx.fillRect(76, 53, 6, 1);

  // Lush Hoenn evergreen tree cluster on left & top
  const drawTree = (tx: number, ty: number) => {
    ctx.fillStyle = '#386840';
    ctx.fillRect(tx + 2, ty + 18, 14, 5);
    ctx.fillStyle = '#1E5834';
    ctx.fillRect(tx + 1, ty + 5, 16, 14);
    ctx.fillStyle = '#2E7C44';
    ctx.fillRect(tx + 2, ty + 3, 14, 13);
    ctx.fillStyle = '#48A458';
    ctx.fillRect(tx + 3, ty + 2, 12, 8);
    ctx.fillStyle = '#70C86C';
    ctx.fillRect(tx + 5, ty + 3, 6, 4);
    ctx.fillStyle = '#684828';
    ctx.fillRect(tx + 7, ty + 18, 4, 4);
  };
  drawTree(-6, 44);
  drawTree(-4, 90);
  drawTree(12, 92);

  // Swaying flowers on grass
  const flowerShift = animTick % 2;
  const flowers: [number, number, string][] = [
    [28, 56, '#F85868'],
    [36, 61, '#F8D848'],
    [45, 55, '#F85868'],
    [34, 101, '#F8D848'],
    [48, 104, '#F8F8F8'],
    [76, 102, '#F86878'],
  ];
  for (const [fx, fy, col] of flowers) {
    ctx.fillStyle = '#388848';
    ctx.fillRect(fx + 1, fy + 3, 2, 2);
    ctx.fillStyle = col;
    ctx.fillRect(fx + flowerShift, fy, 4, 3);
    ctx.fillStyle = '#FFF8A8';
    ctx.fillRect(fx + 1 + flowerShift, fy + 1, 2, 1);
  }

  // Protagonist sprite (Brendan-inspired Hoenn trainer) standing on path at (56, 66)
  const bob = animTick % 4 === 2 ? 1 : 0;
  const px = 52;
  const py = 65 + bob;
  // Ground shadow
  ctx.fillStyle = 'rgba(24, 40, 32, 0.35)';
  ctx.fillRect(px + 2, 85, 12, 3);
  // White beanie hat + dark outline + Emerald headband
  ctx.fillStyle = '#202028';
  ctx.fillRect(px + 3, py, 10, 1);
  ctx.fillRect(px + 2, py + 1, 12, 6);
  ctx.fillStyle = '#F8F8F8';
  ctx.fillRect(px + 3, py + 1, 10, 4);
  ctx.fillStyle = '#20B868';
  ctx.fillRect(px + 3, py + 4, 10, 2);
  ctx.fillStyle = '#F8D848';
  ctx.fillRect(px + 7, py + 4, 2, 2);
  // Face + eyes
  ctx.fillStyle = '#F8D0A8';
  ctx.fillRect(px + 4, py + 6, 8, 5);
  ctx.fillStyle = '#202028';
  ctx.fillRect(px + 5, py + 8, 2, 2);
  ctx.fillRect(px + 9, py + 8, 2, 2);
  // Red jacket & backpack straps
  ctx.fillStyle = '#202028';
  ctx.fillRect(px + 2, py + 11, 12, 6);
  ctx.fillStyle = '#E04040';
  ctx.fillRect(px + 3, py + 11, 10, 5);
  ctx.fillStyle = '#F8F8F8';
  ctx.fillRect(px + 7, py + 11, 2, 5);
  // Hands
  ctx.fillStyle = '#F8D0A8';
  ctx.fillRect(px + 2, py + 14, 2, 2);
  ctx.fillRect(px + 12, py + 14, 2, 2);
  // Shorts & shoes
  ctx.fillStyle = '#304888';
  ctx.fillRect(px + 4, py + 16, 8, 3);
  ctx.fillStyle = '#E04040';
  ctx.fillRect(px + 4, py + 19, 3, 2);
  ctx.fillRect(px + 9, py + 19, 3, 2);

  // Cute yellow follower Pikachu buddy right next to trainer at (36, 72)
  const fx = 34;
  const fy = 73 + (animTick % 2);
  ctx.fillStyle = 'rgba(24, 40, 32, 0.3)';
  ctx.fillRect(fx + 2, 85, 9, 2);
  // Ears
  ctx.fillStyle = '#202028';
  ctx.fillRect(fx + 1, fy - 2, 2, 2);
  ctx.fillRect(fx + 10, fy - 2, 2, 2);
  ctx.fillStyle = '#F8D030';
  ctx.fillRect(fx + 2, fy, 2, 3);
  ctx.fillRect(fx + 9, fy, 2, 3);
  // Head & body
  ctx.fillStyle = '#C89018';
  ctx.fillRect(fx + 2, fy + 2, 9, 10);
  ctx.fillStyle = '#F8D030';
  ctx.fillRect(fx + 3, fy + 2, 7, 9);
  // Eyes & rosy cheeks
  ctx.fillStyle = '#202028';
  ctx.fillRect(fx + 4, fy + 4, 1, 2);
  ctx.fillRect(fx + 8, fy + 4, 1, 2);
  ctx.fillStyle = '#F04848';
  ctx.fillRect(fx + 3, fy + 6, 2, 1);
  ctx.fillRect(fx + 8, fy + 6, 2, 1);
  // Lightning tail
  ctx.fillStyle = '#E0A820';
  ctx.fillRect(fx, fy + 6, 2, 3);
  ctx.fillRect(fx - 1, fy + 4, 2, 3);
}

interface IconThumbCanvasProps {
  pixels: Uint8Array;
  palette: RgbColor[];
  width?: number;
  height?: number;
  displaySize?: number;
}

const IconThumbCanvas: React.FC<IconThumbCanvasProps> = ({
  pixels,
  palette,
  width = 16,
  height = 16,
  displaySize = 32,
}) => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rgba = renderIndexedToRgba(pixels, width, height, palette, { showBgColor: false });
    ctx.clearRect(0, 0, width, height);
    ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  }, [pixels, palette, width, height]);

  return (
    <canvas
      ref={ref}
      className="pixelated"
      style={{
        width: displaySize,
        height: Math.round((displaySize * height) / width),
        display: 'block',
        flexShrink: 0,
      }}
    />
  );
};

export const UiThemeWorkshopModal: React.FC<UiThemeWorkshopModalProps> = ({
  uiDefaults,
  uiTheme,
  uiThemeDirty,
  chineseFontEnabled,
  onSaveUiTheme,
  onResetUiTheme,
  onOpenSourceIde,
  onNotify,
  onClose,
}) => {
  const mbMeta = uiDefaults.textWindowMeta.messageBox;
  const f1Meta = uiDefaults.textWindowMeta.windowFrame1;

  const initialPreset = useMemo(() => {
    const styleId = typeof uiTheme.dialogueStyle === 'number' ? uiTheme.dialogueStyle : 0;
    return uiDefaults.dialoguePresets.find((p) => p.id === styleId) || uiDefaults.dialoguePresets[0];
  }, [uiDefaults.dialoguePresets, uiTheme.dialogueStyle]);

  const [tab, setTab] = useState<'menu' | 'dialogue'>('menu');
  const [swshIconMenu, setSwshIconMenu] = useState<boolean>(Boolean(uiTheme.swshIconMenu));
  const [dialogueStyle, setDialogueStyle] = useState<number>(
    typeof uiTheme.dialogueStyle === 'number' ? uiTheme.dialogueStyle : 0
  );
  const [defaultFrame, setDefaultFrame] = useState<number>(
    typeof uiTheme.defaultFrame === 'number' ? Math.max(0, Math.min(19, uiTheme.defaultFrame)) : 0
  );

  // Start menu icons shared 16-color palette & 10 icon pixel buffers
  const [menuIconsPalette, setMenuIconsPalette] = useState<RgbColor[]>(() =>
    clonePalette16(uiTheme.menuIconsPalette, uiDefaults.palette)
  );
  const [menuIconsPixels, setMenuIconsPixels] = useState<Record<string, Uint8Array>>(() => {
    const map: Record<string, Uint8Array> = {};
    for (const icon of uiDefaults.icons) {
      map[icon.key] = decodeIndexedWithFallback(
        uiTheme.menuIcons?.[icon.key],
        icon.width * icon.height,
        icon.pixels
      );
    }
    return map;
  });

  // Dialogue message_box (56x16) & windowFrame1 (24x24) pixels + palettes
  const [messageBoxPixels, setMessageBoxPixels] = useState<Uint8Array>(() =>
    decodeIndexedWithFallback(
      uiTheme.dialogueMessageBox?.pixelsBase64,
      mbMeta.width * mbMeta.height,
      mbMeta.pixels
    )
  );
  const [messageBoxPalette, setMessageBoxPalette] = useState<RgbColor[]>(() =>
    clonePalette16(
      uiTheme.dialogueMessageBox?.palette,
      initialPreset?.messageBoxPalette || mbMeta.defaultPalette
    )
  );
  const [frame1Pixels, setFrame1Pixels] = useState<Uint8Array>(() =>
    decodeIndexedWithFallback(
      uiTheme.dialogueFrame1?.pixelsBase64,
      f1Meta.width * f1Meta.height,
      f1Meta.pixels
    )
  );
  const [frame1Palette, setFrame1Palette] = useState<RgbColor[]>(() =>
    clonePalette16(
      uiTheme.dialogueFrame1?.palette,
      initialPreset?.windowFramePalette || f1Meta.defaultPalette
    )
  );

  const [localDirty, setLocalDirty] = useState<boolean>(false);

  // Tab 1 icon editor UI states
  const [selectedIconKey, setSelectedIconKey] = useState<string>(
    () => uiDefaults.icons[0]?.key || 'pokedex'
  );
  const [iconKeyTopLeft, setIconKeyTopLeft] = useState<boolean>(true);
  const [showIconPixelEditor, setShowIconPixelEditor] = useState<boolean>(false);
  const iconFileInputRef = useRef<HTMLInputElement | null>(null);

  // Tab 2 custom dialogue asset editor UI states
  const [showDialoguePixelEditor, setShowDialoguePixelEditor] = useState<boolean>(false);
  const [dialogueAssetTarget, setDialogueAssetTarget] = useState<'messageBox' | 'frame1'>(
    'messageBox'
  );
  const [showAllDialoguePalettes, setShowAllDialoguePalettes] = useState<boolean>(false);
  const [dialogueKeyTopLeft, setDialogueKeyTopLeft] = useState<boolean>(true);
  const [dialogueLockPaletteOnUpload, setDialogueLockPaletteOnUpload] = useState<boolean>(true);
  const dialogueFileInputRef = useRef<HTMLInputElement | null>(null);

  // Top GBA live preview states
  const [previewLang, setPreviewLang] = useState<'zh' | 'en'>('zh');
  const [previewSelectedIdx, setPreviewSelectedIdx] = useState<number>(0);
  const [animTick, setAnimTick] = useState<number>(0);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Gentle GBA animation loop for bouncing selected icon + dialogue cursor arrow
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    const step = (now: number) => {
      if (now - lastTime >= 180) {
        lastTime = now;
        setAnimTick((t) => (t + 1) & 0xff);
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const activePreset: StudioUiDialoguePreset = useMemo(() => {
    return (
      uiDefaults.dialoguePresets.find((p) => p.id === dialogueStyle) ||
      uiDefaults.dialoguePresets[0]
    );
  }, [uiDefaults.dialoguePresets, dialogueStyle]);

  const selectedIconMeta: StudioUiDefaultIcon = useMemo(() => {
    return uiDefaults.icons.find((i) => i.key === selectedIconKey) || uiDefaults.icons[0];
  }, [uiDefaults.icons, selectedIconKey]);

  const selectedIconPixels = useMemo(() => {
    return (
      menuIconsPixels[selectedIconMeta.key] ||
      Uint8Array.from(selectedIconMeta.pixels.map((v) => v & 0x0f))
    );
  }, [menuIconsPixels, selectedIconMeta]);

  // Keep previewSelectedIdx clamped when switching classic (8 items) vs SwSh (10 icons)
  const clampedPreviewSelectedIdx = swshIconMenu
    ? Math.min(previewSelectedIdx, Math.max(0, uiDefaults.icons.length - 1))
    : Math.min(previewSelectedIdx, CLASSIC_START_MENU_ITEMS.length - 1);

  // Render live 240x160 GBA Preview (2x sharp 480x320 Canvas)
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    canvas.width = GBA_W * PREVIEW_SCALE;
    canvas.height = GBA_H * PREVIEW_SCALE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 1. Compose pixel-accurate 240x160 base layer on offscreen canvas
    const off = document.createElement('canvas');
    off.width = GBA_W;
    off.height = GBA_H;
    const oCtx = off.getContext('2d');
    if (!oCtx) return;

    drawLittlerootBackdrop(oCtx, animTick);
    const imgData = oCtx.getImageData(0, 0, GBA_W, GBA_H);
    const rgba = imgData.data;

    // 2. Render authentic 56x16 9-slice dialogue box on bottom (y=112..159)
    drawDialogueBox9Slice(rgba, messageBoxPixels, mbMeta.width, messageBoxPalette);

    // 3. Render authentic 24x24 9-slice Start Menu frame on right
    const menuX = swshIconMenu ? 92 : 156;
    const menuY = 4;
    const menuTilesW = swshIconMenu ? 18 : 10;
    const menuTilesH = 13;
    drawWindowFrame9Slice(
      rgba,
      menuX,
      menuY,
      menuTilesW,
      menuTilesH,
      frame1Pixels,
      f1Meta.width,
      frame1Palette
    );

    // 4. Blit all 10 real 16x16 menu icons when SwSh Icon Menu is ON
    const bounceDy = BOUNCE_OFFSETS[animTick % BOUNCE_OFFSETS.length];
    if (swshIconMenu) {
      const innerX = menuX + 8;
      const innerY = menuY + 8;
      const colW = 64;
      const rowH = 17;
      for (let i = 0; i < Math.min(10, uiDefaults.icons.length); i++) {
        const icon = uiDefaults.icons[i];
        const col = i % 2;
        const row = Math.floor(i / 2);
        const ix = innerX + col * colW + 8;
        const iy = innerY + row * rowH + (i === clampedPreviewSelectedIdx ? bounceDy : 0);
        const pix = menuIconsPixels[icon.key];
        if (pix) {
          blitIndexedSprite(rgba, GBA_W, GBA_H, ix, iy, pix, icon.width, icon.height, menuIconsPalette);
        }
      }
    }

    oCtx.putImageData(imgData, 0, 0);

    // 5. Blit crisp 2x pixel frame onto visible 480x320 canvas
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(off, 0, 0, canvas.width, canvas.height);

    // 6. Resolve text & shadow colors (follows preset previewColors & live palette tweaks!)
    const textColor = messageBoxPalette[2]
      ? rgbToHex(messageBoxPalette[2])
      : activePreset.previewColors.text;
    const shadowColor = messageBoxPalette[3]
      ? rgbToHex(messageBoxPalette[3])
      : activePreset.previewColors.shadow;
    const accentColor = activePreset.previewColors.accent;
    const menuBgLum = rgbLuminance(frame1Palette[14] || [248, 248, 248]);
    const textLum = rgbLuminance(messageBoxPalette[2] || [96, 96, 96]);
    const lowContrastMenu = Math.abs(menuBgLum - textLum) < 42;
    const menuTextColor = lowContrastMenu ? (menuBgLum < 128 ? '#F8F8F8' : '#303848') : textColor;
    const menuShadowColor = lowContrastMenu ? (menuBgLum < 128 ? '#202838' : '#C8D0DC') : shadowColor;

    const drawPixelText = (
      txt: string,
      x: number,
      y: number,
      font: string,
      fg: string,
      sh: string
    ) => {
      ctx.font = font;
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = sh;
      ctx.fillText(txt, x + 2, y + 2);
      ctx.fillStyle = fg;
      ctx.fillText(txt, x, y);
    };

    // 7. Draw Start Menu text + active selection highlight & pointer
    if (swshIconMenu) {
      const innerX2 = (menuX + 8) * PREVIEW_SCALE;
      const innerY2 = (menuY + 8) * PREVIEW_SCALE;
      const colW2 = 64 * PREVIEW_SCALE;
      const rowH2 = 17 * PREVIEW_SCALE;

      for (let i = 0; i < Math.min(10, uiDefaults.icons.length); i++) {
        const icon = uiDefaults.icons[i];
        const col = i % 2;
        const row = Math.floor(i / 2);
        const cx = innerX2 + col * colW2;
        const cy = innerY2 + row * rowH2;
        const isSel = i === clampedPreviewSelectedIdx;

        if (isSel) {
          ctx.save();
          ctx.fillStyle = menuBgLum < 128 ? 'rgba(248, 208, 72, 0.16)' : 'rgba(48, 136, 240, 0.14)';
          ctx.strokeStyle = accentColor;
          ctx.lineWidth = 2;
          const rx = cx + 1;
          const ry = cy - 1;
          const rw = colW2 - 4;
          const rh = rowH2 - 1;
          const rad = 5;
          ctx.beginPath();
          ctx.moveTo(rx + rad, ry);
          ctx.arcTo(rx + rw, ry, rx + rw, ry + rh, rad);
          ctx.arcTo(rx + rw, ry + rh, rx, ry + rh, rad);
          ctx.arcTo(rx, ry + rh, rx, ry, rad);
          ctx.arcTo(rx, ry, rx + rw, ry, rad);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
          ctx.restore();

          // Active right-pointing triangle cursor
          ctx.fillStyle = accentColor;
          ctx.beginPath();
          ctx.moveTo(cx + 5, cy + 9);
          ctx.lineTo(cx + 13, cy + 16);
          ctx.lineTo(cx + 5, cy + 23);
          ctx.closePath();
          ctx.fill();
        }

        const shortInfo = SWSH_SHORT_LABELS[icon.key];
        const label =
          previewLang === 'zh'
            ? shortInfo?.zh || icon.labelZh
            : shortInfo?.en || icon.label;
        drawPixelText(
          label,
          cx + 52,
          cy + 22,
          '700 13.5px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif',
          isSel ? (menuBgLum < 128 ? '#FFF8D0' : menuTextColor) : menuTextColor,
          menuShadowColor
        );
      }
    } else {
      const innerX2 = (menuX + 8) * PREVIEW_SCALE;
      const innerY2 = (menuY + 8) * PREVIEW_SCALE;
      const rowH2 = 22;
      for (let i = 0; i < CLASSIC_START_MENU_ITEMS.length; i++) {
        const item = CLASSIC_START_MENU_ITEMS[i];
        const cy = innerY2 + i * rowH2;
        const isSel = i === clampedPreviewSelectedIdx;
        if (isSel) {
          ctx.fillStyle = menuTextColor;
          ctx.beginPath();
          ctx.moveTo(innerX2 + 6, cy + 5);
          ctx.lineTo(innerX2 + 15, cy + 11);
          ctx.lineTo(innerX2 + 6, cy + 17);
          ctx.closePath();
          ctx.fill();
        }
        drawPixelText(
          previewLang === 'zh' ? item.zh : item.en,
          innerX2 + 22,
          cy + 16,
          '700 14.5px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif',
          menuTextColor,
          menuShadowColor
        );
      }
    }

    // 8. Draw Dialogue Box sample text (mixed Chinese/English or English)
    const line1 =
      previewLang === 'zh' ? '你好！欢迎来到未白镇！' : 'Welcome to Littleroot Town!';
    const line2 =
      previewLang === 'zh'
        ? '全新剑盾菜单和中文上线啦！'
        : 'SwSh Icon Menu & UI Theme Ready!';
    const dlgFont = '700 18.5px "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif';
    drawPixelText(line1, 34, 266, dlgFont, textColor, shadowColor);
    drawPixelText(line2, 34, 296, dlgFont, textColor, shadowColor);

    // Animated red dialogue advance arrow ▼
    const arrowY = 288 + ARROW_OFFSETS[animTick % ARROW_OFFSETS.length] * 2;
    ctx.fillStyle = '#E83848';
    ctx.beginPath();
    ctx.moveTo(430, arrowY);
    ctx.lineTo(444, arrowY);
    ctx.lineTo(437, arrowY + 10);
    ctx.closePath();
    ctx.fill();
  }, [
    animTick,
    activePreset,
    clampedPreviewSelectedIdx,
    f1Meta.width,
    frame1Palette,
    frame1Pixels,
    mbMeta.width,
    menuIconsPalette,
    menuIconsPixels,
    messageBoxPalette,
    messageBoxPixels,
    previewLang,
    swshIconMenu,
    uiDefaults.icons,
  ]);

  // Interactive click on GBA preview Start Menu items -> trigger bounce & sync selection!
  const handlePreviewCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const gx = ((e.clientX - rect.left) / rect.width) * GBA_W;
    const gy = ((e.clientY - rect.top) / rect.height) * GBA_H;

    if (swshIconMenu) {
      const innerX = 92 + 8;
      const innerY = 4 + 8;
      if (gx >= innerX && gx < innerX + 128 && gy >= innerY && gy < innerY + 85) {
        const col = Math.floor((gx - innerX) / 64);
        const row = Math.floor((gy - innerY) / 17);
        const idx = row * 2 + col;
        if (idx >= 0 && idx < uiDefaults.icons.length) {
          setPreviewSelectedIdx(idx);
          if (!showIconPixelEditor) {
            setSelectedIconKey(uiDefaults.icons[idx].key);
          }
        }
      }
    } else {
      const innerX = 156 + 8;
      const innerY = 4 + 8;
      if (gx >= innerX && gx < innerX + 64 && gy >= innerY && gy < innerY + 88) {
        const row = Math.floor((gy - innerY) / 11);
        if (row >= 0 && row < CLASSIC_START_MENU_ITEMS.length) {
          setPreviewSelectedIdx(row);
        }
      }
    }
  };

  // Unsaved-changes guard
  const confirmDiscardUnsaved = (): boolean => {
    if (!localDirty) return true;
    return window.confirm(
      '界面主题工坊里还有未保存的改动，确定要离开并放弃这些改动吗？\n（点「取消」留在这里，可先点底部「✅ 保存界面主题改动」）'
    );
  };

  const guardedClose = () => {
    if (!confirmDiscardUnsaved()) return;
    onClose();
  };

  const jumpToSourceIde = (filePath: string, searchQuery?: string) => {
    if (!confirmDiscardUnsaved()) return;
    onOpenSourceIde(filePath, searchQuery);
  };

  // Tab 1 handlers: shared palette edit, PNG import (locked shared palette!), export, restore
  const handleMenuIconPaletteColorChange = (idx: number, hex: string) => {
    if (idx === 0) return;
    const [r, g, b] = hexToRgb(hex);
    const snapped = snapGbaRgb(r, g, b);
    setMenuIconsPalette((prev) => prev.map((c, i) => (i === idx ? snapped : [c[0], c[1], c[2]] as RgbColor)));
    setLocalDirty(true);
  };

  const handleImportMenuIconPng = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const img = await decodeImageFileToRgba(file);
      // Step 1: Key top-left background color to alpha=0 on SOURCE image BEFORE fitRgbaToCanvas
      const src = new Uint8ClampedArray(img.rgba);
      if (iconKeyTopLeft && src.length >= 4 && src[3] >= 128) {
        const kr = src[0];
        const kg = src[1];
        const kb = src[2];
        for (let off = 0; off + 3 < src.length; off += 4) {
          if (
            Math.abs(src[off] - kr) <= 4 &&
            Math.abs(src[off + 1] - kg) <= 4 &&
            Math.abs(src[off + 2] - kb) <= 4
          ) {
            src[off + 3] = 0;
          }
        }
      }
      // Step 2: Fit to 16x16 centered
      const fitted = fitRgbaToCanvas(
        src,
        img.width,
        img.height,
        selectedIconMeta.width,
        selectedIconMeta.height,
        false
      );
      // Step 3: Quantize strictly against shared lockedPalette so other 9 icons never shift colors!
      const q = quantizeRgbaToIndexed16(
        fitted,
        selectedIconMeta.width,
        selectedIconMeta.height,
        {
          useTopLeftAsTransparent: false,
          lockedPalette: menuIconsPalette,
        }
      );
      setMenuIconsPixels((prev) => ({
        ...prev,
        [selectedIconMeta.key]: q.pixels,
      }));
      setLocalDirty(true);
      onNotify(
        `✅ 已将 ${file.name} 自动量化为 16×16「${selectedIconMeta.labelZh}」图标（已锁定共享 16 色板不串色）！`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onNotify(`导入菜单图标失败：${msg}`);
    }
  };

  const handleExportMenuIconPng = async () => {
    try {
      const blob = await exportIndexedSheetToPngBlob(
        selectedIconPixels,
        selectedIconMeta.width,
        selectedIconMeta.height,
        menuIconsPalette
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `menu_icon_${selectedIconMeta.key}_16x16.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      onNotify(`已导出 menu_icon_${selectedIconMeta.key}_16x16.png！`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onNotify(`导出失败：${msg}`);
    }
  };

  const handleRestoreSelectedIconDefault = () => {
    setMenuIconsPixels((prev) => ({
      ...prev,
      [selectedIconMeta.key]: Uint8Array.from(selectedIconMeta.pixels.map((v) => v & 0x0f)),
    }));
    setLocalDirty(true);
    onNotify(`已恢复「${selectedIconMeta.labelZh}」为默认像素图标~`);
  };

  // Tab 2 handlers: dialogue preset switch, palette tweaks, custom 56x16 / 24x24 upload & export
  const handleSelectDialoguePreset = (preset: StudioUiDialoguePreset) => {
    setDialogueStyle(preset.id);
    setMessageBoxPalette(clonePalette16(preset.messageBoxPalette, mbMeta.defaultPalette));
    setFrame1Palette(clonePalette16(preset.windowFramePalette, f1Meta.defaultPalette));
    setLocalDirty(true);
    onNotify(`🎨 已切换为「${preset.nameZh}」对话框与系统边框配色，上方 GBA 实机画面已实时同步！`);
  };

  const handleMessageBoxPaletteColorChange = (idx: number, hex: string, syncAlso?: number) => {
    if (idx === 0) return;
    const [r, g, b] = hexToRgb(hex);
    const snapped = snapGbaRgb(r, g, b);
    setMessageBoxPalette((prev) =>
      prev.map((c, i) =>
        i === idx || (syncAlso !== undefined && i === syncAlso)
          ? ([snapped[0], snapped[1], snapped[2]] as RgbColor)
          : ([c[0], c[1], c[2]] as RgbColor)
      )
    );
    setLocalDirty(true);
  };

  const handleFrame1PaletteColorChange = (idx: number, hex: string) => {
    if (idx === 0) return;
    const [r, g, b] = hexToRgb(hex);
    const snapped = snapGbaRgb(r, g, b);
    setFrame1Palette((prev) =>
      prev.map((c, i) => (i === idx ? snapped : ([c[0], c[1], c[2]] as RgbColor)))
    );
    setLocalDirty(true);
  };

  const handleImportDialogueAssetPng = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const isMb = dialogueAssetTarget === 'messageBox';
    const targetW = isMb ? mbMeta.width : f1Meta.width;
    const targetH = isMb ? mbMeta.height : f1Meta.height;
    const targetPal = isMb ? messageBoxPalette : frame1Palette;
    try {
      const img = await decodeImageFileToRgba(file);
      const src = new Uint8ClampedArray(img.rgba);
      if (dialogueKeyTopLeft && src.length >= 4 && src[3] >= 128) {
        const kr = src[0];
        const kg = src[1];
        const kb = src[2];
        for (let off = 0; off + 3 < src.length; off += 4) {
          if (
            Math.abs(src[off] - kr) <= 4 &&
            Math.abs(src[off + 1] - kg) <= 4 &&
            Math.abs(src[off + 2] - kb) <= 4
          ) {
            src[off + 3] = 0;
          }
        }
      }
      const fitted = fitRgbaToCanvas(src, img.width, img.height, targetW, targetH, false);
      const q = quantizeRgbaToIndexed16(fitted, targetW, targetH, {
        useTopLeftAsTransparent: false,
        lockedPalette: dialogueLockPaletteOnUpload ? targetPal : undefined,
      });
      if (isMb) {
        setMessageBoxPixels(q.pixels);
        if (!dialogueLockPaletteOnUpload) setMessageBoxPalette(q.palette);
      } else {
        setFrame1Pixels(q.pixels);
        if (!dialogueLockPaletteOnUpload) setFrame1Palette(q.palette);
      }
      setLocalDirty(true);
      onNotify(
        `✅ 已导入 ${file.name} 为 ${targetW}×${targetH} ${isMb ? '对话框素材 (message_box.png)' : '边框素材 (1.png)'}！`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onNotify(`导入素材失败：${msg}`);
    }
  };

  const handleExportDialogueAssetPng = async () => {
    const isMb = dialogueAssetTarget === 'messageBox';
    const targetW = isMb ? mbMeta.width : f1Meta.width;
    const targetH = isMb ? mbMeta.height : f1Meta.height;
    const targetPix = isMb ? messageBoxPixels : frame1Pixels;
    const targetPal = isMb ? messageBoxPalette : frame1Palette;
    const filename = isMb ? 'message_box_56x16.png' : 'window_frame_1_24x24.png';
    try {
      const blob = await exportIndexedSheetToPngBlob(targetPix, targetW, targetH, targetPal);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      onNotify(`已导出 ${filename}！`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onNotify(`导出失败：${msg}`);
    }
  };

  // Bottom save & reset actions
  const handleSave = () => {
    const serializedIcons: Record<string, string> = {};
    for (const icon of uiDefaults.icons) {
      const pix =
        menuIconsPixels[icon.key] || Uint8Array.from(icon.pixels.map((v) => v & 0x0f));
      serializedIcons[icon.key] = uint8ToB64(pix);
    }

    const patch: StudioUiThemePatch = {
      swshIconMenu,
      dialogueStyle,
      defaultFrame,
      dialogueMessageBox: {
        pixelsBase64: uint8ToB64(messageBoxPixels),
        palette: clonePalette16(messageBoxPalette, mbMeta.defaultPalette),
      },
      dialogueFrame1: {
        pixelsBase64: uint8ToB64(frame1Pixels),
        palette: clonePalette16(frame1Palette, f1Meta.defaultPalette),
      },
      menuIconsPalette: clonePalette16(menuIconsPalette, uiDefaults.palette),
      menuIcons: serializedIcons,
    };

    onSaveUiTheme(patch);
    setLocalDirty(false);
    onNotify('已保存，点顶部「源码合体」推送云编译即全游戏生效！');
  };

  const handleResetAll = () => {
    const ok = window.confirm(
      '确定要恢复默认原版绿宝石 UI 吗？\n这将关闭剑盾图标开始菜单、重置 10 枚图标像素与调色板、并将对话框和边框全部恢复为原版默认！'
    );
    if (!ok) return;

    const classicPreset = uiDefaults.dialoguePresets[0];
    setSwshIconMenu(false);
    setDialogueStyle(0);
    setDefaultFrame(0);
    setMenuIconsPalette(clonePalette16(uiDefaults.palette, uiDefaults.palette));
    const resetIcons: Record<string, Uint8Array> = {};
    for (const icon of uiDefaults.icons) {
      resetIcons[icon.key] = Uint8Array.from(icon.pixels.map((v) => v & 0x0f));
    }
    setMenuIconsPixels(resetIcons);
    setMessageBoxPixels(Uint8Array.from(mbMeta.pixels.map((v) => v & 0x0f)));
    setMessageBoxPalette(
      clonePalette16(classicPreset?.messageBoxPalette, mbMeta.defaultPalette)
    );
    setFrame1Pixels(Uint8Array.from(f1Meta.pixels.map((v) => v & 0x0f)));
    setFrame1Palette(clonePalette16(classicPreset?.windowFramePalette, f1Meta.defaultPalette));
    const defaultSerializedIcons: Record<string, string> = {};
    for (const icon of uiDefaults.icons) {
      defaultSerializedIcons[icon.key] = uint8ToB64(resetIcons[icon.key]);
    }
    const defaultMbPix = Uint8Array.from(mbMeta.pixels.map((v) => v & 0x0f));
    const defaultF1Pix = Uint8Array.from(f1Meta.pixels.map((v) => v & 0x0f));
    setLocalDirty(false);
    onResetUiTheme();
    onSaveUiTheme({
      swshIconMenu: false,
      dialogueStyle: 0,
      defaultFrame: 0,
      dialogueMessageBox: {
        pixelsBase64: uint8ToB64(defaultMbPix),
        palette: clonePalette16(classicPreset?.messageBoxPalette, mbMeta.defaultPalette),
      },
      dialogueFrame1: {
        pixelsBase64: uint8ToB64(defaultF1Pix),
        palette: clonePalette16(classicPreset?.windowFramePalette, f1Meta.defaultPalette),
      },
      menuIconsPalette: clonePalette16(uiDefaults.palette, uiDefaults.palette),
      menuIcons: defaultSerializedIcons,
    });
    onNotify('↩️ 已恢复为默认原版绿宝石 UI（推送「源码合体」即可把云端皮肤也还原回原版）！');
  };

  const activePreviewMenuName = swshIconMenu
    ? uiDefaults.icons[clampedPreviewSelectedIdx]?.labelZh || '图鉴'
    : CLASSIC_START_MENU_ITEMS[clampedPreviewSelectedIdx]?.zh || '图鉴';

  return (
    <div className="modal-overlay" onClick={guardedClose}>
      <div
        className="modal-window"
        style={{ width: 'min(1040px, 100%)', maxHeight: '94vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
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
            <Palette size={17} color="var(--accent-jade-bright)" style={{ flexShrink: 0 }} />
            <span style={{ fontWeight: 700 }}>剑盾菜单与对话框 UI 主题工坊</span>
            {localDirty ? (
              <span className="badge" style={{ color: 'var(--accent-amber)', borderColor: 'hsla(38, 92%, 56%, 0.4)' }}>
                未保存草稿
              </span>
            ) : uiThemeDirty ? (
              <span className="badge" style={{ color: 'var(--accent-jade-bright)', borderColor: 'hsla(156, 74%, 52%, 0.4)' }}>
                已暂存待推送
              </span>
            ) : (
              <span className="badge">原版默认</span>
            )}
          </div>
          <button type="button" className="btn btn-sm btn-icon" onClick={guardedClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        {/* 2-Tab Switcher Bar */}
        <div
          style={{
            padding: '8px 12px',
            borderBottom: '1px solid var(--border-default)',
            background: 'var(--bg-rail)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 6,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'menu' ? 'active' : ''}`}
              onClick={() => setTab('menu')}
            >
              <Compass size={13} /> 1. 剑盾图标菜单 & 10 枚图标
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'dialogue' ? 'active' : ''}`}
              onClick={() => setTab('dialogue')}
            >
              <MessageSquare size={13} /> 2. 对话框皮肤 & 边框工坊
            </button>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <span
              className="badge"
              style={{
                color: chineseFontEnabled ? 'var(--accent-jade-bright)' : 'var(--accent-amber)',
              }}
              title={
                chineseFontEnabled
                  ? '当前 ROM 已集成中文字库，游戏内将显示中文菜单与对话'
                  : '当前未检测到中文字库启用标记，仍可预览中英混排效果'
              }
            >
              {chineseFontEnabled ? '中文字库: 已启用' : '中文字库: 未开启'}
            </span>
          </div>
        </div>

        {/* Main Scrollable Content */}
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: 12 }}>
          {/* Live 240x160 GBA Interactive Preview Card */}
          <div
            className="card-box"
            style={{
              background:
                'linear-gradient(145deg, hsla(168, 16%, 12%, 0.98), hsla(175, 22%, 8%, 0.98))',
              borderColor: 'hsla(156, 68%, 48%, 0.3)',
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
                  实时 240×160 GBA 实机画面预览（未白镇）
                </span>
                <span className="badge" style={{ color: 'var(--accent-sky)' }}>
                  2× 像素锐化
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${previewLang === 'zh' ? 'active' : ''}`}
                  style={{ height: 24, fontSize: 11, padding: '0 8px' }}
                  onClick={() => setPreviewLang('zh')}
                >
                  中文预览
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${previewLang === 'en' ? 'active' : ''}`}
                  style={{ height: 24, fontSize: 11, padding: '0 8px' }}
                  onClick={() => setPreviewLang('en')}
                >
                  EN
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
              {/* GBA Bezel + 2x Crisp Canvas */}
              <div
                style={{
                  flex: '1 1 300px',
                  maxWidth: 500,
                  minWidth: 0,
                  padding: 8,
                  borderRadius: 10,
                  background: '#090e0d',
                  border: '2px solid hsla(165, 18%, 45%, 0.35)',
                  boxShadow: 'inset 0 2px 10px rgba(0,0,0,0.85), 0 8px 20px rgba(0,0,0,0.45)',
                }}
              >
                <canvas
                  ref={previewCanvasRef}
                  className="pixelated"
                  onClick={handlePreviewCanvasClick}
                  title="点击右侧开始菜单任意项，可实时预览选中光标与图标上下弹跳效果！"
                  style={{
                    width: '100%',
                    maxWidth: 480,
                    height: 'auto',
                    aspectRatio: '3 / 2',
                    display: 'block',
                    margin: '0 auto',
                    borderRadius: 4,
                    cursor: 'pointer',
                  }}
                />
              </div>

              {/* Right Side Live Inspector Info */}
              <div
                style={{
                  flex: '1 1 220px',
                  minWidth: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: 7,
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                    fontSize: 12,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{ color: 'var(--text-muted)' }}>开始菜单样式</span>
                    <span
                      style={{
                        fontWeight: 700,
                        color: swshIconMenu ? 'var(--accent-jade-bright)' : 'var(--text-secondary)',
                      }}
                    >
                      {swshIconMenu ? '✨ 剑/盾全彩图标菜单' : '📜 原版纯文字菜单'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{ color: 'var(--text-muted)' }}>对话框主题</span>
                    <span style={{ fontWeight: 700, color: 'var(--accent-amber)' }}>
                      #{activePreset.id} {activePreset.nameZh}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{ color: 'var(--text-muted)' }}>默认系统边框</span>
                    <span className="mono" style={{ color: 'var(--text-primary)' }}>
                      Frame #{defaultFrame} (TYPE {defaultFrame + 1})
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{ color: 'var(--text-muted)' }}>预览选中项</span>
                    <span style={{ color: 'var(--accent-sky)', fontWeight: 600 }}>
                      ▶ {activePreviewMenuName}
                    </span>
                  </div>
                </div>

                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  👆 <b>互动小技巧：</b>直接点击画面右侧开始菜单中的任意一项，即可切换选中项；开启剑盾图标菜单后还能看到当前选中图标实时上下弹跳！
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${swshIconMenu ? 'btn-primary' : ''}`}
                    onClick={() => {
                      setSwshIconMenu((v) => !v);
                      setLocalDirty(true);
                    }}
                  >
                    <Sparkles size={12} />
                    {swshIconMenu ? '已开剑盾图标菜单' : '一键体验剑盾菜单'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      const nextIdx = (dialogueStyle + 1) % uiDefaults.dialoguePresets.length;
                      handleSelectDialoguePreset(uiDefaults.dialoguePresets[nextIdx]);
                    }}
                  >
                    <Palette size={12} /> 轮换对话框皮肤
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* ==================== TAB 1: SWSH ICON MENU & 10 ICONS ==================== */}
          {tab === 'menu' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {/* Prominent Switch Card */}
              <div
                className="card-box"
                style={{
                  borderColor: swshIconMenu
                    ? 'hsla(156, 74%, 52%, 0.55)'
                    : 'var(--border-strong)',
                  background: swshIconMenu
                    ? 'linear-gradient(135deg, hsla(156, 48%, 16%, 0.55), hsla(168, 16%, 12%, 0.95))'
                    : 'var(--bg-elevated)',
                  gap: 10,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 10,
                  }}
                >
                  <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-primary)' }}>
                      ✨ 开启《剑/盾》风全彩图标开始菜单
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--accent-jade-bright)', marginTop: 2 }}>
                      STUDIO_UI_SWSH_ICON_MENU = {swshIconMenu ? 'TRUE' : 'FALSE'}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 4, lineHeight: 1.5 }}>
                      开启后，大地图按 START 弹出的开始菜单将自动加宽并挂载 10 枚 16×16 全彩图标，移动光标时选中图标会活泼地上下弹跳！
                    </div>
                  </div>

                  {/* Large Toggle Button */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={swshIconMenu}
                    onClick={() => {
                      setSwshIconMenu((v) => !v);
                      setLocalDirty(true);
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '8px 14px',
                      borderRadius: 99,
                      border: swshIconMenu
                        ? '1px solid var(--accent-jade-bright)'
                        : '1px solid var(--border-strong)',
                      background: swshIconMenu ? 'var(--accent-jade)' : 'var(--bg-input)',
                      color: swshIconMenu ? '#fff' : 'var(--text-secondary)',
                      fontWeight: 700,
                      fontSize: 12.5,
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    <span
                      style={{
                        width: 34,
                        height: 18,
                        borderRadius: 99,
                        background: swshIconMenu ? 'rgba(255,255,255,0.28)' : 'var(--bg-elevated)',
                        position: 'relative',
                        display: 'inline-block',
                      }}
                    >
                      <span
                        style={{
                          position: 'absolute',
                          top: 2,
                          left: swshIconMenu ? 18 : 2,
                          width: 14,
                          height: 14,
                          borderRadius: '50%',
                          background: '#fff',
                          transition: 'left 0.15s ease',
                        }}
                      />
                    </span>
                    {swshIconMenu ? '已开启' : '已关闭'}
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => jumpToSourceIde('src/studio_start_menu_icons.c')}
                  >
                    <Code2 size={12} /> 看 studio_start_menu_icons.c
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => jumpToSourceIde('src/start_menu.c', 'STUDIO_UI_SWSH_ICON_MENU')}
                  >
                    <Code2 size={12} /> 看 start_menu.c
                  </button>
                </div>
              </div>

              {/* 10 Menu Icons Grid + Shared 16-Color Palette + Selected Icon Editor */}
              <div className="card-box" style={{ gap: 12 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 6,
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: 13 }}>
                    🧩 10 枚 16×16 彩色开始菜单图标（点选任意图标编辑）
                  </span>
                  <span className="badge">共享 16 色板 · GBA 4bpp</span>
                </div>

                {/* 10-icon thumbnail grid */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(66px, 1fr))',
                    gap: 6,
                  }}
                >
                  {uiDefaults.icons.map((icon, idx) => {
                    const isSelected = icon.key === selectedIconMeta.key;
                    const pix =
                      menuIconsPixels[icon.key] || Uint8Array.from(icon.pixels.map((v) => v & 0x0f));
                    const isModified = !pixelsEqual(pix, icon.pixels);
                    return (
                      <button
                        key={icon.key}
                        type="button"
                        onClick={() => {
                          setSelectedIconKey(icon.key);
                          if (swshIconMenu) setPreviewSelectedIdx(idx);
                        }}
                        style={{
                          position: 'relative',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 5,
                          padding: '8px 4px',
                          borderRadius: 7,
                          border: isSelected
                            ? '1.5px solid var(--accent-jade-bright)'
                            : '1px solid var(--border-default)',
                          background: isSelected ? 'var(--bg-active)' : 'var(--bg-input)',
                          color: isSelected ? 'var(--accent-jade-bright)' : 'var(--text-primary)',
                          cursor: 'pointer',
                          minWidth: 0,
                        }}
                        title={`${icon.labelZh} (${icon.label}) · ${icon.path}`}
                      >
                        {isModified && (
                          <span
                            title="像素已修改"
                            style={{
                              position: 'absolute',
                              top: 4,
                              right: 4,
                              width: 6,
                              height: 6,
                              borderRadius: '50%',
                              background: 'var(--accent-amber)',
                            }}
                          />
                        )}
                        <div
                          style={{
                            width: 38,
                            height: 38,
                            borderRadius: 6,
                            background:
                              'repeating-conic-gradient(#24302c 0% 25%, #161e1c 0% 50%) 50% / 10px 10px',
                            border: '1px solid var(--border-subtle)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <IconThumbCanvas
                            pixels={pix}
                            palette={menuIconsPalette}
                            width={icon.width}
                            height={icon.height}
                            displaySize={32}
                          />
                        </div>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: isSelected ? 700 : 500,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            maxWidth: '100%',
                          }}
                        >
                          {icon.labelZh}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Shared 16-Color Palette Bar */}
                <div
                  style={{
                    padding: 10,
                    borderRadius: 8,
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 6,
                    }}
                  >
                    <span style={{ fontSize: 12, fontWeight: 600 }}>
                      🎨 共享 16 色板（0 号透明锁定，1~15 号点击改色自动对齐 GBA RGB555）
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ height: 24, fontSize: 11 }}
                      onClick={() => {
                        setMenuIconsPalette(clonePalette16(uiDefaults.palette, uiDefaults.palette));
                        setLocalDirty(true);
                        onNotify('已恢复开始菜单图标默认共享 16 色板~');
                      }}
                    >
                      <RotateCcw size={11} /> 恢复默认色板
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, minmax(0, 1fr))', gap: 5 }}>
                    {menuIconsPalette.map((col, idx) => {
                      const lum = rgbLuminance(col);
                      const isZero = idx === 0;
                      return (
                        <label
                          key={idx}
                          title={
                            isZero
                              ? '色号 0 · 透明键色（锁定不可修改）'
                              : `色号 #${idx} · ${rgbToHex(col).toUpperCase()}（点击修改，全图标实时生效）`
                          }
                          style={{
                            position: 'relative',
                            height: 28,
                            borderRadius: 5,
                            border: '1px solid var(--border-strong)',
                            background: isZero
                              ? 'repeating-conic-gradient(#3b4944 0% 25%, #1d2623 0% 50%) 50% / 8px 8px'
                              : rgbToHex(col),
                            color: isZero ? '#e2e8f0' : lum > 140 ? '#111827' : '#ffffff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontFamily: 'var(--font-mono)',
                            fontSize: 10.5,
                            fontWeight: 700,
                            cursor: isZero ? 'not-allowed' : 'pointer',
                            overflow: 'hidden',
                            userSelect: 'none',
                          }}
                        >
                          <span>{isZero ? '🔒0' : idx}</span>
                          {!isZero && (
                            <input
                              type="color"
                              value={rgbToHex(col)}
                              onChange={(e) => handleMenuIconPaletteColorChange(idx, e.target.value)}
                              style={{
                                position: 'absolute',
                                inset: 0,
                                opacity: 0,
                                width: '100%',
                                height: '100%',
                                cursor: 'pointer',
                              }}
                            />
                          )}
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Currently Selected Icon Controls & Optional Pixel Canvas */}
                <div
                  style={{
                    padding: 10,
                    borderRadius: 8,
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-default)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <div
                        style={{
                          width: 56,
                          height: 56,
                          borderRadius: 8,
                          background:
                            'repeating-conic-gradient(#24302c 0% 25%, #161e1c 0% 50%) 50% / 10px 10px',
                          border: '1px solid var(--border-strong)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <IconThumbCanvas
                          pixels={selectedIconPixels}
                          palette={menuIconsPalette}
                          width={selectedIconMeta.width}
                          height={selectedIconMeta.height}
                          displaySize={48}
                        />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                          当前编辑：{selectedIconMeta.labelZh}{' '}
                          <span style={{ color: 'var(--text-muted)', fontWeight: 500, fontSize: 12 }}>
                            ({selectedIconMeta.label})
                          </span>
                        </div>
                        <div
                          className="mono"
                          style={{
                            fontSize: 11,
                            color: 'var(--text-muted)',
                            wordBreak: 'break-all',
                            marginTop: 2,
                          }}
                        >
                          {selectedIconMeta.path} · 16×16
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      <label
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 11.5,
                          cursor: 'pointer',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={iconKeyTopLeft}
                          onChange={(e) => setIconKeyTopLeft(e.target.checked)}
                        />
                        左上角抠透明
                      </label>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => iconFileInputRef.current?.click()}
                      >
                        <Upload size={12} /> 上传 PNG 量化 16×16
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => void handleExportMenuIconPng()}
                      >
                        <Download size={12} /> 导出 PNG
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${showIconPixelEditor ? 'active' : ''}`}
                        onClick={() => setShowIconPixelEditor((v) => !v)}
                      >
                        <Paintbrush size={12} />
                        {showIconPixelEditor ? '收起手绘画板' : '展开 16×16 手绘画板'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={handleRestoreSelectedIconDefault}
                      >
                        <RotateCcw size={12} /> 恢复该图标默认
                      </button>
                      <input
                        ref={iconFileInputRef}
                        type="file"
                        accept="image/png,image/webp,image/jpeg,image/gif"
                        style={{ display: 'none' }}
                        onChange={(e) => void handleImportMenuIconPng(e)}
                      />
                    </div>
                  </div>

                  {showIconPixelEditor && (
                    <PixelSpriteCanvas
                      key={selectedIconMeta.key}
                      width={selectedIconMeta.width}
                      height={selectedIconMeta.height}
                      pixels={selectedIconPixels}
                      palette={menuIconsPalette}
                      initialZoom={11}
                      allowPaletteEdit
                      paletteHint="提示：10 枚菜单图标共享这套 16 色板，修改色号 1~15 会同步刷新全部图标与上方 GBA 实机预览。"
                      onChangePixels={(nextPix) => {
                        setMenuIconsPixels((prev) => ({
                          ...prev,
                          [selectedIconMeta.key]: nextPix,
                        }));
                        setLocalDirty(true);
                      }}
                      onChangePalette={(nextPal) => {
                        // Preserve index 0 transparency key color safely
                        const safePal = nextPal.map((c, i) =>
                          i === 0
                            ? ([menuIconsPalette[0][0], menuIconsPalette[0][1], menuIconsPalette[0][2]] as RgbColor)
                            : ([c[0], c[1], c[2]] as RgbColor)
                        );
                        setMenuIconsPalette(safePal);
                        setLocalDirty(true);
                      }}
                    />
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* ==================== TAB 2: DIALOGUE SKIN & FRAME WORKSHOP ==================== */
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {/* 4 Curated One-Tap Dialogue Theme Preset Cards */}
              <div className="card-box" style={{ gap: 10 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 6,
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: 13 }}>
                    ✨ 4 套精选一键对话框主题预设（点击瞬间变脸）
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => jumpToSourceIde('src/text_window.c')}
                  >
                    <Code2 size={12} /> 去源码工坊看 text_window.c
                  </button>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                    gap: 8,
                  }}
                >
                  {uiDefaults.dialoguePresets.map((preset) => {
                    const isSelected = dialogueStyle === preset.id;
                    const pc = preset.previewColors;
                    return (
                      <button
                        key={preset.key}
                        type="button"
                        onClick={() => handleSelectDialoguePreset(preset)}
                        style={{
                          textAlign: 'left',
                          padding: 10,
                          borderRadius: 8,
                          border: isSelected
                            ? '1.5px solid var(--accent-jade-bright)'
                            : '1px solid var(--border-default)',
                          background: isSelected ? 'var(--bg-active)' : 'var(--bg-input)',
                          color: 'var(--text-primary)',
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                          minWidth: 0,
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
                          <div style={{ fontWeight: 700, fontSize: 13 }}>
                            {preset.id}. {preset.nameZh}
                          </div>
                          {isSelected && (
                            <span
                              className="badge"
                              style={{
                                color: 'var(--accent-jade-bright)',
                                borderColor: 'hsla(156, 74%, 52%, 0.45)',
                              }}
                            >
                              当前主题
                            </span>
                          )}
                        </div>

                        {/* Mini authentic dialogue mockup bar */}
                        <div
                          style={{
                            borderRadius: 7,
                            padding: 3,
                            background: `linear-gradient(180deg, ${pc.borderOuter}, ${pc.borderInner})`,
                            boxShadow: '0 2px 6px rgba(0,0,0,0.35)',
                          }}
                        >
                          <div
                            style={{
                              borderRadius: 4,
                              padding: '5px 8px',
                              background: pc.bg,
                              border: `1.5px solid ${pc.innerTrim}`,
                              color: pc.text,
                              textShadow: `1px 1px 0 ${pc.shadow}`,
                              fontSize: 11.5,
                              fontWeight: 700,
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <span>你好！绿宝石世界！</span>
                            <span style={{ color: pc.accent, fontSize: 10 }}>▼</span>
                          </div>
                        </div>

                        {/* Color chips */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                          {[
                            { col: pc.borderOuter, label: '外框' },
                            { col: pc.borderInner, label: '内框' },
                            { col: pc.bg, label: '底色' },
                            { col: pc.text, label: '文字' },
                            { col: pc.accent, label: '点缀' },
                          ].map((sw) => (
                            <span
                              key={sw.label}
                              title={`${sw.label}: ${sw.col}`}
                              style={{
                                width: 14,
                                height: 14,
                                borderRadius: 3,
                                background: sw.col,
                                border: '1px solid rgba(255,255,255,0.28)',
                                display: 'inline-block',
                              }}
                            />
                          ))}
                          <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)', marginLeft: 2 }}>
                            {preset.name}
                          </span>
                        </div>

                        <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                          {PRESET_ZH_DESC[preset.key] || preset.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Default System Menu Frame Selector (0..19) */}
              <div className="card-box" style={{ gap: 8 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Frame size={14} color="var(--accent-jade-bright)" />
                    <span style={{ fontWeight: 700, fontSize: 13 }}>
                      默认系统菜单边框编号 (`defaultFrame`: 0 ~ 19)
                    </span>
                  </div>
                  <span className="badge" style={{ color: 'var(--accent-sky)' }}>
                    当前: #{defaultFrame} (游戏设置 TYPE {defaultFrame + 1})
                  </span>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  控制新建存档时默认的系统弹窗与菜单边框样式。编号 <code>0</code>（TYPE 1）直接使用当前主题的 <code>1.png</code> 定制配色！
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(46px, 1fr))',
                    gap: 5,
                  }}
                >
                  {Array.from({ length: 20 }, (_, idx) => {
                    const active = defaultFrame === idx;
                    return (
                      <button
                        key={idx}
                        type="button"
                        className={`btn btn-sm ${active ? 'active' : ''}`}
                        style={{ height: 28, fontFamily: 'var(--font-mono)', fontWeight: 700, padding: 0 }}
                        title={`边框编号 ${idx}（游戏内选项：边框 TYPE ${idx + 1}）`}
                        onClick={() => {
                          setDefaultFrame(idx);
                          setLocalDirty(true);
                        }}
                      >
                        {idx}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dialogue & Frame Palette Tweaker */}
              <div className="card-box" style={{ gap: 10 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 6,
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: 13 }}>
                    🎛️ 对话框调色板微调条（实时刷新上方预览）
                  </span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setShowAllDialoguePalettes((v) => !v)}
                    >
                      {showAllDialoguePalettes ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                      {showAllDialoguePalettes ? '收起完整 16 色板' : '展开完整 16 色板'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setMessageBoxPalette(
                          clonePalette16(activePreset.messageBoxPalette, mbMeta.defaultPalette)
                        );
                        setFrame1Palette(
                          clonePalette16(activePreset.windowFramePalette, f1Meta.defaultPalette)
                        );
                        setLocalDirty(true);
                        onNotify(`已恢复「${activePreset.nameZh}」默认色板~`);
                      }}
                    >
                      <RotateCcw size={11} /> 重置当前预设色板
                    </button>
                  </div>
                </div>

                {/* 6 Semantic Quick Color Pickers */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))',
                    gap: 6,
                  }}
                >
                  {DIALOGUE_KEY_SLOTS.map((slot) => {
                    const col = messageBoxPalette[slot.idx] || [0, 0, 0];
                    const hex = rgbToHex(col);
                    return (
                      <label
                        key={slot.idx}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '6px 8px',
                          borderRadius: 7,
                          background: 'var(--bg-input)',
                          border: '1px solid var(--border-subtle)',
                          cursor: 'pointer',
                        }}
                      >
                        <span
                          style={{
                            position: 'relative',
                            width: 26,
                            height: 26,
                            borderRadius: 5,
                            background: hex,
                            border: '1px solid var(--border-strong)',
                            flexShrink: 0,
                            overflow: 'hidden',
                          }}
                        >
                          <input
                            type="color"
                            value={hex}
                            onChange={(e) =>
                              handleMessageBoxPaletteColorChange(
                                slot.idx,
                                e.target.value,
                                slot.syncAlso
                              )
                            }
                            style={{
                              position: 'absolute',
                              inset: 0,
                              opacity: 0,
                              width: '100%',
                              height: '100%',
                              cursor: 'pointer',
                            }}
                          />
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 11.5, fontWeight: 600 }}>{slot.label}</div>
                          <div className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                            {slot.desc} · {hex.toUpperCase()}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>

                {/* Optional Full 16-Color Strips for Both message_box and windowFrame1 */}
                {showAllDialoguePalettes && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div
                      style={{
                        padding: 8,
                        borderRadius: 7,
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <span style={{ fontSize: 11.5, fontWeight: 600 }}>
                        对话框完整 16 色板 (`message_box.pal` · 色号 0 透明锁定)
                      </span>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, minmax(0, 1fr))', gap: 4 }}>
                        {messageBoxPalette.map((col, idx) => {
                          const isZero = idx === 0;
                          const lum = rgbLuminance(col);
                          return (
                            <label
                              key={idx}
                              title={isZero ? '色号 0 (透明锁定)' : `色号 #${idx} (${rgbToHex(col).toUpperCase()})`}
                              style={{
                                position: 'relative',
                                height: 26,
                                borderRadius: 4,
                                border: '1px solid var(--border-strong)',
                                background: isZero
                                  ? 'repeating-conic-gradient(#3b4944 0% 25%, #1d2623 0% 50%) 50% / 8px 8px'
                                  : rgbToHex(col),
                                color: isZero ? '#e2e8f0' : lum > 140 ? '#111' : '#fff',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontFamily: 'var(--font-mono)',
                                fontSize: 10,
                                fontWeight: 700,
                                cursor: isZero ? 'not-allowed' : 'pointer',
                                overflow: 'hidden',
                              }}
                            >
                              <span>{isZero ? '🔒0' : idx}</span>
                              {!isZero && (
                                <input
                                  type="color"
                                  value={rgbToHex(col)}
                                  onChange={(e) => handleMessageBoxPaletteColorChange(idx, e.target.value)}
                                  style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%', height: '100%', cursor: 'pointer' }}
                                />
                              )}
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div
                      style={{
                        padding: 8,
                        borderRadius: 7,
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <span style={{ fontSize: 11.5, fontWeight: 600 }}>
                        开始菜单/系统窗口边框 16 色板 (`1.pal` · 色号 14 为菜单底色)
                      </span>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, minmax(0, 1fr))', gap: 4 }}>
                        {frame1Palette.map((col, idx) => {
                          const isZero = idx === 0;
                          const lum = rgbLuminance(col);
                          return (
                            <label
                              key={idx}
                              title={isZero ? '色号 0 (透明锁定)' : `色号 #${idx} (${rgbToHex(col).toUpperCase()})`}
                              style={{
                                position: 'relative',
                                height: 26,
                                borderRadius: 4,
                                border: '1px solid var(--border-strong)',
                                background: isZero
                                  ? 'repeating-conic-gradient(#3b4944 0% 25%, #1d2623 0% 50%) 50% / 8px 8px'
                                  : rgbToHex(col),
                                color: isZero ? '#e2e8f0' : lum > 140 ? '#111' : '#fff',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontFamily: 'var(--font-mono)',
                                fontSize: 10,
                                fontWeight: 700,
                                cursor: isZero ? 'not-allowed' : 'pointer',
                                overflow: 'hidden',
                              }}
                            >
                              <span>{isZero ? '🔒0' : idx}</span>
                              {!isZero && (
                                <input
                                  type="color"
                                  value={rgbToHex(col)}
                                  onChange={(e) => handleFrame1PaletteColorChange(idx, e.target.value)}
                                  style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%', height: '100%', cursor: 'pointer' }}
                                />
                              )}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Optional Expandable Custom Dialogue / Window Frame Pixel Editor */}
              <div className="card-box" style={{ gap: 10 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: 13 }}>
                    🎨 自定义手绘/上传对话框素材 (56×16 <code>message_box.png</code> / 24×24 <code>1.png</code>)
                  </span>
                  <button
                    type="button"
                    className={`btn btn-sm ${showDialoguePixelEditor ? 'active' : ''}`}
                    onClick={() => setShowDialoguePixelEditor((v) => !v)}
                  >
                    <Paintbrush size={12} />
                    {showDialoguePixelEditor ? '收起像素编辑' : '展开手绘 / 上传素材'}
                  </button>
                </div>

                {showDialoguePixelEditor && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className={`btn btn-sm ${dialogueAssetTarget === 'messageBox' ? 'active' : ''}`}
                          onClick={() => setDialogueAssetTarget('messageBox')}
                        >
                          对话框 56×16 (message_box.png)
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${dialogueAssetTarget === 'frame1' ? 'active' : ''}`}
                          onClick={() => setDialogueAssetTarget('frame1')}
                        >
                          窗口边框 24×24 (1.png)
                        </button>
                      </div>

                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        <label
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 11,
                            cursor: 'pointer',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={dialogueKeyTopLeft}
                            onChange={(e) => setDialogueKeyTopLeft(e.target.checked)}
                          />
                          左上角抠透明
                        </label>
                        <label
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            fontSize: 11,
                            cursor: 'pointer',
                            color: 'var(--text-secondary)',
                          }}
                          title="开启后上传图片将贴合当前主题 16 色板，不会打乱游戏文字色号"
                        >
                          <input
                            type="checkbox"
                            checked={dialogueLockPaletteOnUpload}
                            onChange={(e) => setDialogueLockPaletteOnUpload(e.target.checked)}
                          />
                          锁定主题色板
                        </label>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => dialogueFileInputRef.current?.click()}
                        >
                          <Upload size={12} /> 上传 PNG
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => void handleExportDialogueAssetPng()}
                        >
                          <Download size={12} /> 导出 PNG
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            if (dialogueAssetTarget === 'messageBox') {
                              setMessageBoxPixels(Uint8Array.from(mbMeta.pixels.map((v) => v & 0x0f)));
                              onNotify('已恢复对话框 56×16 默认切片像素~');
                            } else {
                              setFrame1Pixels(Uint8Array.from(f1Meta.pixels.map((v) => v & 0x0f)));
                              onNotify('已恢复窗口边框 24×24 默认切片像素~');
                            }
                            setLocalDirty(true);
                          }}
                        >
                          <RotateCcw size={12} /> 恢复默认像素
                        </button>
                        <input
                          ref={dialogueFileInputRef}
                          type="file"
                          accept="image/png,image/webp,image/jpeg,image/gif"
                          style={{ display: 'none' }}
                          onChange={(e) => void handleImportDialogueAssetPng(e)}
                        />
                      </div>
                    </div>

                    {dialogueAssetTarget === 'messageBox' ? (
                      <PixelSpriteCanvas
                        key="dialogue-message-box"
                        width={mbMeta.width}
                        height={mbMeta.height}
                        pixels={messageBoxPixels}
                        palette={messageBoxPalette}
                        initialZoom={5}
                        allowPaletteEdit
                        paletteHint="56×16 对话框切片由 7×2 个 8×8 Tile 组成：上排 (1,3,4,5,6) 为顶部圆角与顶边（底部自动垂直镜像），下排 (0,2,3) 为左右竖边与内底填充。"
                        onChangePixels={(nextPix) => {
                          setMessageBoxPixels(nextPix);
                          setLocalDirty(true);
                        }}
                        onChangePalette={(nextPal) => {
                          const safePal = nextPal.map((c, i) =>
                            i === 0
                              ? ([messageBoxPalette[0][0], messageBoxPalette[0][1], messageBoxPalette[0][2]] as RgbColor)
                              : ([c[0], c[1], c[2]] as RgbColor)
                          );
                          setMessageBoxPalette(safePal);
                          setLocalDirty(true);
                        }}
                      />
                    ) : (
                      <PixelSpriteCanvas
                        key="dialogue-window-frame-1"
                        width={f1Meta.width}
                        height={f1Meta.height}
                        pixels={frame1Pixels}
                        palette={frame1Palette}
                        initialZoom={9}
                        allowPaletteEdit
                        paletteHint="24×24 窗口边框为标准 3×3 九宫格 8×8 Tile，用于开始菜单与各类系统窗口；中心格 (#14) 为窗口底色。"
                        onChangePixels={(nextPix) => {
                          setFrame1Pixels(nextPix);
                          setLocalDirty(true);
                        }}
                        onChangePalette={(nextPal) => {
                          const safePal = nextPal.map((c, i) =>
                            i === 0
                              ? ([frame1Palette[0][0], frame1Palette[0][1], frame1Palette[0][2]] as RgbColor)
                              : ([c[0], c[1], c[2]] as RgbColor)
                          );
                          setFrame1Palette(safePal);
                          setLocalDirty(true);
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Unified Bottom Save & Reset Footer */}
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
          <button type="button" className="btn btn-danger btn-sm" onClick={handleResetAll}>
            <RotateCcw size={13} /> ↩️ 恢复默认原版 UI
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-sm" onClick={guardedClose}>
              关闭
            </button>
            <button type="button" className="btn btn-primary" onClick={handleSave}>
              <CheckCircle2 size={14} /> ✅ 保存界面主题改动
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
