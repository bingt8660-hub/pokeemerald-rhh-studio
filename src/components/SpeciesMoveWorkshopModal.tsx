import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Crown,
  Dna,
  Flame,
  Plus,
  RotateCcw,
  Search,
  Shield,
  Sparkles,
  Sprout,
  Swords,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type {
  AbilityCatalogEntry,
  EditableMovePatch,
  EditableSpeciesPatch,
  EvolutionMethodKind,
  MoveCatalogEntry,
  MovesAbilitiesCatalog,
  RhhItemOption,
  SpeciesBaseRecord,
  SpeciesDataCatalog,
  SpeciesEntry,
  SpeciesEvolutionEntry,
} from '../rom/types';

export interface SpeciesMoveWorkshopModalProps {
  speciesList: SpeciesEntry[];
  speciesData: SpeciesDataCatalog;
  movesAbilities: MovesAbilitiesCatalog;
  itemsList: RhhItemOption[];
  starters: [string, string, string];
  startersDirty: boolean;
  editedSpecies: Record<string, EditableSpeciesPatch>;
  editedMoves: Record<string, EditableMovePatch>;
  onSaveStarters: (next: [string, string, string]) => void;
  onSaveSpeciesEdit: (edit: EditableSpeciesPatch) => void;
  onResetSpeciesEdit: (speciesMacro: string) => void;
  onSaveMoveEdit: (edit: EditableMovePatch) => void;
  onResetMoveEdit: (moveMacro: string) => void;
  onOpenSourceIde: (filePath: string, searchQuery?: string) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

type WorkshopTab = 'starters' | 'species' | 'moves';
type SpeciesListFilter = 'all' | 'edited' | 'trade';
type MoveCategoryValue = 'Physical' | 'Special' | 'Status';
type MoveListFilter = 'all' | MoveCategoryValue | 'edited';

interface TypeDisplayMeta {
  macro: string;
  en: string;
  cn: string;
  color: string;
}

const STANDARD_TYPES: TypeDisplayMeta[] = [
  { macro: 'TYPE_NORMAL', en: 'Normal', cn: '一般', color: '#9DA099' },
  { macro: 'TYPE_FIRE', en: 'Fire', cn: '火', color: '#F08030' },
  { macro: 'TYPE_WATER', en: 'Water', cn: '水', color: '#5698F5' },
  { macro: 'TYPE_ELECTRIC', en: 'Electric', cn: '电', color: '#F2C94C' },
  { macro: 'TYPE_GRASS', en: 'Grass', cn: '草', color: '#5BC05A' },
  { macro: 'TYPE_ICE', en: 'Ice', cn: '冰', color: '#72D3DB' },
  { macro: 'TYPE_FIGHTING', en: 'Fighting', cn: '格斗', color: '#D9534F' },
  { macro: 'TYPE_POISON', en: 'Poison', cn: '毒', color: '#B364C9' },
  { macro: 'TYPE_GROUND', en: 'Ground', cn: '地面', color: '#D8B063' },
  { macro: 'TYPE_FLYING', en: 'Flying', cn: '飞行', color: '#8FA8F8' },
  { macro: 'TYPE_PSYCHIC', en: 'Psychic', cn: '超能力', color: '#F46B96' },
  { macro: 'TYPE_BUG', en: 'Bug', cn: '虫', color: '#A2BA32' },
  { macro: 'TYPE_ROCK', en: 'Rock', cn: '岩石', color: '#BFA961' },
  { macro: 'TYPE_GHOST', en: 'Ghost', cn: '幽灵', color: '#876EB8' },
  { macro: 'TYPE_DRAGON', en: 'Dragon', cn: '龙', color: '#7B6EF6' },
  { macro: 'TYPE_DARK', en: 'Dark', cn: '恶', color: '#8C7263' },
  { macro: 'TYPE_STEEL', en: 'Steel', cn: '钢', color: '#9EB0C2' },
  { macro: 'TYPE_FAIRY', en: 'Fairy', cn: '妖精', color: '#EC95B8' },
];

const TYPE_BY_MACRO = new Map<string, TypeDisplayMeta>(
  STANDARD_TYPES.map((t) => [t.macro, t])
);

const TYPE_BY_EN_LOWER = new Map<string, TypeDisplayMeta>(
  STANDARD_TYPES.map((t) => [t.en.toLowerCase(), t])
);

const BASE_STAT_LABELS: { short: string; cn: string; field: string }[] = [
  { short: 'HP', cn: 'HP', field: 'baseHP' },
  { short: 'Atk', cn: '物攻', field: 'baseAttack' },
  { short: 'Def', cn: '物防', field: 'baseDefense' },
  { short: 'SpA', cn: '特攻', field: 'baseSpAttack' },
  { short: 'SpD', cn: '特防', field: 'baseSpDefense' },
  { short: 'Spe', cn: '速度', field: 'baseSpeed' },
];

const MOVE_CAT_META: Record<MoveCategoryValue, { cn: string; color: string; short: string }> = {
  Physical: { cn: '物理', color: '#F08030', short: '物攻' },
  Special: { cn: '特殊', color: '#5698F5', short: '特攻' },
  Status: { cn: '变化', color: '#9BA8A5', short: '变化' },
};

const STARTER_SLOT_META: {
  idx: 0 | 1 | 2;
  title: string;
  macro: string;
  accent: string;
  ballLabel: string;
}[] = [
  {
    idx: 0,
    title: '左球（草系位）',
    macro: 'GRASS_STARTER',
    accent: '#5BC05A',
    ballLabel: 'Slot 1 · 左精灵球',
  },
  {
    idx: 1,
    title: '中球（火系位）',
    macro: 'FIRE_STARTER',
    accent: '#F08030',
    ballLabel: 'Slot 2 · 中精灵球',
  },
  {
    idx: 2,
    title: '右球（水系位）',
    macro: 'WATER_STARTER',
    accent: '#5698F5',
    ballLabel: 'Slot 3 · 右精灵球',
  },
];

const STARTER_PRESETS: {
  id: string;
  label: string;
  starters: [string, string, string];
}[] = [
  {
    id: 'hoenn',
    label: '🌿 原版丰缘（木守宫 / 火稚鸡 / 水跃鱼）',
    starters: ['SPECIES_TREECKO', 'SPECIES_TORCHIC', 'SPECIES_MUDKIP'],
  },
  {
    id: 'kanto',
    label: '🔥 关都经典（妙蛙种子 / 小火龙 / 杰尼龟）',
    starters: ['SPECIES_BULBASAUR', 'SPECIES_CHARMANDER', 'SPECIES_SQUIRTLE'],
  },
  {
    id: 'kalos',
    label: '🐸 卡洛斯人气（哈力栗 / 火狐狸 / 呱呱泡蛙）',
    starters: ['SPECIES_CHESPIN', 'SPECIES_FENNEKIN', 'SPECIES_FROAKIE'],
  },
  {
    id: 'paldea',
    label: '🐱 帕底亚御三家（新叶喵 / 呆火鳄 / 润水鸭）',
    starters: ['SPECIES_SPRIGATITO', 'SPECIES_FUECOCO', 'SPECIES_QUAXLY'],
  },
  {
    id: 'pseudo',
    label: '🐉 准神霸主（迷你龙 / 幼基拉斯 / 铁哑铃）',
    starters: ['SPECIES_DRATINI', 'SPECIES_LARVITAR', 'SPECIES_BELDUM'],
  },
  {
    id: 'dream',
    label: '⚡ 梦幻开局（皮卡丘 / 伊布 / 利欧路）',
    starters: ['SPECIES_PIKACHU', 'SPECIES_EEVEE', 'SPECIES_RIOLU'],
  },
];

const LIST_PAGE_STEP = 250;

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function typeEnToMacro(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'TYPE_NORMAL';
  if (/^TYPE_[A-Z0-9_]+$/.test(trimmed)) return trimmed;
  const known = TYPE_BY_EN_LOWER.get(trimmed.toLowerCase());
  if (known) return known.macro;
  return `TYPE_${trimmed.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;
}

function getTypeDisplay(typeMacroOrEn: string): TypeDisplayMeta {
  const macro = typeEnToMacro(typeMacroOrEn);
  const found = TYPE_BY_MACRO.get(macro);
  if (found) return found;
  if (macro === 'TYPE_MYSTERY') {
    return { macro: 'TYPE_MYSTERY', en: 'Mystery', cn: '神秘', color: '#68A090' };
  }
  const en = macro.replace(/^TYPE_/, '');
  return { macro, en, cn: en, color: '#8A9895' };
}

function normalizeMoveCategory(raw: string | undefined): MoveCategoryValue {
  if (raw === 'Physical' || raw === 'Special' || raw === 'Status') return raw;
  return 'Physical';
}

function getStatBarColor(val: number): string {
  if (val < 50) return '#E05B5B';
  if (val < 75) return '#F09B42';
  if (val < 95) return '#E4C948';
  if (val < 120) return '#42C97E';
  if (val < 150) return '#39C2D6';
  return '#749BFF';
}

function sumStats(stats: readonly [number, number, number, number, number, number]): number {
  return stats[0] + stats[1] + stats[2] + stats[3] + stats[4] + stats[5];
}

function scaleStatsToTargetBst(
  base: readonly [number, number, number, number, number, number],
  targetBst: number
): [number, number, number, number, number, number] {
  const total = sumStats(base);
  if (total <= 0) return [100, 100, 100, 100, 100, 100];
  const raw = base.map((v) => (v / total) * targetBst);
  const res = raw.map((v) => clampInt(v, 1, 255)) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  let cur = sumStats(res);
  let safety = 0;
  while (cur < targetBst && safety < 1600) {
    safety++;
    let bestIdx = -1;
    let bestDeficit = -Infinity;
    for (let i = 0; i < 6; i++) {
      if (res[i] >= 255) continue;
      const deficit = raw[i] - res[i];
      if (deficit > bestDeficit) {
        bestDeficit = deficit;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    res[bestIdx] += 1;
    cur += 1;
  }
  while (cur > targetBst && safety < 1600) {
    safety++;
    let bestIdx = -1;
    let bestSurplus = -Infinity;
    for (let i = 0; i < 6; i++) {
      if (res[i] <= 1) continue;
      const surplus = res[i] - raw[i];
      if (surplus > bestSurplus) {
        bestSurplus = surplus;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    res[bestIdx] -= 1;
    cur -= 1;
  }
  return res;
}

function prettyMacroName(macro: string, prefix: string): string {
  return macro
    .replace(new RegExp(`^${prefix}`), '')
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
    .join(' ');
}

function isValidItemMacro(val: unknown): val is string {
  return typeof val === 'string' && /^ITEM_[A-Z0-9_]+$/.test(val) && val !== 'ITEM_NONE';
}

function isValidSpeciesMacro(val: unknown): val is string {
  return typeof val === 'string' && /^SPECIES_[A-Z0-9_]+$/.test(val) && val !== 'SPECIES_NONE';
}

function cloneEvolution(ev: SpeciesEvolutionEntry): SpeciesEvolutionEntry {
  const copy: SpeciesEvolutionEntry = {
    method: ev.method,
    param: ev.param,
    target: ev.target,
  };
  if (ev.raw) copy.raw = ev.raw;
  return copy;
}

function sameEvolutionList(a: SpeciesEvolutionEntry[], b: SpeciesEvolutionEntry[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (
      a[i].method !== b[i].method ||
      a[i].param !== b[i].param ||
      a[i].target !== b[i].target ||
      (a[i].raw || '') !== (b[i].raw || '')
    ) {
      return false;
    }
  }
  return true;
}

function sameLearnset(a: [number, string][], b: [number, string][]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i][0] !== b[i][0] || a[i][1] !== b[i][1]) return false;
  }
  return true;
}

function formatItemLabel(it: RhhItemOption): string {
  const shortEn = it.name.replace(/^ITEM_/, '').replace(/_/g, ' ');
  if (it.name.startsWith('ITEM_STUDIO_CUSTOM_')) {
    return `⭐ ${it.cn} [${it.name}]`;
  }
  return `${it.cn} (${shortEn})`;
}

function formatAbilityName(
  macro: string,
  abilityByMacro: Map<string, AbilityCatalogEntry>
): string {
  if (!macro || macro === 'ABILITY_NONE') return '无 (None)';
  const found = abilityByMacro.get(macro);
  if (found) {
    return found.cn ? `${found.cn} · ${found.enName}` : found.enName;
  }
  return prettyMacroName(macro, 'ABILITY_');
}

interface SpeciesDraftState {
  speciesMacro: string;
  stats: [number, number, number, number, number, number];
  types: [string, string];
  abilities: [string, string, string];
  catchRate: number;
  expYield: number;
  evolutions: SpeciesEvolutionEntry[];
  learnset: [number, string][];
}

interface MoveDraftState {
  moveMacro: string;
  power: number;
  accuracy: number | null; // null = keep vanilla accuracy untouched
  pp: number;
  type: string; // TYPE_*
  category: MoveCategoryValue;
}

function buildSpeciesDraft(
  macro: string,
  base: SpeciesBaseRecord,
  patch?: EditableSpeciesPatch
): SpeciesDraftState {
  const stats = patch?.stats ?? base.stats;
  const types = patch?.types ?? base.types;
  const abilities = patch?.abilities ?? base.abilities;
  const evos = patch?.evolutions ?? base.evolutions;
  const learnset = patch?.learnset ?? base.learnset;
  return {
    speciesMacro: macro,
    stats: [stats[0], stats[1], stats[2], stats[3], stats[4], stats[5]],
    types: [types[0] || 'TYPE_NORMAL', types[1] || types[0] || 'TYPE_NORMAL'],
    abilities: [
      abilities[0] || 'ABILITY_NONE',
      abilities[1] || 'ABILITY_NONE',
      abilities[2] || 'ABILITY_NONE',
    ],
    catchRate: patch?.catchRate ?? base.catchRate,
    expYield: patch?.expYield ?? base.expYield,
    evolutions: evos.map(cloneEvolution),
    learnset: learnset.map(([lv, mv]) => [lv, mv] as [number, string]),
  };
}

function buildMoveDraft(base: MoveCatalogEntry, patch?: EditableMovePatch): MoveDraftState {
  return {
    moveMacro: base.macro,
    power: patch?.power ?? base.power,
    accuracy: typeof patch?.accuracy === 'number' ? patch.accuracy : null,
    pp: patch?.pp ?? base.pp,
    type: patch?.type ? typeEnToMacro(patch.type) : typeEnToMacro(base.type),
    category: patch?.category ?? normalizeMoveCategory(base.category),
  };
}

/* ==================== Small UI Subcomponents ==================== */

const TypeBadge: React.FC<{ type: string; compact?: boolean }> = ({ type, compact }) => {
  const meta = getTypeDisplay(type);
  return (
    <span
      className="badge"
      style={{
        background: `${meta.color}22`,
        borderColor: `${meta.color}66`,
        color: meta.color,
        fontWeight: 700,
        fontSize: compact ? 10 : 11,
        padding: compact ? '0 5px' : '1px 7px',
        gap: 4,
        flexShrink: 0,
      }}
    >
      <span
        style={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: meta.color,
          display: 'inline-block',
          flexShrink: 0,
        }}
      />
      {meta.cn}
    </span>
  );
};

interface StarterSlotCardProps {
  slotMeta: (typeof STARTER_SLOT_META)[number];
  selectedMacro: string;
  speciesList: SpeciesEntry[];
  speciesByMacro: Map<string, SpeciesEntry>;
  speciesData: SpeciesDataCatalog;
  editedSpecies: Record<string, EditableSpeciesPatch>;
  abilityByMacro: Map<string, AbilityCatalogEntry>;
  onSelect: (macro: string) => void;
  onJumpToSpeciesEditor: (macro: string) => void;
}

const StarterSlotCard: React.FC<StarterSlotCardProps> = ({
  slotMeta,
  selectedMacro,
  speciesList,
  speciesByMacro,
  speciesData,
  editedSpecies,
  abilityByMacro,
  onSelect,
  onJumpToSpeciesEditor,
}) => {
  const [query, setQuery] = useState<string>('');
  const selectedEntry = speciesByMacro.get(selectedMacro) || null;
  const baseRec = speciesData.species[selectedMacro] || null;
  const patch = editedSpecies[selectedMacro];

  const effectiveStats = patch?.stats ?? baseRec?.stats ?? null;
  const effectiveTypes = patch?.types ?? baseRec?.types ?? null;
  const effectiveAbilities = patch?.abilities ?? baseRec?.abilities ?? null;
  const bst = effectiveStats ? sumStats(effectiveStats) : null;

  const filteredSpecies = useMemo(() => {
    const q = query.trim().toLowerCase();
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
    if (selectedEntry && !hits.some((sp) => sp.macro === selectedEntry.macro)) {
      return [selectedEntry, ...hits];
    }
    return hits;
  }, [query, speciesList, selectedEntry]);

  const distinctTypes = useMemo(() => {
    if (!effectiveTypes) return [];
    const t1 = effectiveTypes[0];
    const t2 = effectiveTypes[1];
    return t2 && t2 !== t1 ? [t1, t2] : [t1];
  }, [effectiveTypes]);

  return (
    <div
      className="card-box"
      style={{
        borderColor: `${slotMeta.accent}55`,
        background: `linear-gradient(180deg, ${slotMeta.accent}12 0%, var(--bg-elevated) 72px)`,
        gap: 9,
        minWidth: 0,
      }}
    >
      {/* Slot Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
          <span
            style={{
              width: 12,
              height: 12,
              borderRadius: '50%',
              background: slotMeta.accent,
              boxShadow: `0 0 0 3px ${slotMeta.accent}33`,
              flexShrink: 0,
            }}
          />
          <span style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text-primary)' }}>
            {slotMeta.title}
          </span>
        </div>
        <span className="badge" style={{ color: slotMeta.accent, borderColor: `${slotMeta.accent}44` }}>
          {slotMeta.macro}
        </span>
      </div>

      {/* Independent Search + Full 1,573 Species Dropdown */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 }}>
        <div style={{ position: 'relative', minWidth: 0 }}>
          <Search
            size={12}
            style={{ position: 'absolute', left: 8, top: 9, color: 'var(--text-muted)' }}
          />
          <input
            className="input"
            style={{ paddingLeft: 25, paddingRight: query ? 26 : 8, minWidth: 0 }}
            placeholder="搜中文 / 英文 / #编号 / 宏名 (回车直选)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && filteredSpecies.length > 0) {
                onSelect(filteredSpecies[0].macro);
              }
            }}
          />
          {query && (
            <button
              type="button"
              aria-label={`清空${slotMeta.title}搜索`}
              onClick={() => setQuery('')}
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
          value={selectedMacro}
          onChange={(e) => onSelect(e.target.value)}
        >
          {!selectedEntry && (
            <option value={selectedMacro}>{selectedMacro} (当前值)</option>
          )}
          {filteredSpecies.map((sp) => (
            <option key={sp.macro} value={sp.macro}>
              #{sp.id} {sp.cn} · {sp.en}
            </option>
          ))}
        </select>
        {query.trim() && (
          <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
            匹配 {filteredSpecies.length} / {speciesList.length} 种宝可梦
          </div>
        )}
      </div>

      {/* Live Preview Box */}
      <div
        style={{
          padding: '8px 9px',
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
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontWeight: 700,
                fontSize: 14,
                color: 'var(--text-primary)',
                wordBreak: 'break-word',
              }}
            >
              {selectedEntry ? `${selectedEntry.cn}` : prettyMacroName(selectedMacro, 'SPECIES_')}
              {selectedEntry && (
                <span
                  style={{
                    fontWeight: 500,
                    fontSize: 11.5,
                    color: 'var(--text-secondary)',
                    marginLeft: 5,
                  }}
                >
                  {selectedEntry.en}
                </span>
              )}
            </div>
            <div
              className="mono"
              style={{ fontSize: 10.5, color: 'var(--text-muted)', wordBreak: 'break-all' }}
            >
              {selectedEntry ? `#${selectedEntry.id} · ` : ''}
              {selectedMacro}
            </div>
          </div>

          {bst !== null && (
            <span
              className="badge"
              style={{
                color: bst >= 500 ? 'var(--accent-amber)' : 'var(--accent-jade-bright)',
                borderColor:
                  bst >= 500 ? 'hsla(38, 92%, 56%, 0.4)' : 'hsla(156, 68%, 48%, 0.35)',
                fontWeight: 700,
                fontSize: 11.5,
                flexShrink: 0,
              }}
            >
              BST {bst}
            </span>
          )}
        </div>

        {/* Types */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>属性:</span>
          {distinctTypes.length > 0 ? (
            distinctTypes.map((t) => <TypeBadge key={t} type={t} compact />)
          ) : (
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>暂无数值词条</span>
          )}
          {patch && (
            <span className="badge" style={{ color: 'var(--accent-jade-bright)', fontSize: 10 }}>
              数值已魔改
            </span>
          )}
        </div>

        {/* Mini 6-stat grid */}
        {effectiveStats && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
              gap: 3,
              textAlign: 'center',
            }}
          >
            {BASE_STAT_LABELS.map((st, idx) => (
              <div
                key={st.short}
                style={{
                  padding: '3px 2px',
                  borderRadius: 4,
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                  minWidth: 0,
                }}
              >
                <div style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>{st.cn}</div>
                <div
                  className="mono"
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: getStatBarColor(effectiveStats[idx]),
                  }}
                >
                  {effectiveStats[idx]}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 3 Abilities Preview */}
        {effectiveAbilities && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11 }}>
            <div style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>特性预览（普通1 / 普通2 / 梦特）</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {effectiveAbilities.map((ab, idx) => {
                const isNone = !ab || ab === 'ABILITY_NONE';
                return (
                  <span
                    key={`${idx}_${ab}`}
                    className="badge"
                    style={{
                      fontFamily: 'var(--font-sans)',
                      fontSize: 10.5,
                      color:
                        idx === 2
                          ? isNone
                            ? 'var(--text-muted)'
                            : 'var(--accent-amber)'
                          : isNone
                            ? 'var(--text-muted)'
                            : 'var(--text-primary)',
                      maxWidth: '100%',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={formatAbilityName(ab, abilityByMacro)}
                  >
                    {idx === 2 ? '梦: ' : `${idx + 1}: `}
                    {formatAbilityName(ab, abilityByMacro)}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {baseRec && (
          <button
            type="button"
            className="btn btn-sm"
            style={{ width: '100%', marginTop: 2, fontSize: 11.5 }}
            onClick={() => onJumpToSpeciesEditor(selectedMacro)}
          >
            <Dna size={12} /> 去数值工坊微调此宝可梦
          </button>
        )}
      </div>
    </div>
  );
};

interface EvolutionRuleRowProps {
  index: number;
  evo: SpeciesEvolutionEntry;
  speciesList: SpeciesEntry[];
  speciesByMacro: Map<string, SpeciesEntry>;
  orderedItems: RhhItemOption[];
  itemByMacro: Map<string, RhhItemOption>;
  onChange: (next: SpeciesEvolutionEntry) => void;
  onRemove: () => void;
}

const EvolutionRuleRow: React.FC<EvolutionRuleRowProps> = ({
  index,
  evo,
  speciesList,
  speciesByMacro,
  orderedItems,
  itemByMacro,
  onChange,
  onRemove,
}) => {
  const [targetQuery, setTargetQuery] = useState<string>('');
  const [itemQuery, setItemQuery] = useState<string>('');

  const targetEntry = speciesByMacro.get(evo.target) || null;
  const currentItemMacro =
    typeof evo.param === 'string' && evo.param.startsWith('ITEM_') ? evo.param : '';
  const currentItem = currentItemMacro ? itemByMacro.get(currentItemMacro) || null : null;

  const filteredTargets = useMemo(() => {
    const q = targetQuery.trim().toLowerCase();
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
    if (targetEntry && !hits.some((sp) => sp.macro === targetEntry.macro)) {
      return [targetEntry, ...hits];
    }
    return hits;
  }, [targetQuery, speciesList, targetEntry]);

  const filteredItems = useMemo(() => {
    const q = itemQuery.trim().toLowerCase();
    const qNoHash = q.replace(/^#/, '');
    const hits = q
      ? orderedItems.filter(
          (it) =>
            it.cn.toLowerCase().includes(q) ||
            it.name.toLowerCase().includes(q) ||
            it.name.replace(/^ITEM_/, '').replace(/_/g, ' ').toLowerCase().includes(q) ||
            String(it.id) === qNoHash
        )
      : orderedItems;
    if (currentItem && !hits.some((it) => it.name === currentItem.name)) {
      return [currentItem, ...hits];
    }
    return hits;
  }, [itemQuery, orderedItems, currentItem]);

  const summaryText = useMemo(() => {
    const targetName = targetEntry
      ? `${targetEntry.cn} (${targetEntry.en})`
      : evo.target || '未选择目标';
    if (evo.method === 'level') return `升至 Lv.${Number(evo.param) || 16} → ${targetName}`;
    if (evo.method === 'item') {
      const itName = currentItem ? currentItem.cn : String(evo.param || '道具');
      return `使用「${itName}」→ ${targetName}`;
    }
    if (evo.method === 'friendship') return `亲密度达标升级 → ${targetName}`;
    if (evo.method === 'trade') {
      return currentItem
        ? `通讯交换（携带 ${currentItem.cn}）→ ${targetName}`
        : `通讯交换 → ${targetName}`;
    }
    return `原版特殊进化 → ${targetName}`;
  }, [evo.method, evo.param, evo.target, targetEntry, currentItem]);

  const handleMethodChange = (nextMethod: EvolutionMethodKind) => {
    if (nextMethod === evo.method) return;
    if (nextMethod === 'level') {
      const prevNum = typeof evo.param === 'number' && evo.param >= 1 && evo.param <= 100 ? evo.param : 36;
      onChange({ method: 'level', param: prevNum, target: evo.target });
    } else if (nextMethod === 'item') {
      const nextItem = isValidItemMacro(evo.param) ? evo.param : 'ITEM_FIRE_STONE';
      onChange({ method: 'item', param: nextItem, target: evo.target });
    } else if (nextMethod === 'friendship') {
      onChange({ method: 'friendship', param: 0, target: evo.target });
    } else if (nextMethod === 'trade') {
      const heldItem = isValidItemMacro(evo.param) ? evo.param : 0;
      onChange({ method: 'trade', param: heldItem, target: evo.target });
    } else {
      onChange({ ...evo, method: 'other' });
    }
  };

  return (
    <div
      style={{
        padding: 9,
        borderRadius: 'var(--radius-sm)',
        background: 'var(--bg-surface)',
        border: `1px solid ${
          evo.method === 'trade'
            ? 'hsla(38, 92%, 56%, 0.45)'
            : evo.method === 'other'
              ? 'hsla(199, 86%, 58%, 0.35)'
              : 'var(--border-default)'
        }`,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        minWidth: 0,
      }}
    >
      {/* Top Row: Branch Index + Summary + Delete */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          flexWrap: 'wrap',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            minWidth: 0,
            flex: '1 1 180px',
            flexWrap: 'wrap',
          }}
        >
          <span className="badge" style={{ fontWeight: 700, color: 'var(--accent-jade-bright)' }}>
            分支 #{index + 1}
          </span>
          {evo.method === 'trade' && (
            <span className="badge" style={{ color: 'var(--accent-amber)' }}>
              ⚠️ 需联机通讯
            </span>
          )}
          {evo.method === 'other' && (
            <span className="badge" style={{ color: 'var(--accent-sky)' }}>
              原版特殊条件
            </span>
          )}
          <span
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--text-primary)',
              wordBreak: 'break-word',
            }}
          >
            {summaryText}
          </span>
        </div>

        <button
          type="button"
          className="btn btn-sm btn-danger"
          style={{ height: 25, padding: '0 7px', fontSize: 11, flexShrink: 0 }}
          onClick={onRemove}
        >
          <Trash2 size={11} /> 删除
        </button>
      </div>

      {/* Special Raw Macro Preservation Display */}
      {evo.method === 'other' && (
        <div
          style={{
            padding: '6px 8px',
            borderRadius: 'var(--radius-xs)',
            background: 'hsla(199, 86%, 58%, 0.08)',
            border: '1px solid hsla(199, 86%, 58%, 0.3)',
            fontSize: 11,
            color: 'var(--text-secondary)',
            display: 'flex',
            flexDirection: 'column',
            gap: 3,
            minWidth: 0,
          }}
        >
          <div>原版特殊进化宏已完整保留；如需单机简化，请在下方将进化方式改为标准 4 类之一：</div>
          {evo.raw && (
            <code
              className="mono"
              style={{
                fontSize: 10.5,
                color: 'var(--accent-sky)',
                wordBreak: 'break-all',
              }}
            >
              {evo.raw}
            </code>
          )}
        </div>
      )}

      {/* Controls Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))',
          gap: 8,
        }}
      >
        {/* Method */}
        <div style={{ minWidth: 0 }}>
          <label className="field-lbl">进化方式</label>
          <select
            className="input"
            style={{ minWidth: 0, maxWidth: '100%' }}
            value={evo.method}
            onChange={(e) => handleMethodChange(e.target.value as EvolutionMethodKind)}
          >
            <option value="level">等级进化 (level)</option>
            <option value="item">道具进化 (item)</option>
            <option value="friendship">亲密度进化 (friendship)</option>
            <option value="trade">通讯进化 (trade)</option>
            {evo.method === 'other' && (
              <option value="other">原版特殊进化 (other · 保留原式)</option>
            )}
          </select>
        </div>

        {/* Parameter */}
        <div style={{ minWidth: 0 }}>
          {evo.method === 'level' && (
            <>
              <label className="field-lbl">进化等级 (1~100)</label>
              <input
                type="number"
                className="input mono"
                min={1}
                max={100}
                value={typeof evo.param === 'number' ? evo.param : 16}
                onChange={(e) =>
                  onChange({
                    method: 'level',
                    param: clampInt(parseInt(e.target.value, 10) || 1, 1, 100),
                    target: evo.target,
                  })
                }
              />
            </>
          )}

          {evo.method === 'item' && (
            <>
              <label className="field-lbl">使用进化道具（含进化石 & 16 原创神器）</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ position: 'relative' }}>
                  <Search
                    size={11}
                    style={{ position: 'absolute', left: 7, top: 7, color: 'var(--text-muted)' }}
                  />
                  <input
                    className="input"
                    style={{
                      height: 25,
                      fontSize: 11.5,
                      paddingLeft: 22,
                      paddingRight: itemQuery ? 24 : 6,
                    }}
                    placeholder="搜 雷之石 / 金属膜 / 原创道具"
                    value={itemQuery}
                    onChange={(e) => setItemQuery(e.target.value)}
                  />
                  {itemQuery && (
                    <button
                      type="button"
                      aria-label="清空道具搜索"
                      onClick={() => setItemQuery('')}
                      style={{
                        position: 'absolute',
                        right: 3,
                        top: 2,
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
                  value={currentItemMacro}
                  onChange={(e) =>
                    onChange({
                      method: 'item',
                      param: e.target.value,
                      target: evo.target,
                    })
                  }
                >
                  {!currentItem && currentItemMacro && (
                    <option value={currentItemMacro}>{currentItemMacro}</option>
                  )}
                  {filteredItems.map((it) => (
                    <option key={it.name} value={it.name}>
                      {formatItemLabel(it)}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {evo.method === 'friendship' && (
            <>
              <label className="field-lbl">进化参数</label>
              <div
                style={{
                  minHeight: 31,
                  padding: '5px 8px',
                  borderRadius: 'var(--radius-xs)',
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 11.5,
                  color: 'var(--text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                ❤️ 亲密度达标升级触发（无需参数）
              </div>
            </>
          )}

          {evo.method === 'trade' && (
            <>
              <label className="field-lbl">通讯时携带道具（可选，留空为纯通讯）</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ position: 'relative' }}>
                  <Search
                    size={11}
                    style={{ position: 'absolute', left: 7, top: 7, color: 'var(--text-muted)' }}
                  />
                  <input
                    className="input"
                    style={{
                      height: 25,
                      fontSize: 11.5,
                      paddingLeft: 22,
                      paddingRight: itemQuery ? 24 : 6,
                    }}
                    placeholder="搜 金属膜 / 王者之证 / 原创道具"
                    value={itemQuery}
                    onChange={(e) => setItemQuery(e.target.value)}
                  />
                  {itemQuery && (
                    <button
                      type="button"
                      aria-label="清空通讯道具搜索"
                      onClick={() => setItemQuery('')}
                      style={{
                        position: 'absolute',
                        right: 3,
                        top: 2,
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
                  value={currentItemMacro}
                  onChange={(e) =>
                    onChange({
                      method: 'trade',
                      param: e.target.value || 0,
                      target: evo.target,
                    })
                  }
                >
                  <option value="">无携带道具（直接通讯进化）</option>
                  {!currentItem && currentItemMacro && (
                    <option value={currentItemMacro}>{currentItemMacro}</option>
                  )}
                  {filteredItems.map((it) => (
                    <option key={it.name} value={it.name}>
                      {formatItemLabel(it)}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {evo.method === 'other' && (
            <>
              <label className="field-lbl">进化参数</label>
              <div
                style={{
                  minHeight: 31,
                  padding: '5px 8px',
                  borderRadius: 'var(--radius-xs)',
                  background: 'var(--bg-input)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 11.5,
                  color: 'var(--text-muted)',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                保持原版宏定义（改选左侧方式即可改写）
              </div>
            </>
          )}
        </div>

        {/* Target Species */}
        <div style={{ minWidth: 0 }}>
          <label className="field-lbl">进化目标宝可梦</label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ position: 'relative' }}>
              <Search
                size={11}
                style={{ position: 'absolute', left: 7, top: 7, color: 'var(--text-muted)' }}
              />
              <input
                className="input"
                style={{
                  height: 25,
                  fontSize: 11.5,
                  paddingLeft: 22,
                  paddingRight: targetQuery ? 24 : 6,
                }}
                placeholder="搜目标中文 / 英文 / #编号"
                disabled={evo.method === 'other'}
                value={targetQuery}
                onChange={(e) => setTargetQuery(e.target.value)}
              />
              {targetQuery && (
                <button
                  type="button"
                  aria-label="清空目标物种搜索"
                  onClick={() => setTargetQuery('')}
                  style={{
                    position: 'absolute',
                    right: 3,
                    top: 2,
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
              disabled={evo.method === 'other'}
              value={evo.target}
              onChange={(e) =>
                onChange({
                  ...evo,
                  target: e.target.value,
                  raw: undefined,
                })
              }
            >
              {!targetEntry && evo.target && <option value={evo.target}>{evo.target}</option>}
              {filteredTargets.map((sp) => (
                <option key={sp.macro} value={sp.macro}>
                  #{sp.id} {sp.cn} · {sp.en}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ==================== Main Modal Component ==================== */

export const SpeciesMoveWorkshopModal: React.FC<SpeciesMoveWorkshopModalProps> = ({
  speciesList,
  speciesData,
  movesAbilities,
  itemsList,
  starters,
  startersDirty,
  editedSpecies,
  editedMoves,
  onSaveStarters,
  onSaveSpeciesEdit,
  onResetSpeciesEdit,
  onSaveMoveEdit,
  onResetMoveEdit,
  onOpenSourceIde,
  onNotify,
  onClose,
}) => {
  const [tab, setTab] = useState<WorkshopTab>('starters');

  // ==================== Lookups & Catalog Normalization ====================
  const speciesByMacro = useMemo(() => {
    const m = new Map<string, SpeciesEntry>();
    for (const sp of speciesList) m.set(sp.macro, sp);
    return m;
  }, [speciesList]);

  const editableSpeciesList = useMemo(() => {
    const out: SpeciesEntry[] = [];
    const seen = new Set<string>();
    for (const sp of speciesList) {
      if (speciesData.species[sp.macro]) {
        out.push(sp);
        seen.add(sp.macro);
      }
    }
    for (const macro of Object.keys(speciesData.species)) {
      if (!seen.has(macro)) {
        const pretty = prettyMacroName(macro, 'SPECIES_');
        out.push({ id: 0, macro, cn: pretty, en: pretty });
      }
    }
    return out;
  }, [speciesList, speciesData]);

  const orderedItems = useMemo(() => {
    const custom: RhhItemOption[] = [];
    const regular: RhhItemOption[] = [];
    for (const it of itemsList) {
      if (it.name === 'ITEM_NONE') continue;
      if (it.name.startsWith('ITEM_STUDIO_CUSTOM_')) custom.push(it);
      else regular.push(it);
    }
    return [...custom, ...regular];
  }, [itemsList]);

  const itemByMacro = useMemo(() => {
    const m = new Map<string, RhhItemOption>();
    for (const it of itemsList) m.set(it.name, it);
    return m;
  }, [itemsList]);

  const abilityByMacro = useMemo(() => {
    const m = new Map<string, AbilityCatalogEntry>();
    for (const ab of movesAbilities.abilities) m.set(ab.macro, ab);
    return m;
  }, [movesAbilities.abilities]);

  const moveByMacro = useMemo(() => {
    const m = new Map<string, MoveCatalogEntry>();
    for (const mv of movesAbilities.moves) m.set(mv.macro, mv);
    return m;
  }, [movesAbilities.moves]);

  // ==================== Tab 1: Starters State ====================
  const [starterDraft, setStarterDraft] = useState<[string, string, string]>(() => [
    starters?.[0] || 'SPECIES_TREECKO',
    starters?.[1] || 'SPECIES_TORCHIC',
    starters?.[2] || 'SPECIES_MUDKIP',
  ]);
  const [starterUnsaved, setStarterUnsaved] = useState<boolean>(false);

  // ==================== Tab 2: Species Editor State ====================
  const initialSpeciesMacro = useMemo(() => {
    if (speciesData.species['SPECIES_TREECKO']) return 'SPECIES_TREECKO';
    if (speciesData.species['SPECIES_BULBASAUR']) return 'SPECIES_BULBASAUR';
    return editableSpeciesList[0]?.macro || '';
  }, [speciesData.species, editableSpeciesList]);

  const evoKeySeqRef = useRef<number>(1);
  const learnKeySeqRef = useRef<number>(1);

  const [selectedSpeciesMacro, setSelectedSpeciesMacro] = useState<string>(initialSpeciesMacro);
  const [speciesDraft, setSpeciesDraft] = useState<SpeciesDraftState | null>(() => {
    if (!initialSpeciesMacro) return null;
    const base = speciesData.species[initialSpeciesMacro];
    if (!base) return null;
    return buildSpeciesDraft(initialSpeciesMacro, base, editedSpecies[initialSpeciesMacro]);
  });
  const [evoKeys, setEvoKeys] = useState<string[]>(() =>
    speciesDraft ? speciesDraft.evolutions.map((_, i) => `evo_init_${i}`) : []
  );
  const [learnsetKeys, setLearnsetKeys] = useState<string[]>(() =>
    speciesDraft ? speciesDraft.learnset.map((_, i) => `ls_init_${i}`) : []
  );
  const [speciesUnsaved, setSpeciesUnsaved] = useState<boolean>(false);
  const [speciesSearch, setSpeciesSearch] = useState<string>('');
  const [speciesFilter, setSpeciesFilter] = useState<SpeciesListFilter>('all');
  const [speciesVisibleLimit, setSpeciesVisibleLimit] = useState<number>(LIST_PAGE_STEP);
  const [abilitySearch, setAbilitySearch] = useState<string>('');
  const [learnsetExpanded, setLearnsetExpanded] = useState<boolean>(true);
  const [addMoveLevel, setAddMoveLevel] = useState<number>(1);
  const [addMoveSearch, setAddMoveSearch] = useState<string>('');
  const [addMoveMacro, setAddMoveMacro] = useState<string>(
    () => movesAbilities.moves[0]?.macro || 'MOVE_TACKLE'
  );

  // ==================== Tab 3: Moves Editor State ====================
  const initialMoveMacro = useMemo(() => {
    const fl = movesAbilities.moves.find((m) => m.macro === 'MOVE_FLAMETHROWER');
    return fl?.macro || movesAbilities.moves[0]?.macro || '';
  }, [movesAbilities.moves]);

  const [selectedMoveMacro, setSelectedMoveMacro] = useState<string>(initialMoveMacro);
  const [moveDraft, setMoveDraft] = useState<MoveDraftState | null>(() => {
    if (!initialMoveMacro) return null;
    const base = moveByMacro.get(initialMoveMacro);
    if (!base) return null;
    return buildMoveDraft(base, editedMoves[initialMoveMacro]);
  });
  const [moveUnsaved, setMoveUnsaved] = useState<boolean>(false);
  const [moveSearch, setMoveSearch] = useState<string>('');
  const [moveCategoryFilter, setMoveCategoryFilter] = useState<MoveListFilter>('all');
  const [moveTypeFilter, setMoveTypeFilter] = useState<string>('all');
  const [moveVisibleLimit, setMoveVisibleLimit] = useState<number>(LIST_PAGE_STEP);

  // ==================== Unsaved Guard Helpers ====================
  const hasAnyUnsaved = starterUnsaved || speciesUnsaved || moveUnsaved;

  const isActiveTabUnsaved = (currentTab: WorkshopTab): boolean => {
    if (currentTab === 'starters') return starterUnsaved;
    if (currentTab === 'species') return speciesUnsaved;
    return moveUnsaved;
  };

  const loadSpeciesIntoEditor = (macro: string, skipConfirm = false) => {
    if (!macro) return;
    if (!skipConfirm && macro === selectedSpeciesMacro) return;
    if (
      !skipConfirm &&
      speciesUnsaved &&
      !window.confirm('当前宝可梦还有未保存的修改草稿，切换宝可梦会丢失这些未保存内容，确定继续吗？')
    ) {
      return;
    }
    const base = speciesData.species[macro];
    if (!base) return;
    const nextDraft = buildSpeciesDraft(macro, base, editedSpecies[macro]);
    setSelectedSpeciesMacro(macro);
    setSpeciesDraft(nextDraft);
    setEvoKeys(nextDraft.evolutions.map(() => `evo_${++evoKeySeqRef.current}`));
    setLearnsetKeys(nextDraft.learnset.map(() => `ls_${++learnKeySeqRef.current}`));
    setAbilitySearch('');
    setSpeciesUnsaved(false);
  };

  const loadMoveIntoEditor = (macro: string, skipConfirm = false) => {
    if (!macro) return;
    if (!skipConfirm && macro === selectedMoveMacro) return;
    if (
      !skipConfirm &&
      moveUnsaved &&
      !window.confirm('当前招式还有未保存的修改草稿，切换招式会丢失这些未保存内容，确定继续吗？')
    ) {
      return;
    }
    const base = moveByMacro.get(macro);
    if (!base) return;
    setSelectedMoveMacro(macro);
    setMoveDraft(buildMoveDraft(base, editedMoves[macro]));
    setMoveUnsaved(false);
  };

  const discardActiveTabDraft = (currentTab: WorkshopTab) => {
    if (currentTab === 'starters') {
      setStarterDraft([
        starters?.[0] || 'SPECIES_TREECKO',
        starters?.[1] || 'SPECIES_TORCHIC',
        starters?.[2] || 'SPECIES_MUDKIP',
      ]);
      setStarterUnsaved(false);
    } else if (currentTab === 'species' && selectedSpeciesMacro) {
      loadSpeciesIntoEditor(selectedSpeciesMacro, true);
    } else if (currentTab === 'moves' && selectedMoveMacro) {
      loadMoveIntoEditor(selectedMoveMacro, true);
    }
  };

  const handleTabSwitch = (nextTab: WorkshopTab) => {
    if (nextTab === tab) return;
    if (isActiveTabUnsaved(tab)) {
      const ok = window.confirm(
        '当前标签页还有未保存的草稿，切换标签页将放弃未保存改动，确定继续吗？'
      );
      if (!ok) return;
      discardActiveTabDraft(tab);
    }
    setTab(nextTab);
  };

  const handleJumpStarterToSpecies = (macro: string) => {
    if (!speciesData.species[macro]) return;
    if (starterUnsaved) {
      const ok = window.confirm(
        '开局御三家还有未保存草稿，切换到宝可梦数值页将放弃未保存的御三家草稿，确定继续吗？'
      );
      if (!ok) return;
      discardActiveTabDraft('starters');
    }
    setTab('species');
    loadSpeciesIntoEditor(macro, true);
  };

  const jumpToSourceIde = (filePath: string, searchQuery?: string) => {
    if (hasAnyUnsaved) {
      const ok = window.confirm(
        '当前还有未保存的工坊草稿，跳转到源码工坊不会自动保存这些改动，确定继续前往吗？'
      );
      if (!ok) return;
    }
    onOpenSourceIde(filePath, searchQuery);
  };

  const guardedClose = () => {
    if (hasAnyUnsaved) {
      const ok = window.confirm(
        '当前还有未保存的修改草稿，直接关闭工坊会丢失未保存内容，确定关闭吗？'
      );
      if (!ok) return;
    }
    onClose();
  };

  // ==================== Counts & Filtered Lists ====================
  const editedSpeciesCount = useMemo(() => Object.keys(editedSpecies).length, [editedSpecies]);
  const editedMovesCount = useMemo(() => Object.keys(editedMoves).length, [editedMoves]);

  const tradeEvoSpeciesMacros = useMemo(() => {
    const s = new Set<string>();
    for (const [macro, rec] of Object.entries(speciesData.species)) {
      const effectiveEvos = editedSpecies[macro]?.evolutions ?? rec.evolutions;
      if (effectiveEvos.some((e) => e.method === 'trade')) {
        s.add(macro);
      }
    }
    return s;
  }, [speciesData.species, editedSpecies]);

  const filteredSpeciesList = useMemo(() => {
    const q = speciesSearch.trim().toLowerCase();
    const qNoHash = q.replace(/^#/, '');
    return editableSpeciesList.filter((sp) => {
      if (speciesFilter === 'edited' && !editedSpecies[sp.macro]) return false;
      if (speciesFilter === 'trade' && !tradeEvoSpeciesMacros.has(sp.macro)) return false;
      if (!q) return true;
      return (
        sp.cn.toLowerCase().includes(q) ||
        sp.en.toLowerCase().includes(q) ||
        sp.macro.toLowerCase().includes(q) ||
        (sp.id > 0 && String(sp.id) === qNoHash)
      );
    });
  }, [editableSpeciesList, speciesSearch, speciesFilter, editedSpecies, tradeEvoSpeciesMacros]);

  const visibleSpeciesList = useMemo(
    () => filteredSpeciesList.slice(0, speciesVisibleLimit),
    [filteredSpeciesList, speciesVisibleLimit]
  );

  const filteredAbilities = useMemo(() => {
    const q = abilitySearch.trim().toLowerCase();
    if (!q) return movesAbilities.abilities;
    return movesAbilities.abilities.filter(
      (ab) =>
        (ab.cn && ab.cn.toLowerCase().includes(q)) ||
        ab.enName.toLowerCase().includes(q) ||
        ab.macro.toLowerCase().includes(q)
    );
  }, [abilitySearch, movesAbilities.abilities]);

  const filteredAddLearnsetMoves = useMemo(() => {
    const q = addMoveSearch.trim().toLowerCase();
    if (!q) return movesAbilities.moves;
    return movesAbilities.moves.filter((mv) => {
      const typeMeta = getTypeDisplay(mv.type);
      return (
        (mv.cn && mv.cn.toLowerCase().includes(q)) ||
        mv.enName.toLowerCase().includes(q) ||
        mv.macro.toLowerCase().includes(q) ||
        typeMeta.cn.includes(q) ||
        typeMeta.en.toLowerCase().includes(q)
      );
    });
  }, [addMoveSearch, movesAbilities.moves]);

  const filteredMovesList = useMemo(() => {
    const q = moveSearch.trim().toLowerCase();
    return movesAbilities.moves.filter((mv) => {
      const patch = editedMoves[mv.macro];
      const effCat = patch?.category ?? normalizeMoveCategory(mv.category);
      const effTypeMacro = patch?.type ? typeEnToMacro(patch.type) : typeEnToMacro(mv.type);

      if (moveCategoryFilter === 'edited' && !patch) return false;
      if (
        moveCategoryFilter !== 'all' &&
        moveCategoryFilter !== 'edited' &&
        effCat !== moveCategoryFilter
      ) {
        return false;
      }
      if (moveTypeFilter !== 'all' && effTypeMacro !== moveTypeFilter) return false;
      if (!q) return true;
      const typeMeta = getTypeDisplay(effTypeMacro);
      return (
        (mv.cn && mv.cn.toLowerCase().includes(q)) ||
        mv.enName.toLowerCase().includes(q) ||
        mv.macro.toLowerCase().includes(q) ||
        typeMeta.cn.includes(q) ||
        typeMeta.en.toLowerCase().includes(q)
      );
    });
  }, [movesAbilities.moves, editedMoves, moveSearch, moveCategoryFilter, moveTypeFilter]);

  const visibleMovesList = useMemo(
    () => filteredMovesList.slice(0, moveVisibleLimit),
    [filteredMovesList, moveVisibleLimit]
  );

  // ==================== Tab 1 Actions ====================
  const handleSelectStarter = (slotIdx: 0 | 1 | 2, macro: string) => {
    setStarterDraft((prev) => {
      const next: [string, string, string] = [prev[0], prev[1], prev[2]];
      next[slotIdx] = macro;
      return next;
    });
    setStarterUnsaved(true);
  };

  const handleApplyStarterPreset = (preset: (typeof STARTER_PRESETS)[number]) => {
    setStarterDraft([preset.starters[0], preset.starters[1], preset.starters[2]]);
    setStarterUnsaved(true);
    onNotify(`✨ 已套用套餐「${preset.label}」，点底部「保存开局御三家改动」即可锁定！`);
  };

  const handleSaveStarters = () => {
    if (
      !isValidSpeciesMacro(starterDraft[0]) ||
      !isValidSpeciesMacro(starterDraft[1]) ||
      !isValidSpeciesMacro(starterDraft[2])
    ) {
      onNotify('⚠️ 保存失败：3 个御三家槽位均须选择合法的宝可梦！');
      return;
    }
    const next: [string, string, string] = [starterDraft[0], starterDraft[1], starterDraft[2]];
    onSaveStarters(next);
    setStarterUnsaved(false);
    const names = next.map((m) => speciesByMacro.get(m)?.cn || prettyMacroName(m, 'SPECIES_'));
    onNotify(
      `✅ 已保存开局御三家（${names.join(' / ')}）！点顶栏「源码合体」推送即可写入 src/starter_choose.c~`
    );
  };

  // ==================== Tab 2 Actions ====================
  const updateSpeciesDraft = (updater: (prev: SpeciesDraftState) => SpeciesDraftState) => {
    setSpeciesDraft((prev) => (prev ? updater(prev) : prev));
    setSpeciesUnsaved(true);
  };

  const currentSpeciesBase = selectedSpeciesMacro
    ? speciesData.species[selectedSpeciesMacro] || null
    : null;
  const currentSpeciesEntry = selectedSpeciesMacro
    ? speciesByMacro.get(selectedSpeciesMacro) || null
    : null;

  const handleBuffStats15 = () => {
    if (!speciesDraft) return;
    updateSpeciesDraft((prev) => ({
      ...prev,
      stats: prev.stats.map((v) => clampInt(Math.round(v * 1.15), 1, 255)) as [
        number,
        number,
        number,
        number,
        number,
        number,
      ],
    }));
    onNotify('⚡ 已将 6 项种族值整体提升 +15%（上限 255）！记得保存~');
  };

  const handleApplyPseudo600 = () => {
    if (!speciesDraft) return;
    const scaled = scaleStatsToTargetBst(speciesDraft.stats, 600);
    updateSpeciesDraft((prev) => ({ ...prev, stats: scaled }));
    onNotify('👑 已按原有能力分配比例调整为 600 准神总和模板！记得保存~');
  };

  const handleRestoreBaseStats = () => {
    if (!currentSpeciesBase) return;
    const b = currentSpeciesBase.stats;
    updateSpeciesDraft((prev) => ({
      ...prev,
      stats: [b[0], b[1], b[2], b[3], b[4], b[5]],
    }));
    onNotify('↩️ 已将 6 项种族值恢复为原版数值。');
  };

  const handleAddEvolution = () => {
    if (!speciesDraft) return;
    const curId = currentSpeciesEntry?.id || 0;
    const nextEntry =
      (curId > 0 ? speciesList.find((sp) => sp.id === curId + 1) : null) ||
      speciesByMacro.get('SPECIES_PIKACHU') ||
      speciesList[0];
    const newEvo: SpeciesEvolutionEntry = {
      method: 'level',
      param: 36,
      target: nextEntry?.macro || 'SPECIES_PIKACHU',
    };
    setEvoKeys((prev) => [...prev, `evo_${++evoKeySeqRef.current}`]);
    updateSpeciesDraft((prev) => ({
      ...prev,
      evolutions: [...prev.evolutions, newEvo],
    }));
  };

  const handleRemoveEvolution = (idx: number) => {
    setEvoKeys((prev) => prev.filter((_, i) => i !== idx));
    updateSpeciesDraft((prev) => ({
      ...prev,
      evolutions: prev.evolutions.filter((_, i) => i !== idx),
    }));
  };

  const handleRemoveTradeEvolutions = () => {
    if (!speciesDraft) return;
    let levelConv = 0;
    let itemConv = 0;
    const nextEvos = speciesDraft.evolutions.map((ev) => {
      if (ev.method !== 'trade') return ev;
      if (isValidItemMacro(ev.param)) {
        itemConv++;
        return {
          method: 'item' as const,
          param: ev.param,
          target: ev.target,
        };
      }
      levelConv++;
      return {
        method: 'level' as const,
        param: 36,
        target: ev.target,
      };
    });
    if (levelConv + itemConv === 0) return;
    updateSpeciesDraft((prev) => ({ ...prev, evolutions: nextEvos }));
    const parts: string[] = [];
    if (levelConv > 0) parts.push(`${levelConv} 条改为 36 级进化`);
    if (itemConv > 0) parts.push(`${itemConv} 条改为背包直接使用进化道具`);
    onNotify(`⚡ 已一键去除通讯进化（${parts.join('、')}）！点「保存该宝可梦改动」生效~`);
  };

  const handleAddLearnsetMove = () => {
    if (!speciesDraft) return;
    const selectedMove =
      filteredAddLearnsetMoves.some((m) => m.macro === addMoveMacro)
        ? addMoveMacro
        : filteredAddLearnsetMoves[0]?.macro || addMoveMacro;
    if (!selectedMove || !/^MOVE_[A-Z0-9_]+$/.test(selectedMove)) {
      onNotify('⚠️ 请先选择一个合法的招式！');
      return;
    }
    const lv = clampInt(addMoveLevel, 0, 100);
    setLearnsetKeys((prev) => [`ls_${++learnKeySeqRef.current}`, ...prev]);
    updateSpeciesDraft((prev) => ({
      ...prev,
      learnset: [[lv, selectedMove], ...prev.learnset],
    }));
    const mv = moveByMacro.get(selectedMove);
    onNotify(
      `➕ 已添加 Lv.${lv} ${mv?.cn || mv?.enName || selectedMove} 到升级表顶部，可点「按等级排序」整理顺序！`
    );
  };

  const handleRemoveLearnsetRow = (idx: number) => {
    if (!speciesDraft) return;
    if (speciesDraft.learnset.length <= 1) {
      onNotify('⚠️ 升级招式表至少需要保留 1 个招式，否则 C 源码表为空无法编译~');
      return;
    }
    setLearnsetKeys((prev) => prev.filter((_, i) => i !== idx));
    updateSpeciesDraft((prev) => ({
      ...prev,
      learnset: prev.learnset.filter((_, i) => i !== idx),
    }));
  };

  const handleSortLearnset = () => {
    if (!speciesDraft) return;
    const zipped = speciesDraft.learnset.map((pair, idx) => ({
      pair,
      key: learnsetKeys[idx] || `ls_${++learnKeySeqRef.current}`,
      idx,
    }));
    zipped.sort((a, b) => a.pair[0] - b.pair[0] || a.idx - b.idx);
    setLearnsetKeys(zipped.map((z) => z.key));
    updateSpeciesDraft((prev) => ({
      ...prev,
      learnset: zipped.map((z) => z.pair),
    }));
    onNotify('↕️ 已按习得等级升序整理升级招式表！');
  };

  const handleSaveSpecies = () => {
    if (!speciesDraft || !currentSpeciesBase) return;
    // Validate evolutions
    for (let i = 0; i < speciesDraft.evolutions.length; i++) {
      const ev = speciesDraft.evolutions[i];
      if (ev.method !== 'other' && !isValidSpeciesMacro(ev.target)) {
        onNotify(`⚠️ 保存失败：进化分支 #${i + 1} 缺少合法的目标宝可梦！`);
        return;
      }
      if (ev.method === 'item' && !isValidItemMacro(ev.param)) {
        onNotify(`⚠️ 保存失败：进化分支 #${i + 1} 为道具进化，必须选择一个有效道具！`);
        return;
      }
    }
    if (speciesDraft.learnset.length === 0) {
      onNotify('⚠️ 保存失败：升级招式表至少保留 1 个招式！');
      return;
    }

    const cleanedStats = speciesDraft.stats.map((v) => clampInt(v, 1, 255)) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const cleanedTypes: [string, string] = [
      typeEnToMacro(speciesDraft.types[0]),
      typeEnToMacro(speciesDraft.types[1] || speciesDraft.types[0]),
    ];
    const cleanedAbilities: [string, string, string] = [
      speciesDraft.abilities[0] || 'ABILITY_NONE',
      speciesDraft.abilities[1] || 'ABILITY_NONE',
      speciesDraft.abilities[2] || 'ABILITY_NONE',
    ];
    const cleanedCatchRate = clampInt(speciesDraft.catchRate, 0, 255);
    const cleanedExpYield = clampInt(speciesDraft.expYield, 0, 65535);
    const cleanedEvos: SpeciesEvolutionEntry[] = speciesDraft.evolutions.map((ev) => {
      if (ev.method === 'level') {
        return {
          method: 'level',
          param: clampInt(Number(ev.param) || 16, 1, 100),
          target: ev.target,
        };
      }
      if (ev.method === 'item') {
        return {
          method: 'item',
          param: String(ev.param),
          target: ev.target,
        };
      }
      if (ev.method === 'friendship') {
        return { method: 'friendship', param: 0, target: ev.target };
      }
      if (ev.method === 'trade') {
        return {
          method: 'trade',
          param: isValidItemMacro(ev.param) ? ev.param : 0,
          target: ev.target,
        };
      }
      return cloneEvolution(ev);
    });
    const cleanedLearnset: [number, string][] = speciesDraft.learnset.map(([lv, mv]) => [
      clampInt(lv, 0, 100),
      mv,
    ]);

    const statsChanged = cleanedStats.some((v, i) => v !== currentSpeciesBase.stats[i]);
    const typesChanged =
      cleanedTypes[0] !== currentSpeciesBase.types[0] ||
      cleanedTypes[1] !== currentSpeciesBase.types[1];
    const abilitiesChanged = cleanedAbilities.some((v, i) => v !== currentSpeciesBase.abilities[i]);
    const catchRateChanged = cleanedCatchRate !== currentSpeciesBase.catchRate;
    const expYieldChanged = cleanedExpYield !== currentSpeciesBase.expYield;
    const evosChanged = !sameEvolutionList(cleanedEvos, currentSpeciesBase.evolutions);
    const learnsetChanged = !sameLearnset(cleanedLearnset, currentSpeciesBase.learnset);

    const anyChanged =
      statsChanged ||
      typesChanged ||
      abilitiesChanged ||
      catchRateChanged ||
      expYieldChanged ||
      evosChanged ||
      learnsetChanged;

    const spLabel = currentSpeciesEntry
      ? `${currentSpeciesEntry.cn} (${speciesDraft.speciesMacro})`
      : speciesDraft.speciesMacro;

    if (!anyChanged) {
      if (editedSpecies[speciesDraft.speciesMacro]) {
        onResetSpeciesEdit(speciesDraft.speciesMacro);
        setSpeciesUnsaved(false);
        onNotify(`「${spLabel}」各项参数已与原版一致，已自动清除覆盖记录。`);
      } else {
        setSpeciesUnsaved(false);
        onNotify(`「${spLabel}」当前与原版数值一致，未产生改动~`);
      }
      return;
    }

    const patch: EditableSpeciesPatch = {
      speciesMacro: speciesDraft.speciesMacro,
      file: currentSpeciesBase.file,
    };
    const changedLabels: string[] = [];
    if (statsChanged) {
      patch.stats = cleanedStats;
      changedLabels.push('种族值');
    }
    if (typesChanged) {
      patch.types = cleanedTypes;
      changedLabels.push('属性');
    }
    if (abilitiesChanged) {
      patch.abilities = cleanedAbilities;
      changedLabels.push('特性');
    }
    if (catchRateChanged) {
      patch.catchRate = cleanedCatchRate;
      changedLabels.push('捕获率');
    }
    if (expYieldChanged) {
      patch.expYield = cleanedExpYield;
      changedLabels.push('经验产出');
    }
    if (evosChanged) {
      patch.evolutions = cleanedEvos;
      changedLabels.push('进化规则');
    }
    if (learnsetChanged) {
      patch.learnsetSymbol = currentSpeciesBase.learnsetSymbol;
      patch.learnsetFile = currentSpeciesBase.learnsetFile || speciesData.activeLearnsetFile;
      patch.learnset = cleanedLearnset;
      changedLabels.push('升级招式');
    }

    onSaveSpeciesEdit(patch);
    setSpeciesDraft({
      speciesMacro: speciesDraft.speciesMacro,
      stats: cleanedStats,
      types: cleanedTypes,
      abilities: cleanedAbilities,
      catchRate: cleanedCatchRate,
      expYield: cleanedExpYield,
      evolutions: cleanedEvos,
      learnset: cleanedLearnset,
    });
    setSpeciesUnsaved(false);
    onNotify(
      `✅ 已保存「${spLabel}」改动（${changedLabels.join(' / ')}）！点顶栏「源码合体」推送云端编译生效~`
    );
  };

  const handleResetCurrentSpecies = () => {
    if (!speciesDraft || !currentSpeciesBase) return;
    const spLabel = currentSpeciesEntry?.cn || speciesDraft.speciesMacro;
    const ok = window.confirm(
      `确定撤销「${spLabel}」(${speciesDraft.speciesMacro}) 的全部改动并恢复原版数据吗？`
    );
    if (!ok) return;
    if (editedSpecies[speciesDraft.speciesMacro]) {
      onResetSpeciesEdit(speciesDraft.speciesMacro);
    }
    const restored = buildSpeciesDraft(speciesDraft.speciesMacro, currentSpeciesBase);
    setSpeciesDraft(restored);
    setEvoKeys(restored.evolutions.map(() => `evo_${++evoKeySeqRef.current}`));
    setLearnsetKeys(restored.learnset.map(() => `ls_${++learnKeySeqRef.current}`));
    setSpeciesUnsaved(false);
    onNotify(`↩️ 已恢复「${spLabel}」为原版数值、进化与升级招式。`);
  };

  // ==================== Tab 3 Actions ====================
  const currentMoveBase = selectedMoveMacro ? moveByMacro.get(selectedMoveMacro) || null : null;

  const updateMoveDraft = (updater: (prev: MoveDraftState) => MoveDraftState) => {
    setMoveDraft((prev) => (prev ? updater(prev) : prev));
    setMoveUnsaved(true);
  };

  const handleSaveMove = () => {
    if (!moveDraft || !currentMoveBase) return;
    const baseTypeMacro = typeEnToMacro(currentMoveBase.type);
    const baseCat = normalizeMoveCategory(currentMoveBase.category);

    const cleanedPower = clampInt(moveDraft.power, 0, 255);
    const cleanedAcc = moveDraft.accuracy === null ? null : clampInt(moveDraft.accuracy, 0, 100);
    const cleanedPp = clampInt(moveDraft.pp, 1, 40);
    const cleanedType = typeEnToMacro(moveDraft.type);
    const cleanedCat = moveDraft.category;

    const powerChanged = cleanedPower !== currentMoveBase.power;
    const accChanged = cleanedAcc !== null;
    const ppChanged = cleanedPp !== currentMoveBase.pp;
    const typeChanged = cleanedType !== baseTypeMacro;
    const catChanged = cleanedCat !== baseCat;

    const mvLabel = currentMoveBase.cn
      ? `${currentMoveBase.cn} (${currentMoveBase.enName})`
      : currentMoveBase.enName;

    if (!powerChanged && !accChanged && !ppChanged && !typeChanged && !catChanged) {
      if (editedMoves[moveDraft.moveMacro]) {
        onResetMoveEdit(moveDraft.moveMacro);
        setMoveUnsaved(false);
        onNotify(`「${mvLabel}」已与原版参数一致，已清除此招式的覆盖记录。`);
      } else {
        setMoveUnsaved(false);
        onNotify(`「${mvLabel}」当前与原版一致，未产生改动~`);
      }
      return;
    }

    const patch: EditableMovePatch = {
      moveMacro: moveDraft.moveMacro,
    };
    const parts: string[] = [];
    if (powerChanged) {
      patch.power = cleanedPower;
      parts.push(`威力 ${cleanedPower}`);
    }
    if (accChanged && cleanedAcc !== null) {
      patch.accuracy = cleanedAcc;
      parts.push(cleanedAcc === 0 ? '命中 必中(0)' : `命中 ${cleanedAcc}%`);
    }
    if (ppChanged) {
      patch.pp = cleanedPp;
      parts.push(`PP ${cleanedPp}`);
    }
    if (typeChanged) {
      patch.type = cleanedType;
      parts.push(`属性 ${getTypeDisplay(cleanedType).cn}`);
    }
    if (catChanged) {
      patch.category = cleanedCat;
      parts.push(`分类 ${MOVE_CAT_META[cleanedCat].cn}`);
    }

    onSaveMoveEdit(patch);
    setMoveDraft({
      moveMacro: moveDraft.moveMacro,
      power: cleanedPower,
      accuracy: cleanedAcc,
      pp: cleanedPp,
      type: cleanedType,
      category: cleanedCat,
    });
    setMoveUnsaved(false);
    onNotify(
      `✅ 已保存招式「${mvLabel}」改动（${parts.join(' · ')}）！点顶栏「源码合体」即可写入 moves_info.h~`
    );
  };

  const handleResetCurrentMove = () => {
    if (!moveDraft || !currentMoveBase) return;
    const mvLabel = currentMoveBase.cn || currentMoveBase.enName;
    const ok = window.confirm(
      `确定撤销招式「${mvLabel}」(${moveDraft.moveMacro}) 的修改并恢复原版参数吗？`
    );
    if (!ok) return;
    if (editedMoves[moveDraft.moveMacro]) {
      onResetMoveEdit(moveDraft.moveMacro);
    }
    setMoveDraft(buildMoveDraft(currentMoveBase));
    setMoveUnsaved(false);
    onNotify(`↩️ 已恢复招式「${mvLabel}」为原版参数。`);
  };

  // ==================== Render Tab 1: Starters ====================
  const renderStartersTab = () => {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
        {/* Header Status Card */}
        <div
          className="card-box"
          style={{
            background: 'hsla(156, 32%, 14%, 0.45)',
            borderColor: 'hsla(156, 68%, 48%, 0.3)',
            gap: 8,
            minWidth: 0,
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <div style={{ minWidth: 0, flex: '1 1 220px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <Sprout size={15} color="var(--accent-jade-bright)" style={{ flexShrink: 0 }} />
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                  开局小田卷博士手提箱 · 三球御三家自由替换
                </span>
                {startersDirty && (
                  <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                    已改（待同步）
                  </span>
                )}
                {starterUnsaved && (
                  <span className="badge" style={{ color: 'var(--accent-amber)' }}>
                    未保存
                  </span>
                )}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 3 }}>
                自由替换全部 {speciesList.length} 种 1~9 世代 / 地区形态 / 准神宝可梦，同步写入{' '}
                <span className="mono">src/starter_choose.c</span>。
              </div>
            </div>
          </div>

          {/* 6 One-Click Starter Theme Presets */}
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 11.5,
                fontWeight: 600,
                color: 'var(--text-secondary)',
                marginBottom: 6,
                display: 'flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <Sparkles size={12} color="var(--accent-amber)" /> 一键开局主题套餐（6 套精选）
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))',
                gap: 6,
              }}
            >
              {STARTER_PRESETS.map((preset) => {
                const isActive =
                  starterDraft[0] === preset.starters[0] &&
                  starterDraft[1] === preset.starters[1] &&
                  starterDraft[2] === preset.starters[2];
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`btn btn-sm ${isActive ? 'active' : ''}`}
                    style={{
                      whiteSpace: 'normal',
                      height: 'auto',
                      minHeight: 30,
                      padding: '5px 9px',
                      justifyContent: 'flex-start',
                      textAlign: 'left',
                      lineHeight: 1.35,
                      fontSize: 11.5,
                    }}
                    onClick={() => handleApplyStarterPreset(preset)}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 3 Starter Pokéball Slot Cards */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))',
            gap: 12,
            minWidth: 0,
          }}
        >
          {STARTER_SLOT_META.map((slotMeta) => (
            <StarterSlotCard
              key={slotMeta.macro}
              slotMeta={slotMeta}
              selectedMacro={starterDraft[slotMeta.idx]}
              speciesList={speciesList}
              speciesByMacro={speciesByMacro}
              speciesData={speciesData}
              editedSpecies={editedSpecies}
              abilityByMacro={abilityByMacro}
              onSelect={(macro) => handleSelectStarter(slotMeta.idx, macro)}
              onJumpToSpeciesEditor={handleJumpStarterToSpecies}
            />
          ))}
        </div>

        {/* Bottom Starter Action Bar */}
        <div
          className="card-box"
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => jumpToSourceIde('src/starter_choose.c', 'GRASS_STARTER')}
            >
              <Code2 size={13} /> 去源码工坊看 starter_choose.c
            </button>
            {starterUnsaved && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  discardActiveTabDraft('starters');
                  onNotify('已还原为上次保存的御三家配置。');
                }}
              >
                <RotateCcw size={12} /> 放弃未保存草稿
              </button>
            )}
          </div>

          <button type="button" className="btn btn-primary" onClick={handleSaveStarters}>
            <CheckCircle2 size={14} /> ✅ 保存开局御三家改动
          </button>
        </div>
      </div>
    );
  };

  // ==================== Render Tab 2: Species Editor ====================
  const renderSpeciesTab = () => {
    const isSpeciesEdited = Boolean(
      speciesDraft && editedSpecies[speciesDraft.speciesMacro]
    );
    const currentBst = speciesDraft ? sumStats(speciesDraft.stats) : 0;
    const baseBst = currentSpeciesBase ? sumStats(currentSpeciesBase.stats) : 0;
    const bstDelta = currentBst - baseBst;
    const tradeEvoCount = speciesDraft
      ? speciesDraft.evolutions.filter((e) => e.method === 'trade').length
      : 0;
    const distinctSpeciesTypes = speciesDraft
      ? speciesDraft.types[1] && speciesDraft.types[1] !== speciesDraft.types[0]
        ? [speciesDraft.types[0], speciesDraft.types[1]]
        : [speciesDraft.types[0]]
      : [];

    const effectiveAddMoveMacro = filteredAddLearnsetMoves.some(
      (m) => m.macro === addMoveMacro
    )
      ? addMoveMacro
      : filteredAddLearnsetMoves[0]?.macro || '';

    return (
      <div className="art-studio-layout">
        {/* Left Column: Searchable 1,572 Species Picker */}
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
              宝可梦目录 ({editableSpeciesList.length})
            </span>
            <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
              {speciesSearch.trim() || speciesFilter !== 'all'
                ? `匹配 ${filteredSpeciesList.length}`
                : `共 ${filteredSpeciesList.length}`}
            </span>
          </div>

          {/* Search Input (Enter to pick first + Clear X) */}
          <div style={{ position: 'relative' }}>
            <Search
              size={13}
              style={{ position: 'absolute', left: 8, top: 9, color: 'var(--text-muted)' }}
            />
            <input
              className="input"
              style={{ paddingLeft: 26, paddingRight: speciesSearch ? 28 : 8 }}
              placeholder="搜 中文 / 英文 / #编号 / 宏名 (回车直选)"
              value={speciesSearch}
              onChange={(e) => {
                setSpeciesSearch(e.target.value);
                setSpeciesVisibleLimit(LIST_PAGE_STEP);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && filteredSpeciesList.length > 0) {
                  loadSpeciesIntoEditor(filteredSpeciesList[0].macro);
                }
              }}
            />
            {speciesSearch && (
              <button
                type="button"
                aria-label="清空宝可梦搜索"
                onClick={() => {
                  setSpeciesSearch('');
                  setSpeciesVisibleLimit(LIST_PAGE_STEP);
                }}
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

          {/* Filter Pills */}
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${speciesFilter === 'all' ? 'active' : ''}`}
              style={{ height: 23, fontSize: 10.5, padding: '0 7px' }}
              onClick={() => {
                setSpeciesFilter('all');
                setSpeciesVisibleLimit(LIST_PAGE_STEP);
              }}
            >
              全部 ({editableSpeciesList.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${speciesFilter === 'edited' ? 'active' : ''}`}
              style={{
                height: 23,
                fontSize: 10.5,
                padding: '0 7px',
                color:
                  speciesFilter === 'edited'
                    ? undefined
                    : editedSpeciesCount > 0
                      ? 'var(--accent-jade-bright)'
                      : undefined,
              }}
              onClick={() => {
                setSpeciesFilter('edited');
                setSpeciesVisibleLimit(LIST_PAGE_STEP);
              }}
            >
              仅看已改 ({editedSpeciesCount})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${speciesFilter === 'trade' ? 'active' : ''}`}
              style={{
                height: 23,
                fontSize: 10.5,
                padding: '0 7px',
                color:
                  speciesFilter === 'trade'
                    ? undefined
                    : tradeEvoSpeciesMacros.size > 0
                      ? 'var(--accent-amber)'
                      : undefined,
              }}
              onClick={() => {
                setSpeciesFilter('trade');
                setSpeciesVisibleLimit(LIST_PAGE_STEP);
              }}
            >
              ⚡ 通讯进化 ({tradeEvoSpeciesMacros.size})
            </button>
          </div>

          {/* Species Picker List */}
          <div className="art-studio-picker-list">
            {visibleSpeciesList.map((sp) => {
              const rec = speciesData.species[sp.macro];
              const patch = editedSpecies[sp.macro];
              const effStats = patch?.stats ?? rec?.stats;
              const spBst = effStats ? sumStats(effStats) : 0;
              const isEdited = Boolean(patch);
              const hasTrade = tradeEvoSpeciesMacros.has(sp.macro);
              return (
                <button
                  key={sp.macro}
                  type="button"
                  className={`map-tree-btn ${selectedSpeciesMacro === sp.macro ? 'active' : ''}`}
                  onClick={() => loadSpeciesIntoEditor(sp.macro)}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={`#${sp.id} ${sp.cn} ${sp.en} (${sp.macro})`}
                    >
                      {sp.id > 0 ? `#${sp.id} ` : ''}
                      {sp.cn}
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
                      {sp.en} · BST {spBst}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                    {hasTrade && (
                      <span
                        className="badge"
                        style={{ color: 'var(--accent-amber)', fontSize: 9.5, padding: '0 4px' }}
                        title="含通讯进化，可一键改为单机进化"
                      >
                        通讯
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

            {filteredSpeciesList.length > visibleSpeciesList.length && (
              <div style={{ display: 'flex', gap: 4, padding: 4 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ flex: 1, fontSize: 11 }}
                  onClick={() => setSpeciesVisibleLimit((n) => n + LIST_PAGE_STEP)}
                >
                  加载更多 ({filteredSpeciesList.length - visibleSpeciesList.length} 剩余)
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ fontSize: 11 }}
                  onClick={() => setSpeciesVisibleLimit(filteredSpeciesList.length)}
                >
                  全部显示
                </button>
              </div>
            )}

            {filteredSpeciesList.length === 0 && (
              <div
                style={{
                  padding: 14,
                  textAlign: 'center',
                  fontSize: 12,
                  color: 'var(--text-muted)',
                }}
              >
                {speciesFilter === 'edited'
                  ? '暂无已修改的宝可梦，去挑选一只开始魔改吧~'
                  : `未找到「${speciesSearch}」，换个中文名、英文名、#编号或宏名试试~`}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: 4 Visual Editor Cards */}
        {!speciesDraft || !currentSpeciesBase ? (
          <div
            className="card-box"
            style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)' }}
          >
            请从左侧选择一只宝可梦开始编辑。
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
            {/* Top Identity & Save Header Card */}
            <div className="card-box" style={{ gap: 8, minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <div style={{ minWidth: 0, flex: '1 1 210px' }}>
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
                      {currentSpeciesEntry && currentSpeciesEntry.id > 0
                        ? `#${currentSpeciesEntry.id} `
                        : ''}
                      {currentSpeciesEntry
                        ? `${currentSpeciesEntry.cn} ${currentSpeciesEntry.en}`
                        : speciesDraft.speciesMacro}
                    </span>
                    {distinctSpeciesTypes.map((t) => (
                      <TypeBadge key={t} type={t} compact />
                    ))}
                    {isSpeciesEdited && (
                      <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                        已改
                      </span>
                    )}
                    {speciesUnsaved && (
                      <span className="badge" style={{ color: 'var(--accent-amber)' }}>
                        未保存
                      </span>
                    )}
                  </div>
                  <div
                    className="mono"
                    style={{
                      fontSize: 11,
                      color: 'var(--text-muted)',
                      marginTop: 2,
                      wordBreak: 'break-all',
                    }}
                  >
                    {speciesDraft.speciesMacro} · src/data/pokemon/species_info/
                    {currentSpeciesBase.file}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 7 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        jumpToSourceIde(
                          `src/data/pokemon/species_info/${currentSpeciesBase.file}`,
                          `[${speciesDraft.speciesMacro}]`
                        )
                      }
                    >
                      <Code2 size={12} /> 去源码工坊直看此宝可梦
                    </button>
                    {(isSpeciesEdited || speciesUnsaved) && (
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={handleResetCurrentSpecies}
                      >
                        <RotateCcw size={12} /> 撤销修改
                      </button>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ flexShrink: 0 }}
                  onClick={handleSaveSpecies}
                >
                  <CheckCircle2 size={14} /> ✅ 保存该宝可梦改动
                </button>
              </div>
            </div>

            {/* Card A: 6 Base Stats + Real-time BST Bar Chart */}
            <div className="card-box" style={{ gap: 10, minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                    📊 卡片 A · 6 项种族值与实时总和 (BST)
                  </span>
                  <span
                    className="badge"
                    style={{
                      fontWeight: 700,
                      fontSize: 11.5,
                      color:
                        currentBst >= 600
                          ? 'var(--accent-amber)'
                          : 'var(--accent-jade-bright)',
                      borderColor:
                        currentBst >= 600
                          ? 'hsla(38, 92%, 56%, 0.4)'
                          : 'hsla(156, 68%, 48%, 0.35)',
                    }}
                  >
                    BST {currentBst}
                    {bstDelta !== 0 && ` (${bstDelta > 0 ? `+${bstDelta}` : bstDelta})`}
                  </span>
                </div>

                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-sm btn-amber" onClick={handleBuffStats15}>
                    <Zap size={12} /> ⚡ 整体 +15%
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ color: 'var(--accent-sky)' }}
                    onClick={handleApplyPseudo600}
                  >
                    <Crown size={12} /> 👑 600 准神模板
                  </button>
                  <button type="button" className="btn btn-sm" onClick={handleRestoreBaseStats}>
                    <RotateCcw size={11} /> ↩️ 恢复原版种族值
                  </button>
                </div>
              </div>

              {/* 6 Stat Bar Rows */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                {BASE_STAT_LABELS.map((meta, idx) => {
                  const val = speciesDraft.stats[idx];
                  const baseVal = currentSpeciesBase.stats[idx];
                  const pct = Math.min(100, (val / 255) * 100);
                  const barColor = getStatBarColor(val);
                  return (
                    <div
                      key={meta.short}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 7,
                        minWidth: 0,
                      }}
                    >
                      <div
                        style={{
                          width: 52,
                          flexShrink: 0,
                          fontSize: 12,
                          fontWeight: 600,
                          color: 'var(--text-secondary)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          gap: 2,
                        }}
                      >
                        <span>{meta.cn}</span>
                      </div>
                      <input
                        type="number"
                        className="input mono"
                        min={1}
                        max={255}
                        aria-label={`${meta.cn}种族值`}
                        style={{
                          width: 62,
                          height: 27,
                          padding: '0 6px',
                          flexShrink: 0,
                          textAlign: 'center',
                          fontWeight: 700,
                          color: val !== baseVal ? 'var(--accent-jade-bright)' : 'var(--text-primary)',
                        }}
                        value={val}
                        onChange={(e) => {
                          const nextVal = clampInt(parseInt(e.target.value, 10) || 1, 1, 255);
                          updateSpeciesDraft((prev) => {
                            const nextStats: [number, number, number, number, number, number] = [
                              ...prev.stats,
                            ];
                            nextStats[idx] = nextVal;
                            return { ...prev, stats: nextStats };
                          });
                        }}
                      />
                      <div
                        style={{
                          flex: 1,
                          minWidth: 40,
                          height: 11,
                          borderRadius: 99,
                          background: 'var(--bg-input)',
                          border: '1px solid var(--border-subtle)',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${pct}%`,
                            height: '100%',
                            background: barColor,
                            borderRadius: 99,
                            transition: 'width 0.14s ease, background 0.14s ease',
                          }}
                        />
                      </div>
                      <span
                        className="mono"
                        style={{
                          width: 44,
                          flexShrink: 0,
                          fontSize: 10.5,
                          color: 'var(--text-muted)',
                          textAlign: 'right',
                        }}
                        title={`原版 ${meta.cn}: ${baseVal}`}
                      >
                        原 {baseVal}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Card B: Types / 3 Abilities / Catch Rate & Exp Yield */}
            <div className="card-box" style={{ gap: 10, minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                  🧬 卡片 B · 双属性 / 3 特性 / 捕获率与经验
                </span>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {distinctSpeciesTypes.map((t) => (
                    <TypeBadge key={t} type={t} />
                  ))}
                </div>
              </div>

              {/* Dual Types */}
              <div className="field-grid-2">
                <div style={{ minWidth: 0 }}>
                  <label className="field-lbl">属性 1（主属性）</label>
                  <select
                    className="input"
                    style={{ minWidth: 0, maxWidth: '100%' }}
                    value={speciesDraft.types[0]}
                    onChange={(e) => {
                      const nextT1 = e.target.value;
                      updateSpeciesDraft((prev) => ({
                        ...prev,
                        types: [
                          nextT1,
                          prev.types[1] === prev.types[0] ? nextT1 : prev.types[1],
                        ],
                      }));
                    }}
                  >
                    {!TYPE_BY_MACRO.has(speciesDraft.types[0]) && (
                      <option value={speciesDraft.types[0]}>{speciesDraft.types[0]}</option>
                    )}
                    {STANDARD_TYPES.map((t) => (
                      <option key={t.macro} value={t.macro}>
                        {t.cn} · {t.en} ({t.macro})
                      </option>
                    ))}
                  </select>
                </div>

                <div style={{ minWidth: 0 }}>
                  <label className="field-lbl">属性 2（与属性 1 相同即单属性）</label>
                  <select
                    className="input"
                    style={{ minWidth: 0, maxWidth: '100%' }}
                    value={speciesDraft.types[1]}
                    onChange={(e) => {
                      const nextT2 = e.target.value;
                      updateSpeciesDraft((prev) => ({
                        ...prev,
                        types: [prev.types[0], nextT2],
                      }));
                    }}
                  >
                    {!TYPE_BY_MACRO.has(speciesDraft.types[1]) && (
                      <option value={speciesDraft.types[1]}>{speciesDraft.types[1]}</option>
                    )}
                    {STANDARD_TYPES.map((t) => (
                      <option key={t.macro} value={t.macro}>
                        {t.cn} · {t.en}
                        {t.macro === speciesDraft.types[0] ? ' (单属性)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Shared Ability Search + 3 Ability Dropdowns */}
              <div
                style={{
                  padding: 8,
                  borderRadius: 'var(--radius-xs)',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-subtle)',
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
                    flexWrap: 'wrap',
                    gap: 6,
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    特性配置（共用搜索框同时过滤 3 个特性下拉）
                  </span>
                  {abilitySearch.trim() && (
                    <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                      匹配 {filteredAbilities.length} 个特性
                    </span>
                  )}
                </div>

                <div style={{ position: 'relative', minWidth: 0 }}>
                  <Search
                    size={12}
                    style={{ position: 'absolute', left: 8, top: 9, color: 'var(--text-muted)' }}
                  />
                  <input
                    className="input"
                    style={{ paddingLeft: 25, paddingRight: abilitySearch ? 26 : 8 }}
                    placeholder="搜特性中文 / 英文 / 宏名，如 威吓 / 加速 / 唱反调 / Protean"
                    value={abilitySearch}
                    onChange={(e) => setAbilitySearch(e.target.value)}
                  />
                  {abilitySearch && (
                    <button
                      type="button"
                      aria-label="清空特性搜索"
                      onClick={() => setAbilitySearch('')}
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
                    gridTemplateColumns: 'repeat(auto-fit, minmax(min(175px, 100%), 1fr))',
                    gap: 8,
                  }}
                >
                  {(
                    [
                      { idx: 0 as const, label: '普通特性 1' },
                      { idx: 1 as const, label: '普通特性 2' },
                      { idx: 2 as const, label: '隐藏梦特 (Hidden)' },
                    ] as const
                  ).map((slot) => {
                    const curVal = speciesDraft.abilities[slot.idx] || 'ABILITY_NONE';
                    const curEntry = abilityByMacro.get(curVal) || null;
                    const needsInjectCur =
                      curVal !== 'ABILITY_NONE' &&
                      !filteredAbilities.some((ab) => ab.macro === curVal);
                    return (
                      <div key={slot.label} style={{ minWidth: 0 }}>
                        <label
                          className="field-lbl"
                          style={{
                            color: slot.idx === 2 ? 'var(--accent-amber)' : 'var(--text-secondary)',
                          }}
                        >
                          {slot.label}
                        </label>
                        <select
                          className="input"
                          style={{ minWidth: 0, maxWidth: '100%' }}
                          value={curVal}
                          onChange={(e) => {
                            const nextAb = e.target.value;
                            updateSpeciesDraft((prev) => {
                              const nextAbs: [string, string, string] = [...prev.abilities];
                              nextAbs[slot.idx] = nextAb;
                              return { ...prev, abilities: nextAbs };
                            });
                          }}
                        >
                          <option value="ABILITY_NONE">无 (ABILITY_NONE)</option>
                          {needsInjectCur && (
                            <option value={curVal}>
                              {curEntry
                                ? `${curEntry.cn ? `${curEntry.cn} · ` : ''}${curEntry.enName}`
                                : curVal}
                            </option>
                          )}
                          {filteredAbilities.map((ab) => (
                            <option key={ab.macro} value={ab.macro}>
                              {ab.cn ? `${ab.cn} · ${ab.enName}` : ab.enName}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Catch Rate & Exp Yield */}
              <div className="field-grid-2">
                <div style={{ minWidth: 0 }}>
                  <label className="field-lbl">
                    捕获率 (0~255 · 原版 {currentSpeciesBase.catchRate})
                  </label>
                  <input
                    type="number"
                    className="input mono"
                    min={0}
                    max={255}
                    value={speciesDraft.catchRate}
                    onChange={(e) =>
                      updateSpeciesDraft((prev) => ({
                        ...prev,
                        catchRate: clampInt(parseInt(e.target.value, 10) || 0, 0, 255),
                      }))
                    }
                  />
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>
                    3=神兽极难 / 45=御三家 / 255=极易捕获
                  </div>
                </div>

                <div style={{ minWidth: 0 }}>
                  <label className="field-lbl">
                    基础经验产出 (0~65535 · 原版 {currentSpeciesBase.expYield})
                  </label>
                  <input
                    type="number"
                    className="input mono"
                    min={0}
                    max={65535}
                    value={speciesDraft.expYield}
                    onChange={(e) =>
                      updateSpeciesDraft((prev) => ({
                        ...prev,
                        expYield: clampInt(parseInt(e.target.value, 10) || 0, 0, 65535),
                      }))
                    }
                  />
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>
                    击败此宝可梦时的经验基数
                  </div>
                </div>
              </div>
            </div>

            {/* Card C: Visual Evolution Rules Editor */}
            <div className="card-box" style={{ gap: 10, minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                    ✨ 卡片 C · 进化规则可视化编辑器 ({speciesDraft.evolutions.length} 条分支)
                  </span>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${tradeEvoCount > 0 ? 'btn-amber' : ''}`}
                    style={{
                      whiteSpace: 'normal',
                      height: 'auto',
                      minHeight: 27,
                      padding: '4px 8px',
                      textAlign: 'left',
                    }}
                    disabled={tradeEvoCount === 0}
                    title={
                      tradeEvoCount > 0
                        ? '将纯通讯进化改为 36 级进化，携带道具通讯进化改为直接使用道具进化'
                        : '当前宝可梦没有通讯进化分支'
                    }
                    onClick={handleRemoveTradeEvolutions}
                  >
                    <Zap size={12} style={{ flexShrink: 0 }} /> ⚡ 一键去通讯进化（改为 36 级 /
                    道具进化）{tradeEvoCount > 0 ? ` [${tradeEvoCount}]` : ''}
                  </button>
                  <button type="button" className="btn btn-sm" onClick={handleAddEvolution}>
                    <Plus size={12} /> ➕ 添加进化分支
                  </button>
                </div>
              </div>

              {speciesDraft.evolutions.length === 0 ? (
                <div
                  style={{
                    padding: 12,
                    borderRadius: 'var(--radius-xs)',
                    background: 'var(--bg-surface)',
                    border: '1px dashed var(--border-default)',
                    fontSize: 12,
                    color: 'var(--text-muted)',
                    textAlign: 'center',
                  }}
                >
                  当前宝可梦无后续进化分支，点击右上角「➕ 添加进化分支」可自由设计新进化路线！
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
                  {speciesDraft.evolutions.map((ev, idx) => (
                    <EvolutionRuleRow
                      key={evoKeys[idx] || `evo_fb_${idx}`}
                      index={idx}
                      evo={ev}
                      speciesList={speciesList}
                      speciesByMacro={speciesByMacro}
                      orderedItems={orderedItems}
                      itemByMacro={itemByMacro}
                      onChange={(nextEv) =>
                        updateSpeciesDraft((prev) => ({
                          ...prev,
                          evolutions: prev.evolutions.map((old, i) => (i === idx ? nextEv : old)),
                        }))
                      }
                      onRemove={() => handleRemoveEvolution(idx)}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* Card D: Level-up Learnset Editor */}
            <div className="card-box" style={{ gap: 10, minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <button
                  type="button"
                  onClick={() => setLearnsetExpanded((v) => !v)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    color: 'var(--text-primary)',
                    fontWeight: 700,
                    fontSize: 13.5,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  {learnsetExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  <span>
                    📖 卡片 D · 升级招式表 ({speciesDraft.learnset.length} 招)
                  </span>
                </button>

                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-sm" onClick={handleSortLearnset}>
                    <ArrowUpDown size={12} /> 按等级排序
                  </button>
                  {currentSpeciesBase.learnsetSymbol && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        jumpToSourceIde(
                          `src/data/pokemon/level_up_learnsets/${
                            currentSpeciesBase.learnsetFile || speciesData.activeLearnsetFile
                          }`,
                          currentSpeciesBase.learnsetSymbol
                        )
                      }
                    >
                      <Code2 size={12} /> 源码查看招式表
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setLearnsetExpanded((v) => !v)}
                  >
                    {learnsetExpanded ? '收起' : '展开'}
                  </button>
                </div>
              </div>

              {learnsetExpanded && (
                <>
                  {/* Add Learnset Move Bar */}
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
                    <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--accent-jade-bright)' }}>
                      ➕ 添加升级招式（Lv.0 表示进化瞬间习得）
                    </div>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(min(135px, 100%), 1fr))',
                        gap: 6,
                        alignItems: 'end',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <label className="field-lbl">习得等级 (0~100)</label>
                        <input
                          type="number"
                          className="input mono"
                          min={0}
                          max={100}
                          value={addMoveLevel}
                          onChange={(e) =>
                            setAddMoveLevel(clampInt(parseInt(e.target.value, 10) || 0, 0, 100))
                          }
                        />
                      </div>

                      <div style={{ minWidth: 0 }}>
                        <label className="field-lbl">筛选招式</label>
                        <div style={{ position: 'relative' }}>
                          <Search
                            size={11}
                            style={{
                              position: 'absolute',
                              left: 7,
                              top: 9,
                              color: 'var(--text-muted)',
                            }}
                          />
                          <input
                            className="input"
                            style={{ paddingLeft: 23, paddingRight: addMoveSearch ? 24 : 6 }}
                            placeholder="搜 地震 / 喷射火焰 / 属性"
                            value={addMoveSearch}
                            onChange={(e) => setAddMoveSearch(e.target.value)}
                          />
                          {addMoveSearch && (
                            <button
                              type="button"
                              aria-label="清空招式筛选"
                              onClick={() => setAddMoveSearch('')}
                              style={{
                                position: 'absolute',
                                right: 3,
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
                      </div>

                      <div style={{ minWidth: 0 }}>
                        <label className="field-lbl">
                          选择招式 ({filteredAddLearnsetMoves.length})
                        </label>
                        <select
                          className="input"
                          style={{ minWidth: 0, maxWidth: '100%' }}
                          value={effectiveAddMoveMacro}
                          onChange={(e) => setAddMoveMacro(e.target.value)}
                        >
                          {filteredAddLearnsetMoves.map((mv) => {
                            const patch = editedMoves[mv.macro];
                            const effPow = patch?.power ?? mv.power;
                            const effType = getTypeDisplay(patch?.type ?? mv.type).cn;
                            return (
                              <option key={mv.macro} value={mv.macro}>
                                {mv.cn ? `${mv.cn} · ` : ''}
                                {mv.enName} [{effType}/威{effPow > 0 ? effPow : '—'}]
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ height: 31 }}
                        onClick={handleAddLearnsetMove}
                      >
                        <Plus size={13} /> ➕ 添加升级招式
                      </button>
                    </div>
                  </div>

                  {/* Learnset Rows */}
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5,
                      maxHeight: 340,
                      overflowY: 'auto',
                      paddingRight: 2,
                      minWidth: 0,
                    }}
                  >
                    {speciesDraft.learnset.map(([lv, mvMacro], idx) => {
                      const mv = moveByMacro.get(mvMacro);
                      const mvPatch = editedMoves[mvMacro];
                      const effPow = mvPatch?.power ?? mv?.power ?? 0;
                      const effType = mvPatch?.type ?? mv?.type ?? 'TYPE_NORMAL';
                      const effCat = mvPatch?.category ?? normalizeMoveCategory(mv?.category);
                      return (
                        <div
                          key={learnsetKeys[idx] || `ls_fb_${idx}`}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '5px 7px',
                            borderRadius: 'var(--radius-xs)',
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--border-subtle)',
                            minWidth: 0,
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 3,
                              flexShrink: 0,
                            }}
                          >
                            <span
                              className="mono"
                              style={{ fontSize: 11, color: 'var(--accent-sky)', fontWeight: 700 }}
                            >
                              Lv.
                            </span>
                            <input
                              type="number"
                              className="input mono"
                              min={0}
                              max={100}
                              aria-label={`招式 ${mv?.cn || mvMacro} 习得等级`}
                              style={{
                                width: 52,
                                height: 25,
                                padding: '0 4px',
                                textAlign: 'center',
                                fontSize: 11.5,
                              }}
                              value={lv}
                              onChange={(e) => {
                                const nextLv = clampInt(parseInt(e.target.value, 10) || 0, 0, 100);
                                updateSpeciesDraft((prev) => ({
                                  ...prev,
                                  learnset: prev.learnset.map((pair, i) =>
                                    i === idx ? ([nextLv, pair[1]] as [number, string]) : pair
                                  ),
                                }));
                              }}
                            />
                          </div>

                          <div
                            style={{
                              flex: 1,
                              minWidth: 0,
                              display: 'flex',
                              alignItems: 'center',
                              gap: 5,
                              flexWrap: 'wrap',
                            }}
                          >
                            <span
                              style={{
                                fontWeight: 600,
                                fontSize: 12,
                                color: 'var(--text-primary)',
                                wordBreak: 'break-word',
                              }}
                            >
                              {mv ? `${mv.cn ? `${mv.cn} · ` : ''}${mv.enName}` : mvMacro}
                            </span>
                            <TypeBadge type={effType} compact />
                            <span
                              className="badge"
                              style={{
                                fontSize: 10,
                                color:
                                  effPow > 0 ? 'var(--text-primary)' : 'var(--text-muted)',
                              }}
                            >
                              威力 {effPow > 0 ? effPow : '—'} · {MOVE_CAT_META[effCat].cn}
                            </span>
                          </div>

                          <button
                            type="button"
                            className="btn btn-sm btn-icon btn-danger"
                            style={{ width: 25, height: 25, flexShrink: 0 }}
                            aria-label="删除此升级招式"
                            title="删除此升级招式"
                            onClick={() => handleRemoveLearnsetRow(idx)}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {/* Bottom Save Convenience Bar */}
            <div
              className="card-box"
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                {speciesUnsaved
                  ? '⚠️ 当前宝可梦有未保存改动，记得点击右侧保存按钮！'
                  : '💡 保存后会缓存至本次工坊补丁，点顶栏「源码合体」即可云端编译进 ROM。'}
              </span>
              <button type="button" className="btn btn-primary" onClick={handleSaveSpecies}>
                <CheckCircle2 size={14} /> ✅ 保存该宝可梦改动
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  // ==================== Render Tab 3: Moves Workshop ====================
  const renderMovesTab = () => {
    const isMoveEdited = Boolean(moveDraft && editedMoves[moveDraft.moveMacro]);
    const baseTypeMacro = currentMoveBase ? typeEnToMacro(currentMoveBase.type) : 'TYPE_NORMAL';
    const baseCategory = currentMoveBase
      ? normalizeMoveCategory(currentMoveBase.category)
      : 'Physical';

    return (
      <div className="art-studio-layout">
        {/* Left Column: Searchable & Filterable 847 Moves Picker */}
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
              招式目录 ({movesAbilities.moves.length})
            </span>
            <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
              匹配 {filteredMovesList.length} 招
            </span>
          </div>

          {/* Search Input */}
          <div style={{ position: 'relative' }}>
            <Search
              size={13}
              style={{ position: 'absolute', left: 8, top: 9, color: 'var(--text-muted)' }}
            />
            <input
              className="input"
              style={{ paddingLeft: 26, paddingRight: moveSearch ? 28 : 8 }}
              placeholder="搜 喷射火焰 / Earthquake / MOVE_ (回车直选)"
              value={moveSearch}
              onChange={(e) => {
                setMoveSearch(e.target.value);
                setMoveVisibleLimit(LIST_PAGE_STEP);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && filteredMovesList.length > 0) {
                  loadMoveIntoEditor(filteredMovesList[0].macro);
                }
              }}
            />
            {moveSearch && (
              <button
                type="button"
                aria-label="清空招式搜索"
                onClick={() => {
                  setMoveSearch('');
                  setMoveVisibleLimit(LIST_PAGE_STEP);
                }}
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

          {/* Category Filter Pills */}
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {(
              [
                { id: 'all', label: '全部' },
                { id: 'Physical', label: '物理' },
                { id: 'Special', label: '特殊' },
                { id: 'Status', label: '变化' },
                { id: 'edited', label: `已改 (${editedMovesCount})` },
              ] as { id: MoveListFilter; label: string }[]
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                className={`btn btn-sm ${moveCategoryFilter === pill.id ? 'active' : ''}`}
                style={{
                  height: 23,
                  fontSize: 10.5,
                  padding: '0 7px',
                  color:
                    pill.id === 'edited' &&
                    moveCategoryFilter !== 'edited' &&
                    editedMovesCount > 0
                      ? 'var(--accent-jade-bright)'
                      : undefined,
                }}
                onClick={() => {
                  setMoveCategoryFilter(pill.id);
                  setMoveVisibleLimit(LIST_PAGE_STEP);
                }}
              >
                {pill.label}
              </button>
            ))}
          </div>

          {/* Type Filter Select */}
          <select
            className="input"
            style={{ height: 28, fontSize: 11.5, minWidth: 0, maxWidth: '100%' }}
            value={moveTypeFilter}
            onChange={(e) => {
              setMoveTypeFilter(e.target.value);
              setMoveVisibleLimit(LIST_PAGE_STEP);
            }}
          >
            <option value="all">全部属性（18 种）</option>
            {STANDARD_TYPES.map((t) => (
              <option key={t.macro} value={t.macro}>
                属性：{t.cn} ({t.en})
              </option>
            ))}
          </select>

          {/* Moves List */}
          <div className="art-studio-picker-list">
            {visibleMovesList.map((mv) => {
              const patch = editedMoves[mv.macro];
              const effPow = patch?.power ?? mv.power;
              const effPp = patch?.pp ?? mv.pp;
              const effType = getTypeDisplay(patch?.type ?? mv.type);
              const effCat = patch?.category ?? normalizeMoveCategory(mv.category);
              const isEdited = Boolean(patch);
              return (
                <button
                  key={mv.macro}
                  type="button"
                  className={`map-tree-btn ${selectedMoveMacro === mv.macro ? 'active' : ''}`}
                  onClick={() => loadMoveIntoEditor(mv.macro)}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={`${mv.cn || mv.enName} (${mv.macro})`}
                    >
                      {mv.cn ? `${mv.cn} ` : ''}
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        {mv.enName}
                      </span>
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
                      <span style={{ color: effType.color, fontWeight: 600 }}>{effType.cn}</span> ·{' '}
                      {MOVE_CAT_META[effCat].cn} · 威{effPow > 0 ? effPow : '—'} · PP {effPp}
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

            {filteredMovesList.length > visibleMovesList.length && (
              <div style={{ display: 'flex', gap: 4, padding: 4 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ flex: 1, fontSize: 11 }}
                  onClick={() => setMoveVisibleLimit((n) => n + LIST_PAGE_STEP)}
                >
                  加载更多 ({filteredMovesList.length - visibleMovesList.length} 剩余)
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ fontSize: 11 }}
                  onClick={() => setMoveVisibleLimit(filteredMovesList.length)}
                >
                  全部显示
                </button>
              </div>
            )}

            {filteredMovesList.length === 0 && (
              <div
                style={{
                  padding: 14,
                  textAlign: 'center',
                  fontSize: 12,
                  color: 'var(--text-muted)',
                }}
              >
                {moveCategoryFilter === 'edited'
                  ? '暂无已修改的招式，快去挑个技能加强吧~'
                  : '没有匹配的招式，请调整搜索词或属性/分类筛选~'}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Move Editor */}
        {!moveDraft || !currentMoveBase ? (
          <div
            className="card-box"
            style={{ padding: 20, textAlign: 'center', color: 'var(--text-muted)' }}
          >
            请从左侧选择一个招式开始微调。
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
            {/* Identity & Actions Card */}
            <div className="card-box" style={{ gap: 8, minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <div style={{ minWidth: 0, flex: '1 1 210px' }}>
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
                      {currentMoveBase.cn
                        ? `${currentMoveBase.cn} · ${currentMoveBase.enName}`
                        : currentMoveBase.enName}
                    </span>
                    <TypeBadge type={moveDraft.type} compact />
                    <span
                      className="badge"
                      style={{
                        color: MOVE_CAT_META[moveDraft.category].color,
                        borderColor: `${MOVE_CAT_META[moveDraft.category].color}55`,
                      }}
                    >
                      {MOVE_CAT_META[moveDraft.category].cn}
                    </span>
                    {isMoveEdited && (
                      <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                        已改
                      </span>
                    )}
                    {moveUnsaved && (
                      <span className="badge" style={{ color: 'var(--accent-amber)' }}>
                        未保存
                      </span>
                    )}
                  </div>
                  <div
                    className="mono"
                    style={{
                      fontSize: 11,
                      color: 'var(--text-muted)',
                      marginTop: 2,
                      wordBreak: 'break-all',
                    }}
                  >
                    {moveDraft.moveMacro} · src/data/moves_info.h
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 7 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        jumpToSourceIde('src/data/moves_info.h', `[${moveDraft.moveMacro}]`)
                      }
                    >
                      <Code2 size={12} /> 去源码工坊直看 moves_info.h
                    </button>
                    {(isMoveEdited || moveUnsaved) && (
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={handleResetCurrentMove}
                      >
                        <RotateCcw size={12} /> 撤销修改
                      </button>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ flexShrink: 0 }}
                  onClick={handleSaveMove}
                >
                  <CheckCircle2 size={14} /> ✅ 保存该招式改动
                </button>
              </div>
            </div>

            {/* Parameters Editor Card */}
            <div className="card-box" style={{ gap: 12, minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>💥 核心招式数值调节</span>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-amber"
                    onClick={() => {
                      updateMoveDraft((prev) => ({ ...prev, accuracy: 100 }));
                      onNotify('🎯 已将命中率设为 100%！记得保存~');
                    }}
                  >
                    🎯 命中拉满 100%
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ color: 'var(--accent-sky)' }}
                    onClick={() => {
                      updateMoveDraft((prev) => ({ ...prev, accuracy: 0 }));
                      onNotify('✨ 已设为必中招式 (accuracy = 0)！记得保存~');
                    }}
                  >
                    ✨ 设为必中 (0)
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      updateMoveDraft((prev) => ({
                        ...prev,
                        pp: clampInt(prev.pp + 5, 1, 40),
                      }));
                      onNotify('🔋 PP 已 +5（上限 40）！记得保存~');
                    }}
                  >
                    🔋 PP+5
                  </button>
                </div>
              </div>

              {/* Power / Accuracy / PP Grid */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(170px, 100%), 1fr))',
                  gap: 10,
                }}
              >
                {/* Power */}
                <div style={{ minWidth: 0 }}>
                  <label className="field-lbl">
                    威力 (0~255 · 原版 {currentMoveBase.power})
                  </label>
                  <input
                    type="number"
                    className="input mono"
                    min={0}
                    max={255}
                    value={moveDraft.power}
                    onChange={(e) =>
                      updateMoveDraft((prev) => ({
                        ...prev,
                        power: clampInt(parseInt(e.target.value, 10) || 0, 0, 255),
                      }))
                    }
                  />
                  <div
                    style={{
                      marginTop: 5,
                      height: 6,
                      borderRadius: 99,
                      background: 'var(--bg-input)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${Math.min(100, (moveDraft.power / 255) * 100)}%`,
                        height: '100%',
                        background:
                          moveDraft.power === 0
                            ? 'var(--text-muted)'
                            : getStatBarColor(Math.round(moveDraft.power * 0.9)),
                        transition: 'width 0.14s ease',
                      }}
                    />
                  </div>
                </div>

                {/* Accuracy */}
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 4,
                      marginBottom: 3,
                    }}
                  >
                    <label className="field-lbl" style={{ marginBottom: 0 }}>
                      命中率 (0=必中, 1~100)
                    </label>
                    {moveDraft.accuracy !== null && (
                      <button
                        type="button"
                        onClick={() => updateMoveDraft((prev) => ({ ...prev, accuracy: null }))}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--accent-sky)',
                          fontSize: 10.5,
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        保持原版
                      </button>
                    )}
                  </div>
                  <input
                    type="number"
                    className="input mono"
                    min={0}
                    max={100}
                    placeholder="留空=保持原版 (0=必中)"
                    value={moveDraft.accuracy === null ? '' : String(moveDraft.accuracy)}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (raw === '') {
                        updateMoveDraft((prev) => ({ ...prev, accuracy: null }));
                      } else {
                        updateMoveDraft((prev) => ({
                          ...prev,
                          accuracy: clampInt(parseInt(raw, 10) || 0, 0, 100),
                        }));
                      }
                    }}
                  />
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 3 }}>
                    {moveDraft.accuracy === null
                      ? '留空不覆盖原版命中率；输入 0=必中 或 1~100'
                      : moveDraft.accuracy === 0
                        ? '✨ 当前：必中（无视命中/闪避）'
                        : `当前覆盖为 ${moveDraft.accuracy}% 命中率`}
                  </div>
                </div>

                {/* PP */}
                <div style={{ minWidth: 0 }}>
                  <label className="field-lbl">PP (1~40 · 原版 {currentMoveBase.pp})</label>
                  <input
                    type="number"
                    className="input mono"
                    min={1}
                    max={40}
                    value={moveDraft.pp}
                    onChange={(e) =>
                      updateMoveDraft((prev) => ({
                        ...prev,
                        pp: clampInt(parseInt(e.target.value, 10) || 1, 1, 40),
                      }))
                    }
                  />
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 3 }}>
                    最大 PP 提升剂后上限 = {Math.floor(moveDraft.pp * 1.6)}
                  </div>
                </div>
              </div>

              {/* Type & Category */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(210px, 100%), 1fr))',
                  gap: 10,
                }}
              >
                {/* Move Type */}
                <div style={{ minWidth: 0 }}>
                  <label className="field-lbl">
                    招式属性 (TYPE_* · 原版 {getTypeDisplay(baseTypeMacro).cn})
                  </label>
                  <select
                    className="input"
                    style={{ minWidth: 0, maxWidth: '100%' }}
                    value={moveDraft.type}
                    onChange={(e) =>
                      updateMoveDraft((prev) => ({ ...prev, type: e.target.value }))
                    }
                  >
                    {!TYPE_BY_MACRO.has(moveDraft.type) && (
                      <option value={moveDraft.type}>
                        {getTypeDisplay(moveDraft.type).cn} ({moveDraft.type})
                      </option>
                    )}
                    {STANDARD_TYPES.map((t) => (
                      <option key={t.macro} value={t.macro}>
                        {t.cn} · {t.en} ({t.macro})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Move Category */}
                <div style={{ minWidth: 0 }}>
                  <label className="field-lbl">
                    招式分类 (原版 {MOVE_CAT_META[baseCategory].cn})
                  </label>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: 6,
                    }}
                  >
                    {(
                      [
                        { val: 'Physical' as const, label: '物理', icon: Swords },
                        { val: 'Special' as const, label: '特殊', icon: Flame },
                        { val: 'Status' as const, label: '变化', icon: Shield },
                      ] as const
                    ).map((cat) => {
                      const IconComp = cat.icon;
                      const active = moveDraft.category === cat.val;
                      return (
                        <button
                          key={cat.val}
                          type="button"
                          className={`btn btn-sm ${active ? 'active' : ''}`}
                          style={{
                            height: 31,
                            padding: '0 6px',
                            borderColor: active ? MOVE_CAT_META[cat.val].color : undefined,
                            color: active ? MOVE_CAT_META[cat.val].color : undefined,
                          }}
                          onClick={() =>
                            updateMoveDraft((prev) => ({ ...prev, category: cat.val }))
                          }
                        >
                          <IconComp size={12} /> {cat.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Live Preview Box */}
              <div
                style={{
                  padding: '9px 11px',
                  borderRadius: 'var(--radius-xs)',
                  background: 'var(--bg-surface)',
                  border: `1px solid ${getTypeDisplay(moveDraft.type).color}44`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  minWidth: 0,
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
                  <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    实时招式卡预览
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                    <TypeBadge type={moveDraft.type} compact />
                    <span
                      className="badge"
                      style={{ color: MOVE_CAT_META[moveDraft.category].color }}
                    >
                      {MOVE_CAT_META[moveDraft.category].cn} ({moveDraft.category})
                    </span>
                  </div>
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                    gap: 6,
                    textAlign: 'center',
                  }}
                >
                  <div
                    style={{
                      padding: '5px 4px',
                      borderRadius: 5,
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>威力</div>
                    <div className="mono" style={{ fontWeight: 700, fontSize: 14 }}>
                      {moveDraft.power > 0 ? moveDraft.power : '—'}
                    </div>
                  </div>
                  <div
                    style={{
                      padding: '5px 4px',
                      borderRadius: 5,
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>命中率</div>
                    <div className="mono" style={{ fontWeight: 700, fontSize: 14 }}>
                      {moveDraft.accuracy === null
                        ? '原版'
                        : moveDraft.accuracy === 0
                          ? '必中'
                          : `${moveDraft.accuracy}%`}
                    </div>
                  </div>
                  <div
                    style={{
                      padding: '5px 4px',
                      borderRadius: 5,
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>PP</div>
                    <div className="mono" style={{ fontWeight: 700, fontSize: 14 }}>
                      {moveDraft.pp}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Save Bar */}
            <div
              className="card-box"
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                {moveUnsaved
                  ? '⚠️ 当前招式有未保存改动，记得点击右侧保存按钮！'
                  : '💡 招式改动会精准写入 src/data/moves_info.h 对应字段，保留其余原版特效代码。'}
              </span>
              <button type="button" className="btn btn-primary" onClick={handleSaveMove}>
                <CheckCircle2 size={14} /> ✅ 保存该招式改动
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  // ==================== Modal Shell ====================
  const totalChangesCount =
    (startersDirty ? 1 : 0) + editedSpeciesCount + editedMovesCount;

  return (
    <div className="modal-overlay" onClick={guardedClose}>
      <div
        className="modal-window"
        style={{ width: 'min(1140px, 100%)', maxHeight: '94vh' }}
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
            <Dna size={17} color="var(--accent-jade-bright)" style={{ flexShrink: 0 }} />
            <span>宝可梦数值 / 进化 / 招式 & 御三家工坊</span>
            {totalChangesCount > 0 && (
              <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                {startersDirty ? '御三家已改' : ''}
                {startersDirty && (editedSpeciesCount > 0 || editedMovesCount > 0) ? ' · ' : ''}
                {editedSpeciesCount > 0 ? `${editedSpeciesCount} 精灵` : ''}
                {editedSpeciesCount > 0 && editedMovesCount > 0 ? ' · ' : ''}
                {editedMovesCount > 0 ? `${editedMovesCount} 招式` : ''}
              </span>
            )}
            {hasAnyUnsaved && (
              <span className="badge" style={{ color: 'var(--accent-amber)' }}>
                有未保存草稿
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

        {/* 3-Tab Switcher Bar */}
        <div
          style={{
            padding: '8px 14px',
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
              className={`btn btn-sm ${tab === 'starters' ? 'active' : ''}`}
              onClick={() => handleTabSwitch('starters')}
            >
              <Sprout size={13} /> 🌱 开局御三家
              {startersDirty && (
                <span className="badge" style={{ marginLeft: 2, color: 'var(--accent-jade-bright)' }}>
                  已改
                </span>
              )}
            </button>

            <button
              type="button"
              className={`btn btn-sm ${tab === 'species' ? 'active' : ''}`}
              onClick={() => handleTabSwitch('species')}
            >
              <Dna size={13} /> 🧬 宝可梦数值/进化 ({editableSpeciesList.length})
              {editedSpeciesCount > 0 && (
                <span className="badge" style={{ marginLeft: 2, color: 'var(--accent-jade-bright)' }}>
                  {editedSpeciesCount}
                </span>
              )}
            </button>

            <button
              type="button"
              className={`btn btn-sm ${tab === 'moves' ? 'active' : ''}`}
              onClick={() => handleTabSwitch('moves')}
            >
              <Flame size={13} /> 💥 招式微调 ({movesAbilities.moves.length})
              {editedMovesCount > 0 && (
                <span className="badge" style={{ marginLeft: 2, color: 'var(--accent-jade-bright)' }}>
                  {editedMovesCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Main Scrollable Body */}
        <div className="panel-body">
          {tab === 'starters' && renderStartersTab()}
          {tab === 'species' && renderSpeciesTab()}
          {tab === 'moves' && renderMovesTab()}
        </div>
      </div>
    </div>
  );
};
