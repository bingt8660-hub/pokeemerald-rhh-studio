import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Palette,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react';
import { b64ToUint8 } from '../rom/globalBackup';
import { getMovementCnLabel, getObjGfxCnLabel } from '../rom/i18nCn';
import type { RhhRomEngine } from '../rom/rhhRomEngine';
import {
  extractNpcScriptDetails,
  updateDialogueLabelInScriptsInc,
} from '../rom/scriptDialogue';
import { extractStripFrame, renderIndexedToRgba } from '../rom/spriteCodec';
import { findLocalIdReferencesInScript } from '../rom/studioPatchBuilder';
import type {
  DialoguePortraitEntry,
  EditableMapState,
  ObjectEventData,
  RgbColor,
  RhhManifest,
  SpeciesEntry,
} from '../rom/types';

export interface SelectedNpcInspectorProps {
  engine: RhhRomEngine;
  manifest: RhhManifest;
  map: EditableMapState;
  npcIndex: number;
  speciesList: SpeciesEntry[];
  spriteRevision: number;
  dialoguePortraits?: Record<number, DialoguePortraitEntry>;
  onApplyMapMutation: (description: string, mutator: (draft: EditableMapState) => void) => void;
  onSelectNpcIndex: (idx: number | null) => void;
  onOpenScriptEditor: (npcIdx: number) => void;
  onOpenNpcArtStudio: (graphicsId: number) => void;
  onOpenPokemonArtStudio: (speciesId: number) => void;
  onOpenNpcPortraitWorkshop?: (npcIndex: number) => void;
  onNotify: (msg: string) => void;
}

