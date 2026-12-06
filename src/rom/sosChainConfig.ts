/**
 * Sun/Moon SOS Battle Chaining ("日月连锁 / 胆怯果") exact 68-byte binary contract,
 * defaults, one-click presets, probability math helpers, and C header preview generator.
 *
 * MUST stay byte-for-byte identical to `include/studio_sos_chain.h` in `my-rhh-emerald-hack`:
 *   +0..3   u32 magic = 0x534F5331 ("SOS1")
 *   +4..5   u16 version = 1
 *   +6..7   u16 structSize = 68
 *   +8..25  18 × u8 flags & percentages
 *   +26..27 u16 reserved = 0
 *   +28..67 5 × StudioSosTier (8 bytes each = 40 bytes)
 */

export const STUDIO_SOS_CONFIG_MAGIC = 0x534f5331; // "SOS1" little-endian bytes: 31 53 4F 53
export const STUDIO_SOS_CONFIG_VERSION = 1;
export const STUDIO_SOS_TIER_COUNT = 5;
export const STUDIO_SOS_CONFIG_SIZE = 68;
export const BASE_SHINY_DENOMINATOR = 4096;

export interface StudioSosTier {
  minChain: number; // 0..65535
  shinyDirectPctX100: number; // 0 = use authentic shinyExtraRolls; 1..10000 = 0.01%..100.00% direct chance
  shinyExtraRolls: number; // 0..64 extra PID rolls (e.g. USUM: 0, 0, 4, 8, 12)
  guaranteed31Ivs: number; // 0..6
  hiddenAbilityPct: number; // 0..100
}

export interface StudioSosConfig {
  enabled: boolean;
  requireAdrenalineOrb: boolean;
  allowEvoLine: boolean;
  evoLineChancePct: number; // 0..100
  hpThresholdPct: number; // 1..100
  requireHpBelowThreshold: boolean;
  baseCallPctNoOrb: number; // 0..100
  baseCallPctWithOrb: number; // 0..100
  lowHpBonusPct: number; // 0..100
  criticalHpThresholdPct: number; // 1..100
  criticalHpBonusPct: number; // 0..100
  intimidateBoostPct: number; // 0..100
  statusBlocksCall: boolean;
  showFailedCallMsg: boolean;
  allowLegendary: boolean;
  sellOrbInMarts: boolean;
  chainWrapAt255: boolean;
  callerOnlySameSpecies: boolean;
  tiers: [StudioSosTier, StudioSosTier, StudioSosTier, StudioSosTier, StudioSosTier];
}

export const DEFAULT_SOS_CONFIG: StudioSosConfig = {
  enabled: true,
  requireAdrenalineOrb: true,
  allowEvoLine: true,
  evoLineChancePct: 15,
  hpThresholdPct: 50,
  requireHpBelowThreshold: true,
  baseCallPctNoOrb: 15,
  baseCallPctWithOrb: 45,
  lowHpBonusPct: 20,
  criticalHpThresholdPct: 25,
  criticalHpBonusPct: 20,
  intimidateBoostPct: 15,
  statusBlocksCall: true,
  showFailedCallMsg: true,
  allowLegendary: false,
  sellOrbInMarts: true,
  chainWrapAt255: false,
  callerOnlySameSpecies: false,
  tiers: [
    { minChain: 0, shinyDirectPctX100: 0, shinyExtraRolls: 0, guaranteed31Ivs: 0, hiddenAbilityPct: 0 },
    { minChain: 5, shinyDirectPctX100: 0, shinyExtraRolls: 0, guaranteed31Ivs: 1, hiddenAbilityPct: 0 },
    { minChain: 11, shinyDirectPctX100: 0, shinyExtraRolls: 4, guaranteed31Ivs: 2, hiddenAbilityPct: 5 },
    { minChain: 21, shinyDirectPctX100: 0, shinyExtraRolls: 8, guaranteed31Ivs: 3, hiddenAbilityPct: 10 },
    { minChain: 31, shinyDirectPctX100: 0, shinyExtraRolls: 12, guaranteed31Ivs: 4, hiddenAbilityPct: 15 },
  ],
};

export interface SosConfigPreset {
  id: string;
  badge: string;
  title: string;
  summary: string;
  config: StudioSosConfig;
}

