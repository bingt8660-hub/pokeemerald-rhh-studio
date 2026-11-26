import { bgr555ToRgb, rgbToBgr555 } from './rhhRomEngine';
import type { DecodedTileset, RgbColor } from './types';

export interface MultiTileStamp {
  width: number;
  height: number;
  metatileIds: number[]; // length = width * height (global metatile IDs 0..1023)
}

export interface TileImportResult {
  addedCount: number;
  firstMetatileId: number;
  stamp: MultiTileStamp;
  paletteSlotUsed: number;
  tilesAllocated: number;
}

function flipTile4bpp(tile32: Uint8Array, hFlip: boolean, vFlip: boolean): Uint8Array {
  if (!hFlip && !vFlip) return tile32;
  const out = new Uint8Array(32);
  for (let y = 0; y < 8; y++) {
    const sy = vFlip ? 7 - y : y;
    for (let x = 0; x < 8; x++) {
      const sx = hFlip ? 7 - x : x;
      const srcByte = tile32[sy * 4 + (sx >>> 1)];
      const nib = (sx & 1) === 0 ? srcByte & 0x0f : (srcByte >>> 4) & 0x0f;
      const dstIdx = y * 4 + (x >>> 1);
      if ((x & 1) === 0) {
        out[dstIdx] = (out[dstIdx] & 0xf0) | nib;
      } else {
        out[dstIdx] = (out[dstIdx] & 0x0f) | (nib << 4);
      }
    }
  }
  return out;
}

function tilesEqual(a: Uint8Array, aOffset: number, b: Uint8Array): boolean {
  for (let i = 0; i < 32; i++) {
    if (a[aOffset + i] !== b[i]) return false;
  }
  return true;
}

function findOrInsertSecondaryTile(
  sec: DecodedTileset,
  prim: DecodedTileset,
  tile32: Uint8Array,
  numTilesPrimary: number
): { tileId: number; hFlip: boolean; vFlip: boolean; allocated: boolean } {
  // Check if completely empty transparent tile (all 0s) -> tile 0 in primary is always empty transparent!
  let allZero = true;
  for (let i = 0; i < 32; i++) {
    if (tile32[i] !== 0) {
      allZero = false;
      break;
    }
  }
  if (allZero && tilesEqual(prim.tiles4bpp, 0, tile32)) {
    return { tileId: 0, hFlip: false, vFlip: false, allocated: false };
  }

  const variants: [Uint8Array, boolean, boolean][] = [
    [tile32, false, false],
    [flipTile4bpp(tile32, true, false), true, false],
    [flipTile4bpp(tile32, false, true), false, true],
    [flipTile4bpp(tile32, true, true), true, true],
  ];

  // Search existing secondary tiles first
  for (let t = 0; t < sec.usedTilesCount; t++) {
    const off = t * 32;
    for (const [vBuf, hf, vf] of variants) {
      if (tilesEqual(sec.tiles4bpp, off, vBuf)) {
        return { tileId: numTilesPrimary + t, hFlip: hf, vFlip: vf, allocated: false };
      }
    }
  }

  // Allocate new 8x8 tile in secondary tileset
  if (sec.usedTilesCount >= sec.maxTiles) {
    throw new Error(
      `当前地图副图块集的 8×8 瓦片容量已满 (${sec.usedTilesCount}/${sec.maxTiles})！请先减少导入数量或更换更精简的副图块集`
    );
  }
  const newLocalIdx = sec.usedTilesCount++;
  sec.tiles4bpp.set(tile32, newLocalIdx * 32);
  return {
    tileId: numTilesPrimary + newLocalIdx,
    hFlip: false,
    vFlip: false,
    allocated: true,
  };
}

/**
 * Finds secondary palette slots (in 6..12 for Emerald, 7..12 for FRLG) that are NOT referenced
 * by any active metatile in `sec`.
 */
