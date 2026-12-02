import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Clock,
  Cloud,
  Download,
  Edit3,
  ExternalLink,
  GitBranch,
  History,
  Loader2,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  Tag,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  createCloudBackupTag,
  deleteCloudBackupTag,
  downloadCompiledRunArtifact,
  fetchRepoGlobalSnapshots,
  hydrateGitHubConfig,
  loadSavedGitHubConfig,
  rollbackRepoToCommit,
  type CloudBackupTagEntry,
  type CloudRepoCommitSnapshot,
  type GitHubSyncConfig,
  type WorkflowRunStatus,
} from '../rom/githubSync';
import {
  parseAndValidateBackupJson,
  type GlobalBackupSnapshot,
  type GlobalBackupSummary,
} from '../rom/globalBackup';
import {
  deleteBackupSnapshotFromDb,
  listBackupSnapshotsFromDb,
  renameBackupSnapshotInDb,
  saveBackupSnapshotToDb,
} from '../rom/romStorage';
import type { DecompScriptsBundle, RhhManifest } from '../rom/types';
import { clearRepoTreeCache } from './SourceCodeIdeModal';

export interface GlobalBackupModalProps {
  romSourceLabel: string;
  activeMapLabel: string;
  currentSummary: GlobalBackupSummary;
  onCreateManualBackup: (name: string) => Promise<GlobalBackupSnapshot>;
  onBuildCurrentExportSnapshot: (name: string) => GlobalBackupSnapshot;
  onRestoreLocalBackup: (snapshot: GlobalBackupSnapshot) => Promise<void>;
  onHotLoadCompiledBuild: (payload: {
    romBytes: Uint8Array;
    manifest: RhhManifest;
    decompScripts: DecompScriptsBundle | null;
    label: string;
  }) => Promise<void>;
  onBackupsChanged: (count: number) => void;
  onOpenDecompSync: () => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

function formatDateTime(ts: number | string): string {
  const d = typeof ts === 'number' ? new Date(ts) : new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatCompactTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || 'rhh_backup';
}

function extractTagExtraNote(message: string): string {
  const lines = message.split(/\r?\n/);
  const firstNonEmptyIdx = lines.findIndex((line) => line.trim().length > 0);
  if (firstNonEmptyIdx < 0) return '';
  return lines
    .slice(firstNonEmptyIdx + 1)
    .join('\n')
    .trim();
}

function renderSummaryPills(s: GlobalBackupSummary): React.ReactNode {
  const pills: { text: string; accent?: string }[] = [];
  if (s.mapsCount > 0) pills.push({ text: `🗺️ ${s.mapsCount} 图`, accent: 'var(--accent-jade-bright)' });
  if (s.tilesetsCount > 0) pills.push({ text: `🧱 ${s.tilesetsCount} 图块集` });
  if (s.scriptsCount > 0) pills.push({ text: `📜 ${s.scriptsCount} 脚本` });
  if (s.wildsCount > 0) pills.push({ text: `🌿 ${s.wildsCount} 野怪` });
  if (s.itemsCount > 0) pills.push({ text: `🎒 ${s.itemsCount} 道具`, accent: 'var(--accent-amber)' });
  if (s.npcSpritesCount > 0) pills.push({ text: `🧑 ${s.npcSpritesCount} 人物图` });
  if (s.pokemonSpritesCount > 0) pills.push({ text: `👾 ${s.pokemonSpritesCount} 宝可梦图` });
  if ((s.trainersCount || 0) > 0) pills.push({ text: `⚔️ ${s.trainersCount} 训练家`, accent: 'var(--accent-amber)' });
  if (s.hasUiThemeChanges) pills.push({ text: '🎨 界面主题', accent: 'var(--accent-jade-bright)' });
  if (s.startersChanged) pills.push({ text: '🌱 自定义御三家', accent: 'var(--accent-jade-bright)' });
  if ((s.speciesEditsCount || 0) > 0) pills.push({ text: `🧬 ${s.speciesEditsCount} 宝可梦`, accent: 'var(--accent-amber)' });
  if ((s.moveEditsCount || 0) > 0) pills.push({ text: `💥 ${s.moveEditsCount} 招式`, accent: 'var(--accent-amber)' });
  if ((s.martsCount || 0) > 0) pills.push({ text: `🏪 ${s.martsCount} 商店`, accent: 'var(--accent-amber)' });
  if ((s.dialoguePortraitsCount || 0) > 0) {
    pills.push({ text: `🎭 ${s.dialoguePortraitsCount} 立绘`, accent: 'var(--accent-jade-bright)' });
  }
  if (s.changedConfigCount + s.changedItemConfigCount > 0) {
    pills.push({ text: `⚙️ ${s.changedConfigCount + s.changedItemConfigCount} 开关` });
  }
  if (s.customFilesCount > 0) pills.push({ text: `📄 ${s.customFilesCount} 自定义源码` });

  if (pills.length === 0) {
    return (
      <span className="badge" style={{ color: 'var(--text-muted)' }}>
        纯净基线（无未同步改动）
      </span>
    );
  }
  return pills.map((p, idx) => (
    <span key={idx} className="badge" style={p.accent ? { color: p.accent } : undefined}>
      {p.text}
    </span>
  ));
}

export const GlobalBackupModal: React.FC<GlobalBackupModalProps> = ({
  romSourceLabel,
  activeMapLabel,
  currentSummary,
  onCreateManualBackup,
  onBuildCurrentExportSnapshot,
  onRestoreLocalBackup,
  onHotLoadCompiledBuild,
  onBackupsChanged,
  onOpenDecompSync,
  onNotify,
  onClose,
}) => {
  const [tab, setTab] = useState<'local' | 'cloud'>('local');
  const [openedAt] = useState<number>(() => Date.now());

  // Local backup state
  const [backups, setBackups] = useState<GlobalBackupSnapshot[]>([]);
  const [localLoading, setLocalLoading] = useState<boolean>(true);
  const [localFilter, setLocalFilter] = useState<'all' | 'manual' | 'auto'>('all');
  const [newBackupName, setNewBackupName] = useState<string>('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>('');

  // Cloud time machine state
  const [ghCfg, setGhCfg] = useState<GitHubSyncConfig>(() => loadSavedGitHubConfig());
  const [cloudLoading, setCloudLoading] = useState<boolean>(false);
  const [cloudCommits, setCloudCommits] = useState<CloudRepoCommitSnapshot[]>([]);
  const [cloudTags, setCloudTags] = useState<CloudBackupTagEntry[]>([]);
  const [cloudTotalTagsCount, setCloudTotalTagsCount] = useState<number>(0);
  const [cloudWarnings, setCloudWarnings] = useState<string[]>([]);
  const [cloudTagLabel, setCloudTagLabel] = useState<string>('');
  const [cloudTagNote, setCloudTagNote] = useState<string>('');
  const [lastRollbackSha, setLastRollbackSha] = useState<string>('');

  // Shared busy / error feedback
  const [busyMsg, setBusyMsg] = useState<string>('');
  const [errMsg, setErrMsg] = useState<string>('');

  const importFileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef<boolean>(false);
  const busyRef = useRef<boolean>(false);
  const loadedCloudRepoKeyRef = useRef<string>('');
  const cloudReqIdRef = useRef<number>(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshLocalBackups = useCallback(async () => {
    setLocalLoading(true);
    try {
      const list = await listBackupSnapshotsFromDb();
      if (!mountedRef.current) return;
      setBackups(list);
      onBackupsChanged(list.length);
    } catch (err: any) {
      if (mountedRef.current) setErrMsg(err?.message || String(err));
    } finally {
      if (mountedRef.current) setLocalLoading(false);
    }
  }, [onBackupsChanged]);

  const refreshCloudSnapshots = useCallback(
    async (cfgOverride?: GitHubSyncConfig) => {
      const cfg = cfgOverride || ghCfg;
      if (!cfg.token.trim()) return;
      const reqId = ++cloudReqIdRef.current;
      const repoKey = `${cfg.owner}/${cfg.repo}@${cfg.branch}`;
      setCloudLoading(true);
      setErrMsg('');
      try {
        const res = await fetchRepoGlobalSnapshots(cfg, 20);
        if (!mountedRef.current || reqId !== cloudReqIdRef.current) return;
        loadedCloudRepoKeyRef.current = repoKey;
        setCloudCommits(res.commits);
        setCloudTags(res.tags);
        setCloudTotalTagsCount(res.totalTagsCount);
        setCloudWarnings(res.warnings);
      } catch (err: any) {
        if (!mountedRef.current || reqId !== cloudReqIdRef.current) return;
        setErrMsg(err?.message || String(err));
      } finally {
        if (mountedRef.current && reqId === cloudReqIdRef.current) {
          setCloudLoading(false);
        }
      }
    },
    [ghCfg]
  );

  // Initial load: local DB snapshots + hydrate GitHub config (avoid synchronous setState inside effect)
  useEffect(() => {
    let active = true;
    void listBackupSnapshotsFromDb()
      .then((list) => {
        if (!active) return;
        setBackups(list);
        onBackupsChanged(list.length);
      })
      .catch((err: any) => {
        if (active) setErrMsg(err?.message || String(err));
      })
      .finally(() => {
        if (active) setLocalLoading(false);
      });
    void hydrateGitHubConfig().then(({ config }) => {
      if (!active) return;
      setGhCfg(config);
    });
    return () => {
      active = false;
    };
  }, [onBackupsChanged]);

  // Auto-load cloud snapshots when switching to cloud tab or after async GitHub config hydration finishes
  useEffect(() => {
    if (tab !== 'cloud') return;
    if (!ghCfg.token.trim()) return;
    const repoKey = `${ghCfg.owner}/${ghCfg.repo}@${ghCfg.branch}`;
    if (loadedCloudRepoKeyRef.current === repoKey) return;

    let active = true;
    const cfg: GitHubSyncConfig = {
      owner: ghCfg.owner,
      repo: ghCfg.repo,
      branch: ghCfg.branch,
      token: ghCfg.token,
    };
    const reqId = ++cloudReqIdRef.current;

    void Promise.resolve().then(async () => {
      if (!active || !mountedRef.current || reqId !== cloudReqIdRef.current) return;
      setCloudLoading(true);
      setErrMsg('');
      try {
        const res = await fetchRepoGlobalSnapshots(cfg, 20);
        if (!active || !mountedRef.current || reqId !== cloudReqIdRef.current) return;
        loadedCloudRepoKeyRef.current = repoKey;
        setCloudCommits(res.commits);
        setCloudTags(res.tags);
        setCloudTotalTagsCount(res.totalTagsCount);
        setCloudWarnings(res.warnings);
      } catch (err: any) {
        if (!active || !mountedRef.current || reqId !== cloudReqIdRef.current) return;
        setErrMsg(err?.message || String(err));
      } finally {
        if (mountedRef.current && reqId === cloudReqIdRef.current) {
          setCloudLoading(false);
        }
      }
    });

    return () => {
      active = false;
    };
  }, [tab, ghCfg.token, ghCfg.owner, ghCfg.repo, ghCfg.branch]);

  const handleSwitchTab = (nextTab: 'local' | 'cloud') => {
    setTab(nextTab);
    setErrMsg('');
  };

  const filteredBackups = useMemo(() => {
    if (localFilter === 'all') return backups;
    if (localFilter === 'auto') return backups.filter((b) => b.kind === 'auto');
    return backups.filter((b) => b.kind !== 'auto');
  }, [backups, localFilter]);

  const manualCount = useMemo(() => backups.filter((b) => b.kind !== 'auto').length, [backups]);
  const autoCount = useMemo(() => backups.filter((b) => b.kind === 'auto').length, [backups]);
  const headSha = cloudCommits[0]?.sha || '';

  const guardedClose = () => {
    if (busyRef.current || busyMsg) {
      onNotify('正在处理备份或恢复操作，请稍等几秒完成再关闭哦~');
      return;
    }
    onClose();
  };

  // ==================== LOCAL SNAPSHOT ACTIONS ====================
  const handleSaveManualBackup = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setErrMsg('');
    const defaultTitle = `全局备份 ${formatCompactTime(Date.now())}${activeMapLabel ? ` · ${activeMapLabel}` : ''}`;
    const finalName = newBackupName.trim() || defaultTitle;
    setBusyMsg('正在打包并保存当前全部改版进度到本地备份库...');
    try {
      await onCreateManualBackup(finalName);
      if (!mountedRef.current) return;
      setNewBackupName('');
      await refreshLocalBackups();
      onNotify(`✅ 已创建全局备份「${finalName}」！之后改错了随时一键读回～`);
    } catch (err: any) {
      if (mountedRef.current) setErrMsg(err?.message || String(err));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyMsg('');
    }
  };

  const downloadSnapshotJsonFile = (snap: GlobalBackupSnapshot) => {
    try {
      const json = JSON.stringify(snap, null, 2);
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${sanitizeFilename(snap.name)}.rhhbackup.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      onNotify(`📤 已导出轻量全量备份文件 ${a.download} (${formatBytes(blob.size)})！`);
    } catch (err: any) {
      setErrMsg(`导出备份文件失败：${err?.message || String(err)}`);
    }
  };

  const handleExportCurrentAsFile = () => {
    if (busyRef.current) return;
    setErrMsg('');
    try {
      const defaultTitle = `全局工程备份_${formatCompactTime(Date.now())}`;
      const snap = onBuildCurrentExportSnapshot(newBackupName.trim() || defaultTitle);
      downloadSnapshotJsonFile(snap);
    } catch (err: any) {
      setErrMsg(`打包当前改动失败：${err?.message || String(err)}`);
    }
  };

  const handleImportBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || busyRef.current) return;
    busyRef.current = true;
    setErrMsg('');
    setBusyMsg(`正在校验并导入备份文件 ${file.name}...`);
    try {
      const text = await file.text();
      const snap = parseAndValidateBackupJson(text);
      await saveBackupSnapshotToDb(snap);
      if (!mountedRef.current) return;
      await refreshLocalBackups();
      if (!mountedRef.current) return;
      setBusyMsg('');
      const applyNow = window.confirm(
        `✅ 已成功导入备份「${snap.name}」（包含 ${snap.summary.mapsCount} 张地图 / ${snap.summary.itemsCount} 个道具 / ${snap.summary.npcSpritesCount + snap.summary.pokemonSpritesCount} 套贴图）。\n\n是否立即把这份备份读取恢复到当前工作台？\n（恢复前系统会自动帮你把现在的进度先存一份保护备份！）`
      );
      if (applyNow) {
        setBusyMsg(`正在将「${snap.name}」无损还原到当前工作台...`);
        try {
          await onRestoreLocalBackup(snap);
          if (mountedRef.current) {
            onClose();
          }
        } catch (restoreErr: any) {
          if (mountedRef.current) {
            setErrMsg(`恢复备份失败：${restoreErr?.message || String(restoreErr)}`);
            await refreshLocalBackups();
          }
        }
      } else {
        onNotify(`📥 已将「${snap.name}」收入本地备份列表，随时可以点「读取恢复」～`);
      }
    } catch (err: any) {
      if (mountedRef.current) setErrMsg(err?.message || String(err));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyMsg('');
    }
  };

