import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

const ROM_ENGINE = '/home/antigravity/pokeemerald-studio/rom-engine';
const STUDIO_APP = '/home/antigravity/pokeemerald-rhh-studio';
const GBA_PATH = path.join(ROM_ENGINE, 'pokeemerald.gba');
const ELF_PATH = path.join(ROM_ENGINE, 'pokeemerald.elf');

const HOENN_CN = {
  PetalburgCity: '橙华市',
  SlateportCity: '凯那市',
  MauvilleCity: '紫堇市',
  RustboroCity: '卡那兹市',
  FortreeCity: '茵郁市',
  LilycoveCity: '水静市',
  MossdeepCity: '绿岭市',
  SootopolisCity: '琉璃市',
  EverGrandeCity: '彩幽市',
  LittlerootTown: '未白镇',
  OldaleTown: '古辰镇',
  DewfordTown: '武斗镇',
  LavaridgeTown: '釜炎镇',
  FallarborTown: '秋叶镇',
  VerdanturfTown: '绿荫镇',
  PacifidlogTown: '暮水镇',
  BattleFrontier_OutsideWest: '对战开拓区(西)',
  BattleFrontier_OutsideEast: '对战开拓区(东)',
  SouthernIsland_Exterior: '南方孤岛',
  SkyPillar_Top: '天空之柱顶层',
  MeteorFalls_1F_1R: '流星瀑布1F',
  RusturfTunnel: '卡绿隧道',
  GraniteCave_1F: '石之洞窟1F',
  PetalburgWoods: '橙华森林',
  MtChimney: '烟囱山',
  JaggedPass: '凹凸山道',
  FieryPath: '热焰小径',
  MtPyre_1F: '送神山1F',
  ShoalCave_LowTideEntranceRoom: '浅滩洞穴',
  SeafloorCavern_Entrance: '海底洞窟',
  CaveOfOrigin_Entrance: '觉醒祠堂',
  VictoryRoad_1F: '冠军之路1F',
  PalletTown: '真新镇(FRLG)',
  ViridianCity: '常青市(FRLG)',
  PewterCity: '深灰市(FRLG)',
  CeruleanCity: '华蓝市(FRLG)',
  VermilionCity: '枯叶市(FRLG)',
  LavenderTown: '紫苑镇(FRLG)',
  CeladonCity: '玉虹市(FRLG)',
  FuchsiaCity: '浅红市(FRLG)',
  SaffronCity: '金黄市(FRLG)',
  CinnabarIsland: '红莲岛(FRLG)',
};

function getMapCnLabel(name) {
  if (HOENN_CN[name]) return `${HOENN_CN[name]} · ${name}`;
  const routeMatch = /^Route(\d+)$/.exec(name);
  if (routeMatch) return `${routeMatch[1]}号道路 · ${name}`;
  for (const [k, cn] of Object.entries(HOENN_CN)) {
    if (name.startsWith(k + '_')) {
      return `${cn}_${name.slice(k.length + 1)}`;
    }
  }
  return name;
}

const GROUP_CN = {
  gMapGroup_TownsAndRoutes: '丰缘城镇与道路 (主世界)',
  gMapGroup_IndoorLittleroot: '未白镇室内',
  gMapGroup_IndoorOldale: '古辰镇室内',
  gMapGroup_IndoorDewford: '武斗镇室内',
  gMapGroup_IndoorLavaridge: '釜炎镇室内',
  gMapGroup_IndoorFallarbor: '秋叶镇室内',
  gMapGroup_IndoorVerdanturf: '绿荫镇室内',
  gMapGroup_IndoorPacifidlog: '暮水镇室内',
  gMapGroup_IndoorPetalburg: '橙华市室内',
  gMapGroup_IndoorSlateport: '凯那市室内',
  gMapGroup_IndoorMauville: '紫堇市室内',
  gMapGroup_IndoorRustboro: '卡那兹市室内',
  gMapGroup_IndoorFortree: '茵郁市室内',
  gMapGroup_IndoorLilycove: '水静市室内',
  gMapGroup_IndoorMossdeep: '绿岭市室内',
  gMapGroup_IndoorSootopolis: '琉璃市室内',
  gMapGroup_IndoorEverGrande: '彩幽市/联盟室内',
  gMapGroup_Dungeons: '丰缘迷宫与洞窟',
  gMapGroup_IndoorDynamic: '秘密基地与动态室内',
  gMapGroup_SpecialArea: '对战开拓区与特殊区域',
  gMapGroup_TownsAndRoutes_Frlg: '关都城镇与道路 (火红叶绿)',
  gMapGroup_Dungeons_Frlg: '关都迷宫与洞窟 (火红叶绿)',
};

