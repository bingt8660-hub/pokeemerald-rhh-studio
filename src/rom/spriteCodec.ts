import type { RgbColor } from './types';

/**
 * Pure-TypeScript GBA 4bpp sprite codec, smart 16-color quantizer, RPG Maker -> GBA 9-frame
 * converter, Pokémon front/back/icon/overworld PNG importer, and Shiny hue shifter.
 */

export function snapGbaRgb(r: number, g: number, b: number): RgbColor {
  const r5 = Math.max(0, Math.min(31, Math.round(r / 8)));
  const g5 = Math.max(0, Math.min(31, Math.round(g / 8)));
  const b5 = Math.max(0, Math.min(31, Math.round(b / 8)));
  return [
    (r5 << 3) | (r5 >> 2),
    (g5 << 3) | (g5 >> 2),
    (b5 << 3) | (b5 >> 2),
  ];
}

export function rgbToGba555(c: RgbColor): number {
  const r5 = (c[0] >> 3) & 31;
  const g5 = (c[1] >> 3) & 31;
  const b5 = (c[2] >> 3) & 31;
  return r5 | (g5 << 5) | (b5 << 10);
}

export function gba555ToRgb(val: number): RgbColor {
  const r5 = val & 31;
  const g5 = (val >> 5) & 31;
  const b5 = (val >> 10) & 31;
  return [
    (r5 << 3) | (r5 >> 2),
    (g5 << 3) | (g5 >> 2),
    (b5 << 3) | (b5 >> 2),
  ];
}

/**
 * Decodes linear 8x8-tiled GBA 4bpp bytes (e.g., 64x64 front/back, 64x128 anim_front, 32x64 icon)
 * into a flat `width * height` indexed pixel array (`0..15`).
 */
export function decodeLinear4bppToIndexed(
  bytes: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const out = new Uint8Array(width * height);
  const tilesX = width >> 3;
  const tilesY = height >> 3;
  let tileIdx = 0;
  for (let ty = 0; ty < tilesY; ty++) {
    for (let tx = 0; tx < tilesX; tx++) {
      const base = tileIdx * 32;
      if (base + 32 > bytes.length) return out;
      for (let py = 0; py < 8; py++) {
        const y = ty * 8 + py;
        for (let px = 0; px < 8; px += 2) {
          const byte = bytes[base + py * 4 + (px >> 1)];
          const x = tx * 8 + px;
          out[y * width + x] = byte & 0x0f;
          out[y * width + x + 1] = (byte >> 4) & 0x0f;
        }
      }
      tileIdx++;
    }
  }
  return out;
}

/**
 * Encodes a flat `width * height` indexed pixel array (`0..15`) into linear 8x8-tiled GBA 4bpp bytes.
 */
export function encodeIndexedToLinear4bpp(
  pixels: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  const tilesX = width >> 3;
  const tilesY = height >> 3;
  const out = new Uint8Array(tilesX * tilesY * 32);
  let tileIdx = 0;
  for (let ty = 0; ty < tilesY; ty++) {
    for (let tx = 0; tx < tilesX; tx++) {
      const base = tileIdx * 32;
      for (let py = 0; py < 8; py++) {
        const y = ty * 8 + py;
        for (let px = 0; px < 8; px += 2) {
          const x = tx * 8 + px;
          const lo = (pixels[y * width + x] || 0) & 0x0f;
          const hi = (pixels[y * width + x + 1] || 0) & 0x0f;
          out[base + py * 4 + (px >> 1)] = lo | (hi << 4);
        }
      }
      tileIdx++;
    }
  }
  return out;
}

/**
 * Decodes an array of per-frame GBA 4bpp buffers (each `frameW x frameH`, e.g. 9 frames of 16x32
 * or 6 frames of 32x32) into a horizontal strip `sheetW = frameW * frameCount`, `sheetH = frameH`.
 */
