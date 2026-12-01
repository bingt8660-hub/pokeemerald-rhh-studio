import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Code2,
  Compass,
  Copy,
  DoorOpen,
  ExternalLink,
  Flag,
  Gift,
  Link2,
  MapPin,
  Navigation,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Store,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { renderMetatileAtlas, unpackBlock } from '../rom/canvasRenderer';
import { findUnsupportedGbaChars } from '../rom/chineseCharmap';
import type { RhhRomEngine } from '../rom/rhhRomEngine';
import {
  generateStoryScriptBlock,
  scanGlobalFlagUsage,
  type MoveDirection,
  type StoryBlockKind,
} from '../rom/storyScriptBlocks';
import type {
  DecompScriptsBundle,
  EditableMapState,
  FlagsCatalogData,
  MapConnectionData,
  MartsCatalogData,
  PokemartEntry,
  PokemartPatchEntry,
  RhhItemOption,
  RhhManifest,
  SpeciesEntry,
  StudioItemConfigFlags,
  UnusedFlagEntry,
  WarpEventData,
} from '../rom/types';

export interface WorldToolsModalProps {
  engine: RhhRomEngine;
  manifest: RhhManifest;
  activeMap: EditableMapState;
  modifiedMaps: Map<string, EditableMapState>;
  decompScripts: DecompScriptsBundle | null;
  itemConfigFlags: StudioItemConfigFlags;
  speciesList: SpeciesEntry[];
  itemsList: RhhItemOption[];
  martsCatalog: MartsCatalogData;
  flagsCatalog: FlagsCatalogData;
  editedMarts: Record<string, PokemartPatchEntry>; // key: `${mapName}::${label}`
  selectedNpcIndex?: number | null;
  onAppendScriptToActiveMap: (args: {
    scriptSnippet: string;
    scriptLabel: string;
    bindToSelectedNpc?: boolean;
    npcFlagToSet?: string;
    description: string;
  }) => void;
  onUpdateActiveMapWarps: (nextWarps: WarpEventData[], description: string) => void;
  onCreatePairedReturnWarp: (args: {
    destGroup: number;
    destNum: number;
    destX: number;
    destY: number;
    returnGroup: number;
    returnNum: number;
    returnWarpIndex: number;
  }) => number | void;
  onUpdateActiveMapConnections: (nextConnections: MapConnectionData[], description: string) => void;
  onSaveMart: (mart: PokemartPatchEntry) => void;
  onResetMart: (key: string) => void;
  onJumpToMap: (group: number, num: number) => void;
  onOpenSourceIde: (filePath: string, searchQuery?: string) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

type WorldToolsTab = 'story' | 'warps' | 'marts' | 'flags';

interface FlatMapOption {
  key: string;
  group: number;
  num: number;
  id: string;
  name: string;
  label: string;
  groupLabel: string;
}

interface DestMapReadResult {
  map: EditableMapState | null;
  warpsOverride: WarpEventData[] | null;
  error: string | null;
}

const STORY_SCENARIO_CARDS: {
  kind: StoryBlockKind;
  emoji: string;
  title: string;
  subtitle: string;
  labelSuffix: string;
  usesFlag: boolean;
}[] = [
  {
    kind: 'camera_pan',
    emoji: '🎥',
    title: '移动镜头看风景',
    subtitle: '平移镜头展示远景再平滑移回',
    labelSuffix: 'CameraPan',
    usesFlag: false,
  },
  {
    kind: 'npc_approach',
    emoji: '🚶',
    title: 'NPC 走过来触发剧情',
    subtitle: '感叹号走近对话后再归位',
    labelSuffix: 'NpcApproach',
    usesFlag: false,
  },
  {
    kind: 'yes_no_choice',
    emoji: '❓',
    title: '二选一分支对话',
    subtitle: '选「是/否」分流 + 可选回血与赠礼',
    labelSuffix: 'YesNoChoice',
    usesFlag: false,
  },
  {
    kind: 'static_legendary',
    emoji: '✨',
    title: '定点神兽/稀有宠',
    subtitle: '叫声登场开战 + 战后设 Flag 消失',
    labelSuffix: 'StaticEncounter',
    usesFlag: true,
  },
  {
    kind: 'badge_guard',
    emoji: '🏅',
    title: '徽章拦路检查',
    subtitle: '检查丰缘 8 道馆徽章决定放行',
    labelSuffix: 'BadgeGuard',
    usesFlag: false,
  },
  {
    kind: 'one_time_gift',
    emoji: '🎁',
    title: '一次性赠礼/宝箱',
    subtitle: '绑定空闲 Flag 防重复领取道具',
    labelSuffix: 'OneTimeGift',
    usesFlag: true,
  },
];

const DIRECTION_OPTIONS: { value: MoveDirection; label: string }[] = [
  { value: 'up', label: '上' },
  { value: 'down', label: '下' },
  { value: 'left', label: '左' },
  { value: 'right', label: '右' },
];

const CONNECTION_DIRECTIONS: { value: number; label: string; short: string }[] = [
  { value: 1, label: '1 = 下 (南 · Down)', short: '↓ 下(南)' },
  { value: 2, label: '2 = 上 (北 · Up)', short: '↑ 上(北)' },
  { value: 3, label: '3 = 左 (西 · Left)', short: '← 左(西)' },
  { value: 4, label: '4 = 右 (东 · Right)', short: '→ 右(东)' },
  { value: 5, label: '5 = 潜水 (Dive)', short: '🌊 潜水' },
  { value: 6, label: '6 = 上浮 (Emerge)', short: '🫧 上浮' },
];

const SUPPLY_PACK_MACROS = [
  'ITEM_MASTER_BALL',
  'ITEM_RARE_CANDY',
  'ITEM_FULL_RESTORE',
  'ITEM_PP_MAX',
];

const POPULAR_LEGENDARIES = [
  { macro: 'SPECIES_RAYQUAZA', label: '烈空坐' },
  { macro: 'SPECIES_MEWTWO', label: '超梦' },
  { macro: 'SPECIES_KYOGRE', label: '盖欧卡' },
  { macro: 'SPECIES_GROUDON', label: '固拉多' },
  { macro: 'SPECIES_ARCEUS', label: '阿尔宙斯' },
  { macro: 'SPECIES_KORAIDON', label: '故勒顿' },
  { macro: 'SPECIES_MIRAIDON', label: '密勒顿' },
];

const WRAP_BTN_STYLE: React.CSSProperties = {
  whiteSpace: 'normal',
  height: 'auto',
  minHeight: 32,
  padding: '6px 10px',
  lineHeight: 1.35,
  textAlign: 'center',
  maxWidth: '100%',
};

// WeakMap caches so target map decoding & metatile offscreen rendering stay instant and leak-free
const romReadMapCache = new WeakMap<
  RhhRomEngine,
  Map<string, { map: EditableMapState | null; error: string | null }>
>();
const baseMapCanvasCache = new WeakMap<
  EditableMapState,
  { canvas: HTMLCanvasElement; tilePx: number }
>();

function martKeyOf(m: Pick<PokemartEntry, 'mapName' | 'label'>): string {
  return `${m.mapName}::${m.label}`;
}

function cleanIdentifier(raw: string, fallback: string): string {
  const cleaned = (raw || '').replace(/[^A-Za-z0-9_]/g, '');
  return cleaned && /^[A-Za-z_]/.test(cleaned) ? cleaned : fallback;
}

function customSlotOrder(macro: string): number {
  const m = /^ITEM_STUDIO_CUSTOM_(\d+)$/.exec(macro);
  return m ? parseInt(m[1], 10) : 999;
}

function getOrReadDestMap(
  engine: RhhRomEngine,
  modifiedMaps: Map<string, EditableMapState>,
  activeMap: EditableMapState,
  currentWarps: WarpEventData[],
  destGroup: number,
  destNum: number
): DestMapReadResult {
  if (destGroup === activeMap.group && destNum === activeMap.num) {
    return { map: activeMap, warpsOverride: currentWarps, error: null };
  }
  const key = `${destGroup}:${destNum}`;
  const mod = modifiedMaps.get(key);
  if (mod) {
    return { map: mod, warpsOverride: null, error: null };
  }
  let cache = romReadMapCache.get(engine);
  if (!cache) {
    cache = new Map();
    romReadMapCache.set(engine, cache);
  }
  const cached = cache.get(key);
  if (cached) {
    return { map: cached.map, warpsOverride: null, error: cached.error };
  }
  try {
    const decoded = engine.readMap(destGroup, destNum);
    cache.set(key, { map: decoded, error: null });
    return { map: decoded, warpsOverride: null, error: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    cache.set(key, { map: null, error: msg });
    return { map: null, warpsOverride: null, error: msg };
  }
}

function getOrRenderBaseMapCanvas(
  map: EditableMapState
): { canvas: HTMLCanvasElement; tilePx: number } | null {
  const existing = baseMapCanvasCache.get(map);
  if (existing) return existing;
  try {
    const w = Math.max(1, map.width);
    const h = Math.max(1, map.height);
    const maxDim = Math.max(w, h);
    const tilePx = maxDim <= 24 ? 16 : maxDim <= 48 ? 10 : 8;
    const atlas = renderMetatileAtlas(map.primaryTileset, map.secondaryTileset);
    const offscreen = document.createElement('canvas');
    offscreen.width = w * tilePx;
    offscreen.height = h * tilePx;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#070b0a';
    ctx.fillRect(0, 0, offscreen.width, offscreen.height);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const word = map.blockdata[y * w + x] || 0;
        const { metatileId } = unpackBlock(word);
        const ax = (metatileId % 8) * 16;
        const ay = Math.floor(metatileId / 8) * 16;
        ctx.drawImage(atlas.canvas, ax, ay, 16, 16, x * tilePx, y * tilePx, tilePx, tilePx);
      }
    }
    const entry = { canvas: offscreen, tilePx };
    baseMapCanvasCache.set(map, entry);
    return entry;
  } catch {
    return null;
  }
}

function fallbackCopyText(text: string, successMsg: string, onNotify: (msg: string) => void) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if (ok) {
      onNotify(successMsg);
    } else {
      onNotify('复制失败，请手动选中文本复制！');
    }
  } catch {
    onNotify('浏览器阻止了剪贴板访问，请手动选中文本复制！');
  }
}

