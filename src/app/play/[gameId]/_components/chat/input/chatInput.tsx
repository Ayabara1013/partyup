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
    forcedWithoutPlayer, hiddenPromptReaders, hideGmWord, playerPromptRefusal, promptDateToUtc, promptNamesToMentions,
    promptSendPlan, promptTagIdOf, readPrompt, replyPromptTarget, rollAsNameToMention
} from "@/lib/assets/rollPrompts";
import type {TagSet} from "@/lib/assets/rollPrompts";
import type {SendMessage} from "@/app/play/[gameId]/_components/chat/useGameMessages";
import type {RollCharacter, RollStandIn} from "@/lib/assets/rollSuggestions";
import {supabaseMessageFiles} from "@/lib/supabase/db/messageFiles";
import {FILE_ACCEPT, FILES_PER_MESSAGE, fileToken, findFiles} from "@/lib/supabase/util/messageFiles";
import type {PlayerPermission} from "@/lib/supabase/db/character";


// The app's emoji picker (fableUpdates2 task 65), loaded the first time the emoji button opens it
const EmojiPicker = dynamic(() => import(`@/components/ui/emojiPicker`), {
    ssr: false,
    loading: () => <span className="loading loading-spinner loading-sm chat-composer__emoji-loading"/>,
});

// Slash commands offered in the suggestion list; the GM, and a player the GM allowed (fableUpdates2 task 85), also get
// /prompt (ask a player for a roll, rollPrompts.ts)
const CHAT_COMMANDS = [`roll`];
const PROMPT_COMMANDS = [`roll`, `prompt`];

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
    characterKnown: boolean; // whether character is known yet: you're the GM, or the roster has loaded (task 83)
    canUpload: boolean;  // the GM, or a player while the GM lets players upload files (fableUpdates2 task 71)
    permissions: PlayerPermission[]; // what the GM let you do (task 55): "prompt" sends prompts, "talking_stick" lets a
                                     // reply prompt hand over the stick (task 85); none for the GM
};