  const handleRestoreClick = async (snap: GlobalBackupSnapshot) => {
    if (busyRef.current) return;
    const baseMismatchNote =
      snap.romSourceLabel && snap.romSourceLabel !== romSourceLabel
        ? `\n\nℹ️ 注意：该备份创建时的底座为「${snap.romSourceLabel}」，当前底座为「${romSourceLabel}」。系统会自动按当前底座重新对齐地图/图块/道具地址进行跨版本还原！`
        : '';
    const ok = window.confirm(
      `确定要读取恢复备份「${snap.name}」吗？\n\n• 该备份之后修改过的地图、图块、道具、贴图与开关都会干净撤销，精确回到备份时的状态。\n• 如果当前工作台有改动，恢复前会自动先存一条「🛡️ 自动保护」备份，点错了也能一秒反悔！${baseMismatchNote}`
    );
    if (!ok) return;

    busyRef.current = true;
    setErrMsg('');
    setBusyMsg(`正在从干净底座无损还原「${snap.name}」...`);
    try {
      await onRestoreLocalBackup(snap);
      if (!mountedRef.current) return;
      onClose();
    } catch (err: any) {
      if (mountedRef.current) {
        setErrMsg(`恢复备份失败：${err?.message || String(err)}`);
        await refreshLocalBackups();
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyMsg('');
    }
  };

  const handleDeleteLocalBackup = async (snap: GlobalBackupSnapshot) => {
    if (busyRef.current) return;
    if (!window.confirm(`确定要永久删除本地备份「${snap.name}」吗？`)) return;
    busyRef.current = true;
    setErrMsg('');
    setBusyMsg(`正在删除本地备份「${snap.name}」...`);
    try {
      await deleteBackupSnapshotFromDb(snap.id);
      if (!mountedRef.current) return;
      if (renamingId === snap.id) setRenamingId(null);
      await refreshLocalBackups();
      onNotify(`已删除备份「${snap.name}」`);
    } catch (err: any) {
      if (mountedRef.current) setErrMsg(err?.message || String(err));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyMsg('');
    }
  };

  const handleCommitRename = async (id: string) => {
    if (busyRef.current) return;
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenamingId(null);
      return;
    }
    busyRef.current = true;
    setErrMsg('');
    setBusyMsg('正在重命名本地备份...');
    try {
      await renameBackupSnapshotInDb(id, trimmed);
      if (!mountedRef.current) return;
      setRenamingId(null);
      await refreshLocalBackups();
      onNotify(`已重命名备份为「${trimmed}」`);
    } catch (err: any) {
      if (mountedRef.current) setErrMsg(err?.message || String(err));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyMsg('');
    }
  };

