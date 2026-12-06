import { DEFAULT_ITEM_CONFIG_FLAGS } from './itemPresets';
import { sanitizeSosConfig, type StudioSosConfig } from './sosChainConfig';
import {
  attachDecompMetadataToMap,
  cloneWildEncounters,
  RhhRomEngine,
} from './rhhRomEngine';
import type {
  BgEventData,
  CoordEventData,
  CustomSourceFile,
  DecodedTileset,
  DecompMapScriptsEntry,
  DecompScriptsBundle,
  DialoguePortraitEntry,
  DialoguePortraitSide,
  EditableItemData,
  EditableMapState,
  EditableMovePatch,
  EditableSpeciesPatch,
  EditableTrainerData,
  EvolutionMethodKind,
  MapConnectionData,
  MapWildEncounters,
  NpcSpriteSheetData,
  ObjectEventData,
  PokemartPatchEntry,
  PokemonSpriteSetData,
  RgbColor,
  RhhManifest,
  SpeciesEvolutionEntry,
  StudioConfigFlags,
  StudioItemConfigFlags,
  StudioNewMapMeta,
  StudioUiThemePatch,
  TrainerCategory,
  TrainerPartyMon,
  TrainerStatSpread,
  WarpEventData,
  WildEncounterAreaData,
  WildMonSlot,
} from './types';

export type GlobalBackupKind = 'manual' | 'auto' | 'imported';

export interface GlobalBackupSummary {
  mapsCount: number;
  tilesetsCount: number;
  scriptsCount: number;
  wildsCount: number;
  itemsCount: number;
  npcSpritesCount: number;
  pokemonSpritesCount: number;
  customFilesCount: number;
  changedConfigCount: number;
  changedItemConfigCount: number;
  trainersCount?: number;
  hasUiThemeChanges?: boolean;
  startersChanged?: boolean;
  speciesEditsCount?: number;
  moveEditsCount?: number;
  martsCount?: number;
  dialoguePortraitsCount?: number;
  hasAnyChanges: boolean;
  mapNames: string[];
}

export interface SerializedDecodedTileset {
  name: string;
  isSecondary: boolean;
  isFrlg: boolean;
  usedTilesCount: number;
  maxTiles: number;
  tiles4bppB64: string;
  palettes: RgbColor[][];
  rawBgr555PalettesB64: string;
  metatilesB64: string;
  metatileAttributesB64: string;
  usedMetatilesCount: number;
  maxMetatiles: number;
  callbackPtr: number;
  flagsByte0: number;
  lightPalettes: number;
  customLightColor: number;
}

export interface SerializedBackupMap {
  key: string;
  group: number;
  num: number;
  id: string;
  name: string;
  label: string;
  width: number;
  height: number;
  borderWidth: number;
  borderHeight: number;
  music: number;
  weather: number;
  mapType: number;
  regionMapSectionId: number;
  floorNumber: number;
  nightMusic: number;
  flagsByte: number;
  battleType: number;
  mapScriptsPtr: number;
  blockdataB64: string;
  borderB64: string;
  objectEvents: ObjectEventData[];
  warps: WarpEventData[];
  coordEvents: CoordEventData[];
  bgEvents: BgEventData[];
  connections: MapConnectionData[];
  scriptsInc: string | null;
  scriptsDirty: boolean;
  wildEncounters: MapWildEncounters | null;
  wildEncountersDirty: boolean;
  secondaryTilesetDirty: boolean;
  secondaryTilesetName?: string;
  secondaryTileset?: SerializedDecodedTileset;
  isNewMap?: boolean;
  newMapMeta?: StudioNewMapMeta;
}