export function findUnusedSecondaryPaletteSlots(
  sec: DecodedTileset,
  numPalsPrimary: number
): number[] {
  const used = new Set<number>();
  for (let m = 0; m < sec.usedMetatilesCount; m++) {
    for (let w = 0; w < 8; w++) {
      const word = sec.metatiles[m * 8 + w];
      const tid = word & 0x03ff;
      const pal = (word >>> 12) & 0x0f;
      if (tid !== 0 || pal >= numPalsPrimary) {
        used.add(pal);
      }
    }
  }
  const free: number[] = [];
  for (let p = numPalsPrimary; p <= 12; p++) {
    if (!used.has(p)) free.push(p);
  }
  return free;
}

export function getCombinedPalettes(
  prim: DecodedTileset,
  sec: DecodedTileset
): RgbColor[][] {
  const numPalsPrimary = prim.isFrlg || sec.isFrlg ? 7 : 6;
  const out: RgbColor[][] = [];
  for (let p = 0; p < 16; p++) {
    if (p < numPalsPrimary) {
      out.push(prim.palettes[p].map((c) => [...c] as RgbColor));
    } else {
      out.push(sec.palettes[p].map((c) => [...c] as RgbColor));
    }
  }
  return out;
}

function nearestColorIndexInPalette(rgb: RgbColor, pal: RgbColor[]): { idx: number; dist: number } {
  let bestIdx = 1;
  let bestDist = Infinity;
  for (let c = 1; c < 16; c++) {
    const dr = rgb[0] - pal[c][0];
    const dg = rgb[1] - pal[c][1];
    const db = rgb[2] - pal[c][2];
    // Perceptual redmean-weighted distance
    const dist = dr * dr * 2 + dg * dg * 4 + db * db * 3;
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = c;
    }
  }
  return { idx: bestIdx, dist: bestDist };
}

/**
 * Pipeline 1: Cross-Tileset Metatile Import
 * Copies a rectangular selection (or list) of metatiles from any donor tileset pair in the ROM
 * into `destSecondary`, preserving colors via free secondary palette slots or smart color remapping.
 */