  // ==================== CLOUD TIME MACHINE ACTIONS ====================
  const handleCreateCloudTag = async () => {
    if (busyRef.current) return;
    if (!ghCfg.token.trim()) {
      setErrMsg('请先在「源码合体」连接 GitHub 私有仓库令牌，再来创建云端全局存档点～');
      return;
    }
    busyRef.current = true;
    const label = cloudTagLabel.trim() || `稳定版存档 ${formatCompactTime(Date.now())}`;
    setErrMsg('');
    setBusyMsg(`正在给私有仓库 ${ghCfg.owner}/${ghCfg.repo} 打云端全局存档标签...`);
    try {
      const created = await createCloudBackupTag(ghCfg, label, cloudTagNote.trim() || undefined);
      if (!mountedRef.current) return;
      setCloudTagLabel('');
      setCloudTagNote('');
      await refreshCloudSnapshots(ghCfg);
      onNotify(`🏷️ 已创建云端全局存档点「${created.shortLabel}」(${created.commitSha.slice(0, 7)})！不消耗云编译，永久可回滚～`);
    } catch (err: any) {
      if (mountedRef.current) setErrMsg(err?.message || String(err));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyMsg('');
    }
  };

  const handleDeleteCloudTag = async (tag: CloudBackupTagEntry) => {
    if (busyRef.current) return;
    if (!window.confirm(`确定删除云端存档标签「${tag.shortLabel}」(${tag.tagName}) 吗？\n（只删标签，不会删除历史代码提交）`)) {
      return;
    }
    busyRef.current = true;
    setErrMsg('');
    setBusyMsg(`正在删除云端标签 ${tag.tagName}...`);
    try {
      await deleteCloudBackupTag(ghCfg, tag.tagName);
      if (!mountedRef.current) return;
      await refreshCloudSnapshots(ghCfg);
      onNotify(`已移除云端存档标签「${tag.shortLabel}」`);
    } catch (err: any) {
      if (mountedRef.current) setErrMsg(err?.message || String(err));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyMsg('');
    }
  };

