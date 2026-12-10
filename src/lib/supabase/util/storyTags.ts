import type {CachedMessage} from "@/lib/util/localStorage";
import {createdMs} from "@/lib/supabase/util/msgArrayManipulation";

// Story tags (fableUpdates2 task 19): the act or book and the chapter a message belongs to. The game's settings
// (game_settings.story_tags) hold how messages are tagged and the GM's current names; the database gives every new
// message the current names (trigger chat_message_story_tags) as `top:<name>` / `chapter:<name>` entries in its
// `tags`, a dice result those of its /roll message. Only the GM changes either (GM Tools, the message menu).

// The four ways: off; act or book only; chapter only; act or book, then chapter
export type StoryScheme = `none` | `top` | `chapter` | `top_chapter`;
// What the top level is called
export type StoryWord = `Act` | `Book`;

// game_settings.story_tags. Its check: one of the four schemes, the word, names of at most STORY_NAME_MAX characters.
// The keys are written as they are (not snake_cased: inGame.ts set.storyTags).
export type StoryTags = {
    scheme: StoryScheme;
    topLabel?: StoryWord;
    current?: { top?: string, chapter?: string };
};

// A message's act or book and chapter (null: none)
export type MessageStory = { top: string | null, chapter: string | null };

// The names already used in a game, each once, in order of first use (suggestions when typing one)
export type StoryNames = { top: string[], chapter: string[] };

export type PinnedGroup<T> = { label: string, messages: T[] }; // label "": the untagged ones

export const STORY_NAME_MAX = 40;
export const STORY_OFF: StoryTags = {scheme: `none`};

const SCHEMES: StoryScheme[] = [`none`, `top`, `chapter`, `top_chapter`];
const TOP = `top:`;
const CHAPTER = `chapter:`;

// The settings value as the app uses it; anything unexpected (no value yet, an odd shape) reads as off
export function readStory(value: unknown): StoryTags {
    if (!value || typeof value !== `object`) return STORY_OFF;
    const v = value as Record<string, unknown>;
    const current = v.current && typeof v.current === `object` ? v.current as Record<string, unknown> : {};
    const name = (x: unknown) => typeof x === `string` && x.trim() ? x.trim() : undefined;
    return {
        scheme: SCHEMES.includes(v.scheme as StoryScheme) ? v.scheme as StoryScheme : `none`,
        topLabel: v.topLabel === `Book` ? `Book` : `Act`,
        current: {top: name(current.top), chapter: name(current.chapter)},
    };
}

// The levels a way shows (and writes on new messages)
export const showsTop = (scheme: StoryScheme) => scheme === `top` || scheme === `top_chapter`;
export const showsChapter = (scheme: StoryScheme) => scheme === `chapter` || scheme === `top_chapter`;

// The four ways as GM Tools names them, with the chosen word
export const schemeOptions = (word: StoryWord): { value: StoryScheme, label: string }[] => [
    {value: `none`, label: `Off`},
    {value: `top`, label: `${word} only`},
    {value: `chapter`, label: `Chapter only`},
    {value: `top_chapter`, label: `${word} - Chapter`},
];

// A message's names: what follows the first colon of its first `top:` and `chapter:` entries
export function messageStory(tags: unknown): MessageStory {
    const story: MessageStory = {top: null, chapter: null};
    if (!Array.isArray(tags)) return story;
    for (const tag of tags) {
        if (typeof tag !== `string`) continue;
        if (story.top === null && tag.startsWith(TOP)) story.top = tag.slice(TOP.length) || null;
        else if (story.chapter === null && tag.startsWith(CHAPTER)) story.chapter = tag.slice(CHAPTER.length) || null;
    }
    return story;
}

// A message's tags with new names: a level left undefined is kept, an empty one removed. Other entries stay.
export function withStory(tags: unknown, change: { top?: string | null, chapter?: string | null }): string[] {
    const list = Array.isArray(tags) ? tags.filter((t): t is string => typeof t === `string`) : [];
    const current = messageStory(list);
    const top = change.top === undefined ? current.top : change.top?.trim() || null;
    const chapter = change.chapter === undefined ? current.chapter : change.chapter?.trim() || null;
    const rest = list.filter((t) => !t.startsWith(TOP) && !t.startsWith(CHAPTER));
    return [...(top ? [TOP + top] : []), ...(chapter ? [CHAPTER + chapter] : []), ...rest];
}