export interface SerializedEditableItemData {
  itemId: number;
  itemMacro: string;
  name: string;
  description: string;
  price: number;
  pocket: number;
  importance: number;
  notConsumed: boolean;
  holdEffect: number;
  holdEffectParam: number;
  iconPixelsB64: string;
  iconPalette: RgbColor[];
  customSlotNumber?: number;
  customScript?: string;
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

export interface SerializedNpcSpriteSheetData {
  graphicsId: number;
  graphicsName: string;
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  width: number;
  height: number;
  pixelsB64: string;
  palette: RgbColor[];
  paletteTag: number;
  isSharedPalette: boolean;
  writePalette: boolean;
  customSlotNumber?: number;
}

export interface SerializedPokemonOverworldData {
  width: number;
  height: number;
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  pixelsB64: string;
  normalPal: RgbColor[];
  shinyPal: RgbColor[];
  dirty: boolean;
  palDirty: boolean;
}

export interface SerializedPokemonSpriteSetData {
  speciesId: number;
  speciesMacro: string;
  front: { width: number; height: number; pixelsB64: string; dirty: boolean };
  back: { width: number; height: number; pixelsB64: string; dirty: boolean };
  icon: { width: number; height: number; pixelsB64: string; palIndex: number; dirty: boolean };
  normalPal: RgbColor[];
  normalPalDirty: boolean;
  shinyPal: RgbColor[];
  shinyPalDirty: boolean;
  overworld: SerializedPokemonOverworldData | null;
}

export interface GlobalBackupPayload {
  maps: SerializedBackupMap[];
  items: SerializedEditableItemData[];
  npcSprites: SerializedNpcSpriteSheetData[];
  pokemonSprites: SerializedPokemonSpriteSetData[];
  configFlags: StudioConfigFlags;
  itemConfigFlags: StudioItemConfigFlags;
  customFiles: CustomSourceFile[];
  trainers?: EditableTrainerData[];
  uiTheme?: StudioUiThemePatch | null;
  starters?: [string, string, string] | null;
  speciesEdits?: EditableSpeciesPatch[];
  moveEdits?: EditableMovePatch[];
  marts?: PokemartPatchEntry[];
  dialoguePortraits?: DialoguePortraitEntry[];
  sosConfig?: StudioSosConfig | null;
}

export interface GlobalBackupSnapshot {
  format: 'rhh-studio-backup';
  version: 1;
  id: string;
  name: string;
  kind: GlobalBackupKind;
  createdAt: number;
  romSourceLabel: string;
  romCode: string;
  activeMapKey: string | null;
  activeMapLabel: string;
  approxBytes: number;
  summary: GlobalBackupSummary;
  payload: GlobalBackupPayload;
}

export interface CreateGlobalBackupArgs {
  name: string;
  kind: GlobalBackupKind;
  engine: RhhRomEngine;
  manifest: RhhManifest;
  romSourceLabel: string;
  activeMap: EditableMapState | null;
  modifiedMaps: Map<string, EditableMapState>;
  sessionTouchedMapKeys: Iterable<string>;
  configFlags: StudioConfigFlags;
  itemConfigFlags: StudioItemConfigFlags;
  customFiles: CustomSourceFile[];
  editedTrainers?: Record<string, EditableTrainerData>;
  uiTheme?: StudioUiThemePatch | null;
  starters?: [string, string, string] | null;
  editedSpecies?: Record<string, EditableSpeciesPatch>;
  editedMoves?: Record<string, EditableMovePatch>;
  editedMarts?: Record<string, PokemartPatchEntry>;
  dialoguePortraits?: Record<number, DialoguePortraitEntry>;
  sosConfig?: StudioSosConfig | null;
}

export interface RestoreGlobalBackupArgs {
  snapshot: GlobalBackupSnapshot;
  baseRomBytes: Uint8Array;
  baseManifest: RhhManifest;
  decompScripts?: DecompScriptsBundle | null;
  attachDecompMetadata?: (
    map: EditableMapState,
    decomp?: DecompMapScriptsEntry
  ) => EditableMapState;
}

export interface RestoreGlobalBackupResult {
  engine: RhhRomEngine;
  restoredMaps: Map<string, EditableMapState>;
  touchedKeys: Set<string>;
  configFlags: StudioConfigFlags;
  itemConfigFlags: StudioItemConfigFlags;
  customFiles: CustomSourceFile[];
  restoredTrainers: Record<string, EditableTrainerData>;
  restoredUiTheme: StudioUiThemePatch | null;
  restoredStarters: [string, string, string] | null;
  restoredSpeciesEdits: Record<string, EditableSpeciesPatch>;
  restoredMoveEdits: Record<string, EditableMovePatch>;
  restoredMarts: Record<string, PokemartPatchEntry>;
  restoredDialoguePortraits: Record<number, DialoguePortraitEntry>;
  restoredSosConfig: StudioSosConfig | null;
  activeMapKey: string | null;
  warnings: string[];
}

const BACKUP_FORMAT = 'rhh-studio-backup' as const;
const BACKUP_VERSION = 1 as const;
const B64_CHUNK_SIZE = 0x8000;

const MAX_BACKUP_JSON_CHARS = 25 * 1024 * 1024;
const MAX_MAPS_COUNT = 600;
const MAX_ITEMS_COUNT = 1200;
const MAX_NPC_SPRITES_COUNT = 600;
const MAX_POKEMON_SPRITES_COUNT = 1600;
const MAX_CUSTOM_FILES_COUNT = 200;
const MAX_TRAINERS_COUNT = 900;
const MAX_TRAINER_PARTY_COUNT = 6;
const MAX_TRAINER_MOVES_COUNT = 4;
const MAX_TRAINER_ITEMS_COUNT = 8;
const MAX_TRAINER_AI_COUNT = 64;
const TRAINER_MACRO_RE = /^TRAINER_[A-Z0-9_]+$/;
const VALID_TRAINER_CATEGORIES = new Set<TrainerCategory>([
  'custom',
  'gym',
  'elite4',
  'rival',
  'boss',
  'other',
]);
const UI_MESSAGE_BOX_PIXELS_LEN = 56 * 16;
const UI_FRAME1_PIXELS_LEN = 24 * 24;
const UI_MENU_ICON_PIXELS_LEN = 16 * 16;
const MAX_UI_MENU_ICONS_COUNT = 32;
const UI_MENU_ICON_KEY_RE = /^[A-Za-z0-9_]{1,32}$/;
const MAX_SPECIES_EDITS_COUNT = 1600;
const MAX_SPECIES_EVOLUTIONS_COUNT = 20;
const MAX_SPECIES_LEARNSET_COUNT = 120;
const MAX_MOVE_EDITS_COUNT = 900;
const MAX_MARTS_COUNT = 100;
const MAX_MART_ITEMS_COUNT = 32;
const MAX_DIALOGUE_PORTRAITS_COUNT = 24;
const MAX_DIALOGUE_PORTRAIT_NAME_LEN = 64;
const DIALOGUE_PORTRAIT_PIXELS_LEN = 64 * 64;
const SPECIES_MACRO_RE = /^SPECIES_[A-Z0-9_]+$/;
const MOVE_MACRO_RE = /^MOVE_[A-Z0-9_]+$/;
const TYPE_MACRO_RE = /^TYPE_[A-Z0-9_]+$/;
const ABILITY_MACRO_RE = /^ABILITY_[A-Z0-9_]+$/;
const ITEM_MACRO_RE = /^ITEM_[A-Z0-9_]+$/;
const C_IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const MART_IDENT_RE = /^[A-Za-z0-9_]{1,128}$/;
const SPECIES_FILE_RE = /^gen_\d+_families\.h$/;
const LEARNSET_FILE_RE = /^gen_[1-9]\.h$/;
const VALID_EVO_METHODS = new Set<EvolutionMethodKind>([
  'level',
  'item',
  'friendship',
  'trade',
  'other',
]);
const VALID_MOVE_CATEGORIES = new Set<'Physical' | 'Special' | 'Status'>([
  'Physical',
  'Special',
  'Status',
]);
const MAX_MAP_EVENTS_COUNT = 255;
const MAX_MAP_CONNECTIONS_COUNT = 16;
const MAX_TILESET_TILES = 640;
const MAX_TILESET_METATILES = 640;
const MAX_CONNECTION_OFFSET = 10000;
const MAX_WILD_SLOTS_PER_AREA = 32;
const CUSTOM_TILESET_NAME_RE = /^CustomTileset_0x/i;

function hasControlChars(str: string): boolean {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function validateSafeCustomFilePath(rawPath: string, idx: number): string {
  if (hasControlChars(rawPath)) {
    throw new Error(`payload.customFiles[${idx}].path 包含非法控制字符`);
  }
  const path = rawPath.trim();
  if (!path) {
    throw new Error(`payload.customFiles[${idx}].path 不能为空`);
  }
  if (path.startsWith('/') || path.includes('\\') || path.includes(':')) {
    throw new Error(`payload.customFiles[${idx}].path 不允许绝对路径、反斜杠或盘符：「${path}」`);
  }
  if (path.includes('..')) {
    throw new Error(`payload.customFiles[${idx}].path 禁止路径穿越「..」：「${path}」`);
  }
  const lowerPath = path.toLowerCase();
  if (
    lowerPath === '.git' ||
    lowerPath.startsWith('.git/') ||
    lowerPath === '.github' ||
    lowerPath.startsWith('.github/')
  ) {
    throw new Error(`payload.customFiles[${idx}].path 禁止写入受保护目录 .git / .github：「${path}」`);
  }
  const segments = path.split('/');
  for (const seg of segments) {
    const lowerSeg = seg.toLowerCase();
    if (
      lowerSeg === '' ||
      lowerSeg === '.' ||
      lowerSeg === '..' ||
      lowerSeg === '.git' ||
      lowerSeg === '.github'
    ) {
      throw new Error(`payload.customFiles[${idx}].path 包含非法路径段：「${path}」`);
    }
  }
  return path;
}

const DEFAULT_STUDIO_CONFIG_FLAGS: StudioConfigFlags = {
  OW_FOLLOWERS_ENABLED: false,
  OW_FOLLOWERS_BOBBING: true,
  OW_FOLLOWERS_POKEBALLS: true,
  OW_FOLLOWERS_WEATHER_FORMS: false,
  OW_FOLLOWERS_COPY_WILD_PKMN: false,
  OW_RUNNING_INDOORS: true,
  OW_TIME_OF_DAY_ENCOUNTERS: false,
  FNPC_ENABLE_NPC_FOLLOWERS: false,
};

const MAX_CONFIG_FLAGS_COUNT = Object.keys(DEFAULT_STUDIO_CONFIG_FLAGS).length;
const MAX_ITEM_CONFIG_FLAGS_COUNT = Object.keys(DEFAULT_ITEM_CONFIG_FLAGS).length;

// ==================== Lossless Little-Endian TypedArray Base64 Codecs ====================

export function uint8ToB64(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) return '';
  const chunks: string[] = [];
  for (let i = 0; i < bytes.byteLength; i += B64_CHUNK_SIZE) {
    const end = Math.min(bytes.byteLength, i + B64_CHUNK_SIZE);
    let part = '';
    for (let j = i; j < end; j++) {
      part += String.fromCharCode(bytes[j]);
    }
    chunks.push(part);
  }
  return btoa(chunks.join(''));
}

export function b64ToUint8(b64: string): Uint8Array {
  const cleaned = b64.replace(/\s+/g, '');
  if (cleaned.length === 0) return new Uint8Array(0);
  let bin: string;
  try {
    bin = atob(cleaned);
  } catch {
    throw new Error('Base64 二进制数据格式损坏，无法解码');
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function uint16ToB64(arr: Uint16Array): string {
  if (arr.length === 0) return '';
  const bytes = new Uint8Array(arr.length * 2);
  const dv = new DataView(bytes.buffer);
  for (let i = 0; i < arr.length; i++) {
    dv.setUint16(i * 2, arr[i], true);
  }
  return uint8ToB64(bytes);
}

export function b64ToUint16(b64: string): Uint16Array {
  const bytes = b64ToUint8(b64);
  if (bytes.byteLength % 2 !== 0) {
    throw new Error(`Uint16 Base64 数据长度异常 (${bytes.byteLength} 字节，非 2 的倍数)`);
  }
  const count = bytes.byteLength >>> 1;
  const out = new Uint16Array(count);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < count; i++) {
    out[i] = dv.getUint16(i * 2, true);
  }
  return out;
}

export function uint32ToB64(arr: Uint32Array): string {
  if (arr.length === 0) return '';
  const bytes = new Uint8Array(arr.length * 4);
  const dv = new DataView(bytes.buffer);
  for (let i = 0; i < arr.length; i++) {
    dv.setUint32(i * 4, arr[i], true);
  }
  return uint8ToB64(bytes);
}

export function b64ToUint32(b64: string): Uint32Array {
  const bytes = b64ToUint8(b64);
  if (bytes.byteLength % 4 !== 0) {
    throw new Error(`Uint32 Base64 数据长度异常 (${bytes.byteLength} 字节，非 4 的倍数)`);
  }
  const count = bytes.byteLength >>> 2;
  const out = new Uint32Array(count);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < count; i++) {
    out[i] = dv.getUint32(i * 4, true);
  }
  return out;
}

// ==================== Internal Helpers ====================

function generateBackupId(): string {
  const ts = Date.now().toString(36);
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `bkp_${ts}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `bkp_${ts}_${Math.random().toString(36).slice(2, 10)}`;
}

function formatDefaultBackupName(kind: GlobalBackupKind, createdAt: number): string {
  const d = new Date(createdAt);
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (kind === 'auto') return `自动保护快照 ${stamp}`;
  if (kind === 'imported') return `导入备份 ${stamp}`;
  return `手动备份 ${stamp}`;
}

function cloneRgbPalette(pal: RgbColor[]): RgbColor[] {
  return pal.map((c) => [c[0], c[1], c[2]] as RgbColor);
}

function serializeDecodedTileset(ts: DecodedTileset): SerializedDecodedTileset {
  return {
    name: ts.name,
    isSecondary: ts.isSecondary,
    isFrlg: ts.isFrlg,
    usedTilesCount: ts.usedTilesCount,
    maxTiles: ts.maxTiles,
    tiles4bppB64: uint8ToB64(ts.tiles4bpp),
    palettes: ts.palettes.map((row) => cloneRgbPalette(row)),
    rawBgr555PalettesB64: uint16ToB64(ts.rawBgr555Palettes),
    metatilesB64: uint16ToB64(ts.metatiles),
    metatileAttributesB64: uint32ToB64(ts.metatileAttributes),
    usedMetatilesCount: ts.usedMetatilesCount,
    maxMetatiles: ts.maxMetatiles,
    callbackPtr: ts.callbackPtr,
    flagsByte0: ts.flagsByte0,
    lightPalettes: ts.lightPalettes,
    customLightColor: ts.customLightColor,
  };
}

function deserializeDecodedTileset(
  sts: SerializedDecodedTileset,
  baseTileset: DecodedTileset,
  eng: RhhRomEngine
): DecodedTileset {
  const maxTiles = Math.max(1, Math.min(MAX_TILESET_TILES, sts.maxTiles));
  const maxMetatiles = Math.max(1, Math.min(MAX_TILESET_METATILES, sts.maxMetatiles));

  const decodedTiles = b64ToUint8(sts.tiles4bppB64);
  const tiles4bpp = new Uint8Array(maxTiles * 32);
  tiles4bpp.set(decodedTiles.subarray(0, Math.min(tiles4bpp.length, decodedTiles.length)), 0);

  const decodedRawPal = b64ToUint16(sts.rawBgr555PalettesB64);
  const rawBgr555Palettes = new Uint16Array(256);
  rawBgr555Palettes.set(
    decodedRawPal.subarray(0, Math.min(rawBgr555Palettes.length, decodedRawPal.length)),
    0
  );

  const decodedMetas = b64ToUint16(sts.metatilesB64);
  const metatiles = new Uint16Array(maxMetatiles * 8);
  metatiles.set(decodedMetas.subarray(0, Math.min(metatiles.length, decodedMetas.length)), 0);

  const decodedAttrs = b64ToUint32(sts.metatileAttributesB64);
  const metatileAttributes = new Uint32Array(maxMetatiles);
  metatileAttributes.set(
    decodedAttrs.subarray(0, Math.min(metatileAttributes.length, decodedAttrs.length)),
    0
  );

  const palettes: RgbColor[][] = Array.from({ length: 16 }, (_, p) => {
    const srcRow = sts.palettes[p] || [];
    return Array.from({ length: 16 }, (_, c) => {
      const rgb = srcRow[c];
      return rgb ? ([rgb[0], rgb[1], rgb[2]] as RgbColor) : ([0, 0, 0] as RgbColor);
    });
  });

  // Never allow synthetic CustomTileset_0x... names to survive into restored state (breaks cloud Decomp Sync)
  const trimmedName = typeof sts.name === 'string' ? sts.name.trim() : '';
  const resolvedName =
    trimmedName && !CUSTOM_TILESET_NAME_RE.test(trimmedName) ? trimmedName : baseTileset.name;

  // Always resolve callbackPtr from the target ROM's live struct Tileset (+20); never reuse stale cross-ROM sts.callbackPtr!
  const tsEntry = eng.manifest.tilesets.find((t) => t.name === resolvedName);
  let callbackPtr = 0;
  if (
    !eng.autoRelocatedTables &&
    tsEntry &&
    tsEntry.offset >= 0 &&
    tsEntry.offset + 24 <= eng.rom.length
  ) {
    const rawCb = eng.dv.getUint32(tsEntry.offset + 20, true);
    callbackPtr =
      rawCb === 0 || (rawCb >= 0x08000000 && rawCb < 0x08000000 + eng.rom.length) ? rawCb : 0;
  } else if (resolvedName === baseTileset.name) {
    callbackPtr = baseTileset.callbackPtr;
  } else {
    callbackPtr = 0;
  }

  const structOffset =
    !eng.autoRelocatedTables && tsEntry && tsEntry.offset >= 0
      ? tsEntry.offset
      : baseTileset.structOffset;

  return {
    name: resolvedName,
    structOffset,
    isSecondary: sts.isSecondary,
    isFrlg: sts.isFrlg,
    isCustomAllocated: false,
    tiles4bpp,
    usedTilesCount: Math.max(0, Math.min(maxTiles, sts.usedTilesCount)),
    maxTiles,
    palettes,
    rawBgr555Palettes,
    metatiles,
    metatileAttributes,
    usedMetatilesCount: Math.max(0, Math.min(maxMetatiles, sts.usedMetatilesCount)),
    maxMetatiles,
    callbackPtr,
    flagsByte0: sts.flagsByte0,
    lightPalettes: sts.lightPalettes,
    customLightColor: sts.customLightColor,
  };
}

function serializeEditableItem(item: EditableItemData): SerializedEditableItemData {
  return {
    itemId: item.itemId,
    itemMacro: item.itemMacro,
    name: item.name,
    description: item.description,
    price: item.price,
    pocket: item.pocket,
    importance: item.importance,
    notConsumed: item.notConsumed,
    holdEffect: item.holdEffect,
    holdEffectParam: item.holdEffectParam,
    iconPixelsB64: uint8ToB64(item.iconPixels),
    iconPalette: cloneRgbPalette(item.iconPalette),
    customSlotNumber: item.customSlotNumber,
    customScript: item.customScript,
    nameDirty: item.nameDirty,
    descriptionDirty: item.descriptionDirty,
    priceDirty: item.priceDirty,
    pocketDirty: item.pocketDirty,
    importanceDirty: item.importanceDirty,
    notConsumedDirty: item.notConsumedDirty,
    holdEffectDirty: item.holdEffectDirty,
    iconDirty: item.iconDirty,
    scriptDirty: item.scriptDirty,
  };
}

function serializeNpcSprite(sheet: NpcSpriteSheetData): SerializedNpcSpriteSheetData {
  return {
    graphicsId: sheet.graphicsId,
    graphicsName: sheet.graphicsName,
    frameWidth: sheet.frameWidth,
    frameHeight: sheet.frameHeight,
    frameCount: sheet.frameCount,
    width: sheet.width,
    height: sheet.height,
    pixelsB64: uint8ToB64(sheet.pixels),
    palette: cloneRgbPalette(sheet.palette),
    paletteTag: sheet.paletteTag,
    isSharedPalette: sheet.isSharedPalette,
    writePalette: sheet.writePalette,
    customSlotNumber: sheet.customSlotNumber,
  };
}

function serializePokemonSprite(set: PokemonSpriteSetData): SerializedPokemonSpriteSetData {
  return {
    speciesId: set.speciesId,
    speciesMacro: set.speciesMacro,
    front: {
      width: set.front.width,
      height: set.front.height,
      pixelsB64: uint8ToB64(set.front.pixels),
      dirty: set.front.dirty,
    },
    back: {
      width: set.back.width,
      height: set.back.height,
      pixelsB64: uint8ToB64(set.back.pixels),
      dirty: set.back.dirty,
    },
    icon: {
      width: set.icon.width,
      height: set.icon.height,
      pixelsB64: uint8ToB64(set.icon.pixels),
      palIndex: set.icon.palIndex,
      dirty: set.icon.dirty,
    },
    normalPal: cloneRgbPalette(set.normalPal),
    normalPalDirty: set.normalPalDirty,
    shinyPal: cloneRgbPalette(set.shinyPal),
    shinyPalDirty: set.shinyPalDirty,
    overworld: set.overworld
      ? {
          width: set.overworld.width,
          height: set.overworld.height,
          frameWidth: set.overworld.frameWidth,
          frameHeight: set.overworld.frameHeight,
          frameCount: set.overworld.frameCount,
          pixelsB64: uint8ToB64(set.overworld.pixels),
          normalPal: cloneRgbPalette(set.overworld.normalPal),
          shinyPal: cloneRgbPalette(set.overworld.shinyPal),
          dirty: set.overworld.dirty,
          palDirty: set.overworld.palDirty,
        }
      : null,
  };
}

function countChangedConfigFlags(
  configFlags: StudioConfigFlags,
  baseline?: Partial<StudioConfigFlags>
): number {
  const base: StudioConfigFlags = {
    ...DEFAULT_STUDIO_CONFIG_FLAGS,
    ...(baseline || {}),
  };
  let changed = 0;
  for (const key of Object.keys(DEFAULT_STUDIO_CONFIG_FLAGS) as (keyof StudioConfigFlags)[]) {
    if (configFlags[key] !== base[key]) changed++;
  }
  return changed;
}

function countChangedItemConfigFlags(
  itemConfigFlags: StudioItemConfigFlags,
  baseline?: Partial<StudioItemConfigFlags>
): number {
  const base: StudioItemConfigFlags = {
    ...DEFAULT_ITEM_CONFIG_FLAGS,
    ...(baseline || {}),
  };
  let changed = 0;
  for (const key of Object.keys(DEFAULT_ITEM_CONFIG_FLAGS) as (keyof StudioItemConfigFlags)[]) {
    if (itemConfigFlags[key] !== base[key]) changed++;
  }
  return changed;
}

function cloneStatSpread(spread?: TrainerStatSpread): TrainerStatSpread | undefined {
  if (!spread) return undefined;
  const out: TrainerStatSpread = {};
  if (spread.hp !== undefined) out.hp = spread.hp;
  if (spread.atk !== undefined) out.atk = spread.atk;
  if (spread.def !== undefined) out.def = spread.def;
  if (spread.spa !== undefined) out.spa = spread.spa;
  if (spread.spd !== undefined) out.spd = spread.spd;
  if (spread.spe !== undefined) out.spe = spread.spe;
  return Object.keys(out).length > 0 ? out : undefined;
}

function cloneTrainerPartyMon(mon: TrainerPartyMon): TrainerPartyMon {
  const cloned: TrainerPartyMon = {
    species: mon.species,
    level: mon.level,
    moves: Array.isArray(mon.moves) ? [...mon.moves] : [],
  };
  if (mon.item !== undefined) cloned.item = mon.item;
  if (mon.ability !== undefined) cloned.ability = mon.ability;
  if (mon.nature !== undefined) cloned.nature = mon.nature;
  if (mon.shiny !== undefined) cloned.shiny = mon.shiny;
  if (mon.teraType !== undefined) cloned.teraType = mon.teraType;
  const ivs = cloneStatSpread(mon.ivs);
  if (ivs) cloned.ivs = ivs;
  const evs = cloneStatSpread(mon.evs);
  if (evs) cloned.evs = evs;
  return cloned;
}

function cloneEditableTrainer(tr: EditableTrainerData): EditableTrainerData {
  const cloned: EditableTrainerData = {
    id: tr.id,
    macro: tr.macro,
    name: tr.name,
    trainerClass: tr.trainerClass,
    pic: tr.pic,
    gender: tr.gender === 'Female' ? 'Female' : 'Male',
    music: tr.music,
    items: Array.isArray(tr.items) ? [...tr.items] : [],
    doubleBattle: Boolean(tr.doubleBattle),
    ai: Array.isArray(tr.ai) ? [...tr.ai] : [],
    party: Array.isArray(tr.party) ? tr.party.map(cloneTrainerPartyMon) : [],
  };
  if (tr.cnLabel !== undefined) cloned.cnLabel = tr.cnLabel;
  if (tr.mugshot !== undefined) cloned.mugshot = tr.mugshot;
  if (tr.category !== undefined) cloned.category = tr.category;
  return cloned;
}

function cloneUiThemePatch(theme: StudioUiThemePatch): StudioUiThemePatch {
  const cloned: StudioUiThemePatch = {
    swshIconMenu: Boolean(theme.swshIconMenu),
    dialogueStyle: theme.dialogueStyle,
    defaultFrame: theme.defaultFrame,
  };
  if (theme.dialogueMessageBox) {
    cloned.dialogueMessageBox = {
      pixelsBase64: theme.dialogueMessageBox.pixelsBase64,
      palette: cloneRgbPalette(theme.dialogueMessageBox.palette),
    };
  }
  if (theme.dialogueFrame1) {
    cloned.dialogueFrame1 = {
      pixelsBase64: theme.dialogueFrame1.pixelsBase64,
      palette: cloneRgbPalette(theme.dialogueFrame1.palette),
    };
  }
  if (theme.menuIconsPalette) {
    cloned.menuIconsPalette = cloneRgbPalette(theme.menuIconsPalette);
  }
  if (theme.menuIcons) {
    const iconsCopy: Record<string, string> = {};
    for (const [k, v] of Object.entries(theme.menuIcons)) {
      if (typeof v === 'string') iconsCopy[k] = v;
    }
    if (Object.keys(iconsCopy).length > 0) {
      cloned.menuIcons = iconsCopy;
    }
  }
  return cloned;
}

function cloneStarters(
  starters?: [string, string, string] | null
): [string, string, string] | null {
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
  return null;
}

function cloneSpeciesEvolutionEntry(ev: SpeciesEvolutionEntry): SpeciesEvolutionEntry {
  const cloned: SpeciesEvolutionEntry = {
    method: ev.method,
    param: ev.param,
    target: ev.target,
  };
  if (ev.raw !== undefined) cloned.raw = ev.raw;
  return cloned;
}

function cloneEditableSpeciesPatch(ed: EditableSpeciesPatch): EditableSpeciesPatch {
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
    cloned.evolutions = ed.evolutions.map(cloneSpeciesEvolutionEntry);
  }
  if (ed.learnsetSymbol !== undefined) cloned.learnsetSymbol = ed.learnsetSymbol;
  if (ed.learnsetFile !== undefined) cloned.learnsetFile = ed.learnsetFile;
  if (Array.isArray(ed.learnset)) {
    cloned.learnset = ed.learnset.map(([level, move]) => [level, move] as [number, string]);
  }
  return cloned;
}

function cloneEditableMovePatch(me: EditableMovePatch): EditableMovePatch {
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

function clonePokemartPatchEntry(mart: PokemartPatchEntry): PokemartPatchEntry {
  return {
    mapName: mart.mapName,
    label: mart.label,
    items: Array.isArray(mart.items) ? [...mart.items] : [],
  };
}

function cloneDialoguePortraitEntry(p: DialoguePortraitEntry): DialoguePortraitEntry {
  const rawSlot =
    typeof p.slotId === 'number' && Number.isFinite(p.slotId) ? Math.trunc(p.slotId) : 1;
  const slotId = Math.max(1, Math.min(MAX_DIALOGUE_PORTRAITS_COUNT, rawSlot));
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
    cloned.palette = cloneRgbPalette(p.palette);
  }
  return cloned;
}

function computeSummaryFromPayload(
  payload: GlobalBackupPayload,
  changedConfigCount: number,
  changedItemConfigCount: number
): GlobalBackupSummary {
  const tilesetNames = new Set<string>();
  let scriptsCount = 0;
  let wildsCount = 0;
  const mapNames: string[] = [];

  for (const m of payload.maps) {
    mapNames.push(m.name);
    if (m.secondaryTileset) {
      tilesetNames.add(m.secondaryTileset.name);
    }
    if (m.scriptsDirty) scriptsCount++;
    if (m.wildEncountersDirty) wildsCount++;
  }

  const mapsCount = payload.maps.length;
  const tilesetsCount = tilesetNames.size;
  const itemsCount = payload.items.length;
  const npcSpritesCount = payload.npcSprites.length;
  const pokemonSpritesCount = payload.pokemonSprites.length;
  const customFilesCount = payload.customFiles.length;
  const trainersCount = Array.isArray(payload.trainers) ? payload.trainers.length : 0;
  const hasUiThemeChanges = Boolean(payload.uiTheme);
  const startersChanged = Boolean(Array.isArray(payload.starters) && payload.starters.length === 3);
  const speciesEditsCount = Array.isArray(payload.speciesEdits) ? payload.speciesEdits.length : 0;
  const moveEditsCount = Array.isArray(payload.moveEdits) ? payload.moveEdits.length : 0;
  const martsCount = Array.isArray(payload.marts) ? payload.marts.length : 0;
  const dialoguePortraitsCount = Array.isArray(payload.dialoguePortraits)
    ? payload.dialoguePortraits.filter((p) => Boolean(p && p.enabled)).length
    : 0;

  const hasAnyChanges =
    mapsCount > 0 ||
    tilesetsCount > 0 ||
    scriptsCount > 0 ||
    wildsCount > 0 ||
    itemsCount > 0 ||
    npcSpritesCount > 0 ||
    pokemonSpritesCount > 0 ||
    customFilesCount > 0 ||
    changedConfigCount > 0 ||
    changedItemConfigCount > 0 ||
    trainersCount > 0 ||
    hasUiThemeChanges ||
    startersChanged ||
    speciesEditsCount > 0 ||
    moveEditsCount > 0 ||
    martsCount > 0 ||
    dialoguePortraitsCount > 0 ||
    Boolean(payload.sosConfig);

  return {
    mapsCount,
    tilesetsCount,
    scriptsCount,
    wildsCount,
    itemsCount,
    npcSpritesCount,
    pokemonSpritesCount,
    customFilesCount,
    changedConfigCount,
    changedItemConfigCount,
    trainersCount,
    hasUiThemeChanges,
    startersChanged,
    speciesEditsCount,
    moveEditsCount,
    martsCount,
    dialoguePortraitsCount,
    hasAnyChanges,
    mapNames,
  };
}

function estimateSnapshotBytes(snapshot: GlobalBackupSnapshot): number {
  const json = JSON.stringify(snapshot);
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(json).byteLength;
  }
  return json.length;
}

// ==================== Snapshot Creation ====================

export function createGlobalBackupSnapshot(args: CreateGlobalBackupArgs): GlobalBackupSnapshot {
  const {
    name,
    kind,
    engine,
    manifest,
    romSourceLabel,
    activeMap,
    modifiedMaps,
    sessionTouchedMapKeys,
    configFlags,
    itemConfigFlags,
    customFiles,
    editedTrainers,
    uiTheme,
    starters,
    editedSpecies,
    editedMoves,
    editedMarts,
    dialoguePortraits,
    sosConfig,
  } = args;

  const createdAt = Date.now();
  const uniqueKeys = Array.from(new Set(sessionTouchedMapKeys));
  const collectedMaps: EditableMapState[] = [];

  for (const key of uniqueKeys) {
    const map = modifiedMaps.get(key) ?? (activeMap?.key === key ? activeMap : undefined);
    if (map) {
      collectedMaps.push(map);
    }
  }

  collectedMaps.sort((a, b) => (a.group !== b.group ? a.group - b.group : a.num - b.num));

  const serializedMaps: SerializedBackupMap[] = collectedMaps.map((m) => {
    const includeSecondaryTileset = m.secondaryTilesetDirty || m.secondaryTileset.isCustomAllocated;
    const rawSecName = m.secondaryTileset.name?.trim() || '';
    const secondaryTilesetName =
      rawSecName && !CUSTOM_TILESET_NAME_RE.test(rawSecName) ? rawSecName : undefined;
    return {
      key: `${m.group}:${m.num}`,
      group: m.group,
      num: m.num,
      id: m.id,
      name: m.name,
      label: m.label,
      width: m.width,
      height: m.height,
      borderWidth: m.borderWidth,
      borderHeight: m.borderHeight,
      music: m.music,
      weather: m.weather,
      mapType: m.mapType,
      regionMapSectionId: m.regionMapSectionId,
      floorNumber: m.floorNumber,
      nightMusic: m.nightMusic,
      flagsByte: m.flagsByte,
      battleType: m.battleType,
      mapScriptsPtr: m.mapScriptsPtr,
      blockdataB64: uint16ToB64(m.blockdata),
      borderB64: uint16ToB64(m.border),
      objectEvents: m.objectEvents.map((e) => ({ ...e })),
      warps: m.warps.map((w) => ({ ...w })),
      coordEvents: m.coordEvents.map((c) => ({ ...c })),
      bgEvents: m.bgEvents.map((b) => ({ ...b })),
      connections: m.connections.map((c) => ({ ...c })),
      scriptsInc: m.scriptsInc,
      scriptsDirty: m.scriptsDirty,
      wildEncounters: cloneWildEncounters(m.wildEncounters),
      wildEncountersDirty: m.wildEncountersDirty,
      secondaryTilesetDirty: includeSecondaryTileset,
      secondaryTilesetName,
      secondaryTileset: includeSecondaryTileset
        ? serializeDecodedTileset(m.secondaryTileset)
        : undefined,
      ...(m.isNewMap && m.newMapMeta
        ? { isNewMap: true, newMapMeta: { ...m.newMapMeta } }
        : {}),
    };
  });

  const serializedItems: SerializedEditableItemData[] = Array.from(engine.editedItems.values())
    .sort((a, b) => a.itemId - b.itemId)
    .map(serializeEditableItem);

  const serializedNpcSprites: SerializedNpcSpriteSheetData[] = Array.from(
    engine.editedNpcSprites.values()
  )
    .sort((a, b) => a.graphicsId - b.graphicsId)
    .map(serializeNpcSprite);

  const serializedPokemonSprites: SerializedPokemonSpriteSetData[] = Array.from(
    engine.editedPokemonSprites.values()
  )
    .sort((a, b) => a.speciesId - b.speciesId)
    .map(serializePokemonSprite);

  const clonedConfigFlags: StudioConfigFlags = {
    ...DEFAULT_STUDIO_CONFIG_FLAGS,
    ...configFlags,
  };
  const clonedItemConfigFlags: StudioItemConfigFlags = {
    ...DEFAULT_ITEM_CONFIG_FLAGS,
    ...itemConfigFlags,
  };
  const clonedCustomFiles: CustomSourceFile[] = customFiles.map((cf) => ({
    path: cf.path,
    content: cf.content,
  }));

  const serializedTrainers: EditableTrainerData[] = editedTrainers
    ? Object.values(editedTrainers)
        .filter((tr): tr is EditableTrainerData => Boolean(tr && tr.macro))
        .sort((a, b) => a.id - b.id || a.macro.localeCompare(b.macro))
        .map(cloneEditableTrainer)
    : [];

  const serializedUiTheme: StudioUiThemePatch | null = uiTheme
    ? cloneUiThemePatch(uiTheme)
    : null;

  const serializedStarters: [string, string, string] | null = cloneStarters(starters);

  const serializedSpeciesEdits: EditableSpeciesPatch[] = editedSpecies
    ? Object.values(editedSpecies)
        .filter((ed): ed is EditableSpeciesPatch => Boolean(ed && ed.speciesMacro))
        .sort((a, b) => a.speciesMacro.localeCompare(b.speciesMacro))
        .map(cloneEditableSpeciesPatch)
    : [];

  const serializedMoveEdits: EditableMovePatch[] = editedMoves
    ? Object.values(editedMoves)
        .filter((me): me is EditableMovePatch => Boolean(me && me.moveMacro))
        .sort((a, b) => a.moveMacro.localeCompare(b.moveMacro))
        .map(cloneEditableMovePatch)
    : [];

  const serializedMarts: PokemartPatchEntry[] = editedMarts
    ? Object.values(editedMarts)
        .filter((mart): mart is PokemartPatchEntry => Boolean(mart && mart.mapName && mart.label))
        .sort((a, b) => a.mapName.localeCompare(b.mapName) || a.label.localeCompare(b.label))
        .map(clonePokemartPatchEntry)
    : [];

  const dialoguePortraitMap = new Map<number, DialoguePortraitEntry>();
  if (dialoguePortraits) {
    for (const p of Object.values(dialoguePortraits)) {
      if (
        p &&
        p.enabled &&
        typeof p.slotId === 'number' &&
        Number.isInteger(p.slotId) &&
        p.slotId >= 1 &&
        p.slotId <= MAX_DIALOGUE_PORTRAITS_COUNT
      ) {
        dialoguePortraitMap.set(p.slotId, cloneDialoguePortraitEntry(p));
      }
    }
  }
  const serializedDialoguePortraits: DialoguePortraitEntry[] = Array.from(
    dialoguePortraitMap.values()
  ).sort((a, b) => a.slotId - b.slotId);

  const payload: GlobalBackupPayload = {
    maps: serializedMaps,
    items: serializedItems,
    npcSprites: serializedNpcSprites,
    pokemonSprites: serializedPokemonSprites,
    configFlags: clonedConfigFlags,
    itemConfigFlags: clonedItemConfigFlags,
    customFiles: clonedCustomFiles,
    ...(serializedTrainers.length > 0 ? { trainers: serializedTrainers } : {}),
    ...(serializedUiTheme ? { uiTheme: serializedUiTheme } : {}),
    ...(serializedStarters ? { starters: serializedStarters } : {}),
    ...(serializedSpeciesEdits.length > 0 ? { speciesEdits: serializedSpeciesEdits } : {}),
    ...(serializedMoveEdits.length > 0 ? { moveEdits: serializedMoveEdits } : {}),
    ...(serializedMarts.length > 0 ? { marts: serializedMarts } : {}),
    ...(serializedDialoguePortraits.length > 0
      ? { dialoguePortraits: serializedDialoguePortraits }
      : {}),
    ...(sosConfig ? { sosConfig: sanitizeSosConfig(sosConfig) } : {}),
  };

  const changedConfigCount = countChangedConfigFlags(
    clonedConfigFlags,
    manifest.activeConfigFlags
  );
  const changedItemConfigCount = countChangedItemConfigFlags(
    clonedItemConfigFlags,
    manifest.activeItemConfigFlags
  );
  const summary = computeSummaryFromPayload(payload, changedConfigCount, changedItemConfigCount);

  const romCode = engine.getRomHeaderInfo().code || manifest.romCode || 'BPEE';
  const cleanName = name.trim() || formatDefaultBackupName(kind, createdAt);

  const snapshot: GlobalBackupSnapshot = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    id: generateBackupId(),
    name: cleanName,
    kind,
    createdAt,
    romSourceLabel: romSourceLabel || 'RHH ROM',
    romCode,
    activeMapKey: activeMap ? activeMap.key : null,
    activeMapLabel: activeMap ? activeMap.label || activeMap.name : '',
    approxBytes: 0,
    summary,
    payload,
  };

  snapshot.approxBytes = estimateSnapshotBytes(snapshot);
  return snapshot;
}

// ==================== Strict JSON Validation & Import Normalization ====================

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asFiniteInt(v: unknown, fieldLabel: string, min?: number, max?: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new Error(`备份字段「${fieldLabel}」缺失或不是有效数字`);
  }
  const n = Math.trunc(v);
  if (min !== undefined && n < min) {
    throw new Error(`备份字段「${fieldLabel}」数值过小 (${n} < ${min})`);
  }
  if (max !== undefined && n > max) {
    throw new Error(`备份字段「${fieldLabel}」数值越界 (${n} > ${max})`);
  }
  return n;
}

function asString(v: unknown, fieldLabel: string): string {
  if (typeof v !== 'string') {
    throw new Error(`备份字段「${fieldLabel}」缺失或不是字符串`);
  }
  return v;
}

function asBoolean(v: unknown, fallback = false): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function normalizeRgbColor(raw: unknown): RgbColor {
  if (
    Array.isArray(raw) &&
    raw.length >= 3 &&
    typeof raw[0] === 'number' &&
    typeof raw[1] === 'number' &&
    typeof raw[2] === 'number' &&
    Number.isFinite(raw[0]) &&
    Number.isFinite(raw[1]) &&
    Number.isFinite(raw[2])
  ) {
    return [
      Math.max(0, Math.min(255, Math.round(raw[0]))),
      Math.max(0, Math.min(255, Math.round(raw[1]))),
      Math.max(0, Math.min(255, Math.round(raw[2]))),
    ];
  }
  return [0, 0, 0];
}

function validatePalette16(raw: unknown, label: string): RgbColor[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(`${label}的 16 色调色板数据缺失或格式损坏`);
  }
  return Array.from({ length: 16 }, (_, i) => normalizeRgbColor(raw[i]));
}

function validateTilesetPalettes(raw: unknown, label: string): RgbColor[][] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(`${label}的图块集调色板数据缺失或格式损坏`);
  }
  return Array.from({ length: 16 }, (_, p) => {
    const row = Array.isArray(raw[p]) ? raw[p] : [];
    return Array.from({ length: 16 }, (_, c) => normalizeRgbColor(row[c]));
  });
}

function validateWildArea(raw: unknown, label: string): WildEncounterAreaData | null {
  if (raw === null || raw === undefined) return null;
  if (!isPlainObject(raw)) {
    throw new Error(`${label}野生遇敌配置损坏（应为对象或 null）`);
  }
  const encounterRate = asFiniteInt(raw.encounterRate, `${label}遇敌率`, 0, 255);
  if (!Array.isArray(raw.mons)) {
    throw new Error(`${label}野生宝可梦列表缺失`);
  }
  if (raw.mons.length > MAX_WILD_SLOTS_PER_AREA) {
    throw new Error(
      `${label}野生宝可梦槽位数量超限（${raw.mons.length} > ${MAX_WILD_SLOTS_PER_AREA}）`
    );
  }
  const mons: WildMonSlot[] = raw.mons.map((entry, idx) => {
    if (!isPlainObject(entry)) {
      throw new Error(`${label}第 ${idx + 1} 个野生宝可梦槽位格式损坏`);
    }
    return {
      minLevel: asFiniteInt(entry.minLevel, `${label}槽位#${idx + 1}.minLevel`, 0, 255),
      maxLevel: asFiniteInt(entry.maxLevel, `${label}槽位#${idx + 1}.maxLevel`, 0, 255),
      speciesId: asFiniteInt(entry.speciesId, `${label}槽位#${idx + 1}.speciesId`, 0, 0xffff),
    };
  });
  return { encounterRate, mons };
}