  const handleRollbackCloudCommit = async (targetSha: string, reasonLabel: string) => {
    if (busyRef.current) return;
    const ok = window.confirm(
      `确定要把私有仓库 ${ghCfg.owner}/${ghCfg.repo} (${ghCfg.branch}) 的全部源码一键回滚到：\n\n「${reasonLabel}」(${targetSha.slice(0, 7)}) 吗？\n\n✅ 采用非破坏性还原提交（绝不强制覆盖历史）：\n1. 仓库所有 C/H/地图/脚本/道具/贴图会 100% 恢复到那一版。\n2. 会自动触发一次云端 ARM GCC 编译生成干净新 ROM。\n3. 之前的提交仍然完整保留，随时可以再反悔切回去！`
    );
    if (!ok) return;

    busyRef.current = true;
    setErrMsg('');
    setBusyMsg(`正在将云端仓库全量安全回滚到 ${targetSha.slice(0, 7)}...`);
    try {
      const res = await rollbackRepoToCommit(ghCfg, targetSha, reasonLabel);
      clearRepoTreeCache();
      if (!mountedRef.current) return;
      setLastRollbackSha(res.commitSha);
      setBusyMsg('全仓回滚成功，正在等待 GitHub Actions 启动重编译...');
      await new Promise((r) => setTimeout(r, 2200));
      if (!mountedRef.current) return;
      await refreshCloudSnapshots(ghCfg);
      if (!mountedRef.current) return;
      onNotify(
        `⏪ 已全仓安全回滚到 ${targetSha.slice(0, 7)}（新提交 ${res.commitSha.slice(0, 7)}），云端编译已自动启动！`
      );
    } catch (err: any) {
      if (mountedRef.current) setErrMsg(err?.message || String(err));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyMsg('');
    }
  };

  const handleLoadCloudCompiledBuild = async (run: WorkflowRunStatus, labelPrefix: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setErrMsg('');
    setBusyMsg(`正在下载并解压 ${run.headSha.slice(0, 7)} 的绿灯成品 ROM...`);
    try {
      const parsed = await downloadCompiledRunArtifact(ghCfg, run.id, (msg) => {
        if (mountedRef.current) setBusyMsg(msg);
      });
      if (!mountedRef.current) return;
      setBusyMsg('正在自动保护当前进度并将绿灯成品热载入工作台...');
      await onHotLoadCompiledBuild({
        romBytes: parsed.romBytes,
        manifest: parsed.manifest,
        decompScripts: parsed.decompScripts,
        label: `时光机成品 (${labelPrefix} · ${run.headSha.slice(0, 7)})`,
      });
      if (mountedRef.current) {
        onClose();
      }
    } catch (err: any) {
      if (mountedRef.current) setErrMsg(`载入该版本成品失败：${err?.message || String(err)}`);
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyMsg('');
    }
  };

  const renderRunBadge = (run?: WorkflowRunStatus) => {
    if (!run) return null;
    if (run.status === 'completed' && run.conclusion === 'success') {
      return (
        <span className="badge" style={{ color: 'var(--accent-jade-bright)', borderColor: 'hsla(156, 68%, 48%, 0.45)' }}>
          <CheckCircle2 size={11} style={{ marginRight: 3, verticalAlign: 'middle' }} />
          绿灯可玩
        </span>
      );
    }
    if (run.status === 'completed') {
      return (
        <span className="badge" style={{ color: '#f87171', borderColor: 'hsla(4, 78%, 58%, 0.45)' }}>
          <XCircle size={11} style={{ marginRight: 3, verticalAlign: 'middle' }} />
          编译失败
        </span>
      );
    }
    return (
      <span className="badge" style={{ color: 'var(--accent-amber)' }}>
        <Loader2 size={11} className="spin" style={{ marginRight: 3, verticalAlign: 'middle' }} />
        编译中
      </span>
    );
  };