// What a way shows for these tags: "Book 1 - Chapter 2", one of the two, or "" (off, or nothing it shows)
export function storyLabel(tags: unknown, scheme: StoryScheme): string {
    if (scheme === `none`) return ``;
    const {top, chapter} = messageStory(tags);
    return [showsTop(scheme) ? top : null, showsChapter(scheme) ? chapter : null].filter(Boolean).join(` - `);
}

// The game's current names as a way shows them ("" while off or unset)
export const currentLabel = (story: StoryTags): string =>
    storyLabel(withStory([], {top: story.current?.top, chapter: story.current?.chapter}), story.scheme);

// The names used in these messages (oldest first), then the current ones, each once
export function storyNames(messages: Iterable<CachedMessage>, current?: StoryTags[`current`]): StoryNames {
    const top = new Set<string>();
    const chapter = new Set<string>();
    for (const m of messages) {
        if (!Array.isArray(m.tags) || m.tags.length === 0) continue;
        const story = messageStory(m.tags);
        if (story.top) top.add(story.top);
        if (story.chapter) chapter.add(story.chapter);
    }
    if (current?.top) top.add(current.top);
    if (current?.chapter) chapter.add(current.chapter);
    return {top: [...top], chapter: [...chapter]};
}

// One entry of the story tag view (fableUpdates2 task 59): what the dropdown shows, and which messages it takes in. With
// "Act - Chapter" an act's (or book's) entry has `top` and takes in all its chapters; any other entry takes in the
// messages the way shows the same label for. key: the entry's identity, with the way in it (an act's entry and a
// chapter-only one can share a label; after the GM changes the way, no old key is listed, so a view in use ends).
export type StoryView = { key: string, label: string, top?: string };

// The view's entries (task 59): from these messages (oldest first; deleted ones left out), then the current names, in
// order of first use. "Act - Chapter": each act, then its chapters under it; a chapter with no act on its own. None
// while the way is off (the chats then show no tags). A dice result whose /roll is here goes with the roll, as the chats
// draw it inside the roll's row (task 43, attachedResults.ts): only the roll's tags count.
export function storyViews(messages: readonly CachedMessage[], story: StoryTags): StoryView[] {
    const {scheme} = story;
    if (scheme === `none`) return [];
    const nested = scheme === `top_chapter`;
    // Each group: an act's entry (nested only), then its act-and-chapter entries; otherwise a single entry
    const groups = new Map<string, StoryView[]>();
    const seen = new Set<string>();
    const add = (tags: unknown) => {
        const label = storyLabel(tags, scheme);
        if (!label) return;
        const top = nested ? messageStory(tags).top : null;
        const groupKey = top !== null ? `${scheme}|${TOP}${top}` : `${scheme}|label:${label}`;
        let group = groups.get(groupKey);
        if (!group) groups.set(groupKey, group = top !== null ? [{key: groupKey, label: top, top}] : []);
        const key = `${scheme}|label:${label}`;
        // A message with an act and no chapter is the act's entry itself
        if (seen.has(key) || (top !== null && label === top)) return;
        seen.add(key);
        group.push({key, label});
    };
    const rolls = new Set(messages.filter((m) => !m.system && !m.deleted).map((m) => m.id));
    for (const m of messages) {
        if (m.deleted || (m.system && m.replyTo && rolls.has(m.replyTo))) continue;
        if (Array.isArray(m.tags) && m.tags.length > 0) add(m.tags);
    }
    add(withStory([], {top: story.current?.top, chapter: story.current?.chapter}));
    return [...groups.values()].flat();
}

// Whether a message with these tags is in the view (task 59)
export function inView(tags: unknown, scheme: StoryScheme, view: StoryView): boolean {
    return view.top !== undefined ? messageStory(tags).top === view.top : storyLabel(tags, scheme) === view.label;
}

// Pinned messages in groups by what the way shows for them: groups in story order (by each group's earliest message),
// the untagged last; inside a group the given order is kept
export function groupPinned<T extends CachedMessage>(pinned: T[], scheme: StoryScheme): PinnedGroup<T>[] {
    const groups = new Map<string, PinnedGroup<T> & { first: number }>();
    for (const m of pinned) {
        const label = storyLabel(m.tags, scheme);
        let group = groups.get(label);
        if (!group) groups.set(label, group = {label, messages: [], first: Infinity});
        group.messages.push(m);
        group.first = Math.min(group.first, createdMs(m));
    }
    return [...groups.values()]
        .sort((a, b) => !a.label !== !b.label ? (a.label ? -1 : 1) : a.first - b.first)
        .map(({label, messages}) => ({label, messages}));
}