export function decodeFrames4bppToStrip(
  frameBytesList: Uint8Array[],
  frameW: number,
  frameH: number
): Uint8Array {
  const frameCount = frameBytesList.length;
  const sheetW = frameW * frameCount;
  const out = new Uint8Array(sheetW * frameH);
  for (let f = 0; f < frameCount; f++) {
    const framePix = decodeLinear4bppToIndexed(frameBytesList[f], frameW, frameH);
    const xOff = f * frameW;
    for (let y = 0; y < frameH; y++) {
      for (let x = 0; x < frameW; x++) {
        out[y * sheetW + xOff + x] = framePix[y * frameW + x];
      }
    }
  }
  return out;
}

/**
 * Encodes a horizontal strip (`frameW * frameCount` x `frameH`) into per-frame GBA 4bpp byte arrays.
 */
export function encodeStripToFrames4bpp(
  stripPixels: Uint8Array,
  frameW: number,
  frameH: number,
  frameCount: number
): Uint8Array[] {
  const sheetW = frameW * frameCount;
  const frames: Uint8Array[] = [];
  for (let f = 0; f < frameCount; f++) {
    const framePix = new Uint8Array(frameW * frameH);
    const xOff = f * frameW;
    for (let y = 0; y < frameH; y++) {
      for (let x = 0; x < frameW; x++) {
        framePix[y * frameW + x] = stripPixels[y * sheetW + xOff + x] || 0;
      }
    }
    frames.push(encodeIndexedToLinear4bpp(framePix, frameW, frameH));
  }
  return frames;
}

/**
 * Renders an indexed pixel buffer (`0..15`, where index 0 is transparent) into an RGBA buffer.
 */
export function renderIndexedToRgba(
  pixels: Uint8Array,
  width: number,
  height: number,
  palette: RgbColor[],
  options?: { flipX?: boolean; showBgColor?: boolean }
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const flipX = Boolean(options?.flipX);
  const showBg = Boolean(options?.showBgColor);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const srcX = flipX ? width - 1 - x : x;
      const idx = pixels[y * width + srcX] & 0x0f;
      const dst = (y * width + x) * 4;
      if (idx === 0 && !showBg) {
        rgba[dst + 3] = 0;
      } else {
        const c = palette[idx] || [0, 0, 0];
        rgba[dst] = c[0];
        rgba[dst + 1] = c[1];
        rgba[dst + 2] = c[2];
        rgba[dst + 3] = 255;
      }
    }
  }
  return rgba;
}

/**
 * Extracts a rectangular sub-frame from a horizontal strip (optionally flipped horizontally!).
 */
export function extractStripFrame(
  stripPixels: Uint8Array,
  sheetW: number,
  frameW: number,
  frameH: number,
  frameIdx: number,
  flipX = false
): Uint8Array {
  const out = new Uint8Array(frameW * frameH);
  const xOff = frameIdx * frameW;
  for (let y = 0; y < frameH; y++) {
    for (let x = 0; x < frameW; x++) {
      const srcX = flipX ? frameW - 1 - x : x;
      out[y * frameW + x] = stripPixels[y * sheetW + xOff + srcX] || 0;
    }
  }
  return out;
}

export function writeStripFrame(
  stripPixels: Uint8Array,
  sheetW: number,
  frameW: number,
  frameH: number,
  frameIdx: number,
  framePixels: Uint8Array
): Uint8Array {
  const next = new Uint8Array(stripPixels);
  const xOff = frameIdx * frameW;
  for (let y = 0; y < frameH; y++) {
    for (let x = 0; x < frameW; x++) {
      next[y * sheetW + xOff + x] = framePixels[y * frameW + x] || 0;
    }
  }
  return next;
}

/**
 * Finds nearest palette index in `1..15` (reserving index `0` for transparency).
 */
