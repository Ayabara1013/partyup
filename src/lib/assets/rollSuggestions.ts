// A "/roll" line, one part at a time (fableUpdates2 task 61): what the suggestion list above the chat box offers for the
// part of the roll at the cursor. A die lists its sizes, then keep highest / lowest. A "[" where a term goes lists your
// character's stats, and right after a term the damage types: the roller reads a [tag] there as one and the other
// (supabaseMemory/edgeFunctions/command_roll/parse_dice.ts), so each would fail in the other place. After one of your
// skills and ":", its endings (another ability, another proficiency; task 30). Without a character, the "[" lists the
// system's stats greyed, still usable (task 83). Typing narrows each list; a word that isn't in it is kept, and the
// list closes.
import {ABILITIES, DND5E_SKILL_LABELS, PF2E_SKILL_LABELS} from "@/lib/character/options";
import {UNARMED} from "@/lib/character/unarmed";
import {PROF_WORDS} from "@/lib/assets/rollPrompts";
import type {TagSet} from "@/lib/assets/rollPrompts";
import type {PromptEntry} from "@/lib/assets/promptSuggestions";

// What the list needs of your character (the roster's summary, character.ts): its system and its weapon names
export type RollCharacter = { system: string, weapons: string[] };
// Without a character (task 83): the game's system, and whether you're its GM (the GM's "as @Name" can use the stats)
export type RollStandIn = { system: string, gm: boolean };

export type RollStep = {
    title: string;
    part: string;         // the end of the line a pick replaces: from the "[", or the die
    items: PromptEntry[]; // value: exactly what replaces `part`
    auto: boolean;        // opens with nothing highlighted (the dice lists), so Enter sends the roll as typed
};

// The most damage types a list shows (it scrolls). Your character's list shows every stat (a D&D 5e character has 31,
// and two more per weapon), so no weapon's damage is cut off.
export const MAX_ROLL_OPTIONS = 40;

// "/roll" and the space after it (rollPrompts.ts ROLL_RE)
const ROLL_HEAD_RE = /^\s*\/roll\s+/i;

// ---------- Dice ----------

const SIZES = [`4`, `6`, `8`, `10`, `12`, `20`, `100`];
// A die at the end of the line where a term goes (the roll's start, a space, "+", "-" or "("): how many, the sides
// typed so far, and a keep being typed ("2d20kh")
const DIE_RE = /(?:^|[\s+\-(])((\d{0,3})d(\d{0,4})(k[hl]?\d{0,3})?)$/i;

function diceStep(rest: string): RollStep | null {
    const match = DIE_RE.exec(rest);
    if (!match) return null;
    const [, part, countText, sides, keepText] = match;
    const count = countText ? Number(countText) : 1;
    if (count < 1) return null;

    const items: PromptEntry[] = [];
    // A finished die of two or more dice: keep highest / lowest (parse_dice.ts kh / kl), narrowed by the "k…" typed.
    // Finished: a listed size, or sides no size starts with ("2d7"); "2d1" is still on its way to d10, d12 or d100.
    const finished = !!sides && (SIZES.includes(sides) || !SIZES.some((size) => size.startsWith(sides)));
    if (finished && count >= 2) {
        const keep = (keepText ?? ``).toLowerCase();
        const keeps = [
            {name: `kh1`, note: `keep highest`},
            {name: `kl1`, note: `keep lowest`},
            ...(count >= 3 ? [{name: `kh${count - 1}`, note: `drop the lowest`}, {name: `kl${count - 1}`, note: `drop the highest`}] : []),
        ];
        items.push(...keeps.filter(({name}) => name.startsWith(keep) && name !== keep)
            .map(({name, note}) => ({name, value: `${countText}d${sides}${name}`, note})));
    }
    // The sizes the sides typed so far could become ("2d1": d10, d12, d100), not the one typed in full
    if (!keepText) {
        items.push(...SIZES.filter((size) => size.startsWith(sides) && size !== sides)
            .map((size) => ({name: `d${size}`, value: `${countText}d${size}`})));
    }
    return items.length ? {title: `Dice`, part, items, auto: true} : null;
}

// ---------- [tags] ----------

const norm = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, ``);
// The text a [tag] entry puts between the brackets
const tagText = (entry: PromptEntry) => entry.value.replace(/^\[/, ``).replace(/\]\s*$/, ``).toLowerCase();
const startsWord = (text: string, typed: string) => text.split(/[\s:>_-]+/).some((word) => word.startsWith(typed));
// A name can't be put between brackets if it has one
const bracketable = (name: string) => !!name.trim() && !/[[\]]/.test(name);

