import { sanitizeGbaDialogueLines } from './chineseCharmap';
import type {
  DecompScriptsBundle,
  EditableMapState,
  FlagsCatalogData,
  StudioItemConfigFlags,
} from './types';

export type StoryBlockKind =
  | 'camera_pan'
  | 'npc_approach'
  | 'yes_no_choice'
  | 'static_legendary'
  | 'badge_guard'
  | 'one_time_gift';

export type MoveDirection = 'up' | 'down' | 'left' | 'right';

export interface StoryBlockParams {
  kind: StoryBlockKind;
  mapName: string;
  scriptLabel: string;
  // Camera pan & NPC approach
  direction?: MoveDirection;
  steps?: number;
  npcLocalIdSymbol?: string;
  // Dialogue messages (supports full 4,006 Simplified Chinese + English)
  introText?: string;
  afterText?: string;
  yesText?: string;
  noText?: string;
  blockedText?: string;
  alreadyDoneText?: string;
  // Rewards / battle / flags
  itemMacro?: string;
  itemQty?: number;
  healOnYes?: boolean;
  speciesMacro?: string;
  level?: number;
  flagName?: string;
  badgeFlag?: string;
  // v7.0: Optional Dialogue Portrait Slot (1..24) & One-time Coord Event Variable
  portraitSlotId?: number; // 1..24 -> prepends setvar VAR_0x8004, N + special Studio_SetDialoguePortrait
  oneTimeCoordVar?: string; // e.g. VAR_UNUSED_0x404E or VAR_TEMP_0 -> appends setvar VAR, 1 before release so coord trigger won't loop
  // v7.1: Static Legendary / Rare Pokémon custom Shiny, Nature & IVs (uses native RHH `createmon`)
  staticShinyMode?: 'random' | 'always' | 'never';
  staticNature?: string; // 'random' or NATURE_*
  staticIvMode?: 'random' | '6v' | 'custom';
  staticIvs?: [
    number | null,
    number | null,
    number | null,
    number | null,
    number | null,
    number | null,
  ]; // [hp, atk, def, spa, spd, spe], null = random for that stat
}

export interface PokemonNatureOption {
  macro: string;
  cn: string;
  en: string;
  effect: string;
}

export const ALL_NATURES: PokemonNatureOption[] = [
  { macro: 'NATURE_HARDY', cn: '勤奋', en: 'Hardy', effect: '无增减' },
  { macro: 'NATURE_LONELY', cn: '怕寂寞', en: 'Lonely', effect: '+物攻 -物防' },
  { macro: 'NATURE_BRAVE', cn: '勇敢', en: 'Brave', effect: '+物攻 -速度' },
  { macro: 'NATURE_ADAMANT', cn: '固执', en: 'Adamant', effect: '+物攻 -特攻' },
  { macro: 'NATURE_NAUGHTY', cn: '顽皮', en: 'Naughty', effect: '+物攻 -特防' },
  { macro: 'NATURE_BOLD', cn: '大胆', en: 'Bold', effect: '+物防 -物攻' },
  { macro: 'NATURE_DOCILE', cn: '坦率', en: 'Docile', effect: '无增减' },
  { macro: 'NATURE_RELAXED', cn: '悠闲', en: 'Relaxed', effect: '+物防 -速度' },
  { macro: 'NATURE_IMPISH', cn: '淘气', en: 'Impish', effect: '+物防 -特攻' },
  { macro: 'NATURE_LAX', cn: '乐天', en: 'Lax', effect: '+物防 -特防' },
  { macro: 'NATURE_TIMID', cn: '胆小', en: 'Timid', effect: '+速度 -物攻' },
  { macro: 'NATURE_HASTY', cn: '急躁', en: 'Hasty', effect: '+速度 -物防' },
  { macro: 'NATURE_SERIOUS', cn: '认真', en: 'Serious', effect: '无增减' },
  { macro: 'NATURE_JOLLY', cn: '爽朗', en: 'Jolly', effect: '+速度 -特攻' },
  { macro: 'NATURE_NAIVE', cn: '天真', en: 'Naive', effect: '+速度 -特防' },
  { macro: 'NATURE_MODEST', cn: '内敛', en: 'Modest', effect: '+特攻 -物攻' },
  { macro: 'NATURE_MILD', cn: '慢吞吞', en: 'Mild', effect: '+特攻 -物防' },
  { macro: 'NATURE_QUIET', cn: '冷静', en: 'Quiet', effect: '+特攻 -速度' },
  { macro: 'NATURE_BASHFUL', cn: '害羞', en: 'Bashful', effect: '无增减' },
  { macro: 'NATURE_RASH', cn: '马虎', en: 'Rash', effect: '+特攻 -特防' },
  { macro: 'NATURE_CALM', cn: '温和', en: 'Calm', effect: '+特防 -物攻' },
  { macro: 'NATURE_GENTLE', cn: '温顺', en: 'Gentle', effect: '+特防 -物防' },
  { macro: 'NATURE_SASSY', cn: '自大', en: 'Sassy', effect: '+特防 -速度' },
  { macro: 'NATURE_CAREFUL', cn: '慎重', en: 'Careful', effect: '+特防 -特攻' },
  { macro: 'NATURE_QUIRKY', cn: '浮躁', en: 'Quirky', effect: '无增减' },
];

