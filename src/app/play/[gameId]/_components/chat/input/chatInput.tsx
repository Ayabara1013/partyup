"use client";

import isHotkey from "is-hotkey";
import toast from "react-hot-toast";
import {memo, useCallback, useEffect, useRef, useState} from "react";
import dynamic from "next/dynamic";
import {Editor, Transforms} from "slate";
import {ReactEditor} from "slate-react";
import type {KeyboardEvent} from "react";
import {CustomSlate, useCustomEditorHook} from "@/components/slatejs/slatejs";
import ChatOptionHeader from "@/app/play/[gameId]/_components/chat/input/header/chatOptionHeader";
import {insertEmoteBadge, useChatOptions} from "@/app/play/[gameId]/_components/chat/input/header/chatOptionsHook";
import {useGameEmotes} from "@/app/play/[gameId]/_components/emotesContext";
import {namesToEmotes} from "@/lib/supabase/util/emotes";
import type {Emote} from "@/lib/supabase/util/emotes";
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


// The app's emoji picker (fableUpdates2 task 65), loaded the first time the emoji button opens it
const EmojiPicker = dynamic(() => import(`@/components/ui/emojiPicker`), {
    ssr: false,
    loading: () => <span className="loading loading-spinner loading-sm chat-composer__emoji-loading"/>,
});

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

    // The game's custom emotes (task 69): the ":" list, the picker's first section, and a :name: typed in full on send
    const emotes = useGameEmotes();
    const chatOptions = useChatOptions(editor, game, tags, character, emotes.list);
    const isGm = !!userId && game.gmUid === userId;

    // The emoji picker (task 65): open until Escape, a press outside it or the button; never while the box is hidden
    const [pickerOpen, setPickerOpen] = useState(false);
    // Hiding the box closes it for good, so it doesn't open again (and take the focus) when the box shows again. Set
    // while rendering, React's way to follow a prop: the render with it open is never shown.
    if (hidden && pickerOpen) setPickerOpen(false);
    const showPicker = pickerOpen && !hidden;
    const pickerRef = useRef<HTMLDivElement>(null);
    const emojiButtonRef = useRef<HTMLButtonElement>(null);

    // Closed from the picker or its button: the focus goes back to the box, where the cursor was
    const closePicker = useCallback(() => {
        setPickerOpen(false);
        ReactEditor.focus(editor);
    }, [editor]);

    // A press anywhere else closes it and leaves the focus where the press put it
    useEffect(() => {
        if (!showPicker) return;
        const onPointerDown = (e: PointerEvent) => {
            const target = e.target as Node;
            if (pickerRef.current?.contains(target) || emojiButtonRef.current?.contains(target)) return;
            setPickerOpen(false);
        };
        document.addEventListener(`pointerdown`, onPointerDown);
        return () => document.removeEventListener(`pointerdown`, onPointerDown);
    }, [showPicker]);

    // A pick goes where the cursor was (the end if the box was never clicked); the focus stays in the picker, so more
    // can be picked. Slate keeps its selection while the focus is elsewhere.
    const insertEmoji = (emoji: string) => {
        if (!editor.selection) Transforms.select(editor, Editor.end(editor, []));
        Transforms.insertText(editor, emoji);
    };
    // A custom emote (task 69), the same way, as its picture
    const insertEmote = (emote: Emote) => {
        if (!editor.selection) Transforms.select(editor, Editor.end(editor, []));
        insertEmoteBadge(editor, emote);
    };
    // Opening the picker reads the game's emotes again, so one the GM just added is there
    const openPicker = () => {
        setPickerOpen(true);
        emotes.reload();
    };

    // Escape closes the picker, unless the picker used it (its skin tone row, an emoji's skin tones)
    const onPickerKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== `Escape` || e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        closePicker();
    };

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
            // A custom emote's :name: typed in full is sent as that emote (task 69; commands are sent as typed)
            const text = namesToEmotes(editorTools.getEditorStringValue(editor), emotes.list);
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
                {showPicker &&
                  <div ref={pickerRef} className="chat-composer__emoji-popup popup-surface" onKeyDown={onPickerKeyDown}>
                      <EmojiPicker onPick={insertEmoji} emotes={emotes.list} onPickEmote={insertEmote}/>
                  </div>}
            </div>

            <div className="chat-composer__field">
                <CustomSlate readOnly={false} onKeyDown={onKeyDown} onKeyUp={onKeyUp}
                             editor={editor} className="chat-composer__editor"
                             placeholder={`Message #${name}`}/>
                {/* The emoji button (task 65): a press on it keeps the focus in the box, so the cursor stays */}
                <button ref={emojiButtonRef} type="button" title="Emoji" aria-label="Emoji" aria-expanded={showPicker}
                        className={`chat-composer__emoji ${showPicker ? `chat-composer__emoji--open` : ``}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => showPicker ? closePicker() : openPicker()}>
                    <SmileIcon/>
                </button>
            </div>
        </div>
    );
});

// Lucide "smile" icon (ISC license)
function SmileIcon() {
    return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
             strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10"/>
            <path d="M8 14s1.5 2 4 2 4-2 4-2"/>
            <line x1="9" x2="9.01" y1="9" y2="9"/>
            <line x1="15" x2="15.01" y1="9" y2="9"/>
        </svg>
    );
}
