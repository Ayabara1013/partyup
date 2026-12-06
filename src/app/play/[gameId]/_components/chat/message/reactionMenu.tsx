import {createContext, type MouseEvent, type ReactNode, useContext, useEffect, useRef, useState} from "react";
import dynamic from "next/dynamic";
import toast from "react-hot-toast";
import {useContextMenuSetter} from "@/app/(context)/contextMenuContext";
import {reactionEmojiOk, readReactions} from "@/lib/supabase/util/reactions";
import {sendReaction, useShownReactions} from "@/app/play/[gameId]/_components/chat/message/reactionChips";
import {customReaction} from "@/lib/supabase/util/emotes";
import type {Emote} from "@/lib/supabase/util/emotes";

// The app's emoji picker (emojiPicker.tsx, fableUpdates2 task 65) loads the first time a menu's "React" opens, not with
// the page
const EmojiPicker = dynamic(() => import(`@/components/ui/emojiPicker`), {
    ssr: false,
    loading: () => <span className="loading loading-spinner loading-sm context-menu__picker-loading"/>,
});

// How "React" opens the picker step: given by ReactionMenu around the menu's content
const OpenPickerContext = createContext<(() => void) | null>(null);

// "React", the first entry of a message's menu (messageMenu.tsx). Outside a ReactionMenu it draws nothing.
export function ReactItem() {
    const openPicker = useContext(OpenPickerContext);
    if (!openPicker) return null;
    return <li className="btn btn-ghost btn-sm" data-menu-keep-open onClick={openPicker}>React</li>;
}

// A right-click in the picker (its search field included) keeps the menu as it is: no browser menu, and not the app's
// Cut / Copy / Paste menu, which would replace this step (contextMenuContext.tsx). React listens on the document, the
// same node as that menu's listener, and was there first, so stopping the rest of the document's listeners is enough.
const keepMenu = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    e.nativeEvent.stopImmediatePropagation();
};

// A message's menu with reactions (fableUpdates2 task 60): its usual content (the plain items, RollMenu or StoryTagMenu,
// each keeping its own steps), until "React" turns the same menu into the picker step: Back, then the app's picker
// (native emojis, with skin tones and search; task 65). A pick sends the reaction (reactionChips.tsx sendReaction,
// shared with the message's chips) and closes the menu once it is saved; a refusal keeps it open. Picking an emoji you
// already reacted with only closes the menu (a chip's click takes a reaction back). Every part of the step is marked
// data-menu-keep-open, so its clicks leave the menu open (contextMenuContext.tsx); Escape and a click outside close it,
// as on every menu. `reactions`: the message's own when the menu opened. `emotes`: the game's custom emotes, the
// picker's first section; a pick of one reacts with `custom:<id>` (task 69).
export default function ReactionMenu({messageId, reactions, userId, emotes = [], children}: {
    messageId: string, reactions: unknown, userId: string | undefined, emotes?: Emote[], children: ReactNode,
}) {
    const setContextMenu = useContextMenuSetter();
    const [picking, setPicking] = useState(false);
    const {shown, saving} = useShownReactions(messageId, reactions);
    // Whether this menu is still open: a save that ends after it closed (or another menu replaced it) closes nothing
    const open = useRef(true);
    useEffect(() => {
        open.current = true;
        return () => {
            open.current = false;
        };
    }, []);

    if (!picking) {
        return <OpenPickerContext.Provider value={() => setPicking(true)}>{children}</OpenPickerContext.Provider>;
    }

    const close = () => {
        if (open.current) setContextMenu({clicked: false});
    };

    const pick = async (emoji: string) => {
        if (saving) return;
        if (!reactionEmojiOk(emoji)) {
            toast.error(`That emoji can't be used as a reaction.`);
            return;
        }
        if (userId && readReactions(shown).some((r) => r.emoji === emoji && r.users.includes(userId))) {
            close();
            return;
        }
        if (await sendReaction(messageId, emoji, reactions)) close();
    };

    return <>
        <li className="btn btn-ghost btn-sm context-menu__back" data-menu-keep-open onClick={() => setPicking(false)}>
            <ChevronLeftIcon/>
            Back
        </li>
        <li className={`context-menu__picker ${saving ? `context-menu__picker--saving` : ``}`} data-menu-keep-open
            onContextMenu={keepMenu}>
            <EmojiPicker onPick={(emoji) => void pick(emoji)} emotes={emotes}
                         onPickEmote={(emote) => void pick(customReaction(emote.id))}/>
        </li>
    </>;
}

// Lucide "chevron-left" icon (ISC license)
function ChevronLeftIcon() {
    return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
             strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6"/>
        </svg>
    );
}