export const SOS_CONFIG_PRESETS: readonly SosConfigPreset[] = [
  {
    id: 'usum_authentic',
    badge: '原版推荐',
    title: '🌴 究极日月原版 (USUM)',
    summary: '5连1V · 11连+4重投/2V/5%梦特 · 21连+8重投/3V/10%梦特 · 31连+12重投(≈1/315)/4V/15%梦特，无限连锁不归零。',
    config: DEFAULT_SOS_CONFIG,
  },
  {
    id: 'quick_test_5_shiny',
    badge: '测试神器',
    title: '🧪 5连100%必闪·极速测试',
    summary: '使用胆怯果后每回合 100% 呼唤同伴（血量 ≤ 80% 即可），第 5 只直接 100% 必出闪光 + 4V + 50% 梦特！',
    config: {
      ...DEFAULT_SOS_CONFIG,
      enabled: true,
      requireAdrenalineOrb: true,
      allowEvoLine: true,
      evoLineChancePct: 25,
      hpThresholdPct: 80,
      requireHpBelowThreshold: true,
      baseCallPctNoOrb: 25,
      baseCallPctWithOrb: 100,
      lowHpBonusPct: 0,
      criticalHpThresholdPct: 30,
      criticalHpBonusPct: 0,
      intimidateBoostPct: 15,
      statusBlocksCall: true,
      showFailedCallMsg: true,
      allowLegendary: false,
      sellOrbInMarts: true,
      chainWrapAt255: false,
      callerOnlySameSpecies: false,
      tiers: [
        { minChain: 0, shinyDirectPctX100: 0, shinyExtraRolls: 0, guaranteed31Ivs: 0, hiddenAbilityPct: 0 },
        { minChain: 1, shinyDirectPctX100: 1000, shinyExtraRolls: 0, guaranteed31Ivs: 1, hiddenAbilityPct: 10 },
        { minChain: 3, shinyDirectPctX100: 3500, shinyExtraRolls: 0, guaranteed31Ivs: 2, hiddenAbilityPct: 25 },
        { minChain: 5, shinyDirectPctX100: 10000, shinyExtraRolls: 0, guaranteed31Ivs: 4, hiddenAbilityPct: 50 },
        { minChain: 10, shinyDirectPctX100: 10000, shinyExtraRolls: 0, guaranteed31Ivs: 6, hiddenAbilityPct: 100 },
      ],
    },
  },
  {
    id: 'fun_high_shiny',
    badge: '爽版平衡',
    title: '⚡ 爽玩高闪改版',
    summary: '10连 5% 闪 · 20连 15% 闪 · 30连 35% 闪 · 50连 100% 必闪 + 6V 全满，刷闪不坐牢！',
    config: {
      ...DEFAULT_SOS_CONFIG,
      baseCallPctWithOrb: 65,
      lowHpBonusPct: 25,
      criticalHpBonusPct: 10,
      evoLineChancePct: 20,
      tiers: [
        { minChain: 0, shinyDirectPctX100: 0, shinyExtraRolls: 0, guaranteed31Ivs: 0, hiddenAbilityPct: 0 },
        { minChain: 10, shinyDirectPctX100: 500, shinyExtraRolls: 0, guaranteed31Ivs: 2, hiddenAbilityPct: 15 },
        { minChain: 20, shinyDirectPctX100: 1500, shinyExtraRolls: 0, guaranteed31Ivs: 3, hiddenAbilityPct: 30 },
        { minChain: 30, shinyDirectPctX100: 3500, shinyExtraRolls: 0, guaranteed31Ivs: 4, hiddenAbilityPct: 50 },
        { minChain: 50, shinyDirectPctX100: 10000, shinyExtraRolls: 0, guaranteed31Ivs: 6, hiddenAbilityPct: 80 },
      ],
    },
  },
  {
    id: 'natural_wild_sos',
    badge: '自然呼唤',
    title: '🎲 全自然连锁（无需胆怯果）',
    summary: '野生精灵打残到 ≤50% 血量即可自然呼唤同伴（25%+），使用胆怯果后呼唤率暴涨至 85%+！',
    config: {
      ...DEFAULT_SOS_CONFIG,
      requireAdrenalineOrb: false,
      baseCallPctNoOrb: 25,
      baseCallPctWithOrb: 65,
      lowHpBonusPct: 20,
      criticalHpBonusPct: 15,
    },
  },
];

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  const r = Math.round(val);
  return r < min ? min : r > max ? max : r;
}

export function cloneSosConfig(cfg: StudioSosConfig): StudioSosConfig {
  return {
    ...cfg,
    tiers: [
      { ...cfg.tiers[0] },
      { ...cfg.tiers[1] },
      { ...cfg.tiers[2] },
      { ...cfg.tiers[3] },
      { ...cfg.tiers[4] },
    ],
  };
}

function toBool(val: unknown, fallback: boolean): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number' && Number.isFinite(val)) return val !== 0;
  return fallback;
}

