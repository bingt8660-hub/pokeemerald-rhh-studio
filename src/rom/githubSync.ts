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

function encodeGitRefPath(refPath: string): string {
  return refPath
    .trim()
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
    const encodedBranch = encodeGitRefPath(cfg.branch);
    const refUrl = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/ref/heads/${encodedBranch}`;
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
      `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/refs/heads/${encodedBranch}`,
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

// ==================== CLOUD GLOBAL BACKUP & TIME MACHINE API ====================

export interface CloudBackupTagEntry {
  tagName: string;
  shortLabel: string;
  commitSha: string;
  message: string;
  createdAt: string;
  buildRun?: WorkflowRunStatus;
  commitUrl?: string;
}

export interface CloudRepoCommitSnapshot {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string;
  htmlUrl: string;
  backupTags: CloudBackupTagEntry[];
  buildRun?: WorkflowRunStatus;
}

const STANDARD_BACKUP_TAG_TS_RE = /^refs\/tags\/backup\/(\d{8}-\d{6})/;

function extractTagShortLabel(tagName: string, message: string): string {
  const firstLine = message
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (firstLine) return firstLine;
  const stripped = tagName.replace(/^backup\//, '').trim();
  return stripped || tagName;
}

function buildBackupTagSlug(label: string): string {
  const asciiSlug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '');
  return asciiSlug || 'snap';
}

function formatBackupTagTimestamp(date: Date): string {
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;
}

function randomBase36Suffix(len = 4): string {
  let out = '';
  while (out.length < len) {
    out += Math.floor(Math.random() * 36).toString(36);
  }
  return out.slice(0, len);
}

/**
 * Fetches recent repository commits, `backup/*` cloud backup tags (annotated + lightweight),
 * and recent `build-rhh-rom.yml` workflow runs in parallel, correlating tags and the latest
 * build status onto both tags and commit snapshots for the Cloud Time Machine timeline.
 */
export async function fetchRepoGlobalSnapshots(
  cfg: GitHubSyncConfig,
  limit = 20
): Promise<{
  commits: CloudRepoCommitSnapshot[];
  tags: CloudBackupTagEntry[];
  totalTagsCount: number;
  warnings: string[];
}> {
  if (!cfg.token.trim()) return { commits: [], tags: [], totalTagsCount: 0, warnings: [] };

  const bust = `_t=${Date.now()}`;
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit || 20)));
  const headers = ghHeaders(cfg.token);
  const warnings: string[] = [];

  const [commitsResp, refsResp, runsResp] = await Promise.all([
    fetch(
      `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/commits?sha=${encodeURIComponent(cfg.branch)}&per_page=${safeLimit}&${bust}`,
      { headers, cache: 'no-store' }
    ),
    fetch(
      `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/matching-refs/tags/backup/?${bust}`,
      { headers, cache: 'no-store' }
    ).catch(() => null),
    fetch(
      `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/actions/workflows/build-rhh-rom.yml/runs?branch=${encodeURIComponent(cfg.branch)}&per_page=50&${bust}`,
      { headers, cache: 'no-store' }
    ).catch(() => null),
  ]);

  if (!commitsResp.ok) {
    throw new Error(
      `拉取云端全局提交快照失败 (HTTP ${commitsResp.status})，请检查令牌权限 (Contents: Read & Write)`
    );
  }

  interface RawCommitItem {
    sha?: string;
    html_url?: string;
    commit?: {
      message?: string;
      author?: { name?: string; date?: string };
      committer?: { name?: string; date?: string };
    };
    author?: { login?: string } | null;
  }

  const rawCommitsJson = await commitsResp.json();
  const rawCommits: RawCommitItem[] = Array.isArray(rawCommitsJson)
    ? (rawCommitsJson as RawCommitItem[])
    : [];

  // Map commit SHA -> commit date (used as fallback timestamp for lightweight tags)
  const commitDateBySha = new Map<string, string>();
  for (const c of rawCommits) {
    const sha = String(c.sha || '');
    const date = String(c.commit?.author?.date || c.commit?.committer?.date || '');
    if (sha && date) commitDateBySha.set(sha, date);
  }

  // Correlate latest workflow run per headSha (gracefully degrade with warning if Actions request failed)
  const runBySha = new Map<string, WorkflowRunStatus>();
  if (!runsResp) {
    warnings.push('拉取云端编译记录失败（网络异常），暂无法显示绿灯/编译中状态，请稍后刷新重试。');
  } else if (!runsResp.ok) {
    if (runsResp.status !== 404) {
      warnings.push(
        `拉取云端编译记录失败 (HTTP ${runsResp.status})，暂无法显示绿灯状态，请确认令牌已开启 Actions 权限。`
      );
    }
  } else {
    try {
      const runsData = (await runsResp.json()) as {
        workflow_runs?: Array<{
          id?: number;
          status?: string;
          conclusion?: string | null;
          html_url?: string;
          created_at?: string;
          updated_at?: string;
          head_sha?: string;
        }>;
      };
      const runs: WorkflowRunStatus[] = (runsData.workflow_runs || []).map((r) => ({
        id: Number(r.id || 0),
        status: String(r.status || ''),
        conclusion: r.conclusion ?? null,
        htmlUrl: String(r.html_url || ''),
        createdAt: String(r.created_at || ''),
        updatedAt: String(r.updated_at || ''),
        headSha: String(r.head_sha || ''),
      }));
      runs.sort((a, b) => {
        const ta = Date.parse(a.createdAt || '');
        const tb = Date.parse(b.createdAt || '');
        if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return tb - ta;
        return b.id - a.id;
      });
      for (const run of runs) {
        if (run.headSha && !runBySha.has(run.headSha)) {
          runBySha.set(run.headSha, run);
        }
      }
    } catch {
      warnings.push('解析云端编译状态响应失败，暂仅展示提交记录。');
    }
  }

  // Parse `refs/tags/backup/*` (only 404 is silently treated as empty; other failures surface warnings)
  interface RawMatchingRef {
    ref?: string;
    object?: {
      sha?: string;
      type?: string;
    };
  }

  let rawRefs: RawMatchingRef[] = [];
  if (!refsResp) {
    warnings.push('拉取云端存档里程碑标签失败（网络异常），暂仅展示提交历史，请点击「刷新云端历史」重试。');
  } else if (refsResp.status === 404) {
    rawRefs = [];
  } else if (!refsResp.ok) {
    warnings.push(
      `拉取云端存档里程碑标签失败 (HTTP ${refsResp.status})，暂无法显示里程碑标签，请检查令牌权限或稍后重试。`
    );
  } else {
    try {
      const parsedRefs: unknown = await refsResp.json();
      const refList: RawMatchingRef[] = Array.isArray(parsedRefs)
        ? (parsedRefs as RawMatchingRef[])
        : parsedRefs && typeof parsedRefs === 'object'
          ? [parsedRefs as RawMatchingRef]
          : [];
      rawRefs = refList.filter(
        (item) =>
          typeof item?.ref === 'string' &&
          item.ref.startsWith('refs/tags/backup/') &&
          typeof item?.object?.sha === 'string' &&
          item.object.sha.length > 0
      );
    } catch {
      rawRefs = [];
      warnings.push('解析云端存档里程碑标签数据失败，暂仅展示提交历史。');
    }
  }

  // Prioritize standard `backup/YYYYMMDD-HHMMSS*` timestamped tags descending so manual tags like `backup/v1` never push out recent backups
  rawRefs.sort((a, b) => {
    const refA = String(a.ref || '');
    const refB = String(b.ref || '');
    const matchA = STANDARD_BACKUP_TAG_TS_RE.exec(refA);
    const matchB = STANDARD_BACKUP_TAG_TS_RE.exec(refB);
    if (matchA && matchB) {
      if (matchA[1] !== matchB[1]) return matchB[1].localeCompare(matchA[1]);
      return refB.localeCompare(refA);
    }
    if (matchA && !matchB) return -1;
    if (!matchA && matchB) return 1;
    return refB.localeCompare(refA);
  });

  const totalTagsCount = rawRefs.length;

  const annotatedRefs: RawMatchingRef[] = [];
  const lightweightRefs: RawMatchingRef[] = [];
  for (const refItem of rawRefs) {
    if (refItem.object?.type === 'tag') {
      annotatedRefs.push(refItem);
    } else if (refItem.object?.type === 'commit') {
      lightweightRefs.push(refItem);
    }
  }

  const tags: CloudBackupTagEntry[] = [];

  for (const refItem of lightweightRefs) {
    const tagName = String(refItem.ref || '').replace(/^refs\/tags\//, '');
    const commitSha = String(refItem.object?.sha || '');
    if (!tagName || !commitSha) continue;
    const commitUrl = `https://github.com/${cfg.owner}/${cfg.repo}/commit/${commitSha}`;
    const buildRun = runBySha.get(commitSha);
    const entry: CloudBackupTagEntry = {
      tagName,
      shortLabel: extractTagShortLabel(tagName, ''),
      commitSha,
      message: '',
      createdAt: commitDateBySha.get(commitSha) || '',
      commitUrl,
    };
    if (buildRun) entry.buildRun = buildRun;
    tags.push(entry);
  }

  interface RawGitTagObject {
    message?: string;
    object?: { sha?: string; type?: string };
    tagger?: { date?: string };
  }

  const fetchTagObject = async (sha: string): Promise<RawGitTagObject | null> => {
    const tagResp = await fetch(
      `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/tags/${encodeURIComponent(sha)}?${bust}`,
      { headers, cache: 'no-store' }
    );
    if (!tagResp.ok) return null;
    return (await tagResp.json()) as RawGitTagObject;
  };

  // Resolve up to 15 newest annotated tags concurrently (safely dereferencing nested tag objects at most 1 level)
  const annotatedResults = await Promise.all(
    annotatedRefs.slice(0, 15).map(async (refItem): Promise<CloudBackupTagEntry | null> => {
      const tagName = String(refItem.ref || '').replace(/^refs\/tags\//, '');
      const tagObjSha = String(refItem.object?.sha || '');
      if (!tagName || !tagObjSha) return null;
      try {
        const tagObj = await fetchTagObject(tagObjSha);
        if (!tagObj) return null;

        let targetObj = tagObj.object;
        let message = String(tagObj.message || '').trim();
        let taggerDate = String(tagObj.tagger?.date || '');

        if (targetObj?.type === 'tag' && targetObj.sha) {
          const nestedTagObj = await fetchTagObject(targetObj.sha);
          if (!nestedTagObj) return null;
          targetObj = nestedTagObj.object;
          if (!message && nestedTagObj.message) {
            message = String(nestedTagObj.message).trim();
          }
          if (!taggerDate && nestedTagObj.tagger?.date) {
            taggerDate = String(nestedTagObj.tagger.date);
          }
        }

        if (targetObj?.type !== 'commit') return null;
        const commitSha = String(targetObj.sha || '');
        if (!commitSha) return null;

        const createdAt = taggerDate || commitDateBySha.get(commitSha) || '';
        const commitUrl = `https://github.com/${cfg.owner}/${cfg.repo}/commit/${commitSha}`;
        const buildRun = runBySha.get(commitSha);
        const entry: CloudBackupTagEntry = {
          tagName,
          shortLabel: extractTagShortLabel(tagName, message),
          commitSha,
          message,
          createdAt,
          commitUrl,
        };
        if (buildRun) entry.buildRun = buildRun;
        return entry;
      } catch {
        return null;
      }
    })
  );

  for (const entry of annotatedResults) {
    if (entry) tags.push(entry);
  }

  // Sort backup tags newest-first by createdAt, falling back to tagName descending
  tags.sort((a, b) => {
    const ta = a.createdAt ? Date.parse(a.createdAt) : Number.NaN;
    const tb = b.createdAt ? Date.parse(b.createdAt) : Number.NaN;
    if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) {
      return tb - ta;
    }
    if (a.createdAt && !b.createdAt) return -1;
    if (!a.createdAt && b.createdAt) return 1;
    return b.tagName.localeCompare(a.tagName);
  });

  const tagsByCommitSha = new Map<string, CloudBackupTagEntry[]>();
  for (const tag of tags) {
    const existing = tagsByCommitSha.get(tag.commitSha);
    if (existing) {
      existing.push(tag);
    } else {
      tagsByCommitSha.set(tag.commitSha, [tag]);
    }
  }

  const commits: CloudRepoCommitSnapshot[] = rawCommits
    .map((c) => {
      const sha = String(c.sha || '');
      if (!sha) return null;
      const buildRun = runBySha.get(sha);
      const snapshot: CloudRepoCommitSnapshot = {
        sha,
        shortSha: sha.slice(0, 7),
        message: String(c.commit?.message || '').split(/\r?\n/)[0].trim(),
        author: String(
          c.commit?.author?.name || c.author?.login || c.commit?.committer?.name || ''
        ),
        date: String(c.commit?.author?.date || c.commit?.committer?.date || ''),
        htmlUrl: String(c.html_url || `https://github.com/${cfg.owner}/${cfg.repo}/commit/${sha}`),
        backupTags: tagsByCommitSha.get(sha) || [],
      };
      if (buildRun) {
        snapshot.buildRun = buildRun;
      }
      return snapshot;
    })
    .filter((item): item is CloudRepoCommitSnapshot => item !== null);

  return { commits, tags, totalTagsCount, warnings };
}

