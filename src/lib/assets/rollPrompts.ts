// Prompts: the GM asks one player for a roll, a reply or a choice with a chat message. The command follows the
// owner's spec (fableUpdates2/design/prompt-tag-spec.md); this version reads the part of it the chat can act on today:
//
//   /prompt skill.stealth <@userId>                    a tag path names the roll; the player's sheet gives the bonus
//   /prompt athletics <@userId> 10m "climb the cliff"  an ending only one path has works too; 10m / 2h / 3d: time limit
//   /prompt roll <@userId> 2d6 + 1                     roll: dice, rolled as written
//   /prompt save.dex <@userId> by 2026-11-26T01:00Z    by: a UTC time (the chat box writes it from the GM's clock)
//   /prompt reply <@userId> "What do you do?" 1h       reply: the player's post (they get the talking stick)
//   /prompt choice <@userId> "Which way?" "Left" "Right"  choice: the first "…" asks, each further one is an option
//   /prompt athletics <@userId> adv ability=con prof=expertise   a roll's edge and a skill's ability / proficiency
//   /prompt attack <@userId> longsword                 attack: a weapon on the player's sheet, then its damage; no
//                                                      weapon: the player picks one of theirs (fableUpdates2 task 37)
//
// A roll prompt's args (fableUpdates2 task 30): adv / dis / edge=±1 roll the d20 as 2d20kh1 / 2d20kl1 (dice: only one
// single d20 takes it); ability= / stat= and prof= give a skill another ability or proficiency ([athletics:con]).
// Task 29: dc=15 judges each roll (D&D 5e Success / Failure, Pathfinder four degrees), mod=+2 / mod=+1d4 joins the roll,
// repeat=3 has each asked player roll three times, and group says whether the group passed (at least half succeed).
// Task 32: blind has the player roll while only the GM sees the result; secret keeps the prompt, the roll and the
// result the GM's (their browser rolls for the player); hidden_dc keeps the DC from the players (a GM-only note);
// passive.perception (or "passive perception") shows the GM each asked player's passive value, nothing rolled.
// Task 88: hide_gm=1d hides a player's prompt from the GM for that time (1m to 7d, hideGm); the database sets the time
// from the word, and its replies are hidden the same way.
//
// The tags come from the game's tag tree (fableUpdates2 task 33: tag_nodes, read by tags.ts; until it has loaded, the
// lists in the code). A prompt sent with its tag's id (prompt_tag_id) reads that node, so a rename or a move never
// breaks it; "5e:athletics" looks in that system's pack only. The GM's own tags (homebrew, fableUpdates2 task 36) are
// looked up first and may roll a formula of their own ("1d20 + [wisdom] + 2").
//
// Tokens are read by their shape, so their order doesn't matter. The text is the prompt's identifier (nothing else
// marks a message as one), so the GM can type a prompt as well as send one from GM Tools. Only the GM's messages count,
// and those of a player the GM allowed (fableUpdates2 task 85: the database lets nobody else send a prompt; such a
// player's prompt never asks themselves, and can't have what playerPromptRefusal names); the callers check. A prompt is
// one line. Its target (fableUpdates2 task 28): players picked from the @ list (<@id>,
// one or more), @party, @all, @none or no target (open), or @char:Name; a reply asks one picked player only.
import {ABILITIES, DND5E_SKILL_LABELS, PF2E_SKILL_LABELS} from "@/lib/character/options";
import {capitalize} from "@/lib/util/strings";

// Whom a prompt asks (the spec's "target"). Groups are read against the current seats when shown (askedPlayers), so a
// player who joins later is asked too.
export type PromptTarget =
    | { kind: `players`, ids: string[] } // picked from the @ list, in the order written
    | { kind: `party` }                  // @party: the seated players whose character is alive
    | { kind: `all` }                    // @all: every seated player
    | { kind: `open` }                   // @none, or no target: anyone seated; the first answer claims it
    | { kind: `char`, name: string };    // @char:Sir_Grog: the seated player whose living character is "Sir Grog"

// What happens when a roll prompt's time runs out (fableUpdates2 task 31, on_timeout=): skip reads "Time's up" (the
// default, decision 4), auto has the GM's browser roll for the player, gm tells the GM
export type OnTimeout = `skip` | `auto` | `gm`;

// Who sees a roll prompt's rolls (fableUpdates2 task 32): everyone; blind: the asked player rolls, and only the GM sees
// the result (the roll function makes it GM-only); secret: the prompt, the roll and the result are the GM's only (the
// GM's browser rolls for the player at once)
export type Visibility = `everyone` | `blind` | `secret`;

// A player's prompt hidden from the GM (fableUpdates2 task 88, hide_gm=1d): for how long (null: not a time from the
// duration words), and the word as written
export type HideGm = { ms: number | null, token: string };

export type RollPrompt = {
    target: PromptTarget;
    tag: string;             // the identifier: a tag path ("skill.stealth"), "roll" for dice, "attack" for an attack
    tagId: string | null;    // the tag's tag_nodes id (task 33); null for dice, an attack, an unknown tag, or the code's lists
    label: string;           // what the card asks for ("Stealth", "2d6 + 1", "Athletics (Con) with advantage")
    formula: string;         // what the Roll button sends after /roll ("" for an attack without a weapon)
    reason: string | null;   // the "…" text
    unused: string[];        // tokens the spec gives a meaning this version doesn't act on yet ("hidden_dc", "vs=@goblin")
    deadline: number | null; // the end of the time limit (ms), or null without one
    forced: boolean;         // "/prompt!" or "forced": the GM's browser rolls for the asked players at once (task 31)
    onTimeout: OnTimeout;
    // An attack (task 37): the weapon named ("Longsword"; null: each asked player picks one of theirs) and the edge
    attack?: { weapon: string | null, edge: Edge };
    // Task 29 (never on an attack): dc= the difficulty each roll is judged against; mod= what joins the formula, with its
    // sign ("+2", "-1", "+1d4"); repeat= how many rolls each asked player makes (1 without it); group: the card says
    // whether the group passed
    dc: number | null;
    mod: string | null;
    repeat: number;
    group: boolean;
    // Task 32 (never on an attack or a passive check): who sees the rolls; hiddenDc: the DC is kept from the players
    // (the GM's browser sends it in a GM-only note, not in the text); passive: a passive check's skill ("perception"),
    // nothing to roll
    visibility: Visibility;
    hiddenDc: boolean;
    passive?: string;
    hideGm?: HideGm; // task 88: only a player's prompt may be sent with it (playerPromptRefusal, promptSendPlan)
};

// A reply or choice prompt: the spec's two verbs that aren't rolls
export type TalkPrompt = {
    verb: `reply` | `choice`;
    target: PromptTarget;    // a reply: always one picked player (it hands them the talking stick)
    question: string | null; // reply: every "…" joined (optional); choice: the first "…"
    options: string[];       // choice: each further "…"; reply: none
    unused: string[];        // words and args this version doesn't act on
    deadline: number | null;
    hideGm?: HideGm;         // task 88, as on a roll prompt
};

export type Prompt = RollPrompt | TalkPrompt;

// An asked player's counted roll on an attack prompt (task 37), as chatWindow.tsx reads it: the weapon it names (its
// first [tag]; null for dice without one), its result's message id once in, whether that result is an error, whether
// the GM rolled it for them, and whether a damage roll replied to that result
export type AttackRoll = { weapon: string | null, result: string | null, failed: boolean, forced: boolean, damage: boolean };

// How a roll did against a prompt's DC (task 29): D&D 5e has success and failure, Pathfinder all four
export type Outcome = `critical success` | `success` | `failure` | `critical failure`;

// An asked player's counted roll on a roll prompt (task 29), as chatWindow.tsx reads it: its result's message id once
// in, the result's total (after the GM's adjustments) and natural d20, whether the result is an error, and its outcome
// against the prompt's DC (null without a DC, in a system without outcomes, or before the result)
export type CountedRoll = {
    result: string | null, total: number | null, natural: number | null, failed: boolean, outcome: Outcome | null,
};

