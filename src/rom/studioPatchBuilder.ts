import JSZip from 'jszip';
import type {
  CustomSourceFile,
  EditableMapState,
  NpcSpriteSheetData,
  PokemonSpriteSetData,
  RgbColor,
  RhhManifest,
  SpeciesEntry,
  StudioConfigFlags,
  StudioDecompPatch,
  WildEncounterAreaData,
} from './types';

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + chunk)));
  }
  return btoa(bin);
}

function uint16ToLittleEndianBytes(arr: Uint16Array, count?: number): Uint8Array {
  const n = count ?? arr.length;
  const out = new Uint8Array(n * 2);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < n; i++) {
    dv.setUint16(i * 2, arr[i] || 0, true);
  }
  return out;
}

function uint32AttrsToLittleEndianBytes(
  arr: Uint32Array,
  count: number,
  isFrlg: boolean
): Uint8Array {
  const out = new Uint8Array(count * (isFrlg ? 4 : 2));
  const dv = new DataView(out.buffer);
  for (let i = 0; i < count; i++) {
    if (isFrlg) dv.setUint32(i * 4, arr[i] || 0, true);
    else dv.setUint16(i * 2, (arr[i] || 0) & 0xffff, true);
  }
  return out;
}

/**
 * Serializes ALL edited maps, imported/custom secondary tilesets, edited NPCs/events/scripts.inc,
 * edited wild Pokémon encounters, edited NPC 4-direction sprite sheets, edited Pokémon sprites/palettes,
 * config header toggles, and custom C files into ONE unified `studio-patch.json`!
 */