export function importMetatilesFromDonorTileset(params: {
  destPrimary: DecodedTileset;
  destSecondary: DecodedTileset;
  donorPrimary: DecodedTileset;
  donorSecondary: DecodedTileset;
  donorMetatileIds: number[]; // Global IDs in donor pair (0..1023)
  gridCols: number;
  gridRows: number;
  preferredPaletteSlot?: number; // -1 = auto
}): TileImportResult {
  const {
    destPrimary,
    destSecondary,
    donorPrimary,
    donorSecondary,
    donorMetatileIds,
    gridCols,
    gridRows,
    preferredPaletteSlot = -1,
  } = params;

  const isFrlg = destPrimary.isFrlg || destSecondary.isFrlg;
  const numTilesPrimary = isFrlg ? 640 : 512;
  const numMetatilesPrimary = isFrlg ? 640 : 512;
  const numPalsPrimary = isFrlg ? 7 : 6;

  const donorIsFrlg = donorPrimary.isFrlg || donorSecondary.isFrlg;
  const donorNumTilesPrimary = donorIsFrlg ? 640 : 512;
  const donorNumMetaPrimary = donorIsFrlg ? 640 : 512;

  if (destSecondary.usedMetatilesCount + donorMetatileIds.length > destSecondary.maxMetatiles) {
    throw new Error(
      `副图块集剩余图块槽位不足 (需要 ${donorMetatileIds.length} 个，剩余 ${destSecondary.maxMetatiles - destSecondary.usedMetatilesCount} 个)`
    );
  }

  const donorPals = getCombinedPalettes(donorPrimary, donorSecondary);
  const freeSlots = findUnusedSecondaryPaletteSlots(destSecondary, numPalsPrimary);
  const mappedDonorPalToDest = new Map<number, { destPal: number; exactCopy: boolean }>();

  let lastPalUsed = numPalsPrimary;
  let tilesAllocated = 0;
  const samePrimary = donorPrimary.structOffset === destPrimary.structOffset;

  const resolveDestPalette = (srcPalIdx: number): { destPal: number; exactCopy: boolean } => {
    if (samePrimary && srcPalIdx < numPalsPrimary) {
      return { destPal: srcPalIdx, exactCopy: true };
    }
    if (mappedDonorPalToDest.has(srcPalIdx)) {
      return mappedDonorPalToDest.get(srcPalIdx)!;
    }

    const srcColors = donorPals[srcPalIdx] || donorPals[0];
    const destCombined = getCombinedPalettes(destPrimary, destSecondary);

    // 1. Check if an existing palette in 0..12 is already identical
    for (let p = 0; p <= 12; p++) {
      let diff = 0;
      for (let c = 1; c < 16; c++) {
        diff +=
          Math.abs(srcColors[c][0] - destCombined[p][c][0]) +
          Math.abs(srcColors[c][1] - destCombined[p][c][1]) +
          Math.abs(srcColors[c][2] - destCombined[p][c][2]);
      }
      if (diff <= 24) {
        const res = { destPal: p, exactCopy: true };
        mappedDonorPalToDest.set(srcPalIdx, res);
        return res;
      }
    }

    // 2. If user specified a target secondary palette slot or a free slot exists in 6..12, copy palette 1:1!
    let targetSlot = -1;
    if (preferredPaletteSlot >= numPalsPrimary && preferredPaletteSlot <= 12) {
      targetSlot = preferredPaletteSlot;
    } else if (freeSlots.length > 0) {
      targetSlot = freeSlots.shift()!;
    }

    if (targetSlot >= numPalsPrimary && targetSlot <= 12) {
      destSecondary.palettes[targetSlot] = srcColors.map((c) => [...c] as RgbColor);
      for (let c = 0; c < 16; c++) {
        destSecondary.rawBgr555Palettes[targetSlot * 16 + c] = rgbToBgr555(
          srcColors[c][0],
          srcColors[c][1],
          srcColors[c][2]
        );
      }
      const res = { destPal: targetSlot, exactCopy: true };
      mappedDonorPalToDest.set(srcPalIdx, res);
      return res;
    }

    // 3. Fallback: pick existing palette in 0..12 with lowest perceptual color error
    let bestP = numPalsPrimary;
    let bestErr = Infinity;
    for (let p = 0; p <= 12; p++) {
      let err = 0;
      for (let c = 1; c < 16; c++) {
        err += nearestColorIndexInPalette(srcColors[c], destCombined[p]).dist;
      }
      if (err < bestErr) {
        bestErr = err;
        bestP = p;
      }
    }
    const res = { destPal: bestP, exactCopy: false };
    mappedDonorPalToDest.set(srcPalIdx, res);
    return res;
  };

  const addedGlobalIds: number[] = [];
  const firstMetatileId = numMetatilesPrimary + destSecondary.usedMetatilesCount;

  for (const donorGlobalMetaId of donorMetatileIds) {
    const donorInSec = donorGlobalMetaId >= donorNumMetaPrimary;
    const donorMetaTs = donorInSec ? donorSecondary : donorPrimary;
    const donorLocalMetaIdx = donorInSec
      ? donorGlobalMetaId - donorNumMetaPrimary
      : donorGlobalMetaId;

    const newSecMetaIdx = destSecondary.usedMetatilesCount++;
    const newGlobalId = numMetatilesPrimary + newSecMetaIdx;
    addedGlobalIds.push(newGlobalId);

    for (let w = 0; w < 8; w++) {
      const srcWord = donorMetaTs.metatiles[donorLocalMetaIdx * 8 + w] || 0;
      const srcTid = srcWord & 0x03ff;
      const srcHf = (srcWord & 0x0400) !== 0;
      const srcVf = (srcWord & 0x0800) !== 0;
      const srcPal = (srcWord >>> 12) & 0x0f;

      // Fast path: tile belongs to shared primary tileset with primary palette!
      if (samePrimary && srcTid < donorNumTilesPrimary && srcPal < numPalsPrimary) {
        destSecondary.metatiles[newSecMetaIdx * 8 + w] = srcWord;
        continue;
      }

      // Extract 32-byte 4bpp from donor
      const tileInSec = srcTid >= donorNumTilesPrimary;
      const srcTileBuf = tileInSec ? donorSecondary.tiles4bpp : donorPrimary.tiles4bpp;
      const srcLocalTid = tileInSec ? srcTid - donorNumTilesPrimary : srcTid;
      const rawTile32 = srcTileBuf.slice(srcLocalTid * 32, srcLocalTid * 32 + 32);

      const { destPal, exactCopy } = resolveDestPalette(srcPal);
      lastPalUsed = destPal;

      let remappedTile32 = rawTile32;
      if (!exactCopy) {
        const destPalColors = getCombinedPalettes(destPrimary, destSecondary)[destPal];
        const srcPalColors = donorPals[srcPal];
        remappedTile32 = new Uint8Array(32);
        for (let b = 0; b < 32; b++) {
          const lo = rawTile32[b] & 0x0f;
          const hi = (rawTile32[b] >>> 4) & 0x0f;
          const nLo =
            lo === 0 ? 0 : nearestColorIndexInPalette(srcPalColors[lo], destPalColors).idx;
          const nHi =
            hi === 0 ? 0 : nearestColorIndexInPalette(srcPalColors[hi], destPalColors).idx;
          remappedTile32[b] = (nLo & 0x0f) | ((nHi & 0x0f) << 4);
        }
      }

      const ins = findOrInsertSecondaryTile(
        destSecondary,
        destPrimary,
        remappedTile32,
        numTilesPrimary
      );
      if (ins.allocated) tilesAllocated++;

      const finalHf = srcHf !== ins.hFlip ? 1 : 0;
      const finalVf = srcVf !== ins.vFlip ? 1 : 0;
      destSecondary.metatiles[newSecMetaIdx * 8 + w] =
        (ins.tileId & 0x03ff) |
        (finalHf << 10) |
        (finalVf << 11) |
        ((destPal & 0x0f) << 12);
    }

    // Copy behavior & layer type attribute
    const rawAttr = donorMetaTs.metatileAttributes[donorLocalMetaIdx] || 0;
    const behavior = donorIsFrlg ? rawAttr & 0x01ff : rawAttr & 0x00ff;
    const layerType = donorIsFrlg ? (rawAttr >>> 29) & 0x03 : (rawAttr >>> 12) & 0x0f;
    destSecondary.metatileAttributes[newSecMetaIdx] = isFrlg
      ? ((layerType & 0x03) << 29) | (behavior & 0x01ff)
      : ((layerType & 0x0f) << 12) | (behavior & 0x00ff);
  }

  return {
    addedCount: addedGlobalIds.length,
    firstMetatileId,
    stamp: {
      width: Math.max(1, gridCols),
      height: Math.max(1, gridRows),
      metatileIds: addedGlobalIds,
    },
    paletteSlotUsed: lastPalUsed,
    tilesAllocated,
  };
}

