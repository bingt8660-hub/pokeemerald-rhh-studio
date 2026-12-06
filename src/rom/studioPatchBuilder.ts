import JSZip from 'jszip';
import { getHoldEffectMacroById } from './itemPresets';
import { resolveMusicMacro } from './musicCatalog';
import { sanitizeSosConfig, type StudioSosConfig } from './sosChainConfig';
import type {
  CustomSourceFile,
  DecompScriptsBundle,
  DialoguePortraitEntry,
  EditableItemData,
  EditableMapState,
  EditableMovePatch,
  EditableSpeciesPatch,
  EditableTrainerData,
  NpcSpriteSheetData,
  PokemartPatchEntry,
  PokemonSpriteSetData,
  RgbColor,
  RhhManifest,
  SpeciesEntry,
  StudioConfigFlags,
  StudioDecompPatch,
  StudioItemConfigFlags,
  StudioItemPatchEntry,
  StudioNewMapPatchEntry,
  StudioUiThemePatch,
  WildEncounterAreaData,
} from './types';

function cloneTrainerForPatch(tr: EditableTrainerData): EditableTrainerData {
  return {
    ...tr,
    items: Array.isArray(tr.items) ? [...tr.items] : [],
    ai: Array.isArray(tr.ai) ? [...tr.ai] : [],
    party: Array.isArray(tr.party)
      ? tr.party.map((mon) => ({
          ...mon,
          ivs: mon.ivs ? { ...mon.ivs } : undefined,
          evs: mon.evs ? { ...mon.evs } : undefined,
          moves: Array.isArray(mon.moves) ? [...mon.moves] : [],
        }))
      : [],
  };
}

function cloneUiThemeForPatch(theme: StudioUiThemePatch): StudioUiThemePatch {
  const cloned: StudioUiThemePatch = {
    swshIconMenu: Boolean(theme.swshIconMenu),
    dialogueStyle: theme.dialogueStyle,
    defaultFrame: theme.defaultFrame,
  };
  if (theme.dialogueMessageBox) {
    cloned.dialogueMessageBox = {
      pixelsBase64: theme.dialogueMessageBox.pixelsBase64,
      palette: theme.dialogueMessageBox.palette.map((c) => [c[0], c[1], c[2]] as RgbColor),
    };
  }
  if (theme.dialogueFrame1) {
    cloned.dialogueFrame1 = {
      pixelsBase64: theme.dialogueFrame1.pixelsBase64,
      palette: theme.dialogueFrame1.palette.map((c) => [c[0], c[1], c[2]] as RgbColor),
    };
  }
  if (theme.menuIconsPalette) {
    cloned.menuIconsPalette = theme.menuIconsPalette.map((c) => [c[0], c[1], c[2]] as RgbColor);
  }
  if (theme.menuIcons) {
    const icons: Record<string, string> = {};
    for (const [k, v] of Object.entries(theme.menuIcons)) {
      if (typeof v === 'string') icons[k] = v;
    }
    if (Object.keys(icons).length > 0) {
      cloned.menuIcons = icons;
    }
  }
  return cloned;
}

function cloneStartersForPatch(
  starters?: [string, string, string] | null
): [string, string, string] | undefined {
  if (
    Array.isArray(starters) &&
    starters.length === 3 &&
    typeof starters[0] === 'string' &&
    typeof starters[1] === 'string' &&
    typeof starters[2] === 'string'
  ) {
    const s0 = starters[0].trim();
    const s1 = starters[1].trim();
    const s2 = starters[2].trim();
    if (s0 && s1 && s2) {
      return [s0, s1, s2];
    }
  }
  return undefined;
}