// A GM's prompt as the chat shows it (chatWindow.tsx builds it, chatMessage.tsx draws it): the prompt, whom it asks
// now (or open), each answer in time by player (a choice's pick, else ""; an open prompt holds only the player who
// claimed it), and a key that changes whenever any of that does, for the row's memo. An attack prompt (task 37) also
// has each player's attack roll, and, without a weapon, the reader's own weapon names (null: no character; not set
// until the roster has loaded). Any other roll prompt has each player's counted rolls, in order (task 29). Task 32: a
// hidden DC as the GM's note gives it (only the GM's browser has the note), and a passive check's value for each asked
// player (null: none). by: who sent the prompt, the GM or a player the GM allowed (task 85). Task 89: revealed: its
// sender revealed it (to the GM or to everyone, and when); for the reader's own prompt, what its Reveal buttons need:
// gmHiddenUntil, the end of its hiding from the GM (task 88; null without one), and stillHidden, whether "Reveal to
// everyone" would show anything.
export type PromptState = {
    prompt: Prompt, by: string, asked: string[], open: boolean, answers: Map<string, string>, key: string,
    attacks?: Map<string, AttackRoll>, weapons?: string[] | null, rolls?: Map<string, CountedRoll[]>,
    hiddenDc?: number, passives?: Map<string, number | null>,
    revealed: PromptReveal | null, gmHiddenUntil?: number | null, stillHidden?: boolean,
};

// A prompt its sender revealed (fableUpdates2 task 89; the message's revealed_to and revealed_at, which only the
// database function reveal_prompt sets)
export type PromptReveal = { to: `gm` | `everyone`, at: string };

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
const UNIT_MS: Record<string, number> = {m: MINUTE, h: HOUR, d: DAY};
// The longest a prompt can be hidden from the GM (task 88; the database refuses longer)
export const MAX_HIDE_GM = 7 * DAY;