/**
 * Creates an annotated Git backup tag (`backup/YYYYMMDD-HHMMSS-<slug>-<rand4>`) on the current branch HEAD.
 * Preserves full Unicode/Chinese labels and optional notes inside the annotated tag message.
 * Because creating a tag ref does not push to `branches: [main]`, it finishes instantly without triggering ROM builds.
 */
export async function createCloudBackupTag(
  cfg: GitHubSyncConfig,
  label: string,
  note?: string
): Promise<CloudBackupTagEntry> {
  if (!cfg.token.trim()) throw new Error('请先配置 GitHub 仓库访问令牌');

  const cleanLabel = (label || '').trim() || '云端备份快照';
  const cleanNote = (note || '').trim();
  const headers = ghHeaders(cfg.token);
  const bust = `_t=${Date.now()}`;

  const refResp = await fetch(
    `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/ref/heads/${encodeGitRefPath(cfg.branch)}?${bust}`,
    { headers, cache: 'no-store' }
  );
  if (!refResp.ok) {
    throw new Error(`读取分支 HEAD 失败 (HTTP ${refResp.status})`);
  }
  const refData = (await refResp.json()) as { object?: { sha?: string } };
  const headSha = String(refData.object?.sha || '');
  if (!headSha) {
    throw new Error('无法解析分支 HEAD 提交 (返回数据异常)，请稍后重试');
  }

  const now = new Date();
  const createdAt = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const tagBasePrefix = `backup/${formatBackupTagTimestamp(now)}-${buildBackupTagSlug(cleanLabel)}`;
  const tagMessage = cleanNote ? `${cleanLabel}\n\n${cleanNote}` : cleanLabel;

  for (let attempt = 0; attempt < 2; attempt++) {
    const tagName = `${tagBasePrefix}-${randomBase36Suffix(4)}`;

    const tagObjResp = await fetch(
      `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/tags`,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tag: tagName,
          message: tagMessage,
          object: headSha,
          type: 'commit',
          tagger: {
            name: 'RHH Map Studio',
            email: 'studio@rhh.local',
            date: createdAt,
          },
        }),
        cache: 'no-store',
      }
    );
    if (!tagObjResp.ok) {
      const errText = await tagObjResp.text();
      throw new Error(`创建云端备份标签对象失败 (HTTP ${tagObjResp.status}): ${errText.slice(0, 140)}`);
    }
    const tagObjData = (await tagObjResp.json()) as { sha?: string };
    const tagObjectSha = String(tagObjData.sha || '');
    if (!tagObjectSha) {
      throw new Error('创建云端备份标签返回数据异常 (缺少 tag SHA)，请稍后重试');
    }

    const createRefResp = await fetch(
      `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/refs`,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ref: `refs/tags/${tagName}`,
          sha: tagObjectSha,
        }),
        cache: 'no-store',
      }
    );
    if (createRefResp.ok) {
      return {
        tagName,
        shortLabel: cleanLabel,
        commitSha: headSha,
        message: tagMessage,
        createdAt,
        commitUrl: `https://github.com/${cfg.owner}/${cfg.repo}/commit/${headSha}`,
      };
    }
    if (createRefResp.status === 422 && attempt === 0) {
      continue;
    }
    const errText = await createRefResp.text();
    throw new Error(`写入云端备份标签引用失败 (HTTP ${createRefResp.status}): ${errText.slice(0, 140)}`);
  }

  throw new Error('写入云端备份标签引用发生重名冲突，请稍后重试');
}