console.log('1. Reading pokeemerald.elf symbols...');
const nmOut = execFileSync('arm-none-eabi-nm', ['-S', '-n', ELF_PATH], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});

const symByName = new Map();
const symByAddr = new Map();

for (const line of nmOut.split(/\r?\n/)) {
  // Format with size: "08cc98a8 00000018 R gTileset_General"
  // Format without size: "08eaf5ac R gMapGroups"
  let m = /^([0-9a-fA-F]+)\s+([0-9a-fA-F]+)\s+([A-Za-z])\s+(\S+)$/.exec(line);
  if (m) {
    const addr = parseInt(m[1], 16);
    const size = parseInt(m[2], 16);
    const name = m[4];
    symByName.set(name, { addr, size, name });
    if (!symByAddr.has(addr) || size > 0) {
      symByAddr.set(addr, { addr, size, name });
    }
    continue;
  }
  m = /^([0-9a-fA-F]+)\s+([A-Za-z])\s+(\S+)$/.exec(line);
  if (m) {
    const addr = parseInt(m[1], 16);
    const name = m[3];
    if (!symByName.has(name)) symByName.set(name, { addr, size: 0, name });
    if (!symByAddr.has(addr)) symByAddr.set(addr, { addr, size: 0, name });
  }
}

const rom = fs.readFileSync(GBA_PATH);
const dv = new DataView(rom.buffer, rom.byteOffset, rom.byteLength);

function ptrToOff(ptr) {
  if (ptr >= 0x08000000 && ptr < 0x0a000000) return ptr - 0x08000000;
  return -1;
}

const gMapGroupsOff = ptrToOff(symByName.get('gMapGroups').addr);
const gMapLayoutsOff = ptrToOff(symByName.get('gMapLayouts').addr);
const gObjGfxPtrsSym = symByName.get('gObjectEventGraphicsInfoPointers');
const sObjPalsSym = symByName.get('sObjectEventSpritePalettes');

console.log('2. Indexing all 75+ Tileset structs in ROM...');
const tilesets = [];
for (const [name, sym] of symByName.entries()) {
  if (!name.startsWith('gTileset_')) continue;
  const off = ptrToOff(sym.addr);
  if (off < 0 || off + 24 > rom.length) continue;
  const byte0 = dv.getUint8(off);
  const isCompressed = (byte0 & 1) !== 0;
  const isSecondary = dv.getUint8(off + 1) !== 0;
  const tilesPtr = dv.getUint32(off + 4, true);
  const palsPtr = dv.getUint32(off + 8, true);
  const metatilesPtr = dv.getUint32(off + 12, true);
  const attrsPtr = dv.getUint32(off + 16, true);

  const metaSym = symByAddr.get(metatilesPtr);
  const attrSym = symByAddr.get(attrsPtr);
  // Determine metatile count & whether attributes are u32 (FRLG) or u16 (Emerald)
  let metatileCount = metaSym && metaSym.size > 0 ? Math.floor(metaSym.size / 16) : isSecondary ? 512 : 512;
  let attrBytesPerEntry = 2;
  if (metaSym && attrSym && metaSym.size > 0 && attrSym.size > 0) {
    const ratio = Math.round(attrSym.size / metatileCount);
    if (ratio === 4) attrBytesPerEntry = 4;
  }

  tilesets.push({
    name,
    offset: off,
    isCompressed,
    isSecondary,
    tilesOffset: ptrToOff(tilesPtr),
    palettesOffset: ptrToOff(palsPtr),
    metatilesOffset: ptrToOff(metatilesPtr),
    attrsOffset: ptrToOff(attrsPtr),
    metatileCount,
    attrBytesPerEntry,
  });
}
tilesets.sort((a, b) => a.name.localeCompare(b.name));