function validateWildEncounters(raw: unknown, mapLabel: string): MapWildEncounters | null {
  if (raw === null || raw === undefined) return null;
  if (!isPlainObject(raw)) {
    throw new Error(`地图「${mapLabel}」的野生遇敌数据损坏`);
  }
  return {
    land: validateWildArea(raw.land, `地图「${mapLabel}」草地`),
    water: validateWildArea(raw.water, `地图「${mapLabel}」水面`),
    rockSmash: validateWildArea(raw.rockSmash, `地图「${mapLabel}」碎岩`),
    fishing: validateWildArea(raw.fishing, `地图「${mapLabel}」钓鱼`),
  };
}

function validateSerializedTileset(raw: unknown, mapLabel: string): SerializedDecodedTileset {
  if (!isPlainObject(raw)) {
    throw new Error(`地图「${mapLabel}」的自定义副图块集格式损坏`);
  }
  const name = asString(raw.name, `地图「${mapLabel}」图块集名称`);
  const maxTiles = asFiniteInt(raw.maxTiles, `地图「${mapLabel}」maxTiles`, 1, MAX_TILESET_TILES);
  const maxMetatiles = asFiniteInt(
    raw.maxMetatiles,
    `地图「${mapLabel}」maxMetatiles`,
    1,
    MAX_TILESET_METATILES
  );
  const usedTilesCount = asFiniteInt(
    raw.usedTilesCount,
    `地图「${mapLabel}」usedTilesCount`,
    0,
    maxTiles
  );
  const usedMetatilesCount = asFiniteInt(
    raw.usedMetatilesCount,
    `地图「${mapLabel}」usedMetatilesCount`,
    0,
    maxMetatiles
  );

  const tiles4bppB64 = asString(raw.tiles4bppB64, `地图「${mapLabel}」tiles4bppB64`);
  const rawBgr555PalettesB64 = asString(
    raw.rawBgr555PalettesB64,
    `地图「${mapLabel}」rawBgr555PalettesB64`
  );
  const metatilesB64 = asString(raw.metatilesB64, `地图「${mapLabel}」metatilesB64`);
  const metatileAttributesB64 = asString(
    raw.metatileAttributesB64,
    `地图「${mapLabel}」metatileAttributesB64`
  );

  // Verify Base64 binary streams decode cleanly AND satisfy strict GBA tileset byte bounds
  const decodedTiles = b64ToUint8(tiles4bppB64);
  const minTilesBytes = usedTilesCount * 32;
  const maxTilesBytes = Math.max(maxTiles, MAX_TILESET_TILES) * 32;
  if (decodedTiles.byteLength < minTilesBytes || decodedTiles.byteLength > maxTilesBytes) {
    throw new Error(
      `地图「${mapLabel}」副图块集瓦片字节数异常（${decodedTiles.byteLength} 字节，合法范围 ${minTilesBytes}..${maxTilesBytes}）`
    );
  }

  const decodedRawPal = b64ToUint16(rawBgr555PalettesB64);
  if (decodedRawPal.byteLength < 32 || decodedRawPal.byteLength > 512) {
    throw new Error(
      `地图「${mapLabel}」副图块集 BGR555 调色板字节数异常（${decodedRawPal.byteLength} 字节，合法范围 32..512）`
    );
  }

  const decodedMetas = b64ToUint16(metatilesB64);
  const minMetasBytes = usedMetatilesCount * 16;
  const maxMetasBytes = MAX_TILESET_METATILES * 16;
  if (decodedMetas.byteLength < minMetasBytes || decodedMetas.byteLength > maxMetasBytes) {
    throw new Error(
      `地图「${mapLabel}」副图块集 Metatile 字节数异常（${decodedMetas.byteLength} 字节，合法范围 ${minMetasBytes}..${maxMetasBytes}）`
    );
  }

  const decodedAttrs = b64ToUint32(metatileAttributesB64);
  const minAttrsBytes = usedMetatilesCount * 4;
  const maxAttrsBytes = MAX_TILESET_METATILES * 4;
  if (decodedAttrs.byteLength < minAttrsBytes || decodedAttrs.byteLength > maxAttrsBytes) {
    throw new Error(
      `地图「${mapLabel}」副图块集 Metatile 属性字节数异常（${decodedAttrs.byteLength} 字节，合法范围 ${minAttrsBytes}..${maxAttrsBytes}）`
    );
  }

  return {
    name,
    isSecondary: asBoolean(raw.isSecondary, true),
    isFrlg: asBoolean(raw.isFrlg, false),
    usedTilesCount,
    maxTiles,
    tiles4bppB64,
    palettes: validateTilesetPalettes(raw.palettes, `地图「${mapLabel}」`),
    rawBgr555PalettesB64,
    metatilesB64,
    metatileAttributesB64,
    usedMetatilesCount,
    maxMetatiles,
    callbackPtr: typeof raw.callbackPtr === 'number' && Number.isFinite(raw.callbackPtr) ? raw.callbackPtr >>> 0 : 0,
    flagsByte0: typeof raw.flagsByte0 === 'number' && Number.isFinite(raw.flagsByte0) ? raw.flagsByte0 & 0xff : 0,
    lightPalettes:
      typeof raw.lightPalettes === 'number' && Number.isFinite(raw.lightPalettes)
        ? raw.lightPalettes & 0xff
        : 0,
    customLightColor:
      typeof raw.customLightColor === 'number' && Number.isFinite(raw.customLightColor)
        ? raw.customLightColor & 0xff
        : 0,
  };
}

function validateSerializedMap(raw: unknown, idx: number): SerializedBackupMap {
  if (!isPlainObject(raw)) {
    throw new Error(`payload.maps[${idx}] 格式无效，期望为地图对象`);
  }
  const group = asFiniteInt(raw.group, `maps[${idx}].group`, 0, 255);
  const num = asFiniteInt(raw.num, `maps[${idx}].num`, 0, 255);
  // Always normalize key to canonical `${group}:${num}`
  const key = `${group}:${num}`;
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name : `Map_${group}_${num}`;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id : `MAP_${group}_${num}`;
  const label = typeof raw.label === 'string' && raw.label.trim() ? raw.label : name;

  const width = asFiniteInt(raw.width, `地图「${label}」width`, 1, 256);
  const height = asFiniteInt(raw.height, `地图「${label}」height`, 1, 256);
  const borderWidth = asFiniteInt(raw.borderWidth, `地图「${label}」borderWidth`, 1, 64);
  const borderHeight = asFiniteInt(raw.borderHeight, `地图「${label}」borderHeight`, 1, 64);

  const blockdataB64 = asString(raw.blockdataB64, `地图「${label}」blockdataB64`);
  const borderB64 = asString(raw.borderB64, `地图「${label}」borderB64`);

  const decodedBlocks = b64ToUint16(blockdataB64);
  if (decodedBlocks.length !== width * height) {
    throw new Error(
      `地图「${label}」地形数据长度不匹配（期望 ${width * height} 格，实际 ${decodedBlocks.length} 格）`
    );
  }
  const decodedBorder = b64ToUint16(borderB64);
  if (decodedBorder.length !== borderWidth * borderHeight) {
    throw new Error(
      `地图「${label}」边界数据长度不匹配（期望 ${borderWidth * borderHeight} 格，实际 ${decodedBorder.length} 格）`
    );
  }

  if (!Array.isArray(raw.objectEvents)) {
    throw new Error(`地图「${label}」缺少 objectEvents 数组`);
  }
  if (raw.objectEvents.length > MAX_MAP_EVENTS_COUNT) {
    throw new Error(
      `地图「${label}」objectEvents 数量超限（${raw.objectEvents.length} > ${MAX_MAP_EVENTS_COUNT}）`
    );
  }
  if (!Array.isArray(raw.warps)) {
    throw new Error(`地图「${label}」缺少 warps 数组`);
  }
  if (raw.warps.length > MAX_MAP_EVENTS_COUNT) {
    throw new Error(
      `地图「${label}」warps 数量超限（${raw.warps.length} > ${MAX_MAP_EVENTS_COUNT}）`
    );
  }
  if (!Array.isArray(raw.coordEvents)) {
    throw new Error(`地图「${label}」缺少 coordEvents 数组`);
  }
  if (raw.coordEvents.length > MAX_MAP_EVENTS_COUNT) {
    throw new Error(
      `地图「${label}」coordEvents 数量超限（${raw.coordEvents.length} > ${MAX_MAP_EVENTS_COUNT}）`
    );
  }
  if (!Array.isArray(raw.bgEvents)) {
    throw new Error(`地图「${label}」缺少 bgEvents 数组`);
  }
  if (raw.bgEvents.length > MAX_MAP_EVENTS_COUNT) {
    throw new Error(
      `地图「${label}」bgEvents 数量超限（${raw.bgEvents.length} > ${MAX_MAP_EVENTS_COUNT}）`
    );
  }
  if (!Array.isArray(raw.connections)) {
    throw new Error(`地图「${label}」缺少 connections 数组`);
  }
  if (raw.connections.length > MAX_MAP_CONNECTIONS_COUNT) {
    throw new Error(
      `地图「${label}」connections 数量超限（${raw.connections.length} > ${MAX_MAP_CONNECTIONS_COUNT}）`
    );
  }

  const objectEvents: ObjectEventData[] = raw.objectEvents.map((e, eIdx) => {
    if (!isPlainObject(e)) {
      throw new Error(`地图「${label}」第 ${eIdx + 1} 个 NPC/物体事件格式损坏`);
    }
    return {
      localId: asFiniteInt(e.localId, `地图「${label}」objectEvents[${eIdx}].localId`, 0, 255),
      graphicsId: asFiniteInt(e.graphicsId, `地图「${label}」objectEvents[${eIdx}].graphicsId`, 0, 0xffff),
      kind: asFiniteInt(e.kind ?? 0, `地图「${label}」objectEvents[${eIdx}].kind`, 0, 255),
      x: asFiniteInt(e.x, `地图「${label}」objectEvents[${eIdx}].x`, -32768, 32767),
      y: asFiniteInt(e.y, `地图「${label}」objectEvents[${eIdx}].y`, -32768, 32767),
      elevation: asFiniteInt(e.elevation ?? 3, `地图「${label}」objectEvents[${eIdx}].elevation`, 0, 255),
      movementType: asFiniteInt(e.movementType ?? 0, `地图「${label}」objectEvents[${eIdx}].movementType`, 0, 255),
      movementRangeX: asFiniteInt(e.movementRangeX ?? 0, `地图「${label}」objectEvents[${eIdx}].movementRangeX`, 0, 15),
      movementRangeY: asFiniteInt(e.movementRangeY ?? 0, `地图「${label}」objectEvents[${eIdx}].movementRangeY`, 0, 15),
      trainerType: asFiniteInt(e.trainerType ?? 0, `地图「${label}」objectEvents[${eIdx}].trainerType`, 0, 0xffff),
      trainerRangeOrBerryId: asFiniteInt(
        e.trainerRangeOrBerryId ?? 0,
        `地图「${label}」objectEvents[${eIdx}].trainerRangeOrBerryId`,
        0,
        0xffff
      ),
      scriptPtr: typeof e.scriptPtr === 'number' && Number.isFinite(e.scriptPtr) ? e.scriptPtr >>> 0 : 0,
      flagId: asFiniteInt(e.flagId ?? 0, `地图「${label}」objectEvents[${eIdx}].flagId`, 0, 0xffff),
      origIndex: typeof e.origIndex === 'number' && Number.isFinite(e.origIndex) ? Math.trunc(e.origIndex) : undefined,
      localIdSymbol: typeof e.localIdSymbol === 'string' ? e.localIdSymbol : undefined,
      scriptSymbol: typeof e.scriptSymbol === 'string' ? e.scriptSymbol : undefined,
      flagSymbol: typeof e.flagSymbol === 'string' ? e.flagSymbol : undefined,
      trainerTypeSymbol: typeof e.trainerTypeSymbol === 'string' ? e.trainerTypeSymbol : undefined,
    };
  });

  const warps: WarpEventData[] = raw.warps.map((w, wIdx) => {
    if (!isPlainObject(w)) {
      throw new Error(`地图「${label}」第 ${wIdx + 1} 个传送点格式损坏`);
    }
    return {
      x: asFiniteInt(w.x, `地图「${label}」warps[${wIdx}].x`, -32768, 32767),
      y: asFiniteInt(w.y, `地图「${label}」warps[${wIdx}].y`, -32768, 32767),
      elevation: asFiniteInt(w.elevation ?? 0, `地图「${label}」warps[${wIdx}].elevation`, 0, 255),
      destWarpId: asFiniteInt(w.destWarpId ?? 0, `地图「${label}」warps[${wIdx}].destWarpId`, 0, 255),
      destMapNum: asFiniteInt(w.destMapNum ?? 0, `地图「${label}」warps[${wIdx}].destMapNum`, 0, 255),
      destMapGroup: asFiniteInt(w.destMapGroup ?? 0, `地图「${label}」warps[${wIdx}].destMapGroup`, 0, 255),
    };
  });

  const coordEvents: CoordEventData[] = raw.coordEvents.map((c, cIdx) => {
    if (!isPlainObject(c)) {
      throw new Error(`地图「${label}」第 ${cIdx + 1} 个触发格格式损坏`);
    }
    return {
      x: asFiniteInt(c.x, `地图「${label}」coordEvents[${cIdx}].x`, -32768, 32767),
      y: asFiniteInt(c.y, `地图「${label}」coordEvents[${cIdx}].y`, -32768, 32767),
      elevation: asFiniteInt(c.elevation ?? 0, `地图「${label}」coordEvents[${cIdx}].elevation`, 0, 255),
      triggerVar: asFiniteInt(c.triggerVar ?? 0, `地图「${label}」coordEvents[${cIdx}].triggerVar`, 0, 0xffff),
      triggerValue: asFiniteInt(c.triggerValue ?? 0, `地图「${label}」coordEvents[${cIdx}].triggerValue`, 0, 0xffff),
      scriptPtr: typeof c.scriptPtr === 'number' && Number.isFinite(c.scriptPtr) ? c.scriptPtr >>> 0 : 0,
      origIndex: typeof c.origIndex === 'number' && Number.isFinite(c.origIndex) ? Math.trunc(c.origIndex) : undefined,
      varSymbol: typeof c.varSymbol === 'string' ? c.varSymbol : undefined,
      scriptSymbol: typeof c.scriptSymbol === 'string' ? c.scriptSymbol : undefined,
    };
  });

  const bgEvents: BgEventData[] = raw.bgEvents.map((b, bIdx) => {
    if (!isPlainObject(b)) {
      throw new Error(`地图「${label}」第 ${bIdx + 1} 个调查点格式损坏`);
    }
    return {
      x: asFiniteInt(b.x, `地图「${label}」bgEvents[${bIdx}].x`, 0, 0xffff),
      y: asFiniteInt(b.y, `地图「${label}」bgEvents[${bIdx}].y`, 0, 0xffff),
      elevation: asFiniteInt(b.elevation ?? 0, `地图「${label}」bgEvents[${bIdx}].elevation`, 0, 255),
      kind: asFiniteInt(b.kind ?? 0, `地图「${label}」bgEvents[${bIdx}].kind`, 0, 255),
      payloadU32: typeof b.payloadU32 === 'number' && Number.isFinite(b.payloadU32) ? b.payloadU32 >>> 0 : 0,
      origIndex: typeof b.origIndex === 'number' && Number.isFinite(b.origIndex) ? Math.trunc(b.origIndex) : undefined,
      scriptSymbol: typeof b.scriptSymbol === 'string' ? b.scriptSymbol : undefined,
    };
  });

  const connections: MapConnectionData[] = raw.connections.map((cn, cnIdx) => {
    if (!isPlainObject(cn)) {
      throw new Error(`地图「${label}」第 ${cnIdx + 1} 个地图连接格式损坏`);
    }
    return {
      direction: asFiniteInt(cn.direction, `地图「${label}」connections[${cnIdx}].direction`, 0, 255),
      offset: asFiniteInt(
        cn.offset ?? 0,
        `地图「${label}」connections[${cnIdx}].offset`,
        -MAX_CONNECTION_OFFSET,
        MAX_CONNECTION_OFFSET
      ),
      mapGroup: asFiniteInt(cn.mapGroup ?? 0, `地图「${label}」connections[${cnIdx}].mapGroup`, 0, 255),
      mapNum: asFiniteInt(cn.mapNum ?? 0, `地图「${label}」connections[${cnIdx}].mapNum`, 0, 255),
    };
  });

  const secondaryTileset =
    raw.secondaryTileset !== undefined && raw.secondaryTileset !== null
      ? validateSerializedTileset(raw.secondaryTileset, label)
      : undefined;

  const rawSecTsName =
    typeof raw.secondaryTilesetName === 'string' ? raw.secondaryTilesetName.trim() : '';
  const secondaryTilesetName =
    rawSecTsName && !CUSTOM_TILESET_NAME_RE.test(rawSecTsName) ? rawSecTsName : undefined;

  return {
    key,
    group,
    num,
    id,
    name,
    label,
    width,
    height,
    borderWidth,
    borderHeight,
    music: asFiniteInt(raw.music ?? 0, `地图「${label}」music`, 0, 0xffff),
    weather: asFiniteInt(raw.weather ?? 0, `地图「${label}」weather`, 0, 255),
    mapType: asFiniteInt(raw.mapType ?? 0, `地图「${label}」mapType`, 0, 255),
    regionMapSectionId: asFiniteInt(raw.regionMapSectionId ?? 0, `地图「${label}」regionMapSectionId`, 0, 255),
    floorNumber: asFiniteInt(raw.floorNumber ?? 0, `地图「${label}」floorNumber`, -128, 127),
    nightMusic: asFiniteInt(raw.nightMusic ?? 0, `地图「${label}」nightMusic`, 0, 0xffff),
    flagsByte: asFiniteInt(raw.flagsByte ?? 0, `地图「${label}」flagsByte`, 0, 255),
    battleType: asFiniteInt(raw.battleType ?? 0, `地图「${label}」battleType`, 0, 255),
    mapScriptsPtr:
      typeof raw.mapScriptsPtr === 'number' && Number.isFinite(raw.mapScriptsPtr)
        ? raw.mapScriptsPtr >>> 0
        : 0,
    blockdataB64,
    borderB64,
    objectEvents,
    warps,
    coordEvents,
    bgEvents,
    connections,
    scriptsInc: typeof raw.scriptsInc === 'string' ? raw.scriptsInc : null,
    scriptsDirty: asBoolean(raw.scriptsDirty, false),
    wildEncounters: validateWildEncounters(raw.wildEncounters, label),
    wildEncountersDirty: asBoolean(raw.wildEncountersDirty, false),
    secondaryTilesetDirty: Boolean(secondaryTileset) || asBoolean(raw.secondaryTilesetDirty, false),
    secondaryTilesetName,
    secondaryTileset,
    ...(raw.isNewMap === true && isPlainObject(raw.newMapMeta)
      ? {
          isNewMap: true,
          newMapMeta: {
            layoutId: asString(raw.newMapMeta.layoutId, `新建地图「${label}」layoutId`).slice(0, 64),
            groupName: asString(raw.newMapMeta.groupName, `新建地图「${label}」groupName`).slice(0, 64),
            primaryTilesetName: asString(
              raw.newMapMeta.primaryTilesetName,
              `新建地图「${label}」primaryTilesetName`
            ).slice(0, 64),
            regionMapSection:
              typeof raw.newMapMeta.regionMapSection === 'string' && raw.newMapMeta.regionMapSection.trim()
                ? raw.newMapMeta.regionMapSection.trim().slice(0, 64)
                : 'MAPSEC_LITTLEROOT_TOWN',
            battleScene:
              typeof raw.newMapMeta.battleScene === 'string' && raw.newMapMeta.battleScene.trim()
                ? raw.newMapMeta.battleScene.trim().slice(0, 64)
                : 'MAP_BATTLE_SCENE_NORMAL',
            requiresFlash: asBoolean(raw.newMapMeta.requiresFlash, false),
            ...(typeof raw.newMapMeta.sourceMapName === 'string' && raw.newMapMeta.sourceMapName.trim()
              ? { sourceMapName: raw.newMapMeta.sourceMapName.trim().slice(0, 64) }
              : {}),
          },
        }
      : {}),
  };
}

