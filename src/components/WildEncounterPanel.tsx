import React, { useMemo, useState } from 'react';
import { Copy, Palette, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import { cloneWildEncounters } from '../rom/rhhRomEngine';
import type {
  EditableMapState,
  MapWildEncounters,
  SpeciesEntry,
  WildEncounterAreaData,
} from '../rom/types';

interface WildEncounterPanelProps {
  map: EditableMapState;
  speciesList: SpeciesEntry[];
  onApplyMapMutation: (description: string, mutator: (draft: EditableMapState) => void) => void;
  onOpenPokemonArt?: (speciesId: number) => void;
  onNotify: (msg: string) => void;
}

type AreaKey = 'land' | 'water' | 'rockSmash' | 'fishing';

const AREA_META: Record<
  AreaKey,
  {
    title: string;
    slotCount: number;
    defaultRate: number;
    defaultSpecies: number;
    slotLabels: string[];
  }
> = {
  land: {
    title: '🌿 草丛 / 地面遇敌 (12槽)',
    slotCount: 12,
    defaultRate: 20,
    defaultSpecies: 25, // Pikachu
    slotLabels: [
      '槽1 · 20%',
      '槽2 · 20%',
      '槽3 · 10%',
      '槽4 · 10%',
      '槽5 · 10%',
      '槽6 · 10%',
      '槽7 · 5%',
      '槽8 · 5%',
      '槽9 · 4%',
      '槽10 · 4%',
      '槽11 · 1%',
      '槽12 · 1%',
    ],
  },
  water: {
    title: '🌊 冲浪水面 (5槽)',
    slotCount: 5,
    defaultRate: 4,
    defaultSpecies: 129, // Magikarp
    slotLabels: ['槽1 · 60%', '槽2 · 30%', '槽3 · 5%', '槽4 · 4%', '槽5 · 1%'],
  },
  rockSmash: {
    title: '🪨 碎岩遇敌 (5槽)',
    slotCount: 5,
    defaultRate: 20,
    defaultSpecies: 74, // Geodude
    slotLabels: ['槽1 · 60%', '槽2 · 30%', '槽3 · 5%', '槽4 · 4%', '槽5 · 1%'],
  },
  fishing: {
    title: '🎣 钓鱼三档钓竿 (10槽)',
    slotCount: 10,
    defaultRate: 30,
    defaultSpecies: 129,
    slotLabels: [
      '破钓竿 · 70%',
      '破钓竿 · 30%',
      '好钓竿 · 60%',
      '好钓竿 · 20%',
      '好钓竿 · 20%',
      '超级钓竿 · 40%',
      '超级钓竿 · 40%',
      '超级钓竿 · 15%',
      '超级钓竿 · 4%',
      '超级钓竿 · 1%',
    ],
  },
};

export const WildEncounterPanel: React.FC<WildEncounterPanelProps> = ({
  map,
  speciesList,
  onApplyMapMutation,
  onOpenPokemonArt,
  onNotify,
}) => {
  const [areaKey, setAreaKey] = useState<AreaKey>('land');
  const [pickingSlot, setPickingSlot] = useState<number | null>(null);
  const [speciesQuery, setSpeciesQuery] = useState<string>('');

  const speciesById = useMemo(() => {
    const m = new Map<number, SpeciesEntry>();
    for (const s of speciesList) m.set(s.id, s);
    return m;
  }, [speciesList]);

  const filteredSpecies = useMemo(() => {
    const q = speciesQuery.trim().toLowerCase();
    if (!q) return speciesList.slice(0, 80);
    return speciesList
      .filter(
        (s) =>
          s.cn.toLowerCase().includes(q) ||
          s.en.toLowerCase().includes(q) ||
          s.macro.toLowerCase().includes(q) ||
          String(s.id) === q
      )
      .slice(0, 80);
  }, [speciesList, speciesQuery]);

  const currentArea: WildEncounterAreaData | null = map.wildEncounters?.[areaKey] ?? null;
  const meta = AREA_META[areaKey];

  const mutateWild = (desc: string, fn: (enc: MapWildEncounters) => void) => {
    onApplyMapMutation(desc, (draft) => {
      const base: MapWildEncounters = cloneWildEncounters(draft.wildEncounters) || {
        land: null,
        water: null,
        rockSmash: null,
        fishing: null,
      };
      fn(base);
      draft.wildEncounters = base;
      draft.wildEncountersDirty = true;
    });
  };

  const handleEnableArea = () => {
    mutateWild(`开启 ${map.name} ${meta.title}`, (enc) => {
      enc[areaKey] = {
        encounterRate: meta.defaultRate,
        mons: Array.from({ length: meta.slotCount }, () => ({
          minLevel: 3,
          maxLevel: 5,
          speciesId: meta.defaultSpecies,
        })),
      };
    });
    onNotify(`已为 ${map.label.split(' · ')[0]} 启用 ${meta.title}！改完点「实机运行」即可秒测！`);
  };

  const handleDisableArea = () => {
    mutateWild(`关闭 ${map.name} ${meta.title}`, (enc) => {
      enc[areaKey] = null;
    });
  };

  return (
    <div
      className="panel-body"
      style={{ padding: 14, maxWidth: 880, margin: '0 auto', width: '100%' }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* Header & Area Sub-Tabs */}
        <div className="card-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>
                🌿 道路 / 区域野生宝可梦编辑器 · {map.label}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                支持 <b>1～9 世代全部 {speciesList.length} 种宝可梦中文搜索</b>！修改会实时写入内存 ROM（点「实机运行」1 秒进草丛实测），并在「源码合体编译」时同步写入 <code>src/data/wild_encounters.json</code>！
              </div>
            </div>
            {map.wildEncountersDirty && (
              <span className="badge" style={{ color: 'var(--accent-amber)', borderColor: 'var(--accent-amber)' }}>
                野怪表已修改 · 待合体编译
              </span>
            )}
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(['land', 'water', 'rockSmash', 'fishing'] as AreaKey[]).map((k) => {
              const has = Boolean(map.wildEncounters?.[k]);
              return (
                <button
                  key={k}
                  className={`btn btn-sm ${areaKey === k ? 'active' : ''}`}
                  onClick={() => {
                    setAreaKey(k);
                    setPickingSlot(null);
                  }}
                >
                  {AREA_META[k].title}
                  {has ? ' ✓' : ''}
                </button>
              );
            })}
          </div>
        </div>

        {/* Area Editor Body */}
        {!currentArea ? (
          <div className="card-box" style={{ alignItems: 'center', padding: 26, textAlign: 'center', gap: 12 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>
              当前地图「{map.label.split(' · ')[0]}」尚未配置 {meta.title}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 480 }}>
              如果你刚刚在这张地图上铺了高草丛或水面图块，点下方按钮即可立刻给它新增一套完整的野生宝可梦遇敌表（即使原版未白镇没有野怪表也支持动态扩容！）。
            </div>
            <button className="btn btn-primary" onClick={handleEnableArea}>
              <Plus size={15} /> 一键为当前地图启用 {meta.title}
            </button>
          </div>
        ) : (
          <div className="card-box" style={{ gap: 12 }}>
            {/* Encounter Rate & Batch Helpers */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
                padding: '8px 10px',
                borderRadius: 6,
                background: 'var(--bg-input)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>遇敌率 (Encounter Rate):</span>
                <input
                  type="range"
                  min={1}
                  max={60}
                  value={currentArea.encounterRate}
                  onChange={(e) => {
                    const rate = parseInt(e.target.value, 10) || 20;
                    mutateWild('调整野生遇敌率', (enc) => {
                      if (enc[areaKey]) enc[areaKey]!.encounterRate = rate;
                    });
                  }}
                />
                <span className="badge">{currentArea.encounterRate}</span>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  className="btn btn-sm"
                  title="把 1 号槽的宝可梦和等级复制到当前区域全部槽位（快速测试超好用！）"
                  onClick={() => {
                    const first = currentArea.mons[0];
                    if (!first) return;
                    mutateWild('用 1 号槽铺满全部遇敌槽', (enc) => {
                      if (!enc[areaKey]) return;
                      enc[areaKey]!.mons = enc[areaKey]!.mons.map(() => ({ ...first }));
                    });
                    onNotify('已将 1 号槽宝可梦复制到当前全部槽位（支持随时撤销）！');
                  }}
                >
                  <Copy size={12} /> 1号槽铺满全表
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    mutateWild('全表等级 +5', (enc) => {
                      if (!enc[areaKey]) return;
                      enc[areaKey]!.mons = enc[areaKey]!.mons.map((m) => ({
                        ...m,
                        minLevel: Math.min(100, m.minLevel + 5),
                        maxLevel: Math.min(100, m.maxLevel + 5),
                      }));
                    });
                  }}
                >
                  <Sparkles size={12} /> 全体 +5级
                </button>
                <button className="btn btn-sm btn-danger" onClick={handleDisableArea}>
                  <Trash2 size={12} /> 清空该区域
                </button>
              </div>
            </div>

            {/* Encounter Slots Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 8 }}>
              {currentArea.mons.map((slot, idx) => {
                const sp = speciesById.get(slot.speciesId);
                return (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      padding: 9,
                      borderRadius: 7,
                      background: 'var(--bg-input)',
                      border:
                        pickingSlot === idx
                          ? '1px solid var(--accent-jade-bright)'
                          : '1px solid var(--border-default)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                        {meta.slotLabels[idx] || `槽 ${idx + 1}`}
                      </span>
                      <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        ID #{slot.speciesId}
                      </span>
                    </div>

                    <div style={{ display: 'flex', gap: 5 }}>
                      <button
                        className="btn btn-sm"
                        style={{ justifyContent: 'space-between', flex: 1, height: 32, minWidth: 0 }}
                        onClick={() => {
                          setPickingSlot(idx);
                          setSpeciesQuery('');
                        }}
                      >
                        <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {sp ? `${sp.cn} · ${sp.en}` : `SPECIES #${slot.speciesId}`}
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--accent-amber)', flexShrink: 0 }}>更换 ▾</span>
                      </button>
                      {onOpenPokemonArt && (
                        <button
                          className="btn btn-sm btn-icon"
                          style={{ height: 32, width: 32, flexShrink: 0 }}
                          title={`进入美术工坊编辑「${sp ? sp.cn : `#${slot.speciesId}`}」正反图/小图标`}
                          onClick={() => onOpenPokemonArt(slot.speciesId)}
                        >
                          <Palette size={14} color="var(--accent-amber)" />
                        </button>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                      <span style={{ color: 'var(--text-secondary)' }}>等级:</span>
                      <input
                        type="number"
                        className="input mono"
                        style={{ width: 62, height: 26 }}
                        min={1}
                        max={100}
                        value={slot.minLevel}
                        onChange={(e) => {
                          const lv = Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 1));
                          mutateWild(`修改槽${idx + 1}最低等级`, (enc) => {
                            if (!enc[areaKey]) return;
                            enc[areaKey]!.mons[idx].minLevel = lv;
                            if (enc[areaKey]!.mons[idx].maxLevel < lv) {
                              enc[areaKey]!.mons[idx].maxLevel = lv;
                            }
                          });
                        }}
                      />
                      <span>~</span>
                      <input
                        type="number"
                        className="input mono"
                        style={{ width: 62, height: 26 }}
                        min={1}
                        max={100}
                        value={slot.maxLevel}
                        onChange={(e) => {
                          const lv = Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 1));
                          mutateWild(`修改槽${idx + 1}最高等级`, (enc) => {
                            if (!enc[areaKey]) return;
                            enc[areaKey]!.mons[idx].maxLevel = lv;
                            if (enc[areaKey]!.mons[idx].minLevel > lv) {
                              enc[areaKey]!.mons[idx].minLevel = lv;
                            }
                          });
                        }}
                      />
                      <span style={{ color: 'var(--text-muted)' }}>Lv</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Searchable Gen 1-9 Chinese Species Picker Modal */}
      {pickingSlot !== null && (
        <div className="modal-overlay" onClick={() => setPickingSlot(null)}>
          <div
            className="modal-window"
            style={{ width: 'min(480px, 100%)', maxHeight: '82vh' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="panel-head" style={{ height: 42, padding: '0 12px' }}>
              <span>选择宝可梦 · {meta.slotLabels[pickingSlot]}</span>
              <button className="btn btn-sm" onClick={() => setPickingSlot(null)}>
                关闭
              </button>
            </div>
            <div style={{ padding: 10, borderBottom: '1px solid var(--border-subtle)' }}>
              <div style={{ position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: 9, top: 9, color: 'var(--text-muted)' }} />
                <input
                  autoFocus
                  className="input"
                  style={{ paddingLeft: 28, height: 34 }}
                  placeholder="搜中文/英文/编号 (皮卡丘 / 烈空坐 / 拉鲁拉丝 / 故勒顿 / 384)"
                  value={speciesQuery}
                  onChange={(e) => setSpeciesQuery(e.target.value)}
                />
              </div>
            </div>
            <div className="panel-body" style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {filteredSpecies.map((sp) => (
                <button
                  key={sp.id}
                  className="map-tree-btn"
                  onClick={() => {
                    const slotIdx = pickingSlot;
                    mutateWild(`将槽${slotIdx + 1}设为 ${sp.cn}`, (enc) => {
                      if (!enc[areaKey]) return;
                      enc[areaKey]!.mons[slotIdx].speciesId = sp.id;
                    });
                    setPickingSlot(null);
                  }}
                >
                  <span style={{ fontWeight: 600 }}>
                    {sp.cn}{' '}
                    <span style={{ fontWeight: 400, color: 'var(--text-secondary)', fontSize: 11.5 }}>
                      {sp.en}
                    </span>
                  </span>
                  <span className="badge">#{sp.id}</span>
                </button>
              ))}
              {filteredSpecies.length === 0 && (
                <div style={{ padding: 16, textAlign: 'center', color: 'var(--text-muted)' }}>
                  未找到匹配的宝可梦，换个关键词试试~
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
