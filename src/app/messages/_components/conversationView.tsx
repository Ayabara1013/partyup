'use client';

import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import Link from "next/link";
import Avatar from "@/components/ui/avatar";
import {dirHref} from "@/lib/routing/directoy";
import {useMessages} from "@/app/(context)/messagesContext";
import {GameEmotesContext} from "@/app/play/[gameId]/_components/emotesContext";
import type {GameEmotes} from "@/app/play/[gameId]/_components/emotesContext";
import {PersonLinkTrustProvider, useLinkTrust} from "@/app/play/[gameId]/_components/linkTrust";
import {DIRECT_MESSAGES_PAGE, supabaseDirectMessages} from "@/lib/supabase/db/directMessages";
import type {Conversation, ConversationEmotes, DirectMessage} from "@/lib/supabase/db/directMessages";
import DirectMessageItem from "@/app/messages/_components/directMessageItem";
import type {MessagePerson} from "@/app/messages/_components/directMessageItem";
import MessageComposer from "@/app/messages/_components/messageComposer";

// A new message starts a new group (picture, name and time) after this long, as in the chat
const GROUP_GAP_MS = 5 * 60 * 1000;
// How close to the bottom counts as "at the bottom": new messages keep you there
const BOTTOM_SLACK_PX = 40;

const byTime = (a: DirectMessage, b: DirectMessage) =>
    a.createdAt === b.createdAt ? a.id.localeCompare(b.id) : a.createdAt < b.createdAt ? -1 : 1;

// Rows from a read, the channel or your own action into the list: each by its id, newest version kept (a deleted one
// stays deleted), in time order
function mergeMessages(list: DirectMessage[], rows: DirectMessage[]) {
    const byId = new Map(list.map((m) => [m.id, m]));
    for (const row of rows) {
        const old = byId.get(row.id);
        byId.set(row.id, old?.deleted && !row.deleted ? old : row);
    }
    return [...byId.values()].sort(byTime);
}

const NO_EMOTES: ConversationEmotes = {mine: [], all: []};