function validateSerializedItem(raw: unknown, idx: number): SerializedEditableItemData {
  if (!isPlainObject(raw)) {
    throw new Error(`payload.items[${idx}] 格式无效，期望为道具对象`);
  }
  const itemId = asFiniteInt(raw.itemId, `items[${idx}].itemId`, 0, 0xffff);
  const itemMacro = asString(raw.itemMacro, `items[${idx}].itemMacro`);
  const iconPixelsB64 = asString(raw.iconPixelsB64, `道具「${itemMacro}」iconPixelsB64`);
  const decodedIcon = b64ToUint8(iconPixelsB64);
  if (decodedIcon.length !== 24 * 24) {
    throw new Error(
      `道具「${itemMacro}」图标像素尺寸损坏（期望 576 字节，实际 ${decodedIcon.length} 字节）`
    );
  }

  return {
    itemId,
    itemMacro,
    name: typeof raw.name === 'string' ? raw.name : itemMacro,
    description: typeof raw.description === 'string' ? raw.description : '',
    price: asFiniteInt(raw.price ?? 0, `道具「${itemMacro}」price`, 0, 999999),
    pocket: asFiniteInt(raw.pocket ?? 0, `道具「${itemMacro}」pocket`, 0, 31),
    importance: asFiniteInt(raw.importance ?? 0, `道具「${itemMacro}」importance`, 0, 3),
    notConsumed: asBoolean(raw.notConsumed, false),
    holdEffect: asFiniteInt(raw.holdEffect ?? 0, `道具「${itemMacro}」holdEffect`, 0, 255),
    holdEffectParam: asFiniteInt(raw.holdEffectParam ?? 0, `道具「${itemMacro}」holdEffectParam`, 0, 255),
    iconPixelsB64,
    iconPalette: validatePalette16(raw.iconPalette, `道具「${itemMacro}」`),
    customSlotNumber:
      typeof raw.customSlotNumber === 'number' && Number.isFinite(raw.customSlotNumber)
        ? Math.max(1, Math.min(16, Math.trunc(raw.customSlotNumber)))
        : undefined,
    customScript: typeof raw.customScript === 'string' ? raw.customScript : undefined,
    nameDirty: asBoolean(raw.nameDirty, false),
    descriptionDirty: asBoolean(raw.descriptionDirty, false),
    priceDirty: asBoolean(raw.priceDirty, false),
    pocketDirty: asBoolean(raw.pocketDirty, false),
    importanceDirty: asBoolean(raw.importanceDirty, false),
    notConsumedDirty: asBoolean(raw.notConsumedDirty, false),
    holdEffectDirty: asBoolean(raw.holdEffectDirty, false),
    iconDirty: asBoolean(raw.iconDirty, false),
    scriptDirty: asBoolean(raw.scriptDirty, false),
  };
}

function validateSerializedNpcSprite(raw: unknown, idx: number): SerializedNpcSpriteSheetData {
  if (!isPlainObject(raw)) {
    throw new Error(`payload.npcSprites[${idx}] 格式无效，期望为 NPC 贴图对象`);
  }
  const graphicsId = asFiniteInt(raw.graphicsId, `npcSprites[${idx}].graphicsId`, 0, 0xffff);
  const graphicsName = asString(raw.graphicsName, `npcSprites[${idx}].graphicsName`);
  const frameWidth = asFiniteInt(raw.frameWidth, `NPC贴图「${graphicsName}」frameWidth`, 8, 128);
  const frameHeight = asFiniteInt(raw.frameHeight, `NPC贴图「${graphicsName}」frameHeight`, 8, 128);
  if (frameWidth % 8 !== 0 || frameHeight % 8 !== 0) {
    throw new Error(
      `NPC 贴图「${graphicsName}」单帧尺寸必须为 8 像素对齐（实际 ${frameWidth}x${frameHeight}）`
    );
  }
  const frameCount = asFiniteInt(raw.frameCount, `NPC贴图「${graphicsName}」frameCount`, 1, 64);
  const width = asFiniteInt(raw.width, `NPC贴图「${graphicsName}」width`, 8, 4096);
  const height = asFiniteInt(raw.height, `NPC贴图「${graphicsName}」height`, 8, 128);
  if (width !== frameWidth * frameCount || height !== frameHeight) {
    throw new Error(
      `NPC 贴图「${graphicsName}」画布尺寸与帧规格不一致（期望 ${frameWidth * frameCount}x${frameHeight}，实际 ${width}x${height}）`
    );
  }
  const pixelsB64 = asString(raw.pixelsB64, `NPC贴图「${graphicsName}」pixelsB64`);
  const decoded = b64ToUint8(pixelsB64);
  if (decoded.length !== width * height) {
    throw new Error(
      `NPC 贴图「${graphicsName}」像素尺寸不匹配（期望 ${width * height} 字节，实际 ${decoded.length} 字节）`
    );
  }

  return {
    graphicsId,
    graphicsName,
    frameWidth,
    frameHeight,
    frameCount,
    width,
    height,
    pixelsB64,
    palette: validatePalette16(raw.palette, `NPC贴图「${graphicsName}」`),
    paletteTag: asFiniteInt(raw.paletteTag ?? 0, `NPC贴图「${graphicsName}」paletteTag`, 0, 0xffff),
    isSharedPalette: asBoolean(raw.isSharedPalette, false),
    writePalette: asBoolean(raw.writePalette, false),
    customSlotNumber:
      typeof raw.customSlotNumber === 'number' && Number.isFinite(raw.customSlotNumber)
        ? Math.max(1, Math.min(16, Math.trunc(raw.customSlotNumber)))
        : undefined,
  };
}

function validateSerializedPokemonSprite(
  raw: unknown,
  idx: number
): SerializedPokemonSpriteSetData {
  if (!isPlainObject(raw)) {
    throw new Error(`payload.pokemonSprites[${idx}] 格式无效，期望为宝可梦贴图对象`);
  }
  const speciesId = asFiniteInt(raw.speciesId, `pokemonSprites[${idx}].speciesId`, 1, 0xffff);
  const speciesMacro = asString(raw.speciesMacro, `pokemonSprites[${idx}].speciesMacro`);

  if (!isPlainObject(raw.front)) {
    throw new Error(`宝可梦「${speciesMacro}」缺少正面图 front 数据`);
  }
  if (!isPlainObject(raw.back)) {
    throw new Error(`宝可梦「${speciesMacro}」缺少背面图 back 数据`);
  }
  if (!isPlainObject(raw.icon)) {
    throw new Error(`宝可梦「${speciesMacro}」缺少队伍图标 icon 数据`);
  }

  const frontW = asFiniteInt(raw.front.width, `宝可梦「${speciesMacro}」front.width`, 8, 256);
  const frontH = asFiniteInt(raw.front.height, `宝可梦「${speciesMacro}」front.height`, 8, 256);
  if (frontW % 8 !== 0 || frontH % 8 !== 0) {
    throw new Error(`宝可梦「${speciesMacro}」正面图尺寸必须为 8 像素对齐（${frontW}x${frontH}）`);
  }
  const frontB64 = asString(raw.front.pixelsB64, `宝可梦「${speciesMacro}」front.pixelsB64`);
  if (b64ToUint8(frontB64).length !== frontW * frontH) {
    throw new Error(`宝可梦「${speciesMacro}」正面图像素大小损坏`);
  }

  const backW = asFiniteInt(raw.back.width, `宝可梦「${speciesMacro}」back.width`, 8, 256);
  const backH = asFiniteInt(raw.back.height, `宝可梦「${speciesMacro}」back.height`, 8, 256);
  if (backW % 8 !== 0 || backH % 8 !== 0) {
    throw new Error(`宝可梦「${speciesMacro}」背面图尺寸必须为 8 像素对齐（${backW}x${backH}）`);
  }
  const backB64 = asString(raw.back.pixelsB64, `宝可梦「${speciesMacro}」back.pixelsB64`);
  if (b64ToUint8(backB64).length !== backW * backH) {
    throw new Error(`宝可梦「${speciesMacro}」背面图像素大小损坏`);
  }

  const iconW = asFiniteInt(raw.icon.width, `宝可梦「${speciesMacro}」icon.width`, 8, 256);
  const iconH = asFiniteInt(raw.icon.height, `宝可梦「${speciesMacro}」icon.height`, 8, 256);
  if (iconW !== 32 || iconH !== 64) {
    throw new Error(`宝可梦「${speciesMacro}」队伍图标尺寸必须为 32x64（实际 ${iconW}x${iconH}）`);
  }
  const iconB64 = asString(raw.icon.pixelsB64, `宝可梦「${speciesMacro}」icon.pixelsB64`);
  if (b64ToUint8(iconB64).length !== 2048) {
    throw new Error(`宝可梦「${speciesMacro}」队伍图标像素大小损坏（期望 2048 字节）`);
  }

  let overworld: SerializedPokemonOverworldData | null = null;
  if (raw.overworld !== null && raw.overworld !== undefined) {
    if (!isPlainObject(raw.overworld)) {
      throw new Error(`宝可梦「${speciesMacro}」跟随大地图贴图 overworld 格式损坏`);
    }
    const owFw = asFiniteInt(raw.overworld.frameWidth, `宝可梦「${speciesMacro}」overworld.frameWidth`, 8, 128);
    const owFh = asFiniteInt(raw.overworld.frameHeight, `宝可梦「${speciesMacro}」overworld.frameHeight`, 8, 128);
    if (owFw % 8 !== 0 || owFh % 8 !== 0) {
      throw new Error(
        `宝可梦「${speciesMacro}」跟随贴图单帧尺寸必须为 8 像素对齐（${owFw}x${owFh}）`
      );
    }
    const owFc = asFiniteInt(raw.overworld.frameCount, `宝可梦「${speciesMacro}」overworld.frameCount`, 1, 64);
    const owW = asFiniteInt(raw.overworld.width, `宝可梦「${speciesMacro}」overworld.width`, 8, 4096);
    const owH = asFiniteInt(raw.overworld.height, `宝可梦「${speciesMacro}」overworld.height`, 8, 256);
    if (owW !== owFw * owFc || owH !== owFh) {
      throw new Error(
        `宝可梦「${speciesMacro}」跟随贴图画布尺寸与帧规格不一致（期望 ${owFw * owFc}x${owFh}，实际 ${owW}x${owH}）`
      );
    }
    const owB64 = asString(raw.overworld.pixelsB64, `宝可梦「${speciesMacro}」overworld.pixelsB64`);
    if (b64ToUint8(owB64).length !== owW * owH) {
      throw new Error(`宝可梦「${speciesMacro}」跟随贴图像素大小损坏`);
    }
    overworld = {
      width: owW,
      height: owH,
      frameWidth: owFw,
      frameHeight: owFh,
      frameCount: owFc,
      pixelsB64: owB64,
      normalPal: validatePalette16(raw.overworld.normalPal, `宝可梦「${speciesMacro}」跟随常规`),
      shinyPal: validatePalette16(raw.overworld.shinyPal, `宝可梦「${speciesMacro}」跟随闪光`),
      dirty: asBoolean(raw.overworld.dirty, false),
      palDirty: asBoolean(raw.overworld.palDirty, false),
    };
  }

  return {
    speciesId,
    speciesMacro,
    front: {
      width: frontW,
      height: frontH,
      pixelsB64: frontB64,
      dirty: asBoolean(raw.front.dirty, false),
    },
    back: {
      width: backW,
      height: backH,
      pixelsB64: backB64,
      dirty: asBoolean(raw.back.dirty, false),
    },
    icon: {
      width: iconW,
      height: iconH,
      pixelsB64: iconB64,
      palIndex: asFiniteInt(raw.icon.palIndex ?? 0, `宝可梦「${speciesMacro}」icon.palIndex`, 0, 7),
      dirty: asBoolean(raw.icon.dirty, false),
    },
    normalPal: validatePalette16(raw.normalPal, `宝可梦「${speciesMacro}」常规`),
    normalPalDirty: asBoolean(raw.normalPalDirty, false),
    shinyPal: validatePalette16(raw.shinyPal, `宝可梦「${speciesMacro}」闪光`),
    shinyPalDirty: asBoolean(raw.shinyPalDirty, false),
    overworld,
  };
}

