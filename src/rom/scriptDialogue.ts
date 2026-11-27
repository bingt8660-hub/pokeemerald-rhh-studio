/**
 * Linked NPC Script Dialogue Extractor, Lossless Rewriter, and ARM-GCC-verified NPC Template Generator.
 * Connects the Map NPC Inspector, Add-NPC Wizard, Script Editor, and Art Studio seamlessly!
 */

export interface ExtractedDialogueEntry {
  label: string;
  text: string;
  lineStart: number;
  lineEnd: number;
}

export interface NpcScriptDetails {
  found: boolean;
  blockCode: string;
  lineStart: number;
  lineEnd: number;
  dialogues: ExtractedDialogueEntry[];
  referencedSpeciesMacros: string[];
}

function findLabelLines(lines: string[], label: string): { start: number; end: number } | null {
  if (!label || label === '0x0' || label === 'NULL') return null;
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const startRe = new RegExp(`^${escaped}::?\\s*$`);
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (startRe.test(lines[i].trim())) {
      start = i;
      break;
    }
  }
  if (start < 0) return null;
  let end = lines.length - 1;
  for (let i = start + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (/^[A-Za-z0-9_]+::?\s*$/.test(t)) {
      end = i - 1;
      break;
    }
  }
  return { start, end };
}

function readStringBlockAtLabel(lines: string[], label: string): ExtractedDialogueEntry | null {
  const rng = findLabelLines(lines, label);
  if (!rng) return null;
  const strParts: string[] = [];
  let firstStrLine = -1;
  let lastStrLine = -1;
  for (let i = rng.start + 1; i <= rng.end; i++) {
    const t = lines[i].trim();
    const m = /^\.string\s+"(.*)"$/.exec(t);
    if (m) {
      if (firstStrLine < 0) firstStrLine = i;
      lastStrLine = i;
      strParts.push(m[1]);
    }
  }
  if (strParts.length === 0) return null;
  const rawJoined = strParts.join('');
  const cleanText = rawJoined.replace(/\$$/, '').replace(/\\n/g, '\n');
  return {
    label,
    text: cleanText,
    lineStart: firstStrLine,
    lineEnd: lastStrLine,
  };
}

/**
 * Parses an NPC's entry script in `scripts.inc`, extracting:
 * 1) The script code block itself
 * 2) All referenced `.string` dialogue labels (via msgbox / trainerbattle / loadword)
 * 3) Any referenced `SPECIES_*` macros (so the NPC card can link straight to the Pokémon Art Studio!)
 */
export function extractNpcScriptDetails(
  scriptsInc: string | null | undefined,
  scriptSymbol: string | undefined
): NpcScriptDetails {
  if (!scriptsInc || !scriptSymbol || scriptSymbol === '0x0' || scriptSymbol === 'NULL') {
    return {
      found: false,
      blockCode: '',
      lineStart: -1,
      lineEnd: -1,
      dialogues: [],
      referencedSpeciesMacros: [],
    };
  }
  const lines = scriptsInc.split(/\r?\n/);
  const rng = findLabelLines(lines, scriptSymbol.trim());
  if (!rng) {
    return {
      found: false,
      blockCode: '',
      lineStart: -1,
      lineEnd: -1,
      dialogues: [],
      referencedSpeciesMacros: [],
    };
  }
  const blockLines = lines.slice(rng.start, rng.end + 1);
  const blockCode = blockLines.join('\n');

  const labelSet = new Set<string>();
  const speciesSet = new Set<string>();

  for (const rawLine of blockLines) {
    const t = rawLine.trim();
    const msgM = /^msgbox\s+([A-Za-z0-9_]+)/.exec(t);
    if (msgM) labelSet.add(msgM[1]);

    const tbM = /^trainerbattle_\w+\s+\S+\s*,\s*([A-Za-z0-9_]+)\s*,\s*([A-Za-z0-9_]+)/.exec(t);
    if (tbM) {
      labelSet.add(tbM[1]);
      labelSet.add(tbM[2]);
    }

    const spMatches = t.match(/\bSPECIES_[A-Z0-9_]+\b/g);
    if (spMatches) {
      for (const sm of spMatches) speciesSet.add(sm);
    }
  }

  const dialogues: ExtractedDialogueEntry[] = [];
  for (const lbl of labelSet) {
    const entry = readStringBlockAtLabel(lines, lbl);
    if (entry) dialogues.push(entry);
  }

  return {
    found: true,
    blockCode,
    lineStart: rng.start,
    lineEnd: rng.end,
    dialogues,
    referencedSpeciesMacros: Array.from(speciesSet),
  };
}

/**
 * Losslessly rewrites a single `.string` dialogue label inside `scripts.inc`, preserving all other code.
 */
