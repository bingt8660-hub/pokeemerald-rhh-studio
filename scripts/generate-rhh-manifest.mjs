import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

const ROM_ENGINE = '/home/antigravity/pokeemerald-studio/rom-engine';
const STUDIO_APP = '/home/antigravity/pokeemerald-rhh-studio';
const SCRATCH_DIR =
  '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/ff74bdab-48a8-49b7-8b2d-96175c6a8397/scratch';
const GBA_PATH = path.join(ROM_ENGINE, 'pokeemerald.gba');
const ELF_PATH = path.join(ROM_ENGINE, 'pokeemerald.elf');
const REBUILD_CHUNKS = process.argv.includes('--rebuild-chunks');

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
};

function getMapCnLabel(name) {
  if (HOENN_CN[name]) return `${HOENN_CN[name]} · ${name}`;
  const routeMatch = /^Route(\d+)$/.exec(name);
  if (routeMatch) return `${routeMatch[1]}号道路 · ${name}`;
  for (const [k, cn] of Object.entries(HOENN_CN)) {
    if (name.startsWith(k + '_')) return `${cn}_${name.slice(k.length + 1)}`;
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
};

function ptrToOff(ptr) {
  if (ptr >= 0x08000000 && ptr < 0x0a000000) return ptr - 0x08000000;
  return -1;
}

function normKey(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/♀/g, 'f')
    .replace(/♂/g, 'm')
    .replace(/[^a-z0-9]/g, '');
}

function loadPokeApiCsvNames(csvPath) {
  const byIdEn = new Map();
  const byIdCn = new Map();
  if (!fs.existsSync(csvPath)) return { enToCn: new Map(), enDisplay: new Map() };
  const lines = fs.readFileSync(csvPath, 'utf8').split(/\r?\n/);
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const parts = line.split(',');
    if (parts.length < 3) continue;
    const id = parseInt(parts[0], 10);
    const lang = parseInt(parts[1], 10);
    const name = parts[2].trim();
    if (lang === 9) byIdEn.set(id, name);
    else if (lang === 12) byIdCn.set(id, name);
  }
  const enToCn = new Map();
  const enDisplay = new Map();
  for (const [id, en] of byIdEn.entries()) {
    const k = normKey(en);
    const cn = byIdCn.get(id);
    if (cn) enToCn.set(k, cn);
    enDisplay.set(k, en);
  }
  return { enToCn, enDisplay };
}

function parseSimpleCEnum(relFile, prefix) {
  const full = path.join(ROM_ENGINE, relFile);
  if (!fs.existsSync(full)) return [];
  const txt = fs.readFileSync(full, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const out = [];
  const seen = new Set();
  const enumRe = /enum(?:\s+__attribute__\s*\(\([^)]*\)\))?\s*\w*\s*\{([\s\S]*?)\}/g;
  let em;
  while ((em = enumRe.exec(txt)) !== null) {
    if (!em[1].includes(prefix)) continue;
    let val = 0;
    const namedVals = new Map();
    for (const rawItem of em[1].split(',')) {
      const item = rawItem.trim();
      if (!item || item.startsWith('#')) continue;
      const eqIdx = item.indexOf('=');
      if (eqIdx > 0) {
        const name = item.slice(0, eqIdx).trim();
        const rhs = item.slice(eqIdx + 1).trim();
        let num = null;
        if (/^0x[0-9a-fA-F]+$/.test(rhs)) num = parseInt(rhs, 16);
        else if (/^\d+$/.test(rhs)) num = parseInt(rhs, 10);
        else if (namedVals.has(rhs)) num = namedVals.get(rhs);
        if (num !== null) val = num;
        namedVals.set(name, val);
        if (name.startsWith(prefix) && !seen.has(name)) {
          seen.add(name);
          out.push({ id: val, name });
        }
        val++;
      } else {
        namedVals.set(item, val);
        if (item.startsWith(prefix) && !seen.has(item)) {
          seen.add(item);
          out.push({ id: val, name: item });
        }
        val++;
      }
    }
  }
  if (out.length === 0) {
    const defRe = new RegExp(`#define\\s+(${prefix}[A-Z0-9_]+)\\s+(0x[0-9a-fA-F]+|\\d+)`, 'g');
    let dm;
    while ((dm = defRe.exec(txt)) !== null) {
      const v = dm[2].startsWith('0x') ? parseInt(dm[2], 16) : parseInt(dm[2], 10);
      if (!seen.has(dm[1])) {
        seen.add(dm[1]);
        out.push({ id: v, name: dm[1] });
      }
    }
  }
  return out;
}