function validateConfigFlags(raw: unknown): StudioConfigFlags {
  if (!isPlainObject(raw)) {
    throw new Error('备份文件缺少或损坏了 payload.configFlags 全局特性开关');
  }
  return {
    OW_FOLLOWERS_ENABLED: asBoolean(
      raw.OW_FOLLOWERS_ENABLED,
      DEFAULT_STUDIO_CONFIG_FLAGS.OW_FOLLOWERS_ENABLED
    ),
    OW_FOLLOWERS_BOBBING: asBoolean(
      raw.OW_FOLLOWERS_BOBBING,
      DEFAULT_STUDIO_CONFIG_FLAGS.OW_FOLLOWERS_BOBBING
    ),
    OW_FOLLOWERS_POKEBALLS: asBoolean(
      raw.OW_FOLLOWERS_POKEBALLS,
      DEFAULT_STUDIO_CONFIG_FLAGS.OW_FOLLOWERS_POKEBALLS
    ),
    OW_FOLLOWERS_WEATHER_FORMS: asBoolean(
      raw.OW_FOLLOWERS_WEATHER_FORMS,
      DEFAULT_STUDIO_CONFIG_FLAGS.OW_FOLLOWERS_WEATHER_FORMS
    ),
    OW_FOLLOWERS_COPY_WILD_PKMN: asBoolean(
      raw.OW_FOLLOWERS_COPY_WILD_PKMN,
      DEFAULT_STUDIO_CONFIG_FLAGS.OW_FOLLOWERS_COPY_WILD_PKMN
    ),
    OW_RUNNING_INDOORS: asBoolean(
      raw.OW_RUNNING_INDOORS,
      DEFAULT_STUDIO_CONFIG_FLAGS.OW_RUNNING_INDOORS
    ),
    OW_TIME_OF_DAY_ENCOUNTERS: asBoolean(
      raw.OW_TIME_OF_DAY_ENCOUNTERS,
      DEFAULT_STUDIO_CONFIG_FLAGS.OW_TIME_OF_DAY_ENCOUNTERS
    ),
    FNPC_ENABLE_NPC_FOLLOWERS: asBoolean(
      raw.FNPC_ENABLE_NPC_FOLLOWERS,
      DEFAULT_STUDIO_CONFIG_FLAGS.FNPC_ENABLE_NPC_FOLLOWERS
    ),
    ...(typeof raw.DEBUG_OVERWORLD_MENU === 'boolean'
      ? { DEBUG_OVERWORLD_MENU: raw.DEBUG_OVERWORLD_MENU }
      : {}),
    ...(typeof raw.DEBUG_BATTLE_MENU === 'boolean'
      ? { DEBUG_BATTLE_MENU: raw.DEBUG_BATTLE_MENU }
      : {}),
    ...(typeof raw.DEBUG_POKEMON_SPRITE_VISUALIZER === 'boolean'
      ? { DEBUG_POKEMON_SPRITE_VISUALIZER: raw.DEBUG_POKEMON_SPRITE_VISUALIZER }
      : {}),
  };
}

function validateItemConfigFlags(raw: unknown): StudioItemConfigFlags {
  if (!isPlainObject(raw)) {
    throw new Error('备份文件缺少或损坏了 payload.itemConfigFlags 全局道具规则');
  }
  const rolls =
    typeof raw.I_SHINY_CHARM_ADDITIONAL_ROLLS === 'number' &&
    Number.isFinite(raw.I_SHINY_CHARM_ADDITIONAL_ROLLS)
      ? Math.max(0, Math.min(20, Math.trunc(raw.I_SHINY_CHARM_ADDITIONAL_ROLLS)))
      : DEFAULT_ITEM_CONFIG_FLAGS.I_SHINY_CHARM_ADDITIONAL_ROLLS;

  return {
    I_REUSABLE_TMS: asBoolean(raw.I_REUSABLE_TMS, DEFAULT_ITEM_CONFIG_FLAGS.I_REUSABLE_TMS),
    I_EXP_SHARE_GEN6: asBoolean(raw.I_EXP_SHARE_GEN6, DEFAULT_ITEM_CONFIG_FLAGS.I_EXP_SHARE_GEN6),
    I_USE_EVO_HELD_ITEMS_FROM_BAG: asBoolean(
      raw.I_USE_EVO_HELD_ITEMS_FROM_BAG,
      DEFAULT_ITEM_CONFIG_FLAGS.I_USE_EVO_HELD_ITEMS_FROM_BAG
    ),
    I_SHINY_CHARM_ADDITIONAL_ROLLS: rolls,
    I_KEY_ESCAPE_ROPE_GEN8: asBoolean(
      raw.I_KEY_ESCAPE_ROPE_GEN8,
      DEFAULT_ITEM_CONFIG_FLAGS.I_KEY_ESCAPE_ROPE_GEN8
    ),
    I_VITAMIN_NO_CAP: asBoolean(raw.I_VITAMIN_NO_CAP, DEFAULT_ITEM_CONFIG_FLAGS.I_VITAMIN_NO_CAP),
    I_REPEL_LURE_MENU: asBoolean(
      raw.I_REPEL_LURE_MENU,
      DEFAULT_ITEM_CONFIG_FLAGS.I_REPEL_LURE_MENU
    ),
    I_PREMIER_BALL_ANY_BALL: asBoolean(
      raw.I_PREMIER_BALL_ANY_BALL,
      DEFAULT_ITEM_CONFIG_FLAGS.I_PREMIER_BALL_ANY_BALL
    ),
    I_SELL_HALF_PRICE: asBoolean(
      raw.I_SELL_HALF_PRICE,
      DEFAULT_ITEM_CONFIG_FLAGS.I_SELL_HALF_PRICE
    ),
  };
}

function validateCustomFiles(raw: unknown): CustomSourceFile[] {
  if (!Array.isArray(raw)) {
    throw new Error('备份文件 payload.customFiles 格式损坏（应为数组）');
  }
  if (raw.length > MAX_CUSTOM_FILES_COUNT) {
    throw new Error(
      `备份文件自定义源码数量超限（${raw.length} > ${MAX_CUSTOM_FILES_COUNT}）`
    );
  }
  return raw.map((f, idx) => {
    if (!isPlainObject(f)) {
      throw new Error(`payload.customFiles[${idx}] 格式无效`);
    }
    const rawPath = asString(f.path, `customFiles[${idx}].path`);
    const path = validateSafeCustomFilePath(rawPath, idx);
    const content = asString(f.content, `customFiles[${idx}].content`);
    return { path, content };
  });
}

function validateStatSpread(
  raw: unknown,
  label: string,
  min: number,
  max: number
): TrainerStatSpread | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isPlainObject(raw)) {
    throw new Error(`${label} 数值面板格式损坏（应为对象）`);
  }
  const out: TrainerStatSpread = {};
  const keys: (keyof TrainerStatSpread)[] = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  for (const k of keys) {
    if (raw[k] !== undefined) {
      out[k] = asFiniteInt(raw[k], `${label}.${k}`, min, max);
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function validateTrainerPartyMon(
  raw: unknown,
  trainerLabel: string,
  idx: number
): TrainerPartyMon {
  if (!isPlainObject(raw)) {
    throw new Error(`训练家「${trainerLabel}」第 ${idx + 1} 只宝可梦数据格式损坏`);
  }
  const species = asString(raw.species, `训练家「${trainerLabel}」party[${idx}].species`).trim();
  if (!species) {
    throw new Error(`训练家「${trainerLabel}」第 ${idx + 1} 只宝可梦 species 不能为空`);
  }
  const level = asFiniteInt(raw.level, `训练家「${trainerLabel}」party[${idx}].level`, 1, 100);

  let moves: string[] = [];
  if (raw.moves !== undefined && raw.moves !== null) {
    if (!Array.isArray(raw.moves)) {
      throw new Error(`训练家「${trainerLabel}」第 ${idx + 1} 只宝可梦招式列表损坏（应为数组）`);
    }
    if (raw.moves.length > MAX_TRAINER_MOVES_COUNT) {
      throw new Error(
        `训练家「${trainerLabel}」第 ${idx + 1} 只宝可梦招式数量超限（${raw.moves.length} > ${MAX_TRAINER_MOVES_COUNT}）`
      );
    }
    moves = raw.moves.map((mv, mIdx) =>
      asString(mv, `训练家「${trainerLabel}」party[${idx}].moves[${mIdx}]`)
    );
  }

  const mon: TrainerPartyMon = { species, level, moves };
  if (raw.item !== undefined && raw.item !== null) {
    const val = asString(raw.item, `训练家「${trainerLabel}」party[${idx}].item`);
    if (val) mon.item = val;
  }
  if (raw.ability !== undefined && raw.ability !== null) {
    const val = asString(raw.ability, `训练家「${trainerLabel}」party[${idx}].ability`);
    if (val) mon.ability = val;
  }
  if (raw.nature !== undefined && raw.nature !== null) {
    const val = asString(raw.nature, `训练家「${trainerLabel}」party[${idx}].nature`);
    if (val) mon.nature = val;
  }
  if (raw.teraType !== undefined && raw.teraType !== null) {
    const val = asString(raw.teraType, `训练家「${trainerLabel}」party[${idx}].teraType`);
    if (val) mon.teraType = val;
  }
  if (raw.shiny !== undefined && raw.shiny !== null) {
    mon.shiny = asBoolean(raw.shiny, false);
  }
  const ivs = validateStatSpread(raw.ivs, `训练家「${trainerLabel}」party[${idx}].ivs`, 0, 31);
  if (ivs) mon.ivs = ivs;
  const evs = validateStatSpread(raw.evs, `训练家「${trainerLabel}」party[${idx}].evs`, 0, 255);
  if (evs) mon.evs = evs;
  return mon;
}

function validateEditableTrainer(raw: unknown, idx: number): EditableTrainerData {
  if (!isPlainObject(raw)) {
    throw new Error(`payload.trainers[${idx}] 格式无效，期望为训练家对象`);
  }
  const id = asFiniteInt(raw.id, `trainers[${idx}].id`, 0, 0xffff);
  const macro = asString(raw.macro, `trainers[${idx}].macro`).trim();
  if (!TRAINER_MACRO_RE.test(macro)) {
    throw new Error(
      `payload.trainers[${idx}].macro 非法训练家宏名：「${macro}」（必须以 TRAINER_ 开头且仅含大写字母/数字/下划线）`
    );
  }
  const name = asString(raw.name, `训练家「${macro}」name`);
  const trainerClass = asString(raw.trainerClass, `训练家「${macro}」trainerClass`);
  const pic = asString(raw.pic, `训练家「${macro}」pic`);
  if (raw.gender !== 'Male' && raw.gender !== 'Female') {
    throw new Error(`训练家「${macro}」gender 字段无效（期望 Male 或 Female）`);
  }
  const gender: 'Male' | 'Female' = raw.gender;
  const music = asString(raw.music, `训练家「${macro}」music`);

  let items: string[] = [];
  if (raw.items !== undefined && raw.items !== null) {
    if (!Array.isArray(raw.items)) {
      throw new Error(`训练家「${macro}」items 字段格式损坏（应为数组）`);
    }
    if (raw.items.length > MAX_TRAINER_ITEMS_COUNT) {
      throw new Error(
        `训练家「${macro}」携带道具数量超限（${raw.items.length} > ${MAX_TRAINER_ITEMS_COUNT}）`
      );
    }
    items = raw.items.map((it, itIdx) => asString(it, `训练家「${macro}」items[${itIdx}]`));
  }

  let ai: string[] = [];
  if (raw.ai !== undefined && raw.ai !== null) {
    if (!Array.isArray(raw.ai)) {
      throw new Error(`训练家「${macro}」ai 标志列表格式损坏（应为数组）`);
    }
    if (raw.ai.length > MAX_TRAINER_AI_COUNT) {
      throw new Error(
        `训练家「${macro}」ai 标志数量超限（${raw.ai.length} > ${MAX_TRAINER_AI_COUNT}）`
      );
    }
    ai = raw.ai.map((flag, fIdx) => asString(flag, `训练家「${macro}」ai[${fIdx}]`));
  }

  if (!Array.isArray(raw.party)) {
    throw new Error(`训练家「${macro}」缺少 party 宝可梦队伍数组`);
  }
  if (raw.party.length > MAX_TRAINER_PARTY_COUNT) {
    throw new Error(
      `训练家「${macro}」队伍宝可梦数量超限（${raw.party.length} > ${MAX_TRAINER_PARTY_COUNT}）`
    );
  }
  const party = raw.party.map((mon, mIdx) => validateTrainerPartyMon(mon, macro, mIdx));

  const trainer: EditableTrainerData = {
    id,
    macro,
    name,
    trainerClass,
    pic,
    gender,
    music,
    items,
    doubleBattle: asBoolean(raw.doubleBattle, false),
    ai,
    party,
  };
  if (typeof raw.cnLabel === 'string') trainer.cnLabel = raw.cnLabel;
  if (typeof raw.mugshot === 'string') trainer.mugshot = raw.mugshot;
  if (
    typeof raw.category === 'string' &&
    VALID_TRAINER_CATEGORIES.has(raw.category as TrainerCategory)
  ) {
    trainer.category = raw.category as TrainerCategory;
  }
  return trainer;
}

function validateTrainersArray(raw: unknown): EditableTrainerData[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) {
    throw new Error('备份文件 payload.trainers 格式损坏（应为数组）');
  }
  if (raw.length > MAX_TRAINERS_COUNT) {
    throw new Error(`备份文件训练家数量超过上限（${raw.length} > ${MAX_TRAINERS_COUNT}）`);
  }
  const seenMacros = new Set<string>();
  const out: EditableTrainerData[] = [];
  for (let i = 0; i < raw.length; i++) {
    const tr = validateEditableTrainer(raw[i], i);
    if (seenMacros.has(tr.macro)) {
      throw new Error(`备份文件包含重复的训练家条目 (${tr.macro})，文件可能已被篡改或损坏`);
    }
    seenMacros.add(tr.macro);
    out.push(tr);
  }
  return out;
}

function validateUiThemePatch(raw: unknown): StudioUiThemePatch | null {
  if (raw === undefined || raw === null) return null;
  if (!isPlainObject(raw)) {
    throw new Error('备份文件 payload.uiTheme 格式损坏（应为对象或 null）');
  }
  const patch: StudioUiThemePatch = {
    swshIconMenu: asBoolean(raw.swshIconMenu, false),
    dialogueStyle: asFiniteInt(raw.dialogueStyle ?? 0, 'uiTheme.dialogueStyle', 0, 15),
    defaultFrame: asFiniteInt(raw.defaultFrame ?? 0, 'uiTheme.defaultFrame', 0, 19),
  };

  if (raw.dialogueMessageBox !== undefined && raw.dialogueMessageBox !== null) {
    if (!isPlainObject(raw.dialogueMessageBox)) {
      throw new Error('备份文件 uiTheme.dialogueMessageBox 格式损坏');
    }
    const pixelsBase64 = asString(
      raw.dialogueMessageBox.pixelsBase64,
      'uiTheme.dialogueMessageBox.pixelsBase64'
    );
    const decoded = b64ToUint8(pixelsBase64);
    if (decoded.length !== UI_MESSAGE_BOX_PIXELS_LEN) {
      throw new Error(
        `UI 对话框底图像素尺寸损坏（期望 56×16 = ${UI_MESSAGE_BOX_PIXELS_LEN} 字节，实际 ${decoded.length} 字节）`
      );
    }
    patch.dialogueMessageBox = {
      pixelsBase64,
      palette: validatePalette16(raw.dialogueMessageBox.palette, 'UI 对话框底图'),
    };
  }

  if (raw.dialogueFrame1 !== undefined && raw.dialogueFrame1 !== null) {
    if (!isPlainObject(raw.dialogueFrame1)) {
      throw new Error('备份文件 uiTheme.dialogueFrame1 格式损坏');
    }
    const pixelsBase64 = asString(
      raw.dialogueFrame1.pixelsBase64,
      'uiTheme.dialogueFrame1.pixelsBase64'
    );
    const decoded = b64ToUint8(pixelsBase64);
    if (decoded.length !== UI_FRAME1_PIXELS_LEN) {
      throw new Error(
        `UI 对话框边框像素尺寸损坏（期望 24×24 = ${UI_FRAME1_PIXELS_LEN} 字节，实际 ${decoded.length} 字节）`
      );
    }
    patch.dialogueFrame1 = {
      pixelsBase64,
      palette: validatePalette16(raw.dialogueFrame1.palette, 'UI 对话框边框'),
    };
  }

  if (raw.menuIconsPalette !== undefined && raw.menuIconsPalette !== null) {
    patch.menuIconsPalette = validatePalette16(raw.menuIconsPalette, 'UI 开始菜单图标');
  }

  if (raw.menuIcons !== undefined && raw.menuIcons !== null) {
    if (!isPlainObject(raw.menuIcons)) {
      throw new Error('备份文件 uiTheme.menuIcons 格式损坏（应为键值对对象）');
    }
    const entries = Object.entries(raw.menuIcons);
    if (entries.length > MAX_UI_MENU_ICONS_COUNT) {
      throw new Error(
        `UI 开始菜单自定义图标数量超限（${entries.length} > ${MAX_UI_MENU_ICONS_COUNT}）`
      );
    }
    const menuIcons: Record<string, string> = {};
    for (const [key, val] of entries) {
      if (!UI_MENU_ICON_KEY_RE.test(key)) {
        throw new Error(`UI 菜单图标键名非法：「${key}」`);
      }
      const b64 = asString(val, `uiTheme.menuIcons.${key}`);
      const decoded = b64ToUint8(b64);
      if (decoded.length !== UI_MENU_ICON_PIXELS_LEN) {
        throw new Error(
          `UI 菜单图标「${key}」像素尺寸损坏（期望 16×16 = ${UI_MENU_ICON_PIXELS_LEN} 字节，实际 ${decoded.length} 字节）`
        );
      }
      menuIcons[key] = b64;
    }
    if (Object.keys(menuIcons).length > 0) {
      patch.menuIcons = menuIcons;
    }
  }

  return patch;
}

function validateStarters(raw: unknown): [string, string, string] | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw) || raw.length !== 3) {
    throw new Error('备份文件 payload.starters 格式损坏（期望为长度 3 的御三家宝可梦数组）');
  }
  const out: string[] = [];
  for (let i = 0; i < 3; i++) {
    const sp = asString(raw[i], `starters[${i}]`).trim();
    if (!SPECIES_MACRO_RE.test(sp) || sp === 'SPECIES_NONE') {
      throw new Error(
        `payload.starters[${i}] 非法宝可梦宏名：「${sp}」（必须为 SPECIES_* 且非 SPECIES_NONE）`
      );
    }
    out.push(sp);
  }
  return [out[0], out[1], out[2]];
}

function validateSpeciesEvolutionEntry(
  raw: unknown,
  speciesMacro: string,
  idx: number
): SpeciesEvolutionEntry {
  if (!isPlainObject(raw)) {
    throw new Error(`宝可梦「${speciesMacro}」第 ${idx + 1} 条进化配置格式损坏`);
  }
  if (typeof raw.method !== 'string' || !VALID_EVO_METHODS.has(raw.method as EvolutionMethodKind)) {
    throw new Error(
      `宝可梦「${speciesMacro}」evolutions[${idx}].method 无效（期望 level/item/friendship/trade/other）`
    );
  }
  const method = raw.method as EvolutionMethodKind;
  const target = asString(raw.target, `宝可梦「${speciesMacro}」evolutions[${idx}].target`).trim();
  if (!SPECIES_MACRO_RE.test(target) || target === 'SPECIES_NONE') {
    throw new Error(
      `宝可梦「${speciesMacro}」evolutions[${idx}].target 非法宝可梦宏名：「${target}」`
    );
  }

  let param: number | string;
  if (method === 'level') {
    param = asFiniteInt(raw.param, `宝可梦「${speciesMacro}」evolutions[${idx}].param`, 0, 100);
  } else if (method === 'item') {
    const itemMacro = asString(
      raw.param,
      `宝可梦「${speciesMacro}」evolutions[${idx}].param`
    ).trim();
    if (!ITEM_MACRO_RE.test(itemMacro) || itemMacro === 'ITEM_NONE') {
      throw new Error(
        `宝可梦「${speciesMacro}」evolutions[${idx}].param 非法进化道具宏名：「${itemMacro}」`
      );
    }
    param = itemMacro;
  } else if (method === 'trade') {
    if (raw.param === undefined || raw.param === null) {
      param = 0;
    } else if (typeof raw.param === 'number' && Number.isFinite(raw.param)) {
      param = Math.trunc(raw.param);
    } else if (typeof raw.param === 'string') {
      const trimmed = raw.param.trim();
      if (trimmed.length > 0 && !ITEM_MACRO_RE.test(trimmed)) {
        throw new Error(
          `宝可梦「${speciesMacro}」evolutions[${idx}].param 非法通讯携带道具宏名：「${trimmed}」`
        );
      }
      param = trimmed;
    } else {
      throw new Error(`宝可梦「${speciesMacro}」evolutions[${idx}].param 类型无效`);
    }
  } else {
    if (raw.param === undefined || raw.param === null) {
      param = 0;
    } else if (typeof raw.param === 'number' && Number.isFinite(raw.param)) {
      param = Math.trunc(raw.param);
    } else if (typeof raw.param === 'string') {
      if (hasControlChars(raw.param) || raw.param.length > 256) {
        throw new Error(`宝可梦「${speciesMacro}」evolutions[${idx}].param 包含非法字符或超长`);
      }
      param = raw.param;
    } else {
      throw new Error(`宝可梦「${speciesMacro}」evolutions[${idx}].param 类型无效`);
    }
  }

  const entry: SpeciesEvolutionEntry = { method, param, target };
  if (raw.raw !== undefined && raw.raw !== null) {
    const rawStr = asString(raw.raw, `宝可梦「${speciesMacro}」evolutions[${idx}].raw`);
    if (hasControlChars(rawStr) || rawStr.length > 512) {
      throw new Error(`宝可梦「${speciesMacro}」evolutions[${idx}].raw 包含非法字符或超长`);
    }
    entry.raw = rawStr;
  }
  return entry;
}

