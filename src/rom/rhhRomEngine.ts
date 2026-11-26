import { decompressRhhData, getDecompressedSize } from './smolAndLz77';
import type {
  BgEventData,
  CoordEventData,
  DecodedTileset,
  DecompMapScriptsEntry,
  EditableMapState,
  MapConnectionData,
  MapHistorySnapshot,
  MapWildEncounters,
  NpcSpriteBitmap,
  ObjectEventData,
  RgbColor,
  RhhManifest,
  WarpEventData,
  WildEncounterAreaData,
  WildMonSlot,
} from './types';

const ROM_BASE = 0x08000000;
const FULL_32MB = 32 * 1024 * 1024;
const STUDIO_ALLOC_MAGIC = 0x53484852; // 'RHHS'
const CUSTOM_TILESET_MAGIC = 0x54534852; // 'RHST'

export function ptrToOffset(ptr: number, romLength = FULL_32MB): number {
  if (ptr >= ROM_BASE && ptr < ROM_BASE + romLength) {
    return ptr - ROM_BASE;
  }
  return -1;
}

export function offsetToPtr(offset: number): number {
  return (ROM_BASE + offset) >>> 0;
}

export function bgr555ToRgb(c: number): RgbColor {
  const r5 = c & 0x1f;
  const g5 = (c >>> 5) & 0x1f;
  const b5 = (c >>> 10) & 0x1f;
  return [(r5 << 3) | (r5 >>> 2), (g5 << 3) | (g5 >>> 2), (b5 << 3) | (b5 >>> 2)];
}

export function rgbToBgr555(r: number, g: number, b: number): number {
  const r5 = Math.max(0, Math.min(31, r >>> 3));
  const g5 = Math.max(0, Math.min(31, g >>> 3));
  const b5 = Math.max(0, Math.min(31, b >>> 3));
  return ((b5 << 10) | (g5 << 5) | r5) & 0x7fff;
}

export function cloneDecodedTileset(ts: DecodedTileset): DecodedTileset {
  return {
    ...ts,
    tiles4bpp: new Uint8Array(ts.tiles4bpp),
    palettes: ts.palettes.map((pal) => pal.map((rgb) => [rgb[0], rgb[1], rgb[2]] as RgbColor)),
    rawBgr555Palettes: new Uint16Array(ts.rawBgr555Palettes),
    metatiles: new Uint16Array(ts.metatiles),
    metatileAttributes: new Uint32Array(ts.metatileAttributes),
  };
}

export function cloneWildArea(area: WildEncounterAreaData | null): WildEncounterAreaData | null {
  if (!area) return null;
  return {
    encounterRate: area.encounterRate,
    mons: area.mons.map((m) => ({ ...m })),
  };
}

export function cloneWildEncounters(enc: MapWildEncounters | null): MapWildEncounters | null {
  if (!enc) return null;
  return {
    land: cloneWildArea(enc.land),
    water: cloneWildArea(enc.water),
    rockSmash: cloneWildArea(enc.rockSmash),
    fishing: cloneWildArea(enc.fishing),
  };
}

export function attachDecompMetadataToMap(
  map: EditableMapState,
  decomp?: DecompMapScriptsEntry
): EditableMapState {
  if (!decomp) return map;
  return {
    ...map,
    scriptsInc: map.scriptsInc ?? decomp.scriptsInc ?? '',
    objectEvents: map.objectEvents.map((ev, idx) => {
      const mIdx = typeof ev.origIndex === 'number' ? ev.origIndex : idx;
      const meta = decomp.objectEventsMeta[mIdx];
      if (!meta) return ev;
      return {
        ...ev,
        origIndex: mIdx,
        localIdSymbol: ev.localIdSymbol ?? meta.localIdSymbol,
        scriptSymbol: ev.scriptSymbol ?? meta.scriptSymbol,
        flagSymbol: ev.flagSymbol ?? meta.flagSymbol,
        trainerTypeSymbol: ev.trainerTypeSymbol ?? meta.trainerTypeSymbol,
      };
    }),
    coordEvents: map.coordEvents.map((ce, idx) => {
      const mIdx = typeof ce.origIndex === 'number' ? ce.origIndex : idx;
      const meta = decomp.coordEventsMeta[mIdx];
      return meta ? { ...ce, origIndex: mIdx, scriptSymbol: ce.scriptSymbol ?? meta.scriptSymbol } : ce;
    }),
    bgEvents: map.bgEvents.map((bg, idx) => {
      const mIdx = typeof bg.origIndex === 'number' ? bg.origIndex : idx;
      const meta = decomp.bgEventsMeta[mIdx];
      return meta ? { ...bg, origIndex: mIdx, scriptSymbol: bg.scriptSymbol ?? meta.scriptSymbol } : bg;
    }),
  };
}

export function createMapSnapshot(map: EditableMapState, description: string): MapHistorySnapshot {
  return {
    description,
    width: map.width,
    height: map.height,
    borderWidth: map.borderWidth,
    borderHeight: map.borderHeight,
    blockdata: new Uint16Array(map.blockdata),
    border: new Uint16Array(map.border),
    secondaryTileset: cloneDecodedTileset(map.secondaryTileset),
    secondaryTilesetDirty: map.secondaryTilesetDirty,
    objectEvents: map.objectEvents.map((e) => ({ ...e })),
    warps: map.warps.map((w) => ({ ...w })),
    coordEvents: map.coordEvents.map((c) => ({ ...c })),
    bgEvents: map.bgEvents.map((b) => ({ ...b })),
    connections: map.connections.map((c) => ({ ...c })),
    music: map.music,
    weather: map.weather,
    mapType: map.mapType,
    flagsByte: map.flagsByte,
    scriptsInc: map.scriptsInc,
    scriptsDirty: map.scriptsDirty,
    wildEncounters: cloneWildEncounters(map.wildEncounters),
    wildEncountersDirty: map.wildEncountersDirty,
  };
}

export function applySnapshotToMap(map: EditableMapState, snap: MapHistorySnapshot): EditableMapState {
  return {
    ...map,
    width: snap.width,
    height: snap.height,
    borderWidth: snap.borderWidth,
    borderHeight: snap.borderHeight,
    blockdata: new Uint16Array(snap.blockdata),
    border: new Uint16Array(snap.border),
    secondaryTileset: cloneDecodedTileset(snap.secondaryTileset),
    secondaryTilesetDirty: snap.secondaryTilesetDirty,
    objectEvents: snap.objectEvents.map((e) => ({ ...e })),
    warps: snap.warps.map((w) => ({ ...w })),
    coordEvents: snap.coordEvents.map((c) => ({ ...c })),
    bgEvents: snap.bgEvents.map((b) => ({ ...b })),
    connections: snap.connections.map((c) => ({ ...c })),
    music: snap.music,
    weather: snap.weather,
    mapType: snap.mapType,
    flagsByte: snap.flagsByte,
    scriptsInc: snap.scriptsInc,
    scriptsDirty: snap.scriptsDirty,
    wildEncounters: cloneWildEncounters(snap.wildEncounters),
    wildEncountersDirty: snap.wildEncountersDirty,
  };
}

