// The GM's "/prompt" line, one part at a time (fableUpdates2 task 58): what the suggestion list above the chat box
// offers for the word at the cursor. First what to ask for (the tag groups and the verbs; a group opens its tags), then
// whom (the caller lists the members), then the extras that kind of prompt reads (rollPrompts.ts), each only once.
// Typing narrows each list; a word that isn't in it is kept, and the list closes. A player the GM allowed to prompt
// (fableUpdates2 task 85) gets the same steps without what a player's prompt can't have (rollPrompts.ts
// playerPromptRefusal): a passive check, a choice, secret, hidden_dc, forced and on_timeout=. Such a player also gets
// hide_gm= (fableUpdates2 task 88: hidden from the GM for a time) once the line picks a player; the GM never does.
import {ABILITIES} from "@/lib/character/options";
import {PROF_WORDS, searchTags, startsLikeDice, takesEdge} from "@/lib/assets/rollPrompts";
import type {RollGroup, RollTag, TagSet} from "@/lib/assets/rollPrompts";

// value is exactly what goes in the line; back moves the cursor back after it (between the quotes of ""); unavailable:
// shown greyed, and picked like any other (a /roll's stats without a character, fableUpdates2 task 83)
export type PromptEntry = { name: string, value: string, note?: string, back?: number, unavailable?: boolean };

export type PromptStep =
    | { step: `ask` | `extras`, title: string, items: PromptEntry[] }
    | { step: `whom`, title: string, playersOnly: boolean }; // the members, without typing @; a reply asks a player

// The most entries a step lists (the list scrolls); D&D 5e has 18 skills
export const MAX_PROMPT_OPTIONS = 24;

// The command, "/prompt" or "/prompt!" (forced, task 31), and the space after it
const PROMPT_HEAD_RE = /^\s*\/prompt(!?)\s+/i;
const TOKEN_RE = /"([^"]*)"|“([^”]*)”|(\S+)/g;
const MENTION_RE = /^<@[0-9a-fA-F-]{36}>$/;
const DURATION_RE = /^[1-9]\d{0,2}[mhd]$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{1,2}:\d{2}$/;
const QUALIFIER_RE = /^[a-z0-9]+:/i;

// The systems with a character sheet: attacks and passive checks read it (promptDialog.tsx ATTACK_SYSTEMS)
const SHEET_SYSTEMS = new Set([`dnd5e`, `pf2e`]);

// A typed path: lower case, ">" (the old separator) read as "." (task 90)
const toPath = (word: string) => word.toLowerCase().replace(/>/g, `.`);
const isTarget = (word: string) => word.startsWith(`@`) || MENTION_RE.test(word);

const tagEntry = (tag: RollTag): PromptEntry => ({name: tag.label, value: `${tag.path} `, note: tag.path});

// ---------- Step 1: what to ask for ----------

// sheet: only in a system with a character sheet; talk: not in a forced line ("/prompt!" or "forced"), where a reply or
// a choice is a plain message (rollPrompts.ts talkFromTokens); gm: not for a player (task 85)
const VERBS: (PromptEntry & { sheet?: boolean, talk?: boolean, gm?: boolean })[] = [
    {name: `attack`, value: `attack `, note: `a weapon on their sheet`, sheet: true},
    {name: `passive.perception`, value: `passive.perception `, note: `their passive value, nothing rolled`, sheet: true, gm: true},
    {name: `roll`, value: `roll `, note: `dice, as written: roll 2d6 + 1`},
    {name: `reply`, value: `reply `, note: `they answer in words (one player)`, talk: true},
    {name: `choice`, value: `choice `, note: `they pick one of your options`, talk: true, gm: true},
];

// The extras a player's prompt can't have (task 85), and the one only a player's can (task 88)
const GM_EXTRAS = new Set([`secret`, `hidden_dc`, `forced`, `on_timeout=`]);
const PLAYER_EXTRAS = new Set([`hide_gm=`]);