/**
 * Deletes a cloud backup tag under the `backup/` namespace.
 * Strictly blocks any tag outside `backup/` to prevent accidental deletion of release or user tags.
 */
export async function deleteCloudBackupTag(
  cfg: GitHubSyncConfig,
  tagName: string
): Promise<void> {
  if (!cfg.token.trim()) throw new Error('请先配置 GitHub 仓库访问令牌');

  const cleanTag = (tagName || '').trim();
  if (
    !cleanTag.startsWith('backup/') ||
    cleanTag.length <= 'backup/'.length ||
    cleanTag.includes('..') ||
    cleanTag.includes('\\') ||
    cleanTag.endsWith('/') ||
    cleanTag.split('/').some((seg) => !seg)
  ) {
    throw new Error(`安全拦截：仅允许删除以 backup/ 开头的云端备份标签（非法标签名：${tagName}）`);
  }

  const encodedTagPath = encodeGitRefPath(cleanTag);

  const resp = await fetch(
    `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/refs/tags/${encodedTagPath}`,
    {
      method: 'DELETE',
      headers: ghHeaders(cfg.token),
      cache: 'no-store',
    }
  );
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`删除云端备份标签失败 (HTTP ${resp.status}): ${errText.slice(0, 140)}`);
  }
}

/**
 * Performs a non-destructive full-repository rollback to `targetCommitSha` by creating a new forward
 * commit whose root Git tree equals the target snapshot's tree (`parents: [baseCommitSha]`, `force: false`).
 * Preserves full commit history and automatically triggers a fresh cloud ROM build on the branch.
 */
