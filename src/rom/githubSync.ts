import JSZip from 'jszip';
import {
  gunzipUint8ToJson,
  loadGitHubConfigFromIdb,
  saveGitHubConfigToIdb,
} from './romStorage';
import { mergeStudioPatches } from './studioPatchBuilder';
import type { DecompScriptsBundle, RhhManifest, StudioDecompPatch } from './types';

export interface GitHubSyncConfig {
  owner: string;
  repo: string;
  branch: string;
  token: string;
}

export interface WorkflowRunStatus {
  id: number;
  status: string; // queued | in_progress | completed
  conclusion: string | null; // success | failure | cancelled | null
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
  headSha: string;
}

const STORAGE_KEY = 'rhh_studio_github_sync_v1';

const DEFAULT_GH_CONFIG: GitHubSyncConfig = {
  owner: 'bingt8660-hub',
  repo: 'my-rhh-emerald-hack',
  branch: 'main',
  token: '',
};

export function loadSavedGitHubConfig(): GitHubSyncConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        owner: parsed.owner || DEFAULT_GH_CONFIG.owner,
        repo: parsed.repo || DEFAULT_GH_CONFIG.repo,
        branch: parsed.branch || DEFAULT_GH_CONFIG.branch,
        token: parsed.token || '',
      };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_GH_CONFIG };
}

export function saveGitHubConfig(cfg: GitHubSyncConfig): void {
  const clean: GitHubSyncConfig = {
    owner: (cfg.owner || DEFAULT_GH_CONFIG.owner).trim(),
    repo: (cfg.repo || DEFAULT_GH_CONFIG.repo).trim(),
    branch: (cfg.branch || DEFAULT_GH_CONFIG.branch).trim(),
    token: (cfg.token || '').trim(),
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore
  }
  void saveGitHubConfigToIdb({
    owner: clean.owner,
    repo: clean.repo,
    branch: clean.branch,
    token: clean.token,
  });
}

/**
 * Hydrates GitHub sync config on startup from:
 * 1) Private `#gh_pat=...` URL hash bookmark (immediately scrubbed from address bar!)
 * 2) `localStorage`
 * 3) IndexedDB backup (survives cache/storage purges on mobile Chrome)
 */
export async function hydrateGitHubConfig(): Promise<{
  config: GitHubSyncConfig;
  importedFromHash: boolean;
}> {
  let cfg = loadSavedGitHubConfig();
  let importedFromHash = false;

  // 1. Check URL #hash for private auto-config bookmark (hash is never sent over network!)
  try {
    const rawHash = window.location.hash.replace(/^#/, '');
    if (rawHash) {
      const params = new URLSearchParams(rawHash);
      const hashToken = (params.get('gh_pat') || params.get('token') || '').trim();
      if (hashToken) {
        cfg = {
          owner: (params.get('owner') || cfg.owner || DEFAULT_GH_CONFIG.owner).trim(),
          repo: (params.get('repo') || cfg.repo || DEFAULT_GH_CONFIG.repo).trim(),
          branch: (params.get('branch') || cfg.branch || DEFAULT_GH_CONFIG.branch).trim(),
          token: hashToken,
        };
        saveGitHubConfig(cfg);
        importedFromHash = true;
        // Immediately scrub sensitive hash from URL bar & browser history!
        window.history.replaceState(
          null,
          '',
          window.location.pathname + window.location.search
        );
      }
    }
  } catch {
    // ignore
  }

  // 2. If localStorage has no token, recover from IndexedDB backup
  if (!cfg.token) {
    const idbCfg = await loadGitHubConfigFromIdb();
    if (idbCfg?.token) {
      cfg = {
        owner: idbCfg.owner || cfg.owner,
        repo: idbCfg.repo || cfg.repo,
        branch: idbCfg.branch || cfg.branch,
        token: idbCfg.token,
      };
      saveGitHubConfig(cfg);
    }
  } else {
    // Ensure IndexedDB mirror is always up to date
    void saveGitHubConfigToIdb({
      owner: cfg.owner,
      repo: cfg.repo,
      branch: cfg.branch,
      token: cfg.token,
    });
  }

  return { config: cfg, importedFromHash };
}

/**
 * Builds a private self-configuring bookmark URL using `#hash` (client-side only, never sent to servers).
 */
export function buildPrivateBookmarkUrl(cfg: GitHubSyncConfig): string {
  const base = window.location.origin + window.location.pathname;
  const params = new URLSearchParams();
  params.set('gh_pat', cfg.token.trim());
  if (cfg.owner.trim() !== DEFAULT_GH_CONFIG.owner) params.set('owner', cfg.owner.trim());
  if (cfg.repo.trim() !== DEFAULT_GH_CONFIG.repo) params.set('repo', cfg.repo.trim());
  return `${base}#${params.toString()}`;
}

function ghHeaders(token: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + chunk)));
  }
  return btoa(bin);
}

