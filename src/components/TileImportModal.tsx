import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Layers, PackagePlus, Sparkles, Upload, X } from 'lucide-react';
import { renderMetatileAtlas } from '../rom/canvasRenderer';
import { cloneDecodedTileset, RhhRomEngine } from '../rom/rhhRomEngine';
import {
  findUnusedSecondaryPaletteSlots,
  generatePresetPixelArtAsset,
  importMetatilesFromDonorTileset,
  importRgbaImageAsMetatiles,
  type MultiTileStamp,
} from '../rom/tileImporter';
import type { EditableMapState, RhhManifest } from '../rom/types';

const TILESET_CN_HINTS: Record<string, string> = {
  gTileset_Petalburg: '未白镇 / 古辰镇 / 橙华市',
  gTileset_Rustboro: '卡那兹市 (现代高楼/石砖)',
  gTileset_Dewford: '武斗镇 (海岛木屋)',
  gTileset_Slateport: '凯那市 (海港/灯塔/集市)',
  gTileset_Mauville: '紫堇市 (电玩城/自行车道)',
  gTileset_Lavaridge: '釜炎镇 (温泉/火山灰)',
  gTileset_Fallarbor: '秋叶镇 (陨石坑/荒原)',
  gTileset_Fortree: '茵郁市 (森林树屋/吊桥)',
  gTileset_Lilycove: '水静市 (百货大楼/美术馆)',
  gTileset_Mossdeep: '绿岭市 (宇宙中心/海岛)',
  gTileset_Sootopolis: '琉璃市 (纯白神殿/觉醒祠堂)',
  gTileset_EverGrande: '彩幽市 (宝可梦联盟/瀑布)',
  gTileset_Pacifidlog: '暮水镇 (水上浮木小镇)',
  gTileset_Cave: '自然洞窟与山道岩石',
  gTileset_PokemonCenter: '宝可梦中心室内',
  gTileset_Shop: '友好商店室内',
  gTileset_InsideBuilding: '通用民居室内家具',
  gTileset_BrendansMaysHouse: '主角家卧室与客厅',
  gTileset_Lab: '小田卷博士研究所',
  gTileset_BattleFrontierOutsideWest: '对战开拓区室外(西)',
  gTileset_BattleFrontierOutsideEast: '对战开拓区室外(东)',
  gTileset_BattlePyramid: '对战金字塔',
  gTileset_BattlePalace: '对战宫殿',
};

const COMMON_BEHAVIORS: { id: number; label: string }[] = [
  { id: 0x00, label: '0x00 · MB_NORMAL (普通地面/墙体)' },
  { id: 0x02, label: '0x02 · MB_TALL_GRASS (高草丛·触发陆地遇敌)' },
  { id: 0x03, label: '0x03 · MB_LONG_GRASS (深草丛·遇敌)' },
  { id: 0x10, label: '0x10 · MB_POND_WATER (池塘水面·可冲浪)' },
  { id: 0x12, label: '0x12 · MB_DEEP_WATER (深水·可潜水)' },
  { id: 0x13, label: '0x13 · MB_WATERFALL (瀑布·可攀瀑)' },
  { id: 0x15, label: '0x15 · MB_OCEAN_WATER (海洋水面·可冲浪)' },
  { id: 0x20, label: '0x20 · MB_ICE (滑冰地面)' },
  { id: 0x21, label: '0x21 · MB_SAND (沙滩·留脚印)' },
  { id: 0x28, label: '0x28 · MB_HOT_SPRINGS (温泉水)' },
  { id: 0x38, label: '0x38 · MB_JUMP_EAST (向东单向跳台)' },
  { id: 0x39, label: '0x39 · MB_JUMP_WEST (向西单向跳台)' },
  { id: 0x3a, label: '0x3A · MB_JUMP_NORTH (向北单向跳台)' },
  { id: 0x3b, label: '0x3B · MB_JUMP_SOUTH (向南单向跳台)' },
  { id: 0x69, label: '0x69 · MB_ANIMATED_DOOR (建筑开门动画点)' },
];

