import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Eraser,
  FlipHorizontal2,
  Grid,
  PaintBucket,
  Pencil,
  Pipette,
  Redo2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { snapGbaRgb } from '../rom/spriteCodec';
import type { RgbColor } from '../rom/types';

export interface PixelSpriteCanvasProps {
  width: number;
  height: number;
  pixels: Uint8Array;
  palette: RgbColor[];
  onChangePixels: (nextPixels: Uint8Array) => void;
  onChangePalette?: (nextPalette: RgbColor[]) => void;
  allowPaletteEdit?: boolean;
  paletteHint?: string;
  initialZoom?: number;
}

type PixelTool = 'pencil' | 'eraser' | 'eyedropper' | 'bucket';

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

export const PixelSpriteCanvas: React.FC<PixelSpriteCanvasProps> = ({
  width,
  height,
  pixels,
  palette,
  onChangePixels,
  onChangePalette,
  allowPaletteEdit = true,
  paletteHint,
  initialZoom,
}) => {
  const defaultZoom = initialZoom ?? (width <= 16 ? 12 : width <= 32 ? 8 : 5);
  const [zoom, setZoom] = useState<number>(defaultZoom);
  const [tool, setTool] = useState<PixelTool>('pencil');
  const [activeColor, setActiveColor] = useState<number>(1);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [hoverPx, setHoverPx] = useState<{ x: number; y: number } | null>(null);

  const [undoStack, setUndoStack] = useState<Uint8Array[]>([]);
  const [redoStack, setRedoStack] = useState<Uint8Array[]>([]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef<boolean>(false);
  const strokeBeforeRef = useRef<Uint8Array | null>(null);
  const workingPixelsRef = useRef<Uint8Array>(pixels);
  const strokeMutatedRef = useRef<boolean>(false);
  const lastCellRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    workingPixelsRef.current = pixels;
  }, [pixels]);

  // Draw crisp checkerboard + indexed pixels + optional grid + hover cursor
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = width * zoom;
    canvas.height = height * zoom;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 1. Checkerboard for transparency
    const chk = Math.max(4, Math.floor(zoom / 2));
    for (let y = 0; y < canvas.height; y += chk) {
      for (let x = 0; x < canvas.width; x += chk) {
        const dark = (((x / chk) | 0) + ((y / chk) | 0)) % 2 === 0;
        ctx.fillStyle = dark ? '#1b2421' : '#25312d';
        ctx.fillRect(x, y, chk, chk);
      }
    }

    // 2. Indexed pixels
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = pixels[y * width + x] & 0x0f;
        if (idx === 0) continue;
        const c = palette[idx] || [255, 0, 255];
        ctx.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
        ctx.fillRect(x * zoom, y * zoom, zoom, zoom);
      }
    }

    // 3. Pixel grid
    if (showGrid && zoom >= 4) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= width; x++) {
        ctx.moveTo(x * zoom + 0.5, 0);
        ctx.lineTo(x * zoom + 0.5, canvas.height);
      }
      for (let y = 0; y <= height; y++) {
        ctx.moveTo(0, y * zoom + 0.5);
        ctx.lineTo(canvas.width, y * zoom + 0.5);
      }
      ctx.stroke();

      // Highlight 8x8 GBA tile boundaries subtly
      ctx.strokeStyle = 'rgba(41, 227, 154, 0.25)';
      ctx.beginPath();
      for (let x = 8; x < width; x += 8) {
        ctx.moveTo(x * zoom + 0.5, 0);
        ctx.lineTo(x * zoom + 0.5, canvas.height);
      }
      for (let y = 8; y < height; y += 8) {
        ctx.moveTo(0, y * zoom + 0.5);
        ctx.lineTo(canvas.width, y * zoom + 0.5);
      }
      ctx.stroke();
    }

    // 4. Hover highlight
    if (hoverPx) {
      ctx.strokeStyle = '#29e39a';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(hoverPx.x * zoom + 0.5, hoverPx.y * zoom + 0.5, zoom - 1, zoom - 1);
    }
  }, [pixels, palette, width, height, zoom, showGrid, hoverPx]);

  const pushUndoSnapshot = (before: Uint8Array) => {
    setUndoStack((prev) => {
      const next = [...prev, before];
      return next.length > 40 ? next.slice(next.length - 40) : next;
    });
    setRedoStack([]);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, new Uint8Array(pixels)]);
    onChangePixels(new Uint8Array(prev));
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s, new Uint8Array(pixels)]);
    onChangePixels(new Uint8Array(next));
  };

  const getPixelCoords = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((clientX - rect.left) / rect.width) * width);
    const y = Math.floor(((clientY - rect.top) / rect.height) * height);
    if (x < 0 || y < 0 || x >= width || y >= height) return null;
    return { x, y };
  };

  const runFloodFill = (sx: number, sy: number, fillIdx: number) => {
    const target = pixels[sy * width + sx] & 0x0f;
    if (target === fillIdx) return;
    const before = new Uint8Array(pixels);
    const next = new Uint8Array(pixels);
    const stack: [number, number][] = [[sx, sy]];
    const seen = new Uint8Array(width * height);
    while (stack.length > 0) {
      const [cx, cy] = stack.pop()!;
      const pos = cy * width + cx;
      if (seen[pos]) continue;
      seen[pos] = 1;
      if ((next[pos] & 0x0f) !== target) continue;
      next[pos] = fillIdx;
      if (cx > 0) stack.push([cx - 1, cy]);
      if (cx < width - 1) stack.push([cx + 1, cy]);
      if (cy > 0) stack.push([cx, cy - 1]);
      if (cy < height - 1) stack.push([cx, cy + 1]);
    }
    pushUndoSnapshot(before);
    onChangePixels(next);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getPixelCoords(e.clientX, e.clientY);
    if (!pt) return;
    setHoverPx(pt);

    // Right click or Eyedropper picks color index
    if (e.button === 2 || tool === 'eyedropper') {
      const picked = pixels[pt.y * width + pt.x] & 0x0f;
      if (picked === 0) {
        setTool('eraser');
      } else {
        setActiveColor(picked);
        setTool('pencil');
      }
      return;
    }

    if (tool === 'bucket') {
      runFloodFill(pt.x, pt.y, activeColor);
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    const paintVal = tool === 'eraser' ? 0 : activeColor;
    strokeBeforeRef.current = new Uint8Array(pixels);
    const next = new Uint8Array(pixels);
    const pos = pt.y * width + pt.x;
    strokeMutatedRef.current = next[pos] !== paintVal;
    next[pos] = paintVal;
    workingPixelsRef.current = next;
    lastCellRef.current = pt;
    isDrawingRef.current = true;
    if (strokeMutatedRef.current) {
      onChangePixels(next);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getPixelCoords(e.clientX, e.clientY);
    setHoverPx(pt);
    if (!pt || !isDrawingRef.current) return;

    const paintVal = tool === 'eraser' ? 0 : activeColor;
    const next = new Uint8Array(workingPixelsRef.current);
    const prev = lastCellRef.current || pt;
    let changed = false;

    let cx = prev.x;
    let cy = prev.y;
    const dx = Math.abs(pt.x - cx);
    const dy = Math.abs(pt.y - cy);
    const sx = cx < pt.x ? 1 : -1;
    const sy = cy < pt.y ? 1 : -1;
    let err = dx - dy;

    while (true) {
      const pos = cy * width + cx;
      if (next[pos] !== paintVal) {
        next[pos] = paintVal;
        changed = true;
      }
      if (cx === pt.x && cy === pt.y) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        cx += sx;
      }
      if (e2 < dx) {
        err += dx;
        cy += sy;
      }
    }

    lastCellRef.current = pt;
    if (changed) {
      strokeMutatedRef.current = true;
      workingPixelsRef.current = next;
      onChangePixels(next);
    }
  };

  const finishStroke = () => {
    if (isDrawingRef.current) {
      if (strokeMutatedRef.current && strokeBeforeRef.current) {
        pushUndoSnapshot(strokeBeforeRef.current);
      }
      isDrawingRef.current = false;
      strokeBeforeRef.current = null;
      strokeMutatedRef.current = false;
      lastCellRef.current = null;
    }
  };

  const handleFlipHorizontal = () => {
    const before = new Uint8Array(pixels);
    const next = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        next[y * width + x] = pixels[y * width + (width - 1 - x)];
      }
    }
    pushUndoSnapshot(before);
    onChangePixels(next);
  };

  const handleNudge = (dx: number, dy: number) => {
    const before = new Uint8Array(pixels);
    const next = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const sx = x - dx;
        const sy = y - dy;
        if (sx >= 0 && sx < width && sy >= 0 && sy < height) {
          next[y * width + x] = pixels[sy * width + sx];
        }
      }
    }
    pushUndoSnapshot(before);
    onChangePixels(next);
  };

  const activeRgb = palette[activeColor] || [255, 255, 255];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Pixel Tool Strip */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 6,
          padding: '6px 8px',
          borderRadius: 7,
          background: 'var(--bg-input)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
          <button
            className={`btn btn-sm ${tool === 'pencil' ? 'active' : ''}`}
            onClick={() => setTool('pencil')}
            title="像素画笔 (右键吸色)"
          >
            <Pencil size={13} /> 画笔
          </button>
          <button
            className={`btn btn-sm ${tool === 'eraser' ? 'active' : ''}`}
            onClick={() => setTool('eraser')}
            title="橡皮擦 (涂透明色0)"
          >
            <Eraser size={13} /> 橡皮
          </button>
          <button
            className={`btn btn-sm ${tool === 'bucket' ? 'active' : ''}`}
            onClick={() => setTool('bucket')}
            title="油漆桶同色填充"
          >
            <PaintBucket size={13} /> 填充
          </button>
          <button
            className={`btn btn-sm ${tool === 'eyedropper' ? 'active' : ''}`}
            onClick={() => setTool('eyedropper')}
            title="吸管吸取画布像素颜色"
          >
            <Pipette size={13} /> 吸色
          </button>
          <button className="btn btn-sm btn-icon" onClick={handleFlipHorizontal} title="左右镜像翻转当前画布">
            <FlipHorizontal2 size={13} />
          </button>

          <div className="sep-v" />
          <button className="btn btn-sm btn-icon" onClick={() => handleNudge(-1, 0)} title="整体左移 1px">
            <ArrowLeft size={12} />
          </button>
          <button className="btn btn-sm btn-icon" onClick={() => handleNudge(1, 0)} title="整体右移 1px">
            <ArrowRight size={12} />
          </button>
          <button className="btn btn-sm btn-icon" onClick={() => handleNudge(0, -1)} title="整体上移 1px">
            <ArrowUp size={12} />
          </button>
          <button className="btn btn-sm btn-icon" onClick={() => handleNudge(0, 1)} title="整体下移 1px">
            <ArrowDown size={12} />
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            className="btn btn-sm btn-icon"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            title={`撤销像素操作 (${undoStack.length})`}
          >
            <Undo2 size={13} />
          </button>
          <button
            className="btn btn-sm btn-icon"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
            title={`重做像素操作 (${redoStack.length})`}
          >
            <Redo2 size={13} />
          </button>
          <button
            className={`btn btn-sm btn-icon ${showGrid ? 'active' : ''}`}
            onClick={() => setShowGrid(!showGrid)}
            title="显示/隐藏像素与8×8网格"
          >
            <Grid size={13} />
          </button>
          <button
            className="btn btn-sm btn-icon"
            onClick={() => setZoom((z) => Math.max(3, z - 1))}
            title="缩小画布"
          >
            <ZoomOut size={13} />
          </button>
          <span className="badge">{zoom}x</span>
          <button
            className="btn btn-sm btn-icon"
            onClick={() => setZoom((z) => Math.min(18, z + 1))}
            title="放大画布"
          >
            <ZoomIn size={13} />
          </button>
        </div>
      </div>

      {/* Main Pixel Canvas Viewport */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 12,
          borderRadius: 8,
          background: 'var(--bg-app)',
          border: '1px solid var(--border-default)',
          overflow: 'auto',
          maxHeight: 380,
        }}
      >
        <canvas
          ref={canvasRef}
          className="pixelated"
          style={{
            display: 'block',
            cursor: tool === 'eyedropper' ? 'copy' : 'crosshair',
            touchAction: 'none',
            border: '1px solid var(--border-strong)',
          }}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onPointerLeave={() => setHoverPx(null)}
        />
        <div
          style={{
            marginTop: 6,
            fontSize: 11,
            color: 'var(--text-muted)',
            display: 'flex',
            gap: 10,
            alignItems: 'center',
          }}
        >
          <span>
            尺寸 {width}×{height} px
          </span>
          {hoverPx && (
            <span className="mono">
              ({hoverPx.x}, {hoverPx.y}) 色号 #{pixels[hoverPx.y * width + hoverPx.x] & 0x0f}
            </span>
          )}
        </div>
      </div>

      {/* 16-Color GBA RGB555 Palette Swatch Bar */}
      <div
        style={{
          padding: 9,
          borderRadius: 7,
          background: 'var(--bg-input)',
          border: '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 600 }}>
            GBA 16 色板 (0号为透明，1~15号为可用色)
          </span>
          {allowPaletteEdit && onChangePalette && (
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 11.5,
                color: 'var(--accent-jade-bright)',
                cursor: 'pointer',
              }}
            >
              <span>修改 #{activeColor} 颜色:</span>
              <input
                type="color"
                value={rgbToHex(activeRgb)}
                onChange={(e) => {
                  const raw = hexToRgb(e.target.value);
                  const snapped = snapGbaRgb(raw[0], raw[1], raw[2]);
                  const nextPal = palette.map((c, i) =>
                    i === activeColor ? snapped : ([c[0], c[1], c[2]] as RgbColor)
                  );
                  onChangePalette(nextPal);
                }}
                style={{
                  width: 30,
                  height: 22,
                  border: '1px solid var(--border-strong)',
                  borderRadius: 4,
                  background: 'transparent',
                  cursor: 'pointer',
                  padding: 0,
                }}
              />
              <span className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                {rgbToHex(activeRgb).toUpperCase()}
              </span>
            </label>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, minmax(0, 1fr))', gap: 5 }}>
          {Array.from({ length: 16 }, (_, idx) => {
            const c = palette[idx] || [0, 0, 0];
            const isSelected = idx === 0 ? tool === 'eraser' : tool !== 'eraser' && activeColor === idx;
            const lum = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  if (idx === 0) {
                    setTool('eraser');
                  } else {
                    setActiveColor(idx);
                    if (tool === 'eraser' || tool === 'eyedropper') setTool('pencil');
                  }
                }}
                title={idx === 0 ? '色号 0 · 透明背景 (橡皮擦)' : `色号 #${idx} · RGB(${c[0]},${c[1]},${c[2]})`}
                style={{
                  height: 28,
                  borderRadius: 5,
                  border: isSelected ? '2px solid #29e39a' : '1px solid var(--border-strong)',
                  background:
                    idx === 0
                      ? 'repeating-conic-gradient(#34423d 0% 25%, #1d2623 0% 50%) 50% / 10px 10px'
                      : `rgb(${c[0]},${c[1]},${c[2]})`,
                  color: idx === 0 ? '#fff' : lum > 140 ? '#111' : '#fff',
                  fontFamily: 'var(--font-mono)',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                  boxShadow: isSelected ? '0 0 0 2px rgba(41, 227, 154, 0.35)' : 'none',
                }}
              >
                {idx === 0 ? '透0' : idx}
              </button>
            );
          })}
        </div>

        {paletteHint && (
          <div style={{ fontSize: 11.5, color: 'var(--accent-amber)', lineHeight: 1.5 }}>
            {paletteHint}
          </div>
        )}
      </div>
    </div>
  );
};
