import type {FormEvent} from "react";
import {useEffect, useId, useRef, useState} from "react";
import toast from "react-hot-toast";
import {supabaseInGame} from "@/lib/supabase/db/inGame";
import {SUBTLE_BUTTON_XS} from "@/components/ui/buttonClasses";
import {
    currentLabel, schemeOptions, showsChapter, showsTop, STORY_NAME_MAX, StoryNames, StoryScheme, StoryTags, StoryWord
} from "@/lib/supabase/util/storyTags";
import StoryViewPicker, {HeaderView} from "@/app/play/[gameId]/_components/storyViewPicker";

// What the GM's story tags menu needs (fableUpdates2 task 44); players get none
export type HeaderStory = { gameId: string, tags: StoryTags, names: StoryNames };

// The header panel above the Canon chat (fableUpdates2 task 42): the game's name, which wraps to two lines and then
// ends in "…" (play.scss); the hover shows the whole name. For the GM, the story tags menu at its right (task 44).
// For everyone, the story tag view between them (task 59; view: null while there is nothing to pick).
export default function GameHeader({name, story, view}: {
    name: string, story: HeaderStory | null, view: HeaderView | null
}) {
    return (
        <header className="panel game-header">
            <h1 className="game-header__name" title={name}>{name}</h1>
            {view && <StoryViewPicker {...view}/>}
            {story && <StoryMenu gameId={story.gameId} story={story.tags} names={story.names}/>}
        </header>
    );
}

type StoryControlsProps = {
    gameId: string;
    story: StoryTags; // the saved settings (readStory)
    names: StoryNames;
};

// "Story tags" (fableUpdates2 task 19; in GM Tools until task 44): how messages are tagged (the four ways), the word for
// the top level, and the current names, which the database gives every new message when it is saved. A button with the
// saved tag opens a floating panel under the header, lined up with its right edge; a click outside or Escape closes it
// (as Pinned Messages). Saving keeps it open.
function StoryMenu({gameId, story, names}: StoryControlsProps) {
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const label = currentLabel(story);

    useEffect(() => {
        if (!open) return;
        const onPointerDown = (e: PointerEvent) => {
            if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === `Escape`) setOpen(false);
        };
        document.addEventListener(`pointerdown`, onPointerDown);
        document.addEventListener(`keydown`, onKeyDown);
        return () => {
            document.removeEventListener(`pointerdown`, onPointerDown);
            document.removeEventListener(`keydown`, onKeyDown);
        };
    }, [open]);

    return (
        <div className="gm-story" ref={rootRef}>
            <button type="button" className={`${SUBTLE_BUTTON_XS} gm-story__button`} aria-haspopup="dialog" aria-expanded={open}
                    onClick={() => setOpen((o) => !o)}>
                Story tags
                <span className="gm-story__current">{story.scheme === `none` ? `off` : label || `no current name`}</span>
            </button>
            {open &&
              <div className="gm-story__panel popup-surface" role="dialog" aria-label="Story tags">
                  {/* A new key when the saved settings change (here or elsewhere): the fields start again from them, and
                      the panel stays open */}
                  <StoryForm key={JSON.stringify(story)} gameId={gameId} story={story} names={names}/>
                  <p className="panel__hint">New messages get the current names when they are sent.</p>
              </div>}
        </div>
    );
}

function StoryForm({gameId, story, names}: StoryControlsProps) {
    const id = useId();
    const [scheme, setScheme] = useState<StoryScheme>(story.scheme);
    const [word, setWord] = useState<StoryWord>(story.topLabel ?? `Act`);
    const [top, setTop] = useState(story.current?.top ?? ``);
    const [chapter, setChapter] = useState(story.current?.chapter ?? ``);
    const [saving, setSaving] = useState(false);

    const changed = scheme !== story.scheme || word !== (story.topLabel ?? `Act`)
        || top.trim() !== (story.current?.top ?? ``) || chapter.trim() !== (story.current?.chapter ?? ``);

    const save = async (e: FormEvent) => {
        e.preventDefault();
        if (saving || !changed) return;
        const next: StoryTags = {
            scheme, topLabel: word,
            current: {...(top.trim() ? {top: top.trim()} : {}), ...(chapter.trim() ? {chapter: chapter.trim()} : {})},
        };
        setSaving(true);
        const ok = await supabaseInGame.set.storyTags(gameId, next);
        setSaving(false);
        if (ok) toast.success(`Story tags saved.`);
    };

    return (
        <form className="gm-story__form" onSubmit={save}>
            <label className="field">
                <span className="field__label">Tag messages with</span>
                <select className="field__input" value={scheme} onChange={(e) => setScheme(e.target.value as StoryScheme)}>
                    {schemeOptions(word).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
            </label>
            {showsTop(scheme) && <>
              <label className="field">
                  <span className="field__label">Top level</span>
                  <select className="field__input" value={word} onChange={(e) => setWord(e.target.value as StoryWord)}>
                      <option value="Act">Act</option>
                      <option value="Book">Book</option>
                  </select>
              </label>
              <label className="field">
                  <span className="field__label">Current {word.toLowerCase()}</span>
                  <input className="field__input" type="text" maxLength={STORY_NAME_MAX} list={`${id}-top`}
                         placeholder={`${word} 1`} value={top} onChange={(e) => setTop(e.target.value)}/>
              </label>
            </>}
            {showsChapter(scheme) &&
              <label className="field">
                  <span className="field__label">Current chapter</span>
                  <input className="field__input" type="text" maxLength={STORY_NAME_MAX} list={`${id}-chapter`}
                         placeholder="Chapter 1" value={chapter} onChange={(e) => setChapter(e.target.value)}/>
              </label>}
            <datalist id={`${id}-top`}>{names.top.map((n) => <option key={n} value={n}/>)}</datalist>
            <datalist id={`${id}-chapter`}>{names.chapter.map((n) => <option key={n} value={n}/>)}</datalist>
            <button type="submit" className="btn btn-primary btn-sm gm-story__save" disabled={!changed || saving}>
                {saving ? <span className="loading loading-spinner loading-xs"/> : `Save`}
            </button>
        </form>
    );
}
