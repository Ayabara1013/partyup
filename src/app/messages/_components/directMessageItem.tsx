'use client';

import {type KeyboardEvent, type MouseEvent, useMemo, useRef, useState} from "react";
import toast from "react-hot-toast";
import Avatar from "@/components/ui/avatar";
import EmoteImage from "@/components/ui/emoteImage";
import {useContextMenuSetter} from "@/app/(context)/contextMenuContext";
import {menuPositionStyle} from "@/components/ui/menuPosition";
import ChatMessageRenderer from "@/app/play/[gameId]/_components/chat/message/chatMessageRenderer";
import {formatDiscordTime, isBigEmoteText} from "@/app/play/[gameId]/_components/chat/message/messageUtil";
import {useGameEmotes} from "@/app/play/[gameId]/_components/emotesContext";
import {customReactionId, emotesForEditing, namesToEmotes} from "@/lib/supabase/util/emotes";
import type {Emote} from "@/lib/supabase/util/emotes";
import {readReactions} from "@/lib/supabase/util/reactions";
import type {Reaction} from "@/lib/supabase/util/reactions";
import {DIRECT_MESSAGE_MAX, supabaseDirectMessages} from "@/lib/supabase/db/directMessages";
import type {DirectMessage} from "@/lib/supabase/db/directMessages";
import DirectMessageMenu from "@/app/messages/_components/directMessageMenu";

// A person in the conversation, as their messages show them
export type MessagePerson = { name: string, imageUrl: string | null };

const listFormat = new Intl.ListFormat(`en`, {style: `long`, type: `conjunction`});

// One message (fableUpdates2 task 97), laid out as the chat's rows (.msg): a new group shows the picture, name and time;
// the rest the time on hover. Its text through the chat's renderer (markdown, emoji, custom emotes, links), "(edited)",
// its reactions under it. A deleted one keeps its place as "Message deleted.". Right-click, or the "…" button on
// hover, opens its menu: React for both people and Edit on your own while you may message them, Delete on your own
// always (the database's rules).
export default function DirectMessageItem({message, header, userId, author, players, myEmotes, canMessage, onPatch}: {
    message: DirectMessage,
    header: boolean,
    userId: string,
    author: MessagePerson | undefined, // undefined: a former user's message
    players: { id: string, name: string }[],
    myEmotes: Emote[], // yours: what you react with and what an edit's :name: turns into
    canMessage: boolean, // you may still message them: reacting and editing need it, deleting your own doesn't
    onPatch: (fields: Partial<DirectMessage>) => void, // what the database answered with, until the channel's row
}) {
    const setContextMenu = useContextMenuSetter();
    const {byId} = useGameEmotes();
    const [editing, setEditing] = useState(false);
    const [saving, setSaving] = useState(false);
    // The same, read by the menu's picker, which was drawn when the menu opened
    const savingRef = useRef(false);
    const mine = message.senderId === userId;
    const name = author?.name || `A former user`;
    const created = useMemo(() => new Date(message.createdAt), [message.createdAt]);
    const shortTime = created.toLocaleTimeString([], {hour: `numeric`, minute: `2-digit`});
    const fullTime = formatDiscordTime(created);
    const big = !message.deleted && isBigEmoteText(message.body, (id) => byId.has(id));

    // Your reaction added or taken back; the message's reactions as the database answered, until the channel's row
    const react = async (emoji: string) => {
        if (savingRef.current) return false;
        savingRef.current = true;
        setSaving(true);
        const reactions = await supabaseDirectMessages.set.reaction(message.id, emoji);
        savingRef.current = false;
        setSaving(false);
        if (reactions) onPatch({reactions});
        return !!reactions;
    };

    // Nothing to do on a deleted message, or on the other person's while you can't message them
    const hasMenu = !message.deleted && (mine || canMessage);
    const openMenu = (x: number, y: number) => {
        if (!hasMenu) return;
        setContextMenu({
            clicked: true, style: menuPositionStyle(x, y),
            options: <DirectMessageMenu key={Date.now()} reactions={message.reactions} userId={userId}
                                        emotes={myEmotes} canReact={canMessage} canEdit={mine && canMessage}
                                        canDelete={mine} onReact={react} onEdit={() => setEditing(true)}
                                        onDelete={async () => {
                                            if (await supabaseDirectMessages.set.remove(message.id)) {
                                                onPatch({deleted: true, body: ``, reactions: []});
                                            }
                                        }}/>,
        });
    };
    const onContextMenu = (e: MouseEvent<HTMLElement>) => {
        if (!hasMenu) return;
        e.preventDefault();
        openMenu(e.clientX, e.clientY);
    };

    return (
        <div className={`msg dm-message ${header ? `msg--header` : ``} ${message.deleted ? `dm-message--deleted` : ``}`}
             onContextMenu={onContextMenu}>
            <div className="msg__gutter">
                {header
                    ? <Avatar src={author?.imageUrl} name={name} imageClassName="msg__avatar"
                              fallbackClassName="msg__avatar msg__avatar--fallback"/>
                    : <time className="msg__hover-time" dateTime={message.createdAt} title={fullTime}>{shortTime}</time>}
            </div>
            <div className="msg__content">
                {header &&
                  <div className="msg__header">
                      <span className="msg__name">{name}</span>
                      <time className="msg__time" dateTime={message.createdAt} title={fullTime}>{fullTime}</time>
                  </div>}
                {message.deleted
                    ? <div className="msg__body dm-message__deleted">Message deleted.</div>
                    : editing
                        ? <MessageEditor message={message} myEmotes={myEmotes} onClose={() => setEditing(false)}
                                         onSaved={onPatch}/>
                        : <div className={`msg__body ${big ? `msg__body--emoji` : ``}`}>
                            <ChatMessageRenderer messageText={message.body} players={players}/>
                            {message.editedAt && <span className="msg__edited">(edited)</span>}
                        </div>}
                {!message.deleted &&
                  <DirectReactionChips reactions={message.reactions} userId={userId} people={players} myEmotes={myEmotes}
                                       disabled={saving || !canMessage} onToggle={(emoji) => void react(emoji)}/>}
            </div>
            {hasMenu && !editing &&
              <button type="button" className="dm-message__more" title="More" aria-label="Message options"
                      onClick={(e) => {
                          e.stopPropagation(); // the window's click would close the menu it opens
                          const r = e.currentTarget.getBoundingClientRect();
                          openMenu(r.left, r.bottom);
                      }}>
                  <MoreIcon/>
              </button>}
        </div>
    );
}

