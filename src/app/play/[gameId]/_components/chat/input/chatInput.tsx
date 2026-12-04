"use client";

import isHotkey from "is-hotkey";
import toast from "react-hot-toast";
import {memo, useEffect} from "react";
import {ReactEditor} from "slate-react";
import type {KeyboardEvent} from "react";
import {CustomSlate, useCustomEditorHook} from "@/components/slatejs/slatejs";
import ChatOptionHeader from "@/app/play/[gameId]/_components/chat/input/header/chatOptionHeader";
import {useChatOptions} from "@/app/play/[gameId]/_components/chat/input/header/chatOptionsHook";
import {editorFix, editorTools} from "@/components/slatejs/util/editorUtil";
import {supabaseInGame} from "@/lib/supabase/db/inGame";
import ChatReplyHeader from "@/app/play/[gameId]/_components/chat/input/header/chatReplyHeader";
import {
    forcedWithoutPlayer, promptDateToUtc, promptNamesToMentions, promptSendPlan, promptTagIdOf, replyPromptTarget,
    rollAsNameToMention
} from "@/lib/assets/rollPrompts";
import type {TagSet} from "@/lib/assets/rollPrompts";
import type {SendMessage} from "@/app/play/[gameId]/_components/chat/useGameMessages";
import type {RollCharacter} from "@/lib/assets/rollSuggestions";


// Slash commands offered in the suggestion list; the GM also gets /prompt (ask a player for a roll, rollPrompts.ts)
const CHAT_COMMANDS = [`roll`];
const GM_COMMANDS = [`roll`, `prompt`];

type ChatInputProps = {
    name: string;
    hidden?: boolean;
    game: any;
    replyTo?: any;
    onCancelReply?: () => void;
    userId: string | undefined;
    onSend: SendMessage; // shows the message in your chat at once, then saves it (useGameMessages.ts)
    tags: TagSet;        // the game's tags (fableUpdates2 task 33): a GM's roll prompt is sent with its tag's id
    character: RollCharacter | null; // your character's system and weapons, for the /roll suggestions (task 61)
};

// memo: new messages in the window don't re-render the composer (its props stay the same)
export default memo(function ChatInput({name, hidden, game, replyTo, onCancelReply, userId, onSend, tags, character}: ChatInputProps) {
    const {editor} = useCustomEditorHook();

    const chatOptions = useChatOptions(editor, game, tags, character);
    const isGm = !!userId && game.gmUid === userId;

    useEffect(() => {
        if (replyTo) ReactEditor.focus(editor);
    }, [replyTo, editor]);

    const onKeyDown = async (e: KeyboardEvent<HTMLDivElement>) => {
        const block = chatOptions.cycleOptionIndex(e);

        if (isHotkey("backspace", e.nativeEvent) && editorTools.removeBadgeBeforeCursor(editor)) {
            e.preventDefault();
            return;
        }
        if (isHotkey("shift+enter", e.nativeEvent)) {
            return;
        }

        if (!block && isHotkey("enter", e.nativeEvent)) {
            e.preventDefault();
            const text = editorTools.getEditorStringValue(editor);
            // Nothing but spaces or blank lines: send nothing, keep the editor and the reply as they are
            if (!text.trim()) return;
            // The GM's "/prompt" line: a typed @Name of exactly one player becomes their mention (fableUpdates2 task 28),
            // and "… by 2026-11-25 20:00" is their own clock: sent as UTC. A bad date keeps the text. Their "/roll … as
            // @Name" too (task 31).
            const players = game.players ?? [];
            const dated = isGm ? promptDateToUtc(rollAsNameToMention(promptNamesToMentions(text, players), players)) : {text};
            if (`error` in dated) return void toast.error(dated.error);
            // The GM's prompt as it is sent (fableUpdates2 task 32): GM-only for a secret prompt or a passive check, and a
            // hidden DC taken out into a GM-only note; refused (kept in the editor): a secret prompt with nobody to roll
            // for, hidden_dc without a DC
            const toSend = isGm ? promptSendPlan(dated.text, tags) : {text: dated.text, visibleTo: null, note: null};
            if (`error` in toSend) return void toast.error(toSend.error);
            // A forced prompt needs someone to roll for (task 31): an open one is kept in the editor
            if (isGm && forcedWithoutPlayer(toSend.text, tags)) {
                return void toast.error(`A forced prompt needs a player or a group.`);
            }
            // The GM's "/prompt reply <@player>" hands that player the talking stick once it is saved (as GM Tools does),
            // also when a Retry saves it
            const stickTo = isGm ? replyPromptTarget(toSend.text) : null;
            const sentId = onSend(toSend.text, userId ?? '', name, replyTo?.id ?? null,
                stickTo ? () => void supabaseInGame.set.talkingStick(game.id, stickTo) : undefined,
                isGm ? promptTagIdOf(toSend.text, tags) : null, toSend.visibleTo);
            // The hidden DC, GM-only, in reply to the prompt (sent after it: sends go out in order)
            if (toSend.note) onSend(toSend.note, userId ?? '', name, sentId, undefined, null, []);
            editorTools.resetEditor(editor);
            onCancelReply?.();
        }

        if (block && isHotkey("enter", e.nativeEvent)) {
            e.preventDefault();
        }
    };

    const onKeyUp = (e: KeyboardEvent<HTMLDivElement>) => {
        if (!isHotkey("escape", e.nativeEvent)) {
            chatOptions.updateOptionsFilter(isGm ? GM_COMMANDS : CHAT_COMMANDS);
        }

        editorFix.keyUp(e, editor);
    };

    return (
        <div className={`chat-composer ${hidden ? `chat-composer--hidden` : ``}`}>
            {/* Popups stacked above the input: reply preview on top, then command/mention options */}
            <div className="chat-composer__popups">
                {replyTo && onCancelReply && <ChatReplyHeader replyTo={replyTo} game={game} onCancel={onCancelReply}/>}
                <ChatOptionHeader {...chatOptions.headerProps}/>
            </div>

            <div className="chat-composer__field">
                <CustomSlate readOnly={false} onKeyDown={onKeyDown} onKeyUp={onKeyUp}
                             editor={editor} className="chat-composer__editor"
                             placeholder={`Message #${name}`}/>
            </div>
        </div>
    );
});