function base64ToUtf8(b64: string): string {
  const bin = atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

export async function verifyGitHubRepoAccess(cfg: GitHubSyncConfig): Promise<{
  fullName: string;
  isPrivate: boolean;
}> {
  if (!cfg.token.trim()) throw new Error('请先填写 GitHub Personal Access Token (PAT)');
  const resp = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}`, {
    headers: ghHeaders(cfg.token),
    cache: 'no-store',
  });
  if (!resp.ok) {
    throw new Error(`无法连接仓库 ${cfg.owner}/${cfg.repo} (HTTP ${resp.status})，请检查 Token 权限 (Contents + Actions)`);
  }
  const data = await resp.json();
  return { fullName: data.full_name, isPrivate: Boolean(data.private) };
}

async function fetchExistingStudioPatch(
  cfg: GitHubSyncConfig,
  apiUrl: string
): Promise<{ sha?: string; patch: StudioDecompPatch | null }> {
  const bust = `_t=${Date.now()}`;
  let sha: string | undefined;
  let inlineContentB64: string | undefined;

  const dirResp = await fetch(
    `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/studio-patches?ref=${encodeURIComponent(cfg.branch)}&${bust}`,
    { headers: ghHeaders(cfg.token), cache: 'no-store' }
  );
  if (dirResp.ok) {
    const entries = await dirResp.json();
    if (Array.isArray(entries)) {
      const found = entries.find((e: any) => e.name === 'studio-patch.json');
      if (found?.sha) sha = found.sha;
    }
    if (!sha) return { sha: undefined, patch: null };
  } else {
    const getResp = await fetch(`${apiUrl}?ref=${encodeURIComponent(cfg.branch)}&${bust}`, {
      headers: ghHeaders(cfg.token),
      cache: 'no-store',
    });
    if (!getResp.ok) {
      if (getResp.status === 404) return { sha: undefined, patch: null };
      throw new Error(`读取云端已有补丁失败 (HTTP ${getResp.status})，为防止覆盖历史改动已中止推送`);
    }
    const existing = await getResp.json();
    sha = existing.sha;
    if (typeof existing.content === 'string' && existing.encoding === 'base64') {
      inlineContentB64 = existing.content;
    }
  }

  if (!sha) return { sha: undefined, patch: null };

  // Prefer Git Blob API so multi-MB sprite/tileset patches (>1MB Contents API limit) always load cleanly!
  let rawB64 = inlineContentB64;
  if (!rawB64) {
    const blobResp = await fetch(
      `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/blobs/${encodeURIComponent(sha)}?${bust}`,
      { headers: ghHeaders(cfg.token), cache: 'no-store' }
    );
    if (!blobResp.ok) {
      throw new Error(
        `拉取云端历史补丁内容失败 (HTTP ${blobResp.status})，为防止误覆盖你之前的地图与脚本已中止，请重试！`
      );
    }
    const blobData = await blobResp.json();
    if (typeof blobData.content === 'string' && blobData.encoding === 'base64') {
      rawB64 = blobData.content;
    }
  }

  if (!rawB64) {
    return { sha, patch: null };
  }

  try {
    const parsed = JSON.parse(base64ToUtf8(rawB64)) as StudioDecompPatch;
    return { sha, patch: parsed };
  } catch {
    // If previous file was somehow corrupted JSON, still allow overwriting with clean new patch
    return { sha, patch: null };
  }
}

/**
 * Cumulatively merges and pushes `studio-patches/studio-patch.json` directly to the user's
 * private decomp repository, automatically preserving all earlier cloud maps, scripts.inc,
 * tilesets, wild encounters, NPC/Pokémon sprites, and custom C files, then triggering
 * `.github/workflows/build-rhh-rom.yml`!
 */
export async function pushStudioPatchToGitHub(
  cfg: GitHubSyncConfig,
  patch: StudioDecompPatch,
  commitMessage: string
): Promise<{ commitSha: string }> {
  const path = 'studio-patches/studio-patch.json';
  const apiUrl = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${path}`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const existing = await fetchExistingStudioPatch(cfg, apiUrl);
    const mergedPatch = mergeStudioPatches(existing.patch, patch);
    const encodedContent = utf8ToBase64(JSON.stringify(mergedPatch, null, 2) + '\n');

    const body: Record<string, unknown> = {
      message: commitMessage,
      content: encodedContent,
      branch: cfg.branch,
    };
    if (existing.sha) body.sha = existing.sha;

    const putResp = await fetch(apiUrl, {
      method: 'PUT',
      headers: { ...ghHeaders(cfg.token), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
    if (putResp.ok) {
      const res = await putResp.json();
      return { commitSha: res.commit?.sha || '' };
    }
    // Retry once on 409 Conflict (stale SHA from concurrent push or edge cache)
    if (putResp.status === 409 && attempt === 0) {
      await new Promise((r) => setTimeout(r, 600));
      continue;
    }
    const errText = await putResp.text();
    throw new Error(`推送源码补丁失败 (HTTP ${putResp.status}): ${errText.slice(0, 200)}`);
  }
  throw new Error('推送源码补丁冲突，请稍后重试');
}

export async function fetchLatestBuildRuns(cfg: GitHubSyncConfig): Promise<WorkflowRunStatus[]> {
  if (!cfg.token.trim()) return [];
  const resp = await fetch(
    `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/actions/workflows/build-rhh-rom.yml/runs?per_page=6&_t=${Date.now()}`,
    { headers: ghHeaders(cfg.token), cache: 'no-store' }
  );
  if (!resp.ok) {
    throw new Error(`获取云端编译进度失败 (HTTP ${resp.status})`);
  }
  const data = await resp.json();
  return (data.workflow_runs || []).map((r: any) => ({
    id: r.id,
    status: r.status,
    conclusion: r.conclusion,
    htmlUrl: r.html_url,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    headSha: r.head_sha,
  }));
}

/**
 * Unpacks a `pokeemerald-rhh-merged-build.zip` artifact (either fetched from GitHub Actions API
 * or manually uploaded by the user) into the freshly compiled 32MB ROM + matching Manifest + Decomp Scripts.
 */
export async function parseCompiledBuildZip(
  zipBuf: ArrayBuffer | Uint8Array,
  onProgress?: (msg: string) => void
): Promise<{
  romBytes: Uint8Array;
  manifest: RhhManifest;
  decompScripts: DecompScriptsBundle | null;
}> {
  onProgress?.('正在解压 32MB 新 ROM 与全新符号清单...');
  const zip = await JSZip.loadAsync(zipBuf);
  const gbaFile = zip.file('pokeemerald.gba') || zip.file(/pokeemerald\.gba$/)[0];
  const mfFile = zip.file('rhh-manifest.json') || zip.file(/rhh-manifest\.json$/)[0];
  const scrFile = zip.file('rhh-decomp-scripts.json.gz') || zip.file(/rhh-decomp-scripts\.json\.gz$/)[0];

  if (!gbaFile || !mfFile) {
    throw new Error('压缩包中缺少 pokeemerald.gba 或 rhh-manifest.json，请确认选择了 pokeemerald-rhh-merged-build.zip');
  }

  const romBytes = await gbaFile.async('uint8array');
  const manifest = JSON.parse(await mfFile.async('string')) as RhhManifest;
  let decompScripts: DecompScriptsBundle | null = null;
  if (scrFile) {
    const gzBytes = await scrFile.async('uint8array');
    decompScripts = await gunzipUint8ToJson<DecompScriptsBundle>(gzBytes);
  }

  return { romBytes, manifest, decompScripts };
}

/**
 * Downloads the compiled `pokeemerald-rhh-merged-build` artifact zip from a completed Actions run,
 * unzips it right inside the browser, and returns the freshly compiled 32MB ROM + matching Manifest + Decomp Scripts!
 */
export async function downloadCompiledRunArtifact(
  cfg: GitHubSyncConfig,
  runId: number,
  onProgress: (msg: string) => void
): Promise<{
  romBytes: Uint8Array;
  manifest: RhhManifest;
  decompScripts: DecompScriptsBundle | null;
}> {
  onProgress('正在查找云端合体编译产物...');
  const listResp = await fetch(
    `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/actions/runs/${runId}/artifacts`,
    { headers: ghHeaders(cfg.token) }
  );
  if (!listResp.ok) {
    throw new Error(`读取编译产物列表失败 (HTTP ${listResp.status})`);
  }
  const listData = await listResp.json();
  const artifact = (listData.artifacts || []).find(
    (a: any) => a.name === 'pokeemerald-rhh-merged-build' && !a.expired
  );
  if (!artifact) {
    throw new Error('未找到有效的编译产物 (pokeemerald-rhh-merged-build)，请确认该次编译已成功完成');
  }

  onProgress('正在从私有仓库拉取合体编译压缩包 (.zip)...');
  const dlResp = await fetch(artifact.archive_download_url, {
    headers: ghHeaders(cfg.token),
  });
  if (!dlResp.ok) {
    throw new Error(`下载编译产物失败 (HTTP ${dlResp.status})，你也可点右侧「日志」手动下载产物 zip 后使用下方「导入本地云编译产物 (.zip)」按钮载入！`);
  }
  const zipBuf = await dlResp.arrayBuffer();
  return parseCompiledBuildZip(zipBuf, onProgress);
}

// ==================== IN-BROWSER DECOMP SOURCE CODE IDE API ====================

export interface RepoCodeFileEntry {
  path: string;
  size: number;
  sha: string;
}

export interface RepoFileSnapshot {
  path: string;
  sha: string;
  size: number;
  content: string;
}

export interface RepoFileCommitEntry {
  sha: string;
  message: string;
  date: string;
  author: string;
}

const EDITABLE_TEXT_EXT_RE =
  /(?:^|\/)(?:Makefile|makefile|.*\.(?:c|h|inc|s|pory|json|txt|md|mk|yml|yaml|ld|cfg|mjs|js|ts|py|sh|pal|in))$/i;

function encodeGitHubRepoPath(filePath: string): string {
  const clean = filePath.replace(/^\/+/, '').replace(/\/+$/, '').trim();
  if (!clean || clean.includes('..') || clean.includes('\\')) {
    throw new Error(`无效的仓库文件路径：${filePath}`);
  }
  return clean
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

export function sanitizeRepoFilePath(filePath: string): string {
  const clean = filePath.replace(/^\/+/, '').replace(/\/+/g, '/').trim();
  if (!clean || clean.includes('..') || clean.includes('\\') || clean.endsWith('/')) {
    throw new Error(`无效的文件路径「${filePath}」（不能包含 .. 或以斜杠结尾）`);
  }
  return clean;
}

/**
 * Fetches the full recursive list of editable source/script/config files from the connected GitHub repo.
 */
export async function fetchRepoCodeFileTree(cfg: GitHubSyncConfig): Promise<RepoCodeFileEntry[]> {
  if (!cfg.token.trim()) throw new Error('请先在「源码合体」中连接 GitHub 私有仓库令牌');
  const bust = `_t=${Date.now()}`;
  const resp = await fetch(
    `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/trees/${encodeURIComponent(cfg.branch)}?recursive=1&${bust}`,
    { headers: ghHeaders(cfg.token), cache: 'no-store' }
  );
  if (!resp.ok) {
    throw new Error(`拉取仓库文件目录失败 (HTTP ${resp.status})，请检查令牌权限 (Contents: Read & Write)`);
  }
  const data = await resp.json();
  const entries: RepoCodeFileEntry[] = [];
  for (const item of data.tree || []) {
    if (item.type !== 'blob' || typeof item.path !== 'string') continue;
    if (!EDITABLE_TEXT_EXT_RE.test(item.path)) continue;
    entries.push({
      path: item.path,
      size: Number(item.size || 0),
      sha: String(item.sha || ''),
    });
  }
  entries.sort((a, b) => a.path.localeCompare(b.path));
  return entries;
}

/**
 * Reads any UTF-8 source file from the repository (automatically using Git Blob API for files >1MB!).
 */
export async function fetchRepoFileContent(
  cfg: GitHubSyncConfig,
  filePath: string,
  ref?: string
): Promise<RepoFileSnapshot> {
  if (!cfg.token.trim()) throw new Error('请先配置 GitHub 仓库访问令牌');
  const cleanPath = sanitizeRepoFilePath(filePath);
  const encodedPath = encodeGitHubRepoPath(cleanPath);
  const targetRef = ref || cfg.branch;
  const bust = `_t=${Date.now()}`;

  const resp = await fetch(
    `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${encodedPath}?ref=${encodeURIComponent(targetRef)}&${bust}`,
    { headers: ghHeaders(cfg.token), cache: 'no-store' }
  );
  if (!resp.ok) {
    if (resp.status === 404) {
      throw new Error(`仓库中未找到文件：${cleanPath}`);
    }
    throw new Error(`读取源码文件失败 (HTTP ${resp.status})：${cleanPath}`);
  }
  const data = await resp.json();
  if (Array.isArray(data)) {
    throw new Error(`${cleanPath} 是一个目录而非文件`);
  }
  const sha = String(data.sha || '');
  const size = Number(data.size || 0);

  let rawB64: string | undefined;
  if (typeof data.content === 'string' && data.encoding === 'base64' && data.content.length > 0) {
    rawB64 = data.content;
  } else if (sha) {
    // Files > 1MB omit `content` in Contents API -> fetch directly via Git Blob API (supports up to 100MB!)
    const blobResp = await fetch(
      `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/blobs/${encodeURIComponent(sha)}?${bust}`,
      { headers: ghHeaders(cfg.token), cache: 'no-store' }
    );
    if (!blobResp.ok) {
      throw new Error(`拉取大文件 Blob 失败 (HTTP ${blobResp.status})：${cleanPath}`);
    }
    const blobData = await blobResp.json();
    if (typeof blobData.content === 'string' && blobData.encoding === 'base64') {
      rawB64 = blobData.content;
    }
  }

  return {
    path: cleanPath,
    sha,
    size,
    content: rawB64 ? base64ToUtf8(rawB64) : '',
  };
}

/**
 * Fetches recent commit history for a specific file so the user can inspect or 1-click revert any edit!
 */
export async function fetchRepoFileHistory(
  cfg: GitHubSyncConfig,
  filePath: string,
  perPage = 8
): Promise<RepoFileCommitEntry[]> {
  if (!cfg.token.trim()) return [];
  const cleanPath = sanitizeRepoFilePath(filePath);
  const bust = `_t=${Date.now()}`;
  const resp = await fetch(
    `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/commits?path=${encodeURIComponent(cleanPath)}&sha=${encodeURIComponent(cfg.branch)}&per_page=${perPage}&${bust}`,
    { headers: ghHeaders(cfg.token), cache: 'no-store' }
  );
  if (!resp.ok) return [];
  const list = await resp.json();
  if (!Array.isArray(list)) return [];
  return list.map((c: any) => ({
    sha: String(c.sha || ''),
    message: String(c.commit?.message || '').split('\n')[0],
    date: String(c.commit?.author?.date || c.commit?.committer?.date || ''),
    author: String(c.commit?.author?.name || ''),
  }));
}

/**
 * Atomically commits 1 or more modified/created/deleted source files in a SINGLE Git commit
 * using the GitHub Git Data API (Blobs -> Tree -> Commit -> Ref), triggering only ONE cloud ROM build!
 */
export async function commitMultipleRepoFiles(
  cfg: GitHubSyncConfig,
  files: { path: string; content: string | null }[],
  commitMessage: string
): Promise<{ commitSha: string; fileCount: number }> {
  if (!cfg.token.trim()) throw new Error('请先配置 GitHub 仓库访问令牌');
  if (files.length === 0) throw new Error('没有需要提交的源码文件改动');

  const normalized = files.map((f) => ({
    path: sanitizeRepoFilePath(f.path),
    content: f.content,
  }));

  for (let attempt = 0; attempt < 2; attempt++) {
    const bust = `_t=${Date.now()}`;
    const refUrl = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/ref/heads/${encodeURIComponent(cfg.branch)}`;
    const refResp = await fetch(`${refUrl}?${bust}`, {
      headers: ghHeaders(cfg.token),
      cache: 'no-store',
    });
    if (!refResp.ok) {
      throw new Error(`读取分支 HEAD 失败 (HTTP ${refResp.status})`);
    }
    const refData = await refResp.json();
    const baseCommitSha = String(refData.object?.sha || '');

    const commitResp = await fetch(
      `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/commits/${encodeURIComponent(baseCommitSha)}?${bust}`,
      { headers: ghHeaders(cfg.token), cache: 'no-store' }
    );
    if (!commitResp.ok) {
      throw new Error(`读取提交树失败 (HTTP ${commitResp.status})`);
    }
    const commitData = await commitResp.json();
    const baseTreeSha = String(commitData.tree?.sha || '');
    if (!baseCommitSha || !baseTreeSha) {
      throw new Error('无法解析分支 HEAD 提交或源码树 (返回数据异常)，请稍后重试');
    }

    // Upload all modified/new blobs in parallel
    const treeEntries = await Promise.all(
      normalized.map(async (f) => {
        if (f.content === null) {
          return {
            path: f.path,
            mode: '100644',
            type: 'blob',
            sha: null,
          };
        }
        const blobResp = await fetch(
          `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/blobs`,
          {
            method: 'POST',
            headers: { ...ghHeaders(cfg.token), 'Content-Type': 'application/json' },
            body: JSON.stringify({
              content: utf8ToBase64(f.content),
              encoding: 'base64',
            }),
            cache: 'no-store',
          }
        );
        if (!blobResp.ok) {
          const errText = await blobResp.text();
          throw new Error(`上传源码文件 ${f.path} 失败 (HTTP ${blobResp.status}): ${errText.slice(0, 140)}`);
        }
        const blobData = await blobResp.json();
        return {
          path: f.path,
          mode: '100644',
          type: 'blob',
          sha: String(blobData.sha),
        };
      })
    );

    const treeResp = await fetch(
      `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/trees`,
      {
        method: 'POST',
        headers: { ...ghHeaders(cfg.token), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          base_tree: baseTreeSha,
          tree: treeEntries,
        }),
        cache: 'no-store',
      }
    );
    if (!treeResp.ok) {
      const errText = await treeResp.text();
      throw new Error(`构建 Git 源码树失败 (HTTP ${treeResp.status}): ${errText.slice(0, 140)}`);
    }
    const newTreeData = await treeResp.json();

    const newCommitResp = await fetch(
      `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/commits`,
      {
        method: 'POST',
        headers: { ...ghHeaders(cfg.token), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: commitMessage,
          tree: String(newTreeData.sha),
          parents: [baseCommitSha],
        }),
        cache: 'no-store',
      }
    );
    if (!newCommitResp.ok) {
      const errText = await newCommitResp.text();
      throw new Error(`创建 Git 提交失败 (HTTP ${newCommitResp.status}): ${errText.slice(0, 140)}`);
    }
    const newCommitData = await newCommitResp.json();
    const newCommitSha = String(newCommitData.sha);

    const patchRefResp = await fetch(
      `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/refs/heads/${encodeURIComponent(cfg.branch)}`,
      {
        method: 'PATCH',
        headers: { ...ghHeaders(cfg.token), 'Content-Type': 'application/json' },
        body: JSON.stringify({ sha: newCommitSha, force: false }),
        cache: 'no-store',
      }
    );
    if (patchRefResp.ok) {
      return { commitSha: newCommitSha, fileCount: normalized.length };
    }
    if ((patchRefResp.status === 422 || patchRefResp.status === 409) && attempt === 0) {
      await new Promise((r) => setTimeout(r, 600));
      continue;
    }
    const errText = await patchRefResp.text();
    throw new Error(`更新分支指向失败 (HTTP ${patchRefResp.status}): ${errText.slice(0, 140)}`);
  }

  throw new Error('多文件原子提交发生并发冲突，请稍后重试');
}