export class RhhRomEngine {
  public rom: Uint8Array;
  public dv: DataView;
  public manifest: RhhManifest;
  public gMapGroupsOffset: number;
  public gWildMonHeadersOffset: number;
  private wildHeadersCapacity: number;
  private allocHeaderOffset: number;
  private nextFreeOffset: number;
  private primaryTilesetCache = new Map<number, DecodedTileset>();
  private npcSpriteCache = new Map<string, NpcSpriteBitmap | null>();
  private objPaletteMap = new Map<number, RgbColor[]>();

  constructor(rawRom: Uint8Array, manifest: RhhManifest) {
    if (rawRom.length < 8 * 1024 * 1024 || rawRom.length > FULL_32MB) {
      throw new Error(
        `无效的 GBA ROM 大小 (${(rawRom.length / 1024 / 1024).toFixed(2)} MB)，请选择有效的绿宝石 RHH 拓展版 (.gba) 文件`
      );
    }

    // Pad to full 32MB if smaller so upper free space allocator is always valid
    if (rawRom.length < FULL_32MB) {
      this.rom = new Uint8Array(FULL_32MB);
      this.rom.fill(0xff);
      this.rom.set(rawRom, 0);
    } else {
      this.rom = new Uint8Array(rawRom);
    }
    this.dv = new DataView(this.rom.buffer, this.rom.byteOffset, this.rom.byteLength);
    this.manifest = manifest;

    // Locate gMapGroups (exact manifest offset first, heuristic scan fallback for recompiled RHH ROMs)
    this.gMapGroupsOffset = this.resolveMapGroupsOffset();

    // Initialize free-space allocator at manifest.freeSpaceStart (default 0x01A00000)
    const allocHeaderOff = manifest.freeSpaceStart;
    this.allocHeaderOffset = allocHeaderOff;
    const magic = this.dv.getUint32(allocHeaderOff, true);
    if (magic === STUDIO_ALLOC_MAGIC) {
      const savedNext = this.dv.getUint32(allocHeaderOff + 4, true);
      if (savedNext >= allocHeaderOff + 64 && savedNext < FULL_32MB) {
        this.nextFreeOffset = savedNext;
      } else {
        this.nextFreeOffset = allocHeaderOff + 64;
      }
    } else {
      let safeStart = allocHeaderOff;
      if (this.rom[safeStart] !== 0xff && this.rom[safeStart] !== 0x00) {
        safeStart = this.findTrailingFreeSpace();
      }
      this.allocHeaderOffset = safeStart;
      this.rom.fill(0x00, safeStart, safeStart + 64);
      this.dv.setUint32(safeStart, STUDIO_ALLOC_MAGIC, true);
      this.dv.setUint32(safeStart + 4, safeStart + 64, true);
      this.nextFreeOffset = safeStart + 64;
    }

    // Resolve gWildMonHeaders table offset (check Studio-relocated slot first, then manifest)
    const relocatedWildOff = this.dv.getUint32(this.allocHeaderOffset + 8, true);
    const relocatedWildCap = this.dv.getUint32(this.allocHeaderOffset + 12, true);
    if (relocatedWildOff >= this.allocHeaderOffset + 64 && relocatedWildOff < FULL_32MB && relocatedWildCap > 0) {
      this.gWildMonHeadersOffset = relocatedWildOff;
      this.wildHeadersCapacity = relocatedWildCap;
    } else {
      this.gWildMonHeadersOffset = manifest.tables.gWildMonHeadersOffset ?? -1;
      this.wildHeadersCapacity = manifest.tables.wildMonHeaderCount ?? 0;
    }

    this.indexObjectPalettes();
  }

  public getRomHeaderInfo() {
    const dec = new TextDecoder('ascii');
    const title = dec.decode(this.rom.subarray(0xa0, 0xac)).replace(/\0+$/, '');
    const code = dec.decode(this.rom.subarray(0xac, 0xb0)).replace(/\0+$/, '');
    const freeRemaining = Math.max(0, FULL_32MB - this.nextFreeOffset);
    return {
      title,
      code,
      sizeBytes: this.rom.length,
      nextFreeOffset: this.nextFreeOffset,
      freeRemainingBytes: freeRemaining,
    };
  }

  private findTrailingFreeSpace(): number {
    let lastUsed = this.rom.length - 1;
    while (lastUsed > 0x01000000 && (this.rom[lastUsed] === 0xff || this.rom[lastUsed] === 0x00)) {
      lastUsed--;
    }
    const aligned = (lastUsed + 0x1000) & ~0xfff;
    if (aligned + 0x40000 >= FULL_32MB) {
      throw new Error('该 ROM 剩余空闲容量不足 256KB，无法分配新地图块');
    }
    return aligned;
  }

  private isValidMapHeaderAt(off: number): boolean {
    if (off < 0 || off + 28 > this.rom.length || (off & 3) !== 0) return false;
    const layoutOff = ptrToOffset(this.dv.getUint32(off, true), this.rom.length);
    if (layoutOff < 0 || layoutOff + 28 > this.rom.length) return false;
    const w = this.dv.getInt32(layoutOff, true);
    const h = this.dv.getInt32(layoutOff + 4, true);
    if (w <= 0 || w > 256 || h <= 0 || h > 256) return false;
    const primOff = ptrToOffset(this.dv.getUint32(layoutOff + 16, true), this.rom.length);
    const secOff = ptrToOffset(this.dv.getUint32(layoutOff + 20, true), this.rom.length);
    return primOff >= 0 && secOff >= 0;
  }

  private resolveMapGroupsOffset(): number {
    const candidate = this.manifest.tables.gMapGroupsOffset;
    if (this.validateMapGroupsTable(candidate)) {
      return candidate;
    }
    // Dynamic scan for recompiled pokeemerald-expansion ROMs!
    for (let off = 0x00400000; off < this.rom.length - 256; off += 4) {
      if (this.validateMapGroupsTable(off)) {
        return off;
      }
    }
    throw new Error('未在此 ROM 中找到有效的绿宝石 RHH 地图指针表 (gMapGroups)，请确认使用的是 pokeemerald-expansion 编译的 ROM');
  }

  private validateMapGroupsTable(tableOff: number): boolean {
    if (tableOff < 0 || tableOff + 34 * 4 > this.rom.length) return false;
    for (let g = 0; g < 20; g++) {
      const grpOff = ptrToOffset(this.dv.getUint32(tableOff + g * 4, true), this.rom.length);
      if (grpOff < 0 || grpOff + 4 > this.rom.length) return false;
      const firstMapOff = ptrToOffset(this.dv.getUint32(grpOff, true), this.rom.length);
      if (!this.isValidMapHeaderAt(firstMapOff)) return false;
    }
    return true;
  }

  private allocBytes(byteLength: number): number {
    const alignedLen = (byteLength + 3) & ~3;
    const start = (this.nextFreeOffset + 3) & ~3;
    if (start + alignedLen > FULL_32MB) {
      throw new Error('32MB ROM 空闲区域已满！');
    }
    this.rom.fill(0x00, start, start + alignedLen);
    this.nextFreeOffset = start + alignedLen;
    // Persist allocator cursor in header
    if (this.dv.getUint32(this.allocHeaderOffset, true) === STUDIO_ALLOC_MAGIC) {
      this.dv.setUint32(this.allocHeaderOffset + 4, this.nextFreeOffset, true);
    }
    return start;
  }