// The entries matching what was typed: a name's start (or its bracket text's) first, then a word's start, then
// anywhere; the list's order within each
function narrow(entries: PromptEntry[], typed: string): PromptEntry[] {
    if (!typed) return entries;
    const rankOf = (entry: PromptEntry) => {
        const name = entry.name.toLowerCase(), tag = tagText(entry);
        if (name.startsWith(typed) || tag.startsWith(typed)) return 0;
        if (startsWord(name, typed) || startsWord(tag, typed)) return 1;
        return name.includes(typed) || tag.includes(typed) ? 2 : null;
    };
    return entries
        .map((entry, order) => ({entry, order, rank: rankOf(entry)}))
        .filter((e): e is { entry: PromptEntry, order: number, rank: number } => e.rank !== null)
        .sort((a, b) => a.rank - b.rank || a.order - b.order)
        .map((e) => e.entry);
}

const SKILLS: Record<string, Record<string, string>> = {dnd5e: DND5E_SKILL_LABELS, pf2e: PF2E_SKILL_LABELS};

// Your character's stats as the roller reads them (character_stats.ts lookupStat, lookupWeapon), in the sheet's order,
// then each weapon's attack and damage. Systems without a sheet have none.
function statEntries({system, weapons}: RollCharacter): PromptEntry[] {
    const stat = (name: string, tag: string, note: string): PromptEntry => ({name, value: `[${tag}] `, note});
    const skills = Object.values(SKILLS[system] ?? {}).map((label) => stat(label, label.toLowerCase(), `skill`));
    let own: PromptEntry[];
    if (system === `dnd5e`) {
        own = [
            ...ABILITIES.map((a) => stat(a.label, a.key, `ability`)),
            ...ABILITIES.map((a) => stat(`${a.label} save`, `${a.short.toLowerCase()} save`, `save`)),
            ...skills,
            stat(`Initiative`, `initiative`, `initiative bonus`),
        ];
    } else if (system === `pf2e`) {
        own = [
            ...ABILITIES.map((a) => stat(a.label, a.key, `attribute`)),
            stat(`Fortitude`, `fortitude`, `save`), stat(`Reflex`, `reflex`, `save`), stat(`Will`, `will`, `save`),
            stat(`Perception`, `perception`, `perception`),
            ...skills,
        ];
    } else {
        return [];
    }
    const arms = weapons.filter(bracketable).flatMap((name) => [
        stat(name, name.toLowerCase(), `attack bonus`),
        stat(`${name} damage`, `${name.toLowerCase()} damage`, `damage`),
    ]);
    return [...own, ...arms];
}

// D&D 5e's and Pathfinder Remaster's damage types (from the rules, not the sheet); other systems use the tree's only
const SYSTEM_DAMAGE: Record<string, string[]> = {
    dnd5e: [`acid`, `bludgeoning`, `cold`, `fire`, `force`, `lightning`, `necrotic`, `piercing`, `poison`, `psychic`,
        `radiant`, `slashing`, `thunder`],
    pf2e: [`acid`, `bleed`, `bludgeoning`, `cold`, `electricity`, `fire`, `force`, `mental`, `piercing`, `poison`,
        `precision`, `slashing`, `sonic`, `spirit`, `vitality`, `void`],
};

// The game's system's damage types, then the tree's not listed yet (the core's, the GM's own: tags.damageTypes)
function damageEntries(tags: TagSet): PromptEntry[] {
    const types = [...(SYSTEM_DAMAGE[tags.system ?? ``] ?? [])];
    for (const type of tags.damageTypes) if (!types.includes(type)) types.push(type);
    return types.filter(bracketable)
        .map((type) => ({name: type.charAt(0).toUpperCase() + type.slice(1), value: `[${type}] `}));
}

const ABILITY_WORDS = new Set(ABILITIES.flatMap((a) => [a.key, a.short.toLowerCase()]));