export interface SafeCoordTriggerVar {
  name: string;
  id: number;
  persistent: boolean;
  label: string;
}

export const SAFE_COORD_TRIGGER_VARS: SafeCoordTriggerVar[] = [
  { name: 'VAR_UNUSED_0x404E', id: 0x404e, persistent: true, label: '永久单次变量 #1 (0x404E)' },
  { name: 'VAR_UNUSED_0x4083', id: 0x4083, persistent: true, label: '永久单次变量 #2 (0x4083)' },
  { name: 'VAR_UNUSED_0x408B', id: 0x408b, persistent: true, label: '永久单次变量 #3 (0x408B)' },
  { name: 'VAR_UNUSED_0x4091', id: 0x4091, persistent: true, label: '永久单次变量 #4 (0x4091)' },
  { name: 'VAR_UNUSED_0x409B', id: 0x409b, persistent: true, label: '永久单次变量 #5 (0x409B)' },
  { name: 'VAR_UNUSED_0x409D', id: 0x409d, persistent: true, label: '永久单次变量 #6 (0x409D)' },
  { name: 'VAR_UNUSED_0x40A1', id: 0x40a1, persistent: true, label: '永久单次变量 #7 (0x40A1)' },
  { name: 'VAR_UNUSED_0x40A8', id: 0x40a8, persistent: true, label: '永久单次变量 #8 (0x40A8)' },
  { name: 'VAR_UNUSED_0x40B8', id: 0x40b8, persistent: true, label: '永久单次变量 #9 (0x40B8)' },
  { name: 'VAR_UNUSED_0x40BB', id: 0x40bb, persistent: true, label: '永久单次变量 #10 (0x40BB)' },
  { name: 'VAR_UNUSED_0x40DB', id: 0x40db, persistent: true, label: '永久单次变量 #11 (0x40DB)' },
  { name: 'VAR_UNUSED_0x40DC', id: 0x40dc, persistent: true, label: '永久单次变量 #12 (0x40DC)' },
  { name: 'VAR_UNUSED_0x40E5', id: 0x40e5, persistent: true, label: '永久单次变量 #13 (0x40E5)' },
  { name: 'VAR_UNUSED_0x40F7', id: 0x40f7, persistent: true, label: '永久单次变量 #14 (0x40F7)' },
  { name: 'VAR_UNUSED_0x40F8', id: 0x40f8, persistent: true, label: '永久单次变量 #15 (0x40F8)' },
  { name: 'VAR_UNUSED_0x40F9', id: 0x40f9, persistent: true, label: '永久单次变量 #16 (0x40F9)' },
  { name: 'VAR_UNUSED_0x40FA', id: 0x40fa, persistent: true, label: '永久单次变量 #17 (0x40FA)' },
  { name: 'VAR_UNUSED_0x40FB', id: 0x40fb, persistent: true, label: '永久单次变量 #18 (0x40FB)' },
  { name: 'VAR_UNUSED_0x40FC', id: 0x40fc, persistent: true, label: '永久单次变量 #19 (0x40FC)' },
  { name: 'VAR_UNUSED_0x40FD', id: 0x40fd, persistent: true, label: '永久单次变量 #20 (0x40FD)' },
  { name: 'VAR_UNUSED_0x40FE', id: 0x40fe, persistent: true, label: '永久单次变量 #21 (0x40FE)' },
  { name: 'VAR_UNUSED_0x40FF', id: 0x40ff, persistent: true, label: '永久单次变量 #22 (0x40FF)' },
  { name: 'VAR_TEMP_0', id: 0x4000, persistent: false, label: '临时变量 0（每次重新进图可再触发）' },
  { name: 'VAR_TEMP_1', id: 0x4001, persistent: false, label: '临时变量 1（每次重新进图可再触发）' },
  { name: 'VAR_TEMP_2', id: 0x4002, persistent: false, label: '临时变量 2（每次重新进图可再触发）' },
  { name: 'VAR_TEMP_3', id: 0x4003, persistent: false, label: '临时变量 3（每次重新进图可再触发）' },
];

