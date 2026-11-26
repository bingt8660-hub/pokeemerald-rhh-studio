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

export interface RhhManifest {
  engine: string;
  romTitle: string;
  romCode: string;
  romSize: number;
  freeSpaceStart: number;
  tables: {
    gMapGroupsOffset: number;
    gMapLayoutsOffset: number;
    objGfxPointersOffset: number;
    objGfxCount: number;
    objPalettesOffset: number;
    objPalettesCount: number;
  };
  tilesets: RhhTilesetManifestItem[];
  groups: RhhMapGroupManifest[];
  constants: {
    behaviors: RhhEnumItem[];
    objectGfx: RhhEnumItem[];
    movements: RhhEnumItem[];
    weather: RhhEnumItem[];
    mapTypes: RhhEnumItem[];
  };
}

export type RgbColor = [number, number, number]; // 0..255 each

export interface DecodedTileset {
  name: string;
  structOffset: number;
  isSecondary: boolean;
  isFrlg: boolean;
  isCustomAllocated: boolean;
  tiles4bpp: Uint8Array; // Full capacity: primary=512*32 (or 640*32), secondary=512*32
  usedTilesCount: number;
  maxTiles: number;
  palettes: RgbColor[][]; // 16 palettes x 16 [r,g,b]
  rawBgr555Palettes: Uint16Array; // 16 * 16 = 256 u16 entries
  metatiles: Uint16Array; // maxMetatiles * 8 u16 words
  metatileAttributes: Uint32Array; // maxMetatiles entries (u16 for Emerald, u32 for FRLG)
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
}

export interface BgEventData {
  x: number;
  y: number;
  elevation: number;
  kind: number;
  payloadU32: number; // scriptPtr or packed hiddenItem bits
}

export interface MapConnectionData {
  direction: number; // 1=South, 2=North, 3=West, 4=East, 5=Dive, 6=Emerge
  offset: number;
  mapGroup: number;
  mapNum: number;
}

export interface EditableMapState {
  key: string; // `${group}:${num}`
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
  blockdata: Uint16Array; // length = width * height
  border: Uint16Array; // length = borderWidth * borderHeight
  primaryTileset: DecodedTileset;
  secondaryTileset: DecodedTileset;
  secondaryTilesetDirty: boolean;
  objectEvents: ObjectEventData[];
  warps: WarpEventData[];
  coordEvents: CoordEventData[];
  bgEvents: BgEventData[];
  connections: MapConnectionData[];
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
}