export const SelectedNpcInspector: React.FC<SelectedNpcInspectorProps> = ({
  engine,
  manifest,
  map,
  npcIndex,
  speciesList,
  spriteRevision,
  dialoguePortraits,
  onApplyMapMutation,
  onSelectNpcIndex,
  onOpenScriptEditor,
  onOpenNpcArtStudio,
  onOpenPokemonArtStudio,
  onOpenNpcPortraitWorkshop,
  onNotify,
}) => {
  const ev: ObjectEventData | undefined = map.objectEvents[npcIndex];
  const [animTick, setAnimTick] = useState<number>(0);
  const [showScriptCode, setShowScriptCode] = useState<boolean>(true);
  const [editedDialogues, setEditedDialogues] = useState<Record<string, string>>({});
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const portraitCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const scriptDetails = useMemo(
    () => extractNpcScriptDetails(map.scriptsInc, ev?.scriptSymbol),
    [map.scriptsInc, ev?.scriptSymbol]
  );

  // Animate selected NPC walking preview
  useEffect(() => {
    const timer = window.setInterval(() => setAnimTick((t) => (t + 1) % 4), 260);
    return () => window.clearInterval(timer);
  }, []);

  const isStaticMon = ev ? (ev.graphicsId & 0x4000) !== 0 : false;
  const staticMonSpeciesId = ev && isStaticMon ? ev.graphicsId & 0x0fff : 0;

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !ev) return;
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, 64, 64);

    if (isStaticMon) {
      const set = engine.readPokemonSpriteSet(staticMonSpeciesId, `SPECIES_${staticMonSpeciesId}`);
      if (set?.overworld) {
        const ow = set.overworld;
        const fIdx = animTick % Math.min(2, ow.frameCount);
        const fPix = extractStripFrame(ow.pixels, ow.width, ow.frameWidth, ow.frameHeight, fIdx, false);
        const pal = ev.graphicsId & 0x2000 ? ow.shinyPal : ow.normalPal;
        const rgba = renderIndexedToRgba(fPix, ow.frameWidth, ow.frameHeight, pal);
        const tmp = document.createElement('canvas');
        tmp.width = ow.frameWidth;
        tmp.height = ow.frameHeight;
        tmp.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(rgba), ow.frameWidth, ow.frameHeight), 0, 0);
        const scale = Math.min(60 / ow.frameWidth, 60 / ow.frameHeight, 2);
        const dw = ow.frameWidth * scale;
        const dh = ow.frameHeight * scale;
        ctx.drawImage(tmp, (64 - dw) / 2, 62 - dh, dw, dh);
      }
      return;
    }

    const sheet = engine.readNpcSpriteSheet(ev.graphicsId);
    const cycle = [0, 3, 0, 4];
    const fIdx = sheet.frameCount >= 9 ? cycle[animTick % 4] : 0;
    const fPix = extractStripFrame(
      sheet.pixels,
      sheet.width,
      sheet.frameWidth,
      sheet.frameHeight,
      Math.min(fIdx, sheet.frameCount - 1),
      false
    );
    const rgba = renderIndexedToRgba(fPix, sheet.frameWidth, sheet.frameHeight, sheet.palette);
    const tmp = document.createElement('canvas');
    tmp.width = sheet.frameWidth;
    tmp.height = sheet.frameHeight;
    tmp.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(rgba), tmp.width, tmp.height), 0, 0);
    const scale = Math.min(56 / sheet.frameWidth, 60 / sheet.frameHeight, 2);
    const dw = sheet.frameWidth * scale;
    const dh = sheet.frameHeight * scale;
    ctx.drawImage(tmp, (64 - dw) / 2, 62 - dh, dw, dh);
  }, [engine, ev, animTick, isStaticMon, staticMonSpeciesId, spriteRevision]);

  const gfxOptions = useMemo(() => {
    const custom: { id: number; name: string }[] = [];
    const customIds = new Set<number>();
    for (let s = 1; s <= 16; s++) {
      const id = engine.getCustomNpcSlotId(s);
      customIds.add(id);
      custom.push({ id, name: `OBJ_EVENT_GFX_STUDIO_CUSTOM_${s}` });
    }
    const vanilla = manifest.constants.objectGfx.filter(
      (g) => !customIds.has(g.id) && !g.name.includes('STUDIO_CUSTOM_')
    );
    return [...custom, ...vanilla];
  }, [engine, manifest]);

  const mapGroup = map.group;
  const mapNum = map.num;
  const evLocalId = ev ? ev.localId || npcIndex + 1 : null;
  const evGraphicsId = ev ? ev.graphicsId : null;

  // v7.1: Resolve active borderless dialogue portrait & nameplate strictly matching C engine priority:
  // Priority 1 = exact single NPC (mapGroup, mapNum, localId); Priority 2 = global graphicsId fallback.
  const resolvedPortrait = useMemo<{
    entry: DialoguePortraitEntry;
    matchKind: 'exact' | 'graphics';
  } | null>(() => {
    if (evLocalId === null || evGraphicsId === null || !dialoguePortraits) return null;
    const enabledEntries = Object.values(dialoguePortraits)
      .filter((p): p is DialoguePortraitEntry => Boolean(p && p.enabled))
      .sort((a, b) => a.slotId - b.slotId);

    let matchedEntry: DialoguePortraitEntry | null = null;
    let matchKind: 'exact' | 'graphics' = 'exact';

    // 1. Exact single-NPC match on this map
    for (const p of enabledEntries) {
      if (
        typeof p.boundMapGroup === 'number' &&
        typeof p.boundMapNum === 'number' &&
        typeof p.boundLocalId === 'number' &&
        p.boundMapGroup === mapGroup &&
        p.boundMapNum === mapNum &&
        p.boundLocalId === evLocalId
      ) {
        matchedEntry = p;
        matchKind = 'exact';
        break;
      }
    }

    // 2. Global NPC graphics fallback (skip slots scoped to an exact map NPC)
    if (!matchedEntry) {
      const evGfxMacro = gfxOptions.find((g) => g.id === evGraphicsId)?.name;
      for (const p of enabledEntries) {
        if (p.boundMapGroup != null || p.boundMapNum != null || p.boundLocalId != null) {
          continue;
        }
        if (
          p.boundGraphicsId !== null &&
          (p.boundGraphicsId === evGraphicsId ||
            (Boolean(evGfxMacro) && p.boundGraphicsMacro === evGfxMacro))
        ) {
          matchedEntry = p;
          matchKind = 'graphics';
          break;
        }
      }
    }

    return matchedEntry ? { entry: matchedEntry, matchKind } : null;
  }, [dialoguePortraits, evLocalId, evGraphicsId, gfxOptions, mapGroup, mapNum]);

  const portraitBitmap = useMemo<{ pixels: Uint8Array; palette: RgbColor[] } | null>(() => {
    const entry = resolvedPortrait?.entry;
    if (!entry?.hasPortrait || !entry.pixelsBase64 || !entry.palette || entry.palette.length === 0) {
      return null;
    }
    try {
      const pixels = b64ToUint8(entry.pixelsBase64);
      if (pixels.length !== 64 * 64) return null;
      const palette: RgbColor[] = Array.from({ length: 16 }, (_, i) => {
        const c = entry.palette?.[i] || (i === 0 ? [115, 197, 164] : [0, 0, 0]);
        return [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0] as RgbColor;
      });
      return { pixels, palette };
    } catch {
      return null;
    }
  }, [resolvedPortrait]);

  useEffect(() => {
    const canvas = portraitCanvasRef.current;
    if (!canvas || !portraitBitmap || !resolvedPortrait) return;
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, 64, 64);
    const rgba = renderIndexedToRgba(portraitBitmap.pixels, 64, 64, portraitBitmap.palette, {
      flipX: Boolean(resolvedPortrait.entry.hFlip),
      showBgColor: false,
    });
    ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), 64, 64), 0, 0);
  }, [portraitBitmap, resolvedPortrait]);

  const speciesByMacro = useMemo(() => {
    const m = new Map<string, SpeciesEntry>();
    for (const s of speciesList) m.set(s.macro, s);
    return m;
  }, [speciesList]);

  const speciesById = useMemo(() => {
    const m = new Map<number, SpeciesEntry>();
    for (const s of speciesList) m.set(s.id, s);
    return m;
  }, [speciesList]);

  if (!ev) return null;

  const localIdRefs = findLocalIdReferencesInScript(map.scriptsInc || '', ev.localIdSymbol);
  const staticMonEntry = isStaticMon ? speciesById.get(staticMonSpeciesId) : undefined;
  const dialogueScopeKey = `${map.key}:${npcIndex}:${ev.scriptSymbol || ''}`;

  const handleSaveDialogue = (label: string, originalText: string) => {
    const k = `${dialogueScopeKey}:${label}`;
    const newText = editedDialogues[k] ?? originalText;
    if (!map.scriptsInc) return;
    const updatedScripts = updateDialogueLabelInScriptsInc(map.scriptsInc, label, newText);
    if (updatedScripts === map.scriptsInc) {
      onNotify('对话内容没有变化');
      return;
    }
    setEditedDialogues((prev) => {
      const next = { ...prev };
      delete next[k];
      return next;
    });
    onApplyMapMutation(`修改 NPC #${npcIndex + 1} 对话 (${label})`, (draft) => {
      draft.scriptsInc = updatedScripts;
      draft.scriptsDirty = true;
    });
    onNotify('✅ 已保存对话修改到 scripts.inc（支持撤销，点「源码合体」即编译进 ROM！）');
  };

  const handleDuplicateNpc = () => {
    const nextIdx = map.objectEvents.length;
    let suffix = nextIdx + 1;
    const upperMap = map.name.toUpperCase();
    while (map.objectEvents.some((o) => o.localIdSymbol === `LOCALID_${upperMap}_COPY_${suffix}`)) {
      suffix++;
    }
    onApplyMapMutation(`复制 NPC #${npcIndex + 1}`, (draft) => {
      draft.objectEvents.push({
        ...ev,
        origIndex: undefined,
        localId: draft.objectEvents.length + 1,
        x: Math.min(draft.width - 1, ev.x + 1),
        y: ev.y,
        localIdSymbol: `LOCALID_${upperMap}_COPY_${suffix}`,
      });
    });
    onSelectNpcIndex(nextIdx);
    onNotify(`已复制生成 NPC #${nextIdx + 1}，可在地图上拖动位置！`);
  };

  const referencedSpeciesEntries = scriptDetails.referencedSpeciesMacros
    .map((macro) => speciesByMacro.get(macro))
    .filter((x): x is SpeciesEntry => Boolean(x));

  return (
    <div className="card-box" style={{ gap: 10 }}>
      {/* Top Row: Live Sprite Preview + Title + Duplicate / Delete */}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <div
          style={{
            width: 66,
            height: 66,
            borderRadius: 8,
            background: 'repeating-conic-gradient(#1f2b27 0% 25%, #16201d 0% 50%) 50% / 10px 10px',
            border: '1px solid var(--border-strong)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <canvas ref={previewCanvasRef} className="pixelated" />
        </div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
            <span style={{ fontWeight: 700, fontSize: 13 }}>
              NPC #{npcIndex + 1} ({ev.x}, {ev.y})
            </span>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                className="btn btn-sm btn-icon"
                onClick={handleDuplicateNpc}
                title="复制这个 NPC"
              >
                <Copy size={12} />
              </button>
              <button
                className="btn btn-sm btn-danger btn-icon"
                id="btn-delete-selected-npc"
                onClick={() => {
                  onApplyMapMutation(`删除 NPC #${npcIndex + 1}`, (d) => {
                    d.objectEvents.splice(npcIndex, 1);
                  });
                  onSelectNpcIndex(null);
                  onNotify(`已删除 NPC #${npcIndex + 1}（同步生效于 ROM 与反编译 map.json，支持撤销！）`);
                }}
                title="删除此 NPC"
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>

          {/* 1-Tap Jump to Art Studio for this exact NPC or Static Pokémon! */}
          <button
            className="btn btn-sm btn-amber"
            id="btn-edit-selected-npc-art"
            style={{ width: '100%', justifyContent: 'center' }}
            onClick={() => {
              if (isStaticMon) {
                onOpenPokemonArtStudio(staticMonSpeciesId);
              } else {
                onOpenNpcArtStudio(ev.graphicsId);
              }
            }}
          >
            <Palette size={13} />
            {isStaticMon
              ? `精修「${staticMonEntry?.cn || `#${staticMonSpeciesId}`}」贴图/跟随图`
              : '精修 / 替换此人四向行走图'}
          </button>
        </div>
      </div>

      {/* v7.1: Borderless Dialogue Portrait & Speaker Nameplate Card */}
      <div
        style={{
          padding: 9,
          borderRadius: 8,
          background: resolvedPortrait
            ? resolvedPortrait.matchKind === 'exact'
              ? 'linear-gradient(135deg, hsla(162, 34%, 13%, 0.96), hsla(176, 26%, 10%, 0.96))'
              : 'linear-gradient(135deg, hsla(199, 28%, 13%, 0.94), hsla(176, 20%, 10%, 0.94))'
            : 'var(--bg-input)',
          border: resolvedPortrait
            ? resolvedPortrait.matchKind === 'exact'
              ? '1px solid hsla(156, 74%, 52%, 0.45)'
              : '1px solid hsla(199, 86%, 58%, 0.38)'
            : '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 6,
            flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>
            🎭 对话框无边框头像 &amp; 姓名牌
          </span>
          {resolvedPortrait && (
            <span
              className="badge"
              style={{
                color:
                  resolvedPortrait.matchKind === 'exact'
                    ? 'var(--accent-jade-bright)'
                    : 'var(--accent-sky)',
                borderColor:
                  resolvedPortrait.matchKind === 'exact'
                    ? 'hsla(156, 74%, 52%, 0.45)'
                    : 'hsla(199, 86%, 58%, 0.42)',
              }}
            >
              槽位 #{resolvedPortrait.entry.slotId}
            </span>
          )}
        </div>

        {resolvedPortrait ? (
          <>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              {/* Borderless 56x56 Portrait Canvas on Transparent Checkerboard */}
              <div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 7,
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundImage:
                    'linear-gradient(45deg, rgba(255,255,255,0.06) 25%, transparent 25%), linear-gradient(-45deg, rgba(255,255,255,0.06) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.06) 75%), linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.06) 75%)',
                  backgroundSize: '10px 10px',
                  backgroundPosition: '0 0, 0 5px, 5px -5px, -5px 0px',
                  border: '1px solid var(--border-default)',
                }}
              >
                {portraitBitmap ? (
                  <canvas
                    ref={portraitCanvasRef}
                    className="pixelated"
                    style={{ width: 54, height: 54, display: 'block' }}
                  />
                ) : (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 2,
                      color: 'var(--accent-jade-bright)',
                    }}
                  >
                    <Tag size={18} />
                    <span style={{ fontSize: 9.5, fontWeight: 600 }}>仅姓名牌</span>
                  </div>
                )}
              </div>

              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                }}
              >
                {/* Speaker Nameplate Badge */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                  <span
                    className="badge"
                    style={{
                      fontSize: 11.5,
                      fontWeight: 700,
                      padding: '2px 7px',
                      color: resolvedPortrait.entry.speakerName.trim()
                        ? 'var(--text-primary)'
                        : 'var(--text-muted)',
                      background: 'var(--bg-elevated)',
                      borderColor: 'var(--border-strong)',
                      maxWidth: '100%',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    🏷️ {resolvedPortrait.entry.speakerName.trim() || '未填姓名（仅立绘）'}
                  </span>
                </div>

                {/* Scope + Side Direction Badges */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                  <span
                    className="badge"
                    style={{
                      fontSize: 10.5,
                      color:
                        resolvedPortrait.matchKind === 'exact'
                          ? '#4ef5a8'
                          : 'var(--accent-sky)',
                      background:
                        resolvedPortrait.matchKind === 'exact'
                          ? 'hsla(156, 74%, 42%, 0.22)'
                          : 'hsla(199, 86%, 58%, 0.16)',
                      borderColor:
                        resolvedPortrait.matchKind === 'exact'
                          ? 'hsla(156, 74%, 52%, 0.45)'
                          : 'hsla(199, 86%, 58%, 0.4)',
                    }}
                  >
                    {resolvedPortrait.matchKind === 'exact'
                      ? '🎯 本图此 NPC 专属'
                      : '🌐 外观全图共享'}
                  </span>
                  <span className="badge" style={{ fontSize: 10.5 }}>
                    {resolvedPortrait.entry.side === 'right' ? '➡️ 右侧弹出' : '⬅️ 左侧弹出'}
                  </span>
                </div>
              </div>
            </div>

            {resolvedPortrait.matchKind === 'graphics' && onOpenNpcPortraitWorkshop && (
              <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                💡 当前命中按外观全图共享槽位 — 点击下方可为此 NPC 单独覆盖专属头像！
              </div>
            )}

            {onOpenNpcPortraitWorkshop && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                id="btn-edit-selected-npc-portrait"
                style={{
                  width: '100%',
                  justifyContent: 'center',
                  height: 'auto',
                  minHeight: 29,
                  padding: '5px 8px',
                  whiteSpace: 'normal',
                }}
                onClick={() => onOpenNpcPortraitWorkshop(npcIndex)}
              >
                <Sparkles size={13} /> ✨ 编辑此 NPC 头像 / 姓名牌
              </button>
            )}
          </>
        ) : (
          <>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', lineHeight: 1.45 }}>
              此 NPC 尚未绑定对话框头像 / 姓名牌（对话时仅显示原生文字框）
            </div>
            {onOpenNpcPortraitWorkshop && (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                id="btn-upload-selected-npc-portrait"
                style={{
                  width: '100%',
                  justifyContent: 'center',
                  height: 'auto',
                  minHeight: 30,
                  padding: '5px 8px',
                  whiteSpace: 'normal',
                }}
                onClick={() => onOpenNpcPortraitWorkshop(npcIndex)}
              >
                <Sparkles size={13} /> 🎭 为此 NPC 上传无边框头像 &amp; 姓名牌
              </button>
            )}
          </>
        )}
      </div>

      {/* Inline Dialogue Quick-Edit Section */}
      <div
        style={{
          padding: 8,
          borderRadius: 7,
          background: 'var(--bg-input)',
          border: '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: 7,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-jade-bright)' }}>
            💬 联动对话与脚本 ({ev.scriptSymbol || '无脚本'})
          </span>
          <button
            className="btn btn-sm"
            style={{ height: 22, fontSize: 11 }}
            onClick={() => setShowScriptCode((v) => !v)}
          >
            {showScriptCode ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            {showScriptCode ? '收起源码' : '看脚本'}
          </button>
        </div>

        {scriptDetails.dialogues.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {scriptDetails.dialogues.map((d) => {
              const draftKey = `${dialogueScopeKey}:${d.label}`;
              const curDraft = editedDialogues[draftKey] ?? d.text;
              const isChanged = curDraft !== d.text;
              return (
                <div key={d.label} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      {d.label}
                    </span>
                    <button
                      className={`btn btn-sm ${isChanged ? 'btn-primary' : ''}`}
                      style={{ height: 22, fontSize: 11, padding: '0 7px' }}
                      disabled={!isChanged}
                      onClick={() => handleSaveDialogue(d.label, d.text)}
                    >
                      <Check size={11} /> 保存对话
                    </button>
                  </div>
                  <textarea
                    className="input"
                    style={{
                      minHeight: 54,
                      height: 'auto',
                      padding: 6,
                      fontSize: 12,
                      lineHeight: 1.45,
                      resize: 'vertical',
                    }}
                    value={curDraft}
                    onChange={(e) =>
                      setEditedDialogues((prev) => ({ ...prev, [draftKey]: e.target.value }))
                    }
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {scriptDetails.found
              ? '该脚本未包含直接的 .string 对话标签（可能是特殊剧情/寻物脚本），可点下方按钮编辑完整源码。'
              : '该 NPC 尚未绑定或未在本图 scripts.inc 中找到对应脚本函数。'}
          </div>
        )}

        {/* Linked Pokémon Art Shortcuts whenever script references SPECIES_*! */}
        {referencedSpeciesEntries.length > 0 && (
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', paddingTop: 2 }}>
            {referencedSpeciesEntries.map((sp) => (
              <button
                key={sp.id}
                className="btn btn-sm btn-amber"
                style={{ height: 24, fontSize: 11.5 }}
                onClick={() => onOpenPokemonArtStudio(sp.id)}
              >
                <Sparkles size={11} /> 编辑脚本里的「{sp.cn}」贴图/小图标 →
              </button>
            ))}
          </div>
        )}

        {/* Collapsible Script Snippet Preview */}
        {showScriptCode && scriptDetails.found && (
          <pre
            className="mono"
            style={{
              margin: 0,
              padding: 7,
              borderRadius: 5,
              background: 'var(--bg-app)',
              border: '1px solid var(--border-subtle)',
              fontSize: 11,
              lineHeight: 1.45,
              color: 'var(--text-secondary)',
              maxHeight: 145,
              overflow: 'auto',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-all',
            }}
          >
            {scriptDetails.blockCode}
          </pre>
        )}

        <button
          className="btn btn-primary"
          id="btn-edit-npc-script"
          style={{ height: 34, width: '100%' }}
          onClick={() => onOpenScriptEditor(npcIndex)}
        >
          <Code2 size={14} /> 展开完整源码编辑器 (改剧情/送精灵/镜头)
        </button>
      </div>

      {/* Local ID Safety Alert */}
      {localIdRefs.length > 0 && (
        <div
          style={{
            padding: 7,
            borderRadius: 6,
            background: 'var(--accent-amber-soft)',
            border: '1px solid hsla(38, 92%, 56%, 0.45)',
            color: 'var(--accent-amber)',
            fontSize: 11.5,
          }}
        >
          <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
            <AlertTriangle size={12} /> 剧情关联提醒：
          </div>
          <div>
            该 NPC 的 <code>{ev.localIdSymbol}</code> 在本图脚本第{' '}
            {localIdRefs.slice(0, 3).map((r) => r.lineNum).join(', ')} 行被引用。如需彻底删除剧情 NPC，建议同时进脚本源码清理对应引用！
          </div>
        </div>
      )}

      {/* Appearance & Movement Controls */}
      <div>
        <label className="field-lbl">
          NPC 外观行走图 {isStaticMon ? `(定点宝可梦：${staticMonEntry?.cn || `#${staticMonSpeciesId}`})` : '(含16个原创独立槽位)'}
        </label>
        <select
          className="select"
          value={isStaticMon ? -1 : ev.graphicsId}
          onChange={(e) => {
            const gid = parseInt(e.target.value, 10);
            if (gid < 0) return;
            onApplyMapMutation('更换 NPC 外观贴图', (d) => {
              d.objectEvents[npcIndex].graphicsId = gid;
            });
          }}
        >
          {isStaticMon && (
            <option value={-1}>
              🐾 宝可梦大地图外观：{staticMonEntry ? `${staticMonEntry.cn} (${staticMonEntry.macro})` : `#${staticMonSpeciesId}`}
              {ev.graphicsId & 0x2000 ? ' [闪光]' : ''}
            </option>
          )}
          {gfxOptions.map((g) => (
            <option key={g.id} value={g.id}>
              {getObjGfxCnLabel(g.id, g.name)}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="field-lbl">朝向与移动方式</label>
        <select
          className="select"
          value={ev.movementType}
          onChange={(e) => {
            const mt = parseInt(e.target.value, 10);
            onApplyMapMutation('修改 NPC 移动方式', (d) => {
              d.objectEvents[npcIndex].movementType = mt;
            });
          }}
        >
          {manifest.constants.movements.map((m) => (
            <option key={m.id} value={m.id}>
              {getMovementCnLabel(m.name)}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="field-lbl">绑定反编译脚本函数名 (map.json script)</label>
        <input
          className="input mono"
          value={ev.scriptSymbol || '0x0'}
          onChange={(e) => {
            const sym = e.target.value;
            onApplyMapMutation('修改 NPC 脚本符号名', (d) => {
              d.objectEvents[npcIndex].scriptSymbol = sym;
            });
          }}
        />
      </div>
    </div>
  );
};