// "/prompt" or "/prompt!" (forced) and the rest of the line; one line only
const PROMPT_RE = /^\s*\/prompt(!?)(?=\s|$)(.*)$/i;
// A token: "a reason" (straight or curly quotes), or a run of non-spaces
const TOKEN_RE = /"([^"]*)"|“([^”]*)”|(\S+)/g;
const MENTION_RE = /^<@([0-9a-fA-F-]{36})>$/;
// The group words (any case), and @char:Name ("_" for a space in the name)
const GROUP_TARGETS: Record<string, PromptTarget> = {[`@party`]: {kind: `party`}, [`@all`]: {kind: `all`}, [`@none`]: {kind: `open`}};
const CHAR_RE = /^@char:(\S+)$/i;
const DURATION_RE = /^([1-9]\d{0,2})([mhd])$/i;
const UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{1,2}:\d{2}$/;
// The spec's bare flags, set aside with the key=value args: a roll prompt takes adv / dis from them (readRollArgs),
// group (task 29) and blind / secret / hidden_dc (task 32, withSecrecy). "forced" (like "/prompt!") is read on its own
// (task 31).
const FLAGS = new Set([`adv`, `dis`, `group`, `secret`, `blind`, `hidden_dc`]);
// on_timeout=auto|skip|gm (task 31); any other value stays not used
const ON_TIMEOUT_RE = /^on_timeout=(auto|skip|gm)$/i;
// hide_gm=<time> (task 88): the time is read with DURATION_RE
const HIDE_GM_RE = /^hide_gm=(.*)$/i;
const TALK_VERBS = new Set([`reply`, `choice`]);
// A typed choice has 2 to 10 options; fewer or more and it stays a plain message
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 10;
// How dice start: "2d6 + 1", "[perception]", "(1d6 + 2) * 2", "d20"
const DICE_START_RE = /^(?:[\d[(+-]|d\d)/i;
// What the GM types after "by": a date and time on their own clock (rewritten by promptDateToUtc before sending)
const BY_LOCAL_RE = /(^|\s)by\s+(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?=\s|$)/i;
// The edge function's own check for a roll (command_roll index.ts)
const ROLL_RE = /^\s*\/roll(?:\s|$)/i;
// A roll's "as <@id>" at the end: the GM rolling for that player (task 31; the edge function's AS_PLAYER, which also
// checks that the author is the GM)
const ROLL_AS_RE = /\s+as\s+<@([0-9a-fA-F-]{36})>$/i;
// A GM's "/roll … as @Name" as typed, before the name is made a mention
const ROLL_AS_NAME_RE = /^([^\n]*\sas\s+)@([^\n]+?)\s*$/i;

export const isRollCommand = (text: string | null | undefined) => ROLL_RE.test(text ?? ``);

// The player a "/roll … as <@id>" is for, or null (task 31)
export const rollAsPlayer = (text: string | null | undefined): string | null =>
    isRollCommand(text) ? ROLL_AS_RE.exec((text ?? ``).trim())?.[1] ?? null : null;

// The GM's roll for a player, as their browser sends it in reply to a prompt
export const forcedRollCommand = (formula: string, playerId: string) => `/roll ${formula} as <@${playerId}>`;

// Before a GM's "/roll … as @Name" is sent (task 31, as promptNamesToMentions does for "/prompt" lines): a name that is
// exactly one seated player's (any case) becomes their <@id>. Anything else is sent as typed.
export function rollAsNameToMention(text: string, players: { id: string, name: string }[]): string {
    const match = isRollCommand(text) ? ROLL_AS_NAME_RE.exec(text) : null;
    if (!match) return text;
    const name = match[2].trim().toLowerCase();
    const hits = players.filter((p) => p.name?.trim().toLowerCase() === name);
    return hits.length === 1 ? `${match[1]}<@${hits[0].id}>` : text;
}
export const startsLikeDice = (text: string) => DICE_START_RE.test(text.trim());

export type RollTag = {
    path: string;       // "skill.sleight_of_hand": labels of [a-z0-9_] joined with "." (the spec's system packs)
    label: string;      // "Sleight of Hand"
    roll: string;       // the name the roll's [tag] lookup reads (supabaseMemory/edgeFunctions/command_roll/character_stats.ts)
    aliases?: string[]; // other names a typed prompt may use ("dex_save"; old names after a rename)
    id?: string;        // its tag_nodes id, when it comes from the tree (fableUpdates2 task 33)
    formula?: string;   // a homebrew tag's own dice, sent instead of 1d20 + [roll] (defaults.formula, task 36)
};
export type RollGroup = { label: string, tags: RollTag[] };

// animalHandling -> animal_handling
const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const skillTags = (labels: Record<string, string>): RollTag[] =>
    Object.entries(labels).map(([key, label]) => ({path: `skill.${snake(key)}`, label, roll: label.toLowerCase()}));

// What GM Tools offered per system before the tag tree (task 20), and the paths a typed prompt resolved against: now
// the fallback until the tree has loaded (codeTags). A group with one tag is sent on its first click. Systems without
// a character sheet have none (dice only).
function codeGroups(system: string | undefined): RollGroup[] {
    if (system === `dnd5e`) {
        const abilities = ABILITIES.map((a) => ({short: a.short.toLowerCase(), label: a.label}));
        return [
            {
                label: `Ability check`,
                tags: abilities.map((a) => ({path: `ability.${a.short}`, label: `${a.label} check`, roll: a.label.toLowerCase()})),
            },
            {
                label: `Saving throw`,
                tags: abilities.map((a) => ({
                    path: `save.${a.short}`, label: `${a.label} save`, roll: `${a.short} save`, aliases: [`${a.short}_save`],
                })),
            },
            {label: `Skill`, tags: skillTags(DND5E_SKILL_LABELS)},
            {label: `Initiative`, tags: [{path: `check.dex.initiative`, label: `Initiative`, roll: `initiative`}]},
        ];
    }
    if (system === `pf2e`) {
        return [
            {label: `Perception`, tags: [{path: `perception`, label: `Perception`, roll: `perception`}]},
            {
                label: `Saving throw`,
                tags: [
                    {path: `save.fort`, label: `Fortitude save`, roll: `fortitude save`, aliases: [`fortitude`, `fort_save`]},
                    {path: `save.ref`, label: `Reflex save`, roll: `reflex save`, aliases: [`reflex`, `ref_save`]},
                    {path: `save.will`, label: `Will save`, roll: `will save`},
                ],
            },
            {label: `Skill`, tags: skillTags(PF2E_SKILL_LABELS)},
        ];
    }
    return [];
}

// ---------- The game's tags: its tag tree, or the lists in the code (fableUpdates2 task 33) ----------

// A tag_nodes row as tags.ts reads it (the path as stored, with "."). Only a node with a roll can be asked for.
export type TagNode = {
    id: string;
    layer: `core` | `pack` | `homebrew`;
    path: string;
    label: string;
    aliases: string[];
    roll: string | null; // defaults.roll: the [tag] the dice roller reads
    formula: string | null; // defaults.formula: a homebrew tag's own dice ("1d20 + [wisdom] + 2"; task 36)
    mapsTo: string | null;  // maps_to: the id of the core node it maps to
    order: number;       // defaults.order: its place among its siblings
    deprecated: boolean;
};

type KeyedTag = RollTag & { keys: string[] };

// What prompts read tags from: the game's system (prof= words, Pathfinder lores), GM Tools' menu, the tags a typed
// prompt is looked up in (the game's homebrew first, then its pack; core nodes aren't rolled, so there is no
// cross-system fallback), and every node by id, deprecated ones too, so an old prompt still reads.
export type TagSet = {
    system: string | undefined;
    groups: RollGroup[];
    homebrew: KeyedTag[];
    pack: KeyedTag[];
    byId: Map<string, RollTag>;
    // The tree's damage types, for the /roll suggestions (fableUpdates2 task 61): every node under Damage that isn't
    // retired, as its label in lower case, each once. They have nothing to roll, so they aren't in pack or homebrew.
    damageTypes: string[];
};

// A typed tag as a path: lower case, its parts joined with "." (">", the old separator, read as "."; task 90)
const toPath = (word: string) => word.toLowerCase().replace(/>/g, `.`);

// Besides its path, a tag is known by its label ("dexterity_save") and its aliases (read like typed paths)
const keyed = (tag: RollTag): KeyedTag =>
    ({...tag, keys: [tag.label.toLowerCase().replace(/\s+/g, `_`), ...(tag.aliases ?? []).map(toPath)]});

// The lists in the code (codeGroups), until the game's tree has loaded or when it can't: no ids. Built once per system.
const codeCache = new Map<string, TagSet>();
export function codeTags(system: string | undefined): TagSet {
    let tags = codeCache.get(system ?? ``);
    if (!tags) {
        const groups = codeGroups(system);
        tags = {system, groups, homebrew: [], pack: groups.flatMap((g) => g.tags).map(keyed), byId: new Map(), damageTypes: []};
        codeCache.set(system ?? ``, tags);
    }
    return tags;
}

// The damage types under the tree's Damage (task 61): the core's and a pack's in their order, then the GM's own by
// label; labels in lower case, each once. A node with something to roll (a roll name, a formula) is a roll filed
// there, not a type.
function treeDamageTypes(nodes: TagNode[]): string[] {
    const under = nodes.filter((n) => n.path.startsWith(`damage.`) && !n.deprecated && n.roll === null && n.formula === null);
    const ordered = [
        ...under.filter((n) => n.layer !== `homebrew`).sort((a, b) => a.order - b.order),
        ...under.filter((n) => n.layer === `homebrew`).sort((a, b) => a.label.localeCompare(b.label)),
    ];
    return [...new Set(ordered.map((n) => n.label.trim().toLowerCase()).filter(Boolean))];
}

// The game's tree. GM Tools gets a group per pack top node with something to roll under it, in the pack's order
// (depth first by defaults.order); a group with one tag shows that tag ("Initiative", "Perception"). The game's
// homebrew tags (task 36) join their top node's group after the pack's tags, by label; one with a pack tag's path takes
// that tag's place; those under a top the pack doesn't have go in a "Homebrew" group at the end. Deprecated nodes are
// left out of the menu and of typed prompts, but still read by id.
export function treeTags(system: string | undefined, nodes: TagNode[]): TagSet {
    const tagOf = (n: TagNode): RollTag => ({
        id: n.id, path: n.path, label: n.label, roll: n.roll ?? n.label.toLowerCase(), aliases: n.aliases,
        ...(n.formula ? {formula: n.formula} : {}),
    });
    const order = new Map(nodes.filter((n) => n.layer === `pack`).map((n) => [n.path, n.order]));
    const place = (path: string) =>
        path.split(`.`).map((_, i, parts) => order.get(parts.slice(0, i + 1).join(`.`)) ?? 0);
    const byPlace = (a: TagNode, b: TagNode) => {
        const pa = place(a.path), pb = place(b.path);
        for (let i = 0; i < Math.min(pa.length, pb.length); i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
        return pa.length - pb.length;
    };
    // A node can be asked for when it has something to roll: a roll name, or a homebrew formula
    const rolled = (n: TagNode) => n.roll !== null || n.formula !== null;
    const usable = (layer: TagNode[`layer`]) =>
        nodes.filter((n) => n.layer === layer && rolled(n) && !n.deprecated).sort(byPlace);
    const pack = usable(`pack`);
    const homebrew = usable(`homebrew`);
    const tops = nodes.filter((n) => n.layer === `pack` && !n.path.includes(`.`) && !n.deprecated).sort(byPlace);
    const under = (top: string) => (n: TagNode) => n.path === top || n.path.startsWith(`${top}.`);
    const groupOf = (label: string, list: TagNode[]): RollGroup =>
        ({label: list.length === 1 ? list[0].label : label, tags: list.map(tagOf)});
    const groups = tops
        .map((top): RollGroup => {
            const own = pack.filter(under(top.path)).map((n) => homebrew.find((h) => h.path === n.path) ?? n);
            const extra = homebrew.filter((h) => under(top.path)(h) && !own.includes(h))
                .sort((a, b) => a.label.localeCompare(b.label));
            return groupOf(top.label, [...own, ...extra]);
        })
        .filter((group) => group.tags.length > 0);
    const topPaths = new Set(tops.map((top) => top.path));
    const loose = homebrew.filter((h) => !topPaths.has(h.path.split(`.`)[0]))
        .sort((a, b) => a.path.localeCompare(b.path));
    if (loose.length > 0) groups.push(groupOf(`Homebrew`, loose));
    return {
        system, groups,
        homebrew: homebrew.map((n) => keyed(tagOf(n))),
        pack: pack.map((n) => keyed(tagOf(n))),
        // Only nodes with something to roll: an id can't turn a prompt into a roll the dice roller can't read
        byId: new Map(nodes.filter(rolled).map((n) => [n.id, tagOf(n)])),
        damageTypes: treeDamageTypes(nodes),
    };
}

// ---------- The prompt dialog's search (fableUpdates2 task 34) ----------

// Lower case, and anything but letters and digits ("_", ">", ".", spaces) as one space
const searchWords = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ` `).trim();

// How well a name matches the search, best first: 0 the whole name, 1 its start, 2 a word's start, 3 the words'
// initials ("soh": Sleight of Hand), 4 anywhere, 5 its letters in order; null for no match. Initials and letters in
// order only for labels and aliases: every skill's path starts with "skill", which would match too much.
function matchRank(name: string, query: string, loose: boolean): number | null {
    const words = searchWords(name);
    if (!words) return null;
    if (words === query) return 0;
    if (words.startsWith(query)) return 1;
    if (` ${words}`.includes(` ${query}`)) return 2;
    if (!loose) return words.includes(query) ? 4 : null;
    if (!query.includes(` `) && words.split(` `).map((w) => w[0]).join(``).startsWith(query)) return 3;
    if (words.includes(query)) return 4;
    const letters = query.replace(/ /g, ``);
    let found = 0;
    for (const c of words) if (c === letters[found]) found++;
    return found === letters.length ? 5 : null;
}

// The menu's tags whose label, path or an alias matches what the GM typed, best match first; ties keep the menu's order
export function searchTags(tags: TagSet, text: string, limit = 12): RollTag[] {
    const query = searchWords(text);
    if (!query) return [];
    return tags.groups.flatMap((group) => group.tags)
        .map((tag, order) => {
            const ranks = [
                matchRank(tag.label, query, true), matchRank(tag.path, query, false),
                ...(tag.aliases ?? []).map((alias) => matchRank(alias, query, true)),
            ].filter((rank): rank is number => rank !== null);
            return {tag, order, rank: ranks.length ? Math.min(...ranks) : null};
        })
        .filter((hit): hit is { tag: RollTag, order: number, rank: number } => hit.rank !== null)
        .sort((a, b) => a.rank - b.rank || a.order - b.order)
        .slice(0, limit)
        .map((hit) => hit.tag);
}

// The spec's qualifier: "5e:athletics" (also "dnd5e:", and "pf2e:") is a tag in that system's pack only. Another
// prefix isn't a qualifier.
const QUALIFIERS = new Map([[`5e`, `dnd5e`], [`dnd5e`, `dnd5e`], [`pf2e`, `pf2e`]]);
const QUALIFIED_RE = /^([a-z0-9]+):(.+)$/i;
function qualifierOf(word: string): { system: string, rest: string } | null {
    const match = QUALIFIED_RE.exec(word);
    const system = match ? QUALIFIERS.get(match[1].toLowerCase()) : undefined;
    return match && system ? {system, rest: match[2]} : null;
}

// The tag a path names, looked up layer by layer (homebrew, then pack): the full path, else the one tag whose path
// ends with it ("athletics", "dex.initiative") or that is known by that name ("dexterity_save", "dex_save"). "group"
// for a category with no roll of its own ("skill", "check.dex"); null when unknown, or when several tags of a layer
// match ("dex": ability.dex and save.dex).
function resolveTag(path: string, layers: KeyedTag[][]): RollTag | `group` | null {
    for (const tags of layers) {
        const exact = tags.find((t) => t.path === path);
        if (exact) return exact;
        const matches = tags.filter((t) => t.path.endsWith(`.${path}`) || t.keys.includes(path));
        if (matches.length === 1) return matches[0];
        if (matches.length > 1) return null;
        if (tags.some((t) => t.path.startsWith(`${path}.`))) return `group`;
    }
    return null;
}

// A "/prompt" line's tokens by their shape: the target, the time limit, the "…" texts in order, the words, and the
// tokens this version doesn't act on; "/prompt!" or "forced", and on_timeout= (task 31; only a roll prompt uses them);
// hide_gm= (task 88).
// Null when it can't be a card: picked players mixed with a group word or two group words, any other @ word (a typed
// name, @room:…), or no words. No target is an open prompt (the spec: "@none (or no target)"). createdAt is the
// message's, for a time limit like "10m".
type PromptTokens = {
    target: PromptTarget, deadline: number | null, quotes: string[], words: string[], unused: string[],
    forced: boolean, onTimeout: { value: OnTimeout, token: string } | null, hideGm: HideGm | null,
};

function readTokens(text: string | null | undefined, createdAt: string | undefined): PromptTokens | null {
    const match = PROMPT_RE.exec(text ?? ``);
    if (!match) return null;

    let forced = !!match[1]; // "/prompt!"
    let onTimeout: PromptTokens[`onTimeout`] = null;
    let hideGm: HideGm | null = null;
    const picked: string[] = [];
    let group: PromptTarget | null = null;
    let deadline: number | null = null;
    const quotes: string[] = [];
    const unused: string[] = [];
    const words: string[] = [];
    const tokens = [...match[2].matchAll(TOKEN_RE)];
    const wordAt = (i: number) => tokens[i]?.[3] ?? ``;

    for (let i = 0; i < tokens.length; i++) {
        const [, straight, curly, word] = tokens[i];
        if (word === undefined) {
            const quote = (straight ?? curly ?? ``).trim();
            if (quote) quotes.push(quote);
            continue;
        }
        const mention = MENTION_RE.exec(word);
        if (mention) {
            if (group) return null; // picked players or a group, not both
            if (!picked.includes(mention[1])) picked.push(mention[1]);
            continue;
        }
        if (word.startsWith(`@`)) {
            if (group || picked.length > 0) return null; // one group, never with picked players
            const char = CHAR_RE.exec(word);
            group = GROUP_TARGETS[word.toLowerCase()] ?? (char ? {kind: `char`, name: char[1].replace(/_/g, ` `)} : null);
            if (!group) return null; // a typed @name that wasn't matched, @room:…: not a target this version reads
            continue;
        }
        const lower = word.toLowerCase();
        if (lower === `forced`) {
            forced = true;
            continue;
        }
        // on_timeout=: the first one counts, a repeat isn't used
        const timeout = ON_TIMEOUT_RE.exec(word);
        if (timeout && !onTimeout) {
            onTimeout = {value: timeout[1].toLowerCase() as OnTimeout, token: word};
            continue;
        }
        // hide_gm=: the first one counts (as the database reads it), a repeat isn't used
        const hide = HIDE_GM_RE.exec(word);
        if (hide && !hideGm) {
            const time = DURATION_RE.exec(hide[1]);
            hideGm = {ms: time ? Number(time[1]) * UNIT_MS[time[2].toLowerCase()] : null, token: word};
            continue;
        }

        // A time limit: 10m / 2h / 3d (also written "in 10m"), counted from the message's time, or "by <UTC>"
        if (lower === `in` && DURATION_RE.test(wordAt(i + 1))) continue;
        const duration = DURATION_RE.exec(word);
        if (duration) {
            const sent = Date.parse(createdAt ?? ``);
            if (deadline !== null || Number.isNaN(sent)) unused.push(word);
            else deadline = sent + Number(duration[1]) * UNIT_MS[duration[2].toLowerCase()];
            continue;
        }
        if (lower === `by` && UTC_RE.test(wordAt(i + 1))) {
            if (deadline !== null) unused.push(`by ${wordAt(i + 1)}`);
            else deadline = Date.parse(wordAt(i + 1));
            i++;
            continue;
        }
        // A date on someone's own clock that wasn't rewritten (typed in the message editor): shown, not used
        if (lower === `by` && DATE_RE.test(wordAt(i + 1))) {
            const withTime = TIME_RE.test(wordAt(i + 2));
            unused.push([`by`, wordAt(i + 1), withTime ? wordAt(i + 2) : ``].join(` `).trim());
            i += withTime ? 2 : 1;
            continue;
        }

        if (word.includes(`=`) || FLAGS.has(lower)) unused.push(word);
        else words.push(word);
    }

    if (words.length === 0) return null;
    const target: PromptTarget = picked.length > 0 ? {kind: `players`, ids: picked} : group ?? {kind: `open`};
    return {target, deadline, quotes, words, unused, forced, onTimeout, hideGm};
}

// ---------- A roll's edge, and a skill's other ability or proficiency (fableUpdates2 task 30) ----------

// edge=N: one step either way, as adv / dis (5e advantage and PF2e fortune don't stack): "edge=+2" is advantage
const EDGE_ARG_RE = /^edge=([+-]?\d{1,3})$/i;
const ABILITY_ARG_RE = /^(?:ability|stat)=([a-z]+)$/i;
const PROF_ARG_RE = /^prof=([a-z]+)$/i;
// "con" and "constitution" -> "con"
const ABILITY_WORDS = new Map(ABILITIES.flatMap((a): [string, string][] =>
    [[a.short.toLowerCase(), a.short.toLowerCase()], [a.label.toLowerCase(), a.short.toLowerCase()]]));
// The proficiency words a sheet uses (characterSheet.ts), as the roll's [skill:proficiency] reads them; also the
// prof= values the chat box suggests (promptSuggestions.ts, fableUpdates2 task 58)
export const PROF_WORDS: Record<string, string[]> = {
    dnd5e: [`none`, `half`, `proficient`, `expertise`],
    pf2e: [`untrained`, `trained`, `expert`, `master`, `legendary`],
};

export type Edge = -1 | 0 | 1;
type RollArgs = { edge: Edge, ability: string | null, prof: string | null, unused: string[] };

// What a roll prompt takes from its not-used tokens: the edge (when its roll has a d20 to take it) and a skill's
// ability= / prof= (the first valid one of each, when the tag is a skill). Advantage with disadvantage, or edge=0, is a
// normal roll. Anything else stays not used, in order.
function readRollArgs(tokens: string[], system: string | undefined, takesEdge: boolean, takesSkill: boolean): RollArgs {
    const args: RollArgs = {edge: 0, ability: null, prof: null, unused: []};
    let up = false, down = false, even = false;
    for (const token of tokens) {
        const lower = token.toLowerCase();
        const edge = EDGE_ARG_RE.exec(token);
        if (takesEdge && (edge || lower === `adv` || lower === `dis`)) {
            const step = edge ? Number(edge[1]) : lower === `adv` ? 1 : -1;
            if (step > 0) up = true;
            else if (step < 0) down = true;
            else even = true;
            continue;
        }
        const ability = ABILITY_WORDS.get(ABILITY_ARG_RE.exec(token)?.[1].toLowerCase() ?? ``);
        if (takesSkill && ability && !args.ability) {
            args.ability = ability;
            continue;
        }
        const prof = PROF_ARG_RE.exec(token)?.[1].toLowerCase() ?? ``;
        if (takesSkill && (PROF_WORDS[system ?? ``] ?? []).includes(prof) && !args.prof) {
            args.prof = prof;
            continue;
        }
        args.unused.push(token);
    }
    args.edge = even || (up && down) ? 0 : up ? 1 : down ? -1 : 0;
    return args;
}

const edgeD20 = (edge: Edge) => edge > 0 ? `2d20kh1` : edge < 0 ? `2d20kl1` : `1d20`;
export const edgeLabel = (edge: Edge) => edge > 0 ? ` with advantage` : edge < 0 ? ` with disadvantage` : ``;
// " (Con, Expertise)", as the roll's result names it (character_stats.ts)
const overrideLabel = ({ability, prof}: RollArgs) =>
    ability || prof ? ` (${[ability, prof].filter((w): w is string => !!w).map(capitalize).join(`, `)})` : ``;
// "[athletics:con:expertise]"
const tagWith = (roll: string, {ability, prof}: RollArgs) => `[${[roll, ability, prof].filter(Boolean).join(`:`)}]`;

// A dice term in a roll's text: "1d20", "d20", "2d6", "2d20kh1"
const DICE_TERM_RE = /(\d*)d(\d+)(k[hl]\d+)?/gi;

// The dice with their one single d20 rolled with the edge ("1d20 + 5" -> "2d20kh1 + 5"); null when they have no d20,
// several, or one that isn't single ("2d20"). [labels] are skipped.
function diceWithEdge(dice: string, edge: Edge): string | null {
    const masked = dice.replace(/\[[^\]]*]/g, (label) => ` `.repeat(label.length));
    const d20s = [...masked.matchAll(DICE_TERM_RE)].filter((m) => m[2] === `20`);
    if (d20s.length !== 1) return null;
    const [term, count, , keep] = d20s[0];
    if ((count !== `` && count !== `1`) || keep) return null;
    const at = d20s[0].index ?? 0;
    return dice.slice(0, at) + edgeD20(edge) + dice.slice(at + term.length);
}

// Whether dice take adv / dis (one single d20): which extras the chat box suggests (promptSuggestions.ts,
// fableUpdates2 task 58)
export const takesEdge = (dice: string) => diceWithEdge(dice, 1) !== null;

// ---------- An attack with a weapon from the sheet (fableUpdates2 task 37) ----------

// The attack roll with a weapon: "1d20 + [Longsword]" ("2d20kh1 + …" with advantage). The roll function reads the
// [weapon] as its attack bonus, and [Longsword damage] as its damage, each entry with its type (character_stats.ts).
export const attackFormula = (weapon: string, edge: Edge) => `${edgeD20(edge)} + [${weapon}]`;
export const damageFormula = (weapon: string) => `[${weapon} damage]`;

// The weapon a roll names: its first [tag], without an " attack" / ":attack" ending ("/roll 1d20 + [longsword]" ->
// "longsword"); null for a roll without one
export function weaponOfRoll(text: string | null | undefined): string | null {
    const tag = /\[([^\]]*)]/.exec(text ?? ``)?.[1].replace(/\s*(?::|\s)\s*(?:attack|atk)$/i, ``).trim();
    return tag || null;
}