export function pickNextAvailableCoordVar(args: {
  decompScripts: DecompScriptsBundle | null;
  modifiedMaps: Iterable<EditableMapState>;
  persistent: boolean;
}): SafeCoordTriggerVar {
  const used = new Set<string>();
  const usedIds = new Set<number>();
  const varRe = /\b(VAR_UNUSED_0x[0-9A-Fa-f]+|VAR_TEMP_[0-9A-F])\b/g;

  for (const map of args.modifiedMaps) {
    for (const ce of map.coordEvents) {
      if (ce.varSymbol) used.add(ce.varSymbol);
      if (ce.triggerVar) usedIds.add(ce.triggerVar);
    }
    if (map.scriptsInc) {
      let m: RegExpExecArray | null;
      varRe.lastIndex = 0;
      while ((m = varRe.exec(map.scriptsInc)) !== null) used.add(m[1]);
    }
  }
  if (args.decompScripts) {
    for (const entry of Object.values(args.decompScripts)) {
      if (Array.isArray(entry.coordEventsMeta)) {
        for (const ce of entry.coordEventsMeta) {
          if (ce.varSymbol) used.add(ce.varSymbol);
        }
      }
      if (entry.scriptsInc) {
        let m: RegExpExecArray | null;
        varRe.lastIndex = 0;
        while ((m = varRe.exec(entry.scriptsInc)) !== null) used.add(m[1]);
      }
    }
  }

  const pool = SAFE_COORD_TRIGGER_VARS.filter((v) => v.persistent === args.persistent);
  return pool.find((v) => !used.has(v.name) && !usedIds.has(v.id)) || pool[0];
}

export interface FlagUsageSite {
  source: string; // e.g. "地图 LittlerootTown 脚本" or "系统配置"
  detail: string;
}

export interface FlagAuditResult {
  usedFlags: { name: string; id: number; sites: FlagUsageSite[]; isConflict: boolean }[];
  availableFlags: { name: string; id: number; daily?: boolean }[];
  conflictCount: number;
  nextRecommendedFlag: string;
}

const WALK_CMD: Record<MoveDirection, string> = {
  up: 'walk_up',
  down: 'walk_down',
  left: 'walk_left',
  right: 'walk_right',
};

const REVERSE_DIR: Record<MoveDirection, MoveDirection> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
};

const FACE_CMD: Record<MoveDirection, string> = {
  up: 'face_up',
  down: 'face_down',
  left: 'face_left',
  right: 'face_right',
};