export function findNearestPaletteIdx(
  r: number,
  g: number,
  b: number,
  pal16: RgbColor[]
): number {
  let bestIdx = 1;
  let bestDist = Infinity;
  for (let i = 1; i < Math.min(16, pal16.length); i++) {
    const c = pal16[i];
    const dr = r - c[0];
    const dg = g - c[1];
    const db = b - c[2];
    // Perceptual RGB weighting
    const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/**
 * Quantizes an RGBA image into up to 15 opaque GBA RGB555 colors (plus index 0 transparent),
 * or maps directly onto `lockedPalette` if provided!
 */
export function quantizeRgbaToIndexed16(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options?: {
    useTopLeftAsTransparent?: boolean;
    lockedPalette?: RgbColor[];
  }
): { pixels: Uint8Array; palette: RgbColor[] } {
  const useTopLeft = Boolean(options?.useTopLeftAsTransparent);
  const keyR = rgba[0] || 0;
  const keyG = rgba[1] || 0;
  const keyB = rgba[2] || 0;
  const keyA = rgba[3] ?? 255;

  const isTransparentAt = (off: number): boolean => {
    if (rgba[off + 3] < 128) return true;
    if (useTopLeft && keyA >= 128) {
      return (
        Math.abs(rgba[off] - keyR) <= 4 &&
        Math.abs(rgba[off + 1] - keyG) <= 4 &&
        Math.abs(rgba[off + 2] - keyB) <= 4
      );
    }
    return false;
  };

  let palette: RgbColor[];
  if (options?.lockedPalette && options.lockedPalette.length >= 16) {
    palette = options.lockedPalette.map((c) => [c[0], c[1], c[2]] as RgbColor);
  } else {
    // Count exact snapped GBA555 colors
    const freq = new Map<number, { rgb: RgbColor; count: number }>();
    for (let i = 0; i < width * height; i++) {
      const off = i * 4;
      if (isTransparentAt(off)) continue;
      const snapped = snapGbaRgb(rgba[off], rgba[off + 1], rgba[off + 2]);
      const k = rgbToGba555(snapped);
      const entry = freq.get(k);
      if (entry) entry.count++;
      else freq.set(k, { rgb: snapped, count: 1 });
    }

    const entries = Array.from(freq.values()).sort((a, b) => b.count - a.count);
    const chosen: RgbColor[] = [];
    if (entries.length <= 15) {
      for (const e of entries) chosen.push(e.rgb);
    } else {
      // Median-cut buckets down to 15 representative colors
      let buckets: { rgb: RgbColor; count: number }[][] = [entries];
      while (buckets.length < 15) {
        // Pick bucket with widest weighted channel range and >1 distinct color
        let splitIdx = -1;
        let bestScore = -1;
        let splitCh = 0;
        for (let b = 0; b < buckets.length; b++) {
          const bk = buckets[b];
          if (bk.length <= 1) continue;
          let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
          let tot = 0;
          for (const item of bk) {
            tot += item.count;
            if (item.rgb[0] < minR) minR = item.rgb[0];
            if (item.rgb[0] > maxR) maxR = item.rgb[0];
            if (item.rgb[1] < minG) minG = item.rgb[1];
            if (item.rgb[1] > maxG) maxG = item.rgb[1];
            if (item.rgb[2] < minB) minB = item.rgb[2];
            if (item.rgb[2] > maxB) maxB = item.rgb[2];
          }
          const rR = maxR - minR;
          const rG = maxG - minG;
          const rB = maxB - minB;
          const maxSpan = Math.max(rR, rG, rB);
          const score = maxSpan * Math.sqrt(tot);
          if (score > bestScore) {
            bestScore = score;
            splitIdx = b;
            splitCh = rG >= rR && rG >= rB ? 1 : rR >= rB ? 0 : 2;
          }
        }
        if (splitIdx < 0) break;
        const bk = buckets[splitIdx].sort((a, b) => a.rgb[splitCh] - b.rgb[splitCh]);
        const mid = Math.max(1, Math.floor(bk.length / 2));
        buckets.splice(splitIdx, 1, bk.slice(0, mid), bk.slice(mid));
      }
      for (const bk of buckets) {
        let sr = 0, sg = 0, sb = 0, tot = 0;
        for (const item of bk) {
          sr += item.rgb[0] * item.count;
          sg += item.rgb[1] * item.count;
          sb += item.rgb[2] * item.count;
          tot += item.count;
        }
        chosen.push(tot > 0 ? snapGbaRgb(sr / tot, sg / tot, sb / tot) : [0, 0, 0]);
      }
    }

    // Index 0 = clean classic GBA emerald key green (transparent)
    palette = [[115, 197, 164], ...chosen];
    while (palette.length < 16) palette.push([0, 0, 0]);
  }

  const pixels = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const off = i * 4;
    if (isTransparentAt(off)) {
      pixels[i] = 0;
    } else {
      pixels[i] = findNearestPaletteIdx(rgba[off], rgba[off + 1], rgba[off + 2], palette);
    }
  }
  return { pixels, palette };
}

/**
 * Nearest-neighbor aspect-preserving resize of an RGBA image into `dstW x dstH` centered canvas.
 */
export function fitRgbaToCanvas(
  srcRgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  alignBottom = true
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  if (srcW <= 0 || srcH <= 0) return out;
  const scale = Math.min(dstW / srcW, dstH / srcH);
  const drawW = Math.max(1, Math.round(srcW * scale));
  const drawH = Math.max(1, Math.round(srcH * scale));
  const offX = Math.floor((dstW - drawW) / 2);
  const offY = alignBottom ? dstH - drawH : Math.floor((dstH - drawH) / 2);

  for (let y = 0; y < drawH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y * srcH) / drawH));
    const dy = offY + y;
    if (dy < 0 || dy >= dstH) continue;
    for (let x = 0; x < drawW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x * srcW) / drawW));
      const dx = offX + x;
      if (dx < 0 || dx >= dstW) continue;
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