// A weapon name that can go in a roll's [tag]: not empty, without [ or ]
export const rollableWeapon = (name: string) => !!name.trim() && !/[[\]]/.test(name);

// One that can also go in a prompt line: "/prompt attack <name>" reads back the same name with nothing set aside (no
// time limit, "…", @ word, flag or key=value in it)
export function promptableWeapon(name: string): boolean {
    if (!rollableWeapon(name)) return false;
    const tokens = readTokens(`/prompt attack ${name}`, undefined);
    return !!tokens && tokens.target.kind === `open` && tokens.quotes.length === 0 && tokens.unused.length === 0
        && tokens.deadline === null && !tokens.forced && !tokens.onTimeout
        && tokens.words.slice(1).join(` `).toLowerCase() === name.trim().split(/\s+/).join(` `).toLowerCase();
}

// ---------- A roll's DC, modifier, repeats and group, and how a roll did (fableUpdates2 task 29) ----------

const DC_ARG_RE = /^dc=(\d{1,2})$/i;
// A whole number or dice ("2", "-1", "+1d4", "d6"); no sign means +
const MOD_ARG_RE = /^mod=([+-]?)(\d{1,3}|\d{0,2}d\d{1,3})$/i;
const REPEAT_ARG_RE = /^repeat=(\d{1,2})$/i;
export const MAX_REPEAT = 10;
const MAX_DC = 99;

