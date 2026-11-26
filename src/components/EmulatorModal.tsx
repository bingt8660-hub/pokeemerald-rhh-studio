import React, { useEffect, useRef, useState } from 'react';
import { Nostalgist } from 'nostalgist';
import { Download, FastForward, Gamepad2, Pause, Play, Save, X, Zap } from 'lucide-react';
import { resolvePublicUrl } from '../rom/romStorage';

interface EmulatorModalProps {
  patchedRomBytes: Uint8Array;
  activeMapLabel: string;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

export const EmulatorModal: React.FC<EmulatorModalProps> = ({
  patchedRomBytes,
  activeMapLabel,
  onNotify,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const emuRef = useRef<Nostalgist | null>(null);
  const saveSlotsRef = useRef<Record<number, Blob>>({});

  const [status, setStatus] = useState<'loading' | 'running' | 'paused' | 'error'>('loading');
  const [errMsg, setErrMsg] = useState('');
  const [fastForward, setFastForward] = useState(false);
  const [slotHasData, setSlotHasData] = useState<Record<number, boolean>>({});

  useEffect(() => {
    let cancelled = false;

    async function boot() {
      if (!canvasRef.current) return;
      try {
        setStatus('loading');
        const romCopy = new Uint8Array(patchedRomBytes.byteLength);
        romCopy.set(patchedRomBytes);
        const romFile = new File([romCopy], 'pokeemerald-rhh-edited.gba', {
          type: 'application/octet-stream',
        });

        const instance = await Nostalgist.launch({
          element: canvasRef.current,
          core: {
            name: 'mgba',
            js: resolvePublicUrl('cores/mgba_libretro.js'),
            wasm: resolvePublicUrl('cores/mgba_libretro.wasm'),
          },
          rom: romFile,
          respondToGlobalEvents: true,
          style: {
            width: '100%',
            height: '100%',
            display: 'block',
            imageRendering: 'pixelated',
          },
          retroarchConfig: {
            video_smooth: false,
            savestate_thumbnail_enable: false,
            audio_enable: true,
            input_player1_a: 'x',
            input_player1_b: 'z',
            input_player1_l: 'a',
            input_player1_r: 's',
            input_player1_start: 'enter',
            input_player1_select: 'rshift',
            input_player1_up: 'up',
            input_player1_down: 'down',
            input_player1_left: 'left',
            input_player1_right: 'right',
          },
        });

        if (cancelled) {
          instance.exit({ removeCanvas: false });
          return;
        }
        emuRef.current = instance;
        setStatus('running');
      } catch (err: any) {
        if (!cancelled) {
          setStatus('error');
          setErrMsg(err?.message || String(err));
        }
      }
    }

    void boot();
    return () => {
      cancelled = true;
      try {
        emuRef.current?.exit({ removeCanvas: false });
      } catch {
        // ignore
      }
    };
  }, [patchedRomBytes]);

  const bindBtn = (btn: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      emuRef.current?.pressDown(btn);
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.preventDefault();
      emuRef.current?.pressUp(btn);
    },
    onPointerLeave: () => emuRef.current?.pressUp(btn),
    onPointerCancel: () => emuRef.current?.pressUp(btn),
  });

  const triggerQuickstart = async () => {
    if (!emuRef.current) return;
    await emuRef.current.press({ button: 'select', time: 140 });
    onNotify('已发送 Select 键（在标题画面可直接跳过博士进入未白镇！）');
  };