  private indexObjectPalettes(): void {
    const baseOff = this.manifest.tables.objPalettesOffset;
    const count = this.manifest.tables.objPalettesCount;
    if (baseOff < 0 || baseOff + count * 8 > this.rom.length) return;
    for (let i = 0; i < count; i++) {
      const entryOff = baseOff + i * 8;
      const dataOff = ptrToOffset(this.dv.getUint32(entryOff, true), this.rom.length);
      const tag = this.dv.getUint16(entryOff + 4, true);
      if (tag === 0xffff || dataOff < 0 || dataOff + 32 > this.rom.length) continue;
      const colors: RgbColor[] = [];
      for (let c = 0; c < 16; c++) {
        colors.push(bgr555ToRgb(this.dv.getUint16(dataOff + c * 2, true)));
      }
      this.objPaletteMap.set(tag, colors);
    }
  }

  public decodeNpcSprite(graphicsId: number, movementType = 0): NpcSpriteBitmap | null {
    const dirMode = this.movementTypeToFacing(movementType);
    const cacheKey = `${graphicsId}:${dirMode}`;
    if (this.npcSpriteCache.has(cacheKey)) {
      return this.npcSpriteCache.get(cacheKey)!;
    }

    try {
      const tableOff = this.manifest.tables.objGfxPointersOffset;
      if (graphicsId < 0 || graphicsId >= this.manifest.tables.objGfxCount) {
        this.npcSpriteCache.set(cacheKey, null);
        return null;
      }
      const infoOff = ptrToOffset(
        this.dv.getUint32(tableOff + graphicsId * 4, true),
        this.rom.length
      );
      if (infoOff < 0 || infoOff + 36 > this.rom.length) {
        this.npcSpriteCache.set(cacheKey, null);
        return null;
      }

      const palTag = this.dv.getUint16(infoOff + 2, true);
      const w = this.dv.getInt16(infoOff + 8, true);
      const h = this.dv.getInt16(infoOff + 10, true);
      const flags12 = this.dv.getUint8(infoOff + 12);
      const compressed = ((flags12 >>> 7) & 1) !== 0;
      const imagesOff = ptrToOffset(this.dv.getUint32(infoOff + 28, true), this.rom.length);

      if (w <= 0 || w > 64 || h <= 0 || h > 64 || imagesOff < 0) {
        this.npcSpriteCache.set(cacheKey, null);
        return null;
      }

      // Frame 0=South, Frame 1=North, Frame 2=West (East = West H-flipped)
      const frameIdx = dirMode === 'up' ? 1 : dirMode === 'left' || dirMode === 'right' ? 2 : 0;
      const flipH = dirMode === 'right';

      // Try requested frame, fallback to frame 0 if inanimate single-frame sprite (like Poké Ball or Truck)
      let frameEntryOff = imagesOff + frameIdx * 8;
      let frameDataOff = ptrToOffset(this.dv.getUint32(frameEntryOff, true), this.rom.length);
      let frameByteSize = this.dv.getUint16(frameEntryOff + 4, true);
      const expectedFrameBytes = (w * h) >>> 1;

      if (frameDataOff < 0 || frameByteSize !== expectedFrameBytes) {
        frameEntryOff = imagesOff;
        frameDataOff = ptrToOffset(this.dv.getUint32(frameEntryOff, true), this.rom.length);
        frameByteSize = this.dv.getUint16(frameEntryOff + 4, true);
      }
      if (frameDataOff < 0) {
        this.npcSpriteCache.set(cacheKey, null);
        return null;
      }

      let raw4bpp: Uint8Array;
      if (compressed) {
        raw4bpp = decompressRhhData(this.rom, frameDataOff, expectedFrameBytes);
      } else {
        raw4bpp = this.rom.subarray(frameDataOff, frameDataOff + expectedFrameBytes);
      }

      const pal =
        this.objPaletteMap.get(palTag) ||
        this.objPaletteMap.get(0x1100) ||
        Array.from({ length: 16 }, (_, i) => [i * 16, i * 16, i * 16] as RgbColor);

      const rgba = new Uint8ClampedArray(w * h * 4);
      const tilesX = w >>> 3;
      const tilesY = h >>> 3;

      for (let ty = 0; ty < tilesY; ty++) {
        for (let tx = 0; tx < tilesX; tx++) {
          const tileBase = (ty * tilesX + tx) * 32;
          for (let py = 0; py < 8; py++) {
            for (let px = 0; px < 8; px++) {
              const byteVal = raw4bpp[tileBase + py * 4 + (px >>> 1)] || 0;
              const ci = (px & 1) === 0 ? byteVal & 0x0f : (byteVal >>> 4) & 0x0f;
              if (ci === 0) continue; // transparent
              const destX = flipH ? w - 1 - (tx * 8 + px) : tx * 8 + px;
              const destY = ty * 8 + py;
              const outIdx = (destY * w + destX) * 4;
              const rgb = pal[ci] || [255, 255, 255];
              rgba[outIdx] = rgb[0];
              rgba[outIdx + 1] = rgb[1];
              rgba[outIdx + 2] = rgb[2];
              rgba[outIdx + 3] = 255;
            }
          }
        }
      }

      const bmp: NpcSpriteBitmap = { width: w, height: h, rgba };
      this.npcSpriteCache.set(cacheKey, bmp);
      return bmp;
    } catch {
      this.npcSpriteCache.set(cacheKey, null);
      return null;
    }
  }

  private movementTypeToFacing(mt: number): 'down' | 'up' | 'left' | 'right' {
    const name =
      this.manifest.constants.movements.find((m) => m.id === mt)?.name || '';
    if (name.includes('UP')) return 'up';
    if (name.includes('LEFT')) return 'left';
    if (name.includes('RIGHT')) return 'right';
    return 'down';
  }

