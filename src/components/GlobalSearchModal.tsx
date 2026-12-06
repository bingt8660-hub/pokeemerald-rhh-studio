import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Edit3,
  Flag,
  MapPin,
  MessageSquareText,
  Package,
  Replace,
  RotateCcw,
  Save,
  ScrollText,
  Search,
  Sparkles,
  Swords,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { findUnsupportedGbaChars, isStudioChineseLoaded } from '../rom/chineseCharmap';
import { getObjGfxCnLabel } from '../rom/i18nCn';
import { updateDialogueLabelInScriptsInc } from '../rom/scriptDialogue';
import type {
  DecompScriptsBundle,
  EditableMapState,
  EditableTrainerData,
  RhhItemOption,
  RhhManifest,
  SpeciesEntry,
  TrainerCategory,
  TrainersCatalogData,
} from '../rom/types';

export interface GlobalSearchModalProps {
  manifest: RhhManifest;
  activeMapKey: string;
  modifiedMaps: Map<string, EditableMapState>;
  decompScripts: DecompScriptsBundle | null;
  speciesList: SpeciesEntry[];
  itemsList: RhhItemOption[];
  trainersCatalog: TrainersCatalogData | null;
  onJumpToMap: (group: number, num: number, opts?: { selectNpcIndex?: number }) => void;
  onUpdateMapDialogue: (args: {
    group: number;
    num: number;
    mapName: string;
    nextScriptsInc: string;
    description: string;
  }) => void;
  onBatchUpdateMapDialogues: (
    updates: {
      group: number;
      num: number;
      mapName: string;
      nextScriptsInc: string;
    }[],
    description: string
  ) => void;
  onOpenSourceIde: (filePath: string, searchQuery?: string) => void;
  onOpenWorkshop: (kind: 'species' | 'items' | 'trainers') => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

type SearchScope = 'all' | 'dialogue' | 'map' | 'npc' | 'script' | 'flag' | 'catalog';
type CatalogSubFilter = 'all' | 'trainers' | 'species' | 'items';

interface MapMetaEntry {
  key: string;
  group: number;
  num: number;
  id: string;
  name: string;
  label: string;
  groupName: string;
  groupLabel: string;
  isModified: boolean;
  isNewMap: boolean;
  searchLower: string;
}

interface ParsedDialogueBlock {
  label: string;
  labelLower: string;
  isDoubleColon: boolean;
  lineStart: number;
  lineEnd: number;
  rawText: string;
  editText: string;
  editLower: string;
  canInlineEdit: boolean;
  npcIndex: number | null;
  npcScriptSymbol: string | null;
}

interface ParsedScriptLabel {
  label: string;
  labelLower: string;
  isDoubleColon: boolean;
  isDialogue: boolean;
  refKind: 'entry' | 'dialogue' | 'sub' | 'msg';
  lineNo: number;
  preview: string;
  npcIndex: number | null;
}

interface ParsedFlagMapUsage {
  count: number;
  firstLine: number;
  npcIndices: number[];
  fromScript: boolean;
  fromNpc: boolean;
  fromCoord: boolean;
}

interface ParsedMapScripts {
  dialogues: ParsedDialogueBlock[];
  scripts: ParsedScriptLabel[];
  flags: Map<string, ParsedFlagMapUsage>;
}

interface IndexedDialogueItem extends ParsedDialogueBlock {
  uid: string;
  mapKey: string;
  group: number;
  num: number;
  mapName: string;
  mapLabel: string;
  isModified: boolean;
}

interface MatchedDialogueItem {
  item: IndexedDialogueItem;
  matchesText: boolean;
  matchesLabel: boolean;
  matchCount: number;
  touchesControlToken: boolean;
}

interface IndexedNpcItem {
  uid: string;
  mapKey: string;
  group: number;
  num: number;
  mapName: string;
  mapLabel: string;
  npcIndex: number;
  isFromModified: boolean;
  isStaticMon: boolean;
  isShinyMon: boolean;
  displayTitle: string;
  subtitle: string;
  localIdSymbol: string;
  scriptSymbol: string;
  flagSymbol: string;
  trainerTypeSymbol: string;
  coordsLabel: string | null;
  searchLower: string;
}

interface IndexedScriptItem extends ParsedScriptLabel {
  uid: string;
  mapKey: string;
  group: number;
  num: number;
  mapName: string;
  mapLabel: string;
  isModified: boolean;
}

interface GroupedFlagRef {
  mapKey: string;
  group: number;
  num: number;
  mapName: string;
  mapLabel: string;
  isModified: boolean;
  count: number;
  firstLine: number;
  firstNpcIndex: number | null;
  fromScript: boolean;
  fromNpc: boolean;
  fromCoord: boolean;
}

interface GroupedFlagItem {
  symbol: string;
  symbolLower: string;
  kind: 'FLAG' | 'VAR';
  isUnused: boolean;
  totalRefs: number;
  maps: GroupedFlagRef[];
}

type CatalogHit =
  | {
      kind: 'trainers';
      uid: string;
      id: number;
      title: string;
      macro: string;
      subtitle: string;
      badge: string;
      trainer: EditableTrainerData;
    }
  | {
      kind: 'species';
      uid: string;
      id: number;
      title: string;
      macro: string;
      subtitle: string;
      badge: string;
      species: SpeciesEntry;
    }
  | {
      kind: 'items';
      uid: string;
      id: number;
      title: string;
      macro: string;
      subtitle: string;
      badge: string;
      item: RhhItemOption;
    };

const PAGE_SIZE = 40;
const DEBOUNCE_MS = 120;

const LABEL_DECL_RE = /^([A-Za-z0-9_]+)(::?)\s*$/;
const STRING_LINE_RE = /^\.string\s+"(.*)"$/;
const FLAG_VAR_RE = /\b(?:FLAG|VAR)_[A-Za-z0-9_]+\b/g;
const CONTROL_TOKEN_RE = /\{[A-Za-z0-9_ ]+\}|\\[npl]/g;
const MSGBOX_RE = /^(?:msgbox|message)\s+([A-Za-z0-9_]+)/;
const LOADWORD_RE = /^loadword\s+\d+\s*,\s*([A-Za-z0-9_]+)/;
const BUFFERSTR_RE = /^bufferstring\s+\S+\s*,\s*([A-Za-z0-9_]+)/;
const CALL_GOTO_RE = /^(?:call|goto)\s+([A-Za-z0-9_]+)/;
const COND_BRANCH_RE = /^(?:call_if_\w+|goto_if_\w+|case)\s+.+,\s*([A-Za-z0-9_]+)\s*$/;
const MAP_SCRIPT_RE = /^map_script\s+\S+\s*,\s*([A-Za-z0-9_]+)/;
const TRAINERBATTLE_RE = /^trainerbattle_\w+\s+(.+)$/;
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

const QUICK_EXAMPLES: { label: string; query: string; scope?: SearchScope; highlight?: boolean }[] = [
  { label: '博士', query: '博士', highlight: true },
  { label: '宝可梦', query: '宝可梦', highlight: true },
  { label: 'FLAG_UNUSED', query: 'FLAG_UNUSED', scope: 'flag', highlight: true },
  { label: '烈空坐', query: '烈空坐', highlight: true },
  { label: '大师球', query: '大师球', highlight: true },
  { label: '{PLAYER}', query: '{PLAYER}', scope: 'dialogue' },
  { label: 'Birch', query: 'Birch' },
  { label: '0:9 未白镇', query: '0:9', scope: 'map' },
  { label: 'VAR_LITTLEROOT', query: 'VAR_LITTLEROOT', scope: 'flag' },
  { label: '皮卡丘', query: '皮卡丘' },
];

const QUICK_INSERT_TOKENS: { label: string; insert: string; title: string }[] = [
  { label: '\\n 换行', insert: '\n', title: '插入换行（保存为多行 .string ...\\n）' },
  { label: '\\p 翻页', insert: '\\p', title: '插入清屏翻页符 \\p（后续文字直接紧接，无需再按 Enter）' },
  { label: '\\l 滚行', insert: '\\l', title: '插入上滚一行符 \\l（后续文字直接紧接，无需再按 Enter）' },
  { label: '{PLAYER}', insert: '{PLAYER}', title: '插入主角名称占位符 {PLAYER}' },
];

const TRAINER_CATEGORY_CN: Record<TrainerCategory, string> = {
  custom: '原创',
  gym: '道馆',
  elite4: '天王/冠军',
  rival: '劲敌',
  boss: '首领',
  other: '普通',
};

function isValidSymbol(sym: string | undefined | null): sym is string {
  if (!sym) return false;
  const s = sym.trim();
  return s.length > 0 && s !== '0' && s !== '0x0' && s !== 'NULL';
}

function stripValidGbaControlTokens(str: string): string {
  return (str || '').replace(CONTROL_TOKEN_RE, '');
}

function findUnsupportedDialogueChars(str: string): string[] {
  return findUnsupportedGbaChars(stripValidGbaControlTokens(str));
}

function getEffectiveScriptsInc(
  mapKey: string,
  mapName: string,
  modifiedMaps: Map<string, EditableMapState>,
  decompScripts: DecompScriptsBundle | null
): string | null {
  const mod = modifiedMaps.get(mapKey);
  if (mod && typeof mod.scriptsInc === 'string') return mod.scriptsInc;
  const base = decompScripts?.[mapName]?.scriptsInc;
  return typeof base === 'string' ? base : null;
}

function countLiteralOccurrences(text: string, needle: string, caseSensitive: boolean): number {
  if (!needle) return 0;
  const hay = caseSensitive ? text : text.toLowerCase();
  const sub = caseSensitive ? needle : needle.toLowerCase();
  let count = 0;
  let pos = 0;
  while (pos <= hay.length - sub.length) {
    const idx = hay.indexOf(sub, pos);
    if (idx < 0) break;
    count++;
    pos = idx + sub.length;
  }
  return count;
}

function replaceLiteralAll(
  text: string,
  needle: string,
  replacement: string,
  caseSensitive: boolean
): string {
  if (!needle) return text;
  const hay = caseSensitive ? text : text.toLowerCase();
  const sub = caseSensitive ? needle : needle.toLowerCase();
  let out = '';
  let pos = 0;
  let found = false;
  while (pos <= hay.length - sub.length) {
    const idx = hay.indexOf(sub, pos);
    if (idx < 0) break;
    found = true;
    out += text.slice(pos, idx) + replacement;
    pos = idx + sub.length;
  }
  if (!found) return text;
  return out + text.slice(pos);
}

function splitByLiteralMatch(
  text: string,
  needle: string,
  caseSensitive: boolean
): { text: string; isMatch: boolean }[] {
  if (!needle || !text) return [{ text, isMatch: false }];
  const hay = caseSensitive ? text : text.toLowerCase();
  const sub = caseSensitive ? needle : needle.toLowerCase();
  const parts: { text: string; isMatch: boolean }[] = [];
  let pos = 0;
  while (pos <= hay.length - sub.length) {
    const idx = hay.indexOf(sub, pos);
    if (idx < 0) break;
    if (idx > pos) parts.push({ text: text.slice(pos, idx), isMatch: false });
    parts.push({ text: text.slice(idx, idx + sub.length), isMatch: true });
    pos = idx + sub.length;
  }
  if (pos < text.length) parts.push({ text: text.slice(pos), isMatch: false });
  return parts.length > 0 ? parts : [{ text, isMatch: false }];
}

function doesReplaceTouchControlToken(
  text: string,
  needle: string,
  caseSensitive: boolean
): boolean {
  if (!needle || !text) return false;
  const tokenSpans: [number, number][] = [];
  CONTROL_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CONTROL_TOKEN_RE.exec(text)) !== null) {
    tokenSpans.push([m.index, m.index + m[0].length]);
  }
  if (tokenSpans.length === 0) return false;

  const hay = caseSensitive ? text : text.toLowerCase();
  const sub = caseSensitive ? needle : needle.toLowerCase();
  let pos = 0;
  while (pos <= hay.length - sub.length) {
    const idx = hay.indexOf(sub, pos);
    if (idx < 0) break;
    const end = idx + sub.length;
    for (const [ts, te] of tokenSpans) {
      if (idx < te && end > ts) return true;
    }
    pos = end;
  }
  return false;
}

const HIGHLIGHT_MARK_STYLE: React.CSSProperties = {
  background: 'hsla(38, 92%, 56%, 0.28)',
  color: 'var(--text-primary)',
  borderRadius: 3,
  padding: '0 2px',
  fontWeight: 600,
};

const DIFF_DEL_STYLE: React.CSSProperties = {
  background: 'hsla(4, 78%, 58%, 0.24)',
  color: '#fca5a5',
  borderRadius: 3,
  padding: '0 2px',
  textDecoration: 'line-through',
};

const DIFF_ADD_STYLE: React.CSSProperties = {
  background: 'hsla(156, 74%, 52%, 0.24)',
  color: '#6ee7b7',
  borderRadius: 3,
  padding: '0 2px',
  fontWeight: 600,
};

const CTRL_PILL_BASE: React.CSSProperties = {
  display: 'inline-block',
  fontFamily: 'var(--font-mono)',
  fontSize: 9.5,
  lineHeight: 1.35,
  padding: '0 4px',
  marginLeft: 3,
  borderRadius: 3,
  verticalAlign: 'middle',
  userSelect: 'none',
};

function renderHighlightedText(
  text: string,
  needle: string,
  caseSensitive = false
): React.ReactNode {
  if (!needle || !text) return text;
  const parts = splitByLiteralMatch(text, needle, caseSensitive);
  if (parts.length === 1 && !parts[0].isMatch) return text;
  return parts.map((p, idx) =>
    p.isMatch ? (
      <mark key={idx} style={HIGHLIGHT_MARK_STYLE}>
        {p.text}
      </mark>
    ) : (
      <React.Fragment key={idx}>{p.text}</React.Fragment>
    )
  );
}