function validateEditableSpeciesPatch(raw: unknown, idx: number): EditableSpeciesPatch {
  if (!isPlainObject(raw)) {
    throw new Error(`payload.speciesEdits[${idx}] 格式无效，期望为宝可梦数据对象`);
  }
  const speciesMacro = asString(raw.speciesMacro, `speciesEdits[${idx}].speciesMacro`).trim();
  if (!SPECIES_MACRO_RE.test(speciesMacro) || speciesMacro === 'SPECIES_NONE') {
    throw new Error(
      `payload.speciesEdits[${idx}].speciesMacro 非法宝可梦宏名：「${speciesMacro}」（必须以 SPECIES_ 开头且非 SPECIES_NONE）`
    );
  }

  const patch: EditableSpeciesPatch = { speciesMacro };

  if (raw.file !== undefined && raw.file !== null) {
    const file = asString(raw.file, `宝可梦「${speciesMacro}」file`).trim();
    if (file.length > 0) {
      if (!SPECIES_FILE_RE.test(file)) {
        throw new Error(`宝可梦「${speciesMacro}」file 文件名非法：「${file}」`);
      }
      patch.file = file;
    }
  }

  if (raw.stats !== undefined && raw.stats !== null) {
    if (!Array.isArray(raw.stats) || raw.stats.length !== 6) {
      throw new Error(`宝可梦「${speciesMacro}」stats 必须为长度 6 的种族值数组`);
    }
    patch.stats = [
      asFiniteInt(raw.stats[0], `宝可梦「${speciesMacro}」stats[0] (HP)`, 1, 255),
      asFiniteInt(raw.stats[1], `宝可梦「${speciesMacro}」stats[1] (Atk)`, 1, 255),
      asFiniteInt(raw.stats[2], `宝可梦「${speciesMacro}」stats[2] (Def)`, 1, 255),
      asFiniteInt(raw.stats[3], `宝可梦「${speciesMacro}」stats[3] (SpA)`, 1, 255),
      asFiniteInt(raw.stats[4], `宝可梦「${speciesMacro}」stats[4] (SpD)`, 1, 255),
      asFiniteInt(raw.stats[5], `宝可梦「${speciesMacro}」stats[5] (Spe)`, 1, 255),
    ];
  }

  if (raw.types !== undefined && raw.types !== null) {
    if (!Array.isArray(raw.types) || raw.types.length !== 2) {
      throw new Error(`宝可梦「${speciesMacro}」types 必须为长度 2 的属性宏数组`);
    }
    const t0 = asString(raw.types[0], `宝可梦「${speciesMacro}」types[0]`).trim();
    const t1 = asString(raw.types[1], `宝可梦「${speciesMacro}」types[1]`).trim();
    if (!TYPE_MACRO_RE.test(t0) || t0 === 'TYPE_NONE') {
      throw new Error(`宝可梦「${speciesMacro}」types[0] 非法属性宏名：「${t0}」`);
    }
    if (!TYPE_MACRO_RE.test(t1) || t1 === 'TYPE_NONE') {
      throw new Error(`宝可梦「${speciesMacro}」types[1] 非法属性宏名：「${t1}」`);
    }
    patch.types = [t0, t1];
  }

  if (raw.abilities !== undefined && raw.abilities !== null) {
    if (!Array.isArray(raw.abilities) || raw.abilities.length !== 3) {
      throw new Error(`宝可梦「${speciesMacro}」abilities 必须为长度 3 的特性宏数组`);
    }
    const ab: string[] = [];
    for (let a = 0; a < 3; a++) {
      const val = asString(raw.abilities[a], `宝可梦「${speciesMacro}」abilities[${a}]`).trim();
      if (!ABILITY_MACRO_RE.test(val)) {
        throw new Error(`宝可梦「${speciesMacro}」abilities[${a}] 非法特性宏名：「${val}」`);
      }
      ab.push(val);
    }
    patch.abilities = [ab[0], ab[1], ab[2]];
  }

  if (raw.catchRate !== undefined && raw.catchRate !== null) {
    patch.catchRate = asFiniteInt(raw.catchRate, `宝可梦「${speciesMacro}」catchRate`, 0, 255);
  }

  if (raw.expYield !== undefined && raw.expYield !== null) {
    patch.expYield = asFiniteInt(raw.expYield, `宝可梦「${speciesMacro}」expYield`, 0, 65535);
  }

  if (raw.evolutions !== undefined && raw.evolutions !== null) {
    if (!Array.isArray(raw.evolutions)) {
      throw new Error(`宝可梦「${speciesMacro}」evolutions 格式损坏（应为数组）`);
    }
    if (raw.evolutions.length > MAX_SPECIES_EVOLUTIONS_COUNT) {
      throw new Error(
        `宝可梦「${speciesMacro}」进化分支数量超过上限（${raw.evolutions.length} > ${MAX_SPECIES_EVOLUTIONS_COUNT}）`
      );
    }
    patch.evolutions = raw.evolutions.map((ev, evIdx) =>
      validateSpeciesEvolutionEntry(ev, speciesMacro, evIdx)
    );
  }

  if (raw.learnsetSymbol !== undefined && raw.learnsetSymbol !== null) {
    const sym = asString(raw.learnsetSymbol, `宝可梦「${speciesMacro}」learnsetSymbol`).trim();
    if (sym.length > 0) {
      if (!C_IDENT_RE.test(sym)) {
        throw new Error(`宝可梦「${speciesMacro}」learnsetSymbol 非法标识符：「${sym}」`);
      }
      patch.learnsetSymbol = sym;
    }
  }

  if (raw.learnsetFile !== undefined && raw.learnsetFile !== null) {
    const lf = asString(raw.learnsetFile, `宝可梦「${speciesMacro}」learnsetFile`).trim();
    if (lf.length > 0) {
      if (!LEARNSET_FILE_RE.test(lf)) {
        throw new Error(`宝可梦「${speciesMacro}」learnsetFile 文件名非法：「${lf}」`);
      }
      patch.learnsetFile = lf;
    }
  }

  if (raw.learnset !== undefined && raw.learnset !== null) {
    if (!Array.isArray(raw.learnset)) {
      throw new Error(`宝可梦「${speciesMacro}」learnset 格式损坏（应为数组）`);
    }
    if (raw.learnset.length > MAX_SPECIES_LEARNSET_COUNT) {
      throw new Error(
        `宝可梦「${speciesMacro}」升级技能表条数超过上限（${raw.learnset.length} > ${MAX_SPECIES_LEARNSET_COUNT}）`
      );
    }
    patch.learnset = raw.learnset.map((pair, lIdx) => {
      if (!Array.isArray(pair) || pair.length !== 2) {
        throw new Error(`宝可梦「${speciesMacro}」learnset[${lIdx}] 必须为 [level, MOVE_*] 二元组`);
      }
      const level = asFiniteInt(pair[0], `宝可梦「${speciesMacro}」learnset[${lIdx}][0]`, 0, 100);
      const move = asString(pair[1], `宝可梦「${speciesMacro}」learnset[${lIdx}][1]`).trim();
      if (!MOVE_MACRO_RE.test(move) || move === 'MOVE_NONE') {
        throw new Error(
          `宝可梦「${speciesMacro}」learnset[${lIdx}][1] 非法招式宏名：「${move}」`
        );
      }
      return [level, move] as [number, string];
    });
  }

  return patch;
}

function validateSpeciesEditsArray(raw: unknown): EditableSpeciesPatch[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) {
    throw new Error('备份文件 payload.speciesEdits 格式损坏（应为数组）');
  }
  if (raw.length > MAX_SPECIES_EDITS_COUNT) {
    throw new Error(
      `备份文件宝可梦修改条目数量超过上限（${raw.length} > ${MAX_SPECIES_EDITS_COUNT}）`
    );
  }
  const seenMacros = new Set<string>();
  const out: EditableSpeciesPatch[] = [];
  for (let i = 0; i < raw.length; i++) {
    const ed = validateEditableSpeciesPatch(raw[i], i);
    if (seenMacros.has(ed.speciesMacro)) {
      throw new Error(
        `备份文件包含重复的宝可梦修改条目 (${ed.speciesMacro})，文件可能已被篡改或损坏`
      );
    }
    seenMacros.add(ed.speciesMacro);
    out.push(ed);
  }
  return out;
}

function validateEditableMovePatch(raw: unknown, idx: number): EditableMovePatch {
  if (!isPlainObject(raw)) {
    throw new Error(`payload.moveEdits[${idx}] 格式无效，期望为招式数据对象`);
  }
  const moveMacro = asString(raw.moveMacro, `moveEdits[${idx}].moveMacro`).trim();
  if (!MOVE_MACRO_RE.test(moveMacro) || moveMacro === 'MOVE_NONE') {
    throw new Error(
      `payload.moveEdits[${idx}].moveMacro 非法招式宏名：「${moveMacro}」（必须以 MOVE_ 开头且非 MOVE_NONE）`
    );
  }
  const patch: EditableMovePatch = { moveMacro };
  if (raw.power !== undefined && raw.power !== null) {
    patch.power = asFiniteInt(raw.power, `招式「${moveMacro}」power`, 0, 255);
  }
  if (raw.accuracy !== undefined && raw.accuracy !== null) {
    patch.accuracy = asFiniteInt(raw.accuracy, `招式「${moveMacro}」accuracy`, 0, 100);
  }
  if (raw.pp !== undefined && raw.pp !== null) {
    patch.pp = asFiniteInt(raw.pp, `招式「${moveMacro}」pp`, 1, 40);
  }
  if (raw.type !== undefined && raw.type !== null) {
    const t = asString(raw.type, `招式「${moveMacro}」type`).trim();
    if (!TYPE_MACRO_RE.test(t) || t === 'TYPE_NONE') {
      throw new Error(`招式「${moveMacro}」type 非法属性宏名：「${t}」`);
    }
    patch.type = t;
  }
  if (raw.category !== undefined && raw.category !== null) {
    if (
      typeof raw.category !== 'string' ||
      !VALID_MOVE_CATEGORIES.has(raw.category as 'Physical' | 'Special' | 'Status')
    ) {
      throw new Error(`招式「${moveMacro}」category 无效（期望 Physical / Special / Status）`);
    }
    patch.category = raw.category as 'Physical' | 'Special' | 'Status';
  }
  return patch;
}

function validateMoveEditsArray(raw: unknown): EditableMovePatch[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) {
    throw new Error('备份文件 payload.moveEdits 格式损坏（应为数组）');
  }
  if (raw.length > MAX_MOVE_EDITS_COUNT) {
    throw new Error(
      `备份文件招式修改条目数量超过上限（${raw.length} > ${MAX_MOVE_EDITS_COUNT}）`
    );
  }
  const seenMacros = new Set<string>();
  const out: EditableMovePatch[] = [];
  for (let i = 0; i < raw.length; i++) {
    const me = validateEditableMovePatch(raw[i], i);
    if (seenMacros.has(me.moveMacro)) {
      throw new Error(
        `备份文件包含重复的招式修改条目 (${me.moveMacro})，文件可能已被篡改或损坏`
      );
    }
    seenMacros.add(me.moveMacro);
    out.push(me);
  }
  return out;
}

function validatePokemartPatchEntry(raw: unknown, idx: number): PokemartPatchEntry {
  if (!isPlainObject(raw)) {
    throw new Error(`payload.marts[${idx}] 格式无效，期望为商店货架对象`);
  }
  const mapName = asString(raw.mapName, `marts[${idx}].mapName`).trim();
  if (!MART_IDENT_RE.test(mapName)) {
    throw new Error(`payload.marts[${idx}].mapName 非法地图标识符：「${mapName}」`);
  }
  const label = asString(raw.label, `marts[${idx}].label`).trim();
  if (!MART_IDENT_RE.test(label)) {
    throw new Error(`payload.marts[${idx}].label 非法脚本标签标识符：「${label}」`);
  }
  if (!Array.isArray(raw.items)) {
    throw new Error(`商店「${mapName}::${label}」缺少 items 货架道具数组`);
  }
  if (raw.items.length > MAX_MART_ITEMS_COUNT) {
    throw new Error(
      `商店「${mapName}::${label}」货架道具数量超过上限（${raw.items.length} > ${MAX_MART_ITEMS_COUNT}）`
    );
  }
  const items = raw.items.map((it, itIdx) => {
    const itemMacro = asString(it, `商店「${mapName}::${label}」items[${itIdx}]`).trim();
    if (!ITEM_MACRO_RE.test(itemMacro) || itemMacro === 'ITEM_NONE') {
      throw new Error(
        `商店「${mapName}::${label}」items[${itIdx}] 非法道具宏名：「${itemMacro}」（必须以 ITEM_ 开头且非 ITEM_NONE）`
      );
    }
    return itemMacro;
  });
  return { mapName, label, items };
}

function validateMartsArray(raw: unknown): PokemartPatchEntry[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) {
    throw new Error('备份文件 payload.marts 格式损坏（应为数组）');
  }
  if (raw.length > MAX_MARTS_COUNT) {
    throw new Error(`备份文件城镇商店数量超过上限（${raw.length} > ${MAX_MARTS_COUNT}）`);
  }
  const seenKeys = new Set<string>();
  const out: PokemartPatchEntry[] = [];
  for (let i = 0; i < raw.length; i++) {
    const mart = validatePokemartPatchEntry(raw[i], i);
    const key = `${mart.mapName}::${mart.label}`;
    if (seenKeys.has(key)) {
      throw new Error(`备份文件包含重复的城镇商店条目 (${key})，文件可能已被篡改或损坏`);
    }
    seenKeys.add(key);
    out.push(mart);
  }
  return out;
}

function validateStrictPalette16(raw: unknown, label: string): RgbColor[] {
  if (!Array.isArray(raw) || raw.length !== 16) {
    throw new Error(
      `${label}的 16 色调色板必须为长度 16 的数组（实际为 ${Array.isArray(raw) ? raw.length : '非数组'}）`
    );
  }
  const out: RgbColor[] = [];
  for (let i = 0; i < 16; i++) {
    const c = raw[i];
    if (!Array.isArray(c) || c.length !== 3) {
      throw new Error(`${label}第 ${i} 号调色板颜色必须为 [R, G, B] 三元组`);
    }
    for (let ch = 0; ch < 3; ch++) {
      const v = c[ch];
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 255) {
        throw new Error(
          `${label}第 ${i} 号调色板通道 [${ch}] 必须为 0..255 的整数（实际为 ${String(v)}）`
        );
      }
    }
    out.push([c[0] as number, c[1] as number, c[2] as number]);
  }
  return out;
}

function validateDialoguePortraitPixels(raw: unknown, slotId: number): string {
  const b64 = asString(raw, `角色立绘槽位 #${slotId} pixelsBase64`);
  const decoded = b64ToUint8(b64);
  if (decoded.length !== DIALOGUE_PORTRAIT_PIXELS_LEN) {
    throw new Error(
      `角色立绘槽位 #${slotId} 像素尺寸损坏（期望 64×64 = ${DIALOGUE_PORTRAIT_PIXELS_LEN} 字节，实际 ${decoded.length} 字节）`
    );
  }
  for (let p = 0; p < decoded.length; p++) {
    if (decoded[p] > 15) {
      throw new Error(
        `角色立绘槽位 #${slotId} 第 ${p} 个像素索引越界（期望 0..15，实际为 ${decoded[p]}）`
      );
    }
  }
  return b64;
}

function validateDialoguePortraitEntry(raw: unknown, idx: number): DialoguePortraitEntry {
  if (!isPlainObject(raw)) {
    throw new Error(`payload.dialoguePortraits[${idx}] 格式无效，期望为角色立绘对象`);
  }
  if (
    typeof raw.slotId !== 'number' ||
    !Number.isInteger(raw.slotId) ||
    raw.slotId < 1 ||
    raw.slotId > MAX_DIALOGUE_PORTRAITS_COUNT
  ) {
    throw new Error(
      `payload.dialoguePortraits[${idx}].slotId 必须为 1..${MAX_DIALOGUE_PORTRAITS_COUNT} 的整数（实际为 ${String(raw.slotId)}）`
    );
  }
  const slotId = raw.slotId;

  if (raw.side !== 'left' && raw.side !== 'right') {
    throw new Error(
      `角色立绘槽位 #${slotId} 的 side 无效（期望 'left' 或 'right'，实际为 ${String(raw.side)}）`
    );
  }
  const side: DialoguePortraitSide = raw.side;

  if (
    typeof raw.yOffset !== 'number' ||
    !Number.isFinite(raw.yOffset) ||
    raw.yOffset < -12 ||
    raw.yOffset > 12
  ) {
    throw new Error(
      `角色立绘槽位 #${slotId} 的 yOffset 越界或无效（期望 -12..12 的有限数，实际为 ${String(raw.yOffset)}）`
    );
  }
  const roundedYOffset = Math.round(raw.yOffset);
  const yOffset = roundedYOffset === 0 ? 0 : roundedYOffset;

  const speakerName = asString(raw.speakerName, `角色立绘槽位 #${slotId} speakerName`);
  if (hasControlChars(speakerName) || speakerName.length > MAX_DIALOGUE_PORTRAIT_NAME_LEN) {
    throw new Error(
      `角色立绘槽位 #${slotId} 的 speakerName 包含控制字符或超长（长度 ${speakerName.length}，上限 ${MAX_DIALOGUE_PORTRAIT_NAME_LEN}）`
    );
  }

  let boundGraphicsId: number | null = null;
  if (raw.boundGraphicsId !== null && raw.boundGraphicsId !== undefined) {
    boundGraphicsId = asFiniteInt(
      raw.boundGraphicsId,
      `角色立绘槽位 #${slotId} boundGraphicsId`,
      0,
      0xffff
    );
  }

  let boundGraphicsMacro: string | undefined;
  if (raw.boundGraphicsMacro !== undefined && raw.boundGraphicsMacro !== null) {
    const macro = asString(
      raw.boundGraphicsMacro,
      `角色立绘槽位 #${slotId} boundGraphicsMacro`
    ).trim();
    if (macro.length > 0) {
      if (hasControlChars(macro) || macro.length > 128) {
        throw new Error(`角色立绘槽位 #${slotId} 的 boundGraphicsMacro 包含非法字符或超长`);
      }
      boundGraphicsMacro = macro;
    }
  }

  let boundMapGroup: number | undefined;
  let boundMapNum: number | undefined;
  let boundLocalId: number | undefined;
  let boundMapLabel: string | undefined;

  const hasMapGroup = raw.boundMapGroup !== undefined && raw.boundMapGroup !== null;
  const hasMapNum = raw.boundMapNum !== undefined && raw.boundMapNum !== null;
  const hasLocalId = raw.boundLocalId !== undefined && raw.boundLocalId !== null;
  if (hasMapGroup || hasMapNum || hasLocalId) {
    if (!hasMapGroup || !hasMapNum || !hasLocalId) {
      throw new Error(
        `角色立绘槽位 #${slotId} 的精确 NPC 绑定不完整（boundMapGroup / boundMapNum / boundLocalId 必须同时提供）`
      );
    }
    boundMapGroup = asFiniteInt(
      raw.boundMapGroup,
      `角色立绘槽位 #${slotId} boundMapGroup`,
      0,
      254
    );
    boundMapNum = asFiniteInt(raw.boundMapNum, `角色立绘槽位 #${slotId} boundMapNum`, 0, 254);
    boundLocalId = asFiniteInt(raw.boundLocalId, `角色立绘槽位 #${slotId} boundLocalId`, 1, 255);
  }

  if (raw.boundMapLabel !== undefined && raw.boundMapLabel !== null) {
    const label = asString(raw.boundMapLabel, `角色立绘槽位 #${slotId} boundMapLabel`).trim();
    if (label.length > 0) {
      if (hasControlChars(label) || label.length > 80) {
        throw new Error(`角色立绘槽位 #${slotId} 的 boundMapLabel 包含非法字符或超长`);
      }
      boundMapLabel = label;
    }
  }

  const enabled = asBoolean(raw.enabled, false);
  const hFlip = asBoolean(raw.hFlip, false);
  const hasPortrait = asBoolean(raw.hasPortrait, false);

  let pixelsBase64: string | undefined;
  let palette: RgbColor[] | undefined;

  if (hasPortrait) {
    pixelsBase64 = validateDialoguePortraitPixels(raw.pixelsBase64, slotId);
    palette = validateStrictPalette16(raw.palette, `角色立绘槽位 #${slotId}`);
  } else {
    if (raw.pixelsBase64 !== undefined && raw.pixelsBase64 !== null && raw.pixelsBase64 !== '') {
      pixelsBase64 = validateDialoguePortraitPixels(raw.pixelsBase64, slotId);
    }
    if (raw.palette !== undefined && raw.palette !== null) {
      palette = validateStrictPalette16(raw.palette, `角色立绘槽位 #${slotId}`);
    }
  }

  const entry: DialoguePortraitEntry = {
    slotId,
    enabled,
    speakerName,
    boundGraphicsId,
    side,
    hFlip,
    yOffset,
    hasPortrait,
  };
  if (boundGraphicsMacro !== undefined) entry.boundGraphicsMacro = boundGraphicsMacro;
  if (boundMapGroup !== undefined && boundMapNum !== undefined && boundLocalId !== undefined) {
    entry.boundMapGroup = boundMapGroup;
    entry.boundMapNum = boundMapNum;
    entry.boundLocalId = boundLocalId;
  }
  if (boundMapLabel !== undefined) entry.boundMapLabel = boundMapLabel;
  if (pixelsBase64 !== undefined) entry.pixelsBase64 = pixelsBase64;
  if (palette !== undefined) entry.palette = palette;
  return entry;
}