// The path start every tag of a group shares ("skill."), or null: then the group shows its tags directly
function sharedStart(group: RollGroup): string | null {
    const first = group.tags[0]?.path ?? ``;
    for (let end = first.lastIndexOf(`.`); end > 0; end = first.lastIndexOf(`.`, end - 1)) {
        const start = first.slice(0, end + 1);
        if (group.tags.every((tag) => tag.path.startsWith(start) && tag.path.length > start.length)) return start;
    }
    return null;
}

// The first step with nothing typed: each group as one entry (a one-tag group as its tag), then the verbs
function groupEntries(tags: TagSet): PromptEntry[] {
    return tags.groups.flatMap((group): PromptEntry[] => {
        if (group.tags.length === 1) return [tagEntry(group.tags[0])];
        const start = sharedStart(group);
        return start ? [{name: group.label, value: start, note: `${group.tags.length} tags`}] : group.tags.map(tagEntry);
    });
}

const verbEntries = (tags: TagSet, forced: boolean, player: boolean): PromptEntry[] =>
    VERBS.filter((verb) => (!verb.sheet || SHEET_SYSTEMS.has(tags.system ?? ``)) && !(verb.talk && forced)
        && !(verb.gm && player))
        .map(({name, value, note}) => ({name, value, note}));

const startsWord = (name: string, text: string) =>
    name.toLowerCase().split(/[\s._]+/).some((word) => word.startsWith(text));

// How a tag under a group's path start matches what was typed after it: 0 its label's start, 1 a word's start, 2
// anywhere; null for no match
function tagRank(tag: RollTag, start: string, text: string): number | null {
    const label = tag.label.toLowerCase();
    const rest = tag.path.slice(start.length);
    if (label.startsWith(text) || rest.startsWith(text)) return 0;
    if (startsWord(label, text) || startsWord(rest, text)) return 1;
    return label.includes(text) || rest.includes(text) ? 2 : null;
}

