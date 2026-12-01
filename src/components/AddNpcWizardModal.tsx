import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Gift,
  Heart,
  MessageSquare,
  Package,
  Search,
  Sparkles,
  Swords,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { npcBitmapToCanvas } from '../rom/canvasRenderer';
import { getMovementCnLabel, getObjGfxCnLabel } from '../rom/i18nCn';
import type { RhhRomEngine } from '../rom/rhhRomEngine';
import {
  generateNpcTemplateScript,
  type NpcTemplateKind,
} from '../rom/scriptDialogue';
import {
  decodeImageFileToRgba,
  extractStripFrame,
  importNpcSheetRgba,
  renderIndexedToRgba,
  type NpcImportMode,
} from '../rom/spriteCodec';
import type {
  EditableMapState,
  NpcSpriteSheetData,
  ObjectEventData,
  RhhItemOption,
  RhhManifest,
  SpeciesEntry,
} from '../rom/types';

export interface AddNpcWizardModalProps {
  engine: RhhRomEngine;
  manifest: RhhManifest;
  map: EditableMapState;
  speciesList: SpeciesEntry[];
  itemsList: RhhItemOption[];
  onCreateNpc: (payload: {
    newEvent: ObjectEventData;
    appendedScriptSnippet: string;
    description: string;
    uploadedCustomSheet?: NpcSpriteSheetData;
  }) => void;
  onClose: () => void;
}

const TEMPLATE_CARDS: {
  kind: NpcTemplateKind;
  title: string;
  desc: string;
  icon: React.ReactNode;
  defaultGfxName: string;
}[] = [
  {
    kind: 'talk',
    title: '普通对话 NPC',
    desc: '转身面对主角并弹出对话',
    icon: <MessageSquare size={15} />,
    defaultGfxName: 'OBJ_EVENT_GFX_BOY_1',
  },
  {
    kind: 'givemon',
    title: '赠送宝可梦',
    desc: '对话后赠送任意1~9世代精灵',
    icon: <Sparkles size={15} />,
    defaultGfxName: 'OBJ_EVENT_GFX_PROF_BIRCH',
  },
  {
    kind: 'giveitem',
    title: '赠送道具',
    desc: '对话后赠送大师球/糖果等',
    icon: <Gift size={15} />,
    defaultGfxName: 'OBJ_EVENT_GFX_WOMAN_2',
  },
  {
    kind: 'heal',
    title: '免费治疗护士',
    desc: '一键满血恢复全队体力',
    icon: <Heart size={15} />,
    defaultGfxName: 'OBJ_EVENT_GFX_NURSE',
  },
  {
    kind: 'trainer',
    title: '训练家对战',
    desc: '开战/战败/战后三段对话',
    icon: <Swords size={15} />,
    defaultGfxName: 'OBJ_EVENT_GFX_YOUNGSTER',
  },
  {
    kind: 'wildmon',
    title: '定点神兽/明雷',
    desc: '喊叫并直接触发野生对战',
    icon: <Sparkles size={15} />,
    defaultGfxName: 'OBJ_EVENT_GFX_RAYQUAZA',
  },
  {
    kind: 'itemball',
    title: '地上精灵球道具',
    desc: '捡取后获得道具并自动消失',
    icon: <Package size={15} />,
    defaultGfxName: 'OBJ_EVENT_GFX_ITEM_BALL',
  },
];

const NpcSpriteThumb: React.FC<{ engine: RhhRomEngine; graphicsId: number }> = ({
  engine,
  graphicsId,
}) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const bmp = engine.decodeNpcSprite(graphicsId, 8); // FACE_DOWN
    canvas.width = 36;
    canvas.height = 44;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!bmp) return;
    const src = npcBitmapToCanvas(bmp);
    const scale = Math.min(36 / bmp.width, 44 / bmp.height, 2);
    const dw = Math.max(8, Math.round(bmp.width * scale));
    const dh = Math.max(8, Math.round(bmp.height * scale));
    ctx.drawImage(src, Math.floor((36 - dw) / 2), 44 - dh, dw, dh);
  }, [engine, graphicsId]);
  return <canvas ref={ref} className="pixelated" style={{ width: 36, height: 44, display: 'block' }} />;
};