function cropRgbaCell(
  src: Uint8ClampedArray,
  srcW: number,
  x0: number,
  y0: number,
  w: number,
  h: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sOff = ((y0 + y) * srcW + (x0 + x)) * 4;
      const dOff = (y * w + x) * 4;
      out[dOff] = src[sOff];
      out[dOff + 1] = src[sOff + 1];
      out[dOff + 2] = src[sOff + 2];
      out[dOff + 3] = src[sOff + 3];
    }
  }
  return out;
}

export type NpcImportMode = 'gba_strip' | 'rpgmaker_3x4' | 'rpgmaker_4x4' | 'single_frame';

/**
 * Converts an uploaded PNG image (`rgba`, `imgW x imgH`) into a GBA 9-frame NPC strip (`144 x 32`)!
 * Supports:
 * - `gba_strip`: Native GBA 144x32 horizontal 9-frame strip
 * - `rpgmaker_3x4`: Classic RPG Maker 3-col x 4-row grid (Row 0=Down, 1=Left, 2=Right, 3=Up)
 * - `rpgmaker_4x4`: 4-col x 4-row grid (Row 0=Down, 1=Left, 2=Right, 3=Up)
 */
export function importNpcSheetRgba(
  rgba: Uint8ClampedArray,
  imgW: number,
  imgH: number,
  mode: NpcImportMode,
  options?: {
    useTopLeftAsTransparent?: boolean;
    lockedPalette?: RgbColor[];
    frameW?: number;
    frameH?: number;
  }
): { pixels: Uint8Array; palette: RgbColor[]; width: number; height: number } {
  const frameW = options?.frameW ?? 16;
  const frameH = options?.frameH ?? 32;
  const sheetW = frameW * 9;
  const sheetH = frameH;

  if (mode === 'gba_strip') {
    const fitted =
      imgW === sheetW && imgH === sheetH
        ? rgba
        : fitRgbaToCanvas(rgba, imgW, imgH, sheetW, sheetH, false);
    const q = quantizeRgbaToIndexed16(fitted, sheetW, sheetH, options);
    return { pixels: q.pixels, palette: q.palette, width: sheetW, height: sheetH };
  }

  // Assemble 9 RGBA frames into a 144x32 RGBA canvas first so all 9 frames share 1 optimal palette!
  const composed = new Uint8ClampedArray(sheetW * sheetH * 4);
  const pasteFrame = (frameIdx: number, cellRgba: Uint8ClampedArray, cw: number, ch: number) => {
    const fit = fitRgbaToCanvas(cellRgba, cw, ch, frameW, frameH, true);
    const xOff = frameIdx * frameW;
    for (let y = 0; y < frameH; y++) {
      for (let x = 0; x < frameW; x++) {
        const s = (y * frameW + x) * 4;
        const d = (y * sheetW + xOff + x) * 4;
        composed[d] = fit[s];
        composed[d + 1] = fit[s + 1];
        composed[d + 2] = fit[s + 2];
        composed[d + 3] = fit[s + 3];
      }
    }
  };

  if (mode === 'rpgmaker_3x4' || mode === 'rpgmaker_4x4') {
    const cols = mode === 'rpgmaker_3x4' ? 3 : 4;
    const rows = 4;
    const cw = Math.max(1, Math.floor(imgW / cols));
    const ch = Math.max(1, Math.floor(imgH / rows));
    const cell = (c: number, r: number) => cropRgbaCell(rgba, imgW, c * cw, r * ch, cw, ch);

    // RPG Maker rows: 0=Down, 1=Left, 2=Right, 3=Up
    // GBA 9 frames: [0:DownIdle, 1:UpIdle, 2:LeftIdle, 3:DownL, 4:DownR, 5:UpL, 6:UpR, 7:LeftL, 8:LeftR]
    const idleCol = cols === 3 ? 1 : 0;
    const walk1Col = cols === 3 ? 0 : 1;
    const walk2Col = cols === 3 ? 2 : 3;

    pasteFrame(0, cell(idleCol, 0), cw, ch);
    pasteFrame(1, cell(idleCol, 3), cw, ch);
    pasteFrame(2, cell(idleCol, 1), cw, ch);
    pasteFrame(3, cell(walk1Col, 0), cw, ch);
    pasteFrame(4, cell(walk2Col, 0), cw, ch);
    pasteFrame(5, cell(walk1Col, 3), cw, ch);
    pasteFrame(6, cell(walk2Col, 3), cw, ch);
    pasteFrame(7, cell(walk1Col, 1), cw, ch);
    pasteFrame(8, cell(walk2Col, 1), cw, ch);
  } else {
    // single_frame: duplicate across all 9 frames as starter
    for (let f = 0; f < 9; f++) pasteFrame(f, rgba, imgW, imgH);
  }

  const q = quantizeRgbaToIndexed16(composed, sheetW, sheetH, options);
  return { pixels: q.pixels, palette: q.palette, width: sheetW, height: sheetH };
}