export function sanitizeSosConfig(raw?: Partial<StudioSosConfig> | null): StudioSosConfig {
  const base = cloneSosConfig(DEFAULT_SOS_CONFIG);
  if (!raw || typeof raw !== 'object') return base;
  const srcTiers = Array.isArray(raw.tiers) ? raw.tiers : [];
  const tiers = base.tiers.map((def, i): StudioSosTier => {
    const t = srcTiers[i];
    if (!t || typeof t !== 'object') return { ...def };
    return {
      minChain: clampInt(t.minChain, def.minChain, 0, 65535),
      shinyDirectPctX100: clampInt(t.shinyDirectPctX100, def.shinyDirectPctX100, 0, 10000),
      shinyExtraRolls: clampInt(t.shinyExtraRolls, def.shinyExtraRolls, 0, 64),
      guaranteed31Ivs: clampInt(t.guaranteed31Ivs, def.guaranteed31Ivs, 0, 6),
      hiddenAbilityPct: clampInt(t.hiddenAbilityPct, def.hiddenAbilityPct, 0, 100),
    };
  }) as StudioSosConfig['tiers'];

  return {
    enabled: toBool(raw.enabled, base.enabled),
    requireAdrenalineOrb: toBool(raw.requireAdrenalineOrb, base.requireAdrenalineOrb),
    allowEvoLine: toBool(raw.allowEvoLine, base.allowEvoLine),
    evoLineChancePct: clampInt(raw.evoLineChancePct, base.evoLineChancePct, 0, 100),
    hpThresholdPct: clampInt(raw.hpThresholdPct, base.hpThresholdPct, 1, 100),
    requireHpBelowThreshold: toBool(raw.requireHpBelowThreshold, base.requireHpBelowThreshold),
    baseCallPctNoOrb: clampInt(raw.baseCallPctNoOrb, base.baseCallPctNoOrb, 0, 100),
    baseCallPctWithOrb: clampInt(raw.baseCallPctWithOrb, base.baseCallPctWithOrb, 0, 100),
    lowHpBonusPct: clampInt(raw.lowHpBonusPct, base.lowHpBonusPct, 0, 100),
    criticalHpThresholdPct: clampInt(
      raw.criticalHpThresholdPct,
      base.criticalHpThresholdPct,
      1,
      100
    ),
    criticalHpBonusPct: clampInt(raw.criticalHpBonusPct, base.criticalHpBonusPct, 0, 100),
    intimidateBoostPct: clampInt(raw.intimidateBoostPct, base.intimidateBoostPct, 0, 100),
    statusBlocksCall: toBool(raw.statusBlocksCall, base.statusBlocksCall),
    showFailedCallMsg: toBool(raw.showFailedCallMsg, base.showFailedCallMsg),
    allowLegendary: toBool(raw.allowLegendary, base.allowLegendary),
    sellOrbInMarts: toBool(raw.sellOrbInMarts, base.sellOrbInMarts),
    chainWrapAt255: toBool(raw.chainWrapAt255, base.chainWrapAt255),
    callerOnlySameSpecies: toBool(raw.callerOnlySameSpecies, base.callerOnlySameSpecies),
    tiers,
  };
}

export function encodeSosConfigToBytes(rawCfg: StudioSosConfig): Uint8Array {
  const cfg = sanitizeSosConfig(rawCfg);
  const out = new Uint8Array(STUDIO_SOS_CONFIG_SIZE);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, STUDIO_SOS_CONFIG_MAGIC, true);
  dv.setUint16(4, STUDIO_SOS_CONFIG_VERSION, true);
  dv.setUint16(6, STUDIO_SOS_CONFIG_SIZE, true);
  dv.setUint8(8, cfg.enabled ? 1 : 0);
  dv.setUint8(9, cfg.requireAdrenalineOrb ? 1 : 0);
  dv.setUint8(10, cfg.allowEvoLine ? 1 : 0);
  dv.setUint8(11, cfg.evoLineChancePct);
  dv.setUint8(12, cfg.hpThresholdPct);
  dv.setUint8(13, cfg.requireHpBelowThreshold ? 1 : 0);
  dv.setUint8(14, cfg.baseCallPctNoOrb);
  dv.setUint8(15, cfg.baseCallPctWithOrb);
  dv.setUint8(16, cfg.lowHpBonusPct);
  dv.setUint8(17, cfg.criticalHpThresholdPct);
  dv.setUint8(18, cfg.criticalHpBonusPct);
  dv.setUint8(19, cfg.intimidateBoostPct);
  dv.setUint8(20, cfg.statusBlocksCall ? 1 : 0);
  dv.setUint8(21, cfg.showFailedCallMsg ? 1 : 0);
  dv.setUint8(22, cfg.allowLegendary ? 1 : 0);
  dv.setUint8(23, cfg.sellOrbInMarts ? 1 : 0);
  dv.setUint8(24, cfg.chainWrapAt255 ? 1 : 0);
  dv.setUint8(25, cfg.callerOnlySameSpecies ? 1 : 0);
  dv.setUint16(26, 0, true);
  for (let i = 0; i < STUDIO_SOS_TIER_COUNT; i++) {
    const t = cfg.tiers[i];
    const off = 28 + i * 8;
    dv.setUint16(off + 0, t.minChain, true);
    dv.setUint16(off + 2, t.shinyDirectPctX100, true);
    dv.setUint8(off + 4, t.shinyExtraRolls);
    dv.setUint8(off + 5, t.guaranteed31Ivs);
    dv.setUint8(off + 6, t.hiddenAbilityPct);
    dv.setUint8(off + 7, 0);
  }
  return out;
}