function validateDialoguePortraitsArray(raw: unknown): DialoguePortraitEntry[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw)) {
    throw new Error('备份文件 payload.dialoguePortraits 格式损坏（应为数组）');
  }
  if (raw.length > MAX_DIALOGUE_PORTRAITS_COUNT) {
    throw new Error(
      `备份文件角色立绘数量超过上限（${raw.length} > ${MAX_DIALOGUE_PORTRAITS_COUNT}）`
    );
  }
  const seenSlots = new Set<number>();
  const out: DialoguePortraitEntry[] = [];
  for (let i = 0; i < raw.length; i++) {
    const entry = validateDialoguePortraitEntry(raw[i], i);
    if (seenSlots.has(entry.slotId)) {
      throw new Error(
        `备份文件包含重复的角色立绘槽位 (slotId=${entry.slotId})，文件可能已被篡改或损坏`
      );
    }
    seenSlots.add(entry.slotId);
    out.push(entry);
  }
  return out;
}

export function parseAndValidateBackupJson(jsonText: string): GlobalBackupSnapshot {
  if (typeof jsonText !== 'string' || jsonText.trim().length === 0) {
    throw new Error('备份文件内容为空，请选择有效的 RHH Studio 备份 JSON 文件');
  }
  if (jsonText.length > MAX_BACKUP_JSON_CHARS) {
    throw new Error('备份文件体积超过 25 MB 安全上限，拒绝解析以防止内存溢出');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('备份文件不是合法的 JSON 格式，文件可能已损坏或截断');
  }

  if (!isPlainObject(parsed)) {
    throw new Error('备份文件根节点无效，期望为 JSON 对象');
  }

  if (parsed.format !== BACKUP_FORMAT) {
    throw new Error(
      `不支持的文件格式（期望 format="${BACKUP_FORMAT}"，实际为 "${String(parsed.format ?? '缺失')}"）`
    );
  }

  if (parsed.version !== BACKUP_VERSION) {
    throw new Error(
      `不支持的备份版本号（期望 version=${BACKUP_VERSION}，实际为 ${String(parsed.version ?? '缺失')}）`
    );
  }

  if (!isPlainObject(parsed.payload)) {
    throw new Error('备份文件缺少核心 payload 数据区，无法恢复');
  }

  const rawPayload = parsed.payload;
  if (!Array.isArray(rawPayload.maps)) {
    throw new Error('备份文件缺少或损坏了 payload.maps 地图列表');
  }
  if (rawPayload.maps.length > MAX_MAPS_COUNT) {
    throw new Error(
      `备份文件包含的地图数量超过上限（${rawPayload.maps.length} > ${MAX_MAPS_COUNT}）`
    );
  }
  if (!Array.isArray(rawPayload.items)) {
    throw new Error('备份文件缺少或损坏了 payload.items 道具列表');
  }
  if (rawPayload.items.length > MAX_ITEMS_COUNT) {
    throw new Error(
      `备份文件包含的道具数量超过上限（${rawPayload.items.length} > ${MAX_ITEMS_COUNT}）`
    );
  }
  if (!Array.isArray(rawPayload.npcSprites)) {
    throw new Error('备份文件缺少或损坏了 payload.npcSprites NPC 贴图列表');
  }
  if (rawPayload.npcSprites.length > MAX_NPC_SPRITES_COUNT) {
    throw new Error(
      `备份文件包含的 NPC 贴图数量超过上限（${rawPayload.npcSprites.length} > ${MAX_NPC_SPRITES_COUNT}）`
    );
  }
  if (!Array.isArray(rawPayload.pokemonSprites)) {
    throw new Error('备份文件缺少或损坏了 payload.pokemonSprites 宝可梦贴图列表');
  }
  if (rawPayload.pokemonSprites.length > MAX_POKEMON_SPRITES_COUNT) {
    throw new Error(
      `备份文件包含的宝可梦贴图数量超过上限（${rawPayload.pokemonSprites.length} > ${MAX_POKEMON_SPRITES_COUNT}）`
    );
  }

  const seenMapKeys = new Set<string>();
  const validatedMaps: SerializedBackupMap[] = [];
  for (let i = 0; i < rawPayload.maps.length; i++) {
    const sm = validateSerializedMap(rawPayload.maps[i], i);
    if (seenMapKeys.has(sm.key)) {
      throw new Error(
        `备份文件包含重复的地图条目 (${sm.key} / ${sm.label || sm.name})，文件可能已被篡改或损坏`
      );
    }
    seenMapKeys.add(sm.key);
    validatedMaps.push(sm);
  }

  const validatedTrainers = validateTrainersArray(rawPayload.trainers);
  const validatedUiTheme = validateUiThemePatch(rawPayload.uiTheme);
  const validatedStarters = validateStarters(rawPayload.starters);
  const validatedSpeciesEdits = validateSpeciesEditsArray(rawPayload.speciesEdits);
  const validatedMoveEdits = validateMoveEditsArray(rawPayload.moveEdits);
  const validatedMarts = validateMartsArray(rawPayload.marts);
  const validatedDialoguePortraits = validateDialoguePortraitsArray(rawPayload.dialoguePortraits);
  let validatedSosConfig: StudioSosConfig | undefined;
  if (rawPayload.sosConfig !== undefined && rawPayload.sosConfig !== null) {
    if (!isPlainObject(rawPayload.sosConfig)) {
      throw new Error('备份文件 payload.sosConfig 格式损坏（期望为对象或 null）');
    }
    validatedSosConfig = sanitizeSosConfig(rawPayload.sosConfig as Partial<StudioSosConfig>);
  }

  const payload: GlobalBackupPayload = {
    maps: validatedMaps,
    items: rawPayload.items.map((it, i) => validateSerializedItem(it, i)),
    npcSprites: rawPayload.npcSprites.map((ns, i) => validateSerializedNpcSprite(ns, i)),
    pokemonSprites: rawPayload.pokemonSprites.map((ps, i) =>
      validateSerializedPokemonSprite(ps, i)
    ),
    configFlags: validateConfigFlags(rawPayload.configFlags),
    itemConfigFlags: validateItemConfigFlags(rawPayload.itemConfigFlags),
    customFiles: validateCustomFiles(rawPayload.customFiles),
    ...(validatedTrainers && validatedTrainers.length > 0 ? { trainers: validatedTrainers } : {}),
    ...(validatedUiTheme ? { uiTheme: validatedUiTheme } : {}),
    ...(validatedStarters ? { starters: validatedStarters } : {}),
    ...(validatedSpeciesEdits && validatedSpeciesEdits.length > 0
      ? { speciesEdits: validatedSpeciesEdits }
      : {}),
    ...(validatedMoveEdits && validatedMoveEdits.length > 0
      ? { moveEdits: validatedMoveEdits }
      : {}),
    ...(validatedMarts && validatedMarts.length > 0 ? { marts: validatedMarts } : {}),
    ...(validatedDialoguePortraits && validatedDialoguePortraits.length > 0
      ? { dialoguePortraits: validatedDialoguePortraits }
      : {}),
    ...(validatedSosConfig ? { sosConfig: validatedSosConfig } : {}),
  };

  let createdAt = Date.now();
  if (typeof parsed.createdAt === 'number' && Number.isFinite(parsed.createdAt) && parsed.createdAt > 0) {
    createdAt = Math.trunc(parsed.createdAt);
  } else if (typeof parsed.createdAt === 'string') {
    const ms = Date.parse(parsed.createdAt);
    if (!Number.isNaN(ms) && ms > 0) createdAt = ms;
  }

  const rawSummary = isPlainObject(parsed.summary) ? parsed.summary : null;
  const changedConfigCount =
    rawSummary &&
    typeof rawSummary.changedConfigCount === 'number' &&
    Number.isFinite(rawSummary.changedConfigCount) &&
    rawSummary.changedConfigCount >= 0
      ? Math.min(MAX_CONFIG_FLAGS_COUNT, Math.trunc(rawSummary.changedConfigCount))
      : countChangedConfigFlags(payload.configFlags);
  const changedItemConfigCount =
    rawSummary &&
    typeof rawSummary.changedItemConfigCount === 'number' &&
    Number.isFinite(rawSummary.changedItemConfigCount) &&
    rawSummary.changedItemConfigCount >= 0
      ? Math.min(MAX_ITEM_CONFIG_FLAGS_COUNT, Math.trunc(rawSummary.changedItemConfigCount))
      : countChangedItemConfigFlags(payload.itemConfigFlags);

  const summary = computeSummaryFromPayload(payload, changedConfigCount, changedItemConfigCount);

  const rawName = typeof parsed.name === 'string' ? parsed.name.trim() : '';
  const activeMapKey =
    typeof parsed.activeMapKey === 'string' && /^\d+:\d+$/.test(parsed.activeMapKey.trim())
      ? parsed.activeMapKey.trim()
      : (payload.maps[0]?.key ?? null);
  const activeMapLabel =
    typeof parsed.activeMapLabel === 'string' && parsed.activeMapLabel.trim()
      ? parsed.activeMapLabel
      : payload.maps[0]?.label || payload.maps[0]?.name || '';

  const snapshot: GlobalBackupSnapshot = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    id: generateBackupId(),
    name: rawName || formatDefaultBackupName('imported', createdAt),
    kind: 'imported',
    createdAt,
    romSourceLabel:
      typeof parsed.romSourceLabel === 'string' && parsed.romSourceLabel.trim()
        ? parsed.romSourceLabel
        : '外部导入备份',
    romCode:
      typeof parsed.romCode === 'string' && parsed.romCode.trim() ? parsed.romCode : 'BPEE',
    activeMapKey,
    activeMapLabel,
    approxBytes: 0,
    summary,
    payload,
  };

  snapshot.approxBytes = estimateSnapshotBytes(snapshot);
  return snapshot;
}

// ==================== Restore Onto Clean Base ROM ====================

