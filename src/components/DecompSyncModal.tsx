import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  CloudUpload,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  GitBranch,
  KeyRound,
  Loader2,
  Package,
  RefreshCw,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react';
import {
  buildPrivateBookmarkUrl,
  downloadCompiledRunArtifact,
  fetchLatestBuildRuns,
  hydrateGitHubConfig,
  loadSavedGitHubConfig,
  parseCompiledBuildZip,
  pushStudioPatchToGitHub,
  saveGitHubConfig,
  verifyGitHubRepoAccess,
  type GitHubSyncConfig,
  type WorkflowRunStatus,
} from '../rom/githubSync';
import { exportStudioPatchZip } from '../rom/studioPatchBuilder';
import type {
  CustomSourceFile,
  DecompScriptsBundle,
  RhhManifest,
  StudioConfigFlags,
  StudioDecompPatch,
} from '../rom/types';

interface DecompSyncModalProps {
  configFlags: StudioConfigFlags;
  onChangeConfigFlags: (next: StudioConfigFlags) => void;
  customFiles: CustomSourceFile[];
  onChangeCustomFiles: (next: CustomSourceFile[]) => void;
  summary: {
    modifiedMaps: string[];
    modifiedTilesets: string[];
    modifiedScripts: string[];
    modifiedWilds: string[];
    modifiedNpcSprites?: number;
    modifiedPokemonSprites?: number;
    modifiedItems?: number;
    changedItemConfigCount?: number;
    modifiedTrainers?: number;
    uiThemeChanged?: boolean;
    swshIconMenuEnabled?: boolean;
    startersChanged?: boolean;
    modifiedSpecies?: number;
    modifiedMoves?: number;
    modifiedMarts?: number;
    modifiedPortraits?: number;
    sosConfigChanged?: boolean;
    changedConfigCount: number;
  };
  onOpenSourceIde?: () => void;
  onBeforePushToCloud?: () => Promise<void>;
  buildPatch: () => StudioDecompPatch;
  onHotLoadCompiledBuild: (payload: {
    romBytes: Uint8Array;
    manifest: RhhManifest;
    decompScripts: DecompScriptsBundle | null;
    label: string;
  }) => Promise<void>;
  onTokenConfiguredChange?: (configured: boolean) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

const CONFIG_ITEMS: {
  key: keyof StudioConfigFlags;
  title: string;
  desc: string;
  tag: string;
}[] = [
  {
    key: 'OW_FOLLOWERS_ENABLED',
    title: '🐾 心金魂银式精灵跟随 (OW_FOLLOWERS_ENABLED)',
    desc: '队首宝可梦自动从精灵球蹦出跟在主角身后跑，支持 1~9 世代、闪光色与转身互动！',
    tag: '超热门',
  },
  {
    key: 'OW_FOLLOWERS_BOBBING',
    title: '🎵 跟随精灵走路上下跳动动画 (OW_FOLLOWERS_BOBBING)',
    desc: '跟随精灵待机与行走时带可爱的弹跳节奏。',
    tag: '跟随',
  },
  {
    key: 'OW_FOLLOWERS_POKEBALLS',
    title: '🔴 按收服精灵球特效放出 (OW_FOLLOWERS_POKEBALLS)',
    desc: '用大师球/高级球收服的宝可梦出来时显示对应精灵球特效。',
    tag: '跟随',
  },
  {
    key: 'OW_FOLLOWERS_WEATHER_FORMS',
    title: '🌦️ 跟随精灵随天气实时变身 (OW_FOLLOWERS_WEATHER_FORMS)',
    desc: '漂浮泡泡、樱花儿跟随在大地图雨天/晴天自动切换形态。',
    tag: '跟随',
  },
  {
    key: 'FNPC_ENABLE_NPC_FOLLOWERS',
    title: '🤝 珍钻风格 NPC 同伴跟随与双打 (FNPC_ENABLE_NPC_FOLLOWERS)',
    desc: '允许用脚本让剧情 NPC 跟在身后一起冒险并触发同伴双打。',
    tag: '大改版',
  },
  {
    key: 'OW_RUNNING_INDOORS',
    title: '🏃 室内允许按 B 键跑步 (OW_RUNNING_INDOORS)',
    desc: '在宝可梦中心、民居、研究所内也能按 B 键畅快奔跑。',
    tag: '体验',
  },
  {
    key: 'OW_TIME_OF_DAY_ENCOUNTERS',
    title: '🌓 昼夜分时野生遇敌 (OW_TIME_OF_DAY_ENCOUNTERS)',
    desc: '启用早/昼/晚/夜不同时段遇敌表（默认关闭为全天通用遇敌表）。',
    tag: '遇敌',
  },
];

export const DecompSyncModal: React.FC<DecompSyncModalProps> = ({
  configFlags,
  onChangeConfigFlags,
  customFiles,
  onChangeCustomFiles,
  summary,
  onOpenSourceIde,
  onBeforePushToCloud,
  buildPatch,
  onHotLoadCompiledBuild,
  onTokenConfiguredChange,
  onNotify,
  onClose,
}) => {
  const [tab, setTab] = useState<'cloud' | 'config' | 'custom'>('cloud');
  const [ghCfg, setGhCfg] = useState<GitHubSyncConfig>(() => loadSavedGitHubConfig());
  const [commitMsg, setCommitMsg] = useState<string>('更新地图、NPC脚本、全局道具、人物四向图与宝可梦贴图');
  const [busyMsg, setBusyMsg] = useState<string>('');
  const [errMsg, setErrMsg] = useState<string>('');
  const [runs, setRuns] = useState<WorkflowRunStatus[]>([]);
  const [showTokenGuide, setShowTokenGuide] = useState<boolean>(() => !loadSavedGitHubConfig().token.trim());
  const [showTokenInput, setShowTokenInput] = useState<boolean>(false);
  const [showTokenForm, setShowTokenForm] = useState<boolean>(() => !loadSavedGitHubConfig().token.trim());
  const [connectedRepo, setConnectedRepo] = useState<{ fullName: string; isPrivate: boolean } | null>(null);

  // Custom C / Pory file editor state
  const [newFilePath, setNewFilePath] = useState<string>('src/custom_systems/chain_system_notes.h');
  const [activeCustomIdx, setActiveCustomIdx] = useState<number>(0);

  const mountedRef = useRef<boolean>(false);
  const busyRef = useRef<boolean>(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const guardedClose = () => {
    if (busyRef.current || busyMsg) {
      onNotify('正在同步或载入云端数据，请稍等几秒完成再关闭哦～');
      return;
    }
    onClose();
  };

  const runVerifyAndLoadRuns = async (cfgToCheck: GitHubSyncConfig, silent = false) => {
    if (!cfgToCheck.token.trim()) {
      setConnectedRepo(null);
      return;
    }
    if (!silent) {
      if (busyRef.current) return;
      busyRef.current = true;
    }
    try {
      setErrMsg('');
      if (!silent) setBusyMsg('正在验证私有反编译仓库连接...');
      const info = await verifyGitHubRepoAccess(cfgToCheck);
      if (!mountedRef.current) return;
      setConnectedRepo(info);
      setShowTokenForm(false);
      setShowTokenGuide(false);
      onTokenConfiguredChange?.(true);
      if (!silent) {
        onNotify(`已永久记住并连接：${info.fullName} (${info.isPrivate ? '私有仓库' : '公开仓库'})！下次打开直接可用~`);
      }
      const list = await fetchLatestBuildRuns(cfgToCheck);
      if (!mountedRef.current) return;
      setRuns(list);
    } catch (err: any) {
      if (!mountedRef.current) return;
      setConnectedRepo(null);
      if (!silent) {
        setErrMsg(err?.message || String(err));
      }
    } finally {
      if (!silent) {
        busyRef.current = false;
        if (mountedRef.current) setBusyMsg('');
      }
    }
  };

  const updateGhCfg = (patch: Partial<GitHubSyncConfig>) => {
    const next = { ...ghCfg, ...patch };
    setGhCfg(next);
    saveGitHubConfig(next);
    onTokenConfiguredChange?.(Boolean(next.token.trim()));
    // Auto-verify immediately when user pastes a GitHub PAT!
    if (
      patch.token !== undefined &&
      /^(github_pat_|ghp_)[A-Za-z0-9_]{16,}$/.test(patch.token.trim())
    ) {
      void runVerifyAndLoadRuns(next, false);
    }
  };

  const refreshRuns = async () => {
    if (!ghCfg.token.trim()) return;
    try {
      setErrMsg('');
      const list = await fetchLatestBuildRuns(ghCfg);
      if (!mountedRef.current) return;
      setRuns(list);
    } catch (err: any) {
      if (mountedRef.current) setErrMsg(err?.message || String(err));
    }
  };

  useEffect(() => {
    let active = true;
    void hydrateGitHubConfig().then(({ config }) => {
      if (!active) return;
      setGhCfg(config);
      onTokenConfiguredChange?.(Boolean(config.token.trim()));
      if (config.token.trim()) {
        setShowTokenForm(false);
        setShowTokenGuide(false);
        void runVerifyAndLoadRuns(config, true);
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTestRepo = async () => {
    await runVerifyAndLoadRuns(ghCfg, false);
  };

  const handleCopyPrivateBookmark = async () => {
    if (!ghCfg.token.trim()) return;
    try {
      const url = buildPrivateBookmarkUrl(ghCfg);
      await navigator.clipboard.writeText(url);
      onNotify('已复制专属免配置直达书签！存为手机/电脑私密书签，打开即自动配好令牌（仅限本人保存，勿发给他人）！');
    } catch {
      onNotify('当前浏览器不允许自动复制，请直接保持当前浏览器，令牌已双保险永久保存在本机！');
    }
  };

  const handlePushAndTriggerCloudBuild = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      setErrMsg('');
      if (onBeforePushToCloud) {
        setBusyMsg('正在自动留存本地保护备份以防改错...');
        await onBeforePushToCloud().catch(() => undefined);
        if (!mountedRef.current) return;
      }
      setBusyMsg('正在打包地图 + 图块 + 脚本 + 野生精灵 + 配置开关为统一反编译补丁...');
      const patch = buildPatch();
      setBusyMsg(`正在推送到 ${ghCfg.owner}/${ghCfg.repo} 并触发 ARM GCC 云端合体编译...`);
      const { commitSha } = await pushStudioPatchToGitHub(ghCfg, patch, commitMsg);
      if (!mountedRef.current) return;
      onNotify(`已推送补丁 (${commitSha.slice(0, 7)})，GitHub Actions 合体编译已自动启动！`);
      setBusyMsg('等待 GitHub Actions 创建编译任务...');
      await new Promise((r) => setTimeout(r, 2500));
      if (!mountedRef.current) return;
      await refreshRuns();
    } catch (err: any) {
      if (mountedRef.current) setErrMsg(err?.message || String(err));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyMsg('');
    }
  };

  const handleLoadRunIntoStudio = async (run: WorkflowRunStatus, alsoDownloadGba: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      setErrMsg('');
      setBusyMsg(`正在下载并解压 ${run.headSha.slice(0, 7)} 的云端编译产物...`);
      const result = await downloadCompiledRunArtifact(ghCfg, run.id, (m) => {
        if (mountedRef.current) setBusyMsg(m);
      });
      if (!mountedRef.current) return;
      if (alsoDownloadGba) {
        const copy = new Uint8Array(result.romBytes.byteLength);
        copy.set(result.romBytes);
        const url = URL.createObjectURL(new Blob([copy], { type: 'application/octet-stream' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = `my-rhh-hack-${run.headSha.slice(0, 7)}.gba`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        onNotify(
          `已下载 my-rhh-hack-${run.headSha.slice(0, 7)}.gba（可直接放 GBA 模拟器玩！如要在网页继续编辑源码脚本，请点绿色「载入新成品到工作台继续改」按钮~）`
        );
      } else {
        setBusyMsg('正在将全新合体编译 ROM 与新符号表热加载到网页工作台...');
        await onHotLoadCompiledBuild({
          romBytes: result.romBytes,
          manifest: result.manifest,
          decompScripts: result.decompScripts,
          label: `云编译合体成品 (${run.headSha.slice(0, 7)})`,
        });
        if (mountedRef.current) onClose();
      }
    } catch (err: any) {
      if (mountedRef.current) setErrMsg(err?.message || String(err));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyMsg('');
    }
  };

  const localZipInputRef = useRef<HTMLInputElement | null>(null);

  const handleImportLocalBuildZip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || busyRef.current) return;
    busyRef.current = true;
    try {
      setErrMsg('');
      setBusyMsg(`正在读取本地编译产物 ${file.name}...`);
      const buf = await file.arrayBuffer();
      if (!mountedRef.current) return;
      const result = await parseCompiledBuildZip(buf, (m) => {
        if (mountedRef.current) setBusyMsg(m);
      });
      if (!mountedRef.current) return;
      setBusyMsg('正在将全新合体编译 ROM 与新符号表热加载到网页工作台...');
      await onHotLoadCompiledBuild({
        romBytes: result.romBytes,
        manifest: result.manifest,
        decompScripts: result.decompScripts,
        label: `合体编译成品 (${file.name})`,
      });
      if (mountedRef.current) onClose();
    } catch (err: any) {
      if (mountedRef.current) setErrMsg(err?.message || String(err));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyMsg('');
    }
  };

  const handleExportOfflineZip = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      setErrMsg('');
      setBusyMsg('正在打包离线反编译合体补丁包 (.zip)...');
      const patch = buildPatch();
      const blob = await exportStudioPatchZip(patch);
      if (!mountedRef.current) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'my-rhh-studio-patch.zip';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      onNotify('已导出完整反编译工程合体补丁包 (my-rhh-studio-patch.zip)！');
    } catch (err: any) {
      if (mountedRef.current) setErrMsg(err?.message || String(err));
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusyMsg('');
    }
  };

  return (
    <div className="modal-overlay" onClick={guardedClose}>
      <div
        className="modal-window"
        style={{ width: 'min(860px, 100%)', maxHeight: '92vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-head" style={{ minHeight: 44, padding: '6px 14px', flexShrink: 0, flexWrap: 'wrap' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-primary)', fontSize: 13.5 }}>
            <GitBranch size={16} color="var(--accent-jade-bright)" />
            反编译合体工程中心 · 地图 + 图块 + 脚本 + 野生精灵 + C系统 一体化编译
          </span>
          <button className="btn btn-sm btn-icon" onClick={guardedClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        {/* Mode Tabs */}
        <div
          style={{
            padding: '8px 12px',
            borderBottom: '1px solid var(--border-default)',
            display: 'flex',
            gap: 6,
            flexWrap: 'wrap',
            background: 'var(--bg-rail)',
          }}
        >
          <button className={`btn btn-sm ${tab === 'cloud' ? 'active' : ''}`} onClick={() => setTab('cloud')}>
            <CloudUpload size={13} /> 1. 私有仓库合体云编译
          </button>
          <button className={`btn btn-sm ${tab === 'config' ? 'active' : ''}`} onClick={() => setTab('config')}>
            <Settings2 size={13} /> 2. 精灵跟随 & 反编译开关
          </button>
          <button className={`btn btn-sm ${tab === 'custom' ? 'active' : ''}`} onClick={() => setTab('custom')}>
            <Code2 size={13} /> 3. 自定义 C 源码 / 离线补丁包
          </button>
        </div>

        <div className="panel-body" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Unified Change Summary Banner */}
          <div
            className="card-box"
            style={{
              background: 'var(--bg-input)',
              borderColor: 'hsla(156, 68%, 48%, 0.3)',
              gap: 6,
            }}
          >
            <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--accent-jade-bright)' }}>
              ✅ 本次合体编译将无损融合以下全部改动（绝不会出现改源码丢地图！）：
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
              <span className="badge">地图格块/事件: {summary.modifiedMaps.length} 张</span>
              <span className="badge">导入/自定义图块集: {summary.modifiedTilesets.length} 套</span>
              <span className="badge">NPC 脚本源码: {summary.modifiedScripts.length} 处</span>
              <span className="badge">道路野生精灵表: {summary.modifiedWilds.length} 张</span>
              <span className="badge" style={(summary.modifiedNpcSprites || 0) > 0 ? { color: 'var(--accent-amber)', borderColor: 'var(--accent-amber)' } : undefined}>
                人物四向图: {summary.modifiedNpcSprites || 0} 套
              </span>
              <span className="badge" style={(summary.modifiedPokemonSprites || 0) > 0 ? { color: 'var(--accent-amber)', borderColor: 'var(--accent-amber)' } : undefined}>
                宝可梦贴图: {summary.modifiedPokemonSprites || 0} 只
              </span>
              <span className="badge" style={(summary.modifiedItems || 0) > 0 || (summary.changedItemConfigCount || 0) > 0 ? { color: 'var(--accent-amber)', borderColor: 'var(--accent-amber)' } : undefined}>
                全局道具/规则: {summary.modifiedItems || 0} 项 / {summary.changedItemConfigCount || 0} 开关
              </span>
              <span className="badge" style={(summary.modifiedTrainers || 0) > 0 ? { color: 'var(--accent-amber)', borderColor: 'var(--accent-amber)' } : undefined}>
                ⚔️ 训练家/BOSS: {summary.modifiedTrainers || 0} 名
              </span>
              <span className="badge" style={summary.uiThemeChanged || summary.swshIconMenuEnabled ? { color: 'var(--accent-jade-bright)', borderColor: 'var(--accent-jade-bright)' } : undefined}>
                🎨 界面主题: {summary.swshIconMenuEnabled ? '剑盾图标菜单 ✨' : summary.uiThemeChanged ? '已自定义皮肤' : '经典原版'}
              </span>
              <span
                className="badge"
                style={
                  summary.startersChanged
                    ? { color: 'var(--accent-jade-bright)', borderColor: 'var(--accent-jade-bright)' }
                    : undefined
                }
              >
                🌱 御三家: {summary.startersChanged ? '已自定义' : '经典原版'}
              </span>
              <span
                className="badge"
                style={
                  (summary.modifiedSpecies || 0) > 0 || (summary.modifiedMoves || 0) > 0
                    ? { color: 'var(--accent-amber)', borderColor: 'var(--accent-amber)' }
                    : undefined
                }
              >
                🧬 宝可梦/招式: {summary.modifiedSpecies || 0} 宠 / {summary.modifiedMoves || 0} 招
              </span>
              <span
                className="badge"
                style={
                  (summary.modifiedMarts || 0) > 0
                    ? { color: 'var(--accent-amber)', borderColor: 'var(--accent-amber)' }
                    : undefined
                }
              >
                🏪 城镇商店: {summary.modifiedMarts || 0} 家
              </span>
              <span
                className="badge"
                style={
                  (summary.modifiedPortraits || 0) > 0
                    ? { color: 'var(--accent-jade-bright)', borderColor: 'var(--accent-jade-bright)' }
                    : undefined
                }
              >
                🎭 立绘/姓名牌: {summary.modifiedPortraits || 0} 角色
              </span>
              <span
                className="badge"
                style={
                  summary.sosConfigChanged
                    ? { color: 'var(--accent-amber)', borderColor: 'var(--accent-amber)' }
                    : undefined
                }
              >
                ✨ 日月连锁: {summary.sosConfigChanged ? '已修改（将写入源码）' : '沿用当前'}
              </span>
              <span className="badge">
                精灵跟随: {configFlags.OW_FOLLOWERS_ENABLED ? '已开启 🐾' : '关闭'}
              </span>
              <span className="badge">自定义 C 文件: {customFiles.length} 个</span>
            </div>
          </div>

          {tab === 'config' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {CONFIG_ITEMS.map((item) => {
                const checked = configFlags[item.key];
                return (
                  <label
                    key={item.key}
                    className="card-box"
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                      borderColor: checked ? 'var(--accent-jade-bright)' : 'var(--border-default)',
                    }}
                  >
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span>{item.title}</span>
                        <span className="badge">{item.tag}</span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{item.desc}</div>
                    </div>
                    <input
                      type="checkbox"
                      style={{ width: 20, height: 20, accentColor: '#29e39a', flexShrink: 0 }}
                      checked={checked}
                      onChange={(e) =>
                        onChangeConfigFlags({
                          ...configFlags,
                          [item.key]: e.target.checked,
                        })
                      }
                    />
                  </label>
                );
              })}
            </div>
          )}

