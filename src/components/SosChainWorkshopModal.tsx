import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Code2,
  FileCode2,
  FlaskConical,
  Package,
  Rocket,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  BASE_SHINY_DENOMINATOR,
  DEFAULT_SOS_CONFIG,
  SOS_CONFIG_PRESETS,
  STUDIO_SOS_CONFIG_SIZE,
  calcSosShinyProbability,
  calcSosTurnCallPct,
  cloneSosConfig,
  generateSosConfigHeaderC,
  getActiveSosTier,
  sanitizeSosConfig,
  sosConfigsEqual,
  type SosConfigPreset,
  type StudioSosConfig,
  type StudioSosTier,
} from '../rom/sosChainConfig';

export interface SosChainWorkshopModalProps {
  config: StudioSosConfig;
  baseConfig: StudioSosConfig;
  romSupportsLivePatch: boolean;
  romPatchOffset: number;
  shinyCharmExtraRolls: number;
  onSaveConfig: (
    next: StudioSosConfig,
    opts?: { launchEmulator?: boolean; openDecompSync?: boolean }
  ) => void;
  onOpenSourceIde: (filePath: string, searchQuery?: string) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

type WorkshopTab = 'params' | 'simulator' | 'source';

interface SimTrialResult {
  id: number;
  chain: number;
  isEvoLine: boolean;
  guaranteed31Ivs: number;
  isHiddenAbility: boolean;
  tierMinChain: number;
  prob: number;
  usedCharm: boolean;
  capped: boolean;
}

const DEFAULT_DIRECT_X100_BY_SLOT: readonly [number, number, number, number, number] = [
  100, // 1%
  500, // 5%
  1500, // 15%
  3500, // 35%
  10000, // 100%
];

const QUICK_DIRECT_PCTS = [5, 25, 50, 100] as const;
const BASE_CHART_CHAINS = [0, 1, 3, 5, 10, 11, 15, 20, 21, 30, 31, 50] as const;
const CUMULATIVE_N_CHIPS = [5, 10, 31, 50, 100, 300] as const;
const MAX_SIM_TRIAL_CHAIN = 20000;

const SOS_MODAL_CSS = `
.sos-ws-overlay {
  padding: 12px;
}

.sos-ws-window {
  width: min(1020px, 100%);
  max-height: 92vh;
  background:
    radial-gradient(120% 70% at 10% -10%, hsla(156, 72%, 44%, 0.13), transparent 52%),
    radial-gradient(90% 60% at 96% -8%, hsla(42, 92%, 58%, 0.11), transparent 48%),
    var(--bg-panel);
  border: 1px solid hsla(158, 34%, 76%, 0.24);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.78), inset 0 1px 0 hsla(0, 0%, 100%, 0.08);
}

.sos-ws-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 11px 14px;
  background: linear-gradient(135deg, hsla(166, 20%, 13%, 0.92), hsla(168, 16%, 9%, 0.96));
  border-bottom: 1px solid var(--border-default);
  flex-shrink: 0;
  flex-wrap: wrap;
}

.sos-ws-title-group {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1 1 220px;
}

.sos-ws-emblem {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: linear-gradient(145deg, hsla(156, 74%, 44%, 0.95), hsla(42, 94%, 56%, 0.85));
  color: hsl(168, 28%, 8%);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-shadow: 0 4px 16px hsla(156, 72%, 45%, 0.35), inset 0 1px 0 hsla(0, 0%, 100%, 0.45);
}

.sos-ws-master-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 12px 0 9px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  cursor: pointer;
  font-family: var(--font-sans);
  font-size: 12.5px;
  font-weight: 700;
  letter-spacing: 0.01em;
  transition: all 0.16s ease;
  user-select: none;
  flex-shrink: 0;
}

.sos-ws-master-pill.on {
  background: linear-gradient(135deg, hsla(156, 72%, 38%, 0.34), hsla(156, 74%, 48%, 0.18));
  border-color: hsla(156, 78%, 56%, 0.65);
  color: hsl(154, 88%, 74%);
  box-shadow: 0 0 18px hsla(156, 76%, 48%, 0.22);
}

.sos-ws-master-pill.off {
  background: hsla(4, 54%, 24%, 0.28);
  border-color: hsla(4, 76%, 58%, 0.45);
  color: hsl(4, 82%, 74%);
}

.sos-ws-master-track {
  width: 30px;
  height: 17px;
  border-radius: 999px;
  padding: 2px;
  display: inline-flex;
  align-items: center;
  transition: background 0.16s ease;
}

.sos-ws-master-pill.on .sos-ws-master-track {
  background: var(--accent-jade-bright);
  justify-content: flex-end;
}

.sos-ws-master-pill.off .sos-ws-master-track {
  background: hsla(165, 10%, 40%, 0.55);
  justify-content: flex-start;
}

.sos-ws-master-knob {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.45);
}

.sos-ws-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 12px 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.sos-ws-banner {
  border-radius: var(--radius-sm);
  padding: 9px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
  line-height: 1.5;
  border: 1px solid transparent;
}

.sos-ws-banner.live {
  background: linear-gradient(135deg, hsla(156, 68%, 34%, 0.2), hsla(166, 42%, 18%, 0.28));
  border-color: hsla(156, 74%, 52%, 0.48);
  color: hsl(154, 72%, 82%);
}

.sos-ws-banner.pending {
  background: linear-gradient(135deg, hsla(38, 92%, 46%, 0.16), hsla(32, 62%, 22%, 0.22));
  border-color: hsla(38, 92%, 56%, 0.46);
  color: hsl(40, 92%, 80%);
}

.sos-ws-steps {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.sos-ws-step-chip {
  background: hsla(168, 14%, 13%, 0.72);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  padding: 7px 10px;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
}

.sos-ws-step-num {
  width: 20px;
  height: 20px;
  border-radius: 999px;
  background: hsla(156, 68%, 45%, 0.18);
  border: 1px solid hsla(156, 74%, 54%, 0.42);
  color: var(--accent-jade-bright);
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  margin-top: 1px;
}

.sos-ws-presets {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.sos-ws-preset-card {
  text-align: left;
  background: linear-gradient(160deg, hsla(168, 12%, 15.5%, 0.9), hsla(168, 13%, 11.5%, 0.92));
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  padding: 10px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 6px;
  cursor: pointer;
  color: var(--text-primary);
  font-family: var(--font-sans);
  min-width: 0;
  transition: border-color 0.14s ease, background 0.14s ease, transform 0.08s ease, box-shadow 0.14s ease;
}

.sos-ws-preset-card:hover {
  border-color: var(--border-strong);
  background: linear-gradient(160deg, hsla(166, 13%, 18.5%, 0.95), hsla(168, 13%, 13.5%, 0.95));
  transform: translateY(-1px);
}

.sos-ws-preset-card.active {
  border-color: var(--accent-jade-bright);
  background: linear-gradient(155deg, hsla(156, 48%, 22%, 0.42), hsla(168, 16%, 12.5%, 0.94));
  box-shadow: 0 0 0 1px hsla(156, 74%, 52%, 0.35), 0 8px 22px hsla(156, 70%, 35%, 0.18);
}

.sos-ws-quickbar {
  background: linear-gradient(135deg, hsla(42, 82%, 44%, 0.12), hsla(156, 56%, 28%, 0.14));
  border: 1px solid hsla(42, 88%, 58%, 0.38);
  border-radius: var(--radius-sm);
  padding: 9px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.sos-ws-quickbar-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 12.5px;
  color: var(--text-primary);
  min-width: 0;
}

.sos-ws-tabs-sticky {
  position: sticky;
  top: -12px;
  z-index: 12;
  margin: 0 -14px;
  padding: 7px 14px;
  background: hsla(168, 12%, 10%, 0.92);
  backdrop-filter: blur(8px);
  border-top: 1px solid var(--border-subtle);
  border-bottom: 1px solid var(--border-default);
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;
}

.sos-ws-tabs-sticky::-webkit-scrollbar {
  display: none;
}

.sos-ws-tab-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--border-default);
  background: var(--bg-elevated);
  color: var(--text-secondary);
  font-family: var(--font-sans);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  transition: all 0.14s ease;
}

.sos-ws-tab-btn:hover {
  color: var(--text-primary);
  background: var(--bg-hover);
}

.sos-ws-tab-btn.active {
  background: var(--bg-active);
  border-color: var(--accent-jade-bright);
  color: var(--accent-jade-bright);
  box-shadow: 0 0 14px hsla(156, 74%, 48%, 0.16);
}

.sos-ws-rules-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  align-items: start;
}

.sos-ws-glass-card {
  background: linear-gradient(180deg, hsla(168, 11%, 15%, 0.88), hsla(168, 12%, 12.5%, 0.9));
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.sos-ws-toggle-row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 9px;
  border-radius: var(--radius-xs);
  background: hsla(168, 14%, 9%, 0.65);
  border: 1px solid var(--border-subtle);
  cursor: pointer;
  user-select: none;
  transition: border-color 0.12s ease, background 0.12s ease;
  min-width: 0;
}

.sos-ws-toggle-row:hover {
  border-color: var(--border-strong);
  background: hsla(168, 14%, 11%, 0.85);
}

.sos-ws-toggle-row:has(input:focus-visible) {
  outline: 2px solid var(--accent-jade-bright);
  outline-offset: 1px;
}

.sos-ws-switch {
  width: 36px;
  height: 20px;
  border-radius: 999px;
  padding: 2px;
  background: hsla(165, 10%, 34%, 0.55);
  border: 1px solid var(--border-default);
  display: inline-flex;
  align-items: center;
  justify-content: flex-start;
  flex-shrink: 0;
  transition: background 0.14s ease, border-color 0.14s ease;
}

.sos-ws-switch.on {
  background: var(--accent-jade);
  border-color: hsla(156, 80%, 66%, 0.6);
  justify-content: flex-end;
}

.sos-ws-switch-knob {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.4);
}

.sos-ws-slider-box {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 6px 8px;
  border-radius: var(--radius-xs);
  background: hsla(168, 14%, 8.5%, 0.48);
  border: 1px solid var(--border-subtle);
  min-width: 0;
  transition: opacity 0.15s ease;
}

.sos-ws-range {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  min-width: 0;
  height: 6px;
  border-radius: 999px;
  outline: none;
  cursor: pointer;
}

.sos-ws-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: #fff;
  border: 2px solid var(--accent-jade-bright);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.55);
  cursor: pointer;
}

.sos-ws-range::-moz-range-thumb {
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: #fff;
  border: 2px solid var(--accent-jade-bright);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.55);
  cursor: pointer;
}

.sos-ws-tier-head {
  display: grid;
  grid-template-columns: 112px 154px minmax(195px, 1.35fr) 86px 92px minmax(168px, 1fr);
  gap: 8px;
  padding: 6px 10px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-muted);
  border-bottom: 1px solid var(--border-subtle);
}

.sos-ws-tier-row {
  display: grid;
  grid-template-columns: 112px 154px minmax(195px, 1.35fr) 86px 92px minmax(168px, 1fr);
  gap: 8px;
  align-items: center;
  padding: 9px 10px;
  border-radius: var(--radius-xs);
  background: hsla(168, 14%, 9.5%, 0.72);
  border: 1px solid var(--border-subtle);
  min-width: 0;
  transition: border-color 0.14s ease, background 0.14s ease;
}

.sos-ws-tier-row.guaranteed {
  border-color: hsla(44, 96%, 58%, 0.52);
  background: linear-gradient(135deg, hsla(44, 88%, 42%, 0.14), hsla(168, 14%, 10%, 0.84));
}

.sos-ws-tier-mobile-lbl {
  display: none;
  font-size: 10.5px;
  color: var(--text-muted);
  margin-bottom: 3px;
}

.sos-ws-tier-mobile-head {
  display: none;
}

.sos-ws-tier-desktop-badge {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  min-width: 0;
}

.sos-ws-shiny-pill-gold {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 999px;
  background: linear-gradient(135deg, hsl(44, 96%, 54%), hsl(34, 96%, 48%));
  color: hsl(26, 48%, 10%);
  font-weight: 800;
  font-size: 11.5px;
  font-family: var(--font-mono);
  box-shadow: 0 0 14px hsla(44, 96%, 56%, 0.42);
  white-space: nowrap;
}

.sos-ws-mode-seg {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  padding: 2px;
  border-radius: var(--radius-xs);
  background: var(--bg-app);
  border: 1px solid var(--border-default);
  gap: 2px;
}

.sos-ws-mode-btn {
  height: 27px;
  padding: 0 5px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--text-muted);
  font-family: var(--font-sans);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.12s ease;
}

.sos-ws-mode-btn.active-roll {
  background: hsla(156, 62%, 38%, 0.28);
  color: var(--accent-jade-bright);
  box-shadow: inset 0 0 0 1px hsla(156, 74%, 52%, 0.48);
}

.sos-ws-mode-btn.active-direct {
  background: hsla(40, 92%, 50%, 0.24);
  color: hsl(42, 96%, 68%);
  box-shadow: inset 0 0 0 1px hsla(42, 92%, 56%, 0.5);
}

.sos-ws-sim-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(240px, 0.9fr);
  gap: 12px;
  align-items: stretch;
}

.sos-ws-stats-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.sos-ws-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 14px;
  background: var(--bg-rail);
  border-top: 1px solid var(--border-default);
  flex-shrink: 0;
  flex-wrap: wrap;
}

.sos-ws-footer-left,
.sos-ws-footer-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.sos-ws-anchor-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.sos-ws-code-wrap {
  background: hsl(168, 18%, 6%);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-xs);
  overflow-x: auto;
  max-height: 430px;
  overflow-y: auto;
  font-family: var(--font-mono);
  font-size: 11.5px;
  line-height: 1.58;
  padding: 10px 0;
}

.sos-ws-code-line {
  display: flex;
  padding: 0 12px 0 0;
  white-space: pre;
}

.sos-ws-code-line:hover {
  background: hsla(165, 22%, 45%, 0.08);
}

.sos-ws-code-ln {
  width: 38px;
  flex-shrink: 0;
  text-align: right;
  padding-right: 12px;
  color: hsla(164, 10%, 54%, 0.55);
  user-select: none;
}

@media (max-width: 880px) {
  .sos-ws-presets {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .sos-ws-rules-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .sos-ws-steps {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }
  .sos-ws-sim-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .sos-ws-stats-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 840px) {
  .sos-ws-tier-head {
    display: none;
  }
  .sos-ws-tier-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    padding: 10px;
    border-radius: var(--radius-sm);
    align-items: start;
  }
  .sos-ws-tier-mobile-head {
    display: flex;
    grid-column: 1 / -1;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--border-subtle);
    flex-wrap: wrap;
  }
  .sos-ws-tier-desktop-badge {
    display: none;
  }
  .sos-ws-tier-mobile-lbl {
    display: block;
  }
  .sos-ws-tier-span-2 {
    grid-column: 1 / -1;
  }
  .sos-ws-tier-slot-label-desktop {
    display: none;
  }
}

@media (max-width: 520px) {
  .sos-ws-overlay {
    padding: 6px;
  }
  .sos-ws-window {
    max-height: 96vh;
  }
  .sos-ws-header {
    padding: 9px 10px;
    gap: 7px;
  }
  .sos-ws-body {
    padding: 9px 10px 14px;
    gap: 9px;
  }
  .sos-ws-tabs-sticky {
    top: -9px;
    margin: 0 -10px;
    padding: 6px 10px;
  }
  .sos-ws-preset-card {
    padding: 8px;
    gap: 5px;
  }
  .sos-ws-glass-card {
    padding: 9px;
  }
  .sos-ws-anchor-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .sos-ws-crit-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .sos-ws-footer {
    padding: 8px 10px;
    gap: 6px;
  }
  .sos-ws-footer-left,
  .sos-ws-footer-right {
    width: 100%;
  }
  .sos-ws-footer-right > .btn {
    flex: 1 1 auto;
    white-space: normal;
    height: auto;
    min-height: 33px;
    padding: 5px 8px;
    font-size: 11.5px;
    line-height: 1.25;
    text-align: center;
  }
}
`;

function clampNum(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function formatRomGbaAddress(offset: number): string {
  const gbaAddr = offset >= 0x08000000 ? offset : 0x08000000 + offset;
  return `0x${(gbaAddr >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

function formatPct(prob: number): string {
  if (prob >= 1) return '100%';
  if (prob <= 0) return '0%';
  const pct = prob * 100;
  if (pct >= 99.995) return '>99.99%';
  if (pct >= 10) {
    const rounded = Math.round(pct * 100) / 100;
    return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(2).replace(/\.?0+$/, '')}%`;
  }
  if (pct >= 0.1) {
    return `${pct.toFixed(2)}%`;
  }
  return `${pct.toFixed(3)}%`;
}

function formatOdds(prob: number): string {
  if (prob >= 1) return '1/1';
  if (prob <= 0) return '—';
  const denom = 1 / prob;
  if (denom < 10) return `≈ 1/${denom.toFixed(1)}`;
  return `≈ 1/${Math.round(denom).toLocaleString('en-US')}`;
}

function formatDirectPctValue(x100: number): string {
  const val = x100 / 100;
  if (Number.isInteger(val)) return String(val);
  return val.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

function formatExpectedCount(val: number): string {
  if (!Number.isFinite(val)) return '∞';
  if (val <= 1.0001) return '1 只';
  if (val < 20) return `${val.toFixed(1)} 只`;
  return `${Math.round(val).toLocaleString('en-US')} 只`;
}

function calcTierShinyProb(tier: StudioSosTier, charmExtraRolls: number): number {
  if (tier.shinyDirectPctX100 > 0) {
    return Math.min(1, tier.shinyDirectPctX100 / 10000);
  }
  const totalRolls = 1 + tier.shinyExtraRolls + Math.max(0, charmExtraRolls);
  return 1 - Math.pow(1 - 1 / BASE_SHINY_DENOMINATOR, totalRolls);
}

function calcCumulativeShinyProb(
  cfg: StudioSosConfig,
  count: number,
  charmRolls: number
): number {
  const n = clampNum(Math.round(count), 0, 50000);
  if (n === 0) return 0;
  let miss = 1;
  for (let chain = 1; chain <= n; chain++) {
    const p = calcSosShinyProbability(cfg, chain, charmRolls);
    if (p >= 1) return 1;
    miss *= 1 - p;
    if (miss < 1e-12) return 1;
  }
  return 1 - miss;
}

function calcExpectedAlliesFromStart(cfg: StudioSosConfig, charmRolls: number): number {
  if (cfg.chainWrapAt255) {
    let survival = 1;
    let sumSurvival = 0;
    for (let k = 1; k <= 255; k++) {
      sumSurvival += survival;
      const p = calcSosShinyProbability(cfg, k, charmRolls);
      survival *= 1 - p;
      if (survival < 1e-12) return sumSurvival;
    }
    if (survival >= 1 - 1e-12) return Infinity;
    return sumSurvival / (1 - survival);
  }

  let survival = 1;
  let sumSurvival = 0;
  const maxMin = Math.max(0, ...cfg.tiers.map((t) => t.minChain));
  for (let k = 1; k <= maxMin; k++) {
    sumSurvival += survival;
    const p = calcSosShinyProbability(cfg, k, charmRolls);
    survival *= 1 - p;
    if (survival < 1e-12) return sumSurvival;
  }
  const tailP = calcSosShinyProbability(cfg, maxMin + 1, charmRolls);
  if (tailP <= 0) return Infinity;
  return sumSurvival + survival / tailP;
}

function buildQuickTestTiers(
  targetChainRaw: number,
  targetPctRaw: number
): StudioSosConfig['tiers'] {
  const targetChain = clampNum(Math.round(targetChainRaw), 1, 999);
  const targetX100 = clampNum(Math.round(targetPctRaw * 100), 1, 10000);
  const bonusChain = Math.min(65535, Math.max(targetChain + 5, targetChain * 2));

  if (targetChain === 1) {
    return [
      { minChain: 0, shinyDirectPctX100: 0, shinyExtraRolls: 0, guaranteed31Ivs: 0, hiddenAbilityPct: 0 },
      { minChain: 1, shinyDirectPctX100: targetX100, shinyExtraRolls: 0, guaranteed31Ivs: 4, hiddenAbilityPct: 50 },
      { minChain: 3, shinyDirectPctX100: targetX100, shinyExtraRolls: 0, guaranteed31Ivs: 5, hiddenAbilityPct: 75 },
      { minChain: 5, shinyDirectPctX100: targetX100, shinyExtraRolls: 0, guaranteed31Ivs: 5, hiddenAbilityPct: 85 },
      { minChain: 10, shinyDirectPctX100: targetX100, shinyExtraRolls: 0, guaranteed31Ivs: 6, hiddenAbilityPct: 100 },
    ];
  }

  if (targetChain === 2) {
    return [
      { minChain: 0, shinyDirectPctX100: 0, shinyExtraRolls: 0, guaranteed31Ivs: 0, hiddenAbilityPct: 0 },
      {
        minChain: 1,
        shinyDirectPctX100: Math.max(1, Math.round(targetX100 * 0.25)),
        shinyExtraRolls: 0,
        guaranteed31Ivs: 1,
        hiddenAbilityPct: 15,
      },
      { minChain: 2, shinyDirectPctX100: targetX100, shinyExtraRolls: 0, guaranteed31Ivs: 4, hiddenAbilityPct: 50 },
      { minChain: 5, shinyDirectPctX100: targetX100, shinyExtraRolls: 0, guaranteed31Ivs: 5, hiddenAbilityPct: 75 },
      { minChain: 10, shinyDirectPctX100: targetX100, shinyExtraRolls: 0, guaranteed31Ivs: 6, hiddenAbilityPct: 100 },
    ];
  }

  let mid1 = Math.max(1, Math.floor(targetChain * 0.25));
  let mid2 = Math.max(mid1 + 1, Math.round(targetChain * 0.6));
  if (mid2 >= targetChain) {
    mid2 = targetChain - 1;
    mid1 = Math.max(1, Math.min(mid1, mid2 - 1));
  }

  return [
    { minChain: 0, shinyDirectPctX100: 0, shinyExtraRolls: 0, guaranteed31Ivs: 0, hiddenAbilityPct: 0 },
    {
      minChain: mid1,
      shinyDirectPctX100: Math.max(1, Math.round(targetX100 * 0.1)),
      shinyExtraRolls: 0,
      guaranteed31Ivs: 1,
      hiddenAbilityPct: 10,
    },
    {
      minChain: mid2,
      shinyDirectPctX100: Math.max(1, Math.round(targetX100 * 0.35)),
      shinyExtraRolls: 0,
      guaranteed31Ivs: 2,
      hiddenAbilityPct: 25,
    },
    {
      minChain: targetChain,
      shinyDirectPctX100: targetX100,
      shinyExtraRolls: 0,
      guaranteed31Ivs: 4,
      hiddenAbilityPct: 50,
    },
    {
      minChain: bonusChain,
      shinyDirectPctX100: targetX100,
      shinyExtraRolls: 0,
      guaranteed31Ivs: 6,
      hiddenAbilityPct: 100,
    },
  ];
}

function getTierRangeLabels(tiers: StudioSosConfig['tiers']): string[] {
  const indexed = tiers.map((t, idx) => ({ idx, min: t.minChain }));
  indexed.sort((a, b) => (a.min !== b.min ? a.min - b.min : a.idx - b.idx));
  const labels = new Array<string>(tiers.length).fill('');
  for (let pos = 0; pos < indexed.length; pos++) {
    const cur = indexed[pos];
    const next = indexed[pos + 1];
    if (!next) {
      labels[cur.idx] = `${cur.min}+ 连`;
    } else if (next.min === cur.min) {
      labels[cur.idx] = `被同阈值覆盖`;
    } else if (next.min - 1 === cur.min) {
      labels[cur.idx] = `仅 ${cur.min} 连`;
    } else {
      labels[cur.idx] = `${cur.min}~${next.min - 1} 连`;
    }
  }
  return labels;
}

function getPresetQuickStat(preset: SosConfigPreset): string {
  const peak = Math.max(
    ...preset.config.tiers.map((t) => calcTierShinyProb(t, 0))
  );
  const peakTier = preset.config.tiers.reduce((best, t) =>
    calcTierShinyProb(t, 0) >= calcTierShinyProb(best, 0) ? t : best
  );
  const shinyText = peak >= 1 ? `${peakTier.minChain}连必闪` : `最高 ${formatPct(peak)}`;
  const orbText = preset.config.requireAdrenalineOrb
    ? `胆怯果 ${preset.config.baseCallPctWithOrb}%`
    : `自然 ${preset.config.baseCallPctNoOrb}%`;
  return `${shinyText} · ${orbText}`;
}

function renderHighlightedCLine(line: string): React.ReactNode {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('//')) {
    return <span style={{ color: 'hsl(158, 16%, 52%)', fontStyle: 'italic' }}>{line}</span>;
  }
  const tokenRe =
    /(\b(?:const|struct)\b|\bSTUDIO_SOS_[A-Z0-9_]+\b|\b(?:StudioSosConfig|gStudioSosConfig)\b|\.[a-zA-Z_][a-zA-Z0-9_]*|\b\d+\b)/g;
  const parts: React.ReactNode[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null = tokenRe.exec(line);
  let key = 0;
  while (match !== null) {
    if (match.index > lastIdx) {
      parts.push(
        <span key={key++} style={{ color: 'hsl(160, 14%, 84%)' }}>
          {line.slice(lastIdx, match.index)}
        </span>
      );
    }
    const tok = match[0];
    let color = 'hsl(160, 14%, 84%)';
    let fontWeight: number | undefined;
    if (tok === 'const' || tok === 'struct') {
      color = 'hsl(286, 78%, 74%)';
      fontWeight = 600;
    } else if (tok === 'StudioSosConfig' || tok === 'gStudioSosConfig') {
      color = 'hsl(156, 76%, 60%)';
      fontWeight = 600;
    } else if (tok.startsWith('STUDIO_SOS_')) {
      color = 'hsl(199, 86%, 68%)';
    } else if (tok.startsWith('.')) {
      color = 'hsl(168, 56%, 72%)';
    } else if (/^\d+$/.test(tok)) {
      color = 'hsl(40, 94%, 66%)';
    }
    parts.push(
      <span key={key++} style={{ color, fontWeight }}>
        {tok}
      </span>
    );
    lastIdx = match.index + tok.length;
    match = tokenRe.exec(line);
  }
  if (lastIdx < line.length) {
    parts.push(
      <span key={key++} style={{ color: 'hsl(160, 14%, 84%)' }}>
        {line.slice(lastIdx)}
      </span>
    );
  }
  return parts.length > 0 ? parts : ' ';
}

function runSingleSimTrial(
  cfg: StudioSosConfig,
  charmRolls: number,
  id: number
): SimTrialResult {
  for (let chain = 1; chain <= MAX_SIM_TRIAL_CHAIN; chain++) {
    const tier = getActiveSosTier(cfg, chain);
    const prob = calcSosShinyProbability(cfg, chain, charmRolls);
    if (prob >= 1 || Math.random() < prob) {
      const isEvoLine = cfg.allowEvoLine && Math.random() * 100 < cfg.evoLineChancePct;
      const isHiddenAbility = Math.random() * 100 < tier.hiddenAbilityPct;
      return {
        id,
        chain,
        isEvoLine,
        guaranteed31Ivs: tier.guaranteed31Ivs,
        isHiddenAbility,
        tierMinChain: tier.minChain,
        prob,
        usedCharm: charmRolls > 0,
        capped: false,
      };
    }
  }
  const lastTier = getActiveSosTier(cfg, MAX_SIM_TRIAL_CHAIN);
  return {
    id,
    chain: MAX_SIM_TRIAL_CHAIN,
    isEvoLine: false,
    guaranteed31Ivs: lastTier.guaranteed31Ivs,
    isHiddenAbility: false,
    tierMinChain: lastTier.minChain,
    prob: calcSosShinyProbability(cfg, MAX_SIM_TRIAL_CHAIN, charmRolls),
    usedCharm: charmRolls > 0,
    capped: true,
  };
}

interface SosToggleRowProps {
  label: string;
  desc?: string;
  badge?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

const SosToggleRow: React.FC<SosToggleRowProps> = ({
  label,
  desc,
  badge,
  checked,
  onChange,
}) => (
  <label className="sos-ws-toggle-row">
    <div style={{ minWidth: 0, flex: 1 }}>
      <div
        style={{
          fontSize: 12.5,
          fontWeight: 600,
          color: checked ? 'var(--text-primary)' : 'var(--text-secondary)',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          flexWrap: 'wrap',
        }}
      >
        <span>{label}</span>
        {badge && (
          <span
            className="badge"
            style={{
              fontSize: 10,
              color: checked ? 'var(--accent-jade-bright)' : 'var(--text-muted)',
              borderColor: checked ? 'hsla(156, 70%, 50%, 0.35)' : undefined,
            }}
          >
            {badge}
          </span>
        )}
      </div>
      {desc && (
        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 1, lineHeight: 1.35 }}>
          {desc}
        </div>
      )}
    </div>
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }}
    />
    <span className={`sos-ws-switch ${checked ? 'on' : ''}`} aria-hidden="true">
      <span className="sos-ws-switch-knob" />
    </span>
  </label>
);