/**
 * Generates a 32x64 two-frame bouncing Pokémon party icon from any single uploaded RGBA image
 * (or preserves an already-stacked 32x64 two-frame PNG)!
 */
export function importPokemonPartyIconRgba(
  rgba: Uint8ClampedArray,
  imgW: number,
  imgH: number,
  iconPalettes: RgbColor[][],
  options?: { useTopLeftAsTransparent?: boolean; forcedPalIndex?: number }
): { pixels: Uint8Array; palIndex: number } {
  const stacked = new Uint8ClampedArray(32 * 64 * 4);
  if (imgH >= imgW * 1.7) {
    // Already a vertical 2-frame icon sheet (e.g. 32x64)
    const halfH = Math.floor(imgH / 2);
    const f0 = fitRgbaToCanvas(cropRgbaCell(rgba, imgW, 0, 0, imgW, halfH), imgW, halfH, 32, 32, true);
    const f1 = fitRgbaToCanvas(cropRgbaCell(rgba, imgW, 0, halfH, imgW, halfH), imgW, halfH, 32, 32, true);
    stacked.set(f0, 0);
    stacked.set(f1, 32 * 32 * 4);
  } else {
    // Single image -> frame 0 normal, frame 1 gently bounced 1px up!
    const f0 = fitRgbaToCanvas(rgba, imgW, imgH, 32, 32, true);
    stacked.set(f0, 0);
    for (let y = 0; y < 31; y++) {
      for (let x = 0; x < 32; x++) {
        const s = ((y + 1) * 32 + x) * 4;
        const d = ((32 + y) * 32 + x) * 4;
        stacked[d] = f0[s];
        stacked[d + 1] = f0[s + 1];
        stacked[d + 2] = f0[s + 2];
        stacked[d + 3] = f0[s + 3];
      }
    }
  }

  // Pick best matching RHH party icon palette (0..5) unless forced
  let bestPalIdx = options?.forcedPalIndex ?? 0;
  let bestPixels: Uint8Array | null = null;
  let bestErr = Infinity;
  const candidateIndices =
    options?.forcedPalIndex !== undefined
      ? [options.forcedPalIndex]
      : [0, 1, 2, 3, 4, 5].filter((i) => i < iconPalettes.length);

  for (const pIdx of candidateIndices) {
    const pal = iconPalettes[pIdx];
    const q = quantizeRgbaToIndexed16(stacked, 32, 64, {
      useTopLeftAsTransparent: options?.useTopLeftAsTransparent,
      lockedPalette: pal,
    });
    // Compute total perceptual error
    let err = 0;
    for (let i = 0; i < 32 * 64; i++) {
      const ci = q.pixels[i];
      if (ci === 0) continue;
      const off = i * 4;
      const c = pal[ci];
      const dr = stacked[off] - c[0];
      const dg = stacked[off + 1] - c[1];
      const db = stacked[off + 2] - c[2];
      err += dr * dr * 2 + dg * dg * 4 + db * db * 3;
    }
    if (err < bestErr) {
      bestErr = err;
      bestPalIdx = pIdx;
      bestPixels = q.pixels;
    }
  }

  return { pixels: bestPixels || new Uint8Array(32 * 64), palIndex: bestPalIdx };
}