interface TileImportModalProps {
  engine: RhhRomEngine;
  manifest: RhhManifest;
  currentMap: EditableMapState;
  selectedMetatileId: number;
  onApplyMapMutation: (
    description: string,
    mutator: (draft: EditableMapState) => void,
    newStamp?: MultiTileStamp,
    recommendedCollision?: number
  ) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

export const TileImportModal: React.FC<TileImportModalProps> = ({
  engine,
  manifest,
  currentMap,
  selectedMetatileId,
  onApplyMapMutation,
  onNotify,
  onClose,
}) => {
  const [tab, setTab] = useState<'donor' | 'png' | 'metatile'>('donor');

  const secondaryTilesets = useMemo(
    () => manifest.tilesets.filter((t) => t.isSecondary),
    [manifest]
  );

  // ==================== TAB 1: CROSS-TILESET IMPORT ====================
  const [donorName, setDonorName] = useState<string>(() => {
    const def = secondaryTilesets.find(
      (t) => t.name === 'gTileset_Sootopolis' && t.offset !== currentMap.secondaryTileset.structOffset
    );
    return def?.name || secondaryTilesets[0]?.name || 'gTileset_Rustboro';
  });
  const defaultStartRow = currentMap.isFrlg ? 80 : 64;
  const [donorPalSlot, setDonorPalSlot] = useState<number>(-1);
  const [selRect, setSelRect] = useState<{ x0: number; y0: number; x1: number; y1: number }>({
    x0: 0,
    y0: defaultStartRow,
    x1: 1,
    y1: defaultStartRow + 1,
  });
  const dragStartRef = useRef<{ cx: number; cy: number } | null>(null);
  const donorCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const donorTilesetObj = useMemo(() => {
    const info = manifest.tilesets.find((t) => t.name === donorName);
    if (!info) return null;
    return engine.decodeTilesetAtOffset(info.offset, currentMap.isFrlg, info.name);
  }, [donorName, engine, manifest, currentMap.isFrlg]);

  const donorAtlas = useMemo(() => {
    if (!donorTilesetObj) return null;
    return renderMetatileAtlas(currentMap.primaryTileset, donorTilesetObj);
  }, [donorTilesetObj, currentMap.primaryTileset]);

  useEffect(() => {
    if (tab !== 'donor') return;
    const canvas = donorCanvasRef.current;
    if (!canvas || !donorAtlas) return;

    // Show ONLY the secondary tileset portion (starting at row `numPrimary / 8`) for super clean browsing!
    const startRow = Math.floor(donorAtlas.numPrimary / 8);
    const totalRows = Math.ceil(donorAtlas.totalMetatiles / 8);
    const visibleRows = Math.max(1, totalRows - startRow);
    const scale = 2; // 8 * 32 = 256px wide
    canvas.width = 8 * 16 * scale;
    canvas.height = visibleRows * 16 * scale;

    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      donorAtlas.canvas,
      0,
      startRow * 16,
      128,
      visibleRows * 16,
      0,
      0,
      canvas.width,
      canvas.height
    );

    // Grid
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= 8; x++) {
      ctx.moveTo(x * 32 + 0.5, 0);
      ctx.lineTo(x * 32 + 0.5, canvas.height);
    }
    for (let y = 0; y <= visibleRows; y++) {
      ctx.moveTo(0, y * 32 + 0.5);
      ctx.lineTo(canvas.width, y * 32 + 0.5);
    }
    ctx.stroke();

    // Selection box
    const minX = Math.min(selRect.x0, selRect.x1);
    const maxX = Math.max(selRect.x0, selRect.x1);
    const minY = Math.min(selRect.y0, selRect.y1) - startRow;
    const maxY = Math.max(selRect.y0, selRect.y1) - startRow;

    if (minY >= 0) {
      ctx.strokeStyle = '#29e39a';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(
        minX * 32 + 1,
        minY * 32 + 1,
        (maxX - minX + 1) * 32 - 2,
        (maxY - minY + 1) * 32 - 2
      );
      ctx.fillStyle = 'rgba(41, 227, 154, 0.16)';
      ctx.fillRect(
        minX * 32 + 1,
        minY * 32 + 1,
        (maxX - minX + 1) * 32 - 2,
        (maxY - minY + 1) * 32 - 2
      );
    }
  }, [tab, donorAtlas, selRect]);

  const donorCellFromEvent = (clientX: number, clientY: number) => {
    const canvas = donorCanvasRef.current;
    if (!canvas || !donorAtlas) return null;
    const rect = canvas.getBoundingClientRect();
    const startRow = Math.floor(donorAtlas.numPrimary / 8);
    const cx = Math.max(0, Math.min(7, Math.floor(((clientX - rect.left) / rect.width) * 8)));
    const visRows = canvas.height / 32;
    const cyVis = Math.max(
      0,
      Math.min(visRows - 1, Math.floor(((clientY - rect.top) / rect.height) * visRows))
    );
    return { cx, cy: startRow + cyVis };
  };

  const handleImportDonorSelection = () => {
    if (!donorTilesetObj || !donorAtlas) return;
    const minX = Math.min(selRect.x0, selRect.x1);
    const maxX = Math.max(selRect.x0, selRect.x1);
    const minY = Math.min(selRect.y0, selRect.y1);
    const maxY = Math.max(selRect.y0, selRect.y1);
    const cols = maxX - minX + 1;
    const rows = maxY - minY + 1;

    const ids: number[] = [];
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const id = y * 8 + x;
        if (id < donorAtlas.totalMetatiles) {
          ids.push(id);
        }
      }
    }
    if (ids.length === 0) return;

    try {
      const previewSec = cloneDecodedTileset(currentMap.secondaryTileset);
      const res = importMetatilesFromDonorTileset({
        destPrimary: currentMap.primaryTileset,
        destSecondary: previewSec,
        donorPrimary: currentMap.primaryTileset,
        donorSecondary: donorTilesetObj,
        donorMetatileIds: ids,
        gridCols: cols,
        gridRows: rows,
        preferredPaletteSlot: donorPalSlot,
      });

      onApplyMapMutation(
        `跨集导入 ${cols}×${rows} 图块 (${donorName.replace('gTileset_', '')})`,
        (draft) => {
          draft.secondaryTileset = previewSec;
          draft.secondaryTilesetDirty = true;
        },
        res.stamp
      );
      onNotify(
        `成功导入 ${res.addedCount} 个图块（占用调色板 #${res.paletteSlotUsed}，新增 ${res.tilesAllocated} 个 8×8 瓦片），已自动装备 ${cols}×${rows} 印章！`
      );
      onClose();
    } catch (err: any) {
      onNotify(`导入失败: ${err?.message || String(err)}`);
    }
  };

  // ==================== TAB 2: PNG / PRESET PORYTILES IMPORT ====================
  const [pngAsset, setPngAsset] = useState<{
    width: number;
    height: number;
    rgba: Uint8ClampedArray;
    label: string;
    defaultCollision: number;
  }>(() => generatePresetPixelArtAsset('sakura_tree'));
  const [useTopLeftKey, setUseTopLeftKey] = useState(false);
  const [baseGroundId, setBaseGroundId] = useState(1); // 0x001 standard grass
  const [pngBehavior, setPngBehavior] = useState(0);
  const [pngLayerType, setPngLayerType] = useState(0);
  const [pngPalSlot, setPngPalSlot] = useState(-1);
  const pngPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (tab !== 'png') return;
    const canvas = pngPreviewCanvasRef.current;
    if (!canvas) return;
    const scale = 3;
    canvas.width = pngAsset.width * scale;
    canvas.height = pngAsset.height * scale;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;

    // Checkerboard for transparent pixels
    for (let y = 0; y < canvas.height; y += 12) {
      for (let x = 0; x < canvas.width; x += 12) {
        ctx.fillStyle = ((x + y) / 12) % 2 === 0 ? '#182220' : '#24322f';
        ctx.fillRect(x, y, 12, 12);
      }
    }

    const tmp = document.createElement('canvas');
    tmp.width = pngAsset.width;
    tmp.height = pngAsset.height;
    tmp
      .getContext('2d')!
      .putImageData(
        new ImageData(new Uint8ClampedArray(pngAsset.rgba), pngAsset.width, pngAsset.height),
        0,
        0
      );
    ctx.drawImage(tmp, 0, 0, canvas.width, canvas.height);

    // 16x16 metatile slice lines
    ctx.strokeStyle = 'rgba(41, 227, 154, 0.55)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= pngAsset.width; x += 16) {
      ctx.moveTo(x * scale + 0.5, 0);
      ctx.lineTo(x * scale + 0.5, canvas.height);
    }
    for (let y = 0; y <= pngAsset.height; y += 16) {
      ctx.moveTo(0, y * scale + 0.5);
      ctx.lineTo(canvas.width, y * scale + 0.5);
    }
    ctx.stroke();
  }, [tab, pngAsset]);

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const clampedW = Math.min(256, Math.max(16, Math.ceil(img.width / 16) * 16));
      const clampedH = Math.min(256, Math.max(16, Math.ceil(img.height / 16) * 16));
      const c = document.createElement('canvas');
      c.width = clampedW;
      c.height = clampedH;
      const ctx = c.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, clampedW, clampedH);
      setPngAsset({
        width: clampedW,
        height: clampedH,
        rgba: data.data,
        label: file.name,
        defaultCollision: 0,
      });
    };
    img.src = URL.createObjectURL(file);
  };

  const handleImportPng = () => {
    try {
      const previewSec = cloneDecodedTileset(currentMap.secondaryTileset);
      const res = importRgbaImageAsMetatiles({
        destPrimary: currentMap.primaryTileset,
        destSecondary: previewSec,
        rgba: pngAsset.rgba,
        imgWidth: pngAsset.width,
        imgHeight: pngAsset.height,
        useTopLeftColorAsTransparent: useTopLeftKey,
        baseGroundMetatileId: baseGroundId,
        layerType: pngLayerType,
        behavior: pngBehavior,
        targetPaletteSlot: pngPalSlot,
      });

      onApplyMapMutation(
        `导入自定义图块 (${pngAsset.label})`,
        (draft) => {
          draft.secondaryTileset = previewSec;
          draft.secondaryTilesetDirty = true;
        },
        res.stamp,
        pngAsset.defaultCollision
      );
      onNotify(
        `已自动切块并量化为 16 色调色板 (#${res.paletteSlotUsed})！新增 ${res.addedCount} 个图块，直接在地图点击即可盖章摆放！`
      );
      onClose();
    } catch (err: any) {
      onNotify(`PNG 导入失败: ${err?.message || String(err)}`);
    }
  };

  // ==================== TAB 3: SWITCH TILESET / EDIT METATILE BEHAVIOR ====================
  const numMetaPrimary = currentMap.isFrlg ? 640 : 512;
  const isEditingSecondaryMeta = selectedMetatileId >= numMetaPrimary;
  const localEditIdx = isEditingSecondaryMeta
    ? selectedMetatileId - numMetaPrimary
    : selectedMetatileId;
  const currentRawAttr = isEditingSecondaryMeta
    ? currentMap.secondaryTileset.metatileAttributes[localEditIdx] || 0
    : currentMap.primaryTileset.metatileAttributes[localEditIdx] || 0;
  const [editBehavior, setEditBehavior] = useState<number>(currentRawAttr & 0xff);
  const [editLayerType, setEditLayerType] = useState<number>((currentRawAttr >>> 12) & 0x0f);
  const [switchSecName, setSwitchSecName] = useState<string>(currentMap.secondaryTileset.name);

  const freeSlots = useMemo(
    () =>
      findUnusedSecondaryPaletteSlots(
        currentMap.secondaryTileset,
        currentMap.isFrlg ? 7 : 6
      ),
    [currentMap.secondaryTileset, currentMap.isFrlg]
  );

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-window" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head" style={{ height: 44, padding: '0 14px' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-primary)', fontSize: 13.5 }}>
            <PackagePlus size={16} color="var(--accent-jade-bright)" />
            导入与管理地图块 ({currentMap.label})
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
          <button
            className={`btn btn-sm ${tab === 'donor' ? 'active' : ''}`}
            onClick={() => setTab('donor')}
          >
            <PackagePlus size={13} /> 1. 从其他城镇/图块集跨集导入
          </button>
          <button
            className={`btn btn-sm ${tab === 'png' ? 'active' : ''}`}
            onClick={() => setTab('png')}
          >
            <ImagePlus size={13} /> 2. 导入外部 PNG / 内置像素素材包
          </button>
          <button
            className={`btn btn-sm ${tab === 'metatile' ? 'active' : ''}`}
            onClick={() => setTab('metatile')}
          >
            <Layers size={13} /> 3. 切换副图块集 / 图块行为属性
          </button>
        </div>

        {/* Capacity Status Banner */}
        <div
          style={{
            padding: '6px 14px',
            background: 'var(--bg-input)',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
            fontSize: 11.5,
            fontFamily: 'var(--font-mono)',
            color: 'var(--text-secondary)',
          }}
        >
          <span>
            当前副图块集: <b style={{ color: 'var(--text-primary)' }}>{currentMap.secondaryTileset.name}</b>
          </span>
          <span>
            8×8瓦片: {currentMap.secondaryTileset.usedTilesCount}/{currentMap.secondaryTileset.maxTiles} · 16×16图块:{' '}
            {currentMap.secondaryTileset.usedMetatilesCount}/{currentMap.secondaryTileset.maxMetatiles}
          </span>
          <span style={{ color: 'var(--accent-jade-bright)' }}>
            空闲16色调色板槽: {freeSlots.length > 0 ? freeSlots.map((s) => `#${s}`).join(', ') : '已满(将智能重映射颜色)'}
          </span>
        </div>

        <div className="panel-body" style={{ padding: 14 }}>
          {tab === 'donor' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: 14 }}>
              <div className="card-box">
                <div>
                  <label className="field-lbl">选择来源地图图块集 (共 {secondaryTilesets.length} 套 ROM 原生副图块集)</label>
                  <select
                    className="select mono"
                    value={donorName}
                    onChange={(e) => {
                      setDonorName(e.target.value);
                      setSelRect({
                        x0: 0,
                        y0: defaultStartRow,
                        x1: 1,
                        y1: defaultStartRow + 1,
                      });
                    }}
                  >
                    {secondaryTilesets.map((t) => (
                      <option key={t.name} value={t.name}>
                        {t.name.replace('gTileset_', '')}
                        {TILESET_CN_HINTS[t.name] ? ` — ${TILESET_CN_HINTS[t.name]}` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="field-lbl">目标调色板分配策略</label>
                  <select
                    className="select mono"
                    value={donorPalSlot}
                    onChange={(e) => setDonorPalSlot(parseInt(e.target.value, 10))}
                  >
                    <option value={-1}>自动无损分配空闲槽位 (推荐)</option>
                    {[6, 7, 8, 9, 10, 11, 12].map((p) => (
                      <option key={p} value={p}>
                        指定写入副调色板槽 #{p} {freeSlots.includes(p) ? '(当前空闲)' : '(覆盖)'}
                      </option>
                    ))}
                  </select>
                </div>

                <div
                  style={{
                    padding: 10,
                    borderRadius: 6,
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-subtle)',
                    fontSize: 12,
                    color: 'var(--text-secondary)',
                  }}
                >
                  <div style={{ color: 'var(--text-primary)', fontWeight: 600, marginBottom: 4 }}>
                    操作提示（支持框选整栋建筑/整棵树）：
                  </div>
                  在右侧图块盘上<b>点按或按住拖拽框选矩形区域</b>，当前已选{' '}
                  <b style={{ color: 'var(--accent-jade-bright)' }}>
                    {Math.abs(selRect.x1 - selRect.x0) + 1} × {Math.abs(selRect.y1 - selRect.y0) + 1}
                  </b>{' '}
                  个图块。导入后会自动变为多格组合印章，在地图上点一下即可整块盖章！
                </div>

                <button
                  className="btn btn-primary"
                  style={{ height: 38 }}
                  onClick={handleImportDonorSelection}
                >
                  <PackagePlus size={15} />
                  一键导入选中图块 ({Math.abs(selRect.x1 - selRect.x0) + 1}×
                  {Math.abs(selRect.y1 - selRect.y0) + 1}) 到当前地图
                </button>
              </div>

              <div className="card-box" style={{ alignItems: 'center' }}>
                <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                  <span>在下方按住拖动可框选多格建筑/装饰:</span>
                  <span className="badge">{donorName.replace('gTileset_', '')}</span>
                </div>
                <div
                  style={{
                    maxHeight: 330,
                    overflowY: 'auto',
                    border: '1px solid var(--border-strong)',
                    borderRadius: 6,
                    background: '#070b0a',
                    padding: 4,
                  }}
                >
                  <canvas
                    ref={donorCanvasRef}
                    className="pixelated"
                    style={{ cursor: 'crosshair', touchAction: 'none', display: 'block' }}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      const pt = donorCellFromEvent(e.clientX, e.clientY);
                      if (!pt) return;
                      dragStartRef.current = pt;
                      setSelRect({ x0: pt.cx, y0: pt.cy, x1: pt.cx, y1: pt.cy });
                    }}
                    onPointerMove={(e) => {
                      if (!dragStartRef.current) return;
                      const pt = donorCellFromEvent(e.clientX, e.clientY);
                      if (!pt) return;
                      setSelRect({
                        x0: dragStartRef.current.cx,
                        y0: dragStartRef.current.cy,
                        x1: pt.cx,
                        y1: pt.cy,
                      });
                    }}
                    onPointerUp={() => {
                      dragStartRef.current = null;
                    }}
                    onPointerCancel={() => {
                      dragStartRef.current = null;
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {tab === 'png' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: 14 }}>
              <div className="card-box">
                <div>
                  <label className="field-lbl">上传手机/电脑 PNG 图块素材 或 点选内置像素包</label>
                  <label
                    className="btn"
                    style={{ width: '100%', cursor: 'pointer', marginBottom: 8 }}
                  >
                    <Upload size={14} /> 选择本地 PNG / WebP 图片...
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={handleUploadFile}
                    />
                  </label>
                  <div className="field-grid-2">
                    {(
                      [
                        ['sakura_tree', '🌸 丰缘樱花树'],
                        ['torii_gate', '⛩️ 朱红鸟居'],
                        ['crystal_pillar', '💎 冰晶方尖碑'],
                        ['gold_ruins', '🏛️ 黄金遗迹砖'],
                      ] as const
                    ).map(([key, title]) => (
                      <button
                        key={key}
                        className="btn btn-sm"
                        onClick={() => setPngAsset(generatePresetPixelArtAsset(key))}
                      >
                        <Sparkles size={12} /> {title}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field-grid-2">
                  <div>
                    <label className="field-lbl">透明处自动垫底地面</label>
                    <select
                      className="select mono"
                      value={baseGroundId}
                      onChange={(e) => setBaseGroundId(parseInt(e.target.value, 10))}
                    >
                      <option value={1}>0x001 · 标准草地垫底 (推荐)</option>
                      <option value={selectedMetatileId}>
                        0x{selectedMetatileId.toString(16).toUpperCase().padStart(3, '0')} · 当前选中图块垫底
                      </option>
                      <option value={-1}>不垫底 (纯单层地面砖)</option>
                    </select>
                  </div>
                  <div>
                    <label className="field-lbl">写入副调色板槽位</label>
                    <select
                      className="select mono"
                      value={pngPalSlot}
                      onChange={(e) => setPngPalSlot(parseInt(e.target.value, 10))}
                    >
                      <option value={-1}>自动选择空闲槽位</option>
                      {[6, 7, 8, 9, 10, 11, 12].map((p) => (
                        <option key={p} value={p}>
                          调色板 #{p} {freeSlots.includes(p) ? '(空闲)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="field-lbl">赋予图块交互行为 (Metatile Behavior)</label>
                  <select
                    className="select mono"
                    value={pngBehavior}
                    onChange={(e) => setPngBehavior(parseInt(e.target.value, 10))}
                  >
                    {COMMON_BEHAVIORS.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div style={{ display: 'flex', gap: 12, alignItems: 'center', fontSize: 12 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={useTopLeftKey}
                      onChange={(e) => setUseTopLeftKey(e.target.checked)}
                    />
                    将图片左上角第一像素视为透明底色
                  </label>
                  <select
                    className="select"
                    style={{ width: 135, height: 27 }}
                    value={pngLayerType}
                    onChange={(e) => setPngLayerType(parseInt(e.target.value, 10))}
                  >
                    <option value={0}>中+顶层 (可遮挡头顶)</option>
                    <option value={1}>底+中层 (角色踩在上面)</option>
                  </select>
                </div>

                <button className="btn btn-primary" style={{ height: 38 }} onClick={handleImportPng}>
                  <ImagePlus size={15} /> 自动切分 8×8 瓦片并导入 ({Math.ceil(pngAsset.width / 16)}×
                  {Math.ceil(pngAsset.height / 16)} 图块)
                </button>
              </div>

              <div className="card-box" style={{ alignItems: 'center', justifyContent: 'center' }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  素材预览: <b style={{ color: 'var(--text-primary)' }}>{pngAsset.label}</b> ({pngAsset.width}×
                  {pngAsset.height} px · 绿线为 16×16 切块网格)
                </div>
                <div
                  style={{
                    maxHeight: 300,
                    overflow: 'auto',
                    padding: 8,
                    borderRadius: 6,
                    border: '1px solid var(--border-strong)',
                    background: '#090d0c',
                  }}
                >
                  <canvas ref={pngPreviewCanvasRef} className="pixelated" />
                </div>
              </div>
            </div>
          )}

          {tab === 'metatile' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: 14 }}>
              <div className="card-box">
                <div style={{ fontWeight: 600 }}>整图切换副图块集 (Secondary Tileset)</div>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
                  想直接把当前地图换成其他城市的建筑风格？切换后支持随时按「↶ 撤销」恢复原状！
                </p>
                <select
                  className="select mono"
                  value={switchSecName}
                  onChange={(e) => setSwitchSecName(e.target.value)}
                >
                  {secondaryTilesets.map((t) => (
                    <option key={t.name} value={t.name}>
                      {t.name} {TILESET_CN_HINTS[t.name] ? `(${TILESET_CN_HINTS[t.name]})` : ''}
                    </option>
                  ))}
                </select>
                <button
                  className="btn btn-amber"
                  onClick={() => {
                    const info = manifest.tilesets.find((t) => t.name === switchSecName);
                    if (!info) return;
                    const decoded = engine.decodeTilesetAtOffset(
                      info.offset,
                      currentMap.isFrlg,
                      info.name
                    );
                    onApplyMapMutation(`切换副图块集为 ${switchSecName}`, (draft) => {
                      draft.secondaryTileset = decoded;
                      draft.secondaryTilesetDirty = false;
                    });
                    onNotify(`已将副图块集切换为 ${switchSecName}`);
                    onClose();
                  }}
                >
                  应用新副图块集
                </button>
              </div>

              <div className="card-box">
                <div style={{ fontWeight: 600 }}>
                  修改当前选中图块属性 (ID: 0x{selectedMetatileId.toString(16).toUpperCase().padStart(3, '0')})
                </div>
                {!isEditingSecondaryMeta ? (
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>
                    当前选中的是全局主图块集图块 (0..{numMetaPrimary - 1})。请先在图块盘下半区选中任意副图块集图块（包括你刚导入的自定义图块 ≥ {numMetaPrimary}）即可单独修改其遇敌/冲浪/遮挡属性！
                  </p>
                ) : (
                  <>
                    <div>
                      <label className="field-lbl">图块行为 (Behavior)</label>
                      <select
                        className="select mono"
                        value={editBehavior}
                        onChange={(e) => setEditBehavior(parseInt(e.target.value, 10))}
                      >
                        {COMMON_BEHAVIORS.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="field-lbl">图层覆盖方式 (Layer Type)</label>
                      <select
                        className="select mono"
                        value={editLayerType}
                        onChange={(e) => setEditLayerType(parseInt(e.target.value, 10))}
                      >
                        <option value={0}>0 · NORMAL (顶层遮住主角头顶，适合树冠/屋檐)</option>
                        <option value={1}>1 · COVERED (主角永远走在顶层之上，适合地毯/花纹)</option>
                        <option value={2}>2 · SPLIT (底+顶分离层)</option>
                      </select>
                    </div>
                    <button
                      className="btn btn-primary"
                      onClick={() => {
                        onApplyMapMutation(
                          `修改图块 0x${selectedMetatileId.toString(16).toUpperCase()} 行为属性`,
                          (draft) => {
                            draft.secondaryTileset = cloneDecodedTileset(draft.secondaryTileset);
                            draft.secondaryTileset.metatileAttributes[localEditIdx] = draft.isFrlg
                              ? ((editLayerType & 0x03) << 29) | (editBehavior & 0x01ff)
                              : ((editLayerType & 0x0f) << 12) | (editBehavior & 0x00ff);
                            draft.secondaryTilesetDirty = true;
                          }
                        );
                        onNotify('已保存图块行为与图层属性！');
                        onClose();
                      }}
                    >
                      保存图块行为属性
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