  public decodeTilesetAtOffset(
    structOffset: number,
    isFrlgLayout = false,
    overrideName?: string
  ): DecodedTileset {
    if (structOffset < 0 || structOffset + 24 > this.rom.length) {
      throw new Error(`Invalid tileset offset 0x${structOffset.toString(16)}`);
    }

    const manifestHit = this.manifest.tilesets.find((t) => t.offset === structOffset);
    const flagsByte0 = this.dv.getUint8(structOffset);
    const isCompressed = (flagsByte0 & 1) !== 0;
    const isSecondary = this.dv.getUint8(structOffset + 1) !== 0;
    const lightPalettes = this.dv.getUint8(structOffset + 2);
    const customLightColor = this.dv.getUint8(structOffset + 3);

    const tilesOff = ptrToOffset(this.dv.getUint32(structOffset + 4, true), this.rom.length);
    const palsOff = ptrToOffset(this.dv.getUint32(structOffset + 8, true), this.rom.length);
    const metatilesOff = ptrToOffset(this.dv.getUint32(structOffset + 12, true), this.rom.length);
    const attrsOff = ptrToOffset(this.dv.getUint32(structOffset + 16, true), this.rom.length);
    const callbackPtr = this.dv.getUint32(structOffset + 20, true);

    const isFrlg = isFrlgLayout || manifestHit?.attrBytesPerEntry === 4;
    const numTilesPrimary = isFrlg ? 640 : 512;
    const numMetatilesPrimary = isFrlg ? 640 : 512;

    const maxTiles = isSecondary ? 1024 - numTilesPrimary : numTilesPrimary;
    const maxMetatiles = isSecondary ? 1024 - numMetatilesPrimary : numMetatilesPrimary;

    // Check if preceded by our 8-byte 'RHST' Studio Custom Tileset header
    let isCustomAllocated = false;
    let studioUsedTiles = 0;
    let studioUsedMetatiles = 0;
    if (
      structOffset >= this.manifest.freeSpaceStart + 8 &&
      this.dv.getUint32(structOffset - 8, true) === CUSTOM_TILESET_MAGIC
    ) {
      isCustomAllocated = true;
      studioUsedTiles = this.dv.getUint16(structOffset - 4, true);
      studioUsedMetatiles = this.dv.getUint16(structOffset - 2, true);
    }

    // 1. Decode 4bpp Tiles
    const tiles4bpp = new Uint8Array(maxTiles * 32);
    let usedTilesCount = maxTiles;
    if (tilesOff >= 0) {
      if (isCompressed) {
        const decSize = getDecompressedSize(this.rom, tilesOff);
        const raw = decompressRhhData(this.rom, tilesOff, decSize);
        const copyLen = Math.min(tiles4bpp.length, raw.length);
        tiles4bpp.set(raw.subarray(0, copyLen), 0);
        usedTilesCount = Math.min(maxTiles, Math.ceil(copyLen / 32));
      } else {
        const copyLen = Math.min(tiles4bpp.length, this.rom.length - tilesOff);
        tiles4bpp.set(this.rom.subarray(tilesOff, tilesOff + copyLen), 0);
        usedTilesCount = isCustomAllocated ? studioUsedTiles : maxTiles;
      }
    }

    // 2. Decode 16x16 BGR555 Palettes
    const rawBgr555Palettes = new Uint16Array(256);
    const palettes: RgbColor[][] = [];
    for (let p = 0; p < 16; p++) {
      const row: RgbColor[] = [];
      for (let c = 0; c < 16; c++) {
        const u16Val =
          palsOff >= 0 && palsOff + (p * 16 + c) * 2 + 2 <= this.rom.length
            ? this.dv.getUint16(palsOff + (p * 16 + c) * 2, true)
            : 0;
        rawBgr555Palettes[p * 16 + c] = u16Val;
        row.push(bgr555ToRgb(u16Val));
      }
      palettes.push(row);
    }

    // 3. Decode Metatiles & Attributes
    let knownMetaCount = maxMetatiles;
    if (isCustomAllocated && studioUsedMetatiles > 0) {
      knownMetaCount = Math.min(maxMetatiles, studioUsedMetatiles);
    } else if (manifestHit && manifestHit.metatileCount > 0) {
      knownMetaCount = Math.min(maxMetatiles, manifestHit.metatileCount);
    } else if (metatilesOff >= 0 && attrsOff > metatilesOff) {
      const diff = attrsOff - metatilesOff;
      if (diff % 16 === 0 && diff / 16 <= maxMetatiles) {
        knownMetaCount = diff / 16;
      }
    }

    const metatiles = new Uint16Array(maxMetatiles * 8);
    const metatileAttributes = new Uint32Array(maxMetatiles);

    if (metatilesOff >= 0) {
      for (let m = 0; m < knownMetaCount; m++) {
        const base = metatilesOff + m * 16;
        if (base + 16 > this.rom.length) break;
        for (let w = 0; w < 8; w++) {
          metatiles[m * 8 + w] = this.dv.getUint16(base + w * 2, true);
        }
      }
    }

    if (attrsOff >= 0) {
      for (let m = 0; m < knownMetaCount; m++) {
        if (isFrlg) {
          if (attrsOff + m * 4 + 4 <= this.rom.length) {
            metatileAttributes[m] = this.dv.getUint32(attrsOff + m * 4, true);
          }
        } else {
          if (attrsOff + m * 2 + 2 <= this.rom.length) {
            metatileAttributes[m] = this.dv.getUint16(attrsOff + m * 2, true);
          }
        }
      }
    }

    // Also ensure usedTilesCount covers any tile referenced by existing metatiles
    const tileIdBias = isSecondary ? numTilesPrimary : 0;
    for (let m = 0; m < knownMetaCount; m++) {
      for (let w = 0; w < 8; w++) {
        const tid = metatiles[m * 8 + w] & 0x03ff;
        if (isSecondary && tid >= tileIdBias) {
          const localTid = tid - tileIdBias;
          if (localTid + 1 > usedTilesCount && localTid < maxTiles) {
            usedTilesCount = localTid + 1;
          }
        }
      }
    }

    const name =
      overrideName ||
      manifestHit?.name ||
      (isCustomAllocated ? `CustomTileset_0x${structOffset.toString(16)}` : `Tileset_0x${structOffset.toString(16)}`);

    return {
      name,
      structOffset,
      isSecondary,
      isFrlg,
      isCustomAllocated,
      tiles4bpp,
      usedTilesCount,
      maxTiles,
      palettes,
      rawBgr555Palettes,
      metatiles,
      metatileAttributes,
      usedMetatilesCount: knownMetaCount,
      maxMetatiles,
      callbackPtr,
      flagsByte0,
      lightPalettes,
      customLightColor,
    };
  }