export function decodeSosConfigFromBytes(
  rom: Uint8Array,
  offset: number
): StudioSosConfig | null {
  if (offset < 0 || offset + STUDIO_SOS_CONFIG_SIZE > rom.byteLength) return null;
  const dv = new DataView(rom.buffer, rom.byteOffset + offset, STUDIO_SOS_CONFIG_SIZE);
  const magic = dv.getUint32(0, true);
  const version = dv.getUint16(4, true);
  const structSize = dv.getUint16(6, true);
  if (
    magic !== STUDIO_SOS_CONFIG_MAGIC ||
    version !== STUDIO_SOS_CONFIG_VERSION ||
    structSize !== STUDIO_SOS_CONFIG_SIZE
  ) {
    return null;
  }
  const tiers: StudioSosTier[] = [];
  for (let i = 0; i < STUDIO_SOS_TIER_COUNT; i++) {
    const off = 28 + i * 8;
    tiers.push({
      minChain: dv.getUint16(off + 0, true),
      shinyDirectPctX100: dv.getUint16(off + 2, true),
      shinyExtraRolls: dv.getUint8(off + 4),
      guaranteed31Ivs: dv.getUint8(off + 5),
      hiddenAbilityPct: dv.getUint8(off + 6),
    });
  }
  return sanitizeSosConfig({
    enabled: dv.getUint8(8) !== 0,
    requireAdrenalineOrb: dv.getUint8(9) !== 0,
    allowEvoLine: dv.getUint8(10) !== 0,
    evoLineChancePct: dv.getUint8(11),
    hpThresholdPct: dv.getUint8(12),
    requireHpBelowThreshold: dv.getUint8(13) !== 0,
    baseCallPctNoOrb: dv.getUint8(14),
    baseCallPctWithOrb: dv.getUint8(15),
    lowHpBonusPct: dv.getUint8(16),
    criticalHpThresholdPct: dv.getUint8(17),
    criticalHpBonusPct: dv.getUint8(18),
    intimidateBoostPct: dv.getUint8(19),
    statusBlocksCall: dv.getUint8(20) !== 0,
    showFailedCallMsg: dv.getUint8(21) !== 0,
    allowLegendary: dv.getUint8(22) !== 0,
    sellOrbInMarts: dv.getUint8(23) !== 0,
    chainWrapAt255: dv.getUint8(24) !== 0,
    callerOnlySameSpecies: dv.getUint8(25) !== 0,
    tiers: tiers as StudioSosConfig['tiers'],
  });
}

export function getActiveSosTier(cfg: StudioSosConfig, chain: number): StudioSosTier {
  const effectiveChain = cfg.chainWrapAt255 ? chain % 255 : Math.max(0, chain);
  let best = cfg.tiers[0];
  let bestMin = -1;
  for (const t of cfg.tiers) {
    if (effectiveChain >= t.minChain && t.minChain >= bestMin) {
      best = t;
      bestMin = t.minChain;
    }
  }
  return best;
}

/** Returns probability in [0, 1] for an SOS ally spawned at `chain` being shiny. */
export function calcSosShinyProbability(
  cfg: StudioSosConfig,
  chain: number,
  shinyCharmExtraRolls = 0
): number {
  const tier = getActiveSosTier(cfg, chain);
  if (tier.shinyDirectPctX100 > 0) {
    return Math.min(1, tier.shinyDirectPctX100 / 10000);
  }
  const totalRolls = 1 + tier.shinyExtraRolls + Math.max(0, shinyCharmExtraRolls);
  const missOne = 1 - 1 / BASE_SHINY_DENOMINATOR;
  return 1 - Math.pow(missOne, totalRolls);
}

