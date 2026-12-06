import {useEffect, useId, useRef} from "react";
import {SUBTLE_BUTTON_XS} from "@/components/ui/buttonClasses";
import type {StoryView} from "@/lib/supabase/util/storyTags";

// What the story tag view needs (fableUpdates2 task 59): the dropdown's entries (storyTags.ts storyViews), the picked
// one, and how to pick (null: show all)
export type HeaderView = {
    entries: StoryView[];
    picked: StoryView | null;
    onPick: (key: string | null) => void;
};

// What is open while Escape should close it instead of leaving the view: the app's popup (popupModalContext.tsx), the
// message menu (contextMenuContext.tsx, which also takes the key), the chat box's suggestion list, the GM's story tags
// menu, a Pinned list, the player card, a message being edited, a search-select's list, the chat box's emoji picker
// (task 65). Each is in the page only while open.
const OPEN_SELECTORS = [
    `dialog[open]`, `.context-menu`, `.chat-options`, `.gm-story__panel`, `.pinned__popover`, `.player-card`,
    `.msg__editor`, `.search-select__list`, `.chat-composer__emoji-popup`,
].join(`, `);

// The story tag view (task 59), in the game's header for every member: "View", a dropdown of the game's acts, books or
// chapters with "Show all" first, and while viewing a × that shows all again. Escape shows all too when nothing else is
// open: caught on window in the capture phase, so it runs before the other Escape handlers, while what they close is
// still in the page. Not while typing with an input method (Escape there cancels the candidates), nor in this dropdown
// (where some browsers send it while the list is open, to close the list). The choice is this page's only.
export default function StoryViewPicker({entries, picked, onPick}: HeaderView) {
    const id = useId();
    const selectRef = useRef<HTMLSelectElement | null>(null);
    // Whether a tag is picked, not which: the entries are made again with each new message
    const viewing = !!picked;

    useEffect(() => {
        if (!viewing) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== `Escape` || e.isComposing || e.defaultPrevented || e.target === selectRef.current
                || document.querySelector(OPEN_SELECTORS)) return;
            onPick(null);
        };
        window.addEventListener(`keydown`, onKeyDown, true);
        return () => window.removeEventListener(`keydown`, onKeyDown, true);
    }, [viewing, onPick]);

    return (
        <div className="story-view">
            <label className="story-view__label" htmlFor={id}>View</label>
            <select id={id} ref={selectRef} className="select select-bordered select-xs story-view__select"
                    value={picked?.key ?? ``}
                    onChange={(e) => onPick(e.target.value || null)}>
                <option value="">Show all</option>
                {entries.map((entry) => <option key={entry.key} value={entry.key}>{entry.label}</option>)}
            </select>
            {/* Always in the row, hidden while showing all (play.scss), so "View" and the dropdown don't move */}
            <button type="button"
                    className={`${SUBTLE_BUTTON_XS} story-view__clear ${viewing ? `` : `story-view__clear--hidden`}`}
                    onClick={() => onPick(null)} disabled={!viewing} aria-label="Show all messages" title="Show all (Esc)">
                ×
            </button>
        </div>
    );
}