type CheckArgs = Pick<RollPrompt, `dc` | `mod` | `repeat` | `group`> & {
    repeatToken: string | null, groupToken: string | null, unused: string[],
};

// "+1d4" for mod=1d4, "-2" for mod=-2, "+1d6" for mod=d6; null for a zero ("0", "0d6", "1d0")
function modOf(sign: string, value: string): string | null {
    const dice = /^(\d*)d(\d+)$/i.exec(value);
    if (dice) {
        const count = dice[1] === `` ? 1 : Number(dice[1]);
        return count > 0 && Number(dice[2]) > 0 ? `${sign || `+`}${count}d${Number(dice[2])}` : null;
    }
    return Number(value) > 0 ? `${sign || `+`}${Number(value)}` : null;
}

// What a roll prompt takes from its not-used tokens: dc=1-99, mod=, repeat=1-10 and group, the first valid one of each.
// Anything else stays not used, in order.
function readCheckArgs(tokens: string[]): CheckArgs {
    const args: CheckArgs = {dc: null, mod: null, repeat: 1, group: false, repeatToken: null, groupToken: null, unused: []};
    for (const token of tokens) {
        const dc = Number(DC_ARG_RE.exec(token)?.[1] ?? 0);
        if (dc >= 1 && dc <= MAX_DC && args.dc === null) {
            args.dc = dc;
            continue;
        }
        const modMatch = MOD_ARG_RE.exec(token);
        const mod = modMatch ? modOf(modMatch[1], modMatch[2]) : null;
        if (mod && args.mod === null) {
            args.mod = mod;
            continue;
        }
        const repeat = Number(REPEAT_ARG_RE.exec(token)?.[1] ?? 0);
        if (repeat >= 1 && repeat <= MAX_REPEAT && args.repeatToken === null) {
            args.repeat = repeat;
            args.repeatToken = token;
            continue;
        }
        if (token.toLowerCase() === `group` && args.groupToken === null) {
            args.group = true;
            args.groupToken = token;
            continue;
        }
        args.unused.push(token);
    }
    return args;
}

// The prompt dialog's DC and Modifier fields as tokens ("dc=15", "mod=+2"); null for a value a prompt wouldn't use
export const dcToken = (text: string) => {
    const token = `dc=${text.trim()}`;
    return readCheckArgs([token]).dc !== null ? token : null;
};
export const modToken = (text: string) => {
    const token = `mod=${text.replace(/\s+/g, ``)}`;
    return readCheckArgs([token]).mod !== null ? token : null;
};

// The systems whose rolls are judged against a DC (decision 1); others show the total only
export const judgedSystem = (system: string | undefined) => system === `dnd5e` || system === `pf2e`;

// A roll prompt without a roll's DC, modifier, repeats or group (an attack, decision 6) and before its blind / secret /
// hidden_dc flags (task 32)
type BaseRollPrompt = Omit<RollPrompt, `dc` | `mod` | `repeat` | `group` | `visibility` | `hiddenDc`>;
type SecrecyPrompt = BaseRollPrompt & Pick<RollPrompt, `visibility` | `hiddenDc`>;
const NO_CHECK = {dc: null, mod: null, repeat: 1, group: false};

// The prompt with its DC, modifier, repeats and group. The modifier joins the formula ("1d20 + [athletics] + 2"). Set
// aside (shown as not used): repeat= on a forced or on_timeout=auto prompt (the roll function takes one GM roll per
// player and prompt, decision 4); group without several players to ask (one picked player, @char:, open), with repeats,
// or without a DC to judge by in a system that has outcomes (a hidden DC counts: the GM's note has it, task 32). A
// passive check (task 32) takes none of them.
function withCheckArgs(prompt: SecrecyPrompt, system: string | undefined): RollPrompt {
    if (prompt.attack || prompt.passive) return {...prompt, ...NO_CHECK};
    const args = readCheckArgs(prompt.unused);
    const repeatAside = args.repeat > 1 && (prompt.forced || prompt.onTimeout === `auto`);
    const repeat = repeatAside ? 1 : args.repeat;
    const {target} = prompt;
    const several = target.kind === `party` || target.kind === `all` || (target.kind === `players` && target.ids.length > 1);
    const noDc = args.dc === null && !prompt.hiddenDc;
    const groupAside = args.group && (!several || repeat > 1 || noDc || !judgedSystem(system));
    return {
        ...prompt,
        formula: args.mod ? `${prompt.formula} ${args.mod[0]} ${args.mod.slice(1)}` : prompt.formula,
        dc: args.dc, mod: args.mod, repeat, group: args.group && !groupAside,
        unused: [...args.unused, ...(repeatAside ? [args.repeatToken!] : []), ...(groupAside ? [args.groupToken!] : [])],
    };
}

// A dice term in a result's log (diceLog.ts reads the same shape): a kh / kl term lists the dice that don't count; a
// GM modifier's die has a source (task 35)
type LogTerm = { kind?: unknown, sides?: unknown, rolls?: unknown, dropped?: unknown, source?: unknown };