function cleanLabel(raw: string, fallback: string): string {
  const c = (raw || '').replace(/[^A-Za-z0-9_]/g, '');
  return c && /^[A-Za-z_]/.test(c) ? c : fallback;
}

function cleanMacro(raw: string | undefined, prefix: string, fallback: string): string {
  const c = (raw || '').trim();
  return new RegExp(`^${prefix}[A-Za-z0-9_]+$`).test(c) ? c : fallback;
}

/**
 * Generates clean, zero-syntax-error RHH pokeemerald-expansion EventScript blocks
 * with full 4,006 Simplified Chinese support, optional borderless dialogue portrait binding,
 * optional one-time coord trigger variable latch, and auto-wrapped `\n` / `\p` pagination.
 */
export function generateStoryScriptBlock(params: StoryBlockParams): string {
  const mapPrefix = cleanLabel(params.mapName || 'CustomMap', 'CustomMap');
  const label = cleanLabel(params.scriptLabel, `${mapPrefix}_EventScript_StoryBlock`);
  const dir: MoveDirection = params.direction || 'up';
  const revDir: MoveDirection = REVERSE_DIR[dir];
  const steps = Math.max(1, Math.min(16, Math.round(params.steps ?? 4)));
  const flag = cleanMacro(params.flagName, 'FLAG_', 'FLAG_UNUSED_0x020');
  const badgeFlag = cleanMacro(params.badgeFlag, 'FLAG_', 'FLAG_BADGE01_GET');
  const itemMacro = cleanMacro(params.itemMacro, 'ITEM_', 'ITEM_RARE_CANDY');
  const itemQty = Math.max(1, Math.min(99, Math.round(params.itemQty ?? 1)));
  const speciesMacro = cleanMacro(params.speciesMacro, 'SPECIES_', 'SPECIES_RAYQUAZA');
  const level = Math.max(1, Math.min(100, Math.round(params.level ?? 50)));
  const rawNpcSym = (params.npcLocalIdSymbol || '').trim();
  const npcSym = /^\d+$/.test(rawNpcSym)
    ? rawNpcSym
    : cleanLabel(rawNpcSym, 'VAR_LAST_TALKED');

  const portraitLines: string[] =
    typeof params.portraitSlotId === 'number' &&
    Number.isInteger(params.portraitSlotId) &&
    params.portraitSlotId >= 1 &&
    params.portraitSlotId <= 24
      ? [`\tsetvar VAR_0x8004, ${params.portraitSlotId}`, `\tspecial Studio_SetDialoguePortrait`]
      : [];

  const coordVarClean =
    params.oneTimeCoordVar && /^VAR_[A-Za-z0-9_]+$/.test(params.oneTimeCoordVar.trim())
      ? params.oneTimeCoordVar.trim()
      : null;
  const coordDoneLines: string[] = coordVarClean ? [`\tsetvar ${coordVarClean}, 1`] : [];

  if (params.kind === 'camera_pan') {
    const intro = sanitizeGbaDialogueLines(
      params.introText || '看那边！前面好像发生了什么特别的事情！',
      '看那边！前面好像发生了什么特别的事情！'
    );
    const after = sanitizeGbaDialogueLines(
      params.afterText || '那里的风景真壮观，我们快去看看吧！',
      '那里的风景真壮观，我们快去看看吧！'
    );
    const outSteps = Array.from({ length: steps }, () => `\t${WALK_CMD[dir]}`);
    const backSteps = Array.from({ length: steps }, () => `\t${WALK_CMD[revDir]}`);
    return [
      `${label}::`,
      `\tlockall`,
      ...(coordVarClean ? [] : [`\tfaceplayer`]),
      ...portraitLines,
      `\tmsgbox ${label}_Text_Intro, MSGBOX_DEFAULT`,
      `\tclosemessage`,
      `\tspecial SpawnCameraObject`,
      `\tapplymovement LOCALID_CAMERA, ${label}_Mov_CamOut`,
      `\twaitmovement 0`,
      `\tdelay 45`,
      `\tapplymovement LOCALID_CAMERA, ${label}_Mov_CamBack`,
      `\twaitmovement 0`,
      `\tspecial RemoveCameraObject`,
      `\tmsgbox ${label}_Text_After, MSGBOX_DEFAULT`,
      ...coordDoneLines,
      `\treleaseall`,
      `\tend`,
      ``,
      `${label}_Mov_CamOut:`,
      ...outSteps,
      `\tstep_end`,
      ``,
      `${label}_Mov_CamBack:`,
      ...backSteps,
      `\tstep_end`,
      ``,
      `${label}_Text_Intro:`,
      intro,
      ``,
      `${label}_Text_After:`,
      after,
    ].join('\n');
  }

  if (params.kind === 'npc_approach') {
    const intro = sanitizeGbaDialogueLines(
      params.introText || '等一下！我正到处找你呢！',
      '等一下！我正到处找你呢！'
    );
    const walkLines = Array.from({ length: steps }, () => `\t${WALK_CMD[dir]}`);
    const backLines = Array.from({ length: steps }, () => `\t${WALK_CMD[revDir]}`);
    return [
      `${label}::`,
      `\tlockall`,
      `\tplayse SE_PIN`,
      `\tapplymovement ${npcSym}, ${label}_Mov_Exclaim`,
      `\twaitmovement 0`,
      `\tdelay 24`,
      `\tapplymovement ${npcSym}, ${label}_Mov_Approach`,
      `\twaitmovement 0`,
      ...portraitLines,
      `\tmsgbox ${label}_Text_Intro, MSGBOX_DEFAULT`,
      `\tclosemessage`,
      `\tapplymovement ${npcSym}, ${label}_Mov_Return`,
      `\twaitmovement 0`,
      ...coordDoneLines,
      `\treleaseall`,
      `\tend`,
      ``,
      `${label}_Mov_Exclaim:`,
      `\temote_exclamation_mark`,
      `\tstep_end`,
      ``,
      `${label}_Mov_Approach:`,
      ...walkLines,
      `\tstep_end`,
      ``,
      `${label}_Mov_Return:`,
      ...backLines,
      `\t${FACE_CMD[dir]}`,
      `\tstep_end`,
      ``,
      `${label}_Text_Intro:`,
      intro,
    ].join('\n');
  }

  if (params.kind === 'yes_no_choice') {
    const intro = sanitizeGbaDialogueLines(
      params.introText || '你需要我帮你恢复全队体力并领取补给吗？',
      '你需要我帮你恢复全队体力并领取补给吗？'
    );
    const yesMsg = sanitizeGbaDialogueLines(
      params.yesText || '太好了！愿你的冒险一路顺风！',
      '太好了！愿你的冒险一路顺风！'
    );
    const noMsg = sanitizeGbaDialogueLines(
      params.noText || '没关系，随时需要再回来找我吧！',
      '没关系，随时需要再回来找我吧！'
    );
    const yesActions: string[] = [];
    if (params.healOnYes !== false) {
      yesActions.push(`\tplayfanfare MUS_HEAL`, `\twaitfanfare`, `\tspecial HealPlayerParty`);
    }
    if (params.itemMacro && /^ITEM_[A-Z0-9_]+$/.test(params.itemMacro) && params.itemMacro !== 'ITEM_NONE') {
      yesActions.push(`\tgiveitem ${itemMacro}, ${itemQty}`);
    }
    return [
      `${label}::`,
      `\tlock`,
      ...(coordVarClean ? [] : [`\tfaceplayer`]),
      ...portraitLines,
      `\tmsgbox ${label}_Text_Ask, MSGBOX_YESNO`,
      `\tgoto_if_eq VAR_RESULT, NO, ${label}_Declined`,
      ...yesActions,
      `\tmsgbox ${label}_Text_Yes, MSGBOX_DEFAULT`,
      ...coordDoneLines,
      `\trelease`,
      `\tend`,
      ``,
      `${label}_Declined:`,
      `\tmsgbox ${label}_Text_No, MSGBOX_DEFAULT`,
      ...coordDoneLines,
      `\trelease`,
      `\tend`,
      ``,
      `${label}_Text_Ask:`,
      intro,
      ``,
      `${label}_Text_Yes:`,
      yesMsg,
      ``,
      `${label}_Text_No:`,
      noMsg,
    ].join('\n');
  }

  if (params.kind === 'static_legendary') {
    const cryMsg = sanitizeGbaDialogueLines(
      params.introText || '咕嗷嗷嗷——！传说中的宝可梦发出了震天怒吼！',
      '咕嗷嗷嗷——！传说中的宝可梦发出了震天怒吼！'
    );
    const validNatures = new Set(ALL_NATURES.map((n) => n.macro));
    const createMonArgs: string[] = [];

    if (params.staticNature && validNatures.has(params.staticNature)) {
      createMonArgs.push(`nature=${params.staticNature}`);
    }

    if (params.staticIvMode === '6v') {
      createMonArgs.push(
        'hpIv=31',
        'atkIv=31',
        'defIv=31',
        'spAtkIv=31',
        'spDefIv=31',
        'speedIv=31'
      );
    } else if (params.staticIvMode === 'custom' && Array.isArray(params.staticIvs)) {
      const ivArgNames = ['hpIv', 'atkIv', 'defIv', 'spAtkIv', 'spDefIv', 'speedIv'] as const;
      for (let i = 0; i < ivArgNames.length; i++) {
        const rawIv = params.staticIvs[i];
        if (typeof rawIv === 'number' && Number.isFinite(rawIv)) {
          const clampedIv = Math.max(0, Math.min(31, Math.round(rawIv)));
          createMonArgs.push(`${ivArgNames[i]}=${clampedIv}`);
        }
      }
    }

    if (params.staticShinyMode === 'always') {
      createMonArgs.push('shinyMode=SHINY_MODE_ALWAYS');
    } else if (params.staticShinyMode === 'never') {
      createMonArgs.push('shinyMode=SHINY_MODE_NEVER');
    }

    const battleSetupLines = [
      `\tsetwildbattle ${speciesMacro}, ${level}`,
      ...(createMonArgs.length > 0
        ? [`\tcreatemon B_SIDE_OPPONENT, 0, ${speciesMacro}, ${level}, ${createMonArgs.join(', ')}`]
        : []),
    ];

    return [
      `@ 提示：此定点精灵的「隐藏旗标 (Flag)」已关联为 ${flag}，击败/收服后将永久消失！`,
      `${label}::`,
      `\tlock`,
      ...(coordVarClean ? [] : [`\tfaceplayer`]),
      `\twaitse`,
      `\tplaymoncry ${speciesMacro}, CRY_MODE_ENCOUNTER`,
      ...portraitLines,
      `\tmsgbox ${label}_Text_Cry, MSGBOX_DEFAULT`,
      `\twaitmoncry`,
      `\tclosemessage`,
      ...battleSetupLines,
      `\tdowildbattle`,
      ...(coordVarClean
        ? [...coordDoneLines, `\tsetflag ${flag}`]
        : [
            `\tfadescreenswapbuffers FADE_TO_BLACK`,
            `\tremoveobject VAR_LAST_TALKED`,
            `\tsetflag ${flag}`,
            `\tfadescreenswapbuffers FADE_FROM_BLACK`,
          ]),
      `\trelease`,
      `\tend`,
      ``,
      `${label}_Text_Cry:`,
      cryMsg,
    ].join('\n');
  }

  if (params.kind === 'badge_guard') {
    const blocked = sanitizeGbaDialogueLines(
      params.blockedText || '前方非常危险！请先拿到道馆徽章再来挑战吧！',
      '前方非常危险！请先拿到道馆徽章再来挑战吧！'
    );
    const passed = sanitizeGbaDialogueLines(
      params.afterText || '你已经拥有徽章的认可了！请通行，祝你好运！',
      '你已经拥有徽章的认可了！请通行，祝你好运！'
    );
    return [
      `${label}::`,
      `\tlock`,
      ...(coordVarClean ? [] : [`\tfaceplayer`]),
      ...portraitLines,
      `\tgoto_if_set ${badgeFlag}, ${label}_Passed`,
      `\tmsgbox ${label}_Text_Blocked, MSGBOX_DEFAULT`,
      ...(coordVarClean
        ? [
            `\tclosemessage`,
            `\tapplymovement LOCALID_PLAYER, ${label}_Mov_StepBack`,
            `\twaitmovement 0`,
          ]
        : []),
      `\trelease`,
      `\tend`,
      ``,
      `${label}_Passed:`,
      `\tmsgbox ${label}_Text_Passed, MSGBOX_DEFAULT`,
      ...coordDoneLines,
      `\trelease`,
      `\tend`,
      ...(coordVarClean
        ? ['', `${label}_Mov_StepBack:`, `\t${WALK_CMD[revDir]}`, `\tstep_end`]
        : []),
      ``,
      `${label}_Text_Blocked:`,
      blocked,
      ``,
      `${label}_Text_Passed:`,
      passed,
    ].join('\n');
  }

  // one_time_gift
  const intro = sanitizeGbaDialogueLines(
    params.introText || '这是我珍藏多年的宝物，就送给有潜力的你吧！',
    '这是我珍藏多年的宝物，就送给有潜力的你吧！'
  );
  const done = sanitizeGbaDialogueLines(
    params.alreadyDoneText || '好好善用我送你的道具，成为最强的冠军吧！',
    '好好善用我送你的道具，成为最强的冠军吧！'
  );
  return [
    `${label}::`,
    `\tlock`,
    ...(coordVarClean ? [] : [`\tfaceplayer`]),
    ...portraitLines,
    `\tgoto_if_set ${flag}, ${label}_AlreadyGiven`,
    `\tmsgbox ${label}_Text_Intro, MSGBOX_DEFAULT`,
    `\tgiveitem ${itemMacro}, ${itemQty}`,
    `\tgoto_if_eq VAR_RESULT, FALSE, Common_EventScript_ShowBagIsFull`,
    `\tsetflag ${flag}`,
    ...coordDoneLines,
    `\trelease`,
    `\tend`,
    ``,
    `${label}_AlreadyGiven:`,
    `\tmsgbox ${label}_Text_Done, MSGBOX_DEFAULT`,
    ...coordDoneLines,
    `\trelease`,
    `\tend`,
    ``,
    `${label}_Text_Intro:`,
    intro,
    ``,
    `${label}_Text_Done:`,
    done,
  ].join('\n');
}