function renderMatchedSegment(
  segment: string,
  needle: string,
  caseSensitive: boolean,
  mode: 'view' | 'before' | 'after',
  replacement: string,
  keyPrefix: string
): React.ReactNode {
  if (!segment) return null;
  const parts = splitByLiteralMatch(segment, needle, caseSensitive);
  if (parts.length === 1 && !parts[0].isMatch) return segment;
  return parts.map((p, i) => {
    if (!p.isMatch) {
      return <React.Fragment key={`${keyPrefix}-${i}`}>{p.text}</React.Fragment>;
    }
    if (mode === 'before') {
      return (
        <mark key={`${keyPrefix}-${i}`} style={DIFF_DEL_STYLE}>
          {p.text}
        </mark>
      );
    }
    if (mode === 'after') {
      if (replacement.length === 0) {
        return (
          <span
            key={`${keyPrefix}-${i}`}
            style={{
              ...DIFF_ADD_STYLE,
              fontSize: 10,
              fontStyle: 'italic',
              opacity: 0.85,
            }}
          >
            (删)
          </span>
        );
      }
      return (
        <mark key={`${keyPrefix}-${i}`} style={DIFF_ADD_STYLE}>
          {replacement}
        </mark>
      );
    }
    return (
      <mark key={`${keyPrefix}-${i}`} style={HIGHLIGHT_MARK_STYLE}>
        {p.text}
      </mark>
    );
  });
}

function renderDialogueRichText(
  editText: string,
  needle: string,
  caseSensitive: boolean,
  mode: 'view' | 'before' | 'after',
  replacement = ''
): React.ReactNode {
  if (!editText) return <span style={{ color: 'var(--text-muted)' }}>(空文本)</span>;
  const rawMode = needle.includes('\\');
  if (rawMode) {
    const lines = editText.split('\n');
    return lines.map((line, li) => (
      <React.Fragment key={li}>
        {renderMatchedSegment(line, needle, caseSensitive, mode, replacement, `r${li}`)}
        {li < lines.length - 1 && <br />}
      </React.Fragment>
    ));
  }

  const tokens = editText.split(/(\n|\\p|\\l)/g);
  return tokens.map((tok, ti) => {
    if (tok === '\n') {
      return <br key={`t${ti}`} />;
    }
    if (tok === '\\p') {
      return (
        <React.Fragment key={`t${ti}`}>
          <span
            style={{
              ...CTRL_PILL_BASE,
              background: 'hsla(199, 86%, 58%, 0.14)',
              border: '1px solid hsla(199, 86%, 58%, 0.35)',
              color: 'var(--accent-sky)',
            }}
            title="翻页符 \\p"
          >
            ⏎\p
          </span>
          {ti < tokens.length - 1 && tokens[ti + 1] !== '' && <br />}
        </React.Fragment>
      );
    }
    if (tok === '\\l') {
      return (
        <React.Fragment key={`t${ti}`}>
          <span
            style={{
              ...CTRL_PILL_BASE,
              background: 'hsla(165, 14%, 82%, 0.08)',
              border: '1px solid var(--border-default)',
              color: 'var(--text-secondary)',
            }}
            title="滚行符 \\l"
          >
            ↳\l
          </span>
          {ti < tokens.length - 1 && tokens[ti + 1] !== '' && <br />}
        </React.Fragment>
      );
    }
    return (
      <React.Fragment key={`t${ti}`}>
        {renderMatchedSegment(tok, needle, caseSensitive, mode, replacement, `s${ti}`)}
      </React.Fragment>
    );
  });
}