function cloneSpeciesEditForPatch(ed: EditableSpeciesPatch): EditableSpeciesPatch {
  const cloned: EditableSpeciesPatch = {
    speciesMacro: ed.speciesMacro,
  };
  if (ed.file !== undefined) cloned.file = ed.file;
  if (Array.isArray(ed.stats) && ed.stats.length === 6) {
    cloned.stats = [
      ed.stats[0],
      ed.stats[1],
      ed.stats[2],
      ed.stats[3],
      ed.stats[4],
      ed.stats[5],
    ];
  }
  if (Array.isArray(ed.types) && ed.types.length === 2) {
    cloned.types = [ed.types[0], ed.types[1]];
  }
  if (Array.isArray(ed.abilities) && ed.abilities.length === 3) {
    cloned.abilities = [ed.abilities[0], ed.abilities[1], ed.abilities[2]];
  }
  if (ed.catchRate !== undefined) cloned.catchRate = ed.catchRate;
  if (ed.expYield !== undefined) cloned.expYield = ed.expYield;
  if (Array.isArray(ed.evolutions)) {
    cloned.evolutions = ed.evolutions.map((ev) => ({
      method: ev.method,
      param: ev.param,
      target: ev.target,
      ...(ev.raw !== undefined ? { raw: ev.raw } : {}),
    }));
  }
  if (ed.learnsetSymbol !== undefined) cloned.learnsetSymbol = ed.learnsetSymbol;
  if (ed.learnsetFile !== undefined) cloned.learnsetFile = ed.learnsetFile;
  if (Array.isArray(ed.learnset)) {
    cloned.learnset = ed.learnset.map(([level, move]) => [level, move] as [number, string]);
  }
  return cloned;
}

function cloneMoveEditForPatch(me: EditableMovePatch): EditableMovePatch {
  const cloned: EditableMovePatch = {
    moveMacro: me.moveMacro,
  };
  if (me.power !== undefined) cloned.power = me.power;
  if (me.accuracy !== undefined) cloned.accuracy = me.accuracy;
  if (me.pp !== undefined) cloned.pp = me.pp;
  if (me.type !== undefined) cloned.type = me.type;
  if (me.category !== undefined) cloned.category = me.category;
  return cloned;
}

function cloneMartForPatch(mart: PokemartPatchEntry): PokemartPatchEntry {
  return {
    mapName: mart.mapName,
    label: mart.label,
    items: Array.isArray(mart.items) ? [...mart.items] : [],
  };
}

export function cloneDialoguePortrait(p: DialoguePortraitEntry): DialoguePortraitEntry {
  const rawSlot =
    typeof p.slotId === 'number' && Number.isFinite(p.slotId) ? Math.trunc(p.slotId) : 1;
  const slotId = Math.max(1, Math.min(24, rawSlot));
  const rawYOffset =
    typeof p.yOffset === 'number' && Number.isFinite(p.yOffset) ? Math.round(p.yOffset) : 0;
  const clampedYOffset = Math.max(-12, Math.min(12, rawYOffset));
  const yOffset = clampedYOffset === 0 ? 0 : clampedYOffset;
  const cloned: DialoguePortraitEntry = {
    slotId,
    enabled: Boolean(p.enabled),
    speakerName: typeof p.speakerName === 'string' ? p.speakerName : '',
    boundGraphicsId:
      typeof p.boundGraphicsId === 'number' && Number.isFinite(p.boundGraphicsId)
        ? Math.trunc(p.boundGraphicsId)
        : null,
    side: p.side === 'right' ? 'right' : 'left',
    hFlip: Boolean(p.hFlip),
    yOffset,
    hasPortrait: Boolean(p.hasPortrait),
  };
  if (typeof p.boundGraphicsMacro === 'string' && p.boundGraphicsMacro.trim().length > 0) {
    cloned.boundGraphicsMacro = p.boundGraphicsMacro.trim();
  }
  if (
    typeof p.boundMapGroup === 'number' &&
    Number.isInteger(p.boundMapGroup) &&
    p.boundMapGroup >= 0 &&
    p.boundMapGroup <= 254 &&
    typeof p.boundMapNum === 'number' &&
    Number.isInteger(p.boundMapNum) &&
    p.boundMapNum >= 0 &&
    p.boundMapNum <= 254 &&
    typeof p.boundLocalId === 'number' &&
    Number.isInteger(p.boundLocalId) &&
    p.boundLocalId >= 1 &&
    p.boundLocalId <= 255
  ) {
    cloned.boundMapGroup = p.boundMapGroup;
    cloned.boundMapNum = p.boundMapNum;
    cloned.boundLocalId = p.boundLocalId;
    if (typeof p.boundMapLabel === 'string' && p.boundMapLabel.trim().length > 0) {
      cloned.boundMapLabel = p.boundMapLabel.trim().slice(0, 80);
    }
  }
  if (typeof p.pixelsBase64 === 'string' && p.pixelsBase64.length > 0) {
    cloned.pixelsBase64 = p.pixelsBase64;
  }
  if (Array.isArray(p.palette) && p.palette.length > 0) {
    cloned.palette = p.palette.map(
      (c) =>
        Array.isArray(c)
          ? ([c[0] ?? 0, c[1] ?? 0, c[2] ?? 0] as RgbColor)
          : ([0, 0, 0] as RgbColor)
    );
  }
  return cloned;
}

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
 * edited global items & custom item scripts, edited trainers, custom UI theme/dialogue boxes/menu icons,
 * custom starters, species/evolution/learnset edits, move edits, Poké Mart shelves,
 * borderless dialogue portraits/nameplates, config header toggles, and custom C files
 * into ONE unified `studio-patch.json` (version 7)!
 */