/**
 * Generates a Shiny palette from a Normal 16-color palette by shifting HSL Hue & Saturation!
 */
export function shiftPaletteHue(
  pal16: RgbColor[],
  hueShiftDeg: number,
  satMult = 1.15
): RgbColor[] {
  return pal16.map((c, idx) => {
    if (idx === 0) return [c[0], c[1], c[2]] as RgbColor;
    const r = c[0] / 255;
    const g = c[1] / 255;
    const b = c[2] / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    const l = (max + min) / 2;
    let h = 0;
    let s = 0;
    if (d > 0.001) {
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    const nh = (h + hueShiftDeg / 360 + 10) % 1;
    const ns = Math.max(0, Math.min(1, s * satMult));
    const hue2rgb = (p: number, q: number, t: number) => {
      let tt = t;
      if (tt < 0) tt += 1;
      if (tt > 1) tt -= 1;
      if (tt < 1 / 6) return p + (q - p) * 6 * tt;
      if (tt < 1 / 2) return q;
      if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + ns) : l + ns - l * ns;
    const p = 2 * l - q;
    const nr = ns === 0 ? l : hue2rgb(p, q, nh + 1 / 3);
    const ng = ns === 0 ? l : hue2rgb(p, q, nh);
    const nb = ns === 0 ? l : hue2rgb(p, q, nh - 1 / 3);
    return snapGbaRgb(nr * 255, ng * 255, nb * 255);
  });
}

/**
 * Exports any indexed sprite sheet + 16-color palette as a browser PNG Blob for 1-tap backup!
 */
export async function exportIndexedSheetToPngBlob(
  pixels: Uint8Array,
  width: number,
  height: number,
  palette: RgbColor[]
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  const rgba = renderIndexedToRgba(pixels, width, height, palette, { showBgColor: false });
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('导出 PNG 失败'));
    }, 'image/png');
  });
}

export async function decodeImageFileToRgba(
  file: File
): Promise<{ rgba: Uint8ClampedArray; width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法读取该图片，请确认是有效的 PNG/WebP 图片'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 不可用');
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, img.width, img.height);
    return { rgba: data.data, width: img.width, height: img.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}
