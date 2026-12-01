import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Crown,
  Plus,
  RotateCcw,
  Search,
  Shield,
  Sparkles,
  Swords,
  Trash2,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import {
  findUnsupportedGbaChars,
  isStudioChineseLoaded,
  measureGbaByteLength,
} from '../rom/chineseCharmap';
import type {
  AbilityCatalogEntry,
  EditableTrainerData,
  MoveCatalogEntry,
  MovesAbilitiesCatalog,
  NatureCatalogEntry,
  RhhItemOption,
  SpeciesEntry,
  TrainerCategory,
  TrainerPartyMon,
  TrainersCatalogData,
  TrainerStatSpread,
  TypeCatalogEntry,
} from '../rom/types';

export interface TrainerWorkshopModalProps {
  trainersCatalog: TrainersCatalogData;
  movesAbilities: MovesAbilitiesCatalog;
  speciesList: SpeciesEntry[];
  itemsList: RhhItemOption[]; // 包含 16 个原创全局道具 + 870+ 道具！
  editedTrainers: Record<string, EditableTrainerData>; // macro -> edited copy
  onSaveTrainer: (trainer: EditableTrainerData) => void;
  onResetTrainer: (macro: string) => void;
  onOpenSourceIde: (filePath: string, searchQuery?: string) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

type VanillaCategoryFilter = 'all' | Exclude<TrainerCategory, 'custom'> | 'edited';

type StatKey = keyof TrainerStatSpread;

const STAT_META: { key: StatKey; short: string; cn: string }[] = [
  { key: 'hp', short: 'HP', cn: 'HP' },
  { key: 'atk', short: 'Atk', cn: '物攻' },
  { key: 'def', short: 'Def', cn: '物防' },
  { key: 'spa', short: 'SpA', cn: '特攻' },
  { key: 'spd', short: 'SpD', cn: '特防' },
  { key: 'spe', short: 'Spe', cn: '速度' },
];

const STAT_LABEL_CN: Record<string, string> = {
  HP: 'HP',
  Atk: '物攻',
  Def: '物防',
  SpA: '特攻',
  SpD: '特防',
  Spe: '速度',
};

const MOVE_CAT_CN: Record<string, string> = {
  Physical: '物理',
  Special: '特殊',
  Status: '变化',
};

const MUGSHOT_LABELS: Record<string, string> = {
  '': '无战斗特写',
  Purple: 'Purple · 紫色特写 (花月风格)',
  Green: 'Green · 绿色特写 (源治风格)',
  Pink: 'Pink · 粉色特写 (芙蓉风格)',
  Blue: 'Blue · 蓝色特写 (波妮风格)',
  Yellow: 'Yellow · 金黄特写 (冠军米可利风格)',
};

const MUSIC_CN: Record<string, string> = {
  Male: '少年常规',
  Female: '少女常规',
  Girl: '女孩轻快',
  Cool: '精英训练家',
  Rich: '富家少爷/千金',
  Hiker: '登山男',
  Swimmer: '泳装训练家',
  Twins: '双胞胎',
  Interviewer: '记者采访',
  Suspicious: '神秘灵异',
  Intense: '激烈强敌',
  Aqua: '海洋队',
  Magma: '熔岩队',
  'Elite Four': '四天王 / 巅峰对决',
};

const CLASS_CN: Record<string, string> = {
  Leader: '道馆馆主',
  'Elite Four': '四天王',
  Champion: '联盟冠军',
  Rival: '劲敌',
  'Pkmn Trainer 1': '宝可梦训练家',
  'Aqua Leader': '海洋队老大',
  'Aqua Admin': '海洋队干部',
  'Team Aqua': '海洋队手下',
  'Magma Leader': '熔岩队老大',
  'Magma Admin': '熔岩队干部',
  'Team Magma': '熔岩队手下',
  Cooltrainer: '精英训练家',
  'Cooltrainer 2': '精英训练家 2',
  'Dragon Tamer': '驯龙师',
  'Salon Maiden': '对战塔大君',
  'Dome Ace': '对战巨蛋头脑',
  'Palace Maven': '对战宫殿头脑',
  'Arena Tycoon': '对战竞技场头脑',
  'Factory Head': '对战工厂头脑',
  'Pike Queen': '对战水管头脑',
  'Pyramid King': '对战金字塔头脑',
  'RS Protag': '红蓝宝石主角',
  Youngster: '短裤小子',
  Lass: '迷你裙',
  'Bug Catcher': '捕虫少年',
  Hiker: '登山男',
  Beauty: '大姐姐',
  'Black Belt': '空手道王',
  Psychic: '超能力者',
};

const AI_FLAG_CN: Record<string, string> = {
  'Basic Trainer': '基础常规 AI',
  'Smart Trainer': '竞技高智 AI',
  'Check Bad Move': '避免无效/劣势招',
  'Try To Faint': '优先击杀残血',
  'Check Viability': '招式收益评估',
  'Smart Switching': '智能联防换人',
  Omniscient: '全知读牌',
  'Smart Mon Choices': '智能选宠上场',
  'Ace Pokemon': '王牌压轴出场',
  'Double Ace Pokemon': '双王牌压轴',
  'Force Setup First Turn': '首回合必强化',
  Risky: '激进高风险打法',
  'Try To 2HKO': '追求两击击杀',
  'HP Aware': '血量感知决策',
  'Powerful Status': '强力异常优先',
  'Prefer Status Moves': '偏好变化招式',
  'Prefer Baton Pass': '偏好接棒战术',
  'Prefer Highest Damage Move': '优先最高伤害',
  Conservative: '保守稳健',
  'Smart Tera': '智能太晶化',
  'PP Stall Prevention': '防耗光 PP',
  Prediction: '行动预判',
  Assumptions: '配置假设推理',
  'Predict Switch': '预判玩家换人',
  'Predict Incoming Mon': '预判上场宝可梦',
  'Predict Move': '预判玩家出招',
  'Assume STAB': '假设本系招式',
  'Assume Status Moves': '假设变化招式',
  'Weigh Ability Prediction': '考量特性预判',
  'Will Suicide': '允许自爆/同命',
  Stall: '消耗受向打法',
  'Negate Unaware': '针对纯朴特性',
  'Sequence Switching': '顺序换人',
  'Attacks Partner': '可攻击队友(双打)',
  'Know Opponent Party': '知晓玩家全队',
  'Randomize Switchin': '随机换人顺序',
  'Randomize Party Indices': '随机队伍顺序',
  'Ability Omniscience': '全知特性',
  'Item Omniscience': '全知携带道具',
  'Move Omniscience': '全知玩家配招',
};

const AI_PRESETS: { id: string; label: string; desc: string; flags: string[] }[] = [
  {
    id: 'basic',
    label: '普通 AI',
    desc: 'Basic Trainer',
    flags: ['Basic Trainer'],
  },
  {
    id: 'smart',
    label: '高难竞技 AI',
    desc: 'Smart Trainer',
    flags: ['Smart Trainer'],
  },
  {
    id: 'ultimate',
    label: '极智高难 AI',
    desc: 'Smart + Omniscient + Ace Pokemon',
    flags: ['Smart Trainer', 'Omniscient', 'Ace Pokemon'],
  },
];

const QUICK_HEAL_ITEMS: { value: string; label: string }[] = [
  { value: 'Full Restore', label: '全复药 (Full Restore)' },
  { value: 'Hyper Potion', label: '高级伤药 (Hyper Potion)' },
  { value: 'Super Potion', label: '好伤药 (Super Potion)' },
  { value: 'Potion', label: '伤药 (Potion)' },
];

const CATEGORY_PRIORITY: Record<TrainerCategory, number> = {
  custom: 0,
  elite4: 1,
  gym: 2,
  boss: 3,
  rival: 4,
  other: 5,
};

const CATEGORY_BADGE_META: Record<TrainerCategory, { label: string; color: string }> = {
  custom: { label: '原创', color: 'var(--accent-amber)' },
  elite4: { label: '天王/冠军', color: 'var(--accent-amber)' },
  gym: { label: '馆主', color: 'var(--accent-jade-bright)' },
  boss: { label: 'BOSS', color: 'var(--accent-danger)' },
  rival: { label: '劲敌', color: 'var(--accent-sky)' },
  other: { label: '训练家', color: 'var(--text-muted)' },
};

function toMacroSlug(raw: string): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function isCustomTrainerEntry(t: EditableTrainerData): boolean {
  return t.category === 'custom' || t.macro.startsWith('TRAINER_STUDIO_CUSTOM_');
}

function customSlotOrder(macro: string): number {
  const m = macro.match(/(\d+)$/);
  return m ? parseInt(m[1], 10) : 999;
}

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function cloneStatSpread(s?: TrainerStatSpread): TrainerStatSpread | undefined {
  if (!s) return undefined;
  return {
    hp: s.hp,
    atk: s.atk,
    def: s.def,
    spa: s.spa,
    spd: s.spd,
    spe: s.spe,
  };
}

function clonePartyMon(m: TrainerPartyMon): TrainerPartyMon {
  return {
    species: m.species || 'SPECIES_PIKACHU',
    level: clampInt(m.level || 5, 1, 100),
    item: m.item,
    ability: m.ability,
    nature: m.nature,
    shiny: Boolean(m.shiny),
    teraType: m.teraType,
    ivs: cloneStatSpread(m.ivs),
    evs: cloneStatSpread(m.evs),
    moves: Array.isArray(m.moves) ? [...m.moves] : [],
  };
}

function cloneTrainer(t: EditableTrainerData): EditableTrainerData {
  return {
    id: t.id,
    macro: t.macro,
    name: t.name || '',
    cnLabel: t.cnLabel,
    trainerClass: t.trainerClass || 'Pkmn Trainer 1',
    pic: t.pic || 'Red',
    gender: t.gender === 'Female' ? 'Female' : 'Male',
    music: t.music || 'Male',
    items: Array.isArray(t.items) ? [...t.items] : [],
    doubleBattle: Boolean(t.doubleBattle),
    ai: Array.isArray(t.ai) ? [...t.ai] : [],
    mugshot: t.mugshot || '',
    category: t.category,
    party: Array.isArray(t.party) && t.party.length > 0 ? t.party.map(clonePartyMon) : [],
  };
}

function sameFlagList(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((x) => setA.has(x));
}

function sumEvs(evs?: TrainerStatSpread): number {
  if (!evs) return 0;
  return (
    (evs.hp || 0) +
    (evs.atk || 0) +
    (evs.def || 0) +
    (evs.spa || 0) +
    (evs.spd || 0) +
    (evs.spe || 0)
  );
}

function formatSpreadCompact(s?: TrainerStatSpread, fallbackVal = 0): string {
  if (!s) return '';
  return STAT_META.map((m) => s[m.key] ?? fallbackVal).join('/');
}

interface CatalogLookups {
  speciesByMacro: Map<string, SpeciesEntry>;
  speciesByEn: Map<string, SpeciesEntry>;
  speciesBySlug: Map<string, SpeciesEntry>;
  orderedItems: RhhItemOption[];
  itemByMacro: Map<string, RhhItemOption>;
  itemByCompact: Map<string, RhhItemOption>;
  moveByMacro: Map<string, MoveCatalogEntry>;
  moveByEn: Map<string, MoveCatalogEntry>;
  abilityByMacro: Map<string, AbilityCatalogEntry>;
  abilityByEn: Map<string, AbilityCatalogEntry>;
  ambiguousAbilityEnNames: Set<string>;
  natureByEn: Map<string, NatureCatalogEntry>;
  typeByEn: Map<string, TypeCatalogEntry>;
}

function resolveSpeciesEntry(raw: string, lookups: CatalogLookups): SpeciesEntry | null {
  if (!raw) return null;
  const u = raw.trim().toUpperCase();
  const byM = lookups.speciesByMacro.get(u);
  if (byM) return byM;
  const l = raw.trim().toLowerCase();
  const byEn = lookups.speciesByEn.get(l);
  if (byEn) return byEn;
  const slug = toMacroSlug(raw);
  const byPref = lookups.speciesByMacro.get(`SPECIES_${slug}`);
  if (byPref) return byPref;
  const byNorm = lookups.speciesByMacro.get(`SPECIES_${slug}_NORMAL`);
  if (byNorm) return byNorm;
  return lookups.speciesBySlug.get(slug) || null;
}

function resolveItemOption(raw: string | undefined, lookups: CatalogLookups): RhhItemOption | null {
  if (!raw) return null;
  const u = raw.trim().toUpperCase();
  const byM = lookups.itemByMacro.get(u);
  if (byM) return byM;
  const slug = toMacroSlug(raw);
  const byPref = lookups.itemByMacro.get(`ITEM_${slug}`);
  if (byPref) return byPref;
  const compact = slug.replace(/^ITEM_/, '').replace(/_/g, '');
  return lookups.itemByCompact.get(compact) || null;
}

function resolveAbilityEntry(
  raw: string | undefined,
  lookups: CatalogLookups
): AbilityCatalogEntry | null {
  if (!raw) return null;
  const u = raw.trim().toUpperCase();
  const byM = lookups.abilityByMacro.get(u);
  if (byM) return byM;
  const l = raw.trim().toLowerCase();
  const byEn = lookups.abilityByEn.get(l);
  if (byEn) return byEn;
  const slug = toMacroSlug(raw);
  return lookups.abilityByMacro.get(`ABILITY_${slug}`) || null;
}

function resolveMoveEntry(raw: string | undefined, lookups: CatalogLookups): MoveCatalogEntry | null {
  if (!raw) return null;
  const u = raw.trim().toUpperCase();
  const byM = lookups.moveByMacro.get(u);
  if (byM) return byM;
  const l = raw.trim().toLowerCase();
  const byEn = lookups.moveByEn.get(l);
  if (byEn) return byEn;
  const slug = toMacroSlug(raw);
  return lookups.moveByMacro.get(`MOVE_${slug}`) || null;
}

function resolveNatureEn(raw: string | undefined, lookups: CatalogLookups): string {
  if (!raw) return '';
  const cleaned = raw.trim().replace(/^NATURE_/i, '');
  const found = lookups.natureByEn.get(cleaned.toLowerCase());
  return found ? found.en : raw.trim();
}

function resolveTeraEn(raw: string | undefined, lookups: CatalogLookups): string {
  if (!raw) return '';
  const cleaned = raw.trim().replace(/^TYPE_/i, '');
  const found = lookups.typeByEn.get(cleaned.toLowerCase());
  return found ? found.en : raw.trim();
}

function formatMoveLabel(mv: MoveCatalogEntry, typeByEn: Map<string, TypeCatalogEntry>): string {
  const typeCn = typeByEn.get(mv.type.toLowerCase())?.cn || mv.type;
  const catCn = MOVE_CAT_CN[mv.category] || mv.category;
  const powText = mv.power > 0 ? `${mv.power}` : '—';
  return `${mv.cn ? `${mv.cn} · ` : ''}${mv.enName} [${typeCn}/${powText}/${catCn}]`;
}

function formatItemLabel(it: RhhItemOption): string {
  const shortEn = it.name.replace(/^ITEM_/, '').replace(/_/g, ' ');
  if (it.name.startsWith('ITEM_STUDIO_CUSTOM_')) {
    return `${it.cn} [${it.name}]`;
  }
  return `${it.cn} (${shortEn})`;
}

function formatNatureLabel(n: NatureCatalogEntry): string {
  if (n.up && n.down) {
    const upCn = STAT_LABEL_CN[n.up] || n.up;
    const downCn = STAT_LABEL_CN[n.down] || n.down;
    return `${n.en} ${n.cn} (+${upCn} -${downCn})`;
  }
  return `${n.en} ${n.cn} (无修正)`;
}

function formatAbilityLabel(ab: AbilityCatalogEntry, isAmbiguous: boolean): string {
  const base = `${ab.cn ? `${ab.cn} · ` : ''}${ab.enName}`;
  if (isAmbiguous) {
    return `${base} [${ab.macro.replace(/^ABILITY_/, '')}]`;
  }
  return base;
}

interface PartyMonCardProps {
  index: number;
  total: number;
  mon: TrainerPartyMon;
  expanded: boolean;
  speciesList: SpeciesEntry[];
  movesAbilities: MovesAbilitiesCatalog;
  lookups: CatalogLookups;
  onToggleExpand: () => void;
  onChange: (next: TrainerPartyMon) => void;
  onMoveOrder: (delta: -1 | 1) => void;
  onRemove: () => void;
}

const PartyMonCard: React.FC<PartyMonCardProps> = ({
  index,
  total,
  mon,
  expanded,
  speciesList,
  movesAbilities,
  lookups,
  onToggleExpand,
  onChange,
  onMoveOrder,
  onRemove,
}) => {
  const [speciesQuery, setSpeciesQuery] = useState<string>('');
  const [itemQuery, setItemQuery] = useState<string>('');
  const [abilityQuery, setAbilityQuery] = useState<string>('');
  const [moveQuery, setMoveQuery] = useState<string>('');
  const [showStats, setShowStats] = useState<boolean>(false);

  const resolvedSpecies = useMemo(
    () => resolveSpeciesEntry(mon.species, lookups),
    [mon.species, lookups]
  );
  const resolvedItem = useMemo(
    () => resolveItemOption(mon.item, lookups),
    [mon.item, lookups]
  );
  const resolvedAbility = useMemo(
    () => resolveAbilityEntry(mon.ability, lookups),
    [mon.ability, lookups]
  );
  const resolvedNature = useMemo(
    () => resolveNatureEn(mon.nature, lookups),
    [mon.nature, lookups]
  );
  const resolvedTera = useMemo(
    () => resolveTeraEn(mon.teraType, lookups),
    [mon.teraType, lookups]
  );

  const selectedSpeciesValue = resolvedSpecies ? resolvedSpecies.macro : mon.species;
  const selectedItemValue = resolvedItem ? resolvedItem.name : mon.item || '';
  const selectedAbilityValue = resolvedAbility ? resolvedAbility.macro : mon.ability || '';

  const filteredSpecies = useMemo(() => {
    if (!expanded) return [];
    const q = speciesQuery.trim().toLowerCase();
    const qNoHash = q.replace(/^#/, '');
    const hits = q
      ? speciesList.filter(
          (sp) =>
            sp.cn.toLowerCase().includes(q) ||
            sp.en.toLowerCase().includes(q) ||
            sp.macro.toLowerCase().includes(q) ||
            String(sp.id) === qNoHash
        )
      : speciesList;
    if (resolvedSpecies && !hits.some((sp) => sp.macro === resolvedSpecies.macro)) {
      return [resolvedSpecies, ...hits];
    }
    return hits;
  }, [expanded, speciesQuery, speciesList, resolvedSpecies]);

  const filteredItems = useMemo(() => {
    if (!expanded) return [];
    const q = itemQuery.trim().toLowerCase();
    const qNoHash = q.replace(/^#/, '');
    const hits = q
      ? lookups.orderedItems.filter(
          (it) =>
            it.cn.toLowerCase().includes(q) ||
            it.name.toLowerCase().includes(q) ||
            it.name.replace(/^ITEM_/, '').replace(/_/g, ' ').toLowerCase().includes(q) ||
            String(it.id) === qNoHash
        )
      : lookups.orderedItems;
    if (resolvedItem && !hits.some((it) => it.name === resolvedItem.name)) {
      return [resolvedItem, ...hits];
    }
    return hits;
  }, [expanded, itemQuery, lookups.orderedItems, resolvedItem]);

  const filteredAbilities = useMemo(() => {
    if (!expanded) return [];
    const q = abilityQuery.trim().toLowerCase();
    const hits = q
      ? movesAbilities.abilities.filter(
          (ab) =>
            (ab.cn && ab.cn.toLowerCase().includes(q)) ||
            ab.enName.toLowerCase().includes(q) ||
            ab.macro.toLowerCase().includes(q)
        )
      : movesAbilities.abilities;
    if (resolvedAbility && !hits.some((ab) => ab.macro === resolvedAbility.macro)) {
      return [resolvedAbility, ...hits];
    }
    return hits;
  }, [expanded, abilityQuery, movesAbilities.abilities, resolvedAbility]);

  const filteredMoves = useMemo(() => {
    if (!expanded) return [];
    const q = moveQuery.trim().toLowerCase();
    if (!q) return movesAbilities.moves;
    return movesAbilities.moves.filter((mv) => {
      const typeCn = lookups.typeByEn.get(mv.type.toLowerCase())?.cn || '';
      const catCn = MOVE_CAT_CN[mv.category] || '';
      return (
        (mv.cn && mv.cn.toLowerCase().includes(q)) ||
        mv.enName.toLowerCase().includes(q) ||
        mv.macro.toLowerCase().includes(q) ||
        mv.type.toLowerCase().includes(q) ||
        typeCn.includes(q) ||
        catCn.includes(q)
      );
    });
  }, [expanded, moveQuery, movesAbilities.moves, lookups.typeByEn]);

  const evTotal = sumEvs(mon.evs);
  const ivSummary = mon.ivs ? formatSpreadCompact(mon.ivs, 0) : '默认';
  const evSummary = evTotal > 0 ? `${formatSpreadCompact(mon.evs, 0)} (${evTotal}/510)` : '未分配';
  const teraCn = resolvedTera
    ? lookups.typeByEn.get(resolvedTera.toLowerCase())?.cn || resolvedTera
    : '';
  const moveSlots = [0, 1, 2, 3].map((slotIdx) => {
    const raw = mon.moves[slotIdx] || '';
    const entry = resolveMoveEntry(raw, lookups);
    return { raw, entry, value: entry ? entry.macro : raw };
  });

  const handleMoveSlotChange = (slotIdx: number, nextVal: string) => {
    const nextMoves = [0, 1, 2, 3].map((i) => mon.moves[i] || '');
    nextMoves[slotIdx] = nextVal;
    // Trim trailing empty strings while preserving explicit intermediate gaps during editing
    while (nextMoves.length > 0 && !nextMoves[nextMoves.length - 1]) {
      nextMoves.pop();
    }
    onChange({ ...mon, moves: nextMoves });
  };

  const handleStatChange = (kind: 'ivs' | 'evs', stat: StatKey, rawVal: string) => {
    const maxVal = kind === 'ivs' ? 31 : 252;
    const parsed = rawVal === '' ? 0 : clampInt(parseInt(rawVal, 10) || 0, 0, maxVal);
    const cur = mon[kind] || { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
    onChange({
      ...mon,
      [kind]: {
        hp: cur.hp ?? 0,
        atk: cur.atk ?? 0,
        def: cur.def ?? 0,
        spa: cur.spa ?? 0,
        spd: cur.spd ?? 0,
        spe: cur.spe ?? 0,
        [stat]: parsed,
      },
    });
  };

  return (
    <div
      style={{
        border: `1px solid ${expanded ? 'hsla(156, 68%, 48%, 0.42)' : 'var(--border-default)'}`,
        borderRadius: 'var(--radius-sm)',
        background: 'var(--bg-surface)',
        overflow: 'hidden',
        minWidth: 0,
      }}
    >
      {/* Collapsible Card Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          padding: '7px 9px',
          background: expanded ? 'hsla(156, 32%, 16.5%, 0.45)' : 'var(--bg-elevated)',
          borderBottom: expanded ? '1px solid var(--border-subtle)' : 'none',
          flexWrap: 'wrap',
        }}
      >
        <button
          type="button"
          onClick={onToggleExpand}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            flex: '1 1 170px',
            minWidth: 0,
            background: 'transparent',
            border: 'none',
            padding: 0,
            color: 'var(--text-primary)',
            cursor: 'pointer',
            textAlign: 'left',
            flexWrap: 'wrap',
          }}
        >
          <span
            className="badge"
            style={{
              color: 'var(--accent-jade-bright)',
              borderColor: 'hsla(156, 68%, 48%, 0.35)',
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            #{index + 1}
          </span>
          <span
            style={{
              fontWeight: 700,
              fontSize: 13,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              maxWidth: '100%',
            }}
          >
            {resolvedSpecies ? `${resolvedSpecies.cn} ${resolvedSpecies.en}` : mon.species}
          </span>
          <span className="badge" style={{ color: 'var(--accent-sky)', flexShrink: 0 }}>
            Lv.{mon.level}
          </span>
          {(resolvedItem || mon.item) && (
            <span
              className="badge"
              style={{
                color: resolvedItem?.name.startsWith('ITEM_STUDIO_CUSTOM_')
                  ? 'var(--accent-amber)'
                  : 'var(--text-secondary)',
                maxWidth: 140,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={resolvedItem ? formatItemLabel(resolvedItem) : mon.item}
            >
              🎒 {resolvedItem ? resolvedItem.cn : mon.item}
            </span>
          )}
          {mon.shiny && (
            <span className="badge" style={{ color: 'var(--accent-amber)', flexShrink: 0 }}>
              ✨ 闪光
            </span>
          )}
          {teraCn && (
            <span className="badge" style={{ color: 'var(--accent-sky)', flexShrink: 0 }}>
              💎 {teraCn}
            </span>
          )}
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            style={{ width: 26, height: 25 }}
            disabled={index === 0}
            title="上移槽位"
            aria-label="上移槽位"
            onClick={() => onMoveOrder(-1)}
          >
            <ChevronUp size={13} />
          </button>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            style={{ width: 26, height: 25 }}
            disabled={index >= total - 1}
            title="下移槽位"
            aria-label="下移槽位"
            onClick={() => onMoveOrder(1)}
          >
            <ChevronDown size={13} />
          </button>
          <button
            type="button"
            className="btn btn-sm btn-icon btn-danger"
            style={{ width: 26, height: 25 }}
            disabled={total <= 1}
            title={total <= 1 ? '队伍至少保留 1 只宝可梦' : '删除此宝可梦'}
            aria-label="删除此宝可梦"
            onClick={onRemove}
          >
            <Trash2 size={12} />
          </button>
          <button
            type="button"
            className="btn btn-sm"
            style={{ height: 25, padding: '0 7px', fontSize: 11 }}
            onClick={onToggleExpand}
          >
            {expanded ? '收起' : '编辑'}
          </button>
        </div>
      </div>

      {/* Expanded Editor Body */}
      {expanded && (
        <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
          {/* Row 1: Species Picker */}
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 4,
                marginBottom: 3,
              }}
            >
              <label className="field-lbl" style={{ marginBottom: 0 }}>
                宝可梦种类（全 {speciesList.length} 种 1~9 世代 / Mega / 地区形态）
              </label>
              <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                {selectedSpeciesValue}
              </span>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                gap: 6,
              }}
            >
              <div style={{ position: 'relative', minWidth: 0 }}>
                <Search
                  size={12}
                  style={{ position: 'absolute', left: 8, top: 9, color: 'var(--text-muted)' }}
                />
                <input
                  className="input"
                  style={{ paddingLeft: 24, paddingRight: speciesQuery ? 26 : 8, minWidth: 0 }}
                  placeholder="搜 巨金怪 / Mega / 阿罗拉 / #376"
                  value={speciesQuery}
                  onChange={(e) => setSpeciesQuery(e.target.value)}
                />
                {speciesQuery && (
                  <button
                    type="button"
                    aria-label="清空宝可梦搜索"
                    onClick={() => setSpeciesQuery('')}
                    style={{
                      position: 'absolute',
                      right: 4,
                      top: 4,
                      width: 22,
                      height: 22,
                      border: 'none',
                      borderRadius: 4,
                      background: 'var(--bg-elevated)',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
              <select
                className="input"
                style={{ minWidth: 0, maxWidth: '100%' }}
                value={selectedSpeciesValue}
                onChange={(e) => onChange({ ...mon, species: e.target.value })}
              >
                {!resolvedSpecies && (
                  <option value={mon.species}>{mon.species} (原值保留)</option>
                )}
                {filteredSpecies.map((sp) => (
                  <option key={sp.id} value={sp.macro}>
                    #{sp.id} {sp.cn} ({sp.en})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Row 2: Level / Nature / Tera / Shiny */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))',
              gap: 8,
            }}
          >
            <div style={{ minWidth: 0 }}>
              <label className="field-lbl">等级 (1~100)</label>
              <input
                type="number"
                className="input mono"
                min={1}
                max={100}
                value={mon.level}
                onChange={(e) =>
                  onChange({
                    ...mon,
                    level: clampInt(parseInt(e.target.value, 10) || 1, 1, 100),
                  })
                }
              />
            </div>

            <div style={{ minWidth: 0 }}>
              <label className="field-lbl">性格 (Nature)</label>
              <select
                className="input"
                style={{ minWidth: 0, maxWidth: '100%' }}
                value={resolvedNature}
                onChange={(e) =>
                  onChange({ ...mon, nature: e.target.value ? e.target.value : undefined })
                }
              >
                <option value="">默认 / 随机性格</option>
                {resolvedNature &&
                  !movesAbilities.natures.some((n) => n.en === resolvedNature) && (
                    <option value={resolvedNature}>{resolvedNature} (原值)</option>
                  )}
                {movesAbilities.natures.map((n) => (
                  <option key={n.en} value={n.en}>
                    {formatNatureLabel(n)}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ minWidth: 0 }}>
              <label className="field-lbl">💎 太晶属性 (Tera)</label>
              <select
                className="input"
                style={{ minWidth: 0, maxWidth: '100%' }}
                value={resolvedTera}
                onChange={(e) =>
                  onChange({ ...mon, teraType: e.target.value ? e.target.value : undefined })
                }
              >
                <option value="">不指定太晶属性</option>
                {resolvedTera &&
                  !movesAbilities.types.some((t) => t.en === resolvedTera) && (
                    <option value={resolvedTera}>{resolvedTera} (原值)</option>
                  )}
                {movesAbilities.types.map((t) => (
                  <option key={t.en} value={t.en}>
                    {t.cn} ({t.en})
                  </option>
                ))}
              </select>
            </div>

            <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  height: 31,
                  padding: '0 8px',
                  borderRadius: 'var(--radius-xs)',
                  border: `1px solid ${mon.shiny ? 'hsla(38, 92%, 56%, 0.55)' : 'var(--border-default)'}`,
                  background: mon.shiny ? 'var(--accent-amber-soft)' : 'var(--bg-input)',
                  color: mon.shiny ? 'var(--accent-amber)' : 'var(--text-primary)',
                  fontSize: 12,
                  fontWeight: mon.shiny ? 600 : 500,
                  cursor: 'pointer',
                  userSelect: 'none',
                }}
              >
                <input
                  type="checkbox"
                  checked={Boolean(mon.shiny)}
                  onChange={(e) => onChange({ ...mon, shiny: e.target.checked })}
                />
                ✨ 闪光 (Shiny)
              </label>
            </div>
          </div>

          {/* Row 3: Ability & Held Item */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
              gap: 8,
            }}
          >
            {/* Ability */}
            <div style={{ minWidth: 0 }}>
              <label className="field-lbl">特性 (Ability · 统一存宏无歧义)</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ position: 'relative' }}>
                  <Search
                    size={12}
                    style={{ position: 'absolute', left: 8, top: 9, color: 'var(--text-muted)' }}
                  />
                  <input
                    className="input"
                    style={{ paddingLeft: 24, paddingRight: abilityQuery ? 26 : 8, fontSize: 12 }}
                    placeholder="筛特性：威吓 / 加速 / As One..."
                    value={abilityQuery}
                    onChange={(e) => setAbilityQuery(e.target.value)}
                  />
                  {abilityQuery && (
                    <button
                      type="button"
                      aria-label="清空特性筛选"
                      onClick={() => setAbilityQuery('')}
                      style={{
                        position: 'absolute',
                        right: 4,
                        top: 4,
                        width: 22,
                        height: 22,
                        border: 'none',
                        borderRadius: 4,
                        background: 'var(--bg-elevated)',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>
                <select
                  className="input"
                  style={{ minWidth: 0, maxWidth: '100%' }}
                  value={selectedAbilityValue}
                  onChange={(e) =>
                    onChange({
                      ...mon,
                      ability: e.target.value ? e.target.value : undefined,
                    })
                  }
                >
                  <option value="">默认特性（按种族原特性）</option>
                  {mon.ability && !resolvedAbility && (
                    <option value={mon.ability}>{mon.ability} (原值保留)</option>
                  )}
                  {filteredAbilities.map((ab) => (
                    <option key={ab.macro} value={ab.macro}>
                      {formatAbilityLabel(
                        ab,
                        lookups.ambiguousAbilityEnNames.has(ab.enName.toLowerCase())
                      )}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Held Item */}
            <div style={{ minWidth: 0 }}>
              <label className="field-lbl">🎒 携带道具（16 原创神器置顶）</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ position: 'relative' }}>
                  <Search
                    size={12}
                    style={{ position: 'absolute', left: 8, top: 9, color: 'var(--text-muted)' }}
                  />
                  <input
                    className="input"
                    style={{ paddingLeft: 24, paddingRight: itemQuery ? 26 : 8, fontSize: 12 }}
                    placeholder="筛道具：生命宝珠 / 剩饭 / 气势披带..."
                    value={itemQuery}
                    onChange={(e) => setItemQuery(e.target.value)}
                  />
                  {itemQuery && (
                    <button
                      type="button"
                      aria-label="清空道具筛选"
                      onClick={() => setItemQuery('')}
                      style={{
                        position: 'absolute',
                        right: 4,
                        top: 4,
                        width: 22,
                        height: 22,
                        border: 'none',
                        borderRadius: 4,
                        background: 'var(--bg-elevated)',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>
                <select
                  className="input"
                  style={{ minWidth: 0, maxWidth: '100%' }}
                  value={selectedItemValue}
                  onChange={(e) =>
                    onChange({
                      ...mon,
                      item: e.target.value ? e.target.value : undefined,
                    })
                  }
                >
                  <option value="">无携带道具</option>
                  {mon.item && !resolvedItem && (
                    <option value={mon.item}>{mon.item} (原值保留)</option>
                  )}
                  {filteredItems.map((it) => (
                    <option key={it.name} value={it.name}>
                      {formatItemLabel(it)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Row 4: 4 Custom Moves with Unified Search */}
          <div
            style={{
              padding: 8,
              borderRadius: 'var(--radius-xs)',
              background: 'var(--bg-rail)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              minWidth: 0,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 6,
              }}
            >
              <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                💥 自选配招（4 招 · 留空则按等级自动学最近 4 招）
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {moveQuery.trim() && (
                  <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                    匹配 {filteredMoves.length} 招
                  </span>
                )}
                {mon.moves.some(Boolean) && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ height: 22, fontSize: 10.5, padding: '0 6px' }}
                    onClick={() => onChange({ ...mon, moves: [] })}
                  >
                    清空配招
                  </button>
                )}
              </div>
            </div>

            <div style={{ position: 'relative' }}>
              <Search
                size={12}
                style={{ position: 'absolute', left: 8, top: 9, color: 'var(--text-muted)' }}
              />
              <input
                className="input"
                style={{ paddingLeft: 24, paddingRight: moveQuery ? 26 : 8, fontSize: 12 }}
                placeholder={`统一搜索 ${movesAbilities.moves.length} 个招式：地震 / 龙之舞 / 龙 / Earthquake...`}
                value={moveQuery}
                onChange={(e) => setMoveQuery(e.target.value)}
              />
              {moveQuery && (
                <button
                  type="button"
                  aria-label="清空招式搜索"
                  onClick={() => setMoveQuery('')}
                  style={{
                    position: 'absolute',
                    right: 4,
                    top: 4,
                    width: 22,
                    height: 22,
                    border: 'none',
                    borderRadius: 4,
                    background: 'var(--bg-elevated)',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <X size={11} />
                </button>
              )}
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                gap: 6,
              }}
            >
              {moveSlots.map((slot, slotIdx) => {
                const slotList =
                  slot.entry && !filteredMoves.some((m) => m.macro === slot.entry?.macro)
                    ? [slot.entry, ...filteredMoves]
                    : filteredMoves;
                return (
                  <div key={slotIdx} style={{ minWidth: 0 }}>
                    <label className="field-lbl" style={{ fontSize: 10.5, marginBottom: 2 }}>
                      招式 {slotIdx + 1}
                    </label>
                    <select
                      className="input"
                      style={{ minWidth: 0, maxWidth: '100%', fontSize: 12 }}
                      value={slot.value}
                      onChange={(e) => handleMoveSlotChange(slotIdx, e.target.value)}
                    >
                      <option value="">（留空 · 自动配招）</option>
                      {slot.raw && !slot.entry && (
                        <option value={slot.raw}>{slot.raw} (原值保留)</option>
                      )}
                      {slotList.map((mv) => (
                        <option key={mv.macro} value={mv.macro}>
                          {formatMoveLabel(mv, lookups.typeByEn)}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Row 5: Expandable IVs & EVs */}
          <div
            style={{
              borderRadius: 'var(--radius-xs)',
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-rail)',
              overflow: 'hidden',
              minWidth: 0,
            }}
          >
            <button
              type="button"
              onClick={() => setShowStats((v) => !v)}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
                flexWrap: 'wrap',
                padding: '6px 9px',
                background: 'transparent',
                border: 'none',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
                fontSize: 11.5,
                fontWeight: 600,
                textAlign: 'left',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                📊 个体值 IVs (0~31) & 努力值 EVs (0~252)
              </span>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  flexWrap: 'wrap',
                }}
              >
                <span className="badge">IV: {ivSummary}</span>
                <span
                  className="badge"
                  style={{ color: evTotal > 510 ? 'var(--accent-danger)' : undefined }}
                >
                  EV: {evSummary}
                </span>
                {showStats ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              </span>
            </button>

            {showStats && (
              <div
                style={{
                  padding: '8px 9px 10px',
                  borderTop: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                {/* Quick IV / EV Preset Buttons */}
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ height: 24, fontSize: 11 }}
                    onClick={() =>
                      onChange({
                        ...mon,
                        ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
                      })
                    }
                  >
                    ⚡ 6V 满个体
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ height: 24, fontSize: 11 }}
                    onClick={() =>
                      onChange({
                        ...mon,
                        evs: { hp: 4, atk: 252, def: 0, spa: 0, spd: 0, spe: 252 },
                      })
                    }
                  >
                    ⚔️ 物攻速 252
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ height: 24, fontSize: 11 }}
                    onClick={() =>
                      onChange({
                        ...mon,
                        evs: { hp: 4, atk: 0, def: 0, spa: 252, spd: 0, spe: 252 },
                      })
                    }
                  >
                    🔮 特攻速 252
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ height: 24, fontSize: 11 }}
                    onClick={() =>
                      onChange({
                        ...mon,
                        ivs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
                        evs: undefined,
                      })
                    }
                  >
                    🧹 清零
                  </button>
                </div>

                {/* IVs 6-stat row */}
                <div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 4 }}>
                    个体值 IVs（每项 0~31）
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: 6,
                    }}
                  >
                    {STAT_META.map((st) => (
                      <div key={`iv-${st.key}`} style={{ minWidth: 0 }}>
                        <label
                          className="field-lbl"
                          style={{ fontSize: 10.5, marginBottom: 2 }}
                        >
                          {st.cn} ({st.short})
                        </label>
                        <input
                          type="number"
                          className="input mono"
                          style={{ height: 28, fontSize: 12, textAlign: 'center' }}
                          min={0}
                          max={31}
                          value={mon.ivs?.[st.key] ?? 0}
                          onChange={(e) => handleStatChange('ivs', st.key, e.target.value)}
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* EVs 6-stat row */}
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 4,
                      marginBottom: 4,
                    }}
                  >
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      努力值 EVs（每项 0~252）
                    </span>
                    <span
                      className="badge"
                      style={{
                        color:
                          evTotal > 510
                            ? 'var(--accent-danger)'
                            : evTotal > 0
                              ? 'var(--accent-jade-bright)'
                              : 'var(--text-muted)',
                      }}
                    >
                      总计 {evTotal} / 510
                    </span>
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: 6,
                    }}
                  >
                    {STAT_META.map((st) => (
                      <div key={`ev-${st.key}`} style={{ minWidth: 0 }}>
                        <label
                          className="field-lbl"
                          style={{ fontSize: 10.5, marginBottom: 2 }}
                        >
                          {st.cn} ({st.short})
                        </label>
                        <input
                          type="number"
                          className="input mono"
                          style={{ height: 28, fontSize: 12, textAlign: 'center' }}
                          min={0}
                          max={252}
                          value={mon.evs?.[st.key] ?? 0}
                          onChange={(e) => handleStatChange('evs', st.key, e.target.value)}
                        />
                      </div>
                    ))}
                  </div>
                  {evTotal > 510 && (
                    <div style={{ fontSize: 11, color: 'var(--accent-amber)', marginTop: 4 }}>
                      ⚠️ 努力值总计 {evTotal} 超过常规 510 上限（虽可编译，竞技平衡建议 ≤510）。
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const TrainerWorkshopModal: React.FC<TrainerWorkshopModalProps> = ({
  trainersCatalog,
  movesAbilities,
  speciesList,
  itemsList,
  editedTrainers,
  onSaveTrainer,
  onResetTrainer,
  onOpenSourceIde,
  onNotify,
  onClose,
}) => {
  // Split catalog into 8 custom BOSS slots & 854 vanilla trainers
  const { customTrainers, vanillaTrainers, baseByMacro } = useMemo(() => {
    const customs: EditableTrainerData[] = [];
    const vanillas: EditableTrainerData[] = [];
    const byMacro = new Map<string, EditableTrainerData>();
    for (const t of trainersCatalog.trainers) {
      byMacro.set(t.macro, t);
      if (isCustomTrainerEntry(t)) {
        customs.push(t);
      } else {
        vanillas.push(t);
      }
    }
    customs.sort((a, b) => customSlotOrder(a.macro) - customSlotOrder(b.macro));
    return { customTrainers: customs, vanillaTrainers: vanillas, baseByMacro: byMacro };
  }, [trainersCatalog.trainers]);

  // Pre-build O(1) lookup indices for species, items, moves, abilities, natures, types
  const lookups = useMemo<CatalogLookups>(() => {
    const speciesByMacro = new Map<string, SpeciesEntry>();
    const speciesByEn = new Map<string, SpeciesEntry>();
    const speciesBySlug = new Map<string, SpeciesEntry>();
    for (const sp of speciesList) {
      speciesByMacro.set(sp.macro.toUpperCase(), sp);
      if (!speciesByEn.has(sp.en.toLowerCase())) {
        speciesByEn.set(sp.en.toLowerCase(), sp);
      }
      const slug = toMacroSlug(sp.en);
      if (!speciesBySlug.has(slug)) {
        speciesBySlug.set(slug, sp);
      }
    }

    // Guarantee 16 ITEM_STUDIO_CUSTOM_* slots appear at the very top
    const customItems: RhhItemOption[] = [];
    const normalItems: RhhItemOption[] = [];
    for (const it of itemsList) {
      if (it.name.startsWith('ITEM_STUDIO_CUSTOM_')) {
        customItems.push(it);
      } else {
        normalItems.push(it);
      }
    }
    customItems.sort((a, b) => customSlotOrder(a.name) - customSlotOrder(b.name));
    const orderedItems = [...customItems, ...normalItems];
    const itemByMacro = new Map<string, RhhItemOption>();
    const itemByCompact = new Map<string, RhhItemOption>();
    for (const it of orderedItems) {
      itemByMacro.set(it.name.toUpperCase(), it);
      const compact = it.name.replace(/^ITEM_/i, '').replace(/_/g, '').toUpperCase();
      if (!itemByCompact.has(compact)) {
        itemByCompact.set(compact, it);
      }
    }

    const moveByMacro = new Map<string, MoveCatalogEntry>();
    const moveByEn = new Map<string, MoveCatalogEntry>();
    for (const mv of movesAbilities.moves) {
      moveByMacro.set(mv.macro.toUpperCase(), mv);
      if (!moveByEn.has(mv.enName.toLowerCase())) {
        moveByEn.set(mv.enName.toLowerCase(), mv);
      }
    }

    const abilityByMacro = new Map<string, AbilityCatalogEntry>();
    const abilityByEn = new Map<string, AbilityCatalogEntry>();
    const enCounts = new Map<string, number>();
    for (const ab of movesAbilities.abilities) {
      abilityByMacro.set(ab.macro.toUpperCase(), ab);
      const low = ab.enName.toLowerCase();
      enCounts.set(low, (enCounts.get(low) || 0) + 1);
      if (!abilityByEn.has(low)) {
        abilityByEn.set(low, ab);
      }
    }
    const ambiguousAbilityEnNames = new Set<string>();
    for (const [low, cnt] of enCounts.entries()) {
      if (cnt > 1) ambiguousAbilityEnNames.add(low);
    }

    const natureByEn = new Map<string, NatureCatalogEntry>();
    for (const n of movesAbilities.natures) {
      natureByEn.set(n.en.toLowerCase(), n);
    }

    const typeByEn = new Map<string, TypeCatalogEntry>();
    for (const t of movesAbilities.types) {
      typeByEn.set(t.en.toLowerCase(), t);
    }

    return {
      speciesByMacro,
      speciesByEn,
      speciesBySlug,
      orderedItems,
      itemByMacro,
      itemByCompact,
      moveByMacro,
      moveByEn,
      abilityByMacro,
      abilityByEn,
      ambiguousAbilityEnNames,
      natureByEn,
      typeByEn,
    };
  }, [speciesList, itemsList, movesAbilities]);

  const initialTrainer = useMemo(() => {
    const first = customTrainers[0] || vanillaTrainers[0];
    if (!first) return null;
    return cloneTrainer(editedTrainers[first.macro] || first);
  }, [customTrainers, vanillaTrainers, editedTrainers]);

  const [tab, setTab] = useState<'custom' | 'vanilla'>(() =>
    customTrainers.length > 0 ? 'custom' : 'vanilla'
  );
  const [vanillaSearch, setVanillaSearch] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<VanillaCategoryFilter>('all');
  const [picQuery, setPicQuery] = useState<string>('');
  const [bagItemQuery, setBagItemQuery] = useState<string>('');
  const [bagItemPick, setBagItemPick] = useState<string>('');
  const [showAllAiFlags, setShowAllAiFlags] = useState<boolean>(false);

  const [draft, setDraft] = useState<EditableTrainerData | null>(() => initialTrainer);
  const [unsaved, setUnsaved] = useState<boolean>(false);

  const monKeySeqRef = useRef<number>(100);
  const [monKeys, setMonKeys] = useState<string[]>(() =>
    (initialTrainer?.party || []).map((_, idx) => `mon_init_${idx}`)
  );
  const [expandedMonKeys, setExpandedMonKeys] = useState<Record<string, boolean>>(
    (): Record<string, boolean> =>
      initialTrainer && initialTrainer.party.length > 0 ? { mon_init_0: true } : {}
  );

  // Count modified trainers for badges
  const { editedCustomCount, editedVanillaCount } = useMemo(() => {
    let c = 0;
    let v = 0;
    for (const macro of Object.keys(editedTrainers)) {
      const base = baseByMacro.get(macro);
      if (base && isCustomTrainerEntry(base)) c++;
      else if (macro.startsWith('TRAINER_STUDIO_CUSTOM_')) c++;
      else v++;
    }
    return { editedCustomCount: c, editedVanillaCount: v };
  }, [editedTrainers, baseByMacro]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: vanillaTrainers.length,
      gym: 0,
      elite4: 0,
      rival: 0,
      boss: 0,
      other: 0,
    };
    for (const t of vanillaTrainers) {
      const cat = t.category || 'other';
      if (cat in counts) counts[cat]++;
    }
    return counts;
  }, [vanillaTrainers]);

  const filteredVanillaTrainers = useMemo(() => {
    let base = vanillaTrainers;
    if (categoryFilter === 'edited') {
      base = base.filter((t) => Boolean(editedTrainers[t.macro]));
    } else if (categoryFilter !== 'all') {
      base = base.filter((t) => (t.category || 'other') === categoryFilter);
    }

    const q = vanillaSearch.trim().toLowerCase();
    const qNoHash = q.replace(/^#/, '');

    if (!q) {
      const sorted = [...base].sort((a, b) => {
        const pa = CATEGORY_PRIORITY[a.category || 'other'] ?? 9;
        const pb = CATEGORY_PRIORITY[b.category || 'other'] ?? 9;
        return pa - pb || a.id - b.id;
      });
      return sorted.slice(0, 150);
    }

    const hits = base.filter((t) => {
      const active = editedTrainers[t.macro] || t;
      return (
        (t.cnLabel && t.cnLabel.toLowerCase().includes(q)) ||
        active.name.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        t.macro.toLowerCase().includes(q) ||
        t.trainerClass.toLowerCase().includes(q) ||
        t.pic.toLowerCase().includes(q) ||
        String(t.id) === qNoHash ||
        String(t.id).includes(qNoHash)
      );
    });

    hits.sort((a, b) => {
      const aExact =
        String(a.id) === qNoHash ||
        a.name.toLowerCase() === q ||
        (a.cnLabel && a.cnLabel.toLowerCase().includes(q))
          ? 0
          : 1;
      const bExact =
        String(b.id) === qNoHash ||
        b.name.toLowerCase() === q ||
        (b.cnLabel && b.cnLabel.toLowerCase().includes(q))
          ? 0
          : 1;
      if (aExact !== bExact) return aExact - bExact;
      const pa = CATEGORY_PRIORITY[a.category || 'other'] ?? 9;
      const pb = CATEGORY_PRIORITY[b.category || 'other'] ?? 9;
      return pa - pb || a.id - b.id;
    });

    return hits.slice(0, 150);
  }, [vanillaTrainers, categoryFilter, vanillaSearch, editedTrainers]);

  const currentDraftPic = draft?.pic || '';
  const filteredPics = useMemo(() => {
    const pics = trainersCatalog.options.pics || [];
    const q = picQuery.trim().toLowerCase();
    const hits = q ? pics.filter((p) => p.toLowerCase().includes(q)) : pics;
    if (currentDraftPic && !hits.includes(currentDraftPic)) {
      return [currentDraftPic, ...hits];
    }
    return hits;
  }, [trainersCatalog.options.pics, picQuery, currentDraftPic]);

  const filteredBagItems = useMemo(() => {
    const q = bagItemQuery.trim().toLowerCase();
    const qNoHash = q.replace(/^#/, '');
    if (!q) return lookups.orderedItems.slice(0, 80);
    return lookups.orderedItems
      .filter(
        (it) =>
          it.cn.toLowerCase().includes(q) ||
          it.name.toLowerCase().includes(q) ||
          it.name.replace(/^ITEM_/, '').replace(/_/g, ' ').toLowerCase().includes(q) ||
          String(it.id) === qNoHash
      )
      .slice(0, 80);
  }, [bagItemQuery, lookups.orderedItems]);

  const confirmDiscardUnsaved = (): boolean => {
    if (!unsaved || !draft) return true;
    return window.confirm(
      `「${draft.cnLabel || draft.name || draft.macro}」还有未保存的改动，确定放弃这些改动吗？\n（点「取消」留在当前页面，可以先点「保存训练家改动」）`
    );
  };

  const guardedClose = () => {
    if (!confirmDiscardUnsaved()) return;
    onClose();
  };

  const jumpToSourceIde = (filePath: string, searchQuery?: string) => {
    if (!confirmDiscardUnsaved()) return;
    onOpenSourceIde(filePath, searchQuery);
  };

  const loadTrainerIntoEditor = (baseEntry: EditableTrainerData, skipConfirm = false) => {
    if (!skipConfirm && draft && baseEntry.macro !== draft.macro && !confirmDiscardUnsaved()) {
      return;
    }
    const source = editedTrainers[baseEntry.macro] || baseEntry;
    const cloned = cloneTrainer(source);
    const nextKeys = cloned.party.map(() => `mon_${++monKeySeqRef.current}`);
    setDraft(cloned);
    setMonKeys(nextKeys);
    setExpandedMonKeys(nextKeys.length > 0 ? { [nextKeys[0]]: true } : {});
    setPicQuery('');
    setBagItemQuery('');
    setBagItemPick('');
    setShowAllAiFlags(false);
    setUnsaved(false);
  };

  const handleTabSwitch = (nextTab: 'custom' | 'vanilla') => {
    if (nextTab === tab) return;
    const isCurrentlyCustom = draft ? isCustomTrainerEntry(draft) : false;
    const needsLoad = (nextTab === 'custom' && !isCurrentlyCustom) || (nextTab === 'vanilla' && isCurrentlyCustom);
    if (needsLoad && !confirmDiscardUnsaved()) return;
    setTab(nextTab);
    if (nextTab === 'custom' && !isCurrentlyCustom && customTrainers[0]) {
      loadTrainerIntoEditor(customTrainers[0], true);
    } else if (nextTab === 'vanilla' && isCurrentlyCustom) {
      const firstFeatured =
        vanillaTrainers.find((t) => t.macro === 'TRAINER_ROXANNE_1') ||
        vanillaTrainers.find((t) => t.category === 'gym') ||
        vanillaTrainers[0];
      if (firstFeatured) loadTrainerIntoEditor(firstFeatured, true);
    }
  };

  const updateDraft = (updater: (prev: EditableTrainerData) => EditableTrainerData) => {
    setDraft((prev) => (prev ? updater(prev) : prev));
    setUnsaved(true);
  };

  const handleSave = () => {
    if (!draft) return;
    const trimmedName = draft.name.trim();
    if (!trimmedName) {
      onNotify('⚠️ 保存失败：训练家名称不能为空（支持中文 ≤3 字或英文 ≤10 字母）~');
      return;
    }
    const badChars = findUnsupportedGbaChars(trimmedName);
    const hasHardBadChars =
      badChars.length > 0 &&
      (isStudioChineseLoaded() || badChars.some((c) => c.charCodeAt(0) < 128));
    if (hasHardBadChars) {
      onNotify(
        `⚠️ 保存失败：训练家名称包含字库不支持的字符「${badChars.join('、')}」，请替换常用汉字或英文~`
      );
      return;
    }
    const byteLen = measureGbaByteLength(trimmedName);
    if (byteLen > 10) {
      onNotify(
        `⚠️ 保存失败：训练家名称超出 10 字节上限（当前 ${byteLen}/10 字节，中文最多 3 汉字、英文最多 10 字母），请精简后再保存~`
      );
      return;
    }
    if (draft.party.length === 0) {
      onNotify('⚠️ 保存失败：训练家至少需要携带 1 只宝可梦！');
      return;
    }

    const cleanedParty: TrainerPartyMon[] = draft.party.slice(0, 6).map((m) => {
      const cleanedMoves = m.moves
        .map((mv) => mv.trim())
        .filter(Boolean)
        .slice(0, 4);
      const hasIvs =
        m.ivs &&
        STAT_META.some((st) => typeof m.ivs?.[st.key] === 'number');
      const cleanedIvs: TrainerStatSpread | undefined = hasIvs
        ? {
            hp: clampInt(m.ivs?.hp ?? 0, 0, 31),
            atk: clampInt(m.ivs?.atk ?? 0, 0, 31),
            def: clampInt(m.ivs?.def ?? 0, 0, 31),
            spa: clampInt(m.ivs?.spa ?? 0, 0, 31),
            spd: clampInt(m.ivs?.spd ?? 0, 0, 31),
            spe: clampInt(m.ivs?.spe ?? 0, 0, 31),
          }
        : undefined;
      const evSum = sumEvs(m.evs);
      const cleanedEvs: TrainerStatSpread | undefined =
        evSum > 0
          ? {
              hp: clampInt(m.evs?.hp ?? 0, 0, 252),
              atk: clampInt(m.evs?.atk ?? 0, 0, 252),
              def: clampInt(m.evs?.def ?? 0, 0, 252),
              spa: clampInt(m.evs?.spa ?? 0, 0, 252),
              spd: clampInt(m.evs?.spd ?? 0, 0, 252),
              spe: clampInt(m.evs?.spe ?? 0, 0, 252),
            }
          : undefined;
      const out: TrainerPartyMon = {
        species: m.species.trim() || 'SPECIES_PIKACHU',
        level: clampInt(m.level || 5, 1, 100),
        moves: cleanedMoves,
      };
      if (m.item?.trim()) out.item = m.item.trim();
      if (m.ability?.trim()) out.ability = m.ability.trim();
      if (m.nature?.trim()) out.nature = m.nature.trim();
      if (m.shiny) out.shiny = true;
      if (m.teraType?.trim()) out.teraType = m.teraType.trim();
      if (cleanedIvs) out.ivs = cleanedIvs;
      if (cleanedEvs) out.evs = cleanedEvs;
      return out;
    });

    const uniqueAi = Array.from(new Set(draft.ai.map((f) => f.trim()).filter(Boolean)));
    const cleanedTrainer: EditableTrainerData = {
      id: draft.id,
      macro: draft.macro,
      name: trimmedName,
      cnLabel: draft.cnLabel,
      trainerClass: draft.trainerClass,
      pic: draft.pic,
      gender: draft.gender,
      music: draft.music,
      items: draft.items.map((x) => x.trim()).filter(Boolean).slice(0, 4),
      doubleBattle: draft.doubleBattle,
      ai: uniqueAi,
      mugshot: draft.mugshot?.trim() ? draft.mugshot.trim() : undefined,
      category: draft.category,
      party: cleanedParty,
    };

    onSaveTrainer(cleanedTrainer);
    setDraft(cloneTrainer(cleanedTrainer));
    setUnsaved(false);
    onNotify(
      `✅ 已保存「${cleanedTrainer.name}」(${cleanedTrainer.macro} · ${cleanedTrainer.party.length} 只宝可梦)！点顶部「源码合体」推送云端编译即写入游戏~`
    );
  };

  const handleResetCurrent = () => {
    if (!draft) return;
    const base = baseByMacro.get(draft.macro);
    if (!base) return;
    const confirmed = window.confirm(
      `确定撤销「${draft.cnLabel || draft.name}」(${draft.macro}) 的全部改动，恢复为初始配置吗？`
    );
    if (!confirmed) return;
    onResetTrainer(draft.macro);
    const restored = cloneTrainer(base);
    const nextKeys = restored.party.map(() => `mon_${++monKeySeqRef.current}`);
    setDraft(restored);
    setMonKeys(nextKeys);
    setExpandedMonKeys(nextKeys.length > 0 ? { [nextKeys[0]]: true } : {});
    setUnsaved(false);
    onNotify(`已恢复「${base.cnLabel || base.name}」(${base.macro}) 为默认配置。`);
  };

  const handleAddMon = () => {
    if (!draft || draft.party.length >= 6) return;
    const avgLv =
      draft.party.length > 0
        ? clampInt(
            Math.round(draft.party.reduce((s, m) => s + m.level, 0) / draft.party.length),
            5,
            100
          )
        : 50;
    const newKey = `mon_${++monKeySeqRef.current}`;
    const newMon: TrainerPartyMon = {
      species: 'SPECIES_METAGROSS',
      level: avgLv,
      ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
      moves: [],
    };
    setMonKeys((prev) => [...prev, newKey]);
    setExpandedMonKeys((prev) => ({ ...prev, [newKey]: true }));
    updateDraft((prev) => ({ ...prev, party: [...prev.party, newMon] }));
  };

  const handleRemoveMon = (idx: number) => {
    if (!draft || draft.party.length <= 1) return;
    const removedKey = monKeys[idx];
    setMonKeys((prev) => prev.filter((_, i) => i !== idx));
    if (removedKey) {
      setExpandedMonKeys((prev) => {
        const next = { ...prev };
        delete next[removedKey];
        return next;
      });
    }
    updateDraft((prev) => ({
      ...prev,
      party: prev.party.filter((_, i) => i !== idx),
    }));
  };

  const handleMoveMonOrder = (idx: number, delta: -1 | 1) => {
    if (!draft) return;
    const target = idx + delta;
    if (target < 0 || target >= draft.party.length) return;
    setMonKeys((prev) => {
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
    updateDraft((prev) => {
      const nextParty = [...prev.party];
      [nextParty[idx], nextParty[target]] = [nextParty[target], nextParty[idx]];
      return { ...prev, party: nextParty };
    });
  };

  const handleApplyAll31Ivs = () => {
    if (!draft) return;
    updateDraft((prev) => ({
      ...prev,
      party: prev.party.map((m) => ({
        ...m,
        ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
      })),
    }));
    onNotify(`⚡ 已将「${draft.name}」全队 ${draft.party.length} 只宝可梦拉满 6V (31 个体值)！记得保存~`);
  };

  const allPartyShiny = Boolean(draft && draft.party.length > 0 && draft.party.every((m) => m.shiny));

  const handleToggleAllShiny = () => {
    if (!draft) return;
    const nextShiny = !allPartyShiny;
    updateDraft((prev) => ({
      ...prev,
      party: prev.party.map((m) => ({ ...m, shiny: nextShiny })),
    }));
    onNotify(
      nextShiny
        ? `✨ 已将「${draft.name}」全队设为闪光宝可梦！记得保存~`
        : `已取消「${draft.name}」全队闪光标记。`
    );
  };

  const anyExpanded = monKeys.some((k) => Boolean(expandedMonKeys[k]));
  const handleToggleExpandAll = () => {
    if (anyExpanded) {
      setExpandedMonKeys({});
    } else {
      const next: Record<string, boolean> = {};
      for (const k of monKeys) next[k] = true;
      setExpandedMonKeys(next);
    }
  };

  const handleAddBagItem = (val: string) => {
    if (!draft || !val || draft.items.length >= 4) return;
    updateDraft((prev) => ({ ...prev, items: [...prev.items, val] }));
  };

  const handleRemoveBagItem = (idx: number) => {
    if (!draft) return;
    updateDraft((prev) => ({
      ...prev,
      items: prev.items.filter((_, i) => i !== idx),
    }));
  };

  const handleToggleAiFlag = (flag: string) => {
    if (!draft) return;
    updateDraft((prev) => {
      const exists = prev.ai.includes(flag);
      return {
        ...prev,
        ai: exists ? prev.ai.filter((f) => f !== flag) : [...prev.ai, flag],
      };
    });
  };

  const nameByteLen = draft ? measureGbaByteLength(draft.name) : 0;
  const unsupportedNameChars = draft ? findUnsupportedGbaChars(draft.name) : [];
  const chineseCharmapReady = isStudioChineseLoaded();
  const isDraftSavedEdited = Boolean(draft && editedTrainers[draft.macro]);
  const isDraftCustom = Boolean(draft && isCustomTrainerEntry(draft));

  const renderPartySummaryTag = (t: EditableTrainerData) => {
    if (!t.party || t.party.length === 0) return '空队';
    let minLv = 100;
    let maxLv = 1;
    for (const m of t.party) {
      if (m.level < minLv) minLv = m.level;
      if (m.level > maxLv) maxLv = m.level;
    }
    return minLv === maxLv
      ? `${t.party.length}只 · Lv.${minLv}`
      : `${t.party.length}只 · Lv.${minLv}~${maxLv}`;
  };

  const renderEditorPane = () => {
    if (!draft) {
      return (
        <div className="card-box" style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)' }}>
          当前目录中没有可编辑的训练家数据。
        </div>
      );
    }

    const nameOverLimit = nameByteLen > 10;
    const nameEmpty = draft.name.trim().length === 0;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
        {/* Card 1: Trainer Core Identity & Settings */}
        <div className="card-box" style={{ gap: 10, minWidth: 0 }}>
          {/* Identity Bar & Action Buttons */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <div style={{ minWidth: 0, flex: '1 1 220px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  flexWrap: 'wrap',
                  fontWeight: 700,
                  fontSize: 15,
                  wordBreak: 'break-word',
                }}
              >
                <span>
                  #{draft.id} {draft.cnLabel || draft.name}
                </span>
                {isDraftSavedEdited && (
                  <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                    已改
                  </span>
                )}
                {unsaved && (
                  <span className="badge" style={{ color: 'var(--accent-amber)' }}>
                    未保存
                  </span>
                )}
                {isDraftCustom && (
                  <span className="badge" style={{ color: 'var(--accent-amber)' }}>
                    NPC 向导可选
                  </span>
                )}
              </div>
              <div
                className="mono"
                style={{
                  fontSize: 11.5,
                  color: 'var(--text-muted)',
                  marginTop: 2,
                  wordBreak: 'break-all',
                }}
              >
                {draft.macro}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 7 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    jumpToSourceIde('src/data/trainers.party', `=== ${draft.macro} ===`)
                  }
                >
                  <Code2 size={12} /> 去源码工坊直看此训练家
                </button>
                {isDraftSavedEdited && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={handleResetCurrent}
                  >
                    <RotateCcw size={12} /> 撤销此训练家改动
                  </button>
                )}
              </div>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              style={{ flexShrink: 0 }}
              onClick={handleSave}
            >
              <CheckCircle2 size={14} /> 保存训练家改动
            </button>
          </div>

          {isDraftCustom && (
            <div
              style={{
                padding: '6px 9px',
                borderRadius: 'var(--radius-xs)',
                background: 'var(--accent-amber-soft)',
                border: '1px solid hsla(38, 92%, 56%, 0.35)',
                color: 'var(--accent-amber)',
                fontSize: 11.5,
              }}
            >
              ⭐ 原创 BOSS 槽可直接在地图编辑器「添加 NPC 向导 → 对战训练家」中选用开战，修改中英文名、立绘、AI 和全世代配队后保存即联动！
            </div>
          )}

          {/* Trainer Name with Live GBA Byte Meter & Unsupported Char Warning */}
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 6,
                marginBottom: 3,
              }}
            >
              <label className="field-lbl" style={{ marginBottom: 0 }}>
                训练家游戏内名称（中文最多 3 汉字 / 英文最多 10 字母）
              </label>
              <span
                className="badge"
                style={{
                  color:
                    nameOverLimit || nameEmpty
                      ? 'var(--accent-danger)'
                      : unsupportedNameChars.length > 0
                        ? 'var(--accent-amber)'
                        : 'var(--accent-jade-bright)',
                  borderColor:
                    nameOverLimit || nameEmpty
                      ? 'hsla(4, 78%, 58%, 0.45)'
                      : 'var(--border-subtle)',
                }}
              >
                {nameByteLen}/10 字节
              </span>
            </div>
            <input
              className="input"
              placeholder="例如：赤红 / 大吾 / Red / Boss 1"
              value={draft.name}
              onChange={(e) => updateDraft((p) => ({ ...p, name: e.target.value }))}
            />
            {nameOverLimit && (
              <div style={{ fontSize: 11, color: 'var(--accent-danger)', marginTop: 3 }}>
                ⚠️ 超出 10 字节上限（当前 {nameByteLen}/10 字节）！每个汉字占 3 字节、英文/数字占 1 字节，请精简名称~
              </div>
            )}
            {unsupportedNameChars.length > 0 && (
              <div style={{ fontSize: 11, color: 'var(--accent-amber)', marginTop: 3 }}>
                ⚠️ 发现 GBA 字库未收录字符：「{unsupportedNameChars.join('、')}」
                {!chineseCharmapReady
                  ? '（中文字库尚未载入，请确认已加载中文字库）'
                  : '，请更换常用汉字或英文以保证云端编译通过！'}
              </div>
            )}
          </div>

          {/* Core Properties Grid: Class / Pic / Gender / Music / Mugshot / Double Battle */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))',
              gap: 8,
            }}
          >
            {/* Trainer Class */}
            <div style={{ minWidth: 0 }}>
              <label className="field-lbl">训练家职业 (Class)</label>
              <select
                className="input"
                style={{ minWidth: 0, maxWidth: '100%' }}
                value={draft.trainerClass}
                onChange={(e) => updateDraft((p) => ({ ...p, trainerClass: e.target.value }))}
              >
                {!trainersCatalog.options.classes.includes(draft.trainerClass) && (
                  <option value={draft.trainerClass}>{draft.trainerClass} (原值)</option>
                )}
                {trainersCatalog.options.classes.map((cls) => (
                  <option key={cls} value={cls}>
                    {CLASS_CN[cls] ? `${CLASS_CN[cls]} · ${cls}` : cls}
                  </option>
                ))}
              </select>
            </div>

            {/* Battle Music */}
            <div style={{ minWidth: 0 }}>
              <label className="field-lbl">出场音乐 (Music)</label>
              <select
                className="input"
                style={{ minWidth: 0, maxWidth: '100%' }}
                value={draft.music}
                onChange={(e) => updateDraft((p) => ({ ...p, music: e.target.value }))}
              >
                {!trainersCatalog.options.music.includes(draft.music) && (
                  <option value={draft.music}>{draft.music} (原值)</option>
                )}
                {trainersCatalog.options.music.map((m) => (
                  <option key={m} value={m}>
                    {MUSIC_CN[m] ? `${MUSIC_CN[m]} (${m})` : m}
                  </option>
                ))}
              </select>
            </div>

            {/* Mugshot */}
            <div style={{ minWidth: 0 }}>
              <label className="field-lbl">开战特写 (Mugshot)</label>
              <select
                className="input"
                style={{ minWidth: 0, maxWidth: '100%' }}
                value={draft.mugshot || ''}
                onChange={(e) => updateDraft((p) => ({ ...p, mugshot: e.target.value }))}
              >
                {draft.mugshot && !trainersCatalog.options.mugshots.includes(draft.mugshot) && (
                  <option value={draft.mugshot}>{draft.mugshot} (原值)</option>
                )}
                {trainersCatalog.options.mugshots.map((ms) => (
                  <option key={ms || 'none'} value={ms}>
                    {MUGSHOT_LABELS[ms] ?? ms}
                  </option>
                ))}
              </select>
            </div>

            {/* Battle Sprite Pic (Search + Select) */}
            <div style={{ minWidth: 0 }}>
              <label className="field-lbl">战斗立绘 (Pic · {trainersCatalog.options.pics.length}种)</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ position: 'relative' }}>
                  <Search
                    size={11}
                    style={{ position: 'absolute', left: 7, top: 8, color: 'var(--text-muted)' }}
                  />
                  <input
                    className="input"
                    style={{
                      height: 26,
                      fontSize: 11.5,
                      paddingLeft: 22,
                      paddingRight: picQuery ? 24 : 6,
                    }}
                    placeholder="筛立绘 e.g. Red / Steven / Leader"
                    value={picQuery}
                    onChange={(e) => setPicQuery(e.target.value)}
                  />
                  {picQuery && (
                    <button
                      type="button"
                      aria-label="清空立绘筛选"
                      onClick={() => setPicQuery('')}
                      style={{
                        position: 'absolute',
                        right: 3,
                        top: 3,
                        width: 20,
                        height: 20,
                        border: 'none',
                        borderRadius: 4,
                        background: 'var(--bg-elevated)',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <X size={10} />
                    </button>
                  )}
                </div>
                <select
                  className="input"
                  style={{ minWidth: 0, maxWidth: '100%' }}
                  value={draft.pic}
                  onChange={(e) => updateDraft((p) => ({ ...p, pic: e.target.value }))}
                >
                  {filteredPics.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Gender */}
            <div style={{ minWidth: 0 }}>
              <label className="field-lbl">训练家性别 (Gender)</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${draft.gender === 'Male' ? 'active' : ''}`}
                  style={{ height: 31 }}
                  onClick={() => updateDraft((p) => ({ ...p, gender: 'Male' }))}
                >
                  ♂ 男性
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${draft.gender === 'Female' ? 'active' : ''}`}
                  style={{ height: 31 }}
                  onClick={() => updateDraft((p) => ({ ...p, gender: 'Female' }))}
                >
                  ♀ 女性
                </button>
              </div>
            </div>

            {/* Single / Double Battle */}
            <div style={{ minWidth: 0 }}>
              <label className="field-lbl">对战赛制 (Battle Mode)</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${!draft.doubleBattle ? 'active' : ''}`}
                  style={{ height: 31 }}
                  onClick={() => updateDraft((p) => ({ ...p, doubleBattle: false }))}
                >
                  单打
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${draft.doubleBattle ? 'active' : ''}`}
                  style={{ height: 31 }}
                  onClick={() => updateDraft((p) => ({ ...p, doubleBattle: true }))}
                >
                  ⚔️ 双打
                </button>
              </div>
              {draft.doubleBattle && draft.party.length < 2 && (
                <div style={{ fontSize: 10.5, color: 'var(--accent-amber)', marginTop: 3 }}>
                  ⚠️ 双打建议队伍至少 2 只宝可梦
                </div>
              )}
            </div>
          </div>

          {/* AI Configuration Block */}
          <div
            style={{
              padding: 8,
              borderRadius: 'var(--radius-xs)',
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
              minWidth: 0,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 6,
              }}
            >
              <span style={{ fontWeight: 600, fontSize: 12 }}>
                🧠 AI 智能配置{' '}
                <span className="badge" style={{ marginLeft: 4 }}>
                  已选 {draft.ai.length} 项
                </span>
              </span>
              <button
                type="button"
                className="btn btn-sm"
                style={{ height: 24, fontSize: 11 }}
                onClick={() => setShowAllAiFlags((v) => !v)}
              >
                {showAllAiFlags
                  ? '收起详细 AI 旗标'
                  : `展开全部 ${trainersCatalog.options.aiFlags.length} 项 AI 旗标`}
              </button>
            </div>

            {/* 3 Quick AI Presets */}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {AI_PRESETS.map((preset) => {
                const isActive = sameFlagList(draft.ai, preset.flags);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`btn btn-sm ${isActive ? 'active' : ''}`}
                    style={{ height: 'auto', minHeight: 28, padding: '4px 9px', whiteSpace: 'normal', textAlign: 'left' }}
                    onClick={() => updateDraft((p) => ({ ...p, ai: [...preset.flags] }))}
                  >
                    <Shield size={12} style={{ flexShrink: 0 }} />
                    <span>
                      {preset.label}{' '}
                      <span style={{ opacity: 0.72, fontSize: 10.5 }}>({preset.desc})</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Active AI Flags Chips */}
            {draft.ai.length > 0 ? (
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                {draft.ai.map((flag) => (
                  <span
                    key={flag}
                    className="badge"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '2px 6px',
                      color: 'var(--accent-jade-bright)',
                      borderColor: 'hsla(156, 68%, 48%, 0.35)',
                    }}
                  >
                    {AI_FLAG_CN[flag] ? `${AI_FLAG_CN[flag]} · ${flag}` : flag}
                    <button
                      type="button"
                      aria-label={`移除 AI 旗标 ${flag}`}
                      onClick={() => handleToggleAiFlag(flag)}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'inherit',
                        cursor: 'pointer',
                        padding: 0,
                        display: 'inline-flex',
                        alignItems: 'center',
                      }}
                    >
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                未选 AI 旗标（游戏将使用最基础随机出招，建议至少点选「普通 AI」或「高难竞技 AI」）。
              </div>
            )}

            {/* All AI Flags Checkboxes */}
            {showAllAiFlags && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
                  gap: 5,
                  paddingTop: 6,
                  borderTop: '1px solid var(--border-subtle)',
                  maxHeight: 220,
                  overflowY: 'auto',
                }}
              >
                {trainersCatalog.options.aiFlags.map((flag) => {
                  const checked = draft.ai.includes(flag);
                  return (
                    <label
                      key={flag}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '4px 6px',
                        borderRadius: 4,
                        background: checked ? 'var(--bg-active)' : 'var(--bg-input)',
                        border: `1px solid ${checked ? 'hsla(156, 68%, 48%, 0.4)' : 'var(--border-subtle)'}`,
                        fontSize: 11,
                        cursor: 'pointer',
                        minWidth: 0,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleAiFlag(flag)}
                        style={{ flexShrink: 0 }}
                      />
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                        title={`${AI_FLAG_CN[flag] || ''} (${flag})`}
                      >
                        {AI_FLAG_CN[flag] ? `${AI_FLAG_CN[flag]} · ${flag}` : flag}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* Trainer Bag Healing Items (Max 4) */}
          <div
            style={{
              padding: 8,
              borderRadius: 'var(--radius-xs)',
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
              minWidth: 0,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 6,
              }}
            >
              <span style={{ fontWeight: 600, fontSize: 12 }}>
                💊 战斗携带回复道具（训练家背包 · {draft.items.length}/4）
              </span>
              {draft.items.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ height: 22, fontSize: 10.5, padding: '0 6px' }}
                  onClick={() => updateDraft((p) => ({ ...p, items: [] }))}
                >
                  清空全部
                </button>
              )}
            </div>

            {/* Active Bag Items */}
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
              {draft.items.length === 0 ? (
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  未携带回复道具（战斗中不会自动吃药）
                </span>
              ) : (
                draft.items.map((itemRaw, idx) => {
                  const resolved = resolveItemOption(itemRaw, lookups);
                  const display = resolved
                    ? `${resolved.cn} (${itemRaw.replace(/^ITEM_/, '')})`
                    : itemRaw;
                  return (
                    <span
                      key={`${itemRaw}-${idx}`}
                      className="badge"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '2px 7px',
                        color: 'var(--text-primary)',
                        borderColor: 'var(--border-strong)',
                      }}
                    >
                      #{idx + 1} {display}
                      <button
                        type="button"
                        aria-label={`移除道具 ${display}`}
                        onClick={() => handleRemoveBagItem(idx)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--accent-danger)',
                          cursor: 'pointer',
                          padding: 0,
                          display: 'inline-flex',
                          alignItems: 'center',
                        }}
                      >
                        <X size={11} />
                      </button>
                    </span>
                  );
                })
              )}
            </div>

            {/* Quick Add Buttons */}
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {QUICK_HEAL_ITEMS.map((qi) => (
                <button
                  key={qi.value}
                  type="button"
                  className="btn btn-sm"
                  style={{ height: 24, fontSize: 11 }}
                  disabled={draft.items.length >= 4}
                  onClick={() => handleAddBagItem(qi.value)}
                >
                  + {qi.label}
                </button>
              ))}
            </div>

            {/* Custom Item Adder */}
            {draft.items.length < 4 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  className="input"
                  style={{ flex: '1 1 115px', minWidth: 0, height: 27, fontSize: 11.5 }}
                  placeholder="搜其他道具..."
                  value={bagItemQuery}
                  onChange={(e) => setBagItemQuery(e.target.value)}
                />
                <select
                  className="input"
                  style={{ flex: '1 1 155px', minWidth: 0, maxWidth: '100%', height: 27, fontSize: 11.5 }}
                  value={bagItemPick}
                  onChange={(e) => setBagItemPick(e.target.value)}
                >
                  <option value="">选择更多道具加入背包...</option>
                  {filteredBagItems.map((it) => (
                    <option key={it.name} value={it.name}>
                      {formatItemLabel(it)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ height: 27, flexShrink: 0 }}
                  disabled={!bagItemPick}
                  onClick={() => {
                    if (bagItemPick) {
                      handleAddBagItem(bagItemPick);
                      setBagItemPick('');
                    }
                  }}
                >
                  <Plus size={12} /> 加入
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Card 2: 1~6 Pokémon Party Editor */}
        <div className="card-box" style={{ gap: 10, minWidth: 0 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 700, fontSize: 14 }}>
                ⚔️ 宝可梦出战队伍 ({draft.party.length}/6)
              </span>
              <span className="badge" style={{ color: 'var(--accent-sky)' }}>
                {renderPartySummaryTag(draft)}
              </span>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={draft.party.length >= 6}
                onClick={handleAddMon}
              >
                <Plus size={13} /> 添加宝可梦 (最多6只)
              </button>
              <button type="button" className="btn btn-sm" onClick={handleApplyAll31Ivs}>
                <Zap size={12} /> 全队拉满 31 个体值
              </button>
              <button
                type="button"
                className={`btn btn-sm ${allPartyShiny ? 'btn-amber' : ''}`}
                onClick={handleToggleAllShiny}
              >
                <Sparkles size={12} /> {allPartyShiny ? '取消全队闪光' : '全队闪光'}
              </button>
              <button type="button" className="btn btn-sm" onClick={handleToggleExpandAll}>
                {anyExpanded ? '折叠全部' : '展开全部'}
              </button>
            </div>
          </div>

          {/* Party Mon Cards */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
            {draft.party.map((mon, idx) => {
              const mKey = monKeys[idx] || `fallback_${idx}`;
              return (
                <PartyMonCard
                  key={mKey}
                  index={idx}
                  total={draft.party.length}
                  mon={mon}
                  expanded={Boolean(expandedMonKeys[mKey])}
                  speciesList={speciesList}
                  movesAbilities={movesAbilities}
                  lookups={lookups}
                  onToggleExpand={() =>
                    setExpandedMonKeys((prev) => ({ ...prev, [mKey]: !prev[mKey] }))
                  }
                  onChange={(nextMon) =>
                    updateDraft((prev) => ({
                      ...prev,
                      party: prev.party.map((old, i) => (i === idx ? nextMon : old)),
                    }))
                  }
                  onMoveOrder={(delta) => handleMoveMonOrder(idx, delta)}
                  onRemove={() => handleRemoveMon(idx)}
                />
              );
            })}
          </div>

          {/* Bottom Save Convenience Bar (Great for Mobile) */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
              paddingTop: 6,
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              {unsaved
                ? '⚠️ 当前训练家有未保存改动，记得点击右侧保存按钮！'
                : '💡 修改完队伍后点保存，再点顶栏「源码合体」推送即可云端编译生效。'}
            </span>
            <button type="button" className="btn btn-primary" onClick={handleSave}>
              <CheckCircle2 size={14} /> 保存训练家改动
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="modal-overlay" onClick={guardedClose}>
      <div
        className="modal-window"
        style={{ width: 'min(1120px, 100%)', maxHeight: '94vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="panel-head" style={{ minHeight: 46, padding: '6px 14px', flexShrink: 0 }}>
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              color: 'var(--text-primary)',
              fontSize: 14,
              minWidth: 0,
              flex: 1,
              flexWrap: 'wrap',
            }}
          >
            <Swords size={17} color="var(--accent-jade-bright)" style={{ flexShrink: 0 }} />
            <span>训练家 & 馆主 / BOSS 配队工坊 · {customTrainers.length} 原创槽 + {vanillaTrainers.length} 原版训练家</span>
            {editedCustomCount + editedVanillaCount > 0 && (
              <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                已改 {editedCustomCount + editedVanillaCount} 名
              </span>
            )}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-icon"
            onClick={guardedClose}
            aria-label="关闭"
            style={{ flexShrink: 0 }}
          >
            <X size={15} />
          </button>
        </div>

        {/* 2-Tab Switcher Bar */}
        <div
          style={{
            padding: '8px 14px',
            borderBottom: '1px solid var(--border-default)',
            background: 'var(--bg-rail)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'custom' ? 'active' : ''}`}
              onClick={() => handleTabSwitch('custom')}
            >
              <Crown size={13} /> ⭐ 原创 BOSS / 训练家槽 ({customTrainers.length})
              {editedCustomCount > 0 && (
                <span className="badge" style={{ marginLeft: 2, color: 'var(--accent-amber)' }}>
                  {editedCustomCount}
                </span>
              )}
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'vanilla' ? 'active' : ''}`}
              onClick={() => handleTabSwitch('vanilla')}
            >
              <Trophy size={13} /> 🏆 原版训练家魔改 ({vanillaTrainers.length})
              {editedVanillaCount > 0 && (
                <span className="badge" style={{ marginLeft: 2, color: 'var(--accent-jade-bright)' }}>
                  {editedVanillaCount}
                </span>
              )}
            </button>
          </div>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => jumpToSourceIde('src/data/trainers.party')}
          >
            <Code2 size={13} /> 源码查看 trainers.party
          </button>
        </div>

        {/* Main Scrollable Body */}
        <div className="panel-body">
          {tab === 'custom' ? (
            <div className="art-studio-layout">
              {/* Left Column: 8 Custom BOSS / Trainer Slots */}
              <div className="card-box art-studio-picker" style={{ gap: 8, minWidth: 0 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 4,
                  }}
                >
                  <span style={{ fontWeight: 600, fontSize: 13 }}>
                    原创 BOSS / 训练家槽 ({customTrainers.length})
                  </span>
                  <span className="badge" style={{ color: 'var(--accent-amber)' }}>
                    NPC向导开战
                  </span>
                </div>
                <div
                  style={{
                    fontSize: 11,
                    color: 'var(--text-secondary)',
                    padding: '5px 7px',
                    borderRadius: 5,
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  可直接在「添加 NPC 向导」选用开战！支持中英文名（≤10字节）与 1~9 世代自由配队。
                </div>
                <div className="art-studio-picker-list">
                  {customTrainers.map((entry) => {
                    const effective = editedTrainers[entry.macro] || entry;
                    const isEdited = Boolean(editedTrainers[entry.macro]);
                    const slotNum = customSlotOrder(entry.macro);
                    return (
                      <button
                        key={entry.macro}
                        type="button"
                        className={`map-tree-btn ${draft?.macro === entry.macro ? 'active' : ''}`}
                        onClick={() => loadTrainerIntoEditor(entry)}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              color: 'var(--accent-amber)',
                              fontWeight: 600,
                            }}
                          >
                            ★ #{slotNum} {effective.name}
                          </div>
                          <div
                            style={{
                              fontSize: 10.5,
                              color: 'var(--text-muted)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {effective.pic} · {renderPartySummaryTag(effective)}
                          </div>
                        </div>
                        {isEdited && (
                          <span
                            className="badge"
                            style={{ color: 'var(--accent-jade-bright)', flexShrink: 0 }}
                          >
                            已改
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {renderEditorPane()}
            </div>
          ) : (
            <div className="art-studio-layout">
              {/* Left Column: Searchable & Categorized 854 Vanilla Trainers */}
              <div className="card-box art-studio-picker" style={{ gap: 8, minWidth: 0 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 4,
                  }}
                >
                  <span style={{ fontWeight: 600, fontSize: 13 }}>
                    原版训练家 ({vanillaTrainers.length})
                  </span>
                  <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                    {vanillaSearch.trim()
                      ? `匹配 ${filteredVanillaTrainers.length} 名`
                      : `显示 ${filteredVanillaTrainers.length} 名`}
                  </span>
                </div>

                {/* Search Input with Enter-to-Select & Clear Button */}
                <div style={{ position: 'relative' }}>
                  <Search
                    size={13}
                    style={{ position: 'absolute', left: 8, top: 9, color: 'var(--text-muted)' }}
                  />
                  <input
                    className="input"
                    style={{ paddingLeft: 26, paddingRight: vanillaSearch ? 28 : 8 }}
                    placeholder="搜 杜鹃 / 米可利 / 大吾 / 小遥 / 赤红 / #265"
                    value={vanillaSearch}
                    onChange={(e) => setVanillaSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && filteredVanillaTrainers.length > 0) {
                        loadTrainerIntoEditor(filteredVanillaTrainers[0]);
                      }
                    }}
                  />
                  {vanillaSearch && (
                    <button
                      type="button"
                      aria-label="清空训练家搜索"
                      onClick={() => setVanillaSearch('')}
                      style={{
                        position: 'absolute',
                        right: 4,
                        top: 4,
                        width: 22,
                        height: 22,
                        border: 'none',
                        borderRadius: 4,
                        background: 'var(--bg-elevated)',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                {/* Quick Category Filter Pills */}
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {(
                    [
                      { id: 'all', label: `全部 (${categoryCounts.all})` },
                      { id: 'gym', label: `道馆馆主 (${categoryCounts.gym})` },
                      { id: 'elite4', label: `四天王&冠军 (${categoryCounts.elite4})` },
                      { id: 'rival', label: `劲敌 (${categoryCounts.rival})` },
                      { id: 'boss', label: `反派/传奇BOSS (${categoryCounts.boss})` },
                      { id: 'other', label: `其他 (${categoryCounts.other})` },
                    ] as { id: VanillaCategoryFilter; label: string }[]
                  ).map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      className={`btn btn-sm ${categoryFilter === pill.id ? 'active' : ''}`}
                      style={{ height: 22, fontSize: 10.5, padding: '0 6px' }}
                      onClick={() => setCategoryFilter(pill.id)}
                    >
                      {pill.label}
                    </button>
                  ))}
                  {editedVanillaCount > 0 && (
                    <button
                      type="button"
                      className={`btn btn-sm ${categoryFilter === 'edited' ? 'active' : ''}`}
                      style={{
                        height: 22,
                        fontSize: 10.5,
                        padding: '0 6px',
                        color: categoryFilter === 'edited' ? undefined : 'var(--accent-jade-bright)',
                      }}
                      onClick={() => setCategoryFilter('edited')}
                    >
                      已改 ({editedVanillaCount})
                    </button>
                  )}
                </div>

                {/* Vanilla Trainers List */}
                <div className="art-studio-picker-list">
                  {filteredVanillaTrainers.map((entry) => {
                    const effective = editedTrainers[entry.macro] || entry;
                    const isEdited = Boolean(editedTrainers[entry.macro]);
                    const catMeta = CATEGORY_BADGE_META[entry.category || 'other'];
                    return (
                      <button
                        key={entry.macro}
                        type="button"
                        className={`map-tree-btn ${draft?.macro === entry.macro ? 'active' : ''}`}
                        onClick={() => loadTrainerIntoEditor(entry)}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={entry.cnLabel || `${entry.name} (${entry.macro})`}
                          >
                            #{entry.id}{' '}
                            {entry.cnLabel ? (
                              <span>{entry.cnLabel}</span>
                            ) : (
                              <span>
                                {effective.name}{' '}
                                <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                                  {effective.trainerClass}
                                </span>
                              </span>
                            )}
                          </div>
                          <div
                            style={{
                              fontSize: 10.5,
                              color: 'var(--text-muted)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {effective.name} · {renderPartySummaryTag(effective)}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                          {entry.category && entry.category !== 'other' && (
                            <span
                              className="badge"
                              style={{ color: catMeta.color, fontSize: 9.5, padding: '0 4px' }}
                            >
                              {catMeta.label}
                            </span>
                          )}
                          {isEdited && (
                            <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                              已改
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                  {filteredVanillaTrainers.length === 0 && (
                    <div
                      style={{
                        padding: 14,
                        textAlign: 'center',
                        fontSize: 12,
                        color: 'var(--text-muted)',
                      }}
                    >
                      未找到「{vanillaSearch}」，换个中文名（如杜鹃/大吾/赤红）、英文名、宏名或编号试试~
                    </div>
                  )}
                </div>
              </div>

              {renderEditorPane()}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