/**
 * Quantizes RGBA pixels into up to 15 optimal GBA BGR555 RGB colors (+ slot 0 reserved for transparent).
 */
function quantizeTo15Colors(opaquePixels: RgbColor[]): RgbColor[] {
  // Deduplicate in 15-bit BGR555 space first
  const bgrCounts = new Map<number, number>();
  for (const [r, g, b] of opaquePixels) {
    const c15 = rgbToBgr555(r, g, b);
    bgrCounts.set(c15, (bgrCounts.get(c15) || 0) + 1);
  }

  const uniqueColors: { rgb: RgbColor; weight: number }[] = [];
  for (const [c15, weight] of bgrCounts.entries()) {
    uniqueColors.push({ rgb: bgr555ToRgb(c15), weight });
  }

  if (uniqueColors.length === 0) {
    return Array.from({ length: 15 }, () => [0, 0, 0] as RgbColor);
  }
  if (uniqueColors.length <= 15) {
    const res = uniqueColors.map((u) => u.rgb);
    while (res.length < 15) res.push([0, 0, 0]);
    return res;
  }

  // Median-cut into 15 buckets
  type Bucket = { items: { rgb: RgbColor; weight: number }[] };
  const buckets: Bucket[] = [{ items: uniqueColors }];

  while (buckets.length < 15) {
    let splitIdx = -1;
    let bestSpan = -1;
    let bestChan = 0;

    for (let i = 0; i < buckets.length; i++) {
      const items = buckets[i].items;
      if (items.length < 2) continue;
      for (let ch = 0; ch < 3; ch++) {
        let minV = 255;
        let maxV = 0;
        for (const it of items) {
          if (it.rgb[ch] < minV) minV = it.rgb[ch];
          if (it.rgb[ch] > maxV) maxV = it.rgb[ch];
        }
        const weightedSpan = (maxV - minV) * (ch === 1 ? 1.2 : 1.0);
        if (weightedSpan > bestSpan) {
          bestSpan = weightedSpan;
          splitIdx = i;
          bestChan = ch;
        }
      }
    }
    if (splitIdx < 0 || bestSpan <= 0) break;

    const target = buckets.splice(splitIdx, 1)[0];
    target.items.sort((a, b) => a.rgb[bestChan] - b.rgb[bestChan]);
    const totalW = target.items.reduce((s, x) => s + x.weight, 0);
    let acc = 0;
    let mid = 1;
    for (let k = 0; k < target.items.length - 1; k++) {
      acc += target.items[k].weight;
      if (acc >= totalW / 2) {
        mid = k + 1;
        break;
      }
    }
    buckets.push({ items: target.items.slice(0, mid) });
    buckets.push({ items: target.items.slice(mid) });
  }

  const centroids: RgbColor[] = buckets.map((b) => {
    let r = 0;
    let g = 0;
    let bl = 0;
    let wSum = 0;
    for (const it of b.items) {
      r += it.rgb[0] * it.weight;
      g += it.rgb[1] * it.weight;
      bl += it.rgb[2] * it.weight;
      wSum += it.weight;
    }
    const c15 = rgbToBgr555(Math.round(r / wSum), Math.round(g / wSum), Math.round(bl / wSum));
    return bgr555ToRgb(c15);
  });

  // 3 iterations of K-Means polish
  for (let iter = 0; iter < 3; iter++) {
    const sums = centroids.map(() => [0, 0, 0, 0]);
    for (const u of uniqueColors) {
      let bestK = 0;
      let bestD = Infinity;
      for (let k = 0; k < centroids.length; k++) {
        const dr = u.rgb[0] - centroids[k][0];
        const dg = u.rgb[1] - centroids[k][1];
        const db = u.rgb[2] - centroids[k][2];
        const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
        if (d < bestD) {
          bestD = d;
          bestK = k;
        }
      }
      sums[bestK][0] += u.rgb[0] * u.weight;
      sums[bestK][1] += u.rgb[1] * u.weight;
      sums[bestK][2] += u.rgb[2] * u.weight;
      sums[bestK][3] += u.weight;
    }
    for (let k = 0; k < centroids.length; k++) {
      if (sums[k][3] > 0) {
        const c15 = rgbToBgr555(
          Math.round(sums[k][0] / sums[k][3]),
          Math.round(sums[k][1] / sums[k][3]),
          Math.round(sums[k][2] / sums[k][3])
        );
        centroids[k] = bgr555ToRgb(c15);
      }
    }
  }

  while (centroids.length < 15) centroids.push([0, 0, 0]);
  return centroids;
}

