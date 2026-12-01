import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Code2,
  Gift,
  Heart,
  MessageSquarePlus,
  Package,
  Save,
  Search,
  Sparkles,
  Swords,
  X,
} from 'lucide-react';
import { findUnsupportedGbaChars, sanitizeGbaDialogueLines } from '../rom/chineseCharmap';
import type { EditableMapState, RhhItemOption, SpeciesEntry } from '../rom/types';

interface ScriptEditorModalProps {
  map: EditableMapState;
  npcIndex: number | null; // null = edit whole map scripts.inc
  speciesList: SpeciesEntry[];
  itemsList: RhhItemOption[];
  onSaveScript: (params: {
    newScriptsInc: string;
    npcIndex: number | null;
    newScriptSymbol?: string;
  }) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

/**
 * Finds the line range `[startIdx, endIdx]` of a given label (`MyLabel:` or `MyLabel::`) inside `scripts.inc`.
 */
function findLabelLineRange(
  lines: string[],
  label: string
): { start: number; end: number } | null {
  if (!label || label === '0x0' || label === 'NULL') return null;
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const startRe = new RegExp(`^${escaped}::?\\s*$`);
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (startRe.test(lines[i].trim())) {
      start = i;
      break;
    }
  }
  if (start < 0) return null;
  // Advance until next top-level label that isn't a local `_Text_` label of this script
  let end = lines.length - 1;
  for (let i = start + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (/^[A-Za-z0-9_]+::?\s*$/.test(t)) {
      end = i - 1;
      break;
    }
  }
  return { start, end };
}