interface SosSliderFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  defaultVal: number;
  accent?: 'jade' | 'amber' | 'sky';
  dimmed?: boolean;
  dimNote?: string;
  hint?: string;
  onChange: (next: number) => void;
}

const SosSliderField: React.FC<SosSliderFieldProps> = ({
  label,
  value,
  min,
  max,
  defaultVal,
  accent = 'jade',
  dimmed = false,
  dimNote,
  hint,
  onChange,
}) => {
  const fillPct = max > min ? ((clampNum(value, min, max) - min) / (max - min)) * 100 : 0;
  const fillColor =
    accent === 'amber'
      ? 'hsl(38, 92%, 56%)'
      : accent === 'sky'
        ? 'hsl(199, 86%, 58%)'
        : 'hsl(156, 74%, 48%)';
  const trackBg = `linear-gradient(90deg, ${fillColor} 0%, ${fillColor} ${fillPct}%, hsla(165, 14%, 34%, 0.45) ${fillPct}%, hsla(165, 14%, 34%, 0.45) 100%)`;

  return (
    <div className="sos-ws-slider-box" style={{ opacity: dimmed ? 0.52 : 1 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          flexWrap: 'wrap',
        }}
      >
        <span style={{ fontSize: 12, color: 'var(--text-primary)', fontWeight: 500 }}>
          {label}
          {dimmed && dimNote && (
            <span
              style={{
                marginLeft: 6,
                fontSize: 10.5,
                color: 'var(--accent-amber)',
                fontWeight: 500,
              }}
            >
              ({dimNote})
            </span>
          )}
        </span>
        <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
          默认 {defaultVal}%
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
        <input
          type="range"
          className="sos-ws-range"
          min={min}
          max={max}
          value={value}
          style={{ background: trackBg, flex: 1 }}
          onChange={(e) => onChange(clampNum(parseInt(e.target.value, 10), min, max))}
        />
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 3,
            flexShrink: 0,
            width: 68,
          }}
        >
          <input
            type="number"
            className="input mono"
            min={min}
            max={max}
            value={value}
            style={{ height: 26, padding: '0 6px', fontSize: 12, textAlign: 'right' }}
            onChange={(e) => {
              const raw = parseInt(e.target.value, 10);
              if (Number.isFinite(raw)) {
                onChange(clampNum(raw, min, max));
              }
            }}
          />
          <span className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            %
          </span>
        </div>
      </div>
      {hint && <div style={{ fontSize: 10.5, color: 'var(--accent-amber)' }}>{hint}</div>}
    </div>
  );
};