console.log('1. Reading pokeemerald.elf symbols...');
const nmOut = execFileSync('arm-none-eabi-nm', ['-S', '-n', ELF_PATH], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});

const symByName = new Map();
const symByAddr = new Map();
for (const line of nmOut.split(/\r?\n/)) {
  let m = /^([0-9a-fA-F]+)\s+([0-9a-fA-F]+)\s+([A-Za-z])\s+(\S+)$/.exec(line);
  if (m) {
    const addr = parseInt(m[1], 16);
    const size = parseInt(m[2], 16);
    const name = m[4];
    symByName.set(name, { addr, size, name });
    if (!symByAddr.has(addr) || size > 0) symByAddr.set(addr, { addr, size, name });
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

const gMapGroupsOff = ptrToOff(symByName.get('gMapGroups').addr);
const gMapLayoutsOff = ptrToOff(symByName.get('gMapLayouts').addr);
const gObjGfxPtrsSym = symByName.get('gObjectEventGraphicsInfoPointers');
const sObjPalsSym = symByName.get('sObjectEventSpritePalettes');
const gWildSym = symByName.get('gWildMonHeaders');
const gWildMonHeadersOff = gWildSym ? ptrToOff(gWildSym.addr) : -1;

let wildMonHeaderCount = 0;
const wildMonHeaderRefs = [];
if (gWildMonHeadersOff >= 0) {
  while (
    gWildMonHeadersOff + (wildMonHeaderCount + 1) * 84 <= rom.length &&
    dv.getUint8(gWildMonHeadersOff + wildMonHeaderCount * 84) !== 0xff
  ) {
    wildMonHeaderCount++;
  }
  const wildPtr = (0x08000000 + gWildMonHeadersOff) >>> 0;
  for (let i = 0; i < Math.min(0x00480000, rom.length); i += 4) {
    if (dv.getUint32(i, true) === wildPtr) wildMonHeaderRefs.push(i);
  }
}

console.log('2. Indexing Tilesets...');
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
  const metatileCount = metaSym && metaSym.size > 0 ? Math.floor(metaSym.size / 16) : 512;
  let attrBytesPerEntry = 2;
  if (metaSym && attrSym && metaSym.size > 0 && attrSym.size > 0) {
    if (Math.round(attrSym.size / metatileCount) === 4) attrBytesPerEntry = 4;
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

console.log('3. Indexing 518 Maps + Decomp Symbol Metadata & scripts.inc...');
const mapGroupsRaw = JSON.parse(
  fs.readFileSync(path.join(ROM_ENGINE, 'data/maps/map_groups.json'), 'utf8')
);
const groups = [];
const decompScriptsBundle = {};

for (let gIdx = 0; gIdx < (mapGroupsRaw.group_order || []).length; gIdx++) {
  const groupName = mapGroupsRaw.group_order[gIdx];
  const mapNames = mapGroupsRaw[groupName] || [];
  const groupTableOff = ptrToOff(dv.getUint32(gMapGroupsOff + gIdx * 4, true));
  if (groupTableOff < 0) continue;

  const mapEntries = [];
  for (let mIdx = 0; mIdx < mapNames.length; mIdx++) {
    const mapName = mapNames[mIdx];
    const headerOff = ptrToOff(dv.getUint32(groupTableOff + mIdx * 4, true));
    if (headerOff < 0) continue;

    let mapId = `MAP_${mapName.toUpperCase()}`;
    const mapJsonPath = path.join(ROM_ENGINE, 'data/maps', mapName, 'map.json');
    const scriptsPath = path.join(ROM_ENGINE, 'data/maps', mapName, 'scripts.inc');
    let objMeta = [];
    let coordMeta = [];
    let bgMeta = [];
    let layoutId = '';
    if (fs.existsSync(mapJsonPath)) {
      try {
        const mj = JSON.parse(fs.readFileSync(mapJsonPath, 'utf8'));
        if (mj.id) mapId = mj.id;
        layoutId = mj.layout || '';
        objMeta = (mj.object_events || []).map((o) => ({
          localIdSymbol: o.local_id || '',
          scriptSymbol: o.script || '0x0',
          flagSymbol: o.flag || '0',
          trainerTypeSymbol: o.trainer_type || 'TRAINER_TYPE_NONE',
        }));
        coordMeta = (mj.coord_events || []).map((c) => ({
          varSymbol: c.var || '0',
          scriptSymbol: c.script || '0x0',
        }));
        bgMeta = (mj.bg_events || []).map((b) => ({
          scriptSymbol: b.script || '0x0',
          type: b.type || 'sign',
        }));
      } catch {}
    }

    const scriptsInc = fs.existsSync(scriptsPath) ? fs.readFileSync(scriptsPath, 'utf8') : '';
    decompScriptsBundle[mapName] = {
      layoutId,
      objectEventsMeta: objMeta,
      coordEventsMeta: coordMeta,
      bgEventsMeta: bgMeta,
      scriptsInc,
    };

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

console.log('4. Building Full Gen 1-9 Chinese + English Pokémon Species & Item Dictionaries...');
const speciesCsv = loadPokeApiCsvNames(path.join(SCRATCH_DIR, 'pokemon_species_names.csv'));
const itemCsv = loadPokeApiCsvNames(path.join(SCRATCH_DIR, 'item_names.csv'));

const FORM_SUFFIX_CN = [
  ['_MEGA_X', ' (Mega X)'],
  ['_MEGA_Y', ' (Mega Y)'],
  ['_MEGA', ' (Mega)'],
  ['_PRIMAL', ' (原始回归)'],
  ['_ALOLA', ' (阿罗拉)'],
  ['_GALAR', ' (伽勒尔)'],
  ['_HISUI', ' (洗翠)'],
  ['_PALDEA_COMBAT', ' (帕底亚·斗战)'],
  ['_PALDEA_BLAZE', ' (帕底亚·火炽)'],
  ['_PALDEA_AQUA', ' (帕底亚·水澜)'],
  ['_PALDEA', ' (帕底亚)'],
  ['_GMAX', ' (超极巨化)'],
  ['_ORIGIN', ' (起源形态)'],
  ['_THERIAN', ' (灵兽形态)'],
  ['_ATTACK', ' (攻击形态)'],
  ['_DEFENSE', ' (防御形态)'],
  ['_SPEED', ' (速度形态)'],
  ['_BLACK', ' (暗黑)'],
  ['_WHITE', ' (焰白)'],
  ['_DUSK_MANE', ' (黄昏之鬃)'],
  ['_DAWN_WINGS', ' (拂晓之翼)'],
  ['_ULTRA', ' (究极)'],
  ['_CROWNED', ' (剑/盾之王)'],
  ['_ICE_RIDER', ' (骑白马)'],
  ['_SHADOW_RIDER', ' (骑黑马)'],
  ['_BLOODMOON', ' (赫月)'],
  ['_CORNERSTONE', ' (础石面具)'],
  ['_WELLSPRING', ' (水井面具)'],
  ['_HEARTHFLAME', ' (火灶面具)'],
];

const rawSpecies = parseSimpleCEnum('include/constants/species.h', 'SPECIES_');
const speciesById = new Map();
for (const sp of rawSpecies) {
  if (sp.id <= 0 || sp.name === 'SPECIES_EGG' || sp.name === 'SPECIES_COUNT' || sp.name.startsWith('SPECIES_OLD_UNOWN')) {
    continue;
  }
  if (speciesById.has(sp.id)) continue; // Keep primary canonical name for each numeric species ID
  const rawBase = sp.name.slice('SPECIES_'.length);
  let suffixCn = '';
  let baseRaw = rawBase;
  for (const [suf, cnTag] of FORM_SUFFIX_CN) {
    if (rawBase.endsWith(suf)) {
      suffixCn = cnTag;
      baseRaw = rawBase.slice(0, -suf.length);
      break;
    }
  }
  const kFull = normKey(rawBase);
  const kBase = normKey(baseRaw);
  const cnBase =
    speciesCsv.enToCn.get(kFull) ||
    speciesCsv.enToCn.get(kBase) ||
    speciesCsv.enToCn.get(normKey(baseRaw.split('_')[0])) ||
    '';
  const enNice =
    speciesCsv.enDisplay.get(kFull) ||
    rawBase
      .split('_')
      .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
      .join(' ');
  const cnName = cnBase ? `${cnBase}${suffixCn}` : enNice;
  speciesById.set(sp.id, {
    id: sp.id,
    macro: sp.name,
    cn: cnName,
    en: enNice,
  });
}
const speciesList = Array.from(speciesById.values()).sort((a, b) => a.id - b.id);

// Build popular items list for NPC Script Builder
const FEATURED_ITEMS = [
  'ITEM_MASTER_BALL',
  'ITEM_ULTRA_BALL',
  'ITEM_GREAT_BALL',
  'ITEM_POKE_BALL',
  'ITEM_PREMIER_BALL',
  'ITEM_LUXURY_BALL',
  'ITEM_RARE_CANDY',
  'ITEM_EXP_CANDY_XL',
  'ITEM_POTION',
  'ITEM_SUPER_POTION',
  'ITEM_HYPER_POTION',
  'ITEM_MAX_POTION',
  'ITEM_FULL_RESTORE',
  'ITEM_REVIVE',
  'ITEM_MAX_REVIVE',
  'ITEM_EXP_SHARE',
  'ITEM_SHINY_CHARM',
  'ITEM_OVAL_CHARM',
  'ITEM_ABILITY_PATCH',
  'ITEM_ABILITY_CAPSULE',
  'ITEM_GOLD_BOTTLE_CAP',
  'ITEM_LEFTOVERS',
  'ITEM_CHOICE_BAND',
  'ITEM_CHOICE_SCARF',
  'ITEM_CHOICE_SPECS',
  'ITEM_LIFE_ORB',
  'ITEM_FOCUS_SASH',
  'ITEM_LUCKY_EGG',
  'ITEM_SOOTHE_BELL',
  'ITEM_SACRED_ASH',
  'ITEM_NUGGET',
  'ITEM_BIG_NUGGET',
];
const rawItems = parseSimpleCEnum('include/constants/items.h', 'ITEM_');
const itemByMacro = new Map(rawItems.map((it) => [it.name, it]));
const featuredItemsOut = [];
for (const macro of FEATURED_ITEMS) {
  const found = itemByMacro.get(macro);
  if (!found) continue;
  const k = normKey(macro.slice('ITEM_'.length));
  const cn = itemCsv.enToCn.get(k) || macro.slice('ITEM_'.length);
  featuredItemsOut.push({ id: found.id, name: macro, cn });
}

function readConfigFlag(relFile, macro) {
  const full = path.join(ROM_ENGINE, relFile);
  if (!fs.existsSync(full)) return false;
  const m = new RegExp(`^#define\\s+${macro}\\s+(\\S+)`, 'm').exec(fs.readFileSync(full, 'utf8'));
  return m ? m[1] === 'TRUE' || m[1] === '1' || m[1] === 'GEN_LATEST' : false;
}

const activeConfigFlags = {
  OW_FOLLOWERS_ENABLED: readConfigFlag('include/config/overworld.h', 'OW_FOLLOWERS_ENABLED'),
  OW_FOLLOWERS_BOBBING: readConfigFlag('include/config/overworld.h', 'OW_FOLLOWERS_BOBBING'),
  OW_FOLLOWERS_POKEBALLS: readConfigFlag('include/config/overworld.h', 'OW_FOLLOWERS_POKEBALLS'),
  OW_FOLLOWERS_WEATHER_FORMS: readConfigFlag('include/config/overworld.h', 'OW_FOLLOWERS_WEATHER_FORMS'),
  OW_FOLLOWERS_COPY_WILD_PKMN: readConfigFlag('include/config/overworld.h', 'OW_FOLLOWERS_COPY_WILD_PKMN'),
  OW_RUNNING_INDOORS: readConfigFlag('include/config/overworld.h', 'OW_RUNNING_INDOORS'),
  OW_TIME_OF_DAY_ENCOUNTERS: readConfigFlag('include/config/overworld.h', 'OW_TIME_OF_DAY_ENCOUNTERS'),
  FNPC_ENABLE_NPC_FOLLOWERS: readConfigFlag('include/config/follower_npc.h', 'FNPC_ENABLE_NPC_FOLLOWERS'),
};

const baseObjectGfx = parseSimpleCEnum('include/constants/event_objects.h', 'OBJ_EVENT_GFX_');
const maxBaseGfxId = baseObjectGfx.reduce((m, x) => Math.max(m, x.id), -1);
const numObjEventGfx = maxBaseGfxId + 1;
const hexDigits = '0123456789ABCDEF';
const fullObjectGfx = [
  ...baseObjectGfx,
  ...Array.from({ length: 16 }, (_, i) => ({
    id: numObjEventGfx + 1 + i,
    name: `OBJ_EVENT_GFX_VAR_${hexDigits[i]}`,
  })),
];

const gSpeciesInfoSym = symByName.get('gSpeciesInfo');
const gMonIconPalettesSym = symByName.get('gMonIconPalettes');
const studioCustom1Entry = fullObjectGfx.find((x) => x.name === 'OBJ_EVENT_GFX_STUDIO_CUSTOM_1');
const studioCustomCount = fullObjectGfx.filter((x) => /^OBJ_EVENT_GFX_STUDIO_CUSTOM_\d+$/.test(x.name)).length;

const manifest = {
  engine: 'pokeemerald-expansion',
  builtAt: new Date().toISOString(),
  romTitle: rom.subarray(0xa0, 0xac).toString('ascii').replace(/\0+$/, ''),
  romCode: rom.subarray(0xac, 0xb0).toString('ascii'),
  romSize: rom.length,
  freeSpaceStart: 0x01a00000,
  activeConfigFlags,
  tables: {
    gMapGroupsOffset: gMapGroupsOff,
    gMapLayoutsOffset: gMapLayoutsOff,
    objGfxPointersOffset: ptrToOff(gObjGfxPtrsSym.addr),
    objGfxCount: Math.floor(gObjGfxPtrsSym.size / 4),
    objPalettesOffset: ptrToOff(sObjPalsSym.addr),
    objPalettesCount: Math.floor(sObjPalsSym.size / 8),
    gWildMonHeadersOffset: gWildMonHeadersOff,
    wildMonHeaderCount,
    wildMonHeaderRefs,
    gSpeciesInfoOffset: gSpeciesInfoSym ? ptrToOff(gSpeciesInfoSym.addr) : -1,
    speciesInfoSize: 264,
    speciesInfoCount: gSpeciesInfoSym ? Math.floor(gSpeciesInfoSym.size / 264) : 0,
    gMonIconPalettesOffset: gMonIconPalettesSym ? ptrToOff(gMonIconPalettesSym.addr) : -1,
    studioCustomGfxStartId: studioCustom1Entry ? studioCustom1Entry.id : -1,
    studioCustomGfxCount: studioCustomCount,
  },
  tilesets,
  groups,
  constants: {
    behaviors: parseSimpleCEnum('include/constants/metatile_behaviors.h', 'MB_'),
    objectGfx: fullObjectGfx,
    movements: parseSimpleCEnum('include/constants/event_object_movement.h', 'MOVEMENT_TYPE_'),
    weather: parseSimpleCEnum('include/constants/weather.h', 'WEATHER_'),
    mapTypes: parseSimpleCEnum('include/constants/map_types.h', 'MAP_TYPE_'),
    items: featuredItemsOut,
  },
};

fs.mkdirSync(path.join(STUDIO_APP, 'public', 'rom'), { recursive: true });
const manifestPath = path.join(STUDIO_APP, 'public', 'rom', 'rhh-manifest.json');
fs.writeFileSync(manifestPath, JSON.stringify(manifest));

const speciesPath = path.join(STUDIO_APP, 'public', 'rom', 'rhh-species.json');
fs.writeFileSync(speciesPath, JSON.stringify(speciesList));

const scriptsGzPath = path.join(STUDIO_APP, 'public', 'rom', 'rhh-decomp-scripts.json.gz');
fs.writeFileSync(scriptsGzPath, zlib.gzipSync(JSON.stringify(decompScriptsBundle), { level: 9 }));

console.log(
  `Saved rhh-manifest.json (${(fs.statSync(manifestPath).size / 1024).toFixed(1)} KB)` +
    ` | rhh-species.json (${(fs.statSync(speciesPath).size / 1024).toFixed(1)} KB, ${speciesList.length} species)` +
    ` | rhh-decomp-scripts.json.gz (${(fs.statSync(scriptsGzPath).size / 1024).toFixed(1)} KB)` +
    ` | WildHeaders: ${wildMonHeaderCount} (${wildMonHeaderRefs.length} refs)`
);

// Spot-check sample Chinese species names
for (const sample of ['SPECIES_PIKACHU', 'SPECIES_RAYQUAZA', 'SPECIES_RALTS', 'SPECIES_VULPIX_ALOLA', 'SPECIES_SPRIGATITO', 'SPECIES_KORAIDON']) {
  const f = speciesList.find((x) => x.macro === sample);
  console.log('  Sample species:', f);
}

if (REBUILD_CHUNKS) {
  console.log('5. Rebuilding 3 gzipped ROM chunks...');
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
}