export function buildUnifiedStudioPatch(params: {
  mapsToExport: EditableMapState[];
  manifest: RhhManifest;
  speciesList: SpeciesEntry[];
  configFlags?: Partial<StudioConfigFlags>;
  customFiles?: CustomSourceFile[];
  editedNpcSprites?: NpcSpriteSheetData[];
  editedPokemonSprites?: PokemonSpriteSetData[];
  monIconPalettes?: RgbColor[][];
}): StudioDecompPatch {
  const {
    mapsToExport,
    manifest,
    speciesList,
    configFlags,
    customFiles,
    editedNpcSprites,
    editedPokemonSprites,
    monIconPalettes,
  } = params;

  const speciesMacroById = new Map<number, string>();
  for (const sp of speciesList) {
    speciesMacroById.set(sp.id, sp.macro);
  }

  const lookupConstOptional = (list: { id: number; name: string }[], id: number): string | undefined =>
    list.find((x) => x.id === id)?.name;

  const resolveNpcGfxName = (id: number): string | undefined => {
    const direct = lookupConstOptional(manifest.constants.objectGfx, id);
    if (direct) return direct;
    // Handle virtual custom slots 500..515 when editing on pre-v3 base ROM
    if (id >= 500 && id < 516) {
      return `OBJ_EVENT_GFX_STUDIO_CUSTOM_${id - 500 + 1}`;
    }
    // Handle static overworld Pokémon (OBJ_EVENT_MON = 1 << 14 = 0x4000, SHINY = 1 << 13 = 0x2000)
    if (id & 0x4000) {
      const spId = id & 0x0fff;
      const macro = speciesMacroById.get(spId);
      if (macro && macro.startsWith('SPECIES_')) {
        const suffix = macro.slice('SPECIES_'.length);
        return id & 0x2000
          ? `OBJ_EVENT_GFX_SPECIES_SHINY(${suffix})`
          : `OBJ_EVENT_GFX_SPECIES(${suffix})`;
      }
    }
    return undefined;
  };

  const lookupMapId = (g: number, n: number) => {
    const grp = manifest.groups.find((x) => x.index === g);
    return grp?.maps.find((m) => m.num === n)?.id || `MAP_${g}_${n}`;
  };

  const tilesetsByName = new Map<
    string,
    NonNullable<StudioDecompPatch['tilesets']>[number]
  >();
  const mapEntries: NonNullable<StudioDecompPatch['maps']> = [];
  const wildEntries: NonNullable<StudioDecompPatch['wildEncounters']> = [];

  for (const map of mapsToExport) {
    // 1. Collect modified/custom secondary tilesets
    if (map.secondaryTilesetDirty || map.secondaryTileset.isCustomAllocated) {
      const ts = map.secondaryTileset;
      const tilesSlice = ts.tiles4bpp.subarray(0, ts.usedTilesCount * 32);
      const metasBytes = uint16ToLittleEndianBytes(ts.metatiles, ts.usedMetatilesCount * 8);
      const attrsBytes = uint32AttrsToLittleEndianBytes(
        ts.metatileAttributes,
        ts.usedMetatilesCount,
        ts.isFrlg
      );
      tilesetsByName.set(ts.name, {
        name: ts.name,
        usedTilesCount: ts.usedTilesCount,
        usedMetatilesCount: ts.usedMetatilesCount,
        tiles4bppBase64: uint8ToBase64(tilesSlice),
        palettes: ts.palettes.map((pal) => pal.map((c) => [c[0], c[1], c[2]])),
        metatilesBase64: uint8ToBase64(metasBytes),
        metatileAttributesBase64: uint8ToBase64(attrsBytes),
      });
    }

    // 2. Collect field-level lossless map + events + scripts
    mapEntries.push({
      name: map.name,
      id: map.id,
      width: map.width,
      height: map.height,
      secondaryTilesetName: map.secondaryTileset.name,
      blockdataBase64: uint8ToBase64(uint16ToLittleEndianBytes(map.blockdata)),
      borderBase64: uint8ToBase64(uint16ToLittleEndianBytes(map.border)),
      weatherName: lookupConstOptional(manifest.constants.weather, map.weather),
      mapTypeName: lookupConstOptional(manifest.constants.mapTypes, map.mapType),
      allowCycling: Boolean(map.flagsByte & 1),
      allowEscaping: Boolean(map.flagsByte & 2),
      allowRunning: Boolean(map.flagsByte & 4),
      showMapName: Boolean(map.flagsByte & 8),
      connections: map.connections.map((c) => ({
        direction: c.direction,
        offset: c.offset,
        destMapId: lookupMapId(c.mapGroup, c.mapNum),
      })),
      objectEvents: map.objectEvents.map((e) => ({
        origIndex: e.origIndex,
        localIdSymbol: e.localIdSymbol || undefined,
        graphicsName: resolveNpcGfxName(e.graphicsId),
        x: e.x,
        y: e.y,
        elevation: e.elevation,
        movementName: lookupConstOptional(manifest.constants.movements, e.movementType),
        movementRangeX: e.movementRangeX,
        movementRangeY: e.movementRangeY,
        trainerRangeOrBerryId: e.trainerRangeOrBerryId,
        scriptSymbol: e.scriptSymbol || undefined,
        flagSymbol: e.flagSymbol || undefined,
        flagId: e.flagId,
      })),
      warps: map.warps.map((w) => ({
        x: w.x,
        y: w.y,
        elevation: w.elevation,
        destMapId: lookupMapId(w.destMapGroup, w.destMapNum),
        destWarpId: w.destWarpId,
      })),
      coordEvents: map.coordEvents.map((c) => ({
        origIndex: c.origIndex,
        x: c.x,
        y: c.y,
        elevation: c.elevation,
        triggerVar: c.triggerVar,
        triggerValue: c.triggerValue,
        scriptSymbol: c.scriptSymbol || undefined,
      })),
      bgEvents: map.bgEvents.map((b) => ({
        origIndex: b.origIndex,
        x: b.x,
        y: b.y,
        elevation: b.elevation,
        scriptSymbol: b.scriptSymbol || undefined,
      })),
      scriptsInc: map.scriptsDirty && typeof map.scriptsInc === 'string' ? map.scriptsInc : undefined,
    });

    // 3. Collect modified wild Pokémon encounters
    if (map.wildEncountersDirty) {
      const mapArea = (area: WildEncounterAreaData | null) => {
        if (!area || area.mons.length === 0) return null;
        return {
          encounterRate: area.encounterRate,
          mons: area.mons.map((m) => ({
            minLevel: m.minLevel,
            maxLevel: m.maxLevel,
            speciesName: speciesMacroById.get(m.speciesId) || 'SPECIES_PIKACHU',
          })),
        };
      };
      wildEntries.push({
        mapId: map.id,
        mapName: map.name,
        land: map.wildEncounters ? mapArea(map.wildEncounters.land) : null,
        water: map.wildEncounters ? mapArea(map.wildEncounters.water) : null,
        rockSmash: map.wildEncounters ? mapArea(map.wildEncounters.rockSmash) : null,
        fishing: map.wildEncounters ? mapArea(map.wildEncounters.fishing) : null,
      });
    }
  }

  // 4. Serialize edited/uploaded NPC 4-direction sprite sheets
  const npcSpriteEntries: NonNullable<StudioDecompPatch['npcSprites']> = (editedNpcSprites || []).map(
    (ns) => ({
      graphicsName: ns.graphicsName,
      width: ns.width,
      height: ns.height,
      pixelsBase64: uint8ToBase64(ns.pixels),
      palette: ns.palette.map((c) => [c[0], c[1], c[2]] as RgbColor),
      writePalette: ns.writePalette || Boolean(ns.customSlotNumber),
    })
  );

  // 5. Serialize edited Pokémon front/back/icon/palette/overworld sprites
  const pkmnSpriteEntries: NonNullable<StudioDecompPatch['pokemonSprites']> = [];
  for (const ps of editedPokemonSprites || []) {
    const hasAny =
      ps.front.dirty ||
      ps.back.dirty ||
      ps.icon.dirty ||
      ps.normalPalDirty ||
      ps.shinyPalDirty ||
      Boolean(ps.overworld?.dirty) ||
      Boolean(ps.overworld?.palDirty);
    if (!hasAny) continue;
    pkmnSpriteEntries.push({
      speciesMacro: ps.speciesMacro,
      front: ps.front.dirty
        ? { width: ps.front.width, height: ps.front.height, pixelsBase64: uint8ToBase64(ps.front.pixels) }
        : undefined,
      back: ps.back.dirty
        ? { width: ps.back.width, height: ps.back.height, pixelsBase64: uint8ToBase64(ps.back.pixels) }
        : undefined,
      icon: ps.icon.dirty
        ? {
            width: ps.icon.width,
            height: ps.icon.height,
            pixelsBase64: uint8ToBase64(ps.icon.pixels),
            palIndex: ps.icon.palIndex,
            previewPalette: monIconPalettes?.[ps.icon.palIndex]?.map((c) => [c[0], c[1], c[2]] as RgbColor),
          }
        : undefined,
      normalPal:
        ps.normalPalDirty || ps.front.dirty || ps.back.dirty
          ? ps.normalPal.map((c) => [c[0], c[1], c[2]] as RgbColor)
          : undefined,
      shinyPal: ps.shinyPalDirty ? ps.shinyPal.map((c) => [c[0], c[1], c[2]] as RgbColor) : undefined,
      overworld: ps.overworld?.dirty
        ? {
            width: ps.overworld.width,
            height: ps.overworld.height,
            pixelsBase64: uint8ToBase64(ps.overworld.pixels),
          }
        : undefined,
      overworldNormalPal:
        ps.overworld && (ps.overworld.palDirty || ps.overworld.dirty)
          ? ps.overworld.normalPal.map((c) => [c[0], c[1], c[2]] as RgbColor)
          : undefined,
      overworldShinyPal:
        ps.overworld?.palDirty
          ? ps.overworld.shinyPal.map((c) => [c[0], c[1], c[2]] as RgbColor)
          : undefined,
    });
  }

  return {
    version: 3,
    generatedAt: new Date().toISOString(),
    configFlags,
    tilesets: tilesetsByName.size > 0 ? Array.from(tilesetsByName.values()) : undefined,
    maps: mapEntries.length > 0 ? mapEntries : undefined,
    wildEncounters: wildEntries.length > 0 ? wildEntries : undefined,
    customFiles: customFiles && customFiles.length > 0 ? customFiles : undefined,
    npcSprites: npcSpriteEntries.length > 0 ? npcSpriteEntries : undefined,
    pokemonSprites: pkmnSpriteEntries.length > 0 ? pkmnSpriteEntries : undefined,
  };
}

/**
 * Exports a complete offline `.zip` archive containing `studio-patches/studio-patch.json`
 * PLUS human-readable copies of edited scripts.inc and map.bin files.
 */
export async function exportStudioPatchZip(patch: StudioDecompPatch): Promise<Blob> {
  const zip = new JSZip();
  zip.file('studio-patches/studio-patch.json', JSON.stringify(patch, null, 2) + '\n');
  for (const m of patch.maps || []) {
    if (m.scriptsInc) {
      zip.file(`preview/data/maps/${m.name}/scripts.inc`, m.scriptsInc);
    }
  }
  for (const cf of patch.customFiles || []) {
    zip.file(cf.path, cf.content);
  }
  return zip.generateAsync({ type: 'blob' });
}

export function findLocalIdReferencesInScript(
  scriptsInc: string,
  localIdSymbol?: string
): { lineNum: number; text: string }[] {
  if (!localIdSymbol || !scriptsInc) return [];
  const escaped = localIdSymbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b${escaped}\\b`);
  const hits: { lineNum: number; text: string }[] = [];
  const lines = scriptsInc.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (re.test(lines[i])) {
      hits.push({ lineNum: i + 1, text: lines[i].trim() });
    }
  }
  return hits;
}