interface DirectPctInputProps {
  valueX100: number;
  onCommit: (nextX100: number) => void;
}

const DirectPctInput: React.FC<DirectPctInputProps> = ({ valueX100, onCommit }) => {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(() => formatDirectPctValue(valueX100));

  const displayText = editing ? text : formatDirectPctValue(valueX100);

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3, width: '100%' }}>
      <input
        type="number"
        className="input mono"
        min={0.01}
        max={100}
        step={0.5}
        value={displayText}
        style={{
          height: 28,
          padding: '0 6px',
          fontSize: 12,
          textAlign: 'right',
          borderColor: valueX100 === 10000 ? 'hsla(44, 96%, 58%, 0.65)' : undefined,
        }}
        onFocus={() => {
          setText(formatDirectPctValue(valueX100));
          setEditing(true);
        }}
        onChange={(e) => {
          const val = e.target.value;
          setText(val);
          const parsed = Number.parseFloat(val);
          if (Number.isFinite(parsed) && parsed > 0) {
            onCommit(clampNum(Math.round(parsed * 100), 1, 10000));
          }
        }}
        onBlur={() => {
          const parsed = Number.parseFloat(text);
          if (Number.isFinite(parsed)) {
            onCommit(clampNum(Math.round(parsed * 100), 1, 10000));
          }
          setEditing(false);
        }}
      />
      <span className="mono" style={{ fontSize: 11.5, color: 'var(--accent-amber)', flexShrink: 0 }}>
        %
      </span>
    </div>
  );
};