export function restoreGlobalBackupOntoBase(
  args: RestoreGlobalBackupArgs
): RestoreGlobalBackupResult {
  const { snapshot, baseRomBytes, baseManifest, decompScripts } = args;
  const attachMeta = args.attachDecompMetadata ?? attachDecompMetadataToMap;

  // Always clone clean base ROM bytes so the caller's clean base buffer is never mutated
  const romCopy = new Uint8Array(baseRomBytes);
  const eng = new RhhRomEngine(romCopy, baseManifest);
  const warnings: string[] = [];

  // 1. Restore edited global items & custom item slots
  for (const si of snapshot.payload.items) {
    try {
      const decodedIcon = b64ToUint8(si.iconPixelsB64);
      const iconPixels = new Uint8Array(24 * 24);
      if (decodedIcon.length !== iconPixels.length) {
        warnings.push(
          `道具「${si.name || si.itemMacro}」图标像素长度异常 (${decodedIcon.length})，已自动对齐至 24x24`
        );
      }
      iconPixels.set(decodedIcon.subarray(0, Math.min(iconPixels.length, decodedIcon.length)), 0);

      const resolvedItemId =
        si.customSlotNumber !== undefined
          ? eng.getCustomItemSlotId(si.customSlotNumber)
          : si.itemId;

      const itemData: EditableItemData = {
        itemId: resolvedItemId,
        itemMacro: si.itemMacro,
        name: si.name,
        description: si.description,
        price: si.price,
        pocket: si.pocket,
        importance: si.importance,
        notConsumed: si.notConsumed,
        holdEffect: si.holdEffect,
        holdEffectParam: si.holdEffectParam,
        iconPixels,
        iconPalette: cloneRgbPalette(si.iconPalette),
        customSlotNumber: si.customSlotNumber,
        customScript: si.customScript,
        nameDirty: si.nameDirty,
        descriptionDirty: si.descriptionDirty,
        priceDirty: si.priceDirty,
        pocketDirty: si.pocketDirty,
        importanceDirty: si.importanceDirty,
        notConsumedDirty: si.notConsumedDirty,
        holdEffectDirty: si.holdEffectDirty,
        iconDirty: si.iconDirty,
        scriptDirty: si.scriptDirty,
      };
      eng.applyItemData(itemData);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(`恢复道具「${si.name || si.itemMacro}」失败：${msg}`);
    }
  }

  const nativeCustomNpcStart = eng.manifest.tables.studioCustomGfxStartId ?? -1;
  const hasNativeCustomNpcSlots = nativeCustomNpcStart >= 0;
  const v3CustomNpcSourceIds = new Set<number>();

  // 2. Restore edited/uploaded NPC sprite sheets (supports bidirectional 500..515 <-> 388..403 slot mapping)
  for (const sn of snapshot.payload.npcSprites) {
    try {
      const decodedPixels = b64ToUint8(sn.pixelsB64);
      const expectedLen = sn.width * sn.height;
      let pixels: Uint8Array;
      if (decodedPixels.length === expectedLen) {
        pixels = decodedPixels;
      } else {
        warnings.push(
          `NPC 贴图「${sn.graphicsName}」像素长度不匹配 (${decodedPixels.length}/${expectedLen})，已自动对齐`
        );
        pixels = new Uint8Array(expectedLen);
        pixels.set(decodedPixels.subarray(0, Math.min(expectedLen, decodedPixels.length)), 0);
      }

      let customSlotNumber = sn.customSlotNumber;
      if (customSlotNumber === undefined) {
        const nameMatch = /^OBJ_EVENT_GFX_STUDIO_CUSTOM_(\d+)$/.exec(sn.graphicsName);
        if (nameMatch) {
          const parsedSlot = Number.parseInt(nameMatch[1], 10);
          if (parsedSlot >= 1 && parsedSlot <= 16) customSlotNumber = parsedSlot;
        } else if (sn.graphicsId >= 500 && sn.graphicsId < 516) {
          customSlotNumber = sn.graphicsId - 500 + 1;
        } else if (!hasNativeCustomNpcSlots && sn.graphicsId >= 388 && sn.graphicsId < 404) {
          customSlotNumber = sn.graphicsId - 388 + 1;
        }
      }

      if (customSlotNumber !== undefined && sn.graphicsId >= 388 && sn.graphicsId < 404) {
        v3CustomNpcSourceIds.add(sn.graphicsId);
      }

      const resolvedGraphicsId =
        customSlotNumber !== undefined
          ? eng.getCustomNpcSlotId(customSlotNumber)
          : sn.graphicsId;

      const sheet: NpcSpriteSheetData = {
        graphicsId: resolvedGraphicsId,
        graphicsName: sn.graphicsName,
        frameWidth: sn.frameWidth,
        frameHeight: sn.frameHeight,
        frameCount: sn.frameCount,
        width: sn.width,
        height: sn.height,
        pixels,
        palette: cloneRgbPalette(sn.palette),
        paletteTag: sn.paletteTag,
        isSharedPalette: sn.isSharedPalette,
        writePalette: sn.writePalette,
        customSlotNumber,
      };
      eng.applyNpcSpriteSheet(sheet);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(`恢复 NPC 贴图「${sn.graphicsName}」失败：${msg}`);
    }
  }

  // 3. Restore edited Pokémon sprite sets
  for (const sp of snapshot.payload.pokemonSprites) {
    try {
      const set: PokemonSpriteSetData = {
        speciesId: sp.speciesId,
        speciesMacro: sp.speciesMacro,
        front: {
          width: sp.front.width,
          height: sp.front.height,
          pixels: b64ToUint8(sp.front.pixelsB64),
          dirty: sp.front.dirty,
        },
        back: {
          width: sp.back.width,
          height: sp.back.height,
          pixels: b64ToUint8(sp.back.pixelsB64),
          dirty: sp.back.dirty,
        },
        icon: {
          width: sp.icon.width,
          height: sp.icon.height,
          pixels: b64ToUint8(sp.icon.pixelsB64),
          palIndex: sp.icon.palIndex,
          dirty: sp.icon.dirty,
        },
        normalPal: cloneRgbPalette(sp.normalPal),
        normalPalDirty: sp.normalPalDirty,
        shinyPal: cloneRgbPalette(sp.shinyPal),
        shinyPalDirty: sp.shinyPalDirty,
        overworld: sp.overworld
          ? {
              width: sp.overworld.width,
              height: sp.overworld.height,
              frameWidth: sp.overworld.frameWidth,
              frameHeight: sp.overworld.frameHeight,
              frameCount: sp.overworld.frameCount,
              pixels: b64ToUint8(sp.overworld.pixelsB64),
              normalPal: cloneRgbPalette(sp.overworld.normalPal),
              shinyPal: cloneRgbPalette(sp.overworld.shinyPal),
              dirty: sp.overworld.dirty,
              palDirty: sp.overworld.palDirty,
            }
          : null,
      };
      eng.applyPokemonSpriteSet(set);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(`恢复宝可梦贴图「${sp.speciesMacro}」失败：${msg}`);
    }
  }

  // 4. Two-phase map restore onto pristine base ROM layouts/headers/tilesets:
  //    Phase 1 reads every valid baseMap BEFORE any writeMapToRom mutates the ROM,
  //    preventing shared MapLayout or cross-map read contamination.
  const restoredMaps = new Map<string, EditableMapState>();
  const touchedKeys = new Set<string>();
  const snapshotIsFromV3Plus =
    v3CustomNpcSourceIds.size > 0 ||
    snapshot.payload.maps.some((m) =>
      m.objectEvents.some(
        (ev) => ev.graphicsId === 388 || (ev.graphicsId >= 405 && ev.graphicsId <= 420)
      )
    );

  const preparedMaps: { sm: SerializedBackupMap; baseMap: EditableMapState }[] = [];
  const seenPreparedKeys = new Set<string>();

  for (const sm of snapshot.payload.maps) {
    const canonicalKey = `${sm.group}:${sm.num}`;
    if (seenPreparedKeys.has(canonicalKey)) {
      warnings.push(`跳过重复地图条目「${sm.label || sm.name} (${canonicalKey})」`);
      continue;
    }
    const manifestGroup = eng.manifest.groups.find((g) => g.index === sm.group);
    const manifestMap =
      manifestGroup?.maps.find((m) => m.num === sm.num && (!sm.isNewMap || m.name === sm.name)) ??
      (sm.isNewMap ? manifestGroup?.maps.find((m) => m.name === sm.name) : undefined);

    if (sm.isNewMap && sm.newMapMeta && manifestGroup && !manifestMap) {
      seenPreparedKeys.add(canonicalKey);
      try {
        const primaryEntry =
          eng.manifest.tilesets.find((t) => t.name === sm.newMapMeta!.primaryTilesetName) ??
          eng.manifest.tilesets.find((t) => t.name === 'gTileset_General') ??
          eng.manifest.tilesets[0];
        const secondaryEntry =
          (sm.secondaryTilesetName
            ? eng.manifest.tilesets.find((t) => t.name === sm.secondaryTilesetName)
            : undefined) ??
          eng.manifest.tilesets.find((t) => t.name === 'gTileset_Petalburg') ??
          eng.manifest.tilesets[1] ??
          primaryEntry;
        if (!primaryEntry || !secondaryEntry) {
          throw new Error('当前底座 ROM 清单缺少可用图块集');
        }
        const primaryTileset = eng.decodeTilesetAtOffset(
          primaryEntry.offset,
          false,
          primaryEntry.name
        );
        const secondaryTileset = eng.decodeTilesetAtOffset(
          secondaryEntry.offset,
          false,
          secondaryEntry.name
        );
        const syntheticBase: EditableMapState = {
          key: canonicalKey,
          group: sm.group,
          num: sm.num,
          id: sm.id,
          name: sm.name,
          label: sm.label,
          headerOffset: -1,
          layoutOffset: -1,
          width: sm.width,
          height: sm.height,
          borderWidth: sm.borderWidth,
          borderHeight: sm.borderHeight,
          isFrlg: false,
          music: sm.music,
          weather: sm.weather,
          mapType: sm.mapType,
          regionMapSectionId: sm.regionMapSectionId,
          floorNumber: sm.floorNumber,
          nightMusic: sm.nightMusic,
          flagsByte: sm.flagsByte,
          battleType: sm.battleType,
          mapScriptsPtr: 0,
          blockdata: new Uint16Array(sm.width * sm.height),
          border: new Uint16Array(sm.borderWidth * sm.borderHeight),
          primaryTileset,
          secondaryTileset,
          secondaryTilesetDirty: false,
          objectEvents: [],
          warps: [],
          coordEvents: [],
          bgEvents: [],
          connections: [],
          scriptsInc: sm.scriptsInc ?? `${sm.name}_MapScripts::\n\t.byte 0\n`,
          scriptsDirty: true,
          wildEncounters: null,
          wildEncountersDirty: false,
          isNewMap: true,
          newMapMeta: { ...sm.newMapMeta },
        };
        preparedMaps.push({ sm, baseMap: syntheticBase });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`恢复新建地图「${sm.label || sm.name} (${canonicalKey})」失败：${msg}`);
      }
      continue;
    }

    if (!manifestGroup || !manifestMap) {
      warnings.push(
        `跳过越界或不存在的地图「${sm.label || sm.name} (${canonicalKey})」：当前底座 ROM 清单中无此地图`
      );
      continue;
    }
    seenPreparedKeys.add(canonicalKey);
    try {
      const rawBaseMap = eng.readMap(sm.group, manifestMap.num);
      const baseMap = attachMeta(rawBaseMap, decompScripts?.[rawBaseMap.name]);
      preparedMaps.push({ sm, baseMap });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(`读取底座地图「${sm.label || sm.name} (${canonicalKey})」失败：${msg}`);
    }
  }

  // Phase 2: Construct restored EditableMapState and commit each map to ROM
  for (const { sm, baseMap } of preparedMaps) {
    try {
      const blockdata = b64ToUint16(sm.blockdataB64);
      if (blockdata.length !== sm.width * sm.height) {
        throw new Error(
          `地形数据大小不匹配（期望 ${sm.width * sm.height}，实际 ${blockdata.length}）`
        );
      }

      const border = b64ToUint16(sm.borderB64);
      if (border.length !== sm.borderWidth * sm.borderHeight) {
        throw new Error(
          `边界数据大小不匹配（期望 ${sm.borderWidth * sm.borderHeight}，实际 ${border.length}）`
        );
      }

      const hasCustomSecondaryTileset = Boolean(sm.secondaryTileset);
      let secondaryTileset: DecodedTileset;
      if (sm.secondaryTileset) {
        secondaryTileset = deserializeDecodedTileset(
          sm.secondaryTileset,
          baseMap.secondaryTileset,
          eng
        );
      } else if (
        sm.secondaryTilesetName &&
        !CUSTOM_TILESET_NAME_RE.test(sm.secondaryTilesetName) &&
        sm.secondaryTilesetName !== baseMap.secondaryTileset.name
      ) {
        const tsEntry = eng.manifest.tilesets.find((t) => t.name === sm.secondaryTilesetName);
        if (tsEntry && tsEntry.offset >= 0 && tsEntry.offset + 24 <= eng.rom.length) {
          secondaryTileset = eng.decodeTilesetAtOffset(
            tsEntry.offset,
            baseMap.isFrlg,
            tsEntry.name
          );
        } else {
          warnings.push(
            `地图「${sm.label || sm.name}」切换的副图块集「${sm.secondaryTilesetName}」在当前底座中未找到，已保留默认副图块集「${baseMap.secondaryTileset.name}」`
          );
          secondaryTileset = baseMap.secondaryTileset;
        }
      } else {
        secondaryTileset = baseMap.secondaryTileset;
      }

      const objectEvents: ObjectEventData[] = sm.objectEvents.map((ev) => {
        const baseEv =
          typeof ev.origIndex === 'number' ? baseMap.objectEvents[ev.origIndex] : undefined;
        let graphicsId = ev.graphicsId;
        if (hasNativeCustomNpcSlots) {
          if (graphicsId >= 500 && graphicsId < 516) {
            graphicsId = eng.getCustomNpcSlotId(graphicsId - 500 + 1);
          } else if (
            graphicsId >= 389 &&
            graphicsId <= 404 &&
            baseEv &&
            baseEv.graphicsId === graphicsId + 16
          ) {
            // Relocate pre-v3 OBJ_EVENT_GFX_VAR_0..F (389..404) -> v3+ (405..420)
            graphicsId = baseEv.graphicsId;
          }
        } else {
          if (
            graphicsId >= 405 &&
            graphicsId <= 420 &&
            baseEv &&
            baseEv.graphicsId === graphicsId - 16
          ) {
            // Relocate v3+ OBJ_EVENT_GFX_VAR_0..F (405..420) -> pre-v3 (389..404)
            graphicsId = baseEv.graphicsId;
          } else if (graphicsId >= 388 && graphicsId < 404) {
            const isUntouchedPreV3Var =
              Boolean(baseEv) &&
              baseEv!.graphicsId === graphicsId &&
              graphicsId !== 388 &&
              !v3CustomNpcSourceIds.has(graphicsId) &&
              !snapshotIsFromV3Plus;
            if (!isUntouchedPreV3Var) {
              graphicsId = eng.getCustomNpcSlotId(graphicsId - 388 + 1);
            }
          }
        }

        const canReuseRelocatedPtr =
          Boolean(baseEv) &&
          ev.scriptPtr !== 0 &&
          baseEv!.scriptPtr !== 0 &&
          (!ev.scriptSymbol || !baseEv!.scriptSymbol || ev.scriptSymbol === baseEv!.scriptSymbol);

        return {
          ...ev,
          graphicsId,
          scriptPtr: canReuseRelocatedPtr ? baseEv!.scriptPtr : ev.scriptPtr,
          localIdSymbol: ev.localIdSymbol ?? baseEv?.localIdSymbol,
          scriptSymbol: ev.scriptSymbol ?? baseEv?.scriptSymbol,
          flagSymbol: ev.flagSymbol ?? baseEv?.flagSymbol,
          trainerTypeSymbol: ev.trainerTypeSymbol ?? baseEv?.trainerTypeSymbol,
        };
      });

      const coordEvents: CoordEventData[] = sm.coordEvents.map((ce) => {
        const baseCe =
          typeof ce.origIndex === 'number' ? baseMap.coordEvents[ce.origIndex] : undefined;
        const canReuseRelocatedPtr =
          Boolean(baseCe) &&
          ce.scriptPtr !== 0 &&
          baseCe!.scriptPtr !== 0 &&
          (!ce.scriptSymbol || !baseCe!.scriptSymbol || ce.scriptSymbol === baseCe!.scriptSymbol);

        return {
          ...ce,
          scriptPtr: canReuseRelocatedPtr ? baseCe!.scriptPtr : ce.scriptPtr,
          varSymbol: ce.varSymbol ?? baseCe?.varSymbol,
          scriptSymbol: ce.scriptSymbol ?? baseCe?.scriptSymbol,
        };
      });

      const bgEvents: BgEventData[] = sm.bgEvents.map((bg) => {
        const baseBg =
          typeof bg.origIndex === 'number' ? baseMap.bgEvents[bg.origIndex] : undefined;
        const canReuseRelocatedPtr =
          Boolean(baseBg) &&
          bg.kind <= 4 &&
          baseBg!.kind <= 4 &&
          bg.payloadU32 >= 0x08000000 &&
          baseBg!.payloadU32 >= 0x08000000 &&
          (!bg.scriptSymbol || !baseBg!.scriptSymbol || bg.scriptSymbol === baseBg!.scriptSymbol);

        return {
          ...bg,
          payloadU32: canReuseRelocatedPtr ? baseBg!.payloadU32 : bg.payloadU32,
          scriptSymbol: bg.scriptSymbol ?? baseBg?.scriptSymbol,
        };
      });

      const warps: WarpEventData[] = sm.warps.map((w) => ({ ...w }));
      const connections: MapConnectionData[] = sm.connections.map((c) => ({ ...c }));

      const restoredMap: EditableMapState = {
        ...baseMap,
        width: sm.width,
        height: sm.height,
        borderWidth: sm.borderWidth,
        borderHeight: sm.borderHeight,
        music: sm.music,
        weather: sm.weather,
        mapType: sm.mapType,
        regionMapSectionId: sm.regionMapSectionId,
        floorNumber: sm.floorNumber,
        nightMusic: sm.nightMusic,
        flagsByte: sm.flagsByte,
        battleType: sm.battleType,
        mapScriptsPtr: baseMap.mapScriptsPtr || sm.mapScriptsPtr,
        blockdata,
        border,
        secondaryTileset,
        secondaryTilesetDirty: hasCustomSecondaryTileset,
        objectEvents,
        warps,
        coordEvents,
        bgEvents,
        connections,
        scriptsInc: sm.scriptsDirty ? sm.scriptsInc : (baseMap.scriptsInc ?? sm.scriptsInc),
        scriptsDirty: Boolean(sm.scriptsDirty),
        wildEncounters: sm.wildEncountersDirty
          ? cloneWildEncounters(sm.wildEncounters)
          : (baseMap.wildEncounters ?? cloneWildEncounters(sm.wildEncounters)),
        wildEncountersDirty: Boolean(sm.wildEncountersDirty),
        ...(baseMap.isNewMap && baseMap.newMapMeta
          ? { isNewMap: true, newMapMeta: { ...baseMap.newMapMeta } }
          : {}),
      };

      eng.writeMapToRom(restoredMap);
      restoredMaps.set(restoredMap.key, restoredMap);
      touchedKeys.add(restoredMap.key);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(`恢复地图「${sm.label || sm.name} (${sm.group}:${sm.num})」失败：${msg}`);
    }
  }

  // 5. Restore global config flags, item config flags, and custom C/Pory source files
  const configFlags: StudioConfigFlags = {
    ...DEFAULT_STUDIO_CONFIG_FLAGS,
    ...(eng.manifest.activeConfigFlags || {}),
    ...(snapshot.payload.configFlags || {}),
  };

  const itemConfigFlags: StudioItemConfigFlags = {
    ...DEFAULT_ITEM_CONFIG_FLAGS,
    ...(eng.manifest.activeItemConfigFlags || {}),
    ...(snapshot.payload.itemConfigFlags || {}),
  };

  const customFiles: CustomSourceFile[] = [];
  const rawCustomFiles = snapshot.payload.customFiles || [];
  for (let i = 0; i < rawCustomFiles.length; i++) {
    const cf = rawCustomFiles[i];
    try {
      const safePath = validateSafeCustomFilePath(cf.path, i);
      customFiles.push({
        path: safePath,
        content: cf.content,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(`跳过不安全的自定义源码文件：${msg}`);
    }
  }

  // 6. Restore edited trainers & UI theme (deep-cloned; legacy v1 backups without these fields default cleanly)
  const restoredTrainers: Record<string, EditableTrainerData> = {};
  const rawTrainers = snapshot.payload.trainers;
  if (Array.isArray(rawTrainers)) {
    const limit = Math.min(rawTrainers.length, MAX_TRAINERS_COUNT);
    if (rawTrainers.length > MAX_TRAINERS_COUNT) {
      warnings.push(
        `备份训练家条目超过安全上限 (${rawTrainers.length} > ${MAX_TRAINERS_COUNT})，仅恢复前 ${MAX_TRAINERS_COUNT} 项`
      );
    }
    for (let i = 0; i < limit; i++) {
      try {
        const validated = validateEditableTrainer(rawTrainers[i], i);
        restoredTrainers[validated.macro] = cloneEditableTrainer(validated);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`跳过损坏的训练家备份条目 #${i + 1}：${msg}`);
      }
    }
  }

  let restoredUiTheme: StudioUiThemePatch | null = null;
  if (snapshot.payload.uiTheme !== undefined && snapshot.payload.uiTheme !== null) {
    try {
      const validated = validateUiThemePatch(snapshot.payload.uiTheme);
      restoredUiTheme = validated ? cloneUiThemePatch(validated) : null;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(`跳过损坏的 UI 主题备份数据：${msg}`);
    }
  }

  // 7. Restore v6 starters, species edits, move edits, and Poké Mart shelves (deep-cloned; legacy backups default cleanly)
  let restoredStarters: [string, string, string] | null = null;
  if (snapshot.payload.starters !== undefined && snapshot.payload.starters !== null) {
    try {
      const validated = validateStarters(snapshot.payload.starters);
      restoredStarters = validated ? [validated[0], validated[1], validated[2]] : null;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(`跳过损坏的御三家备份数据：${msg}`);
    }
  }

  const restoredSpeciesEdits: Record<string, EditableSpeciesPatch> = {};
  const rawSpeciesEdits = snapshot.payload.speciesEdits;
  if (Array.isArray(rawSpeciesEdits)) {
    const limit = Math.min(rawSpeciesEdits.length, MAX_SPECIES_EDITS_COUNT);
    if (rawSpeciesEdits.length > MAX_SPECIES_EDITS_COUNT) {
      warnings.push(
        `备份宝可梦修改条目超过安全上限 (${rawSpeciesEdits.length} > ${MAX_SPECIES_EDITS_COUNT})，仅恢复前 ${MAX_SPECIES_EDITS_COUNT} 项`
      );
    }
    for (let i = 0; i < limit; i++) {
      try {
        const validated = validateEditableSpeciesPatch(rawSpeciesEdits[i], i);
        restoredSpeciesEdits[validated.speciesMacro] = cloneEditableSpeciesPatch(validated);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`跳过损坏的宝可梦修改备份条目 #${i + 1}：${msg}`);
      }
    }
  }

  const restoredMoveEdits: Record<string, EditableMovePatch> = {};
  const rawMoveEdits = snapshot.payload.moveEdits;
  if (Array.isArray(rawMoveEdits)) {
    const limit = Math.min(rawMoveEdits.length, MAX_MOVE_EDITS_COUNT);
    if (rawMoveEdits.length > MAX_MOVE_EDITS_COUNT) {
      warnings.push(
        `备份招式修改条目超过安全上限 (${rawMoveEdits.length} > ${MAX_MOVE_EDITS_COUNT})，仅恢复前 ${MAX_MOVE_EDITS_COUNT} 项`
      );
    }
    for (let i = 0; i < limit; i++) {
      try {
        const validated = validateEditableMovePatch(rawMoveEdits[i], i);
        restoredMoveEdits[validated.moveMacro] = cloneEditableMovePatch(validated);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`跳过损坏的招式修改备份条目 #${i + 1}：${msg}`);
      }
    }
  }

  const restoredMarts: Record<string, PokemartPatchEntry> = {};
  const rawMarts = snapshot.payload.marts;
  if (Array.isArray(rawMarts)) {
    const limit = Math.min(rawMarts.length, MAX_MARTS_COUNT);
    if (rawMarts.length > MAX_MARTS_COUNT) {
      warnings.push(
        `备份城镇商店条目超过安全上限 (${rawMarts.length} > ${MAX_MARTS_COUNT})，仅恢复前 ${MAX_MARTS_COUNT} 项`
      );
    }
    for (let i = 0; i < limit; i++) {
      try {
        const validated = validatePokemartPatchEntry(rawMarts[i], i);
        restoredMarts[`${validated.mapName}::${validated.label}`] =
          clonePokemartPatchEntry(validated);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`跳过损坏的城镇商店备份条目 #${i + 1}：${msg}`);
      }
    }
  }

  // 8. Restore v7 borderless dialogue portraits & speaker nameplates (deep-cloned; legacy backups default cleanly)
  const restoredDialoguePortraits: Record<number, DialoguePortraitEntry> = {};
  const rawDialoguePortraits = snapshot.payload.dialoguePortraits;
  if (rawDialoguePortraits !== undefined && rawDialoguePortraits !== null) {
    if (!Array.isArray(rawDialoguePortraits)) {
      warnings.push('跳过损坏的角色立绘备份数据（格式非数组）');
    } else {
      const limit = Math.min(rawDialoguePortraits.length, MAX_DIALOGUE_PORTRAITS_COUNT);
      if (rawDialoguePortraits.length > MAX_DIALOGUE_PORTRAITS_COUNT) {
        warnings.push(
          `备份角色立绘条目超过安全上限 (${rawDialoguePortraits.length} > ${MAX_DIALOGUE_PORTRAITS_COUNT})，仅恢复前 ${MAX_DIALOGUE_PORTRAITS_COUNT} 项`
        );
      }
      for (let i = 0; i < limit; i++) {
        try {
          const validated = validateDialoguePortraitEntry(rawDialoguePortraits[i], i);
          if (restoredDialoguePortraits[validated.slotId]) {
            warnings.push(
              `跳过重复的角色立绘备份槽位 #${validated.slotId}（条目 #${i + 1}）`
            );
            continue;
          }
          restoredDialoguePortraits[validated.slotId] = cloneDialoguePortraitEntry(validated);
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          warnings.push(`跳过损坏的角色立绘备份条目 #${i + 1}：${msg}`);
        }
      }
    }
  }

  // 9. Restore v9 Sun/Moon SOS Battle Chaining config (optional; legacy backups default cleanly)
  let restoredSosConfig: StudioSosConfig | null = null;
  if (snapshot.payload.sosConfig !== undefined && snapshot.payload.sosConfig !== null) {
    if (!isPlainObject(snapshot.payload.sosConfig)) {
      warnings.push('跳过损坏的日月 SOS 连锁配置备份数据（格式非对象）');
    } else {
      restoredSosConfig = sanitizeSosConfig(snapshot.payload.sosConfig as Partial<StudioSosConfig>);
      eng.writeSosConfigToRom(restoredSosConfig);
    }
  }

  const activeMapKey =
    snapshot.activeMapKey ?? (restoredMaps.size > 0 ? Array.from(restoredMaps.keys())[0] : null);

  return {
    engine: eng,
    restoredMaps,
    touchedKeys,
    configFlags,
    itemConfigFlags,
    customFiles,
    restoredTrainers,
    restoredUiTheme,
    restoredStarters,
    restoredSpeciesEdits,
    restoredMoveEdits,
    restoredMarts,
    restoredDialoguePortraits,
    restoredSosConfig,
    activeMapKey,
    warnings,
  };
}