          {tab === 'cloud' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
              {/* Connection & Push Card */}
              <div className="card-box">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>连接你的专属私有反编译仓库</span>
                  {ghCfg.token.trim() && (
                    <button
                      className="btn btn-sm"
                      style={{ height: 22, fontSize: 11 }}
                      onClick={() => setShowTokenForm(!showTokenForm)}
                    >
                      <KeyRound size={11} /> {showTokenForm ? '收起令牌设置' : '修改令牌'}
                    </button>
                  )}
                </div>

                {/* Connected / Saved Banner */}
                {ghCfg.token.trim() && !showTokenForm && (
                  <div
                    style={{
                      padding: 10,
                      borderRadius: 6,
                      background: 'var(--bg-active)',
                      border: '1px solid hsla(156, 68%, 48%, 0.4)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 7,
                    }}
                  >
                    <div
                      style={{
                        fontSize: 12.5,
                        fontWeight: 600,
                        color: 'var(--accent-jade-bright)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <CheckCircle2 size={15} />
                      {connectedRepo
                        ? `已永久配置并连上：${connectedRepo.fullName} (${connectedRepo.isPrivate ? '私有仓' : '公开仓'})`
                        : `已永久保存访问令牌 (${ghCfg.owner}/${ghCfg.repo})`}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                      令牌已双重保存在你本机浏览器（localStorage + IndexedDB），以后每次打开网页都是直接配好的状态！
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button className="btn btn-sm" onClick={() => void handleCopyPrivateBookmark()}>
                        <Copy size={12} /> 复制我的专属免配置书签链接
                      </button>
                      <button className="btn btn-sm" disabled={Boolean(busyMsg)} onClick={() => void handleTestRepo()}>
                        重新验证连接
                      </button>
                    </div>
                  </div>
                )}

                {/* Token & Repo Configuration Form */}
                {showTokenForm && (
                  <>
                    <div className="field-grid-2">
                      <div>
                        <label className="field-lbl">GitHub 用户名</label>
                        <input
                          className="input mono"
                          value={ghCfg.owner}
                          onChange={(e) => updateGhCfg({ owner: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="field-lbl">私有改版源码仓名</label>
                        <input
                          className="input mono"
                          value={ghCfg.repo}
                          onChange={(e) => updateGhCfg({ repo: e.target.value })}
                        />
                      </div>
                    </div>

                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label className="field-lbl">GitHub 访问令牌 PAT（填一次永久记住）</label>
                        <button
                          className="btn btn-sm"
                          style={{ height: 21, fontSize: 11 }}
                          onClick={() => setShowTokenGuide(!showTokenGuide)}
                        >
                          {showTokenGuide ? '收起步骤' : '3步获取指南'}
                        </button>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          type={showTokenInput ? 'text' : 'password'}
                          className="input mono"
                          style={{ flex: 1 }}
                          placeholder="粘贴 github_pat_... 立即自动连接并永久保存"
                          value={ghCfg.token}
                          onChange={(e) => updateGhCfg({ token: e.target.value })}
                        />
                        <button
                          className="btn btn-sm btn-icon"
                          onClick={() => setShowTokenInput(!showTokenInput)}
                          title={showTokenInput ? '隐藏令牌' : '显示令牌'}
                        >
                          {showTokenInput ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                      </div>
                    </div>

                    {showTokenGuide && (
                      <div
                        style={{
                          padding: 10,
                          borderRadius: 6,
                          background: 'var(--bg-input)',
                          border: '1px solid var(--border-subtle)',
                          fontSize: 11.5,
                          color: 'var(--text-secondary)',
                          lineHeight: 1.65,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                        }}
                      >
                        <a
                          href="https://github.com/settings/personal-access-tokens/new"
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-sm btn-primary"
                          style={{ textDecoration: 'none', justifyContent: 'center' }}
                        >
                          <ExternalLink size={13} /> 第 1 步：点我一键直达 GitHub 创建令牌页面
                        </a>
                        <div>
                          • <b>名称 (Token name)</b> 随便填（如 <code>rhh-studio</code>），<b>有效期 (Expiration)</b> 选 <b>No expiration</b>（永不过期，配一次用一辈子！）<br />
                          • <b>仓库范围 (Repository access)</b> 选 <code>Only select repositories</code> → 勾选 <code>my-rhh-emerald-hack</code><br />
                          • <b>权限 (Repository permissions)</b> 把 <b>Contents</b> 和 <b>Actions</b> 都选 <b>Read and write</b> → 点底部绿色生成按钮复制粘贴回上方，以后打开永远免重填！
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          🔒 安全说明：公开网页源码不能明文写死令牌（GitHub 会自动秒封并泄露私有仓），粘贴后仅保存在你的手机/电脑本地，绝对安全！
                        </div>
                      </div>
                    )}
                  </>
                )}

                <div>
                  <label className="field-lbl">本次同步提交说明</label>
                  <input
                    className="input"
                    value={commitMsg}
                    onChange={(e) => setCommitMsg(e.target.value)}
                  />
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {showTokenForm && (
                    <button className="btn btn-sm" disabled={Boolean(busyMsg)} onClick={() => void handleTestRepo()}>
                      验证并保存
                    </button>
                  )}
                  <button
                    className="btn btn-primary"
                    style={{ flex: 1 }}
                    disabled={Boolean(busyMsg) || !ghCfg.token.trim()}
                    onClick={() => void handlePushAndTriggerCloudBuild()}
                  >
                    <CloudUpload size={15} /> 推送并云端合体编译
                  </button>
                </div>

                <button
                  className="btn btn-sm btn-amber"
                  disabled={Boolean(busyMsg)}
                  onClick={() => void handleExportOfflineZip()}
                >
                  <Package size={13} /> 暂不填令牌？直接导出离线合体补丁包 (.zip)
                </button>
              </div>

              {/* Live Workflow Runs & 1-Tap Hot-Load */}
              <div className="card-box">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>云端编译进度与成品热载入</span>
                  <button
                    className="btn btn-sm"
                    disabled={Boolean(busyMsg) || !ghCfg.token.trim()}
                    onClick={() => void refreshRuns()}
                  >
                    <RefreshCw size={12} /> 刷新状态
                  </button>
                </div>

                {runs.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: 12 }}>
                    填好令牌并点「推送并云端合体编译」后，这里会实时显示 GitHub Actions 的 ARM GCC 编译进度；编译成功后点一下即可把新成品直接载入网页继续改（新系统 + 新地图全都在）！
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {runs.map((r) => {
                      const isOk = r.status === 'completed' && r.conclusion === 'success';
                      const isRunning = r.status !== 'completed';
                      const statusCn =
                        r.status === 'queued'
                          ? '排队等待中...'
                          : isRunning
                            ? '云端编译中...'
                            : r.conclusion === 'success'
                              ? '编译成功'
                              : r.conclusion === 'failure'
                                ? '编译失败'
                                : r.conclusion === 'cancelled'
                                  ? '已取消'
                                  : r.conclusion || '已完成';
                      return (
                        <div
                          key={r.id}
                          style={{
                            padding: 9,
                            borderRadius: 6,
                            background: 'var(--bg-input)',
                            border: '1px solid var(--border-default)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                            <span style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5 }}>
                              {isRunning ? (
                                <Loader2 size={13} className="spin" />
                              ) : isOk ? (
                                <CheckCircle2 size={13} color="var(--accent-jade-bright)" />
                              ) : (
                                '⚠️'
                              )}
                              提交 {r.headSha.slice(0, 7)} · {statusCn}
                            </span>
                            <a
                              href={r.htmlUrl}
                              target="_blank"
                              rel="noreferrer"
                              style={{ color: 'var(--accent-sky)', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 3 }}
                            >
                              日志 <ExternalLink size={11} />
                            </a>
                          </div>

                          {isOk && (
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <button
                                className="btn btn-sm btn-primary"
                                disabled={Boolean(busyMsg)}
                                onClick={() => void handleLoadRunIntoStudio(r, false)}
                              >
                                <Sparkles size={12} /> 载入新成品到工作台继续改
                              </button>
                              <button
                                className="btn btn-sm"
                                disabled={Boolean(busyMsg)}
                                onClick={() => void handleLoadRunIntoStudio(r, true)}
                              >
                                <Download size={12} /> 下载 .gba
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                <input
                  ref={localZipInputRef}
                  type="file"
                  accept=".zip,application/zip"
                  style={{ display: 'none' }}
                  onChange={(e) => void handleImportLocalBuildZip(e)}
                />
                <button
                  className="btn btn-sm"
                  style={{ marginTop: 'auto' }}
                  disabled={Boolean(busyMsg)}
                  onClick={() => localZipInputRef.current?.click()}
                >
                  <FolderOpen size={13} /> 导入本地云编译产物 (.zip) 热加载到工作台
                </button>
              </div>
            </div>
          )}

          {tab === 'custom' && (
            <div className="card-box">
              {onOpenSourceIde && (
                <div
                  className="card-box"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                    background: 'var(--accent-jade-soft)',
                    borderColor: 'hsla(156, 68%, 48%, 0.4)',
                  }}
                >
                  <span style={{ fontSize: 12, color: 'var(--accent-jade-bright)' }}>
                    💻 想直接浏览并修改仓库里现有的 <code>src/data/items.h</code>、<code>src/item_use.c</code>、<code>src/start_menu.c</code> 等任意文件？
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={Boolean(busyMsg)}
                    onClick={() => {
                      if (busyRef.current || busyMsg) return;
                      onClose();
                      onOpenSourceIde();
                    }}
                  >
                    <Code2 size={13} /> 打开「自由源码工坊」
                  </button>
                </div>
              )}
              <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                自定义 C 新系统 / `.pory` 扩展源码管理（同步落盘到你的私有反编译仓）
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="input mono"
                  value={newFilePath}
                  onChange={(e) => setNewFilePath(e.target.value)}
                  placeholder="例如 src/custom_systems/chain_encounter.c"
                />
                <button
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    const p = newFilePath.trim().replace(/^\/+/, '');
                    if (!p) return;
                    if (!customFiles.some((f) => f.path === p)) {
                      onChangeCustomFiles([
                        ...customFiles,
                        {
                          path: p,
                          content: `// Custom RHH Expansion module: ${p}\n`,
                        },
                      ]);
                      setActiveCustomIdx(customFiles.length);
                    }
                  }}
                >
                  + 新增源码文件
                </button>
              </div>

              {customFiles.length > 0 && (
                <>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {customFiles.map((cf, i) => (
                      <button
                        key={cf.path}
                        className={`btn btn-sm mono ${activeCustomIdx === i ? 'active' : ''}`}
                        onClick={() => setActiveCustomIdx(i)}
                      >
                        {cf.path}
                      </button>
                    ))}
                  </div>
                  {customFiles[activeCustomIdx] && (
                    <textarea
                      className="input mono"
                      style={{ minHeight: 210, padding: 10, lineHeight: 1.5 }}
                      value={customFiles[activeCustomIdx].content}
                      onChange={(e) => {
                        const next = customFiles.map((f, idx) =>
                          idx === activeCustomIdx ? { ...f, content: e.target.value } : f
                        );
                        onChangeCustomFiles(next);
                      }}
                    />
                  )}
                </>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  className="btn btn-amber"
                  disabled={Boolean(busyMsg)}
                  onClick={() => void handleExportOfflineZip()}
                >
                  <Package size={14} /> 导出整套反编译合体补丁包 (.zip)
                </button>
              </div>
            </div>
          )}

          {busyMsg && (
            <div
              style={{
                padding: 10,
                borderRadius: 6,
                background: 'var(--bg-active)',
                border: '1px solid var(--accent-jade-bright)',
                color: 'var(--accent-jade-bright)',
                fontSize: 12.5,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Loader2 size={15} className="spin" /> {busyMsg}
            </div>
          )}

          {errMsg && (
            <div
              style={{
                padding: 10,
                borderRadius: 6,
                background: 'var(--accent-danger-soft)',
                border: '1px solid var(--accent-danger)',
                color: 'var(--accent-danger)',
                fontSize: 12,
              }}
            >
              {errMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