/** Returns end-of-turn summon probability in [0..100] matching C engine logic exactly. */
export function calcSosTurnCallPct(
  cfg: StudioSosConfig,
  opts: {
    hpPct: number;
    orbUsed: boolean;
    hasIntimidate: boolean;
    hasMajorStatus: boolean;
  }
): { pct: number; blockedReason?: string } {
  if (!cfg.enabled) return { pct: 0, blockedReason: 'SOS 连锁总开关已关闭' };
  if (cfg.statusBlocksCall && opts.hasMajorStatus) {
    return { pct: 0, blockedReason: '目标处于异常状态，阻止呼唤（方便捕获！）' };
  }
  if (cfg.requireAdrenalineOrb && !opts.orbUsed) {
    return { pct: 0, blockedReason: '需先对野生宝可梦使用「胆怯果」' };
  }
  if (cfg.requireHpBelowThreshold && opts.hpPct > cfg.hpThresholdPct) {
    return { pct: 0, blockedReason: `需将血量打残至 ≤ ${cfg.hpThresholdPct}%` };
  }
  let pct = opts.orbUsed ? cfg.baseCallPctWithOrb : cfg.baseCallPctNoOrb;
  if (opts.hpPct <= cfg.hpThresholdPct) pct += cfg.lowHpBonusPct;
  if (opts.hpPct <= cfg.criticalHpThresholdPct) pct += cfg.criticalHpBonusPct;
  if (opts.hasIntimidate) pct += cfg.intimidateBoostPct;
  return { pct: Math.max(0, Math.min(100, Math.round(pct))) };
}

export function sosConfigsEqual(a: StudioSosConfig, b: StudioSosConfig): boolean {
  const ba = encodeSosConfigToBytes(a);
  const bb = encodeSosConfigToBytes(b);
  for (let i = 0; i < ba.length; i++) {
    if (ba[i] !== bb[i]) return false;
  }
  return true;
}

export function generateSosConfigHeaderC(rawCfg: StudioSosConfig): string {
  const c = sanitizeSosConfig(rawCfg);
  const b = (v: boolean) => (v ? 1 : 0);
  const tierLines = c.tiers.map(
    (t, i) =>
      `        [${i}] = { .minChain = ${t.minChain}, .shinyDirectPctX100 = ${t.shinyDirectPctX100}, .shinyExtraRolls = ${t.shinyExtraRolls}, .guaranteed31Ivs = ${t.guaranteed31Ivs}, .hiddenAbilityPct = ${t.hiddenAbilityPct}, .reserved = 0 },`
  );
  return [
    '// Auto-generated by RHH Emerald Map Studio (Sun/Moon SOS Chaining System)',
    'const struct StudioSosConfig gStudioSosConfig = {',
    '    .magic = STUDIO_SOS_CONFIG_MAGIC,',
    '    .version = STUDIO_SOS_CONFIG_VERSION,',
    '    .structSize = STUDIO_SOS_CONFIG_SIZE,',
    `    .enabled = ${b(c.enabled)},`,
    `    .requireAdrenalineOrb = ${b(c.requireAdrenalineOrb)},`,
    `    .allowEvoLine = ${b(c.allowEvoLine)},`,
    `    .evoLineChancePct = ${c.evoLineChancePct},`,
    `    .hpThresholdPct = ${c.hpThresholdPct},`,
    `    .requireHpBelowThreshold = ${b(c.requireHpBelowThreshold)},`,
    `    .baseCallPctNoOrb = ${c.baseCallPctNoOrb},`,
    `    .baseCallPctWithOrb = ${c.baseCallPctWithOrb},`,
    `    .lowHpBonusPct = ${c.lowHpBonusPct},`,
    `    .criticalHpThresholdPct = ${c.criticalHpThresholdPct},`,
    `    .criticalHpBonusPct = ${c.criticalHpBonusPct},`,
    `    .intimidateBoostPct = ${c.intimidateBoostPct},`,
    `    .statusBlocksCall = ${b(c.statusBlocksCall)},`,
    `    .showFailedCallMsg = ${b(c.showFailedCallMsg)},`,
    `    .allowLegendary = ${b(c.allowLegendary)},`,
    `    .sellOrbInMarts = ${b(c.sellOrbInMarts)},`,
    `    .chainWrapAt255 = ${b(c.chainWrapAt255)},`,
    `    .callerOnlySameSpecies = ${b(c.callerOnlySameSpecies)},`,
    '    .reserved = 0,',
    '    .tiers = {',
    ...tierLines,
    '    },',
    '};',
    '',
  ].join('\n');
}
