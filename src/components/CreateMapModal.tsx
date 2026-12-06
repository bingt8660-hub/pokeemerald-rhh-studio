import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Copy,
  DoorOpen,
  Grid3x3,
  Layers,
  MapPin,
  MapPlus,
  Music,
  RotateCcw,
  Search,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import { renderMetatileAtlas, unpackBlock } from '../rom/canvasRenderer';
import { getMapTypeCnLabel, getTilesetCnLabel, getWeatherCnLabel } from '../rom/i18nCn';
import {
  getMergedMusicOptions,
  MUSIC_CATEGORY_LABELS,
  type MusicCategory,
} from '../rom/musicCatalog';
import type { RhhRomEngine } from '../rom/rhhRomEngine';
import type { EditableMapState, RhhManifest } from '../rom/types';

export interface CreateMapRequest {
  mode: 'blank' | 'clone';
  name: string; // PascalCase, e.g. "SkySanctuary" (/^[A-Z][A-Za-z0-9_]{1,42}$/)
  id: string; // e.g. "MAP_SKY_SANCTUARY"
  layoutId: string; // e.g. "LAYOUT_SKY_SANCTUARY"
  cnLabel: string; // e.g. "天空圣殿" (optional display label, fallback to name)
  groupIndex: number; // manifest group index
  groupName: string; // e.g. "gMapGroup_Dungeons"
  templateGroup: number; // source/template map group to read tilesets (and layout if clone)
  templateNum: number; // source/template map num
  templateMapName: string;
  width: number; // 10..64 (for clone defaults to source width)
  height: number; // 10..64 (for clone defaults to source height)
  fillMetatileId: number; // for blank mode fill tile (0..1023)
  copyEvents: boolean; // for clone mode: whether to copy NPCs/warps/signs (with safe cleared script symbols to prevent duplicate ASM labels!)
  musicId: number; // selected BGM ID from musicCatalog
  weatherId: number; // selected weather constant ID
  mapTypeId: number; // selected mapType constant ID
  flagsByte: number; // bit1 cycling, bit2 escaping, bit4 running, bit8 showMapName
  requiresFlash: boolean;
  regionMapSection: string; // e.g. "MAPSEC_LITTLEROOT_TOWN"
  battleScene: string; // e.g. "MAP_BATTLE_SCENE_NORMAL"
  createPairedWarp: boolean; // auto place 2-way warp connecting activeMap <-> newMap!
  activeMapWarpX: number;
  activeMapWarpY: number;
}

export interface CreateMapModalProps {
  engine: RhhRomEngine;
  manifest: RhhManifest;
  activeMap: EditableMapState;
  existingMapNames: string[]; // all manifest + pending new map names (lowercase compare for safety)
  existingMapIds: string[]; // all MAP_* IDs
  onCreateMap: (req: CreateMapRequest) => void;
  onClose: () => void;
}

interface FlatMapOption {
  key: string;
  group: number;
  groupName: string;
  groupLabel: string;
  num: number;
  id: string;
  name: string;
  label: string;
  isActive: boolean;
  isFrlgName: boolean;
}

interface BlankStylePreset {
  key: 'town' | 'route' | 'indoor' | 'dungeon';
  emoji: string;
  title: string;
  subtitle: string;
  templateCandidates: string[];
  width: number;
  height: number;
  musicId: number;
  mapTypeMacro: string;
  fallbackMapTypeId: number;
  weatherMacro: string;
  fallbackWeatherId: number;
  flagsByte: number;
  requiresFlash: boolean;
  preferredGroupNames: string[];
  regionMapSection: string;
  battleScene: string;
  accent: string;
}

const MIN_MAP_DIM = 10;
const MAX_MAP_DIM = 64;
const MAX_METATILE_ID = 1023;
const MAX_MACRO_LEN = 64;
const MAP_NAME_REGEX = /^[A-Z][A-Za-z0-9_]{1,42}$/;

const BLANK_STYLE_PRESETS: readonly BlankStylePreset[] = [
  {
    key: 'town',
    emoji: '🌿',
    title: '野外城镇 / 草地',
    subtitle: '草坪步道 · 城镇建筑',
    templateCandidates: ['LittlerootTown', 'OldaleTown', 'PetalburgCity'],
    width: 24,
    height: 20,
    musicId: 405, // MUS_LITTLEROOT
    mapTypeMacro: 'MAP_TYPE_TOWN',
    fallbackMapTypeId: 1,
    weatherMacro: 'WEATHER_SUNNY',
    fallbackWeatherId: 2,
    flagsByte: 1 | 4 | 8, // cycling + running + showMapName
    requiresFlash: false,
    preferredGroupNames: ['gMapGroup_TownsAndRoutes'],
    regionMapSection: 'MAPSEC_LITTLEROOT_TOWN',
    battleScene: 'MAP_BATTLE_SCENE_NORMAL',
    accent: 'hsl(156, 70%, 48%)',
  },
  {
    key: 'route',
    emoji: '🛣️',
    title: '野外道路',
    subtitle: '树林草丛 · 冒险通路',
    templateCandidates: ['Route101', 'Route102', 'Route103'],
    width: 24,
    height: 24,
    musicId: 359, // MUS_ROUTE101
    mapTypeMacro: 'MAP_TYPE_ROUTE',
    fallbackMapTypeId: 3,
    weatherMacro: 'WEATHER_SUNNY',
    fallbackWeatherId: 2,
    flagsByte: 1 | 4 | 8, // cycling + running + showMapName
    requiresFlash: false,
    preferredGroupNames: ['gMapGroup_TownsAndRoutes'],
    regionMapSection: 'MAPSEC_ROUTE_101',
    battleScene: 'MAP_BATTLE_SCENE_NORMAL',
    accent: 'hsl(92, 62%, 50%)',
  },
  {
    key: 'indoor',
    emoji: '🏠',
    title: '室内房间',
    subtitle: '民居小屋 · 室内据点',
    templateCandidates: [
      'LittlerootTown_BrendansHouse_1F',
      'LittlerootTown_MaysHouse_1F',
      'OldaleTown_House1',
    ],
    width: 14,
    height: 12,
    musicId: 405, // MUS_LITTLEROOT
    mapTypeMacro: 'MAP_TYPE_INDOOR',
    fallbackMapTypeId: 8,
    weatherMacro: 'WEATHER_NONE',
    fallbackWeatherId: 0,
    flagsByte: 4, // running only
    requiresFlash: false,
    preferredGroupNames: ['gMapGroup_IndoorLittleroot', 'gMapGroup_IndoorDynamic'],
    regionMapSection: 'MAPSEC_LITTLEROOT_TOWN',
    battleScene: 'MAP_BATTLE_SCENE_NORMAL',
    accent: 'hsl(38, 92%, 56%)',
  },
  {
    key: 'dungeon',
    emoji: '🪨',
    title: '神秘洞窟 / 神兽秘境',
    subtitle: '幽暗岩窟 · 遗迹殿堂',
    templateCandidates: ['CaveOfOrigin_Entrance', 'GraniteCave_1F', 'MeteorFalls_1F_1R'],
    width: 24,
    height: 20,
    musicId: 386, // MUS_CAVE_OF_ORIGIN
    mapTypeMacro: 'MAP_TYPE_UNDERGROUND',
    fallbackMapTypeId: 4,
    weatherMacro: 'WEATHER_SHADE',
    fallbackWeatherId: 11,
    flagsByte: 1 | 2 | 4 | 8, // cycling + escaping + running + showMapName
    requiresFlash: false,
    preferredGroupNames: ['gMapGroup_Dungeons'],
    regionMapSection: 'MAPSEC_CAVE_OF_ORIGIN',
    battleScene: 'MAP_BATTLE_SCENE_NORMAL',
    accent: 'hsl(199, 86%, 58%)',
  },
];

const QUICK_SIZES: readonly [number, number, string][] = [
  [14, 12, '小屋'],
  [20, 18, '紧凑'],
  [24, 20, '标准'],
  [32, 28, '宽阔'],
  [40, 32, '大型'],
];

const INSPIRATION_NAMES: readonly { base: string; cn: string }[] = [
  { base: 'SkySanctuary', cn: '天空圣殿' },
  { base: 'SecretGarden', cn: '秘密花园' },
  { base: 'DragonShrine', cn: '龙之神殿' },
  { base: 'StarlightCave', cn: '星光洞窟' },
  { base: 'HiddenLab', cn: '秘密研究所' },
];

const MUSIC_CATEGORIES: readonly (MusicCategory | 'all')[] = [
  'all',
  'town',
  'route',
  'dungeon',
  'indoor',
  'story',
  'frontier',
  'battle',
  'frlg',
  'other',
];

const BATTLE_SCENE_OPTIONS: readonly { value: string; label: string }[] = [
  { value: 'MAP_BATTLE_SCENE_NORMAL', label: '通用野外 / 默认 (NORMAL)' },
  { value: 'MAP_BATTLE_SCENE_GYM', label: '宝可梦道馆 (GYM)' },
  { value: 'MAP_BATTLE_SCENE_MAGMA', label: '火岩队基地 (MAGMA)' },
  { value: 'MAP_BATTLE_SCENE_AQUA', label: '水舰队基地 (AQUA)' },
  { value: 'MAP_BATTLE_SCENE_INDOOR_1', label: '室内场景 1 · 民居 (INDOOR_1)' },
  { value: 'MAP_BATTLE_SCENE_INDOOR_2', label: '室内场景 2 · 设施 (INDOOR_2)' },
  { value: 'MAP_BATTLE_SCENE_FRONTIER', label: '对战开拓区 (FRONTIER)' },
];

