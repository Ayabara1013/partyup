import {useSyncExternalStore} from "react";
import {supabaseInGame} from "@/lib/supabase/db/inGame";
import {readReactions} from "@/lib/supabase/util/reactions";
import type {Reaction} from "@/lib/supabase/util/reactions";
import {findAuthor} from "@/app/play/[gameId]/_components/chat/message/messageUtil";
import type {ChatMessageProps} from "@/app/play/[gameId]/_components/chat/message/chatMessage";
import {customReactionId} from "@/lib/supabase/util/emotes";
import type {Emote} from "@/lib/supabase/util/emotes";
import EmoteImage from "@/components/ui/emoteImage";
import {useGameEmotes} from "@/app/play/[gameId]/_components/emotesContext";

// Your reactions being sent, by message id, shared by every copy of a message's chips (a GM's canon post shows in Canon
// and Turn) and its menu's picker (reactionMenu.tsx): while one is saving, the others wait; once saved, `value` (the
// reactions the database answered with) is shown instead of the message's own until the message changes (`base`: its
// reactions when you clicked; the row coming back on the chat's channel replaces them).
type Sending = { saving: boolean, base?: unknown, value?: unknown[] };
const sending = new Map<string, Sending>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};
const update = (messageId: string, next: Sending) => {
    sending.set(messageId, next);
    listeners.forEach((listener) => listener());
};

// A message's reactions as you should see them (the database's answer to your last click until the row catches up),
// and whether one of yours is saving
export function useShownReactions(messageId: string, reactions: unknown) {
    const state = useSyncExternalStore(subscribe, () => sending.get(messageId), () => undefined);
    const shown = state?.value !== undefined && state.base === reactions ? state.value : reactions;
    return {shown, saving: !!state?.saving};
}

// Sends your reaction (adds it or takes it back, the database's toggle_reaction). `base`: the message's reactions as the
// row has them now. False when one is already saving for this message, or the database refused (its toast shown).
export async function sendReaction(messageId: string, emoji: string, base: unknown): Promise<boolean> {
    const before = sending.get(messageId);
    if (before?.saving) return false;
    update(messageId, {...before, saving: true});
    const value = await supabaseInGame.set.reaction(messageId, emoji);
    // A refusal keeps what was shown before it
    update(messageId, value ? {saving: false, base, value} : {...before, saving: false});
    return !!value;
}

const listFormat = new Intl.ListFormat(`en`, {style: `long`, type: `conjunction`});

// Who reacted, for a chip's tooltip: "Aetoz and Tony Pham reacted with 👍". Someone no longer in the game is "a former
// member" (several: "2 former members").
function reactedWith(emoji: string, users: string[], game: ChatMessageProps[`game`]) {
    const names: string[] = [];
    let former = 0;
    for (const id of users) {
        const name = findAuthor(game, id)?.name;
        if (name) names.push(name);
        else former++;
    }
    if (former > 0) names.push(former === 1 ? `a former member` : `${former} former members`);
    return `${listFormat.format(names)} reacted with ${emoji}`;
}

// A message's reactions under it (fableUpdates2 task 60): one chip per emoji in the order each was first used, with
// how many reacted; yours highlighted. A click adds your reaction or takes it back, and every copy of the message's
// chips waits while that saves; the database's answer shows at once, then the row coming back on the chat's channel.
// Nothing without reactions. `disabled` on a deleted message, which can't get reactions. Marked aria-disabled rather
// than disabled, so the tooltip still shows. A custom emote's chip (task 69) shows its picture and its :name:; one whose
// emote the game no longer has is hidden.
export default function ReactionChips({messageId, reactions, game, userId, disabled = false}: {
    messageId: string, reactions: unknown, game: ChatMessageProps[`game`], userId: string | undefined, disabled?: boolean,
}) {
    const {shown, saving} = useShownReactions(messageId, reactions);
    const {byId} = useGameEmotes();
    const list = readReactions(shown).flatMap((reaction): (Reaction & { label: string, emote?: Emote })[] => {
        const emoteId = customReactionId(reaction.emoji);
        if (!emoteId) return [{...reaction, label: reaction.emoji}];
        const emote = byId.get(emoteId);
        return emote ? [{...reaction, label: `:${emote.name}:`, emote}] : [];
    });
    if (list.length === 0) return null;

    const toggle = (emoji: string) => {
        if (saving || disabled) return;
        void sendReaction(messageId, emoji, reactions);
    };

    return (
        <div className="reactions">
            {list.map(({emoji, users, label, emote}) => {
                const mine = !!userId && users.includes(userId);
                const who = reactedWith(label, users, game);
                return (
                    <button key={emoji} type="button" className={`reactions__chip ${mine ? `reactions__chip--mine` : ``}`}
                            title={who} aria-label={`${who}. ${mine ? `Take back your reaction` : `React with ${label}`}`}
                            aria-pressed={mine} aria-disabled={saving || disabled} onClick={() => toggle(emoji)}>
                        <span className="reactions__emoji">
                            {emote ? <EmoteImage name={emote.name} url={emote.url} className="emote reactions__emote"/> : emoji}
                        </span>
                        <span className="reactions__count">{users.length}</span>
                    </button>
                );
            })}
        </div>
    );
}