  public readMap(group: number, num: number): EditableMapState {
    const grpPtr = this.dv.getUint32(this.gMapGroupsOffset + group * 4, true);
    const grpOff = ptrToOffset(grpPtr, this.rom.length);
    if (grpOff < 0) throw new Error(`Map group ${group} is NULL`);

    const headerPtr = this.dv.getUint32(grpOff + num * 4, true);
    const headerOff = ptrToOffset(headerPtr, this.rom.length);
    if (headerOff < 0) throw new Error(`Map (${group}, ${num}) header is NULL`);

    const manifestGroup = this.manifest.groups.find((g) => g.index === group);
    const manifestMap = manifestGroup?.maps.find((m) => m.num === num);

    const layoutOff = ptrToOffset(this.dv.getUint32(headerOff, true), this.rom.length);
    const eventsOff = ptrToOffset(this.dv.getUint32(headerOff + 4, true), this.rom.length);
    const mapScriptsPtr = this.dv.getUint32(headerOff + 8, true);
    const connsOff = ptrToOffset(this.dv.getUint32(headerOff + 12, true), this.rom.length);

    const music = this.dv.getUint16(headerOff + 16, true);
    const regionMapSectionId = this.dv.getUint8(headerOff + 20);
    const weather = this.dv.getUint8(headerOff + 21);
    const mapType = this.dv.getUint8(headerOff + 22);
    const floorNumber = this.dv.getInt8(headerOff + 23);
    const nightMusic = this.dv.getUint16(headerOff + 24, true);
    const flagsByte = this.dv.getUint8(headerOff + 26);
    const battleType = this.dv.getUint8(headerOff + 27);

    // MapLayout (28 bytes)
    const width = this.dv.getInt32(layoutOff, true);
    const height = this.dv.getInt32(layoutOff + 4, true);
    const borderOff = ptrToOffset(this.dv.getUint32(layoutOff + 8, true), this.rom.length);
    const blockdataOff = ptrToOffset(this.dv.getUint32(layoutOff + 12, true), this.rom.length);
    const primTilesetOff = ptrToOffset(this.dv.getUint32(layoutOff + 16, true), this.rom.length);
    const secTilesetOff = ptrToOffset(this.dv.getUint32(layoutOff + 20, true), this.rom.length);
    const isFrlg = this.dv.getUint8(layoutOff + 24) !== 0;
    const borderWidth = this.dv.getUint8(layoutOff + 25) || 2;
    const borderHeight = this.dv.getUint8(layoutOff + 26) || 2;

    const blockCount = width * height;
    const blockdata = new Uint16Array(blockCount);
    if (blockdataOff >= 0) {
      for (let i = 0; i < blockCount; i++) {
        blockdata[i] = this.dv.getUint16(blockdataOff + i * 2, true);
      }
    }

    const borderCount = borderWidth * borderHeight;
    const border = new Uint16Array(borderCount);
    if (borderOff >= 0) {
      for (let i = 0; i < borderCount; i++) {
        border[i] = this.dv.getUint16(borderOff + i * 2, true);
      }
    }

    let primaryTileset = this.primaryTilesetCache.get(primTilesetOff);
    if (!primaryTileset) {
      primaryTileset = this.decodeTilesetAtOffset(primTilesetOff, isFrlg);
      this.primaryTilesetCache.set(primTilesetOff, primaryTileset);
    }
    const secondaryTileset = this.decodeTilesetAtOffset(secTilesetOff, isFrlg);

    // Events
    const objectEvents: ObjectEventData[] = [];
    const warps: WarpEventData[] = [];
    const coordEvents: CoordEventData[] = [];
    const bgEvents: BgEventData[] = [];

    if (eventsOff >= 0 && eventsOff + 20 <= this.rom.length) {
      const objCount = this.dv.getUint8(eventsOff);
      const warpCount = this.dv.getUint8(eventsOff + 1);
      const coordCount = this.dv.getUint8(eventsOff + 2);
      const bgCount = this.dv.getUint8(eventsOff + 3);

      const objOff = ptrToOffset(this.dv.getUint32(eventsOff + 4, true), this.rom.length);
      const warpOff = ptrToOffset(this.dv.getUint32(eventsOff + 8, true), this.rom.length);
      const coordOff = ptrToOffset(this.dv.getUint32(eventsOff + 12, true), this.rom.length);
      const bgOff = ptrToOffset(this.dv.getUint32(eventsOff + 16, true), this.rom.length);

      if (objOff >= 0) {
        for (let i = 0; i < objCount; i++) {
          const o = objOff + i * 24;
          const rangeByte = this.dv.getUint8(o + 10);
          objectEvents.push({
            localId: this.dv.getUint8(o),
            graphicsId: this.dv.getUint16(o + 1, true),
            kind: this.dv.getUint8(o + 3),
            x: this.dv.getInt16(o + 4, true),
            y: this.dv.getInt16(o + 6, true),
            elevation: this.dv.getUint8(o + 8),
            movementType: this.dv.getUint8(o + 9),
            movementRangeX: rangeByte & 0x0f,
            movementRangeY: (rangeByte >>> 4) & 0x0f,
            trainerType: this.dv.getUint16(o + 12, true),
            trainerRangeOrBerryId: this.dv.getUint16(o + 14, true),
            scriptPtr: this.dv.getUint32(o + 16, true),
            flagId: this.dv.getUint16(o + 20, true),
            origIndex: i,
          });
        }
      }

      if (warpOff >= 0) {
        for (let i = 0; i < warpCount; i++) {
          const o = warpOff + i * 8;
          warps.push({
            x: this.dv.getInt16(o, true),
            y: this.dv.getInt16(o + 2, true),
            elevation: this.dv.getUint8(o + 4),
            destWarpId: this.dv.getUint8(o + 5),
            destMapNum: this.dv.getUint8(o + 6),
            destMapGroup: this.dv.getUint8(o + 7),
          });
        }
      }

      if (coordOff >= 0) {
        for (let i = 0; i < coordCount; i++) {
          const o = coordOff + i * 16;
          coordEvents.push({
            x: this.dv.getInt16(o, true),
            y: this.dv.getInt16(o + 2, true),
            elevation: this.dv.getUint8(o + 4),
            triggerVar: this.dv.getUint16(o + 6, true),
            triggerValue: this.dv.getUint16(o + 8, true),
            scriptPtr: this.dv.getUint32(o + 12, true),
            origIndex: i,
          });
        }
      }

      if (bgOff >= 0) {
        for (let i = 0; i < bgCount; i++) {
          const o = bgOff + i * 12;
          bgEvents.push({
            x: this.dv.getUint16(o, true),
            y: this.dv.getUint16(o + 2, true),
            elevation: this.dv.getUint8(o + 4),
            kind: this.dv.getUint8(o + 5),
            payloadU32: this.dv.getUint32(o + 8, true),
            origIndex: i,
          });
        }
      }
    }

    // Connections
    const connections: MapConnectionData[] = [];
    if (connsOff >= 0 && connsOff + 8 <= this.rom.length) {
      const count = this.dv.getInt32(connsOff, true);
      const arrOff = ptrToOffset(this.dv.getUint32(connsOff + 4, true), this.rom.length);
      if (count > 0 && count <= 16 && arrOff >= 0) {
        for (let i = 0; i < count; i++) {
          const o = arrOff + i * 12;
          connections.push({
            direction: this.dv.getUint8(o),
            offset: this.dv.getInt32(o + 4, true),
            mapGroup: this.dv.getUint8(o + 8),
            mapNum: this.dv.getUint8(o + 9),
          });
        }
      }
    }

    return {
      key: `${group}:${num}`,
      group,
      num,
      id: manifestMap?.id || `MAP_${group}_${num}`,
      name: manifestMap?.name || `Map_${group}_${num}`,
      label: manifestMap?.label || `Map_${group}_${num}`,
      headerOffset: headerOff,
      layoutOffset: layoutOff,
      width,
      height,
      borderWidth,
      borderHeight,
      isFrlg,
      music,
      weather,
      mapType,
      regionMapSectionId,
      floorNumber,
      nightMusic,
      flagsByte,
      battleType,
      mapScriptsPtr,
      blockdata,
      border,
      primaryTileset: cloneDecodedTileset(primaryTileset),
      secondaryTileset,
      secondaryTilesetDirty: false,
      objectEvents,
      warps,
      coordEvents,
      bgEvents,
      connections,
      scriptsInc: null,
      scriptsDirty: false,
      wildEncounters: this.readMapWildEncounters(group, num),
      wildEncountersDirty: false,
    };
  }