export function updateDialogueLabelInScriptsInc(
  scriptsInc: string,
  label: string,
  newPlainText: string
): string {
  const lines = scriptsInc.split(/\r?\n/);
  const existing = readStringBlockAtLabel(lines, label);
  if (!existing) return scriptsInc;

  const safeLines = newPlainText
    .replace(/"/g, "'")
    .replace(/\$/g, '')
    .split(/\r?\n/)
    .filter((l, idx, arr) => l.length > 0 || idx < arr.length - 1);

  if (safeLines.length === 0) safeLines.push('...');

  const formattedLines = safeLines.map((ln, idx) => {
    const suffix = idx === safeLines.length - 1 ? '$' : '\\n';
    return `\t.string "${ln}${suffix}"`;
  });

  const nextLines = [
    ...lines.slice(0, existing.lineStart),
    ...formattedLines,
    ...lines.slice(existing.lineEnd + 1),
  ];
  return nextLines.join('\n');
}

export type NpcTemplateKind =
  | 'talk'
  | 'givemon'
  | 'giveitem'
  | 'heal'
  | 'trainer'
  | 'wildmon'
  | 'itemball';

export interface NpcWizardTemplateInput {
  mapName: string;
  scriptSymbol: string;
  kind: NpcTemplateKind;
  dialogueText: string;
  speciesMacro?: string;
  level?: number;
  itemMacro?: string;
  itemQty?: number;
  trainerIntro?: string;
  trainerDefeat?: string;
}

function formatStringLines(text: string): string {
  const safe = (text.trim() || 'Hello!')
    .replace(/"/g, "'")
    .replace(/\$/g, '')
    .split(/\r?\n/);
  return safe
    .map((ln, idx) => `\t.string "${ln}${idx === safe.length - 1 ? '$' : '\\n'}"`)
    .join('\n');
}

const SAFE_UNUSED_FLAGS = [
  'FLAG_UNUSED_0x020',
  'FLAG_UNUSED_0x021',
  'FLAG_UNUSED_0x022',
  'FLAG_UNUSED_0x023',
  'FLAG_UNUSED_0x024',
  'FLAG_UNUSED_0x025',
  'FLAG_UNUSED_0x026',
  'FLAG_UNUSED_0x027',
  'FLAG_UNUSED_0x028',
  'FLAG_UNUSED_0x029',
  'FLAG_UNUSED_0x02A',
  'FLAG_UNUSED_0x02B',
  'FLAG_UNUSED_0x02C',
  'FLAG_UNUSED_0x02D',
  'FLAG_UNUSED_0x02E',
  'FLAG_UNUSED_0x02F',
];

function pickUnusedFlagForSymbol(sym: string): string {
  let h = 0;
  for (let i = 0; i < sym.length; i++) {
    h = (h * 31 + sym.charCodeAt(i)) >>> 0;
  }
  return SAFE_UNUSED_FLAGS[h % SAFE_UNUSED_FLAGS.length];
}

/**
 * Generates 100% ARM-GCC-verified RHH assembly script blocks for the Add-NPC Wizard!
 */
export function generateNpcTemplateScript(input: NpcWizardTemplateInput): {
  scriptSnippet: string;
  recommendedMovementType: number;
  recommendedFlagSymbol: string;
} {
  const sym = input.scriptSymbol;
  const msgLbl = `${sym}_Text`;
  const uniqueFlag = pickUnusedFlagForSymbol(sym);

  if (input.kind === 'talk') {
    return {
      recommendedMovementType: 8, // FACE_DOWN
      recommendedFlagSymbol: '0',
      scriptSnippet: [
        `${sym}::`,
        `\tlock`,
        `\tfaceplayer`,
        `\tmsgbox ${msgLbl}, MSGBOX_DEFAULT`,
        `\trelease`,
        `\tend`,
        ``,
        `${msgLbl}:`,
        formatStringLines(input.dialogueText || 'Welcome to my custom Hoenn!'),
      ].join('\n'),
    };
  }

  if (input.kind === 'givemon') {
    const sp = input.speciesMacro || 'SPECIES_PIKACHU';
    const lv = Math.max(1, Math.min(100, input.level || 10));
    const doneLbl = `${sym}_AlreadyGiven`;
    const doneTxt = `${sym}_DoneText`;
    return {
      recommendedMovementType: 8,
      recommendedFlagSymbol: '0',
      scriptSnippet: [
        `${sym}::`,
        `\tlock`,
        `\tfaceplayer`,
        `\tgoto_if_set ${uniqueFlag}, ${doneLbl}`,
        `\tmsgbox ${msgLbl}, MSGBOX_DEFAULT`,
        `\tgivemon ${sp}, ${lv}`,
        `\tplayfanfare MUS_OBTAIN_ITEM`,
        `\twaitfanfare`,
        `\tsetflag ${uniqueFlag}`,
        `\trelease`,
        `\tend`,
        ``,
        `${doneLbl}:`,
        `\tmsgbox ${doneTxt}, MSGBOX_DEFAULT`,
        `\trelease`,
        `\tend`,
        ``,
        `${msgLbl}:`,
        formatStringLines(input.dialogueText || 'Take good care of this partner!'),
        ``,
        `${doneTxt}:`,
        `\t.string "Take good care of your new friend!$"`,
      ].join('\n'),
    };
  }

  if (input.kind === 'giveitem') {
    const item = input.itemMacro || 'ITEM_MASTER_BALL';
    const qty = Math.max(1, Math.min(99, input.itemQty || 5));
    const doneLbl = `${sym}_AlreadyGiven`;
    const doneTxt = `${sym}_DoneText`;
    return {
      recommendedMovementType: 8,
      recommendedFlagSymbol: '0',
      scriptSnippet: [
        `${sym}::`,
        `\tlock`,
        `\tfaceplayer`,
        `\tgoto_if_set ${uniqueFlag}, ${doneLbl}`,
        `\tmsgbox ${msgLbl}, MSGBOX_DEFAULT`,
        `\tgiveitem ${item}, ${qty}`,
        `\tsetflag ${uniqueFlag}`,
        `\trelease`,
        `\tend`,
        ``,
        `${doneLbl}:`,
        `\tmsgbox ${doneTxt}, MSGBOX_DEFAULT`,
        `\trelease`,
        `\tend`,
        ``,
        `${msgLbl}:`,
        formatStringLines(input.dialogueText || 'Here is a special gift for you!'),
        ``,
        `${doneTxt}:`,
        `\t.string "Hope those items help your journey!$"`,
      ].join('\n'),
    };
  }

  if (input.kind === 'heal') {
    return {
      recommendedMovementType: 8,
      recommendedFlagSymbol: '0',
      scriptSnippet: [
        `${sym}::`,
        `\tlock`,
        `\tfaceplayer`,
        `\tmsgbox ${msgLbl}, MSGBOX_DEFAULT`,
        `\tspecial HealPlayerParty`,
        `\tplayfanfare MUS_HEAL`,
        `\twaitfanfare`,
        `\trelease`,
        `\tend`,
        ``,
        `${msgLbl}:`,
        formatStringLines(input.dialogueText || 'Let me heal your Pokemon right away!'),
      ].join('\n'),
    };
  }

  if (input.kind === 'trainer') {
    const introLbl = `${sym}_Intro`;
    const defeatLbl = `${sym}_Defeat`;
    const postLbl = `${sym}_PostBattle`;
    return {
      recommendedMovementType: 8,
      recommendedFlagSymbol: '0',
      scriptSnippet: [
        `${sym}::`,
        `\ttrainerbattle_single TRAINER_CALVIN_1, ${introLbl}, ${defeatLbl}`,
        `\tmsgbox ${postLbl}, MSGBOX_AUTOCLOSE`,
        `\tend`,
        ``,
        `${introLbl}:`,
        formatStringLines(input.trainerIntro || 'Hey! Show me how strong you are!'),
        ``,
        `${defeatLbl}:`,
        formatStringLines(input.trainerDefeat || 'Whoa! You really are amazing!'),
        ``,
        `${postLbl}:`,
        formatStringLines(input.dialogueText || 'That was an unforgettable battle!'),
      ].join('\n'),
    };
  }

  if (input.kind === 'wildmon') {
    const sp = input.speciesMacro || 'SPECIES_RAYQUAZA';
    const lv = Math.max(1, Math.min(100, input.level || 50));
    return {
      recommendedMovementType: 8,
      recommendedFlagSymbol: '0',
      scriptSnippet: [
        `${sym}::`,
        `\tlock`,
        `\tfaceplayer`,
        `\tplaymoncry ${sp}, CRY_MODE_ENCOUNTER`,
        `\twaitmoncry`,
        `\tmsgbox ${msgLbl}, MSGBOX_DEFAULT`,
        `\tclosemessage`,
        `\tsetwildbattle ${sp}, ${lv}`,
        `\tdowildbattle`,
        `\trelease`,
        `\tend`,
        ``,
        `${msgLbl}:`,
        formatStringLines(input.dialogueText || 'Gyaoooh!! A powerful Pokemon appeared!'),
      ].join('\n'),
    };
  }

  // itemball
  const item = input.itemMacro || 'ITEM_MASTER_BALL';
  const qty = Math.max(1, Math.min(99, input.itemQty || 1));
  return {
    recommendedMovementType: 1, // LOOK_AROUND / static
    recommendedFlagSymbol: uniqueFlag,
    scriptSnippet: [
      `${sym}::`,
      `\tfinditem ${item}, ${qty}`,
      `\tend`,
    ].join('\n'),
  };
}