/**
 * Pipeline 2: Web Porytiles — Import arbitrary RGBA image (PNG/Canvas) into GBA 4bpp tiles,
 * 16-color palette, and 16x16 dual-layer metatiles!
 */
export function importRgbaImageAsMetatiles(params: {
  destPrimary: DecodedTileset;
  destSecondary: DecodedTileset;
  rgba: Uint8ClampedArray;
  imgWidth: number;
  imgHeight: number;
  useTopLeftColorAsTransparent: boolean;
  baseGroundMetatileId: number; // e.g. 1 (grass) so transparent corners show ground underneath; -1 = none
  layerType: number; // 0 = NORMAL (middle+top), 1 = COVERED (bottom+middle)
  behavior: number; // e.g. 0 = MB_NORMAL
  targetPaletteSlot?: number; // -1 = auto pick unused secondary slot
}): TileImportResult {
  const {
    destPrimary,
    destSecondary,
    rgba,
    imgWidth,
    imgHeight,
    useTopLeftColorAsTransparent,
    baseGroundMetatileId,
    layerType,
    behavior,
    targetPaletteSlot = -1,
  } = params;

  const isFrlg = destPrimary.isFrlg || destSecondary.isFrlg;
  const numTilesPrimary = isFrlg ? 640 : 512;
  const numMetatilesPrimary = isFrlg ? 640 : 512;
  const numPalsPrimary = isFrlg ? 7 : 6;

  const cols = Math.max(1, Math.min(16, Math.ceil(imgWidth / 16)));
  const rows = Math.max(1, Math.min(16, Math.ceil(imgHeight / 16)));
  const paddedW = cols * 16;
  const paddedH = rows * 16;

  if (destSecondary.usedMetatilesCount + cols * rows > destSecondary.maxMetatiles) {
    throw new Error(`副图块集剩余槽位不足以容纳 ${cols}×${rows} (${cols * rows} 个) 新图块`);
  }

  const keyR = rgba[0] || 0;
  const keyG = rgba[1] || 0;
  const keyB = rgba[2] || 0;
  const keyA = rgba[3] || 0;

  const isPixelTransparent = (x: number, y: number): boolean => {
    if (x >= imgWidth || y >= imgHeight) return true;
    const idx = (y * imgWidth + x) * 4;
    const a = rgba[idx + 3];
    if (a < 128) return true;
    if (useTopLeftColorAsTransparent && keyA >= 128) {
      return (
        Math.abs(rgba[idx] - keyR) <= 4 &&
        Math.abs(rgba[idx + 1] - keyG) <= 4 &&
        Math.abs(rgba[idx + 2] - keyB) <= 4
      );
    }
    return false;
  };

  // Collect all opaque pixels for palette quantization
  const opaqueList: RgbColor[] = [];
  for (let y = 0; y < paddedH; y++) {
    for (let x = 0; x < paddedW; x++) {
      if (!isPixelTransparent(x, y)) {
        const idx = (y * imgWidth + x) * 4;
        opaqueList.push([rgba[idx], rgba[idx + 1], rgba[idx + 2]]);
      }
    }
  }

  // Pick palette slot
  const freeSlots = findUnusedSecondaryPaletteSlots(destSecondary, numPalsPrimary);
  let palSlot = targetPaletteSlot;
  if (palSlot < numPalsPrimary || palSlot > 12) {
    palSlot = freeSlots.length > 0 ? freeSlots[0] : 12;
  }

  const colors15 = quantizeTo15Colors(opaqueList);
  const fullPal16: RgbColor[] = [[24, 40, 32], ...colors15];
  destSecondary.palettes[palSlot] = fullPal16;
  for (let c = 0; c < 16; c++) {
    destSecondary.rawBgr555Palettes[palSlot * 16 + c] = rgbToBgr555(
      fullPal16[c][0],
      fullPal16[c][1],
      fullPal16[c][2]
    );
  }

  // Prepare base ground bottom sub-tiles if requested
  const baseGroundSubTiles = [0, 0, 0, 0];
  if (baseGroundMetatileId >= 0) {
    const inSec = baseGroundMetatileId >= numMetatilesPrimary;
    const gTs = inSec ? destSecondary : destPrimary;
    const gIdx = inSec ? baseGroundMetatileId - numMetatilesPrimary : baseGroundMetatileId;
    for (let s = 0; s < 4; s++) {
      baseGroundSubTiles[s] = gTs.metatiles[gIdx * 8 + s] || 0;
    }
  }

  const subOffsets = [
    [0, 0],
    [8, 0],
    [0, 8],
    [8, 8],
  ];

  const addedIds: number[] = [];
  const firstMetatileId = numMetatilesPrimary + destSecondary.usedMetatilesCount;
  let tilesAllocated = 0;

  for (let my = 0; my < rows; my++) {
    for (let mx = 0; mx < cols; mx++) {
      // Check if this 16x16 cell contains any transparent pixels
      let hasTransparent = false;
      for (let py = 0; py < 16 && !hasTransparent; py++) {
        for (let px = 0; px < 16; px++) {
          if (isPixelTransparent(mx * 16 + px, my * 16 + py)) {
            hasTransparent = true;
            break;
          }
        }
      }

      const encodedWords: number[] = [];
      for (let s = 0; s < 4; s++) {
        const bx = mx * 16 + subOffsets[s][0];
        const by = my * 16 + subOffsets[s][1];
        const tile32 = new Uint8Array(32);

        for (let ty = 0; ty < 8; ty++) {
          for (let tx = 0; tx < 8; tx++) {
            const px = bx + tx;
            const py = by + ty;
            let ci = 0;
            if (!isPixelTransparent(px, py)) {
              const pIdx = (py * imgWidth + px) * 4;
              ci = nearestColorIndexInPalette(
                [rgba[pIdx], rgba[pIdx + 1], rgba[pIdx + 2]],
                fullPal16
              ).idx;
            }
            const byteIdx = ty * 4 + (tx >>> 1);
            if ((tx & 1) === 0) {
              tile32[byteIdx] = (tile32[byteIdx] & 0xf0) | (ci & 0x0f);
            } else {
              tile32[byteIdx] = (tile32[byteIdx] & 0x0f) | ((ci & 0x0f) << 4);
            }
          }
        }

        const ins = findOrInsertSecondaryTile(
          destSecondary,
          destPrimary,
          tile32,
          numTilesPrimary
        );
        if (ins.allocated) tilesAllocated++;
        encodedWords.push(
          (ins.tileId & 0x03ff) |
            ((ins.hFlip ? 1 : 0) << 10) |
            ((ins.vFlip ? 1 : 0) << 11) |
            ((palSlot & 0x0f) << 12)
        );
      }

      const newSecMetaIdx = destSecondary.usedMetatilesCount++;
      const globalId = numMetatilesPrimary + newSecMetaIdx;
      addedIds.push(globalId);

      if (hasTransparent && baseGroundMetatileId >= 0) {
        // Place base ground (e.g. grass) in bottom 4 sub-tiles, custom object in top 4 sub-tiles!
        for (let s = 0; s < 4; s++) {
          destSecondary.metatiles[newSecMetaIdx * 8 + s] = baseGroundSubTiles[s];
          destSecondary.metatiles[newSecMetaIdx * 8 + 4 + s] = encodedWords[s];
        }
      } else {
        // Opaque ground/wall tile: put in bottom 4 sub-tiles, empty transparent tile 0 in top 4 sub-tiles
        for (let s = 0; s < 4; s++) {
          destSecondary.metatiles[newSecMetaIdx * 8 + s] = encodedWords[s];
          destSecondary.metatiles[newSecMetaIdx * 8 + 4 + s] = 0;
        }
      }

      destSecondary.metatileAttributes[newSecMetaIdx] = isFrlg
        ? ((layerType & 0x03) << 29) | (behavior & 0x01ff)
        : ((layerType & 0x0f) << 12) | (behavior & 0x00ff);
    }
  }

  return {
    addedCount: addedIds.length,
    firstMetatileId,
    stamp: {
      width: cols,
      height: rows,
      metatileIds: addedIds,
    },
    paletteSlotUsed: palSlot,
    tilesAllocated,
  };
}