function findSmartOpenTile(map: EditableMapState): { x: number; y: number } {
  const occupied = new Set<string>();
  for (const o of map.objectEvents) occupied.add(`${o.x},${o.y}`);
  for (const w of map.warps) occupied.add(`${w.x},${w.y}`);
  const cx = Math.min(map.width - 1, Math.max(1, Math.floor(map.width / 2)));
  const cy = Math.min(map.height - 1, Math.max(1, Math.floor(map.height / 2)));
  for (let r = 0; r <= 8; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = cx + dx;
        const ty = cy + dy;
        if (tx < 1 || ty < 1 || tx >= map.width - 1 || ty >= map.height - 1) continue;
        if (occupied.has(`${tx},${ty}`)) continue;
        const word = map.blockdata[ty * map.width + tx] || 0;
        const collision = (word >>> 10) & 0x3;
        if (collision === 0) return { x: tx, y: ty };
      }
    }
  }
  return { x: Math.min(map.width - 1, 8), y: Math.min(map.height - 1, 8) };
}

export const AddNpcWizardModal: React.FC<AddNpcWizardModalProps> = ({
  engine,
  manifest,
  map,
  speciesList,
  itemsList,
  onCreateNpc,
  onClose,
}) => {
  const lookupGfxIdByName = (name: string, fallback = 7): number =>
    manifest.constants.objectGfx.find((g) => g.name === name)?.id ?? fallback;

  const defaultPos = useMemo(() => findSmartOpenTile(map), [map]);

  // Step 1: Template & Script Params
  const [kind, setKind] = useState<NpcTemplateKind>('talk');
  const [dialogueText, setDialogueText] = useState<string>('Hello! Welcome to my custom Hoenn!');
  const [trainerIntro, setTrainerIntro] = useState<string>('Hey! Show me how strong your team is!');
  const [trainerDefeat, setTrainerDefeat] = useState<string>('Whoa! You really are amazing!');

  // Species & Item fields
  const [speciesId, setSpeciesId] = useState<number>(25); // Pikachu
  const [speciesQuery, setSpeciesQuery] = useState<string>('');
  const [level, setLevel] = useState<number>(15);
  const [usePokemonOverworldGfx, setUsePokemonOverworldGfx] = useState<boolean>(true);
  const [useShinyOverworldGfx, setUseShinyOverworldGfx] = useState<boolean>(false);

  const [itemMacro, setItemMacro] = useState<string>('ITEM_MASTER_BALL');
  const [itemQuery, setItemQuery] = useState<string>('');
  const [itemQty, setItemQty] = useState<number>(5);

  // Step 2: Visual Sprite Picker & Inline Custom PNG Uploader
  const [gfxId, setGfxId] = useState<number>(() => lookupGfxIdByName('OBJ_EVENT_GFX_BOY_1', 7));
  const [gfxCategory, setGfxCategory] = useState<'all' | 'custom' | 'people' | 'mon_item'>('people');
  const [gfxSearch, setGfxSearch] = useState<string>('');
  const [visibleGfxLimit, setVisibleGfxLimit] = useState<number>(48);

  // Inline custom PNG upload state
  const [showUploadBox, setShowUploadBox] = useState<boolean>(false);
  const [uploadMode, setUploadMode] = useState<NpcImportMode>('rpgmaker_3x4');
  const [uploadKeyTopLeft, setUploadKeyTopLeft] = useState<boolean>(true);
  const nextFreeCustomSlot = useMemo(() => {
    for (let s = 1; s <= 16; s++) {
      const id = engine.getCustomNpcSlotId(s);
      if (!engine.editedNpcSprites.has(id)) return s;
    }
    return 1;
  }, [engine]);
  const [targetCustomSlot, setTargetCustomSlot] = useState<number>(nextFreeCustomSlot);
  const [uploadedSheet, setUploadedSheet] = useState<NpcSpriteSheetData | null>(null);
  const [uploadErr, setUploadErr] = useState<string>('');
  const [animStep, setAnimStep] = useState<number>(0);
  const uploadFileRef = useRef<HTMLInputElement | null>(null);
  const uploadPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Step 3: Placement & Movement
  const [posX, setPosX] = useState<number>(defaultPos.x);
  const [posY, setPosY] = useState<number>(defaultPos.y);
  const [movementType, setMovementType] = useState<number>(8); // FACE_DOWN

  const speciesById = useMemo(() => {
    const m = new Map<number, SpeciesEntry>();
    for (const s of speciesList) m.set(s.id, s);
    return m;
  }, [speciesList]);

  const filteredSpecies = useMemo(() => {
    const q = speciesQuery.trim().toLowerCase();
    if (!q) return speciesList.slice(0, 40);
    return speciesList
      .filter(
        (s) =>
          s.cn.toLowerCase().includes(q) ||
          s.en.toLowerCase().includes(q) ||
          s.macro.toLowerCase().includes(q) ||
          String(s.id) === q
      )
      .slice(0, 40);
  }, [speciesList, speciesQuery]);

  const filteredItems = useMemo(() => {
    const q = itemQuery.trim().toLowerCase();
    if (!q) return itemsList.slice(0, 40);
    return itemsList
      .filter(
        (it) =>
          it.cn.toLowerCase().includes(q) ||
          it.name.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [itemsList, itemQuery]);

  // Build categorized visual sprite catalog (including 16 ★ STUDIO_CUSTOM slots)
  const gfxCatalog = useMemo(() => {
    const customList: { id: number; name: string; label: string; cat: 'custom' | 'people' | 'mon_item' }[] = [];
    const customIds = new Set<number>();
    for (let s = 1; s <= 16; s++) {
      const id = engine.getCustomNpcSlotId(s);
      customIds.add(id);
      const name = `OBJ_EVENT_GFX_STUDIO_CUSTOM_${s}`;
      customList.push({ id, name, label: getObjGfxCnLabel(id, name), cat: 'custom' });
    }
    const vanilla = manifest.constants.objectGfx
      .filter((g) => !customIds.has(g.id) && !g.name.includes('STUDIO_CUSTOM_') && !g.name.startsWith('OBJ_EVENT_GFX_VAR_'))
      .map((g) => {
        const isMonOrItem =
          /(BALL|DOLL|CUSHION|FOSSIL|TREE|ROCK|TRUCK|SS_TIDAL|CABLE_CAR|BERRY|POKE|PIKACHU|AZUMARILL|RAYQUAZA|KYOGRE|GROUDON|MEW|DEOXYS|LUGIA|HO_OH|LATIAS|LATIOS|REGI|SUDOWOODO|ZIGZAGOON|POOCHYENA|WINGULL|KECLEON|VIGOROTH|SKITTY|AZURILL|KIRLIA|DUSCLOPS|MACHOK)/.test(
            g.name
          );
        return {
          id: g.id,
          name: g.name,
          label: getObjGfxCnLabel(g.id, g.name),
          cat: (isMonOrItem ? 'mon_item' : 'people') as 'people' | 'mon_item',
        };
      });
    return [...customList, ...vanilla];
  }, [engine, manifest]);

  const filteredGfx = useMemo(() => {
    const q = gfxSearch.trim().toLowerCase();
    return gfxCatalog.filter((item) => {
      if (gfxCategory !== 'all' && item.cat !== gfxCategory) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        String(item.id) === q
      );
    });
  }, [gfxCatalog, gfxCategory, gfxSearch]);

  // Animate uploaded custom NPC sheet preview
  useEffect(() => {
    if (!uploadedSheet) return;
    const t = window.setInterval(() => setAnimStep((s) => (s + 1) % 4), 220);
    return () => window.clearInterval(t);
  }, [uploadedSheet]);

  useEffect(() => {
    const canvas = uploadPreviewCanvasRef.current;
    if (!canvas || !uploadedSheet) return;
    const cycle = [0, 3, 0, 4];
    const fIdx = cycle[animStep % 4];
    const fPix = extractStripFrame(
      uploadedSheet.pixels,
      uploadedSheet.width,
      uploadedSheet.frameWidth,
      uploadedSheet.frameHeight,
      Math.min(fIdx, uploadedSheet.frameCount - 1),
      false
    );
    const rgba = renderIndexedToRgba(
      fPix,
      uploadedSheet.frameWidth,
      uploadedSheet.frameHeight,
      uploadedSheet.palette
    );
    const tmp = document.createElement('canvas');
    tmp.width = uploadedSheet.frameWidth;
    tmp.height = uploadedSheet.frameHeight;
    tmp.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(rgba), tmp.width, tmp.height), 0, 0);
    canvas.width = uploadedSheet.frameWidth * 3;
    canvas.height = uploadedSheet.frameHeight * 3;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(tmp, 0, 0, canvas.width, canvas.height);
  }, [uploadedSheet, animStep]);

  const handleTemplateSelect = (nextKind: NpcTemplateKind) => {
    setKind(nextKind);
    const card = TEMPLATE_CARDS.find((c) => c.kind === nextKind);
    if (nextKind === 'wildmon') {
      setSpeciesId(384); // Rayquaza default
      setLevel(50);
      setDialogueText('Gyaoooh!! A powerful Pokemon appeared!');
      setUsePokemonOverworldGfx(true);
    } else if (nextKind === 'givemon') {
      setSpeciesId(25);
      setLevel(10);
      setDialogueText('Take good care of this special partner!');
      if (!uploadedSheet && card) setGfxId(lookupGfxIdByName(card.defaultGfxName, 7));
    } else if (nextKind === 'giveitem') {
      setDialogueText('Here is a helpful gift for your adventure!');
      if (!uploadedSheet && card) setGfxId(lookupGfxIdByName(card.defaultGfxName, 7));
    } else if (nextKind === 'heal') {
      setDialogueText('Let me heal your tired Pokemon right away!');
      if (!uploadedSheet && card) setGfxId(lookupGfxIdByName(card.defaultGfxName, 7));
    } else if (nextKind === 'trainer') {
      setDialogueText('That was an unforgettable battle!');
      if (!uploadedSheet && card) setGfxId(lookupGfxIdByName(card.defaultGfxName, 7));
    } else if (nextKind === 'itemball') {
      setMovementType(1);
      if (!uploadedSheet && card) setGfxId(lookupGfxIdByName(card.defaultGfxName, 59));
    } else {
      setDialogueText('Hello! Welcome to my custom Hoenn!');
      if (!uploadedSheet && card) setGfxId(lookupGfxIdByName(card.defaultGfxName, 7));
    }
  };

  const handleUploadCustomPng = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      setUploadErr('');
      const { rgba, width, height } = await decodeImageFileToRgba(file);
      const imported = importNpcSheetRgba(rgba, width, height, uploadMode, {
        useTopLeftAsTransparent: uploadKeyTopLeft,
        frameW: 16,
        frameH: 32,
      });
      const slotGfxId = engine.getCustomNpcSlotId(targetCustomSlot);
      const sheet: NpcSpriteSheetData = {
        graphicsId: slotGfxId,
        graphicsName: `OBJ_EVENT_GFX_STUDIO_CUSTOM_${targetCustomSlot}`,
        frameWidth: 16,
        frameHeight: 32,
        frameCount: 9,
        width: imported.width,
        height: imported.height,
        pixels: imported.pixels,
        palette: imported.palette,
        paletteTag: 0x1170 + (targetCustomSlot - 1),
        isSharedPalette: false,
        writePalette: true,
        customSlotNumber: targetCustomSlot,
      };
      setUploadedSheet(sheet);
      setGfxId(slotGfxId);
      setUsePokemonOverworldGfx(false);
    } catch (err: any) {
      setUploadErr(err?.message || String(err));
    }
  };

  const handleConfirmCreate = () => {
    // Generate unique Local ID and Script Symbol across existing map events & scriptsInc
    let suffix = map.objectEvents.length + 1;
    const upperMap = map.name.toUpperCase();
    const existingSrc = map.scriptsInc || '';
    while (
      map.objectEvents.some(
        (e) =>
          e.localIdSymbol === `LOCALID_${upperMap}_CUSTOM_${suffix}` ||
          e.scriptSymbol === `${map.name}_EventScript_CustomNpc${suffix}`
      ) ||
      existingSrc.includes(`${map.name}_EventScript_CustomNpc${suffix}`)
    ) {
      suffix++;
    }

    const localIdSym = `LOCALID_${upperMap}_CUSTOM_${suffix}`;
    const scriptSym = `${map.name}_EventScript_CustomNpc${suffix}`;
    const sp = speciesById.get(speciesId);
    const spMacro = sp?.macro || 'SPECIES_PIKACHU';

    const generated = generateNpcTemplateScript({
      mapName: map.name,
      scriptSymbol: scriptSym,
      kind,
      dialogueText,
      speciesMacro: spMacro,
      level,
      itemMacro,
      itemQty,
      trainerIntro,
      trainerDefeat,
    });

    const finalGfxId =
      kind === 'wildmon' && usePokemonOverworldGfx
        ? (0x4000 | (useShinyOverworldGfx ? 0x2000 : 0) | (speciesId & 0x0fff))
        : gfxId;

    const newEvent: ObjectEventData = {
      // Unique localId even if earlier NPCs were deleted (avoids two NPCs sharing one LOCALID in ROM)
      localId: Math.min(
        255,
        Math.max(map.objectEvents.length, ...map.objectEvents.map((e) => e.localId || 0)) + 1
      ),
      graphicsId: finalGfxId,
      kind: 0,
      x: Math.max(0, Math.min(map.width - 1, posX)),
      y: Math.max(0, Math.min(map.height - 1, posY)),
      elevation: 3,
      movementType,
      movementRangeX: 1,
      movementRangeY: 1,
      trainerType: kind === 'trainer' ? 1 : 0,
      trainerRangeOrBerryId: kind === 'trainer' ? 3 : 0,
      scriptPtr: 0,
      flagId: 0,
      localIdSymbol: localIdSym,
      scriptSymbol: scriptSym,
      flagSymbol: generated.recommendedFlagSymbol,
      trainerTypeSymbol: kind === 'trainer' ? 'TRAINER_TYPE_NORMAL' : 'TRAINER_TYPE_NONE',
    };

    const card = TEMPLATE_CARDS.find((c) => c.kind === kind);
    onCreateNpc({
      newEvent,
      appendedScriptSnippet: generated.scriptSnippet,
      description: `向导新增「${card?.title || 'NPC'}」`,
      uploadedCustomSheet: uploadedSheet || undefined,
    });
    onClose();
  };

  const selectedSpecies = speciesById.get(speciesId);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-window"
        style={{ width: 'min(920px, 100%)', maxHeight: '94vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-head" style={{ height: 44, padding: '0 14px' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-primary)', fontSize: 14 }}>
            <UserPlus size={16} color="var(--accent-jade-bright)" />
            一站式添加 NPC 向导 · 选剧情类型 + 挑像素形象/上传四向图 + 自动生成联动脚本
          </span>
          <button className="btn btn-sm btn-icon" onClick={onClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        <div className="panel-body" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* STEP 1: CHOOSE NPC TEMPLATE TYPE */}
          <div className="card-box" style={{ gap: 8 }}>
            <div style={{ fontWeight: 600, fontSize: 13 }}>
              第 1 步：选择 NPC 类型（自动生成 ARM GCC 零报错脚本，建完可直接点选修改对话！）
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 6 }}>
              {TEMPLATE_CARDS.map((c) => (
                <button
                  key={c.kind}
                  type="button"
                  onClick={() => handleTemplateSelect(c.kind)}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 3,
                    padding: '8px 9px',
                    borderRadius: 7,
                    border:
                      kind === c.kind
                        ? '1.5px solid var(--accent-jade-bright)'
                        : '1px solid var(--border-default)',
                    background: kind === c.kind ? 'var(--bg-active)' : 'var(--bg-input)',
                    color: 'var(--text-primary)',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontWeight: 600, fontSize: 12.5 }}>
                    {c.icon} {c.title}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                    {c.desc}
                  </div>
                </button>
              ))}
            </div>

            {/* Tailored Template Parameters */}
            <div
              style={{
                padding: 10,
                borderRadius: 7,
                background: 'var(--bg-input)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              {(kind === 'givemon' || kind === 'wildmon') && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="field-grid-2">
                    <div>
                      <label className="field-lbl">
                        搜索宝可梦 (当前：{selectedSpecies ? `${selectedSpecies.cn} · ${selectedSpecies.en}` : `#${speciesId}`})
                      </label>
                      <input
                        className="input"
                        placeholder="输中文/英文搜 1~9 世代 (皮卡丘 / 烈空坐 / 新叶喵)"
                        value={speciesQuery}
                        onChange={(e) => setSpeciesQuery(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="field-lbl">等级 (Lv 1~100)</label>
                      <input
                        type="number"
                        className="input mono"
                        min={1}
                        max={100}
                        value={level}
                        onChange={(e) => setLevel(Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 10)))}
                      />
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', maxHeight: 74, overflowY: 'auto' }}>
                    {filteredSpecies.slice(0, 18).map((sp) => (
                      <button
                        key={sp.id}
                        type="button"
                        className={`btn btn-sm ${speciesId === sp.id ? 'active' : ''}`}
                        style={{ height: 24, fontSize: 11.5 }}
                        onClick={() => setSpeciesId(sp.id)}
                      >
                        #{sp.id} {sp.cn}
                      </button>
                    ))}
                  </div>
                  {kind === 'wildmon' && (
                    <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12, paddingTop: 2 }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer', color: 'var(--accent-jade-bright)' }}>
                        <input
                          type="checkbox"
                          checked={usePokemonOverworldGfx}
                          onChange={(e) => setUsePokemonOverworldGfx(e.target.checked)}
                        />
                        外观直接渲染为「{selectedSpecies?.cn || '该宝可梦'}」的大地图跟随图 (OBJ_EVENT_GFX_SPECIES)
                      </label>
                      {usePokemonOverworldGfx && (
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer', color: 'var(--accent-amber)' }}>
                          <input
                            type="checkbox"
                            checked={useShinyOverworldGfx}
                            onChange={(e) => setUseShinyOverworldGfx(e.target.checked)}
                          />
                          ✨ 闪光外观
                        </label>
                      )}
                    </div>
                  )}
                </div>
              )}

              {(kind === 'giveitem' || kind === 'itemball') && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="field-grid-2">
                    <div>
                      <label className="field-lbl">搜索道具 (当前：{itemMacro})</label>
                      <input
                        className="input"
                        placeholder="搜 大师球 / 神奇糖果 / 回复药..."
                        value={itemQuery}
                        onChange={(e) => setItemQuery(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="field-lbl">数量 (1~99)</label>
                      <input
                        type="number"
                        className="input mono"
                        min={1}
                        max={99}
                        value={itemQty}
                        onChange={(e) => setItemQty(Math.max(1, Math.min(99, parseInt(e.target.value, 10) || 1)))}
                      />
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', maxHeight: 96, overflowY: 'auto' }}>
                    {filteredItems.slice(0, 32).map((it) => {
                      const isCustom = it.name.startsWith('ITEM_STUDIO_CUSTOM_');
                      return (
                        <button
                          key={it.name}
                          type="button"
                          className={`btn btn-sm ${itemMacro === it.name ? 'active' : ''}`}
                          style={{
                            height: 24,
                            fontSize: 11.5,
                            color: isCustom && itemMacro !== it.name ? 'var(--accent-amber)' : undefined,
                            borderColor: isCustom && itemMacro !== it.name ? 'hsla(38, 92%, 56%, 0.45)' : undefined,
                          }}
                          onClick={() => {
                            setItemMacro(it.name);
                            // Custom global tools are usually one-of-a-kind key items
                            if (isCustom) setItemQty(1);
                          }}
                        >
                          {it.cn || it.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {kind === 'trainer' && (
                <div className="field-grid-2">
                  <div>
                    <label className="field-lbl">开战前挑战台词</label>
                    <input
                      className="input"
                      value={trainerIntro}
                      onChange={(e) => setTrainerIntro(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="field-lbl">战败台词</label>
                    <input
                      className="input"
                      value={trainerDefeat}
                      onChange={(e) => setTrainerDefeat(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {kind !== 'itemball' && (
                <div>
                  <label className="field-lbl">
                    {kind === 'trainer' ? '战后对话内容' : 'NPC 对话内容 (多行自动转为 GBA \\n 换行)'}
                  </label>
                  <textarea
                    className="input"
                    style={{ height: 54, padding: 8, resize: 'vertical' }}
                    value={dialogueText}
                    onChange={(e) => setDialogueText(e.target.value)}
                  />
                </div>
              )}
            </div>
          </div>

          {/* STEP 2: VISUAL NPC SPRITE PICKER + INLINE PNG UPLOADER */}
          {!(kind === 'wildmon' && usePokemonOverworldGfx) && (
            <div className="card-box" style={{ gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <span style={{ fontWeight: 600, fontSize: 13 }}>
                  第 2 步：挑选 NPC 形象（真实 ROM 渲染缩略图）或直接上传自定义四向图 PNG
                </span>
                <button
                  type="button"
                  className={`btn btn-sm ${showUploadBox ? 'active' : 'btn-amber'}`}
                  id="btn-wizard-toggle-upload"
                  onClick={() => setShowUploadBox((v) => !v)}
                >
                  <Upload size={13} /> {showUploadBox ? '收起上传面板' : '📤 直接上传自定义四向图 PNG'}
                </button>
              </div>

              {/* Inline Custom 4-Direction PNG Uploader */}
              {showUploadBox && (
                <div
                  style={{
                    padding: 10,
                    borderRadius: 7,
                    background: 'var(--bg-active)',
                    border: '1px solid var(--accent-jade-bright)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-jade-bright)' }}>
                    ✨ 上传后自动分配独立 16 色板原创角色槽，绝不和原版 NPC 串色！
                  </div>
                  <div className="field-grid-2">
                    <div>
                      <label className="field-lbl">导入图片格式</label>
                      <select
                        className="select"
                        value={uploadMode}
                        onChange={(e) => setUploadMode(e.target.value as NpcImportMode)}
                      >
                        <option value="rpgmaker_3x4">RPG Maker 3列×4行 (自动转 GBA 9帧)</option>
                        <option value="rpgmaker_4x4">RPG Maker 4列×4行 (自动转 GBA 9帧)</option>
                        <option value="gba_strip">GBA 原生 144×32 九帧横条</option>
                        <option value="single_frame">单张立绘 (填充全部帧)</option>
                      </select>
                    </div>
                    <div>
                      <label className="field-lbl">保存到独立原创槽位</label>
                      <select
                        className="select"
                        value={targetCustomSlot}
                        onChange={(e) => setTargetCustomSlot(parseInt(e.target.value, 10) || 1)}
                      >
                        {Array.from({ length: 16 }, (_, i) => {
                          const s = i + 1;
                          const used = engine.editedNpcSprites.has(engine.getCustomNpcSlotId(s));
                          return (
                            <option key={s} value={s}>
                              ★ 原创自定义角色 #{s} {used ? '(已占用·将覆盖)' : '(空闲·推荐)'}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={uploadKeyTopLeft}
                        onChange={(e) => setUploadKeyTopLeft(e.target.checked)}
                      />
                      左上角纯色底自动抠透明
                    </label>
                    <input
                      ref={uploadFileRef}
                      type="file"
                      accept="image/png,image/webp,image/gif"
                      style={{ display: 'none' }}
                      onChange={(e) => void handleUploadCustomPng(e)}
                    />
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => uploadFileRef.current?.click()}
                    >
                      <Upload size={13} /> 选择本地 PNG 图片并自动转换
                    </button>
                  </div>

                  {uploadErr && <div style={{ color: 'var(--accent-danger)', fontSize: 12 }}>{uploadErr}</div>}

                  {uploadedSheet && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        padding: 8,
                        borderRadius: 6,
                        background: 'var(--bg-input)',
                      }}
                    >
                      <canvas ref={uploadPreviewCanvasRef} className="pixelated" />
                      <div style={{ fontSize: 12 }}>
                        <div style={{ fontWeight: 600, color: 'var(--accent-jade-bright)' }}>
                          ✅ 已就绪：{uploadedSheet.graphicsName} (9帧 144×32 · 独立16色板)
                        </div>
                        <div style={{ color: 'var(--text-secondary)', fontSize: 11.5 }}>
                          点底部「创建并放置 NPC」将同步保存到美术工坊与地图画布！
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Search & Category Filter */}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{ position: 'relative', flex: 1, minWidth: 180 }}>
                  <Search size={13} style={{ position: 'absolute', left: 8, top: 9, color: 'var(--text-muted)' }} />
                  <input
                    className="input"
                    style={{ paddingLeft: 26 }}
                    placeholder="搜索外观中文名 (博士 / 小遥 / 护士 / 原创 / 精灵球)"
                    value={gfxSearch}
                    onChange={(e) => {
                      setGfxSearch(e.target.value);
                      setVisibleGfxLimit(48);
                    }}
                  />
                </div>
                {(
                  [
                    ['people', '🧑 人物'],
                    ['custom', '★ 原创槽位(16)'],
                    ['mon_item', '🐾 精灵/道具'],
                    ['all', '全部'],
                  ] as const
                ).map(([cat, lbl]) => (
                  <button
                    key={cat}
                    type="button"
                    className={`btn btn-sm ${gfxCategory === cat ? 'active' : ''}`}
                    onClick={() => {
                      setGfxCategory(cat);
                      setVisibleGfxLimit(48);
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {/* Visual Thumbnail Grid */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))',
                  gap: 6,
                  maxHeight: 205,
                  overflowY: 'auto',
                  padding: 4,
                  borderRadius: 6,
                  background: 'var(--bg-app)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                {filteredGfx.slice(0, visibleGfxLimit).map((item) => {
                  const selected = gfxId === item.id;
                  const shortName = item.label.replace(/^#\d+\s+/, '');
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setGfxId(item.id);
                        if (uploadedSheet && uploadedSheet.graphicsId !== item.id) {
                          setUploadedSheet(null);
                        }
                      }}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 3,
                        padding: '6px 4px',
                        borderRadius: 6,
                        border: selected
                          ? '2px solid var(--accent-jade-bright)'
                          : '1px solid var(--border-default)',
                        background: selected ? 'var(--bg-active)' : 'var(--bg-input)',
                        color: 'var(--text-primary)',
                        cursor: 'pointer',
                      }}
                    >
                      <NpcSpriteThumb engine={engine} graphicsId={item.id} />
                      <span
                        style={{
                          fontSize: 10.5,
                          width: '100%',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          textAlign: 'center',
                          color: item.cat === 'custom' ? 'var(--accent-amber)' : undefined,
                        }}
                        title={item.label}
                      >
                        {shortName}
                      </span>
                    </button>
                  );
                })}
              </div>
              {filteredGfx.length > visibleGfxLimit && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setVisibleGfxLimit((n) => n + 64)}
                >
                  展开更多形象（当前显示 {visibleGfxLimit} / {filteredGfx.length}）
                </button>
              )}
            </div>
          )}

          {/* STEP 3: PLACEMENT & MOVEMENT */}
          <div className="card-box" style={{ gap: 8 }}>
            <div style={{ fontWeight: 600, fontSize: 13 }}>
              第 3 步：初始站位与朝向（放置后也可在地图画布上直接拖动位置）
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(64px, 80px) minmax(64px, 80px) minmax(0, 1fr)',
                gap: 8,
              }}
            >
              <div>
                <label className="field-lbl">X 坐标</label>
                <input
                  type="number"
                  className="input mono"
                  min={0}
                  max={map.width - 1}
                  value={posX}
                  onChange={(e) => setPosX(parseInt(e.target.value, 10) || 0)}
                />
              </div>
              <div>
                <label className="field-lbl">Y 坐标</label>
                <input
                  type="number"
                  className="input mono"
                  min={0}
                  max={map.height - 1}
                  value={posY}
                  onChange={(e) => setPosY(parseInt(e.target.value, 10) || 0)}
                />
              </div>
              <div>
                <label className="field-lbl">朝向与行动方式</label>
                <select
                  className="select"
                  value={movementType}
                  onChange={(e) => setMovementType(parseInt(e.target.value, 10) || 8)}
                >
                  {manifest.constants.movements.map((m) => (
                    <option key={m.id} value={m.id}>
                      {getMovementCnLabel(m.name)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              id="btn-wizard-confirm-create-npc"
              style={{ height: 38, padding: '0 20px' }}
              onClick={handleConfirmCreate}
            >
              <CheckCircle2 size={15} /> 创建并放置 NPC（同步生成脚本）
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
