import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Backpack,
  CheckCircle2,
  Code2,
  Download,
  FileCode2,
  Search,
  Settings2,
  Sparkles,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  findUnsupportedGbaChars,
  isStudioChineseLoaded,
  measureGbaByteLength,
} from '../rom/chineseCharmap';
import {
  generateCustomItemScript,
  HOLD_EFFECT_OPTIONS,
  POCKET_OPTIONS,
  type CustomItemScriptPresetKind,
} from '../rom/itemPresets';
import type { RhhRomEngine } from '../rom/rhhRomEngine';
import {
  decodeImageFileToRgba,
  exportIndexedSheetToPngBlob,
  fitRgbaToCanvas,
  quantizeRgbaToIndexed16,
  renderIndexedToRgba,
  snapGbaRgb,
} from '../rom/spriteCodec';
import type {
  EditableItemData,
  ItemCatalogEntry,
  RgbColor,
  RhhManifest,
  SpeciesEntry,
  StudioItemConfigFlags,
} from '../rom/types';
import { PixelSpriteCanvas } from './PixelSpriteCanvas';

export interface ItemWorkshopModalProps {
  engine: RhhRomEngine;
  manifest: RhhManifest;
  itemsCatalog: ItemCatalogEntry[];
  speciesList: SpeciesEntry[];
  itemConfigFlags: StudioItemConfigFlags;
  onChangeItemConfigFlags: (next: StudioItemConfigFlags) => void;
  onItemsUpdated: () => void;
  onOpenSourceIde: (filePath: string, searchQuery?: string) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

const ITEM_CONFIG_TOGGLES: {
  key: Exclude<keyof StudioItemConfigFlags, 'I_SHINY_CHARM_ADDITIONAL_ROLLS'>;
  title: string;
  desc: string;
  tag: string;
}[] = [
  {
    key: 'I_REUSABLE_TMS',
    title: '💿 招式学习器 (TM) 无限次使用 (I_REUSABLE_TMS)',
    desc: '开启后所有 TM 学习招式不消耗，随时反复教给不同宝可梦！',
    tag: '必开爽点',
  },
  {
    key: 'I_EXP_SHARE_GEN6',
    title: '⚡ 6代+ 全队共享「学习装置」(I_EXP_SHARE_ITEM)',
    desc: '变成背包重要道具，开启后全队宝可梦都能分经验（已自动配好 FLAG_UNUSED_0x264，零编译报错）。',
    tag: '超热门',
  },
  {
    key: 'I_USE_EVO_HELD_ITEMS_FROM_BAG',
    title: '✨ 通讯进化道具背包直接使用 (I_USE_EVO_HELD_ITEMS_FROM_BAG)',
    desc: '类似阿尔宙斯：电力增幅器、金属膜、王者之证等携带进化道具可以直接在背包里点使用进化！',
    tag: '单机福音',
  },
  {
    key: 'I_KEY_ESCAPE_ROPE_GEN8',
    title: '🪢 穿洞绳变为无限次重要道具 (I_KEY_ESCAPE_ROPE)',
    desc: '8代+规则：穿洞绳归入重要道具口袋，洞窟无限使用不消耗。',
    tag: '便利',
  },
  {
    key: 'I_VITAMIN_NO_CAP',
    title: '💊 营养药取消 100 努力值上限 (I_VITAMIN_EV_CAP)',
    desc: '8代+规则：蛋白源、钙片等努力药可以直接吃满 252 点，养宠更轻松。',
    tag: '培育',
  },
  {
    key: 'I_REPEL_LURE_MENU',
    title: '🧴 喷雾/香水失效后弹出续杯菜单 (I_REPEL_LURE_MENU)',
    desc: '效果结束时直接选择下一瓶喷雾或香水，不用反复进背包。',
    tag: '体验',
  },
  {
    key: 'I_PREMIER_BALL_ANY_BALL',
    title: '⚪ 商店任意买 10 个球赠纪念球 (I_PREMIER_BALL_BONUS)',
    desc: '买高级球、超级球等任意球每满 10 个都送 1 个纪念球。',
    tag: '商店',
  },
  {
    key: 'I_SELL_HALF_PRICE',
    title: '💰 道具卖出按 50% 半价回收 (I_SELL_VALUE_FRACTION)',
    desc: '勾选为传统 50% 半价卖出；取消勾选则为 9 代的 25% 回收价。',
    tag: '经济',
  },
];

const CUSTOM_PRESET_CARDS: {
  kind: CustomItemScriptPresetKind;
  title: string;
  desc: string;
  defaultName: string;
  defaultDesc: string;
}[] = [
  {
    kind: 'pocket_heal',
    title: '🏥 随身精灵中心',
    desc: '大地图随时全队满血回PP+解异常',
    defaultName: 'Pocket Heal',
    defaultDesc: 'Fully heals your\nparty HP, PP and\nstatus anywhere.',
  },
  {
    kind: 'pocket_pc',
    title: '💻 随身PC电脑盒',
    desc: '随时打开宝可梦存储系统存取精灵',
    defaultName: 'Portable PC',
    defaultDesc: 'Access the Pokemon\nStorage Box from\nanywhere.',
  },
  {
    kind: 'pocket_mart',
    title: '🛒 随身神秘商店',
    desc: '大地图随时弹出自定义货架购物',
    defaultName: 'Pocket Mart',
    defaultDesc: 'Opens a portable\nshop menu right\nin the field.',
  },
  {
    kind: 'warp_stone',
    title: '🧭 随身传送石',
    desc: '一键瞬移回指定地图坐标（如未白镇）',
    defaultName: 'Warp Stone',
    defaultDesc: 'Teleports you back\nto a chosen map\ninstantly.',
  },
  {
    kind: 'gift_mon',
    title: '🎁 随身召唤盒',
    desc: '使用后直接赠送指定1~9世代宝可梦',
    defaultName: 'Mystery Capsule',
    defaultDesc: 'Summons a special\nPokemon straight\ninto your party.',
  },
  {
    kind: 'weather_orb',
    title: '🌦️ 随身天气宝珠',
    desc: '一键切换当前大地图晴/雨/雪/沙暴',
    defaultName: 'Weather Orb',
    defaultDesc: 'Shifts the weather\nof the current\narea at will.',
  },
];

const WEATHER_OPTIONS = [
  { macro: 'WEATHER_SUNNY', label: '☀️ 晴天 (WEATHER_SUNNY)' },
  { macro: 'WEATHER_RAIN', label: '🌧️ 下雨 (WEATHER_RAIN)' },
  { macro: 'WEATHER_RAIN_THUNDERSTORM', label: '⛈️ 雷暴 (WEATHER_RAIN_THUNDERSTORM)' },
  { macro: 'WEATHER_SNOW', label: '❄️ 下雪 (WEATHER_SNOW)' },
  { macro: 'WEATHER_SANDSTORM', label: '🌪️ 沙暴 (WEATHER_SANDSTORM)' },
  { macro: 'WEATHER_DROUGHT', label: '🔥 烈日 (WEATHER_DROUGHT)' },
  { macro: 'WEATHER_FOG_HORIZONTAL', label: '🌫️ 大雾 (WEATHER_FOG_HORIZONTAL)' },
];

function drawIconPreview(
  canvas: HTMLCanvasElement | null,
  pixels: Uint8Array,
  palette: RgbColor[],
  scale = 3
) {
  if (!canvas) return;
  const rgba = renderIndexedToRgba(pixels, 24, 24, palette);
  const tmp = document.createElement('canvas');
  tmp.width = 24;
  tmp.height = 24;
  const tCtx = tmp.getContext('2d');
  if (!tCtx) return;
  tCtx.putImageData(new ImageData(new Uint8ClampedArray(rgba), 24, 24), 0, 0);
  canvas.width = 24 * scale;
  canvas.height = 24 * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(tmp, 0, 0, canvas.width, canvas.height);
}

function rgbToHex(c: RgbColor): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(c[0])}${h(c[1])}${h(c[2])}`;
}

function hexToRgb(hex: string): RgbColor {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [0, 0, 0];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

export const ItemWorkshopModal: React.FC<ItemWorkshopModalProps> = ({
  engine,
  manifest,
  itemsCatalog,
  speciesList,
  itemConfigFlags,
  onChangeItemConfigFlags,
  onItemsUpdated,
  onOpenSourceIde,
  onNotify,
  onClose,
}) => {
  const [tab, setTab] = useState<'custom' | 'all' | 'rules'>('custom');
  const [saveTick, setSaveTick] = useState<number>(0);

  // Split catalog into 16 dedicated custom slots and 870+ vanilla items
  const customCatalog = useMemo(() => {
    void saveTick;
    const out: ItemCatalogEntry[] = [];
    for (let slot = 1; slot <= 16; slot++) {
      const id = engine.getCustomItemSlotId(slot);
      const macro = `ITEM_STUDIO_CUSTOM_${slot}`;
      const existing = itemsCatalog.find((x) => x.macro === macro);
      const edited = engine.editedItems.get(id);
      const manifestItem = manifest.constants.items?.find((x) => x.name === macro);
      out.push({
        id,
        macro,
        cn: edited?.name
          ? `★ ${edited.name} (原创#${slot})`
          : manifestItem?.cn || existing?.cn || `原创全局道具 ${slot}`,
        en: edited?.name || existing?.en || `Custom Tool ${slot}`,
        pocket: edited?.pocket ?? 4,
      });
    }
    return out;
  }, [engine, itemsCatalog, manifest.constants.items, saveTick]);

  const vanillaCatalog = useMemo(
    () => itemsCatalog.filter((x) => !x.macro.startsWith('ITEM_STUDIO_CUSTOM_')),
    [itemsCatalog]
  );

  const [itemSearch, setItemSearch] = useState<string>('');
  const [pocketFilter, setPocketFilter] = useState<number>(-1);
  const [selectedItemId, setSelectedItemId] = useState<number>(() => engine.getCustomItemSlotId(1));
  const [draft, setDraft] = useState<EditableItemData>(() =>
    engine.readItemData(
      engine.getCustomItemSlotId(1),
      customCatalog[0]
    )
  );
  const [unsaved, setUnsaved] = useState<boolean>(false);
  const [iconKeyTopLeft, setIconKeyTopLeft] = useState<boolean>(true);
  const [showPixelEditor, setShowPixelEditor] = useState<boolean>(false);

  // Preset generator state for Tab 3 (Custom Global Items)
  const [presetKind, setPresetKind] = useState<CustomItemScriptPresetKind>('pocket_heal');
  const [presetMsg, setPresetMsg] = useState<string>('Your party was fully\nhealed and restored!');
  const [presetWarpMapId, setPresetWarpMapId] = useState<string>('MAP_LITTLEROOT_TOWN');
  const [presetWarpX, setPresetWarpX] = useState<number>(7);
  const [presetWarpY, setPresetWarpY] = useState<number>(10);
  const [presetSpeciesMacro, setPresetSpeciesMacro] = useState<string>('SPECIES_PIKACHU');
  const [presetMonLevel, setPresetMonLevel] = useState<number>(10);
  const [presetWeather, setPresetWeather] = useState<string>('WEATHER_RAIN');
  const [presetMartCsv, setPresetMartCsv] = useState<string>(
    'ITEM_POKE_BALL, ITEM_GREAT_BALL, ITEM_ULTRA_BALL, ITEM_MASTER_BALL, ITEM_POTION, ITEM_FULL_RESTORE, ITEM_RARE_CANDY'
  );

  const [speciesQuery, setSpeciesQuery] = useState<string>('');
  const filteredGiftSpecies = useMemo(() => {
    const q = speciesQuery.trim().toLowerCase();
    const qNoHash = q.replace(/^#/, '');
    const hits = q
      ? speciesList.filter(
          (sp) =>
            sp.cn.toLowerCase().includes(q) ||
            sp.en.toLowerCase().includes(q) ||
            sp.macro.toLowerCase().includes(q) ||
            String(sp.id) === qNoHash
        )
      : speciesList;
    // Always keep the currently selected species visible so the <select> never shows a blank value
    if (!hits.some((sp) => sp.macro === presetSpeciesMacro)) {
      const cur = speciesList.find((sp) => sp.macro === presetSpeciesMacro);
      if (cur) return [cur, ...hits];
    }
    return hits;
  }, [speciesList, speciesQuery, presetSpeciesMacro]);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const iconFileInputRef = useRef<HTMLInputElement | null>(null);

  const allMapsFlat = useMemo(() => {
    const arr: { id: string; label: string }[] = [];
    for (const grp of manifest.groups) {
      for (const m of grp.maps) {
        arr.push({ id: m.id, label: m.label });
      }
    }
    return arr;
  }, [manifest.groups]);

  const filteredVanillaItems = useMemo(() => {
    let base = vanillaCatalog;
    if (pocketFilter >= 0) {
      base = base.filter((x) => x.pocket === pocketFilter);
    }
    const q = itemSearch.trim().toLowerCase();
    if (!q) return base.slice(0, 140);
    const qNoHash = q.replace(/^#/, '');
    const hits = base.filter(
      (x) =>
        x.cn.toLowerCase().includes(q) ||
        x.en.toLowerCase().includes(q) ||
        x.macro.toLowerCase().includes(q) ||
        String(x.id) === qNoHash ||
        String(x.id).includes(qNoHash)
    );
    hits.sort((a, b) => {
      const aExact = String(a.id) === qNoHash || a.cn.toLowerCase() === q ? 0 : 1;
      const bExact = String(b.id) === qNoHash || b.cn.toLowerCase() === q ? 0 : 1;
      return aExact - bExact || a.id - b.id;
    });
    return hits.slice(0, 140);
  }, [itemSearch, pocketFilter, vanillaCatalog]);

  const confirmDiscardUnsaved = (): boolean => {
    if (!unsaved) return true;
    return window.confirm(
      `「${draft.name || draft.itemMacro}」还有未保存的改动，确定要放弃这些改动吗？\n（点「取消」留在这里，可以先点「保存道具改动」）`
    );
  };

  const guardedClose = () => {
    if (!confirmDiscardUnsaved()) return;
    onClose();
  };

  const jumpToSourceIde = (filePath: string, searchQuery?: string) => {
    if (!confirmDiscardUnsaved()) return;
    onOpenSourceIde(filePath, searchQuery);
  };

  const loadItemIntoEditor = (entry: ItemCatalogEntry, skipConfirm = false) => {
    if (!skipConfirm && entry.id !== draft.itemId && !confirmDiscardUnsaved()) return;
    const loaded = engine.readItemData(entry.id, entry);
    setSelectedItemId(entry.id);
    setDraft(loaded);
    setUnsaved(false);
  };

  // Switch tab -> load a sensible default item for that tab if needed
  const handleTabSwitch = (nextTab: 'custom' | 'all' | 'rules') => {
    if (nextTab === tab) return;
    const needsCustom = nextTab === 'custom' && !draft.customSlotNumber;
    const needsVanilla = nextTab === 'all' && Boolean(draft.customSlotNumber);
    if ((needsCustom || needsVanilla) && !confirmDiscardUnsaved()) return;
    setTab(nextTab);
    if (needsCustom) {
      loadItemIntoEditor(customCatalog[0], true);
    } else if (needsVanilla) {
      const potion = vanillaCatalog.find((x) => x.macro === 'ITEM_POTION') || vanillaCatalog[0];
      if (potion) loadItemIntoEditor(potion, true);
    }
  };

  useEffect(() => {
    drawIconPreview(previewCanvasRef.current, draft.iconPixels, draft.iconPalette, 3);
  }, [draft.iconPixels, draft.iconPalette, tab]);

  const handleSaveItem = () => {
    if (draft.customSlotNumber && draft.scriptDirty) {
      const lbl = `EventScript_StudioCustomItem_${draft.customSlotNumber}::`;
      const script = draft.customScript || '';
      if (!script.includes(lbl)) {
        onNotify(`⚠️ 保存失败：全局脚本必须保留标签「${lbl}」，否则云端编译会报 undefined reference 哦~`);
        return;
      }
      if (!/^[ \t]*(end|return|goto[ \t]+\S+)[ \t]*(@.*)?$/m.test(script)) {
        onNotify('⚠️ 保存失败：全局脚本里找不到 end / goto 结尾，游戏会卡死。请在最后加上 releaseall 和 end~');
        return;
      }
    }
    engine.applyItemData(draft);
    setUnsaved(false);
    setSaveTick((t) => t + 1);
    onItemsUpdated();
    onNotify(
      `✅ 已保存「${draft.name}」(${draft.itemMacro})！数值与图标已热写入 32MB ROM，点「源码合体」推送即可永久写入云端源码~`
    );
  };

  const handleImportIconPng = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const img = await decodeImageFileToRgba(file);
      // Key the top-left background color to alpha=0 on the SOURCE image first,
      // because fitRgbaToCanvas pads non-square images with transparent pixels at (0,0).
      const src = new Uint8ClampedArray(img.rgba);
      if (iconKeyTopLeft && src.length >= 4 && src[3] >= 128) {
        const kr = src[0];
        const kg = src[1];
        const kb = src[2];
        for (let off = 0; off + 3 < src.length; off += 4) {
          if (
            Math.abs(src[off] - kr) <= 4 &&
            Math.abs(src[off + 1] - kg) <= 4 &&
            Math.abs(src[off + 2] - kb) <= 4
          ) {
            src[off + 3] = 0;
          }
        }
      }
      const fitted = fitRgbaToCanvas(src, img.width, img.height, 24, 24, false);
      const q = quantizeRgbaToIndexed16(fitted, 24, 24, {
        useTopLeftAsTransparent: false,
      });
      setDraft((prev) => ({
        ...prev,
        iconPixels: q.pixels,
        iconPalette: q.palette,
        iconDirty: true,
      }));
      setUnsaved(true);
      onNotify(`已将 ${file.name} 智能量化为 24×24 GBA 16色道具图标！记得点下方「保存该道具改动」~`);
    } catch (err: any) {
      onNotify(`导入道具图标失败：${err?.message || String(err)}`);
    }
  };

  const handleExportIconPng = async () => {
    try {
      const blob = await exportIndexedSheetToPngBlob(draft.iconPixels, 24, 24, draft.iconPalette);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${draft.itemMacro.toLowerCase()}_icon_24x24.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      onNotify(`已导出 ${draft.itemMacro.toLowerCase()}_icon_24x24.png！`);
    } catch (err: any) {
      onNotify(`导出失败：${err?.message || String(err)}`);
    }
  };

  const handleApplyPresetScript = () => {
    const slot = draft.customSlotNumber || 1;
    const martItems = presetMartCsv
      .split(/[,，\s]+/)
      .map((s) => s.trim().toUpperCase())
      .filter((s) => /^ITEM_[A-Z0-9_]+$/.test(s) && s !== 'ITEM_NONE');
    if (presetKind === 'pocket_mart' && martItems.length === 0) {
      onNotify('⚠️ 商店货单是空的（需要 ITEM_ 开头的宏名），已自动用默认货单：精灵球/超级球/高级球/伤药/神奇糖果~');
    }
    const generated = generateCustomItemScript({
      slot,
      kind: presetKind,
      message: presetMsg,
      martItems,
      warpMapId: presetWarpMapId,
      warpX: presetWarpX,
      warpY: presetWarpY,
      speciesMacro: presetSpeciesMacro,
      monLevel: presetMonLevel,
      weatherMacro: presetWeather,
    });
    const card = CUSTOM_PRESET_CARDS.find((c) => c.kind === presetKind);
    setDraft((prev) => ({
      ...prev,
      name:
        prev.name.startsWith('Custom Tool') && card ? card.defaultName : prev.name,
      nameDirty: prev.nameDirty || Boolean(prev.name.startsWith('Custom Tool') && card),
      description:
        prev.description.includes('RHH Map Studio') && card ? card.defaultDesc : prev.description,
      descriptionDirty:
        prev.descriptionDirty || Boolean(prev.description.includes('RHH Map Studio') && card),
      customScript: generated,
      scriptDirty: true,
    }));
    setUnsaved(true);
    onNotify(`已为原创道具槽 #${slot} 生成大招脚本！点下方「保存」后即可在「添加NPC向导」里送给玩家~`);
  };

  const cnFontReady = isStudioChineseLoaded();
  const nameByteLen = measureGbaByteLength(draft.name);
  const nameOverLimit = nameByteLen > 19;
  const unsupportedNameChars = findUnsupportedGbaChars(draft.name);
  const unsupportedDescChars = findUnsupportedGbaChars(draft.description);
  const unsupportedPresetMsgChars = findUnsupportedGbaChars(presetMsg);

  const renderItemEditorPane = (isCustomTab: boolean) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
      {/* Top Item Identity + Live 24x24 Preview + Jump to Source Code IDE */}
      <div className="card-box" style={{ gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 260px' }}>
            <div
              style={{
                width: 78,
                height: 78,
                borderRadius: 8,
                background: 'repeating-conic-gradient(#1f2937 0% 25%, #111827 0% 50%) 50% / 12px 12px',
                border: '1px solid var(--border-strong)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <canvas ref={previewCanvasRef} className="pixelated" style={{ width: 72, height: 72 }} />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 700, fontSize: 15, wordBreak: 'break-word' }}>
                #{draft.itemId} {draft.name}
                {unsaved && (
                  <span className="badge" style={{ marginLeft: 6, color: 'var(--accent-amber)' }}>
                    未保存
                  </span>
                )}
              </div>
              <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                {draft.itemMacro}
                {draft.customSlotNumber ? ` · 独立全局槽 #${draft.customSlotNumber}` : ''}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    jumpToSourceIde('src/data/items.h', `[${draft.itemMacro}]`)
                  }
                >
                  <Code2 size={12} /> 去源码工坊直改此道具源码
                </button>
                {isCustomTab && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      jumpToSourceIde(
                        'data/scripts/studio_custom_items.inc',
                        `EventScript_StudioCustomItem_${draft.customSlotNumber || 1}`
                      )
                    }
                  >
                    <FileCode2 size={12} /> 打开全局脚本文件
                  </button>
                )}
              </div>
            </div>
          </div>

          <button type="button" className="btn btn-primary" onClick={handleSaveItem}>
            <CheckCircle2 size={14} /> 保存道具改动
          </button>
        </div>

        {/* Core Editable Fields */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
            gap: 8,
          }}
        >
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
                marginBottom: 3,
              }}
            >
              <label style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                游戏内名称（支持中文/英文 · ≤19字节，约6汉字）
              </label>
              <span
                className="badge mono"
                style={{
                  fontSize: 10.5,
                  color: nameOverLimit ? 'var(--accent-amber)' : 'var(--accent-jade-bright)',
                  flexShrink: 0,
                }}
              >
                {nameByteLen}/19 字节
              </span>
            </div>
            <input
              className="input mono"
              value={draft.name}
              onChange={(e) => {
                setDraft((p) => ({ ...p, name: e.target.value, nameDirty: true }));
                setUnsaved(true);
              }}
            />
            {nameOverLimit && (
              <div style={{ fontSize: 10.5, color: 'var(--accent-amber)', marginTop: 2 }}>
                ⚠️ 当前已占 {nameByteLen}/19 字节，超出部分编译时会自动安全截断
              </div>
            )}
            {cnFontReady ? (
              unsupportedNameChars.length > 0 ? (
                <div style={{ fontSize: 10.5, color: 'var(--accent-amber)', marginTop: 2 }}>
                  ⚠️ 以下字符暂不在4006字库中：{unsupportedNameChars.join(' ')}
                </div>
              ) : (
                <div style={{ fontSize: 10.5, color: 'var(--accent-jade-bright)', marginTop: 2 }}>
                  🈶 原生中文字库已就绪，支持直接输入简体中文！
                </div>
              )
            ) : (
              unsupportedNameChars.length > 0 && (
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  ⏳ 原生中文字库加载中，加载完成后自动校验 4,006 简体中文字符
                </div>
              )
            )}
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 3 }}>
              商店价格 (¥)
            </label>
            <input
              type="number"
              className="input mono"
              min={0}
              max={999999}
              value={draft.price}
              onChange={(e) => {
                setDraft((p) => ({
                  ...p,
                  price: Math.max(0, Math.min(999999, parseInt(e.target.value, 10) || 0)),
                  priceDirty: true,
                }));
                setUnsaved(true);
              }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 3 }}>
              所属背包口袋
            </label>
            <select
              className="input"
              value={draft.pocket}
              onChange={(e) => {
                setDraft((p) => ({ ...p, pocket: parseInt(e.target.value, 10) || 0, pocketDirty: true }));
                setUnsaved(true);
              }}
            >
              {!POCKET_OPTIONS.some((pk) => pk.id === draft.pocket) && (
                <option value={draft.pocket}>原版特殊口袋 (#{draft.pocket} · 保持原值)</option>
              )}
              {POCKET_OPTIONS.map((pk) => (
                <option key={pk.id} value={pk.id}>
                  {pk.cn}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Description + Checkboxes */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 8,
          }}
        >
          <div>
            <label style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 3 }}>
              背包简介（支持中文/英文 · 最多 3 行，每行约 6 汉字 / 18 英文）
            </label>
            <textarea
              className="input mono"
              rows={3}
              style={{ width: '100%', minHeight: 68, resize: 'vertical', fontSize: 11.5 }}
              value={draft.description}
              onChange={(e) => {
                setDraft((p) => ({ ...p, description: e.target.value, descriptionDirty: true }));
                setUnsaved(true);
              }}
            />
            {cnFontReady ? (
              unsupportedDescChars.length > 0 ? (
                <div style={{ fontSize: 10.5, color: 'var(--accent-amber)', marginTop: 2 }}>
                  ⚠️ 以下字符暂不在4006字库中：{unsupportedDescChars.join(' ')}
                </div>
              ) : (
                <div style={{ fontSize: 10.5, color: 'var(--accent-jade-bright)', marginTop: 2 }}>
                  🈶 原生中文字库已就绪，支持直接输入简体中文！
                </div>
              )
            ) : (
              unsupportedDescChars.length > 0 && (
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  ⏳ 原生中文字库加载中，加载完成后自动校验 4,006 简体中文字符
                </div>
              )
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, justifyContent: 'center' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={draft.notConsumed}
                onChange={(e) => {
                  setDraft((p) => ({ ...p, notConsumed: e.target.checked, notConsumedDirty: true }));
                  setUnsaved(true);
                }}
              />
              ♾️ 无限使用不消耗 (<code>notConsumed = TRUE</code>)
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={draft.importance > 0}
                onChange={(e) => {
                  setDraft((p) => ({
                    ...p,
                    importance: e.target.checked ? 1 : 0,
                    importanceDirty: true,
                  }));
                  setUnsaved(true);
                }}
              />
              🔒 重要物品保护（不可丢弃、不可卖店）
            </label>
            {!isCustomTab && (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <select
                  className="input"
                  style={{ flex: '1 1 150px', fontSize: 11.5 }}
                  value={draft.holdEffect}
                  onChange={(e) => {
                    setDraft((p) => ({
                      ...p,
                      holdEffect: parseInt(e.target.value, 10) || 0,
                      holdEffectDirty: true,
                    }));
                    setUnsaved(true);
                  }}
                >
                  {!HOLD_EFFECT_OPTIONS.some((h) => h.id === draft.holdEffect) && (
                    <option value={draft.holdEffect}>
                      原版携带效果 (#{draft.holdEffect} · 保持原值)
                    </option>
                  )}
                  {HOLD_EFFECT_OPTIONS.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.cn}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  className="input mono"
                  style={{ width: 72, fontSize: 11.5 }}
                  min={0}
                  max={255}
                  title="携带效果参数 (holdEffectParam)"
                  value={draft.holdEffectParam}
                  onChange={(e) => {
                    setDraft((p) => ({
                      ...p,
                      holdEffectParam: Math.max(0, Math.min(255, parseInt(e.target.value, 10) || 0)),
                      holdEffectDirty: true,
                    }));
                    setUnsaved(true);
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 24x24 Item Icon PNG Importer & Optional Pixel Canvas */}
      <div className="card-box" style={{ gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
          <span style={{ fontWeight: 600, fontSize: 13 }}>🎨 24×24 道具图标（上传 PNG 或像素手绘）</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={iconKeyTopLeft}
                onChange={(e) => setIconKeyTopLeft(e.target.checked)}
              />
              左上角抠透明
            </label>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => iconFileInputRef.current?.click()}
            >
              <Upload size={12} /> 上传 PNG 图标
            </button>
            <button type="button" className="btn btn-sm" onClick={() => void handleExportIconPng()}>
              <Download size={12} /> 导出 PNG
            </button>
            <button
              type="button"
              className={`btn btn-sm ${showPixelEditor ? 'active' : ''}`}
              onClick={() => setShowPixelEditor((v) => !v)}
            >
              {showPixelEditor ? '收起像素画板' : '展开24×24手绘画板'}
            </button>
            <input
              ref={iconFileInputRef}
              type="file"
              accept="image/png,image/webp,image/jpeg,image/gif"
              style={{ display: 'none' }}
              onChange={(e) => void handleImportIconPng(e)}
            />
          </div>
        </div>

        {/* 16-color icon palette strip */}
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 11, color: 'var(--text-muted)', marginRight: 4 }}>16色板：</span>
          {draft.iconPalette.map((col, idx) => (
            <label
              key={idx}
              title={idx === 0 ? '色号0 (透明背景)' : `色号 ${idx} (${rgbToHex(col)})`}
              style={{
                width: 20,
                height: 20,
                borderRadius: 4,
                background: idx === 0 ? 'repeating-conic-gradient(#475569 0% 25%, #1e293b 0% 50%) 50% / 8px 8px' : rgbToHex(col),
                border: '1px solid rgba(255,255,255,0.28)',
                cursor: idx === 0 ? 'not-allowed' : 'pointer',
                display: 'inline-block',
                position: 'relative',
                overflow: 'hidden',
              }}
            >
              <input
                type="color"
                value={rgbToHex(col)}
                disabled={idx === 0}
                onChange={(e) => {
                  if (idx === 0) return;
                  const [r, g, b] = hexToRgb(e.target.value);
                  const rgb = snapGbaRgb(r, g, b);
                  setDraft((p) => {
                    const nextPal = p.iconPalette.map((c, i) => (i === idx ? rgb : c));
                    return { ...p, iconPalette: nextPal, iconDirty: true };
                  });
                  setUnsaved(true);
                }}
                style={{ opacity: 0, width: '100%', height: '100%', cursor: idx === 0 ? 'not-allowed' : 'pointer' }}
              />
            </label>
          ))}
        </div>

        {showPixelEditor && (
          <PixelSpriteCanvas
            key={draft.itemId}
            width={24}
            height={24}
            pixels={draft.iconPixels}
            palette={draft.iconPalette}
            initialZoom={10}
            allowPaletteEdit
            onChangePixels={(nextPix) => {
              setDraft((p) => ({ ...p, iconPixels: nextPix, iconDirty: true }));
              setUnsaved(true);
            }}
            onChangePalette={(nextPal) => {
              setDraft((p) => ({ ...p, iconPalette: nextPal, iconDirty: true }));
              setUnsaved(true);
            }}
          />
        )}
      </div>

      {/* Custom Global Item Script Preset Builder + Direct EventScript Editor (Tab 3 only) */}
      {isCustomTab && (
        <div className="card-box" style={{ gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            <span style={{ fontWeight: 700, fontSize: 13 }}>
              ⚡ 原创道具使用大招（背包「使用」或按 SELECT 快捷键触发！）
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => jumpToSourceIde('src/item_use.c', 'ItemUseOutOfBattle_StudioCustomItem')}
            >
              <Code2 size={12} /> 看底层 C 分发器 (item_use.c)
            </button>
          </div>

          {/* 6 Zero-Code Preset Cards */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: 6,
            }}
          >
            {CUSTOM_PRESET_CARDS.map((card) => (
              <button
                key={card.kind}
                type="button"
                className={`card-box ${presetKind === card.kind ? 'active' : ''}`}
                style={{
                  textAlign: 'left',
                  padding: 8,
                  cursor: 'pointer',
                  borderColor:
                    presetKind === card.kind ? 'var(--accent-jade-bright)' : 'var(--border-default)',
                  background:
                    presetKind === card.kind ? 'var(--accent-jade-soft)' : 'var(--bg-surface)',
                }}
                onClick={() => {
                  setPresetKind(card.kind);
                  if (card.kind === 'pocket_heal') {
                    setPresetMsg('Your party was fully\nhealed and restored!');
                  } else if (card.kind === 'pocket_mart') {
                    setPresetMsg('Welcome to the Portable\nPocket Mart!');
                  } else if (card.kind === 'warp_stone') {
                    setPresetMsg('Warping with the\nTeleport Stone...');
                  } else if (card.kind === 'gift_mon') {
                    setPresetMsg('A Pokemon appeared\nfrom the special item!');
                  } else if (card.kind === 'weather_orb') {
                    setPresetMsg('The surrounding weather\nshifted dramatically!');
                  }
                }}
              >
                <div style={{ fontWeight: 600, fontSize: 12 }}>{card.title}</div>
                <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {card.desc}
                </div>
              </button>
            ))}
          </div>

          {/* Preset-specific parameters */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}>
            {presetKind !== 'pocket_pc' && (
              <div style={{ flex: '1 1 200px' }}>
                <label style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 2 }}>
                  使用提示语（支持中文/英文，自动换行翻页）
                </label>
                <textarea
                  className="input mono"
                  rows={2}
                  style={{ width: '100%', minHeight: 52, fontSize: 11.5 }}
                  placeholder="支持直接输入简体中文或英文，超长会自动按宽度换行/翻页"
                  value={presetMsg}
                  onChange={(e) => setPresetMsg(e.target.value)}
                />
                {cnFontReady && unsupportedPresetMsgChars.length > 0 && (
                  <div style={{ fontSize: 10.5, color: 'var(--accent-amber)', marginTop: 2 }}>
                    ⚠️ 以下字符暂不在4006字库中：{unsupportedPresetMsgChars.join(' ')}
                  </div>
                )}
              </div>
            )}

            {presetKind === 'pocket_mart' && (
              <div style={{ flex: '1 1 260px' }}>
                <label style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 2 }}>
                  商店货单（用逗号分隔 ITEM_* 宏名）
                </label>
                <input
                  className="input mono"
                  value={presetMartCsv}
                  onChange={(e) => setPresetMartCsv(e.target.value)}
                />
              </div>
            )}

            {presetKind === 'warp_stone' && (
              <>
                <div style={{ flex: '1 1 180px' }}>
                  <label style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 2 }}>
                    目标地图
                  </label>
                  <select
                    className="input"
                    value={presetWarpMapId}
                    onChange={(e) => setPresetWarpMapId(e.target.value)}
                  >
                    {allMapsFlat.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div style={{ width: 64 }}>
                  <label style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 2 }}>
                    X 坐标
                  </label>
                  <input
                    type="number"
                    className="input mono"
                    value={presetWarpX}
                    onChange={(e) => setPresetWarpX(parseInt(e.target.value, 10) || 0)}
                  />
                </div>
                <div style={{ width: 64 }}>
                  <label style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 2 }}>
                    Y 坐标
                  </label>
                  <input
                    type="number"
                    className="input mono"
                    value={presetWarpY}
                    onChange={(e) => setPresetWarpY(parseInt(e.target.value, 10) || 0)}
                  />
                </div>
              </>
            )}

            {presetKind === 'gift_mon' && (
              <>
                <div style={{ flex: '1 1 180px' }}>
                  <label style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 2 }}>
                    赠送宝可梦
                  </label>
                  <input
                    className="input"
                    style={{ marginBottom: 4 }}
                    placeholder={`搜索 ${speciesList.length} 种宝可梦：皮卡丘 / Pikachu / #25`}
                    value={speciesQuery}
                    onChange={(e) => setSpeciesQuery(e.target.value)}
                  />
                  <select
                    className="input"
                    value={presetSpeciesMacro}
                    onChange={(e) => setPresetSpeciesMacro(e.target.value)}
                  >
                    {filteredGiftSpecies.map((sp) => (
                      <option key={sp.id} value={sp.macro}>
                        #{sp.id} {sp.cn} ({sp.en})
                      </option>
                    ))}
                  </select>
                </div>
                <div style={{ width: 70 }}>
                  <label style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 2 }}>
                    等级
                  </label>
                  <input
                    type="number"
                    className="input mono"
                    min={1}
                    max={100}
                    value={presetMonLevel}
                    onChange={(e) => setPresetMonLevel(parseInt(e.target.value, 10) || 5)}
                  />
                </div>
              </>
            )}

            {presetKind === 'weather_orb' && (
              <div style={{ flex: '1 1 200px' }}>
                <label style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 2 }}>
                  目标天气
                </label>
                <select
                  className="input"
                  value={presetWeather}
                  onChange={(e) => setPresetWeather(e.target.value)}
                >
                  {WEATHER_OPTIONS.map((w) => (
                    <option key={w.macro} value={w.macro}>
                      {w.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button type="button" className="btn btn-primary" onClick={handleApplyPresetScript}>
              <Wand2 size={13} /> 生成并填入下方脚本
            </button>
          </div>

          {/* Direct Global EventScript Editor */}
          <div>
            <label style={{ display: 'block', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 3 }}>
              全局事件脚本（自由修改，必须保留 <code>EventScript_StudioCustomItem_{draft.customSlotNumber}::</code> 与 <code>releaseall</code> / <code>end</code>）
            </label>
            <textarea
              className="input mono"
              spellCheck={false}
              rows={9}
              style={{
                width: '100%',
                minHeight: 180,
                fontSize: 11.5,
                lineHeight: 1.45,
                background: '#0b1018',
                color: '#e2e8f0',
                whiteSpace: 'pre',
                overflowX: 'auto',
              }}
              value={draft.customScript || ''}
              onChange={(e) => {
                setDraft((p) => ({ ...p, customScript: e.target.value, scriptDirty: true }));
                setUnsaved(true);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="modal-overlay" onClick={guardedClose}>
      <div
        className="modal-window"
        style={{ width: 'min(1080px, 100%)', maxHeight: '94vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="panel-head" style={{ minHeight: 46, padding: '6px 14px', flexShrink: 0 }}>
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
            <Backpack size={17} color="var(--accent-jade-bright)" />
            全局道具工坊 · 16 原创神器槽 + 870+ 道具编辑 + 全局规则开关
          </span>
          <button className="btn btn-sm btn-icon" onClick={guardedClose} aria-label="关闭">
            <X size={15} />
          </button>
        </div>

        {/* 3-Tab Switcher Bar */}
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
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'custom' ? 'active' : ''}`}
              onClick={() => handleTabSwitch('custom')}
            >
              <Sparkles size={13} /> 1. 原创全局道具槽 (16个)
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'all' ? 'active' : ''}`}
              onClick={() => handleTabSwitch('all')}
            >
              <Backpack size={13} /> 2. 原版全道具修改 ({vanillaCatalog.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'rules' ? 'active' : ''}`}
              onClick={() => handleTabSwitch('rules')}
            >
              <Settings2 size={13} /> 3. 全局规则开关 (config/item.h)
            </button>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => jumpToSourceIde('include/config/item.h')}
          >
            <Code2 size={13} /> 切到「自由源码工坊」
          </button>
        </div>

        {/* Main Scrollable Body */}
        <div className="panel-body">
          {tab === 'rules' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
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
                  💡 这里的开关直接同步到 <code>include/config/item.h</code>，点顶部「源码合体」推送云端编译即全游戏生效！
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => jumpToSourceIde('include/config/item.h')}
                >
                  <Code2 size={12} /> 在源码工坊直改全部宏定义
                </button>
              </div>

              {/* Shiny Charm Numeric Roll Control */}
              <div
                className="card-box"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>
                    ✨ 闪耀护符额外闪光判定次数 (I_SHINY_CHARM_ADDITIONAL_ROLLS)
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    原版默认为 2 次；调到 6~10 次后拿到闪耀护符抓闪光宝可梦会爽很多！（填 0 表示关闭加成）
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="number"
                    className="input mono"
                    style={{ width: 76, textAlign: 'center', fontWeight: 700 }}
                    min={0}
                    max={20}
                    value={itemConfigFlags.I_SHINY_CHARM_ADDITIONAL_ROLLS}
                    onChange={(e) =>
                      onChangeItemConfigFlags({
                        ...itemConfigFlags,
                        I_SHINY_CHARM_ADDITIONAL_ROLLS: Math.max(
                          0,
                          Math.min(20, parseInt(e.target.value, 10) || 0)
                        ),
                      })
                    }
                  />
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>次</span>
                </div>
              </div>

              {ITEM_CONFIG_TOGGLES.map((cfg) => (
                <label
                  key={cfg.key}
                  className="card-box"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    cursor: 'pointer',
                    borderColor: itemConfigFlags[cfg.key]
                      ? 'hsla(156, 68%, 48%, 0.45)'
                      : 'var(--border-default)',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>
                      {cfg.title}{' '}
                      <span className="badge" style={{ marginLeft: 4 }}>
                        {cfg.tag}
                      </span>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                      {cfg.desc}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    style={{ width: 18, height: 18, flexShrink: 0 }}
                    checked={Boolean(itemConfigFlags[cfg.key])}
                    onChange={(e) =>
                      onChangeItemConfigFlags({
                        ...itemConfigFlags,
                        [cfg.key]: e.target.checked,
                      })
                    }
                  />
                </label>
              ))}
            </div>
          ) : tab === 'custom' ? (
            <div className="art-studio-layout">
              {/* Left Column: 16 Dedicated Global Custom Item Slots */}
              <div className="card-box art-studio-picker" style={{ gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 600, fontSize: 13 }}>16 个独立原创道具槽</span>
                  <span className="badge" style={{ color: 'var(--accent-amber)' }}>
                    联动 NPC 赠送
                  </span>
                </div>
                <div className="art-studio-picker-list">
                  {customCatalog.map((entry) => {
                    const isEdited = engine.editedItems.has(entry.id);
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        className={`map-tree-btn ${selectedItemId === entry.id ? 'active' : ''}`}
                        onClick={() => loadItemIntoEditor(entry)}
                      >
                        <span
                          style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            color: 'var(--accent-amber)',
                            fontWeight: 600,
                          }}
                        >
                          {entry.cn}
                        </span>
                        {isEdited && (
                          <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                            已改
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {renderItemEditorPane(true)}
            </div>
          ) : (
            <div className="art-studio-layout">
              {/* Left Column: Searchable 870+ Vanilla Items */}
              <div className="card-box art-studio-picker" style={{ gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontWeight: 600, fontSize: 13 }}>搜索全道具 ({vanillaCatalog.length})</span>
                  <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                    {itemSearch.trim() ? `匹配 ${filteredVanillaItems.length} 项` : `前 ${filteredVanillaItems.length} 项`}
                  </span>
                </div>
                <div style={{ position: 'relative' }}>
                  <Search size={13} style={{ position: 'absolute', left: 8, top: 9, color: 'var(--text-muted)' }} />
                  <input
                    className="input"
                    style={{ paddingLeft: 26, paddingRight: itemSearch ? 28 : 8 }}
                    placeholder="搜 伤药 / 大师球 / 剩饭 / #28 (回车切换)"
                    value={itemSearch}
                    onChange={(e) => setItemSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && filteredVanillaItems.length > 0) {
                        loadItemIntoEditor(filteredVanillaItems[0]);
                      }
                    }}
                  />
                  {itemSearch && (
                    <button
                      type="button"
                      aria-label="清空搜索"
                      onClick={() => setItemSearch('')}
                      style={{
                        position: 'absolute',
                        right: 4,
                        top: 4,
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
                      <X size={12} />
                    </button>
                  )}
                </div>

                {/* Pocket Quick Filter Pills */}
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {[
                    { id: -1, label: '全部' },
                    { id: 0, label: '道具' },
                    { id: 1, label: '精灵球' },
                    { id: 2, label: '学习器' },
                    { id: 3, label: '树果' },
                    { id: 4, label: '重要' },
                  ].map((pf) => (
                    <button
                      key={pf.id}
                      type="button"
                      className={`btn btn-sm ${pocketFilter === pf.id ? 'active' : ''}`}
                      style={{ height: 22, fontSize: 10.5, padding: '0 6px' }}
                      onClick={() => setPocketFilter(pf.id)}
                    >
                      {pf.label}
                    </button>
                  ))}
                </div>

                <div className="art-studio-picker-list">
                  {filteredVanillaItems.map((entry) => {
                    const isEdited = engine.editedItems.has(entry.id);
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        className={`map-tree-btn ${selectedItemId === entry.id ? 'active' : ''}`}
                        onClick={() => loadItemIntoEditor(entry)}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          #{entry.id} {entry.cn}{' '}
                          <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{entry.en}</span>
                        </span>
                        {isEdited && (
                          <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                            已改
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {filteredVanillaItems.length === 0 && (
                    <div style={{ padding: 14, textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
                      未找到「{itemSearch}」，换个中文/英文名或道具编号试试~
                    </div>
                  )}
                </div>
              </div>

              {renderItemEditorPane(false)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