export const SosChainWorkshopModal: React.FC<SosChainWorkshopModalProps> = ({
  config,
  baseConfig,
  romSupportsLivePatch,
  romPatchOffset,
  shinyCharmExtraRolls,
  onSaveConfig,
  onOpenSourceIde,
  onNotify,
  onClose,
}) => {
  const [draft, setDraft] = useState<StudioSosConfig>(() =>
    sanitizeSosConfig(cloneSosConfig(config))
  );
  const [activeTab, setActiveTab] = useState<WorkshopTab>('params');
  const [lastDirectBySlot, setLastDirectBySlot] = useState<number[]>(() =>
    config.tiers.map((t, i) =>
      t.shinyDirectPctX100 > 0 ? t.shinyDirectPctX100 : DEFAULT_DIRECT_X100_BY_SLOT[i]
    )
  );

  // Quick custom test bar state (string-backed for smooth backspace/typing on mobile)
  const [quickChainText, setQuickChainText] = useState<string>('5');
  const [quickPctText, setQuickPctText] = useState<string>('100');
  const [quickGuaranteeCall, setQuickGuaranteeCall] = useState<boolean>(true);
  const [prevConfig, setPrevConfig] = useState<StudioSosConfig>(config);

  // Simulator tab state
  const [simHpPct, setSimHpPct] = useState<number>(25);
  const [simOrbUsed, setSimOrbUsed] = useState<boolean>(true);
  const [simIntimidate, setSimIntimidate] = useState<boolean>(false);
  const [simMajorStatus, setSimMajorStatus] = useState<boolean>(false);
  const [chartScaleMode, setChartScaleMode] = useState<'auto' | 'full'>('auto');
  const [chartShowCharm, setChartShowCharm] = useState<boolean>(true);
  const [selectedChartChain, setSelectedChartChain] = useState<number | null>(null);
  const [cumulativeN, setCumulativeN] = useState<number>(31);
  const [simUseCharm, setSimUseCharm] = useState<boolean>(false);
  const [simTrials, setSimTrials] = useState<SimTrialResult[]>([]);
  const nextTrialIdRef = useRef<number>(1);

  // Copy feedback state
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const copyTimerRef = useRef<number | null>(null);

  if (prevConfig !== config) {
    setPrevConfig(config);
    if (!sosConfigsEqual(prevConfig, config)) {
      const next = sanitizeSosConfig(cloneSosConfig(config));
      setDraft(next);
      setLastDirectBySlot((prev) =>
        next.tiers.map((t, i) => (t.shinyDirectPctX100 > 0 ? t.shinyDirectPctX100 : prev[i]))
      );
    }
  }

  const safeCharmRolls = useMemo(
    () =>
      Math.max(0, Math.round(Number.isFinite(shinyCharmExtraRolls) ? shinyCharmExtraRolls : 0)),
    [shinyCharmExtraRolls]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, [onClose]);

  const hasUnsavedChanges = useMemo(() => !sosConfigsEqual(draft, config), [draft, config]);
  const differsFromBase = useMemo(() => !sosConfigsEqual(draft, baseConfig), [draft, baseConfig]);
  const isUsumDefault = useMemo(() => sosConfigsEqual(draft, DEFAULT_SOS_CONFIG), [draft]);

  const activePresetId = useMemo(() => {
    const found = SOS_CONFIG_PRESETS.find((p) => sosConfigsEqual(draft, p.config));
    return found ? found.id : null;
  }, [draft]);

  const tiersUnsorted = useMemo(() => {
    for (let i = 1; i < draft.tiers.length; i++) {
      if (draft.tiers[i].minChain < draft.tiers[i - 1].minChain) return true;
    }
    return false;
  }, [draft.tiers]);

  const tierRangeLabels = useMemo(() => getTierRangeLabels(draft.tiers), [draft.tiers]);

  const peakShinyProb = useMemo(
    () => Math.max(...draft.tiers.map((t) => calcTierShinyProb(t, 0))),
    [draft.tiers]
  );

  const highestChainTier = useMemo(
    () =>
      draft.tiers.reduce((best, t) => (t.minChain >= best.minChain ? t : best), draft.tiers[0]),
    [draft.tiers]
  );

  const sampleLowHpCall = useMemo(
    () =>
      calcSosTurnCallPct(draft, {
        hpPct: Math.min(draft.hpThresholdPct, draft.criticalHpThresholdPct),
        orbUsed: true,
        hasIntimidate: false,
        hasMajorStatus: false,
      }),
    [draft]
  );

  const sampleIntimidateCall = useMemo(
    () =>
      calcSosTurnCallPct(draft, {
        hpPct: Math.min(draft.hpThresholdPct, draft.criticalHpThresholdPct),
        orbUsed: true,
        hasIntimidate: true,
        hasMajorStatus: false,
      }),
    [draft]
  );

  const simCallResult = useMemo(
    () =>
      calcSosTurnCallPct(draft, {
        hpPct: simHpPct,
        orbUsed: simOrbUsed,
        hasIntimidate: simIntimidate,
        hasMajorStatus: simMajorStatus,
      }),
    [draft, simHpPct, simOrbUsed, simIntimidate, simMajorStatus]
  );

  const simCallBreakdown = useMemo(() => {
    const base = simOrbUsed ? draft.baseCallPctWithOrb : draft.baseCallPctNoOrb;
    const lowHp = simHpPct <= draft.hpThresholdPct ? draft.lowHpBonusPct : 0;
    const critHp = simHpPct <= draft.criticalHpThresholdPct ? draft.criticalHpBonusPct : 0;
    const intim = simIntimidate ? draft.intimidateBoostPct : 0;
    const rawTotal = base + lowHp + critHp + intim;
    return { base, lowHp, critHp, intim, rawTotal };
  }, [draft, simHpPct, simOrbUsed, simIntimidate]);

  const chartPoints = useMemo(() => {
    const tierMinSet = new Set<number>(draft.tiers.map((t) => t.minChain));
    const merged = new Set<number>([...BASE_CHART_CHAINS, ...tierMinSet]);
    const sorted = Array.from(merged).sort((a, b) => a - b);
    return sorted.map((chain) => {
      const tier = getActiveSosTier(draft, chain);
      const tierIndex = draft.tiers.indexOf(tier);
      const prob = calcSosShinyProbability(draft, chain, 0);
      const probCharm = calcSosShinyProbability(draft, chain, safeCharmRolls);
      return {
        chain,
        tier,
        tierSlot: tierIndex >= 0 ? tierIndex + 1 : 1,
        isTierNode: tierMinSet.has(chain),
        prob,
        probCharm,
      };
    });
  }, [draft, safeCharmRolls]);

  const chartYAxisMax = useMemo(() => {
    if (chartScaleMode === 'full') return 1;
    const maxVal = Math.max(
      ...chartPoints.map((pt) => (chartShowCharm ? Math.max(pt.prob, pt.probCharm) : pt.prob))
    );
    if (maxVal >= 0.85) return 1;
    if (maxVal <= 0) return 0.01;
    return Math.min(1, maxVal * 1.15);
  }, [chartPoints, chartScaleMode, chartShowCharm]);

  const activeChartPoint = useMemo(() => {
    if (selectedChartChain !== null) {
      const found = chartPoints.find((p) => p.chain === selectedChartChain);
      if (found) return found;
    }
    return (
      chartPoints.find((p) => p.chain === highestChainTier.minChain) ??
      chartPoints[chartPoints.length - 1]
    );
  }, [chartPoints, selectedChartChain, highestChainTier.minChain]);

  const probAt31 = useMemo(() => calcSosShinyProbability(draft, 31, 0), [draft]);
  const probAt31Charm = useMemo(
    () => calcSosShinyProbability(draft, 31, safeCharmRolls),
    [draft, safeCharmRolls]
  );
  const probAtMaxTier = useMemo(
    () => calcTierShinyProb(highestChainTier, 0),
    [highestChainTier]
  );
  const probAtMaxTierCharm = useMemo(
    () => calcTierShinyProb(highestChainTier, safeCharmRolls),
    [highestChainTier, safeCharmRolls]
  );

  const cumulativeProb = useMemo(
    () => calcCumulativeShinyProb(draft, cumulativeN, 0),
    [draft, cumulativeN]
  );
  const cumulativeProbCharm = useMemo(
    () => calcCumulativeShinyProb(draft, cumulativeN, safeCharmRolls),
    [draft, cumulativeN, safeCharmRolls]
  );

  const expectedFromStart = useMemo(() => calcExpectedAlliesFromStart(draft, 0), [draft]);
  const expectedFromStartCharm = useMemo(
    () => calcExpectedAlliesFromStart(draft, safeCharmRolls),
    [draft, safeCharmRolls]
  );

  const cHeaderCode = useMemo(() => generateSosConfigHeaderC(draft), [draft]);
  const cHeaderLines = useMemo(() => cHeaderCode.split('\n'), [cHeaderCode]);

  const updateField = <K extends keyof StudioSosConfig>(key: K, val: StudioSosConfig[K]) => {
    setDraft((prev) => ({ ...prev, [key]: val }));
  };

  const updateTier = (index: number, patch: Partial<StudioSosTier>) => {
    setDraft((prev) => {
      const nextTiers = prev.tiers.map((t, i) =>
        i === index ? { ...t, ...patch } : t
      ) as StudioSosConfig['tiers'];
      return { ...prev, tiers: nextTiers };
    });
    if (typeof patch.shinyDirectPctX100 === 'number' && patch.shinyDirectPctX100 > 0) {
      setLastDirectBySlot((prev) =>
        prev.map((v, i) => (i === index ? patch.shinyDirectPctX100! : v))
      );
    }
  };

  const handleToggleTierMode = (index: number, mode: 'roll' | 'direct') => {
    if (mode === 'roll') {
      updateTier(index, { shinyDirectPctX100: 0 });
    } else {
      const remembered = lastDirectBySlot[index] || DEFAULT_DIRECT_X100_BY_SLOT[index];
      updateTier(index, { shinyDirectPctX100: clampNum(remembered, 1, 10000) });
    }
  };

  const handleApplyPreset = (preset: SosConfigPreset) => {
    const cloned = cloneSosConfig(preset.config);
    setDraft(cloned);
    setLastDirectBySlot((prev) =>
      cloned.tiers.map((t, i) => (t.shinyDirectPctX100 > 0 ? t.shinyDirectPctX100 : prev[i]))
    );
    onNotify(`已套用方案：${preset.title}`);
  };

  const handleApplyQuickTest = () => {
    const parsedChain = Number.parseInt(quickChainText, 10);
    const parsedPct = Number.parseFloat(quickPctText);
    const c = clampNum(Number.isFinite(parsedChain) ? parsedChain : 5, 1, 999);
    const p = clampNum(Number.isFinite(parsedPct) ? parsedPct : 100, 0.01, 100);
    const nextTiers = buildQuickTestTiers(c, p);
    setQuickChainText(String(c));
    setQuickPctText(formatDirectPctValue(Math.round(p * 100)));
    setDraft((prev) => ({
      ...prev,
      enabled: true,
      baseCallPctWithOrb: quickGuaranteeCall ? 100 : prev.baseCallPctWithOrb,
      hpThresholdPct: quickGuaranteeCall ? Math.max(prev.hpThresholdPct, 80) : prev.hpThresholdPct,
      tiers: nextTiers,
    }));
    setLastDirectBySlot((prev) =>
      nextTiers.map((t, i) => (t.shinyDirectPctX100 > 0 ? t.shinyDirectPctX100 : prev[i]))
    );
    setSelectedChartChain(c);
    onNotify(
      `已套用极速测试：连续召唤 ${c} 只后 ${formatDirectPctValue(Math.round(p * 100))}% 出闪${
        quickGuaranteeCall ? '（胆怯果 100% 每回合呼唤，≤80%血触发）' : ''
      }！`
    );
  };

  const handleSortTiers = () => {
    setDraft((prev) => {
      const sorted = [...prev.tiers].sort((a, b) => a.minChain - b.minChain) as StudioSosConfig['tiers'];
      return { ...prev, tiers: sorted };
    });
    onNotify('已按起始连锁数从小到大排序 5 个档位');
  };

  const handleRestoreDefaultTiers = () => {
    setDraft((prev) => ({
      ...prev,
      tiers: cloneSosConfig(DEFAULT_SOS_CONFIG).tiers,
    }));
    onNotify('已恢复 5 档概率为究极日月 (USUM) 原版数值');
  };

  const handleResetAllDefault = () => {
    setDraft(cloneSosConfig(DEFAULT_SOS_CONFIG));
    onNotify('已重置全部参数为究极日月 (USUM) 原版配置');
  };

  const handleSave = (opts?: { launchEmulator?: boolean; openDecompSync?: boolean }) => {
    const clean = sanitizeSosConfig(draft);
    setDraft(clean);
    onSaveConfig(clean, opts);
  };

  const handleCopyCode = async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(cHeaderCode);
      } else {
        const ta = document.createElement('textarea');
        ta.value = cHeaderCode;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedCode(true);
      onNotify('已复制 src/data/studio_sos_config.h 源码到剪贴板！');
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedCode(false);
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      onNotify('复制失败，请手动选中代码文本复制');
    }
  };

  const handleRunTrials = (count: number) => {
    const charm = simUseCharm ? safeCharmRolls : 0;
    const batch: SimTrialResult[] = [];
    for (let i = 0; i < count; i++) {
      const id = nextTrialIdRef.current++;
      batch.push(runSingleSimTrial(draft, charm, id));
    }
    setSimTrials((prev) => [...batch.reverse(), ...prev].slice(0, 10));
  };

  const avgSimChain = useMemo(() => {
    if (simTrials.length === 0) return 0;
    return simTrials.reduce((sum, r) => sum + r.chain, 0) / simTrials.length;
  }, [simTrials]);

  const gbaOffsetHex = romPatchOffset >= 0 ? formatRomGbaAddress(romPatchOffset) : '';
  const rawOffsetHex =
    romPatchOffset >= 0 && romPatchOffset < 0x08000000
      ? `0x${romPatchOffset.toString(16).toUpperCase().padStart(6, '0')}`
      : '';

  const hpBarColor =
    simHpPct <= draft.criticalHpThresholdPct
      ? 'linear-gradient(90deg, hsl(4, 82%, 48%), hsl(12, 92%, 58%))'
      : simHpPct <= draft.hpThresholdPct
        ? 'linear-gradient(90deg, hsl(38, 92%, 46%), hsl(48, 96%, 56%))'
        : 'linear-gradient(90deg, hsl(146, 70%, 38%), hsl(156, 78%, 52%))';

  const gaugeRadius = 42;
  const gaugeCirc = 2 * Math.PI * gaugeRadius;
  const gaugeDash = gaugeCirc * (1 - simCallResult.pct / 100);
  const gaugeColor = simCallResult.blockedReason
    ? 'hsl(4, 78%, 58%)'
    : simCallResult.pct >= 85
      ? 'hsl(44, 96%, 56%)'
      : simCallResult.pct > 0
        ? 'hsl(156, 74%, 52%)'
        : 'hsl(164, 10%, 45%)';

  const sameSpeciesPct = draft.allowEvoLine ? 100 - draft.evoLineChancePct : 100;
  const evoOtherPct = draft.allowEvoLine ? draft.evoLineChancePct : 0;

  return (
    <div
      className="modal-overlay sos-ws-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="日月 SOS 连锁 & 胆怯果系统工坊"
      onClick={(e) => {
        if (e.target === e.currentTarget && !hasUnsavedChanges) {
          onClose();
        }
      }}
    >
      <style>{SOS_MODAL_CSS}</style>
      <div className="modal-window sos-ws-window" onClick={(e) => e.stopPropagation()}>
        {/* ==================== 1. HEADER ==================== */}
        <div className="sos-ws-header">
          <div className="sos-ws-title-group">
            <div className="sos-ws-emblem" aria-hidden="true">
              <Sparkles size={18} strokeWidth={2.3} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  flexWrap: 'wrap',
                  fontSize: 14.5,
                  fontWeight: 700,
                  letterSpacing: '-0.01em',
                }}
              >
                <span>✨ 日月 SOS 连锁 & 胆怯果系统工坊</span>
                <span
                  className="badge"
                  style={{
                    color: 'hsl(44, 96%, 72%)',
                    borderColor: 'hsla(44, 92%, 58%, 0.42)',
                    background: 'hsla(44, 88%, 48%, 0.14)',
                  }}
                >
                  v9.0
                </span>
                <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                  {STUDIO_SOS_CONFIG_SIZE}B · SOS1
                </span>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 1 }}>
                自定义呼唤率、进化链同伴、5 档出闪 / 保底 V / 梦特概率，支持 ROM 秒写直测与反编译源码同步
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <button
              type="button"
              className={`sos-ws-master-pill ${draft.enabled ? 'on' : 'off'}`}
              onClick={() => updateField('enabled', !draft.enabled)}
              aria-pressed={draft.enabled}
              title="一键开启或关闭游戏内 SOS 连锁战斗系统"
            >
              <span className="sos-ws-master-track" aria-hidden="true">
                <span className="sos-ws-master-knob" />
              </span>
              <span>{draft.enabled ? '已启用' : '已关闭'}</span>
            </button>
            <button
              type="button"
              className="btn btn-icon"
              onClick={onClose}
              aria-label="关闭窗口"
              title="关闭 (Esc)"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* ==================== SCROLLABLE BODY ==================== */}
        <div className="sos-ws-body">
          {/* ROM Live Patch Status Banner */}
          {romSupportsLivePatch ? (
            <div className="sos-ws-banner live">
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, flex: '1 1 260px', minWidth: 0 }}>
                <Zap size={16} style={{ flexShrink: 0, marginTop: 2, color: 'var(--accent-jade-bright)' }} />
                <div>
                  ⚡ 当前 ROM 已内置 SOS 战斗引擎（
                  {gbaOffsetHex ? (
                    <span
                      className="mono"
                      style={{
                        color: '#fff',
                        background: 'hsla(156, 70%, 42%, 0.28)',
                        padding: '0 5px',
                        borderRadius: 4,
                        fontWeight: 600,
                      }}
                      title={rawOffsetHex ? `文件偏移 ${rawOffsetHex}` : undefined}
                    >
                      偏移 {gbaOffsetHex}
                    </span>
                  ) : (
                    '已定位配置区'
                  )}
                  ，{STUDIO_SOS_CONFIG_SIZE} 字节）！点「保存并直接写入 ROM」立即生效，无需重编即可开模拟器实机测试；同时也会同步到反编译源码与全局备份！
                </div>
              </div>
              <span
                className="badge"
                style={{
                  color: 'hsl(154, 92%, 78%)',
                  background: 'hsla(156, 76%, 40%, 0.25)',
                  borderColor: 'hsla(156, 78%, 58%, 0.5)',
                  flexShrink: 0,
                }}
              >
                <CheckCircle2 size={11} style={{ marginRight: 3 }} /> 热写就绪
              </span>
            </div>
          ) : (
            <div className="sos-ws-banner pending">
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, flex: '1 1 260px', minWidth: 0 }}>
                <Package size={16} style={{ flexShrink: 0, marginTop: 2, color: 'var(--accent-amber)' }} />
                <div>
                  📦 当前本地缓存底座尚未含 v9.0 SOS 战斗引擎。你现在可先调好全部参数并保存，然后点「去源码合体拉取/编译最新 ROM」；载入新版 ROM 后即可随时直接热写 ROM 秒测！
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-amber"
                onClick={() => handleSave({ openDecompSync: true })}
                style={{ flexShrink: 0 }}
              >
                <Rocket size={12} /> 去源码合体
              </button>
            </div>
          )}

          {!draft.enabled && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '7px 11px',
                borderRadius: 'var(--radius-xs)',
                background: 'var(--accent-danger-soft)',
                border: '1px solid hsla(4, 78%, 58%, 0.38)',
                color: 'hsl(6, 88%, 80%)',
                fontSize: 12,
              }}
            >
              <ShieldAlert size={15} style={{ flexShrink: 0 }} />
              <span>
                当前 SOS 总开关已关闭：仍可预先编辑参数，但游戏内野外战斗不会触发同伴呼唤。点右上角胶囊可一键重新启用。
              </span>
            </div>
          )}

          {/* Compact 3-step Gameplay Strip */}
          <div className="sos-ws-steps">
            <div className="sos-ws-step-chip">
              <span className="sos-ws-step-num">1</span>
              <div style={{ minWidth: 0, fontSize: 11.5, lineHeight: 1.4 }}>
                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                  🎒 友好商店买「胆怯果」(300₽)
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  {draft.sellOrbInMarts ? '默认自动上架全城友好商店' : '当前已关闭自动上架（可手动发放）'}
                </div>
              </div>
            </div>
            <div className="sos-ws-step-chip">
              <span className="sos-ws-step-num">2</span>
              <div style={{ minWidth: 0, fontSize: 11.5, lineHeight: 1.4 }}>
                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                  ⚔️ 野外遇怪 →{' '}
                  {draft.requireHpBelowThreshold
                    ? `打残至 ≤${draft.hpThresholdPct}% 血`
                    : '任意血量均可'}{' '}
                  → 背包使用胆怯果
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  再次使用不消耗、可优雅空过回合！
                </div>
              </div>
            </div>
            <div className="sos-ws-step-chip">
              <span className="sos-ws-step-num">3</span>
              <div style={{ minWidth: 0, fontSize: 11.5, lineHeight: 1.4 }}>
                <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                  ✨ 每回合概率召唤{draft.allowEvoLine ? '同种/同进化链' : '同种'}同伴
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  打掉非闪光继续连 → 剩 1 只时丢球捕获！
                </div>
              </div>
            </div>
          </div>

          {/* ==================== 2. ONE-CLICK PRESETS ==================== */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 6,
                flexWrap: 'wrap',
              }}
            >
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
                ⚡ 一键方案预设
              </span>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {activePresetId
                  ? `当前匹配：${SOS_CONFIG_PRESETS.find((p) => p.id === activePresetId)?.title}`
                  : '当前为自定义方案'}
              </span>
            </div>

            <div className="sos-ws-presets">
              {SOS_CONFIG_PRESETS.map((preset) => {
                const isMatch = activePresetId === preset.id;
                const isTest = preset.id === 'quick_test_5_shiny';
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`sos-ws-preset-card ${isMatch ? 'active' : ''}`}
                    onClick={() => handleApplyPreset(preset)}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 4,
                          flexWrap: 'wrap',
                        }}
                      >
                        <span
                          className="badge"
                          style={{
                            fontSize: 10,
                            color: isMatch
                              ? 'var(--accent-jade-bright)'
                              : isTest
                                ? 'var(--accent-amber)'
                                : 'var(--text-secondary)',
                            borderColor: isMatch
                              ? 'hsla(156, 74%, 52%, 0.5)'
                              : isTest
                                ? 'hsla(38, 92%, 56%, 0.4)'
                                : undefined,
                            background: isMatch
                              ? 'hsla(156, 70%, 40%, 0.2)'
                              : isTest
                                ? 'hsla(38, 92%, 50%, 0.14)'
                                : undefined,
                          }}
                        >
                          {isMatch ? '✓ 当前生效' : preset.badge}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          lineHeight: 1.32,
                          color: isMatch ? '#fff' : 'var(--text-primary)',
                          overflowWrap: 'anywhere',
                        }}
                      >
                        {preset.title}
                      </div>
                      <div
                        style={{
                          fontSize: 10.5,
                          lineHeight: 1.4,
                          color: 'var(--text-secondary)',
                          overflowWrap: 'anywhere',
                        }}
                      >
                        {preset.summary}
                      </div>
                    </div>
                    <div
                      className="mono"
                      style={{
                        fontSize: 10,
                        color: isMatch ? 'var(--accent-jade-bright)' : 'var(--text-muted)',
                        paddingTop: 5,
                        borderTop: '1px solid var(--border-subtle)',
                      }}
                    >
                      {getPresetQuickStat(preset)}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Quick Custom Test Bar */}
            <div className="sos-ws-quickbar">
              <div className="sos-ws-quickbar-controls">
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontWeight: 700,
                    color: 'hsl(42, 96%, 72%)',
                    fontSize: 12,
                  }}
                >
                  <FlaskConical size={14} /> 极速自定义测试：
                </span>
                <span>连续召唤</span>
                <input
                  type="number"
                  className="input mono"
                  min={1}
                  max={999}
                  value={quickChainText}
                  aria-label="连续召唤只数"
                  style={{ width: 58, height: 27, padding: '0 6px', textAlign: 'center' }}
                  onChange={(e) => setQuickChainText(e.target.value)}
                  onBlur={() => {
                    const n = Number.parseInt(quickChainText, 10);
                    setQuickChainText(String(clampNum(Number.isFinite(n) ? n : 5, 1, 999)));
                  }}
                />
                <span>只后，直接</span>
                <input
                  type="number"
                  className="input mono"
                  min={0.01}
                  max={100}
                  step={1}
                  value={quickPctText}
                  aria-label="直接出闪百分比"
                  style={{ width: 64, height: 27, padding: '0 6px', textAlign: 'center' }}
                  onChange={(e) => setQuickPctText(e.target.value)}
                  onBlur={() => {
                    const n = Number.parseFloat(quickPctText);
                    const clamped = clampNum(Number.isFinite(n) ? n : 100, 0.01, 100);
                    setQuickPctText(formatDirectPctValue(Math.round(clamped * 100)));
                  }}
                />
                <span>% 必出闪光</span>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    marginLeft: 4,
                    padding: '3px 8px',
                    borderRadius: 999,
                    background: 'hsla(168, 16%, 9%, 0.65)',
                    border: '1px solid var(--border-default)',
                    fontSize: 11.5,
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    userSelect: 'none',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={quickGuaranteeCall}
                    onChange={(e) => setQuickGuaranteeCall(e.target.checked)}
                    style={{ accentColor: 'var(--accent-jade-bright)', margin: 0 }}
                  />
                  <span>使用胆怯果后 100% 每回合呼唤</span>
                </label>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-amber"
                onClick={handleApplyQuickTest}
                style={{ flexShrink: 0 }}
              >
                ✨ 套用快速测试
              </button>
            </div>
          </div>

          {/* ==================== 3. STICKY SUB-TABS ==================== */}
          <div className="sos-ws-tabs-sticky" role="tablist" aria-label="工坊分区">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'params'}
              className={`sos-ws-tab-btn ${activeTab === 'params' ? 'active' : ''}`}
              onClick={() => setActiveTab('params')}
            >
              <SlidersHorizontal size={13} />
              <span>参数与概率</span>
              <span className="badge" style={{ fontSize: 10 }}>
                5 档
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'simulator'}
              className={`sos-ws-tab-btn ${activeTab === 'simulator' ? 'active' : ''}`}
              onClick={() => setActiveTab('simulator')}
            >
              <BarChart3 size={13} />
              <span>实时模拟曲线</span>
              <span
                className="badge"
                style={{
                  fontSize: 10,
                  color: peakShinyProb >= 1 ? 'var(--accent-amber)' : 'var(--accent-jade-bright)',
                }}
              >
                {peakShinyProb >= 1 ? '★ 100%' : `最高 ${formatPct(peakShinyProb)}`}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'source'}
              className={`sos-ws-tab-btn ${activeTab === 'source' ? 'active' : ''}`}
              onClick={() => setActiveTab('source')}
            >
              <Code2 size={13} />
              <span>C 源码预览</span>
              <span className="badge" style={{ fontSize: 10 }}>
                .h
              </span>
            </button>
          </div>

          {/* ==================== TAB A: PARAMS & 5 TIERS ==================== */}
          {activeTab === 'params' && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 11,
                opacity: draft.enabled ? 1 : 0.8,
                transition: 'opacity 0.16s ease',
              }}
            >
              <div className="sos-ws-rules-grid">
                {/* A1: Call Conditions & Adrenaline Orb Rules */}
                <div className="sos-ws-glass-card">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      paddingBottom: 6,
                      borderBottom: '1px solid var(--border-subtle)',
                    }}
                  >
                    <span style={{ fontSize: 13, fontWeight: 700 }}>
                      🎯 A1. 呼唤条件与胆怯果规则
                    </span>
                    <span className="badge">回合末判定</span>
                  </div>

                  <SosToggleRow
                    label="必须先使用「胆怯果」才呼唤同伴"
                    desc="开启后未用胆怯果不会呼唤，避免普通练级/跑图被无限叫人打扰"
                    badge={draft.requireAdrenalineOrb ? '防打扰' : '自然呼唤'}
                    checked={draft.requireAdrenalineOrb}
                    onChange={(v) => updateField('requireAdrenalineOrb', v)}
                  />

                  <SosToggleRow
                    label="必须打残至血量阈值以下才可呼唤"
                    desc="配合「点到为止」控血最稳；关闭后满血即可按基础率呼唤"
                    checked={draft.requireHpBelowThreshold}
                    onChange={(v) => updateField('requireHpBelowThreshold', v)}
                  />

                  <SosSliderField
                    label="打残血量阈值"
                    value={draft.hpThresholdPct}
                    min={1}
                    max={100}
                    defaultVal={DEFAULT_SOS_CONFIG.hpThresholdPct}
                    accent="amber"
                    onChange={(v) => updateField('hpThresholdPct', v)}
                  />

                  <SosSliderField
                    label="使用胆怯果后基础呼唤率"
                    value={draft.baseCallPctWithOrb}
                    min={0}
                    max={100}
                    defaultVal={DEFAULT_SOS_CONFIG.baseCallPctWithOrb}
                    accent="jade"
                    onChange={(v) => updateField('baseCallPctWithOrb', v)}
                  />

                  <SosSliderField
                    label="未用胆怯果自然呼唤率"
                    value={draft.baseCallPctNoOrb}
                    min={0}
                    max={100}
                    defaultVal={DEFAULT_SOS_CONFIG.baseCallPctNoOrb}
                    accent="sky"
                    dimmed={draft.requireAdrenalineOrb}
                    dimNote="仅关闭「必须先用胆怯果」时生效"
                    onChange={(v) => updateField('baseCallPctNoOrb', v)}
                  />

                  <SosSliderField
                    label="打残血量额外加成"
                    value={draft.lowHpBonusPct}
                    min={0}
                    max={100}
                    defaultVal={DEFAULT_SOS_CONFIG.lowHpBonusPct}
                    accent="jade"
                    onChange={(v) => updateField('lowHpBonusPct', v)}
                  />

                  <div className="field-grid-2 sos-ws-crit-grid">
                    <SosSliderField
                      label="红血阈值"
                      value={draft.criticalHpThresholdPct}
                      min={1}
                      max={100}
                      defaultVal={DEFAULT_SOS_CONFIG.criticalHpThresholdPct}
                      accent="amber"
                      hint={
                        draft.criticalHpThresholdPct > draft.hpThresholdPct
                          ? '高于打残阈值，建议 ≤ 打残阈值'
                          : undefined
                      }
                      onChange={(v) => updateField('criticalHpThresholdPct', v)}
                    />
                    <SosSliderField
                      label="红血额外加成"
                      value={draft.criticalHpBonusPct}
                      min={0}
                      max={100}
                      defaultVal={DEFAULT_SOS_CONFIG.criticalHpBonusPct}
                      accent="amber"
                      onChange={(v) => updateField('criticalHpBonusPct', v)}
                    />
                  </div>

                  <SosSliderField
                    label="威吓 / 压迫感 / 紧张感特性加成"
                    value={draft.intimidateBoostPct}
                    min={0}
                    max={100}
                    defaultVal={DEFAULT_SOS_CONFIG.intimidateBoostPct}
                    accent="sky"
                    onChange={(v) => updateField('intimidateBoostPct', v)}
                  />

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      flexWrap: 'wrap',
                      padding: '6px 9px',
                      borderRadius: 'var(--radius-xs)',
                      background: 'hsla(156, 52%, 22%, 0.22)',
                      border: '1px solid hsla(156, 68%, 48%, 0.28)',
                      fontSize: 11.5,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <span>
                      速算（胆怯果 + 红血 ≤{Math.min(draft.hpThresholdPct, draft.criticalHpThresholdPct)}%）：
                      <strong className="mono" style={{ color: 'var(--accent-jade-bright)' }}>
                        {draft.enabled ? `${sampleLowHpCall.pct}%` : '已关'}
                      </strong>
                      {draft.enabled && (
                        <span>
                          {' '}
                          · 带威吓{' '}
                          <strong className="mono" style={{ color: 'var(--accent-sky)' }}>
                            {sampleIntimidateCall.pct}%
                          </strong>
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ height: 23, fontSize: 11, padding: '0 7px' }}
                      onClick={() => setActiveTab('simulator')}
                    >
                      去模拟器试算 →
                    </button>
                  </div>
                </div>

                {/* A2: Evolution Line & QoL Switches */}
                <div className="sos-ws-glass-card">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                      paddingBottom: 6,
                      borderBottom: '1px solid var(--border-subtle)',
                    }}
                  >
                    <span style={{ fontSize: 13, fontWeight: 700 }}>
                      🧬 A2. 物种进化链 & 便利性开关
                    </span>
                    <span className="badge">物种与体验</span>
                  </div>

                  <SosToggleRow
                    label="允许召唤同一进化链精灵"
                    desc="例如皮卡丘可叫出皮丘或雷丘、宝贝龙可叫出暴飞龙！"
                    badge={draft.allowEvoLine ? '已开启' : '仅同种'}
                    checked={draft.allowEvoLine}
                    onChange={(v) => updateField('allowEvoLine', v)}
                  />

                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 7,
                      padding: 8,
                      borderRadius: 'var(--radius-xs)',
                      background: 'hsla(168, 14%, 8.5%, 0.48)',
                      border: '1px solid var(--border-subtle)',
                      opacity: draft.allowEvoLine ? 1 : 0.55,
                    }}
                  >
                    <SosSliderField
                      label="召唤同进化链其他形态概率"
                      value={draft.evoLineChancePct}
                      min={0}
                      max={100}
                      defaultVal={DEFAULT_SOS_CONFIG.evoLineChancePct}
                      accent="sky"
                      dimmed={!draft.allowEvoLine}
                      dimNote="已关闭进化链"
                      onChange={(v) => updateField('evoLineChancePct', v)}
                    />

                    {/* Dual-color ratio bar */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '0 2px' }}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          fontSize: 11,
                          gap: 6,
                        }}
                      >
                        <span style={{ color: 'var(--accent-jade-bright)', fontWeight: 600 }}>
                          ● 同种 {sameSpeciesPct}%
                        </span>
                        <span style={{ color: 'var(--accent-sky)', fontWeight: 600 }}>
                          同进化链 {draft.allowEvoLine ? `${evoOtherPct}%` : '已关闭'} ●
                        </span>
                      </div>
                      <div
                        style={{
                          width: '100%',
                          height: 10,
                          borderRadius: 999,
                          overflow: 'hidden',
                          display: 'flex',
                          background: 'var(--bg-app)',
                          border: '1px solid var(--border-default)',
                        }}
                        aria-label={`同种 ${sameSpeciesPct}% / 同进化链 ${evoOtherPct}%`}
                      >
                        <div
                          style={{
                            width: `${sameSpeciesPct}%`,
                            height: '100%',
                            background: 'linear-gradient(90deg, hsl(156, 68%, 36%), hsl(156, 76%, 50%))',
                            transition: 'width 0.16s ease',
                          }}
                        />
                        <div
                          style={{
                            width: `${evoOtherPct}%`,
                            height: '100%',
                            background: 'linear-gradient(90deg, hsl(199, 86%, 52%), hsl(212, 92%, 64%))',
                            transition: 'width 0.16s ease',
                          }}
                        />
                      </div>
                    </div>

                    {/* Evolution Line Anchor Mode */}
                    <div style={{ marginTop: 2 }}>
                      <div
                        style={{
                          fontSize: 11,
                          color: 'var(--text-secondary)',
                          marginBottom: 4,
                          fontWeight: 500,
                        }}
                      >
                        进化链锚定方式
                      </div>
                      <div className="sos-ws-anchor-grid">
                        <button
                          type="button"
                          className={`btn btn-sm ${!draft.callerOnlySameSpecies ? 'active' : ''}`}
                          style={{
                            height: 'auto',
                            minHeight: 34,
                            padding: '5px 8px',
                            whiteSpace: 'normal',
                            flexDirection: 'column',
                            gap: 1,
                            alignItems: 'flex-start',
                            textAlign: 'left',
                          }}
                          onClick={() => updateField('callerOnlySameSpecies', false)}
                        >
                          <span style={{ fontSize: 11.5, fontWeight: 600 }}>
                            以最初遇到的野生精灵为准
                          </span>
                          <span style={{ fontSize: 10, opacity: 0.78 }}>
                            推荐 · 连锁中途换人也不跑偏
                          </span>
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${draft.callerOnlySameSpecies ? 'active' : ''}`}
                          style={{
                            height: 'auto',
                            minHeight: 34,
                            padding: '5px 8px',
                            whiteSpace: 'normal',
                            flexDirection: 'column',
                            gap: 1,
                            alignItems: 'flex-start',
                            textAlign: 'left',
                          }}
                          onClick={() => updateField('callerOnlySameSpecies', true)}
                        >
                          <span style={{ fontSize: 11.5, fontWeight: 600 }}>
                            以当前呼唤者为准
                          </span>
                          <span style={{ fontSize: 10, opacity: 0.78 }}>
                            按场上正在求援的形态计算
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>

                  <SosToggleRow
                    label="异常状态（睡/麻/冰/烧/毒）阻止呼唤"
                    desc="日月原版规则：出闪后直接催眠/电磁波封住呼唤，安心丢球抓闪！"
                    badge="方便抓闪"
                    checked={draft.statusBlocksCall}
                    onChange={(v) => updateField('statusBlocksCall', v)}
                  />

                  <SosToggleRow
                    label="友好商店自动上架「胆怯果」(300₽)"
                    desc="开启后在普通友好商店即可直接买到胆怯果"
                    badge="300₽"
                    checked={draft.sellOrbInMarts}
                    onChange={(v) => updateField('sellOrbInMarts', v)}
                  />

                  <SosToggleRow
                    label="呼唤失败时显示提示文字"
                    desc="回合末呼唤未成功时显示「但是没有同伴赶来！」"
                    checked={draft.showFailedCallMsg}
                    onChange={(v) => updateField('showFailedCallMsg', v)}
                  />

                  <SosToggleRow
                    label="允许传说/定点神兽战触发 SOS"
                    desc="默认关闭；开启后定点遭遇/传说宝可梦也能呼唤同伴"
                    checked={draft.allowLegendary}
                    onChange={(v) => updateField('allowLegendary', v)}
                  />

                  <SosToggleRow
                    label="连锁 255 归零（原版日月）"
                    desc="关闭 = 究极日月 (USUM) 无限连锁不归零；开启 = 满 255 回绕为 0"
                    badge={draft.chainWrapAt255 ? 'SM 255归零' : 'USUM 无限'}
                    checked={draft.chainWrapAt255}
                    onChange={(v) => updateField('chainWrapAt255', v)}
                  />
                </div>
              </div>

              {/* A3: 5-Tier Shiny / IV / HA Probability Table */}
              <div
                className="sos-ws-glass-card"
                style={{
                  borderColor: 'hsla(44, 72%, 58%, 0.28)',
                  background:
                    'linear-gradient(180deg, hsla(168, 12%, 15.5%, 0.94), hsla(168, 14%, 11.5%, 0.96))',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                    paddingBottom: 6,
                    borderBottom: '1px solid var(--border-subtle)',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        flexWrap: 'wrap',
                        fontSize: 13.5,
                        fontWeight: 700,
                      }}
                    >
                      <span>✨ A3. 5 档连锁出闪 / 保底 V / 梦特概率表</span>
                      <span
                        className="badge"
                        style={{
                          color: 'hsl(44, 94%, 72%)',
                          borderColor: 'hsla(44, 92%, 56%, 0.35)',
                        }}
                      >
                        闪耀护符 +{safeCharmRolls} 重投
                      </span>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                      每档可独立选择「原版 PID 重投」或「直接百分比（0.01% ~ 100%）」，战斗中自动命中最高满足的起始连锁档位。
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${tiersUnsorted ? 'btn-amber' : ''}`}
                      onClick={handleSortTiers}
                    >
                      ↕ 按连锁数排序
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={handleRestoreDefaultTiers}
                    >
                      ↺ 恢复 USUM 原版 5 档
                    </button>
                  </div>
                </div>

                {tiersUnsorted && (
                  <div
                    style={{
                      fontSize: 11.5,
                      color: 'var(--accent-amber)',
                      background: 'var(--accent-amber-soft)',
                      border: '1px solid hsla(38, 92%, 56%, 0.35)',
                      borderRadius: 'var(--radius-xs)',
                      padding: '5px 9px',
                    }}
                  >
                    ⚠️ 提示：当前 5 档起始连锁数未按升序排列（引擎仍会自动取满足条件的最高档位）。建议点右上角「按连锁数排序」更直观。
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  {/* Desktop Column Header */}
                  <div className="sos-ws-tier-head">
                    <span>起始连锁数</span>
                    <span>出闪计算模式</span>
                    <span>出闪参数设置</span>
                    <span>保底 31 个体</span>
                    <span>隐藏特性 %</span>
                    <span style={{ textAlign: 'right' }}>最终出闪率 & 护符</span>
                  </div>

                  {draft.tiers.map((tier, idx) => {
                    const isDirect = tier.shinyDirectPctX100 > 0;
                    const isGuaranteed = tier.shinyDirectPctX100 === 10000;
                    const pBase = calcTierShinyProb(tier, 0);
                    const pCharm = calcTierShinyProb(tier, safeCharmRolls);
                    const totalRolls = 1 + tier.shinyExtraRolls;
                    const rangeLabel = tierRangeLabels[idx];

                    const resultBadgeNode = (
                      <>
                        {isGuaranteed ? (
                          <span className="sos-ws-shiny-pill-gold">★ 必闪！100%</span>
                        ) : (
                          <span
                            className="badge"
                            style={{
                              fontSize: 11.5,
                              fontWeight: 700,
                              padding: '2px 7px',
                              color: isDirect
                                ? 'hsl(42, 96%, 72%)'
                                : tier.shinyExtraRolls > 0
                                  ? 'var(--accent-jade-bright)'
                                  : 'var(--text-primary)',
                              borderColor: isDirect
                                ? 'hsla(42, 92%, 56%, 0.45)'
                                : tier.shinyExtraRolls > 0
                                  ? 'hsla(156, 74%, 52%, 0.4)'
                                  : undefined,
                            }}
                          >
                            {formatPct(pBase)} · {formatOdds(pBase)}
                          </span>
                        )}
                        <span
                          className="mono"
                          style={{
                            fontSize: 10,
                            color: isDirect
                              ? 'var(--text-muted)'
                              : safeCharmRolls > 0
                                ? 'var(--accent-sky)'
                                : 'var(--text-muted)',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {isDirect
                            ? '护符：直出模式固定'
                            : safeCharmRolls > 0
                              ? `护符(+${safeCharmRolls})：${formatPct(pCharm)} (${formatOdds(pCharm)})`
                              : '护符(+0)：未加成'}
                        </span>
                      </>
                    );

                    return (
                      <div
                        key={idx}
                        className={`sos-ws-tier-row ${isGuaranteed ? 'guaranteed' : ''}`}
                      >
                        {/* Mobile Card Header */}
                        <div className="sos-ws-tier-mobile-head">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span
                              className="badge"
                              style={{
                                fontWeight: 700,
                                color: isGuaranteed
                                  ? 'hsl(44, 96%, 72%)'
                                  : 'var(--accent-jade-bright)',
                              }}
                            >
                              第 {idx + 1} 档
                            </span>
                            <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                              {rangeLabel}
                            </span>
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'flex-end',
                              gap: 2,
                            }}
                          >
                            {resultBadgeNode}
                          </div>
                        </div>

                        {/* Col 1: Min Chain */}
                        <div style={{ minWidth: 0 }}>
                          <span className="sos-ws-tier-mobile-lbl">起始连锁数 (≥)</span>
                          <div
                            className="sos-ws-tier-slot-label-desktop"
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              marginBottom: 3,
                              fontSize: 10,
                            }}
                          >
                            <span style={{ color: 'var(--accent-jade-bright)', fontWeight: 700 }}>
                              第 {idx + 1} 档
                            </span>
                            <span className="mono" style={{ color: 'var(--text-muted)' }}>
                              {rangeLabel}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                              ≥
                            </span>
                            <input
                              type="number"
                              className="input mono"
                              min={0}
                              max={65535}
                              value={tier.minChain}
                              aria-label={`第 ${idx + 1} 档起始连锁数`}
                              style={{ height: 28, padding: '0 6px', fontSize: 12 }}
                              onChange={(e) => {
                                const n = parseInt(e.target.value, 10);
                                if (Number.isFinite(n)) {
                                  updateTier(idx, { minChain: clampNum(n, 0, 65535) });
                                }
                              }}
                            />
                          </div>
                        </div>

                        {/* Col 2: Mode Switch */}
                        <div style={{ minWidth: 0 }}>
                          <span className="sos-ws-tier-mobile-lbl">出闪计算模式</span>
                          <div className="sos-ws-mode-seg" role="group" aria-label={`第 ${idx + 1} 档出闪模式`}>
                            <button
                              type="button"
                              className={`sos-ws-mode-btn ${!isDirect ? 'active-roll' : ''}`}
                              onClick={() => handleToggleTierMode(idx, 'roll')}
                              title="原版 PID 额外重投次数 (+N次)"
                            >
                              🎲 重投
                            </button>
                            <button
                              type="button"
                              className={`sos-ws-mode-btn ${isDirect ? 'active-direct' : ''}`}
                              onClick={() => handleToggleTierMode(idx, 'direct')}
                              title="直接指定出闪百分比 (0.01% ~ 100%)"
                            >
                              🎯 直出%
                            </button>
                          </div>
                        </div>

                        {/* Col 3: Shiny Parameter */}
                        <div className="sos-ws-tier-span-2" style={{ minWidth: 0 }}>
                          <span className="sos-ws-tier-mobile-lbl">
                            {isDirect ? '直接出闪百分比 (0.01% ~ 100%)' : '额外重投次数 (+0 ~ +64)'}
                          </span>
                          {!isDirect ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                <span className="mono" style={{ fontSize: 11.5, color: 'var(--accent-jade-bright)' }}>
                                  +
                                </span>
                                <input
                                  type="number"
                                  className="input mono"
                                  min={0}
                                  max={64}
                                  value={tier.shinyExtraRolls}
                                  aria-label={`第 ${idx + 1} 档额外重投次数`}
                                  style={{
                                    height: 28,
                                    padding: '0 6px',
                                    fontSize: 12,
                                    width: 68,
                                    textAlign: 'center',
                                  }}
                                  onChange={(e) => {
                                    const n = parseInt(e.target.value, 10);
                                    if (Number.isFinite(n)) {
                                      updateTier(idx, { shinyExtraRolls: clampNum(n, 0, 64) });
                                    }
                                  }}
                                />
                                <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                                  次重投
                                </span>
                              </div>
                              <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                                {totalRolls}/{BASE_SHINY_DENOMINATOR} ({formatOdds(pBase)} ·{' '}
                                {formatPct(pBase)})
                              </div>
                            </div>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              <DirectPctInput
                                valueX100={tier.shinyDirectPctX100}
                                onCommit={(nextX100) =>
                                  updateTier(idx, { shinyDirectPctX100: nextX100 })
                                }
                              />
                              <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                                {QUICK_DIRECT_PCTS.map((pct) => {
                                  const x100 = pct * 100;
                                  const selected = tier.shinyDirectPctX100 === x100;
                                  return (
                                    <button
                                      key={pct}
                                      type="button"
                                      onClick={() =>
                                        updateTier(idx, { shinyDirectPctX100: x100 })
                                      }
                                      style={{
                                        border: `1px solid ${
                                          selected
                                            ? 'hsl(44, 96%, 58%)'
                                            : 'var(--border-default)'
                                        }`,
                                        background: selected
                                          ? 'hsla(44, 92%, 52%, 0.24)'
                                          : 'var(--bg-app)',
                                        color: selected
                                          ? 'hsl(44, 98%, 74%)'
                                          : 'var(--text-secondary)',
                                        borderRadius: 4,
                                        padding: '1px 6px',
                                        fontSize: 10,
                                        fontFamily: 'var(--font-mono)',
                                        fontWeight: selected ? 700 : 500,
                                        cursor: 'pointer',
                                      }}
                                    >
                                      {pct}%
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Col 4: Guaranteed 31 IVs */}
                        <div style={{ minWidth: 0 }}>
                          <span className="sos-ws-tier-mobile-lbl">保底 31 个体</span>
                          <select
                            className="select mono"
                            value={tier.guaranteed31Ivs}
                            aria-label={`第 ${idx + 1} 档保底 31 个体`}
                            style={{
                              height: 28,
                              padding: '0 6px',
                              fontSize: 12,
                              color:
                                tier.guaranteed31Ivs >= 6
                                  ? 'hsl(44, 96%, 70%)'
                                  : tier.guaranteed31Ivs >= 4
                                    ? 'var(--accent-jade-bright)'
                                    : 'var(--text-primary)',
                            }}
                            onChange={(e) =>
                              updateTier(idx, {
                                guaranteed31Ivs: clampNum(parseInt(e.target.value, 10), 0, 6),
                              })
                            }
                          >
                            {[0, 1, 2, 3, 4, 5, 6].map((v) => (
                              <option key={v} value={v}>
                                {v}V{v === 6 ? ' ★' : ''}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Col 5: Hidden Ability % */}
                        <div style={{ minWidth: 0 }}>
                          <span className="sos-ws-tier-mobile-lbl">隐藏特性（梦特）%</span>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                              <input
                                type="number"
                                className="input mono"
                                min={0}
                                max={100}
                                value={tier.hiddenAbilityPct}
                                aria-label={`第 ${idx + 1} 档隐藏特性概率`}
                                style={{
                                  height: 28,
                                  padding: '0 6px',
                                  fontSize: 12,
                                  textAlign: 'right',
                                }}
                                onChange={(e) => {
                                  const n = parseInt(e.target.value, 10);
                                  if (Number.isFinite(n)) {
                                    updateTier(idx, {
                                      hiddenAbilityPct: clampNum(n, 0, 100),
                                    });
                                  }
                                }}
                              />
                              <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                %
                              </span>
                            </div>
                            <div
                              style={{
                                height: 3,
                                borderRadius: 99,
                                background: 'var(--bg-app)',
                                overflow: 'hidden',
                              }}
                            >
                              <div
                                style={{
                                  width: `${tier.hiddenAbilityPct}%`,
                                  height: '100%',
                                  background: 'hsl(274, 82%, 68%)',
                                  transition: 'width 0.14s ease',
                                }}
                              />
                            </div>
                          </div>
                        </div>

                        {/* Col 6: Desktop Live Badge */}
                        <div className="sos-ws-tier-desktop-badge">{resultBadgeNode}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ==================== TAB B: LIVE SIMULATOR & CURVE ==================== */}
          {activeTab === 'simulator' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              {/* B1: Interactive Battle Turn Call Simulator */}
              <div className="sos-ws-glass-card">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    flexWrap: 'wrap',
                    paddingBottom: 6,
                    borderBottom: '1px solid var(--border-subtle)',
                  }}
                >
                  <span style={{ fontSize: 13.5, fontWeight: 700 }}>
                    ⚔️ 交互式战斗呼唤模拟器
                  </span>
                  <span className="badge">与 C 引擎逻辑 1:1 一致</span>
                </div>

                <div className="sos-ws-sim-grid">
                  {/* Left: GBA HP bar + status toggles */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
                    <div
                      style={{
                        padding: 11,
                        borderRadius: 'var(--radius-sm)',
                        background:
                          'linear-gradient(155deg, hsl(168, 20%, 10%), hsl(168, 22%, 7%))',
                        border: '1px solid var(--border-strong)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontWeight: 700, fontSize: 12.5 }}>
                            野生目标宝可梦
                          </span>
                          {simMajorStatus && (
                            <span
                              className="mono"
                              style={{
                                fontSize: 10,
                                fontWeight: 700,
                                padding: '1px 5px',
                                borderRadius: 3,
                                background: 'hsl(268, 60%, 42%)',
                                color: '#fff',
                              }}
                            >
                              SLP/PAR
                            </span>
                          )}
                          {simOrbUsed && (
                            <span
                              style={{
                                fontSize: 10,
                                fontWeight: 700,
                                padding: '1px 5px',
                                borderRadius: 3,
                                background: 'hsla(156, 70%, 42%, 0.25)',
                                border: '1px solid hsla(156, 74%, 52%, 0.45)',
                                color: 'var(--accent-jade-bright)',
                              }}
                            >
                              胆怯果生效中
                            </span>
                          )}
                        </div>
                        <span
                          className="mono"
                          style={{
                            fontSize: 13,
                            fontWeight: 700,
                            color:
                              simHpPct <= draft.criticalHpThresholdPct
                                ? 'hsl(6, 92%, 68%)'
                                : simHpPct <= draft.hpThresholdPct
                                  ? 'hsl(42, 96%, 64%)'
                                  : 'var(--accent-jade-bright)',
                          }}
                        >
                          HP {simHpPct}%
                        </span>
                      </div>

                      {/* GBA-style HP Bar with threshold markers */}
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          background: 'hsl(168, 18%, 16%)',
                          padding: '5px 8px',
                          borderRadius: 999,
                          border: '2px solid hsla(165, 22%, 62%, 0.28)',
                        }}
                      >
                        <span
                          className="mono"
                          style={{
                            fontSize: 10.5,
                            fontWeight: 900,
                            color: 'hsl(42, 98%, 62%)',
                            letterSpacing: '0.04em',
                            flexShrink: 0,
                          }}
                        >
                          HP
                        </span>
                        <div
                          style={{
                            position: 'relative',
                            flex: 1,
                            height: 12,
                            borderRadius: 999,
                            background: 'hsl(168, 22%, 6%)',
                            overflow: 'hidden',
                            boxShadow: 'inset 0 2px 3px rgba(0,0,0,0.7)',
                          }}
                        >
                          <div
                            style={{
                              width: `${simHpPct}%`,
                              height: '100%',
                              background: hpBarColor,
                              transition: 'width 0.08s ease, background 0.15s ease',
                              boxShadow: 'inset 0 2px 0 hsla(0,0%,100%,0.28)',
                            }}
                          />
                          {/* hpThresholdPct marker */}
                          <div
                            style={{
                              position: 'absolute',
                              top: 0,
                              bottom: 0,
                              left: `${draft.hpThresholdPct}%`,
                              width: 2,
                              background: 'hsla(42, 96%, 72%, 0.9)',
                              pointerEvents: 'none',
                            }}
                            title={`打残阈值 ${draft.hpThresholdPct}%`}
                          />
                          {/* criticalHpThresholdPct marker */}
                          <div
                            style={{
                              position: 'absolute',
                              top: 0,
                              bottom: 0,
                              left: `${draft.criticalHpThresholdPct}%`,
                              width: 2,
                              background: 'hsla(4, 92%, 68%, 0.95)',
                              pointerEvents: 'none',
                            }}
                            title={`红血阈值 ${draft.criticalHpThresholdPct}%`}
                          />
                        </div>
                      </div>

                      <input
                        type="range"
                        className="sos-ws-range"
                        min={1}
                        max={100}
                        value={simHpPct}
                        aria-label="模拟当前血量百分比"
                        style={{
                          background: `linear-gradient(90deg, var(--accent-jade-bright) ${simHpPct}%, hsla(165, 14%, 34%, 0.45) ${simHpPct}%)`,
                        }}
                        onChange={(e) => setSimHpPct(clampNum(parseInt(e.target.value, 10), 1, 100))}
                      />

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {[
                            { label: '满血 100%', val: 100 },
                            { label: `打残 ${draft.hpThresholdPct}%`, val: draft.hpThresholdPct },
                            {
                              label: `红血 ${draft.criticalHpThresholdPct}%`,
                              val: draft.criticalHpThresholdPct,
                            },
                            { label: '点到为止 1%', val: 1 },
                          ].map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              className={`btn btn-sm ${simHpPct === preset.val ? 'active' : ''}`}
                              style={{ height: 24, fontSize: 10.5, padding: '0 7px' }}
                              onClick={() => setSimHpPct(preset.val)}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                          黄线=打残({draft.hpThresholdPct}%) · 红线=红血({draft.criticalHpThresholdPct}%)
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <SosToggleRow
                        label="🌿 已使用「胆怯果」"
                        desc={`基础呼唤率：${simOrbUsed ? draft.baseCallPctWithOrb : draft.baseCallPctNoOrb}%`}
                        checked={simOrbUsed}
                        onChange={setSimOrbUsed}
                      />
                      <SosToggleRow
                        label="🦁 我方威吓 / 压迫感 / 紧张感"
                        desc={`呼唤率额外 +${draft.intimidateBoostPct}%`}
                        checked={simIntimidate}
                        onChange={setSimIntimidate}
                      />
                      <SosToggleRow
                        label="💤 对手异常状态（睡/麻/冰/烧/毒）"
                        desc={
                          draft.statusBlocksCall
                            ? '当前规则下会阻止呼唤，方便安心捕获'
                            : '当前已关闭异常状态阻止，仍可呼唤'
                        }
                        checked={simMajorStatus}
                        onChange={setSimMajorStatus}
                      />
                    </div>
                  </div>

                  {/* Right: Circular Probability Gauge + Breakdown */}
                  <div
                    style={{
                      padding: 14,
                      borderRadius: 'var(--radius-sm)',
                      background:
                        'radial-gradient(circle at 50% 28%, hsla(156, 62%, 32%, 0.16), hsla(168, 16%, 8.5%, 0.92))',
                      border: `1px solid ${
                        simCallResult.blockedReason
                          ? 'hsla(4, 78%, 58%, 0.42)'
                          : 'var(--border-default)'
                      }`,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 10,
                      textAlign: 'center',
                    }}
                  >
                    <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                      本回合末呼唤同伴成功率
                    </div>

                    <svg width="118" height="118" viewBox="0 0 110 110" aria-label={`呼唤成功率 ${simCallResult.pct}%`}>
                      <circle
                        cx="55"
                        cy="55"
                        r={gaugeRadius}
                        fill="none"
                        stroke="hsla(165, 18%, 35%, 0.28)"
                        strokeWidth="10"
                      />
                      <circle
                        cx="55"
                        cy="55"
                        r={gaugeRadius}
                        fill="none"
                        stroke={gaugeColor}
                        strokeWidth="10"
                        strokeLinecap="round"
                        strokeDasharray={gaugeCirc}
                        strokeDashoffset={gaugeDash}
                        transform="rotate(-90 55 55)"
                        style={{ transition: 'stroke-dashoffset 0.22s ease, stroke 0.2s ease' }}
                      />
                      <text
                        x="55"
                        y="53"
                        textAnchor="middle"
                        fill="#fff"
                        fontSize="22"
                        fontWeight="800"
                        fontFamily="var(--font-mono)"
                      >
                        {simCallResult.pct}%
                      </text>
                      <text
                        x="55"
                        y="70"
                        textAnchor="middle"
                        fill="hsl(164, 12%, 68%)"
                        fontSize="9.5"
                      >
                        {simCallResult.blockedReason
                          ? '已阻断'
                          : simCallResult.pct === 100
                            ? '每回合必呼唤'
                            : '每回合判定'}
                      </text>
                    </svg>

                    {simCallResult.blockedReason ? (
                      <div
                        style={{
                          width: '100%',
                          padding: '7px 10px',
                          borderRadius: 'var(--radius-xs)',
                          background: 'var(--accent-danger-soft)',
                          border: '1px solid hsla(4, 78%, 58%, 0.4)',
                          color: 'hsl(6, 90%, 82%)',
                          fontSize: 12,
                          fontWeight: 600,
                        }}
                      >
                        🚫 {simCallResult.blockedReason}
                      </div>
                    ) : simCallResult.pct > 0 ? (
                      <>
                        <div style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>
                          预计平均{' '}
                          <strong className="mono" style={{ color: 'var(--accent-jade-bright)', fontSize: 15 }}>
                            {simCallResult.pct === 100
                              ? '1'
                              : (100 / simCallResult.pct).toFixed(1)}
                          </strong>{' '}
                          回合呼唤 1 次
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          连续 3 回合内至少呼唤 1 次概率：
                          <span className="mono" style={{ color: 'var(--text-secondary)' }}>
                            {formatPct(1 - Math.pow(1 - simCallResult.pct / 100, 3))}
                          </span>
                        </div>
                        <div
                          style={{
                            display: 'flex',
                            gap: 4,
                            flexWrap: 'wrap',
                            justifyContent: 'center',
                            width: '100%',
                            paddingTop: 6,
                            borderTop: '1px solid var(--border-subtle)',
                          }}
                        >
                          <span className="badge">
                            {simOrbUsed ? '胆怯果基础' : '自然基础'} +{simCallBreakdown.base}%
                          </span>
                          {simCallBreakdown.lowHp > 0 && (
                            <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                              打残 +{simCallBreakdown.lowHp}%
                            </span>
                          )}
                          {simCallBreakdown.critHp > 0 && (
                            <span className="badge" style={{ color: 'var(--accent-amber)' }}>
                              红血 +{simCallBreakdown.critHp}%
                            </span>
                          )}
                          {simCallBreakdown.intim > 0 && (
                            <span className="badge" style={{ color: 'var(--accent-sky)' }}>
                              特性 +{simCallBreakdown.intim}%
                            </span>
                          )}
                          {simCallBreakdown.rawTotal > 100 && (
                            <span className="badge" style={{ color: 'hsl(44, 96%, 70%)' }}>
                              合计 {simCallBreakdown.rawTotal}% → 封顶 100%
                            </span>
                          )}
                        </div>
                      </>
                    ) : (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        当前参数组合呼唤率为 0%，请调高基础呼唤率或加成。
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* B2: Step Bar Chart for Shiny Probability */}
              <div className="sos-ws-glass-card">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                    paddingBottom: 6,
                    borderBottom: '1px solid var(--border-subtle)',
                  }}
                >
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        flexWrap: 'wrap',
                        fontSize: 13.5,
                        fontWeight: 700,
                      }}
                    >
                      <span>📈 出闪概率阶梯柱状图</span>
                      {draft.chainWrapAt255 && (
                        <span className="badge" style={{ color: 'var(--accent-amber)' }}>
                          SM 模式：255 连归零
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      已自动合并你的 5 个自定义起始连锁节点（金色/高亮标记），点击或悬停任意柱子查看详情
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                    {safeCharmRolls > 0 && (
                      <button
                        type="button"
                        className={`btn btn-sm ${chartShowCharm ? 'active' : ''}`}
                        onClick={() => setChartShowCharm((v) => !v)}
                      >
                        ✨ 护符 (+{safeCharmRolls})
                      </button>
                    )}
                    <button
                      type="button"
                      className={`btn btn-sm ${chartScaleMode === 'auto' ? 'active' : ''}`}
                      onClick={() => setChartScaleMode('auto')}
                    >
                      自适应上限
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${chartScaleMode === 'full' ? 'active' : ''}`}
                      onClick={() => setChartScaleMode('full')}
                    >
                      0~100%
                    </button>
                  </div>
                </div>

                {/* Selected Node Readout Bar */}
                {activeChartPoint && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      flexWrap: 'wrap',
                      padding: '6px 10px',
                      borderRadius: 'var(--radius-xs)',
                      background: 'hsla(168, 16%, 8.5%, 0.8)',
                      border: '1px solid var(--border-default)',
                      fontSize: 11.5,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong className="mono" style={{ color: '#fff' }}>
                        第 {activeChartPoint.chain} 连
                      </strong>
                      <span className="badge" style={{ color: 'var(--accent-jade-bright)' }}>
                        第 {activeChartPoint.tierSlot} 档 (≥{activeChartPoint.tier.minChain})
                      </span>
                      {activeChartPoint.isTierNode && (
                        <span className="badge" style={{ color: 'hsl(44, 96%, 70%)' }}>
                          ★ 档位起点
                        </span>
                      )}
                    </div>
                    <div
                      className="mono"
                      style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
                    >
                      <span style={{ color: activeChartPoint.prob >= 1 ? 'hsl(44, 96%, 68%)' : 'var(--accent-jade-bright)', fontWeight: 700 }}>
                        基础 {formatPct(activeChartPoint.prob)} ({formatOdds(activeChartPoint.prob)})
                      </span>
                      {safeCharmRolls > 0 && activeChartPoint.tier.shinyDirectPctX100 === 0 && (
                        <span style={{ color: 'var(--accent-sky)' }}>
                          护符 {formatPct(activeChartPoint.probCharm)}
                        </span>
                      )}
                      <span style={{ color: 'var(--text-secondary)' }}>
                        {activeChartPoint.tier.guaranteed31Ivs}V · 梦特{' '}
                        {activeChartPoint.tier.hiddenAbilityPct}%
                      </span>
                    </div>
                  </div>
                )}

                {/* Pure SVG Responsive Step Bar Chart */}
                <div style={{ width: '100%', overflowX: 'auto', paddingBottom: 2 }}>
                  <svg
                    viewBox={`0 0 ${Math.max(620, chartPoints.length * 44 + 62)} 210`}
                    style={{
                      width: '100%',
                      minWidth: chartPoints.length > 14 ? 540 : 310,
                      height: 'auto',
                      maxHeight: 235,
                      display: 'block',
                    }}
                    role="img"
                    aria-label="SOS 连锁出闪概率阶梯柱状图"
                  >
                    {(() => {
                      const padL = 48;
                      const padR = 14;
                      const padT = 22;
                      const padB = 34;
                      const svgW = Math.max(620, chartPoints.length * 44 + 62);
                      const plotW = svgW - padL - padR;
                      const plotH = 210 - padT - padB;
                      const slotW = plotW / chartPoints.length;
                      const yTicks = [0, 0.25, 0.5, 0.75, 1];

                      const stepPathParts: string[] = [];
                      chartPoints.forEach((pt, i) => {
                        const x0 = padL + i * slotW;
                        const x1 = x0 + slotW;
                        const y = padT + plotH - (Math.min(pt.prob, chartYAxisMax) / chartYAxisMax) * plotH;
                        if (i === 0) {
                          stepPathParts.push(`M ${x0.toFixed(1)} ${y.toFixed(1)}`);
                        } else {
                          stepPathParts.push(`L ${x0.toFixed(1)} ${y.toFixed(1)}`);
                        }
                        stepPathParts.push(`L ${x1.toFixed(1)} ${y.toFixed(1)}`);
                      });

                      return (
                        <>
                          {/* Horizontal Grid Lines */}
                          {yTicks.map((ratio) => {
                            const y = padT + plotH * (1 - ratio);
                            const val = chartYAxisMax * ratio;
                            return (
                              <g key={ratio}>
                                <line
                                  x1={padL}
                                  y1={y}
                                  x2={svgW - padR}
                                  y2={y}
                                  stroke="hsla(165, 18%, 72%, 0.1)"
                                  strokeDasharray={ratio === 0 ? undefined : '3 3'}
                                />
                                <text
                                  x={padL - 6}
                                  y={y + 3.5}
                                  textAnchor="end"
                                  fill="hsl(164, 10%, 58%)"
                                  fontSize="9.5"
                                  fontFamily="var(--font-mono)"
                                >
                                  {ratio === 0 ? '0%' : formatPct(val)}
                                </text>
                              </g>
                            );
                          })}

                          {/* Bars */}
                          {chartPoints.map((pt, i) => {
                            const xCenter = padL + i * slotW + slotW / 2;
                            const barW = Math.min(26, Math.max(12, slotW * 0.62));
                            const hBase = Math.max(
                              pt.prob > 0 ? 3 : 0,
                              (Math.min(pt.prob, chartYAxisMax) / chartYAxisMax) * plotH
                            );
                            const yBase = padT + plotH - hBase;
                            const showCharmBar =
                              chartShowCharm && safeCharmRolls > 0 && pt.probCharm > pt.prob;
                            const hCharm = showCharmBar
                              ? Math.max(
                                  4,
                                  (Math.min(pt.probCharm, chartYAxisMax) / chartYAxisMax) * plotH
                                )
                              : 0;
                            const yCharm = padT + plotH - hCharm;
                            const isSelected = activeChartPoint?.chain === pt.chain;
                            const isFull = pt.prob >= 1;

                            const barFill = isFull
                              ? 'hsl(44, 96%, 54%)'
                              : pt.isTierNode
                                ? 'hsl(156, 78%, 50%)'
                                : 'hsla(156, 62%, 44%, 0.68)';

                            return (
                              <g
                                key={pt.chain}
                                style={{ cursor: 'pointer' }}
                                onMouseEnter={() => setSelectedChartChain(pt.chain)}
                                onClick={() => setSelectedChartChain(pt.chain)}
                              >
                                {/* Invisible hit zone */}
                                <rect
                                  x={padL + i * slotW}
                                  y={padT}
                                  width={slotW}
                                  height={plotH + padB}
                                  fill={isSelected ? 'hsla(156, 74%, 52%, 0.08)' : 'transparent'}
                                />

                                {/* Charm bar behind/above */}
                                {showCharmBar && (
                                  <rect
                                    x={xCenter - barW / 2}
                                    y={yCharm}
                                    width={barW}
                                    height={hCharm}
                                    rx={3}
                                    fill="hsla(199, 86%, 58%, 0.34)"
                                    stroke="hsla(199, 90%, 66%, 0.72)"
                                    strokeWidth={1}
                                  />
                                )}

                                {/* Main shiny bar */}
                                <rect
                                  x={xCenter - barW / 2}
                                  y={yBase}
                                  width={barW}
                                  height={hBase}
                                  rx={3}
                                  fill={barFill}
                                  stroke={
                                    isSelected
                                      ? '#fff'
                                      : pt.isTierNode
                                        ? 'hsl(44, 96%, 72%)'
                                        : 'none'
                                  }
                                  strokeWidth={isSelected ? 1.5 : pt.isTierNode ? 1 : 0}
                                />

                                {/* Custom tier node highlight marker */}
                                {pt.isTierNode && (
                                  <circle
                                    cx={xCenter}
                                    cy={Math.max(10, (showCharmBar ? yCharm : yBase) - 7)}
                                    r={3.2}
                                    fill={isFull ? 'hsl(44, 98%, 68%)' : 'hsl(156, 86%, 64%)'}
                                  />
                                )}

                                {/* Top label for selected or 100% */}
                                {(isSelected || (pt.isTierNode && isFull)) && (
                                  <text
                                    x={xCenter}
                                    y={Math.max(11, (showCharmBar ? yCharm : yBase) - 12)}
                                    textAnchor="middle"
                                    fill={isFull ? 'hsl(44, 98%, 74%)' : '#fff'}
                                    fontSize="8.8"
                                    fontWeight="700"
                                    fontFamily="var(--font-mono)"
                                  >
                                    {isFull ? '★100%' : formatPct(pt.prob)}
                                  </text>
                                )}

                                {/* X-axis chain label */}
                                <text
                                  x={xCenter}
                                  y={padT + plotH + 15}
                                  textAnchor="middle"
                                  fill={
                                    pt.isTierNode
                                      ? 'hsl(44, 96%, 72%)'
                                      : isSelected
                                        ? '#fff'
                                        : 'hsl(164, 10%, 64%)'
                                  }
                                  fontSize={pt.chain >= 1000 ? '8.5' : '9.8'}
                                  fontWeight={pt.isTierNode || isSelected ? '700' : '500'}
                                  fontFamily="var(--font-mono)"
                                >
                                  {pt.chain}
                                </text>
                                {pt.isTierNode && (
                                  <text
                                    x={xCenter}
                                    y={padT + plotH + 26}
                                    textAnchor="middle"
                                    fill="hsla(44, 92%, 68%, 0.85)"
                                    fontSize="7.8"
                                  >
                                    档{pt.tierSlot}
                                  </text>
                                )}
                              </g>
                            );
                          })}

                          {/* Step silhouette line */}
                          <path
                            d={stepPathParts.join(' ')}
                            fill="none"
                            stroke="hsla(44, 96%, 72%, 0.42)"
                            strokeWidth="1.25"
                            pointerEvents="none"
                          />
                        </>
                      );
                    })()}
                  </svg>
                </div>

                {/* Legend */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    flexWrap: 'wrap',
                    fontSize: 10.5,
                    color: 'var(--text-muted)',
                  }}
                >
                  <span>
                    <span style={{ color: 'hsl(156, 78%, 50%)' }}>■</span> 基础出闪率
                  </span>
                  <span>
                    <span style={{ color: 'hsl(44, 96%, 54%)' }}>■</span> 100% 必闪
                  </span>
                  {safeCharmRolls > 0 && chartShowCharm && (
                    <span>
                      <span style={{ color: 'hsl(199, 86%, 58%)' }}>■</span> 含闪耀护符 (+{safeCharmRolls})
                    </span>
                  )}
                  <span>
                    <span style={{ color: 'hsl(44, 96%, 72%)' }}>●</span> 自定义档位起点
                  </span>
                </div>

                {/* 3 Key Expectation & Cumulative Stats Cards */}
                <div className="sos-ws-stats-grid">
                  <div className="card-box" style={{ background: 'hsla(168, 16%, 9%, 0.72)' }}>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      31 连单只出闪 & 期望
                    </span>
                    <div
                      className="mono"
                      style={{
                        fontSize: 17,
                        fontWeight: 800,
                        color: probAt31 >= 1 ? 'hsl(44, 96%, 66%)' : 'var(--accent-jade-bright)',
                      }}
                    >
                      {formatPct(probAt31)}
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      {probAt31 >= 1
                        ? '★ 已达必闪！1 只即出'
                        : `均需 ${formatExpectedCount(1 / probAt31)} (${formatOdds(probAt31)})`}
                    </div>
                    {safeCharmRolls > 0 && probAt31Charm > probAt31 && (
                      <div className="mono" style={{ fontSize: 10.5, color: 'var(--accent-sky)' }}>
                        带护符：{formatPct(probAt31Charm)} · 均 {formatExpectedCount(1 / probAt31Charm)}
                      </div>
                    )}
                  </div>

                  <div className="card-box" style={{ background: 'hsla(168, 16%, 9%, 0.72)' }}>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      从 0 连起步期望出闪
                    </span>
                    <div
                      className="mono"
                      style={{
                        fontSize: 17,
                        fontWeight: 800,
                        color: 'hsl(44, 96%, 70%)',
                      }}
                    >
                      {formatExpectedCount(expectedFromStart)}
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      最高档(≥{highestChainTier.minChain}连)：{formatPct(probAtMaxTier)}
                      {probAtMaxTier > 0 && probAtMaxTier < 1
                        ? ` · 均 ${formatExpectedCount(1 / probAtMaxTier)}`
                        : ''}
                    </div>
                    {safeCharmRolls > 0 && probAtMaxTierCharm > probAtMaxTier && (
                      <div className="mono" style={{ fontSize: 10.5, color: 'var(--accent-sky)' }}>
                        带护符起步均需 {formatExpectedCount(expectedFromStartCharm)}
                      </div>
                    )}
                  </div>

                  <div className="card-box" style={{ background: 'hsla(168, 16%, 9%, 0.72)' }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 4,
                      }}
                    >
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        连 N 只累计出闪率
                      </span>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                          N=
                        </span>
                        <input
                          type="number"
                          className="input mono"
                          min={1}
                          max={5000}
                          value={cumulativeN}
                          aria-label="累计计算连锁只数 N"
                          style={{ width: 54, height: 22, padding: '0 4px', fontSize: 11, textAlign: 'center' }}
                          onChange={(e) => {
                            const n = parseInt(e.target.value, 10);
                            if (Number.isFinite(n)) setCumulativeN(clampNum(n, 1, 5000));
                          }}
                        />
                      </div>
                    </div>
                    <div
                      className="mono"
                      style={{
                        fontSize: 17,
                        fontWeight: 800,
                        color:
                          cumulativeProb >= 1
                            ? 'hsl(44, 96%, 66%)'
                            : cumulativeProb >= 0.5
                              ? 'var(--accent-jade-bright)'
                              : 'var(--text-primary)',
                      }}
                    >
                      {formatPct(cumulativeProb)}
                    </div>
                    {safeCharmRolls > 0 && cumulativeProbCharm > cumulativeProb && (
                      <div className="mono" style={{ fontSize: 10.5, color: 'var(--accent-sky)' }}>
                        带护符累计：{formatPct(cumulativeProbCharm)}
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                      {CUMULATIVE_N_CHIPS.map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setCumulativeN(n)}
                          style={{
                            border: `1px solid ${
                              cumulativeN === n
                                ? 'var(--accent-jade-bright)'
                                : 'var(--border-subtle)'
                            }`,
                            background:
                              cumulativeN === n ? 'var(--bg-active)' : 'var(--bg-app)',
                            color:
                              cumulativeN === n
                                ? 'var(--accent-jade-bright)'
                                : 'var(--text-muted)',
                            borderRadius: 4,
                            padding: '1px 5px',
                            fontSize: 9.5,
                            fontFamily: 'var(--font-mono)',
                            cursor: 'pointer',
                          }}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* B3: Fun "Try Rolling Once" Shiny Trial Simulator */}
              <div
                className="sos-ws-glass-card"
                style={{
                  borderColor: 'hsla(156, 68%, 48%, 0.34)',
                  background:
                    'linear-gradient(145deg, hsla(156, 36%, 16%, 0.38), hsla(42, 48%, 14%, 0.16), hsla(168, 14%, 11%, 0.94))',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                      🎲 试抽一次（实机体感模拟）
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      按当前 5 档概率从第 1 只同伴开始连续呼唤直到闪光出现！
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {safeCharmRolls > 0 && (
                      <label
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 11.5,
                          color: 'var(--text-secondary)',
                          cursor: 'pointer',
                          padding: '3px 8px',
                          borderRadius: 999,
                          background: 'hsla(168, 16%, 8%, 0.65)',
                          border: '1px solid var(--border-default)',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={simUseCharm}
                          onChange={(e) => setSimUseCharm(e.target.checked)}
                          style={{ accentColor: 'var(--accent-sky)', margin: 0 }}
                        />
                        <span>带护符 (+{safeCharmRolls})</span>
                      </label>
                    )}
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleRunTrials(1)}
                    >
                      🎲 试抽一次
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => handleRunTrials(5)}
                    >
                      连抽 5 轮
                    </button>
                    {simTrials.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setSimTrials([])}
                      >
                        清空
                      </button>
                    )}
                  </div>
                </div>

                {simTrials.length === 0 ? (
                  <div
                    style={{
                      padding: '16px 12px',
                      textAlign: 'center',
                      borderRadius: 'var(--radius-xs)',
                      border: '1px dashed var(--border-strong)',
                      color: 'var(--text-muted)',
                      fontSize: 12,
                    }}
                  >
                    点上方「🎲 试抽一次」立即体验按当前配置连多少只才能碰到闪光宝可梦！
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {/* Latest trial hero banner */}
                    {(() => {
                      const latest = simTrials[0];
                      const estTurns =
                        !simCallResult.blockedReason && simCallResult.pct > 0
                          ? Math.max(latest.chain, Math.round(latest.chain * (100 / simCallResult.pct)))
                          : null;
                      return (
                        <div
                          style={{
                            padding: '11px 13px',
                            borderRadius: 'var(--radius-sm)',
                            background: latest.capped
                              ? 'var(--accent-danger-soft)'
                              : 'linear-gradient(135deg, hsla(44, 92%, 48%, 0.18), hsla(156, 72%, 38%, 0.18))',
                            border: `1px solid ${
                              latest.capped
                                ? 'hsla(4, 78%, 58%, 0.45)'
                                : 'hsla(44, 96%, 58%, 0.52)'
                            }`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                            flexWrap: 'wrap',
                          }}
                        >
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <div style={{ fontSize: 14.5, fontWeight: 800, color: '#fff' }}>
                              {latest.capped
                                ? `😅 超过 ${MAX_SIM_TRIAL_CHAIN.toLocaleString('en-US')} 连仍未出闪！`
                                : `✨ 本次在第 ${latest.chain} 连出闪！`}
                            </div>
                            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                              <span
                                className="badge"
                                style={{
                                  color: latest.isEvoLine
                                    ? 'var(--accent-sky)'
                                    : 'var(--accent-jade-bright)',
                                }}
                              >
                                {latest.isEvoLine ? '🧬 同进化链其他形态' : '🌿 同种形态'}
                              </span>
                              <span
                                className="badge"
                                style={{
                                  color:
                                    latest.guaranteed31Ivs >= 4
                                      ? 'hsl(44, 96%, 70%)'
                                      : 'var(--text-primary)',
                                }}
                              >
                                保底 {latest.guaranteed31Ivs}V
                              </span>
                              <span
                                className="badge"
                                style={{
                                  color: latest.isHiddenAbility
                                    ? 'hsl(280, 90%, 76%)'
                                    : 'var(--text-secondary)',
                                  borderColor: latest.isHiddenAbility
                                    ? 'hsla(280, 84%, 66%, 0.45)'
                                    : undefined,
                                }}
                              >
                                {latest.isHiddenAbility ? '💎 隐藏特性（梦特）！' : '普通特性'}
                              </span>
                              <span className="badge">
                                档位 ≥{latest.tierMinChain} · 单只 {formatPct(latest.prob)}
                              </span>
                              {latest.usedCharm && (
                                <span className="badge" style={{ color: 'var(--accent-sky)' }}>
                                  含闪耀护符
                                </span>
                              )}
                            </div>
                          </div>
                          {estTurns !== null && !latest.capped && (
                            <div style={{ textAlign: 'right' }}>
                              <div className="mono" style={{ fontSize: 14, fontWeight: 700, color: 'hsl(44, 96%, 72%)' }}>
                                约 {estTurns} 回合
                              </div>
                              <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                                按当前 {simCallResult.pct}%/回合估算
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Trial history strip */}
                    {simTrials.length > 1 && (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          flexWrap: 'wrap',
                          fontSize: 11,
                        }}
                      >
                        <span style={{ color: 'var(--text-muted)' }}>
                          最近 {simTrials.length} 轮（均{' '}
                          <strong className="mono" style={{ color: 'var(--accent-jade-bright)' }}>
                            {avgSimChain.toFixed(1)}
                          </strong>{' '}
                          连）：
                        </span>
                        {simTrials.map((r, i) => (
                          <span
                            key={r.id}
                            className="badge"
                            style={{
                              borderColor:
                                i === 0 ? 'hsla(44, 92%, 58%, 0.55)' : undefined,
                              color: i === 0 ? 'hsl(44, 96%, 72%)' : 'var(--text-secondary)',
                            }}
                          >
                            {r.capped ? `>${r.chain}` : `${r.chain}连`} · {r.guaranteed31Ivs}V
                            {r.isHiddenAbility ? '·梦' : ''}
                            {r.isEvoLine ? '·链' : ''}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ==================== TAB C: C SOURCE PREVIEW ==================== */}
          {activeTab === 'source' && (
            <div className="sos-ws-glass-card">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                  paddingBottom: 6,
                  borderBottom: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <FileCode2 size={15} style={{ color: 'var(--accent-jade-bright)' }} />
                  <span className="mono" style={{ fontSize: 12.5, fontWeight: 700 }}>
                    src/data/studio_sos_config.h
                  </span>
                  <span className="badge">{STUDIO_SOS_CONFIG_SIZE} bytes</span>
                  <span className="badge" style={{ color: 'var(--accent-sky)' }}>
                    magic &quot;SOS1&quot; v1
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${copiedCode ? 'btn-primary' : ''}`}
                    onClick={() => void handleCopyCode()}
                  >
                    {copiedCode ? '✓ 已复制' : '📋 复制代码'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onOpenSourceIde('src/studio_sos_chain.c', 'gStudioSosConfig')}
                  >
                    📂 在源码 IDE 打开 studio_sos_chain.c
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                      onOpenSourceIde('src/data/studio_sos_config.h', 'gStudioSosConfig')
                    }
                  >
                    📂 打开 studio_sos_config.h
                  </button>
                </div>
              </div>

              <div className="sos-ws-code-wrap" role="region" aria-label="生成的 C 结构体源码">
                {cHeaderLines.map((line, i) => (
                  <div key={i} className="sos-ws-code-line">
                    <span className="sos-ws-code-ln">{i + 1}</span>
                    <span>{renderHighlightedCLine(line)}</span>
                  </div>
                ))}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  flexWrap: 'wrap',
                  fontSize: 10.5,
                  color: 'var(--text-muted)',
                }}
              >
                <span>二进制热写布局（68B 小端序）：</span>
                <span className="badge">+0..3 magic 0x534F5331</span>
                <span className="badge">+4..5 version=1</span>
                <span className="badge">+6..7 size=68</span>
                <span className="badge">+8..25 18×u8 开关与百分比</span>
                <span className="badge">+26..27 reserved</span>
                <span className="badge">+28..67 5×StudioSosTier (8B)</span>
              </div>
            </div>
          )}
        </div>

        {/* ==================== 4. STICKY FOOTER ==================== */}
        <div className="sos-ws-footer">
          <div className="sos-ws-footer-left">
            {hasUnsavedChanges ? (
              <span
                className="badge"
                style={{
                  color: 'var(--accent-amber)',
                  background: 'var(--accent-amber-soft)',
                  borderColor: 'hsla(38, 92%, 56%, 0.45)',
                  padding: '3px 8px',
                  fontSize: 11,
                  fontWeight: 600,
                }}
              >
                ● 有未保存改动
              </span>
            ) : differsFromBase ? (
              <span
                className="badge"
                style={{
                  color: 'var(--accent-jade-bright)',
                  background: 'hsla(156, 70%, 40%, 0.16)',
                  borderColor: 'hsla(156, 74%, 52%, 0.38)',
                  padding: '3px 8px',
                  fontSize: 11,
                }}
              >
                ✓ 已定制（相对底座已修改）
              </span>
            ) : (
              <span className="badge" style={{ padding: '3px 8px', fontSize: 11 }}>
                ✓ 与当前底座一致
              </span>
            )}
            <button
              type="button"
              className="btn btn-sm"
              disabled={isUsumDefault}
              onClick={handleResetAllDefault}
              title="将所有 SOS 参数恢复为究极日月 (USUM) 原版"
            >
              <RotateCcw size={12} /> 重置为 USUM 原版
            </button>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              取消
            </button>
          </div>

          <div className="sos-ws-footer-right">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => handleSave()}
              title={
                romSupportsLivePatch
                  ? '保存配置并同步写入当前 ROM 的 68 字节配置区'
                  : '保存配置到当前工作区与全局备份'
              }
            >
              💾 {romSupportsLivePatch ? '保存并直接写入 ROM' : '保存配置'}
            </button>

            {romSupportsLivePatch && (
              <button
                type="button"
                className="btn btn-sm btn-amber"
                onClick={() => handleSave({ launchEmulator: true })}
              >
                ⚡ 写入 ROM 并启动模拟器测试
              </button>
            )}

            <button
              type="button"
              className={`btn btn-sm ${romSupportsLivePatch ? '' : 'btn-amber'}`}
              onClick={() => handleSave({ openDecompSync: true })}
            >
              🚀 保存并去「源码合体」编译
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
