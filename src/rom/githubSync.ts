import JSZip from 'jszip';
import { gunzipUint8ToJson } from './romStorage';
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

export function loadSavedGitHubConfig(): GitHubSyncConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        owner: parsed.owner || 'bingt8660-hub',
        repo: parsed.repo || 'my-rhh-emerald-hack',
        branch: parsed.branch || 'main',
        token: parsed.token || '',
      };
    }
  } catch {
    // ignore
  }
  return {
    owner: 'bingt8660-hub',
    repo: 'my-rhh-emerald-hack',
    branch: 'main',
    token: '',
  };
}

export function saveGitHubConfig(cfg: GitHubSyncConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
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

export async function verifyGitHubRepoAccess(cfg: GitHubSyncConfig): Promise<{
  fullName: string;
  isPrivate: boolean;
}> {
  if (!cfg.token.trim()) throw new Error('请先填写 GitHub Personal Access Token (PAT)');
  const resp = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}`, {
    headers: ghHeaders(cfg.token),
  });
  if (!resp.ok) {
    throw new Error(`无法连接仓库 ${cfg.owner}/${cfg.repo} (HTTP ${resp.status})，请检查 Token 权限 (Contents + Actions)`);
  }
  const data = await resp.json();
  return { fullName: data.full_name, isPrivate: Boolean(data.private) };
}

/**
 * Pushes `studio-patches/studio-patch.json` directly to the user's private decomp repository,
 * which automatically triggers `.github/workflows/build-rhh-rom.yml`!
 */
export async function pushStudioPatchToGitHub(
  cfg: GitHubSyncConfig,
  patch: StudioDecompPatch,
  commitMessage: string
): Promise<{ commitSha: string }> {
  const path = 'studio-patches/studio-patch.json';
  const apiUrl = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${path}`;

  // Check existing file SHA via parent directory listing (works even when patch > 1 MB!)
  let existingSha: string | undefined;
  const dirResp = await fetch(
    `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/studio-patches?ref=${encodeURIComponent(cfg.branch)}`,
    { headers: ghHeaders(cfg.token) }
  );
  if (dirResp.ok) {
    const entries = await dirResp.json();
    if (Array.isArray(entries)) {
      const found = entries.find((e: any) => e.name === 'studio-patch.json');
      if (found?.sha) existingSha = found.sha;
    }
  } else {
    const getResp = await fetch(`${apiUrl}?ref=${encodeURIComponent(cfg.branch)}`, {
      headers: ghHeaders(cfg.token),
    });
    if (getResp.ok) {
      const existing = await getResp.json();
      existingSha = existing.sha;
    }
  }

  const body: Record<string, unknown> = {
    message: commitMessage,
    content: utf8ToBase64(JSON.stringify(patch, null, 2) + '\n'),
    branch: cfg.branch,
  };
  if (existingSha) body.sha = existingSha;

  const putResp = await fetch(apiUrl, {
    method: 'PUT',
    headers: { ...ghHeaders(cfg.token), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!putResp.ok) {
    const errText = await putResp.text();
    throw new Error(`推送源码补丁失败 (HTTP ${putResp.status}): ${errText.slice(0, 200)}`);
  }
  const res = await putResp.json();
  return { commitSha: res.commit?.sha || '' };
}

export async function fetchLatestBuildRuns(cfg: GitHubSyncConfig): Promise<WorkflowRunStatus[]> {
  if (!cfg.token.trim()) return [];
  const resp = await fetch(
    `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/actions/workflows/build-rhh-rom.yml/runs?per_page=5`,
    { headers: ghHeaders(cfg.token) }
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
