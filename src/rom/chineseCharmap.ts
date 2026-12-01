import type { StudioChineseCharmapData } from './types';

// Standard single-byte ASCII/punctuation characters present in base charmap.txt
// (Characters missing from base charmap.txt are: " # * @ [ \ ] ^ ` { | } and $ which is EOS)
const BASE_ASCII_SUPPORTED = new Set<string>(
  " !%&'()+,-./0123456789:;<=>?ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz~".split('')
);
// Original base charmap.txt punctuation/symbols (non-ASCII) that compile natively in preproc
const BASE_EXTRA_SUPPORTED = new Set<string>([
  'é', 'É', '…', '“', '”', '‘', '’', '♂', '♀', '¥', '×', '·', '。', '、', '！', '？', '「', '」', '『', '』', '・', 'ー', '〜',
]);

let cachedMap: StudioChineseCharmapData | null = null;
let charToIndex = new Map<string, number>();

export function setStudioChineseCharmap(data: StudioChineseCharmapData): void {
  cachedMap = data;
  const next = new Map<string, number>();
  const chars = data.chars || '';
  for (let i = 0; i < chars.length; i++) {
    next.set(chars[i], i);
  }
  charToIndex = next;
}

export function isStudioChineseLoaded(): boolean {
  return cachedMap !== null && charToIndex.size > 0;
}

export function getStudioChineseGlyphCount(): number {
  return charToIndex.size;
}

/**
 * Decodes a 3-byte Studio Chinese sequence `0xF9 <hi> <lo>` back into the UTF-16 character.
 */
export function decodeStudioChineseChar(hi: number, lo: number): string | null {
  if (!cachedMap) return null;
  if (hi < cachedMap.hiStart || hi > cachedMap.hiEnd) return null;
  if (lo < cachedMap.loStart || lo >= cachedMap.loStart + cachedMap.loCount) return null;
  const idx = (hi - cachedMap.hiStart) * cachedMap.loCount + (lo - cachedMap.loStart);
  if (idx < 0 || idx >= cachedMap.chars.length) return null;
  return cachedMap.chars[idx];
}

export function isCharSupportedByGba(ch: string): boolean {
  if (!ch) return false;
  if (BASE_ASCII_SUPPORTED.has(ch) || BASE_EXTRA_SUPPORTED.has(ch)) return true;
  return charToIndex.has(ch);
}

/**
 * Returns the exact encoded byte length in GBA ROM string memory:
 * ASCII/base char = 1 byte, Studio Chinese glyph (F9 hi lo) = 3 bytes, unsupported = 0.
 */
export function getGbaCharByteLength(ch: string): number {
  if (BASE_ASCII_SUPPORTED.has(ch) || BASE_EXTRA_SUPPORTED.has(ch)) return 1;
  if (charToIndex.has(ch)) return 3;
  return 0;
}

export function measureGbaByteLength(str: string): number {
  let total = 0;
  for (const ch of str || '') {
    if (ch === '\n' || ch === '\r') continue;
    total += getGbaCharByteLength(ch);
  }
  return total;
}

export function findUnsupportedGbaChars(str: string): string[] {
  const bad = new Set<string>();
  for (const ch of str || '') {
    if (ch === '\n' || ch === '\r' || ch === '\t') continue;
    if (!isCharSupportedByGba(ch)) {
      bad.add(ch);
    }
  }
  return Array.from(bad);
}

/**
 * Visual width units for Emerald message boxes:
 * Full-width CJK = 2 units (13px), half-width Latin/digits = 1 unit (~6px).
 * Standard 2-line Emerald dialogue box holds ~32 half-width units (~16 Chinese chars or ~32 English chars).
 */
function charVisualUnits(ch: string): number {
  return charToIndex.has(ch) || BASE_EXTRA_SUPPORTED.has(ch) ? 2 : 1;
}

function wrapMixedLine(line: string, maxUnits: number): string[] {
  const out: string[] = [];
  let cur = '';
  let units = 0;
  // Tokenize into ASCII words vs individual CJK/punctuation characters so English words don't split mid-word
  const tokens = line.match(/[A-Za-z0-9_'-]+|./gu) || [];
  for (const tok of tokens) {
    let tokUnits = 0;
    for (const c of tok) tokUnits += charVisualUnits(c);

    if (tok === ' ' && cur.length === 0) continue;

    if (tokUnits > maxUnits) {
      if (cur.trimEnd()) {
        out.push(cur.trimEnd());
        cur = '';
        units = 0;
      }
      for (const c of tok) {
        const cu = charVisualUnits(c);
        if (units + cu > maxUnits && cur.length > 0) {
          out.push(cur.trimEnd());
          cur = '';
          units = 0;
        }
        cur += c;
        units += cu;
      }
      continue;
    }

    if (units + tokUnits > maxUnits && cur.length > 0) {
      out.push(cur.trimEnd());
      cur = tok === ' ' ? '' : tok;
      units = tok === ' ' ? 0 : tokUnits;
    } else {
      cur += tok;
      units += tokUnits;
    }
  }
  if (cur.trimEnd()) out.push(cur.trimEnd());
  return out;
}

/**
 * Formats free Chinese / English mixed dialogue text into safe `.string` assembly lines:
 * - Preserves all supported Chinese glyphs (4,006 chars), Chinese punctuation, and safe ASCII.
 * - Auto-wraps at ~32 half-width units (~16 Chinese chars / ~32 English chars) per line.
 * - Alternates `\n` and `\p` every 2 lines for clean Emerald message box pagination, ending with `$`.
 */
export function sanitizeGbaDialogueLines(
  raw: string,
  fallback: string,
  maxUnitsPerLine = 32,
  maxLines = 8
): string {
  const scrub = (text: string): string => {
    const normalized = (text || '')
      .replace(/\r/g, '')
      .replace(/"/g, "'")
      .replace(/\\/g, '')
      .replace(/\$/g, '');
    let out = '';
    for (const ch of normalized) {
      if (ch === '\n') {
        out += '\n';
      } else if (isCharSupportedByGba(ch)) {
        out += ch;
      }
    }
    return out.trim();
  };

  const clean = scrub(raw) || scrub(fallback) || '...';
  const lines = clean
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .flatMap((l) => wrapMixedLine(l, maxUnitsPerLine))
    .slice(0, maxLines);

  if (lines.length === 0) return '\t.string "...$"';
  return lines
    .map((l, idx) => {
      const isLast = idx === lines.length - 1;
      const sep = isLast ? '$' : idx % 2 === 0 ? '\\n' : '\\p';
      return `\t.string "${l}${sep}"`;
    })
    .join('\n');
}
