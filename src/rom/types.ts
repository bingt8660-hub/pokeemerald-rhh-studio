export interface RhhTilesetManifestItem {
  name: string;
  offset: number;
  isCompressed: boolean;
  isSecondary: boolean;
  tilesOffset: number;
  palettesOffset: number;
  metatilesOffset: number;
  attrsOffset: number;
  metatileCount: number;
  attrBytesPerEntry: number;
}

export interface RhhMapManifestItem {
  group: number;
  num: number;
  id: string;
  name: string;
  label: string;
  headerOffset: number;
}

export interface RhhMapGroupManifest {
  index: number;
  name: string;
  label: string;
  maps: RhhMapManifestItem[];
}

export interface RhhEnumItem {
  id: number;
  name: string;
}

export interface RhhItemOption {
  id: number;
  name: string;
  cn: string;
}

export interface SpeciesEntry {
  id: number;
  macro: string;
  cn: string;
  en: string;
}

export interface ItemCatalogEntry {
  id: number;
  macro: string;
  cn: string;
  en: string;
  pocket: number; // 0=ITEMS, 1=POKE_BALLS, 2=TM_HM, 3=BERRIES, 4=KEY_ITEMS
}

export interface StudioConfigFlags {
  OW_FOLLOWERS_ENABLED: boolean;
  OW_FOLLOWERS_BOBBING: boolean;
  OW_FOLLOWERS_POKEBALLS: boolean;
  OW_FOLLOWERS_WEATHER_FORMS: boolean;
  OW_FOLLOWERS_COPY_WILD_PKMN: boolean;
  OW_RUNNING_INDOORS: boolean;
  OW_TIME_OF_DAY_ENCOUNTERS: boolean;
  FNPC_ENABLE_NPC_FOLLOWERS: boolean;
  // v8.0: RHH native debug menu compile switches (include/config/debug.h)
  DEBUG_OVERWORLD_MENU?: boolean;
  DEBUG_BATTLE_MENU?: boolean;
  DEBUG_POKEMON_SPRITE_VISUALIZER?: boolean;
}

export interface StudioItemConfigFlags {
  I_REUSABLE_TMS: boolean;
  I_EXP_SHARE_GEN6: boolean;
  I_USE_EVO_HELD_ITEMS_FROM_BAG: boolean;
  I_SHINY_CHARM_ADDITIONAL_ROLLS: number;
  I_KEY_ESCAPE_ROPE_GEN8: boolean;
  I_VITAMIN_NO_CAP: boolean;
  I_REPEL_LURE_MENU: boolean;
  I_PREMIER_BALL_ANY_BALL: boolean;
  I_SELL_HALF_PRICE: boolean;
}

export interface RhhManifest {
  engine: string;
  builtAt?: string;
  romTitle: string;
  romCode: string;
  romSize: number;
  freeSpaceStart: number;
  activeConfigFlags?: StudioConfigFlags;
  activeItemConfigFlags?: Partial<StudioItemConfigFlags>;
  activeUiTheme?: Partial<StudioUiThemeConfig>;
  activeStarters?: [string, string, string];
  activeSosConfig?: import('./sosChainConfig').StudioSosConfig;
  chineseFontEnabled?: boolean;
  studioCustomItemScripts?: Record<string, string>;
  tables: {
    gMapGroupsOffset: number;
    gMapLayoutsOffset: number;
    objGfxPointersOffset: number;
    objGfxCount: number;
    objPalettesOffset: number;
    objPalettesCount: number;
    gWildMonHeadersOffset?: number;
    wildMonHeaderCount?: number;
    wildMonHeaderRefs?: number[];
    gSpeciesInfoOffset?: number;
    speciesInfoSize?: number;
    speciesInfoCount?: number;
    gMonIconPalettesOffset?: number;
    studioCustomGfxStartId?: number;
    studioCustomGfxCount?: number;
    gItemsInfoOffset?: number;
    itemInfoSize?: number;
    itemsCount?: number;
    studioCustomItemStartId?: number;
    studioCustomItemCount?: number;
    studioCustomTrainerStartId?: number;
    studioCustomTrainerCount?: number;
    gStudioSosConfigOffset?: number;
  };
  tilesets: RhhTilesetManifestItem[];
  groups: RhhMapGroupManifest[];
  constants: {
    behaviors: RhhEnumItem[];
    objectGfx: RhhEnumItem[];
    movements: RhhEnumItem[];
    weather: RhhEnumItem[];
    mapTypes: RhhEnumItem[];
    songs?: RhhEnumItem[];
    items?: RhhItemOption[];
  };
}