// Editing your message in its place, as in the chat: Enter saves, Shift+Enter adds a line, Escape cancels. Its custom
// emotes show as :name: and go back to emotes on save (the message's own first, then a newly typed one of yours).
// Saving it unchanged changes nothing; an empty one isn't saved (a toast points to Delete) and the box stays open.
function MessageEditor({message, myEmotes, onClose, onSaved}: {
    message: DirectMessage, myEmotes: Emote[], onClose: () => void, onSaved: (message: DirectMessage) => void,
}) {
    const {byId} = useGameEmotes();
    const [start] = useState(() => emotesForEditing(message.body, byId));
    const [draft, setDraft] = useState(start.shown);
    const [saving, setSaving] = useState(false);
    const text = namesToEmotes(draft.trim(), myEmotes, start.kept);
    const length = [...text].length;

    const save = async () => {
        if (saving) return;
        if (draft === start.shown || text === message.body) return onClose();
        if (!text) return void toast.error(`A message can't be empty. To remove it, use Delete Message.`);
        if (length > DIRECT_MESSAGE_MAX) return;
        setSaving(true);
        const row = await supabaseDirectMessages.set.edit(message.id, text);
        setSaving(false);
        if (!row) return; // refused: its toast shown, the box stays open
        onSaved(row);
        onClose();
    };

    const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === `Enter` && !e.shiftKey) {
            e.preventDefault();
            void save();
        } else if (e.key === `Escape`) {
            e.preventDefault();
            onClose();
        }
    };

    return (
        <div className="msg__editor">
            <textarea className="textarea textarea-bordered textarea-sm msg__editor-input" value={draft} autoFocus
                      rows={Math.min(6, draft.split(`\n`).length)} disabled={saving} aria-label="Edit your message"
                      onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown}/>
            <div className="msg__editor-hint">
                escape to <button type="button" className="link" onClick={onClose}>cancel</button>
                {` • `}enter to <button type="button" className="link" onClick={() => void save()}>save</button>
                {length > DIRECT_MESSAGE_MAX &&
                  <span className="dm-message__too-long">
                      {` • `}{length.toLocaleString()} / {DIRECT_MESSAGE_MAX.toLocaleString()} characters
                  </span>}
            </div>
        </div>
    );
}

// A message's reactions under it, as the chat's chips (.reactions): one per emoji with how many reacted, yours
// highlighted; a click adds yours or takes it back. A custom emote's chip shows its picture; one neither of you has
// any more is hidden. The other person's emote is only shown until you've used it (you react with your own emotes:
// decision (a), the database refuses theirs); taking yours back always works. `disabled` while yours saves and while
// you can't message them: marked aria-disabled rather than disabled, so the tooltip still shows.
function DirectReactionChips({reactions, userId, people, myEmotes, disabled, onToggle}: {
    reactions: unknown, userId: string, people: { id: string, name: string }[], myEmotes: Emote[], disabled: boolean,
    onToggle: (emoji: string) => void,
}) {
    const {byId} = useGameEmotes();
    const list = readReactions(reactions).flatMap((reaction): (Reaction & { label: string, emote?: Emote })[] => {
        const emoteId = customReactionId(reaction.emoji);
        if (!emoteId) return [{...reaction, label: reaction.emoji}];
        const emote = byId.get(emoteId);
        return emote ? [{...reaction, label: `:${emote.name}:`, emote}] : [];
    });
    if (list.length === 0) return null;

    return (
        <div className="reactions">
            {list.map(({emoji, users, label, emote}) => {
                const mine = users.includes(userId);
                const names = users.map((id) => id === userId ? `You` : people.find((p) => p.id === id)?.name
                    ?? `a former user`);
                const who = `${listFormat.format(names)} reacted with ${label}`;
                // Someone else's emote you haven't reacted with: shown, not offered
                const onlyShown = !mine && !!emote && !myEmotes.some((own) => own.id === emote.id);
                const off = disabled || onlyShown;
                return (
                    <button key={emoji} type="button" className={`reactions__chip ${mine ? `reactions__chip--mine` : ``}`}
                            title={who}
                            aria-label={onlyShown ? who : `${who}. ${mine ? `Take back your reaction` : `React with ${label}`}`}
                            aria-pressed={mine} aria-disabled={off}
                            onClick={() => !off && onToggle(emoji)}>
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

// Lucide "ellipsis" icon (ISC license)
function MoreIcon() {
    return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
             strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="1"/>
            <circle cx="19" cy="12" r="1"/>
            <circle cx="5" cy="12" r="1"/>
        </svg>
    );
}
