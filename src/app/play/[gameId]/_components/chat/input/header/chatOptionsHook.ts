import {KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState} from "react";
import {isKeyHotkey} from "is-hotkey";
import {BaseEditor, Transforms} from "slate";
import {ReactEditor} from "slate-react";
import {editorFix, editorTools} from "@/components/slatejs/util/editorUtil";
import type {ChatOption} from "@/app/play/[gameId]/_components/chat/input/header/chatOptionHeader";
import {gameMembers} from "@/app/play/[gameId]/_components/chat/message/messageUtil";
import {inPromptQuote, MAX_PROMPT_OPTIONS, promptSuggestions} from "@/lib/assets/promptSuggestions";
import type {PromptEntry} from "@/lib/assets/promptSuggestions";
import {rollSuggestions} from "@/lib/assets/rollSuggestions";
import type {RollCharacter, RollStandIn} from "@/lib/assets/rollSuggestions";
import type {TagSet} from "@/lib/assets/rollPrompts";
import {emoteToken} from "@/lib/supabase/util/emotes";
import type {Emote} from "@/lib/supabase/util/emotes";

type CustomEditor = BaseEditor & ReactEditor;

// Most suggestions shown at once
const MAX_OPTIONS = 9;

// A suggestion list opens when the word at the cursor starts with one of these
// ("name@site" or "and/or" don't open anything). A custom emote (task 69): ":" and two or more of an emote name's
// letters, digits or _, not closed yet (so "10:30", ":)" and a finished ":name:" open nothing)
const OPTION_TRIGGERS = {
    mention: /^@(?![{ ])/,
    command: /^\/(?![\d ])/,
    emote: /^:[A-Za-z0-9_]{2,32}$/,
} as const;

type OptionType = keyof typeof OPTION_TRIGGERS;

const OPTION_TITLES: Record<OptionType, string> = {mention: `Members`, command: `Commands`, emote: `Emotes`};

// A custom emote in the chat box (task 69): a badge showing its picture that sends <:name:id>, the cursor after it
export function insertEmoteBadge(editor: CustomEditor, emote: Emote) {
    Transforms.insertNodes(editor, {
        type: `badge`,
        featureType: `emote`,
        value: emoteToken(emote),
        label: emote.name,
        image: emote.url,
        children: [{text: `:${emote.name}:`}],
    });
    Transforms.move(editor, {unit: `offset`});
}

const DEFAULT_COMMANDS = [`roll`, `mute`];

type Member = ChatOption & { search: string };

// The group words a GM's "/prompt" line may target (rollPrompts.ts, fableUpdates2 task 28), offered before the members
// while the line starts with /prompt. Their value starts with "@": picking one inserts the word as text, not a pill.
const PROMPT_GROUPS: Member[] = [`party`, `all`, `none`].map((word) => ({value: `@${word}`, name: word, search: word}));
// "/prompt", or "/prompt!" (forced, task 31; fableUpdates2 task 58 decision 6)
const PROMPT_LINE_RE = /^\s*\/prompt!?(?=\s|$)/i;

type OptionMenu = {
    fragment: string; // the word being completed, e.g. "@an"
    // prompt: a GM's /prompt step entry (fableUpdates2 task 58); roll: a /roll line's part (task 61); both put in as text
    type: OptionType | `prompt` | `roll` | null;
    title: string;
    items: (ChatOption & Pick<PromptEntry, `back`>)[];
    step: boolean; // one of the /prompt steps (task 58): Escape keeps it closed for that word
    // Nothing is highlighted, so Enter still sends: a /prompt step opened with nothing typed for the word, a /roll die
    auto: boolean;
};

// One shared object, so closing an already-closed menu doesn't re-render
const CLOSED: OptionMenu = {fragment: ``, type: null, title: ``, items: [], step: false, auto: false};

// The line up to the start of the word at the cursor: which /prompt word Escape closed a step on (task 58)
const wordStart = (line: string) => line.slice(0, line.length - (/\S*$/.exec(line)?.[0].length ?? 0));

// Which /roll part Escape closed a list on (task 61): the line up to the part's start, and whether it is a "[" (or a die)
type RollHold = { start: string, bracket: boolean };
const rollHoldOf = (line: string, part: string): RollHold =>
    ({start: line.slice(0, line.length - part.length), bracket: part.startsWith(`[`)});

export function detectOptionType(word: string): OptionType | null {
    if (OPTION_TRIGGERS.mention.test(word)) return `mention`;
    if (OPTION_TRIGGERS.command.test(word)) return `command`;
    if (OPTION_TRIGGERS.emote.test(word)) return `emote`;
    return null;
}

// What to suggest for the word at the cursor; emotes: the game's custom emotes (task 69), names starting with what was
// typed first
export function buildOptionMenu(word: string, members: Member[], commands: string[], emotes: Emote[] = []): OptionMenu {
    const type = detectOptionType(word);
    if (!type) return CLOSED;

    const query = word.slice(1).toLowerCase();
    const emoteItems = () => {
        const found = emotes.filter((e) => e.name.toLowerCase().includes(query));
        const starts = found.filter((e) => e.name.toLowerCase().startsWith(query));
        return [...starts, ...found.filter((e) => !starts.includes(e))]
            .map((e): ChatOption => ({name: `:${e.name}:`, value: e.id, image: e.url}));
    };
    const items = type === `mention` ? members.filter((m) => m.search.includes(query))
        : type === `emote` ? emoteItems()
        : commands.filter((c) => c.includes(query)).map((c) => ({name: c, value: c}));

    return {fragment: word, type, title: OPTION_TITLES[type], items: items.slice(0, MAX_OPTIONS), step: false, auto: false};
}

// tags: the game's (fableUpdates2 task 33), for the GM's /prompt steps (task 58) and a /roll's damage types (task 61);
// character: your character's system and weapons, for a /roll's stats (task 61), null without one; emotes: the game's
// custom emotes, for the ":" list (task 69); standIn: without a character, the game's system and whether you're its GM,
// for the greyed stats (task 83); playerPrompter: your id when you're a player the GM allowed to prompt (task 85), for
// a player's /prompt steps, else null
export const useChatOptions = (editor: CustomEditor, game: any, tags: TagSet, character: RollCharacter | null,
                               emotes: Emote[] = [], standIn: RollStandIn | null = null,
                               playerPrompter: string | null = null) => {
    const [menu, setMenu] = useState<OptionMenu>(CLOSED);
    const [highlightIndex, setHighlightIndex] = useState(0); // -1: nothing highlighted (task 58)
    // The commands of the last keyup, so a click can open the next /prompt step; the /prompt word Escape closed a step
    // on, as the line up to that word's start (task 58)
    const commandsRef = useRef<string[]>(DEFAULT_COMMANDS);
    const dismissedRef = useRef<string | null>(null);
    const rollHoldRef = useRef<RollHold | null>(null); // the /roll part Escape closed a list on (task 61)

    // The GM and every player, for @mention suggestions (lowercased once, not per keystroke)
    const members = useMemo<Member[]>(() => gameMembers(game, `playersFirst`)
        .map((p: any) => ({value: p.id, name: p.name, search: (p.name ?? ``).toLowerCase()})), [game]);
    // Whom a /prompt line may name: everyone for the GM; a player's prompt (task 85) asks other players only, never the
    // GM or themselves (inside its "…", their own words, everyone)
    const gmUid: string | undefined = game?.gmUid;
    const promptMembers = useMemo(() => playerPrompter
        ? members.filter((m) => m.value !== gmUid && m.value !== playerPrompter) : members, [members, gmUid, playerPrompter]);

    const close = () => {
        setMenu(CLOSED);
        setHighlightIndex(0);
    };

    // The /prompt step for the word at the cursor (promptSuggestions.ts, task 58; a player's without the GM's words,
    // task 85): CLOSED while Escape keeps that word's step closed or nothing fits, null where no step applies (the @
    // and / lists then work as before; an @ word in a word Escape closed gets today's @ list too)
    const promptMenu = (fragment: string): OptionMenu | null => {
        if (fragment.startsWith(`/`)) return null;
        const line = editorTools.offset.lineBeforeCursor(editor);
        if (line === null) return null;
        if (dismissedRef.current === wordStart(line)) return fragment.startsWith(`@`) ? null : CLOSED;
        const step = promptSuggestions(line, fragment, tags, !!playerPrompter);
        if (!step) return null;

        const auto = !fragment;
        if (step.step === `whom`) {
            // The members, typed with or without @; a reply asks one player, so no group words and not the GM
            const query = fragment.replace(/^@/, ``).toLowerCase();
            const list = step.playersOnly ? promptMembers.filter((m) => m.value !== gmUid) : [...PROMPT_GROUPS, ...promptMembers];
            const items = list.filter((m) => m.search.includes(query)).slice(0, MAX_PROMPT_OPTIONS);
            return items.length ? {fragment, type: `mention`, title: step.title, items, step: true, auto} : CLOSED;
        }
        return step.items.length ? {fragment, type: `prompt`, title: step.title, items: step.items, step: true, auto} : CLOSED;
    };

    // The /roll part at the cursor (rollSuggestions.ts, task 61): a die, or an open "[". CLOSED while Escape keeps that
    // part's list closed, null where no roll list applies or nothing fits (the @ and / lists then work as before).
    const rollMenu = (fragment: string): OptionMenu | null => {
        if (/^[@/]/.test(fragment)) return null;
        const line = editorTools.offset.lineBeforeCursor(editor);
        if (line === null) return null;
        // Escape's hold lasts while the line still reaches past where that part started: deleting the part back to its
        // start (or further) ends it, so a part typed there again gets its list
        const kept = rollHoldRef.current;
        if (kept && (line.length <= kept.start.length || !line.startsWith(kept.start))) rollHoldRef.current = null;
        const roll = rollSuggestions(line, tags, character, standIn);
        if (!roll) return null;
        const here = rollHoldOf(line, roll.part);
        const held = rollHoldRef.current;
        if (held && held.start === here.start && held.bracket === here.bracket) return CLOSED;
        rollHoldRef.current = null;
        return {fragment: roll.part, type: `roll`, title: roll.title, items: roll.items, step: false, auto: roll.auto};
    };

    // Runs on every keyup. The GM, or a player the GM allowed to prompt (task 85), whose commands include /prompt, also
    // gets the group words in a /prompt line, and its steps (task 58); everyone gets a /roll line's parts (task 61).
    const updateOptionsFilter = (commands: string[] = DEFAULT_COMMANDS) => {
        commandsRef.current = commands;
        // Escape's hold lasts while the cursor stays in that word
        if (dismissedRef.current !== null) {
            const line = editorTools.offset.lineBeforeCursor(editor);
            if (line === null || wordStart(line) !== dismissedRef.current) dismissedRef.current = null;
        }

        const fragment = editorTools.offset.focusedFragment(editor) ?? ``;
        const promptLine = commands.includes(`prompt`) && PROMPT_LINE_RE.test(editorTools.getEditorStringValue(editor));
        const next = (promptLine ? promptMenu(fragment) : rollMenu(fragment))
            ?? buildOptionMenu(fragment, !promptLine ? members
                : playerPrompter && inPromptQuote(editorTools.offset.lineBeforeCursor(editor) ?? ``) ? members
                : [...PROMPT_GROUPS, ...promptMembers], commands, emotes);
        if (next === CLOSED) return close();

        // A step that opened by itself starts with nothing highlighted, and keeps the arrows' pick while it stays the same
        const same = next.type === menu.type && next.title === menu.title && next.fragment === menu.fragment;
        setMenu(next);
        setHighlightIndex((i) => next.auto
            ? (same && i < next.items.length ? i : -1)
            : (i >= 0 && i < next.items.length ? i : 0));
    };

    const insertOptionIntoEditor = (index: number = highlightIndex) => {
        const item = menu.items[index];
        const focus = editorTools.offset.findFocus(editor, menu.fragment);
        if (!item || !menu.type || !focus) return;

        // Replace the typed fragment ("@an", "/ro", a /roll part such as "[dex s") with the choice; a /prompt step may
        // have nothing typed yet
        Transforms.select(editor, focus);
        if (menu.fragment) Transforms.delete(editor, {distance: menu.fragment.length, unit: `character`, reverse: true});

        if (menu.type === `prompt` || menu.type === `roll`) {
            // A /prompt step's entry (task 58) or a /roll part's (task 61): as text, "" leaving the cursor between the
            // quotes
            Transforms.insertText(editor, item.value);
            if (item.back) Transforms.move(editor, {distance: item.back, unit: `character`, reverse: true});
        } else if (menu.type === `mention` && item.value.startsWith(`@`)) {
            // A group word in a /prompt line ("@party"): plain text, read by the prompt
            Transforms.insertText(editor, `${item.value} `);
        } else if (menu.type === `mention`) {
            // Discord-style pill: shows @Name, sends <@userId>
            Transforms.insertNodes(editor, {
                type: `badge`,
                featureType: `mention`,
                value: `<@${item.value}>`,
                children: [{text: `@${item.name}`}],
            });
            Transforms.move(editor, {unit: `offset`});
            Transforms.insertText(editor, ` `);
        } else if (menu.type === `emote`) {
            // A custom emote (task 69): its picture, then a space, as a mention
            const emote = emotes.find((e) => e.id === item.value);
            if (emote) {
                insertEmoteBadge(editor, emote);
                Transforms.insertText(editor, ` `);
            }
        } else {
            Transforms.insertText(editor, `/${item.name} `);
        }

        close();
    };

    // Returns true when the key was handled here (so the input shouldn't also send on Enter)
    const cycleOptionIndex = (e: KeyboardEvent<HTMLDivElement>) => {
        const {nativeEvent} = e;

        if (isKeyHotkey(`escape`, nativeEvent)) {
            // A /prompt step stays closed until the cursor is in another word (task 58)
            if (menu.step) {
                const line = editorTools.offset.lineBeforeCursor(editor);
                dismissedRef.current = line === null ? null : wordStart(line);
            }
            // A /roll list stays closed until the cursor is in another part (task 61). The part is read from the line as
            // it is now, not the list's (from the last key-up), so an Escape before a letter's key-up holds the right one.
            if (menu.type === `roll`) {
                const line = editorTools.offset.lineBeforeCursor(editor);
                const roll = line === null ? null : rollSuggestions(line, tags, character, standIn);
                rollHoldRef.current = line !== null && roll ? rollHoldOf(line, roll.part) : null;
            }
            close();
            return true;
        }

        const max = menu.items.length;
        if (max === 0) return false;

        if (isKeyHotkey([`up`, `down`], nativeEvent)) {
            e.preventDefault();
            const step = isKeyHotkey(`up`, nativeEvent) ? -1 : 1;
            setHighlightIndex((i) => i < 0 ? (step > 0 ? 0 : max - 1) : (i + step + max) % max);
        }

        // Enter or Tab fills in the highlighted suggestion. With nothing highlighted (a /prompt step that opened by
        // itself, task 58; a /roll die, task 61), Enter sends as usual and Tab fills in the first; so does Enter on a
        // /prompt step's entry already typed in full ("adv").
        if (isKeyHotkey([`enter`, `tab`], nativeEvent)) {
            const typedInFull = menu.type === `prompt`
                && menu.items[highlightIndex]?.value.trimEnd().toLowerCase() === menu.fragment.toLowerCase();
            if ((highlightIndex < 0 || typedInFull) && isKeyHotkey(`enter`, nativeEvent)) return false;
            e.preventDefault();
            insertOptionIntoEditor(Math.max(highlightIndex, 0));
            return true;
        }

        return false;
    };

    // Stable click handler (so the memoized header doesn't re-render) that always runs the latest insert, then opens
    // the next /prompt step as a keyup would (task 58)
    const insertRef = useRef(insertOptionIntoEditor);
    const updateRef = useRef(updateOptionsFilter);
    useEffect(() => {
        insertRef.current = insertOptionIntoEditor;
        updateRef.current = updateOptionsFilter;
    });

    const selectOption = useCallback((index: number) => {
        ReactEditor.focus(editor);
        insertRef.current(index);
        editorFix.keyUp(undefined, editor);
        updateRef.current(commandsRef.current);
    }, [editor]);

    const headerProps = useMemo(() => ({
        title: menu.title,
        list: menu.items,
        highlightIndex,
        onSelect: selectOption,
    }), [menu, highlightIndex, selectOption]);

    return {cycleOptionIndex, updateOptionsFilter, headerProps};
};