export const WorldToolsModal: React.FC<WorldToolsModalProps> = ({
  engine,
  manifest,
  activeMap,
  modifiedMaps,
  decompScripts,
  itemConfigFlags,
  speciesList,
  itemsList,
  martsCatalog,
  flagsCatalog,
  editedMarts,
  selectedNpcIndex,
  onAppendScriptToActiveMap,
  onUpdateActiveMapWarps,
  onCreatePairedReturnWarp,
  onUpdateActiveMapConnections,
  onSaveMart,
  onResetMart,
  onJumpToMap,
  onOpenSourceIde,
  onNotify,
  onClose,
}) => {
  const [tab, setTab] = useState<WorldToolsTab>('story');

  // ==================== SHARED INDEXES & GLOBAL FLAG AUDIT ====================
  const orderedItems = useMemo<RhhItemOption[]>(() => {
    const custom: RhhItemOption[] = [];
    const regular: RhhItemOption[] = [];
    for (const it of itemsList) {
      if (it.name.startsWith('ITEM_STUDIO_CUSTOM_')) {
        custom.push(it);
      } else {
        regular.push(it);
      }
    }
    custom.sort((a, b) => customSlotOrder(a.name) - customSlotOrder(b.name));
    return [...custom, ...regular];
  }, [itemsList]);

  const itemByMacro = useMemo(() => {
    const m = new Map<string, RhhItemOption>();
    for (const it of orderedItems) {
      m.set(it.name, it);
    }
    return m;
  }, [orderedItems]);

  const createdCustomItemMacros = useMemo<string[]>(() => {
    const out: string[] = [];
    for (let slot = 1; slot <= 16; slot++) {
      const macro = `ITEM_STUDIO_CUSTOM_${slot}`;
      const id = engine.getCustomItemSlotId(slot);
      const isEditedInSession = engine.editedItems.has(id);
      const hasManifestScript = Boolean(manifest.studioCustomItemScripts?.[String(slot)]?.trim());
      const opt = itemByMacro.get(macro);
      const hasCustomLabel = Boolean(opt && opt.cn.includes('(原创#'));
      if (isEditedInSession || hasManifestScript || hasCustomLabel) {
        out.push(macro);
      }
    }
    return out;
  }, [engine, itemByMacro, manifest.studioCustomItemScripts]);

  const allMaps = useMemo<FlatMapOption[]>(() => {
    const out: FlatMapOption[] = [];
    for (const grp of manifest.groups) {
      for (const m of grp.maps) {
        out.push({
          key: `${m.group}:${m.num}`,
          group: m.group,
          num: m.num,
          id: m.id,
          name: m.name,
          label: m.label || m.name,
          groupLabel: grp.label || grp.name,
        });
      }
    }
    return out;
  }, [manifest.groups]);

  const mapByKey = useMemo(() => {
    const m = new Map<string, FlatMapOption>();
    for (const opt of allMaps) {
      m.set(opt.key, opt);
    }
    return m;
  }, [allMaps]);

  const unusedFlagMetaMap = useMemo(() => {
    const m = new Map<string, UnusedFlagEntry>();
    for (const f of flagsCatalog.unusedFlags) {
      m.set(f.name, f);
    }
    return m;
  }, [flagsCatalog.unusedFlags]);

  const flagAudit = useMemo(() => {
    const merged = new Map<string, EditableMapState>(modifiedMaps);
    merged.set(activeMap.key, activeMap);
    return scanGlobalFlagUsage({
      flagsCatalog,
      decompScripts,
      modifiedMaps: merged.values(),
      itemConfigFlags,
    });
  }, [activeMap, decompScripts, flagsCatalog, itemConfigFlags, modifiedMaps]);

  const cleanPermanentFlags = useMemo(() => {
    const preferred = flagAudit.availableFlags.filter(
      (f) => !f.daily && f.name !== 'FLAG_UNUSED_0x264' && f.name !== 'FLAG_UNUSED_0x265'
    );
    return preferred.length > 0 ? preferred : flagAudit.availableFlags;
  }, [flagAudit.availableFlags]);

  const usedFlagSet = useMemo(() => {
    const s = new Set<string>();
    for (const u of flagAudit.usedFlags) s.add(u.name);
    return s;
  }, [flagAudit.usedFlags]);

  // ==================== TAB 1: STORY SCRIPT BLOCKS STATE ====================
  const [storyKind, setStoryKind] = useState<StoryBlockKind>('camera_pan');
  const [storyLabelOverride, setStoryLabelOverride] = useState<string | null>(null);
  const [storyDirection, setStoryDirection] = useState<MoveDirection>('up');
  const [storySteps, setStorySteps] = useState<number>(4);
  const [storyNpcSymbol, setStoryNpcSymbol] = useState<string>('VAR_LAST_TALKED');
  const [storyIntroText, setStoryIntroText] = useState<string>(
    '看那边！前面好像发生了什么特别的事情！'
  );
  const [storyAfterText, setStoryAfterText] = useState<string>(
    '那里的风景真壮观，我们快去看看吧！'
  );
  const [storyYesText, setStoryYesText] = useState<string>('太好了！愿你的冒险一路顺风！');
  const [storyNoText, setStoryNoText] = useState<string>('没关系，随时需要再回来找我吧！');
  const [storyBlockedText, setStoryBlockedText] = useState<string>(
    '前方非常危险！请先拿到道馆徽章再来挑战吧！'
  );
  const [storyAlreadyDoneText, setStoryAlreadyDoneText] = useState<string>(
    '好好善用我送你的道具，成为最强的冠军吧！'
  );
  const [storyHealOnYes, setStoryHealOnYes] = useState<boolean>(true);
  const [storyYesNoItemQuery, setStoryYesNoItemQuery] = useState<string>('');
  const [storyYesNoItem, setStoryYesNoItem] = useState<string>('ITEM_NONE');
  const [storyYesNoItemQty, setStoryYesNoItemQty] = useState<number>(1);
  const [storyGiftItemQuery, setStoryGiftItemQuery] = useState<string>('');
  const [storyGiftItem, setStoryGiftItem] = useState<string>('ITEM_RARE_CANDY');
  const [storyGiftQty, setStoryGiftQty] = useState<number>(5);
  const [storyHideGiftNpc, setStoryHideGiftNpc] = useState<boolean>(false);
  const [storySpeciesQuery, setStorySpeciesQuery] = useState<string>('');
  const [storySpecies, setStorySpecies] = useState<string>('SPECIES_RAYQUAZA');
  const [storyLevel, setStoryLevel] = useState<number>(50);
  const [storyBadgeFlag, setStoryBadgeFlag] = useState<string>(
    flagsCatalog.badges[0]?.name || 'FLAG_BADGE01_GET'
  );
  const [storyFlagOverride, setStoryFlagOverride] = useState<string | null>(null);

  const effectiveStoryFlag = storyFlagOverride ?? flagAudit.nextRecommendedFlag;
  const currentScenarioMeta =
    STORY_SCENARIO_CARDS.find((c) => c.kind === storyKind) || STORY_SCENARIO_CARDS[0];

  const defaultStoryLabel = useMemo(() => {
    const mapPrefix = cleanIdentifier(activeMap.name || 'CustomMap', 'CustomMap');
    const base = `${mapPrefix}_EventScript_${currentScenarioMeta.labelSuffix}`;
    const src = activeMap.scriptsInc || '';
    if (!new RegExp(`^${base}::?\\s*$`, 'm').test(src)) return base;
    for (let n = 2; n <= 99; n++) {
      const candidate = `${base}_${n}`;
      if (!new RegExp(`^${candidate}::?\\s*$`, 'm').test(src)) return candidate;
    }
    return `${base}_New`;
  }, [activeMap.name, activeMap.scriptsInc, currentScenarioMeta.labelSuffix]);

  const effectiveStoryLabel =
    storyLabelOverride !== null ? storyLabelOverride : defaultStoryLabel;

  const filteredStorySpecies = useMemo(() => {
    const q = storySpeciesQuery.trim().toLowerCase();
    const base = !q
      ? speciesList.slice(0, 80)
      : speciesList
          .filter(
            (s) =>
              s.cn.toLowerCase().includes(q) ||
              s.en.toLowerCase().includes(q) ||
              s.macro.toLowerCase().includes(q) ||
              String(s.id) === q
          )
          .slice(0, 80);
    if (!q) {
      const selected = speciesList.find((s) => s.macro === storySpecies);
      if (selected && !base.some((s) => s.macro === selected.macro)) {
        return [selected, ...base];
      }
    }
    return base;
  }, [speciesList, storySpecies, storySpeciesQuery]);

  const effectiveStorySpecies = useMemo(() => {
    if (filteredStorySpecies.length === 0) return storySpecies;
    return filteredStorySpecies.some((s) => s.macro === storySpecies)
      ? storySpecies
      : filteredStorySpecies[0].macro;
  }, [filteredStorySpecies, storySpecies]);

  const filteredYesNoItems = useMemo(() => {
    const q = storyYesNoItemQuery.trim().toLowerCase();
    const base = !q
      ? orderedItems.slice(0, 80)
      : orderedItems
          .filter(
            (it) =>
              it.cn.toLowerCase().includes(q) ||
              it.name.toLowerCase().includes(q) ||
              String(it.id) === q
          )
          .slice(0, 80);
    if (storyYesNoItem !== 'ITEM_NONE' && !base.some((it) => it.name === storyYesNoItem)) {
      const cur = itemByMacro.get(storyYesNoItem);
      if (cur) return [cur, ...base];
    }
    return base;
  }, [itemByMacro, orderedItems, storyYesNoItem, storyYesNoItemQuery]);

  const filteredGiftItems = useMemo(() => {
    const q = storyGiftItemQuery.trim().toLowerCase();
    const base = !q
      ? orderedItems.slice(0, 80)
      : orderedItems
          .filter(
            (it) =>
              it.cn.toLowerCase().includes(q) ||
              it.name.toLowerCase().includes(q) ||
              String(it.id) === q
          )
          .slice(0, 80);
    if (!q && !base.some((it) => it.name === storyGiftItem)) {
      const cur = itemByMacro.get(storyGiftItem);
      if (cur) return [cur, ...base];
    }
    return base;
  }, [itemByMacro, orderedItems, storyGiftItem, storyGiftItemQuery]);

  const effectiveGiftItem = useMemo(() => {
    if (filteredGiftItems.length === 0) return storyGiftItem;
    return filteredGiftItems.some((it) => it.name === storyGiftItem)
      ? storyGiftItem
      : filteredGiftItems[0].name;
  }, [filteredGiftItems, storyGiftItem]);

  const generatedStoryCode = useMemo(() => {
    return generateStoryScriptBlock({
      kind: storyKind,
      mapName: activeMap.name,
      scriptLabel: effectiveStoryLabel,
      direction: storyDirection,
      steps: storySteps,
      npcLocalIdSymbol: storyNpcSymbol,
      introText: storyIntroText,
      afterText: storyAfterText,
      yesText: storyYesText,
      noText: storyNoText,
      blockedText: storyBlockedText,
      alreadyDoneText: storyAlreadyDoneText,
      healOnYes: storyHealOnYes,
      itemMacro: storyKind === 'yes_no_choice' ? storyYesNoItem : effectiveGiftItem,
      itemQty: storyKind === 'yes_no_choice' ? storyYesNoItemQty : storyGiftQty,
      speciesMacro: effectiveStorySpecies,
      level: storyLevel,
      flagName: effectiveStoryFlag,
      badgeFlag: storyBadgeFlag,
    });
  }, [
    activeMap.name,
    effectiveGiftItem,
    effectiveStoryFlag,
    effectiveStoryLabel,
    effectiveStorySpecies,
    storyAfterText,
    storyAlreadyDoneText,
    storyBadgeFlag,
    storyBlockedText,
    storyDirection,
    storyGiftQty,
    storyHealOnYes,
    storyIntroText,
    storyKind,
    storyLevel,
    storyNoText,
    storyNpcSymbol,
    storySteps,
    storyYesNoItem,
    storyYesNoItemQty,
    storyYesText,
  ]);

  const unsupportedStoryChars = useMemo(() => {
    const texts: string[] = [];
    if (storyKind === 'camera_pan') {
      texts.push(storyIntroText, storyAfterText);
    } else if (storyKind === 'npc_approach') {
      texts.push(storyIntroText);
    } else if (storyKind === 'yes_no_choice') {
      texts.push(storyIntroText, storyYesText, storyNoText);
    } else if (storyKind === 'static_legendary') {
      texts.push(storyIntroText);
    } else if (storyKind === 'badge_guard') {
      texts.push(storyBlockedText, storyAfterText);
    } else {
      texts.push(storyIntroText, storyAlreadyDoneText);
    }
    return findUnsupportedGbaChars(texts.join(''));
  }, [
    storyAfterText,
    storyAlreadyDoneText,
    storyBlockedText,
    storyIntroText,
    storyKind,
    storyNoText,
    storyYesText,
  ]);

  const handleSelectStoryKind = (nextKind: StoryBlockKind) => {
    setStoryKind(nextKind);
    setStoryLabelOverride(null);
    if (nextKind === 'camera_pan') {
      setStoryIntroText('看那边！前面好像发生了什么特别的事情！');
      setStoryAfterText('那里的风景真壮观，我们快去看看吧！');
    } else if (nextKind === 'npc_approach') {
      setStoryIntroText('等一下！我正到处找你呢！');
    } else if (nextKind === 'yes_no_choice') {
      setStoryIntroText('你需要我帮你恢复全队体力并领取补给吗？');
      setStoryYesText('太好了！愿你的冒险一路顺风！');
      setStoryNoText('没关系，随时需要再回来找我吧！');
    } else if (nextKind === 'static_legendary') {
      setStoryIntroText('咕嗷嗷嗷——！传说中的宝可梦发出了震天怒吼！');
    } else if (nextKind === 'badge_guard') {
      setStoryBlockedText('前方非常危险！请先拿到道馆徽章再来挑战吧！');
      setStoryAfterText('你已经拥有徽章的认可了！请通行，祝你好运！');
    } else if (nextKind === 'one_time_gift') {
      setStoryIntroText('这是我珍藏多年的宝物，就送给有潜力的你吧！');
      setStoryAlreadyDoneText('好好善用我送你的道具，成为最强的冠军吧！');
    }
  };

  const cycleNextFreeStoryFlag = () => {
    if (cleanPermanentFlags.length === 0) {
      onNotify('当前没有更多空闲 Flag 可切换！');
      return;
    }
    const idx = cleanPermanentFlags.findIndex((f) => f.name === effectiveStoryFlag);
    const next = cleanPermanentFlags[(idx + 1) % cleanPermanentFlags.length];
    setStoryFlagOverride(next.name);
    onNotify(`🎲 已切换为空闲 Flag：${next.name}`);
  };

  const selectedNpc =
    selectedNpcIndex != null && selectedNpcIndex >= 0
      ? activeMap.objectEvents[selectedNpcIndex] ?? null
      : null;

  const handleAppendStory = (bindToNpc: boolean) => {
    const cleanLbl = cleanIdentifier(effectiveStoryLabel.trim(), defaultStoryLabel);
    const shouldSetNpcFlag =
      bindToNpc &&
      (storyKind === 'static_legendary' || (storyKind === 'one_time_gift' && storyHideGiftNpc));
    onAppendScriptToActiveMap({
      scriptSnippet: generatedStoryCode,
      scriptLabel: cleanLbl,
      bindToSelectedNpc: bindToNpc,
      npcFlagToSet: shouldSetNpcFlag ? effectiveStoryFlag : undefined,
      description: `写入剧情积木「${currentScenarioMeta.title}」(${cleanLbl})`,
    });
    setStoryLabelOverride(null);
    if (currentScenarioMeta.usesFlag) {
      setStoryFlagOverride(null);
    }
  };

  // ==================== TAB 2: WARPS & MAP CONNECTIONS STATE ====================
  const [warpEdits, setWarpEdits] = useState<{
    mapKey: string;
    baseWarpsRef: WarpEventData[];
    list: WarpEventData[];
  } | null>(null);
  const [rawSelectedWarpIdx, setRawSelectedWarpIdx] = useState<number>(0);
  const [warpDestMapQuery, setWarpDestMapQuery] = useState<string>('');
  const [pickedDestCoord, setPickedDestCoord] = useState<{
    warpKey: string;
    x: number;
    y: number;
  } | null>(null);
  const [previewRefreshTick, setPreviewRefreshTick] = useState<number>(0);

  const [connEdits, setConnEdits] = useState<{
    mapKey: string;
    baseConnsRef: MapConnectionData[];
    list: MapConnectionData[];
  } | null>(null);
  const [connMapFilter, setConnMapFilter] = useState<string>('');

  const warpsDirty =
    warpEdits !== null &&
    warpEdits.mapKey === activeMap.key &&
    warpEdits.baseWarpsRef === activeMap.warps;
  const currentWarps = warpsDirty ? warpEdits.list : activeMap.warps;

  const connsDirty =
    connEdits !== null &&
    connEdits.mapKey === activeMap.key &&
    connEdits.baseConnsRef === activeMap.connections;
  const currentConns = connsDirty ? connEdits.list : activeMap.connections;

  const selectedWarpIdx =
    currentWarps.length === 0 ? -1 : Math.min(rawSelectedWarpIdx, currentWarps.length - 1);
  const selectedWarp = selectedWarpIdx >= 0 ? currentWarps[selectedWarpIdx] : null;

  const updateWarpsDraft = (nextList: WarpEventData[]) => {
    setWarpEdits({
      mapKey: activeMap.key,
      baseWarpsRef: activeMap.warps,
      list: nextList,
    });
  };

  const updateWarpAt = (idx: number, patch: Partial<WarpEventData>) => {
    const next = currentWarps.map((w, i) => (i === idx ? { ...w, ...patch } : { ...w }));
    updateWarpsDraft(next);
  };

  const handleAddWarp = () => {
    const fallbackDest =
      allMaps.find((m) => m.group === 0 && m.num === 9) || allMaps[0] || { group: 0, num: 0 };
    const newWarp: WarpEventData = {
      x: Math.max(0, Math.min(activeMap.width - 1, Math.floor(activeMap.width / 2))),
      y: Math.max(0, Math.min(activeMap.height - 1, Math.floor(activeMap.height / 2))),
      elevation: 0,
      destMapGroup: fallbackDest.group,
      destMapNum: fallbackDest.num,
      destWarpId: 0,
    };
    const next = [...currentWarps.map((w) => ({ ...w })), newWarp];
    updateWarpsDraft(next);
    setRawSelectedWarpIdx(next.length - 1);
    setPickedDestCoord(null);
  };

  const handleDeleteWarp = (idx: number) => {
    const next = currentWarps.filter((_, i) => i !== idx).map((w) => ({ ...w }));
    updateWarpsDraft(next);
    setRawSelectedWarpIdx((prev) => Math.max(0, Math.min(prev, next.length - 1)));
    setPickedDestCoord(null);
  };

  const handleSaveWarps = () => {
    onUpdateActiveMapWarps(
      currentWarps.map((w) => ({ ...w })),
      `更新 ${activeMap.label} 的传送门列表 (${currentWarps.length} 个)`
    );
    setWarpEdits(null);
  };

  const filteredWarpDestMaps = useMemo(() => {
    const q = warpDestMapQuery.trim().toLowerCase();
    const matched = !q
      ? allMaps
      : allMaps.filter(
          (m) =>
            m.label.toLowerCase().includes(q) ||
            m.name.toLowerCase().includes(q) ||
            m.id.toLowerCase().includes(q) ||
            m.groupLabel.toLowerCase().includes(q) ||
            m.key === q
        );
    const limited = matched.slice(0, 120);
    if (selectedWarp) {
      const curKey = `${selectedWarp.destMapGroup}:${selectedWarp.destMapNum}`;
      const curEntry = mapByKey.get(curKey);
      if (curEntry && !limited.some((m) => m.key === curKey)) {
        return [curEntry, ...limited];
      }
    }
    return limited;
  }, [allMaps, mapByKey, selectedWarp, warpDestMapQuery]);

  const destPreview = useMemo<DestMapReadResult>(() => {
    void previewRefreshTick;
    if (tab !== 'warps' || !selectedWarp) {
      return { map: null, warpsOverride: null, error: null };
    }
    return getOrReadDestMap(
      engine,
      modifiedMaps,
      activeMap,
      currentWarps,
      selectedWarp.destMapGroup,
      selectedWarp.destMapNum
    );
  }, [activeMap, currentWarps, engine, modifiedMaps, previewRefreshTick, selectedWarp, tab]);

  const destWarpsList = useMemo<WarpEventData[]>(() => {
    if (!destPreview.map) return [];
    return destPreview.warpsOverride ?? destPreview.map.warps;
  }, [destPreview.map, destPreview.warpsOverride]);

  const currentWarpKey = selectedWarp
    ? `${activeMap.key}:${selectedWarpIdx}:${selectedWarp.destMapGroup}:${selectedWarp.destMapNum}:${selectedWarp.destWarpId}`
    : '';

  const matchedDestWarp =
    selectedWarp && destWarpsList[selectedWarp.destWarpId]
      ? destWarpsList[selectedWarp.destWarpId]
      : null;

  const effectiveReturnDestX = useMemo(() => {
    if (pickedDestCoord && pickedDestCoord.warpKey === currentWarpKey) return pickedDestCoord.x;
    if (matchedDestWarp) return matchedDestWarp.x;
    return destPreview.map ? Math.floor(destPreview.map.width / 2) : 4;
  }, [currentWarpKey, destPreview.map, matchedDestWarp, pickedDestCoord]);

  const effectiveReturnDestY = useMemo(() => {
    if (pickedDestCoord && pickedDestCoord.warpKey === currentWarpKey) return pickedDestCoord.y;
    if (matchedDestWarp) return matchedDestWarp.y;
    return destPreview.map ? Math.max(0, destPreview.map.height - 2) : 4;
  }, [currentWarpKey, destPreview.map, matchedDestWarp, pickedDestCoord]);

  const destCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const destTilePxRef = useRef<number>(12);

  // Pure canvas rendering + pulsing red marker effect (zero setState inside!)
  useEffect(() => {
    if (tab !== 'warps') return;
    const canvas = destCanvasRef.current;
    const destMap = destPreview.map;
    if (!canvas || !destMap || !selectedWarp) return;

    const base = getOrRenderBaseMapCanvas(destMap);
    if (!base) return;
    const { canvas: baseCanvas, tilePx } = base;
    destTilePxRef.current = tilePx;

    canvas.width = baseCanvas.width;
    canvas.height = baseCanvas.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const drawFrame = (nowMs: number) => {
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(baseCanvas, 0, 0);

      // Draw all blue warp squares on target map
      for (let i = 0; i < destWarpsList.length; i++) {
        const wp = destWarpsList[i];
        const rx = wp.x * tilePx;
        const ry = wp.y * tilePx;
        const isMatched = i === selectedWarp.destWarpId;
        ctx.fillStyle = isMatched ? 'rgba(239, 68, 68, 0.42)' : 'rgba(56, 189, 248, 0.52)';
        ctx.fillRect(rx, ry, tilePx, tilePx);
        ctx.strokeStyle = isMatched ? '#f87171' : '#38bdf8';
        ctx.lineWidth = Math.max(1.5, tilePx * 0.14);
        ctx.strokeRect(rx + 0.5, ry + 0.5, tilePx - 1, tilePx - 1);

        // Warp index label
        const fontSize = Math.max(8, Math.min(12, Math.floor(tilePx * 0.72)));
        ctx.font = `700 ${fontSize}px JetBrains Mono, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
        ctx.fillText(String(i), rx + tilePx / 2 + 1, ry + tilePx / 2 + 1);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(String(i), rx + tilePx / 2, ry + tilePx / 2);
      }

      // Draw picked custom return coordinate crosshair (if user clicked an empty tile)
      if (pickedDestCoord && pickedDestCoord.warpKey === currentWarpKey) {
        const px = pickedDestCoord.x * tilePx;
        const py = pickedDestCoord.y * tilePx;
        ctx.save();
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 2]);
        ctx.strokeRect(px + 1, py + 1, tilePx - 2, tilePx - 2);
        ctx.restore();
      }

      // Draw pulsing red circle & coordinate badge at active destWarpId
      const targetWp = destWarpsList[selectedWarp.destWarpId];
      if (targetWp) {
        const cx = targetWp.x * tilePx + tilePx / 2;
        const cy = targetWp.y * tilePx + tilePx / 2;
        const pulse = 0.5 + 0.5 * Math.sin(nowMs / 220);
        const radius = tilePx * (0.72 + pulse * 0.48);

        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(248, 113, 113, ${0.95 - pulse * 0.45})`;
        ctx.lineWidth = Math.max(2, tilePx * 0.2);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, tilePx * 0.65, 0, Math.PI * 2);
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Crisp coordinate pill tag near the pulsing ring
        const tag = `#${selectedWarp.destWarpId} (${targetWp.x},${targetWp.y})`;
        ctx.font = '700 10px JetBrains Mono, monospace';
        const textW = ctx.measureText(tag).width;
        const boxW = textW + 8;
        const boxH = 15;
        let bx = cx - boxW / 2;
        let by = cy - tilePx - boxH - 3;
        if (bx < 2) bx = 2;
        if (bx + boxW > canvas.width - 2) bx = Math.max(2, canvas.width - boxW - 2);
        if (by < 2) by = Math.min(canvas.height - boxH - 2, cy + tilePx + 4);

        ctx.fillStyle = 'rgba(185, 28, 28, 0.92)';
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.strokeStyle = '#fecaca';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, bx + 4, by + boxH / 2 + 0.5);
        ctx.restore();
      }

      if (targetWp) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    drawFrame(performance.now());
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [currentWarpKey, destPreview.map, destWarpsList, pickedDestCoord, selectedWarp, tab]);

  const handleDestCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = destCanvasRef.current;
    const destMap = destPreview.map;
    if (!canvas || !destMap || !selectedWarp || selectedWarpIdx < 0) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const px = (e.clientX - rect.left) * scaleX;
    const py = (e.clientY - rect.top) * scaleY;
    const tilePx = destTilePxRef.current || 12;
    const tx = Math.max(0, Math.min(destMap.width - 1, Math.floor(px / tilePx)));
    const ty = Math.max(0, Math.min(destMap.height - 1, Math.floor(py / tilePx)));

    // Exact match first, then nearest warp within 1.3 tiles (friendly for dense maps / mobile)
    let hitIdx = destWarpsList.findIndex((wp) => wp.x === tx && wp.y === ty);
    if (hitIdx < 0) {
      let bestDist = 1.3;
      const cx = px / tilePx;
      const cy = py / tilePx;
      for (let i = 0; i < destWarpsList.length; i++) {
        const d = Math.hypot(destWarpsList[i].x + 0.5 - cx, destWarpsList[i].y + 0.5 - cy);
        if (d < bestDist) {
          bestDist = d;
          hitIdx = i;
        }
      }
    }

    if (hitIdx >= 0) {
      const wp = destWarpsList[hitIdx];
      updateWarpAt(selectedWarpIdx, { destWarpId: hitIdx });
      setPickedDestCoord(null);
      onNotify(`✅ 已点选目标传送门 Warp #${hitIdx} (${wp.x}, ${wp.y})`);
    } else {
      setPickedDestCoord({ warpKey: currentWarpKey, x: tx, y: ty });
      onNotify(`📍 已选择返程落点坐标 (${tx}, ${ty})，点击下方按钮可一键生成返程传送门！`);
    }
  };

  const handleCreatePairedReturn = () => {
    if (!selectedWarp || selectedWarpIdx < 0) return;

    // Same-map warp pairing: update both warps atomically in a single mutation
    if (
      selectedWarp.destMapGroup === activeMap.group &&
      selectedWarp.destMapNum === activeMap.num
    ) {
      const nextWarps = currentWarps.map((w) => ({ ...w }));
      const existingIdx = nextWarps.findIndex(
        (w, i) => i !== selectedWarpIdx && w.x === effectiveReturnDestX && w.y === effectiveReturnDestY
      );
      let pairedIdx = existingIdx;
      if (existingIdx >= 0) {
        nextWarps[existingIdx] = {
          ...nextWarps[existingIdx],
          destMapGroup: activeMap.group,
          destMapNum: activeMap.num,
          destWarpId: selectedWarpIdx,
        };
      } else {
        pairedIdx = nextWarps.length;
        nextWarps.push({
          x: effectiveReturnDestX,
          y: effectiveReturnDestY,
          elevation: 0,
          destMapGroup: activeMap.group,
          destMapNum: activeMap.num,
          destWarpId: selectedWarpIdx,
        });
      }
      nextWarps[selectedWarpIdx] = {
        ...nextWarps[selectedWarpIdx],
        destWarpId: pairedIdx,
      };
      onUpdateActiveMapWarps(
        nextWarps,
        `双向配对本图传送门 #${selectedWarpIdx} ⇄ #${pairedIdx}`
      );
      setWarpEdits(null);
      setPickedDestCoord(null);
      setPreviewRefreshTick((t) => t + 1);
      onNotify(
        `✅ 已在本图双向配对传送门 #${selectedWarpIdx} ⇄ #${pairedIdx} (${effectiveReturnDestX}, ${effectiveReturnDestY})！`
      );
      return;
    }

    // Cross-map warp pairing: update destination map first, then commit active map warps once
    const pairedIdx = onCreatePairedReturnWarp({
      destGroup: selectedWarp.destMapGroup,
      destNum: selectedWarp.destMapNum,
      destX: effectiveReturnDestX,
      destY: effectiveReturnDestY,
      returnGroup: activeMap.group,
      returnNum: activeMap.num,
      returnWarpIndex: selectedWarpIdx,
    });
    const nextWarps = currentWarps.map((w) => ({ ...w }));
    const needsDestIdUpdate =
      typeof pairedIdx === 'number' &&
      pairedIdx >= 0 &&
      nextWarps[selectedWarpIdx].destWarpId !== pairedIdx;
    if (needsDestIdUpdate) {
      nextWarps[selectedWarpIdx] = {
        ...nextWarps[selectedWarpIdx],
        destWarpId: pairedIdx,
      };
    }
    if (warpsDirty || needsDestIdUpdate) {
      onUpdateActiveMapWarps(
        nextWarps,
        `双向配对传送门 #${selectedWarpIdx} 并对齐目标编号`
      );
      setWarpEdits(null);
    }
    setPickedDestCoord(null);
    setPreviewRefreshTick((t) => t + 1);
  };

  const updateConnsDraft = (nextList: MapConnectionData[]) => {
    setConnEdits({
      mapKey: activeMap.key,
      baseConnsRef: activeMap.connections,
      list: nextList,
    });
  };

  const handleAddConnection = () => {
    const fallback =
      allMaps.find((m) => m.group === 0 && m.num === 16) || allMaps[0] || { group: 0, num: 0 };
    updateConnsDraft([
      ...currentConns.map((c) => ({ ...c })),
      { direction: 2, offset: 0, mapGroup: fallback.group, mapNum: fallback.num },
    ]);
  };

  const handleSaveConnections = () => {
    onUpdateActiveMapConnections(
      currentConns.map((c) => ({ ...c })),
      `更新 ${activeMap.label} 的地图无缝连接 (${currentConns.length} 条)`
    );
    setConnEdits(null);
  };

  const filteredConnMaps = useMemo(() => {
    const q = connMapFilter.trim().toLowerCase();
    if (!q) return allMaps.slice(0, 120);
    return allMaps
      .filter(
        (m) =>
          m.label.toLowerCase().includes(q) ||
          m.name.toLowerCase().includes(q) ||
          m.id.toLowerCase().includes(q) ||
          m.groupLabel.toLowerCase().includes(q) ||
          m.key === q
      )
      .slice(0, 120);
  }, [allMaps, connMapFilter]);

  // ==================== TAB 3: POKÉ MART SHELF EDITOR STATE ====================
  const [martSearch, setMartSearch] = useState<string>('');
  const [rawSelectedMartKey, setRawSelectedMartKey] = useState<string>(() =>
    martsCatalog.marts[0] ? martKeyOf(martsCatalog.marts[0]) : ''
  );
  const [martDraft, setMartDraft] = useState<{
    key: string;
    baseItemsRef: string[];
    items: string[];
  } | null>(null);
  const [martAddItemQuery, setMartAddItemQuery] = useState<string>('');
  const [martAddItemMacro, setMartAddItemMacro] = useState<string>(
    orderedItems[0]?.name || 'ITEM_MASTER_BALL'
  );

  const filteredMarts = useMemo(() => {
    const q = martSearch.trim().toLowerCase();
    if (!q) return martsCatalog.marts;
    return martsCatalog.marts.filter(
      (m) =>
        m.titleCn.toLowerCase().includes(q) ||
        m.mapName.toLowerCase().includes(q) ||
        m.label.toLowerCase().includes(q)
    );
  }, [martSearch, martsCatalog.marts]);

  const selectedMart = useMemo<PokemartEntry | null>(() => {
    return (
      martsCatalog.marts.find((m) => martKeyOf(m) === rawSelectedMartKey) ||
      martsCatalog.marts[0] ||
      null
    );
  }, [martsCatalog.marts, rawSelectedMartKey]);

  const activeMartKey = selectedMart ? martKeyOf(selectedMart) : '';
  const savedMartEntry = activeMartKey ? editedMarts[activeMartKey] : undefined;
  const baseMartItems = savedMartEntry ? savedMartEntry.items : (selectedMart?.items ?? []);

  const martDirty =
    martDraft !== null &&
    martDraft.key === activeMartKey &&
    martDraft.baseItemsRef === baseMartItems;
  const currentMartItems = martDirty ? martDraft.items : baseMartItems;

  const filteredMartAddItems = useMemo(() => {
    const q = martAddItemQuery.trim().toLowerCase();
    const base = !q
      ? orderedItems.slice(0, 80)
      : orderedItems
          .filter(
            (it) =>
              it.cn.toLowerCase().includes(q) ||
              it.name.toLowerCase().includes(q) ||
              String(it.id) === q
          )
          .slice(0, 80);
    if (!q && !base.some((it) => it.name === martAddItemMacro)) {
      const cur = itemByMacro.get(martAddItemMacro);
      if (cur) return [cur, ...base];
    }
    return base;
  }, [itemByMacro, martAddItemMacro, martAddItemQuery, orderedItems]);

  const effectiveMartAddMacro = useMemo(() => {
    if (filteredMartAddItems.length === 0) return martAddItemMacro;
    return filteredMartAddItems.some((it) => it.name === martAddItemMacro)
      ? martAddItemMacro
      : filteredMartAddItems[0].name;
  }, [filteredMartAddItems, martAddItemMacro]);

  const updateMartItemsDraft = (nextItems: string[]) => {
    if (!activeMartKey) return;
    setMartDraft({
      key: activeMartKey,
      baseItemsRef: baseMartItems,
      items: nextItems,
    });
  };

  const handleAddMartItem = (macro: string) => {
    if (!macro || !selectedMart) return;
    if (currentMartItems.includes(macro)) {
      const opt = itemByMacro.get(macro);
      onNotify(`「${opt?.cn || macro}」已经在当前货架上了！`);
      return;
    }
    updateMartItemsDraft([...currentMartItems, macro]);
  };

  const handleMoveMartItem = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= currentMartItems.length) return;
    const next = [...currentMartItems];
    const tmp = next[idx];
    next[idx] = next[target];
    next[target] = tmp;
    updateMartItemsDraft(next);
  };

  const handleRemoveMartItem = (idx: number) => {
    updateMartItemsDraft(currentMartItems.filter((_, i) => i !== idx));
  };

  const handleAddSupplyPack = () => {
    if (!selectedMart) return;
    const next = [...currentMartItems];
    let added = 0;
    for (const macro of SUPPLY_PACK_MACROS) {
      if (!next.includes(macro)) {
        next.push(macro);
        added++;
      }
    }
    if (added === 0) {
      onNotify('补给神器包 4 件商品都已经在货架上啦！');
      return;
    }
    updateMartItemsDraft(next);
    onNotify(`✨ 已添加 ${added} 件补给神器到货架（记得点「保存商店货架改动」）！`);
  };

  const handleAddCreatedCustomItems = () => {
    if (!selectedMart) return;
    if (createdCustomItemMacros.length === 0) {
      onNotify(
        '目前还没有检测到已创建的原创神器（可先在「全局道具工坊」制作 1~16 号神器，或在上方下拉手动选中 ITEM_STUDIO_CUSTOM_1..16 上架）！'
      );
      return;
    }
    const next = [...currentMartItems];
    let added = 0;
    for (const macro of createdCustomItemMacros) {
      if (!next.includes(macro)) {
        next.push(macro);
        added++;
      }
    }
    if (added === 0) {
      onNotify(`全部 ${createdCustomItemMacros.length} 件已创建的原创全局神器都已在当前货架上！`);
      return;
    }
    updateMartItemsDraft(next);
    onNotify(`⭐ 已上架 ${added} 件已创建的原创全局神器（记得点「保存商店货架改动」）！`);
  };

  const handleSaveMart = () => {
    if (!selectedMart) return;
    if (currentMartItems.length === 0) {
      onNotify('货架不能为空，请至少保留 1 件商品！');
      return;
    }
    onSaveMart({
      mapName: selectedMart.mapName,
      label: selectedMart.label,
      items: [...currentMartItems],
    });
    setMartDraft(null);
  };

  const handleResetMart = () => {
    if (!selectedMart || !activeMartKey) return;
    if (savedMartEntry || martDirty) {
      const ok = window.confirm(
        `确定将「${selectedMart.titleCn}」恢复为绿宝石原版货架（共 ${selectedMart.items.length} 件商品）吗？`
      );
      if (!ok) return;
    }
    onResetMart(activeMartKey);
    setMartDraft(null);
  };

  // ==================== TAB 4: GLOBAL FLAG GUARDIAN STATE ====================
  const [flagPoolQuery, setFlagPoolQuery] = useState<string>('');
  const [hideDailyFlags, setHideDailyFlags] = useState<boolean>(true);
  const [onlyConflicts, setOnlyConflicts] = useState<boolean>(false);
  const [showAllAvailableFlags, setShowAllAvailableFlags] = useState<boolean>(false);

  const sortedUsedFlags = useMemo(() => {
    const list = [...flagAudit.usedFlags].sort((a, b) => {
      if (a.isConflict !== b.isConflict) return a.isConflict ? -1 : 1;
      return a.id - b.id;
    });
    return onlyConflicts ? list.filter((u) => u.isConflict) : list;
  }, [flagAudit.usedFlags, onlyConflicts]);

  const filteredAvailableFlags = useMemo(() => {
    const q = flagPoolQuery.trim().toLowerCase();
    return flagAudit.availableFlags.filter((f) => {
      if (hideDailyFlags && f.daily) return false;
      if (!q) return true;
      return f.name.toLowerCase().includes(q) || String(f.id).includes(q);
    });
  }, [flagAudit.availableFlags, flagPoolQuery, hideDailyFlags]);

  const visibleAvailableFlags = showAllAvailableFlags
    ? filteredAvailableFlags
    : filteredAvailableFlags.slice(0, 60);

  const handleUseFlagInStory = (flagName: string) => {
    setStoryFlagOverride(flagName);
    if (storyKind !== 'static_legendary' && storyKind !== 'one_time_gift') {
      handleSelectStoryKind('one_time_gift');
    }
    setTab('story');
    onNotify(`🧩 已将安全 Flag「${flagName}」填入剧情积木！`);
  };

  // ==================== UNSAVED GUARDS & NAVIGATION ====================
  const getUnsavedSummary = (scope: 'all' | 'warps' | 'marts'): string[] => {
    const items: string[] = [];
    if ((scope === 'all' || scope === 'warps') && warpsDirty) {
      items.push('当前地图传送门修改');
    }
    if ((scope === 'all' || scope === 'warps') && connsDirty) {
      items.push('当前地图无缝连接修改');
    }
    if ((scope === 'all' || scope === 'marts') && martDirty) {
      items.push(`商店「${selectedMart?.titleCn || activeMartKey}」货架修改`);
    }
    return items;
  };

  const confirmDiscard = (scope: 'all' | 'warps' | 'marts', actionDesc: string): boolean => {
    const unsavedList = getUnsavedSummary(scope);
    if (unsavedList.length === 0) return true;
    return window.confirm(
      `你还有未保存的改动：\n• ${unsavedList.join('\n• ')}\n\n确定放弃这些未保存改动并${actionDesc}吗？`
    );
  };

  const guardedClose = () => {
    if (!confirmDiscard('all', '关闭世界创作工具箱')) return;
    onClose();
  };

  const guardedCloseRef = useRef(guardedClose);
  useEffect(() => {
    guardedCloseRef.current = guardedClose;
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        guardedCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleTabSwitch = (nextTab: WorldToolsTab) => {
    if (nextTab === tab) return;
    if (tab === 'warps' && (warpsDirty || connsDirty)) {
      if (!confirmDiscard('warps', '切换标签页')) return;
      setWarpEdits(null);
      setConnEdits(null);
    } else if (tab === 'marts' && martDirty) {
      if (!confirmDiscard('marts', '切换标签页')) return;
      setMartDraft(null);
    }
    setTab(nextTab);
  };

  const handleSelectMart = (mart: PokemartEntry) => {
    const nextKey = martKeyOf(mart);
    if (nextKey === activeMartKey) return;
    if (martDirty) {
      if (!confirmDiscard('marts', `切换到「${mart.titleCn}」`)) return;
      setMartDraft(null);
    }
    setRawSelectedMartKey(nextKey);
  };

  const guardedJumpToMap = (group: number, num: number) => {
    if (!confirmDiscard('all', '跳转到目标地图')) return;
    onJumpToMap(group, num);
    onClose();
  };

  const guardedOpenSourceIde = (filePath: string, searchQuery?: string) => {
    if (!confirmDiscard('all', '打开源码工坊')) return;
    onOpenSourceIde(filePath, searchQuery);
  };

  const copyText = (text: string, successMsg: string) => {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard
        .writeText(text)
        .then(() => onNotify(successMsg))
        .catch(() => fallbackCopyText(text, successMsg, onNotify));
    } else {
      fallbackCopyText(text, successMsg, onNotify);
    }
  };

  const editedMartsCount = Object.keys(editedMarts).length;
  const hasAnyUnsaved = warpsDirty || connsDirty || martDirty;

  // ==================== RENDER ====================
  return (
    <div className="modal-overlay" onClick={guardedClose}>
      <div
        className="modal-window"
        style={{ width: 'min(1120px, 100%)', maxHeight: '94vh', minWidth: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div
          className="panel-head"
          style={{ minHeight: 46, padding: '8px 12px', flexShrink: 0, flexWrap: 'wrap' }}
        >
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              color: 'var(--text-primary)',
              fontSize: 14,
              fontWeight: 600,
              minWidth: 0,
              flex: 1,
              flexWrap: 'wrap',
            }}
          >
            <Compass size={17} color="var(--accent-jade-bright)" style={{ flexShrink: 0 }} />
            <span>世界创作工坊</span>
            <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
              当前图：{activeMap.label}
            </span>
            {hasAnyUnsaved && (
              <span
                className="badge"
                style={{
                  background: 'var(--accent-amber-soft)',
                  borderColor: 'hsla(38, 92%, 56%, 0.45)',
                  color: 'var(--accent-amber)',
                }}
              >
                ● 有未保存改动
              </span>
            )}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            onClick={guardedClose}
            aria-label="关闭"
          >
            <X size={15} />
          </button>
        </div>

        {/* 4-Tab Bar */}
        <div
          style={{
            padding: '8px 12px',
            borderBottom: '1px solid var(--border-default)',
            background: 'var(--bg-rail)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 6,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'story' ? 'active' : ''}`}
              style={WRAP_BTN_STYLE}
              onClick={() => handleTabSwitch('story')}
            >
              <Wand2 size={13} /> 1. 剧情脚本积木
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'warps' ? 'active' : ''}`}
              style={WRAP_BTN_STYLE}
              onClick={() => handleTabSwitch('warps')}
            >
              <DoorOpen size={13} /> 2. 传送门 &amp; 连接
              <span className="badge" style={{ marginLeft: 2 }}>
                {currentWarps.length}/{currentConns.length}
              </span>
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'marts' ? 'active' : ''}`}
              style={WRAP_BTN_STYLE}
              onClick={() => handleTabSwitch('marts')}
            >
              <Store size={13} /> 3. 商店货架 ({martsCatalog.marts.length})
              {editedMartsCount > 0 && (
                <span
                  className="badge"
                  style={{
                    marginLeft: 2,
                    color: 'var(--accent-amber)',
                    borderColor: 'hsla(38, 92%, 56%, 0.4)',
                  }}
                >
                  已改 {editedMartsCount}
                </span>
              )}
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'flags' ? 'active' : ''}`}
              style={WRAP_BTN_STYLE}
              onClick={() => handleTabSwitch('flags')}
            >
              {flagAudit.conflictCount > 0 ? (
                <ShieldAlert size={13} color="var(--accent-danger)" />
              ) : (
                <ShieldCheck size={13} color="var(--accent-jade-bright)" />
              )}
              4. Flag 防撞管家
              {flagAudit.conflictCount > 0 ? (
                <span
                  className="badge"
                  style={{
                    marginLeft: 2,
                    background: 'var(--accent-danger-soft)',
                    borderColor: 'hsla(4, 78%, 58%, 0.45)',
                    color: 'var(--accent-danger)',
                  }}
                >
                  ⚠ {flagAudit.conflictCount}冲突
                </span>
              ) : (
                <span
                  className="badge"
                  style={{ marginLeft: 2, color: 'var(--accent-jade-bright)' }}
                >
                  {flagAudit.availableFlags.length}空
                </span>
              )}
            </button>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            style={WRAP_BTN_STYLE}
            onClick={() => guardedOpenSourceIde(`data/maps/${activeMap.name}/scripts.inc`)}
          >
            <Code2 size={13} /> 本图源码 scripts.inc
          </button>
        </div>

        {/* Scrollable Modal Body */}
        <div className="panel-body" style={{ padding: 12, overflowX: 'hidden' }}>
          {/* ==================== TAB 1: STORY SCRIPT BLOCKS ==================== */}
          {tab === 'story' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
              {/* 6 Scenario Cards */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 155px), 1fr))',
                  gap: 8,
                }}
              >
                {STORY_SCENARIO_CARDS.map((card) => {
                  const isActive = storyKind === card.kind;
                  return (
                    <button
                      key={card.kind}
                      type="button"
                      onClick={() => handleSelectStoryKind(card.kind)}
                      style={{
                        textAlign: 'left',
                        padding: '10px 10px',
                        borderRadius: 'var(--radius-sm)',
                        border: isActive
                          ? '1.5px solid var(--accent-jade-bright)'
                          : '1px solid var(--border-default)',
                        background: isActive ? 'var(--bg-active)' : 'var(--bg-elevated)',
                        color: 'var(--text-primary)',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        minWidth: 0,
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
                        <span style={{ fontWeight: 700, fontSize: 12.5 }}>
                          {card.emoji} {card.title}
                        </span>
                        {card.usesFlag && (
                          <span
                            className="badge"
                            style={{
                              fontSize: 9.5,
                              color: 'var(--accent-amber)',
                              flexShrink: 0,
                            }}
                          >
                            自动Flag
                          </span>
                        )}
                      </div>
                      <span
                        style={{
                          fontSize: 11,
                          color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                          lineHeight: 1.35,
                        }}
                      >
                        {card.subtitle}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Config Form + Live Code Preview Split */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))',
                  gap: 12,
                  alignItems: 'start',
                }}
              >
                {/* Left: Parameter Form */}
                <div className="card-box" style={{ minWidth: 0 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ fontWeight: 700, fontSize: 13 }}>
                      {currentScenarioMeta.emoji} 参数配置 · {currentScenarioMeta.title}
                    </span>
                    <span className="badge">支持 4,006 简体中文自动换行</span>
                  </div>

                  {/* Script Label */}
                  <div>
                    <label className="field-lbl">脚本入口函数名（Label，英文/数字/下划线）</label>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <input
                        type="text"
                        className="input mono"
                        style={{ flex: 1, minWidth: 160 }}
                        value={effectiveStoryLabel}
                        onChange={(e) => setStoryLabelOverride(e.target.value)}
                        placeholder={defaultStoryLabel}
                      />
                      {storyLabelOverride !== null && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setStoryLabelOverride(null)}
                        >
                          <RotateCcw size={12} /> 恢复自动名
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Camera Pan & NPC Approach shared direction + steps */}
                  {(storyKind === 'camera_pan' || storyKind === 'npc_approach') && (
                    <div className="field-grid-2">
                      <div>
                        <label className="field-lbl">移动方向</label>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
                          {DIRECTION_OPTIONS.map((d) => (
                            <button
                              key={d.value}
                              type="button"
                              className={`btn btn-sm ${storyDirection === d.value ? 'active' : ''}`}
                              style={{ padding: '0 4px' }}
                              onClick={() => setStoryDirection(d.value)}
                            >
                              {d.value === 'up' && <ArrowUp size={12} />}
                              {d.value === 'down' && <ArrowDown size={12} />}
                              {d.value === 'left' && <ArrowLeft size={12} />}
                              {d.value === 'right' && <ArrowRight size={12} />}
                              {d.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="field-lbl">移动步数（1 ~ 16 格）</label>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <input
                            type="range"
                            min={1}
                            max={16}
                            value={storySteps}
                            onChange={(e) => setStorySteps(parseInt(e.target.value, 10) || 1)}
                            style={{ flex: 1, minWidth: 0 }}
                          />
                          <input
                            type="number"
                            className="input mono"
                            style={{ width: 58 }}
                            min={1}
                            max={16}
                            value={storySteps}
                            onChange={(e) =>
                              setStorySteps(
                                Math.max(1, Math.min(16, parseInt(e.target.value, 10) || 1))
                              )
                            }
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* NPC Approach target NPC picker */}
                  {storyKind === 'npc_approach' && (
                    <div>
                      <label className="field-lbl">
                        走过来的目标 NPC（当前图共 {activeMap.objectEvents.length} 个 NPC）
                      </label>
                      <select
                        className="select"
                        style={{ minWidth: 0, maxWidth: '100%' }}
                        value={storyNpcSymbol}
                        onChange={(e) => setStoryNpcSymbol(e.target.value)}
                      >
                        <option value="VAR_LAST_TALKED">
                          ★ 当前对话 NPC（默认 · VAR_LAST_TALKED）
                        </option>
                        {activeMap.objectEvents.map((ev, idx) => {
                          const hasNamedLocalId =
                            Boolean(ev.localIdSymbol) && /^[A-Za-z_]/.test(ev.localIdSymbol || '');
                          const numericId = String(ev.localId || idx + 1);
                          const val = hasNamedLocalId ? ev.localIdSymbol! : numericId;
                          return (
                            <option key={`${idx}-${ev.localId}`} value={val}>
                              NPC #{idx + 1} ({ev.x},{ev.y}) ·{' '}
                              {hasNamedLocalId
                                ? ev.localIdSymbol
                                : `编号 #${numericId} (LocalId)`}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}

                  {/* Camera Pan texts */}
                  {storyKind === 'camera_pan' && (
                    <>
                      <div>
                        <label className="field-lbl">开场中文台词（镜头移出前）</label>
                        <textarea
                          className="input"
                          rows={2}
                          value={storyIntroText}
                          onChange={(e) => setStoryIntroText(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="field-lbl">镜头移回后中文台词</label>
                        <textarea
                          className="input"
                          rows={2}
                          value={storyAfterText}
                          onChange={(e) => setStoryAfterText(e.target.value)}
                        />
                      </div>
                    </>
                  )}

                  {/* NPC Approach text */}
                  {storyKind === 'npc_approach' && (
                    <div>
                      <label className="field-lbl">NPC 走近后的对话台词</label>
                      <textarea
                        className="input"
                        rows={3}
                        value={storyIntroText}
                        onChange={(e) => setStoryIntroText(e.target.value)}
                      />
                    </div>
                  )}

                  {/* Yes/No Choice controls */}
                  {storyKind === 'yes_no_choice' && (
                    <>
                      <div>
                        <label className="field-lbl">提问台词（会弹出 是 / 否 选择框）</label>
                        <textarea
                          className="input"
                          rows={2}
                          value={storyIntroText}
                          onChange={(e) => setStoryIntroText(e.target.value)}
                        />
                      </div>
                      <div className="field-grid-2">
                        <div>
                          <label className="field-lbl">选「是」后的台词</label>
                          <textarea
                            className="input"
                            rows={2}
                            value={storyYesText}
                            onChange={(e) => setStoryYesText(e.target.value)}
                          />
                        </div>
                        <div>
                          <label className="field-lbl">选「否」后的台词</label>
                          <textarea
                            className="input"
                            rows={2}
                            value={storyNoText}
                            onChange={(e) => setStoryNoText(e.target.value)}
                          />
                        </div>
                      </div>
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '7px 10px',
                          borderRadius: 'var(--radius-xs)',
                          background: 'var(--bg-input)',
                          border: '1px solid var(--border-default)',
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={storyHealOnYes}
                          onChange={(e) => setStoryHealOnYes(e.target.checked)}
                        />
                        <span style={{ fontSize: 12.5 }}>
                          💖 选「是」时为全队恢复满血满 PP（HealPlayerParty）
                        </span>
                      </label>
                      <div>
                        <label className="field-lbl">
                          选「是」时可选附赠道具（16 原创神器置顶）
                        </label>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                          <div style={{ position: 'relative', flex: 1, minWidth: 150 }}>
                            <Search
                              size={13}
                              style={{
                                position: 'absolute',
                                left: 8,
                                top: 9,
                                color: 'var(--text-muted)',
                              }}
                            />
                            <input
                              type="text"
                              className="input"
                              style={{ paddingLeft: 26 }}
                              placeholder="搜索道具中文/英文/宏名..."
                              value={storyYesNoItemQuery}
                              onChange={(e) => setStoryYesNoItemQuery(e.target.value)}
                            />
                          </div>
                          {storyYesNoItem !== 'ITEM_NONE' && (
                            <input
                              type="number"
                              className="input mono"
                              style={{ width: 72 }}
                              min={1}
                              max={99}
                              value={storyYesNoItemQty}
                              onChange={(e) =>
                                setStoryYesNoItemQty(
                                  Math.max(1, Math.min(99, parseInt(e.target.value, 10) || 1))
                                )
                              }
                              title="赠送数量"
                            />
                          )}
                        </div>
                        <select
                          className="select"
                          style={{ minWidth: 0, maxWidth: '100%' }}
                          value={storyYesNoItem}
                          onChange={(e) => setStoryYesNoItem(e.target.value)}
                        >
                          <option value="ITEM_NONE">— 不附赠道具（ITEM_NONE）—</option>
                          {filteredYesNoItems.map((it) => (
                            <option key={it.name} value={it.name}>
                              {it.name.startsWith('ITEM_STUDIO_CUSTOM_') ? '⭐ ' : ''}
                              {it.cn} ({it.name})
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}

                  {/* Static Legendary controls */}
                  {storyKind === 'static_legendary' && (
                    <>
                      <div>
                        <label className="field-lbl">
                          选择 1~9 世代宝可梦（共 {speciesList.length} 种）
                        </label>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 6 }}>
                          {POPULAR_LEGENDARIES.filter((p) =>
                            speciesList.some((s) => s.macro === p.macro)
                          ).map((p) => (
                            <button
                              key={p.macro}
                              type="button"
                              className={`btn btn-sm ${effectiveStorySpecies === p.macro ? 'active' : ''}`}
                              style={{ height: 24, fontSize: 11, padding: '0 7px' }}
                              onClick={() => {
                                setStorySpeciesQuery('');
                                setStorySpecies(p.macro);
                              }}
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                          <div style={{ position: 'relative', flex: 1, minWidth: 150 }}>
                            <Search
                              size={13}
                              style={{
                                position: 'absolute',
                                left: 8,
                                top: 9,
                                color: 'var(--text-muted)',
                              }}
                            />
                            <input
                              type="text"
                              className="input"
                              style={{ paddingLeft: 26 }}
                              placeholder="搜宝可梦中文/英文/图鉴号..."
                              value={storySpeciesQuery}
                              onChange={(e) => setStorySpeciesQuery(e.target.value)}
                            />
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                              Lv.
                            </span>
                            <input
                              type="number"
                              className="input mono"
                              style={{ width: 66 }}
                              min={1}
                              max={100}
                              value={storyLevel}
                              onChange={(e) =>
                                setStoryLevel(
                                  Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 1))
                                )
                              }
                            />
                          </div>
                        </div>
                        <select
                          className="select"
                          style={{ minWidth: 0, maxWidth: '100%' }}
                          value={effectiveStorySpecies}
                          onChange={(e) => setStorySpecies(e.target.value)}
                        >
                          {filteredStorySpecies.map((s) => (
                            <option key={s.macro} value={s.macro}>
                              #{s.id} {s.cn} · {s.en} ({s.macro})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="field-lbl">神兽登场吼叫台词</label>
                        <textarea
                          className="input"
                          rows={2}
                          value={storyIntroText}
                          onChange={(e) => setStoryIntroText(e.target.value)}
                        />
                      </div>
                    </>
                  )}

                  {/* Badge Guard controls */}
                  {storyKind === 'badge_guard' && (
                    <>
                      <div>
                        <label className="field-lbl">检查哪一枚丰缘道馆徽章</label>
                        <select
                          className="select"
                          style={{ minWidth: 0, maxWidth: '100%' }}
                          value={storyBadgeFlag}
                          onChange={(e) => setStoryBadgeFlag(e.target.value)}
                        >
                          {flagsCatalog.badges.map((b) => (
                            <option key={b.name} value={b.name}>
                              🏅 {b.cn} ({b.name})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="field-lbl">未获得徽章时的拦路台词</label>
                        <textarea
                          className="input"
                          rows={2}
                          value={storyBlockedText}
                          onChange={(e) => setStoryBlockedText(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="field-lbl">已获得徽章后的放行台词</label>
                        <textarea
                          className="input"
                          rows={2}
                          value={storyAfterText}
                          onChange={(e) => setStoryAfterText(e.target.value)}
                        />
                      </div>
                    </>
                  )}

                  {/* One-Time Gift controls */}
                  {storyKind === 'one_time_gift' && (
                    <>
                      <div>
                        <label className="field-lbl">赠送道具（16 原创神器置顶）与数量</label>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                          <div style={{ position: 'relative', flex: 1, minWidth: 150 }}>
                            <Search
                              size={13}
                              style={{
                                position: 'absolute',
                                left: 8,
                                top: 9,
                                color: 'var(--text-muted)',
                              }}
                            />
                            <input
                              type="text"
                              className="input"
                              style={{ paddingLeft: 26 }}
                              placeholder="搜索道具中文/英文/宏名..."
                              value={storyGiftItemQuery}
                              onChange={(e) => setStoryGiftItemQuery(e.target.value)}
                            />
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                              ×
                            </span>
                            <input
                              type="number"
                              className="input mono"
                              style={{ width: 66 }}
                              min={1}
                              max={99}
                              value={storyGiftQty}
                              onChange={(e) =>
                                setStoryGiftQty(
                                  Math.max(1, Math.min(99, parseInt(e.target.value, 10) || 1))
                                )
                              }
                            />
                          </div>
                        </div>
                        <select
                          className="select"
                          style={{ minWidth: 0, maxWidth: '100%' }}
                          value={effectiveGiftItem}
                          onChange={(e) => setStoryGiftItem(e.target.value)}
                        >
                          {filteredGiftItems.map((it) => (
                            <option key={it.name} value={it.name}>
                              {it.name.startsWith('ITEM_STUDIO_CUSTOM_') ? '⭐ ' : ''}
                              {it.cn} ({it.name})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="field-grid-2">
                        <div>
                          <label className="field-lbl">首次领取台词</label>
                          <textarea
                            className="input"
                            rows={2}
                            value={storyIntroText}
                            onChange={(e) => setStoryIntroText(e.target.value)}
                          />
                        </div>
                        <div>
                          <label className="field-lbl">领完后再次对话台词</label>
                          <textarea
                            className="input"
                            rows={2}
                            value={storyAlreadyDoneText}
                            onChange={(e) => setStoryAlreadyDoneText(e.target.value)}
                          />
                        </div>
                      </div>
                      {selectedNpc && (
                        <label
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            fontSize: 12,
                            color: 'var(--text-secondary)',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={storyHideGiftNpc}
                            onChange={(e) => setStoryHideGiftNpc(e.target.checked)}
                          />
                          绑定到 NPC 时同时把隐藏 Flag 也设为同一 Flag（适合做领取后消失的宝箱）
                        </label>
                      )}
                    </>
                  )}

                  {/* Auto Clean Flag Picker (for static_legendary & one_time_gift) */}
                  {currentScenarioMeta.usesFlag && (
                    <div
                      style={{
                        padding: 10,
                        borderRadius: 'var(--radius-xs)',
                        background: 'var(--bg-input)',
                        border: usedFlagSet.has(effectiveStoryFlag)
                          ? '1px solid var(--accent-danger)'
                          : '1px solid hsla(156, 68%, 48%, 0.35)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                          flexWrap: 'wrap',
                        }}
                      >
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 600,
                            color: usedFlagSet.has(effectiveStoryFlag)
                              ? 'var(--accent-danger)'
                              : 'var(--accent-jade-bright)',
                          }}
                        >
                          <Flag size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
                          {usedFlagSet.has(effectiveStoryFlag)
                            ? '⚠️ 该 Flag 已被占用，建议换一个空闲 Flag！'
                            : '🟢 已从 Flag 管家自动分配干净空闲 Flag'}
                        </span>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={cycleNextFreeStoryFlag}
                          >
                            <Shuffle size={12} /> 换一个空闲 Flag
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => handleTabSwitch('flags')}
                          >
                            去管家选
                          </button>
                        </div>
                      </div>
                      <input
                        type="text"
                        className="input mono"
                        value={effectiveStoryFlag}
                        onChange={(e) => setStoryFlagOverride(e.target.value.toUpperCase())}
                      />
                    </div>
                  )}
                </div>

                {/* Right: Real-time Generated Code Preview & Action Buttons */}
                <div className="card-box" style={{ minWidth: 0 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ fontWeight: 700, fontSize: 13 }}>
                      📜 实时生成的 RHH 标准汇编源码
                    </span>
                    <span className="badge mono">
                      {generatedStoryCode.split('\n').length} 行
                    </span>
                  </div>

                  {/* Rare / unsupported GBA char warning */}
                  {unsupportedStoryChars.length > 0 && (
                    <div
                      style={{
                        padding: '8px 10px',
                        borderRadius: 'var(--radius-xs)',
                        background: 'var(--accent-amber-soft)',
                        border: '1px solid hsla(38, 92%, 56%, 0.45)',
                        color: 'var(--accent-amber)',
                        fontSize: 12,
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 6,
                      }}
                    >
                      <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                      <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                        <strong>生僻字/特殊符号提醒：</strong>
                        当前 4,006 中文字库暂未收录「{unsupportedStoryChars.join(' ')}
                        」，生成汇编时已自动过滤，建议替换为常用汉字或中文标点！
                      </div>
                    </div>
                  )}

                  <pre
                    className="mono"
                    style={{
                      margin: 0,
                      padding: 10,
                      borderRadius: 'var(--radius-xs)',
                      background: 'var(--bg-app)',
                      border: '1px solid var(--border-subtle)',
                      color: 'hsl(156, 65%, 82%)',
                      fontSize: 11.5,
                      lineHeight: 1.5,
                      maxHeight: 330,
                      overflow: 'auto',
                      maxWidth: '100%',
                      whiteSpace: 'pre',
                    }}
                  >
                    {generatedStoryCode}
                  </pre>

                  {/* 3 Action Buttons */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {selectedNpc && selectedNpcIndex != null && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={WRAP_BTN_STYLE}
                        onClick={() => handleAppendStory(true)}
                      >
                        <Link2 size={14} style={{ flexShrink: 0 }} />
                        <span>
                          🔗 写入脚本并直接绑定到当前选中 NPC #{selectedNpcIndex + 1}
                          {storyKind === 'static_legendary' ||
                          (storyKind === 'one_time_gift' && storyHideGiftNpc)
                            ? '（自动设好脚本名与隐藏 Flag）'
                            : '（自动设好脚本名）'}
                        </span>
                      </button>
                    )}

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className={`btn ${selectedNpc ? '' : 'btn-primary'}`}
                        style={{ ...WRAP_BTN_STYLE, flex: 1, minWidth: 'min(100%, 180px)' }}
                        onClick={() => handleAppendStory(false)}
                      >
                        <Sparkles size={14} style={{ flexShrink: 0 }} />
                        <span>✨ 写入当前地图脚本（{activeMap.label}）</span>
                      </button>
                      <button
                        type="button"
                        className="btn"
                        style={WRAP_BTN_STYLE}
                        onClick={() =>
                          copyText(generatedStoryCode, '📋 已复制完整 RHH 剧情脚本代码到剪贴板！')
                        }
                      >
                        <Copy size={13} /> 📋 复制代码
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ==================== TAB 2: WARPS & MAP CONNECTIONS ==================== */}
          {tab === 'warps' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
              {/* Upper Section: Warps List + Target Map Pixel Minimap */}
              <div className="card-box" style={{ minWidth: 0 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <DoorOpen size={15} color="var(--accent-sky)" />
                    <span style={{ fontWeight: 700, fontSize: 13 }}>
                      当前地图传送门配对（{activeMap.label} · 共 {currentWarps.length} 个）
                    </span>
                    {warpsDirty && (
                      <span
                        className="badge"
                        style={{
                          background: 'var(--accent-amber-soft)',
                          color: 'var(--accent-amber)',
                        }}
                      >
                        有未保存修改
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-sm" onClick={handleAddWarp}>
                      <Plus size={13} /> ➕ 新增传送门
                    </button>
                    {warpsDirty && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setWarpEdits(null)}
                      >
                        <RotateCcw size={12} /> 撤回未保存
                      </button>
                    )}
                    <button
                      type="button"
                      className={`btn btn-sm ${warpsDirty ? 'btn-primary' : ''}`}
                      disabled={!warpsDirty}
                      onClick={handleSaveWarps}
                    >
                      <Save size={12} /> ✅ 保存传送门改动
                    </button>
                  </div>
                </div>

                {currentWarps.length === 0 ? (
                  <div
                    style={{
                      padding: 18,
                      textAlign: 'center',
                      background: 'var(--bg-input)',
                      borderRadius: 'var(--radius-xs)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    当前地图暂时还没有传送门，点击上方「➕ 新增传送门」立即添加一个！
                  </div>
                ) : (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 290px), 1fr))',
                      gap: 12,
                      alignItems: 'start',
                    }}
                  >
                    {/* Left: Current Map Warps List */}
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        maxHeight: 390,
                        overflowY: 'auto',
                        padding: 6,
                        borderRadius: 'var(--radius-xs)',
                        background: 'var(--bg-app)',
                        border: '1px solid var(--border-subtle)',
                        minWidth: 0,
                      }}
                    >
                      {currentWarps.map((wp, idx) => {
                        const destMeta = mapByKey.get(`${wp.destMapGroup}:${wp.destMapNum}`);
                        const isSel = idx === selectedWarpIdx;
                        return (
                          <div
                            key={idx}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '6px 8px',
                              borderRadius: 'var(--radius-xs)',
                              background: isSel ? 'var(--bg-active)' : 'var(--bg-elevated)',
                              border: isSel
                                ? '1px solid var(--accent-jade-bright)'
                                : '1px solid var(--border-subtle)',
                              cursor: 'pointer',
                              minWidth: 0,
                            }}
                            onClick={() => {
                              setRawSelectedWarpIdx(idx);
                              setPickedDestCoord(null);
                            }}
                          >
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div
                                style={{
                                  fontSize: 12,
                                  fontWeight: 600,
                                  color: isSel
                                    ? 'var(--accent-jade-bright)'
                                    : 'var(--text-primary)',
                                  overflowWrap: 'anywhere',
                                }}
                              >
                                <span className="mono">
                                  #{idx} ({wp.x},{wp.y})
                                </span>{' '}
                                → {destMeta ? destMeta.label : `(${wp.destMapGroup},${wp.destMapNum})`}
                              </div>
                              <div
                                className="mono"
                                style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}
                              >
                                目标 Warp #{wp.destWarpId} · 高度 {wp.elevation}
                              </div>
                            </div>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger btn-icon"
                              title="删除该传送门"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteWarp(idx);
                              }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {/* Right: Selected Warp Inspector + Live Target Map Minimap */}
                    {selectedWarp && (
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 10,
                          minWidth: 0,
                        }}
                      >
                        {/* Coordinates & Target Map Picker */}
                        <div
                          style={{
                            padding: 10,
                            borderRadius: 'var(--radius-xs)',
                            background: 'var(--bg-input)',
                            border: '1px solid var(--border-default)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8,
                            minWidth: 0,
                          }}
                        >
                          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-sky)' }}>
                            正在编辑：本图传送门 #{selectedWarpIdx}
                          </div>

                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 72px), 1fr))',
                              gap: 6,
                            }}
                          >
                            <div>
                              <label className="field-lbl">本图 X</label>
                              <input
                                type="number"
                                className="input mono"
                                min={0}
                                max={Math.max(0, activeMap.width - 1)}
                                value={selectedWarp.x}
                                onChange={(e) =>
                                  updateWarpAt(selectedWarpIdx, {
                                    x: Math.max(
                                      0,
                                      Math.min(
                                        activeMap.width - 1,
                                        parseInt(e.target.value, 10) || 0
                                      )
                                    ),
                                  })
                                }
                              />
                            </div>
                            <div>
                              <label className="field-lbl">本图 Y</label>
                              <input
                                type="number"
                                className="input mono"
                                min={0}
                                max={Math.max(0, activeMap.height - 1)}
                                value={selectedWarp.y}
                                onChange={(e) =>
                                  updateWarpAt(selectedWarpIdx, {
                                    y: Math.max(
                                      0,
                                      Math.min(
                                        activeMap.height - 1,
                                        parseInt(e.target.value, 10) || 0
                                      )
                                    ),
                                  })
                                }
                              />
                            </div>
                            <div>
                              <label className="field-lbl">高度 Elev</label>
                              <input
                                type="number"
                                className="input mono"
                                min={0}
                                max={15}
                                value={selectedWarp.elevation}
                                onChange={(e) =>
                                  updateWarpAt(selectedWarpIdx, {
                                    elevation: Math.max(
                                      0,
                                      Math.min(15, parseInt(e.target.value, 10) || 0)
                                    ),
                                  })
                                }
                              />
                            </div>
                            <div>
                              <label className="field-lbl">目标 Warp#</label>
                              <input
                                type="number"
                                className="input mono"
                                min={0}
                                max={127}
                                value={selectedWarp.destWarpId}
                                onChange={(e) => {
                                  setPickedDestCoord(null);
                                  updateWarpAt(selectedWarpIdx, {
                                    destWarpId: Math.max(
                                      0,
                                      Math.min(127, parseInt(e.target.value, 10) || 0)
                                    ),
                                  });
                                }}
                              />
                            </div>
                          </div>

                          {/* Target Map Search + Select (All 518 Maps) */}
                          <div>
                            <label className="field-lbl">
                              目标地图（全丰缘 {allMaps.length} 张地图，可搜中英文名）
                            </label>
                            <div style={{ position: 'relative', marginBottom: 6 }}>
                              <Search
                                size={13}
                                style={{
                                  position: 'absolute',
                                  left: 8,
                                  top: 9,
                                  color: 'var(--text-muted)',
                                }}
                              />
                              <input
                                type="text"
                                className="input"
                                style={{ paddingLeft: 26 }}
                                placeholder="搜索目标地图（如 未白镇 / Littleroot / Mart / 101）..."
                                value={warpDestMapQuery}
                                onChange={(e) => setWarpDestMapQuery(e.target.value)}
                              />
                            </div>
                            <select
                              className="select"
                              style={{ minWidth: 0, maxWidth: '100%' }}
                              value={`${selectedWarp.destMapGroup}:${selectedWarp.destMapNum}`}
                              onChange={(e) => {
                                const [gStr, nStr] = e.target.value.split(':');
                                const g = parseInt(gStr, 10);
                                const n = parseInt(nStr, 10);
                                if (Number.isInteger(g) && Number.isInteger(n)) {
                                  setPickedDestCoord(null);
                                  updateWarpAt(selectedWarpIdx, {
                                    destMapGroup: g,
                                    destMapNum: n,
                                    destWarpId: 0,
                                  });
                                }
                              }}
                            >
                              {filteredWarpDestMaps.map((m) => (
                                <option key={m.key} value={m.key}>
                                  [{m.group}:{m.num}] {m.label} ({m.groupLabel})
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {/* Live Target Map Pixel Minimap Canvas */}
                        <div
                          style={{
                            padding: 10,
                            borderRadius: 'var(--radius-xs)',
                            background: 'var(--bg-app)',
                            border: '1px solid var(--border-default)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8,
                            minWidth: 0,
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 6,
                              flexWrap: 'wrap',
                            }}
                          >
                            <span style={{ fontSize: 12, fontWeight: 600 }}>
                              <MapPin
                                size={13}
                                color="#f87171"
                                style={{ verticalAlign: -2, marginRight: 4 }}
                              />
                              目标地图预览
                              {destPreview.map ? ` · ${destPreview.map.label}` : ''}
                              （点蓝块直填 Warp#）
                            </span>
                            {destPreview.map && (
                              <span className="badge mono">
                                {destPreview.map.width}×{destPreview.map.height} ·{' '}
                                {destWarpsList.length} 个传送门
                              </span>
                            )}
                          </div>

                          {destPreview.error ? (
                            <div
                              style={{
                                padding: 12,
                                borderRadius: 'var(--radius-xs)',
                                background: 'var(--accent-danger-soft)',
                                color: 'var(--accent-danger)',
                                fontSize: 12,
                              }}
                            >
                              ⚠️ 无法渲染目标地图缩略图：{destPreview.error}
                            </div>
                          ) : destPreview.map ? (
                            <>
                              <div
                                style={{
                                  width: '100%',
                                  maxHeight: 280,
                                  overflow: 'auto',
                                  display: 'flex',
                                  justifyContent: 'center',
                                  alignItems: 'flex-start',
                                  background: '#050807',
                                  borderRadius: 6,
                                  padding: 6,
                                  border: '1px solid var(--border-subtle)',
                                }}
                              >
                                <canvas
                                  ref={destCanvasRef}
                                  className="pixelated"
                                  onClick={handleDestCanvasClick}
                                  style={{
                                    maxWidth: '100%',
                                    height: 'auto',
                                    cursor: 'crosshair',
                                    display: 'block',
                                  }}
                                />
                              </div>

                              {/* Clickable Warp Chips below minimap (great for 360px touch screens!) */}
                              {destWarpsList.length > 0 ? (
                                <div
                                  style={{
                                    display: 'flex',
                                    gap: 4,
                                    flexWrap: 'wrap',
                                    alignItems: 'center',
                                  }}
                                >
                                  <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                                    目标传送点：
                                  </span>
                                  {destWarpsList.map((wp, idx) => (
                                    <button
                                      key={idx}
                                      type="button"
                                      className={`btn btn-sm mono ${
                                        selectedWarp.destWarpId === idx ? 'active' : ''
                                      }`}
                                      style={{ height: 24, fontSize: 11, padding: '0 6px' }}
                                      onClick={() => {
                                        setPickedDestCoord(null);
                                        updateWarpAt(selectedWarpIdx, { destWarpId: idx });
                                      }}
                                    >
                                      #{idx} ({wp.x},{wp.y})
                                    </button>
                                  ))}
                                </div>
                              ) : (
                                <div style={{ fontSize: 11.5, color: 'var(--accent-amber)' }}>
                                  💡 目标地图暂无传送门，直接点击上方缩略图任意位置即可指定返程门坐标！
                                </div>
                              )}

                              {!matchedDestWarp && destWarpsList.length > 0 && (
                                <div style={{ fontSize: 11.5, color: 'var(--accent-amber)' }}>
                                  ⚠️ 目标地图不存在 Warp #{selectedWarp.destWarpId}（最大为 #
                                  {destWarpsList.length - 1}），请点蓝块选择或一键生成返程门！
                                </div>
                              )}
                            </>
                          ) : null}

                          {/* Return Warp Placement Coords + Action Buttons */}
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              flexWrap: 'wrap',
                              paddingTop: 4,
                              borderTop: '1px solid var(--border-subtle)',
                            }}
                          >
                            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                              返程门目标坐标：
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                              <span className="mono" style={{ fontSize: 11 }}>
                                X
                              </span>
                              <input
                                type="number"
                                className="input mono"
                                style={{ width: 58, height: 27 }}
                                min={0}
                                max={Math.max(0, (destPreview.map?.width ?? 99) - 1)}
                                value={effectiveReturnDestX}
                                onChange={(e) =>
                                  setPickedDestCoord({
                                    warpKey: currentWarpKey,
                                    x: Math.max(0, parseInt(e.target.value, 10) || 0),
                                    y: effectiveReturnDestY,
                                  })
                                }
                              />
                              <span className="mono" style={{ fontSize: 11 }}>
                                Y
                              </span>
                              <input
                                type="number"
                                className="input mono"
                                style={{ width: 58, height: 27 }}
                                min={0}
                                max={Math.max(0, (destPreview.map?.height ?? 99) - 1)}
                                value={effectiveReturnDestY}
                                onChange={(e) =>
                                  setPickedDestCoord({
                                    warpKey: currentWarpKey,
                                    x: effectiveReturnDestX,
                                    y: Math.max(0, parseInt(e.target.value, 10) || 0),
                                  })
                                }
                              />
                            </div>
                          </div>

                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{ ...WRAP_BTN_STYLE, flex: 1, minWidth: 'min(100%, 190px)' }}
                              onClick={handleCreatePairedReturn}
                            >
                              <RefreshCw size={13} style={{ flexShrink: 0 }} />
                              <span>🔄 一键在目标地图生成/对齐返程出门传送（双向配对）</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-amber"
                              style={WRAP_BTN_STYLE}
                              onClick={() =>
                                guardedJumpToMap(
                                  selectedWarp.destMapGroup,
                                  selectedWarp.destMapNum
                                )
                              }
                            >
                              <Navigation size={13} /> 🚀 直接跳转到目标地图
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Lower Section: Map Seamless Connections Editor */}
              <div className="card-box" style={{ minWidth: 0 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Compass size={15} color="var(--accent-jade-bright)" />
                    <span style={{ fontWeight: 700, fontSize: 13 }}>
                      🗺️ 地图无缝连接（Connections · 共 {currentConns.length} 条）
                    </span>
                    {connsDirty && (
                      <span
                        className="badge"
                        style={{
                          background: 'var(--accent-amber-soft)',
                          color: 'var(--accent-amber)',
                        }}
                      >
                        未应用
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-sm" onClick={handleAddConnection}>
                      <Plus size={13} /> ➕ 新增连接
                    </button>
                    {connsDirty && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setConnEdits(null)}
                      >
                        <RotateCcw size={12} /> 撤回
                      </button>
                    )}
                    <button
                      type="button"
                      className={`btn btn-sm ${connsDirty ? 'btn-primary' : ''}`}
                      disabled={!connsDirty}
                      onClick={handleSaveConnections}
                    >
                      <CheckCircle2 size={12} /> ✅ 应用连接到当前地图
                    </button>
                  </div>
                </div>

                {/* Filter for connection target dropdowns */}
                {currentConns.length > 0 && (
                  <div style={{ position: 'relative', maxWidth: 340 }}>
                    <Search
                      size={13}
                      style={{
                        position: 'absolute',
                        left: 8,
                        top: 9,
                        color: 'var(--text-muted)',
                      }}
                    />
                    <input
                      type="text"
                      className="input"
                      style={{ paddingLeft: 26 }}
                      placeholder="筛选下方连接的目标地图名..."
                      value={connMapFilter}
                      onChange={(e) => setConnMapFilter(e.target.value)}
                    />
                  </div>
                )}

                {currentConns.length === 0 ? (
                  <div
                    style={{
                      padding: 14,
                      textAlign: 'center',
                      background: 'var(--bg-input)',
                      borderRadius: 'var(--radius-xs)',
                      color: 'var(--text-secondary)',
                      fontSize: 12,
                    }}
                  >
                    当前地图没有无缝连接（室内地图通常用传送门，室外城镇/道路可添加上下左右无缝邻接）。
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {currentConns.map((cn, idx) => {
                      const curTargetKey = `${cn.mapGroup}:${cn.mapNum}`;
                      const curTargetMeta = mapByKey.get(curTargetKey);
                      const optionsForRow =
                        curTargetMeta && !filteredConnMaps.some((m) => m.key === curTargetKey)
                          ? [curTargetMeta, ...filteredConnMaps]
                          : filteredConnMaps;
                      return (
                        <div
                          key={idx}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            flexWrap: 'wrap',
                            padding: 8,
                            borderRadius: 'var(--radius-xs)',
                            background: 'var(--bg-input)',
                            border: '1px solid var(--border-subtle)',
                            minWidth: 0,
                          }}
                        >
                          <select
                            className="select"
                            style={{ width: 148, maxWidth: '100%' }}
                            value={cn.direction}
                            onChange={(e) => {
                              const dir = parseInt(e.target.value, 10) || 1;
                              updateConnsDraft(
                                currentConns.map((c, i) =>
                                  i === idx ? { ...c, direction: dir } : { ...c }
                                )
                              );
                            }}
                          >
                            {CONNECTION_DIRECTIONS.map((d) => (
                              <option key={d.value} value={d.value}>
                                {d.label}
                              </option>
                            ))}
                          </select>

                          <select
                            className="select"
                            style={{ flex: 1, minWidth: 'min(100%, 170px)', maxWidth: '100%' }}
                            value={curTargetKey}
                            onChange={(e) => {
                              const [gStr, nStr] = e.target.value.split(':');
                              const g = parseInt(gStr, 10);
                              const n = parseInt(nStr, 10);
                              if (Number.isInteger(g) && Number.isInteger(n)) {
                                updateConnsDraft(
                                  currentConns.map((c, i) =>
                                    i === idx ? { ...c, mapGroup: g, mapNum: n } : { ...c }
                                  )
                                );
                              }
                            }}
                          >
                            {optionsForRow.map((m) => (
                              <option key={m.key} value={m.key}>
                                [{m.group}:{m.num}] {m.label}
                              </option>
                            ))}
                          </select>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                              偏移:
                            </span>
                            <button
                              type="button"
                              className="btn btn-sm btn-icon"
                              onClick={() =>
                                updateConnsDraft(
                                  currentConns.map((c, i) =>
                                    i === idx ? { ...c, offset: c.offset - 1 } : { ...c }
                                  )
                                )
                              }
                            >
                              -
                            </button>
                            <input
                              type="number"
                              className="input mono"
                              style={{ width: 64, height: 27, textAlign: 'center' }}
                              value={cn.offset}
                              onChange={(e) => {
                                const val = parseInt(e.target.value, 10);
                                updateConnsDraft(
                                  currentConns.map((c, i) =>
                                    i === idx
                                      ? { ...c, offset: Number.isNaN(val) ? 0 : val }
                                      : { ...c }
                                  )
                                );
                              }}
                            />
                            <button
                              type="button"
                              className="btn btn-sm btn-icon"
                              onClick={() =>
                                updateConnsDraft(
                                  currentConns.map((c, i) =>
                                    i === idx ? { ...c, offset: c.offset + 1 } : { ...c }
                                  )
                                )
                              }
                            >
                              +
                            </button>
                          </div>

                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              type="button"
                              className="btn btn-sm"
                              title="跳转到该邻接地图"
                              onClick={() => guardedJumpToMap(cn.mapGroup, cn.mapNum)}
                            >
                              <ExternalLink size={12} /> 跳转
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger btn-icon"
                              title="删除此连接"
                              onClick={() =>
                                updateConnsDraft(
                                  currentConns.filter((_, i) => i !== idx).map((c) => ({ ...c }))
                                )
                              }
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================== TAB 3: POKÉ MART SHELF EDITOR ==================== */}
          {tab === 'marts' && (
            <div className="art-studio-layout">
              {/* Left: 27 Hoenn Marts List */}
              <div className="art-studio-picker card-box" style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 12.5 }}>
                  🏪 丰缘城镇商店（{martsCatalog.marts.length} 家）
                </div>
                <div style={{ position: 'relative' }}>
                  <Search
                    size={13}
                    style={{
                      position: 'absolute',
                      left: 8,
                      top: 9,
                      color: 'var(--text-muted)',
                    }}
                  />
                  <input
                    type="text"
                    className="input"
                    style={{ paddingLeft: 26 }}
                    placeholder="搜索商店名/城镇/地图..."
                    value={martSearch}
                    onChange={(e) => setMartSearch(e.target.value)}
                  />
                </div>
                <div className="art-studio-picker-list">
                  {filteredMarts.map((m) => {
                    const key = martKeyOf(m);
                    const isSel = key === activeMartKey;
                    const edited = editedMarts[key];
                    const itemCount = edited ? edited.items.length : m.items.length;
                    return (
                      <button
                        key={key}
                        type="button"
                        className={`map-tree-btn ${isSel ? 'active' : ''}`}
                        onClick={() => handleSelectMart(m)}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              fontSize: 12,
                              fontWeight: isSel ? 700 : 500,
                              overflowWrap: 'anywhere',
                            }}
                          >
                            {m.titleCn}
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
                            {m.mapName}
                          </div>
                        </div>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                            flexShrink: 0,
                          }}
                        >
                          {edited && (
                            <span
                              className="badge"
                              style={{
                                background: 'var(--accent-amber-soft)',
                                borderColor: 'hsla(38, 92%, 56%, 0.45)',
                                color: 'var(--accent-amber)',
                              }}
                            >
                              已改
                            </span>
                          )}
                          <span className="badge mono">{itemCount}件</span>
                        </div>
                      </button>
                    );
                  })}
                  {filteredMarts.length === 0 && (
                    <div
                      style={{
                        padding: 14,
                        textAlign: 'center',
                        color: 'var(--text-muted)',
                        fontSize: 12,
                      }}
                    >
                      未找到匹配的商店
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Visual Shelf Editor */}
              {selectedMart && (
                <div className="card-box" style={{ minWidth: 0 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>{selectedMart.titleCn}</div>
                      <div
                        className="mono"
                        style={{
                          fontSize: 11,
                          color: 'var(--text-secondary)',
                          overflowWrap: 'anywhere',
                        }}
                      >
                        data/maps/{selectedMart.mapName}/scripts.inc · {selectedMart.label}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {savedMartEntry && (
                        <span
                          className="badge"
                          style={{
                            background: 'var(--accent-amber-soft)',
                            color: 'var(--accent-amber)',
                          }}
                        >
                          已自定义
                        </span>
                      )}
                      {martDirty && (
                        <span
                          className="badge"
                          style={{
                            background: 'hsla(156, 68%, 41%, 0.16)',
                            color: 'var(--accent-jade-bright)',
                          }}
                        >
                          有未保存货架修改
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Quick Add Item Tool */}
                  <div
                    style={{
                      padding: 10,
                      borderRadius: 'var(--radius-xs)',
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-default)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      minWidth: 0,
                    }}
                  >
                    <div style={{ fontSize: 12, fontWeight: 600 }}>
                      📦 快捷上架商品（16 个原创全局神器置顶！）
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <div style={{ position: 'relative', flex: '1 1 160px', minWidth: 0 }}>
                        <Search
                          size={13}
                          style={{
                            position: 'absolute',
                            left: 8,
                            top: 9,
                            color: 'var(--text-muted)',
                          }}
                        />
                        <input
                          type="text"
                          className="input"
                          style={{ paddingLeft: 26 }}
                          placeholder="搜索要上架的道具中文/英文/宏名..."
                          value={martAddItemQuery}
                          onChange={(e) => setMartAddItemQuery(e.target.value)}
                        />
                      </div>
                      <select
                        className="select"
                        style={{ flex: '2 1 200px', minWidth: 0, maxWidth: '100%' }}
                        value={effectiveMartAddMacro}
                        onChange={(e) => setMartAddItemMacro(e.target.value)}
                      >
                        {filteredMartAddItems.map((it) => (
                          <option key={it.name} value={it.name}>
                            {it.name.startsWith('ITEM_STUDIO_CUSTOM_') ? '⭐ ' : ''}
                            {it.cn} ({it.name})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={WRAP_BTN_STYLE}
                        onClick={() => handleAddMartItem(effectiveMartAddMacro)}
                      >
                        <Plus size={13} /> ➕ 上架道具
                      </button>
                    </div>

                    {/* 2 One-Click Power Pack Buttons */}
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-amber"
                        style={WRAP_BTN_STYLE}
                        onClick={handleAddSupplyPack}
                      >
                        <Sparkles size={12} style={{ flexShrink: 0 }} />
                        <span>✨ 一键加满补给神器包（大师球/神奇糖果/全复药/PP极限提升剂）</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{
                          ...WRAP_BTN_STYLE,
                          borderColor: 'hsla(156, 68%, 48%, 0.45)',
                          color: 'var(--accent-jade-bright)',
                        }}
                        onClick={handleAddCreatedCustomItems}
                      >
                        <Gift size={12} style={{ flexShrink: 0 }} />
                        <span>
                          ⭐ 一键上架已创建的原创全局神器
                          {createdCustomItemMacros.length > 0
                            ? ` (${createdCustomItemMacros.length}件)`
                            : ''}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Shelf Items List */}
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      maxHeight: 330,
                      overflowY: 'auto',
                      padding: 6,
                      borderRadius: 'var(--radius-xs)',
                      background: 'var(--bg-app)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    {currentMartItems.length === 0 ? (
                      <div
                        style={{
                          padding: 18,
                          textAlign: 'center',
                          color: 'var(--accent-amber)',
                          fontSize: 12,
                        }}
                      >
                        ⚠️ 当前货架为空，请从上方添加至少 1 件商品！
                      </div>
                    ) : (
                      currentMartItems.map((macro, idx) => {
                        const info = itemByMacro.get(macro);
                        const isCustom = macro.startsWith('ITEM_STUDIO_CUSTOM_');
                        return (
                          <div
                            key={`${macro}-${idx}`}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 8,
                              padding: '6px 8px',
                              borderRadius: 'var(--radius-xs)',
                              background: isCustom
                                ? 'hsla(38, 92%, 56%, 0.1)'
                                : 'var(--bg-elevated)',
                              border: isCustom
                                ? '1px solid hsla(38, 92%, 56%, 0.35)'
                                : '1px solid var(--border-subtle)',
                              minWidth: 0,
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 8,
                                minWidth: 0,
                                flex: 1,
                              }}
                            >
                              <span
                                className="badge mono"
                                style={{ width: 28, justifyContent: 'center', flexShrink: 0 }}
                              >
                                {idx + 1}
                              </span>
                              <div style={{ minWidth: 0 }}>
                                <div
                                  style={{
                                    fontSize: 12.5,
                                    fontWeight: 600,
                                    color: isCustom
                                      ? 'var(--accent-amber)'
                                      : 'var(--text-primary)',
                                    overflowWrap: 'anywhere',
                                  }}
                                >
                                  {isCustom ? '⭐ ' : ''}
                                  {info?.cn || macro.replace(/^ITEM_/, '')}
                                </div>
                                <div
                                  className="mono"
                                  style={{
                                    fontSize: 10.5,
                                    color: 'var(--text-secondary)',
                                    overflowWrap: 'anywhere',
                                  }}
                                >
                                  {macro}
                                </div>
                              </div>
                            </div>
                            <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                              <button
                                type="button"
                                className="btn btn-sm btn-icon"
                                disabled={idx === 0}
                                title="上移"
                                onClick={() => handleMoveMartItem(idx, -1)}
                              >
                                <ArrowUp size={12} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-icon"
                                disabled={idx === currentMartItems.length - 1}
                                title="下移"
                                onClick={() => handleMoveMartItem(idx, 1)}
                              >
                                <ArrowDown size={12} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-danger btn-icon"
                                title="下架"
                                onClick={() => handleRemoveMartItem(idx)}
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Bottom Mart Action Bar */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={WRAP_BTN_STYLE}
                        disabled={!savedMartEntry && !martDirty}
                        onClick={handleResetMart}
                      >
                        <RotateCcw size={12} /> ↩️ 恢复原版货架
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={WRAP_BTN_STYLE}
                        onClick={() =>
                          guardedOpenSourceIde(
                            `data/maps/${selectedMart.mapName}/scripts.inc`,
                            selectedMart.label
                          )
                        }
                      >
                        <Code2 size={12} /> 去源码工坊直看此商店脚本
                      </button>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={WRAP_BTN_STYLE}
                      disabled={!martDirty}
                      onClick={handleSaveMart}
                    >
                      <Save size={13} /> ✅ 保存商店货架改动
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==================== TAB 4: GLOBAL FLAG CONFLICT GUARDIAN ==================== */}
          {tab === 'flags' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
              {/* Top Stats Row */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 145px), 1fr))',
                  gap: 8,
                }}
              >
                <div className="card-box" style={{ gap: 2 }}>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>已占用 Flag</span>
                  <span className="mono" style={{ fontSize: 20, fontWeight: 700 }}>
                    {flagAudit.usedFlags.length} 个
                  </span>
                </div>
                <div
                  className="card-box"
                  style={{
                    gap: 2,
                    borderColor:
                      flagAudit.conflictCount > 0
                        ? 'var(--accent-danger)'
                        : 'hsla(156, 68%, 48%, 0.35)',
                    background:
                      flagAudit.conflictCount > 0
                        ? 'var(--accent-danger-soft)'
                        : 'var(--bg-elevated)',
                  }}
                >
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    ⚠️ 跨图冲突监测
                  </span>
                  <span
                    className="mono"
                    style={{
                      fontSize: 20,
                      fontWeight: 700,
                      color:
                        flagAudit.conflictCount > 0
                          ? 'var(--accent-danger)'
                          : 'var(--accent-jade-bright)',
                    }}
                  >
                    {flagAudit.conflictCount} 处
                  </span>
                </div>
                <div className="card-box" style={{ gap: 2 }}>
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    🟢 干净空闲 Flag
                  </span>
                  <span
                    className="mono"
                    style={{
                      fontSize: 20,
                      fontWeight: 700,
                      color: 'var(--accent-jade-bright)',
                    }}
                  >
                    {flagAudit.availableFlags.length} 个
                  </span>
                </div>
              </div>

              {/* Next Recommended Safe Flag Banner */}
              <div
                className="card-box"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 10,
                  background: 'hsla(156, 68%, 41%, 0.14)',
                  borderColor: 'hsla(156, 68%, 48%, 0.45)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12, color: 'var(--accent-jade-bright)', fontWeight: 600 }}>
                    🎯 推荐下一个安全 Flag（永久保存、全图零撞车）
                  </div>
                  <div
                    className="mono"
                    style={{ fontSize: 16, fontWeight: 700, overflowWrap: 'anywhere' }}
                  >
                    {flagAudit.nextRecommendedFlag}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={WRAP_BTN_STYLE}
                    onClick={() =>
                      copyText(
                        flagAudit.nextRecommendedFlag,
                        `📋 已复制安全 Flag：${flagAudit.nextRecommendedFlag}`
                      )
                    }
                  >
                    <Copy size={12} /> 📋 复制 Flag
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    style={WRAP_BTN_STYLE}
                    onClick={() => handleUseFlagInStory(flagAudit.nextRecommendedFlag)}
                  >
                    <Wand2 size={12} /> 🧩 用于剧情积木
                  </button>
                </div>
              </div>

              {/* Two Sections: Used/Conflict List + Available Flag Pool */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))',
                  gap: 12,
                  alignItems: 'start',
                }}
              >
                {/* Left: Used & Conflict Monitor */}
                <div className="card-box" style={{ minWidth: 0 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ fontWeight: 700, fontSize: 13 }}>
                      🔴 已占用 &amp; 冲突监测列表 ({sortedUsedFlags.length})
                    </span>
                    {flagAudit.conflictCount > 0 && (
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
                          fontSize: 11.5,
                          color: 'var(--accent-danger)',
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={onlyConflicts}
                          onChange={(e) => setOnlyConflicts(e.target.checked)}
                        />
                        仅显示冲突 ({flagAudit.conflictCount})
                      </label>
                    )}
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      maxHeight: 400,
                      overflowY: 'auto',
                      padding: 6,
                      borderRadius: 'var(--radius-xs)',
                      background: 'var(--bg-app)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    {sortedUsedFlags.length === 0 ? (
                      <div
                        style={{
                          padding: 18,
                          textAlign: 'center',
                          color: 'var(--accent-jade-bright)',
                          fontSize: 12,
                        }}
                      >
                        🟢 太干净了！当前全项目没有检测到任何 `FLAG_UNUSED_0x...` 占用或冲突！
                      </div>
                    ) : (
                      sortedUsedFlags.map((item) => {
                        const meta = unusedFlagMetaMap.get(item.name);
                        return (
                          <div
                            key={item.name}
                            style={{
                              padding: '8px 10px',
                              borderRadius: 'var(--radius-xs)',
                              background: item.isConflict
                                ? 'var(--accent-danger-soft)'
                                : 'var(--bg-elevated)',
                              border: item.isConflict
                                ? '1.5px solid var(--accent-danger)'
                                : '1px solid var(--border-subtle)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 4,
                              minWidth: 0,
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 6,
                                flexWrap: 'wrap',
                              }}
                            >
                              <span
                                className="mono"
                                style={{
                                  fontWeight: 700,
                                  fontSize: 12.5,
                                  color: item.isConflict
                                    ? 'var(--accent-danger)'
                                    : 'var(--text-primary)',
                                }}
                              >
                                {item.name}{' '}
                                <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>
                                  (#{item.id})
                                </span>
                              </span>
                              {item.isConflict ? (
                                <span
                                  className="badge"
                                  style={{
                                    background: 'rgba(239, 68, 68, 0.25)',
                                    borderColor: 'var(--accent-danger)',
                                    color: '#fecaca',
                                  }}
                                >
                                  ⚠️ 跨图冲突 ({item.sites.length} 处)
                                </span>
                              ) : (
                                <span className="badge">正常占用</span>
                              )}
                            </div>
                            {meta?.reservedNote && (
                              <div style={{ fontSize: 11, color: 'var(--accent-amber)' }}>
                                📌 {meta.reservedNote}
                              </div>
                            )}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              {item.sites.map((site, sIdx) => (
                                <div
                                  key={sIdx}
                                  style={{
                                    fontSize: 11.5,
                                    color: item.isConflict
                                      ? 'var(--text-primary)'
                                      : 'var(--text-secondary)',
                                    overflowWrap: 'anywhere',
                                  }}
                                >
                                  • <strong>{site.source}</strong>：{site.detail}
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Right: Clean Available Flag Pool */}
                <div className="card-box" style={{ minWidth: 0 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ fontWeight: 700, fontSize: 13 }}>
                      🟢 可用空闲 Flag 池 ({filteredAvailableFlags.length})
                    </span>
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 5,
                        fontSize: 11.5,
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={hideDailyFlags}
                        onChange={(e) => setHideDailyFlags(e.target.checked)}
                      />
                      过滤每日重置 (daily) Flag
                    </label>
                  </div>

                  <div style={{ position: 'relative' }}>
                    <Search
                      size={13}
                      style={{
                        position: 'absolute',
                        left: 8,
                        top: 9,
                        color: 'var(--text-muted)',
                      }}
                    />
                    <input
                      type="text"
                      className="input"
                      style={{ paddingLeft: 26 }}
                      placeholder="搜索空闲 Flag（如 0x020 / 0x266 / ID）..."
                      value={flagPoolQuery}
                      onChange={(e) => setFlagPoolQuery(e.target.value)}
                    />
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      maxHeight: 360,
                      overflowY: 'auto',
                      padding: 6,
                      borderRadius: 'var(--radius-xs)',
                      background: 'var(--bg-app)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    {visibleAvailableFlags.map((f) => {
                      const meta = unusedFlagMetaMap.get(f.name);
                      return (
                        <div
                          key={f.name}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 6,
                            flexWrap: 'wrap',
                            padding: '6px 8px',
                            borderRadius: 'var(--radius-xs)',
                            background: 'var(--bg-elevated)',
                            border: '1px solid var(--border-subtle)',
                            minWidth: 0,
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div
                              className="mono"
                              style={{
                                fontSize: 12,
                                fontWeight: 600,
                                color: 'var(--accent-jade-bright)',
                              }}
                            >
                              {f.name}{' '}
                              <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>
                                #{f.id}
                              </span>
                            </div>
                            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 2 }}>
                              {f.daily && (
                                <span
                                  className="badge"
                                  style={{ color: 'var(--accent-sky)', fontSize: 10 }}
                                >
                                  📅 每日重置
                                </span>
                              )}
                              {meta?.reservedNote && (
                                <span
                                  className="badge"
                                  style={{ color: 'var(--accent-amber)', fontSize: 10 }}
                                >
                                  ⚠ {meta.reservedNote}
                                </span>
                              )}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() =>
                                copyText(f.name, `📋 已复制空闲 Flag：${f.name}`)
                              }
                            >
                              <Copy size={11} /> 复制
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              onClick={() => handleUseFlagInStory(f.name)}
                            >
                              设为积木 Flag
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    {filteredAvailableFlags.length === 0 && (
                      <div
                        style={{
                          padding: 16,
                          textAlign: 'center',
                          color: 'var(--text-muted)',
                          fontSize: 12,
                        }}
                      >
                        未找到符合条件的空闲 Flag
                      </div>
                    )}

                    {!showAllAvailableFlags && filteredAvailableFlags.length > 60 && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ marginTop: 4 }}
                        onClick={() => setShowAllAvailableFlags(true)}
                      >
                        展开全部 {filteredAvailableFlags.length} 个空闲 Flag
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
