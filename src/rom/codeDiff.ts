/**
 * Lightweight line-based search, smart chunk splicing (for 10,000+ line C headers on mobile),
 * and unified diff generator for the in-browser Decomp Source Code IDE.
 */

export interface CodeSearchHit {
  lineNumber: number; // 1-based
  lineText: string;
}

export interface DiffLine {
  kind: 'context' | 'add' | 'del' | 'hunk';
  oldLine?: number;
  newLine?: number;
  text: string;
}

export function splitLinesPreserve(text: string): string[] {
  if (!text) return [''];
  return text.replace(/\r\n/g, '\n').split('\n');
}

export function searchInCodeLines(
  lines: string[],
  query: string,
  maxHits = 80
): CodeSearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: CodeSearchHit[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].toLowerCase().includes(q)) {
      hits.push({ lineNumber: i + 1, lineText: lines[i] });
      if (hits.length >= maxHits) break;
    }
  }
  return hits;
}

/**
 * Extracts a 1-based inclusive line range `[startLine..endLine]` from a full file's lines.
 */
export function extractLineChunk(
  lines: string[],
  startLine: number,
  endLine: number
): { startLine: number; endLine: number; chunkText: string } {
  const safeStart = Math.max(1, Math.min(lines.length, startLine));
  const safeEnd = Math.max(safeStart, Math.min(lines.length, endLine));
  return {
    startLine: safeStart,
    endLine: safeEnd,
    chunkText: lines.slice(safeStart - 1, safeEnd).join('\n'),
  };
}

/**
 * Splices edited chunk text back into `[startLine..endLine]` (1-based inclusive),
 * returning the updated full content and the new inclusive `endLine` after insertions/deletions.
 */
export function spliceLineChunk(
  fullContent: string,
  startLine: number,
  endLine: number,
  editedChunkText: string
): { nextContent: string; nextEndLine: number } {
  const usesCrlf = fullContent.includes('\r\n');
  const lines = splitLinesPreserve(fullContent);
  const safeStart = Math.max(1, Math.min(lines.length, startLine));
  const safeEnd = Math.max(safeStart, Math.min(lines.length, endLine));
  const replacementLines = editedChunkText.replace(/\r\n/g, '\n').split('\n');

  const merged = [
    ...lines.slice(0, safeStart - 1),
    ...replacementLines,
    ...lines.slice(safeEnd),
  ];
  const nextEndLine = safeStart + replacementLines.length - 1;
  return {
    nextContent: merged.join(usesCrlf ? '\r\n' : '\n'),
    nextEndLine,
  };
}

/**
 * Computes a compact unified-style diff with context lines.
 * Handles large files safely by trimming common prefix & suffix first before running Myers/LCS DP!
 */
export function computeUnifiedDiff(
  originalContent: string,
  modifiedContent: string,
  contextLines = 3
): { lines: DiffLine[]; addedCount: number; removedCount: number } {
  const oldLines = originalContent === '' ? [] : splitLinesPreserve(originalContent);
  const newLines = modifiedContent === '' ? [] : splitLinesPreserve(modifiedContent);

  if (originalContent === modifiedContent) {
    return { lines: [], addedCount: 0, removedCount: 0 };
  }

  // Trim identical prefix and suffix so even 12,000-line files diff in <2ms!
  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix++;
  }

  const a = oldLines.slice(prefix, oldLines.length - suffix);
  const b = newLines.slice(prefix, newLines.length - suffix);

  type Op = { kind: 'context' | 'add' | 'del'; oldIdx?: number; newIdx?: number; text: string };
  const middleOps: Op[] = [];

  if (a.length * b.length <= 400000) {
    // Exact LCS DP on the changed window
    const m = a.length;
    const n = b.length;
    const dp = new Int32Array((m + 1) * (n + 1));
    const stride = n + 1;
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (a[i] === b[j]) {
          dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * stride + j];
          const right = dp[i * stride + (j + 1)];
          dp[i * stride + j] = down >= right ? down : right;
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (a[i] === b[j]) {
        middleOps.push({
          kind: 'context',
          oldIdx: prefix + i + 1,
          newIdx: prefix + j + 1,
          text: a[i],
        });
        i++;
        j++;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
        middleOps.push({ kind: 'del', oldIdx: prefix + i + 1, text: a[i] });
        i++;
      } else {
        middleOps.push({ kind: 'add', newIdx: prefix + j + 1, text: b[j] });
        j++;
      }
    }
    while (i < m) {
      middleOps.push({ kind: 'del', oldIdx: prefix + i + 1, text: a[i] });
      i++;
    }
    while (j < n) {
      middleOps.push({ kind: 'add', newIdx: prefix + j + 1, text: b[j] });
      j++;
    }
  } else {
    // Fallback for huge wholesale rewrites: show removed block then added block
    for (let i = 0; i < a.length; i++) {
      middleOps.push({ kind: 'del', oldIdx: prefix + i + 1, text: a[i] });
    }
    for (let j = 0; j < b.length; j++) {
      middleOps.push({ kind: 'add', newIdx: prefix + j + 1, text: b[j] });
    }
  }

  let addedCount = 0;
  let removedCount = 0;
  for (const op of middleOps) {
    if (op.kind === 'add') addedCount++;
    else if (op.kind === 'del') removedCount++;
  }

  const out: DiffLine[] = [];
  const leadStart = Math.max(0, prefix - contextLines);
  const tailEnd = Math.min(oldLines.length, oldLines.length - suffix + contextLines);

  out.push({
    kind: 'hunk',
    text: `@@ -${leadStart + 1},${Math.max(0, tailEnd - leadStart)} +${leadStart + 1},${Math.max(0, tailEnd - leadStart + addedCount - removedCount)} @@`,
  });

  for (let i = leadStart; i < prefix; i++) {
    out.push({ kind: 'context', oldLine: i + 1, newLine: i + 1, text: oldLines[i] });
  }

  // Collapse long unchanged context runs inside middleOps
  let i = 0;
  while (i < middleOps.length) {
    if (middleOps[i].kind !== 'context') {
      const op = middleOps[i];
      out.push({ kind: op.kind, oldLine: op.oldIdx, newLine: op.newIdx, text: op.text });
      i++;
      continue;
    }
    let j = i;
    while (j < middleOps.length && middleOps[j].kind === 'context') j++;
    const runLen = j - i;
    if (runLen <= contextLines * 2 + 1) {
      for (let k = i; k < j; k++) {
        const op = middleOps[k];
        out.push({ kind: 'context', oldLine: op.oldIdx, newLine: op.newIdx, text: op.text });
      }
    } else {
      for (let k = i; k < i + contextLines; k++) {
        const op = middleOps[k];
        out.push({ kind: 'context', oldLine: op.oldIdx, newLine: op.newIdx, text: op.text });
      }
      out.push({
        kind: 'hunk',
        text: `@@ ... 省略中间未修改的 ${runLen - contextLines * 2} 行 ... @@`,
      });
      for (let k = j - contextLines; k < j; k++) {
        const op = middleOps[k];
        out.push({ kind: 'context', oldLine: op.oldIdx, newLine: op.newIdx, text: op.text });
      }
    }
    i = j;
  }

  const suffixOldStart = oldLines.length - suffix;
  const suffixNewStart = newLines.length - suffix;
  for (let k = 0; k < Math.min(contextLines, suffix); k++) {
    out.push({
      kind: 'context',
      oldLine: suffixOldStart + k + 1,
      newLine: suffixNewStart + k + 1,
      text: oldLines[suffixOldStart + k],
    });
  }

  return { lines: out, addedCount, removedCount };
}