const REGION_MAPSEC_OPTIONS: readonly { value: string; label: string }[] = [
  { value: 'MAPSEC_LITTLEROOT_TOWN', label: '未白镇 (LITTLEROOT_TOWN)' },
  { value: 'MAPSEC_OLDALE_TOWN', label: '古辰镇 (OLDALE_TOWN)' },
  { value: 'MAPSEC_PETALBURG_CITY', label: '橙华市 (PETALBURG_CITY)' },
  { value: 'MAPSEC_RUSTBORO_CITY', label: '卡那兹市 (RUSTBORO_CITY)' },
  { value: 'MAPSEC_DEWFORD_TOWN', label: '武斗镇 (DEWFORD_TOWN)' },
  { value: 'MAPSEC_SLATEPORT_CITY', label: '凯那市 (SLATEPORT_CITY)' },
  { value: 'MAPSEC_MAUVILLE_CITY', label: '紫堇市 (MAUVILLE_CITY)' },
  { value: 'MAPSEC_VERDANTURF_TOWN', label: '绿荫镇 (VERDANTURF_TOWN)' },
  { value: 'MAPSEC_FALLARBOR_TOWN', label: '秋叶镇 (FALLARBOR_TOWN)' },
  { value: 'MAPSEC_LAVARIDGE_TOWN', label: '釜炎镇 (LAVARIDGE_TOWN)' },
  { value: 'MAPSEC_FORTREE_CITY', label: '茵郁市 (FORTREE_CITY)' },
  { value: 'MAPSEC_LILYCOVE_CITY', label: '水静市 (LILYCOVE_CITY)' },
  { value: 'MAPSEC_MOSSDEEP_CITY', label: '绿岭市 (MOSSDEEP_CITY)' },
  { value: 'MAPSEC_SOOTOPOLIS_CITY', label: '琉璃市 (SOOTOPOLIS_CITY)' },
  { value: 'MAPSEC_PACIFIDLOG_TOWN', label: '暮水镇 (PACIFIDLOG_TOWN)' },
  { value: 'MAPSEC_EVER_GRANDE_CITY', label: '彩幽市 (EVER_GRANDE_CITY)' },
  { value: 'MAPSEC_ROUTE_101', label: '101号道路 (ROUTE_101)' },
  { value: 'MAPSEC_ROUTE_102', label: '102号道路 (ROUTE_102)' },
  { value: 'MAPSEC_ROUTE_103', label: '103号道路 (ROUTE_103)' },
  { value: 'MAPSEC_ROUTE_110', label: '110号道路 (ROUTE_110)' },
  { value: 'MAPSEC_ROUTE_119', label: '119号道路 (ROUTE_119)' },
  { value: 'MAPSEC_PETALBURG_WOODS', label: '橙华森林 (PETALBURG_WOODS)' },
  { value: 'MAPSEC_GRANITE_CAVE', label: '石之洞窟 (GRANITE_CAVE)' },
  { value: 'MAPSEC_METEOR_FALLS', label: '流星瀑布 (METEOR_FALLS)' },
  { value: 'MAPSEC_MT_PYRE', label: '送神山 (MT_PYRE)' },
  { value: 'MAPSEC_CAVE_OF_ORIGIN', label: '觉醒祠堂 (CAVE_OF_ORIGIN)' },
  { value: 'MAPSEC_VICTORY_ROAD', label: '冠军之路 (VICTORY_ROAD)' },
  { value: 'MAPSEC_SKY_PILLAR', label: '天空之柱 (SKY_PILLAR)' },
  { value: 'MAPSEC_BATTLE_FRONTIER', label: '对战开拓区 (BATTLE_FRONTIER)' },
  { value: 'MAPSEC_SOUTHERN_ISLAND', label: '南方孤岛 (SOUTHERN_ISLAND)' },
  { value: 'MAPSEC_NAVEL_ROCK', label: '脐之岩 (NAVEL_ROCK)' },
  { value: 'MAPSEC_BIRTH_ISLAND', label: '诞生之岛 (BIRTH_ISLAND)' },
  { value: 'MAPSEC_FARAWAY_ISLAND', label: '远离孤岛 (FARAWAY_ISLAND)' },
  { value: 'MAPSEC_SECRET_BASE', label: '秘密基地 (SECRET_BASE)' },
  { value: 'MAPSEC_DYNAMIC', label: '动态区域 (DYNAMIC)' },
];

const FLAG_CHECKS: readonly { bit: number; label: string }[] = [
  { bit: 1, label: '允许骑自行车' },
  { bit: 2, label: '允许穿洞绳/挖洞' },
  { bit: 4, label: '允许按B跑步' },
  { bit: 8, label: '进图弹出地名框' },
];

function clampInt(val: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function makeMapKey(group: number, num: number, name: string): string {
  return `${group}:${num}:${name}`;
}

/**
 * Converts PascalCase map names into pokeemerald UPPER_SNAKE_CASE macros.
 * Examples:
 * - "SkySanctuary" -> "SKY_SANCTUARY"
 * - "MyCave2F" -> "MY_CAVE_2F"
 * - "MyCaveB1F" -> "MY_CAVE_B1F"
 * - "LittlerootTown_BrendansHouse_1F" -> "LITTLEROOT_TOWN_BRENDANS_HOUSE_1F"
 */
function pascalToUpperSnake(raw: string): string {
  return raw
    .trim()
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .replace(/([a-z])([0-9])/g, '$1_$2')
    .replace(/([0-9])([A-Z][a-z])/g, '$1_$2')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase();
}

function makeUniqueMapName(
  baseRaw: string,
  existingNamesLower: Set<string>,
  existingIdsUpper: Set<string>
): { name: string; suffix: string } {
  const cleanedBase = baseRaw
    .replace(/_frlg$/i, '')
    .replace(/[^A-Za-z0-9_]/g, '')
    .slice(0, 40);
  const safeBase =
    cleanedBase.length >= 2 && /^[A-Z]/.test(cleanedBase)
      ? cleanedBase
      : 'CustomMap';

  const isAvailable = (cand: string): boolean => {
    if (!MAP_NAME_REGEX.test(cand) || /_frlg$/i.test(cand)) return false;
    if (existingNamesLower.has(cand.toLowerCase())) return false;
    const snake = pascalToUpperSnake(cand);
    const id = `MAP_${snake}`;
    const layoutId = `LAYOUT_${snake}`;
    if (id.length > MAX_MACRO_LEN || layoutId.length > MAX_MACRO_LEN) return false;
    if (existingIdsUpper.has(id)) return false;
    return true;
  };

  if (isAvailable(safeBase)) return { name: safeBase, suffix: '' };
  for (let i = 2; i <= 999; i++) {
    const suf = String(i);
    const trimmed = safeBase.slice(0, Math.max(2, 43 - suf.length));
    const cand = `${trimmed}${suf}`;
    if (isAvailable(cand)) return { name: cand, suffix: suf };
  }
  return { name: `${safeBase.slice(0, 38)}_New`, suffix: '' };
}

function buildFlatMapOptions(manifest: RhhManifest, activeMap: EditableMapState): FlatMapOption[] {
  const list: FlatMapOption[] = [];
  let hasActive = false;
  for (const grp of manifest.groups) {
    for (const m of grp.maps) {
      const isActive =
        m.group === activeMap.group && m.num === activeMap.num && m.name === activeMap.name;
      if (isActive) hasActive = true;
      list.push({
        key: makeMapKey(m.group, m.num, m.name),
        group: m.group,
        groupName: grp.name,
        groupLabel: grp.label || grp.name.replace(/^gMapGroup_/, ''),
        num: m.num,
        id: m.id,
        name: m.name,
        label: m.label || m.name,
        isActive,
        isFrlgName: /_frlg$/i.test(m.name),
      });
    }
  }
  if (!hasActive) {
    const grp = manifest.groups.find((g) => g.index === activeMap.group);
    list.unshift({
      key: makeMapKey(activeMap.group, activeMap.num, activeMap.name),
      group: activeMap.group,
      groupName: activeMap.newMapMeta?.groupName || grp?.name || 'gMapGroup_Dungeons',
      groupLabel: grp?.label || '当前未合体新地图',
      num: activeMap.num,
      id: activeMap.id,
      name: activeMap.name,
      label: activeMap.label || activeMap.name,
      isActive: true,
      isFrlgName: activeMap.isFrlg || /_frlg$/i.test(activeMap.name),
    });
  }
  return list;
}

function lookupConstantId(
  list: readonly { id: number; name: string }[],
  macroName: string,
  fallback: number
): number {
  const hit = list.find((item) => item.name === macroName);
  return hit ? hit.id : fallback;
}

function findPresetTemplate(
  preset: BlankStylePreset,
  allMaps: readonly FlatMapOption[],
  activeMap: EditableMapState
): FlatMapOption {
  for (const cand of preset.templateCandidates) {
    const hit = allMaps.find((m) => m.name === cand);
    if (hit) return hit;
  }
  const activeOpt = allMaps.find((m) => m.isActive);
  if (activeOpt) return activeOpt;
  return {
    key: makeMapKey(activeMap.group, activeMap.num, activeMap.name),
    group: activeMap.group,
    groupName: activeMap.newMapMeta?.groupName || 'gMapGroup_TownsAndRoutes',
    groupLabel: '当前地图',
    num: activeMap.num,
    id: activeMap.id,
    name: activeMap.name,
    label: activeMap.label || activeMap.name,
    isActive: true,
    isFrlgName: activeMap.isFrlg,
  };
}

function findPreferredGroupIndex(
  preset: BlankStylePreset,
  manifest: RhhManifest,
  fallbackGroup: number
): number {
  for (const gn of preset.preferredGroupNames) {
    const grp = manifest.groups.find((g) => g.name === gn);
    if (grp) return grp.index;
  }
  const exists = manifest.groups.some((g) => g.index === fallbackGroup);
  return exists ? fallbackGroup : (manifest.groups[0]?.index ?? 0);
}

function resolveMapSafe(
  engine: RhhRomEngine,
  group: number,
  num: number,
  name: string,
  activeMap: EditableMapState
): { map: EditableMapState; usedFallback: boolean } {
  if (group === activeMap.group && num === activeMap.num && name === activeMap.name) {
    return { map: activeMap, usedFallback: false };
  }
  try {
    return { map: engine.readMap(group, num), usedFallback: false };
  } catch {
    return { map: activeMap, usedFallback: true };
  }
}

function getCenterMetatileId(map: EditableMapState): number {
  if (!map.blockdata || map.blockdata.length === 0 || map.width <= 0 || map.height <= 0) {
    return 1;
  }
  const cx = Math.floor(map.width / 2);
  const cy = Math.floor(map.height / 2);
  const idx = cy * map.width + cx;
  const word = map.blockdata[idx] ?? map.blockdata[0] ?? 1;
  return unpackBlock(word).metatileId;
}

/**
 * Picks up to 32 visual fill-tile choices:
 * - Starts with the template map's center tile (recommended floor),
 * - Adds up to 6 most frequent walkable ground tiles from the template map (captures secondary floor tiles in caves/houses!),
 * - Fills the remaining slots with the first primary metatiles (0..31).
 */
function buildCandidateFillTileIds(
  map: EditableMapState,
  totalMetatiles: number,
  maxCount = 32
): { ids: number[]; centerId: number; commonFloorSet: Set<number> } {
  const limit = Math.max(1, Math.min(1024, totalMetatiles));
  const centerId = Math.min(limit - 1, Math.max(0, getCenterMetatileId(map)));
  const ids: number[] = [];
  const seen = new Set<number>();
  const commonFloorSet = new Set<number>();

  const pushUnique = (id: number) => {
    if (id < 0 || id >= limit || seen.has(id) || ids.length >= maxCount) return;
    seen.add(id);
    ids.push(id);
  };

  pushUnique(centerId);
  commonFloorSet.add(centerId);

  // Count frequent walkable tiles in template map
  const freq = new Map<number, number>();
  const data = map.blockdata;
  for (let i = 0; i < data.length; i++) {
    const { metatileId, collision } = unpackBlock(data[i]);
    if (collision !== 0 || metatileId >= limit) continue;
    freq.set(metatileId, (freq.get(metatileId) || 0) + 1);
  }
  const topWalkable = [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([id]) => id);
  for (const tid of topWalkable) {
    commonFloorSet.add(tid);
    pushUnique(tid);
  }

  for (let id = 0; id < limit && ids.length < maxCount; id++) {
    pushUnique(id);
  }

  return { ids, centerId, commonFloorSet };
}

function findSmartDefaultWarpPos(map: EditableMapState): { x: number; y: number } {
  const maxX = Math.max(0, map.width - 1);
  const maxY = Math.max(0, map.height - 1);
  const cx = clampInt(Math.floor(map.width / 2), 0, maxX, 0);
  const cy = clampInt(Math.floor(map.height / 2), 0, maxY, 0);

  const occupied = new Set<string>();
  for (const w of map.warps) occupied.add(`${w.x},${w.y}`);
  for (const o of map.objectEvents) occupied.add(`${o.x},${o.y}`);

  for (let r = 0; r <= 4; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x > maxX || y > maxY) continue;
        if (occupied.has(`${x},${y}`)) continue;
        const word = map.blockdata[y * map.width + x];
        if (word !== undefined && unpackBlock(word).collision === 0) {
          return { x, y };
        }
      }
    }
  }
  return { x: cx, y: cy };
}