// One conversation (fableUpdates2 task 97): its newest messages, then earlier ones on request; new ones, edits,
// deletes and reactions as they happen (its channel; each time it's joined its newest messages are read again); read up to
// now while it's on screen (when it opens, as messages come, and when its tab is shown again). Its custom emotes are
// both people's sets, given to the chat's renderer as a game's would be; links ask first unless you trust the person.
export default function ConversationView({conversation, userId, myName, myImageUrl}: {
    conversation: Conversation, userId: string, myName: string, myImageUrl: string | null,
}) {
    const id = conversation.id;
    const otherName = conversation.otherName ?? `A former user`;
    const {setViewing} = useMessages();
    const [messages, setMessages] = useState<DirectMessage[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [earlier, setEarlier] = useState<`none` | `more` | `loading`>(`none`);
    const [emotes, setEmotes] = useState<ConversationEmotes>(NO_EMOTES);
    const listRef = useRef<HTMLDivElement>(null);
    const atBottom = useRef(true);
    // The list's height before earlier messages were put above, so the view stays on the same message
    const heightBefore = useRef<number | null>(null);

    const merge = useCallback((rows: DirectMessage[]) => {
        setMessages((list) => mergeMessages(list ?? [], rows));
    }, []);
    // Your own change to one message, as the database answered it (the channel's row follows)
    const patch = useCallback((messageId: string, fields: Partial<DirectMessage>) => {
        setMessages((list) => list && list.map((m) => m.id === messageId ? {...m, ...fields} : m));
    }, []);

    // This conversation is on screen (no toast for its messages) while this view is open
    useEffect(() => {
        setViewing(id);
        return () => setViewing(null);
    }, [id, setViewing]);

    // Its newest messages and its emotes, then its channel
    useEffect(() => {
        let current = true;
        void supabaseDirectMessages.get.messages(id).then((rows) => {
            if (!current) return;
            if (!rows) return setFailed(true);
            setMessages((list) => mergeMessages(list ?? [], rows));
            setEarlier(rows.length === DIRECT_MESSAGES_PAGE ? `more` : `none`);
        });
        void supabaseDirectMessages.get.emotes(id, userId).then((found) => {
            if (current && found) setEmotes(found);
        });
        const live = supabaseDirectMessages.live.messages(id, (row) => {
            if (current) merge([row]);
        }, () => {
            void supabaseDirectMessages.get.messages(id).then((rows) => {
                if (current && rows) merge(rows);
            });
        });
        return () => {
            current = false;
            live.close();
        };
    }, [id, userId, merge]);

    // Read up to now while it's on screen: when unread messages are counted (it opening, one arriving), and when the
    // tab is shown again
    const unread = conversation.unread;
    useEffect(() => {
        if (unread > 0 && document.visibilityState === `visible`) void supabaseDirectMessages.set.read(id);
    }, [id, unread]);
    useEffect(() => {
        const onVisible = () => {
            if (document.visibilityState === `visible`) void supabaseDirectMessages.set.read(id);
        };
        document.addEventListener(`visibilitychange`, onVisible);
        return () => document.removeEventListener(`visibilitychange`, onVisible);
    }, [id]);

    // Stay at the bottom as messages come while you're there; after earlier messages, stay on the same one
    useLayoutEffect(() => {
        const list = listRef.current;
        if (!list) return;
        if (heightBefore.current !== null) {
            list.scrollTop += list.scrollHeight - heightBefore.current;
            heightBefore.current = null;
        } else if (atBottom.current) {
            list.scrollTop = list.scrollHeight;
        }
    }, [messages]);

    const loadEarlier = async () => {
        const first = messages?.[0];
        if (!first || earlier !== `more`) return;
        setEarlier(`loading`);
        const rows = await supabaseDirectMessages.get.messages(id, first.createdAt);
        if (!rows) return setEarlier(`more`);
        heightBefore.current = listRef.current?.scrollHeight ?? null;
        merge(rows);
        // A page holding only messages already here (all at the first one's time) has nothing earlier to give
        const known = new Set(messages?.map((m) => m.id));
        const fresh = rows.some((row) => !known.has(row.id));
        setEarlier(rows.length === DIRECT_MESSAGES_PAGE && fresh ? `more` : `none`);
    };

    const people = useMemo(() => {
        const map = new Map<string, MessagePerson>();
        // "You" until your profile has loaded
        map.set(userId, {name: myName || `You`, imageUrl: myImageUrl});
        if (conversation.otherId) {
            map.set(conversation.otherId, {name: otherName, imageUrl: conversation.otherImageUrl});
        }
        return map;
    }, [userId, myName, myImageUrl, conversation.otherId, otherName, conversation.otherImageUrl]);
    // Mentions (<@id>) in a message show these names
    const players = useMemo(() => [...people.entries()].map(([personId, p]) => ({id: personId, name: p.name})),
        [people]);
    // The chat's renderer and pickers read custom emotes from the play page's context: here, the conversation's
    const emoteContext = useMemo<GameEmotes>(() => ({
        list: emotes.all, byId: new Map(emotes.all.map((emote) => [emote.id, emote])), sets: [], loaded: true,
        reload: () => {},
    }), [emotes]);

    const body = (() => {
        if (messages === null) {
            return failed
                ? <p className="panel__hint">The messages haven&apos;t loaded.</p>
                : <div className="panel__loading"><span className="loading loading-spinner loading-md"/></div>;
        }
        if (messages.length === 0) return <p className="panel__hint">No messages yet. Say hello.</p>;
        return messages.map((message, index) => {
            const before = messages[index - 1];
            const header = !before || before.senderId !== message.senderId
                || new Date(message.createdAt).getTime() - new Date(before.createdAt).getTime() > GROUP_GAP_MS;
            return (
                <DirectMessageItem key={message.id} message={message} header={header} userId={userId}
                                   author={message.senderId ? people.get(message.senderId) : undefined}
                                   players={players} myEmotes={emotes.mine} canMessage={conversation.canMessage}
                                   onPatch={(fields) => patch(message.id, fields)}/>
            );
        });
    })();

    return (
        <GameEmotesContext.Provider value={emoteContext}>
            <PersonLinkTrustProvider personId={conversation.otherId} personName={otherName} userId={userId}>
                <header className="panel__bar messages-conversation__bar">
                    <div className="messages-conversation__who">
                        <Link href={dirHref.messages.root} className="btn btn-ghost btn-sm messages-conversation__back">
                            Back
                        </Link>
                        <Avatar src={conversation.otherImageUrl} name={otherName}
                                imageClassName="messages-conversation__avatar"
                                fallbackClassName="messages-conversation__avatar messages-conversation__avatar--fallback"/>
                        <span className="messages-conversation__name">{otherName}</span>
                    </div>
                    {conversation.otherId && <TrustSwitch name={otherName}/>}
                </header>
                <div className="messages-conversation__list thin-scrollbar" ref={listRef} onScroll={(e) => {
                    const list = e.currentTarget;
                    atBottom.current = list.scrollHeight - list.scrollTop - list.clientHeight < BOTTOM_SLACK_PX;
                }}>
                    {earlier === `more` &&
                      <button type="button" className="btn btn-ghost btn-xs messages-conversation__earlier"
                              onClick={() => void loadEarlier()}>Load earlier messages</button>}
                    {earlier === `loading` &&
                      <div className="panel__loading"><span className="loading loading-spinner loading-sm"/></div>}
                    {body}
                </div>
                <MessageComposer conversationId={id} canMessage={conversation.canMessage} otherName={otherName}
                                 emotes={emotes.mine} onSent={(row) => {
                    atBottom.current = true;
                    merge([row]);
                }}/>
            </PersonLinkTrustProvider>
        </GameEmotesContext.Provider>
    );
}

// "Trust links from <name>" (G3): their links open without the warning; kept with your account
function TrustSwitch({name}: { name: string }) {
    const trust = useLinkTrust();
    const [saving, setSaving] = useState(false);
    if (!trust) return null;
    return (
        <label className="messages-conversation__trust">
            <input type="checkbox" className="toggle toggle-sm toggle-primary" checked={trust.trusted} disabled={saving}
                   onChange={async (e) => {
                       setSaving(true);
                       await trust.setTrusted(e.target.checked);
                       setSaving(false);
                   }}/>
            <span>Trust links from {name}</span>
        </label>
    );
}