export interface DecompObjectMeta {
  localIdSymbol: string;
  scriptSymbol: string;
  flagSymbol: string;
  trainerTypeSymbol: string;
}

export interface DecompMapScriptsEntry {
  layoutId: string;
  objectEventsMeta: DecompObjectMeta[];
  coordEventsMeta: { varSymbol: string; scriptSymbol: string }[];
  bgEventsMeta: { scriptSymbol: string; type: string }[];
  scriptsInc: string;
}

export type DecompScriptsBundle = Record<string, DecompMapScriptsEntry>;

export interface WildMonSlot {
  minLevel: number;
  maxLevel: number;
  speciesId: number;
}

export interface WildEncounterAreaData {
  encounterRate: number;
  mons: WildMonSlot[];
}

export interface MapWildEncounters {
  land: WildEncounterAreaData | null;
  water: WildEncounterAreaData | null;
  rockSmash: WildEncounterAreaData | null;
  fishing: WildEncounterAreaData | null;
}

export type RgbColor = [number, number, number]; // 0..255 each

export interface DecodedTileset {
  name: string;
  structOffset: number;
  isSecondary: boolean;
  isFrlg: boolean;
  isCustomAllocated: boolean;
  tiles4bpp: Uint8Array;
  usedTilesCount: number;
  maxTiles: number;
  palettes: RgbColor[][];
  rawBgr555Palettes: Uint16Array;
  metatiles: Uint16Array;
  metatileAttributes: Uint32Array;
  usedMetatilesCount: number;
  maxMetatiles: number;
  callbackPtr: number;
  flagsByte0: number;
  lightPalettes: number;
  customLightColor: number;
}

export interface ObjectEventData {
  localId: number;
  graphicsId: number;
  kind: number;
  x: number;
  y: number;
  elevation: number;
  movementType: number;
  movementRangeX: number;
  movementRangeY: number;
  trainerType: number;
  trainerRangeOrBerryId: number;
  scriptPtr: number;
  flagId: number;
  // Decomp lossless symbol tracking
  origIndex?: number;
  localIdSymbol?: string;
  scriptSymbol?: string;
  flagSymbol?: string;
  trainerTypeSymbol?: string;
}

export interface WarpEventData {
  x: number;
  y: number;
  elevation: number;
  destWarpId: number;
  destMapNum: number;
  destMapGroup: number;
}

export interface CoordEventData {
  x: number;
  y: number;
  elevation: number;
  triggerVar: number;
  triggerValue: number;
  scriptPtr: number;
  origIndex?: number;
  varSymbol?: string;
  scriptSymbol?: string;
}

export interface BgEventData {
  x: number;
  y: number;
  elevation: number;
  kind: number;
  payloadU32: number;
  origIndex?: number;
  scriptSymbol?: string;
}

export interface MapConnectionData {
  direction: number;
  offset: number;
  mapGroup: number;
  mapNum: number;
}

export interface StudioNewMapMeta {
  layoutId: string;
  groupName: string;
  primaryTilesetName: string;
  regionMapSection: string;
  battleScene: string;
  requiresFlash: boolean;
  sourceMapName?: string;
}

export interface StudioNewMapPatchEntry {
  name: string;
  id: string;
  layoutId: string;
  groupName: string;
  width: number;
  height: number;
  primaryTilesetName: string;
  secondaryTilesetName: string;
  blockdataBase64: string;
  borderBase64: string;
  musicName?: string;
  weatherName?: string;
  mapTypeName?: string;
  regionMapSection?: string;
  battleScene?: string;
  requiresFlash?: boolean;
  allowCycling?: boolean;
  allowEscaping?: boolean;
  allowRunning?: boolean;
  showMapName?: boolean;
  sourceMapName?: string;
}