export const ScriptEditorModal: React.FC<ScriptEditorModalProps> = ({
  map,
  npcIndex,
  speciesList,
  itemsList,
  onSaveScript,
  onNotify,
  onClose,
}) => {
  const npc = npcIndex !== null ? map.objectEvents[npcIndex] : null;
  const initialSymbol =
    npc?.scriptSymbol && npc.scriptSymbol !== '0x0'
      ? npc.scriptSymbol
      : npcIndex !== null
        ? `${map.name}_EventScript_CustomNpc${npcIndex + 1}`
        : '';

  const [scriptSymbol, setScriptSymbol] = useState<string>(initialSymbol);
  const [fullText, setFullText] = useState<string>(map.scriptsInc || `${map.name}_MapScripts::\n\t.byte 0\n`);
  const [mode, setMode] = useState<'focus' | 'full'>(npcIndex !== null ? 'focus' : 'full');

  // Quick-insert helper states
  const [msgText, setMsgText] = useState<string>('Hello! Welcome to my custom Hoenn!');
  const [giftSearch, setGiftSearch] = useState<string>('');
  const [giftSpecies, setGiftSpecies] = useState<string>('SPECIES_PIKACHU');
  const [giftLevel, setGiftLevel] = useState<number>(10);
  const [giftItem, setGiftItem] = useState<string>('ITEM_MASTER_BALL');
  const [giftItemQty, setGiftItemQty] = useState<number>(5);

  const filteredSpecies = useMemo(() => {
    const q = giftSearch.trim().toLowerCase();
    if (!q) return speciesList.slice(0, 60);
    return speciesList
      .filter(
        (s) =>
          s.cn.toLowerCase().includes(q) ||
          s.en.toLowerCase().includes(q) ||
          s.macro.toLowerCase().includes(q) ||
          String(s.id) === q
      )
      .slice(0, 60);
  }, [speciesList, giftSearch]);

  const effectiveGiftSpecies = useMemo(() => {
    if (filteredSpecies.length === 0) return giftSpecies;
    return filteredSpecies.some((s) => s.macro === giftSpecies)
      ? giftSpecies
      : filteredSpecies[0].macro;
  }, [filteredSpecies, giftSpecies]);

  const lines = useMemo(() => fullText.split(/\r?\n/), [fullText]);
  const focusRange = useMemo(
    () => findLabelLineRange(lines, scriptSymbol.trim()),
    [lines, scriptSymbol]
  );

  const focusBlockText = useMemo(() => {
    if (!focusRange) return '';
    return lines.slice(focusRange.start, focusRange.end + 1).join('\n');
  }, [lines, focusRange]);

  const updateFocusBlock = (nextBlock: string) => {
    if (!focusRange) {
      setFullText((prev) => `${prev.trimEnd()}\n\n${nextBlock.trim()}\n`);
      return;
    }
    const nextLines = [
      ...lines.slice(0, focusRange.start),
      ...nextBlock.split(/\r?\n/),
      ...lines.slice(focusRange.end + 1),
    ];
    setFullText(nextLines.join('\n'));
  };

  const ensureScriptSkeleton = () => {
    const sym = scriptSymbol.trim();
    if (!sym || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(sym)) {
      onNotify('脚本函数名只能包含英文字母、数字和下划线！');
      return;
    }
    if (findLabelLineRange(lines, sym)) {
      onNotify(`脚本函数 ${sym} 已存在！`);
      return;
    }
    const textLabel = `${sym}_Text`;
    const skeleton = [
      `${sym}::`,
      `\tlock`,
      `\tfaceplayer`,
      `\tmsgbox ${textLabel}, MSGBOX_DEFAULT`,
      `\trelease`,
      `\tend`,
      ``,
      `${textLabel}:`,
      `\t.string "Hello! I am a custom NPC.$"`,
    ].join('\n');
    setFullText((prev) => `${prev.trimEnd()}\n\n${skeleton}\n`);
    onNotify(`已为该 NPC 自动生成脚本函数 ${sym}！`);
  };

  const insertSnippet = (kind: 'msg' | 'givemon' | 'giveitem' | 'heal' | 'battle' | 'flag') => {
    const sym = (scriptSymbol.trim() || `${map.name}_EventScript_Custom`).replace(/[^A-Za-z0-9_]/g, '');
    const uniq = Math.floor(Math.random() * 900 + 100);
    let bodyCmd = '';
    let extraTextDef = '';

    if (kind === 'msg') {
      const formattedLines = sanitizeGbaDialogueLines(msgText, '你好！欢迎来到未白镇！', 32, 8);
      const lbl = `${sym}_Msg_${uniq}`;
      bodyCmd = `\tmsgbox ${lbl}, MSGBOX_DEFAULT`;
      extraTextDef = `\n${lbl}:\n${formattedLines}\n`;
    } else if (kind === 'givemon') {
      const lv = Math.max(1, Math.min(100, giftLevel || 5));
      bodyCmd = `\tgivemon ${effectiveGiftSpecies}, ${lv}\n\tplayfanfare MUS_OBTAIN_ITEM\n\twaitfanfare`;
    } else if (kind === 'giveitem') {
      const qty = Math.max(1, Math.min(99, giftItemQty || 1));
      bodyCmd = `\tgiveitem ${giftItem}, ${qty}`;
    } else if (kind === 'heal') {
      bodyCmd = `\tspecial HealPlayerParty\n\tplayfanfare MUS_HEAL\n\twaitfanfare`;
    } else if (kind === 'battle') {
      const introLbl = `${sym}_Intro_${uniq}`;
      const defeatLbl = `${sym}_Defeat_${uniq}`;
      bodyCmd = `\ttrainerbattle_single TRAINER_CALVIN_1, ${introLbl}, ${defeatLbl}`;
      extraTextDef = `\n${introLbl}:\n\t.string "Let us battle!$"\n\n${defeatLbl}:\n\t.string "Whoa, you are strong!$"\n`;
    } else if (kind === 'flag') {
      const doneLbl = `${sym}_Done_${uniq}`;
      bodyCmd = `\tgoto_if_set FLAG_UNUSED_0x265, ${doneLbl}\n\tsetflag FLAG_UNUSED_0x265`;
      extraTextDef = `\n${doneLbl}:\n\trelease\n\tend\n`;
    }

    // If current label exists, inject right before `release` or `end` inside the block!
    const range = findLabelLineRange(lines, sym);
    if (range) {
      let insertAt = range.end + 1;
      for (let i = range.start + 1; i <= range.end; i++) {
        const trimmed = lines[i].trim();
        if (trimmed === 'release' || trimmed === 'releaseall' || trimmed === 'end') {
          insertAt = i;
          break;
        }
      }
      const nextLines = [
        ...lines.slice(0, insertAt),
        ...bodyCmd.split('\n'),
        ...lines.slice(insertAt),
      ];
      setFullText(nextLines.join('\n') + (extraTextDef ? `\n${extraTextDef}` : ''));
    } else {
      const fullBlock = [
        `${sym}::`,
        `\tlock`,
        `\tfaceplayer`,
        bodyCmd,
        `\trelease`,
        `\tend`,
        extraTextDef,
      ].join('\n');
      setFullText((prev) => `${prev.trimEnd()}\n\n${fullBlock.trim()}\n`);
    }
    onNotify('已将标准 RHH 反编译脚本积木插入到当前脚本中！');
  };

  const origNpcScriptSym = npc?.scriptSymbol;
  // Pre-save syntax lint checks
  const warnings = useMemo(() => {
    const out: string[] = [];
    const sym = scriptSymbol.trim();
    const isExternal =
      sym === origNpcScriptSym ||
      sym.startsWith('Common_EventScript_') ||
      sym.startsWith('EventScript_');
    if (npcIndex !== null && sym && sym !== '0x0') {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(sym)) {
        out.push('脚本符号名只能使用英文字母、数字和下划线。');
      } else if (!findLabelLineRange(lines, sym) && !isExternal) {
        out.push(`当前 scripts.inc 中未找到入口标签 "${sym}::"，请点击「自动生成该脚本骨架」或检查拼写！`);
      }
    }
    // Check unclosed .string lines
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim();
      if (t.startsWith('.string ')) {
        const quoteCount = (t.match(/"/g) || []).length;
        if (quoteCount < 2) {
          out.push(`第 ${i + 1} 行 .string 缺少闭合双引号`);
          break;
        }
      }
    }
    return out;
  }, [lines, scriptSymbol, npcIndex, origNpcScriptSym]);

  const handleSave = () => {
    const sym = scriptSymbol.trim();
    const isExternal =
      sym === origNpcScriptSym ||
      sym.startsWith('Common_EventScript_') ||
      sym.startsWith('EventScript_');
    if (npcIndex !== null && sym && sym !== '0x0') {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(sym)) {
        onNotify('脚本符号名不合法，请修改后再保存！');
        return;
      }
      if (!findLabelLineRange(lines, sym) && !isExternal) {
        onNotify(`scripts.inc 中尚未定义 "${sym}::"，请先点「自动生成该脚本骨架」或插入一条积木再保存！`);
        return;
      }
    }
    onSaveScript({
      newScriptsInc: fullText,
      npcIndex,
      newScriptSymbol: npcIndex !== null ? sym || '0x0' : undefined,
    });
    onClose();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-window"
        style={{ width: 'min(960px, 100%)', maxHeight: '94vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-head" style={{ height: 44, padding: '0 14px' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-primary)', fontSize: 13.5 }}>
            <Code2 size={16} color="var(--accent-jade-bright)" />
            反编译脚本源码编辑器 · data/maps/{map.name}/scripts.inc
          </span>
          <button className="btn btn-sm btn-icon" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        {/* NPC Symbol Binding & View Switcher */}
        <div
          style={{
            padding: '8px 14px',
            background: 'var(--bg-rail)',
            borderBottom: '1px solid var(--border-default)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          {npcIndex !== null ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, minWidth: 240 }}>
              <span className="badge">NPC #{npcIndex + 1} 脚本符号:</span>
              <input
                className="input mono"
                style={{ maxWidth: 320, height: 28 }}
                value={scriptSymbol}
                onChange={(e) => setScriptSymbol(e.target.value)}
                placeholder="例如 LittlerootTown_EventScript_MyNpc"
              />
              {!focusRange && (
                <button className="btn btn-sm btn-amber" onClick={ensureScriptSkeleton}>
                  <Sparkles size={12} /> 自动生成该脚本骨架
                </button>
              )}
            </div>
          ) : (
            <span className="badge">正在编辑整张地图脚本 ({lines.length} 行)</span>
          )}

          <div style={{ display: 'flex', gap: 6 }}>
            {npcIndex !== null && (
              <>
                <button
                  className={`btn btn-sm ${mode === 'focus' ? 'active' : ''}`}
                  onClick={() => setMode('focus')}
                >
                  聚焦该 NPC 脚本
                </button>
                <button
                  className={`btn btn-sm ${mode === 'full' ? 'active' : ''}`}
                  onClick={() => setMode('full')}
                >
                  整图 scripts.inc ({lines.length}行)
                </button>
              </>
            )}
            <button className="btn btn-sm btn-primary" onClick={handleSave}>
              <Save size={13} /> 保存到反编译工程 (可撤销)
            </button>
          </div>
        </div>

        <div className="panel-body" style={{ padding: 12, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 12 }}>
          {/* LEFT: QUICK VISUAL SCRIPT BLOCKS */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="card-box">
              <div style={{ fontWeight: 600, fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Sparkles size={14} color="var(--accent-amber)" />
                一键插入常用 RHH 脚本积木
              </div>

              {/* 1. Dialogue */}
              <div>
                <label className="field-lbl">💬 对话文本（🈶 支持简体中文与英文，自动换行翻页）</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="input mono"
                    value={msgText}
                    onChange={(e) => setMsgText(e.target.value)}
                    placeholder="你好！欢迎来到未白镇！"
                  />
                  <button className="btn btn-sm" onClick={() => insertSnippet('msg')}>
                    <MessageSquarePlus size={13} /> 插入对话
                  </button>
                </div>
                {findUnsupportedGbaChars(msgText).length > 0 && (
                  <div style={{ fontSize: 10.5, color: 'var(--accent-amber)', marginTop: 2 }}>
                    ⚠️ 以下字符暂不在 4006 字库中：{findUnsupportedGbaChars(msgText).slice(0, 8).join(' ')}
                  </div>
                )}
              </div>

              {/* 2. Give Pokemon */}
              <div>
                <label className="field-lbl">🎁 赠送任意宝可梦 (支持中文搜 1～9 世代)</label>
                <div style={{ position: 'relative', marginBottom: 4 }}>
                  <Search size={12} style={{ position: 'absolute', left: 8, top: 9, color: 'var(--text-muted)' }} />
                  <input
                    className="input"
                    style={{ paddingLeft: 24, height: 28 }}
                    placeholder="搜中文或英文 (如: 皮卡丘 / 烈空坐 / 新叶喵)"
                    value={giftSearch}
                    onChange={(e) => setGiftSearch(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <select
                    className="select mono"
                    style={{ flex: 1 }}
                    value={effectiveGiftSpecies}
                    onChange={(e) => setGiftSpecies(e.target.value)}
                  >
                    {filteredSpecies.map((sp) => (
                      <option key={sp.macro} value={sp.macro}>
                        #{sp.id} {sp.cn} · {sp.en}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    className="input mono"
                    style={{ width: 64 }}
                    min={1}
                    max={100}
                    value={giftLevel}
                    onChange={(e) => setGiftLevel(parseInt(e.target.value, 10) || 5)}
                    title="等级"
                  />
                  <button className="btn btn-sm btn-primary" onClick={() => insertSnippet('givemon')}>
                    <Gift size={13} /> 送精灵
                  </button>
                </div>
              </div>

              {/* 3. Give Item */}
              <div>
                <label className="field-lbl">🎒 赠送道具</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <select
                    className="select"
                    style={{ flex: 1 }}
                    value={giftItem}
                    onChange={(e) => setGiftItem(e.target.value)}
                  >
                    {(itemsList.length > 0
                      ? itemsList
                      : [
                          { id: 4, name: 'ITEM_MASTER_BALL', cn: '大师球' },
                          { id: 102, name: 'ITEM_RARE_CANDY', cn: '神奇糖果' },
                        ]
                    ).map((it) => (
                      <option key={it.name} value={it.name}>
                        {it.cn} ({it.name.replace('ITEM_', '')})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    className="input mono"
                    style={{ width: 58 }}
                    min={1}
                    max={99}
                    value={giftItemQty}
                    onChange={(e) => setGiftItemQty(parseInt(e.target.value, 10) || 1)}
                  />
                  <button className="btn btn-sm" onClick={() => insertSnippet('giveitem')}>
                    <Package size={13} /> 送道具
                  </button>
                </div>
              </div>

              {/* 4. Quick Action Row */}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button className="btn btn-sm" onClick={() => insertSnippet('heal')}>
                  <Heart size={12} /> 回复全队体力
                </button>
                <button className="btn btn-sm" onClick={() => insertSnippet('battle')}>
                  <Swords size={12} /> 插入训练家对战
                </button>
                <button className="btn btn-sm" onClick={() => insertSnippet('flag')}>
                  🚩 Flag 一次性开关
                </button>
              </div>
            </div>

            {warnings.length > 0 ? (
              <div
                style={{
                  padding: 10,
                  borderRadius: 6,
                  background: 'var(--accent-amber-soft)',
                  border: '1px solid hsla(38, 92%, 56%, 0.45)',
                  color: 'var(--accent-amber)',
                  fontSize: 12,
                }}
              >
                <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
                  <AlertTriangle size={13} /> 编译前语法提示：
                </div>
                {warnings.map((w, i) => (
                  <div key={i}>• {w}</div>
                ))}
              </div>
            ) : (
              <div
                style={{
                  padding: 10,
                  borderRadius: 6,
                  background: 'var(--bg-active)',
                  border: '1px solid hsla(156, 68%, 48%, 0.35)',
                  color: 'var(--accent-jade-bright)',
                  fontSize: 12,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <CheckCircle2 size={14} /> 脚本入口标签与格式检查通过，可直接参与云端合体编译！
              </div>
            )}
          </div>

          {/* RIGHT: SOURCE CODE TEXTAREA */}
          <div className="card-box" style={{ minHeight: 340 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
              <span style={{ fontWeight: 600 }}>
                {mode === 'focus' && focusRange
                  ? `当前定位: ${scriptSymbol} (第 ${focusRange.start + 1}..${focusRange.end + 1} 行)`
                  : mode === 'focus'
                    ? `尚未在 scripts.inc 找到 ${scriptSymbol}，点左侧「自动生成骨架」或切到整图编辑`
                    : `完整文件: data/maps/${map.name}/scripts.inc`}
              </span>
              <span className="badge">RHH 汇编脚本</span>
            </div>
            <textarea
              className="input mono"
              spellCheck={false}
              style={{
                flex: 1,
                minHeight: 300,
                height: '100%',
                padding: 10,
                resize: 'vertical',
                lineHeight: 1.55,
                fontSize: 12,
                whiteSpace: 'pre',
                overflowWrap: 'normal',
                overflowX: 'auto',
              }}
              value={mode === 'focus' && focusRange ? focusBlockText : fullText}
              onChange={(e) => {
                if (mode === 'focus' && focusRange) {
                  updateFocusBlock(e.target.value);
                } else {
                  setFullText(e.target.value);
                }
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