// "[athletics:" and "[athletics:con:": the endings a skill takes, one ability and one proficiency (character_stats.ts
// splitOverride). Only after one of your system's skills; a lore isn't known here (the roster doesn't read the sheet).
function endingsStep(part: string, typed: string, {system}: RollCharacter): RollStep | null {
    const pieces = typed.split(`:`);
    if (pieces.length > 3) return null;
    const skills = Object.values(SKILLS[system] ?? {});
    if (!skills.some((label) => norm(label) === norm(pieces[0]))) return null;

    const done = pieces.slice(1, -1).map(norm);
    const profs = PROF_WORDS[system] ?? [];
    const hasAbility = done.some((word) => ABILITY_WORDS.has(word));
    const hasProf = done.some((word) => profs.includes(word));
    if (done.length > 0 && !hasAbility && !hasProf) return null; // the first ending isn't one

    const end = pieces[pieces.length - 1].trimStart();
    const head = part.slice(0, part.length - end.length); // "[athletics:" as typed
    const typedEnd = end.toLowerCase();
    // What each ending is found by: an ability by its short or full name, a proficiency by its word only (its note,
    // "proficiency", would match every one: "[athletics:p" is "proficient")
    const items = [
        ...(hasAbility ? [] : ABILITIES.map((a) => ({word: a.short.toLowerCase(), note: a.label, names: [a.short, a.label]}))),
        ...(hasProf ? [] : profs.map((word) => ({word, note: `proficiency`, names: [word]}))),
    ]
        .filter(({names}) => names.some((name) => name.toLowerCase().startsWith(typedEnd)))
        .map(({word, note}) => ({name: word, value: `${head}${word}] `, note}));
    const title = hasAbility ? `Proficiency` : hasProf ? `Ability` : `Ability or proficiency`;
    return items.length ? {title, part, items, auto: false} : null;
}

// Without a character (task 83): the system's stats and Unarmed, every one greyed and noted by who is rolling. The
// roller refuses them for a roller without a character, but reads the named player's character for the GM's
// "as @Name" (command_roll/index.ts rollerOf), which the line doesn't hold yet where its terms are typed. Fate and
// Savage Worlds have none.
function standInStep(part: string, typed: string, {system, gm}: RollStandIn): RollStep | null {
    const note = gm ? `with as @Name` : `no character`;
    const all = statEntries({system, weapons: [UNARMED]}).map((entry) => ({...entry, note, unavailable: true}));
    const items = narrow(all, typed);
    return items.length ? {title: `Stats`, part, items, auto: false} : null;
}

// part: from the "[" to the cursor; before: the roll before it
function bracketStep(
    before: string, part: string, tags: TagSet, character: RollCharacter | null, standIn: RollStandIn | null,
): RollStep | null {
    if (part.includes(`<@`)) return null; // a mention inside: not a tag
    const last = before.trimEnd().slice(-1);
    const typed = part.slice(1).trimStart().toLowerCase();

    // Right after a term (a number, a die, a ")"): a damage type
    if (/[\d)]/.test(last)) {
        const items = narrow(damageEntries(tags), typed).slice(0, MAX_ROLL_OPTIONS);
        return items.length ? {title: `Damage type`, part, items, auto: false} : null;
    }
    // Where a term goes (the roll's start, "+", "-", "("): your stats; without a character (the GM, a player without
    // one), the system's, greyed (task 83)
    if (last && !`+-(`.includes(last)) return null;
    if (!character) return standIn ? standInStep(part, typed, standIn) : null;
    if (typed.includes(`:`)) return endingsStep(part, part.slice(1), character);
    const items = narrow(statEntries(character), typed); // all of them: a weapon's damage is never cut off
    return items.length ? {title: `Your character`, part, items, auto: false} : null;
}

// ---------- The part at the cursor ----------

// line: the message up to the cursor, mentions as <@id> (editorTools.offset.lineBeforeCursor). Null when this isn't a
// "/roll" line past its command, the cursor isn't in a die or an open "[", or nothing fits. standIn: for the "[" list
// when character is null (task 83).
export function rollSuggestions(
    line: string, tags: TagSet, character: RollCharacter | null, standIn: RollStandIn | null = null,
): RollStep | null {
    const head = ROLL_HEAD_RE.exec(line);
    if (!head) return null;
    const rest = line.slice(head[0].length);
    const open = rest.lastIndexOf(`[`);
    if (open >= 0 && rest.indexOf(`]`, open) < 0) {
        return bracketStep(rest.slice(0, open), rest.slice(open), tags, character, standIn);
    }
    return diceStep(rest);
}