console.log('3. Indexing all Map Groups & 900+ Maps directly verified against ROM gMapGroups...');
const mapGroupsRaw = JSON.parse(
  fs.readFileSync(path.join(ROM_ENGINE, 'data/maps/map_groups.json'), 'utf8')
);
const groupOrder = mapGroupsRaw.group_order || [];
const groups = [];

for (let gIdx = 0; gIdx < groupOrder.length; gIdx++) {
  const groupName = groupOrder[gIdx];
  const mapNames = mapGroupsRaw[groupName] || [];
  const groupTablePtr = dv.getUint32(gMapGroupsOff + gIdx * 4, true);
  const groupTableOff = ptrToOff(groupTablePtr);
  if (groupTableOff < 0) continue;

  const mapEntries = [];
  for (let mIdx = 0; mIdx < mapNames.length; mIdx++) {
    const mapName = mapNames[mIdx];
    const headerPtr = dv.getUint32(groupTableOff + mIdx * 4, true);
    const headerOff = ptrToOff(headerPtr);
    if (headerOff < 0) continue;
    let mapId = `MAP_${mapName.toUpperCase()}`;
    const mapJsonPath = path.join(ROM_ENGINE, 'data/maps', mapName, 'map.json');
    if (fs.existsSync(mapJsonPath)) {
      try {
        const mj = JSON.parse(fs.readFileSync(mapJsonPath, 'utf8'));
        if (mj.id) mapId = mj.id;
      } catch {}
    }
    mapEntries.push({
      group: gIdx,
      num: mIdx,
      id: mapId,
      name: mapName,
      label: getMapCnLabel(mapName),
      headerOffset: headerOff,
    });
  }

  if (mapEntries.length > 0) {
    groups.push({
      index: gIdx,
      name: groupName,
      label: GROUP_CN[groupName] || groupName.replace('gMapGroup_', ''),
      maps: mapEntries,
    });
  }
}