// A result's total (log.total: after the GM's adjustments, task 18) and its natural d20: the kept die of the roll's one
// d20 term that isn't a modifier's; null without exactly one such term keeping one die (decision 9)
export function rollNumbers(log: unknown): { total: number | null, natural: number | null } {
    const read = (log ?? {}) as { total?: unknown, groups?: unknown };
    const total = typeof read.total === `number` && Number.isFinite(read.total) ? read.total : null;
    const groups: unknown[] = Array.isArray(read.groups) ? read.groups : [];
    const d20s = groups
        .flatMap((group) => {
            const terms = (group as { terms?: unknown } | null)?.terms;
            return Array.isArray(terms) ? terms as LogTerm[] : [];
        })
        .filter((term) => term?.kind === `dice` && Number(term.sides) === 20 && !term.source);
    if (d20s.length !== 1) return {total, natural: null};
    const rolls = Array.isArray(d20s[0].rolls) ? d20s[0].rolls.map(Number) : [];
    const dropped = Array.isArray(d20s[0].dropped) ? d20s[0].dropped.map(Number) : [];
    const kept = rolls.filter((_, i) => !dropped.includes(i));
    return {total, natural: kept.length === 1 ? kept[0] : null};
}

const DEGREES: Outcome[] = [`critical failure`, `failure`, `success`, `critical success`];

// How a roll did against the DC (decisions 1 and 9). D&D 5e: success when the total reaches the DC (a natural 20 or 1
// on a check changes nothing). Pathfinder 2e: DC+10 or more a critical success, DC-10 or less a critical failure; a
// natural 20 one step up, a natural 1 one step down. Other systems: null (the total only).
export function rollOutcome(system: string | undefined, dc: number, total: number, natural: number | null): Outcome | null {
    if (system === `dnd5e`) return total >= dc ? `success` : `failure`;
    if (system !== `pf2e`) return null;
    let degree = total >= dc + 10 ? 3 : total >= dc ? 2 : total <= dc - 10 ? 0 : 1;
    if (natural === 20) degree = Math.min(3, degree + 1);
    else if (natural === 1) degree = Math.max(0, degree - 1);
    return DEGREES[degree];
}

export const succeeded = (outcome: Outcome | null) => outcome === `success` || outcome === `critical success`;

// The group passes when at least half of the asked players succeed (decision 3, the spec's rule)
export const groupPasses = (successes: number, asked: number) => asked > 0 && successes * 2 >= asked;

// ---------- Secret and blind rolls, a hidden DC, passive checks (fableUpdates2 task 32) ----------

const SECRECY_FLAGS = new Set([`blind`, `secret`, `hidden_dc`]);

// The prompt with its blind / secret / hidden_dc flags, the first of each. Not on an attack (its player needs the
// result for "Roll damage") or a passive check (the GM's only anyway): there they stay not used. secret makes the
// prompt forced (the GM's browser rolls for the asked players at once) and wins over blind, which is then set aside.
function withSecrecy(prompt: BaseRollPrompt): SecrecyPrompt {
    if (prompt.attack || prompt.passive) return {...prompt, visibility: `everyone`, hiddenDc: false};
    const taken = new Map<string, string>();
    const unused: string[] = [];
    for (const token of prompt.unused) {
        const lower = token.toLowerCase();
        if (SECRECY_FLAGS.has(lower) && !taken.has(lower)) taken.set(lower, token);
        else unused.push(token);
    }
    const secret = taken.has(`secret`);
    const blind = taken.get(`blind`);
    return {
        ...prompt, forced: prompt.forced || secret,
        visibility: secret ? `secret` : blind ? `blind` : `everyone`, hiddenDc: taken.has(`hidden_dc`),
        unused: secret && blind ? [...unused, blind] : unused,
    };
}

// A passive check's skill: "passive.perception" or "passive perception" -> "perception"; null for anything else
function passiveSkill(words: string[]): string | null {
    const path = toPath(words[0]);
    if (path === `passive`) return words.length > 1 ? words.slice(1).join(` `).toLowerCase() : null;
    if (!path.startsWith(`passive.`)) return null;
    return path.slice(`passive.`.length).replace(/[._]+/g, ` `).trim() || null;
}

// The GM's note replying to a hidden_dc prompt: "dc=15" -> 15; null for anything else
const DC_NOTE_RE = /^\s*dc=(\d{1,2})\s*$/i;
export function hiddenDcNote(text: string | null | undefined): number | null {
    const dc = Number(DC_NOTE_RE.exec(text ?? ``)?.[1] ?? 0);
    return dc >= 1 && dc <= MAX_DC ? dc : null;
}

// A "/prompt" line without its dc= words (outside "…"), each with the spaces before it
function withoutDcWords(text: string): string {
    const match = PROMPT_RE.exec(text);
    if (!match) return text;
    const rest = match[2];
    let out = text.slice(0, text.length - rest.length);
    let from = 0;
    for (const token of rest.matchAll(TOKEN_RE)) {
        if (token[3] === undefined || !/^dc=/i.test(token[3])) continue;
        const at = token.index ?? 0;
        out += rest.slice(from, at).replace(/\s+$/, ``);
        from = at + token[3].length;
    }
    return out + rest.slice(from);
}

// What the GM's browser sends for a line (the chat box and the prompt dialog): GM-only (visibleTo `[]`) for a secret
// prompt and a passive check; for a hidden DC the text without its dc= words, then the GM-only note "dc=15" replying to
// it (a GM-only prompt keeps its DC in the text). Refused: a secret prompt with nobody to roll for (like a forced one),
// and hidden_dc without a DC, and hide_gm= (task 88: only a player's prompt is hidden from the GM). Anything else is
// sent as it is, for everyone.
export type PromptSend = { text: string, visibleTo: string[] | null, note: string | null };
export function promptSendPlan(text: string, tags: TagSet): PromptSend | { error: string } {
    if (hideGmWord(text) !== null) return {error: `Only a player's prompt can be hidden from the GM.`};
    const prompt = readRollPrompt(text, new Date().toISOString(), tags);
    if (!prompt) return {text, visibleTo: null, note: null};
    if (prompt.visibility === `secret` && prompt.target.kind === `open`) {
        return {error: `A secret roll needs a player or a group.`};
    }
    if (prompt.hiddenDc && prompt.dc === null) return {error: `A hidden DC needs a DC, like dc=15.`};
    const gmOnly = prompt.visibility === `secret` || !!prompt.passive;
    if (gmOnly || !prompt.hiddenDc) return {text, visibleTo: gmOnly ? [] : null, note: null};
    return {text: withoutDcWords(text), visibleTo: null, note: `dc=${prompt.dc}`};
}

type PromptBase = Pick<RollPrompt, `target` | `reason` | `deadline` | `forced` | `onTimeout` | `hideGm`>;

// A tag as a roll prompt: the d20 takes the edge; a skill (takesSkill) takes ability= / prof= into its [tag]. A
// homebrew tag with a formula (task 36) sends the formula, its one single d20 taking the edge; ability= / prof= don't
// apply to it.
function tagPrompt(base: PromptBase, tag: RollTag, tokens: string[], system: string | undefined,
                   takesSkill = tag.path.startsWith(`skill.`)): BaseRollPrompt {
    if (tag.formula) {
        const args = readRollArgs(tokens, system, diceWithEdge(tag.formula, 1) !== null, false);
        const formula = args.edge ? diceWithEdge(tag.formula, args.edge) ?? tag.formula : tag.formula;
        return {
            ...base, tag: tag.path, tagId: tag.id ?? null, label: tag.label + edgeLabel(args.edge), formula,
            unused: args.unused,
        };
    }
    const args = readRollArgs(tokens, system, true, takesSkill);
    return {
        ...base, tag: tag.path, tagId: tag.id ?? null, label: tag.label + overrideLabel(args) + edgeLabel(args.edge),
        formula: `${edgeD20(args.edge)} + ${tagWith(tag.roll, args)}`, unused: args.unused,
    };
}

// The tokens as a roll prompt, or null. tags are the game's; tagId is the message's prompt_tag_id (task 33).
function rollFromTokens(tokens: PromptTokens, tags: TagSet, tagId: string | null): RollPrompt | null {
    const prompt = baseRollFromTokens(tokens, tags, tagId);
    return prompt && withCheckArgs(withSecrecy(prompt), tags.system);
}