export function buildUnifiedStudioPatch(params: {
  mapsToExport: EditableMapState[];
  manifest: RhhManifest;
  speciesList: SpeciesEntry[];
  builtInScripts?: DecompScriptsBundle | null;
  configFlags?: Partial<StudioConfigFlags>;
  itemConfigFlags?: Partial<StudioItemConfigFlags>;
  customFiles?: CustomSourceFile[];
  editedNpcSprites?: NpcSpriteSheetData[];
  editedPokemonSprites?: PokemonSpriteSetData[];
  editedItems?: EditableItemData[];
  monIconPalettes?: RgbColor[][];
  editedTrainers?: EditableTrainerData[];
  uiTheme?: StudioUiThemePatch | null;
  starters?: [string, string, string] | null;
  speciesEdits?: EditableSpeciesPatch[];
  moveEdits?: EditableMovePatch[];
  marts?: PokemartPatchEntry[];
  dialoguePortraits?: DialoguePortraitEntry[];
  sosConfig?: StudioSosConfig | null;
}): StudioDecompPatch {
  const {
    mapsToExport,
    manifest,
    speciesList,
    builtInScripts,
    configFlags,
    itemConfigFlags,
    customFiles,
    editedNpcSprites,
    editedPokemonSprites,
    editedItems,
    monIconPalettes,
    editedTrainers,
    uiTheme,
    starters,
    speciesEdits,
    moveEdits,
    marts,
    dialoguePortraits,
    sosConfig,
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

  const newMapIdByKey = new Map<string, string>();
  for (const m of mapsToExport) {
    if (m.isNewMap && m.id) {
      newMapIdByKey.set(`${m.group}:${m.num}`, m.id);
    }
  }

  const lookupMapId = (g: number, n: number) => {
    const created = newMapIdByKey.get(`${g}:${n}`);
    if (created) return created;
    const grp = manifest.groups.find((x) => x.index === g);
    return grp?.maps.find((m) => m.num === n)?.id || `MAP_${g}_${n}`;
  };

  const tilesetsByName = new Map<
    string,
    NonNullable<StudioDecompPatch['tilesets']>[number]
  >();
  const newMapEntries: StudioNewMapPatchEntry[] = [];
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

    const blockdataBase64 = uint8ToBase64(uint16ToLittleEndianBytes(map.blockdata));
    const borderBase64 = uint8ToBase64(uint16ToLittleEndianBytes(map.border));
    const musicName = resolveMusicMacro(map.music, manifest);
    const weatherName = lookupConstOptional(manifest.constants.weather, map.weather);
    const mapTypeName = lookupConstOptional(manifest.constants.mapTypes, map.mapType);

    // 1b. Collect newly created / cloned map registration entries (applied before Sec 4!)
    if (map.isNewMap && map.newMapMeta) {
      newMapEntries.push({
        name: map.name,
        id: map.id,
        layoutId: map.newMapMeta.layoutId,
        groupName: map.newMapMeta.groupName,
        width: map.width,
        height: map.height,
        primaryTilesetName: map.newMapMeta.primaryTilesetName || map.primaryTileset.name,
        secondaryTilesetName: map.secondaryTileset.name,
        blockdataBase64,
        borderBase64,
        musicName: musicName || 'MUS_LITTLEROOT',
        weatherName: weatherName || 'WEATHER_NONE',
        mapTypeName: mapTypeName || 'MAP_TYPE_INDOOR',
        regionMapSection: map.newMapMeta.regionMapSection || 'MAPSEC_LITTLEROOT_TOWN',
        battleScene: map.newMapMeta.battleScene || 'MAP_BATTLE_SCENE_NORMAL',
        requiresFlash: Boolean(map.newMapMeta.requiresFlash),
        allowCycling: Boolean(map.flagsByte & 1),
        allowEscaping: Boolean(map.flagsByte & 2),
        allowRunning: Boolean(map.flagsByte & 4),
        showMapName: Boolean(map.flagsByte & 8),
        sourceMapName: map.newMapMeta.sourceMapName,
      });
    }

    // 2. Collect field-level lossless map + events + scripts
    mapEntries.push({
      name: map.name,
      id: map.id,
      width: map.width,
      height: map.height,
      secondaryTilesetName: map.secondaryTileset.name,
      blockdataBase64,
      borderBase64,
      musicName,
      weatherName,
      mapTypeName,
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
        varSymbol: c.varSymbol || undefined,
        scriptSymbol: c.scriptSymbol || undefined,
      })),
      bgEvents: map.bgEvents.map((b) => ({
        origIndex: b.origIndex,
        x: b.x,
        y: b.y,
        elevation: b.elevation,
        scriptSymbol: b.scriptSymbol || undefined,
      })),
      scriptsInc:
        typeof map.scriptsInc === 'string' &&
        map.scriptsInc.trim().length > 0 &&
        (map.scriptsDirty ||
          (typeof builtInScripts?.[map.name]?.scriptsInc === 'string' &&
            map.scriptsInc !== builtInScripts[map.name].scriptsInc))
          ? map.scriptsInc
          : undefined,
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

  // 6. Serialize edited global items & custom global item slots (only emitting fields actually modified!)
  const itemEntries: StudioItemPatchEntry[] = [];
  for (const it of editedItems || []) {
    const hasAny =
      it.nameDirty ||
      it.descriptionDirty ||
      it.priceDirty ||
      it.pocketDirty ||
      it.importanceDirty ||
      it.notConsumedDirty ||
      it.holdEffectDirty ||
      it.iconDirty ||
      it.scriptDirty;
    if (!hasAny) continue;
    const holdMacro = it.holdEffectDirty ? getHoldEffectMacroById(it.holdEffect) : undefined;
    itemEntries.push({
      itemMacro: it.itemMacro,
      name: it.nameDirty ? it.name : undefined,
      description: it.descriptionDirty ? it.description : undefined,
      price: it.priceDirty ? it.price : undefined,
      pocket: it.pocketDirty ? it.pocket : undefined,
      importance: it.importanceDirty ? it.importance : undefined,
      notConsumed: it.notConsumedDirty ? it.notConsumed : undefined,
      holdEffectName: holdMacro,
      holdEffectParam: it.holdEffectDirty ? it.holdEffectParam : undefined,
      iconPixelsBase64: it.iconDirty ? uint8ToBase64(it.iconPixels) : undefined,
      iconPalette: it.iconDirty
        ? it.iconPalette.map((c) => [c[0], c[1], c[2]] as RgbColor)
        : undefined,
      customScript: it.scriptDirty && it.customScript ? it.customScript : undefined,
    });
  }

  const trainerEntries =
    editedTrainers && editedTrainers.length > 0
      ? editedTrainers.filter((tr) => Boolean(tr?.macro)).map(cloneTrainerForPatch)
      : undefined;
  const uiThemeEntry = uiTheme ? cloneUiThemeForPatch(uiTheme) : undefined;
  const startersEntry = cloneStartersForPatch(starters);
  const speciesEditEntries =
    speciesEdits && speciesEdits.length > 0
      ? speciesEdits.filter((ed) => Boolean(ed?.speciesMacro)).map(cloneSpeciesEditForPatch)
      : undefined;
  const moveEditEntries =
    moveEdits && moveEdits.length > 0
      ? moveEdits.filter((me) => Boolean(me?.moveMacro)).map(cloneMoveEditForPatch)
      : undefined;
  const martEntries =
    marts && marts.length > 0
      ? marts.filter((m) => Boolean(m?.mapName && m?.label)).map(cloneMartForPatch)
      : undefined;

  let dialoguePortraitEntries: DialoguePortraitEntry[] | undefined;
  if (dialoguePortraits && dialoguePortraits.length > 0) {
    const portraitBySlot = new Map<number, DialoguePortraitEntry>();
    for (const p of dialoguePortraits) {
      if (!p || typeof p.slotId !== 'number' || !Number.isFinite(p.slotId)) continue;
      const cloned = cloneDialoguePortrait(p);
      portraitBySlot.set(cloned.slotId, cloned);
    }
    if (portraitBySlot.size > 0) {
      dialoguePortraitEntries = Array.from(portraitBySlot.values()).sort(
        (a, b) => a.slotId - b.slotId
      );
    }
  }

  return {
    version: 9,
    generatedAt: new Date().toISOString(),
    configFlags,
    itemConfigFlags,
    tilesets: tilesetsByName.size > 0 ? Array.from(tilesetsByName.values()) : undefined,
    newMaps: newMapEntries.length > 0 ? newMapEntries : undefined,
    maps: mapEntries.length > 0 ? mapEntries : undefined,
    wildEncounters: wildEntries.length > 0 ? wildEntries : undefined,
    customFiles: customFiles && customFiles.length > 0 ? customFiles : undefined,
    npcSprites: npcSpriteEntries.length > 0 ? npcSpriteEntries : undefined,
    pokemonSprites: pkmnSpriteEntries.length > 0 ? pkmnSpriteEntries : undefined,
    items: itemEntries.length > 0 ? itemEntries : undefined,
    trainers: trainerEntries && trainerEntries.length > 0 ? trainerEntries : undefined,
    uiTheme: uiThemeEntry,
    starters: startersEntry,
    speciesEdits:
      speciesEditEntries && speciesEditEntries.length > 0 ? speciesEditEntries : undefined,
    moveEdits: moveEditEntries && moveEditEntries.length > 0 ? moveEditEntries : undefined,
    marts: martEntries && martEntries.length > 0 ? martEntries : undefined,
    dialoguePortraits: dialoguePortraitEntries,
    sosConfig: sosConfig ? sanitizeSosConfig(sosConfig) : undefined,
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

/**
 * Cumulatively merges a newly exported browser-session patch (`incoming`) on top of
 * the existing `studio-patches/studio-patch.json` stored in the user's GitHub decomp repo (`prev`).
 * Ensures earlier maps, scripts.inc, custom tilesets, wild encounters, NPC/Pokémon sprites,
 * and custom C files are NEVER accidentally wiped out when editing a different map or asset!
 */
export function mergeStudioPatches(
  prev: StudioDecompPatch | null | undefined,
  incoming: StudioDecompPatch
): StudioDecompPatch {
  if (!prev || typeof prev !== 'object') return incoming;

  const configFlags =
    prev.configFlags || incoming.configFlags
      ? { ...(prev.configFlags || {}), ...(incoming.configFlags || {}) }
      : undefined;

  // 1. Merge custom/modified secondary tilesets by name
  const tilesetsMap = new Map<string, NonNullable<StudioDecompPatch['tilesets']>[number]>();
  for (const ts of prev.tilesets || []) {
    if (ts?.name) tilesetsMap.set(ts.name, ts);
  }
  for (const ts of incoming.tilesets || []) {
    if (ts?.name) tilesetsMap.set(ts.name, ts);
  }

  // 2. Merge maps by name — crucially preserving prev.scriptsInc when incoming omits scriptsInc!
  const mapsMap = new Map<string, NonNullable<StudioDecompPatch['maps']>[number]>();
  for (const m of prev.maps || []) {
    if (m?.name) mapsMap.set(m.name, m);
  }
  for (const m of incoming.maps || []) {
    if (!m?.name) continue;
    const oldM = mapsMap.get(m.name);
    mapsMap.set(m.name, {
      ...m,
      scriptsInc: m.scriptsInc !== undefined ? m.scriptsInc : oldM?.scriptsInc,
    });
  }

  // 3. Merge wild encounters by mapId/mapName
  const wildMap = new Map<string, NonNullable<StudioDecompPatch['wildEncounters']>[number]>();
  for (const w of prev.wildEncounters || []) {
    const k = w?.mapId || w?.mapName;
    if (k) wildMap.set(k, w);
  }
  for (const w of incoming.wildEncounters || []) {
    const k = w?.mapId || w?.mapName;
    if (k) wildMap.set(k, w);
  }

  // 4. Merge custom C/H source files by path
  const filesMap = new Map<string, CustomSourceFile>();
  for (const f of prev.customFiles || []) {
    if (f?.path) filesMap.set(f.path, f);
  }
  for (const f of incoming.customFiles || []) {
    if (f?.path) filesMap.set(f.path, f);
  }

  // 5. Merge edited/uploaded NPC 4-direction sprites by graphicsName
  const npcMap = new Map<string, NonNullable<StudioDecompPatch['npcSprites']>[number]>();
  for (const ns of prev.npcSprites || []) {
    if (ns?.graphicsName) npcMap.set(ns.graphicsName, ns);
  }
  for (const ns of incoming.npcSprites || []) {
    if (ns?.graphicsName) npcMap.set(ns.graphicsName, ns);
  }

  // 6. Field-level merge edited Pokémon sprites by speciesMacro (front/back/icon/palettes/overworld independently!)
  const pkmnMap = new Map<string, NonNullable<StudioDecompPatch['pokemonSprites']>[number]>();
  for (const ps of prev.pokemonSprites || []) {
    if (ps?.speciesMacro) pkmnMap.set(ps.speciesMacro, ps);
  }
  for (const ps of incoming.pokemonSprites || []) {
    if (!ps?.speciesMacro) continue;
    const oldPs = pkmnMap.get(ps.speciesMacro);
    pkmnMap.set(
      ps.speciesMacro,
      oldPs
        ? {
            ...oldPs,
            ...ps,
            front: ps.front ?? oldPs.front,
            back: ps.back ?? oldPs.back,
            icon: ps.icon ?? oldPs.icon,
            normalPal: ps.normalPal ?? oldPs.normalPal,
            shinyPal: ps.shinyPal ?? oldPs.shinyPal,
            overworld: ps.overworld ?? oldPs.overworld,
            overworldNormalPal: ps.overworldNormalPal ?? oldPs.overworldNormalPal,
            overworldShinyPal: ps.overworldShinyPal ?? oldPs.overworldShinyPal,
          }
        : ps
    );
  }

  // 7. Field-level merge edited global items & custom item slots by itemMacro
  const itemsMap = new Map<string, StudioItemPatchEntry>();
  for (const it of prev.items || []) {
    if (it?.itemMacro) itemsMap.set(it.itemMacro, it);
  }
  for (const it of incoming.items || []) {
    if (!it?.itemMacro) continue;
    const oldIt = itemsMap.get(it.itemMacro);
    itemsMap.set(
      it.itemMacro,
      oldIt
        ? {
            ...oldIt,
            ...it,
            name: it.name !== undefined ? it.name : oldIt.name,
            description: it.description !== undefined ? it.description : oldIt.description,
            price: it.price !== undefined ? it.price : oldIt.price,
            pocket: it.pocket !== undefined ? it.pocket : oldIt.pocket,
            importance: it.importance !== undefined ? it.importance : oldIt.importance,
            notConsumed: it.notConsumed !== undefined ? it.notConsumed : oldIt.notConsumed,
            holdEffectName: it.holdEffectName !== undefined ? it.holdEffectName : oldIt.holdEffectName,
            holdEffectParam: it.holdEffectParam !== undefined ? it.holdEffectParam : oldIt.holdEffectParam,
            iconPixelsBase64: it.iconPixelsBase64 !== undefined ? it.iconPixelsBase64 : oldIt.iconPixelsBase64,
            iconPalette: it.iconPalette !== undefined ? it.iconPalette : oldIt.iconPalette,
            customScript: it.customScript !== undefined ? it.customScript : oldIt.customScript,
          }
        : it
    );
  }

  const itemConfigFlags =
    prev.itemConfigFlags || incoming.itemConfigFlags
      ? { ...(prev.itemConfigFlags || {}), ...(incoming.itemConfigFlags || {}) }
      : undefined;

  // 8. Merge edited trainers by macro (preserve earlier edited trainers; incoming wins on same macro)
  const trainersMap = new Map<string, EditableTrainerData>();
  for (const tr of prev.trainers || []) {
    if (tr?.macro) trainersMap.set(tr.macro, cloneTrainerForPatch(tr));
  }
  for (const tr of incoming.trainers || []) {
    if (tr?.macro) trainersMap.set(tr.macro, cloneTrainerForPatch(tr));
  }

  // 9. Field-level merge UI theme patch (preserve prior custom artwork/icons unless overwritten by incoming)
  let uiTheme: StudioUiThemePatch | undefined;
  if (incoming.uiTheme && prev.uiTheme) {
    const mergedMenuIcons: Record<string, string> = {};
    for (const [k, v] of Object.entries(prev.uiTheme.menuIcons || {})) {
      if (typeof v === 'string') mergedMenuIcons[k] = v;
    }
    for (const [k, v] of Object.entries(incoming.uiTheme.menuIcons || {})) {
      if (typeof v === 'string') mergedMenuIcons[k] = v;
    }
    uiTheme = cloneUiThemeForPatch({
      swshIconMenu:
        incoming.uiTheme.swshIconMenu !== undefined
          ? incoming.uiTheme.swshIconMenu
          : prev.uiTheme.swshIconMenu,
      dialogueStyle:
        incoming.uiTheme.dialogueStyle !== undefined
          ? incoming.uiTheme.dialogueStyle
          : prev.uiTheme.dialogueStyle,
      defaultFrame:
        incoming.uiTheme.defaultFrame !== undefined
          ? incoming.uiTheme.defaultFrame
          : prev.uiTheme.defaultFrame,
      dialogueMessageBox:
        incoming.uiTheme.dialogueMessageBox !== undefined
          ? incoming.uiTheme.dialogueMessageBox
          : prev.uiTheme.dialogueMessageBox,
      dialogueFrame1:
        incoming.uiTheme.dialogueFrame1 !== undefined
          ? incoming.uiTheme.dialogueFrame1
          : prev.uiTheme.dialogueFrame1,
      menuIconsPalette:
        incoming.uiTheme.menuIconsPalette !== undefined
          ? incoming.uiTheme.menuIconsPalette
          : prev.uiTheme.menuIconsPalette,
      menuIcons: Object.keys(mergedMenuIcons).length > 0 ? mergedMenuIcons : undefined,
    });
  } else if (incoming.uiTheme) {
    uiTheme = cloneUiThemeForPatch(incoming.uiTheme);
  } else if (prev.uiTheme) {
    uiTheme = cloneUiThemeForPatch(prev.uiTheme);
  }

  // 10. Merge starters (length-3 incoming overrides prev; otherwise preserve prev)
  const starters =
    cloneStartersForPatch(incoming.starters) ?? cloneStartersForPatch(prev.starters);

  // 11. Field-level merge edited species by speciesMacro (preserve other species; merge fields on same macro)
  const speciesEditsMap = new Map<string, EditableSpeciesPatch>();
  for (const ed of prev.speciesEdits || []) {
    if (ed?.speciesMacro) speciesEditsMap.set(ed.speciesMacro, cloneSpeciesEditForPatch(ed));
  }
  for (const ed of incoming.speciesEdits || []) {
    if (!ed?.speciesMacro) continue;
    const oldEd = speciesEditsMap.get(ed.speciesMacro);
    const nextEd = cloneSpeciesEditForPatch(ed);
    if (oldEd) {
      speciesEditsMap.set(
        ed.speciesMacro,
        cloneSpeciesEditForPatch({
          speciesMacro: ed.speciesMacro,
          file: nextEd.file !== undefined ? nextEd.file : oldEd.file,
          stats: nextEd.stats !== undefined ? nextEd.stats : oldEd.stats,
          types: nextEd.types !== undefined ? nextEd.types : oldEd.types,
          abilities: nextEd.abilities !== undefined ? nextEd.abilities : oldEd.abilities,
          catchRate: nextEd.catchRate !== undefined ? nextEd.catchRate : oldEd.catchRate,
          expYield: nextEd.expYield !== undefined ? nextEd.expYield : oldEd.expYield,
          evolutions: nextEd.evolutions !== undefined ? nextEd.evolutions : oldEd.evolutions,
          learnsetSymbol:
            nextEd.learnsetSymbol !== undefined ? nextEd.learnsetSymbol : oldEd.learnsetSymbol,
          learnsetFile:
            nextEd.learnsetFile !== undefined ? nextEd.learnsetFile : oldEd.learnsetFile,
          learnset: nextEd.learnset !== undefined ? nextEd.learnset : oldEd.learnset,
        })
      );
    } else {
      speciesEditsMap.set(ed.speciesMacro, nextEd);
    }
  }

  // 12. Field-level merge edited moves by moveMacro (preserve other moves; merge fields on same macro)
  const moveEditsMap = new Map<string, EditableMovePatch>();
  for (const me of prev.moveEdits || []) {
    if (me?.moveMacro) moveEditsMap.set(me.moveMacro, cloneMoveEditForPatch(me));
  }
  for (const me of incoming.moveEdits || []) {
    if (!me?.moveMacro) continue;
    const oldMe = moveEditsMap.get(me.moveMacro);
    const nextMe = cloneMoveEditForPatch(me);
    if (oldMe) {
      moveEditsMap.set(
        me.moveMacro,
        cloneMoveEditForPatch({
          moveMacro: me.moveMacro,
          power: nextMe.power !== undefined ? nextMe.power : oldMe.power,
          accuracy: nextMe.accuracy !== undefined ? nextMe.accuracy : oldMe.accuracy,
          pp: nextMe.pp !== undefined ? nextMe.pp : oldMe.pp,
          type: nextMe.type !== undefined ? nextMe.type : oldMe.type,
          category: nextMe.category !== undefined ? nextMe.category : oldMe.category,
        })
      );
    } else {
      moveEditsMap.set(me.moveMacro, nextMe);
    }
  }

  // 13. Merge Poké Mart shelf edits by `${mapName}::${label}` (preserve other marts; incoming wins on same mart)
  const martsMap = new Map<string, PokemartPatchEntry>();
  for (const mart of prev.marts || []) {
    if (mart?.mapName && mart?.label) {
      martsMap.set(`${mart.mapName}::${mart.label}`, cloneMartForPatch(mart));
    }
  }
  for (const mart of incoming.marts || []) {
    if (mart?.mapName && mart?.label) {
      martsMap.set(`${mart.mapName}::${mart.label}`, cloneMartForPatch(mart));
    }
  }

  // 14. Merge dialogue portraits by slotId (preserve prev other slots; incoming overwrites same slotId including explicit enabled: false)
  const portraitsMap = new Map<number, DialoguePortraitEntry>();
  for (const p of prev.dialoguePortraits || []) {
    if (p && typeof p.slotId === 'number' && Number.isFinite(p.slotId)) {
      const cloned = cloneDialoguePortrait(p);
      portraitsMap.set(cloned.slotId, cloned);
    }
  }
  for (const p of incoming.dialoguePortraits || []) {
    if (p && typeof p.slotId === 'number' && Number.isFinite(p.slotId)) {
      const cloned = cloneDialoguePortrait(p);
      portraitsMap.set(cloned.slotId, cloned);
    }
  }
  const mergedDialoguePortraits =
    portraitsMap.size > 0
      ? Array.from(portraitsMap.values()).sort((a, b) => a.slotId - b.slotId)
      : undefined;

  // 15. Merge Sun/Moon SOS Battle Chaining config (incoming replaces prev; preserve prev when incoming omits it)
  const mergedSosConfig = incoming.sosConfig
    ? sanitizeSosConfig(incoming.sosConfig)
    : prev.sosConfig
      ? sanitizeSosConfig(prev.sosConfig)
      : undefined;

  return {
    version: Math.max(prev.version || 1, incoming.version || 9),
    generatedAt: incoming.generatedAt || new Date().toISOString(),
    configFlags,
    itemConfigFlags,
    tilesets: tilesetsMap.size > 0 ? Array.from(tilesetsMap.values()) : undefined,
    maps: mapsMap.size > 0 ? Array.from(mapsMap.values()) : undefined,
    wildEncounters: wildMap.size > 0 ? Array.from(wildMap.values()) : undefined,
    customFiles: filesMap.size > 0 ? Array.from(filesMap.values()) : undefined,
    npcSprites: npcMap.size > 0 ? Array.from(npcMap.values()) : undefined,
    pokemonSprites: pkmnMap.size > 0 ? Array.from(pkmnMap.values()) : undefined,
    items: itemsMap.size > 0 ? Array.from(itemsMap.values()) : undefined,
    trainers: trainersMap.size > 0 ? Array.from(trainersMap.values()) : undefined,
    uiTheme,
    starters,
    speciesEdits: speciesEditsMap.size > 0 ? Array.from(speciesEditsMap.values()) : undefined,
    moveEdits: moveEditsMap.size > 0 ? Array.from(moveEditsMap.values()) : undefined,
    marts: martsMap.size > 0 ? Array.from(martsMap.values()) : undefined,
    dialoguePortraits: mergedDialoguePortraits,
    sosConfig: mergedSosConfig,
  };
}