  /**
   * Reads wild Pokémon encounters for a map directly from `gWildMonHeaders` in the 32MB ROM.
   * ARM GCC ABI verified: sizeof(WildPokemonHeader) = 84, encounterTypes[4] at +4, each 20 bytes.
   */
  public readMapWildEncounters(group: number, num: number): MapWildEncounters | null {
    const base = this.gWildMonHeadersOffset;
    if (base < 0 || base + 84 > this.rom.length) return null;

    const readArea = (infoPtr: number, slotCount: number): WildEncounterAreaData | null => {
      const infoOff = ptrToOffset(infoPtr, this.rom.length);
      if (infoOff < 0 || infoOff + 8 > this.rom.length) return null;
      const encounterRate = this.dv.getUint8(infoOff);
      const arrOff = ptrToOffset(this.dv.getUint32(infoOff + 4, true), this.rom.length);
      if (arrOff < 0 || arrOff + slotCount * 4 > this.rom.length) return null;
      const mons: WildMonSlot[] = [];
      for (let s = 0; s < slotCount; s++) {
        const o = arrOff + s * 4;
        mons.push({
          minLevel: this.dv.getUint8(o),
          maxLevel: this.dv.getUint8(o + 1),
          speciesId: this.dv.getUint16(o + 2, true),
        });
      }
      return { encounterRate, mons };
    };

    for (let i = 0; i < 512; i++) {
      const off = base + i * 84;
      if (off + 84 > this.rom.length) break;
      const g = this.dv.getUint8(off);
      const n = this.dv.getUint8(off + 1);
      if (g === 0xff && n === 0xff) break;
      if (g === group && n === num) {
        // Prefer TIME_MORNING (index 0, RHH default fallback), fall back to Day (1) if null
        const pickPtr = (fieldOff: number) => {
          for (let tod = 0; tod < 4; tod++) {
            const p = this.dv.getUint32(off + 4 + tod * 20 + fieldOff, true);
            if (p >= ROM_BASE) return p;
          }
          return 0;
        };
        return {
          land: readArea(pickPtr(0), 12),
          water: readArea(pickPtr(4), 5),
          rockSmash: readArea(pickPtr(8), 5),
          fishing: readArea(pickPtr(12), 10),
        };
      }
    }
    return null;
  }

  /**
   * Writes updated wild encounters directly into `gWildMonHeaders` in the 32MB ROM.
   * If the map had no original wild encounter entry (e.g., LittlerootTown), safely relocates
   * & expands `gWildMonHeaders` into Studio free space and updates all code literal pool pointers!
   */
  public writeMapWildEncounters(group: number, num: number, enc: MapWildEncounters | null): void {
    if (this.gWildMonHeadersOffset < 0) return;

    // 1. Scan current table for existing entry or end sentinel
    let entryOff = -1;
    let count = 0;
    for (let i = 0; i < 512; i++) {
      const off = this.gWildMonHeadersOffset + i * 84;
      if (off + 84 > this.rom.length) break;
      const g = this.dv.getUint8(off);
      const n = this.dv.getUint8(off + 1);
      if (g === 0xff && n === 0xff) break;
      if (g === group && n === num) {
        entryOff = off;
      }
      count++;
    }

    // 2. If adding wild encounters to a map not yet in gWildMonHeaders, expand table if needed
    if (entryOff < 0) {
      if (!enc || (!enc.land && !enc.water && !enc.rockSmash && !enc.fishing)) return;
      const needRelocate =
        this.gWildMonHeadersOffset < this.allocHeaderOffset ||
        count + 2 > this.wildHeadersCapacity;

      if (needRelocate) {
        const newCap = Math.max(count + 48, 180);
        const newTableOff = this.allocBytes(newCap * 84);
        // Copy all existing entries + sentinel
        this.rom.set(
          this.rom.subarray(this.gWildMonHeadersOffset, this.gWildMonHeadersOffset + (count + 1) * 84),
          newTableOff
        );
        // Repoint all code literal-pool references from old gWildMonHeaders ptr to new ptr
        const oldPtr = offsetToPtr(this.gWildMonHeadersOffset);
        const newPtr = offsetToPtr(newTableOff);
        const manifestRefs = this.manifest.tables.wildMonHeaderRefs;
        if (manifestRefs && manifestRefs.length > 0) {
          for (const refOff of manifestRefs) {
            if (this.dv.getUint32(refOff, true) === oldPtr) {
              this.dv.setUint32(refOff, newPtr, true);
            }
          }
        } else {
          for (let i = 0; i < 0x00480000; i += 4) {
            if (this.dv.getUint32(i, true) === oldPtr) {
              this.dv.setUint32(i, newPtr, true);
            }
          }
        }
        this.gWildMonHeadersOffset = newTableOff;
        this.wildHeadersCapacity = newCap;
        this.dv.setUint32(this.allocHeaderOffset + 8, newTableOff, true);
        this.dv.setUint32(this.allocHeaderOffset + 12, newCap, true);
      }

      // Append new entry at `count` and push sentinel to `count + 1`
      entryOff = this.gWildMonHeadersOffset + count * 84;
      this.rom.fill(0x00, entryOff, entryOff + 84);
      this.dv.setUint8(entryOff, group & 0xff);
      this.dv.setUint8(entryOff + 1, num & 0xff);
      const nextSentinel = entryOff + 84;
      this.rom.fill(0x00, nextSentinel, nextSentinel + 84);
      this.dv.setUint8(nextSentinel, 0xff);
      this.dv.setUint8(nextSentinel + 1, 0xff);
    }

    const writeArea = (area: WildEncounterAreaData | null, expectedSlots: number): number => {
      if (!area || area.mons.length === 0) return 0;
      const arrOff = this.allocBytes(expectedSlots * 4);
      for (let s = 0; s < expectedSlots; s++) {
        const slot = area.mons[s] || area.mons[area.mons.length - 1];
        const o = arrOff + s * 4;
        this.dv.setUint8(o, Math.max(1, Math.min(100, slot.minLevel)));
        this.dv.setUint8(o + 1, Math.max(1, Math.min(100, slot.maxLevel)));
        this.dv.setUint16(o + 2, slot.speciesId & 0xffff, true);
      }
      const infoOff = this.allocBytes(8);
      this.dv.setUint8(infoOff, Math.max(0, Math.min(255, area.encounterRate)));
      this.dv.setUint32(infoOff + 4, offsetToPtr(arrOff), true);
      return offsetToPtr(infoOff);
    };

    const landPtr = enc ? writeArea(enc.land, 12) : 0;
    const waterPtr = enc ? writeArea(enc.water, 5) : 0;
    const rockPtr = enc ? writeArea(enc.rockSmash, 5) : 0;
    const fishPtr = enc ? writeArea(enc.fishing, 10) : 0;

    // Populate all 4 TIMES_OF_DAY slots so edits take effect whether OW_TIME_OF_DAY_ENCOUNTERS is on or off!
    for (let tod = 0; tod < 4; tod++) {
      const base = entryOff + 4 + tod * 20;
      this.dv.setUint32(base, landPtr, true);
      this.dv.setUint32(base + 4, waterPtr, true);
      this.dv.setUint32(base + 8, rockPtr, true);
      this.dv.setUint32(base + 12, fishPtr, true);
    }
  }