  const hasToken = Boolean(ghCfg.token.trim());

  return (
    <div className="modal-overlay" onClick={guardedClose}>
      <div
        className="modal-window"
        style={{ width: 'min(980px, 100%)', maxHeight: '94vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="panel-head" style={{ minHeight: 46, padding: '6px 14px', flexShrink: 0, flexWrap: 'nowrap' }}>
          <span
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              color: 'var(--text-primary)',
              fontSize: 14,
              minWidth: 0,
              flex: 1,
            }}
          >
            <Shield size={17} color="var(--accent-jade-bright)" style={{ flexShrink: 0 }} />
            <span style={{ minWidth: 0, lineHeight: 1.35, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
              全局备份与时光机 · 本地秒存秒读 + 云端全仓一键回滚
            </span>
          </span>
          <button
            className="btn btn-sm btn-icon"
            style={{ flexShrink: 0 }}
            onClick={guardedClose}
            aria-label="关闭"
          >
            <X size={15} />
          </button>
        </div>

        {/* Live Current Workspace Change Summary Strip */}
        <div
          style={{
            padding: '8px 14px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-surface)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', fontWeight: 600 }}>
              当前工作台待保护改动：
            </span>
            {renderSummaryPills(currentSummary)}
          </div>
          <span
            style={{
              fontSize: 11,
              color: 'var(--text-muted)',
              minWidth: 0,
              maxWidth: '100%',
              overflowWrap: 'anywhere',
              wordBreak: 'break-word',
            }}
          >
            当前底座：{romSourceLabel || '内置 RHH 原版'}
          </span>
        </div>

        {/* Tab Switcher */}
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
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'local' ? 'active' : ''}`}
              onClick={() => handleSwitchTab('local')}
            >
              <Archive size={13} /> 1. 本地全局备份 ({backups.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'cloud' ? 'active' : ''}`}
              onClick={() => handleSwitchTab('cloud')}
            >
              <Cloud size={13} /> 2. 云端仓库时光机 ({cloudTags.length > 0 ? `${cloudTags.length} 存档点` : 'Git 全仓回滚'})
            </button>
          </div>
          <span style={{ fontSize: 11, color: 'var(--text-muted)', minWidth: 0, overflowWrap: 'anywhere' }}>
            🛡️ 恢复备份 / 推云端 / 换底座前均会自动留「保护快照」防手滑
          </span>
        </div>

        {/* Fixed Busy / Error Feedback Area (always visible above scrollable body on mobile) */}
        {(busyMsg || errMsg) && (
          <div
            style={{
              padding: '8px 14px 0',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              flexShrink: 0,
            }}
          >
            {busyMsg && (
              <div
                className="card-box"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  borderColor: 'var(--accent-jade-bright)',
                  background: 'var(--accent-jade-soft, hsla(156, 68%, 48%, 0.14))',
                  color: 'var(--accent-jade-bright)',
                  fontSize: 12.5,
                }}
              >
                <Loader2 size={15} className="spin" style={{ flexShrink: 0 }} />
                <span style={{ minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                  {busyMsg}
                </span>
              </div>
            )}

            {errMsg && (
              <div
                className="card-box"
                style={{
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 8,
                  borderColor: 'hsla(4, 78%, 58%, 0.5)',
                  background: 'rgba(220, 38, 38, 0.12)',
                  color: '#fca5a5',
                  fontSize: 12,
                }}
              >
                <span style={{ minWidth: 0, flex: 1, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                  ❌ {errMsg}
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-icon"
                  style={{
                    width: 22,
                    height: 22,
                    flexShrink: 0,
                    background: 'transparent',
                    borderColor: 'hsla(4, 78%, 58%, 0.4)',
                    color: '#fca5a5',
                  }}
                  onClick={() => setErrMsg('')}
                  aria-label="关闭错误提示"
                  title="关闭错误提示"
                >
                  <X size={12} />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Main Scrollable Body */}
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {tab === 'local' ? (
            <>
              {/* Create Manual Snapshot + File Export/Import Bar */}
              <div className="card-box" style={{ gap: 10, background: 'var(--bg-surface)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                  <span style={{ fontWeight: 700, fontSize: 13, minWidth: 0, overflowWrap: 'anywhere' }}>
                    💾 一键保存当前全部改版改动（地图 + 图块 + NPC/脚本 + 道具 + 贴图 + 开关）
                  </span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={Boolean(busyMsg)}
                      onClick={handleExportCurrentAsFile}
                      title="把当前所有改版改动打包成一个轻量化 .rhhbackup.json 文件下载保存（换手机/电脑也能导入恢复）"
                    >
                      <Download size={12} /> 导出备份文件 (.json)
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={Boolean(busyMsg)}
                      onClick={() => importFileInputRef.current?.click()}
                      title="导入之前导出的 .rhhbackup.json 全局备份文件"
                    >
                      <Upload size={12} /> 导入备份文件
                    </button>
                    <input
                      ref={importFileInputRef}
                      type="file"
                      accept=".json,.rhhbackup.json,application/json"
                      style={{ display: 'none' }}
                      onChange={(e) => void handleImportBackupFile(e)}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    className="input"
                    style={{ flex: '1 1 220px', minWidth: 0 }}
                    placeholder={`输入备份备注（留空自动命名：全局备份 ${formatCompactTime(openedAt)}）`}
                    value={newBackupName}
                    disabled={Boolean(busyMsg)}
                    onChange={(e) => setNewBackupName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === 'Enter') void handleSaveManualBackup();
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={Boolean(busyMsg)}
                    onClick={() => void handleSaveManualBackup()}
                  >
                    <Save size={14} /> 保存当前全部改动
                  </button>
                </div>

                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  💡 <strong>无残留精准回滚：</strong>读取任意历史备份时，系统会自动从干净底座重新放回该备份的全部内容，备份之后改错的所有地图/道具/贴图都会干干净净撤销，而且轻量化快照不占手机存储！
                </div>
              </div>

              {/* Filter Pills */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${localFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setLocalFilter('all')}
                  >
                    全部 ({backups.length})
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${localFilter === 'manual' ? 'active' : ''}`}
                    onClick={() => setLocalFilter('manual')}
                  >
                    ⭐ 手动与导入 ({manualCount})
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${localFilter === 'auto' ? 'active' : ''}`}
                    onClick={() => setLocalFilter('auto')}
                  >
                    🛡️ 自动保护 ({autoCount})
                  </button>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={localLoading || Boolean(busyMsg)}
                  onClick={() => void refreshLocalBackups()}
                >
                  <RefreshCw size={12} className={localLoading ? 'spin' : ''} /> 刷新列表
                </button>
              </div>

              {/* Local Backups List */}
              {localLoading ? (
                <div style={{ padding: 28, textAlign: 'center', fontSize: 12.5, color: 'var(--text-muted)' }}>
                  <Loader2 size={15} className="spin" style={{ verticalAlign: 'middle', marginRight: 6 }} />
                  正在读取本地备份库...
                </div>
              ) : filteredBackups.length === 0 ? (
                <div
                  className="card-box"
                  style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}
                >
                  {backups.length === 0
                    ? '还没有保存过本地全局备份哦～ 点上方绿色「保存当前全部改动」按钮，随时给改版留个存档点！'
                    : '当前筛选分类下暂无备份记录。'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {filteredBackups.map((snap) => {
                    const kindLabel =
                      snap.kind === 'auto'
                        ? '🛡️ 自动保护'
                        : snap.kind === 'imported'
                          ? '📥 导入文件'
                          : '⭐ 手动备份';
                    const kindColor =
                      snap.kind === 'auto'
                        ? 'var(--accent-sky)'
                        : snap.kind === 'imported'
                          ? 'var(--accent-amber)'
                          : 'var(--accent-jade-bright)';
                    const isRenaming = renamingId === snap.id;

                    return (
                      <div
                        key={snap.id}
                        className="card-box"
                        style={{
                          gap: 8,
                          background: 'var(--bg-surface)',
                          borderColor:
                            snap.kind === 'manual' ? 'hsla(156, 68%, 48%, 0.25)' : 'var(--border-default)',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-start',
                            flexWrap: 'wrap',
                            gap: 8,
                          }}
                        >
                          <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span className="badge" style={{ color: kindColor }}>
                                {kindLabel}
                              </span>
                              {isRenaming ? (
                                <div style={{ display: 'flex', gap: 4, alignItems: 'center', flex: '1 1 100%', minWidth: 0 }}>
                                  <input
                                    className="input"
                                    style={{ height: 26, fontSize: 12, flex: 1, minWidth: 0 }}
                                    value={renameDraft}
                                    disabled={Boolean(busyMsg)}
                                    autoFocus
                                    onChange={(e) => setRenameDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.nativeEvent.isComposing) return;
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        void handleCommitRename(snap.id);
                                      } else if (e.key === 'Escape') {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setRenamingId(null);
                                      }
                                    }}
                                  />
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-primary"
                                    style={{ height: 26, flexShrink: 0 }}
                                    disabled={Boolean(busyMsg)}
                                    onClick={() => void handleCommitRename(snap.id)}
                                  >
                                    确定
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-sm"
                                    style={{ height: 26, flexShrink: 0 }}
                                    disabled={Boolean(busyMsg)}
                                    onClick={() => setRenamingId(null)}
                                  >
                                    取消
                                  </button>
                                </div>
                              ) : (
                                <strong style={{ fontSize: 13.5, minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                                  {snap.name}
                                </strong>
                              )}
                            </div>

                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 10,
                                flexWrap: 'wrap',
                                fontSize: 11,
                                color: 'var(--text-muted)',
                                marginTop: 4,
                              }}
                            >
                              <span>
                                <Clock size={11} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                                {formatDateTime(snap.createdAt)}
                              </span>
                              <span>大小 {formatBytes(snap.approxBytes)}</span>
                              {snap.activeMapLabel && (
                                <span style={{ minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                                  所在地图：{snap.activeMapLabel}
                                </span>
                              )}
                              <span style={{ minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                                底座：{snap.romSourceLabel}
                              </span>
                            </div>

                            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
                              {renderSummaryPills(snap.summary)}
                            </div>
                          </div>

                          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={Boolean(busyMsg)}
                              onClick={() => void handleRestoreClick(snap)}
                            >
                              <RotateCcw size={12} /> 读取此备份
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={Boolean(busyMsg)}
                              onClick={() => downloadSnapshotJsonFile(snap)}
                              title="导出此备份为 .rhhbackup.json 文件"
                            >
                              <Download size={12} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={Boolean(busyMsg)}
                              onClick={() => {
                                setRenamingId(snap.id);
                                setRenameDraft(snap.name);
                              }}
                              title="重命名备注"
                            >
                              <Edit3 size={12} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              disabled={Boolean(busyMsg)}
                              onClick={() => void handleDeleteLocalBackup(snap)}
                              title="删除此备份"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            /* ==================== TAB 2: CLOUD REPO TIME MACHINE ==================== */
            <>
              {!hasToken ? (
                <div
                  className="card-box"
                  style={{
                    borderColor: 'hsla(38, 92%, 56%, 0.45)',
                    background: 'var(--accent-amber-soft)',
                    color: 'var(--accent-amber)',
                    fontSize: 12.5,
                    gap: 8,
                  }}
                >
                  <div>
                    ⚠️ 尚未连接 GitHub 私有仓库令牌。去「源码合体」确认令牌后，这里即可给云端仓库一键打永久存档点，或在 C 源码/地图改错导致编译红灯时一键全仓回滚到任意历史绿灯版！
                  </div>
                  <div>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={Boolean(busyMsg)}
                      onClick={() => {
                        if (busyRef.current || busyMsg) return;
                        onClose();
                        onOpenDecompSync();
                      }}
                    >
                      <GitBranch size={12} /> 去「源码合体」检查连接
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {lastRollbackSha && (
                    <div
                      className="card-box"
                      style={{
                        flexDirection: 'row',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 8,
                        borderColor: 'hsla(156, 68%, 48%, 0.45)',
                        background: 'var(--accent-jade-soft, hsla(156, 68%, 48%, 0.14))',
                        color: 'var(--accent-jade-bright)',
                        fontSize: 12,
                      }}
                    >
                      <div style={{ minWidth: 0, flex: '1 1 260px', display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <span style={{ overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                          <CheckCircle2 size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                          全仓已安全回滚（还原提交 <code className="mono">{lastRollbackSha.slice(0, 7)}</code>），云端编译已自动启动！
                        </span>
                        <span style={{ fontSize: 11.5, color: 'var(--accent-amber)', lineHeight: 1.45, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                          ⚠️ 仅回滚了云端仓库，当前网页未推送改动仍保留；请等编译绿灯后点『载入成品』，或先在 Tab 1 恢复本地备份再继续推新改动
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={Boolean(busyMsg)}
                        onClick={() => {
                          if (busyRef.current || busyMsg) return;
                          onClose();
                          onOpenDecompSync();
                        }}
                      >
                        <GitBranch size={12} /> 去「源码合体」看编译进度
                      </button>
                    </div>
                  )}

                  {cloudWarnings.length > 0 && (
                    <div
                      className="card-box"
                      style={{
                        borderColor: 'hsla(38, 92%, 56%, 0.45)',
                        background: 'var(--accent-amber-soft)',
                        color: 'var(--accent-amber)',
                        fontSize: 12,
                        gap: 4,
                      }}
                    >
                      {cloudWarnings.map((warn, idx) => (
                        <div key={idx} style={{ minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                          ⚠️ {warn}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Create Cloud Backup Milestone Tag */}
                  <div className="card-box" style={{ gap: 8, background: 'var(--bg-surface)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                      <span
                        style={{
                          fontWeight: 700,
                          fontSize: 13,
                          minWidth: 0,
                          overflowWrap: 'anywhere',
                          wordBreak: 'break-word',
                        }}
                      >
                        🏷️ 给云端私有仓库打「全局存档里程碑」（
                        <span className="mono" style={{ overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                          {ghCfg.owner}/{ghCfg.repo}
                        </span>
                        ）
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={cloudLoading || Boolean(busyMsg)}
                        onClick={() => void refreshCloudSnapshots(ghCfg)}
                      >
                        <RefreshCw size={12} className={cloudLoading ? 'spin' : ''} /> 刷新云端历史
                      </button>
                    </div>

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <input
                        className="input"
                        style={{ flex: '1 1 200px', minWidth: 0 }}
                        placeholder="存档点名称（例如：16原创道具绿灯稳定版 / 改菜单前备份）"
                        value={cloudTagLabel}
                        disabled={Boolean(busyMsg)}
                        onChange={(e) => setCloudTagLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing) return;
                          if (e.key === 'Enter') void handleCreateCloudTag();
                        }}
                      />
                      <input
                        className="input"
                        style={{ flex: '1 1 180px', minWidth: 0 }}
                        placeholder="可选补充备注"
                        value={cloudTagNote}
                        disabled={Boolean(busyMsg)}
                        onChange={(e) => setCloudTagNote(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing) return;
                          if (e.key === 'Enter') void handleCreateCloudTag();
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={Boolean(busyMsg)}
                        onClick={() => void handleCreateCloudTag()}
                      >
                        <Tag size={13} /> 创建云端存档点
                      </button>
                    </div>

                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                      💡 打云端标签<strong>秒级完成、不耗云编译</strong>；就算之后在「自由源码工坊」或「源码合体」把整个仓库改炸编译红灯，只要点下方任意历史绿灯版的<strong>「⏪ 全仓回滚」</strong>，仓库立刻完整恢复并自动重编绿灯 ROM（绝不删历史，回滚错了也能再切回来）！
                    </div>
                  </div>

                  {/* Cloud Backup Tags Section */}
                  {cloudTags.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: 'var(--accent-amber)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          flexWrap: 'wrap',
                        }}
                      >
                        <span>🏷️ 已标记的云端全局存档里程碑 ({cloudTags.length})</span>
                        {cloudTotalTagsCount > cloudTags.length && (
                          <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--text-muted)' }}>
                            仅展示最近 {cloudTags.length} / 共 {cloudTotalTagsCount} 个
                          </span>
                        )}
                      </div>
                      {cloudTags.map((tag) => {
                        const run = tag.buildRun;
                        const canLoadRom = run?.status === 'completed' && run?.conclusion === 'success';
                        const isCurrentHead = Boolean(headSha && tag.commitSha === headSha);
                        const extraNote = extractTagExtraNote(tag.message);
                        return (
                          <div
                            key={tag.tagName}
                            className="card-box"
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              flexWrap: 'wrap',
                              gap: 8,
                              padding: 9,
                              background: 'var(--bg-surface)',
                              borderColor: 'hsla(38, 92%, 56%, 0.35)',
                            }}
                          >
                            <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <span
                                  className="badge"
                                  style={{
                                    color: 'var(--accent-amber)',
                                    maxWidth: '100%',
                                    whiteSpace: 'normal',
                                    overflowWrap: 'anywhere',
                                    wordBreak: 'break-word',
                                    textAlign: 'left',
                                  }}
                                >
                                  🏷️ {tag.shortLabel}
                                </span>
                                <span className="mono" style={{ fontSize: 11.5, color: 'var(--accent-jade-bright)' }}>
                                  {tag.commitSha.slice(0, 7)}
                                </span>
                                {run ? (
                                  renderRunBadge(run)
                                ) : (
                                  <span
                                    className="badge"
                                    style={{
                                      color: 'var(--text-muted)',
                                      maxWidth: '100%',
                                      whiteSpace: 'normal',
                                      textAlign: 'left',
                                    }}
                                  >
                                    历史版本（支持全仓回滚）
                                  </span>
                                )}
                              </div>
                              <div
                                style={{
                                  fontSize: 11,
                                  color: 'var(--text-muted)',
                                  marginTop: 3,
                                  minWidth: 0,
                                  overflowWrap: 'anywhere',
                                  wordBreak: 'break-word',
                                }}
                              >
                                {tag.tagName}
                                {tag.createdAt ? ` · ${formatDateTime(tag.createdAt)}` : ''}
                              </div>
                              {extraNote && (
                                <div
                                  style={{
                                    fontSize: 11.5,
                                    color: 'var(--text-secondary)',
                                    marginTop: 4,
                                    lineHeight: 1.45,
                                    whiteSpace: 'pre-wrap',
                                    minWidth: 0,
                                    overflowWrap: 'anywhere',
                                    wordBreak: 'break-word',
                                  }}
                                >
                                  {extraNote}
                                </div>
                              )}
                            </div>
                            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                              {canLoadRom && run && (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  disabled={Boolean(busyMsg)}
                                  onClick={() => void handleLoadCloudCompiledBuild(run, tag.shortLabel)}
                                >
                                  <PackageCheck size={12} /> 载入此版绿灯成品
                                </button>
                              )}
                              {isCurrentHead ? (
                                <span
                                  className="badge"
                                  style={{
                                    color: 'var(--accent-jade-bright)',
                                    borderColor: 'hsla(156, 68%, 48%, 0.45)',
                                    height: 27,
                                    padding: '0 8px',
                                    fontSize: 11.5,
                                  }}
                                >
                                  <CheckCircle2 size={12} style={{ marginRight: 4, flexShrink: 0 }} />
                                  当前已是此版
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-primary"
                                  disabled={Boolean(busyMsg)}
                                  onClick={() => void handleRollbackCloudCommit(tag.commitSha, tag.shortLabel)}
                                >
                                  <RotateCcw size={12} /> 全仓回滚到此里程碑
                                </button>
                              )}
                              {tag.commitUrl && (
                                <a
                                  href={tag.commitUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="btn btn-sm"
                                  title="在 GitHub 查看该里程碑对应的提交详情"
                                >
                                  <ExternalLink size={12} />
                                </a>
                              )}
                              <button
                                type="button"
                                className="btn btn-sm btn-danger"
                                disabled={Boolean(busyMsg)}
                                onClick={() => void handleDeleteCloudTag(tag)}
                                title="删除该云端标签"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Recent Commits Timeline */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <History size={13} /> 云端私有仓库最近提交历史 ({cloudCommits.length})
                    </div>
                    {cloudLoading && cloudCommits.length === 0 ? (
                      <div style={{ padding: 24, textAlign: 'center', fontSize: 12.5, color: 'var(--text-muted)' }}>
                        <Loader2 size={15} className="spin" style={{ verticalAlign: 'middle', marginRight: 6 }} />
                        正在拉取私有仓库提交历史与编译状态...
                      </div>
                    ) : cloudCommits.length === 0 ? (
                      <div style={{ padding: 20, textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
                        暂未读取到云端提交，点上方「刷新云端历史」试试～
                      </div>
                    ) : (
                      cloudCommits.map((c, idx) => {
                        const isHead = idx === 0;
                        const canLoadRom =
                          c.buildRun?.status === 'completed' && c.buildRun?.conclusion === 'success';
                        return (
                          <div
                            key={c.sha}
                            className="card-box"
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              flexWrap: 'wrap',
                              gap: 8,
                              padding: 9,
                              background: 'var(--bg-surface)',
                              borderColor: isHead ? 'hsla(156, 68%, 48%, 0.4)' : 'var(--border-default)',
                            }}
                          >
                            <div style={{ minWidth: 0, flex: '1 1 250px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <span className="mono" style={{ fontWeight: 700, fontSize: 12, color: 'var(--accent-jade-bright)' }}>
                                  {c.shortSha}
                                </span>
                                {isHead && (
                                  <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                                    当前最新
                                  </span>
                                )}
                                {renderRunBadge(c.buildRun)}
                                {c.backupTags.map((t) => (
                                  <span
                                    key={t.tagName}
                                    className="badge"
                                    style={{
                                      color: 'var(--accent-amber)',
                                      maxWidth: '100%',
                                      whiteSpace: 'normal',
                                      overflowWrap: 'anywhere',
                                      wordBreak: 'break-word',
                                      textAlign: 'left',
                                    }}
                                  >
                                    🏷️ {t.shortLabel}
                                  </span>
                                ))}
                              </div>
                              <div
                                style={{
                                  fontSize: 12.5,
                                  fontWeight: 600,
                                  marginTop: 3,
                                  minWidth: 0,
                                  overflowWrap: 'anywhere',
                                  wordBreak: 'break-word',
                                }}
                              >
                                {c.message}
                              </div>
                              <div
                                style={{
                                  fontSize: 11,
                                  color: 'var(--text-muted)',
                                  marginTop: 2,
                                  minWidth: 0,
                                  overflowWrap: 'anywhere',
                                  wordBreak: 'break-word',
                                }}
                              >
                                {c.author} · {c.date ? formatDateTime(c.date) : ''}
                              </div>
                            </div>

                            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                              {canLoadRom && c.buildRun && (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  disabled={Boolean(busyMsg)}
                                  onClick={() => void handleLoadCloudCompiledBuild(c.buildRun!, c.shortSha)}
                                >
                                  <PackageCheck size={12} /> 载入成品
                                </button>
                              )}
                              {!isHead && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-primary"
                                  disabled={Boolean(busyMsg)}
                                  onClick={() => void handleRollbackCloudCommit(c.sha, c.message.slice(0, 40))}
                                >
                                  <RotateCcw size={12} /> 全仓回滚到此版
                                </button>
                              )}
                              {c.htmlUrl && (
                                <a
                                  href={c.htmlUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="btn btn-sm"
                                  title="在 GitHub 查看此次提交详情"
                                >
                                  <ExternalLink size={12} />
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
