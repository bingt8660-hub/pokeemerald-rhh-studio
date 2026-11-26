import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  CloudUpload,
  Code2,
  Download,
  ExternalLink,
  FolderOpen,
  GitBranch,
  Loader2,
  Package,
  RefreshCw,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react';
import {
  downloadCompiledRunArtifact,
  fetchLatestBuildRuns,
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
    changedConfigCount: number;
  };
  buildPatch: () => StudioDecompPatch;
  onHotLoadCompiledBuild: (payload: {
    romBytes: Uint8Array;
    manifest: RhhManifest;
    decompScripts: DecompScriptsBundle | null;
    label: string;
  }) => Promise<void>;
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
  buildPatch,
  onHotLoadCompiledBuild,
  onNotify,
  onClose,
}) => {
  const [tab, setTab] = useState<'cloud' | 'config' | 'custom'>('cloud');
  const [ghCfg, setGhCfg] = useState<GitHubSyncConfig>(() => loadSavedGitHubConfig());
  const [commitMsg, setCommitMsg] = useState<string>(
    'feat(studio): sync maps, tilesets, NPC scripts, wild encounters & config'
  );
  const [busyMsg, setBusyMsg] = useState<string>('');
  const [errMsg, setErrMsg] = useState<string>('');
  const [runs, setRuns] = useState<WorkflowRunStatus[]>([]);
  const [showTokenGuide, setShowTokenGuide] = useState<boolean>(false);

  // Custom C / Pory file editor state
  const [newFilePath, setNewFilePath] = useState<string>('src/custom_systems/chain_system_notes.h');
  const [activeCustomIdx, setActiveCustomIdx] = useState<number>(0);

  const updateGhCfg = (patch: Partial<GitHubSyncConfig>) => {
    const next = { ...ghCfg, ...patch };
    setGhCfg(next);
    saveGitHubConfig(next);
  };

  const refreshRuns = async () => {
    if (!ghCfg.token.trim()) return;
    try {
      setErrMsg('');
      const list = await fetchLatestBuildRuns(ghCfg);
      setRuns(list);
    } catch (err: any) {
      setErrMsg(err?.message || String(err));
    }
  };

  useEffect(() => {
    if (tab === 'cloud' && ghCfg.token.trim()) {
      void fetchLatestBuildRuns(ghCfg)
        .then(setRuns)
        .catch(() => {
          // Wait until user explicitly clicks test/refresh
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const handleTestRepo = async () => {
    try {
      setErrMsg('');
      setBusyMsg('正在验证私有反编译仓库连接...');
      const info = await verifyGitHubRepoAccess(ghCfg);
      onNotify(`连接成功：${info.fullName} (${info.isPrivate ? '私有仓库' : '公开仓库'})！`);
      await refreshRuns();
    } catch (err: any) {
      setErrMsg(err?.message || String(err));
    } finally {
      setBusyMsg('');
    }
  };

  const handlePushAndTriggerCloudBuild = async () => {
    try {
      setErrMsg('');
      setBusyMsg('正在打包地图 + 图块 + 脚本 + 野生精灵 + 配置开关为统一反编译补丁...');
      const patch = buildPatch();
      setBusyMsg(`正在推送到 ${ghCfg.owner}/${ghCfg.repo} 并触发 ARM GCC 云端合体编译...`);
      const { commitSha } = await pushStudioPatchToGitHub(ghCfg, patch, commitMsg);
      onNotify(`已推送补丁 (${commitSha.slice(0, 7)})，GitHub Actions 合体编译已自动启动！`);
      setBusyMsg('等待 GitHub Actions 创建编译任务...');
      await new Promise((r) => setTimeout(r, 2500));
      await refreshRuns();
    } catch (err: any) {
      setErrMsg(err?.message || String(err));
    } finally {
      setBusyMsg('');
    }
  };

  const handleLoadRunIntoStudio = async (run: WorkflowRunStatus, alsoDownloadGba: boolean) => {
    try {
      setErrMsg('');
      const result = await downloadCompiledRunArtifact(ghCfg, run.id, (m) => setBusyMsg(m));
      if (alsoDownloadGba) {
        const copy = new Uint8Array(result.romBytes.byteLength);
        copy.set(result.romBytes);
        const url = URL.createObjectURL(new Blob([copy], { type: 'application/octet-stream' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = `my-rhh-hack-${run.headSha.slice(0, 7)}.gba`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        onNotify(`已下载合体编译成品 my-rhh-hack-${run.headSha.slice(0, 7)}.gba！`);
      } else {
        setBusyMsg('正在将全新合体编译 ROM 与新符号表热加载到网页工作台...');
        await onHotLoadCompiledBuild({
          romBytes: result.romBytes,
          manifest: result.manifest,
          decompScripts: result.decompScripts,
          label: `云编译合体成品 (${run.headSha.slice(0, 7)})`,
        });
        onClose();
      }
    } catch (err: any) {
      setErrMsg(err?.message || String(err));
    } finally {
      setBusyMsg('');
    }
  };

  const localZipInputRef = useRef<HTMLInputElement | null>(null);

  const handleImportLocalBuildZip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setErrMsg('');
      setBusyMsg(`正在读取本地编译产物 ${file.name}...`);
      const buf = await file.arrayBuffer();
      const result = await parseCompiledBuildZip(buf, (m) => setBusyMsg(m));
      setBusyMsg('正在将全新合体编译 ROM 与新符号表热加载到网页工作台...');
      await onHotLoadCompiledBuild({
        romBytes: result.romBytes,
        manifest: result.manifest,
        decompScripts: result.decompScripts,
        label: `合体编译成品 (${file.name})`,
      });
      onClose();
    } catch (err: any) {
      setErrMsg(err?.message || String(err));
    } finally {
      setBusyMsg('');
    }
  };

  const handleExportOfflineZip = async () => {
    try {
      const patch = buildPatch();
      const blob = await exportStudioPatchZip(patch);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'my-rhh-studio-patch.zip';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      onNotify('已导出完整反编译工程合体补丁包 (my-rhh-studio-patch.zip)！');
    } catch (err: any) {
      setErrMsg(err?.message || String(err));
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-window"
        style={{ width: 'min(860px, 100%)', maxHeight: '92vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-head" style={{ height: 44, padding: '0 14px' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-primary)', fontSize: 13.5 }}>
            <GitBranch size={16} color="var(--accent-jade-bright)" />
            反编译合体工程中心 · 地图 + 图块 + 脚本 + 野生精灵 + C系统 一体化编译
          </span>
          <button className="btn btn-sm btn-icon" onClick={onClose} aria-label="关闭">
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
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>连接你的专属私有反编译仓库</div>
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
                    <label className="field-lbl">GitHub 访问令牌 PAT（仅存于你本机浏览器）</label>
                    <button
                      className="btn btn-sm"
                      style={{ height: 21, fontSize: 11 }}
                      onClick={() => setShowTokenGuide(!showTokenGuide)}
                    >
                      {showTokenGuide ? '收起教程' : '如何获取?'}
                    </button>
                  </div>
                  <input
                    type="password"
                    className="input mono"
                    placeholder="github_pat_... 或 ghp_..."
                    value={ghCfg.token}
                    onChange={(e) => updateGhCfg({ token: e.target.value })}
                  />
                </div>

                {showTokenGuide && (
                  <div
                    style={{
                      padding: 9,
                      borderRadius: 6,
                      background: 'var(--bg-input)',
                      fontSize: 11.5,
                      color: 'var(--text-secondary)',
                      lineHeight: 1.6,
                    }}
                  >
                    1. 打开 GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens<br />
                    2. Repository access 选择 <code>Only select repositories</code> → 勾选 <code>my-rhh-emerald-hack</code><br />
                    3. Permissions 勾选 <b>Contents (Read and write)</b> 和 <b>Actions (Read and write)</b>，生成后粘贴到上方即可！
                  </div>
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
                  <button className="btn btn-sm" disabled={Boolean(busyMsg)} onClick={() => void handleTestRepo()}>
                    验证仓库连接
                  </button>
                  <button
                    className="btn btn-primary"
                    style={{ flex: 1 }}
                    disabled={Boolean(busyMsg) || !ghCfg.token.trim()}
                    onClick={() => void handlePushAndTriggerCloudBuild()}
                  >
                    <CloudUpload size={15} /> 推送并云端合体编译
                  </button>
                </div>

                <button className="btn btn-sm btn-amber" onClick={() => void handleExportOfflineZip()}>
                  <Package size={13} /> 暂不填 Token？直接导出离线合体补丁包 (.zip)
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
                    填写 Token 并点击「推送并云端合体编译」后，这里会实时显示 GitHub Actions 的 ARM GCC 编译进度；编译成功后点一下即可把新成品直接载入网页继续改（新系统 + 新地图全都在）！
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {runs.map((r) => {
                      const isOk = r.status === 'completed' && r.conclusion === 'success';
                      const isRunning = r.status !== 'completed';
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
                                <Loader2 size={13} />
                              ) : isOk ? (
                                <CheckCircle2 size={13} color="var(--accent-jade-bright)" />
                              ) : (
                                '⚠️'
                              )}
                              提交 {r.headSha.slice(0, 7)} · {isRunning ? '云端编译中...' : r.conclusion}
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
                <button className="btn btn-amber" onClick={() => void handleExportOfflineZip()}>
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
              <Loader2 size={15} /> {busyMsg}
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