function askStep(fragment: string, tags: TagSet, forced: boolean, player: boolean): PromptStep | null {
    const typed = fragment.toLowerCase();
    // Dice are the shortcut ("/prompt 2d6"); quotes and @ words aren't asked for here
    if (typed && (startsLikeDice(typed) || /^["“@/]/.test(typed))) return null;
    const all = tags.groups.flatMap((group) => group.tags);

    // A group's path start ("skill.", typed or picked; ">" read as "."): its tags, narrowed by what follows it
    const cut = Math.max(typed.lastIndexOf(`.`), typed.lastIndexOf(`>`));
    if (cut >= 0) {
        const start = toPath(typed.slice(0, cut + 1));
        const text = typed.slice(cut + 1);
        const group = tags.groups.find((g) => sharedStart(g) === start);
        const under = all
            .map((tag, order) => ({tag, order, rank: tag.path.startsWith(start) ? (text ? tagRank(tag, start, text) : 0) : null}))
            .filter((t): t is { tag: RollTag, order: number, rank: number } => t.rank !== null)
            .sort((a, b) => a.rank - b.rank || a.order - b.order)
            .map((t) => tagEntry(t.tag));
        const verbs = verbEntries(tags, forced, player).filter((verb) => verb.value.startsWith(toPath(typed))); // passive.perception
        return {step: `ask`, title: group?.label ?? `Ask for`, items: [...verbs, ...under].slice(0, MAX_PROMPT_OPTIONS)};
    }

    if (!typed) {
        const items = [...groupEntries(tags), ...verbEntries(tags, forced, player)];
        return {step: `ask`, title: `Ask for`, items: items.slice(0, MAX_PROMPT_OPTIONS)};
    }

    // Typed: the verbs and groups whose name starts with it, then the tags the dialog's search finds ("ste": Stealth)
    const picks = [
        ...verbEntries(tags, forced, player).filter((verb) => verb.name.startsWith(typed)),
        ...groupEntries(tags).filter((entry) => startsWord(entry.name, typed)),
        ...searchTags(tags, typed, MAX_PROMPT_OPTIONS).map(tagEntry),
    ];
    const items = picks.filter((entry, i) => picks.findIndex((e) => e.value === entry.value) === i);
    return {step: `ask`, title: `Ask for`, items: items.slice(0, MAX_PROMPT_OPTIONS)};
}

// ---------- Step 3: the extras ----------

// formula: a homebrew tag with its own dice (task 36), which takes no ability= / prof=
type Kind = `tag` | `skill` | `formula` | `dice` | `attack` | `reply` | `choice` | `passive`;

// The tag a word names, looked up as rollPrompts.ts does (resolveTag): the game's homebrew, then its pack; the full
// path, else the one tag whose path ends with it or that is known by that name ("stealth", "dex_save")
function findTag(path: string, tags: TagSet): TagSet[`pack`][number] | null {
    for (const layer of [tags.homebrew, tags.pack]) {
        const exact = layer.find((tag) => tag.path === path);
        if (exact) return exact;
        const matches = layer.filter((tag) => tag.path.endsWith(`.${path}`) || tag.keys.includes(path));
        if (matches.length === 1) return matches[0];
        if (matches.length > 1) return null;
    }
    return null;
}

// The dice of a "roll" (or a dice shortcut) among the finished words: what isn't a target, a "…", an arg, a flag or
// a time limit
const NOT_DICE = new Set([`adv`, `dis`, `group`, `secret`, `blind`, `hidden_dc`, `forced`, `in`, `by`]);
const diceOf = (words: string[]) => words.filter((w) => !isTarget(w) && !/^["“]/.test(w) && !w.includes(`=`)
    && !NOT_DICE.has(w.toLowerCase()) && !DURATION_RE.test(w) && !DATE_RE.test(w) && !TIME_RE.test(w)).join(` `);

// What a prompt's first word (words[headAt]) asks for, as rollPrompts.ts reads it, and whether its roll takes adv /
// dis: always on a d20 tag or an attack; dice and a homebrew formula only with one single d20 (readRollArgs)
function kindOf(words: string[], headAt: number, tags: TagSet): { kind: Kind, edge: boolean } {
    const lower = words[headAt].toLowerCase();
    if (lower === `reply` || lower === `choice`) return {kind: lower, edge: false};
    if (lower === `attack`) return {kind: `attack`, edge: true};
    if (lower === `roll` || startsLikeDice(lower)) {
        return {kind: `dice`, edge: takesEdge(diceOf(words.slice(lower === `roll` ? headAt + 1 : headAt)))};
    }
    const path = toPath(lower.replace(QUALIFIER_RE, ``));
    if (path === `passive` || path.startsWith(`passive.`)) return {kind: `passive`, edge: false};
    const tag = findTag(path, tags);
    if (tag?.formula) return {kind: `formula`, edge: takesEdge(tag.formula)};
    return {kind: (tag?.path ?? path).startsWith(`skill.`) ? `skill` : `tag`, edge: true};
}

const extra = (name: string, note: string): PromptEntry =>
    ({name, value: name.endsWith(`=`) ? name : `${name} `, note});
const QUOTE = (note: string): PromptEntry => ({name: `"…"`, value: `""`, note, back: 1});
const LIMITS = [extra(`10m`, `time to answer`), extra(`1h`, `time to answer`), extra(`1d`, `time to answer`),
    extra(`by`, `a date and time: by 2026-12-04 20:00`)];
// Task 88: a player's prompt hidden from the GM for a time (1m to 7d), offered with these times
const HIDE_GM = extra(`hide_gm=`, `hidden from the GM for a time`);
const HIDE_GM_TIMES: [string, string][] = [[`10m`, `10 minutes`], [`1h`, `an hour`], [`1d`, `a day`], [`7d`, `7 days, the most`]];

// Each kind's extras in the order offered (rollPrompts.ts: readRollArgs, readCheckArgs, withSecrecy, the time limit
// and on_timeout= in readTokens); an attack takes no DC, modifier, repeats or secrecy, a passive check nothing. A
// player's blind result is theirs and the GM's (task 85); a player's prompt may be hidden from the GM (task 88).
function extrasOf(kind: Kind, edgeOk: boolean, player: boolean): PromptEntry[] {
    const edge = edgeOk ? [extra(`adv`, `advantage`), extra(`dis`, `disadvantage`)] : [];
    const timed = [...LIMITS, extra(`on_timeout=`, `when time runs out`)];
    const hide = player ? [HIDE_GM] : [];
    if (kind === `reply`) return [QUOTE(`the question`), ...LIMITS, ...hide];
    if (kind === `choice`) return [QUOTE(`the question, then each option`), ...LIMITS];
    if (kind === `passive`) return [];
    if (kind === `attack`) {
        return [...edge, extra(`forced`, `you roll for them now`), ...timed, ...hide, QUOTE(`a reason the card shows`)];
    }
    return [
        ...edge,
        extra(`dc=`, `the difficulty, 1-99`),
        extra(`mod=`, `added to the roll: +2, -1, +1d4`),
        ...(kind === `skill` ? [extra(`ability=`, `another ability`), extra(`prof=`, `another proficiency`)] : []),
        extra(`repeat=`, `rolls each, 1-10`),
        extra(`group`, `did the group pass (several players, with a DC)`),
        extra(`blind`, player ? `only you and the GM see the result` : `only you see the result`),
        extra(`secret`, `only you see it all; you roll for them`),
        extra(`hidden_dc`, `the DC stays yours`),
        extra(`forced`, `you roll for them now`),
        ...timed,
        ...hide,
        QUOTE(`a reason the card shows`),
    ];
}

// The values an extra ending in "=" opens; null for one whose value is typed (dc=, mod=, repeat=)
function valuesOf(key: string, kind: Kind, system: string | undefined): PromptEntry[] | null {
    const skill = kind === `skill`;
    if ((key === `ability=` || key === `stat=`) && skill) {
        return ABILITIES.map((a) => ({name: `${key}${a.short.toLowerCase()}`, value: `${key}${a.short.toLowerCase()} `, note: a.label}));
    }
    if (key === `prof=` && skill) return (PROF_WORDS[system ?? ``] ?? []).map((word) => ({name: `prof=${word}`, value: `prof=${word} `}));
    if (key === `on_timeout=` && kind !== `reply` && kind !== `choice` && kind !== `passive`) {
        return [
            {name: `on_timeout=skip`, value: `on_timeout=skip `, note: `time's up, nothing rolled`},
            {name: `on_timeout=auto`, value: `on_timeout=auto `, note: `you roll for them`},
            {name: `on_timeout=gm`, value: `on_timeout=gm `, note: `you're told`},
        ];
    }
    if (key === `hide_gm=`) {
        return HIDE_GM_TIMES.map(([time, note]) => ({name: `hide_gm=${time}`, value: `hide_gm=${time} `, note}));
    }
    return null;
}

function extrasStep(
    words: string[], {kind, edge}: { kind: Kind, edge: boolean }, fragment: string, forcedCommand: boolean, tags: TagSet,
    player: boolean,
): PromptStep | null {
    const typed = fragment.toLowerCase();
    // Digits are the GM's own (a dice ending "+ 1", a number): the time limits open once a unit is typed ("1h")
    if (/^["“@/]/.test(typed) || /^\d+$/.test(typed)) return null;
    const lower = words.map((w) => w.toLowerCase());
    // After "by" come the date and the time (promptDateToUtc rewrites them)
    const last = lower[lower.length - 1];
    if (last === `by` || (lower[lower.length - 2] === `by` && DATE_RE.test(last ?? ``))) return null;

    const key = typed.includes(`=`) ? typed.slice(0, typed.indexOf(`=`) + 1) : null;
    if (key && player && GM_EXTRAS.has(key)) return null;
    if (key && !player && PLAYER_EXTRAS.has(key)) return null;
    if (key) {
        const values = valuesOf(key, kind, tags.system)?.filter((entry) => entry.name.startsWith(typed));
        return values?.length ? {step: `extras`, title: key, items: values} : null;
    }

    const used = new Set(lower.map((w) => w.includes(`=`) ? w.slice(0, w.indexOf(`=`) + 1) : w));
    const has = (word: string) => used.has(word);
    const timed = has(`by`) || lower.some((w) => DURATION_RE.test(w));
    const quoted = words.some((w) => /^["“]/.test(w));
    // A forced or secret prompt needs someone to roll for: the chat box refuses an open one (forcedWithoutPlayer,
    // promptSendPlan)
    const targeted = words.some(isTarget);
    const left = extrasOf(kind, edge, player).filter(({name}) => {
        if (player && GM_EXTRAS.has(name)) return false;
        // Hidden from the GM: once a player is picked (decision 7: never a group or no one), and only once
        if (name === `hide_gm=`) return words.some((w) => MENTION_RE.test(w)) && !has(`hide_gm=`);
        if (name === `adv` || name === `dis`) return !has(`adv`) && !has(`dis`) && !has(`edge=`);
        if (name === `blind`) return !has(`blind`) && !has(`secret`);
        if (name === `secret`) return targeted && !has(`blind`) && !has(`secret`);
        if (name === `hidden_dc`) return has(`dc=`) && !has(`hidden_dc`);
        if (name === `forced`) return targeted && !forcedCommand && !has(`forced`);
        if (name === `on_timeout=`) return timed && !has(`on_timeout=`);
        if (name === `ability=`) return !has(`ability=`) && !has(`stat=`);
        if (name === `"…"`) return kind === `choice` || !quoted;
        if (LIMITS.some((limit) => limit.name === name)) return !timed;
        return !has(name);
    });
    const items = left.filter(({name}) => name.startsWith(typed));
    return items.length ? {step: `extras`, title: `Extras`, items: items.slice(0, MAX_PROMPT_OPTIONS)} : null;
}

// ---------- The step at the cursor ----------

// Whether the cursor is inside a "…" of a "/prompt" line (a reason, a question, an option): the writer's own words
export function inPromptQuote(line: string): boolean {
    const command = PROMPT_HEAD_RE.exec(line);
    if (!command) return false;
    const rest = line.slice(command[0].length);
    return (rest.match(/"/g)?.length ?? 0) % 2 === 1 || (rest.match(/“/g)?.length ?? 0) > (rest.match(/”/g)?.length ?? 0);
}

// line: the message up to the cursor, mentions as <@id> (editorTools.offset.lineBeforeCursor); fragment: the word at
// the cursor; player: the line is a player's, the GM allowed them to prompt (task 85). Null when this isn't a "/prompt"
// line past its command, inside quotes, or nothing fits.
export function promptSuggestions(line: string, fragment: string, tags: TagSet, player = false): PromptStep | null {
    const command = PROMPT_HEAD_RE.exec(line);
    if (!command) return null;
    // A player's prompt is never forced (task 85): no steps after "/prompt!"
    if (player && command[1]) return null;
    // Inside a "…" (a reason, a question, an option): the GM's own words
    if (inPromptQuote(line)) return null;
    const rest = line.slice(command[0].length);

    // The finished words before the one at the cursor
    const done = rest.slice(0, rest.length - (/\S*$/.exec(rest)?.[0].length ?? 0));
    const tokens = [...done.matchAll(TOKEN_RE)].map((m) => m[3] ?? `"${m[1] ?? m[2] ?? ``}"`);
    const headAt = tokens.findIndex((t) => !isTarget(t) && t.toLowerCase() !== `forced` && !/^["“]/.test(t));
    const forced = !!command[1] || tokens.some((t) => t.toLowerCase() === `forced`);
    if (headAt < 0) return askStep(fragment, tags, forced, player);

    const kind = kindOf(tokens, headAt, tags);
    // Whom: right after the first word, while nothing names a target
    if (headAt === tokens.length - 1 && !tokens.some(isTarget)) {
        if (fragment.startsWith(`/`)) return null;
        return {step: `whom`, title: `Whom`, playersOnly: kind.kind === `reply`};
    }
    return extrasStep(tokens, kind, fragment, !!command[1], tags, player);
}
