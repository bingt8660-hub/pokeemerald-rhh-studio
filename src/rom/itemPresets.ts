import type { StudioItemConfigFlags } from './types';

export const DEFAULT_ITEM_CONFIG_FLAGS: StudioItemConfigFlags = {
  I_REUSABLE_TMS: false,
  I_EXP_SHARE_GEN6: false,
  I_USE_EVO_HELD_ITEMS_FROM_BAG: false,
  I_SHINY_CHARM_ADDITIONAL_ROLLS: 2,
  I_KEY_ESCAPE_ROPE_GEN8: true,
  I_VITAMIN_NO_CAP: true,
  I_REPEL_LURE_MENU: true,
  I_PREMIER_BALL_ANY_BALL: true,
  I_SELL_HALF_PRICE: false,
};

export const POCKET_OPTIONS: { id: number; macro: string; cn: string }[] = [
  { id: 0, macro: 'POCKET_ITEMS', cn: '道具口袋 (Items)' },
  { id: 1, macro: 'POCKET_POKE_BALLS', cn: '精灵球口袋 (Poké Balls)' },
  { id: 2, macro: 'POCKET_TM_HM', cn: '招式学习器 (TMs & HMs)' },
  { id: 3, macro: 'POCKET_BERRIES', cn: '树果口袋 (Berries)' },
  { id: 4, macro: 'POCKET_KEY_ITEMS', cn: '重要道具口袋 (Key Items · 可注册SELECT)' },
];

export interface HoldEffectOption {
  id: number;
  macro: string;
  cn: string;
}

// Exact values verified against include/constants/hold_effects.h
export const HOLD_EFFECT_OPTIONS: HoldEffectOption[] = [
  { id: 0, macro: 'HOLD_EFFECT_NONE', cn: '无携带效果 (NONE)' },
  { id: 37, macro: 'HOLD_EFFECT_LEFTOVERS', cn: '吃剩的东西 · 每回合回血' },
  { id: 56, macro: 'HOLD_EFFECT_LIFE_ORB', cn: '生命宝珠 · 威力1.3x但扣血' },
  { id: 25, macro: 'HOLD_EFFECT_CHOICE_BAND', cn: '讲究头带 · 物攻1.5x锁招' },
  { id: 46, macro: 'HOLD_EFFECT_CHOICE_SPECS', cn: '讲究眼镜 · 特攻1.5x锁招' },
  { id: 45, macro: 'HOLD_EFFECT_CHOICE_SCARF', cn: '讲究围巾 · 速度1.5x锁招' },
  { id: 63, macro: 'HOLD_EFFECT_FOCUS_SASH', cn: '气势披带 · 满血防秒留1HP' },
  { id: 34, macro: 'HOLD_EFFECT_FOCUS_BAND', cn: '气势头带 · 概率留1HP' },
  { id: 87, macro: 'HOLD_EFFECT_EVIOLITE', cn: '进化奇石 · 未进化双防1.5x' },
  { id: 88, macro: 'HOLD_EFFECT_ASSAULT_VEST', cn: '突击背心 · 特防1.5x禁变化' },
  { id: 91, macro: 'HOLD_EFFECT_ROCKY_HELMET', cn: '凸凸头盔 · 接触反伤' },
  { id: 115, macro: 'HOLD_EFFECT_HEAVY_DUTY_BOOTS', cn: '厚底靴 · 免疫撒菱隐形岩' },
  { id: 55, macro: 'HOLD_EFFECT_EXPERT_BELT', cn: '达人带 · 克制招式1.2x' },
  { id: 58, macro: 'HOLD_EFFECT_MUSCLE_BAND', cn: '力量头带 · 物理招式1.1x' },
  { id: 60, macro: 'HOLD_EFFECT_WISE_GLASSES', cn: '博识眼镜 · 特殊招式1.1x' },
  { id: 36, macro: 'HOLD_EFFECT_SCOPE_LENS', cn: '焦点镜 · 击中要害率+1' },
  { id: 59, macro: 'HOLD_EFFECT_WIDE_LENS', cn: '广角镜 · 命中率1.1x' },
  { id: 22, macro: 'HOLD_EFFECT_QUICK_CLAW', cn: '先制之爪 · 概率先手' },
  { id: 40, macro: 'HOLD_EFFECT_SHELL_BELL', cn: '贝壳之铃 · 造成伤害回血' },
  { id: 68, macro: 'HOLD_EFFECT_BLACK_SLUDGE', cn: '黑色污泥 · 毒系回血' },
  { id: 64, macro: 'HOLD_EFFECT_FLAME_ORB', cn: '火焰宝珠 · 回合末灼伤' },
  { id: 65, macro: 'HOLD_EFFECT_TOXIC_ORB', cn: '剧毒宝珠 · 回合末剧毒' },
  { id: 103, macro: 'HOLD_EFFECT_WEAKNESS_POLICY', cn: '弱点保险 · 被克制双攻+2' },
  { id: 92, macro: 'HOLD_EFFECT_AIR_BALLOON', cn: '气球 · 免疫地面系' },
  { id: 100, macro: 'HOLD_EFFECT_SAFETY_GOGGLES', cn: '防尘护目镜 · 免疫粉尘沙暴' },
  { id: 118, macro: 'HOLD_EFFECT_CLEAR_AMULET', cn: '清净坠饰 · 免疫降能力' },
  { id: 121, macro: 'HOLD_EFFECT_COVERT_CLOAK', cn: '密探斗篷 · 免疫追加效果' },
  { id: 122, macro: 'HOLD_EFFECT_LOADED_DICE', cn: '机变骰子 · 连续招式4~5次' },
  { id: 35, macro: 'HOLD_EFFECT_LUCKY_EGG', cn: '幸运蛋 · 经验1.5x' },
  { id: 27, macro: 'HOLD_EFFECT_DOUBLE_PRIZE', cn: '护符金币 · 奖金翻倍' },
  { id: 21, macro: 'HOLD_EFFECT_EXP_SHARE', cn: '学习装置(携带) · 分经验' },
  { id: 23, macro: 'HOLD_EFFECT_FRIENDSHIP_UP', cn: '安抚之铃 · 亲密度加速' },
  { id: 20, macro: 'HOLD_EFFECT_MACHO_BRACE', cn: '强制锻炼器 · 努力值翻倍' },
  { id: 33, macro: 'HOLD_EFFECT_PREVENT_EVOLVE', cn: '不变之石 · 阻止进化' },
  { id: 39, macro: 'HOLD_EFFECT_TYPE_POWER', cn: '属性强化道具 · 对应属性1.2x' },
  { id: 1, macro: 'HOLD_EFFECT_RESTORE_HP', cn: '树果/携带回血 (参数=回血量)' },
  { id: 19, macro: 'HOLD_EFFECT_WHITE_HERB', cn: '白色香草 · 恢复能力下降' },
  { id: 51, macro: 'HOLD_EFFECT_LIGHT_CLAY', cn: '光之黏土 · 双墙延长至8回合' },
  { id: 53, macro: 'HOLD_EFFECT_POWER_HERB', cn: '强力香草 · 免蓄力1回合' },
  { id: 99, macro: 'HOLD_EFFECT_MEGA_STONE', cn: '超级进化石 (Mega Stone)' },
];