// The same without a roll's DC, modifier, repeats and group (task 29)
function baseRollFromTokens(
    {target, deadline, quotes, words, unused, forced, onTimeout, hideGm}: PromptTokens, tags: TagSet, tagId: string | null
): BaseRollPrompt | null {
    const head = words[0].toLowerCase();
    if (TALK_VERBS.has(head)) return null;
    const base: PromptBase = {
        target, reason: quotes.join(` `) || null, deadline, forced, onTimeout: onTimeout?.value ?? `skip`,
        ...(hideGm && {hideGm}),
    };
    const system = tags.system;
    // A qualified tag ("5e:athletics") is looked up in that system's pack only, and is never dice ("5e…" starts
    // with a digit)
    const qualified = qualifierOf(words[0]);

    // A passive check (task 32): nothing to roll, so no time limit, forced or on_timeout= (set aside); the other words
    // after "passive.perception" aren't used
    const passive = qualified ? null : passiveSkill(words);
    if (passive) {
        const extra = toPath(words[0]) === `passive` ? [] : words.slice(1);
        return {
            ...base, deadline: null, forced: false, onTimeout: `skip`, tag: `passive.${passive.replace(/ /g, `_`)}`,
            tagId: null, label: `Passive ${passive.split(` `).map(capitalize).join(` `)}`, formula: ``,
            unused: [...extra, ...unused, ...(forced ? [`forced`] : []), ...(onTimeout ? [onTimeout.token] : [])],
            passive,
        };
    }

    // Dice: the roll verb, or a first word that starts like dice (as before the spec); one single d20 takes the edge
    if (!qualified && (head === `roll` || startsLikeDice(words[0]))) {
        const dice = (head === `roll` ? words.slice(1) : words).join(` `);
        if (!dice) return null;
        const args = readRollArgs(unused, system, diceWithEdge(dice, 1) !== null, false);
        const formula = args.edge ? diceWithEdge(dice, args.edge) ?? dice : dice;
        return {...base, tag: `roll`, tagId: null, label: dice + edgeLabel(args.edge), formula, unused: args.unused};
    }

    // An attack (task 37), read like the roll verb: the other words are the weapon on the player's sheet ("longsword
    // +1" -> "Longsword +1"); none, and each asked player picks one of theirs on the card. The d20 takes the edge; other
    // args aren't used yet. Without a weapon there is nothing to roll for a player, so forced and on_timeout=auto are
    // set aside.
    if (head === `attack`) {
        const named = words.slice(1).join(` `);
        const weapon = named ? capitalize(named) : null;
        const args = readRollArgs(unused, system, true, false);
        const asideAuto = !weapon && onTimeout?.value === `auto`;
        return {
            ...base, forced: forced && !!weapon, onTimeout: asideAuto ? `skip` : base.onTimeout,
            tag: `attack`, tagId: null, label: (weapon ? `Attack with ${weapon}` : `Attack`) + edgeLabel(args.edge),
            formula: weapon ? attackFormula(weapon, args.edge) : ``,
            unused: [...args.unused, ...(!weapon && forced ? [`forced`] : []), ...(asideAuto ? [onTimeout.token] : [])],
            attack: {weapon, edge: args.edge},
        };
    }

    // A tag: all the words as one ("sleight of hand", "fortitude save"), else the first word (the other words aren't
    // used yet). Skills take ability= / prof=. A renamed or moved tag still resolves (its old name is an alias); when
    // the text no longer names any tag, the node the message was saved with does. The text wins when it names
    // another tag, so an edited prompt asks for what it now says; when it names a tag at the saved node's path, the
    // saved node is kept, so a retired homebrew tag stays on its old prompts instead of the pack tag it replaced (task
    // 36, the owner's choice).
    const layers = qualified ? (qualified.system === system ? [tags.pack] : []) : [tags.homebrew, tags.pack];
    const named = qualified ? [qualified.rest, ...words.slice(1)] : words;
    const saved = tagId ? tags.byId.get(tagId) ?? null : null;
    const keepSaved = (tag: RollTag) => saved && saved.path === tag.path ? saved : tag;
    const all = named.length > 1 ? resolveTag(toPath(named.join(`_`)), layers) : null;
    if (all !== null && all !== `group`) return tagPrompt(base, keepSaved(all), unused, system);
    const first = resolveTag(toPath(named[0]), layers);
    if (first !== null && first !== `group`) {
        return tagPrompt(base, keepSaved(first), [...named.slice(1), ...unused], system);
    }
    if (saved) return tagPrompt(base, saved, unused, system);
    if (first === `group`) return null; // a category ("skill"): the player picking comes with its own task
    if (qualified) return null;         // a qualified tag this game's pack doesn't have stays a plain message

    // Unknown here: all the words name it, rolled as 1d20 + [name] with the path's parts read as words
    // (lore.sailing -> [lore sailing]), so lore skills, weapons and "dex save" still reach the sheet. In Pathfinder a
    // lore is a skill, so it takes ability= / prof=. A ">" typed (the old separator) shows as "." (task 90).
    const name = words.join(` `).replace(/>/g, `.`);
    const roll = name.replace(/[._]/g, ` `);
    return tagPrompt(base, {path: toPath(words.join(`_`)), label: name, roll}, unused, system,
        system === `pf2e` && /\blore\b/i.test(roll));
}

// The tokens as a reply or choice prompt, or null. Words after the verb aren't used. A choice needs 2 to 10 options and
// takes any target; a reply asks one picked player (it hands them the one talking stick), so a reply to a group or to
// several players is a plain message. Forced has no meaning here, so a forced one stays a plain message; on_timeout=
// isn't used.
function talkFromTokens({target, deadline, quotes, words, unused, forced, onTimeout, hideGm}: PromptTokens): TalkPrompt | null {
    const verb = words[0].toLowerCase();
    if (verb !== `reply` && verb !== `choice`) return null;
    if (forced) return null;
    const notUsed = [...words.slice(1), ...unused, ...(onTimeout ? [onTimeout.token] : [])];
    if (verb === `reply`) {
        if (target.kind !== `players` || target.ids.length !== 1) return null;
        return {verb, target, question: quotes.join(` `) || null, options: [], unused: notUsed, deadline, ...(hideGm && {hideGm})};
    }
    const options = quotes.slice(1);
    if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) return null;
    return {verb, target, question: quotes[0], options, unused: notUsed, deadline, ...(hideGm && {hideGm})};
}

// A message's text as a roll prompt, or null when it isn't one this version can show as a card (it is then a plain
// message). createdAt is the message's, for a time limit like "10m"; tags are the game's (codeTags / treeTags);
// tagId is the message's prompt_tag_id.
export function readRollPrompt(
    text: string | null | undefined, createdAt: string | undefined, tags: TagSet, tagId: string | null = null
): RollPrompt | null {
    const tokens = readTokens(text, createdAt);
    return tokens && rollFromTokens(tokens, tags, tagId);
}

// The tag id a GM's roll prompt is sent with (prompt_tag_id, task 33): null for anything else, or before the tree
// has loaded
export const promptTagIdOf = (text: string, tags: TagSet): string | null =>
    readRollPrompt(text, new Date().toISOString(), tags)?.tagId ?? null;

// What a player's prompt can't have (fableUpdates2 task 85: rolls and replies only, decision 1 (a)): a choice or a
// passive check, and what needs the GM's browser rolling for the asked players or a GM-only row (secret, forced,
// hidden_dc, on_timeout=auto / gm). The sentence the chat box and the message editor show, or null when a player may
// send it; read elsewhere, such a player's prompt is a plain message. Given the prompter and the GM (the chat box, the
// editor), it also refuses picked players that include either of them. Task 88: hidden from the GM (hide_gm=), a prompt
// needs a time from 1m to 7d and players picked from the @ list (decision 7), as the database does.
export function playerPromptRefusal(prompt: Prompt, by?: string, gmUid?: string): string | null {
    const {target, hideGm} = prompt;
    if (by && target.kind === `players` && target.ids.some((id) => id === by || id === gmUid)) {
        return `Your prompt asks other players, not the GM or yourself.`;
    }
    if (hideGm) {
        if (hideGm.ms === null) return `Write hide_gm= as a time from 1m to 7d, like hide_gm=1d.`;
        if (hideGm.ms > MAX_HIDE_GM) return `A prompt can be hidden from the GM for at most 7 days.`;
        if (target.kind !== `players`) return `A prompt hidden from the GM names its players, not @party, @all, @char: or no one.`;
    }
    if (`verb` in prompt) return prompt.verb === `choice` ? `A player's prompt can't be a choice.` : null;
    if (prompt.passive) return `A player's prompt can't be a passive check.`;
    if (prompt.visibility === `secret`) return `A player's prompt can't be secret; blind hides the result.`;
    if (prompt.forced) return `A player's prompt can't be forced.`;
    if (prompt.hiddenDc) return `A player's prompt can't hide its DC.`;
    if (prompt.onTimeout !== `skip`) return `A player's prompt can't use on_timeout=${prompt.onTimeout}.`;
    return null;
}

