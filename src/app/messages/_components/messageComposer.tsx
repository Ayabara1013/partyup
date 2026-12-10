'use client';

import {type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState} from "react";
import dynamic from "next/dynamic";
import {namesToEmotes} from "@/lib/supabase/util/emotes";
import type {Emote} from "@/lib/supabase/util/emotes";
import {DIRECT_MESSAGE_MAX, supabaseDirectMessages} from "@/lib/supabase/db/directMessages";
import type {DirectMessage} from "@/lib/supabase/db/directMessages";

// The app's emoji picker loads the first time it opens, as in the chat box
const EmojiPicker = dynamic(() => import(`@/components/ui/emojiPicker`), {
    ssr: false,
    loading: () => <span className="loading loading-spinner loading-md chat-composer__emoji-loading"/>,
});

// The count shows from this many characters on
const COUNT_FROM = DIRECT_MESSAGE_MAX - 200;

// A conversation's message box (fableUpdates2 task 97), with the chat box's look: Enter sends, Shift+Enter adds a line.
// The emoji button opens the picker (emoji, and your own emotes, put in as :name:); a :name: of one of your emotes is
// sent as that emote. The count shows near 2,000 characters (the text as it will be sent). While you can't message
// them, a line says so in its place. The draft stays while a refused message's toast shows.
export default function MessageComposer({conversationId, canMessage, otherName, emotes, onSent}: {
    conversationId: string,
    canMessage: boolean,
    otherName: string,
    emotes: Emote[], // yours
    onSent: (message: DirectMessage) => void,
}) {
    const [draft, setDraft] = useState(``);
    const [sending, setSending] = useState(false);
    const [pickerOpen, setPickerOpen] = useState(false);
    const boxRef = useRef<HTMLTextAreaElement>(null);
    const pickerRef = useRef<HTMLDivElement>(null);
    const emojiButtonRef = useRef<HTMLButtonElement>(null);
    // Where a pick goes: the cursor when the box last had it, else the end
    const cursor = useRef<{ start: number, end: number } | null>(null);

    const text = namesToEmotes(draft.trim(), emotes);
    const length = [...text].length;
    const tooLong = length > DIRECT_MESSAGE_MAX;

    // The box grows with its lines (up to the field's height, which then scrolls)
    useLayoutEffect(() => {
        const box = boxRef.current;
        if (!box) return;
        box.style.height = `auto`;
        box.style.height = `${box.scrollHeight}px`;
    }, [draft]);

    // A press anywhere else closes the picker
    useEffect(() => {
        if (!pickerOpen) return;
        const onPointerDown = (e: PointerEvent) => {
            const target = e.target as Node;
            if (pickerRef.current?.contains(target) || emojiButtonRef.current?.contains(target)) return;
            setPickerOpen(false);
        };
        document.addEventListener(`pointerdown`, onPointerDown);
        return () => document.removeEventListener(`pointerdown`, onPointerDown);
    }, [pickerOpen]);

    const send = async () => {
        if (sending || !text || tooLong) return;
        setSending(true);
        const row = await supabaseDirectMessages.set.send(conversationId, text);
        setSending(false);
        boxRef.current?.focus();
        if (!row) return; // refused: its toast shown, the draft kept
        setDraft(``);
        cursor.current = null;
        onSent(row);
    };

    const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === `Enter` && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send();
        }
    };

    // A pick goes where the cursor was; the focus stays in the picker, so more can be picked
    const insert = (value: string) => {
        const at = cursor.current ?? {start: draft.length, end: draft.length};
        const end = at.start + value.length;
        cursor.current = {start: end, end};
        setDraft(draft.slice(0, at.start) + value + draft.slice(at.end));
    };
    const closePicker = () => {
        setPickerOpen(false);
        const box = boxRef.current;
        if (!box) return;
        box.focus();
        if (cursor.current) box.setSelectionRange(cursor.current.start, cursor.current.end);
    };
    const onPickerKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== `Escape` || e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        closePicker();
    };

    if (!canMessage) {
        return (
            <div className="messages-composer messages-composer--closed">
                <p className="panel__hint">You can&apos;t message {otherName} right now.</p>
            </div>
        );
    }

    return (
        <div className="messages-composer">
            <div className="chat-composer">
                <div className="chat-composer__popups">
                    {pickerOpen &&
                      <div ref={pickerRef} className="chat-composer__emoji-popup popup-surface" onKeyDown={onPickerKeyDown}>
                          <EmojiPicker onPick={insert} emotes={emotes} onPickEmote={(emote) => insert(`:${emote.name}:`)}/>
                      </div>}
                </div>
                <div className="chat-composer__field">
                    <textarea ref={boxRef} className="chat-composer__editor messages-composer__input" value={draft}
                              rows={1} placeholder={`Message ${otherName}`} aria-label={`Message ${otherName}`}
                              readOnly={sending}
                              onChange={(e) => {
                                  setDraft(e.target.value);
                                  cursor.current = {start: e.target.selectionStart, end: e.target.selectionEnd};
                              }}
                              onSelect={(e) => {
                                  const box = e.currentTarget;
                                  cursor.current = {start: box.selectionStart, end: box.selectionEnd};
                              }}
                              onKeyDown={onKeyDown}/>
                    <button ref={emojiButtonRef} type="button" title="Emoji" aria-label="Emoji" aria-expanded={pickerOpen}
                            className={`chat-composer__emoji ${pickerOpen ? `chat-composer__emoji--open` : ``}`}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => pickerOpen ? closePicker() : setPickerOpen(true)}>
                        <SmileIcon/>
                    </button>
                </div>
            </div>
            {length >= COUNT_FROM &&
              <p className={`messages-composer__count ${tooLong ? `messages-composer__count--over` : ``}`}
                 aria-live="polite">
                  {length.toLocaleString()} / {DIRECT_MESSAGE_MAX.toLocaleString()}
              </p>}
        </div>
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