  /**
   * Commits an EditableMapState directly into the 32MB GBA ROM binary (`this.rom`),
   * repointing blockdata, border, custom secondary tilesets, events, and wild encounters into Studio Free Space
   * (and reusing Studio-allocated blocks in-place on subsequent saves of the same map!).
   */
  public writeMapToRom(map: EditableMapState): void {
    const headerOff = map.headerOffset;
    const layoutOff = map.layoutOffset;

    // 1. Write MapHeader scalar fields
    this.dv.setUint16(headerOff + 16, map.music & 0xffff, true);
    this.dv.setUint8(headerOff + 20, map.regionMapSectionId & 0xff);
    this.dv.setUint8(headerOff + 21, map.weather & 0xff);
    this.dv.setUint8(headerOff + 22, map.mapType & 0xff);
    this.dv.setInt8(headerOff + 23, map.floorNumber);
    this.dv.setUint16(headerOff + 24, map.nightMusic & 0xffff, true);
    this.dv.setUint8(headerOff + 26, map.flagsByte & 0xff);
    this.dv.setUint8(headerOff + 27, map.battleType & 0xff);

    // 2. Write Secondary Tileset if modified or custom-allocated (reuses custom slot in-place across Undo/Redo)
    let secTilesetStructOff = map.secondaryTileset.structOffset;
    if (map.secondaryTilesetDirty || map.secondaryTileset.isCustomAllocated) {
      secTilesetStructOff = this.writeCustomSecondaryTileset(map.secondaryTileset);
      map.secondaryTileset.structOffset = secTilesetStructOff;
      map.secondaryTileset.isCustomAllocated = true;
      map.secondaryTilesetDirty = false;
    }

    // 3. Write Blockdata (`map.bin`)
    const oldWidth = this.dv.getInt32(layoutOff, true);
    const oldHeight = this.dv.getInt32(layoutOff + 4, true);
    const oldMapOff = ptrToOffset(this.dv.getUint32(layoutOff + 12, true), this.rom.length);
    const neededMapBytes = map.blockdata.length * 2;

    let targetMapOff: number;
    if (oldMapOff >= this.allocHeaderOffset && oldWidth * oldHeight * 2 >= neededMapBytes) {
      targetMapOff = oldMapOff;
    } else if (oldWidth * oldHeight === map.blockdata.length && oldMapOff >= 0) {
      targetMapOff = oldMapOff;
    } else {
      targetMapOff = this.allocBytes(neededMapBytes);
    }
    for (let i = 0; i < map.blockdata.length; i++) {
      this.dv.setUint16(targetMapOff + i * 2, map.blockdata[i], true);
    }

    // 4. Write Border (`border.bin`)
    const oldBw = this.dv.getUint8(layoutOff + 25) || 2;
    const oldBh = this.dv.getUint8(layoutOff + 26) || 2;
    const oldBorderOff = ptrToOffset(this.dv.getUint32(layoutOff + 8, true), this.rom.length);
    let targetBorderOff: number;
    if (oldBw * oldBh === map.border.length && oldBorderOff >= 0) {
      targetBorderOff = oldBorderOff;
    } else {
      targetBorderOff = this.allocBytes(map.border.length * 2);
    }
    for (let i = 0; i < map.border.length; i++) {
      this.dv.setUint16(targetBorderOff + i * 2, map.border[i], true);
    }

    // Update MapLayout struct (28 bytes)
    this.dv.setInt32(layoutOff, map.width, true);
    this.dv.setInt32(layoutOff + 4, map.height, true);
    this.dv.setUint32(layoutOff + 8, offsetToPtr(targetBorderOff), true);
    this.dv.setUint32(layoutOff + 12, offsetToPtr(targetMapOff), true);
    this.dv.setUint32(layoutOff + 16, offsetToPtr(map.primaryTileset.structOffset), true);
    this.dv.setUint32(layoutOff + 20, offsetToPtr(secTilesetStructOff), true);
    this.dv.setUint8(layoutOff + 25, map.borderWidth & 0xff);
    this.dv.setUint8(layoutOff + 26, map.borderHeight & 0xff);

    // 5. Write MapEvents (`ObjectEvents`, `Warps`, `CoordEvents`, `BgEvents`)
    const eventsStructOff = this.allocBytes(20);
    const objArrOff =
      map.objectEvents.length > 0 ? this.allocBytes(map.objectEvents.length * 24) : 0;
    const warpArrOff = map.warps.length > 0 ? this.allocBytes(map.warps.length * 8) : 0;
    const coordArrOff =
      map.coordEvents.length > 0 ? this.allocBytes(map.coordEvents.length * 16) : 0;
    const bgArrOff = map.bgEvents.length > 0 ? this.allocBytes(map.bgEvents.length * 12) : 0;

    for (let i = 0; i < map.objectEvents.length; i++) {
      const ev = map.objectEvents[i];
      const o = objArrOff + i * 24;
      this.dv.setUint8(o, ev.localId || i + 1);
      this.dv.setUint16(o + 1, ev.graphicsId & 0xffff, true);
      this.dv.setUint8(o + 3, ev.kind & 0xff);
      this.dv.setInt16(o + 4, ev.x, true);
      this.dv.setInt16(o + 6, ev.y, true);
      this.dv.setUint8(o + 8, ev.elevation & 0xff);
      this.dv.setUint8(o + 9, ev.movementType & 0xff);
      this.dv.setUint8(o + 10, (ev.movementRangeX & 0x0f) | ((ev.movementRangeY & 0x0f) << 4));
      this.dv.setUint8(o + 11, 0);
      this.dv.setUint16(o + 12, ev.trainerType & 0xffff, true);
      this.dv.setUint16(o + 14, ev.trainerRangeOrBerryId & 0xffff, true);
      this.dv.setUint32(o + 16, ev.scriptPtr >>> 0, true);
      this.dv.setUint16(o + 20, ev.flagId & 0xffff, true);
      this.dv.setUint16(o + 22, 0, true);
    }

    for (let i = 0; i < map.warps.length; i++) {
      const w = map.warps[i];
      const o = warpArrOff + i * 8;
      this.dv.setInt16(o, w.x, true);
      this.dv.setInt16(o + 2, w.y, true);
      this.dv.setUint8(o + 4, w.elevation & 0xff);
      this.dv.setUint8(o + 5, w.destWarpId & 0xff);
      this.dv.setUint8(o + 6, w.destMapNum & 0xff);
      this.dv.setUint8(o + 7, w.destMapGroup & 0xff);
    }

    for (let i = 0; i < map.coordEvents.length; i++) {
      const c = map.coordEvents[i];
      const o = coordArrOff + i * 16;
      this.dv.setInt16(o, c.x, true);
      this.dv.setInt16(o + 2, c.y, true);
      this.dv.setUint8(o + 4, c.elevation & 0xff);
      this.dv.setUint16(o + 6, c.triggerVar & 0xffff, true);
      this.dv.setUint16(o + 8, c.triggerValue & 0xffff, true);
      this.dv.setUint32(o + 12, c.scriptPtr >>> 0, true);
    }

    for (let i = 0; i < map.bgEvents.length; i++) {
      const b = map.bgEvents[i];
      const o = bgArrOff + i * 12;
      this.dv.setUint16(o, b.x & 0xffff, true);
      this.dv.setUint16(o + 2, b.y & 0xffff, true);
      this.dv.setUint8(o + 4, b.elevation & 0xff);
      this.dv.setUint8(o + 5, b.kind & 0xff);
      this.dv.setUint32(o + 8, b.payloadU32 >>> 0, true);
    }

    this.dv.setUint8(eventsStructOff, Math.min(255, map.objectEvents.length));
    this.dv.setUint8(eventsStructOff + 1, Math.min(255, map.warps.length));
    this.dv.setUint8(eventsStructOff + 2, Math.min(255, map.coordEvents.length));
    this.dv.setUint8(eventsStructOff + 3, Math.min(255, map.bgEvents.length));
    this.dv.setUint32(eventsStructOff + 4, objArrOff ? offsetToPtr(objArrOff) : 0, true);
    this.dv.setUint32(eventsStructOff + 8, warpArrOff ? offsetToPtr(warpArrOff) : 0, true);
    this.dv.setUint32(eventsStructOff + 12, coordArrOff ? offsetToPtr(coordArrOff) : 0, true);
    this.dv.setUint32(eventsStructOff + 16, bgArrOff ? offsetToPtr(bgArrOff) : 0, true);
    this.dv.setUint32(headerOff + 4, offsetToPtr(eventsStructOff), true);

    // 6. Write MapConnections
    if (map.connections.length === 0) {
      this.dv.setUint32(headerOff + 12, 0, true);
    } else {
      const connsStructOff = this.allocBytes(8);
      const connsArrOff = this.allocBytes(map.connections.length * 12);
      for (let i = 0; i < map.connections.length; i++) {
        const cn = map.connections[i];
        const o = connsArrOff + i * 12;
        this.dv.setUint8(o, cn.direction & 0xff);
        this.dv.setInt32(o + 4, cn.offset, true);
        this.dv.setUint8(o + 8, cn.mapGroup & 0xff);
        this.dv.setUint8(o + 9, cn.mapNum & 0xff);
      }
      this.dv.setInt32(connsStructOff, map.connections.length, true);
      this.dv.setUint32(connsStructOff + 4, offsetToPtr(connsArrOff), true);
      this.dv.setUint32(headerOff + 12, offsetToPtr(connsStructOff), true);
    }

    // 7. Write Wild Encounters if modified (keep wildEncountersDirty=true for Decomp Sync export!)
    if (map.wildEncountersDirty) {
      this.writeMapWildEncounters(map.group, map.num, map.wildEncounters);
    }

    this.fixGbaHeaderChecksum();
  }