// A line's hide_gm= time as the database reads it (enforce_chat_message_access, task 88): on a line that starts like a
// prompt (read wider than PROMPT_RE, as the database does), the first hide_gm= word outside "…"; null without one.
// The chat box refuses a line the database would hide that it can't read as a prompt.
const DB_PROMPT_RE = /^\W*\/prompt(\W|$)/i;
const HIDE_GM_WORD_RE = /(?:^|\s)hide_gm=(\S*)/i;
export function hideGmWord(text: string): string | null {
    if (!DB_PROMPT_RE.test(text)) return null;
    return HIDE_GM_WORD_RE.exec(text.replace(/"[^"]*"|“[^”]*”/g, ` `))?.[1] ?? null;
}

// Who reads a player's prompt hidden from the GM (task 88): the prompter, then the players it picked (the database
// checks the same: the sender and at least one other seated player, never the GM). Null when it isn't hidden or
// names no players (playerPromptRefusal refuses that).
export const hiddenPromptReaders = (prompt: Prompt, by: string): string[] | null =>
    prompt.hideGm && prompt.target.kind === `players` ? [by, ...prompt.target.ids.filter((id) => id !== by)] : null;

// A forced roll prompt with nobody to roll for (@none, or no target): the composer doesn't send it (task 31)
export function forcedWithoutPlayer(text: string, tags: TagSet): boolean {
    const prompt = readRollPrompt(text, new Date().toISOString(), tags);
    return !!prompt && prompt.forced && prompt.target.kind === `open`;
}

// A message's text as a reply or choice prompt, or null
export function readTalkPrompt(text: string | null | undefined, createdAt: string | undefined): TalkPrompt | null {
    const tokens = readTokens(text, createdAt);
    return tokens && talkFromTokens(tokens);
}

// A message's text as any prompt (a TalkPrompt has a verb), or null
export function readPrompt(
    text: string | null | undefined, createdAt: string | undefined, tags: TagSet, tagId: string | null = null
): Prompt | null {
    const tokens = readTokens(text, createdAt);
    return tokens && (talkFromTokens(tokens) ?? rollFromTokens(tokens, tags, tagId));
}

// The player a "/prompt reply" line asks, for the chat box to hand them the talking stick; null for anything else
export const replyPromptTarget = (text: string) => {
    const prompt = readTalkPrompt(text, undefined);
    return prompt?.verb === `reply` && prompt.target.kind === `players` ? prompt.target.ids[0] : null;
};

// A seat as a target reads it: the player and their current character (the roster's), if any
export type PromptSeat = { id: string, character: { name: string, dead: boolean } | null };

// Whom a prompt asks right now: the players in the order shown, or open (anyone seated may answer). Picked players are
// taken as written (a player who left still shows); the GM is never in a group. Null for a @char: that no seated
// player's living character is called (or several are): the prompt is then a plain message.
export function askedPlayers(target: PromptTarget, seats: PromptSeat[]): { ids: string[], open: boolean } | null {
    const alive = (seat: PromptSeat) => !!seat.character && !seat.character.dead;
    switch (target.kind) {
        case `players`:
            return {ids: target.ids, open: false};
        case `party`:
            return {ids: seats.filter(alive).map((seat) => seat.id), open: false};
        case `all`:
            return {ids: seats.map((seat) => seat.id), open: false};
        case `open`:
            return {ids: [], open: true};
        case `char`: {
            const name = target.name.trim().toLowerCase();
            const found = seats.filter((seat) => alive(seat) && seat.character!.name.trim().toLowerCase() === name);
            return found.length === 1 ? {ids: [found[0].id], open: false} : null;
        }
    }
}

// Whether a target is read against the roster (the characters): until the roster has loaded, such a prompt is drawn
// as a plain message
export const needsRoster = (target: PromptTarget) => target.kind === `party` || target.kind === `char`;

const GROUP_WORD_RE = /^@(?:party|all|none)(?=\s|$)|^@char:/i;

// Before a GM's "/prompt" line is sent (fableUpdates2 task 28): a typed @Name that is exactly one seated player's name
// (any case, longest names first, followed by a space or the end) becomes their <@id>, as if picked from the @ list.
// A name two players share is left as typed (the line is then a plain message), as is anything inside "…" and the
// group words. Other lines are sent as they are.
export function promptNamesToMentions(text: string, players: { id: string, name: string }[]): string {
    if (!PROMPT_RE.test(text)) return text;
    const named = players.filter((p) => p.name?.trim()).map((p) => ({id: p.id, name: p.name.trim().toLowerCase()}))
        .sort((a, b) => b.name.length - a.name.length);
    if (named.length === 0) return text;

    let out = ``;
    let quote: string | null = null; // the quote mark that ends the "…" the scan is in
    let i = 0;
    while (i < text.length) {
        const c = text[i];
        if (quote) {
            if (c === quote) quote = null;
        } else if (c === `"` || c === `“`) {
            quote = c === `"` ? `"` : `”`;
        } else if (c === `@` && (i === 0 || /\s/.test(text[i - 1])) && !GROUP_WORD_RE.test(text.slice(i))) {
            const rest = text.slice(i + 1).toLowerCase();
            const hit = named.find((p) => rest.startsWith(p.name) && (rest.length === p.name.length || /\s/.test(rest[p.name.length])));
            if (hit && named.filter((p) => p.name === hit.name).length === 1) {
                out += `<@${hit.id}>`;
                i += 1 + hit.name.length;
                continue;
            }
        }
        out += c;
        i++;
    }
    return out;
}

// Text the GM typed in a menu field as one "…" token (its own quotes would end the token early)
export const promptQuote = (text: string) => `"${text.replace(/["“”]/g, `'`).trim()}"`;

// The command GM Tools sends, in the spec's order: "/prompt skill.stealth <@id> 10m", "/prompt roll <@id> 2d6 + 1".
// head is a tag path, "roll", or "" (the GM's own tokens in rest); target is the mention, or "@Name" for the menu's
// preview, or "@party" (GM Tools' "Ask the party"); limit is "", "10m" or a "by …".
export const promptCommand = (head: string, target: string, rest = ``, limit = ``) =>
    [`/prompt`, head, target, rest.trim(), limit].filter(Boolean).join(` `);

// "by 2026-11-26T01:00Z": the moment in UTC, to the minute
const utcLimit = (date: Date) => `by ${date.toISOString().slice(0, 16)}Z`;

const PASSED = `That reply time has already passed.`;

// GM Tools' "Date and time" field (datetime-local, read on the GM's clock) as the prompt's "by <UTC>"
export function localLimit(value: string): { text: string } | { error: string } {
    const date = new Date(value);
    if (!value || Number.isNaN(date.getTime())) return {error: `Pick a date and time for the reply.`};
    if (date.getTime() <= Date.now()) return {error: PASSED};
    return {text: utcLimit(date)};
}

// GM Tools' "Custom length" field: the duration as typed prompts read it ("5m", "2h", "3d"; 1 to 999 of a unit)
export function lengthLimit(value: string): { text: string } | { error: string } {
    const text = value.replace(/\s+/g, ``).toLowerCase();
    if (!DURATION_RE.test(text)) return {error: `Write the time limit as a number and m, h or d, like 5m, 2h or 3d.`};
    return {text};
}

// Before a GM's message is sent (the chat box and GM Tools): "by 2026-11-25 20:00" anywhere in a /prompt line is the
// GM's own clock, rewritten to UTC so every reader sees the same moment in their own time. Other text is sent as is.
export function promptDateToUtc(text: string): { text: string } | { error: string } {
    const match = PROMPT_RE.test(text) ? BY_LOCAL_RE.exec(text) : null;
    if (!match) return {text};

    const [y, mo, d, h, mi] = match.slice(2).map(Number);
    const date = new Date(y, mo - 1, d, h, mi);
    // new Date rolls 2026-02-30 or 25:00 over into another day; that date doesn't exist
    if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d
        || date.getHours() !== h || date.getMinutes() !== mi) {
        return {error: `That reply date doesn't exist. Write it as by YYYY-MM-DD HH:MM.`};
    }
    if (date.getTime() <= Date.now()) return {error: PASSED};
    const end = match.index + match[0].length;
    return {text: text.slice(0, match.index) + match[1] + utcLimit(date) + text.slice(end)};
}

// The card's time left: under an hour "12 min left"; later "Reply by 8:00 PM" today, "Reply by Fri 8:00 PM" within
// the week, else "Reply by Dec 3, 8:00 PM", in the reader's own time
export function timeLeftText(deadline: number, now: number) {
    const left = deadline - now;
    if (left <= HOUR) return `${Math.max(1, Math.ceil(left / MINUTE))} min left`;

    const end = new Date(deadline);
    const time = end.toLocaleTimeString([], {hour: `numeric`, minute: `2-digit`});
    if (end.toDateString() === new Date(now).toDateString()) return `Reply by ${time}`;
    const day = left < 6 * DAY
        ? end.toLocaleDateString([], {weekday: `short`})
        : end.toLocaleDateString([], {month: `short`, day: `numeric`}) + `,`;
    return `Reply by ${day} ${time}`;
}