/**
 * Audits all `FLAG_UNUSED_0x...` usages across the loaded decomp scripts, edited maps,
 * object event flags, and active item config toggles to detect conflicts and pick clean flags.
 */
export function scanGlobalFlagUsage(args: {
  flagsCatalog: FlagsCatalogData;
  decompScripts: DecompScriptsBundle | null;
  modifiedMaps: Iterable<EditableMapState>;
  itemConfigFlags?: StudioItemConfigFlags;
}): FlagAuditResult {
  const { flagsCatalog, decompScripts, modifiedMaps, itemConfigFlags } = args;
  const unusedByName = new Map<string, { name: string; id: number; daily?: boolean }>();
  const unusedById = new Map<number, { name: string; id: number; daily?: boolean }>();
  for (const f of flagsCatalog.unusedFlags) {
    unusedByName.set(f.name, f);
    unusedById.set(f.id, f);
  }

  const sitesByFlag = new Map<string, FlagUsageSite[]>();
  const addSite = (flagName: string, source: string, detail: string) => {
    const arr = sitesByFlag.get(flagName) || [];
    if (!arr.some((x) => x.source === source && x.detail === detail)) {
      arr.push({ source, detail });
    }
    sitesByFlag.set(flagName, arr);
  };

  // 1. System reserved flags (e.g. Gen 6+ Exp. Share uses FLAG_UNUSED_0x264)
  if (itemConfigFlags?.I_EXP_SHARE_GEN6) {
    addSite('FLAG_UNUSED_0x264', '全局道具开关', '6代全队学习装置 (I_EXP_SHARE_FLAG)');
  }

  // 2. Scan edited maps (scriptsInc + objectEvents flags)
  const editedMapNames = new Set<string>();
  const flagRegex = /\b(FLAG_UNUSED_0x[0-9A-Fa-f]+)\b/g;

  for (const map of modifiedMaps) {
    editedMapNames.add(map.name);
    if (map.scriptsInc) {
      let m: RegExpExecArray | null;
      flagRegex.lastIndex = 0;
      while ((m = flagRegex.exec(map.scriptsInc)) !== null) {
        if (unusedByName.has(m[1])) {
          addSite(m[1], `当前编辑地图 ${map.label}`, `scripts.inc 脚本引用`);
        }
      }
    }
    for (let i = 0; i < map.objectEvents.length; i++) {
      const ev = map.objectEvents[i];
      const bySym = ev.flagSymbol && unusedByName.has(ev.flagSymbol) ? ev.flagSymbol : null;
      const byId = !bySym && ev.flagId ? unusedById.get(ev.flagId)?.name ?? null : null;
      const matched = bySym || byId;
      if (matched) {
        addSite(matched, `当前编辑地图 ${map.label}`, `NPC #${i + 1} (${ev.x},${ev.y}) 隐藏旗标`);
      }
    }
  }

  // 3. Scan baseline decomp scripts for untouched maps
  if (decompScripts) {
    for (const [mapName, entry] of Object.entries(decompScripts)) {
      if (editedMapNames.has(mapName)) continue;
      if (entry.scriptsInc) {
        let m: RegExpExecArray | null;
        flagRegex.lastIndex = 0;
        while ((m = flagRegex.exec(entry.scriptsInc)) !== null) {
          if (unusedByName.has(m[1])) {
            addSite(m[1], `地图 ${mapName}`, `scripts.inc 脚本引用`);
          }
        }
      }
      if (Array.isArray(entry.objectEventsMeta)) {
        for (let i = 0; i < entry.objectEventsMeta.length; i++) {
          const ev = entry.objectEventsMeta[i];
          if (ev.flagSymbol && unusedByName.has(ev.flagSymbol)) {
            addSite(ev.flagSymbol, `地图 ${mapName}`, `NPC #${i + 1} 隐藏旗标`);
          }
        }
      }
    }
  }

  const usedFlags: FlagAuditResult['usedFlags'] = [];
  const availableFlags: FlagAuditResult['availableFlags'] = [];
  let conflictCount = 0;

  for (const f of flagsCatalog.unusedFlags) {
    const sites = sitesByFlag.get(f.name);
    if (sites && sites.length > 0) {
      // Conflict if referenced across >= 2 distinct maps/systems (same map script + NPC hide flag is normal pair!)
      const distinctSources = new Set(sites.map((s) => s.source));
      const isConflict = distinctSources.size >= 2;
      if (isConflict) conflictCount++;
      usedFlags.push({ name: f.name, id: f.id, sites, isConflict });
    } else {
      availableFlags.push({ name: f.name, id: f.id, daily: f.daily });
    }
  }

  // Prefer permanent (non-daily) unused flags and skip 0x264/0x265 reserved defaults
  const nextRecommended =
    availableFlags.find(
      (f) => !f.daily && f.name !== 'FLAG_UNUSED_0x264' && f.name !== 'FLAG_UNUSED_0x265'
    ) ||
    availableFlags[0] || { name: 'FLAG_UNUSED_0x020', id: 0x20 };

  return {
    usedFlags,
    availableFlags,
    conflictCount,
    nextRecommendedFlag: nextRecommended.name,
  };
}