// memo: new messages in the window don't re-render the composer (its props stay the same)
export default memo(function ChatInput({
    name, hidden, game, replyTo, onCancelReply, userId, onSend, tags, character, characterKnown, canUpload, permissions,
}: ChatInputProps) {
    const {editor} = useCustomEditorHook();

    // The game's custom emotes (task 69): the ":" list, the picker's first section, and a :name: typed in full on send
    const emotes = useGameEmotes();
    const isGm = !!userId && game.gmUid === userId;
    // A player the GM allowed to send prompts (task 85), with their /prompt steps
    const playerPrompts = !isGm && !!userId && permissions.includes(`prompt`);
    // Without a character (the GM, a player without one), a /roll's "[" lists the game's stats greyed (task 83); none
    // until that's known. The React Compiler keeps the same object while these stay the same.
    const standIn: RollStandIn | null = character || !characterKnown ? null : {system: game.system, gm: isGm};
    const chatOptions = useChatOptions(editor, game, tags, character, emotes.list, standIn,
        playerPrompts ? userId ?? null : null);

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

    // Files (fableUpdates2 task 71): the paperclip picks pictures and sounds, up to FILES_PER_MESSAGE in the message.
    // Each uploads at once, one after another, and goes in where the cursor was as a chip with its name (a badge whose
    // text is its <file:...> token). The ones uploaded for this message, so a chip taken out before sending can be
    // removed from the bucket when the message is sent.
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [uploading, setUploading] = useState(0);
    const uploadedHere = useRef(new Set<string>());
    const pickFiles = async (picked: File[]) => {
        if (!userId || picked.length === 0) return;
        const room = FILES_PER_MESSAGE - findFiles(editorTools.getEditorStringValue(editor)).length - uploading;
        if (picked.length > room) {
            toast.error(room > 0
                ? `A message can hold ${FILES_PER_MESSAGE} files: only the first ${room} ${room === 1 ? `is` : `are`} added.`
                : `A message can hold ${FILES_PER_MESSAGE} files.`);
        }
        const take = picked.slice(0, Math.max(0, room));
        setUploading((n) => n + take.length);
        for (const file of take) {
            const rel = await supabaseMessageFiles.upload(game.id, userId, file);
            setUploading((n) => n - 1);
            if (!rel) continue;
            uploadedHere.current.add(rel);
            if (!editor.selection) Transforms.select(editor, Editor.end(editor, []));
            Transforms.insertNodes(editor, {
                type: `badge`, featureType: `file`, value: fileToken(rel), label: file.name,
                children: [{text: file.name}],
            });
            Transforms.move(editor, {unit: `offset`});
        }
    };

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
            // A file still uploading would land in the next message (task 71)
            if (uploading > 0) return void toast.error(`Wait for the upload to finish.`);
            // The GM's "/prompt" line: a typed @Name of exactly one player becomes their mention (fableUpdates2 task 28),
            // and "… by 2026-11-25 20:00" is their own clock: sent as UTC. A bad date keeps the text. Their "/roll … as
            // @Name" too (task 31). A player the GM allowed to prompt (task 85): the @Names and the date.
            const players = game.players ?? [];
            const dated = isGm ? promptDateToUtc(rollAsNameToMention(promptNamesToMentions(text, players), players))
                : playerPrompts ? promptDateToUtc(promptNamesToMentions(text, players)) : {text};
            if (`error` in dated) return void toast.error(dated.error);
            // A player's prompt (task 85) goes as typed, for everyone (blind hides only its results, by the roll
            // function); refused (kept in the editor) when it has what only the GM's can, or names the GM or themselves
            // (playerPromptRefusal)
            const playerPrompt = playerPrompts ? readPrompt(dated.text, new Date().toISOString(), tags) : null;
            const refusal = playerPrompt && playerPromptRefusal(playerPrompt, userId, game.gmUid);
            if (refusal) return void toast.error(refusal);
            // A player's prompt hidden from the GM (fableUpdates2 task 88, hide_gm=): read by them and the players it
            // picked (the database sets the time from the word). A hide_gm= word on a line the chat can't read as a
            // prompt is kept in the editor: the database would refuse it.
            const hiddenFor = playerPrompt && userId ? hiddenPromptReaders(playerPrompt, userId) : null;
            if (playerPrompts && !hiddenFor && hideGmWord(dated.text) !== null) {
                return void toast.error(`Only a prompt the chat can read can be hidden from the GM.`);
            }
            // The GM's prompt as it is sent (fableUpdates2 task 32): GM-only for a secret prompt or a passive check, and a
            // hidden DC taken out into a GM-only note; refused (kept in the editor): a secret prompt with nobody to roll
            // for, hidden_dc without a DC, hide_gm= (task 88)
            const toSend = isGm ? promptSendPlan(dated.text, tags) : {text: dated.text, visibleTo: hiddenFor, note: null};
            if (`error` in toSend) return void toast.error(toSend.error);
            // A forced prompt needs someone to roll for (task 31): an open one is kept in the editor
            if (isGm && forcedWithoutPlayer(toSend.text, tags)) {
                return void toast.error(`A forced prompt needs a player or a group.`);
            }
            // The GM's "/prompt reply <@player>" hands that player the talking stick once it is saved (as GM Tools does),
            // also when a Retry saves it; a player's only when the GM let them move the stick (task 85), and never a
            // prompt hidden from the GM (task 88, decision 8: the GM reads the stick)
            const movesStick = isGm || (playerPrompts && permissions.includes(`talking_stick`) && !hiddenFor);
            const stickTo = movesStick ? replyPromptTarget(toSend.text) : null;
            const sentId = onSend(toSend.text, userId ?? '', name, replyTo?.id ?? null,
                stickTo ? () => void supabaseInGame.set.talkingStick(game.id, stickTo) : undefined,
                isGm || playerPrompts ? promptTagIdOf(toSend.text, tags) : null, toSend.visibleTo);
            // The hidden DC, GM-only, in reply to the prompt (sent after it: sends go out in order)
            if (toSend.note) onSend(toSend.note, userId ?? '', name, sentId, undefined, null, []);
            // Files uploaded for this message and taken out before sending leave the bucket (task 71)
            const sent = new Set(findFiles(text).map((f) => f.rel));
            void supabaseMessageFiles.remove(game.id, [...uploadedHere.current].filter((rel) => !sent.has(rel)));
            uploadedHere.current.clear();
            editorTools.resetEditor(editor);
            onCancelReply?.();
        }

        if (block && isHotkey("enter", e.nativeEvent)) {
            e.preventDefault();
        }
    };

    const onKeyUp = (e: KeyboardEvent<HTMLDivElement>) => {
        if (!isHotkey("escape", e.nativeEvent)) {
            chatOptions.updateOptionsFilter(isGm || playerPrompts ? PROMPT_COMMANDS : CHAT_COMMANDS);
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
                {uploading > 0 &&
                  <div className="chat-composer__uploading popup-surface" role="status">
                      <span className="loading loading-spinner loading-xs"/>
                      Uploading {uploading === 1 ? `a file` : `${uploading} files`}…
                  </div>}
            </div>

            <div className="chat-composer__field">
                <CustomSlate readOnly={false} onKeyDown={onKeyDown} onKeyUp={onKeyUp}
                             editor={editor} className="chat-composer__editor"
                             placeholder={`Message #${name}`}/>
                {/* The paperclip (task 71): a press on it keeps the focus in the box, so the file goes where the cursor was */}
                {canUpload && <>
                  <input ref={fileInputRef} type="file" multiple accept={FILE_ACCEPT} hidden
                         onChange={(e) => {
                             const picked = [...(e.target.files ?? [])];
                             e.target.value = ``; // the same file can be picked again
                             void pickFiles(picked);
                         }}/>
                  <button type="button" title="Add a picture or sound (up to 5 MB)" aria-label="Add files"
                          className="chat-composer__attach" onMouseDown={(e) => e.preventDefault()}
                          onClick={() => fileInputRef.current?.click()}>
                      <PaperclipIcon/>
                  </button>
                </>}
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

// Lucide "paperclip" icon (ISC license)
function PaperclipIcon() {
    return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
             strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>
        </svg>
    );
}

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