  const triggerRhhDebugWarp = () => {
    const emu = emuRef.current;
    if (!emu) return;
    emu.pressDown('r');
    setTimeout(() => {
      emu.pressDown('start');
      setTimeout(() => {
        emu.pressUp('start');
        emu.pressUp('r');
      }, 120);
    }, 60);
    onNotify('已呼出 RHH 调试菜单！选择 Utility -> Warp to Map 即可瞬移至任意地图测试修改效果');
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-window"
        style={{ width: 'min(520px, 100%)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-head" style={{ height: 42, padding: '0 12px' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-primary)' }}>
            <Gamepad2 size={16} color="var(--accent-jade-bright)" />
            mGBA 真机实测 · 已注入最新地图修改
          </span>
          <button className="btn btn-sm btn-icon" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div className="panel-body" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* GBA Screen */}
          <div
            style={{
              width: '100%',
              aspectRatio: '3 / 2',
              background: '#000',
              borderRadius: 6,
              border: '1px solid var(--border-strong)',
              overflow: 'hidden',
              position: 'relative',
            }}
          >
            <canvas ref={canvasRef} width={240} height={160} />
            {status === 'loading' && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'rgba(6,10,9,0.88)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--accent-jade-bright)',
                  fontWeight: 600,
                }}
              >
                正在启动 mGBA WebAssembly 并注入修改后的 32MB RHH ROM...
              </div>
            )}
            {status === 'error' && (
              <div style={{ padding: 16, color: 'var(--accent-danger)', fontSize: 12 }}>{errMsg}</div>
            )}
          </div>

          {/* Quick Helpers */}
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                className="btn btn-sm"
                disabled={status !== 'running' && status !== 'paused'}
                onClick={() => {
                  if (status === 'running') {
                    emuRef.current?.pause();
                    setStatus('paused');
                  } else {
                    emuRef.current?.resume();
                    setStatus('running');
                  }
                }}
              >
                {status === 'paused' ? <Play size={12} /> : <Pause size={12} />}
                {status === 'paused' ? '继续' : '暂停'}
              </button>
              <button
                className={`btn btn-sm ${fastForward ? 'active' : ''}`}
                disabled={status !== 'running'}
                onClick={() => {
                  emuRef.current?.sendCommand('FAST_FORWARD');
                  setFastForward(!fastForward);
                }}
              >
                <FastForward size={12} /> 加速
              </button>
            </div>

            <div style={{ display: 'flex', gap: 6 }}>
              <button
                className="btn btn-sm btn-primary"
                disabled={status !== 'running'}
                onClick={() => void triggerQuickstart()}
                title="在标题画面按 Select 立即跳过开场进入大地图"
              >
                <Zap size={12} /> 标题快进开档
              </button>
              <button
                className="btn btn-sm btn-amber"
                disabled={status !== 'running'}
                onClick={triggerRhhDebugWarp}
              >
                R+Start 瞬移调试台
              </button>
            </div>
          </div>

          {/* Tactile Mobile & Mouse GBA Gamepad (2-row layout fits 320px+ portrait phones) */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              padding: '10px 12px',
              background: 'var(--bg-elevated)',
              borderRadius: 8,
              border: '1px solid var(--border-default)',
              userSelect: 'none',
              touchAction: 'none',
            }}
          >
            {/* Top Shoulder & System Row */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <button className="btn btn-sm mono" style={{ width: 62 }} {...bindBtn('l')}>
                L
              </button>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn-sm mono" {...bindBtn('select')}>
                  SELECT
                </button>
                <button className="btn btn-sm mono" {...bindBtn('start')}>
                  START
                </button>
              </div>
              <button className="btn btn-sm mono" style={{ width: 62 }} {...bindBtn('r')}>
                R
              </button>
            </div>

            {/* Bottom D-Pad & A/B Row */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 36px)',
                  gridTemplateRows: 'repeat(3, 34px)',
                  gap: 3,
                }}
              >
                <div />
                <button className="btn" style={{ padding: 0 }} {...bindBtn('up')}>
                  ▲
                </button>
                <div />
                <button className="btn" style={{ padding: 0 }} {...bindBtn('left')}>
                  ◀
                </button>
                <div />
                <button className="btn" style={{ padding: 0 }} {...bindBtn('right')}>
                  ▶
                </button>
                <div />
                <button className="btn" style={{ padding: 0 }} {...bindBtn('down')}>
                  ▼
                </button>
                <div />
              </div>

              <div
                className="desktop-only"
                style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'center', lineHeight: 1.5 }}
              >
                测试地图: <b style={{ color: 'var(--text-primary)' }}>{activeMapLabel}</b>
                <br />
                键盘: 方向键 · X=A · Z=B
              </div>

              <div style={{ display: 'flex', gap: 12, alignItems: 'center', paddingRight: 4 }}>
                <button
                  className="btn mono"
                  style={{ width: 46, height: 46, borderRadius: '50%', marginTop: 18, fontWeight: 700 }}
                  {...bindBtn('b')}
                >
                  B
                </button>
                <button
                  className="btn btn-primary mono"
                  style={{ width: 46, height: 46, borderRadius: '50%', marginBottom: 10, fontWeight: 700 }}
                  {...bindBtn('a')}
                >
                  A
                </button>
              </div>
            </div>
          </div>

          {/* Save State Bar */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 4 }}>
              {[1, 2].map((slot) => (
                <React.Fragment key={slot}>
                  <button
                    className="btn btn-sm"
                    disabled={status !== 'running'}
                    onClick={async () => {
                      if (!emuRef.current) return;
                      const { state } = await emuRef.current.saveState();
                      saveSlotsRef.current[slot] = state;
                      setSlotHasData((p) => ({ ...p, [slot]: true }));
                      onNotify(`已保存即时状态 #${slot}`);
                    }}
                  >
                    <Save size={11} /> 存#{slot}
                  </button>
                  <button
                    className="btn btn-sm"
                    disabled={status !== 'running' || !slotHasData[slot]}
                    onClick={async () => {
                      const b = saveSlotsRef.current[slot];
                      if (b && emuRef.current) {
                        await emuRef.current.loadState(b);
                        onNotify(`已读取即时状态 #${slot}`);
                      }
                    }}
                  >
                    读#{slot}
                  </button>
                </React.Fragment>
              ))}
            </div>

            <button
              className="btn btn-sm"
              onClick={() => {
                const copy = new Uint8Array(patchedRomBytes.byteLength);
                copy.set(patchedRomBytes);
                const url = URL.createObjectURL(new Blob([copy], { type: 'application/octet-stream' }));
                const a = document.createElement('a');
                a.href = url;
                a.download = 'pokeemerald-rhh-custom.gba';
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1500);
              }}
            >
              <Download size={12} /> 下载当前测试 .gba
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
