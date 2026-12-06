import type { RhhManifest } from './types';

export type MusicCategory =
  | 'town'
  | 'route'
  | 'dungeon'
  | 'indoor'
  | 'story'
  | 'frontier'
  | 'battle'
  | 'frlg'
  | 'other';

export interface MusicCatalogOption {
  id: number;
  macro: string;
  cn: string;
  category: MusicCategory;
}

export const MUSIC_CATEGORY_LABELS: Record<MusicCategory | 'all', string> = {
  all: '全部',
  town: '城镇',
  route: '道路/野外',
  dungeon: '洞窟/迷宫',
  indoor: '室内/设施',
  story: '剧情/神兽',
  frontier: '开拓区',
  battle: '对战',
  frlg: '火红叶绿',
  other: '其他/静音',
};

/**
 * Exact verified MUS_* IDs from pokeemerald-expansion `include/constants/songs.h`.
 * Covers all Emerald + FireRed/LeafGreen map BGM & battle tracks so BGM selection
 * works immediately even on previously cached base ROM manifests.
 */
export const BUILTIN_RHH_MUSIC_CATALOG: readonly MusicCatalogOption[] = [
  { id: 0, macro: 'MUS_DUMMY', cn: '静音 / 无音乐', category: 'other' },
  // 丰缘城镇
  { id: 405, macro: 'MUS_LITTLEROOT', cn: '未白镇', category: 'town' },
  { id: 363, macro: 'MUS_OLDALE', cn: '古辰镇 / 釜炎镇', category: 'town' },
  { id: 362, macro: 'MUS_PETALBURG', cn: '橙华市', category: 'town' },
  { id: 399, macro: 'MUS_RUSTBORO', cn: '卡那兹市 / 紫堇市 / 绿岭市', category: 'town' },
  { id: 427, macro: 'MUS_DEWFORD', cn: '武斗镇', category: 'town' },
  { id: 433, macro: 'MUS_SLATEPORT', cn: '凯那市', category: 'town' },
  { id: 398, macro: 'MUS_VERDANTURF', cn: '绿荫镇', category: 'town' },
  { id: 437, macro: 'MUS_FALLARBOR', cn: '秋叶镇', category: 'town' },
  { id: 382, macro: 'MUS_FORTREE', cn: '茵郁市', category: 'town' },
  { id: 408, macro: 'MUS_LILYCOVE', cn: '水静市 / 暮水镇', category: 'town' },
  { id: 445, macro: 'MUS_SOOTOPOLIS', cn: '琉璃市', category: 'town' },
  { id: 422, macro: 'MUS_EVER_GRANDE', cn: '彩幽市 / 宝可梦联盟', category: 'town' },
  // 丰缘道路与野外
  { id: 359, macro: 'MUS_ROUTE101', cn: '101号道路（102/103）', category: 'route' },
  { id: 401, macro: 'MUS_ROUTE104', cn: '104号道路（105~109）', category: 'route' },
  { id: 360, macro: 'MUS_ROUTE110', cn: '110号道路（111/112/114/117）', category: 'route' },
  { id: 418, macro: 'MUS_ROUTE113', cn: '113号道路（火山灰）', category: 'route' },
  { id: 402, macro: 'MUS_ROUTE119', cn: '119号道路（123）', category: 'route' },
  { id: 361, macro: 'MUS_ROUTE120', cn: '120号道路（121/124~128）', category: 'route' },
  { id: 374, macro: 'MUS_ROUTE122', cn: '122号水路（海洋）', category: 'route' },
  { id: 0x7fff, macro: 'MUS_ROUTE118', cn: '118号道路（分区动态音乐）', category: 'route' },
  { id: 409, macro: 'MUS_DESERT', cn: '111号沙漠', category: 'route' },
  { id: 365, macro: 'MUS_SURF', cn: '冲浪海面', category: 'route' },
  { id: 411, macro: 'MUS_UNDERWATER', cn: '海底潜水', category: 'route' },
  { id: 403, macro: 'MUS_CYCLING', cn: '自行车骑行', category: 'route' },
  { id: 431, macro: 'MUS_SAILING', cn: '乘船出海', category: 'route' },
  { id: 428, macro: 'MUS_SAFARI_ZONE', cn: '狩猎地带', category: 'route' },
  // 洞窟与迷宫
  { id: 366, macro: 'MUS_PETALBURG_WOODS', cn: '橙华森林 / 石之洞窟 / 热焰小径', category: 'dungeon' },
  { id: 406, macro: 'MUS_MT_CHIMNEY', cn: '烟囱山 / 流星瀑布 / 浅滩洞穴', category: 'dungeon' },
  { id: 381, macro: 'MUS_ABANDONED_SHIP', cn: '被遗弃的船', category: 'dungeon' },
  { id: 430, macro: 'MUS_AQUA_MAGMA_HIDEOUT', cn: '水舰队 / 火岩队基地', category: 'dungeon' },
  { id: 432, macro: 'MUS_MT_PYRE', cn: '送神山（内部）', category: 'dungeon' },
  { id: 434, macro: 'MUS_MT_PYRE_EXTERIOR', cn: '送神山（山顶外部）', category: 'dungeon' },
  { id: 386, macro: 'MUS_CAVE_OF_ORIGIN', cn: '觉醒祠堂 / 天空之柱', category: 'dungeon' },
  { id: 438, macro: 'MUS_SEALED_CHAMBER', cn: '布告石室（三神柱遗迹）', category: 'dungeon' },
  { id: 429, macro: 'MUS_VICTORY_ROAD', cn: '冠军之路', category: 'dungeon' },
  { id: 448, macro: 'MUS_TRICK_HOUSE', cn: '戏法屋', category: 'dungeon' },
  // 室内与设施
  { id: 400, macro: 'MUS_POKE_CENTER', cn: '宝可梦中心', category: 'indoor' },
  { id: 404, macro: 'MUS_POKE_MART', cn: '友好商店', category: 'indoor' },
  { id: 364, macro: 'MUS_GYM', cn: '宝可梦道馆', category: 'indoor' },
  { id: 383, macro: 'MUS_BIRCH_LAB', cn: '小田卷博士研究所', category: 'indoor' },
  { id: 435, macro: 'MUS_SCHOOL', cn: '训练家学校', category: 'indoor' },
  { id: 375, macro: 'MUS_OCEANIC_MUSEUM', cn: '海洋博物馆 / 太空中心', category: 'indoor' },
  { id: 373, macro: 'MUS_LILYCOVE_MUSEUM', cn: '水静美术馆', category: 'indoor' },
  { id: 426, macro: 'MUS_GAME_CORNER', cn: '紫堇游戏城', category: 'indoor' },
  { id: 425, macro: 'MUS_CABLE_CAR', cn: '烟囱山缆车', category: 'indoor' },
  { id: 452, macro: 'MUS_CONTEST_LOBBY', cn: '华丽大赛大厅', category: 'indoor' },
  { id: 440, macro: 'MUS_CONTEST', cn: '华丽大赛舞台', category: 'indoor' },
  { id: 447, macro: 'MUS_HALL_OF_FAME_ROOM', cn: '冠军殿堂房间', category: 'indoor' },
  { id: 436, macro: 'MUS_HALL_OF_FAME', cn: '登录名人堂', category: 'indoor' },
  // 剧情与神兽氛围
  { id: 443, macro: 'MUS_ABNORMAL_WEATHER', cn: '异常天气（暴雨 / 盖欧卡）', category: 'story' },
  { id: 444, macro: 'MUS_WEATHER_GROUDON', cn: '大日照（固拉多）', category: 'story' },
  { id: 388, macro: 'MUS_AWAKEN_LEGEND', cn: '超古代神兽苏醒', category: 'story' },
  { id: 464, macro: 'MUS_RAYQUAZA_APPEARS', cn: '烈空坐降临', category: 'story' },
  { id: 410, macro: 'MUS_HELP', cn: '博士遇险求救', category: 'story' },
  { id: 420, macro: 'MUS_FOLLOW_ME', cn: '跟我来（带路）', category: 'story' },
  { id: 413, macro: 'MUS_TITLE', cn: '绿宝石标题画面', category: 'story' },
  { id: 414, macro: 'MUS_INTRO', cn: '绿宝石开场动画', category: 'story' },
  { id: 455, macro: 'MUS_CREDITS', cn: '通关制作人员表', category: 'story' },
  { id: 456, macro: 'MUS_END', cn: '通关终幕 THE END', category: 'story' },
  // 对战开拓区
  { id: 457, macro: 'MUS_B_FRONTIER', cn: '对战开拓区（广场）', category: 'frontier' },
  { id: 465, macro: 'MUS_B_TOWER', cn: '对战塔（绿宝石）', category: 'frontier' },
  { id: 384, macro: 'MUS_B_TOWER_RS', cn: '对战塔（红蓝宝石）', category: 'frontier' },
  { id: 469, macro: 'MUS_B_FACTORY', cn: '对战工厂', category: 'frontier' },
  { id: 458, macro: 'MUS_B_ARENA', cn: '对战竞技场', category: 'frontier' },
  { id: 467, macro: 'MUS_B_DOME', cn: '对战巨蛋', category: 'frontier' },
  { id: 473, macro: 'MUS_B_DOME_LOBBY', cn: '对战巨蛋大厅', category: 'frontier' },
  { id: 468, macro: 'MUS_B_PIKE', cn: '对战水管', category: 'frontier' },
  { id: 463, macro: 'MUS_B_PALACE', cn: '对战宫殿', category: 'frontier' },
  { id: 461, macro: 'MUS_B_PYRAMID', cn: '对战金字塔', category: 'frontier' },
  { id: 462, macro: 'MUS_B_PYRAMID_TOP', cn: '对战金字塔顶层', category: 'frontier' },
  // 丰缘对战曲
  { id: 474, macro: 'MUS_VS_WILD', cn: '对战！野生宝可梦', category: 'battle' },
  { id: 476, macro: 'MUS_VS_TRAINER', cn: '对战！训练家', category: 'battle' },
  { id: 481, macro: 'MUS_VS_RIVAL', cn: '对战！劲敌（小遥/佑树）', category: 'battle' },
  { id: 477, macro: 'MUS_VS_GYM_LEADER', cn: '对战！道馆馆主', category: 'battle' },
  { id: 475, macro: 'MUS_VS_AQUA_MAGMA', cn: '对战！水舰队/火岩队', category: 'battle' },
  { id: 483, macro: 'MUS_VS_AQUA_MAGMA_LEADER', cn: '对战！赤焰松/水梧桐', category: 'battle' },
  { id: 482, macro: 'MUS_VS_ELITE_FOUR', cn: '对战！四天王', category: 'battle' },
  { id: 478, macro: 'MUS_VS_CHAMPION', cn: '对战！冠军', category: 'battle' },
  { id: 479, macro: 'MUS_VS_REGI', cn: '对战！三神柱', category: 'battle' },
  { id: 480, macro: 'MUS_VS_KYOGRE_GROUDON', cn: '对战！超古代神兽', category: 'battle' },
  { id: 470, macro: 'MUS_VS_RAYQUAZA', cn: '对战！烈空坐', category: 'battle' },
  { id: 471, macro: 'MUS_VS_FRONTIER_BRAIN', cn: '对战！开拓头脑', category: 'battle' },
  { id: 472, macro: 'MUS_VS_MEW', cn: '对战！梦幻', category: 'battle' },
  // 火红叶绿经典地图与神兽曲（RHH 内置！）
  { id: 512, macro: 'MUS_RG_PALLET', cn: '[FRLG] 真新镇', category: 'frlg' },
  { id: 557, macro: 'MUS_RG_SLOW_PALLET', cn: '[FRLG] 真新镇（舒缓版）', category: 'frlg' },
  { id: 526, macro: 'MUS_RG_PEWTER', cn: '[FRLG] 深灰市 / 常青市', category: 'frlg' },
  { id: 525, macro: 'MUS_RG_VERMILLION', cn: '[FRLG] 枯叶市', category: 'frlg' },
  { id: 521, macro: 'MUS_RG_CELADON', cn: '[FRLG] 玉虹市', category: 'frlg' },
  { id: 520, macro: 'MUS_RG_FUCHSIA', cn: '[FRLG] 浅红市 / 华蓝市', category: 'frlg' },
  { id: 492, macro: 'MUS_RG_LAVENDER', cn: '[FRLG] 紫苑镇', category: 'frlg' },
  { id: 491, macro: 'MUS_RG_CINNABAR', cn: '[FRLG] 红莲镇', category: 'frlg' },
  { id: 503, macro: 'MUS_RG_ROUTE1', cn: '[FRLG] 1号道路', category: 'frlg' },
  { id: 505, macro: 'MUS_RG_ROUTE3', cn: '[FRLG] 3号道路', category: 'frlg' },
  { id: 506, macro: 'MUS_RG_ROUTE11', cn: '[FRLG] 11号道路', category: 'frlg' },
  { id: 504, macro: 'MUS_RG_ROUTE24', cn: '[FRLG] 24号道路', category: 'frlg' },
  { id: 499, macro: 'MUS_RG_VIRIDIAN_FOREST', cn: '[FRLG] 常青森林', category: 'frlg' },
  { id: 500, macro: 'MUS_RG_MT_MOON', cn: '[FRLG] 月见山', category: 'frlg' },
  { id: 518, macro: 'MUS_RG_POKE_TOWER', cn: '[FRLG] 宝可梦塔', category: 'frlg' },
  { id: 486, macro: 'MUS_RG_ROCKET_HIDEOUT', cn: '[FRLG] 火箭队游戏城基地', category: 'frlg' },
  { id: 519, macro: 'MUS_RG_SILPH', cn: '[FRLG] 西尔佛公司', category: 'frlg' },
  { id: 501, macro: 'MUS_RG_POKE_MANSION', cn: '[FRLG] 宝可梦屋', category: 'frlg' },
  { id: 516, macro: 'MUS_RG_SS_ANNE', cn: '[FRLG] 圣特安努号', category: 'frlg' },
  { id: 507, macro: 'MUS_RG_VICTORY_ROAD', cn: '[FRLG] 冠军之路 / 石英高原', category: 'frlg' },
  { id: 513, macro: 'MUS_RG_OAK_LAB', cn: '[FRLG] 大木研究所', category: 'frlg' },
  { id: 515, macro: 'MUS_RG_POKE_CENTER', cn: '[FRLG] 宝可梦中心', category: 'frlg' },
  { id: 487, macro: 'MUS_RG_GYM', cn: '[FRLG] 道馆', category: 'frlg' },
  { id: 485, macro: 'MUS_RG_GAME_CORNER', cn: '[FRLG] 游戏城', category: 'frlg' },
  { id: 547, macro: 'MUS_RG_SEVII_123', cn: '[FRLG] 七之岛（1~3岛）', category: 'frlg' },
  { id: 548, macro: 'MUS_RG_SEVII_45', cn: '[FRLG] 七之岛（4~5岛）', category: 'frlg' },
  { id: 549, macro: 'MUS_RG_SEVII_67', cn: '[FRLG] 七之岛（6~7岛）', category: 'frlg' },
  { id: 545, macro: 'MUS_RG_SEVII_ROUTE', cn: '[FRLG] 七之岛道路', category: 'frlg' },
  { id: 543, macro: 'MUS_RG_SEVII_CAVE', cn: '[FRLG] 七之岛洞窟', category: 'frlg' },
  { id: 546, macro: 'MUS_RG_SEVII_DUNGEON', cn: '[FRLG] 七之岛遗迹', category: 'frlg' },
  { id: 551, macro: 'MUS_RG_VS_DEOXYS', cn: '[FRLG] 对战！代欧奇希斯', category: 'frlg' },
  { id: 552, macro: 'MUS_RG_VS_MEWTWO', cn: '[FRLG] 对战！超梦', category: 'frlg' },
  { id: 553, macro: 'MUS_RG_VS_LEGEND', cn: '[FRLG] 对战！传说宝可梦', category: 'frlg' },
  { id: 511, macro: 'MUS_RG_VS_CHAMPION', cn: '[FRLG] 对战！冠军（青绿）', category: 'frlg' },
  { id: 508, macro: 'MUS_RG_VS_GYM_LEADER', cn: '[FRLG] 对战！道馆馆主', category: 'frlg' },
  { id: 509, macro: 'MUS_RG_VS_TRAINER', cn: '[FRLG] 对战！训练家', category: 'frlg' },
  { id: 510, macro: 'MUS_RG_VS_WILD', cn: '[FRLG] 对战！野生宝可梦', category: 'frlg' },
  { id: 556, macro: 'MUS_RG_TRAINER_TOWER', cn: '[FRLG] 训练家之塔', category: 'frlg' },
  { id: 539, macro: 'MUS_RG_UNION_ROOM', cn: '[FRLG] 联盟交谊厅', category: 'frlg' },
  { id: 541, macro: 'MUS_RG_MYSTERY_GIFT', cn: '[FRLG] 神秘礼物', category: 'frlg' },
  // 额外金银测试曲与经典过场
  { id: 350, macro: 'MUS_LITTLEROOT_TEST', cn: '未白镇（测试版）', category: 'other' },
  { id: 351, macro: 'MUS_GSC_ROUTE38', cn: '[GSC] 38号道路', category: 'other' },
  { id: 357, macro: 'MUS_GSC_PEWTER', cn: '[GSC] 深灰市', category: 'other' },
  { id: 358, macro: 'MUS_C_VS_LEGEND_BEAST', cn: '[GSC] 对战！水君/三圣兽', category: 'other' },
  { id: 377, macro: 'MUS_EVOLUTION', cn: '进化音乐', category: 'other' },
  { id: 392, macro: 'MUS_ROULETTE', cn: '轮盘游戏', category: 'other' },
  { id: 415, macro: 'MUS_ENCOUNTER_MAY', cn: '遭遇！小遥', category: 'other' },
  { id: 421, macro: 'MUS_ENCOUNTER_BRENDAN', cn: '遭遇！佑树', category: 'other' },
  { id: 454, macro: 'MUS_ENCOUNTER_CHAMPION', cn: '遭遇！冠军', category: 'other' },
  { id: 450, macro: 'MUS_ENCOUNTER_ELITE_FOUR', cn: '遭遇！四天王', category: 'other' },
  { id: 419, macro: 'MUS_ENCOUNTER_AQUA', cn: '遭遇！水舰队', category: 'other' },
  { id: 441, macro: 'MUS_ENCOUNTER_MAGMA', cn: '遭遇！火岩队', category: 'other' },
];

