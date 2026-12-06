import { decodeGbaString } from './itemPresets';
import { compressGbaLz77, decompressRhhData, getDecompressedSize } from './smolAndLz77';
import {
  decodeSosConfigFromBytes,
  encodeSosConfigToBytes,
  STUDIO_SOS_CONFIG_SIZE,
  type StudioSosConfig,
} from './sosChainConfig';
import {
  decodeFrames4bppToStrip,
  decodeLinear4bppToIndexed,
  encodeIndexedToLinear4bpp,
  encodeStripToFrames4bpp,
  extractStripFrame,
  renderIndexedToRgba,
} from './spriteCodec';
import type {
  BgEventData,
  CoordEventData,
  DecodedTileset,
  DecompMapScriptsEntry,
  EditableItemData,
  EditableMapState,
  ItemCatalogEntry,
  MapConnectionData,
  MapHistorySnapshot,
  MapWildEncounters,
  NpcSpriteBitmap,
  NpcSpriteSheetData,
  ObjectEventData,
  PokemonSpriteSetData,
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

/**
 * Checks whether a ROM buffer has already been written/initialized by RHH Studio
 * (indicated by the 'RHHS' allocator magic 0x53484852 at `freeSpaceStart`).
 */
export function hasStudioAllocHeader(rom: Uint8Array, freeSpaceStart: number): boolean {
  if (!rom || freeSpaceStart < 0 || freeSpaceStart + 4 > rom.byteLength) {
    return false;
  }
  const dv = new DataView(rom.buffer, rom.byteOffset, rom.byteLength);
  return dv.getUint32(freeSpaceStart, true) === STUDIO_ALLOC_MAGIC;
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
      const meta = mIdx >= 0 ? decomp.coordEventsMeta[mIdx] : undefined;
      return meta
        ? {
            ...ce,
            origIndex: mIdx,
            varSymbol: ce.varSymbol ?? meta.varSymbol,
            scriptSymbol: ce.scriptSymbol ?? meta.scriptSymbol,
          }
        : ce;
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
  public autoRelocatedTables = false;
  public gMapGroupsOffset: number;
  public gWildMonHeadersOffset: number;
  private wildHeadersCapacity: number;
  private allocHeaderOffset: number;
  private nextFreeOffset: number;
  private primaryTilesetCache = new Map<number, DecodedTileset>();
  private npcSpriteCache = new Map<string, NpcSpriteBitmap | null>();
  private objPaletteMap = new Map<number, RgbColor[]>();
  private objPaletteOffsetMap = new Map<number, number>();
  public editedNpcSprites = new Map<number, NpcSpriteSheetData>();
  public editedPokemonSprites = new Map<number, PokemonSpriteSetData>();
  public editedItems = new Map<number, EditableItemData>();
  private monIconPalettesCache: RgbColor[][] | null = null;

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
    // Shallow-clone tables and constants so dynamic relocation never mutates the shared built-in manifest
    this.manifest = {
      ...manifest,
      tables: { ...manifest.tables },
      constants: { ...manifest.constants },
    };

    // Locate gMapGroups (exact manifest offset first, heuristic scan fallback for recompiled RHH ROMs)
    this.gMapGroupsOffset = this.resolveMapGroupsOffset();
    if (this.gMapGroupsOffset !== manifest.tables.gMapGroupsOffset) {
      this.autoRelocatedTables = true;
      this.manifest.tables.gMapGroupsOffset = this.gMapGroupsOffset;
    }

    // Auto-relocate NPC sprite pointers, object palettes, gSpeciesInfo, and mon icon palettes if ROM shifted!
    this.resolveShiftedAuxiliaryTables();

    // Initialize free-space allocator at manifest.freeSpaceStart (default 0x01A00000)
    const allocHeaderOff = this.manifest.freeSpaceStart;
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

    // Resolve gWildMonHeaders table offset (check Studio-relocated slot first, then manifest/heuristic scan)
    const relocatedWildOff = this.dv.getUint32(this.allocHeaderOffset + 8, true);
    const relocatedWildCap = this.dv.getUint32(this.allocHeaderOffset + 12, true);
    if (relocatedWildOff >= this.allocHeaderOffset + 64 && relocatedWildOff < FULL_32MB && relocatedWildCap > 0) {
      this.gWildMonHeadersOffset = relocatedWildOff;
      this.wildHeadersCapacity = relocatedWildCap;
    } else {
      const resolvedWild = this.resolveWildMonHeadersOffset();
      this.gWildMonHeadersOffset = resolvedWild;
      if (resolvedWild >= 0 && resolvedWild !== (manifest.tables.gWildMonHeadersOffset ?? -1)) {
        this.autoRelocatedTables = true;
        this.manifest.tables.gWildMonHeadersOffset = resolvedWild;
        this.manifest.tables.wildMonHeaderRefs = undefined;
      }
      this.wildHeadersCapacity = this.manifest.tables.wildMonHeaderCount ?? 0;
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

  private scanTableAround(
    hintOff: number,
    minOff: number,
    maxOff: number,
    step: number,
    validator: (off: number) => boolean
  ): number {
    if (hintOff >= minOff && hintOff <= maxOff && validator(hintOff)) {
      return hintOff;
    }
    const winMin = Math.max(minOff, (hintOff - 0x400000) & ~(step - 1));
    const winMax = Math.min(maxOff, (hintOff + 0x400000) & ~(step - 1));
    for (let off = winMin; off <= winMax; off += step) {
      if (validator(off)) return off;
    }
    for (let off = minOff; off <= maxOff; off += step) {
      if (off >= winMin && off <= winMax) {
        off = winMax;
        continue;
      }
      if (validator(off)) return off;
    }
    return -1;
  }

  private validateObjGfxPointersTable(off: number): boolean {
    if (off < 0 || off + 60 * 4 > this.rom.length) return false;
    const p0 = ptrToOffset(this.dv.getUint32(off, true), this.rom.length);
    const p1 = ptrToOffset(this.dv.getUint32(off + 4, true), this.rom.length);
    const p7 = ptrToOffset(this.dv.getUint32(off + 7 * 4, true), this.rom.length);
    const p58 = ptrToOffset(this.dv.getUint32(off + 58 * 4, true), this.rom.length);
    if (p0 < 0 || p1 < 0 || p7 < 0 || p58 < 0) return false;
    if (p0 + 36 > this.rom.length || p1 + 36 > this.rom.length || p7 + 36 > this.rom.length || p58 + 36 > this.rom.length) {
      return false;
    }
    return (
      this.dv.getUint16(p0 + 2, true) === 0x1100 &&
      this.dv.getInt16(p0 + 8, true) === 16 &&
      this.dv.getInt16(p0 + 10, true) === 32 &&
      this.dv.getUint16(p1 + 2, true) === 0x1100 &&
      this.dv.getInt16(p1 + 8, true) === 32 &&
      this.dv.getInt16(p1 + 10, true) === 32 &&
      this.dv.getUint16(p7 + 2, true) === 0x1105 &&
      this.dv.getUint16(p7 + 6, true) === 256 &&
      this.dv.getInt16(p7 + 8, true) === 16 &&
      this.dv.getInt16(p7 + 10, true) === 32 &&
      this.dv.getUint16(p58 + 2, true) === 0x1103 &&
      this.dv.getUint16(p58 + 6, true) === 256 &&
      this.dv.getInt16(p58 + 8, true) === 16 &&
      this.dv.getInt16(p58 + 10, true) === 32
    );
  }

  private validateObjPalettesTable(off: number): boolean {
    if (off < 0 || off + 8 * 8 > this.rom.length) return false;
    for (let i = 0; i < 8; i++) {
      const p = ptrToOffset(this.dv.getUint32(off + i * 8, true), this.rom.length);
      if (p < 0 || p + 32 > this.rom.length) return false;
      if (this.dv.getUint16(off + i * 8 + 4, true) !== 0x1103 + i) return false;
    }
    return true;
  }

  private validateSpeciesInfoTable(off: number): boolean {
    const stride = this.manifest.tables.speciesInfoSize ?? 264;
    if (off < 0 || off + 26 * stride > this.rom.length) return false;
    const o1 = off + stride; // Bulbasaur
    const o2 = off + 2 * stride; // Ivysaur
    const o3 = off + 3 * stride; // Venusaur
    const o25 = off + 25 * stride; // Pikachu
    return (
      this.rom[o1] === 45 &&
      this.rom[o1 + 1] === 49 &&
      this.rom[o1 + 2] === 49 &&
      this.rom[o1 + 3] === 45 &&
      this.rom[o1 + 4] === 65 &&
      this.rom[o1 + 5] === 65 &&
      this.rom[o2] === 60 &&
      this.rom[o2 + 1] === 62 &&
      this.rom[o2 + 2] === 63 &&
      this.rom[o3] === 80 &&
      this.rom[o3 + 1] === 82 &&
      this.rom[o3 + 2] === 83 &&
      this.rom[o25] === 35 &&
      this.rom[o25 + 1] === 55 &&
      this.rom[o25 + 3] === 90
    );
  }

  private validateMonIconPalettesAt(off: number): boolean {
    if (off < 0 || off + 192 > this.rom.length) return false;
    // Exact RGB555 signature of gMonIconPalettes[0] (first 8 colors)
    const sig = [108, 66, 16, 58, 247, 94, 255, 127, 151, 34, 222, 23, 154, 33, 94, 22];
    for (let i = 0; i < sig.length; i++) {
      if (this.rom[off + i] !== sig[i]) return false;
    }
    return true;
  }

  private resolveShiftedAuxiliaryTables(): void {
    const romScanMax = Math.min(this.rom.length - 4096, 0x01c00000);

    // 1. gObjectEventGraphicsInfoPointers (+ auto-detect 16 Studio custom slots!)
    const origGfxOff = this.manifest.tables.objGfxPointersOffset;
    const foundGfxOff = this.scanTableAround(origGfxOff, 0x00200000, romScanMax, 4, (o) =>
      this.validateObjGfxPointersTable(o)
    );
    if (foundGfxOff >= 0) {
      if (foundGfxOff !== origGfxOff) {
        this.manifest.tables.objGfxPointersOffset = foundGfxOff;
        this.autoRelocatedTables = true;
      }
      // Check if native STUDIO_CUSTOM_1..16 slots (palette tags 0x1170..0x117F) are present at IDs 388..403
      if (foundGfxOff + 404 * 4 <= this.rom.length) {
        const p388 = ptrToOffset(this.dv.getUint32(foundGfxOff + 388 * 4, true), this.rom.length);
        const p403 = ptrToOffset(this.dv.getUint32(foundGfxOff + 403 * 4, true), this.rom.length);
        if (
          p388 >= 0 &&
          p403 >= 0 &&
          p388 + 36 <= this.rom.length &&
          p403 + 36 <= this.rom.length &&
          this.dv.getUint16(p388 + 2, true) === 0x1170 &&
          this.dv.getUint16(p403 + 2, true) === 0x117f
        ) {
          this.manifest.tables.objGfxCount = Math.max(this.manifest.tables.objGfxCount, 404);
          this.manifest.tables.studioCustomGfxStartId = 388;
          this.manifest.tables.studioCustomGfxCount = 16;
          const hasCustomNames = this.manifest.constants.objectGfx.some(
            (g) => g.id === 388 && g.name === 'OBJ_EVENT_GFX_STUDIO_CUSTOM_1'
          );
          if (!hasCustomNames) {
            const baseGfx = this.manifest.constants.objectGfx.filter((g) => g.id < 388);
            const customEntries = Array.from({ length: 16 }, (_, i) => ({
              id: 388 + i,
              name: `OBJ_EVENT_GFX_STUDIO_CUSTOM_${i + 1}`,
            }));
            const varHex = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'A', 'B', 'C', 'D', 'E', 'F'];
            const varEntries = varHex.map((hex, i) => ({
              id: 405 + i,
              name: `OBJ_EVENT_GFX_VAR_${hex}`,
            }));
            this.manifest.constants.objectGfx = [...baseGfx, ...customEntries, ...varEntries];
          }
        }
      }
    }

    // 2. sObjectEventSpritePalettes (+ dynamic count including 0x1170..0x117F custom palettes!)
    const origPalOff = this.manifest.tables.objPalettesOffset;
    const foundPalOff = this.scanTableAround(origPalOff, 0x00200000, romScanMax, 4, (o) =>
      this.validateObjPalettesTable(o)
    );
    if (foundPalOff >= 0) {
      if (foundPalOff !== origPalOff) {
        this.manifest.tables.objPalettesOffset = foundPalOff;
        this.autoRelocatedTables = true;
      }
      let palCount = 0;
      while (palCount < 160 && foundPalOff + (palCount + 1) * 8 <= this.rom.length) {
        const tag = this.dv.getUint16(foundPalOff + palCount * 8 + 4, true);
        if (tag === 0xffff) break;
        const p = ptrToOffset(this.dv.getUint32(foundPalOff + palCount * 8, true), this.rom.length);
        if (p < 0) break;
        palCount++;
      }
      if (palCount >= 8) {
        this.manifest.tables.objPalettesCount = palCount;
      }
    }

    // 3. gSpeciesInfo (Pokémon front/back/icon/shiny/overworld table)
    const origSpOff = this.manifest.tables.gSpeciesInfoOffset ?? 0x006d0000;
    const foundSpOff = this.scanTableAround(origSpOff, 0x00300000, romScanMax, 4, (o) =>
      this.validateSpeciesInfoTable(o)
    );
    if (foundSpOff >= 0 && foundSpOff !== this.manifest.tables.gSpeciesInfoOffset) {
      this.manifest.tables.gSpeciesInfoOffset = foundSpOff;
      this.autoRelocatedTables = true;
    }

    // 4. gMonIconPalettes (6 official party icon palettes)
    const origIconPalOff = this.manifest.tables.gMonIconPalettesOffset ?? 0x005a0000;
    const foundIconPalOff = this.scanTableAround(origIconPalOff, 0x00300000, romScanMax, 2, (o) =>
      this.validateMonIconPalettesAt(o)
    );
    if (foundIconPalOff >= 0 && foundIconPalOff !== this.manifest.tables.gMonIconPalettesOffset) {
      this.manifest.tables.gMonIconPalettesOffset = foundIconPalOff;
      this.autoRelocatedTables = true;
    }

    // 5. gItemsInfo (48-byte ItemInfo structs + native ITEM_STUDIO_CUSTOM_1..16 detection)
    const hadItemsHint =
      typeof this.manifest.tables.gItemsInfoOffset === 'number' &&
      this.manifest.tables.gItemsInfoOffset > 0;
    const origItemsOff = hadItemsHint ? this.manifest.tables.gItemsInfoOffset! : 0x00691fc0;
    const foundItemsOff = this.scanTableAround(origItemsOff, 0x00300000, romScanMax, 4, (o) =>
      this.validateItemsInfoTable(o)
    );
    if (foundItemsOff >= 0) {
      if (hadItemsHint && foundItemsOff !== origItemsOff) {
        this.autoRelocatedTables = true;
      }
      this.manifest.tables.gItemsInfoOffset = foundItemsOff;
      this.manifest.tables.itemInfoSize = 48;
      // Auto-detect native ITEM_STUDIO_CUSTOM_1..16 at IDs 874..889
      const stride = 48;
      const o874 = foundItemsOff + 874 * stride;
      const o889 = foundItemsOff + 889 * stride;
      if (
        o889 + stride <= this.rom.length &&
        ptrToOffset(this.dv.getUint32(o874 + 0x14, true), this.rom.length) >= 0 &&
        ptrToOffset(this.dv.getUint32(o874 + 0x24, true), this.rom.length) >= 0 &&
        ptrToOffset(this.dv.getUint32(o874 + 0x28, true), this.rom.length) >= 0 &&
        ptrToOffset(this.dv.getUint32(o889 + 0x14, true), this.rom.length) >= 0 &&
        ptrToOffset(this.dv.getUint32(o889 + 0x24, true), this.rom.length) >= 0 &&
        ptrToOffset(this.dv.getUint32(o889 + 0x28, true), this.rom.length) >= 0 &&
        (this.rom[o874 + 0x1e] >> 3) <= 4 &&
        (this.rom[o889 + 0x1e] >> 3) <= 4 &&
        ptrToOffset(this.dv.getUint32(o874 + 0x08, true), this.rom.length) >= 0 &&
        this.dv.getUint32(o874 + 0x08, true) === this.dv.getUint32(o889 + 0x08, true)
      ) {
        this.manifest.tables.itemsCount = Math.max(this.manifest.tables.itemsCount ?? 0, 890);
        this.manifest.tables.studioCustomItemStartId = 874;
        this.manifest.tables.studioCustomItemCount = 16;
      } else {
        this.manifest.tables.itemsCount = Math.max(this.manifest.tables.itemsCount ?? 0, 874);
      }
    }
  }

  private validateItemsInfoTable(off: number): boolean {
    const stride = 48;
    if (off < 0 || off + 500 * stride > this.rom.length) return false;
    // Entry 0 (ITEM_NONE): price=0, battleUsage=0
    if (this.dv.getUint32(off, true) !== 0 || this.rom[off + 0x21] !== 0) return false;
    // Entries 1..4 (POKE/GREAT/ULTRA/MASTER BALL): battleUsage=8 (EFFECT_ITEM_THROW_BALL) + valid name/desc/icon/pal ptrs
    for (let id = 1; id <= 4; id++) {
      const o = off + id * stride;
      if (this.rom[o + 0x21] !== 8) return false;
      if (
        ptrToOffset(this.dv.getUint32(o + 0x0c, true), this.rom.length) < 0 ||
        ptrToOffset(this.dv.getUint32(o + 0x14, true), this.rom.length) < 0 ||
        ptrToOffset(this.dv.getUint32(o + 0x24, true), this.rom.length) < 0 ||
        ptrToOffset(this.dv.getUint32(o + 0x28, true), this.rom.length) < 0
      ) {
        return false;
      }
    }
    // Entry 28 (ITEM_POTION): battleUsage=1 (EFFECT_ITEM_RESTORE_HP) + valid effect & icon ptrs
    const o28 = off + 28 * stride;
    if (
      this.rom[o28 + 0x21] !== 1 ||
      ptrToOffset(this.dv.getUint32(o28 + 0x10, true), this.rom.length) < 0 ||
      ptrToOffset(this.dv.getUint32(o28 + 0x24, true), this.rom.length) < 0
    ) {
      return false;
    }
    // Entry 102 (ITEM_RARE_CANDY): battleUsage=0, valid fieldUseFunc, effect, icon, pal ptrs
    const o102 = off + 102 * stride;
    if (
      this.rom[o102 + 0x21] !== 0 ||
      ptrToOffset(this.dv.getUint32(o102 + 0x08, true), this.rom.length) < 0 ||
      ptrToOffset(this.dv.getUint32(o102 + 0x10, true), this.rom.length) < 0 ||
      ptrToOffset(this.dv.getUint32(o102 + 0x24, true), this.rom.length) < 0 ||
      ptrToOffset(this.dv.getUint32(o102 + 0x28, true), this.rom.length) < 0
    ) {
      return false;
    }
    // Entry 472 (ITEM_LEFTOVERS): flingPower=10, valid icon/pal ptrs
    const o472 = off + 472 * stride;
    if (
      this.rom[o472 + 0x22] !== 10 ||
      ptrToOffset(this.dv.getUint32(o472 + 0x24, true), this.rom.length) < 0 ||
      ptrToOffset(this.dv.getUint32(o472 + 0x28, true), this.rom.length) < 0
    ) {
      return false;
    }
    return true;
  }

  private validateWildMonHeadersAt(off: number): boolean {
    if (off < 0 || off + 6 * 84 > this.rom.length) return false;
    const expected: [number, number][] = [
      [0, 16],
      [0, 17],
      [0, 18],
      [0, 19],
      [0, 20],
      [0, 25],
    ];
    for (let i = 0; i < expected.length; i++) {
      const o = off + i * 84;
      if (
        this.dv.getUint8(o) !== expected[i][0] ||
        this.dv.getUint8(o + 1) !== expected[i][1] ||
        this.dv.getUint16(o + 2, true) !== 0
      ) {
        return false;
      }
      // At least one of land/water/rock/fishing encounter pointers must be a valid ROM pointer
      let hasValidPtr = false;
      for (const rel of [4, 8, 12, 16]) {
        const raw = this.dv.getUint32(o + rel, true);
        if (raw === 0) continue;
        if (ptrToOffset(raw, this.rom.length) < 0) return false;
        hasValidPtr = true;
      }
      if (!hasValidPtr) return false;
    }
    return true;
  }

  private resolveWildMonHeadersOffset(): number {
    const hint = this.manifest.tables.gWildMonHeadersOffset ?? -1;
    if (hint >= 0 && this.validateWildMonHeadersAt(hint)) return hint;
    const romScanMax = Math.min(this.rom.length - 1024, 0x01c00000);
    const found = this.scanTableAround(hint >= 0 ? hint : 0x00550000, 0x00200000, romScanMax, 4, (o) =>
      this.validateWildMonHeadersAt(o)
    );
    return found >= 0 ? found : hint;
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
      this.objPaletteOffsetMap.set(tag, dataOff);
    }
  }

  public invalidateNpcSpriteCache(graphicsId?: number): void {
    if (graphicsId === undefined) {
      this.npcSpriteCache.clear();
      return;
    }
    for (const k of Array.from(this.npcSpriteCache.keys())) {
      if (k.startsWith(`${graphicsId}:`)) this.npcSpriteCache.delete(k);
    }
  }

  public getCustomNpcSlotId(slotNumber1To16: number): number {
    const idx = Math.max(1, Math.min(16, slotNumber1To16)) - 1;
    const nativeStart = this.manifest.tables.studioCustomGfxStartId ?? -1;
    return nativeStart >= 0 ? nativeStart + idx : 500 + idx;
  }

  public decodeNpcSprite(graphicsId: number, movementType = 0): NpcSpriteBitmap | null {
    const dirMode = this.movementTypeToFacing(movementType);
    const cacheKey = `${graphicsId}:${dirMode}`;
    if (this.npcSpriteCache.has(cacheKey)) {
      return this.npcSpriteCache.get(cacheKey)!;
    }

    // 1. Check live edited / custom uploaded NPC sprite sheets first!
    const edited = this.editedNpcSprites.get(graphicsId);
    if (edited) {
      const frameIdx =
        edited.frameCount <= 1
          ? 0
          : dirMode === 'up'
            ? Math.min(1, edited.frameCount - 1)
            : dirMode === 'left' || dirMode === 'right'
              ? Math.min(2, edited.frameCount - 1)
              : 0;
      const flipH = dirMode === 'right' && edited.frameCount >= 3;
      const framePix = extractStripFrame(
        edited.pixels,
        edited.width,
        edited.frameWidth,
        edited.frameHeight,
        frameIdx,
        flipH
      );
      const rgba = renderIndexedToRgba(framePix, edited.frameWidth, edited.frameHeight, edited.palette);
      const bmp: NpcSpriteBitmap = { width: edited.frameWidth, height: edited.frameHeight, rgba };
      this.npcSpriteCache.set(cacheKey, bmp);
      return bmp;
    }

    // 2. Support static overworld Pokémon (OBJ_EVENT_MON = 0x4000)
    if (graphicsId & 0x4000) {
      const spId = graphicsId & 0x0fff;
      const isShiny = Boolean(graphicsId & 0x2000);
      const set = this.readPokemonSpriteSet(spId, `SPECIES_${spId}`);
      if (set?.overworld) {
        const ow = set.overworld;
        const frameIdx =
          dirMode === 'up' ? Math.min(2, ow.frameCount - 1) : dirMode === 'left' || dirMode === 'right' ? Math.min(4, ow.frameCount - 1) : 0;
        const flipH = dirMode === 'right';
        const framePix = extractStripFrame(ow.pixels, ow.width, ow.frameWidth, ow.frameHeight, frameIdx, flipH);
        const rgba = renderIndexedToRgba(
          framePix,
          ow.frameWidth,
          ow.frameHeight,
          isShiny ? ow.shinyPal : ow.normalPal
        );
        const bmp: NpcSpriteBitmap = { width: ow.frameWidth, height: ow.frameHeight, rgba };
        this.npcSpriteCache.set(cacheKey, bmp);
        return bmp;
      }
      this.npcSpriteCache.set(cacheKey, null);
      return null;
    }

    // 3. Fallback for unedited virtual custom slot 500..515 -> preview BOY_1 (7)
    if (graphicsId >= 500 && graphicsId < 516) {
      return this.decodeNpcSprite(7, movementType);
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
      const inanimate = ((flags12 >>> 6) & 1) !== 0;
      const frameIdx = inanimate
        ? 0
        : dirMode === 'up'
          ? 1
          : dirMode === 'left' || dirMode === 'right'
            ? 2
            : 0;
      const flipH = !inanimate && dirMode === 'right';
      const expectedFrameBytes = (w * h) >>> 1;

      const baseDataOff = ptrToOffset(this.dv.getUint32(imagesOff, true), this.rom.length);
      const baseSize = this.dv.getUint16(imagesOff + 4, true);
      const isRelative = (this.dv.getUint16(imagesOff + 6, true) & 1) !== 0;

      let raw4bpp: Uint8Array;
      if (isRelative && compressed && baseDataOff >= 0 && baseSize === expectedFrameBytes) {
        const expectedTotal =
          getDecompressedSize(this.rom, baseDataOff) || (frameIdx + 1) * expectedFrameBytes;
        const fullDecomp = decompressRhhData(this.rom, baseDataOff, expectedTotal);
        const sliceStart =
          (frameIdx + 1) * expectedFrameBytes <= fullDecomp.length
            ? frameIdx * expectedFrameBytes
            : 0;
        raw4bpp = fullDecomp.subarray(sliceStart, sliceStart + expectedFrameBytes);
      } else if (isRelative && !compressed && baseDataOff >= 0 && baseSize === expectedFrameBytes) {
        const candidate = baseDataOff + frameIdx * expectedFrameBytes;
        const frameDataOff =
          candidate + expectedFrameBytes <= this.rom.length ? candidate : baseDataOff;
        raw4bpp = this.rom.subarray(frameDataOff, frameDataOff + expectedFrameBytes);
      } else {
        let frameEntryOff = imagesOff + frameIdx * 8;
        let frameDataOff = ptrToOffset(this.dv.getUint32(frameEntryOff, true), this.rom.length);
        const frameByteSize = this.dv.getUint16(frameEntryOff + 4, true);
        const entryRel = frameIdx > 0 ? (this.dv.getUint16(frameEntryOff + 6, true) & 1) !== 0 : false;
        if (frameDataOff < 0 || frameByteSize !== expectedFrameBytes || entryRel) {
          frameEntryOff = imagesOff;
          frameDataOff = ptrToOffset(this.dv.getUint32(frameEntryOff, true), this.rom.length);
        }
        if (frameDataOff < 0) {
          this.npcSpriteCache.set(cacheKey, null);
          return null;
        }
        if (compressed) {
          raw4bpp = decompressRhhData(this.rom, frameDataOff, expectedFrameBytes);
        } else {
          raw4bpp = this.rom.subarray(frameDataOff, frameDataOff + expectedFrameBytes);
        }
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
    if (!Number.isInteger(group) || !Number.isInteger(num) || group < 0 || num < 0) {
      throw new Error(`非法地图索引 (${group}, ${num})：地图组和地图编号必须为非负整数`);
    }
    const manifestGroup = this.manifest.groups.find((g) => g.index === group);
    if (!manifestGroup) {
      throw new Error(`地图组索引越界 (${group})：当前 ROM 清单中不存在该地图组`);
    }
    const manifestMap = manifestGroup.maps.find((m) => m.num === num);
    if (!manifestMap) {
      throw new Error(
        `地图编号越界 (${group}, ${num})：地图组「${manifestGroup.label || manifestGroup.name}」中不存在该地图`
      );
    }

    const grpPtrOff = this.gMapGroupsOffset + group * 4;
    if (grpPtrOff < 0 || grpPtrOff + 4 > this.rom.length) {
      throw new Error(`地图组 (${group}) 指针表偏移越界`);
    }
    const grpPtr = this.dv.getUint32(grpPtrOff, true);
    const grpOff = ptrToOffset(grpPtr, this.rom.length);
    if (grpOff < 0 || grpOff + num * 4 + 4 > this.rom.length) {
      throw new Error(`地图组 (${group}) 在 ROM 中无效或为空指针`);
    }

    const headerPtr = this.dv.getUint32(grpOff + num * 4, true);
    const headerOff = ptrToOffset(headerPtr, this.rom.length);
    if (headerOff < 0 || headerOff + 28 > this.rom.length) {
      throw new Error(`地图 (${group}, ${num}) 头部指针在 ROM 中无效或为空`);
    }

    const layoutOff = ptrToOffset(this.dv.getUint32(headerOff, true), this.rom.length);
    if (layoutOff < 0 || layoutOff + 28 > this.rom.length) {
      throw new Error(`地图 (${group}, ${num}) 的 MapLayout 指针无效`);
    }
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
   * Checks whether any map other than (selfGroup, selfNum) currently has its MapHeader+0
   * pointing to `targetLayoutOff` in ROM.
   */
  private isLayoutSharedWithOtherMap(
    targetLayoutOff: number,
    selfGroup: number,
    selfNum: number
  ): boolean {
    if (targetLayoutOff < 0) return false;
    for (const grp of this.manifest.groups) {
      const grpPtrOff = this.gMapGroupsOffset + grp.index * 4;
      if (grpPtrOff < 0 || grpPtrOff + 4 > this.rom.length) continue;
      const grpOff = ptrToOffset(this.dv.getUint32(grpPtrOff, true), this.rom.length);
      if (grpOff < 0) continue;
      for (const mp of grp.maps) {
        if (grp.index === selfGroup && mp.num === selfNum) continue;
        const mapPtrOff = grpOff + mp.num * 4;
        if (mapPtrOff < 0 || mapPtrOff + 4 > this.rom.length) continue;
        const otherHeaderOff = ptrToOffset(this.dv.getUint32(mapPtrOff, true), this.rom.length);
        if (otherHeaderOff < 0 || otherHeaderOff + 4 > this.rom.length) continue;
        const otherLayoutOff = ptrToOffset(this.dv.getUint32(otherHeaderOff, true), this.rom.length);
        if (otherLayoutOff === targetLayoutOff) {
          return true;
        }
      }
    }
    return false;
  }

  /**
   * Commits an EditableMapState directly into the 32MB GBA ROM binary (`this.rom`),
   * repointing blockdata, border, custom secondary tilesets, events, and wild encounters into Studio Free Space
   * (and reusing Studio-allocated blocks in-place on subsequent saves of the same map!).
   */
  public writeMapToRom(map: EditableMapState): void {
    if (map.isNewMap || map.headerOffset < 0) {
      return;
    }
    const headerOff = map.headerOffset;
    const liveLayoutOff = ptrToOffset(this.dv.getUint32(headerOff, true), this.rom.length);
    let layoutOff = liveLayoutOff >= 0 ? liveLayoutOff : map.layoutOffset;

    // 0. Copy-on-write shared vanilla MapLayout (31 shared indoor groups such as PokemonCenter/Mart/Houses)
    //    so modifying one map never mutates sibling maps' layout, blockdata, border, or tileset!
    let forkedSharedLayout = false;
    if (
      layoutOff >= 0 &&
      layoutOff < this.allocHeaderOffset &&
      this.isLayoutSharedWithOtherMap(layoutOff, map.group, map.num)
    ) {
      const newLayoutOff = this.allocBytes(28);
      this.rom.set(this.rom.subarray(layoutOff, layoutOff + 28), newLayoutOff);
      this.dv.setUint32(headerOff, offsetToPtr(newLayoutOff), true);
      layoutOff = newLayoutOff;
      forkedSharedLayout = true;
    }
    map.layoutOffset = layoutOff;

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
    if (
      !forkedSharedLayout &&
      oldMapOff >= this.allocHeaderOffset &&
      oldWidth * oldHeight * 2 >= neededMapBytes
    ) {
      targetMapOff = oldMapOff;
    } else if (
      !forkedSharedLayout &&
      oldWidth * oldHeight === map.blockdata.length &&
      oldMapOff >= 0
    ) {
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
    if (
      !forkedSharedLayout &&
      oldBorderOff >= this.allocHeaderOffset &&
      oldBw * oldBh >= map.border.length
    ) {
      targetBorderOff = oldBorderOff;
    } else if (
      !forkedSharedLayout &&
      oldBw * oldBh === map.border.length &&
      oldBorderOff >= 0
    ) {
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
      const isVirtualCustomSlot = ev.graphicsId >= 500 && ev.graphicsId <= 515;
      const safeRomGfxId = isVirtualCustomSlot
        ? 7 // BOY_1 safe preview fallback until cloud compile adds STUDIO_CUSTOM_1..16
        : ev.graphicsId;
      this.dv.setUint8(o, ev.localId || i + 1);
      this.dv.setUint16(o + 1, safeRomGfxId & 0xffff, true);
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

  private readPalette16At(off: number): RgbColor[] {
    const pal: RgbColor[] = [];
    for (let c = 0; c < 16; c++) {
      if (off >= 0 && off + c * 2 + 2 <= this.rom.length) {
        pal.push(bgr555ToRgb(this.dv.getUint16(off + c * 2, true)));
      } else {
        pal.push([c * 17, c * 17, c * 17]);
      }
    }
    return pal;
  }

  private writePalette16At(off: number, pal: RgbColor[]): void {
    if (off < 0 || off + 32 > this.rom.length) return;
    for (let c = 0; c < 16; c++) {
      const rgb = pal[c] || [0, 0, 0];
      this.dv.setUint16(off + c * 2, rgbToBgr555(rgb[0], rgb[1], rgb[2]), true);
    }
  }

  private readPicTableFrames(
    imagesOff: number,
    frameW: number,
    frameH: number,
    compressed: boolean,
    defaultRelativeCount: number,
    maxNonRelativeCount: number
  ): Uint8Array[] {
    const expectedBytes = (frameW * frameH) >>> 1;
    if (imagesOff < 0 || imagesOff + 8 > this.rom.length) return [];
    const baseDataOff = ptrToOffset(this.dv.getUint32(imagesOff, true), this.rom.length);
    const sz0 = this.dv.getUint16(imagesOff + 4, true);
    const rel0 = (this.dv.getUint16(imagesOff + 6, true) & 1) !== 0;
    if (baseDataOff < 0 || sz0 !== expectedBytes) return [];

    const frames: Uint8Array[] = [];
    if (rel0 && compressed) {
      try {
        const expectedTotal =
          getDecompressedSize(this.rom, baseDataOff) || defaultRelativeCount * expectedBytes;
        const fullDecomp = decompressRhhData(this.rom, baseDataOff, expectedTotal);
        const count = Math.max(
          1,
          Math.min(defaultRelativeCount, Math.floor(fullDecomp.length / expectedBytes))
        );
        for (let f = 0; f < count; f++) {
          frames.push(fullDecomp.subarray(f * expectedBytes, (f + 1) * expectedBytes));
        }
      } catch {
        // leave empty
      }
      return frames;
    }
    if (rel0 && !compressed) {
      for (let f = 0; f < defaultRelativeCount; f++) {
        const fOff = baseDataOff + f * expectedBytes;
        if (fOff + expectedBytes > this.rom.length) break;
        frames.push(this.rom.subarray(fOff, fOff + expectedBytes));
      }
      return frames;
    }

    for (let f = 0; f < maxNonRelativeCount; f++) {
      const entryOff = imagesOff + f * 8;
      if (entryOff + 8 > this.rom.length) break;
      const dataOff = ptrToOffset(this.dv.getUint32(entryOff, true), this.rom.length);
      const sz = this.dv.getUint16(entryOff + 4, true);
      const rel = (this.dv.getUint16(entryOff + 6, true) & 1) !== 0;
      if (f > 0 && rel) break;
      if (dataOff < 0 || sz !== expectedBytes) break;
      if (compressed) {
        try {
          frames.push(decompressRhhData(this.rom, dataOff, expectedBytes));
        } catch {
          break;
        }
      } else {
        if (dataOff + expectedBytes > this.rom.length) break;
        frames.push(this.rom.subarray(dataOff, dataOff + expectedBytes));
      }
    }
    return frames;
  }

  /**
   * Reads a complete multi-frame NPC overworld sprite sheet (e.g. 9 frames of 16x32 = 144x32)
   * and its 16-color palette directly from ROM (or from in-memory edited overrides).
   */
  public readNpcSpriteSheet(graphicsId: number, fallbackName?: string): NpcSpriteSheetData {
    const existing = this.editedNpcSprites.get(graphicsId);
    if (existing) {
      return {
        ...existing,
        pixels: new Uint8Array(existing.pixels),
        palette: existing.palette.map((c) => [c[0], c[1], c[2]] as RgbColor),
      };
    }

    const nativeCustomStart = this.manifest.tables.studioCustomGfxStartId ?? -1;
    let customSlotNumber: number | undefined;
    if (graphicsId >= 500 && graphicsId < 516) {
      customSlotNumber = graphicsId - 500 + 1;
    } else if (nativeCustomStart >= 0 && graphicsId >= nativeCustomStart && graphicsId < nativeCustomStart + 16) {
      customSlotNumber = graphicsId - nativeCustomStart + 1;
    }

    const constEntry = this.manifest.constants.objectGfx.find((x) => x.id === graphicsId);
    const graphicsName =
      customSlotNumber !== undefined
        ? `OBJ_EVENT_GFX_STUDIO_CUSTOM_${customSlotNumber}`
        : constEntry?.name || fallbackName || `OBJ_EVENT_GFX_${graphicsId}`;

    // Virtual custom slot on pre-v3 base ROM -> seed cleanly from BOY_1 (7)
    const sourceGfxId =
      graphicsId >= 500 && graphicsId < 516 ? 7 : graphicsId;

    const tableOff = this.manifest.tables.objGfxPointersOffset;
    const infoOff =
      sourceGfxId >= 0 && sourceGfxId < this.manifest.tables.objGfxCount
        ? ptrToOffset(this.dv.getUint32(tableOff + sourceGfxId * 4, true), this.rom.length)
        : -1;

    if (infoOff < 0 || infoOff + 36 > this.rom.length) {
      const defPal = this.objPaletteMap.get(0x1105) || Array.from({ length: 16 }, (_, i) => [i * 17, i * 17, i * 17] as RgbColor);
      return {
        graphicsId,
        graphicsName,
        frameWidth: 16,
        frameHeight: 32,
        frameCount: 9,
        width: 144,
        height: 32,
        pixels: new Uint8Array(144 * 32),
        palette: defPal.map((c) => [c[0], c[1], c[2]] as RgbColor),
        paletteTag: 0x1170,
        isSharedPalette: false,
        writePalette: true,
        customSlotNumber,
      };
    }

    const palTag = this.dv.getUint16(infoOff + 2, true);
    const frameW = Math.max(8, Math.min(64, this.dv.getInt16(infoOff + 8, true) || 16));
    const frameH = Math.max(8, Math.min(64, this.dv.getInt16(infoOff + 10, true) || 32));
    const flags12 = this.dv.getUint8(infoOff + 12);
    const inanimate = ((flags12 >>> 6) & 1) !== 0;
    const compressed = ((flags12 >>> 7) & 1) !== 0;
    const imagesOff = ptrToOffset(this.dv.getUint32(infoOff + 28, true), this.rom.length);
    const expectedBytes = (frameW * frameH) >>> 1;

    const frameBytesList = this.readPicTableFrames(
      imagesOff,
      frameW,
      frameH,
      compressed,
      inanimate ? 1 : 9,
      9
    );

    if (frameBytesList.length === 0) {
      frameBytesList.push(new Uint8Array(expectedBytes));
    }

    // Count how many NPCs share this paletteTag
    let sharedUsers = 0;
    if (customSlotNumber === undefined) {
      for (let id = 0; id < this.manifest.tables.objGfxCount; id++) {
        const iOff = ptrToOffset(this.dv.getUint32(tableOff + id * 4, true), this.rom.length);
        if (iOff >= 0 && iOff + 4 <= this.rom.length && this.dv.getUint16(iOff + 2, true) === palTag) {
          sharedUsers++;
          if (sharedUsers > 1) break;
        }
      }
    }

    const pal = (
      this.objPaletteMap.get(palTag) ||
      Array.from({ length: 16 }, (_, i) => [i * 17, i * 17, i * 17] as RgbColor)
    ).map((c) => [c[0], c[1], c[2]] as RgbColor);

    const frameCount = frameBytesList.length;
    const stripPixels = decodeFrames4bppToStrip(frameBytesList, frameW, frameH);

    return {
      graphicsId,
      graphicsName,
      frameWidth: frameW,
      frameHeight: frameH,
      frameCount,
      width: frameW * frameCount,
      height: frameH,
      pixels: stripPixels,
      palette: pal,
      paletteTag: palTag,
      isSharedPalette: customSlotNumber === undefined && sharedUsers > 1,
      writePalette: customSlotNumber !== undefined || sharedUsers <= 1,
      customSlotNumber,
    };
  }

  /**
   * Saves an edited/uploaded NPC 4-direction sprite sheet into memory AND hot-patches the 32MB ROM
   * so both the Studio Map Canvas and built-in mGBA live preview reflect it immediately!
   */
  public applyNpcSpriteSheet(sheet: NpcSpriteSheetData): void {
    const copy: NpcSpriteSheetData = {
      ...sheet,
      pixels: new Uint8Array(sheet.pixels),
      palette: sheet.palette.map((c) => [c[0], c[1], c[2]] as RgbColor),
    };
    this.editedNpcSprites.set(copy.graphicsId, copy);
    this.invalidateNpcSpriteCache(copy.graphicsId);

    // Hot-patch native ROM slot if graphicsId exists in gObjectEventGraphicsInfoPointers
    const tableOff = this.manifest.tables.objGfxPointersOffset;
    if (copy.graphicsId >= 0 && copy.graphicsId < this.manifest.tables.objGfxCount) {
      const infoOff = ptrToOffset(
        this.dv.getUint32(tableOff + copy.graphicsId * 4, true),
        this.rom.length
      );
      if (infoOff >= 0 && infoOff + 36 <= this.rom.length) {
        const frames4bpp = encodeStripToFrames4bpp(
          copy.pixels,
          copy.frameWidth,
          copy.frameHeight,
          copy.frameCount
        );
        const frameBytes = (copy.frameWidth * copy.frameHeight) >>> 1;
        const totalPixOff = this.allocBytes(frames4bpp.length * frameBytes);
        const picTableOff = this.allocBytes((frames4bpp.length + 1) * 8);
        this.rom.fill(0x00, picTableOff, picTableOff + (frames4bpp.length + 1) * 8);
        for (let f = 0; f < frames4bpp.length; f++) {
          const fOff = totalPixOff + f * frameBytes;
          this.rom.set(frames4bpp[f], fOff);
          this.dv.setUint32(picTableOff + f * 8, offsetToPtr(fOff), true);
          this.dv.setUint16(picTableOff + f * 8 + 4, frameBytes & 0xffff, true);
          this.dv.setUint16(picTableOff + f * 8 + 6, 0, true);
        }
        // Clear compressed bit (bit 7) and inanimate bit (bit 6 if multi-frame)
        let f12 = this.dv.getUint8(infoOff + 12) & ~0x80;
        if (frames4bpp.length > 1) f12 &= ~0x40;
        this.dv.setUint8(infoOff + 12, f12);
        this.dv.setUint32(infoOff + 28, offsetToPtr(picTableOff), true);

        if (copy.writePalette) {
          const palTag = this.dv.getUint16(infoOff + 2, true);
          const palOff = this.objPaletteOffsetMap.get(palTag);
          if (palOff !== undefined && palOff >= 0) {
            this.writePalette16At(palOff, copy.palette);
            this.objPaletteMap.set(
              palTag,
              copy.palette.map((c) => [c[0], c[1], c[2]] as RgbColor)
            );
            // If shared palette changed, clear cache for all NPCs sharing it
            this.npcSpriteCache.clear();
          }
        }
        this.fixGbaHeaderChecksum();
      }
    }
  }

  /**
   * Reads the 6 standard GBA Pokémon party icon palettes (`gMonIconPalettes`, 6 x 16 colors).
   */
  public readMonIconPalettes(): RgbColor[][] {
    if (this.monIconPalettesCache) {
      return this.monIconPalettesCache.map((p) => p.map((c) => [c[0], c[1], c[2]] as RgbColor));
    }
    const base = this.manifest.tables.gMonIconPalettesOffset ?? -1;
    const pals: RgbColor[][] = [];
    for (let i = 0; i < 6; i++) {
      pals.push(this.readPalette16At(base >= 0 ? base + i * 32 : -1));
    }
    this.monIconPalettesCache = pals;
    return pals.map((p) => p.map((c) => [c[0], c[1], c[2]] as RgbColor));
  }

  /**
   * Reads a Pokémon's complete sprite set from `gSpeciesInfo[speciesId]` in the 32MB ROM:
   * front (64x64 or 64x128), back (64x64), party icon (32x64 + palIndex), normal/shiny palettes,
   * and overworld follower 6-frame sheet (192x32 + normal/shiny palettes).
   */
  public readPokemonSpriteSet(speciesId: number, speciesMacro: string): PokemonSpriteSetData | null {
    const existing = this.editedPokemonSprites.get(speciesId);
    if (existing) {
      return {
        ...existing,
        front: { ...existing.front, pixels: new Uint8Array(existing.front.pixels) },
        back: { ...existing.back, pixels: new Uint8Array(existing.back.pixels) },
        icon: { ...existing.icon, pixels: new Uint8Array(existing.icon.pixels) },
        normalPal: existing.normalPal.map((c) => [c[0], c[1], c[2]] as RgbColor),
        shinyPal: existing.shinyPal.map((c) => [c[0], c[1], c[2]] as RgbColor),
        overworld: existing.overworld
          ? {
              ...existing.overworld,
              pixels: new Uint8Array(existing.overworld.pixels),
              normalPal: existing.overworld.normalPal.map((c) => [c[0], c[1], c[2]] as RgbColor),
              shinyPal: existing.overworld.shinyPal.map((c) => [c[0], c[1], c[2]] as RgbColor),
            }
          : null,
      };
    }

    const baseOff = this.manifest.tables.gSpeciesInfoOffset ?? -1;
    const stride = this.manifest.tables.speciesInfoSize ?? 264;
    const count = this.manifest.tables.speciesInfoCount ?? 0;
    if (baseOff < 0 || speciesId <= 0 || speciesId >= count) return null;

    const off = baseOff + speciesId * stride;
    if (off + stride > this.rom.length) return null;

    const frontOff = ptrToOffset(this.dv.getUint32(off + 88, true), this.rom.length);
    const backOff = ptrToOffset(this.dv.getUint32(off + 92, true), this.rom.length);
    const palOff = ptrToOffset(this.dv.getUint32(off + 96, true), this.rom.length);
    const shinyOff = ptrToOffset(this.dv.getUint32(off + 100, true), this.rom.length);
    const iconOff = ptrToOffset(this.dv.getUint32(off + 104, true), this.rom.length);
    const iconPalIndex = this.dv.getUint8(off + 138) & 0x07;

    // Decode front pic (Smol/LZ77, 2048 bytes = 64x64 or 4096 bytes = 64x128)
    let frontH = 64;
    let frontPixels: Uint8Array = new Uint8Array(64 * 64);
    if (frontOff >= 0) {
      try {
        const expected = getDecompressedSize(this.rom, frontOff);
        const decomp = decompressRhhData(this.rom, frontOff, expected >= 4096 ? 4096 : 2048);
        frontH = decomp.length >= 4096 ? 128 : 64;
        frontPixels = decodeLinear4bppToIndexed(decomp, 64, frontH);
      } catch {
        // leave blank
      }
    }

    // Decode back pic (Smol/LZ77, 64x64 = 2048 bytes)
    let backPixels: Uint8Array = new Uint8Array(64 * 64);
    if (backOff >= 0) {
      try {
        const decomp = decompressRhhData(this.rom, backOff, 2048);
        backPixels = decodeLinear4bppToIndexed(decomp, 64, 64);
      } catch {
        // leave blank
      }
    }

    // Decode party icon (uncompressed 32x64 = 1024 bytes)
    let iconPixels: Uint8Array = new Uint8Array(32 * 64);
    if (iconOff >= 0 && iconOff + 1024 <= this.rom.length) {
      iconPixels = decodeLinear4bppToIndexed(this.rom.subarray(iconOff, iconOff + 1024), 32, 64);
    }

    const normalPal = this.readPalette16At(palOff);
    const shinyPal = this.readPalette16At(shinyOff);

    // Decode overworld follower sprite (+172 ObjectEventGraphicsInfo, +244 normalPal, +248 shinyPal)
    let overworld: PokemonSpriteSetData['overworld'] = null;
    const owInfoOff = off + 172;
    const owImagesOff = ptrToOffset(this.dv.getUint32(owInfoOff + 28, true), this.rom.length);
    if (owImagesOff >= 0) {
      const fw = Math.max(16, Math.min(64, this.dv.getInt16(owInfoOff + 8, true) || 32));
      const fh = Math.max(16, Math.min(64, this.dv.getInt16(owInfoOff + 10, true) || 32));
      const owComp = ((this.dv.getUint8(owInfoOff + 12) >>> 7) & 1) !== 0;
      const owFrames = this.readPicTableFrames(owImagesOff, fw, fh, owComp, 6, 8);
      if (owFrames.length > 0) {
        const owPalOff = ptrToOffset(this.dv.getUint32(off + 244, true), this.rom.length);
        const owShinyOff = ptrToOffset(this.dv.getUint32(off + 248, true), this.rom.length);
        overworld = {
          width: fw * owFrames.length,
          height: fh,
          frameWidth: fw,
          frameHeight: fh,
          frameCount: owFrames.length,
          pixels: decodeFrames4bppToStrip(owFrames, fw, fh),
          normalPal: owPalOff >= 0 ? this.readPalette16At(owPalOff) : normalPal.map((c) => [c[0], c[1], c[2]] as RgbColor),
          shinyPal: owShinyOff >= 0 ? this.readPalette16At(owShinyOff) : shinyPal.map((c) => [c[0], c[1], c[2]] as RgbColor),
          dirty: false,
          palDirty: false,
        };
      }
    }

    return {
      speciesId,
      speciesMacro,
      front: { width: 64, height: frontH, pixels: frontPixels, dirty: false },
      back: { width: 64, height: 64, pixels: backPixels, dirty: false },
      icon: { width: 32, height: 64, pixels: iconPixels, palIndex: iconPalIndex, dirty: false },
      normalPal,
      normalPalDirty: false,
      shinyPal,
      shinyPalDirty: false,
      overworld,
    };
  }

  /**
   * Saves an edited Pokémon sprite set AND hot-patches `gSpeciesInfo[speciesId]` directly in the 32MB ROM
   * using VRAM-safe GBA LZ77 (0x10) for instant mGBA live testing!
   */
  public applyPokemonSpriteSet(set: PokemonSpriteSetData): void {
    const copy: PokemonSpriteSetData = {
      ...set,
      front: { ...set.front, pixels: new Uint8Array(set.front.pixels) },
      back: { ...set.back, pixels: new Uint8Array(set.back.pixels) },
      icon: { ...set.icon, pixels: new Uint8Array(set.icon.pixels) },
      normalPal: set.normalPal.map((c) => [c[0], c[1], c[2]] as RgbColor),
      shinyPal: set.shinyPal.map((c) => [c[0], c[1], c[2]] as RgbColor),
      overworld: set.overworld
        ? {
            ...set.overworld,
            pixels: new Uint8Array(set.overworld.pixels),
            normalPal: set.overworld.normalPal.map((c) => [c[0], c[1], c[2]] as RgbColor),
            shinyPal: set.overworld.shinyPal.map((c) => [c[0], c[1], c[2]] as RgbColor),
          }
        : null,
    };
    this.editedPokemonSprites.set(copy.speciesId, copy);
    // Invalidate static overworld Pokémon cache if present
    this.invalidateNpcSpriteCache(0x4000 | copy.speciesId);

    const baseOff = this.manifest.tables.gSpeciesInfoOffset ?? -1;
    const stride = this.manifest.tables.speciesInfoSize ?? 264;
    const count = this.manifest.tables.speciesInfoCount ?? 0;
    if (baseOff < 0 || copy.speciesId <= 0 || copy.speciesId >= count) return;

    const off = baseOff + copy.speciesId * stride;
    if (off + stride > this.rom.length) return;

    if (copy.front.dirty) {
      const raw4bpp = encodeIndexedToLinear4bpp(copy.front.pixels, copy.front.width, copy.front.height);
      const lz = compressGbaLz77(raw4bpp);
      const dst = this.allocBytes(lz.length);
      this.rom.set(lz, dst);
      this.dv.setUint32(off + 88, offsetToPtr(dst), true);
    }

    if (copy.back.dirty) {
      const raw4bpp = encodeIndexedToLinear4bpp(copy.back.pixels, copy.back.width, copy.back.height);
      const lz = compressGbaLz77(raw4bpp);
      const dst = this.allocBytes(lz.length);
      this.rom.set(lz, dst);
      this.dv.setUint32(off + 92, offsetToPtr(dst), true);
    }

    if (copy.normalPalDirty || copy.front.dirty || copy.back.dirty) {
      const dst = this.allocBytes(32);
      this.writePalette16At(dst, copy.normalPal);
      this.dv.setUint32(off + 96, offsetToPtr(dst), true);
    }

    if (copy.shinyPalDirty) {
      const dst = this.allocBytes(32);
      this.writePalette16At(dst, copy.shinyPal);
      this.dv.setUint32(off + 100, offsetToPtr(dst), true);
    }

    if (copy.icon.dirty) {
      const raw4bpp = encodeIndexedToLinear4bpp(copy.icon.pixels, 32, 64);
      const dst = this.allocBytes(raw4bpp.length);
      this.rom.set(raw4bpp, dst);
      this.dv.setUint32(off + 104, offsetToPtr(dst), true);
      const oldByte = this.dv.getUint8(off + 138);
      this.dv.setUint8(off + 138, (oldByte & ~0x07) | (copy.icon.palIndex & 0x07));
    }

    if (copy.overworld && (copy.overworld.dirty || copy.overworld.palDirty)) {
      const ow = copy.overworld;
      const owInfoOff = off + 172;
      if (ow.dirty) {
        const frames4bpp = encodeStripToFrames4bpp(ow.pixels, ow.frameWidth, ow.frameHeight, ow.frameCount);
        const fBytes = (ow.frameWidth * ow.frameHeight) >>> 1;
        const pixOff = this.allocBytes(frames4bpp.length * fBytes);
        const tblOff = this.allocBytes((frames4bpp.length + 1) * 8);
        this.rom.fill(0x00, tblOff, tblOff + (frames4bpp.length + 1) * 8);
        for (let f = 0; f < frames4bpp.length; f++) {
          const fo = pixOff + f * fBytes;
          this.rom.set(frames4bpp[f], fo);
          this.dv.setUint32(tblOff + f * 8, offsetToPtr(fo), true);
          this.dv.setUint16(tblOff + f * 8 + 4, fBytes & 0xffff, true);
          this.dv.setUint16(tblOff + f * 8 + 6, 0, true);
        }
        this.dv.setUint8(owInfoOff + 12, this.dv.getUint8(owInfoOff + 12) & ~0x80);
        this.dv.setUint32(owInfoOff + 28, offsetToPtr(tblOff), true);
      }
      if (ow.palDirty || ow.dirty) {
        const pDst = this.allocBytes(32);
        this.writePalette16At(pDst, ow.normalPal);
        this.dv.setUint32(off + 244, offsetToPtr(pDst), true);
        const spDst = this.allocBytes(32);
        this.writePalette16At(spDst, ow.shinyPal);
        this.dv.setUint32(off + 248, offsetToPtr(spDst), true);
      }
    }

    this.fixGbaHeaderChecksum();
  }

  // ==================== GLOBAL ITEM & 16 CUSTOM ITEM SLOT STUDIO API ====================

  public getCustomItemSlotId(slot1to16: number): number {
    const clamped = Math.max(1, Math.min(16, Math.round(slot1to16)));
    const nativeStart = this.manifest.tables.studioCustomItemStartId ?? -1;
    return nativeStart >= 0 ? nativeStart + (clamped - 1) : 874 + (clamped - 1);
  }

  public readItemData(itemId: number, catalogEntry?: ItemCatalogEntry): EditableItemData {
    const existing = this.editedItems.get(itemId);
    if (existing) {
      return {
        ...existing,
        iconPixels: new Uint8Array(existing.iconPixels),
        iconPalette: existing.iconPalette.map((c) => [c[0], c[1], c[2]] as RgbColor),
      };
    }

    const nativeCustomStart = this.manifest.tables.studioCustomItemStartId ?? 874;
    const isCustomSlot = itemId >= nativeCustomStart && itemId < nativeCustomStart + 16;
    const customSlotNumber = isCustomSlot ? itemId - nativeCustomStart + 1 : undefined;

    const itemMacro =
      catalogEntry?.macro ||
      (customSlotNumber !== undefined ? `ITEM_STUDIO_CUSTOM_${customSlotNumber}` : `ITEM_${itemId}`);

    const baseOff = this.manifest.tables.gItemsInfoOffset ?? -1;
    const stride = this.manifest.tables.itemInfoSize ?? 48;
    const itemsCount = this.manifest.tables.itemsCount ?? 0;

    // Default starter icon/palette (24x24)
    let iconPixels: Uint8Array = new Uint8Array(24 * 24);
    let iconPalette: RgbColor[] = Array.from({ length: 16 }, (_, i) => [i * 16, i * 16, i * 16] as RgbColor);
    let price = 0;
    let holdEffect = 0;
    let holdEffectParam = 0;
    let importance = customSlotNumber !== undefined ? 1 : 0;
    let notConsumed = customSlotNumber !== undefined;
    let pocket = catalogEntry?.pocket ?? (customSlotNumber !== undefined ? 4 : 0);
    let name =
      catalogEntry?.en ||
      (customSlotNumber !== undefined ? `Custom Tool ${customSlotNumber}` : `Item ${itemId}`);
    let description =
      customSlotNumber !== undefined
        ? 'A custom global\ntool crafted in\nRHH Map Studio.'
        : 'A Pokémon item.';

    const decodeIconAt = (entryOff: number) => {
      const picOff = ptrToOffset(this.dv.getUint32(entryOff + 0x24, true), this.rom.length);
      const palOff = ptrToOffset(this.dv.getUint32(entryOff + 0x28, true), this.rom.length);
      if (palOff >= 0 && palOff + 32 <= this.rom.length) {
        iconPalette = this.readPalette16At(palOff);
      }
      if (picOff >= 0) {
        try {
          const decomp = decompressRhhData(this.rom, picOff, 512);
          if (decomp.length >= 288) {
            iconPixels = decodeLinear4bppToIndexed(decomp.subarray(0, 288), 24, 24);
          }
        } catch {
          // Leave blank icon if unknown compression
        }
      }
    };

    if (baseOff >= 0 && itemId >= 0 && itemId < itemsCount && baseOff + (itemId + 1) * stride <= this.rom.length) {
      const off = baseOff + itemId * stride;
      price = this.dv.getUint32(off + 0x00, true);
      holdEffect = this.rom[off + 0x1c];
      holdEffectParam = this.rom[off + 0x1d];
      const packed = this.rom[off + 0x1e];
      importance = packed & 0x03;
      notConsumed = Boolean((packed >> 2) & 0x01);
      pocket = (packed >> 3) & 0x1f; // keep raw value (e.g. POCKET_DUMMY=5) so untouched bits round-trip

      const nameOff = ptrToOffset(this.dv.getUint32(off + 0x14, true), this.rom.length);
      if (nameOff >= 0) {
        const decoded = decodeGbaString(this.rom, nameOff, 32).trim();
        if (decoded) name = decoded;
      }
      const descOff = ptrToOffset(this.dv.getUint32(off + 0x0c, true), this.rom.length);
      if (descOff >= 0) {
        const decoded = decodeGbaString(this.rom, descOff, 140).trim();
        if (decoded) description = decoded;
      }
      decodeIconAt(off);
    } else if (baseOff >= 0 && customSlotNumber !== undefined && itemsCount > 4) {
      // Pre-v4 base ROM preview: borrow Master Ball (4) icon as editable starter canvas!
      decodeIconAt(baseOff + 4 * stride);
    }

    const customScript =
      customSlotNumber !== undefined
        ? this.manifest.studioCustomItemScripts?.[String(customSlotNumber)] ||
          `EventScript_StudioCustomItem_${customSlotNumber}::\n\tlockall\n\tmsgbox gText_DadsAdvice, MSGBOX_DEFAULT\n\treleaseall\n\tend`
        : undefined;

    return {
      itemId,
      itemMacro,
      name,
      description,
      price,
      pocket,
      importance,
      notConsumed,
      holdEffect,
      holdEffectParam,
      iconPixels,
      iconPalette,
      customSlotNumber,
      customScript,
      nameDirty: false,
      descriptionDirty: false,
      priceDirty: false,
      pocketDirty: false,
      importanceDirty: false,
      notConsumedDirty: false,
      holdEffectDirty: false,
      iconDirty: false,
      scriptDirty: false,
    };
  }

  public applyItemData(data: EditableItemData): void {
    const copy: EditableItemData = {
      ...data,
      iconPixels: new Uint8Array(data.iconPixels),
      iconPalette: data.iconPalette.map((c) => [c[0], c[1], c[2]] as RgbColor),
    };
    this.editedItems.set(copy.itemId, copy);

    // Hot-write numeric fields & 24x24 LZ77 icon/palette straight into 32MB ROM when slot exists natively!
    const baseOff = this.manifest.tables.gItemsInfoOffset ?? -1;
    const stride = this.manifest.tables.itemInfoSize ?? 48;
    const itemsCount = this.manifest.tables.itemsCount ?? 0;
    if (baseOff < 0 || copy.itemId < 0 || copy.itemId >= itemsCount) {
      return;
    }
    const off = baseOff + copy.itemId * stride;
    if (off + stride > this.rom.length) return;

    if (copy.priceDirty) {
      this.dv.setUint32(off + 0x00, Math.max(0, Math.min(999999, Math.round(copy.price))) >>> 0, true);
    }
    if (copy.holdEffectDirty) {
      this.rom[off + 0x1c] = copy.holdEffect & 0xff;
      this.rom[off + 0x1d] = copy.holdEffectParam & 0xff;
    }
    if (copy.importanceDirty || copy.notConsumedDirty || copy.pocketDirty) {
      const packed =
        (copy.importance & 0x03) |
        ((copy.notConsumed ? 1 : 0) << 2) |
        ((copy.pocket & 0x1f) << 3);
      this.rom[off + 0x1e] = packed & 0xff;
    }
    if (copy.iconDirty) {
      const raw4bpp = encodeIndexedToLinear4bpp(copy.iconPixels, 24, 24);
      const lz = compressGbaLz77(raw4bpp);
      const picDst = this.allocBytes(lz.length);
      this.rom.set(lz, picDst);
      this.dv.setUint32(off + 0x24, offsetToPtr(picDst), true);

      const palDst = this.allocBytes(32);
      this.writePalette16At(palDst, copy.iconPalette);
      this.dv.setUint32(off + 0x28, offsetToPtr(palDst), true);
    }

    this.fixGbaHeaderChecksum();
  }

  private cachedSosConfigOffset: number | undefined;

  /**
   * Locates the 68-byte `gStudioSosConfig` block (`"SOS1"`, v1) inside the loaded GBA ROM.
   * Checks `manifest.tables.gStudioSosConfigOffset` first, then falls back to a 4-byte aligned
   * magic scan so freshly compiled ROMs work even before re-fetching a manifest.
   */
  public findSosConfigOffset(): number {
    if (this.cachedSosConfigOffset !== undefined) return this.cachedSosConfigOffset;
    const hint = this.manifest.tables.gStudioSosConfigOffset;
    if (
      typeof hint === 'number' &&
      hint >= 0 &&
      hint + STUDIO_SOS_CONFIG_SIZE <= this.rom.byteLength &&
      decodeSosConfigFromBytes(this.rom, hint) !== null
    ) {
      this.cachedSosConfigOffset = hint;
      return hint;
    }
    const end = Math.min(this.rom.byteLength - STUDIO_SOS_CONFIG_SIZE, 0x01ff0000);
    for (let off = 0x100; off <= end; off += 4) {
      if (
        this.rom[off] === 0x31 &&
        this.rom[off + 1] === 0x53 &&
        this.rom[off + 2] === 0x4f &&
        this.rom[off + 3] === 0x53 &&
        this.rom[off + 4] === 1 &&
        this.rom[off + 5] === 0 &&
        this.rom[off + 6] === STUDIO_SOS_CONFIG_SIZE &&
        this.rom[off + 7] === 0
      ) {
        if (decodeSosConfigFromBytes(this.rom, off) !== null) {
          this.cachedSosConfigOffset = off;
          return off;
        }
      }
    }
    this.cachedSosConfigOffset = -1;
    return -1;
  }

  public readSosConfigFromRom(): StudioSosConfig | null {
    const off = this.findSosConfigOffset();
    if (off < 0) return null;
    return decodeSosConfigFromBytes(this.rom, off);
  }

  /**
   * Directly overwrites the 68-byte `gStudioSosConfig` struct in the loaded 32MB ROM bytes
   * so probability edits (e.g., 5 chain = 100% shiny) take effect immediately in the emulator!
   */
  public writeSosConfigToRom(cfg: StudioSosConfig): boolean {
    const off = this.findSosConfigOffset();
    if (off < 0 || off + STUDIO_SOS_CONFIG_SIZE > this.rom.byteLength) return false;
    const bytes = encodeSosConfigToBytes(cfg);
    this.rom.set(bytes, off);
    return true;
  }

  public fixGbaHeaderChecksum(): void {
    let chk = 0;
    for (let i = 0xa0; i <= 0xbc; i++) {
      chk = (chk - this.rom[i]) & 0xff;
    }
    this.rom[0xbd] = (chk - 0x19) & 0xff;
  }
}
