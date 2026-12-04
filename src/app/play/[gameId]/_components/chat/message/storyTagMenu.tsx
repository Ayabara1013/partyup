import type {FormEvent, ReactNode} from "react";
import {useId, useState} from "react";
import {useContextMenuSetter} from "@/app/(context)/contextMenuContext";
import {supabaseInGame} from "@/lib/supabase/db/inGame";
import {
    messageStory, showsChapter, showsTop, STORY_NAME_MAX, StoryNames, StoryScheme, StoryWord, withStory
} from "@/lib/supabase/util/storyTags";

// What "Change tag" needs (fableUpdates2 task 19): the game's way and word, and the names in use, read when the form
// opens. The chat window gives it to the GM's messages only, and only while tagging is on.
export type StoryMenuInfo = {
    scheme: Exclude<StoryScheme, `none`>;
    word: StoryWord;
    names: () => StoryNames;
};

// The "Change tag" entry of a menu's first step; its click leaves the menu open (contextMenuContext.tsx)
export const changeTagItem = (onClick: () => void) =>
    <li key="story-tag" className="btn btn-ghost btn-sm" data-menu-keep-open onClick={onClick}>Change tag</li>;

type StoryTagFormProps = {
    messageId: string;
    tags: unknown; // the message's tags when the menu opened
    story: StoryMenuInfo;
};

// The one place a message's tag is changed (a later task may let players with permission use it): a field for each
// level the way shows, filled from the message, free text with the names in use offered. An empty field removes that
// level; a level the way doesn't show is kept. Saving closes the menu once the database has it; a refusal (a toast)
// keeps it open.
export function StoryTagForm({messageId, tags, story}: StoryTagFormProps) {
    const setContextMenu = useContextMenuSetter();
    const id = useId();
    const current = messageStory(tags);
    const [names] = useState(story.names); // once, when the form opens
    const [top, setTop] = useState(current.top ?? ``);
    const [chapter, setChapter] = useState(current.chapter ?? ``);
    const [saving, setSaving] = useState(false);
    const close = () => setContextMenu({clicked: false});

    const save = async (e: FormEvent) => {
        e.preventDefault();
        if (saving) return;
        const next = withStory(tags, {
            ...(showsTop(story.scheme) ? {top} : {}),
            ...(showsChapter(story.scheme) ? {chapter} : {}),
        });
        if (JSON.stringify(next) === JSON.stringify(Array.isArray(tags) ? tags : [])) return close(); // nothing changed
        setSaving(true);
        const ok = await supabaseInGame.edit.message.tags(messageId, next);
        setSaving(false);
        if (ok) close();
    };

    return (
        <li className="context-menu__form" data-menu-keep-open>
            <form onSubmit={save}>
                {showsTop(story.scheme) &&
                  <label className="field">
                      <span className="field__label">{story.word} <span className="field__optional">empty: none</span></span>
                      <input className="field__input" type="text" maxLength={STORY_NAME_MAX} list={`${id}-top`}
                             value={top} onChange={(e) => setTop(e.target.value)} autoFocus/>
                  </label>}
                {showsChapter(story.scheme) &&
                  <label className="field">
                      <span className="field__label">Chapter <span className="field__optional">empty: none</span></span>
                      <input className="field__input" type="text" maxLength={STORY_NAME_MAX} list={`${id}-chapter`}
                             value={chapter} onChange={(e) => setChapter(e.target.value)}
                             autoFocus={!showsTop(story.scheme)}/>
                  </label>}
                <datalist id={`${id}-top`}>{names.top.map((n) => <option key={n} value={n}/>)}</datalist>
                <datalist id={`${id}-chapter`}>{names.chapter.map((n) => <option key={n} value={n}/>)}</datalist>
                <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
                    {saving ? <span className="loading loading-spinner loading-xs"/> : `Save`}
                </button>
            </form>
        </li>
    );
}

// The heading and Back of the "Change tag" step, then the form (also used by rollMenu.tsx)
export function StoryTagStep({onBack, ...form}: StoryTagFormProps & { onBack: () => void }) {
    return <>
        <li className="btn btn-ghost btn-sm context-menu__back" data-menu-keep-open onClick={onBack}>
            <ChevronLeftIcon/>
            Back
        </li>
        <li className="context-menu__heading" data-menu-keep-open>Change tag</li>
        <StoryTagForm {...form}/>
    </>;
}

type StoryTagMenuProps = StoryTagFormProps & {
    items: ReactNode; // the message's usual items
};

// The GM's menu on a message while tagging is on (chatMessage.tsx): the usual items, then "Change tag", which turns
// the same menu into the form (as rollMenu.tsx). The usual items still close it on one click.
export default function StoryTagMenu({items, ...form}: StoryTagMenuProps) {
    const [changing, setChanging] = useState(false);
    return changing
        ? <StoryTagStep {...form} onBack={() => setChanging(false)}/>
        : <>
            {items}
            {changeTagItem(() => setChanging(true))}
        </>;
}

// Lucide "chevron-left" icon (ISC license), as in rollMenu.tsx
function ChevronLeftIcon() {
    return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
             strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6"/>
        </svg>
    );
}