function parseMapScripts(
  scriptsInc: string | null,
  npcScriptSymbols: (string | undefined)[],
  npcFlagSymbols: (string | undefined)[],
  coordVarSymbols: (string | undefined)[]
): ParsedMapScripts {
  const flags = new Map<string, ParsedFlagMapUsage>();

  const recordFlag = (
    sym: string,
    opts: { lineNo?: number; npcIndex?: number; fromScript?: boolean; fromNpc?: boolean; fromCoord?: boolean }
  ) => {
    let entry = flags.get(sym);
    if (!entry) {
      entry = {
        count: 0,
        firstLine: opts.lineNo ?? 0,
        npcIndices: [],
        fromScript: false,
        fromNpc: false,
        fromCoord: false,
      };
      flags.set(sym, entry);
    }
    entry.count++;
    if (opts.lineNo && (entry.firstLine === 0 || opts.lineNo < entry.firstLine)) {
      entry.firstLine = opts.lineNo;
    }
    if (opts.npcIndex !== undefined && !entry.npcIndices.includes(opts.npcIndex)) {
      entry.npcIndices.push(opts.npcIndex);
    }
    if (opts.fromScript) entry.fromScript = true;
    if (opts.fromNpc) entry.fromNpc = true;
    if (opts.fromCoord) entry.fromCoord = true;
  };

  for (let i = 0; i < npcFlagSymbols.length; i++) {
    const fs = npcFlagSymbols[i]?.trim();
    if (fs && (fs.startsWith('FLAG_') || fs.startsWith('VAR_'))) {
      recordFlag(fs, { npcIndex: i, fromNpc: true });
    }
  }
  for (const vsRaw of coordVarSymbols) {
    const vs = vsRaw?.trim();
    if (vs && (vs.startsWith('FLAG_') || vs.startsWith('VAR_'))) {
      recordFlag(vs, { fromCoord: true });
    }
  }

  if (!scriptsInc) {
    return { dialogues: [], scripts: [], flags };
  }

  const lines = scriptsInc.split(/\r?\n/);

  interface RawLabelInfo {
    label: string;
    isDoubleColon: boolean;
    lineNo: number;
    firstCodePreview: string;
    strParts: string[];
    firstStrLine: number;
    lastStrLine: number;
    hasInterleavedNonString: boolean;
  }

  const rawLabels: RawLabelInfo[] = [];
  const seenLabels = new Set<string>();
  const callEdges = new Map<string, string[]>();
  const referencedByMsg = new Set<string>();
  const referencedByBranch = new Set<string>();

  const pushEdge = (from: string, to: string) => {
    if (!IDENT_RE.test(to)) return;
    let list = callEdges.get(from);
    if (!list) {
      list = [];
      callEdges.set(from, list);
    }
    list.push(to);
  };

  let cur: RawLabelInfo | null = null;
  let sawOtherAfterString = false;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const lblM = LABEL_DECL_RE.exec(trimmed);
    if (lblM) {
      const name = lblM[1];
      if (!seenLabels.has(name)) {
        seenLabels.add(name);
        cur = {
          label: name,
          isDoubleColon: lblM[2] === '::',
          lineNo: i + 1,
          firstCodePreview: '',
          strParts: [],
          firstStrLine: -1,
          lastStrLine: -1,
          hasInterleavedNonString: false,
        };
        rawLabels.push(cur);
      } else {
        cur = null;
      }
      sawOtherAfterString = false;
      continue;
    }

    if (trimmed.startsWith('@') || trimmed.startsWith('//')) continue;

    const strM = STRING_LINE_RE.exec(trimmed);
    if (strM) {
      if (cur) {
        if (cur.firstStrLine < 0) cur.firstStrLine = i;
        else if (sawOtherAfterString) cur.hasInterleavedNonString = true;
        cur.lastStrLine = i;
        cur.strParts.push(strM[1]);
        if (!cur.firstCodePreview) cur.firstCodePreview = trimmed;
      }
      sawOtherAfterString = false;
      continue;
    }

    // Strip inline assembly comment (safe since .string lines are already handled above)
    const atIdx = trimmed.indexOf('@');
    const code = atIdx >= 0 ? trimmed.slice(0, atIdx).trim() : trimmed;
    if (!code) continue;

    // Collect FLAG_* / VAR_* tokens (preserving lowercase x like FLAG_UNUSED_0x020)
    if (code.includes('FLAG_') || code.includes('VAR_')) {
      FLAG_VAR_RE.lastIndex = 0;
      let fm: RegExpExecArray | null;
      while ((fm = FLAG_VAR_RE.exec(code)) !== null) {
        recordFlag(fm[0], { lineNo: i + 1, fromScript: true });
      }
    }

    if (!cur) continue;
    if (cur.firstStrLine >= 0) sawOtherAfterString = true;
    if (!cur.firstCodePreview) cur.firstCodePreview = code;

    const msgM = MSGBOX_RE.exec(code);
    if (msgM) {
      referencedByMsg.add(msgM[1]);
      pushEdge(cur.label, msgM[1]);
      continue;
    }

    const lwM = LOADWORD_RE.exec(code);
    if (lwM) {
      referencedByMsg.add(lwM[1]);
      pushEdge(cur.label, lwM[1]);
      continue;
    }

    const bsM = BUFFERSTR_RE.exec(code);
    if (bsM) {
      referencedByMsg.add(bsM[1]);
      pushEdge(cur.label, bsM[1]);
      continue;
    }

    const tbM = TRAINERBATTLE_RE.exec(code);
    if (tbM) {
      const args = tbM[1].split(',').map((a) => a.trim());
      for (let ai = 1; ai < args.length; ai++) {
        const arg = args[ai];
        if (IDENT_RE.test(arg) && !arg.startsWith('TRAINER_') && !arg.startsWith('NO_')) {
          referencedByMsg.add(arg);
          pushEdge(cur.label, arg);
        }
      }
      continue;
    }

    const cgM = CALL_GOTO_RE.exec(code);
    if (cgM) {
      referencedByBranch.add(cgM[1]);
      pushEdge(cur.label, cgM[1]);
      continue;
    }

    const cbM = COND_BRANCH_RE.exec(code);
    if (cbM) {
      referencedByBranch.add(cbM[1]);
      pushEdge(cur.label, cbM[1]);
      continue;
    }

    const msM = MAP_SCRIPT_RE.exec(code);
    if (msM) {
      referencedByBranch.add(msM[1]);
      pushEdge(cur.label, msM[1]);
    }
  }

  // BFS up to depth 3 from each NPC's entry scriptSymbol to associate local dialogue & helper labels
  const labelToNpc = new Map<string, { npcIndex: number; npcScriptSymbol: string }>();
  for (let i = 0; i < npcScriptSymbols.length; i++) {
    const sym = npcScriptSymbols[i]?.trim();
    if (!isValidSymbol(sym) || !seenLabels.has(sym)) continue;
    const queue: { lbl: string; depth: number }[] = [{ lbl: sym, depth: 0 }];
    const visited = new Set<string>([sym]);
    let head = 0;
    while (head < queue.length && visited.size <= 64) {
      const node = queue[head++];
      if (!labelToNpc.has(node.lbl)) {
        labelToNpc.set(node.lbl, { npcIndex: i, npcScriptSymbol: sym });
      }
      if (node.depth >= 3) continue;
      const nexts = callEdges.get(node.lbl);
      if (!nexts) continue;
      for (const nx of nexts) {
        if (!visited.has(nx) && seenLabels.has(nx)) {
          visited.add(nx);
          queue.push({ lbl: nx, depth: node.depth + 1 });
        }
      }
    }
  }

  const dialogues: ParsedDialogueBlock[] = [];
  const scripts: ParsedScriptLabel[] = [];

  for (const info of rawLabels) {
    const isDialogue = info.strParts.length > 0;
    const npcLink = labelToNpc.get(info.label);
    const labelLower = info.label.toLowerCase();

    if (isDialogue) {
      const rawJoined = info.strParts.join('');
      const rawText = rawJoined.replace(/\$$/, '');
      const editText = rawText.replace(/\\n/g, '\n');
      dialogues.push({
        label: info.label,
        labelLower,
        isDoubleColon: info.isDoubleColon,
        lineStart: info.firstStrLine + 1,
        lineEnd: info.lastStrLine + 1,
        rawText,
        editText,
        editLower: editText.toLowerCase(),
        canInlineEdit: !info.hasInterleavedNonString,
        npcIndex: npcLink ? npcLink.npcIndex : null,
        npcScriptSymbol: npcLink ? npcLink.npcScriptSymbol : null,
      });
    }

    const isRefBranch = referencedByBranch.has(info.label);
    const isRefMsg = referencedByMsg.has(info.label);
    if (info.isDoubleColon || isRefBranch || isRefMsg) {
      const refKind: ParsedScriptLabel['refKind'] = info.isDoubleColon
        ? isDialogue
          ? 'dialogue'
          : 'entry'
        : isDialogue || isRefMsg
          ? 'msg'
          : 'sub';
      scripts.push({
        label: info.label,
        labelLower,
        isDoubleColon: info.isDoubleColon,
        isDialogue,
        refKind,
        lineNo: info.lineNo,
        preview:
          info.firstCodePreview.length > 92
            ? `${info.firstCodePreview.slice(0, 92)}…`
            : info.firstCodePreview,
        npcIndex: npcLink ? npcLink.npcIndex : null,
      });
    }
  }

  return { dialogues, scripts, flags };
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  manifest,
  activeMapKey,
  modifiedMaps,
  decompScripts,
  speciesList,
  itemsList,
  trainersCatalog,
  onJumpToMap,
  onUpdateMapDialogue,
  onBatchUpdateMapDialogues,
  onOpenSourceIde,
  onOpenWorkshop,
  onNotify,
  onClose,
}) => {
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const [rawQuery, setRawQuery] = useState<string>('');
  const [debouncedQuery, setDebouncedQuery] = useState<string>('');
  const [scope, setScope] = useState<SearchScope>('all');
  const [catalogSubFilter, setCatalogSubFilter] = useState<CatalogSubFilter>('all');

  // Pagination limits per section (default 40, +40 per click)
  const [limits, setLimits] = useState<Record<Exclude<SearchScope, 'all'>, number>>({
    dialogue: PAGE_SIZE,
    map: PAGE_SIZE,
    npc: PAGE_SIZE,
    script: PAGE_SIZE,
    flag: PAGE_SIZE,
    catalog: PAGE_SIZE,
  });

  // Inline single-dialogue editing state
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<string>('');

  // Cross-map batch replace state
  const [batchOpen, setBatchOpen] = useState<boolean>(false);
  const [replaceText, setReplaceText] = useState<string>('');
  const [caseSensitive, setCaseSensitive] = useState<boolean>(false);
  const [excludedUids, setExcludedUids] = useState<Set<string>>(() => new Set());

  // Expanded map list state for high-frequency flags/vars
  const [expandedFlags, setExpandedFlags] = useState<Set<string>>(() => new Set());

  const cnFontReady = isStudioChineseLoaded();

  // Auto-focus search input on mount
  useEffect(() => {
    searchInputRef.current?.focus();
  }, []);

  // Debounce search query (120ms)
  useEffect(() => {
    const trimmed = rawQuery.trim();
    if (trimmed === debouncedQuery) return;
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
      setExcludedUids(new Set());
      setLimits({
        dialogue: PAGE_SIZE,
        map: PAGE_SIZE,
        npc: PAGE_SIZE,
        script: PAGE_SIZE,
        flag: PAGE_SIZE,
        catalog: PAGE_SIZE,
      });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [rawQuery, debouncedQuery]);

  // Esc key: exit inline edit first, otherwise close modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (editingUid !== null) {
        setEditingUid(null);
        setEditDraft('');
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [editingUid, onClose]);

  const applyImmediateQuery = useCallback((next: string, nextScope?: SearchScope) => {
    const trimmed = next.trim();
    setRawQuery(next);
    setDebouncedQuery(trimmed);
    setExcludedUids(new Set());
    setEditingUid(null);
    setEditDraft('');
    setLimits({
      dialogue: PAGE_SIZE,
      map: PAGE_SIZE,
      npc: PAGE_SIZE,
      script: PAGE_SIZE,
      flag: PAGE_SIZE,
      catalog: PAGE_SIZE,
    });
    if (nextScope) setScope(nextScope);
    searchInputRef.current?.focus();
  }, []);

  const handleScopeChange = useCallback((nextScope: SearchScope) => {
    setScope(nextScope);
    setLimits((prev) => ({
      ...prev,
      dialogue: PAGE_SIZE,
      map: PAGE_SIZE,
      npc: PAGE_SIZE,
      script: PAGE_SIZE,
      flag: PAGE_SIZE,
      catalog: PAGE_SIZE,
    }));
  }, []);

  // Lookup maps for species & object GFX macros
  const speciesById = useMemo(() => {
    const m = new Map<number, SpeciesEntry>();
    for (const sp of speciesList) m.set(sp.id, sp);
    return m;
  }, [speciesList]);

  const objGfxNameById = useMemo(() => {
    const m = new Map<number, string>();
    for (const g of manifest.constants.objectGfx) m.set(g.id, g.name);
    return m;
  }, [manifest.constants.objectGfx]);

  // Base manifest map list (only changes when manifest changes)
  const baseMaps = useMemo(() => {
    const list: Omit<MapMetaEntry, 'isModified' | 'isNewMap'>[] = [];
    for (const grp of manifest.groups) {
      for (const m of grp.maps) {
        const key = `${grp.index}:${m.num}`;
        list.push({
          key,
          group: grp.index,
          num: m.num,
          id: m.id,
          name: m.name,
          label: m.label,
          groupName: grp.name,
          groupLabel: grp.label,
          searchLower: `${key} ${m.label} ${m.name} ${m.id} ${grp.label} ${grp.name}`.toLowerCase(),
        });
      }
    }
    return list;
  }, [manifest.groups]);

  // All searchable maps (manifest + any newly added pre-sync map in modifiedMaps)
  const allMaps = useMemo<MapMetaEntry[]>(() => {
    const seen = new Set<string>();
    const out: MapMetaEntry[] = [];
    for (const bm of baseMaps) {
      seen.add(bm.key);
      const mod = modifiedMaps.get(bm.key);
      out.push({
        ...bm,
        isModified: Boolean(mod),
        isNewMap: Boolean(mod?.isNewMap),
      });
    }
    for (const [key, mod] of modifiedMaps.entries()) {
      if (seen.has(key)) continue;
      const groupName = mod.newMapMeta?.groupName || `Group ${mod.group}`;
      out.push({
        key,
        group: mod.group,
        num: mod.num,
        id: mod.id,
        name: mod.name,
        label: mod.label,
        groupName,
        groupLabel: groupName,
        isModified: true,
        isNewMap: Boolean(mod.isNewMap),
        searchLower: `${key} ${mod.label} ${mod.name} ${mod.id} ${groupName}`.toLowerCase(),
      });
    }
    return out;
  }, [baseMaps, modifiedMaps]);

  // Layer 1 cache: parse base decompScripts once per mount / bundle change
  const baseParsedByKey = useMemo(() => {
    const cache = new Map<string, ParsedMapScripts>();
    if (!decompScripts) return cache;
    for (const bm of baseMaps) {
      const entry = decompScripts[bm.name];
      if (!entry) continue;
      const npcScripts = entry.objectEventsMeta.map((o) => o.scriptSymbol);
      const npcFlags = entry.objectEventsMeta.map((o) => o.flagSymbol);
      const coordVars = entry.coordEventsMeta.map((c) => c.varSymbol);
      cache.set(bm.key, parseMapScripts(entry.scriptsInc, npcScripts, npcFlags, coordVars));
    }
    return cache;
  }, [baseMaps, decompScripts]);

  // Layer 2 overlay: only re-parse maps present in modifiedMaps (<1ms after an edit!)
  const parsedByKey = useMemo(() => {
    if (modifiedMaps.size === 0) return baseParsedByKey;
    const merged = new Map<string, ParsedMapScripts>(baseParsedByKey);
    for (const m of allMaps) {
      const mod = modifiedMaps.get(m.key);
      if (!mod) continue;
      const baseEntry = decompScripts?.[m.name];
      const scriptsInc =
        typeof mod.scriptsInc === 'string'
          ? mod.scriptsInc
          : typeof baseEntry?.scriptsInc === 'string'
            ? baseEntry.scriptsInc
            : null;
      const npcScripts = mod.objectEvents.map((o) => o.scriptSymbol);
      const npcFlags = mod.objectEvents.map((o) => o.flagSymbol);
      const coordVars = mod.coordEvents.map((c) => c.varSymbol);
      merged.set(m.key, parseMapScripts(scriptsInc, npcScripts, npcFlags, coordVars));
    }
    return merged;
  }, [allMaps, baseParsedByKey, modifiedMaps, decompScripts]);

  // Unified flat global indexes derived from cached per-map parses
  const globalIndex = useMemo(() => {
    const dialogues: IndexedDialogueItem[] = [];
    const npcs: IndexedNpcItem[] = [];
    const scripts: IndexedScriptItem[] = [];
    const flagMap = new Map<string, GroupedFlagItem>();

    for (const m of allMaps) {
      const mod = modifiedMaps.get(m.key);
      const parsed = parsedByKey.get(m.key);

      if (parsed) {
        for (const d of parsed.dialogues) {
          dialogues.push({
            ...d,
            uid: `${m.key}::${d.label}`,
            mapKey: m.key,
            group: m.group,
            num: m.num,
            mapName: m.name,
            mapLabel: m.label,
            isModified: m.isModified,
          });
        }

        for (const s of parsed.scripts) {
          scripts.push({
            ...s,
            uid: `${m.key}::${s.label}::${s.lineNo}`,
            mapKey: m.key,
            group: m.group,
            num: m.num,
            mapName: m.name,
            mapLabel: m.label,
            isModified: m.isModified,
          });
        }

        for (const [sym, usage] of parsed.flags.entries()) {
          let grp = flagMap.get(sym);
          if (!grp) {
            grp = {
              symbol: sym,
              symbolLower: sym.toLowerCase(),
              kind: sym.startsWith('VAR_') ? 'VAR' : 'FLAG',
              isUnused: sym.includes('_UNUSED_'),
              totalRefs: 0,
              maps: [],
            };
            flagMap.set(sym, grp);
          }
          grp.totalRefs += usage.count;
          grp.maps.push({
            mapKey: m.key,
            group: m.group,
            num: m.num,
            mapName: m.name,
            mapLabel: m.label,
            isModified: m.isModified,
            count: usage.count,
            firstLine: usage.firstLine,
            firstNpcIndex: usage.npcIndices.length > 0 ? usage.npcIndices[0] : null,
            fromScript: usage.fromScript,
            fromNpc: usage.fromNpc,
            fromCoord: usage.fromCoord,
          });
        }
      }

      if (mod) {
        for (let idx = 0; idx < mod.objectEvents.length; idx++) {
          const ev = mod.objectEvents[idx];
          const isStaticMon = (ev.graphicsId & 0x4000) !== 0;
          const isShinyMon = isStaticMon && (ev.graphicsId & 0x2000) !== 0;
          let displayTitle = '';
          let subtitle = '';
          let extraSearch = '';

          if (isStaticMon) {
            const speciesId = ev.graphicsId & 0x0fff;
            const sp = speciesById.get(speciesId);
            const spCn = sp ? sp.cn : `精灵 #${speciesId}`;
            const spEn = sp ? sp.en : `SPECIES_${speciesId}`;
            displayTitle = isShinyMon
              ? `✨ 闪光定点宝可梦 · ${spCn}`
              : `定点宝可梦 · ${spCn}`;
            subtitle = `${spEn}${sp ? ` · ${sp.macro}` : ''} · #${speciesId}`;
            extraSearch = `定点 宝可梦 精灵 ${isShinyMon ? '闪光 shiny 0x6000' : '0x4000'} ${speciesId} ${spCn} ${spEn} ${sp?.macro || ''}`;
          } else {
            const macro = objGfxNameById.get(ev.graphicsId) || `OBJ_EVENT_GFX_${ev.graphicsId}`;
            displayTitle = getObjGfxCnLabel(ev.graphicsId, macro);
            subtitle = macro;
            extraSearch = `${macro} ${ev.graphicsId}`;
          }

          const localIdSymbol = ev.localIdSymbol?.trim() || '';
          const scriptSymbol = ev.scriptSymbol?.trim() || '';
          const flagSymbol = ev.flagSymbol?.trim() || '';
          const trainerTypeSymbol = ev.trainerTypeSymbol?.trim() || '';

          npcs.push({
            uid: `${m.key}::npc::${idx}`,
            mapKey: m.key,
            group: m.group,
            num: m.num,
            mapName: m.name,
            mapLabel: m.label,
            npcIndex: idx,
            isFromModified: true,
            isStaticMon,
            isShinyMon,
            displayTitle,
            subtitle,
            localIdSymbol,
            scriptSymbol,
            flagSymbol,
            trainerTypeSymbol,
            coordsLabel: `(${ev.x}, ${ev.y})`,
            searchLower: `${displayTitle} ${extraSearch} ${localIdSymbol} ${scriptSymbol} ${flagSymbol} ${trainerTypeSymbol} ${m.label} ${m.name} ${m.key} #${idx + 1}`.toLowerCase(),
          });
        }
      } else {
        const meta = decompScripts?.[m.name]?.objectEventsMeta;
        if (meta && meta.length > 0) {
          for (let idx = 0; idx < meta.length; idx++) {
            const o = meta[idx];
            const localIdSymbol = o.localIdSymbol?.trim() || '';
            const scriptSymbol = o.scriptSymbol?.trim() || '';
            const flagSymbol = o.flagSymbol?.trim() || '';
            const trainerTypeSymbol = o.trainerTypeSymbol?.trim() || '';
            const displayTitle =
              localIdSymbol ||
              (isValidSymbol(scriptSymbol) ? scriptSymbol : `NPC #${idx + 1}`);
            const subtitle =
              localIdSymbol && isValidSymbol(scriptSymbol)
                ? scriptSymbol
                : isValidSymbol(flagSymbol)
                  ? flagSymbol
                  : `${m.name} · 对象 #${idx + 1}`;
            npcs.push({
              uid: `${m.key}::npc::${idx}`,
              mapKey: m.key,
              group: m.group,
              num: m.num,
              mapName: m.name,
              mapLabel: m.label,
              npcIndex: idx,
              isFromModified: false,
              isStaticMon: false,
              isShinyMon: false,
              displayTitle,
              subtitle,
              localIdSymbol,
              scriptSymbol,
              flagSymbol,
              trainerTypeSymbol,
              coordsLabel: null,
              searchLower: `${localIdSymbol} ${scriptSymbol} ${flagSymbol} ${trainerTypeSymbol} ${m.label} ${m.name} ${m.key} #${idx + 1}`.toLowerCase(),
            });
          }
        }
      }
    }

    const flags = Array.from(flagMap.values()).sort((a, b) => a.symbol.localeCompare(b.symbol));
    return { dialogues, npcs, scripts, flags };
  }, [allMaps, modifiedMaps, parsedByKey, decompScripts, objGfxNameById, speciesById]);

  const queryLower = debouncedQuery.toLowerCase();
  const hasQuery = debouncedQuery.length > 0;
  const effectiveCaseSensitive = batchOpen && caseSensitive;

  // 1) Dialogue results
  const dialogueResults = useMemo<MatchedDialogueItem[]>(() => {
    if (!hasQuery) return [];
    const hits: MatchedDialogueItem[] = [];
    for (const item of globalIndex.dialogues) {
      const matchCount = countLiteralOccurrences(
        item.editText,
        debouncedQuery,
        effectiveCaseSensitive
      );
      const matchesText = matchCount > 0;
      const matchesLabel = item.labelLower.includes(queryLower);
      if (!matchesText && !matchesLabel) continue;
      hits.push({
        item,
        matchesText,
        matchesLabel,
        matchCount,
        touchesControlToken:
          matchesText && batchOpen
            ? doesReplaceTouchControlToken(item.editText, debouncedQuery, effectiveCaseSensitive)
            : false,
      });
    }
    hits.sort((a, b) => {
      if (a.matchesText !== b.matchesText) return a.matchesText ? -1 : 1;
      const aActive = a.item.mapKey === activeMapKey;
      const bActive = b.item.mapKey === activeMapKey;
      if (aActive !== bActive) return aActive ? -1 : 1;
      if (a.item.isModified !== b.item.isModified) return a.item.isModified ? -1 : 1;
      return 0;
    });
    return hits;
  }, [
    hasQuery,
    globalIndex.dialogues,
    debouncedQuery,
    queryLower,
    effectiveCaseSensitive,
    batchOpen,
    activeMapKey,
  ]);

  const replaceableDialogues = useMemo(
    () => dialogueResults.filter((h) => h.matchesText && h.item.canInlineEdit),
    [dialogueResults]
  );

  // 2) Map results
  const mapResults = useMemo<MapMetaEntry[]>(() => {
    if (!hasQuery) return [];
    const normalizedCoord = queryLower.replace(/^(\d+)[,\-\s]+(\d+)$/, '$1:$2');
    const hits = allMaps.filter(
      (m) => m.searchLower.includes(queryLower) || (normalizedCoord !== queryLower && m.key === normalizedCoord)
    );
    hits.sort((a, b) => {
      const aExact = a.key === normalizedCoord || a.name.toLowerCase() === queryLower || a.label.toLowerCase() === queryLower;
      const bExact = b.key === normalizedCoord || b.name.toLowerCase() === queryLower || b.label.toLowerCase() === queryLower;
      if (aExact !== bExact) return aExact ? -1 : 1;
      if (a.key === activeMapKey) return -1;
      if (b.key === activeMapKey) return 1;
      if (a.isModified !== b.isModified) return a.isModified ? -1 : 1;
      return 0;
    });
    return hits;
  }, [hasQuery, allMaps, queryLower, activeMapKey]);

  // 3) NPC / Static Pokémon results
  const npcResults = useMemo<IndexedNpcItem[]>(() => {
    if (!hasQuery) return [];
    const hits = globalIndex.npcs.filter((n) => n.searchLower.includes(queryLower));
    hits.sort((a, b) => {
      const aActive = a.mapKey === activeMapKey;
      const bActive = b.mapKey === activeMapKey;
      if (aActive !== bActive) return aActive ? -1 : 1;
      if (a.isFromModified !== b.isFromModified) return a.isFromModified ? -1 : 1;
      if (a.isStaticMon !== b.isStaticMon) return a.isStaticMon ? -1 : 1;
      return 0;
    });
    return hits;
  }, [hasQuery, globalIndex.npcs, queryLower, activeMapKey]);

  // 4) Script label results
  const scriptResults = useMemo<IndexedScriptItem[]>(() => {
    if (!hasQuery) return [];
    const hits = globalIndex.scripts.filter((s) => s.labelLower.includes(queryLower));
    hits.sort((a, b) => {
      const aExact = a.labelLower === queryLower;
      const bExact = b.labelLower === queryLower;
      if (aExact !== bExact) return aExact ? -1 : 1;
      const aActive = a.mapKey === activeMapKey;
      const bActive = b.mapKey === activeMapKey;
      if (aActive !== bActive) return aActive ? -1 : 1;
      if (a.isDoubleColon !== b.isDoubleColon) return a.isDoubleColon ? -1 : 1;
      return 0;
    });
    return hits;
  }, [hasQuery, globalIndex.scripts, queryLower, activeMapKey]);

  // 5) Flag / Var grouped results
  const flagResults = useMemo<GroupedFlagItem[]>(() => {
    if (!hasQuery) return [];
    const hits = globalIndex.flags.filter((f) => f.symbolLower.includes(queryLower));
    hits.sort((a, b) => {
      const aExact = a.symbolLower === queryLower;
      const bExact = b.symbolLower === queryLower;
      if (aExact !== bExact) return aExact ? -1 : 1;
      if (a.isUnused !== b.isUnused) return a.isUnused ? -1 : 1;
      return a.symbol.localeCompare(b.symbol);
    });
    return hits;
  }, [hasQuery, globalIndex.flags, queryLower]);

  // 6) Catalog results (Trainers / Species / Items)
  const catalogBreakdown = useMemo(() => {
    if (!hasQuery) {
      return {
        all: [] as CatalogHit[],
        trainersCount: 0,
        speciesCount: 0,
        itemsCount: 0,
      };
    }
    const strippedNum = queryLower.replace(/^#0*/, '');
    const trainerHits: CatalogHit[] = [];
    const speciesHits: CatalogHit[] = [];
    const itemHits: CatalogHit[] = [];

    if (trainersCatalog?.trainers) {
      for (const t of trainersCatalog.trainers) {
        const cn = t.cnLabel || '';
        const catCn = t.category ? TRAINER_CATEGORY_CN[t.category] : '';
        if (
          cn.toLowerCase().includes(queryLower) ||
          t.name.toLowerCase().includes(queryLower) ||
          t.macro.toLowerCase().includes(queryLower) ||
          t.trainerClass.toLowerCase().includes(queryLower) ||
          catCn.includes(debouncedQuery) ||
          String(t.id) === strippedNum
        ) {
          trainerHits.push({
            kind: 'trainers',
            uid: `tr::${t.macro}::${t.id}`,
            id: t.id,
            title: cn ? `${cn} (${t.name})` : t.name,
            macro: t.macro,
            subtitle: `${t.trainerClass} · ${t.party.length} 只精灵${t.doubleBattle ? ' · 双打' : ''}`,
            badge: catCn ? `训练家·${catCn}` : '训练家',
            trainer: t,
          });
        }
      }
    }

    for (const sp of speciesList) {
      if (
        sp.cn.toLowerCase().includes(queryLower) ||
        sp.en.toLowerCase().includes(queryLower) ||
        sp.macro.toLowerCase().includes(queryLower) ||
        String(sp.id) === strippedNum
      ) {
        speciesHits.push({
          kind: 'species',
          uid: `sp::${sp.macro}::${sp.id}`,
          id: sp.id,
          title: `${sp.cn} (${sp.en})`,
          macro: sp.macro,
          subtitle: `全国图鉴 #${String(sp.id).padStart(3, '0')}`,
          badge: '宝可梦',
          species: sp,
        });
      }
    }

    for (const it of itemsList) {
      if (
        it.cn.toLowerCase().includes(queryLower) ||
        it.name.toLowerCase().includes(queryLower) ||
        String(it.id) === strippedNum
      ) {
        itemHits.push({
          kind: 'items',
          uid: `it::${it.name}::${it.id}`,
          id: it.id,
          title: it.cn || it.name,
          macro: it.name,
          subtitle: `道具 ID #${it.id}`,
          badge: '道具',
          item: it,
        });
      }
    }

    return {
      all: [...speciesHits, ...itemHits, ...trainerHits],
      trainersCount: trainerHits.length,
      speciesCount: speciesHits.length,
      itemsCount: itemHits.length,
    };
  }, [hasQuery, trainersCatalog, speciesList, itemsList, queryLower, debouncedQuery]);

  const filteredCatalogResults = useMemo(() => {
    if (scope !== 'catalog' || catalogSubFilter === 'all') return catalogBreakdown.all;
    return catalogBreakdown.all.filter((c) => c.kind === catalogSubFilter);
  }, [scope, catalogSubFilter, catalogBreakdown.all]);

  const catalogTotalCount =
    speciesList.length + itemsList.length + (trainersCatalog?.trainers.length ?? 0);

  const counts = {
    dialogue: dialogueResults.length,
    map: mapResults.length,
    npc: npcResults.length,
    script: scriptResults.length,
    flag: flagResults.length,
    catalog: catalogBreakdown.all.length,
  };
  const totalHits =
    counts.dialogue + counts.map + counts.npc + counts.script + counts.flag + counts.catalog;

  // Inline edit validation
  const editBadChars = useMemo(
    () => (editingUid !== null ? findUnsupportedDialogueChars(editDraft) : []),
    [editingUid, editDraft]
  );
  const editHasHardBadChars =
    editBadChars.length > 0 &&
    (cnFontReady || editBadChars.some((c) => c.charCodeAt(0) < 128));

  // Batch replace validation & selection summary
  const replaceBadChars = useMemo(
    () => (batchOpen && replaceText.length > 0 ? findUnsupportedDialogueChars(replaceText) : []),
    [batchOpen, replaceText]
  );
  const replaceHasHardBadChars =
    replaceBadChars.length > 0 &&
    (cnFontReady || replaceBadChars.some((c) => c.charCodeAt(0) < 128));

  const batchStats = useMemo(() => {
    if (!batchOpen) {
      return {
        selectedItems: [] as MatchedDialogueItem[],
        occurrenceCount: 0,
        mapCount: 0,
        controlWarnCount: 0,
      };
    }
    const selectedItems: MatchedDialogueItem[] = [];
    const mapKeys = new Set<string>();
    let occurrenceCount = 0;
    let controlWarnCount = 0;
    for (const hit of replaceableDialogues) {
      if (excludedUids.has(hit.item.uid)) continue;
      selectedItems.push(hit);
      mapKeys.add(hit.item.mapKey);
      occurrenceCount += hit.matchCount;
      if (hit.touchesControlToken) controlWarnCount++;
    }
    return {
      selectedItems,
      occurrenceCount,
      mapCount: mapKeys.size,
      controlWarnCount,
    };
  }, [batchOpen, replaceableDialogues, excludedUids]);

  const isBatchNoOp =
    hasQuery &&
    (caseSensitive
      ? replaceText === debouncedQuery
      : batchStats.selectedItems.every(
          (h) =>
            replaceLiteralAll(h.item.editText, debouncedQuery, replaceText, false) ===
            h.item.editText
        ));

  const insertTokenIntoEditDraft = (token: string) => {
    const el = editTextareaRef.current;
    if (!el) {
      setEditDraft((prev) => prev + token);
      return;
    }
    const start = el.selectionStart ?? editDraft.length;
    const end = el.selectionEnd ?? editDraft.length;
    const next = editDraft.slice(0, start) + token + editDraft.slice(end);
    setEditDraft(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const caret = start + token.length;
      el.setSelectionRange(caret, caret);
    });
  };

  const insertTokenIntoReplaceInput = (token: string) => {
    const el = replaceInputRef.current;
    if (!el) {
      setReplaceText((prev) => prev + token);
      return;
    }
    const start = el.selectionStart ?? replaceText.length;
    const end = el.selectionEnd ?? replaceText.length;
    const next = replaceText.slice(0, start) + token + replaceText.slice(end);
    setReplaceText(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const caret = start + token.length;
      el.setSelectionRange(caret, caret);
    });
  };

  const handleStartInlineEdit = (item: IndexedDialogueItem) => {
    if (!item.canInlineEdit) {
      onNotify('该对话标签包含交错汇编指令，请点击「源码」在源码 IDE 中修改');
      return;
    }
    setEditingUid(item.uid);
    setEditDraft(item.editText);
    window.requestAnimationFrame(() => {
      editTextareaRef.current?.focus();
    });
  };

  const handleSaveInlineEdit = (item: IndexedDialogueItem) => {
    if (editDraft === item.editText) {
      onNotify('台词内容未发生变化，无需保存');
      return;
    }
    const currentInc = getEffectiveScriptsInc(
      item.mapKey,
      item.mapName,
      modifiedMaps,
      decompScripts
    );
    if (currentInc === null) {
      onNotify(`未找到 ${item.mapName} 的 scripts.inc 源码，无法保存`);
      return;
    }
    const nextScriptsInc = updateDialogueLabelInScriptsInc(currentInc, item.label, editDraft);
    if (nextScriptsInc === currentInc) {
      onNotify('台词内容未发生变化，无需保存');
      return;
    }
    onUpdateMapDialogue({
      group: item.group,
      num: item.num,
      mapName: item.mapName,
      nextScriptsInc,
      description: `全局搜索快改台词 · ${item.mapLabel} (${item.label})`,
    });
    setEditingUid(null);
    setEditDraft('');
    if (editHasHardBadChars) {
      onNotify(
        `⚠️ 已保存 ${item.mapLabel} (${item.label})，但包含字库未收录字符：${editBadChars.slice(0, 6).join(' ')}`
      );
    } else {
      onNotify(`✅ 已更新 ${item.mapLabel} 的对话「${item.label}」`);
    }
  };

  const handleExecuteBatchReplace = () => {
    if (!hasQuery) return;
    if (replaceHasHardBadChars) {
      onNotify(
        `⚠️ 替换文本包含 GBA 字库不支持字符：${replaceBadChars.slice(0, 8).join('、')}，已阻止提交`
      );
      return;
    }
    if (batchStats.selectedItems.length === 0) {
      onNotify('请至少勾选 1 条待替换的对话');
      return;
    }

    // Group selected labels by mapKey and serially rewrite scriptsInc per map
    const byMap = new Map<string, MatchedDialogueItem[]>();
    for (const hit of batchStats.selectedItems) {
      let arr = byMap.get(hit.item.mapKey);
      if (!arr) {
        arr = [];
        byMap.set(hit.item.mapKey, arr);
      }
      arr.push(hit);
    }

    const updates: {
      group: number;
      num: number;
      mapName: string;
      nextScriptsInc: string;
    }[] = [];
    let appliedOccurrences = 0;
    let appliedLabels = 0;

    for (const [mapKey, hits] of byMap.entries()) {
      const first = hits[0].item;
      const origInc = getEffectiveScriptsInc(mapKey, first.mapName, modifiedMaps, decompScripts);
      if (origInc === null) continue;
      let curInc = origInc;
      for (const hit of hits) {
        const nextText = replaceLiteralAll(
          hit.item.editText,
          debouncedQuery,
          replaceText,
          caseSensitive
        );
        if (nextText === hit.item.editText) continue;
        const rewritten = updateDialogueLabelInScriptsInc(curInc, hit.item.label, nextText);
        if (rewritten !== curInc) {
          curInc = rewritten;
          appliedLabels++;
          appliedOccurrences += hit.matchCount;
        }
      }
      if (curInc !== origInc) {
        updates.push({
          group: first.group,
          num: first.num,
          mapName: first.mapName,
          nextScriptsInc: curInc,
        });
      }
    }

    if (updates.length === 0) {
      onNotify('所选对话内容没有发生实际变更');
      return;
    }

    const desc = `批量替换对话「${debouncedQuery}」→「${replaceText}」（${appliedOccurrences} 处 / ${appliedLabels} 条 / ${updates.length} 张地图）`;
    onBatchUpdateMapDialogues(updates, desc);
    setEditingUid(null);
    setEditDraft('');
    onNotify(`⚡ 批量替换完成：共改写 ${appliedOccurrences} 处（${appliedLabels} 条对话，跨 ${updates.length} 张地图）`);
  };

  const handleToggleSelectUid = (uid: string) => {
    setExcludedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  };

  const handleSelectAllDialogues = () => {
    setExcludedUids(new Set());
  };

  const handleClearAllDialogues = () => {
    setExcludedUids(new Set(replaceableDialogues.map((h) => h.item.uid)));
  };

  const handleJump = (group: number, num: number, selectNpcIndex?: number) => {
    if (selectNpcIndex !== undefined) {
      onJumpToMap(group, num, { selectNpcIndex });
    } else {
      onJumpToMap(group, num);
    }
    onClose();
  };

  const handleOpenIde = (filePath: string, searchQuery?: string) => {
    onOpenSourceIde(filePath, searchQuery);
    onClose();
  };

  const handleOpenWorkshopTab = (kind: 'species' | 'items' | 'trainers') => {
    onOpenWorkshop(kind);
    onClose();
  };

  const toggleExpandFlag = (symbol: string) => {
    setExpandedFlags((prev) => {
      const next = new Set(prev);
      if (next.has(symbol)) next.delete(symbol);
      else next.add(symbol);
      return next;
    });
  };

  const showDialogue = scope === 'all' || scope === 'dialogue';
  const showMap = scope === 'all' || scope === 'map';
  const showNpc = scope === 'all' || scope === 'npc';
  const showScript = scope === 'all' || scope === 'script';
  const showFlag = scope === 'all' || scope === 'flag';
  const showCatalog = scope === 'all' || scope === 'catalog';

  const activeScopeHits =
    scope === 'all'
      ? totalHits
      : scope === 'dialogue'
        ? counts.dialogue
        : scope === 'map'
          ? counts.map
          : scope === 'npc'
            ? counts.npc
            : scope === 'script'
              ? counts.script
              : scope === 'flag'
                ? counts.flag
                : filteredCatalogResults.length;

  const modifiedMapList = useMemo(
    () => allMaps.filter((m) => m.isModified).slice(0, 10),
    [allMaps]
  );

  const totalIndexed =
    globalIndex.dialogues.length +
    allMaps.length +
    globalIndex.npcs.length +
    globalIndex.scripts.length +
    globalIndex.flags.length +
    catalogTotalCount;

  const scopePills: { id: SearchScope; label: string; count: number }[] = [
    { id: 'all', label: '全部', count: hasQuery ? totalHits : totalIndexed },
    { id: 'dialogue', label: '💬 对话文本', count: hasQuery ? counts.dialogue : globalIndex.dialogues.length },
    { id: 'map', label: '🗺️ 地图', count: hasQuery ? counts.map : allMaps.length },
    { id: 'npc', label: '🧑 NPC / 定点精灵', count: hasQuery ? counts.npc : globalIndex.npcs.length },
    { id: 'script', label: '📜 脚本标签', count: hasQuery ? counts.script : globalIndex.scripts.length },
    { id: 'flag', label: '🚩 旗标 / 变量', count: hasQuery ? counts.flag : globalIndex.flags.length },
    { id: 'catalog', label: '⚔️ 训练家 / 精灵 / 道具', count: hasQuery ? counts.catalog : catalogTotalCount },
  ];

  const loadMore = (key: Exclude<SearchScope, 'all'>) => {
    setLimits((prev) => ({ ...prev, [key]: prev[key] + PAGE_SIZE }));
  };

  return (
    <div
      className="modal-overlay"
      style={{ padding: 8 }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="全局搜索与跨地图对话快改"
    >
      <div
        className="modal-window"
        style={{
          width: 'min(1020px, 100%)',
          maxHeight: '94vh',
          minWidth: 0,
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="panel-head"
          style={{
            minHeight: 46,
            padding: '6px 12px',
            flexShrink: 0,
            flexWrap: 'nowrap',
            background: 'var(--bg-rail)',
            borderBottom: '1px solid var(--border-default)',
          }}
        >
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              color: 'var(--text-primary)',
              fontSize: 13.5,
              fontWeight: 600,
              minWidth: 0,
              flex: 1,
            }}
          >
            <Search size={16} color="var(--accent-jade-bright)" style={{ flexShrink: 0 }} />
            <span
              style={{
                minWidth: 0,
                lineHeight: 1.3,
                overflowWrap: 'anywhere',
                wordBreak: 'break-word',
              }}
            >
              全局搜索 & 跨地图中文对话快改
            </span>
            <span
              className="badge desktop-only"
              style={{
                color: 'var(--accent-jade-bright)',
                borderColor: 'hsla(156, 74%, 52%, 0.35)',
                flexShrink: 0,
              }}
            >
              v8.0
            </span>
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <span className="badge desktop-only" style={{ fontSize: 10 }}>
              {editingUid ? 'ESC 退出编辑' : 'ESC 关闭'}
            </span>
            <button
              className="btn btn-sm btn-icon"
              onClick={onClose}
              aria-label="关闭弹窗"
              title="关闭 (Esc)"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Search Bar + Scope Filter Pills */}
        <div
          style={{
            padding: '10px 12px 8px',
            background: 'var(--bg-surface)',
            borderBottom: '1px solid var(--border-default)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            flexShrink: 0,
            minWidth: 0,
          }}
        >
          <div
            style={{
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              minWidth: 0,
            }}
          >
            <Search
              size={15}
              color="var(--text-muted)"
              style={{
                position: 'absolute',
                left: 11,
                pointerEvents: 'none',
                flexShrink: 0,
              }}
            />
            <input
              ref={searchInputRef}
              type="text"
              className="input"
              value={rawQuery}
              onChange={(e) => setRawQuery(e.target.value)}
              placeholder="搜全库中文/英文对话、地图名、0:9 编号、NPC、脚本标签、FLAG/VAR、精灵、道具…"
              style={{
                height: 38,
                paddingLeft: 34,
                paddingRight: rawQuery ? 36 : 12,
                fontSize: 13,
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-input)',
                borderColor: hasQuery ? 'hsla(156, 74%, 52%, 0.45)' : 'var(--border-default)',
                minWidth: 0,
              }}
            />
            {rawQuery && (
              <button
                type="button"
                onClick={() => applyImmediateQuery('')}
                aria-label="清空搜索"
                title="清空搜索"
                style={{
                  position: 'absolute',
                  right: 7,
                  width: 24,
                  height: 24,
                  borderRadius: 99,
                  border: 'none',
                  background: 'var(--bg-elevated)',
                  color: 'var(--text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* 7 Scope Pills (horizontally scrollable on narrow mobile) */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              overflowX: 'auto',
              overflowY: 'hidden',
              paddingBottom: 2,
              WebkitOverflowScrolling: 'touch',
              scrollbarWidth: 'none',
              minWidth: 0,
            }}
          >
            {scopePills.map((pill) => {
              const active = scope === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  className={`btn btn-sm${active ? ' active' : ''}`}
                  onClick={() => handleScopeChange(pill.id)}
                  style={{
                    borderRadius: 99,
                    padding: '0 10px',
                    height: 28,
                    fontSize: 11.5,
                    flexShrink: 0,
                    gap: 5,
                  }}
                >
                  <span>{pill.label}</span>
                  <span
                    className="mono"
                    style={{
                      fontSize: 10.5,
                      padding: '0 5px',
                      borderRadius: 99,
                      background: active
                        ? 'hsla(156, 74%, 52%, 0.2)'
                        : 'var(--bg-input)',
                      color: active
                        ? 'var(--accent-jade-bright)'
                        : hasQuery && pill.count > 0
                          ? 'var(--text-primary)'
                          : 'var(--text-muted)',
                    }}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}

            {hasQuery && showDialogue && replaceableDialogues.length > 0 && (
              <button
                type="button"
                className={`btn btn-sm ${batchOpen ? 'btn-amber' : ''}`}
                onClick={() => setBatchOpen((v) => !v)}
                style={{
                  marginLeft: 'auto',
                  borderRadius: 99,
                  height: 28,
                  padding: '0 10px',
                  fontSize: 11.5,
                  flexShrink: 0,
                  borderColor: batchOpen
                    ? 'hsla(38, 92%, 56%, 0.6)'
                    : 'hsla(38, 92%, 56%, 0.35)',
                  color: 'var(--accent-amber)',
                }}
                title="展开或收起跨地图对话批量替换面板"
              >
                <Zap size={12} />
                <span>批量替换</span>
                {batchOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
            )}
          </div>
        </div>

        {/* Main Scrollable Body */}
        <div
          className="panel-body"
          style={{
            padding: '12px',
            overflowY: 'auto',
            overflowX: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            minWidth: 0,
            background: 'var(--bg-panel)',
          }}
        >
          {/* EMPTY QUERY: Quick Explore Dashboard */}
          {!hasQuery && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
              {/* Stats Grid */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                  gap: 8,
                  minWidth: 0,
                }}
              >
                <div
                  className="card-box"
                  style={{
                    background: 'var(--bg-surface)',
                    padding: '10px 12px',
                    gap: 2,
                    borderColor:
                      modifiedMaps.size > 0
                        ? 'hsla(156, 74%, 52%, 0.35)'
                        : 'var(--border-default)',
                  }}
                >
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    当前已修改地图
                  </span>
                  <span
                    className="mono"
                    style={{
                      fontSize: 20,
                      fontWeight: 700,
                      color:
                        modifiedMaps.size > 0
                          ? 'var(--accent-jade-bright)'
                          : 'var(--text-primary)',
                    }}
                  >
                    {modifiedMaps.size}
                  </span>
                  <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                    优先检索最新改动
                  </span>
                </div>

                <div
                  className="card-box"
                  style={{ background: 'var(--bg-surface)', padding: '10px 12px', gap: 2 }}
                >
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    全库可搜地图
                  </span>
                  <span className="mono" style={{ fontSize: 20, fontWeight: 700 }}>
                    {allMaps.length}
                  </span>
                  <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                    共 {manifest.groups.length} 个地图组
                  </span>
                </div>

                <div
                  className="card-box"
                  style={{ background: 'var(--bg-surface)', padding: '10px 12px', gap: 2 }}
                >
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    全库对话条数
                  </span>
                  <span
                    className="mono"
                    style={{ fontSize: 20, fontWeight: 700, color: 'var(--accent-amber)' }}
                  >
                    {globalIndex.dialogues.length.toLocaleString()}
                  </span>
                  <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                    支持原地快改 & 批量替换
                  </span>
                </div>

                <div
                  className="card-box"
                  style={{ background: 'var(--bg-surface)', padding: '10px 12px', gap: 2 }}
                >
                  <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                    NPC / 旗标 / 图鉴
                  </span>
                  <span className="mono" style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.55 }}>
                    {globalIndex.npcs.length.toLocaleString()} · {globalIndex.flags.length.toLocaleString()}
                  </span>
                  <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                    含 {catalogTotalCount.toLocaleString()} 条精灵/道具/训练家
                  </span>
                </div>
              </div>

              {/* Status notices */}
              {!decompScripts && (
                <div
                  className="card-box"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    background: 'var(--accent-amber-soft)',
                    borderColor: 'hsla(38, 92%, 56%, 0.4)',
                    color: 'var(--accent-amber)',
                    fontSize: 12,
                  }}
                >
                  <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                  <span style={{ minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                    尚未载入基础反编译脚本包（decompScripts），当前仅检索已修改地图的 scripts.inc、全部地图列表与图鉴数据。
                  </span>
                </div>
              )}

              {/* Quick Example Search Chips */}
              <div
                className="card-box"
                style={{ background: 'var(--bg-surface)', padding: 12, gap: 10 }}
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
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: 'var(--text-primary)',
                    }}
                  >
                    <Sparkles size={14} color="var(--accent-jade-bright)" />
                    一键示例搜索
                  </span>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {cnFontReady
                      ? '✅ Studio 中文字库缺字校验已就绪'
                      : 'ℹ️ 未加载中文字库索引，仅校验基础 ASCII'}
                  </span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {QUICK_EXAMPLES.map((ex) => (
                    <button
                      key={ex.label}
                      type="button"
                      className="btn btn-sm"
                      onClick={() => applyImmediateQuery(ex.query, ex.scope ?? 'all')}
                      style={{
                        borderRadius: 99,
                        fontSize: 12,
                        borderColor: ex.highlight
                          ? 'hsla(156, 74%, 52%, 0.36)'
                          : 'var(--border-default)',
                        background: ex.highlight ? 'var(--bg-active)' : 'var(--bg-elevated)',
                        color: ex.highlight
                          ? 'var(--accent-jade-bright)'
                          : 'var(--text-primary)',
                      }}
                    >
                      <Search size={11} />
                      {ex.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Modified Maps Quick Jump */}
              {modifiedMapList.length > 0 && (
                <div
                  className="card-box"
                  style={{ background: 'var(--bg-surface)', padding: 12, gap: 8 }}
                >
                  <span
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 12.5,
                      fontWeight: 600,
                      color: 'var(--text-primary)',
                    }}
                  >
                    <MapPin size={14} color="var(--accent-amber)" />
                    已修改地图快捷直达（{modifiedMaps.size}）
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {modifiedMapList.map((m) => (
                      <button
                        key={m.key}
                        type="button"
                        className="btn btn-sm"
                        onClick={() => handleJump(m.group, m.num)}
                        style={{
                          fontSize: 11.5,
                          maxWidth: '100%',
                          borderColor:
                            m.key === activeMapKey
                              ? 'var(--accent-jade-bright)'
                              : 'var(--border-default)',
                        }}
                      >
                        <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                          {m.key}
                        </span>
                        <span
                          style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {m.label}
                        </span>
                        {m.isNewMap && (
                          <span style={{ color: 'var(--accent-amber)', fontSize: 10.5 }}>✨新建</span>
                        )}
                        {m.key === activeMapKey && (
                          <span style={{ color: 'var(--accent-jade-bright)', fontSize: 10.5 }}>
                            当前
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Feature Guide Cards */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                  gap: 8,
                  minWidth: 0,
                }}
              >
                <div
                  className="card-box"
                  style={{ background: 'var(--bg-elevated)', padding: '10px 12px', gap: 4 }}
                >
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-jade-bright)' }}>
                    💬 对话原地快改 & 批量替换
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    搜到台词直接点「快改台词」，内置 <code className="mono">\n</code>{' '}
                    <code className="mono">\p</code> <code className="mono">\l</code>{' '}
                    <code className="mono">{'{PLAYER}'}</code> 快捷插入与 GBA 字库缺字预警；支持跨全库地图一键批量替换并实时对比改前/改后！
                  </div>
                </div>
                <div
                  className="card-box"
                  style={{ background: 'var(--bg-elevated)', padding: '10px 12px', gap: 4 }}
                >
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-sky)' }}>
                    🧑 NPC & 定点精灵直达定位
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    自动识别已修改地图中的普通 NPC 中文外观名与 <code className="mono">0x4000</code> /{' '}
                    <code className="mono">0x6000</code>（闪光）定点宝可梦，点击直接跳转对应地图并自动选中该 NPC。
                  </div>
                </div>
                <div
                  className="card-box"
                  style={{ background: 'var(--bg-elevated)', padding: '10px 12px', gap: 4 }}
                >
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-amber)' }}>
                    🚩 旗标变量聚合 & 源码联动
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    保留 <code className="mono">0x</code> 大小写精准聚合{' '}
                    <code className="mono">FLAG_*</code> / <code className="mono">VAR_*</code>{' '}
                    出现在哪些地图，自动标出 <code className="mono">UNUSED</code> 闲置安全槽，并可直跳源码 IDE 对应行。
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ZERO RESULTS */}
          {hasQuery && activeScopeHits === 0 && (
            <div
              className="card-box"
              style={{
                background: 'var(--bg-surface)',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '32px 16px',
                textAlign: 'center',
                gap: 10,
              }}
            >
              <Search size={26} color="var(--text-muted)" />
              <div
                style={{
                  fontSize: 13.5,
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                  overflowWrap: 'anywhere',
                  wordBreak: 'break-word',
                }}
              >
                在当前范围下未找到「{debouncedQuery}」相关结果
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {scope !== 'all' && totalHits > 0
                  ? `其他分类共有 ${totalHits} 条命中结果，可以切换至「全部」查看。`
                  : effectiveCaseSensitive
                    ? '当前开启了「区分大小写」，可尝试关闭或换个关键词。'
                    : '尝试输入更短的关键词、英文宏名或 group:num 地图编号（如 0:9）。'}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                {scope !== 'all' && totalHits > 0 && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => handleScopeChange('all')}
                  >
                    切换到「全部」({totalHits})
                  </button>
                )}
                {effectiveCaseSensitive && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setCaseSensitive(false)}
                  >
                    关闭区分大小写
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => applyImmediateQuery('')}
                >
                  清空搜索词
                </button>
              </div>
            </div>
          )}

          {/* ==================== 1. DIALOGUE RESULTS ==================== */}
          {hasQuery && showDialogue && dialogueResults.length > 0 && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                  minWidth: 0,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12.5,
                    fontWeight: 700,
                    color: 'var(--text-primary)',
                    minWidth: 0,
                  }}
                >
                  <MessageSquareText size={14} color="var(--accent-jade-bright)" />
                  <span>对话文本</span>
                  <span className="badge">{dialogueResults.length}</span>
                  {replaceableDialogues.length !== dialogueResults.length && (
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>
                      （正文命中 {replaceableDialogues.length} 条）
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  {(replaceableDialogues.length > 0 || batchOpen) && (
                    <button
                      type="button"
                      className={`btn btn-sm ${batchOpen ? 'btn-amber' : ''}`}
                      onClick={() => setBatchOpen((v) => !v)}
                      style={{ fontSize: 11.5 }}
                    >
                      <Replace size={12} />
                      {batchOpen ? '收起批量替换' : '⚡ 批量替换'}
                    </button>
                  )}
                  {scope === 'all' && dialogueResults.length > 6 && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => handleScopeChange('dialogue')}
                      style={{ fontSize: 11.5 }}
                    >
                      仅看对话 <ArrowRight size={11} />
                    </button>
                  )}
                </div>
              </div>

              {/* Batch Replace Panel */}
              {batchOpen && (
                <div
                  className="card-box"
                  style={{
                    background: 'hsla(38, 92%, 56%, 0.06)',
                    borderColor: 'hsla(38, 92%, 56%, 0.42)',
                    padding: 10,
                    gap: 8,
                    minWidth: 0,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 12,
                        fontWeight: 700,
                        color: 'var(--accent-amber)',
                        minWidth: 0,
                        overflowWrap: 'anywhere',
                        wordBreak: 'break-word',
                      }}
                    >
                      <Zap size={14} style={{ flexShrink: 0 }} />
                      跨地图批量替换 · 查找「{debouncedQuery}」
                    </span>
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        fontSize: 11.5,
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                        userSelect: 'none',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={caseSensitive}
                        onChange={(e) => {
                          setCaseSensitive(e.target.checked);
                          setExcludedUids(new Set());
                        }}
                      />
                      区分大小写
                    </label>
                  </div>

                  <div
                    style={{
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
                        gap: 6,
                        flexWrap: 'wrap',
                        minWidth: 0,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 11.5,
                          color: 'var(--text-secondary)',
                          flexShrink: 0,
                        }}
                      >
                        替换为：
                      </span>
                      <input
                        ref={replaceInputRef}
                        type="text"
                        className="input"
                        value={replaceText}
                        onChange={(e) => setReplaceText(e.target.value)}
                        placeholder="输入替换后的中文 / 英文（留空表示删除命中词）"
                        style={{
                          flex: '1 1 200px',
                          minWidth: 0,
                          borderColor: replaceHasHardBadChars
                            ? 'var(--accent-danger)'
                            : 'var(--border-default)',
                        }}
                      />
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {(['\\p', '\\l', '{PLAYER}'] as const).map((tok) => (
                          <button
                            key={tok}
                            type="button"
                            className="btn btn-sm mono"
                            style={{ height: 26, fontSize: 10.5, padding: '0 6px' }}
                            onClick={() => insertTokenIntoReplaceInput(tok)}
                            title={`插入 ${tok}`}
                          >
                            +{tok}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Unsupported GBA char hard-blocker */}
                    {replaceHasHardBadChars && (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: 6,
                          padding: '6px 8px',
                          borderRadius: 'var(--radius-xs)',
                          background: 'var(--accent-danger-soft)',
                          border: '1px solid hsla(4, 78%, 58%, 0.45)',
                          color: '#fca5a5',
                          fontSize: 11.5,
                          overflowWrap: 'anywhere',
                          wordBreak: 'break-word',
                        }}
                      >
                        <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                        <span>
                          <strong>已阻断提交：</strong>替换文本包含 GBA 字库不支持的字符（共{' '}
                          {replaceBadChars.length} 个）：
                          <span className="mono" style={{ marginLeft: 4 }}>
                            {replaceBadChars.slice(0, 12).join(' ')}
                            {replaceBadChars.length > 12 ? ' …' : ''}
                          </span>
                          。请替换为常用汉字、合法 ASCII 或{' '}
                          <code className="mono">{'{PLAYER}'}</code> /{' '}
                          <code className="mono">\p</code> / <code className="mono">\l</code>{' '}
                          控制符（勿使用 <code className="mono">&quot;</code> 或{' '}
                          <code className="mono">$</code>）。
                        </span>
                      </div>
                    )}

                    {!cnFontReady && replaceBadChars.length > 0 && !replaceHasHardBadChars && (
                      <div style={{ fontSize: 11, color: 'var(--accent-amber)' }}>
                        ⚠️ 当前未加载 Studio 中文字库索引，请确认目标 ROM 已启用中文支持后再替换汉字。
                      </div>
                    )}

                    {batchStats.controlWarnCount > 0 && (
                      <div style={{ fontSize: 11, color: 'var(--accent-amber)' }}>
                        ⚠️ 已选中有 {batchStats.controlWarnCount} 条对话的匹配位置与 GBA 控制符（如{' '}
                        <code className="mono">{'{PLAYER}'}</code> /{' '}
                        <code className="mono">\p</code>）重叠，请仔细核对下方「改前 → 改后」预览！
                      </div>
                    )}
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      flexWrap: 'wrap',
                      paddingTop: 4,
                      borderTop: '1px solid hsla(38, 92%, 56%, 0.2)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        flexWrap: 'wrap',
                        fontSize: 11.5,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ height: 24, fontSize: 11, padding: '0 7px' }}
                        onClick={handleSelectAllDialogues}
                      >
                        全选 ({replaceableDialogues.length})
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ height: 24, fontSize: 11, padding: '0 7px' }}
                        onClick={handleClearAllDialogues}
                      >
                        全不选
                      </button>
                      <span>
                        已选 <strong style={{ color: 'var(--text-primary)' }}>{batchStats.selectedItems.length}</strong> 条 ·{' '}
                        <strong style={{ color: 'var(--accent-amber)' }}>{batchStats.occurrenceCount}</strong> 处 · 跨{' '}
                        <strong style={{ color: 'var(--accent-jade-bright)' }}>{batchStats.mapCount}</strong> 张地图
                      </span>
                    </div>

                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={
                        batchStats.selectedItems.length === 0 ||
                        replaceHasHardBadChars ||
                        isBatchNoOp
                      }
                      onClick={handleExecuteBatchReplace}
                      style={{
                        background: replaceHasHardBadChars
                          ? 'var(--accent-danger)'
                          : 'var(--accent-jade)',
                        maxWidth: '100%',
                      }}
                    >
                      <Check size={13} />
                      <span>
                        一键替换已选 {batchStats.occurrenceCount} 处（跨 {batchStats.mapCount} 张地图）
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* Dialogue Cards */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                {dialogueResults.slice(0, limits.dialogue).map((hit) => {
                  const { item } = hit;
                  const isEditing = editingUid === item.uid;
                  const isReplaceable = hit.matchesText && item.canInlineEdit;
                  const isChecked = isReplaceable && !excludedUids.has(item.uid);
                  const isActiveMap = item.mapKey === activeMapKey;

                  return (
                    <div
                      key={item.uid}
                      className="card-box"
                      style={{
                        background: isEditing ? 'var(--bg-surface)' : 'var(--bg-elevated)',
                        borderColor: isEditing
                          ? 'var(--accent-jade-bright)'
                          : batchOpen && isChecked
                            ? 'hsla(38, 92%, 56%, 0.4)'
                            : 'var(--border-default)',
                        padding: '9px 11px',
                        gap: 6,
                        minWidth: 0,
                      }}
                    >
                      {/* Top meta row */}
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          justifyContent: 'space-between',
                          gap: 8,
                          flexWrap: 'wrap',
                          minWidth: 0,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            flexWrap: 'wrap',
                            minWidth: 0,
                            flex: '1 1 200px',
                          }}
                        >
                          {batchOpen && (
                            <input
                              type="checkbox"
                              checked={isChecked}
                              disabled={!isReplaceable}
                              onChange={() => handleToggleSelectUid(item.uid)}
                              aria-label={`选择替换 ${item.label}`}
                              style={{ cursor: isReplaceable ? 'pointer' : 'not-allowed', flexShrink: 0 }}
                            />
                          )}
                          <span
                            className="badge"
                            style={{
                              color: isActiveMap
                                ? 'var(--accent-jade-bright)'
                                : 'var(--text-secondary)',
                              borderColor: isActiveMap
                                ? 'hsla(156, 74%, 52%, 0.45)'
                                : 'var(--border-subtle)',
                            }}
                          >
                            {item.mapKey}
                          </span>
                          <span
                            style={{
                              fontSize: 12,
                              fontWeight: 600,
                              color: 'var(--text-primary)',
                              overflowWrap: 'anywhere',
                              wordBreak: 'break-word',
                            }}
                          >
                            {item.mapLabel}
                          </span>
                          <span
                            className="mono"
                            style={{
                              fontSize: 11,
                              color: 'var(--accent-sky)',
                              overflowWrap: 'anywhere',
                              wordBreak: 'break-word',
                            }}
                          >
                            {renderHighlightedText(item.label, debouncedQuery, false)}
                          </span>
                          <span className="badge" style={{ fontSize: 10 }}>
                            L{item.lineStart}
                          </span>
                          {item.npcIndex !== null && (
                            <span
                              className="badge"
                              style={{
                                color: 'var(--accent-jade-bright)',
                                borderColor: 'hsla(156, 74%, 52%, 0.3)',
                                fontSize: 10,
                              }}
                            >
                              NPC #{item.npcIndex + 1}
                            </span>
                          )}
                          {item.isModified && (
                            <span
                              className="badge"
                              style={{
                                color: 'var(--accent-amber)',
                                borderColor: 'hsla(38, 92%, 56%, 0.35)',
                                fontSize: 10,
                              }}
                            >
                              已修改
                            </span>
                          )}
                          {isActiveMap && (
                            <span
                              className="badge"
                              style={{
                                background: 'var(--bg-active)',
                                color: 'var(--accent-jade-bright)',
                                fontSize: 10,
                              }}
                            >
                              当前地图
                            </span>
                          )}
                          {batchOpen && !hit.matchesText && (
                            <span className="badge" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                              仅标签命中
                            </span>
                          )}
                          {batchOpen && hit.matchesText && (
                            <span
                              className="badge"
                              style={{
                                fontSize: 10,
                                color: 'var(--accent-amber)',
                                borderColor: 'hsla(38, 92%, 56%, 0.3)',
                              }}
                            >
                              {hit.matchCount} 处
                            </span>
                          )}
                          {batchOpen && hit.touchesControlToken && (
                            <span
                              className="badge"
                              style={{
                                fontSize: 10,
                                color: '#fca5a5',
                                borderColor: 'hsla(4, 78%, 58%, 0.45)',
                              }}
                            >
                              ⚠️ 涉及控制符
                            </span>
                          )}
                        </div>

                        {/* Actions */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', flexShrink: 0 }}>
                          {!isEditing && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              style={{
                                height: 24,
                                fontSize: 11,
                                padding: '0 7px',
                                borderColor: 'hsla(156, 74%, 52%, 0.35)',
                                color: 'var(--accent-jade-bright)',
                              }}
                              onClick={() => handleStartInlineEdit(item)}
                            >
                              <Edit3 size={11} />
                              快改台词
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ height: 24, fontSize: 11, padding: '0 7px' }}
                            onClick={() =>
                              handleJump(
                                item.group,
                                item.num,
                                item.npcIndex !== null ? item.npcIndex : undefined
                              )
                            }
                            title={
                              item.npcIndex !== null
                                ? `跳转到 ${item.mapLabel} 并选中 NPC #${item.npcIndex + 1}`
                                : `跳转到 ${item.mapLabel}`
                            }
                          >
                            <MapPin size={11} />
                            {item.npcIndex !== null ? `NPC #${item.npcIndex + 1}` : '跳图'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ height: 24, fontSize: 11, padding: '0 7px' }}
                            onClick={() =>
                              handleOpenIde(`data/maps/${item.mapName}/scripts.inc`, item.label)
                            }
                            title={`在源码 IDE 打开 data/maps/${item.mapName}/scripts.inc`}
                          >
                            <Code2 size={11} />
                            源码
                          </button>
                        </div>
                      </div>

                      {/* Dialogue content / Diff preview / Inline editor */}
                      {isEditing ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                          {/* Quick insert control code toolbar */}
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                              快捷插入：
                            </span>
                            {QUICK_INSERT_TOKENS.map((t) => (
                              <button
                                key={t.label}
                                type="button"
                                className="btn btn-sm mono"
                                style={{ height: 23, fontSize: 10.5, padding: '0 7px' }}
                                onClick={() => insertTokenIntoEditDraft(t.insert)}
                                title={t.title}
                              >
                                {t.label}
                              </button>
                            ))}
                            {editDraft !== item.editText && (
                              <button
                                type="button"
                                className="btn btn-sm"
                                style={{
                                  height: 23,
                                  fontSize: 10.5,
                                  padding: '0 7px',
                                  marginLeft: 'auto',
                                  color: 'var(--text-secondary)',
                                }}
                                onClick={() => setEditDraft(item.editText)}
                              >
                                <RotateCcw size={10} />
                                还原
                              </button>
                            )}
                          </div>

                          <textarea
                            ref={editTextareaRef}
                            className="input"
                            rows={Math.min(10, Math.max(3, editDraft.split('\n').length + 1))}
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            style={{
                              fontSize: 12.5,
                              lineHeight: 1.55,
                              borderColor: editHasHardBadChars
                                ? 'var(--accent-danger)'
                                : 'var(--accent-jade-bright)',
                              minWidth: 0,
                            }}
                          />

                          <div
                            style={{
                              fontSize: 10.5,
                              color: 'var(--text-muted)',
                              overflowWrap: 'anywhere',
                              wordBreak: 'break-word',
                            }}
                          >
                            提示：按 Enter 换行保存为 <code className="mono">\n</code>；
                            <code className="mono">\p</code> 翻页 / <code className="mono">\l</code>{' '}
                            滚行后直接紧接下一句，无需再按 Enter。尾部 <code className="mono">$</code> 自动补全。
                          </div>

                          {/* Real-time unsupported char warning */}
                          {editHasHardBadChars ? (
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'flex-start',
                                gap: 6,
                                padding: '5px 8px',
                                borderRadius: 'var(--radius-xs)',
                                background: 'var(--accent-danger-soft)',
                                border: '1px solid hsla(4, 78%, 58%, 0.45)',
                                color: '#fca5a5',
                                fontSize: 11.5,
                                overflowWrap: 'anywhere',
                                wordBreak: 'break-word',
                              }}
                            >
                              <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                              <span>
                                缺字预警：以下 {editBadChars.length} 个字符不在 GBA 字库中（编译可能报错或乱码）：
                                <span className="mono" style={{ marginLeft: 4 }}>
                                  {editBadChars.slice(0, 14).join(' ')}
                                  {editBadChars.length > 14 ? ' …' : ''}
                                </span>
                              </span>
                            </div>
                          ) : !cnFontReady && editBadChars.length > 0 ? (
                            <div style={{ fontSize: 11, color: 'var(--accent-amber)' }}>
                              ℹ️ 中文字库索引尚未加载，当前未校验汉字缺字（仅校验基础 ASCII）。
                            </div>
                          ) : (
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 4,
                                fontSize: 11,
                                color: 'var(--accent-jade-bright)',
                              }}
                            >
                              <CheckCircle2 size={12} />
                              <span>{cnFontReady ? '全部字符均已通过 GBA 中文字库校验' : '基础字符校验通过'}</span>
                            </div>
                          )}

                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              onClick={() => handleSaveInlineEdit(item)}
                            >
                              <Save size={12} />
                              保存台词
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => {
                                setEditingUid(null);
                                setEditDraft('');
                              }}
                            >
                              取消 (Esc)
                            </button>
                          </div>
                        </div>
                      ) : batchOpen && isReplaceable ? (
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                            gap: 6,
                            minWidth: 0,
                            opacity: isChecked ? 1 : 0.48,
                          }}
                        >
                          <div
                            style={{
                              background: 'var(--bg-input)',
                              border: '1px solid hsla(4, 78%, 58%, 0.25)',
                              borderRadius: 'var(--radius-xs)',
                              padding: '6px 8px',
                              fontSize: 12,
                              lineHeight: 1.55,
                              color: 'var(--text-secondary)',
                              minWidth: 0,
                              overflowWrap: 'anywhere',
                              wordBreak: 'break-word',
                            }}
                          >
                            <div
                              style={{
                                fontSize: 10,
                                color: '#fca5a5',
                                fontWeight: 600,
                                marginBottom: 3,
                              }}
                            >
                              改前
                            </div>
                            {renderDialogueRichText(
                              item.editText,
                              debouncedQuery,
                              caseSensitive,
                              'before'
                            )}
                          </div>
                          <div
                            style={{
                              background: 'var(--bg-input)',
                              border: '1px solid hsla(156, 74%, 52%, 0.28)',
                              borderRadius: 'var(--radius-xs)',
                              padding: '6px 8px',
                              fontSize: 12,
                              lineHeight: 1.55,
                              color: 'var(--text-primary)',
                              minWidth: 0,
                              overflowWrap: 'anywhere',
                              wordBreak: 'break-word',
                            }}
                          >
                            <div
                              style={{
                                fontSize: 10,
                                color: 'var(--accent-jade-bright)',
                                fontWeight: 600,
                                marginBottom: 3,
                              }}
                            >
                              改后
                            </div>
                            {renderDialogueRichText(
                              item.editText,
                              debouncedQuery,
                              caseSensitive,
                              'after',
                              replaceText
                            )}
                          </div>
                        </div>
                      ) : (
                        <div
                          style={{
                            background: 'var(--bg-input)',
                            border: '1px solid var(--border-subtle)',
                            borderRadius: 'var(--radius-xs)',
                            padding: '6px 9px',
                            fontSize: 12.5,
                            lineHeight: 1.55,
                            color: 'var(--text-primary)',
                            minWidth: 0,
                            overflowWrap: 'anywhere',
                            wordBreak: 'break-word',
                          }}
                        >
                          {renderDialogueRichText(
                            item.editText,
                            debouncedQuery,
                            effectiveCaseSensitive,
                            'view'
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {dialogueResults.length > limits.dialogue && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => loadMore('dialogue')}
                  style={{ alignSelf: 'center', padding: '0 16px' }}
                >
                  加载更多 +{PAGE_SIZE}（剩余 {dialogueResults.length - limits.dialogue} 条）
                </button>
              )}
            </section>
          )}

          {/* ==================== 2. MAP RESULTS ==================== */}
          {hasQuery && showMap && mapResults.length > 0 && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12.5,
                    fontWeight: 700,
                  }}
                >
                  <MapPin size={14} color="var(--accent-jade-bright)" />
                  <span>地图</span>
                  <span className="badge">{mapResults.length}</span>
                </div>
                {scope === 'all' && mapResults.length > 6 && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleScopeChange('map')}
                    style={{ fontSize: 11.5 }}
                  >
                    仅看地图 <ArrowRight size={11} />
                  </button>
                )}
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                  gap: 6,
                  minWidth: 0,
                }}
              >
                {mapResults.slice(0, limits.map).map((m) => {
                  const isActive = m.key === activeMapKey;
                  const parsed = parsedByKey.get(m.key);
                  const hasScript =
                    getEffectiveScriptsInc(m.key, m.name, modifiedMaps, decompScripts) !== null;
                  return (
                    <div
                      key={m.key}
                      className="card-box"
                      style={{
                        background: isActive ? 'var(--bg-active)' : 'var(--bg-elevated)',
                        borderColor: isActive
                          ? 'hsla(156, 74%, 52%, 0.45)'
                          : 'var(--border-default)',
                        padding: '8px 10px',
                        gap: 5,
                        cursor: 'pointer',
                        minWidth: 0,
                      }}
                      onClick={() => handleJump(m.group, m.num)}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                          minWidth: 0,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 5,
                            flexWrap: 'wrap',
                            minWidth: 0,
                          }}
                        >
                          <span className="badge">{renderHighlightedText(m.key, debouncedQuery)}</span>
                          <span
                            style={{
                              fontSize: 12.5,
                              fontWeight: 600,
                              color: isActive ? 'var(--accent-jade-bright)' : 'var(--text-primary)',
                              overflowWrap: 'anywhere',
                              wordBreak: 'break-word',
                            }}
                          >
                            {renderHighlightedText(m.label, debouncedQuery)}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                          {m.isNewMap && (
                            <span
                              className="badge"
                              style={{
                                color: 'var(--accent-amber)',
                                borderColor: 'hsla(38, 92%, 56%, 0.45)',
                                fontSize: 10,
                              }}
                            >
                              ✨新建
                            </span>
                          )}
                          {m.isModified && !m.isNewMap && (
                            <span
                              className="badge"
                              style={{
                                color: 'var(--accent-amber)',
                                borderColor: 'hsla(38, 92%, 56%, 0.35)',
                                fontSize: 10,
                              }}
                            >
                              已修改
                            </span>
                          )}
                          {isActive && (
                            <span
                              className="badge"
                              style={{
                                color: 'var(--accent-jade-bright)',
                                borderColor: 'hsla(156, 74%, 52%, 0.4)',
                                fontSize: 10,
                              }}
                            >
                              当前
                            </span>
                          )}
                        </div>
                      </div>
                      <div
                        className="mono"
                        style={{
                          fontSize: 10.5,
                          color: 'var(--text-secondary)',
                          overflowWrap: 'anywhere',
                          wordBreak: 'break-word',
                        }}
                      >
                        {renderHighlightedText(m.name, debouncedQuery)} ·{' '}
                        {renderHighlightedText(m.id, debouncedQuery)}
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                          fontSize: 11,
                          color: 'var(--text-muted)',
                          flexWrap: 'wrap',
                        }}
                      >
                        <span style={{ overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                          {renderHighlightedText(m.groupLabel, debouncedQuery)}
                          {parsed ? ` · ${parsed.dialogues.length} 对话` : ''}
                        </span>
                        {hasScript && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ height: 22, fontSize: 10.5, padding: '0 6px' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenIde(`data/maps/${m.name}/scripts.inc`);
                            }}
                          >
                            <Code2 size={10} />
                            源码
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {mapResults.length > limits.map && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => loadMore('map')}
                  style={{ alignSelf: 'center', padding: '0 16px' }}
                >
                  加载更多 +{PAGE_SIZE}（剩余 {mapResults.length - limits.map} 条）
                </button>
              )}
            </section>
          )}

          {/* ==================== 3. NPC / STATIC MON RESULTS ==================== */}
          {hasQuery && showNpc && npcResults.length > 0 && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12.5,
                    fontWeight: 700,
                  }}
                >
                  <Users size={14} color="var(--accent-sky)" />
                  <span>NPC / 定点精灵</span>
                  <span className="badge">{npcResults.length}</span>
                </div>
                {scope === 'all' && npcResults.length > 6 && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleScopeChange('npc')}
                    style={{ fontSize: 11.5 }}
                  >
                    仅看 NPC <ArrowRight size={11} />
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 }}>
                {npcResults.slice(0, limits.npc).map((n) => (
                  <div
                    key={n.uid}
                    className="card-box"
                    style={{
                      background: 'var(--bg-elevated)',
                      borderColor: n.isShinyMon
                        ? 'hsla(38, 92%, 56%, 0.45)'
                        : n.isStaticMon
                          ? 'hsla(199, 86%, 58%, 0.35)'
                          : 'var(--border-default)',
                      padding: '8px 10px',
                      gap: 4,
                      cursor: 'pointer',
                      minWidth: 0,
                    }}
                    onClick={() => handleJump(n.group, n.num, n.npcIndex)}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        flexWrap: 'wrap',
                        minWidth: 0,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          flexWrap: 'wrap',
                          minWidth: 0,
                          flex: '1 1 200px',
                        }}
                      >
                        <span className="badge">{n.mapKey}</span>
                        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {renderHighlightedText(n.mapLabel, debouncedQuery)}
                        </span>
                        <span
                          className="badge"
                          style={{ color: 'var(--accent-jade-bright)', fontSize: 10 }}
                        >
                          NPC #{n.npcIndex + 1}
                        </span>
                        {n.coordsLabel && (
                          <span className="badge" style={{ fontSize: 10 }}>
                            {n.coordsLabel}
                          </span>
                        )}
                        {n.isShinyMon && (
                          <span
                            className="badge"
                            style={{
                              color: 'var(--accent-amber)',
                              borderColor: 'hsla(38, 92%, 56%, 0.45)',
                              fontSize: 10,
                            }}
                          >
                            0x6000 闪光
                          </span>
                        )}
                        {n.isStaticMon && !n.isShinyMon && (
                          <span
                            className="badge"
                            style={{
                              color: 'var(--accent-sky)',
                              borderColor: 'hsla(199, 86%, 58%, 0.4)',
                              fontSize: 10,
                            }}
                          >
                            0x4000 定点
                          </span>
                        )}
                        {n.isFromModified && (
                          <span
                            className="badge"
                            style={{
                              color: 'var(--accent-amber)',
                              fontSize: 10,
                            }}
                          >
                            已修改
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{
                            height: 23,
                            fontSize: 11,
                            padding: '0 7px',
                            color: 'var(--accent-jade-bright)',
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleJump(n.group, n.num, n.npcIndex);
                          }}
                        >
                          <MapPin size={11} />
                          定位选中
                        </button>
                        {isValidSymbol(n.scriptSymbol) && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ height: 23, fontSize: 11, padding: '0 7px' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenIde(`data/maps/${n.mapName}/scripts.inc`, n.scriptSymbol);
                            }}
                          >
                            <Code2 size={11} />
                            源码
                          </button>
                        )}
                      </div>
                    </div>

                    <div
                      style={{
                        fontSize: 12.5,
                        fontWeight: 600,
                        color: 'var(--text-primary)',
                        overflowWrap: 'anywhere',
                        wordBreak: 'break-word',
                      }}
                    >
                      {renderHighlightedText(n.displayTitle, debouncedQuery)}
                    </div>

                    <div
                      className="mono"
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '2px 10px',
                        fontSize: 10.5,
                        color: 'var(--text-secondary)',
                        overflowWrap: 'anywhere',
                        wordBreak: 'break-word',
                      }}
                    >
                      {n.localIdSymbol && n.localIdSymbol !== n.displayTitle && (
                        <span>ID: {renderHighlightedText(n.localIdSymbol, debouncedQuery)}</span>
                      )}
                      {isValidSymbol(n.scriptSymbol) && (
                        <span>
                          脚本:{' '}
                          <span style={{ color: 'var(--accent-sky)' }}>
                            {renderHighlightedText(n.scriptSymbol, debouncedQuery)}
                          </span>
                        </span>
                      )}
                      {isValidSymbol(n.flagSymbol) && (
                        <span>
                          旗标:{' '}
                          <span style={{ color: 'var(--accent-amber)' }}>
                            {renderHighlightedText(n.flagSymbol, debouncedQuery)}
                          </span>
                        </span>
                      )}
                      {n.trainerTypeSymbol && n.trainerTypeSymbol !== 'TRAINER_TYPE_NONE' && (
                        <span>{renderHighlightedText(n.trainerTypeSymbol, debouncedQuery)}</span>
                      )}
                      {n.isFromModified && n.subtitle && (
                        <span style={{ color: 'var(--text-muted)' }}>
                          {renderHighlightedText(n.subtitle, debouncedQuery)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {npcResults.length > limits.npc && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => loadMore('npc')}
                  style={{ alignSelf: 'center', padding: '0 16px' }}
                >
                  加载更多 +{PAGE_SIZE}（剩余 {npcResults.length - limits.npc} 条）
                </button>
              )}
            </section>
          )}

          {/* ==================== 4. SCRIPT LABEL RESULTS ==================== */}
          {hasQuery && showScript && scriptResults.length > 0 && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12.5,
                    fontWeight: 700,
                  }}
                >
                  <ScrollText size={14} color="var(--accent-sky)" />
                  <span>脚本标签</span>
                  <span className="badge">{scriptResults.length}</span>
                </div>
                {scope === 'all' && scriptResults.length > 6 && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleScopeChange('script')}
                    style={{ fontSize: 11.5 }}
                  >
                    仅看脚本 <ArrowRight size={11} />
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 5, minWidth: 0 }}>
                {scriptResults.slice(0, limits.script).map((s) => {
                  const kindLabel =
                    s.refKind === 'entry'
                      ? ':: 全局脚本'
                      : s.refKind === 'dialogue'
                        ? ':: 全局文本'
                        : s.refKind === 'msg'
                          ? ': 对话引用'
                          : ': 子脚本';
                  return (
                    <div
                      key={s.uid}
                      className="card-box"
                      style={{
                        background: 'var(--bg-elevated)',
                        padding: '8px 10px',
                        gap: 4,
                        minWidth: 0,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          flexWrap: 'wrap',
                          minWidth: 0,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            flexWrap: 'wrap',
                            minWidth: 0,
                            flex: '1 1 200px',
                          }}
                        >
                          <span
                            className="mono"
                            style={{
                              fontSize: 12,
                              fontWeight: 600,
                              color: s.isDoubleColon
                                ? 'var(--accent-sky)'
                                : 'var(--text-primary)',
                              overflowWrap: 'anywhere',
                              wordBreak: 'break-word',
                            }}
                          >
                            {renderHighlightedText(s.label, debouncedQuery)}
                            {s.isDoubleColon ? '::' : ':'}
                          </span>
                          <span className="badge" style={{ fontSize: 10 }}>
                            {kindLabel}
                          </span>
                          <span className="badge" style={{ fontSize: 10 }}>
                            L{s.lineNo}
                          </span>
                          <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                            {s.mapLabel} ({s.mapKey})
                          </span>
                          {s.npcIndex !== null && (
                            <span
                              className="badge"
                              style={{ color: 'var(--accent-jade-bright)', fontSize: 10 }}
                            >
                              NPC #{s.npcIndex + 1}
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ height: 23, fontSize: 11, padding: '0 7px' }}
                            onClick={() =>
                              handleJump(
                                s.group,
                                s.num,
                                s.npcIndex !== null ? s.npcIndex : undefined
                              )
                            }
                          >
                            <MapPin size={11} />
                            跳图
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{
                              height: 23,
                              fontSize: 11,
                              padding: '0 7px',
                              color: 'var(--accent-sky)',
                              borderColor: 'hsla(199, 86%, 58%, 0.35)',
                            }}
                            onClick={() =>
                              handleOpenIde(`data/maps/${s.mapName}/scripts.inc`, s.label)
                            }
                          >
                            <Code2 size={11} />
                            源码 IDE
                          </button>
                        </div>
                      </div>
                      {s.preview && (
                        <div
                          className="mono"
                          style={{
                            fontSize: 10.5,
                            color: 'var(--text-muted)',
                            background: 'var(--bg-input)',
                            padding: '3px 7px',
                            borderRadius: 4,
                            overflowWrap: 'anywhere',
                            wordBreak: 'break-word',
                          }}
                        >
                          {s.preview}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {scriptResults.length > limits.script && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => loadMore('script')}
                  style={{ alignSelf: 'center', padding: '0 16px' }}
                >
                  加载更多 +{PAGE_SIZE}（剩余 {scriptResults.length - limits.script} 条）
                </button>
              )}
            </section>
          )}

          {/* ==================== 5. FLAG / VAR GROUPED RESULTS ==================== */}
          {hasQuery && showFlag && flagResults.length > 0 && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12.5,
                    fontWeight: 700,
                  }}
                >
                  <Flag size={14} color="var(--accent-amber)" />
                  <span>旗标 / 变量（按符号分组）</span>
                  <span className="badge">{flagResults.length}</span>
                </div>
                {scope === 'all' && flagResults.length > 6 && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleScopeChange('flag')}
                    style={{ fontSize: 11.5 }}
                  >
                    仅看旗标 <ArrowRight size={11} />
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                {flagResults.slice(0, limits.flag).map((f) => {
                  const isExpanded = expandedFlags.has(f.symbol);
                  const visibleMaps = isExpanded ? f.maps : f.maps.slice(0, 6);
                  return (
                    <div
                      key={f.symbol}
                      className="card-box"
                      style={{
                        background: 'var(--bg-elevated)',
                        borderColor: f.isUnused
                          ? 'hsla(156, 74%, 52%, 0.35)'
                          : 'var(--border-default)',
                        padding: '8px 10px',
                        gap: 6,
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
                          minWidth: 0,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            flexWrap: 'wrap',
                            minWidth: 0,
                          }}
                        >
                          <span
                            className="badge"
                            style={{
                              color:
                                f.kind === 'VAR' ? 'var(--accent-sky)' : 'var(--accent-amber)',
                              borderColor:
                                f.kind === 'VAR'
                                  ? 'hsla(199, 86%, 58%, 0.4)'
                                  : 'hsla(38, 92%, 56%, 0.4)',
                              fontSize: 10,
                            }}
                          >
                            {f.kind}
                          </span>
                          <span
                            className="mono"
                            style={{
                              fontSize: 12,
                              fontWeight: 600,
                              color: 'var(--text-primary)',
                              overflowWrap: 'anywhere',
                              wordBreak: 'break-word',
                            }}
                          >
                            {renderHighlightedText(f.symbol, debouncedQuery)}
                          </span>
                          {f.isUnused && (
                            <span
                              className="badge"
                              style={{
                                color: 'var(--accent-jade-bright)',
                                borderColor: 'hsla(156, 74%, 52%, 0.4)',
                                fontSize: 10,
                              }}
                            >
                              闲置槽
                            </span>
                          )}
                        </div>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)', flexShrink: 0 }}>
                          {f.maps.length} 张地图 · {f.totalRefs} 处引用
                        </span>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, minWidth: 0 }}>
                        {visibleMaps.map((ref) => (
                          <div
                            key={`${f.symbol}::${ref.mapKey}`}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '2px 5px 2px 7px',
                              borderRadius: 'var(--radius-xs)',
                              background: 'var(--bg-input)',
                              border: '1px solid var(--border-subtle)',
                              fontSize: 11,
                              maxWidth: '100%',
                              minWidth: 0,
                            }}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                handleJump(
                                  ref.group,
                                  ref.num,
                                  ref.firstNpcIndex !== null ? ref.firstNpcIndex : undefined
                                )
                              }
                              style={{
                                background: 'transparent',
                                border: 'none',
                                color: 'var(--text-primary)',
                                cursor: 'pointer',
                                padding: 0,
                                font: 'inherit',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                minWidth: 0,
                                textAlign: 'left',
                                overflowWrap: 'anywhere',
                                wordBreak: 'break-word',
                              }}
                              title={`跳转到 ${ref.mapLabel} (${ref.mapKey})`}
                            >
                              <span className="mono" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                                {ref.mapKey}
                              </span>
                              <span>{ref.mapLabel}</span>
                              {ref.fromNpc && (
                                <span style={{ color: 'var(--accent-jade-bright)', fontSize: 10 }}>
                                  NPC
                                </span>
                              )}
                              {ref.fromCoord && (
                                <span style={{ color: 'var(--accent-sky)', fontSize: 10 }}>
                                  触发格
                                </span>
                              )}
                              {ref.count > 1 && (
                                <span className="mono" style={{ fontSize: 10, color: 'var(--accent-amber)' }}>
                                  ×{ref.count}
                                </span>
                              )}
                            </button>
                            {ref.fromScript && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleOpenIde(`data/maps/${ref.mapName}/scripts.inc`, f.symbol)
                                }
                                title={`在源码 IDE 搜索 ${f.symbol}`}
                                style={{
                                  background: 'var(--bg-elevated)',
                                  border: '1px solid var(--border-default)',
                                  borderRadius: 3,
                                  color: 'var(--accent-sky)',
                                  cursor: 'pointer',
                                  padding: '1px 4px',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                <Code2 size={10} />
                              </button>
                            )}
                          </div>
                        ))}
                        {f.maps.length > 6 && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ height: 24, fontSize: 10.5, padding: '0 7px' }}
                            onClick={() => toggleExpandFlag(f.symbol)}
                          >
                            {isExpanded ? '收起' : `+展开其余 ${f.maps.length - 6} 张地图`}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {flagResults.length > limits.flag && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => loadMore('flag')}
                  style={{ alignSelf: 'center', padding: '0 16px' }}
                >
                  加载更多 +{PAGE_SIZE}（剩余 {flagResults.length - limits.flag} 条）
                </button>
              )}
            </section>
          )}

          {/* ==================== 6. CATALOG RESULTS ==================== */}
          {hasQuery && showCatalog && catalogBreakdown.all.length > 0 && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12.5,
                    fontWeight: 700,
                    flexWrap: 'wrap',
                  }}
                >
                  <Swords size={14} color="var(--accent-amber)" />
                  <span>训练家 / 宝可梦 / 道具</span>
                  <span className="badge">{filteredCatalogResults.length}</span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                  {scope === 'catalog' && (
                    <>
                      {(
                        [
                          { id: 'all', label: `全部 ${catalogBreakdown.all.length}` },
                          { id: 'species', label: `精灵 ${catalogBreakdown.speciesCount}` },
                          { id: 'items', label: `道具 ${catalogBreakdown.itemsCount}` },
                          { id: 'trainers', label: `训练家 ${catalogBreakdown.trainersCount}` },
                        ] as const
                      ).map((sub) => (
                        <button
                          key={sub.id}
                          type="button"
                          className={`btn btn-sm${catalogSubFilter === sub.id ? ' active' : ''}`}
                          style={{ height: 24, fontSize: 11, padding: '0 7px' }}
                          onClick={() => setCatalogSubFilter(sub.id)}
                        >
                          {sub.label}
                        </button>
                      ))}
                    </>
                  )}
                  {scope === 'all' && catalogBreakdown.all.length > 6 && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setCatalogSubFilter('all');
                        handleScopeChange('catalog');
                      }}
                      style={{ fontSize: 11.5 }}
                    >
                      仅看图鉴 <ArrowRight size={11} />
                    </button>
                  )}
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))',
                  gap: 6,
                  minWidth: 0,
                }}
              >
                {filteredCatalogResults.slice(0, limits.catalog).map((c) => {
                  const accent =
                    c.kind === 'trainers'
                      ? 'var(--accent-amber)'
                      : c.kind === 'items'
                        ? 'var(--accent-sky)'
                        : 'var(--accent-jade-bright)';
                  const workshopLabel =
                    c.kind === 'trainers'
                      ? '训练家工坊'
                      : c.kind === 'items'
                        ? '道具工坊'
                        : '宝可梦工坊';
                  return (
                    <div
                      key={c.uid}
                      className="card-box"
                      style={{
                        background: 'var(--bg-elevated)',
                        padding: '8px 10px',
                        gap: 4,
                        cursor: 'pointer',
                        minWidth: 0,
                      }}
                      onClick={() => handleOpenWorkshopTab(c.kind)}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                          minWidth: 0,
                        }}
                      >
                        <span
                          className="badge"
                          style={{ color: accent, fontSize: 10, gap: 3 }}
                        >
                          {c.kind === 'items' ? (
                            <Package size={10} />
                          ) : c.kind === 'trainers' ? (
                            <Swords size={10} />
                          ) : (
                            <Sparkles size={10} />
                          )}
                          {c.badge}
                        </span>
                        <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                          #{c.id}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: 12.5,
                          fontWeight: 600,
                          color: 'var(--text-primary)',
                          overflowWrap: 'anywhere',
                          wordBreak: 'break-word',
                        }}
                      >
                        {renderHighlightedText(c.title, debouncedQuery)}
                      </div>
                      <div
                        className="mono"
                        style={{
                          fontSize: 10.5,
                          color: 'var(--text-secondary)',
                          overflowWrap: 'anywhere',
                          wordBreak: 'break-word',
                        }}
                      >
                        {renderHighlightedText(c.macro, debouncedQuery)}
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                          fontSize: 11,
                          color: 'var(--text-muted)',
                        }}
                      >
                        <span style={{ overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                          {renderHighlightedText(c.subtitle, debouncedQuery)}
                        </span>
                        <span style={{ color: accent, fontSize: 10.5, flexShrink: 0 }}>
                          打开{workshopLabel} →
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {filteredCatalogResults.length > limits.catalog && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => loadMore('catalog')}
                  style={{ alignSelf: 'center', padding: '0 16px' }}
                >
                  加载更多 +{PAGE_SIZE}（剩余 {filteredCatalogResults.length - limits.catalog} 条）
                </button>
              )}
            </section>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '7px 12px',
            background: 'var(--bg-rail)',
            borderTop: '1px solid var(--border-default)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
            fontSize: 11,
            color: 'var(--text-muted)',
            flexShrink: 0,
            minWidth: 0,
          }}
        >
          <span style={{ overflowWrap: 'anywhere', wordBreak: 'break-word', minWidth: 0 }}>
            {hasQuery
              ? `共命中 ${totalHits.toLocaleString()} 条（对话 ${counts.dialogue} · 地图 ${counts.map} · NPC ${counts.npc} · 脚本 ${counts.script} · 旗标 ${counts.flag} · 图鉴 ${counts.catalog}）`
              : `已索引 ${allMaps.length} 张地图 · ${globalIndex.dialogues.length.toLocaleString()} 条对话 · ${globalIndex.flags.length.toLocaleString()} 个旗标/变量`}
          </span>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};