const BUILTIN_BY_ID = new Map<number, MusicCatalogOption>(
  BUILTIN_RHH_MUSIC_CATALOG.map((m) => [m.id, m])
);
const BUILTIN_BY_MACRO = new Map<string, MusicCatalogOption>(
  BUILTIN_RHH_MUSIC_CATALOG.map((m) => [m.macro, m])
);

function inferCategory(macro: string): MusicCategory {
  if (macro.startsWith('MUS_RG_')) return 'frlg';
  if (macro.startsWith('MUS_VS_')) return 'battle';
  if (macro.startsWith('MUS_B_')) return 'frontier';
  if (macro.startsWith('MUS_ROUTE')) return 'route';
  return 'other';
}

/**
 * Merges curated Chinese BGM entries with any extra `MUS_*` songs exported in
 * `manifest.constants.songs` (e.g. custom tracks added to `songs.h`).
 */
export function getMergedMusicOptions(manifest?: RhhManifest | null): MusicCatalogOption[] {
  const result: MusicCatalogOption[] = [...BUILTIN_RHH_MUSIC_CATALOG];
  const seenIds = new Set<number>(BUILTIN_RHH_MUSIC_CATALOG.map((m) => m.id));
  const extra = manifest?.constants?.songs;
  if (Array.isArray(extra)) {
    for (const s of extra) {
      if (!s || typeof s.id !== 'number' || !s.name || s.name === 'MUS_NONE') continue;
      if (seenIds.has(s.id)) continue;
      seenIds.add(s.id);
      const byMacro = BUILTIN_BY_MACRO.get(s.name);
      result.push({
        id: s.id,
        macro: s.name,
        cn: byMacro ? byMacro.cn : s.name.replace(/^MUS_/, ''),
        category: byMacro ? byMacro.category : inferCategory(s.name),
      });
    }
  }
  return result;
}

export function resolveMusicMacro(
  musicId: number,
  manifest?: RhhManifest | null
): string | undefined {
  const fromManifest = manifest?.constants?.songs?.find(
    (s) => s.id === musicId && s.name !== 'MUS_NONE'
  )?.name;
  if (fromManifest && /^MUS_[A-Z0-9_]+$/.test(fromManifest)) {
    return fromManifest;
  }
  const fromBuiltin = BUILTIN_BY_ID.get(musicId)?.macro;
  if (fromBuiltin) return fromBuiltin;
  return undefined;
}

export function getMusicCnLabel(
  musicId: number,
  manifest?: RhhManifest | null
): string {
  const builtin = BUILTIN_BY_ID.get(musicId);
  if (builtin) return `${builtin.cn} (${builtin.macro})`;
  const macro = resolveMusicMacro(musicId, manifest);
  if (macro) return `${macro} (#${musicId})`;
  return `曲目 #${musicId}`;
}