export async function rollbackRepoToCommit(
  cfg: GitHubSyncConfig,
  targetCommitSha: string,
  reasonLabel: string
): Promise<{ commitSha: string; restoredFromSha: string }> {
  if (!cfg.token.trim()) throw new Error('请先配置 GitHub 仓库访问令牌');
  const cleanTargetSha = (targetCommitSha || '').trim();
  if (!cleanTargetSha) throw new Error('请提供要回滚的目标备份提交 SHA');
  const cleanReason = (reasonLabel || '').trim() || cleanTargetSha.slice(0, 7);

  for (let attempt = 0; attempt < 2; attempt++) {
    const bust = `_t=${Date.now()}`;
    const headers = ghHeaders(cfg.token);
    const encodedBranch = encodeGitRefPath(cfg.branch);

    const refResp = await fetch(
      `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/ref/heads/${encodedBranch}?${bust}`,
      { headers, cache: 'no-store' }
    );
    if (!refResp.ok) {
      throw new Error(`读取分支 HEAD 失败 (HTTP ${refResp.status})`);
    }
    const refData = (await refResp.json()) as { object?: { sha?: string } };
    const baseCommitSha = String(refData.object?.sha || '');
    if (!baseCommitSha) {
      throw new Error('无法解析分支 HEAD 提交 (返回数据异常)，请稍后重试');
    }

    const [baseCommitResp, targetCommitResp] = await Promise.all([
      fetch(
        `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/commits/${encodeURIComponent(baseCommitSha)}?${bust}`,
        { headers, cache: 'no-store' }
      ),
      fetch(
        `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/commits/${encodeURIComponent(cleanTargetSha)}?${bust}`,
        { headers, cache: 'no-store' }
      ),
    ]);

    if (!baseCommitResp.ok) {
      throw new Error(`读取当前分支提交树失败 (HTTP ${baseCommitResp.status})`);
    }
    if (!targetCommitResp.ok) {
      throw new Error(`读取目标备份提交失败 (HTTP ${targetCommitResp.status})，请确认目标快照存在`);
    }

    const [baseCommitData, targetCommitData] = (await Promise.all([
      baseCommitResp.json(),
      targetCommitResp.json(),
    ])) as [{ tree?: { sha?: string } }, { sha?: string; tree?: { sha?: string } }];

    const baseTreeSha = String(baseCommitData.tree?.sha || '');
    const targetTreeSha = String(targetCommitData.tree?.sha || '');
    const resolvedTargetSha = String(targetCommitData.sha || cleanTargetSha);
    if (!baseTreeSha) {
      throw new Error('无法解析当前分支源码树 (tree.sha 缺失)，请稍后重试');
    }
    if (!targetTreeSha) {
      throw new Error('无法解析目标备份版本的源码树 (tree.sha 缺失)，已中止回滚');
    }

    if (baseTreeSha === targetTreeSha) {
      throw new Error('当前云端源码已经和该备份版本完全一致，无需重复回滚～');
    }

    const newCommitResp = await fetch(
      `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/commits`,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tree: targetTreeSha,
          parents: [baseCommitSha],
          message: `revert(backup): 一键全局回滚到 ${cleanReason} (${resolvedTargetSha.slice(0, 7)})`,
        }),
        cache: 'no-store',
      }
    );
    if (!newCommitResp.ok) {
      const errText = await newCommitResp.text();
      throw new Error(`创建云端回滚提交失败 (HTTP ${newCommitResp.status}): ${errText.slice(0, 140)}`);
    }
    const newCommitData = (await newCommitResp.json()) as { sha?: string };
    const newCommitSha = String(newCommitData.sha || '');
    if (!newCommitSha) {
      throw new Error('创建云端回滚提交返回数据异常 (缺少 commit SHA)，请稍后重试');
    }

    const patchRefResp = await fetch(
      `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/git/refs/heads/${encodedBranch}`,
      {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sha: newCommitSha, force: false }),
        cache: 'no-store',
      }
    );
    if (patchRefResp.ok) {
      return { commitSha: newCommitSha, restoredFromSha: resolvedTargetSha };
    }
    if ((patchRefResp.status === 422 || patchRefResp.status === 409) && attempt === 0) {
      await new Promise((r) => setTimeout(r, 600));
      continue;
    }
    const errText = await patchRefResp.text();
    throw new Error(`更新分支指向失败 (HTTP ${patchRefResp.status}): ${errText.slice(0, 140)}`);
  }

  throw new Error('云端全局回滚发生并发冲突，请稍后重试');
}