/**
 * Built-in crisp GBA pixel-art preset tile packs so users on mobile or PC can test custom
 * PNG tile importing with 1 click even if they don't have a PNG file handy!
 */
export function generatePresetPixelArtAsset(
  preset: 'sakura_tree' | 'torii_gate' | 'crystal_pillar' | 'gold_ruins'
): { width: number; height: number; rgba: Uint8ClampedArray; label: string; defaultCollision: number } {
  const w = 32;
  const h = 32;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const setPx = (x: number, y: number, r: number, g: number, b: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
    rgba[i + 3] = 255;
  };

  if (preset === 'sakura_tree') {
    // Trunk
    for (let y = 18; y < 31; y++) {
      for (let x = 12; x < 20; x++) {
        const shade = x < 15 ? [120, 72, 48] : x < 18 ? [96, 56, 40] : [64, 36, 28];
        setPx(x, y, shade[0], shade[1], shade[2]);
      }
    }
    // Blossom Canopy
    for (let y = 2; y < 23; y++) {
      for (let x = 2; x < 30; x++) {
        const dx = (x - 15.5) / 13.5;
        const dy = (y - 11.5) / 10.5;
        const d = dx * dx + dy * dy;
        if (d <= 1.0) {
          if (d > 0.82) setPx(x, y, 168, 64, 104); // dark pink outline
          else if (y < 9 && (x + y) % 3 !== 0) setPx(x, y, 255, 216, 232); // bright petal highlight
          else if ((x * 3 + y * 5) % 7 === 0) setPx(x, y, 255, 240, 248);
          else if (y > 16) setPx(x, y, 216, 112, 152);
          else setPx(x, y, 248, 160, 192);
        }
      }
    }
    return { width: w, height: h, rgba, label: '🌸 丰缘樱花树 (2×2)', defaultCollision: 1 };
  }

  if (preset === 'torii_gate') {
    // Top curved lintel (Kasagi)
    for (let x = 2; x < 30; x++) {
      const curve = x < 6 ? 6 - x : x > 25 ? x - 25 : 0;
      setPx(x, 4 - Math.floor(curve / 2), 40, 40, 48);
      setPx(x, 5 - Math.floor(curve / 2), 216, 48, 40);
      setPx(x, 6 - Math.floor(curve / 2), 240, 72, 56);
      setPx(x, 7, 168, 32, 28);
    }
    // Lower tie beam (Nuki)
    for (let x = 4; x < 28; x++) {
      for (let y = 11; y <= 13; y++) {
        if (y === 11) setPx(x, y, 240, 72, 56);
        else setPx(x, y, 192, 40, 32);
      }
    }
    // Two pillars + stone bases
    for (const px0 of [7, 22]) {
      for (let y = 6; y < 28; y++) {
        setPx(px0, y, 240, 72, 56);
        setPx(px0 + 1, y, 208, 44, 36);
        setPx(px0 + 2, y, 152, 28, 24);
      }
      for (let y = 28; y < 31; y++) {
        for (let bx = px0 - 1; bx <= px0 + 3; bx++) setPx(bx, y, 104, 112, 120);
      }
    }
    // Gold plaque in center
    for (let y = 7; y <= 11; y++) {
      for (let x = 14; x <= 17; x++) setPx(x, y, 248, 208, 64);
    }
    return { width: w, height: h, rgba, label: '⛩️ 朱红神殿鸟居 (2×2)', defaultCollision: 0 };
  }

  if (preset === 'crystal_pillar') {
    for (let y = 3; y < 29; y++) {
      const halfW = y < 10 ? y - 1 : y > 23 ? 30 - y : 9;
      for (let x = 16 - halfW; x < 16 + halfW; x++) {
        if (x === 16 - halfW || x === 16 + halfW - 1) setPx(x, y, 32, 88, 152);
        else if (x < 14) setPx(x, y, 160, 232, 255);
        else if (x < 17) setPx(x, y, 96, 192, 248);
        else setPx(x, y, 56, 136, 208);
      }
    }
    for (let y = 27; y < 31; y++) {
      for (let x = 8; x < 24; x++) setPx(x, y, 88, 96, 120);
    }
    return { width: w, height: h, rgba, label: '💎 觉醒冰晶方尖碑 (2×2)', defaultCollision: 1 };
  }

  // gold_ruins (opaque 2x2 temple floor tiles)
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const border = x === 0 || y === 0 || x === 15 || y === 15 || x === 16 || y === 16 || x === 31 || y === 31;
      const inner = ((x % 16 === 3 || x % 16 === 12) && y % 16 >= 3 && y % 16 <= 12) ||
                    ((y % 16 === 3 || y % 16 === 12) && x % 16 >= 3 && x % 16 <= 12);
      if (border) setPx(x, y, 128, 96, 40);
      else if (inner) setPx(x, y, 248, 224, 120);
      else if ((x + y) % 4 === 0) setPx(x, y, 224, 184, 88);
      else setPx(x, y, 208, 168, 72);
    }
  }
  return { width: w, height: h, rgba, label: '🏛️ 黄金神殿遗迹砖 (2×2)', defaultCollision: 0 };
}
