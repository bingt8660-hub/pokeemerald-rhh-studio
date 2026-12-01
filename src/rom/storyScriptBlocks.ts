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
  const c = (raw || '').trim().toUpperCase();
  return new RegExp(`^${prefix}[A-Z0-9_]+$`).test(c) ? c : fallback;
}

/**
 * Generates clean, zero-syntax-error RHH pokeemerald-expansion EventScript blocks
 * with full 4,006 Simplified Chinese support and auto-wrapped `\n` / `\p` pagination.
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
      `\tfaceplayer`,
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
      `\tmsgbox ${label}_Text_Intro, MSGBOX_DEFAULT`,
      `\tclosemessage`,
      `\tapplymovement ${npcSym}, ${label}_Mov_Return`,
      `\twaitmovement 0`,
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
      `\tfaceplayer`,
      `\tmsgbox ${label}_Text_Ask, MSGBOX_YESNO`,
      `\tgoto_if_eq VAR_RESULT, NO, ${label}_Declined`,
      ...yesActions,
      `\tmsgbox ${label}_Text_Yes, MSGBOX_DEFAULT`,
      `\trelease`,
      `\tend`,
      ``,
      `${label}_Declined:`,
      `\tmsgbox ${label}_Text_No, MSGBOX_DEFAULT`,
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
    return [
      `@ 提示：请将此 NPC 事件的「隐藏旗标 (Flag)」同样设置为 ${flag}，即可在击败/收服后永久消失！`,
      `${label}::`,
      `\tlock`,
      `\tfaceplayer`,
      `\twaitse`,
      `\tplaymoncry ${speciesMacro}, CRY_MODE_ENCOUNTER`,
      `\tmsgbox ${label}_Text_Cry, MSGBOX_DEFAULT`,
      `\twaitmoncry`,
      `\tclosemessage`,
      `\tsetwildbattle ${speciesMacro}, ${level}`,
      `\tdowildbattle`,
      `\tfadescreenswapbuffers FADE_TO_BLACK`,
      `\tremoveobject VAR_LAST_TALKED`,
      `\tsetflag ${flag}`,
      `\tfadescreenswapbuffers FADE_FROM_BLACK`,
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
      `\tfaceplayer`,
      `\tgoto_if_set ${badgeFlag}, ${label}_Passed`,
      `\tmsgbox ${label}_Text_Blocked, MSGBOX_DEFAULT`,
      `\trelease`,
      `\tend`,
      ``,
      `${label}_Passed:`,
      `\tmsgbox ${label}_Text_Passed, MSGBOX_DEFAULT`,
      `\trelease`,
      `\tend`,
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
    `\tfaceplayer`,
    `\tgoto_if_set ${flag}, ${label}_AlreadyGiven`,
    `\tmsgbox ${label}_Text_Intro, MSGBOX_DEFAULT`,
    `\tgiveitem ${itemMacro}, ${itemQty}`,
    `\tgoto_if_eq VAR_RESULT, FALSE, Common_EventScript_ShowBagIsFull`,
    `\tsetflag ${flag}`,
    `\trelease`,
    `\tend`,
    ``,
    `${label}_AlreadyGiven:`,
    `\tmsgbox ${label}_Text_Done, MSGBOX_DEFAULT`,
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
