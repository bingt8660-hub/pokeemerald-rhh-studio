import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  Code2,
  Copy,
  FileCode2,
  FileDiff,
  FilePlus2,
  FolderTree,
  GitBranch,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import {
  computeUnifiedDiff,
  extractLineChunk,
  searchInCodeLines,
  spliceLineChunk,
  splitLinesPreserve,
} from '../rom/codeDiff';
import {
  commitMultipleRepoFiles,
  fetchRepoCodeFileTree,
  fetchRepoFileContent,
  fetchRepoFileHistory,
  hydrateGitHubConfig,
  loadSavedGitHubConfig,
  sanitizeRepoFilePath,
  type GitHubSyncConfig,
  type RepoCodeFileEntry,
  type RepoFileCommitEntry,
} from '../rom/githubSync';

export interface SourceCodeIdeModalProps {
  initialFilePath?: string;
  initialSearchQuery?: string;
  onOpenDecompSync?: () => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

interface StagedFileDraft {
  path: string;
  originalContent: string;
  content: string;
  isNew: boolean;
  sha?: string;
}

interface QuickShortcut {
  group: string;
  label: string;
  path: string;
  defaultQuery?: string;
}

const QUICK_SHORTCUTS: QuickShortcut[] = [
  { group: '🎒 道具系统', label: '全局道具开关 (config/item.h)', path: 'include/config/item.h' },
  { group: '🎒 道具系统', label: '道具ID常量 (constants/items.h)', path: 'include/constants/items.h', defaultQuery: 'ITEM_STUDIO_CUSTOM_1' },
  { group: '🎒 道具系统', label: '全道具属性表 (data/items.h)', path: 'src/data/items.h', defaultQuery: '[ITEM_POTION]' },
  { group: '🎒 道具系统', label: '药水/糖果效果 (item_effects.h)', path: 'src/data/pokemon/item_effects.h', defaultQuery: 'gItemEffect_Potion' },
  { group: '🎒 道具系统', label: '道具使用逻辑 (item_use.c)', path: 'src/item_use.c', defaultQuery: 'ItemUseOutOfBattle' },
  { group: '🎒 道具系统', label: '原创道具脚本 (studio_custom_items.inc)', path: 'data/scripts/studio_custom_items.inc' },
  { group: '🧭 菜单与UI', label: '开始菜单 (start_menu.c)', path: 'src/start_menu.c' },
  { group: '🧭 菜单与UI', label: '大地图对话框 (field_message_box.c)', path: 'src/field_message_box.c' },
  { group: '⚙️ 系统开关', label: '大地图/跟随开关 (config/overworld.h)', path: 'include/config/overworld.h' },
  { group: '⚙️ 系统开关', label: '战斗规则开关 (config/battle.h)', path: 'include/config/battle.h' },
  { group: '⚙️ 系统开关', label: '宝可梦系统开关 (config/pokemon.h)', path: 'include/config/pokemon.h' },
  { group: '📜 全局脚本', label: '全局脚本总入口 (event_scripts.s)', path: 'data/event_scripts.s' },
];

const NEW_FILE_TEMPLATES: { id: string; label: string; defaultPath: string; content: string }[] = [
  {
    id: 'c_module',
    label: 'C 系统模块 (.c)',
    defaultPath: 'src/custom_systems/my_system.c',
    content: `#include "global.h"\n#include "event_data.h"\n#include "script.h"\n\n// 在这里编写你的自定义 C 系统函数\nvoid MyCustomSystem_Init(void)\n{\n    // TODO: 添加自定义逻辑\n}\n`,
  },
  {
    id: 'h_header',
    label: 'C 头文件 (.h)',
    defaultPath: 'include/custom_systems/my_system.h',
    content: `#ifndef GUARD_MY_CUSTOM_SYSTEM_H\n#define GUARD_MY_CUSTOM_SYSTEM_H\n\nvoid MyCustomSystem_Init(void);\n\n#endif // GUARD_MY_CUSTOM_SYSTEM_H\n`,
  },
  {
    id: 'inc_script',
    label: '全局事件脚本 (.inc)',
    defaultPath: 'data/scripts/my_custom_events.inc',
    content: `EventScript_MyCustomGlobalEvent::\n\tlock\n\tmsgbox Text_MyCustomGlobalHello, MSGBOX_DEFAULT\n\trelease\n\tend\n\nText_MyCustomGlobalHello:\n\t.string "Hello from my custom global script!$"\n`,
  },
  {
    id: 'blank',
    label: '空白文件',
    defaultPath: 'src/custom_systems/notes.txt',
    content: '',
  },
];

// Session-level file tree cache so reopening Source Code IDE is instant!
const repoTreeCache = new Map<string, RepoCodeFileEntry[]>();

// oxlint-disable-next-line react/only-export-components
export function clearRepoTreeCache(): void {
  repoTreeCache.clear();
}

const CHUNK_AUTO_THRESHOLD = 600;

export const SourceCodeIdeModal: React.FC<SourceCodeIdeModalProps> = ({
  initialFilePath,
  initialSearchQuery,
  onOpenDecompSync,
  onNotify,
  onClose,
}) => {
  const [ghCfg, setGhCfg] = useState<GitHubSyncConfig>(() => loadSavedGitHubConfig());
  const [treeEntries, setTreeEntries] = useState<RepoCodeFileEntry[]>([]);
  const [treeLoading, setTreeLoading] = useState<boolean>(false);
  const [fileSearch, setFileSearch] = useState<string>('');
  const [showFileBrowserMobile, setShowFileBrowserMobile] = useState<boolean>(!initialFilePath);

  // Active opened file + staged drafts map
  const [activePath, setActivePath] = useState<string>(initialFilePath || 'include/config/item.h');
  const [drafts, setDrafts] = useState<Record<string, StagedFileDraft>>({});
  const [fileLoading, setFileLoading] = useState<boolean>(false);
  const [errMsg, setErrMsg] = useState<string>('');
  const [busyMsg, setBusyMsg] = useState<string>('');
  const [lastCommittedSha, setLastCommittedSha] = useState<string>('');

  // Right-pane sub-view: code editor | unified diff | commit history
  const [rightTab, setRightTab] = useState<'edit' | 'diff' | 'history'>('edit');

  // Chunked editing state (for huge files like src/data/items.h on mobile!)
  const [chunkMode, setChunkMode] = useState<boolean>(false);
  const [chunkStart, setChunkStart] = useState<number>(1);
  const [chunkEnd, setChunkEnd] = useState<number>(100);
  const [inFileQuery, setInFileQuery] = useState<string>(initialSearchQuery || '');
  const [replaceText, setReplaceText] = useState<string>('');
  const [showReplaceRow, setShowReplaceRow] = useState<boolean>(false);
  const [jumpLineInput, setJumpLineInput] = useState<string>('');

  // New file creation panel
  const [showNewFileBox, setShowNewFileBox] = useState<boolean>(false);
  const [newFilePath, setNewFilePath] = useState<string>('src/custom_systems/my_system.c');
  const [newFileTplId, setNewFileTplId] = useState<string>('c_module');

  // Commit history for active file
  const [historyList, setHistoryList] = useState<RepoFileCommitEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [commitMessage, setCommitMessage] = useState<string>('feat(code-ide): 在线修改反编译源码并触发云编译');

  const initTriggeredRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(false);
  const openReqIdRef = useRef<number>(0);
  const draftsRef = useRef<Record<string, StagedFileDraft>>({});
  const ghCfgRef = useRef<GitHubSyncConfig>(ghCfg);
  const activePathRef = useRef<string>(activePath);

  useEffect(() => {
    draftsRef.current = drafts;
  }, [drafts]);
  useEffect(() => {
    ghCfgRef.current = ghCfg;
  }, [ghCfg]);
  useEffect(() => {
    activePathRef.current = activePath;
  }, [activePath]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const activeDraft = drafts[activePath];
  const activeLines = useMemo(
    () => (activeDraft ? splitLinesPreserve(activeDraft.content) : []),
    [activeDraft]
  );

  const stagedModifiedList = useMemo(
    () =>
      Object.values(drafts).filter(
        (d) => d.isNew || d.content !== d.originalContent
      ),
    [drafts]
  );

  const loadRepoTree = useCallback(
    async (cfg: GitHubSyncConfig, forceRefresh = false) => {
      if (!cfg.token.trim()) return;
      const cacheKey = `${cfg.owner}/${cfg.repo}@${cfg.branch}`;
      if (!forceRefresh && repoTreeCache.has(cacheKey)) {
        setTreeEntries(repoTreeCache.get(cacheKey)!);
        return;
      }
      setTreeLoading(true);
      setErrMsg('');
      try {
        const list = await fetchRepoCodeFileTree(cfg);
        repoTreeCache.set(cacheKey, list);
        setTreeEntries(list);
      } catch (err: any) {
        setErrMsg(err?.message || String(err));
      } finally {
        setTreeLoading(false);
      }
    },
    []
  );

  const openRepoFile = useCallback(
    async (
      targetPath: string,
      opts?: { cfgOverride?: GitHubSyncConfig; searchQuery?: string; forceRefetch?: boolean }
    ) => {
      const cfg = opts?.cfgOverride || ghCfgRef.current;
      const cleanPath = targetPath.replace(/^\/+/, '').trim();
      if (!cleanPath) return;

      // Every open request gets a unique id so slow/stale network responses never clobber the newest file
      const reqId = ++openReqIdRef.current;
      activePathRef.current = cleanPath;
      setActivePath(cleanPath);
      setRightTab('edit');
      setErrMsg('');
      setHistoryList([]);
      setShowFileBrowserMobile(false);

      const applySearchWindow = (content: string, query?: string) => {
        const lines = splitLinesPreserve(content);
        const shouldChunk = lines.length > CHUNK_AUTO_THRESHOLD;
        setChunkMode(shouldChunk);
        const q = (query ?? '').trim();
        setInFileQuery(q);
        if (q) {
          const hits = searchInCodeLines(lines, q, 10);
          if (hits.length > 0) {
            const center = hits[0].lineNumber;
            setChunkStart(Math.max(1, center - 15));
            setChunkEnd(Math.min(lines.length, center + 70));
            return;
          }
        }
        setChunkStart(1);
        setChunkEnd(Math.min(lines.length, 100));
      };

      const existingDraft = draftsRef.current[cleanPath];
      if (existingDraft && !opts?.forceRefetch) {
        setFileLoading(false);
        applySearchWindow(existingDraft.content, opts?.searchQuery);
        return;
      }

      if (!cfg.token.trim()) {
        setFileLoading(false);
        setErrMsg('请先点顶部「源码合体」配置好 GitHub 私有仓库访问令牌，再来自由浏览和修改源码哦~');
        return;
      }

      setFileLoading(true);
      try {
        const snap = await fetchRepoFileContent(cfg, cleanPath);
        if (!mountedRef.current) return;
        setDrafts((prev) => {
          // Never overwrite a draft the user already started editing while this request was in flight
          const cur = prev[snap.path];
          if (cur && !opts?.forceRefetch && (cur.isNew || cur.content !== cur.originalContent)) return prev;
          return {
            ...prev,
            [snap.path]: {
              path: snap.path,
              originalContent: snap.content,
              content: snap.content,
              isNew: false,
              sha: snap.sha,
            },
          };
        });
        if (reqId !== openReqIdRef.current) return; // user already opened another file
        applySearchWindow(snap.content, opts?.searchQuery);
      } catch (err: any) {
        if (mountedRef.current && reqId === openReqIdRef.current) {
          setErrMsg(err?.message || String(err));
        }
      } finally {
        if (mountedRef.current && reqId === openReqIdRef.current) {
          setFileLoading(false);
        }
      }
    },
    []
  );

  // Hydrate GitHub config once on mount, load file tree + initial file
  useEffect(() => {
    if (initTriggeredRef.current) return;
    initTriggeredRef.current = true;
    void hydrateGitHubConfig().then(({ config }) => {
      if (!mountedRef.current) return;
      ghCfgRef.current = config;
      setGhCfg(config);
      if (config.token.trim()) {
        void loadRepoTree(config, false);
        void openRepoFile(initialFilePath || 'include/config/item.h', {
          cfgOverride: config,
          searchQuery: initialSearchQuery,
        });
      }
    });
  }, [initialFilePath, initialSearchQuery, loadRepoTree, openRepoFile]);

  // Filtered repo files for picker
  const filteredTreeFiles = useMemo(() => {
    const q = fileSearch.trim().toLowerCase();
    if (!q) {
      // Prioritize core code directories when query is empty
      const priority = treeEntries.filter(
        (f) =>
          f.path.startsWith('include/config/') ||
          f.path.startsWith('src/custom') ||
          f.path.startsWith('data/scripts/') ||
          f.path === 'src/data/items.h' ||
          f.path === 'src/item_use.c' ||
          f.path === 'src/start_menu.c' ||
          f.path === 'include/constants/items.h'
      );
      return priority.length > 0 ? priority.slice(0, 120) : treeEntries.slice(0, 120);
    }
    const parts = q.split(/\s+/).filter(Boolean);
    return treeEntries
      .filter((f) => {
        const p = f.path.toLowerCase();
        return parts.every((part) => p.includes(part));
      })
      .slice(0, 140);
  }, [fileSearch, treeEntries]);

  // In-file search hits
  const inFileHits = useMemo(() => {
    if (!activeDraft || !inFileQuery.trim()) return [];
    return searchInCodeLines(activeLines, inFileQuery, 60);
  }, [activeDraft, activeLines, inFileQuery]);

  const currentChunk = useMemo(() => {
    if (!activeDraft) return { startLine: 1, endLine: 1, chunkText: '' };
    return extractLineChunk(activeLines, chunkStart, chunkEnd);
  }, [activeDraft, activeLines, chunkStart, chunkEnd]);

  /** Clamp the chunk window to a (possibly shorter/longer) new file content. */
  const clampChunkToContent = (content: string) => {
    const total = splitLinesPreserve(content).length;
    setChunkStart((s0) => Math.max(1, Math.min(total, s0)));
    setChunkEnd((e0) => Math.max(1, Math.min(total, e0)));
  };

  const handleCodeChange = (nextText: string) => {
    if (!activeDraft || busyMsg) return;
    if (chunkMode) {
      const { nextContent, nextEndLine } = spliceLineChunk(
        activeDraft.content,
        currentChunk.startLine,
        currentChunk.endLine,
        nextText
      );
      setChunkStart(currentChunk.startLine);
      setChunkEnd(nextEndLine);
      setDrafts((prev) => ({
        ...prev,
        [activePath]: { ...prev[activePath], content: nextContent },
      }));
    } else {
      setDrafts((prev) => ({
        ...prev,
        [activePath]: { ...prev[activePath], content: nextText },
      }));
    }
  };

  const jumpToLine = (lineNum: number) => {
    if (!activeDraft) return;
    const total = activeLines.length;
    const safe = Math.max(1, Math.min(total, lineNum));
    setChunkMode(true);
    setChunkStart(Math.max(1, safe - 15));
    setChunkEnd(Math.min(total, safe + 70));
  };

  const handleReplaceInScope = (replaceAll: boolean) => {
    const q = inFileQuery.trim();
    if (!activeDraft || !q) return;
    // Same matching rule as the search box: trimmed + case-insensitive
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(escaped, replaceAll ? 'gi' : 'i');
    const src = chunkMode ? currentChunk.chunkText : activeDraft.content;
    const count = (src.match(new RegExp(escaped, 'gi')) || []).length;
    if (count === 0) {
      onNotify(
        chunkMode
          ? `当前展开的第 ${currentChunk.startLine}~${currentChunk.endLine} 行里未找到「${q}」（可点「📱 分段模式」切到全文模式再替换）`
          : `全文未找到「${q}」`
      );
      return;
    }
    // Use a function replacer so `$&` / `$1` in the replacement text are inserted literally
    const next = src.replace(re, () => replaceText);
    handleCodeChange(next);
    const done = replaceAll ? count : 1;
    onNotify(chunkMode ? `已在当前片段内替换 ${done} 处！` : `已在全文替换 ${done} 处！`);
  };

  const handleCreateNewFile = () => {
    try {
      const clean = sanitizeRepoFilePath(newFilePath);
      if (treeEntries.some((e) => e.path === clean) || drafts[clean]) {
        setShowNewFileBox(false);
        onNotify(`⚠️ 文件 ${clean} 已存在，已直接为你打开原文件避免误覆盖！`);
        void openRepoFile(clean);
        return;
      }
      const tpl = NEW_FILE_TEMPLATES.find((t) => t.id === newFileTplId);
      setDrafts((prev) => ({
        ...prev,
        [clean]: {
          path: clean,
          originalContent: '',
          content: tpl?.content ?? '',
          isNew: true,
        },
      }));
      setActivePath(clean);
      setChunkMode(false);
      setInFileQuery('');
      setRightTab('edit');
      setShowNewFileBox(false);
      setShowFileBrowserMobile(false);
      onNotify(`已新建源码草稿：${clean}（编辑完成后点下方绿色按钮打包提交即可触发编译！）`);
    } catch (err: any) {
      setErrMsg(err?.message || String(err));
    }
  };

  const handleRevertDraft = (path: string) => {
    const target = drafts[path];
    if (!target) return;
    if (!window.confirm(target.isNew ? `确定删除新建草稿 ${path} 吗？` : `确定撤销 ${path} 的全部未提交修改吗？`)) {
      return;
    }
    setDrafts((prev) => {
      const cur = prev[path];
      if (!cur) return prev;
      if (cur.isNew) {
        const next = { ...prev };
        delete next[path];
        return next;
      }
      return {
        ...prev,
        [path]: { ...cur, content: cur.originalContent },
      };
    });
    if (target.isNew) {
      if (path === activePath) {
        const fallback = Object.keys(drafts).find((k) => k !== path && !drafts[k].isNew) || 'include/config/item.h';
        void openRepoFile(fallback);
      }
    } else if (path === activePath) {
      clampChunkToContent(target.originalContent);
    }
    onNotify(target.isNew ? `已删除新建草稿 ${path}` : `已撤销 ${path} 的未提交修改`);
  };

  const loadHistoryForActive = async () => {
    if (!ghCfg.token.trim() || !activePath) return;
    const pathAtRequest = activePath;
    setHistoryList([]);
    setHistoryLoading(true);
    try {
      const list = await fetchRepoFileHistory(ghCfg, pathAtRequest, 10);
      if (mountedRef.current && activePathRef.current === pathAtRequest) setHistoryList(list);
    } catch (err: any) {
      if (mountedRef.current) setErrMsg(`读取历史提交失败：${err?.message || String(err)}`);
    } finally {
      if (mountedRef.current) setHistoryLoading(false);
    }
  };

  const handleLoadHistoricalCommit = async (commitSha: string) => {
    if (!ghCfg.token.trim() || !activePath) return;
    setFileLoading(true);
    setErrMsg('');
    try {
      const pathAtRequest = activePath;
      const snap = await fetchRepoFileContent(ghCfg, pathAtRequest, commitSha);
      if (!mountedRef.current || activePathRef.current !== pathAtRequest) return;
      clampChunkToContent(snap.content);
      setDrafts((prev) => ({
        ...prev,
        [activePath]: {
          path: activePath,
          originalContent: prev[activePath]?.originalContent ?? snap.content,
          content: snap.content,
          isNew: false,
          sha: prev[activePath]?.sha,
        },
      }));
      setRightTab('edit');
      onNotify(`已将 ${activePath} 恢复到历史提交 ${commitSha.slice(0, 7)} 的内容！核对无误后点下方提交即可回滚云端~`);
    } catch (err: any) {
      setErrMsg(err?.message || String(err));
    } finally {
      setFileLoading(false);
    }
  };

  const handleAtomicCommitPush = async () => {
    if (stagedModifiedList.length === 0) {
      onNotify('当前没有修改过的源码文件哦~');
      return;
    }
    if (!ghCfg.token.trim()) {
      setErrMsg('请先点顶部「源码合体」配置好 GitHub 访问令牌');
      return;
    }
    setErrMsg('');
    setBusyMsg(`正在将 ${stagedModifiedList.length} 个源码文件原子打包为单个 Commit 推送到 ${ghCfg.owner}/${ghCfg.repo}...`);
    try {
      const payload = stagedModifiedList.map((d) => ({
        path: d.path,
        content: d.content,
      }));
      const msg =
        commitMessage.trim() ||
        `feat(code-ide): 更新 ${stagedModifiedList.map((d) => d.path.split('/').pop()).join(', ')}`;
      const sentMap = new Map(payload.map((f) => [f.path, f.content]));
      const res = await commitMultipleRepoFiles(ghCfg, payload, msg);
      setLastCommittedSha(res.commitSha);
      // Mark ONLY the exact committed content as the new synced baseline
      setDrafts((prev) => {
        const next: Record<string, StagedFileDraft> = { ...prev };
        for (const [k, sent] of sentMap) {
          const v = prev[k];
          if (!v) continue;
          next[k] = { ...v, originalContent: sent, isNew: false };
        }
        return next;
      });
      // Refresh cached tree if new files were created
      if (stagedModifiedList.some((d) => d.isNew)) {
        void loadRepoTree(ghCfg, true);
      }
      onNotify(
        `✅ 成功将 ${res.fileCount} 个源码文件一次性提交 (${res.commitSha.slice(0, 7)})！云端 ARM GCC 编译已自动启动~`
      );
    } catch (err: any) {
      setErrMsg(err?.message || String(err));
    } finally {
      setBusyMsg('');
    }
  };

  // Group shortcuts by category
  const shortcutGroups = useMemo(() => {
    const map = new Map<string, QuickShortcut[]>();
    for (const s of QUICK_SHORTCUTS) {
      const arr = map.get(s.group) || [];
      arr.push(s);
      map.set(s.group, arr);
    }
    return Array.from(map.entries());
  }, []);

  const confirmDiscardStaged = (): boolean => {
    if (busyMsg) {
      onNotify('正在提交到 GitHub，请稍等提交完成再关闭哦~');
      return false;
    }
    if (stagedModifiedList.length === 0) return true;
    return window.confirm(
      `还有 ${stagedModifiedList.length} 个源码文件修改未提交，关闭后这些修改会丢失。确定要关闭吗？\n（点「取消」留下，可以先点底部绿色按钮提交）`
    );
  };

  const guardedClose = () => {
    if (!confirmDiscardStaged()) return;
    onClose();
  };

  const goToDecompSync = () => {
    if (!onOpenDecompSync || !confirmDiscardStaged()) return;
    onClose();
    onOpenDecompSync();
  };

  // Diffs are only computed when the diff tab is visible, and memoized so typing stays smooth
  const stagedDiffs = useMemo(
    () =>
      rightTab === 'diff'
        ? stagedModifiedList.map((d) => ({ d, diff: computeUnifiedDiff(d.originalContent, d.content, 3) }))
        : [],
    [rightTab, stagedModifiedList]
  );

  const hasToken = Boolean(ghCfg.token.trim());

  const isActiveDirty = Boolean(
    activeDraft && (activeDraft.isNew || activeDraft.content !== activeDraft.originalContent)
  );

  return (
    <div className="modal-overlay" onClick={guardedClose}>
      <div
        className="modal-window"
        style={{ width: 'min(1120px, 100%)', maxHeight: '95vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="panel-head" style={{ minHeight: 46, padding: '6px 14px', flexShrink: 0, flexWrap: 'wrap' }}>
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
            <Code2 size={17} color="var(--accent-jade-bright)" />
            自由源码工坊 · 直连私有仓库改任意 C / H / 脚本源码
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {stagedModifiedList.length > 0 && (
              <span className="badge" style={{ color: 'var(--accent-amber)', borderColor: 'var(--accent-amber)' }}>
                待提交 {stagedModifiedList.length} 个文件
              </span>
            )}
            <button className="btn btn-sm btn-icon" onClick={guardedClose} aria-label="关闭">
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Quick System Shortcuts Bar */}
        <div
          style={{
            padding: '8px 14px',
            borderBottom: '1px solid var(--border-default)',
            background: 'var(--bg-rail)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              🚀 高频系统源码一键直达（直连 <span className="mono">{ghCfg.owner}/{ghCfg.repo}</span>）：
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn btn-sm mobile-only"
                onClick={() => setShowFileBrowserMobile((v) => !v)}
              >
                <FolderTree size={13} /> {showFileBrowserMobile ? '收起文件目录' : '展开全仓库文件'}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowNewFileBox((v) => !v)}
              >
                <FilePlus2 size={13} /> 新建源码文件
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 5, overflowX: 'auto', paddingBottom: 2 }}>
            {shortcutGroups.map(([grp, items]) => (
              <React.Fragment key={grp}>
                {items.map((item) => (
                  <button
                    key={item.path}
                    type="button"
                    className={`btn btn-sm ${activePath === item.path ? 'active' : ''}`}
                    style={{ height: 24, fontSize: 11, whiteSpace: 'nowrap', flexShrink: 0 }}
                    onClick={() =>
                      void openRepoFile(item.path, { searchQuery: item.defaultQuery })
                    }
                  >
                    {item.label}
                  </button>
                ))}
              </React.Fragment>
            ))}
          </div>

          {showNewFileBox && (
            <div
              className="card-box"
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 8,
                padding: 8,
                background: 'var(--bg-surface)',
              }}
            >
              <select
                className="input"
                style={{ width: 150, height: 28, fontSize: 11.5 }}
                value={newFileTplId}
                onChange={(e) => {
                  const id = e.target.value;
                  setNewFileTplId(id);
                  const tpl = NEW_FILE_TEMPLATES.find((t) => t.id === id);
                  if (tpl) setNewFilePath(tpl.defaultPath);
                }}
              >
                {NEW_FILE_TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
              <input
                className="input mono"
                style={{ flex: '1 1 220px', height: 28, fontSize: 12 }}
                value={newFilePath}
                onChange={(e) => setNewFilePath(e.target.value)}
                placeholder="例如 src/custom_systems/my_feature.c"
              />
              <button type="button" className="btn btn-sm btn-primary" onClick={handleCreateNewFile}>
                <Sparkles size={12} /> 立即创建草稿
              </button>
            </div>
          )}
        </div>

        {/* Main Scrollable Body */}
        <div className="panel-body">
          {!ghCfg.token.trim() && (
            <div
              className="card-box"
              style={{
                borderColor: 'hsla(38, 92%, 56%, 0.45)',
                background: 'var(--accent-amber-soft)',
                color: 'var(--accent-amber)',
                fontSize: 12.5,
                marginBottom: 10,
                gap: 8,
              }}
            >
              <div>⚠️ 尚未检测到 GitHub 仓库令牌，请先打开「源码合体」确认令牌已连接，即可在线读写全仓库任意源码！</div>
              {onOpenDecompSync && (
                <div>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={goToDecompSync}
                  >
                    <GitBranch size={12} /> 去「源码合体」检查连接
                  </button>
                </div>
              )}
            </div>
          )}

          {errMsg && (
            <div
              className="card-box"
              style={{
                borderColor: 'hsla(0, 76%, 60%, 0.5)',
                background: 'rgba(220, 38, 38, 0.12)',
                color: '#fca5a5',
                fontSize: 12,
                marginBottom: 10,
              }}
            >
              ❌ {errMsg}
            </div>
          )}

          {lastCommittedSha && (
            <div
              className="card-box"
              style={{
                borderColor: 'hsla(156, 68%, 48%, 0.45)',
                background: 'var(--accent-jade-soft)',
                color: 'var(--accent-jade-bright)',
                fontSize: 12,
                marginBottom: 10,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <span>
                <CheckCircle2 size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                已原子提交 <code className="mono">{lastCommittedSha.slice(0, 7)}</code> 并自动触发云端编译！
              </span>
              {onOpenDecompSync && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={goToDecompSync}
                >
                  <GitBranch size={12} /> 打开「源码合体」看编译进度
                </button>
              )}
            </div>
          )}

          <div className="code-ide-layout">
            {/* Left Column: Full Repository File Explorer */}
            <div
              className={`card-box code-ide-sidebar ${showFileBrowserMobile ? '' : 'mobile-collapsed'}`}
              style={{ gap: 8 }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ fontWeight: 600, fontSize: 12.5 }}>
                  全仓库源码 ({treeEntries.length || '…'})
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                  disabled={treeLoading}
                  onClick={() => void loadRepoTree(ghCfg, true)}
                >
                  <RefreshCw size={11} className={treeLoading ? 'spin' : ''} /> 刷新
                </button>
              </div>

              <div style={{ position: 'relative' }}>
                <Search size={13} style={{ position: 'absolute', left: 8, top: 8, color: 'var(--text-muted)' }} />
                <input
                  className="input"
                  style={{ paddingLeft: 26, paddingRight: fileSearch ? 26 : 8, height: 28, fontSize: 12 }}
                  placeholder="搜文件名如 start_menu / battle / item"
                  value={fileSearch}
                  onChange={(e) => setFileSearch(e.target.value)}
                />
                {fileSearch && (
                  <button
                    type="button"
                    aria-label="清空"
                    onClick={() => setFileSearch('')}
                    style={{
                      position: 'absolute',
                      right: 4,
                      top: 3,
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

              {/* Staged modified files pinned at top */}
              {stagedModifiedList.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <div style={{ fontSize: 11, color: 'var(--accent-amber)', fontWeight: 600 }}>
                    ✏️ 已修改待提交 ({stagedModifiedList.length})
                  </div>
                  {stagedModifiedList.map((d) => (
                    <button
                      key={`staged-${d.path}`}
                      type="button"
                      className={`map-tree-btn ${activePath === d.path ? 'active' : ''}`}
                      onClick={() => void openRepoFile(d.path)}
                    >
                      <span className="mono" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--accent-amber)' }}>
                        {d.path}
                      </span>
                      <span className="badge" style={{ color: 'var(--accent-amber)' }}>
                        {d.isNew ? '新建' : '已改'}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="art-studio-picker-list">
                {treeLoading && treeEntries.length === 0 ? (
                  <div style={{ padding: 14, textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
                    <Loader2 size={14} className="spin" style={{ verticalAlign: 'middle', marginRight: 6 }} />
                    正在拉取仓库全部源码路径...
                  </div>
                ) : (
                  filteredTreeFiles.map((f) => {
                    const draft = drafts[f.path];
                    const dirty = Boolean(draft && (draft.isNew || draft.content !== draft.originalContent));
                    return (
                      <button
                        key={f.path}
                        type="button"
                        className={`map-tree-btn ${activePath === f.path ? 'active' : ''}`}
                        onClick={() => void openRepoFile(f.path)}
                        title={f.path}
                      >
                        <span
                          className="mono"
                          style={{
                            fontSize: 11,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {f.path}
                        </span>
                        <span style={{ fontSize: 10, color: dirty ? 'var(--accent-amber)' : 'var(--text-muted)', flexShrink: 0 }}>
                          {dirty ? '●' : `${Math.max(1, Math.round(f.size / 1024))}K`}
                        </span>
                      </button>
                    );
                  })
                )}
                {!treeLoading && filteredTreeFiles.length === 0 && (
                  <div style={{ padding: 12, textAlign: 'center', fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {!hasToken
                      ? '🔑 连接 GitHub 令牌后，这里会列出私有仓库的全部源码文件'
                      : fileSearch.trim()
                        ? `未找到匹配「${fileSearch}」的源码文件`
                        : treeEntries.length === 0
                          ? '仓库文件列表还没加载，点右上角「刷新」试试~'
                          : '没有可显示的文件'}
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Smart Code Editor / Diff / Commit History */}
            <div className="card-box" style={{ gap: 10, minWidth: 0 }}>
              {/* File Toolbar */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <FileCode2 size={15} color="var(--accent-jade-bright)" style={{ flexShrink: 0 }} />
                  <span className="mono" style={{ fontSize: 12.5, fontWeight: 700, wordBreak: 'break-all' }}>
                    {activePath}
                  </span>
                  {activeDraft && (
                    <span className="badge">
                      {activeLines.length} 行
                    </span>
                  )}
                  {isActiveDirty && (
                    <span className="badge" style={{ color: 'var(--accent-amber)' }}>
                      未提交
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${rightTab === 'edit' ? 'active' : ''}`}
                    onClick={() => setRightTab('edit')}
                  >
                    <Code2 size={12} /> 编辑
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${rightTab === 'diff' ? 'active' : ''}`}
                    onClick={() => setRightTab('diff')}
                  >
                    <FileDiff size={12} /> 改动对比 ({stagedModifiedList.length})
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${rightTab === 'history' ? 'active' : ''}`}
                    onClick={() => {
                      setRightTab('history');
                      void loadHistoryForActive();
                    }}
                  >
                    <History size={12} /> 历史回滚
                  </button>
                  {isActiveDirty && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => handleRevertDraft(activePath)}
                      title="撤销此文件本次修改"
                    >
                      <Undo2 size={12} /> 撤销
                    </button>
                  )}
                </div>
              </div>

              {fileLoading ? (
                <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-secondary)', fontSize: 13 }}>
                  <Loader2 size={18} className="spin" style={{ verticalAlign: 'middle', marginRight: 8 }} />
                  正在从私有仓库拉取 {activePath} ...
                </div>
              ) : rightTab === 'edit' ? (
                activeDraft ? (
                  <>
                    {/* Search + Jump + Chunk/Full Toggle Bar */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                      <div style={{ position: 'relative', flex: '1 1 200px' }}>
                        <Search size={13} style={{ position: 'absolute', left: 8, top: 8, color: 'var(--text-muted)' }} />
                        <input
                          className="input mono"
                          style={{ paddingLeft: 26, height: 28, fontSize: 12 }}
                          placeholder="文件内搜索定位（如 ITEM_POTION / ItemUseOutOfBattle）"
                          value={inFileQuery}
                          onChange={(e) => setInFileQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && inFileHits.length > 0) {
                              jumpToLine(inFileHits[0].lineNumber);
                            }
                          }}
                        />
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <input
                          className="input mono"
                          style={{ width: 68, height: 28, fontSize: 11.5 }}
                          placeholder="跳行号"
                          value={jumpLineInput}
                          onChange={(e) => setJumpLineInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              const n = parseInt(jumpLineInput, 10);
                              if (n > 0) jumpToLine(n);
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ height: 28 }}
                          onClick={() => {
                            const n = parseInt(jumpLineInput, 10);
                            if (n > 0) jumpToLine(n);
                          }}
                        >
                          跳转
                        </button>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ height: 28 }}
                        onClick={() => setShowReplaceRow((v) => !v)}
                      >
                        查找替换
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${chunkMode ? 'active' : ''}`}
                        style={{ height: 28 }}
                        onClick={() => setChunkMode((v) => !v)}
                        title="大文件建议开启分段模式，手机编辑零卡顿"
                      >
                        {chunkMode ? '📱 分段模式 (流畅)' : '📄 全文模式'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ height: 28 }}
                        onClick={() => {
                          const text = chunkMode ? currentChunk.chunkText : activeDraft.content;
                          if (!navigator.clipboard?.writeText) {
                            onNotify('当前浏览器不支持一键复制，请长按代码区手动全选复制~');
                            return;
                          }
                          navigator.clipboard
                            .writeText(text)
                            .then(() => onNotify('已复制当前编辑区代码到剪贴板！'))
                            .catch(() => onNotify('复制失败（浏览器未授权剪贴板），请长按代码区手动复制~'));
                        }}
                      >
                        <Copy size={12} /> 复制
                      </button>
                    </div>

                    {showReplaceRow && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                        <input
                          className="input mono"
                          style={{ flex: '1 1 180px', height: 28, fontSize: 12 }}
                          placeholder="替换为..."
                          value={replaceText}
                          onChange={(e) => setReplaceText(e.target.value)}
                        />
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ height: 28 }}
                          onClick={() => handleReplaceInScope(false)}
                        >
                          {chunkMode ? '本段替换1处' : '替换1处'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          style={{ height: 28 }}
                          onClick={() => handleReplaceInScope(true)}
                        >
                          {chunkMode ? '替换本段全部' : '全文全部替换'}
                        </button>
                      </div>
                    )}

                    {/* Clickable Search Hits Strip */}
                    {inFileQuery.trim() && (
                      <div
                        style={{
                          maxHeight: 112,
                          overflowY: 'auto',
                          padding: 6,
                          borderRadius: 6,
                          background: 'var(--bg-app)',
                          border: '1px solid var(--border-subtle)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 3,
                        }}
                      >
                        <div style={{ fontSize: 11, color: 'var(--accent-jade-bright)' }}>
                          🔍 命中 {inFileHits.length} 处{inFileHits.length >= 60 ? '+' : ''}（点击直接定位编辑该片段）：
                        </div>
                        {inFileHits.map((hit) => (
                          <button
                            key={hit.lineNumber}
                            type="button"
                            className="map-tree-btn"
                            style={{ padding: '3px 6px' }}
                            onClick={() => jumpToLine(hit.lineNumber)}
                          >
                            <span className="mono" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              <strong style={{ color: 'var(--accent-amber)', marginRight: 6 }}>
                                L{hit.lineNumber}
                              </strong>
                              {hit.lineText.trim()}
                            </span>
                          </button>
                        ))}
                        {inFileHits.length === 0 && (
                          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                            当前文件内未找到「{inFileQuery}」
                          </span>
                        )}
                      </div>
                    )}

                    {/* Chunk Range Navigation Banner */}
                    {chunkMode && (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          flexWrap: 'wrap',
                          gap: 6,
                          padding: '5px 8px',
                          borderRadius: 6,
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border-default)',
                          fontSize: 11.5,
                        }}
                      >
                        <span>
                          📱 智能分段编辑：当前展示第{' '}
                          <strong className="mono" style={{ color: 'var(--accent-jade-bright)' }}>
                            {currentChunk.startLine} ~ {currentChunk.endLine}
                          </strong>{' '}
                          行（共 {activeLines.length} 行，修改自动精确写回原位置）
                        </span>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ height: 24, fontSize: 11 }}
                            disabled={currentChunk.startLine <= 1}
                            onClick={() => {
                              setChunkStart(Math.max(1, currentChunk.startLine - 40));
                              setChunkEnd(currentChunk.endLine);
                            }}
                          >
                            <ChevronUp size={12} /> 向上展开40行
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ height: 24, fontSize: 11 }}
                            disabled={currentChunk.endLine >= activeLines.length}
                            onClick={() => {
                              setChunkStart(currentChunk.startLine);
                              setChunkEnd(Math.min(activeLines.length, currentChunk.endLine + 40));
                            }}
                          >
                            <ChevronDown size={12} /> 向下展开40行
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Monospace Code Textarea */}
                    <textarea
                      className="input mono"
                      spellCheck={false}
                      autoCapitalize="off"
                      autoCorrect="off"
                      value={chunkMode ? currentChunk.chunkText : activeDraft.content}
                      readOnly={Boolean(busyMsg)}
                      onChange={(e) => handleCodeChange(e.target.value)}
                      style={{
                        width: '100%',
                        minHeight: 330,
                        maxHeight: '52vh',
                        resize: 'vertical',
                        fontSize: 12,
                        lineHeight: 1.5,
                        whiteSpace: 'pre',
                        overflowX: 'auto',
                        padding: 10,
                        background: '#0b1018',
                        color: '#e2e8f0',
                        tabSize: 4,
                      }}
                    />
                  </>
                ) : (
                  <div style={{ padding: 30, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}>
                    点击上方高频快捷入口或左侧文件树打开任意源码文件~
                  </div>
                )
              ) : rightTab === 'diff' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: '54vh', overflowY: 'auto' }}>
                  {stagedModifiedList.length === 0 ? (
                    <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}>
                      还没有修改过任何文件，在「编辑」页改完代码后这里会自动展示红删绿增的改动对比~
                    </div>
                  ) : (
                    stagedDiffs.map(({ d, diff }) => {
                      return (
                        <div
                          key={`diff-${d.path}`}
                          style={{
                            border: '1px solid var(--border-default)',
                            borderRadius: 6,
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              padding: '6px 10px',
                              background: 'var(--bg-surface)',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              fontSize: 12,
                            }}
                          >
                            <span className="mono" style={{ fontWeight: 600 }}>
                              {d.isNew ? '🆕 ' : '📝 '}
                              {d.path}
                            </span>
                            <span className="mono" style={{ fontSize: 11 }}>
                              <span style={{ color: '#4ade80', marginRight: 8 }}>+{diff.addedCount}</span>
                              <span style={{ color: '#f87171' }}>-{diff.removedCount}</span>
                            </span>
                          </div>
                          <div
                            className="mono"
                            style={{
                              background: '#0b1018',
                              fontSize: 11.5,
                              lineHeight: 1.45,
                              overflowX: 'auto',
                              maxHeight: 260,
                              overflowY: 'auto',
                            }}
                          >
                            {d.isNew && d.content === '' && (
                              <div style={{ padding: '8px 10px', color: '#94a3b8' }}>
                                （空白新文件，提交后会在仓库里创建一个空文件）
                              </div>
                            )}
                            {diff.lines.slice(0, 300).map((ln, idx) => (
                              <div
                                key={idx}
                                style={{
                                  padding: '1px 8px',
                                  whiteSpace: 'pre',
                                  background:
                                    ln.kind === 'add'
                                      ? 'rgba(34, 197, 94, 0.16)'
                                      : ln.kind === 'del'
                                        ? 'rgba(239, 68, 68, 0.16)'
                                        : ln.kind === 'hunk'
                                          ? 'rgba(56, 189, 248, 0.12)'
                                          : 'transparent',
                                  color:
                                    ln.kind === 'add'
                                      ? '#86efac'
                                      : ln.kind === 'del'
                                        ? '#fca5a5'
                                        : ln.kind === 'hunk'
                                          ? '#7dd3fc'
                                          : '#94a3b8',
                                }}
                              >
                                {ln.kind === 'hunk'
                                  ? ln.text
                                  : `${ln.kind === 'add' ? '+' : ln.kind === 'del' ? '-' : ' '} ${ln.text}`}
                              </div>
                            ))}
                            {diff.lines.length > 300 && (
                              <div style={{ padding: '6px 10px', color: '#fbbf24', background: 'rgba(251, 191, 36, 0.08)' }}>
                                …改动较多，仅预览前 300 行（共 {diff.lines.length} 行），提交时会完整提交全部改动
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              ) : (
                /* Commit History & 1-Click Revert */
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: '52vh', overflowY: 'auto' }}>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    点击任意历史版本，即可把 <code className="mono">{activePath}</code> 恢复到那一版的源码（改错编译挂了也不怕！）：
                  </div>
                  {historyLoading ? (
                    <div style={{ padding: 20, textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
                      <Loader2 size={14} className="spin" style={{ verticalAlign: 'middle', marginRight: 6 }} />
                      正在加载该文件的历史提交...
                    </div>
                  ) : historyList.length === 0 ? (
                    <div style={{ padding: 20, textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
                      暂无历史提交记录（新建文件首次提交后即有记录）
                    </div>
                  ) : (
                    historyList.map((h) => (
                      <div
                        key={h.sha}
                        className="card-box"
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: 8,
                          background: 'var(--bg-surface)',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            <span className="mono" style={{ color: 'var(--accent-jade-bright)', marginRight: 6 }}>
                              {h.sha.slice(0, 7)}
                            </span>
                            {h.message}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {h.author} · {h.date ? new Date(h.date).toLocaleString() : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => void handleLoadHistoricalCommit(h.sha)}
                        >
                          <RotateCcw size={12} /> 载入此版本
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer Atomic Commit Bar */}
        <div
          style={{
            padding: '10px 14px',
            borderTop: '1px solid var(--border-default)',
            background: 'var(--bg-rail)',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 8,
            flexShrink: 0,
          }}
        >
          <input
            className="input"
            style={{ flex: '1 1 240px', height: 32, fontSize: 12 }}
            value={commitMessage}
            onChange={(e) => setCommitMessage(e.target.value)}
            placeholder="本次提交说明（例如：新增随身商店系统 / 调整伤药回血）"
          />
          <button
            type="button"
            className="btn btn-primary"
            style={{ height: 32, maxWidth: '100%', minWidth: 0, overflow: 'hidden' }}
            disabled={Boolean(busyMsg) || stagedModifiedList.length === 0 || !hasToken}
            title={busyMsg || undefined}
            onClick={() => void handleAtomicCommitPush()}
          >
            {busyMsg ? (
              <>
                <Loader2 size={14} className="spin" style={{ flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  正在原子提交 {stagedModifiedList.length} 个文件…
                </span>
              </>
            ) : !hasToken ? (
              <>
                <CloudUpload size={14} style={{ flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  请先连接 GitHub 令牌
                </span>
              </>
            ) : (
              <>
                <CloudUpload size={14} style={{ flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  打包提交 {stagedModifiedList.length} 个源码文件并触发云编译
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