console.log('4. Extracting C enums (OBJ_EVENT_GFX, MB_*, MOVEMENT_TYPE_*, WEATHER_*, MAP_TYPE_*)...');
function parseSimpleCEnum(relFile, prefix) {
  const full = path.join(ROM_ENGINE, relFile);
  if (!fs.existsSync(full)) return [];
  const txt = fs.readFileSync(full, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const out = [];
  let val = 0;
  // Find enum blocks containing prefix
  const enumRe = /enum\s*\w*\s*\{([\s\S]*?)\}/g;
  let em;
  while ((em = enumRe.exec(txt)) !== null) {
    if (!em[1].includes(prefix)) continue;
    val = 0;
    for (const rawItem of em[1].split(',')) {
      const item = rawItem.trim();
      if (!item) continue;
      const eqIdx = item.indexOf('=');
      if (eqIdx > 0) {
        const name = item.slice(0, eqIdx).trim();
        const rhs = item.slice(eqIdx + 1).trim();
        const num = /^0x[0-9a-fA-F]+$/.test(rhs) ? parseInt(rhs, 16) : /^\d+$/.test(rhs) ? parseInt(rhs, 10) : null;
        if (num !== null) val = num;
        if (name.startsWith(prefix)) out.push({ id: val, name });
        val++;
      } else if (item.startsWith(prefix)) {
        out.push({ id: val, name: item });
        val++;
      } else {
        val++;
      }
    }
  }
  // Also fallback to #define PREFIX_X 123 if file uses #define instead of enum
  if (out.length === 0) {
    const defRe = new RegExp(`#define\\s+(${prefix}[A-Z0-9_]+)\\s+(0x[0-9a-fA-F]+|\\d+)`, 'g');
    let dm;
    while ((dm = defRe.exec(txt)) !== null) {
      const v = dm[2].startsWith('0x') ? parseInt(dm[2], 16) : parseInt(dm[2], 10);
      out.push({ id: v, name: dm[1] });
    }
  }
  return out;
}

const behaviors = parseSimpleCEnum('include/constants/metatile_behaviors.h', 'MB_');
const objectGfx = parseSimpleCEnum('include/constants/event_objects.h', 'OBJ_EVENT_GFX_');
const movements = parseSimpleCEnum('include/constants/event_object_movement.h', 'MOVEMENT_TYPE_');
const weather = parseSimpleCEnum('include/constants/weather.h', 'WEATHER_');
const mapTypes = parseSimpleCEnum('include/constants/map_types.h', 'MAP_TYPE_');

const manifest = {
  engine: 'pokeemerald-expansion',
  romTitle: rom.subarray(0xa0, 0xac).toString('ascii').replace(/\0+$/, ''),
  romCode: rom.subarray(0xac, 0xb0).toString('ascii'),
  romSize: rom.length,
  freeSpaceStart: 0x01a00000, // Clean 6MB region in upper 32MB ROM (used ends at ~0x01985000)
  tables: {
    gMapGroupsOffset: gMapGroupsOff,
    gMapLayoutsOffset: gMapLayoutsOff,
    objGfxPointersOffset: ptrToOff(gObjGfxPtrsSym.addr),
    objGfxCount: Math.floor(gObjGfxPtrsSym.size / 4),
    objPalettesOffset: ptrToOff(sObjPalsSym.addr),
    objPalettesCount: Math.floor(sObjPalsSym.size / 8),
  },
  tilesets,
  groups,
  constants: {
    behaviors: behaviors.slice(0, 256),
    objectGfx: objectGfx.slice(0, 320),
    movements: movements.slice(0, 100),
    weather,
    mapTypes,
  },
};

fs.mkdirSync(path.join(STUDIO_APP, 'public', 'rom'), { recursive: true });
fs.mkdirSync(path.join(STUDIO_APP, 'public', 'cores'), { recursive: true });
fs.mkdirSync(path.join(STUDIO_APP, 'src', 'data'), { recursive: true });

const manifestPath = path.join(STUDIO_APP, 'public', 'rom', 'rhh-manifest.json');
fs.writeFileSync(manifestPath, JSON.stringify(manifest));
console.log(
  `Saved rhh-manifest.json (${(fs.statSync(manifestPath).size / 1024).toFixed(1)} KB) — Groups: ${groups.length}, Total Maps: ${groups.reduce((s, g) => s + g.maps.length, 0)}, Tilesets: ${tilesets.length}, ObjGfx: ${objectGfx.length}, Behaviors: ${behaviors.length}`
);

// Verify freeSpaceStart in pokeemerald.gba is 100% untouched (0xFF or 0x00)!
let nonEmptyInFree = 0;
for (let i = manifest.freeSpaceStart; i < rom.length; i++) {
  if (rom[i] !== 0xff && rom[i] !== 0x00) nonEmptyInFree++;
}
console.log(`Free space check [0x01A00000..0x02000000]: non-empty bytes = ${nonEmptyInFree}`);

console.log('5. Compressing pokeemerald.gba into 3 fast-download gzip chunks...');
const gzRom = zlib.gzipSync(rom, { level: 9 });
const chunkSize = Math.ceil(gzRom.length / 3);
const chunkMeta = [];
for (let c = 0; c < 3; c++) {
  const slice = gzRom.subarray(c * chunkSize, Math.min(gzRom.length, (c + 1) * chunkSize));
  const fname = `pokeemerald-rhh.gz.part${c}`;
  fs.writeFileSync(path.join(STUDIO_APP, 'public', 'rom', fname), slice);
  chunkMeta.push({ file: fname, bytes: slice.length });
}
fs.writeFileSync(
  path.join(STUDIO_APP, 'public', 'rom', 'rom-chunks.json'),
  JSON.stringify({ totalGzBytes: gzRom.length, rawRomBytes: rom.length, chunks: chunkMeta }, null, 2)
);
console.log('ROM chunks written:', chunkMeta);

// Copy local single-threaded mGBA WASM core
fs.copyFileSync(
  '/home/antigravity/pokeemerald-studio/app/public/cores/mgba_libretro.js',
  path.join(STUDIO_APP, 'public', 'cores', 'mgba_libretro.js')
);
fs.copyFileSync(
  '/home/antigravity/pokeemerald-studio/app/public/cores/mgba_libretro.wasm',
  path.join(STUDIO_APP, 'public', 'cores', 'mgba_libretro.wasm')
);
console.log('Copied mgba_libretro.js & mgba_libretro.wasm!');