  private writeCustomSecondaryTileset(ts: DecodedTileset): number {
    let structOff = ts.structOffset;
    let tilesOff: number;
    let palsOff: number;
    let metasOff: number;
    let attrsOff: number;

    const attrByteLen = ts.isFrlg ? ts.maxMetatiles * 4 : ts.maxMetatiles * 2;

    if (
      ts.isCustomAllocated &&
      structOff >= this.manifest.freeSpaceStart + 8 &&
      this.dv.getUint32(structOff - 8, true) === CUSTOM_TILESET_MAGIC
    ) {
      // Reuse already-allocated buffers in-place! Zero memory leak!
      tilesOff = ptrToOffset(this.dv.getUint32(structOff + 4, true), this.rom.length);
      palsOff = ptrToOffset(this.dv.getUint32(structOff + 8, true), this.rom.length);
      metasOff = ptrToOffset(this.dv.getUint32(structOff + 12, true), this.rom.length);
      attrsOff = ptrToOffset(this.dv.getUint32(structOff + 16, true), this.rom.length);
    } else {
      // Allocate 8-byte 'RHST' metadata prefix + 24-byte struct Tileset + full capacity arrays
      const headerAndStruct = this.allocBytes(8 + 24);
      structOff = headerAndStruct + 8;
      tilesOff = this.allocBytes(ts.maxTiles * 32);
      palsOff = this.allocBytes(512);
      metasOff = this.allocBytes(ts.maxMetatiles * 16);
      attrsOff = this.allocBytes(attrByteLen);
    }

    // Write 8-byte 'RHST' metadata before structOff
    this.dv.setUint32(structOff - 8, CUSTOM_TILESET_MAGIC, true);
    this.dv.setUint16(structOff - 4, ts.usedTilesCount & 0xffff, true);
    this.dv.setUint16(structOff - 2, ts.usedMetatilesCount & 0xffff, true);

    // Sync rawBgr555Palettes from RGB palettes
    for (let p = 0; p < 16; p++) {
      for (let c = 0; c < 16; c++) {
        const rgb = ts.palettes[p]?.[c] || [0, 0, 0];
        const bgr = rgbToBgr555(rgb[0], rgb[1], rgb[2]);
        ts.rawBgr555Palettes[p * 16 + c] = bgr;
        this.dv.setUint16(palsOff + (p * 16 + c) * 2, bgr, true);
      }
    }

    // Write uncompressed 4bpp tiles (`isCompressed = 0`, preserving swapPalettes bits 1..7)
    this.rom.set(ts.tiles4bpp.subarray(0, ts.maxTiles * 32), tilesOff);

    // Write metatiles & attributes
    for (let m = 0; m < ts.maxMetatiles; m++) {
      for (let w = 0; w < 8; w++) {
        this.dv.setUint16(metasOff + (m * 8 + w) * 2, ts.metatiles[m * 8 + w] || 0, true);
      }
      if (ts.isFrlg) {
        this.dv.setUint32(attrsOff + m * 4, ts.metatileAttributes[m] || 0, true);
      } else {
        this.dv.setUint16(attrsOff + m * 2, (ts.metatileAttributes[m] || 0) & 0xffff, true);
      }
    }

    // Write struct Tileset (24 bytes) with bit 0 (isCompressed) = 0
    this.dv.setUint8(structOff, ts.flagsByte0 & ~0x01);
    this.dv.setUint8(structOff + 1, 1); // isSecondary = TRUE
    this.dv.setUint8(structOff + 2, ts.lightPalettes & 0xff);
    this.dv.setUint8(structOff + 3, ts.customLightColor & 0xff);
    this.dv.setUint32(structOff + 4, offsetToPtr(tilesOff), true);
    this.dv.setUint32(structOff + 8, offsetToPtr(palsOff), true);
    this.dv.setUint32(structOff + 12, offsetToPtr(metasOff), true);
    this.dv.setUint32(structOff + 16, offsetToPtr(attrsOff), true);
    this.dv.setUint32(structOff + 20, ts.callbackPtr >>> 0, true);

    return structOff;
  }

  public fixGbaHeaderChecksum(): void {
    let chk = 0;
    for (let i = 0xa0; i <= 0xbc; i++) {
      chk = (chk - this.rom[i]) & 0xff;
    }
    this.rom[0xbd] = (chk - 0x19) & 0xff;
  }
}