export function getHoldEffectMacroById(id: number): string | undefined {
  return HOLD_EFFECT_OPTIONS.find((h) => h.id === id)?.macro;
}

export type CustomItemScriptPresetKind =
  | 'pocket_heal'
  | 'pocket_pc'
  | 'pocket_mart'
  | 'warp_stone'
  | 'gift_mon'
  | 'weather_orb';

export interface CustomItemScriptPresetParams {
  slot: number; // 1..16
  kind: CustomItemScriptPresetKind;
  message?: string;
  martItems?: string[]; // ITEM_* macros
  warpMapId?: string; // e.g. MAP_LITTLEROOT_TOWN
  warpX?: number;
  warpY?: number;
  speciesMacro?: string; // e.g. SPECIES_PIKACHU
  monLevel?: number;
  weatherMacro?: string; // e.g. WEATHER_RAIN
}

/** Max visible characters per line inside the standard Emerald 2-line message box. */
const MSG_LINE_MAX = 34;

function wrapLine(line: string, max = MSG_LINE_MAX): string[] {
  const out: string[] = [];
  let cur = '';
  for (const word of line.split(/\s+/).filter(Boolean)) {
    if (word.length > max) {
      if (cur) {
        out.push(cur);
        cur = '';
      }
      for (let i = 0; i < word.length; i += max) out.push(word.slice(i, i + max));
      continue;
    }
    if (!cur) cur = word;
    else if (cur.length + 1 + word.length <= max) cur += ` ${word}`;
    else {
      out.push(cur);
      cur = word;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Converts free user text into safe `.string` lines:
 * - Removes characters that do NOT exist in charmap.txt (`"#*@[\]^`{|}`) plus `$` (EOS terminator).
 * - Auto-wraps at 34 chars; every 2 lines start a new page with `\p` so text never overflows the box.
 */
export function sanitizeScriptText(raw: string, fallback: string): string {
  const scrub = (s: string) =>
    (s || '')
      .replace(/\r/g, '')
      .replace(/"/g, "'")
      .replace(/[^\x20-\x7e\n]/g, '')
      .replace(/[#*@[\]\\^`{|}$]/g, '')
      .trim();
  const clean = scrub(raw) || scrub(fallback) || '...';
  const lines = clean
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .flatMap((l) => wrapLine(l))
    .slice(0, 8);
  return lines
    .map((l, idx) => {
      const isLast = idx === lines.length - 1;
      const sep = isLast ? '$' : idx % 2 === 0 ? '\\n' : '\\p';
      return `\t.string "${l}${sep}"`;
    })
    .join('\n');
}

/**
 * Generates clean, 100% ARM-GCC / pokeemerald-expansion compatible global EventScripts
 * for `EventScript_StudioCustomItem_1..16` (always starting with `lockall` and ending
 * cleanly with `releaseall` + `end` so Bag menu AND registered SELECT button both work!).
 */
export function generateCustomItemScript(params: CustomItemScriptPresetParams): string {
  const { slot, kind } = params;
  const label = `EventScript_StudioCustomItem_${slot}`;
  const textLabel = `Text_StudioCustomItem_${slot}_Msg`;

  if (kind === 'pocket_heal') {
    const txt = sanitizeScriptText(
      params.message || 'Your party was fully\nhealed and restored!',
      'Your party was fully\nhealed and restored!'
    );
    return [
      `${label}::`,
      `\tlockall`,
      `\tplayfanfare MUS_HEAL`,
      `\twaitfanfare`,
      `\tspecial HealPlayerParty`,
      `\tmsgbox ${textLabel}, MSGBOX_DEFAULT`,
      `\treleaseall`,
      `\tend`,
      ``,
      `${textLabel}:`,
      txt,
    ].join('\n');
  }

  if (kind === 'pocket_pc') {
    return [
      `${label}::`,
      `\tlockall`,
      `\tgoto EventScript_AccessPokemonBoxLink`,
    ].join('\n');
  }

  if (kind === 'pocket_mart') {
    const martLabel = `Mart_StudioCustomItem_${slot}`;
    const DEFAULT_MART = ['ITEM_POKE_BALL', 'ITEM_GREAT_BALL', 'ITEM_ULTRA_BALL', 'ITEM_POTION', 'ITEM_RARE_CANDY'];
    let items = (params.martItems || DEFAULT_MART)
      .filter((m) => /^ITEM_[A-Z0-9_]+$/.test(m) && m !== 'ITEM_NONE')
      .filter((m, i, arr) => arr.indexOf(m) === i)
      .slice(0, 16);
    if (items.length === 0) items = DEFAULT_MART;
    const txt = sanitizeScriptText(
      params.message || 'Welcome to the Portable\nPocket Mart!',
      'Welcome to the Portable\nPocket Mart!'
    );
    return [
      `${label}::`,
      `\tlockall`,
      `\tmessage ${textLabel}`,
      `\twaitmessage`,
      `\tpokemart ${martLabel}`,
      `\treleaseall`,
      `\tend`,
      ``,
      `\t.align 2`,
      `${martLabel}:`,
      ...items.map((m) => `\t.2byte ${m}`),
      `\tpokemartlistend`,
      ``,
      `${textLabel}:`,
      txt,
    ].join('\n');
  }

  if (kind === 'warp_stone') {
    const mapId = /^MAP_[A-Z0-9_]+$/.test(params.warpMapId || '')
      ? params.warpMapId!
      : 'MAP_LITTLEROOT_TOWN';
    const wx = Math.max(0, Math.min(255, Math.round(params.warpX ?? 7)));
    const wy = Math.max(0, Math.min(255, Math.round(params.warpY ?? 10)));
    const txt = sanitizeScriptText(
      params.message || 'Warping with the\nTeleport Stone...',
      'Warping with the\nTeleport Stone...'
    );
    return [
      `${label}::`,
      `\tlockall`,
      `\tmsgbox ${textLabel}, MSGBOX_DEFAULT`,
      `\tclosemessage`,
      `\tplayse SE_WARP_IN`,
      `\twarp ${mapId}, ${wx}, ${wy}`,
      `\twaitstate`,
      `\treleaseall`,
      `\tend`,
      ``,
      `${textLabel}:`,
      txt,
    ].join('\n');
  }

  if (kind === 'gift_mon') {
    const sp = /^SPECIES_[A-Z0-9_]+$/.test(params.speciesMacro || '')
      ? params.speciesMacro!
      : 'SPECIES_PIKACHU';
    const lvl = Math.max(1, Math.min(100, Math.round(params.monLevel ?? 5)));
    const txt = sanitizeScriptText(
      params.message || 'A Pokemon appeared\nfrom the special item!',
      'A Pokemon appeared\nfrom the special item!'
    );
    return [
      `${label}::`,
      `\tlockall`,
      `\tgivemon ${sp}, ${lvl}`,
      `\tplayfanfare MUS_OBTAIN_ITEM`,
      `\twaitfanfare`,
      `\tmsgbox ${textLabel}, MSGBOX_DEFAULT`,
      `\treleaseall`,
      `\tend`,
      ``,
      `${textLabel}:`,
      txt,
    ].join('\n');
  }

  // weather_orb
  const weather = /^WEATHER_[A-Z0-9_]+$/.test(params.weatherMacro || '')
    ? params.weatherMacro!
    : 'WEATHER_RAIN';
  const txt = sanitizeScriptText(
    params.message || 'The surrounding weather\nshifted dramatically!',
    'The surrounding weather\nshifted dramatically!'
  );
  return [
    `${label}::`,
    `\tlockall`,
    `\tplayse SE_M_RAIN_DANCE`,
    `\tsetweather ${weather}`,
    `\tdoweather`,
    `\tmsgbox ${textLabel}, MSGBOX_DEFAULT`,
    `\treleaseall`,
    `\tend`,
    ``,
    `${textLabel}:`,
    txt,
  ].join('\n');
}

// Standard Pokémon Emerald (Gen 3 English) character table for reading live ROM item names/descriptions
const GBA_CHARMAP: Record<number, string> = {
  0x00: ' ',
  0x1b: 'é',
  0x53: 'PK',
  0x54: 'MN',
  0xa1: '0', 0xa2: '1', 0xa3: '2', 0xa4: '3', 0xa5: '4',
  0xa6: '5', 0xa7: '6', 0xa8: '7', 0xa9: '8', 0xaa: '9',
  0xab: '!', 0xac: '?', 0xad: '.', 0xae: '-', 0xb0: '...',
  0xb1: '"', 0xb2: '"', 0xb3: "'", 0xb4: "'", 0xb5: 'M', 0xb6: 'F',
  0xb8: ',', 0xba: '/',
  0xbb: 'A', 0xbc: 'B', 0xbd: 'C', 0xbe: 'D', 0xbf: 'E', 0xc0: 'F',
  0xc1: 'G', 0xc2: 'H', 0xc3: 'I', 0xc4: 'J', 0xc5: 'K', 0xc6: 'L',
  0xc7: 'M', 0xc8: 'N', 0xc9: 'O', 0xca: 'P', 0xcb: 'Q', 0xcc: 'R',
  0xcd: 'S', 0xce: 'T', 0xcf: 'U', 0xd0: 'V', 0xd1: 'W', 0xd2: 'X',
  0xd3: 'Y', 0xd4: 'Z',
  0xd5: 'a', 0xd6: 'b', 0xd7: 'c', 0xd8: 'd', 0xd9: 'e', 0xda: 'f',
  0xdb: 'g', 0xdc: 'h', 0xdd: 'i', 0xde: 'j', 0xdf: 'k', 0xe0: 'l',
  0xe1: 'm', 0xe2: 'n', 0xe3: 'o', 0xe4: 'p', 0xe5: 'q', 0xe6: 'r',
  0xe7: 's', 0xe8: 't', 0xe9: 'u', 0xea: 'v', 0xeb: 'w', 0xec: 'x',
  0xed: 'y', 0xee: 'z',
  0xfe: '\n',
  0xfa: '\n',
  0xfb: '\n',
};

export function decodeGbaString(rom: Uint8Array, offset: number, maxLen = 128): string {
  if (offset < 0 || offset >= rom.length) return '';
  let out = '';
  const limit = Math.min(rom.length, offset + maxLen);
  for (let i = offset; i < limit; i++) {
    const b = rom[i];
    if (b === 0xff) break; // EOS
    if (b === 0xfc) {
      i += 2; // Skip control code
      continue;
    }
    if (b === 0xfd) {
      i += 1; // Skip placeholder var
      continue;
    }
    out += GBA_CHARMAP[b] ?? '';
  }
  return out;
}
