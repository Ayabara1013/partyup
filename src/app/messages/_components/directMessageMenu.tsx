'use client';

import {type MouseEvent, useEffect, useRef, useState} from "react";
import dynamic from "next/dynamic";
import toast from "react-hot-toast";
import {useContextMenuSetter} from "@/app/(context)/contextMenuContext";
import {reactionEmojiOk, readReactions} from "@/lib/supabase/util/reactions";
import {customReaction} from "@/lib/supabase/util/emotes";
import type {Emote} from "@/lib/supabase/util/emotes";

// The app's emoji picker loads the first time a menu's "React" opens, as in the chat (reactionMenu.tsx)
const EmojiPicker = dynamic(() => import(`@/components/ui/emojiPicker`), {
    ssr: false,
    loading: () => <span className="loading loading-spinner loading-sm context-menu__picker-loading"/>,
});

// A right-click in the picker keeps the menu as it is (reactionMenu.tsx keepMenu)
const keepMenu = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    e.nativeEvent.stopImmediatePropagation();
};

// A direct message's menu (fableUpdates2 task 97), drawn in the app's context menu: React (the picker step: Back, then
// the picker with your own emotes first; a pick reacts and closes the menu once saved, a refusal keeps it open), Edit
// Message, and Delete Message, which asks once more in the same menu (a deleted message can't be brought back). The
// steps are marked data-menu-keep-open, so their clicks leave the menu open (contextMenuContext.tsx).
export default function DirectMessageMenu({reactions, userId, emotes, canReact, canEdit, canDelete, onReact, onEdit,
                                              onDelete}: {
    reactions: unknown, // the message's when the menu opened
    userId: string,
    emotes: Emote[],
    canReact: boolean,
    canEdit: boolean,
    canDelete: boolean,
    onReact: (emoji: string) => Promise<boolean>, // true when saved
    onEdit: () => void,
    onDelete: () => void,
}) {
    const setContextMenu = useContextMenuSetter();
    const [step, setStep] = useState<`items` | `react` | `delete`>(`items`);
    const [saving, setSaving] = useState(false);
    // Whether this menu is still open: a save that ends after it closed closes nothing
    const open = useRef(true);
    useEffect(() => {
        open.current = true;
        return () => {
            open.current = false;
        };
    }, []);
    const close = () => {
        if (open.current) setContextMenu({clicked: false});
    };

    if (step === `react`) {
        const pick = async (emoji: string) => {
            if (saving) return;
            if (!reactionEmojiOk(emoji)) {
                toast.error(`That emoji can't be used as a reaction.`);
                return;
            }
            // Already yours: only closes (a chip's click takes a reaction back)
            if (readReactions(reactions).some((r) => r.emoji === emoji && r.users.includes(userId))) return close();
            setSaving(true);
            const saved = await onReact(emoji);
            if (open.current) setSaving(false);
            if (saved) close();
        };
        return <>
            <li className="btn btn-ghost btn-sm context-menu__back" data-menu-keep-open onClick={() => setStep(`items`)}>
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

    if (step === `delete`) {
        return <>
            <li className="dm-menu__note" data-menu-keep-open>Delete this message? It can&apos;t be brought back.</li>
            <li className="btn btn-ghost btn-sm context-menu__danger" onClick={onDelete}>Delete</li>
            <li className="btn btn-ghost btn-sm" data-menu-keep-open onClick={() => setStep(`items`)}>Cancel</li>
        </>;
    }

    return <>
        {canReact && <li className="btn btn-ghost btn-sm" data-menu-keep-open onClick={() => setStep(`react`)}>React</li>}
        {canEdit && <li className="btn btn-ghost btn-sm" onClick={onEdit}>Edit Message</li>}
        {canDelete &&
          <li className="btn btn-ghost btn-sm context-menu__danger" data-menu-keep-open onClick={() => setStep(`delete`)}>
              Delete Message
          </li>}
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