function sliceMetatileThumb(
  atlasCanvas: HTMLCanvasElement,
  metatileId: number,
  scratchCanvas: HTMLCanvasElement,
  scratchCtx: CanvasRenderingContext2D
): string | null {
  try {
    const cols = 8;
    const sx = (metatileId % cols) * 16;
    const sy = Math.floor(metatileId / cols) * 16;
    if (sy + 16 > atlasCanvas.height || sx + 16 > atlasCanvas.width) return null;
    scratchCtx.clearRect(0, 0, 32, 32);
    scratchCtx.imageSmoothingEnabled = false;
    scratchCtx.drawImage(atlasCanvas, sx, sy, 16, 16, 0, 0, 32, 32);
    return scratchCanvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

export const CreateMapModal: React.FC<CreateMapModalProps> = ({
  engine,
  manifest,
  activeMap,
  existingMapNames,
  existingMapIds,
  onCreateMap,
  onClose,
}) => {
  const existingNamesLower = useMemo(() => {
    const s = new Set<string>();
    for (const n of existingMapNames) {
      if (n) s.add(n.trim().toLowerCase());
    }
    for (const g of manifest.groups) {
      for (const m of g.maps) {
        if (m.name) s.add(m.name.trim().toLowerCase());
      }
    }
    return s;
  }, [existingMapNames, manifest.groups]);

  const existingIdsUpper = useMemo(() => {
    const s = new Set<string>();
    for (const id of existingMapIds) {
      if (id) s.add(id.trim().toUpperCase());
    }
    for (const g of manifest.groups) {
      for (const m of g.maps) {
        if (m.id) s.add(m.id.trim().toUpperCase());
      }
    }
    return s;
  }, [existingMapIds, manifest.groups]);

  const allMaps = useMemo(
    () => buildFlatMapOptions(manifest, activeMap),
    [manifest, activeMap]
  );

  const musicOptions = useMemo(() => getMergedMusicOptions(manifest), [manifest]);

  const inspirationChips = useMemo(
    () =>
      INSPIRATION_NAMES.map((item) => {
        const uniq = makeUniqueMapName(item.base, existingNamesLower, existingIdsUpper);
        return {
          name: uniq.name,
          cn: uniq.suffix ? `${item.cn}${uniq.suffix}` : item.cn,
        };
      }),
    [existingNamesLower, existingIdsUpper]
  );

  const defaultPreset = BLANK_STYLE_PRESETS[0];
  const initialBlankTemplate = useMemo(
    () => findPresetTemplate(defaultPreset, allMaps, activeMap),
    [defaultPreset, allMaps, activeMap]
  );

  const initialActiveOption = useMemo(
    () => allMaps.find((m) => m.isActive) || allMaps[0],
    [allMaps]
  );

  const defaultWarpPos = useMemo(() => findSmartDefaultWarpPos(activeMap), [activeMap]);

  // Mode & preset state
  const [mode, setMode] = useState<'blank' | 'clone'>('blank');
  const [selectedPresetKey, setSelectedPresetKey] = useState<BlankStylePreset['key']>('town');

  // Template / clone source references
  const [blankTemplateKey, setBlankTemplateKey] = useState<string>(initialBlankTemplate.key);
  const [cloneSourceKey, setCloneSourceKey] = useState<string>(
    initialActiveOption?.key || makeMapKey(activeMap.group, activeMap.num, activeMap.name)
  );
  const [cloneSearch, setCloneSearch] = useState<string>('');
  const [copyEvents, setCopyEvents] = useState<boolean>(false);

  // Identity state
  const [mapName, setMapName] = useState<string>(() => inspirationChips[0]?.name || 'SkySanctuary');
  const [cnLabel, setCnLabel] = useState<string>(() => inspirationChips[0]?.cn || '天空圣殿');
  const [cnLabelAuto, setCnLabelAuto] = useState<boolean>(true);
  const [groupIndex, setGroupIndex] = useState<number>(() =>
    findPreferredGroupIndex(defaultPreset, manifest, activeMap.group)
  );

  // Dimensions & blank fill tile
  const [width, setWidth] = useState<number>(defaultPreset.width);
  const [height, setHeight] = useState<number>(defaultPreset.height);
  const [fillMetatileId, setFillMetatileId] = useState<number>(() => {
    const resolved = resolveMapSafe(
      engine,
      initialBlankTemplate.group,
      initialBlankTemplate.num,
      initialBlankTemplate.name,
      activeMap
    );
    return getCenterMetatileId(resolved.map);
  });

  // Atmosphere, BGM, flags
  const [musicId, setMusicId] = useState<number>(defaultPreset.musicId);
  const [musicCategory, setMusicCategory] = useState<MusicCategory | 'all'>('all');
  const [musicSearch, setMusicSearch] = useState<string>('');
  const [weatherId, setWeatherId] = useState<number>(() =>
    lookupConstantId(
      manifest.constants.weather,
      defaultPreset.weatherMacro,
      defaultPreset.fallbackWeatherId
    )
  );
  const [mapTypeId, setMapTypeId] = useState<number>(() =>
    lookupConstantId(
      manifest.constants.mapTypes,
      defaultPreset.mapTypeMacro,
      defaultPreset.fallbackMapTypeId
    )
  );
  const [flagsByte, setFlagsByte] = useState<number>(defaultPreset.flagsByte);
  const [requiresFlash, setRequiresFlash] = useState<boolean>(defaultPreset.requiresFlash);
  const [regionMapSection, setRegionMapSection] = useState<string>(defaultPreset.regionMapSection);
  const [battleScene, setBattleScene] = useState<string>(defaultPreset.battleScene);

  // Paired 2-way warp
  const [createPairedWarp, setCreatePairedWarp] = useState<boolean>(true);
  const [activeMapWarpX, setActiveMapWarpX] = useState<number>(defaultWarpPos.x);
  const [activeMapWarpY, setActiveMapWarpY] = useState<number>(defaultWarpPos.y);

  // Close on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const activeTemplateOption = useMemo(() => {
    const targetKey = mode === 'blank' ? blankTemplateKey : cloneSourceKey;
    return allMaps.find((m) => m.key === targetKey) || initialActiveOption || initialBlankTemplate;
  }, [mode, blankTemplateKey, cloneSourceKey, allMaps, initialActiveOption, initialBlankTemplate]);

  const resolvedTemplate = useMemo(
    () =>
      resolveMapSafe(
        engine,
        activeTemplateOption.group,
        activeTemplateOption.num,
        activeTemplateOption.name,
        activeMap
      ),
    [engine, activeTemplateOption, activeMap]
  );

  // Render offscreen metatile atlas for blank-mode visual floor tile selector
  const atlasState = useMemo(() => {
    if (mode !== 'blank') return null;
    try {
      const tpl = resolvedTemplate.map;
      const rendered = renderMetatileAtlas(tpl.primaryTileset, tpl.secondaryTileset);
      const { ids, centerId, commonFloorSet } = buildCandidateFillTileIds(
        tpl,
        rendered.totalMetatiles,
        32
      );
      const scratch = document.createElement('canvas');
      scratch.width = 32;
      scratch.height = 32;
      const sctx = scratch.getContext('2d');
      const thumbs = ids.map((id) => ({
        id,
        url: sctx ? sliceMetatileThumb(rendered.canvas, id, scratch, sctx) : null,
        isCenter: id === centerId,
        isCommonFloor: commonFloorSet.has(id),
      }));
      return {
        canvas: rendered.canvas,
        totalMetatiles: rendered.totalMetatiles,
        centerId,
        thumbs,
        error: null as string | null,
      };
    } catch (err) {
      return {
        canvas: null,
        totalMetatiles: 512,
        centerId: getCenterMetatileId(resolvedTemplate.map),
        thumbs: Array.from({ length: 24 }, (_, id) => ({
          id,
          url: null as string | null,
          isCenter: id === getCenterMetatileId(resolvedTemplate.map),
          isCommonFloor: false,
        })),
        error: err instanceof Error ? err.message : '图块缩略图渲染失败，已回退为编号选择',
      };
    }
  }, [mode, resolvedTemplate.map]);

  const selectedFillThumbUrl = useMemo(() => {
    if (!atlasState?.canvas) return null;
    const hit = atlasState.thumbs.find((t) => t.id === fillMetatileId);
    if (hit) return hit.url;
    if (fillMetatileId < 0 || fillMetatileId >= atlasState.totalMetatiles) return null;
    const scratch = document.createElement('canvas');
    scratch.width = 32;
    scratch.height = 32;
    const sctx = scratch.getContext('2d');
    if (!sctx) return null;
    return sliceMetatileThumb(atlasState.canvas, fillMetatileId, scratch, sctx);
  }, [atlasState, fillMetatileId]);

  // Helper to apply a blank preset
  const applyBlankPreset = (preset: BlankStylePreset) => {
    setSelectedPresetKey(preset.key);
    const tplOpt = findPresetTemplate(preset, allMaps, activeMap);
    setBlankTemplateKey(tplOpt.key);
    setWidth(preset.width);
    setHeight(preset.height);
    setMusicId(preset.musicId);
    setWeatherId(
      lookupConstantId(manifest.constants.weather, preset.weatherMacro, preset.fallbackWeatherId)
    );
    setMapTypeId(
      lookupConstantId(manifest.constants.mapTypes, preset.mapTypeMacro, preset.fallbackMapTypeId)
    );
    setFlagsByte(preset.flagsByte);
    setRequiresFlash(preset.requiresFlash);
    setGroupIndex(findPreferredGroupIndex(preset, manifest, activeMap.group));
    setRegionMapSection(preset.regionMapSection);
    setBattleScene(preset.battleScene);
    const resolved = resolveMapSafe(engine, tplOpt.group, tplOpt.num, tplOpt.name, activeMap);
    setFillMetatileId(getCenterMetatileId(resolved.map));
  };

  const handleBlankTemplateChange = (newKey: string) => {
    setBlankTemplateKey(newKey);
    const opt = allMaps.find((m) => m.key === newKey);
    if (!opt) return;
    const resolved = resolveMapSafe(engine, opt.group, opt.num, opt.name, activeMap);
    setFillMetatileId(getCenterMetatileId(resolved.map));
  };

  const syncFieldsFromCloneSource = (opt: FlatMapOption) => {
    const resolved = resolveMapSafe(engine, opt.group, opt.num, opt.name, activeMap);
    const src = resolved.map;
    setWidth(clampInt(src.width, MIN_MAP_DIM, MAX_MAP_DIM, 20));
    setHeight(clampInt(src.height, MIN_MAP_DIM, MAX_MAP_DIM, 20));
    setMusicId(src.music);
    setWeatherId(src.weather);
    setMapTypeId(src.mapType);
    setFlagsByte(src.flagsByte & 0x0f);
    setFillMetatileId(getCenterMetatileId(src));
    if (manifest.groups.some((g) => g.index === opt.group)) {
      setGroupIndex(opt.group);
    }
    if (src.newMapMeta) {
      setRequiresFlash(Boolean(src.newMapMeta.requiresFlash));
      if (src.newMapMeta.regionMapSection) setRegionMapSection(src.newMapMeta.regionMapSection);
      if (src.newMapMeta.battleScene) setBattleScene(src.newMapMeta.battleScene);
    } else {
      setRequiresFlash(false);
    }
  };

  const handleCloneSourceChange = (newKey: string) => {
    setCloneSourceKey(newKey);
    const opt = allMaps.find((m) => m.key === newKey);
    if (opt) {
      syncFieldsFromCloneSource(opt);
    }
  };

  const handleSwitchMode = (nextMode: 'blank' | 'clone') => {
    if (nextMode === mode) return;
    setMode(nextMode);
    if (nextMode === 'clone') {
      const opt = allMaps.find((m) => m.key === cloneSourceKey) || initialActiveOption;
      if (opt) {
        setCloneSourceKey(opt.key);
        syncFieldsFromCloneSource(opt);
      }
    } else {
      const preset =
        BLANK_STYLE_PRESETS.find((p) => p.key === selectedPresetKey) || BLANK_STYLE_PRESETS[0];
      applyBlankPreset(preset);
    }
  };

  // Filtered clone map list
  const filteredCloneMaps = useMemo(() => {
    const q = cloneSearch.trim().toLowerCase();
    if (!q) return allMaps;
    return allMaps.filter(
      (m) =>
        m.label.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.groupLabel.toLowerCase().includes(q) ||
        m.groupName.toLowerCase().includes(q) ||
        `${m.group},${m.num}` === q ||
        `${m.group}:${m.num}` === q
    );
  }, [allMaps, cloneSearch]);

  const cloneSourceSuggestion = useMemo(() => {
    const baseName = activeTemplateOption.name.replace(/_frlg$/i, '');
    const uniq = makeUniqueMapName(`${baseName}Copy`, existingNamesLower, existingIdsUpper);
    return {
      name: uniq.name,
      cn: `${activeTemplateOption.label.split(' · ')[0]} 副本${uniq.suffix}`,
    };
  }, [activeTemplateOption, existingNamesLower, existingIdsUpper]);

  // Filtered BGM options
  const filteredMusicOptions = useMemo(() => {
    const q = musicSearch.trim().toLowerCase();
    const qNoHash = q.replace(/^#/, '');
    return musicOptions.filter((opt) => {
      if (musicCategory !== 'all' && opt.category !== musicCategory) return false;
      if (!q) return true;
      return (
        opt.cn.toLowerCase().includes(q) ||
        opt.macro.toLowerCase().includes(q) ||
        String(opt.id) === qNoHash ||
        String(opt.id).includes(qNoHash)
      );
    });
  }, [musicOptions, musicCategory, musicSearch]);

  const selectedMusicOption = useMemo(
    () => musicOptions.find((m) => m.id === musicId) || null,
    [musicOptions, musicId]
  );

  // Weather options (skip sentinel WEATHER_COUNT unless currently selected)
  const weatherOptions = useMemo(
    () =>
      manifest.constants.weather.filter(
        (w) => w.name !== 'WEATHER_COUNT' || w.id === weatherId
      ),
    [manifest.constants.weather, weatherId]
  );

  // Identity macro generation & strict validation
  const trimmedName = mapName.trim();
  const upperSnake = useMemo(
    () => (trimmedName ? pascalToUpperSnake(trimmedName) : ''),
    [trimmedName]
  );
  const generatedMapId = upperSnake ? `MAP_${upperSnake}` : 'MAP_';
  const generatedLayoutId = upperSnake ? `LAYOUT_${upperSnake}` : 'LAYOUT_';

  const validationError = useMemo((): string | null => {
    if (!trimmedName) {
      return '请输入英文地图 ID（PascalCase，首字母大写，如 SkySanctuary）。';
    }
    if (!/^[A-Z]/.test(trimmedName)) {
      return '英文地图 ID 必须以大写英文字母 A-Z 开头（例如 SkySanctuary）。';
    }
    if (trimmedName.length < 2 || trimmedName.length > 43) {
      return `英文地图 ID 长度需为 2～43 个字符（当前 ${trimmedName.length} 个）。`;
    }
    if (!MAP_NAME_REGEX.test(trimmedName)) {
      return '英文地图 ID 仅允许字母、数字与下划线 _，不能包含空格、连字符或中文。';
    }
    if (/_frlg$/i.test(trimmedName)) {
      return '不能以 _Frlg 结尾（该后缀保留给火红/叶绿分支，防止误入 FRLG 图块与编译流程）。';
    }
    if (existingNamesLower.has(trimmedName.toLowerCase())) {
      return `地图名「${trimmedName}」已存在（忽略大小写），请换一个名称或点击下方灵感芯片。`;
    }
    if (generatedMapId.length > MAX_MACRO_LEN || generatedLayoutId.length > MAX_MACRO_LEN) {
      return `生成的宏名「${generatedLayoutId}」超过 ${MAX_MACRO_LEN} 字符上限，请适当缩短英文地图 ID。`;
    }
    if (existingIdsUpper.has(generatedMapId)) {
      return `生成的宏名「${generatedMapId}」与现有地图冲突，请修改名称。`;
    }
    return null;
  }, [trimmedName, existingNamesLower, existingIdsUpper, generatedMapId, generatedLayoutId]);

  const selectedGroup = useMemo(() => {
    return (
      manifest.groups.find((g) => g.index === groupIndex) ||
      manifest.groups[0] || {
        index: activeMap.group,
        name: activeMap.newMapMeta?.groupName || 'gMapGroup_Dungeons',
        label: '默认地图组',
        maps: [],
      }
    );
  }, [manifest.groups, groupIndex, activeMap]);

  const clampedWidth = clampInt(width, MIN_MAP_DIM, MAX_MAP_DIM, 24);
  const clampedHeight = clampInt(height, MIN_MAP_DIM, MAX_MAP_DIM, 20);
  const maxWarpX = Math.max(0, activeMap.width - 1);
  const maxWarpY = Math.max(0, activeMap.height - 1);
  const clampedWarpX = clampInt(activeMapWarpX, 0, maxWarpX, 0);
  const clampedWarpY = clampInt(activeMapWarpY, 0, maxWarpY, 0);
  const newMapReturnX = Math.floor(clampedWidth / 2);
  const newMapReturnY = Math.max(0, clampedHeight - 2);

  const warpTileConflict = useMemo(() => {
    if (!createPairedWarp) return null;
    const hitWarp = activeMap.warps.some((w) => w.x === clampedWarpX && w.y === clampedWarpY);
    if (hitWarp) return '该坐标已存在传送门';
    const hitNpc = activeMap.objectEvents.some((o) => o.x === clampedWarpX && o.y === clampedWarpY);
    if (hitNpc) return '该坐标已有 NPC 站立';
    const word = activeMap.blockdata[clampedWarpY * activeMap.width + clampedWarpX];
    if (word !== undefined && unpackBlock(word).collision !== 0) {
      return '该坐标当前为不可通行/碰撞格';
    }
    return null;
  }, [createPairedWarp, activeMap, clampedWarpX, clampedWarpY]);

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (validationError) return;
    onCreateMap({
      mode,
      name: trimmedName,
      id: generatedMapId,
      layoutId: generatedLayoutId,
      cnLabel: cnLabel.trim() || trimmedName,
      groupIndex: selectedGroup.index,
      groupName: selectedGroup.name,
      templateGroup: activeTemplateOption.group,
      templateNum: activeTemplateOption.num,
      templateMapName: activeTemplateOption.name,
      width: clampedWidth,
      height: clampedHeight,
      fillMetatileId: clampInt(fillMetatileId, 0, MAX_METATILE_ID, 1),
      copyEvents: mode === 'clone' ? copyEvents : false,
      musicId,
      weatherId,
      mapTypeId,
      flagsByte: flagsByte & 0x0f,
      requiresFlash,
      regionMapSection,
      battleScene,
      createPairedWarp,
      activeMapWarpX: clampedWarpX,
      activeMapWarpY: clampedWarpY,
    });
  };

  const srcMap = resolvedTemplate.map;
  const cloneSizeDiffers =
    mode === 'clone' && (clampedWidth !== srcMap.width || clampedHeight !== srcMap.height);
  const cloneDimOutOfRange =
    mode === 'clone' &&
    (srcMap.width < MIN_MAP_DIM ||
      srcMap.width > MAX_MAP_DIM ||
      srcMap.height < MIN_MAP_DIM ||
      srcMap.height > MAX_MAP_DIM);

  return (
    <div
      className="modal-overlay"
      style={{ padding: 8 }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-map-modal-title"
    >
      <form
        className="modal-window"
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(920px, 100%)',
          maxWidth: '100%',
          maxHeight: '94vh',
          background:
            'linear-gradient(180deg, hsla(168, 14%, 13%, 0.97) 0%, hsla(168, 13%, 9.5%, 0.98) 100%)',
          backdropFilter: 'blur(14px)',
          borderColor: 'hsla(156, 55%, 62%, 0.28)',
        }}
      >
        {/* ==================== HEADER ==================== */}
        <div
          className="panel-head"
          style={{
            padding: '10px 14px',
            background:
              'radial-gradient(circle at 0% 0%, hsla(156, 72%, 44%, 0.18), transparent 55%), hsla(168, 12%, 9%, 0.85)',
            borderBottom: '1px solid var(--border-default)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
            <div
              style={{
                width: 30,
                height: 30,
                borderRadius: 8,
                background: 'linear-gradient(145deg, hsl(156, 70%, 42%), hsl(178, 65%, 28%))',
                boxShadow: 'inset 0 1px 0 hsla(0, 0%, 100%, 0.25)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
                flexShrink: 0,
              }}
            >
              <MapPlus size={16} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div
                id="create-map-modal-title"
                style={{
                  color: 'var(--text-primary)',
                  fontSize: 14,
                  fontWeight: 700,
                  lineHeight: 1.25,
                }}
              >
                新建 / 克隆地图向导
              </div>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 400,
                  color: 'var(--text-secondary)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                从风格模板零门槛创建，或直接复制任意丰缘地图改造
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            onClick={onClose}
            aria-label="关闭弹窗"
            style={{ flexShrink: 0 }}
          >
            <X size={15} />
          </button>
        </div>

        {/* ==================== MODE SWITCHER BAR ==================== */}
        <div
          style={{
            padding: '9px 14px',
            background: 'hsla(168, 12%, 8%, 0.8)',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 8,
          }}
        >
          <button
            type="button"
            onClick={() => handleSwitchMode('blank')}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              padding: '8px 10px',
              borderRadius: 'var(--radius-sm)',
              border: `1px solid ${
                mode === 'blank' ? 'var(--accent-jade-bright)' : 'var(--border-default)'
              }`,
              background:
                mode === 'blank'
                  ? 'linear-gradient(135deg, hsla(156, 68%, 41%, 0.26), hsla(168, 45%, 22%, 0.3))'
                  : 'var(--bg-elevated)',
              color: mode === 'blank' ? 'var(--accent-jade-bright)' : 'var(--text-secondary)',
              fontWeight: mode === 'blank' ? 700 : 500,
              fontSize: 12.5,
              cursor: 'pointer',
              minWidth: 0,
              transition: 'all 0.14s ease',
            }}
          >
            <Sparkles size={14} style={{ flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              新建空白地图
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleSwitchMode('clone')}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              padding: '8px 10px',
              borderRadius: 'var(--radius-sm)',
              border: `1px solid ${
                mode === 'clone' ? 'var(--accent-sky)' : 'var(--border-default)'
              }`,
              background:
                mode === 'clone'
                  ? 'linear-gradient(135deg, hsla(199, 86%, 58%, 0.22), hsla(199, 55%, 24%, 0.28))'
                  : 'var(--bg-elevated)',
              color: mode === 'clone' ? 'var(--accent-sky)' : 'var(--text-secondary)',
              fontWeight: mode === 'clone' ? 700 : 500,
              fontSize: 12.5,
              cursor: 'pointer',
              minWidth: 0,
              transition: 'all 0.14s ease',
            }}
          >
            <Copy size={14} style={{ flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              克隆现有地图
            </span>
          </button>
        </div>

        {/* ==================== SCROLLABLE BODY ==================== */}
        <div
          className="panel-body"
          style={{
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            overflowX: 'hidden',
          }}
        >
          {/* ---------- SECTION 1: MODE-SPECIFIC TEMPLATE / CLONE ---------- */}
          {mode === 'blank' ? (
            <div
              className="card-box"
              style={{
                background: 'hsla(168, 12%, 14%, 0.72)',
                gap: 10,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <span
                  style={{
                    fontWeight: 700,
                    fontSize: 12.5,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Layers size={14} color="var(--accent-jade-bright)" />
                  1. 选择风格预设、尺寸与默认填充底砖
                </span>
                <span className="badge" style={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  模板：{activeTemplateOption.name}
                </span>
              </div>

              {/* 4 One-Click Style Preset Cards */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(136px, 1fr))',
                  gap: 7,
                }}
              >
                {BLANK_STYLE_PRESETS.map((preset) => {
                  const isSel = selectedPresetKey === preset.key;
                  const tpl = findPresetTemplate(preset, allMaps, activeMap);
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() => applyBlankPreset(preset)}
                      style={{
                        textAlign: 'left',
                        padding: '9px 10px',
                        borderRadius: 'var(--radius-sm)',
                        border: `1px solid ${isSel ? preset.accent : 'var(--border-default)'}`,
                        background: isSel
                          ? 'hsla(156, 36%, 18%, 0.78)'
                          : 'hsla(168, 12%, 9.5%, 0.75)',
                        boxShadow: isSel ? `0 0 0 1px ${preset.accent}44 inset` : 'none',
                        color: 'var(--text-primary)',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 3,
                        minWidth: 0,
                        transition: 'border-color 0.12s ease, background 0.12s ease',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 4,
                        }}
                      >
                        <span style={{ fontSize: 12.5, fontWeight: 700, lineHeight: 1.25 }}>
                          {preset.emoji} {preset.title}
                        </span>
                        {isSel && (
                          <Check size={13} color={preset.accent} style={{ flexShrink: 0 }} />
                        )}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        {preset.subtitle}
                      </div>
                      <div
                        className="mono"
                        style={{
                          fontSize: 10,
                          color: 'var(--text-muted)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {preset.width}×{preset.height} · {tpl.name}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Map Size Controls + Quick Chips */}
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-xs)',
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 7,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 6,
                  }}
                >
                  <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', fontWeight: 600 }}>
                    地图尺寸（{MIN_MAP_DIM}～{MAX_MAP_DIM} 格）
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {QUICK_SIZES.map(([qw, qh, tag]) => {
                      const active = clampedWidth === qw && clampedHeight === qh;
                      return (
                        <button
                          key={`${qw}x${qh}`}
                          type="button"
                          className={`btn btn-sm ${active ? 'active' : ''}`}
                          style={{ height: 23, padding: '0 6px', fontSize: 10.5 }}
                          onClick={() => {
                            setWidth(qw);
                            setHeight(qh);
                          }}
                          title={`${tag} (${qw}×${qh})`}
                        >
                          {qw}×{qh}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                    <label
                      htmlFor="create-map-width"
                      style={{ fontSize: 11.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}
                    >
                      宽度 W
                    </label>
                    <input
                      type="range"
                      min={MIN_MAP_DIM}
                      max={MAX_MAP_DIM}
                      value={clampedWidth}
                      onChange={(e) => setWidth(Number(e.target.value))}
                      style={{ flex: 1, minWidth: 0, accentColor: 'var(--accent-jade-bright)' }}
                    />
                    <input
                      id="create-map-width"
                      type="number"
                      className="input mono"
                      min={MIN_MAP_DIM}
                      max={MAX_MAP_DIM}
                      value={width}
                      onChange={(e) => setWidth(parseInt(e.target.value, 10) || MIN_MAP_DIM)}
                      onBlur={() => setWidth(clampedWidth)}
                      style={{ width: 58, height: 27, textAlign: 'center', flexShrink: 0 }}
                    />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                    <label
                      htmlFor="create-map-height"
                      style={{ fontSize: 11.5, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}
                    >
                      高度 H
                    </label>
                    <input
                      type="range"
                      min={MIN_MAP_DIM}
                      max={MAX_MAP_DIM}
                      value={clampedHeight}
                      onChange={(e) => setHeight(Number(e.target.value))}
                      style={{ flex: 1, minWidth: 0, accentColor: 'var(--accent-jade-bright)' }}
                    />
                    <input
                      id="create-map-height"
                      type="number"
                      className="input mono"
                      min={MIN_MAP_DIM}
                      max={MAX_MAP_DIM}
                      value={height}
                      onChange={(e) => setHeight(parseInt(e.target.value, 10) || MIN_MAP_DIM)}
                      onBlur={() => setHeight(clampedHeight)}
                      style={{ width: 58, height: 27, textAlign: 'center', flexShrink: 0 }}
                    />
                  </div>
                </div>
              </div>

              {/* Visual Fill-Metatile Selector */}
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-xs)',
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 7,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                    <Grid3x3 size={13} color="var(--accent-jade-bright)" style={{ flexShrink: 0 }} />
                    <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                      默认填充底砖
                    </span>
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '1px 6px 1px 2px',
                        borderRadius: 5,
                        background: 'var(--bg-active)',
                        border: '1px solid hsla(156, 74%, 52%, 0.45)',
                      }}
                    >
                      {selectedFillThumbUrl ? (
                        <img
                          src={selectedFillThumbUrl}
                          alt={`底砖 #${fillMetatileId}`}
                          className="pixelated"
                          width={18}
                          height={18}
                          style={{ borderRadius: 3, display: 'block' }}
                        />
                      ) : null}
                      <span
                        className="mono"
                        style={{ fontSize: 11, color: 'var(--accent-jade-bright)', fontWeight: 700 }}
                      >
                        #{fillMetatileId}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <label
                      htmlFor="fill-tile-id"
                      style={{ fontSize: 11, color: 'var(--text-muted)' }}
                    >
                      手动 ID:
                    </label>
                    <input
                      id="fill-tile-id"
                      type="number"
                      className="input mono"
                      min={0}
                      max={MAX_METATILE_ID}
                      value={fillMetatileId}
                      onChange={(e) =>
                        setFillMetatileId(
                          clampInt(parseInt(e.target.value, 10), 0, MAX_METATILE_ID, 0)
                        )
                      }
                      style={{ width: 64, height: 24, fontSize: 11, textAlign: 'center' }}
                    />
                    <select
                      className="select"
                      aria-label="更换图块集模板地图"
                      value={activeTemplateOption.key}
                      onChange={(e) => handleBlankTemplateChange(e.target.value)}
                      style={{ width: 'auto', maxWidth: 200, height: 24, fontSize: 11 }}
                      title="可选：改用其他地图的主/副图块集"
                    >
                      {allMaps.map((m) => (
                        <option key={m.key} value={m.key}>
                          图块模板: {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div
                  style={{
                    fontSize: 10.5,
                    color: 'var(--text-muted)',
                    overflowWrap: 'anywhere',
                  }}
                >
                  主图块：{getTilesetCnLabel(srcMap.primaryTileset.name)} · 副图块：
                  {getTilesetCnLabel(srcMap.secondaryTileset.name)}
                  {resolvedTemplate.usedFallback ? '（模板读取受限，已安全回退到当前地图）' : ''}
                </div>

                {atlasState?.error && (
                  <div style={{ fontSize: 11, color: 'var(--accent-amber)' }}>
                    ⚠️ {atlasState.error}
                  </div>
                )}

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(36px, 1fr))',
                    gap: 4,
                  }}
                >
                  {(atlasState?.thumbs || []).map((tile) => {
                    const isSelected = fillMetatileId === tile.id;
                    return (
                      <button
                        key={tile.id}
                        type="button"
                        onClick={() => setFillMetatileId(tile.id)}
                        aria-pressed={isSelected}
                        title={
                          tile.isCenter
                            ? `底砖 #${tile.id}（默认推荐 · 模板中心地面）`
                            : tile.isCommonFloor
                              ? `底砖 #${tile.id}（模板常用可行走地面）`
                              : `底砖 #${tile.id}`
                        }
                        style={{
                          position: 'relative',
                          padding: 2,
                          height: 38,
                          borderRadius: 5,
                          border: isSelected
                            ? '2px solid var(--accent-jade-bright)'
                            : tile.isCenter
                              ? '1px solid hsla(38, 92%, 56%, 0.65)'
                              : '1px solid var(--border-subtle)',
                          background: isSelected ? 'var(--bg-active)' : 'hsla(168, 15%, 7%, 0.9)',
                          boxShadow: isSelected
                            ? '0 0 0 2px hsla(156, 74%, 52%, 0.25)'
                            : 'none',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          overflow: 'hidden',
                        }}
                      >
                        {tile.url ? (
                          <img
                            src={tile.url}
                            alt={`#${tile.id}`}
                            className="pixelated"
                            width={32}
                            height={32}
                            style={{ width: 32, height: 32, display: 'block', borderRadius: 2 }}
                          />
                        ) : (
                          <span className="mono" style={{ fontSize: 9.5, color: 'var(--text-secondary)' }}>
                            #{tile.id}
                          </span>
                        )}
                        {tile.isCenter && (
                          <span
                            style={{
                              position: 'absolute',
                              top: 1,
                              right: 1,
                              width: 7,
                              height: 7,
                              borderRadius: '50%',
                              background: 'var(--accent-amber)',
                              boxShadow: '0 0 3px rgba(0,0,0,0.8)',
                            }}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  点击任意缩略图即可设为整图默认填充地面；右上角黄点为模板地图中心点默认底砖（#
                  {atlasState?.centerId ?? fillMetatileId}）。
                </div>
              </div>
            </div>
          ) : (
            <div
              className="card-box"
              style={{
                background: 'hsla(199, 20%, 13%, 0.55)',
                borderColor: 'hsla(199, 86%, 58%, 0.28)',
                gap: 10,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <span
                  style={{
                    fontWeight: 700,
                    fontSize: 12.5,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Copy size={14} color="var(--accent-sky)" />
                  1. 选择要克隆的源地图
                </span>
                <span className="badge">
                  匹配 {filteredCloneMaps.length} / {allMaps.length} 张
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ position: 'relative' }}>
                  <Search
                    size={13}
                    style={{
                      position: 'absolute',
                      left: 9,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-muted)',
                      pointerEvents: 'none',
                    }}
                  />
                  <input
                    type="text"
                    className="input"
                    style={{ paddingLeft: 28 }}
                    value={cloneSearch}
                    onChange={(e) => setCloneSearch(e.target.value)}
                    placeholder="搜索地图中文名、英文 ID、MAP_ 宏名或地图组（如 未白镇 / 洞窟 / SkyPillar）"
                  />
                </div>

                <select
                  className="select"
                  value={activeTemplateOption.key}
                  onChange={(e) => handleCloneSourceChange(e.target.value)}
                >
                  {!filteredCloneMaps.some((m) => m.key === activeTemplateOption.key) && (
                    <option value={activeTemplateOption.key}>
                      [当前已选] {activeTemplateOption.label} ({activeTemplateOption.name}) ·{' '}
                      {activeTemplateOption.groupLabel}
                    </option>
                  )}
                  {filteredCloneMaps.map((m) => (
                    <option key={m.key} value={m.key}>
                      {m.isActive ? '★ ' : ''}[{m.groupLabel}] {m.label} ({m.name})
                      {m.isFrlgName ? ' [FRLG]' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Source map metadata summary */}
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-xs)',
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11.5,
                  }}
                >
                  <span className="badge" style={{ color: 'var(--accent-sky)' }}>
                    源尺寸 {srcMap.width}×{srcMap.height}
                  </span>
                  <span className="badge">所属组：{activeTemplateOption.groupLabel}</span>
                  <span className="badge">
                    事件：{srcMap.objectEvents.length} NPC / {srcMap.warps.length} 传送 /{' '}
                    {srcMap.bgEvents.length} 告示
                  </span>
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)', overflowWrap: 'anywhere' }}>
                  图块集：{getTilesetCnLabel(srcMap.primaryTileset.name)} +{' '}
                  {getTilesetCnLabel(srcMap.secondaryTileset.name)}
                </div>

                {activeTemplateOption.isFrlgName && (
                  <div style={{ fontSize: 11, color: 'var(--accent-amber)', display: 'flex', gap: 5 }}>
                    <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      提示：该源地图属于火红/叶绿分支，建议优先克隆绿宝石丰缘地图以获得最佳兼容性。
                    </span>
                  </div>
                )}

                {cloneDimOutOfRange && (
                  <div style={{ fontSize: 11, color: 'var(--accent-amber)' }}>
                    ⚠️ 源地图原始尺寸为 {srcMap.width}×{srcMap.height}，已自动约束到允许范围{' '}
                    {MIN_MAP_DIM}～{MAX_MAP_DIM}（{clampedWidth}×{clampedHeight}）。
                  </div>
                )}

                {/* Adjustable clone width/height */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                    paddingTop: 2,
                  }}
                >
                  <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>目标尺寸:</span>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <input
                      type="number"
                      aria-label="克隆宽度"
                      className="input mono"
                      min={MIN_MAP_DIM}
                      max={MAX_MAP_DIM}
                      value={width}
                      onChange={(e) => setWidth(parseInt(e.target.value, 10) || MIN_MAP_DIM)}
                      onBlur={() => setWidth(clampedWidth)}
                      style={{ width: 60, height: 26, textAlign: 'center' }}
                    />
                    <span style={{ color: 'var(--text-muted)' }}>×</span>
                    <input
                      type="number"
                      aria-label="克隆高度"
                      className="input mono"
                      min={MIN_MAP_DIM}
                      max={MAX_MAP_DIM}
                      value={height}
                      onChange={(e) => setHeight(parseInt(e.target.value, 10) || MIN_MAP_DIM)}
                      onBlur={() => setHeight(clampedHeight)}
                      style={{ width: 60, height: 26, textAlign: 'center' }}
                    />
                  </div>
                  {cloneSizeDiffers && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ height: 25, fontSize: 11 }}
                      onClick={() => {
                        setWidth(clampInt(srcMap.width, MIN_MAP_DIM, MAX_MAP_DIM, 20));
                        setHeight(clampInt(srcMap.height, MIN_MAP_DIM, MAX_MAP_DIM, 20));
                      }}
                    >
                      <RotateCcw size={11} /> 恢复源尺寸
                    </button>
                  )}
                </div>
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 7,
                  fontSize: 12,
                  color: 'var(--text-primary)',
                  cursor: 'pointer',
                  padding: '6px 8px',
                  borderRadius: 'var(--radius-xs)',
                  background: copyEvents ? 'hsla(199, 86%, 58%, 0.12)' : 'transparent',
                  border: `1px solid ${
                    copyEvents ? 'hsla(199, 86%, 58%, 0.35)' : 'var(--border-subtle)'
                  }`,
                }}
              >
                <input
                  type="checkbox"
                  checked={copyEvents}
                  onChange={(e) => setCopyEvents(e.target.checked)}
                  style={{ marginTop: 2, flexShrink: 0 }}
                />
                <span>
                  保留源地图的 NPC / 告示牌（自动清空冲突脚本名避免重复符号报错）
                  <span style={{ display: 'block', fontSize: 10.5, color: 'var(--text-muted)' }}>
                    默认关闭以获得干净空图；勾选后将复制外观与位置，并安全重置脚本标签。
                  </span>
                </span>
              </label>
            </div>
          )}

          {/* ---------- SECTION 2: MAP IDENTITY & VALIDATION ---------- */}
          <div className="card-box" style={{ background: 'hsla(168, 12%, 14%, 0.72)', gap: 9 }}>
            <div
              style={{
                fontWeight: 700,
                fontSize: 12.5,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <MapPin size={14} color="var(--accent-jade-bright)" />
              2. 地图身份与所属地图组
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 9,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <label className="field-lbl" htmlFor="new-map-en-name">
                  英文地图 ID（PascalCase，必填）
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    id="new-map-en-name"
                    type="text"
                    className="input mono"
                    maxLength={43}
                    value={mapName}
                    onChange={(e) => setMapName(e.target.value)}
                    placeholder="例如 SkySanctuary"
                    style={{
                      paddingRight: 28,
                      borderColor: validationError
                        ? 'var(--accent-danger)'
                        : 'hsla(156, 74%, 52%, 0.45)',
                    }}
                  />
                  {validationError ? (
                    <AlertCircle
                      size={14}
                      color="var(--accent-danger)"
                      style={{
                        position: 'absolute',
                        right: 8,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        pointerEvents: 'none',
                      }}
                    />
                  ) : (
                    <CheckCircle2
                      size={14}
                      color="var(--accent-jade-bright)"
                      style={{
                        position: 'absolute',
                        right: 8,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        pointerEvents: 'none',
                      }}
                    />
                  )}
                </div>
              </div>

              <div style={{ minWidth: 0 }}>
                <label className="field-lbl" htmlFor="new-map-cn-label">
                  中文显示名称（选填）
                </label>
                <input
                  id="new-map-cn-label"
                  type="text"
                  className="input"
                  maxLength={32}
                  value={cnLabel}
                  onChange={(e) => {
                    setCnLabel(e.target.value);
                    setCnLabelAuto(false);
                  }}
                  placeholder="例如 天空圣殿（留空则显示英文 ID）"
                />
              </div>
            </div>

            {/* Inspiration Name Chips */}
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 5 }}>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>灵感命名：</span>
              {inspirationChips.map((chip) => {
                const active = trimmedName === chip.name;
                return (
                  <button
                    key={chip.name}
                    type="button"
                    className={`btn btn-sm ${active ? 'active' : ''}`}
                    style={{
                      height: 24,
                      padding: '0 8px',
                      fontSize: 11,
                      borderRadius: 99,
                    }}
                    onClick={() => {
                      setMapName(chip.name);
                      if (cnLabelAuto || !cnLabel.trim()) {
                        setCnLabel(chip.cn);
                        setCnLabelAuto(true);
                      }
                    }}
                  >
                    <span className="mono">{chip.name}</span>
                  </button>
                );
              })}
              {mode === 'clone' && (
                <button
                  type="button"
                  className={`btn btn-sm ${trimmedName === cloneSourceSuggestion.name ? 'active' : ''}`}
                  style={{
                    height: 24,
                    padding: '0 8px',
                    fontSize: 11,
                    borderRadius: 99,
                    borderColor: 'hsla(199, 86%, 58%, 0.45)',
                    color: 'var(--accent-sky)',
                  }}
                  onClick={() => {
                    setMapName(cloneSourceSuggestion.name);
                    if (cnLabelAuto || !cnLabel.trim()) {
                      setCnLabel(cloneSourceSuggestion.cn);
                      setCnLabelAuto(true);
                    }
                  }}
                >
                  按源图命名: <span className="mono">{cloneSourceSuggestion.name}</span>
                </button>
              )}
            </div>

            {validationError && (
              <div
                role="alert"
                style={{
                  padding: '6px 9px',
                  borderRadius: 'var(--radius-xs)',
                  background: 'var(--accent-danger-soft)',
                  border: '1px solid hsla(4, 78%, 58%, 0.42)',
                  color: 'hsl(4, 92%, 74%)',
                  fontSize: 11.5,
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 6,
                }}
              >
                <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                <span style={{ overflowWrap: 'anywhere' }}>{validationError}</span>
              </div>
            )}

            {/* Real-time Macro & Path Preview + Group Dropdown */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 9,
                alignItems: 'end',
              }}
            >
              <div
                style={{
                  padding: '7px 9px',
                  borderRadius: 'var(--radius-xs)',
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 11,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                  minWidth: 0,
                  overflowWrap: 'anywhere',
                  wordBreak: 'break-word',
                }}
              >
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>地图宏：</span>
                  <span className="mono" style={{ color: 'var(--accent-jade-bright)' }}>
                    {generatedMapId}
                  </span>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>布局宏：</span>
                  <span className="mono" style={{ color: 'var(--accent-sky)' }}>
                    {generatedLayoutId}
                  </span>
                </div>
                <div>
                  <span style={{ color: 'var(--text-muted)' }}>源码路径：</span>
                  <span className="mono" style={{ color: 'var(--text-secondary)' }}>
                    data/maps/{trimmedName || '<Name>'}/map.json
                  </span>
                </div>
              </div>

              <div style={{ minWidth: 0 }}>
                <label className="field-lbl" htmlFor="new-map-group">
                  所属地图组（map_groups.json）
                </label>
                <select
                  id="new-map-group"
                  className="select"
                  value={selectedGroup.index}
                  onChange={(e) => setGroupIndex(parseInt(e.target.value, 10))}
                >
                  {manifest.groups.map((grp) => (
                    <option key={grp.index} value={grp.index}>
                      {grp.label || grp.name.replace(/^gMapGroup_/, '')}（{grp.maps.length} 张）
                    </option>
                  ))}
                </select>
                <div
                  className="mono"
                  style={{
                    fontSize: 10,
                    color: 'var(--text-muted)',
                    marginTop: 3,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  组符号：{selectedGroup.name}
                </div>
              </div>
            </div>
          </div>

          {/* ---------- SECTION 3: ATMOSPHERE & BGM ---------- */}
          <div className="card-box" style={{ background: 'hsla(168, 12%, 14%, 0.72)', gap: 10 }}>
            <div
              style={{
                fontWeight: 700,
                fontSize: 12.5,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Sliders size={14} color="var(--accent-jade-bright)" />
              3. 环境氛围与 BGM 背景音乐
            </div>

            {/* BGM Picker */}
            <div
              style={{
                padding: '8px 10px',
                borderRadius: 'var(--radius-xs)',
                background: 'var(--bg-input)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 7,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <span
                  style={{
                    fontSize: 11.5,
                    fontWeight: 600,
                    color: 'var(--text-primary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <Music size={13} color="var(--accent-amber)" />
                  背景音乐（BGM）
                </span>
                <span
                  className="badge"
                  style={{
                    color: 'var(--accent-amber)',
                    borderColor: 'hsla(38, 92%, 56%, 0.35)',
                    maxWidth: '100%',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {selectedMusicOption
                    ? `${selectedMusicOption.cn} · ${selectedMusicOption.macro}`
                    : `曲目 #${musicId}`}
                </span>
              </div>

              {/* Category Capsules */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {MUSIC_CATEGORIES.map((cat) => {
                  const active = musicCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setMusicCategory(cat)}
                      style={{
                        height: 23,
                        padding: '0 8px',
                        borderRadius: 99,
                        border: `1px solid ${
                          active ? 'var(--accent-amber)' : 'var(--border-subtle)'
                        }`,
                        background: active ? 'var(--accent-amber-soft)' : 'var(--bg-elevated)',
                        color: active ? 'var(--accent-amber)' : 'var(--text-secondary)',
                        fontSize: 11,
                        fontWeight: active ? 600 : 400,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {MUSIC_CATEGORY_LABELS[cat]}
                    </button>
                  );
                })}
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: 6,
                }}
              >
                <div style={{ position: 'relative', minWidth: 0 }}>
                  <Search
                    size={12}
                    style={{
                      position: 'absolute',
                      left: 8,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-muted)',
                      pointerEvents: 'none',
                    }}
                  />
                  <input
                    type="text"
                    className="input"
                    style={{ paddingLeft: 25, height: 29, fontSize: 12 }}
                    value={musicSearch}
                    onChange={(e) => setMusicSearch(e.target.value)}
                    placeholder="搜曲名 / MUS_ / 编号（如 烈空坐 / 386）"
                  />
                </div>
                <select
                  className="select"
                  aria-label="选择背景音乐"
                  style={{ height: 29, fontSize: 12 }}
                  value={musicId}
                  onChange={(e) => setMusicId(parseInt(e.target.value, 10))}
                >
                  {!filteredMusicOptions.some((m) => m.id === musicId) && (
                    <option value={musicId}>
                      [当前已选]{' '}
                      {selectedMusicOption
                        ? `${selectedMusicOption.cn} (${selectedMusicOption.macro})`
                        : `曲目 #${musicId}`}
                    </option>
                  )}
                  {filteredMusicOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.cn} · {opt.macro} (#{opt.id})
                    </option>
                  ))}
                </select>
              </div>
              {filteredMusicOptions.length === 0 && (
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  当前分类与关键词下暂无匹配曲目，请切换「全部」或清空搜索词。
                </div>
              )}
            </div>

            {/* Weather / MapType / BattleScene / MapSec */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                gap: 8,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <label className="field-lbl" htmlFor="new-map-weather">
                  天气效果 (Weather)
                </label>
                <select
                  id="new-map-weather"
                  className="select"
                  value={weatherId}
                  onChange={(e) => setWeatherId(parseInt(e.target.value, 10))}
                >
                  {weatherOptions.map((w) => (
                    <option key={w.id} value={w.id}>
                      {getWeatherCnLabel(w.name)}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ minWidth: 0 }}>
                <label className="field-lbl" htmlFor="new-map-type">
                  区域类型 (Map Type)
                </label>
                <select
                  id="new-map-type"
                  className="select"
                  value={mapTypeId}
                  onChange={(e) => setMapTypeId(parseInt(e.target.value, 10))}
                >
                  {manifest.constants.mapTypes.map((mt) => (
                    <option key={mt.id} value={mt.id}>
                      {getMapTypeCnLabel(mt.name)}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ minWidth: 0 }}>
                <label className="field-lbl" htmlFor="new-map-battle-scene">
                  战斗场景 (Battle Scene)
                </label>
                <select
                  id="new-map-battle-scene"
                  className="select"
                  value={battleScene}
                  onChange={(e) => setBattleScene(e.target.value)}
                >
                  {BATTLE_SCENE_OPTIONS.map((bs) => (
                    <option key={bs.value} value={bs.value}>
                      {bs.label}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ minWidth: 0 }}>
                <label className="field-lbl" htmlFor="new-map-region-sec">
                  地区地名标签 (MAPSEC)
                </label>
                <select
                  id="new-map-region-sec"
                  className="select"
                  value={regionMapSection}
                  onChange={(e) => setRegionMapSection(e.target.value)}
                >
                  {!REGION_MAPSEC_OPTIONS.some((r) => r.value === regionMapSection) && (
                    <option value={regionMapSection}>{regionMapSection}</option>
                  )}
                  {REGION_MAPSEC_OPTIONS.map((sec) => (
                    <option key={sec.value} value={sec.value}>
                      {sec.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Map Rules Checkboxes */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '8px 14px',
                paddingTop: 2,
                fontSize: 12,
              }}
            >
              {FLAG_CHECKS.map(({ bit, label }) => {
                const checked = (flagsByte & bit) !== 0;
                return (
                  <label
                    key={bit}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                      cursor: 'pointer',
                      color: checked ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setFlagsByte((prev) => (e.target.checked ? prev | bit : prev & ~bit))
                      }
                    />
                    {label}
                  </label>
                );
              })}

              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  cursor: 'pointer',
                  color: requiresFlash ? 'var(--accent-amber)' : 'var(--text-secondary)',
                }}
              >
                <input
                  type="checkbox"
                  checked={requiresFlash}
                  onChange={(e) => setRequiresFlash(e.target.checked)}
                />
                需要闪光照明
              </label>
            </div>
          </div>

          {/* ---------- SECTION 4: PAIRED TWO-WAY WARP ---------- */}
          <div
            className="card-box"
            style={{
              background: createPairedWarp
                ? 'linear-gradient(135deg, hsla(156, 42%, 14%, 0.72), hsla(176, 30%, 12%, 0.65))'
                : 'hsla(168, 12%, 14%, 0.55)',
              borderColor: createPairedWarp
                ? 'hsla(156, 74%, 52%, 0.42)'
                : 'var(--border-default)',
              gap: 8,
            }}
          >
            <label
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                cursor: 'pointer',
                fontWeight: 700,
                fontSize: 12.5,
                color: createPairedWarp ? 'var(--accent-jade-bright)' : 'var(--text-primary)',
              }}
            >
              <input
                type="checkbox"
                checked={createPairedWarp}
                onChange={(e) => setCreatePairedWarp(e.target.checked)}
                style={{ marginTop: 2, flexShrink: 0 }}
              />
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <DoorOpen size={14} style={{ flexShrink: 0 }} />
                自动在当前地图「{activeMap.label}」放置双向传送门连到新地图
              </span>
            </label>

            {createPairedWarp && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-xs)',
                  background: 'hsla(168, 16%, 7%, 0.7)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 7,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                    fontSize: 12,
                  }}
                >
                  <span style={{ color: 'var(--text-secondary)' }}>当前地图入口坐标：</span>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <label htmlFor="warp-entry-x" className="mono" style={{ fontSize: 11.5 }}>
                      X
                    </label>
                    <input
                      id="warp-entry-x"
                      type="number"
                      className="input mono"
                      min={0}
                      max={maxWarpX}
                      value={activeMapWarpX}
                      onChange={(e) => setActiveMapWarpX(parseInt(e.target.value, 10) || 0)}
                      onBlur={() => setActiveMapWarpX(clampedWarpX)}
                      style={{ width: 58, height: 26, textAlign: 'center' }}
                    />
                    <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      (0..{maxWarpX})
                    </span>
                  </div>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <label htmlFor="warp-entry-y" className="mono" style={{ fontSize: 11.5 }}>
                      Y
                    </label>
                    <input
                      id="warp-entry-y"
                      type="number"
                      className="input mono"
                      min={0}
                      max={maxWarpY}
                      value={activeMapWarpY}
                      onChange={(e) => setActiveMapWarpY(parseInt(e.target.value, 10) || 0)}
                      onBlur={() => setActiveMapWarpY(clampedWarpY)}
                      style={{ width: 58, height: 26, textAlign: 'center' }}
                    />
                    <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      (0..{maxWarpY})
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ height: 25, fontSize: 11 }}
                    onClick={() => {
                      setActiveMapWarpX(defaultWarpPos.x);
                      setActiveMapWarpY(defaultWarpPos.y);
                    }}
                  >
                    <RotateCcw size={11} /> 推荐空位
                  </button>
                </div>

                <div
                  style={{
                    fontSize: 11.5,
                    color: 'var(--text-secondary)',
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 5,
                    overflowWrap: 'anywhere',
                  }}
                >
                  <span className="badge mono">
                    {activeMap.name} ({clampedWarpX}, {clampedWarpY})
                  </span>
                  <ArrowLeftRight size={13} color="var(--accent-jade-bright)" />
                  <span className="badge mono" style={{ color: 'var(--accent-jade-bright)' }}>
                    {trimmedName || '新地图'} 底部中央 ({newMapReturnX}, {newMapReturnY}) · #0
                  </span>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    （自动放入返回传送点 #0，踩上即可来回穿梭）
                  </span>
                </div>

                {warpTileConflict && (
                  <div
                    style={{
                      fontSize: 11,
                      color: 'var(--accent-amber)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                  >
                    <AlertTriangle size={12} style={{ flexShrink: 0 }} />
                    <span>提示：{warpTileConflict}，仍可创建并在地图画布上随时拖动调整。</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Warm Tip */}
          <div
            style={{
              padding: '8px 11px',
              borderRadius: 'var(--radius-sm)',
              background: 'hsla(38, 92%, 56%, 0.09)',
              border: '1px solid hsla(38, 92%, 56%, 0.25)',
              color: 'hsl(40, 75%, 80%)',
              fontSize: 11.5,
              lineHeight: 1.5,
            }}
          >
            💡 创建后可立即在网页内画地形、放 NPC/定点神兽、绑头像和写中文脚本；点击顶部「源码合体」完成云编译后，即可在实机模拟器里走进新地图！
          </div>
        </div>

        {/* ==================== FOOTER ==================== */}
        <div
          style={{
            padding: '10px 14px',
            background: 'var(--bg-rail)',
            borderTop: '1px solid var(--border-default)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <div
            style={{
              fontSize: 11.5,
              color: validationError ? 'hsl(4, 92%, 74%)' : 'var(--text-secondary)',
              minWidth: 0,
              flex: '1 1 200px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={validationError || undefined}
          >
            {validationError ? (
              <>⚠️ {validationError}</>
            ) : (
              <>
                准备就绪：
                <strong style={{ color: 'var(--text-primary)' }}>
                  {cnLabel.trim() || trimmedName}
                </strong>{' '}
                <span className="mono" style={{ fontSize: 11 }}>
                  ({clampedWidth}×{clampedHeight}
                  {mode === 'blank' ? ` · 底砖 #${fillMetatileId}` : copyEvents ? ' · 含事件' : ' · 纯地形'}
                  {createPairedWarp ? ' · 双向传送' : ''})
                </span>
              </>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
            <button type="button" className="btn" onClick={onClose}>
              取消
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={Boolean(validationError)}
              style={
                mode === 'clone' && !validationError
                  ? {
                      background: 'hsl(199, 78%, 42%)',
                      borderColor: 'hsla(199, 86%, 72%, 0.45)',
                    }
                  : undefined
              }
            >
              {mode === 'blank' ? (
                <>
                  <Sparkles size={14} /> 立即创建空白地图
                </>
              ) : (
                <>
                  <Copy size={14} /> 立即克隆新地图
                </>
              )}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