export interface EditableMapState {
  key: string;
  group: number;
  num: number;
  id: string;
  name: string;
  label: string;
  headerOffset: number;
  layoutOffset: number;
  width: number;
  height: number;
  borderWidth: number;
  borderHeight: number;
  isFrlg: boolean;
  music: number;
  weather: number;
  mapType: number;
  regionMapSectionId: number;
  floorNumber: number;
  nightMusic: number;
  flagsByte: number;
  battleType: number;
  mapScriptsPtr: number;
  blockdata: Uint16Array;
  border: Uint16Array;
  primaryTileset: DecodedTileset;
  secondaryTileset: DecodedTileset;
  secondaryTilesetDirty: boolean;
  objectEvents: ObjectEventData[];
  warps: WarpEventData[];
  coordEvents: CoordEventData[];
  bgEvents: BgEventData[];
  connections: MapConnectionData[];
  // Unified Decomp Script + Wild Encounters state
  scriptsInc: string | null;
  scriptsDirty: boolean;
  wildEncounters: MapWildEncounters | null;
  wildEncountersDirty: boolean;
  // v8.0: Newly created / cloned pre-sync map metadata
  isNewMap?: boolean;
  newMapMeta?: StudioNewMapMeta;
}

export interface NpcSpriteBitmap {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

export interface MapHistorySnapshot {
  description: string;
  width: number;
  height: number;
  borderWidth: number;
  borderHeight: number;
  blockdata: Uint16Array;
  border: Uint16Array;
  secondaryTileset: DecodedTileset;
  secondaryTilesetDirty: boolean;
  objectEvents: ObjectEventData[];
  warps: WarpEventData[];
  coordEvents: CoordEventData[];
  bgEvents: BgEventData[];
  connections: MapConnectionData[];
  music: number;
  weather: number;
  mapType: number;
  flagsByte: number;
  scriptsInc: string | null;
  scriptsDirty: boolean;
  wildEncounters: MapWildEncounters | null;
  wildEncountersDirty: boolean;
}

export interface CustomSourceFile {
  path: string;
  content: string;
}

export interface StudioDecompPatch {
  version: number;
  generatedAt: string;
  configFlags?: Partial<StudioConfigFlags>;
  tilesets?: {
    name: string;
    usedTilesCount: number;
    usedMetatilesCount: number;
    tiles4bppBase64: string;
    palettes: RgbColor[][];
    metatilesBase64: string;
    metatileAttributesBase64: string;
  }[];
  newMaps?: StudioNewMapPatchEntry[];
  maps?: {
    name: string;
    id: string;
    width: number;
    height: number;
    secondaryTilesetName: string;
    blockdataBase64: string;
    borderBase64: string;
    musicName?: string;
    weatherName?: string;
    mapTypeName?: string;
    allowCycling: boolean;
    allowEscaping: boolean;
    allowRunning: boolean;
    showMapName: boolean;
    connections: { direction: number; offset: number; destMapId: string }[];
    objectEvents: {
      origIndex?: number;
      localIdSymbol?: string;
      graphicsName?: string;
      x: number;
      y: number;
      elevation: number;
      movementName?: string;
      movementRangeX: number;
      movementRangeY: number;
      trainerRangeOrBerryId: number;
      scriptSymbol?: string;
      flagSymbol?: string;
      flagId: number;
    }[];
    warps: {
      x: number;
      y: number;
      elevation: number;
      destMapId: string;
      destWarpId: number;
    }[];
    coordEvents: {
      origIndex?: number;
      x: number;
      y: number;
      elevation: number;
      triggerVar: number;
      triggerValue: number;
      varSymbol?: string;
      scriptSymbol?: string;
    }[];
    bgEvents: {
      origIndex?: number;
      x: number;
      y: number;
      elevation: number;
      scriptSymbol?: string;
    }[];
    scriptsInc?: string;
  }[];
  wildEncounters?: {
    mapId: string;
    mapName: string;
    land: { encounterRate: number; mons: { minLevel: number; maxLevel: number; speciesName: string }[] } | null;
    water: { encounterRate: number; mons: { minLevel: number; maxLevel: number; speciesName: string }[] } | null;
    rockSmash: { encounterRate: number; mons: { minLevel: number; maxLevel: number; speciesName: string }[] } | null;
    fishing: { encounterRate: number; mons: { minLevel: number; maxLevel: number; speciesName: string }[] } | null;
  }[];
  customFiles?: CustomSourceFile[];
  npcSprites?: {
    graphicsName: string;
    width: number;
    height: number;
    pixelsBase64: string;
    palette: RgbColor[];
    writePalette: boolean;
  }[];
  pokemonSprites?: {
    speciesMacro: string;
    front?: { width: number; height: number; pixelsBase64: string };
    back?: { width: number; height: number; pixelsBase64: string };
    icon?: { width: number; height: number; pixelsBase64: string; palIndex: number; previewPalette?: RgbColor[] };
    normalPal?: RgbColor[];
    shinyPal?: RgbColor[];
    overworld?: { width: number; height: number; pixelsBase64: string };
    overworldNormalPal?: RgbColor[];
    overworldShinyPal?: RgbColor[];
  }[];
  itemConfigFlags?: Partial<StudioItemConfigFlags>;
  items?: StudioItemPatchEntry[];
  trainers?: EditableTrainerData[];
  uiTheme?: StudioUiThemePatch;
  starters?: [string, string, string];
  speciesEdits?: EditableSpeciesPatch[];
  moveEdits?: EditableMovePatch[];
  marts?: PokemartPatchEntry[];
  dialoguePortraits?: DialoguePortraitEntry[];
  sosConfig?: import('./sosChainConfig').StudioSosConfig;
}

export interface StudioItemPatchEntry {
  itemMacro: string;
  name?: string;
  description?: string;
  price?: number;
  pocket?: number;
  importance?: number;
  notConsumed?: boolean;
  holdEffectName?: string;
  holdEffectParam?: number;
  iconPixelsBase64?: string;
  iconPalette?: RgbColor[];
  customScript?: string;
}

export interface EditableItemData {
  itemId: number;
  itemMacro: string;
  name: string;
  description: string;
  price: number;
  pocket: number; // 0..4
  importance: number; // 0..3
  notConsumed: boolean;
  holdEffect: number;
  holdEffectParam: number;
  iconPixels: Uint8Array; // 24x24 indexed 0..15
  iconPalette: RgbColor[]; // 16 RGB colors
  customSlotNumber?: number; // 1..16 if ITEM_STUDIO_CUSTOM_N
  customScript?: string;
  // Granular dirty flags so partial edits never clobber unrelated fields in src/data/items.h
  nameDirty: boolean;
  descriptionDirty: boolean;
  priceDirty: boolean;
  pocketDirty: boolean;
  importanceDirty: boolean;
  notConsumedDirty: boolean;
  holdEffectDirty: boolean;
  iconDirty: boolean;
  scriptDirty: boolean;
}

export interface NpcSpriteSheetData {
  graphicsId: number;
  graphicsName: string;
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  width: number; // frameWidth * frameCount
  height: number; // frameHeight
  pixels: Uint8Array; // width * height indexed 0..15
  palette: RgbColor[]; // 16 RGB colors
  paletteTag: number;
  isSharedPalette: boolean;
  writePalette: boolean;
  customSlotNumber?: number; // 1..16 if OBJ_EVENT_GFX_STUDIO_CUSTOM_N
}

export interface PokemonSpriteSetData {
  speciesId: number;
  speciesMacro: string;
  front: { width: number; height: number; pixels: Uint8Array; dirty: boolean };
  back: { width: number; height: number; pixels: Uint8Array; dirty: boolean };
  icon: { width: number; height: number; pixels: Uint8Array; palIndex: number; dirty: boolean };
  normalPal: RgbColor[];
  normalPalDirty: boolean;
  shinyPal: RgbColor[];
  shinyPalDirty: boolean;
  overworld: {
    width: number;
    height: number;
    frameWidth: number;
    frameHeight: number;
    frameCount: number;
    pixels: Uint8Array;
    normalPal: RgbColor[];
    shinyPal: RgbColor[];
    dirty: boolean;
    palDirty: boolean;
  } | null;
}

// ==================== v5.0: CHINESE FONT, TRAINERS & UI THEME TYPES ====================

export interface StudioChineseCharmapData {
  version: number;
  prefix: number;
  hiStart: number;
  hiEnd: number;
  loStart: number;
  loCount: number;
  count: number;
  chars: string;
}

export interface TrainerStatSpread {
  hp?: number;
  atk?: number;
  def?: number;
  spa?: number;
  spd?: number;
  spe?: number;
}

export interface TrainerPartyMon {
  species: string;
  level: number;
  item?: string;
  ability?: string;
  nature?: string;
  shiny?: boolean;
  teraType?: string;
  ivs?: TrainerStatSpread;
  evs?: TrainerStatSpread;
  moves: string[];
}

export type TrainerCategory = 'custom' | 'gym' | 'elite4' | 'rival' | 'boss' | 'other';

export interface EditableTrainerData {
  id: number;
  macro: string;
  name: string;
  cnLabel?: string;
  trainerClass: string;
  pic: string;
  gender: 'Male' | 'Female';
  music: string;
  items: string[];
  doubleBattle: boolean;
  ai: string[];
  mugshot?: string;
  category?: TrainerCategory;
  party: TrainerPartyMon[];
}

export interface TrainersCatalogOptions {
  pics: string[];
  classes: string[];
  music: string[];
  aiFlags: string[];
  mugshots: string[];
}

export interface TrainersCatalogData {
  trainers: EditableTrainerData[];
  options: TrainersCatalogOptions;
}

export interface MoveCatalogEntry {
  macro: string;
  enName: string;
  cn?: string;
  type: string;
  power: number;
  category: string;
  pp: number;
}

export interface AbilityCatalogEntry {
  macro: string;
  enName: string;
  cn?: string;
}

export interface NatureCatalogEntry {
  en: string;
  cn: string;
  up: string | null;
  down: string | null;
}

export interface TypeCatalogEntry {
  en: string;
  cn: string;
}

export interface MovesAbilitiesCatalog {
  moves: MoveCatalogEntry[];
  abilities: AbilityCatalogEntry[];
  natures: NatureCatalogEntry[];
  types: TypeCatalogEntry[];
}

export interface StudioUiThemeConfig {
  swshIconMenu: boolean;
  dialogueStyle: number; // 0=Classic, 1=SwSh Dark Gold, 2=Emerald Neon, 3=Sky Modern
  defaultFrame: number; // 0..19
}

export interface StudioUiThemePatch extends StudioUiThemeConfig {
  dialogueMessageBox?: {
    pixelsBase64: string; // 56*16 indexed 0..15
    palette: RgbColor[]; // 16 RGB
  };
  dialogueFrame1?: {
    pixelsBase64: string; // 24*24 indexed 0..15
    palette: RgbColor[]; // 16 RGB
  };
  menuIconsPalette?: RgbColor[]; // 16 RGB shared across all 10 Start Menu icons
  menuIcons?: Record<string, string>; // key -> 16*16 indexed base64
}

export interface StudioUiDefaultIcon {
  key: string;
  label: string;
  labelZh: string;
  actionId: number;
  path: string;
  width: number;
  height: number;
  pixels: number[];
}

export interface StudioUiTextWindowMeta {
  path: string;
  width: number;
  height: number;
  tileWidth: number;
  tileHeight: number;
  tileCount: number;
  usedPaletteIndices: number[];
  defaultPalette: RgbColor[];
  pixels: number[];
}

export interface StudioUiDialoguePreset {
  id: number;
  key: string;
  name: string;
  nameZh: string;
  description: string;
  defaultFrame: number;
  previewColors: {
    bg: string;
    borderOuter: string;
    borderInner: string;
    innerTrim: string;
    text: string;
    shadow: string;
    accent: string;
  };
  messageBoxPalette: RgbColor[];
  windowFramePalette: RgbColor[];
}

export interface StudioUiDefaultsCatalog {
  version: number;
  palettePath: string;
  palette: RgbColor[];
  icons: StudioUiDefaultIcon[];
  textWindowMeta: {
    messageBox: StudioUiTextWindowMeta;
    windowFrame1: StudioUiTextWindowMeta;
  };
  dialoguePresets: StudioUiDialoguePreset[];
}

// ==================== v6.0: SPECIES / EVOLUTIONS / MOVES / STARTERS / MARTS / FLAGS ====================

export type EvolutionMethodKind = 'level' | 'item' | 'friendship' | 'trade' | 'other';

export interface SpeciesEvolutionEntry {
  method: EvolutionMethodKind;
  param: number | string;
  target: string; // SPECIES_*
  raw?: string;
}

export interface SpeciesBaseRecord {
  file: string; // e.g. gen_1_families.h
  stats: [number, number, number, number, number, number]; // [hp, atk, def, spa, spd, spe]
  types: [string, string]; // [TYPE_*, TYPE_*]
  abilities: [string, string, string]; // [ab1, ab2, hidden]
  catchRate: number;
  expYield: number;
  learnsetSymbol: string;
  learnsetFile: string;
  learnset: [number, string][]; // [level, MOVE_*]
  evolutions: SpeciesEvolutionEntry[];
}

export interface SpeciesDataCatalog {
  version: number;
  activeLearnsetFile: string;
  species: Record<string, SpeciesBaseRecord>;
}

export interface EditableSpeciesPatch {
  speciesMacro: string;
  file?: string;
  stats?: [number, number, number, number, number, number];
  types?: [string, string];
  abilities?: [string, string, string];
  catchRate?: number;
  expYield?: number;
  evolutions?: SpeciesEvolutionEntry[];
  learnsetSymbol?: string;
  learnsetFile?: string;
  learnset?: [number, string][];
}

export interface EditableMovePatch {
  moveMacro: string;
  power?: number;
  accuracy?: number;
  pp?: number;
  type?: string; // TYPE_*
  category?: 'Physical' | 'Special' | 'Status';
}

export interface PokemartEntry {
  mapName: string;
  label: string;
  titleCn: string;
  items: string[]; // ITEM_*
}

export interface PokemartPatchEntry {
  mapName: string;
  label: string;
  items: string[];
}

export interface MartsCatalogData {
  version: number;
  marts: PokemartEntry[];
}

export interface UnusedFlagEntry {
  name: string;
  id: number;
  daily?: boolean;
  reservedNote?: string;
}

export interface BadgeFlagEntry {
  name: string;
  id: number;
  cn: string;
}

export interface FlagsCatalogData {
  version: number;
  unusedFlags: UnusedFlagEntry[];
  badges: BadgeFlagEntry[];
  commonStoryFlags: BadgeFlagEntry[];
}

// ==================== v7.0: BORDERLESS DIALOGUE PORTRAIT + SPEAKER NAMEPLATE ====================

export type DialoguePortraitSide = 'left' | 'right';

export interface DialoguePortraitEntry {
  slotId: number; // 1..24 (used by `setvar VAR_0x8004, <slotId>` + `special Studio_SetDialoguePortrait`)
  enabled: boolean;
  speakerName: string; // Chinese or English speaker name displayed in nameplate UI beside portrait
  boundGraphicsId: number | null; // null = manual script trigger only; otherwise OBJ_EVENT_GFX_* numeric ID
  boundGraphicsMacro?: string; // e.g. OBJ_EVENT_GFX_MAY_NORMAL or OBJ_EVENT_GFX_STUDIO_CUSTOM_1
  // v7.1: Optional exact map + NPC localId binding (takes priority over global boundGraphicsId!)
  boundMapGroup?: number | null; // 0..254 = exact mapGroup; null/undefined = global by graphicsId
  boundMapNum?: number | null; // 0..254 = exact mapNum
  boundLocalId?: number | null; // 1..255 = exact NPC localId on that map
  boundMapLabel?: string; // Human-readable label e.g. "古辰镇 · NPC #2"
  side: DialoguePortraitSide; // 'left' (portrait left, nameplate beside right) or 'right'
  hFlip: boolean; // horizontal mirror flip
  yOffset: number; // -12..+12 px vertical offset above dialogue box
  hasPortrait: boolean;
  pixelsBase64?: string; // 64x64 = 4096 indexed 4bpp pixels (0 = transparent, 1..15 = palette)
  palette?: RgbColor[]; // 16 RGB colors (index 0 = transparent)
}

