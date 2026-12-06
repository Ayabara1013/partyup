'use client'

import '@/styles/play/chatWindow.scss';
import {Fragment, memo, useCallback, useEffect, useMemo, useRef, useState} from "react";
import {createdMs} from "@/lib/supabase/util/msgArrayManipulation";
import type {CachedMessage, ChatChannel} from "@/lib/util/localStorage";
import {ChatMessage} from "@/app/play/[gameId]/_components/chat/message/chatMessage";
import ChatInput from "@/app/play/[gameId]/_components/chat/input/chatInput";
import PinnedChatMessages from "@/app/play/[gameId]/_components/chat/window/pinnedChatMessages";
import {attachResults, pinnedWithoutAttached} from "@/app/play/[gameId]/_components/chat/window/attachedResults";
import type {TagSet} from "@/lib/assets/rollPrompts";
import type {RollCharacter} from "@/lib/assets/rollSuggestions";
import type {SendMessage} from "@/app/play/[gameId]/_components/chat/useGameMessages";
import type {PlayerPermission, RosterEntry} from "@/lib/supabase/db/character";
import {inView, readStory, storyLabel, storyNames} from "@/lib/supabase/util/storyTags";
import type {StoryView} from "@/lib/supabase/util/storyTags";
import type {StoryMenuInfo} from "@/app/play/[gameId]/_components/chat/message/storyTagMenu";
import {usePromptStates} from "@/app/play/[gameId]/_components/chat/window/usePromptStates";
import {usePlayerRolls} from "@/app/play/[gameId]/_components/chat/window/usePlayerRolls";
import {useChatScroll} from "@/app/play/[gameId]/_components/chat/window/useChatScroll";

// Consecutive messages from the same author within this window are grouped under one header.
const GROUP_GAP_MS = 7 * 60 * 1000;

// The viewer's own day of a time, as one number, to put a date divider where it changes (task 86); null when the time
// can't be read
function localDay(ms: number): number | null {
    if (Number.isNaN(ms)) return null;
    const date = new Date(ms);
    return date.getFullYear() * 10000 + date.getMonth() * 100 + date.getDate();
}

// A date divider's words, in the viewer's language: "Monday 7 December 2026" (task 86)
function dayLabel(message: CachedMessage): string {
    const ms = createdMs(message);
    return Number.isNaN(ms) ? `` : new Date(ms).toLocaleDateString([], {weekday: `long`, day: `numeric`, month: `long`, year: `numeric`});
}

const CHANNEL_DESCRIPTIONS: Record<string, string> = {
    canon: `The story so far`,
    turn: `In character, on your turn`,
    open: `Out of character`,
};

type ChatWindowProps = {
    messages: CachedMessage[];                // every message in the game (any channel), oldest first
    messagesById: Map<string, CachedMessage>; // the same messages by id, so replies can show other chats' messages
    game: any;
    settings: any;
    roster: RosterEntry[];                    // each seat's current character, for @party and @char:Name prompts
    name: ChatChannel;
    userId: string | undefined;
    showDeleted: boolean;                     // the GM's switch: keep deleted messages (drawn faded)
    send: SendMessage;                        // the composer's send: shown at once, then saved (useGameMessages.ts)
    retry: (message: CachedMessage) => void;  // "Retry" on your copy marked "Not sent"
    discard: (id: string) => void;            // "Discard" on it
    tags: TagSet;                             // the game's tags: the tree once loaded (fableUpdates2 task 33)
    view: StoryView | null;                   // the story tag view: only its messages and pins (fableUpdates2 task 59)
};

// memo: a refresh of the game lists (or any other page render that leaves these props alone) skips the chat
export const ChatWindow = memo(function ChatWindow(
    {
        messages, messagesById, game, settings, roster, name, userId, showDeleted, send, retry, discard, tags, view
    }: ChatWindowProps
) {
    const [replyTo, setReplyTo] = useState<any>(null);
    const isGm = game.gmUid === userId;

    const canTalk = isGm
        || (name === `turn` && (settings.talkingStick === userId || settings.rollingStick === userId))
        || (name === `open` && !settings.openMute?.[userId ?? '']);

    // A pending reply is dropped while you can't talk here (talking stick moved, muted)
    const activeReply = canTalk ? replyTo : null;
    // The paperclip (fableUpdates2 task 71): the GM always, a player while the GM lets players upload files
    const canUpload = isGm || !!settings.playerUploads;
    const cancelReply = useCallback(() => setReplyTo(null), []);

    // What the GM let you do (fableUpdates2 task 55), for the message menus: Delete, Pin and Canon. Read through its
    // text, so a roster refetch that leaves your permissions alone keeps the same array and redraws no message.
    const permissionsKey = roster.find((entry) => entry.userId === userId)?.permissions.join(`,`) ?? ``;
    const permissions = useMemo(
        () => (permissionsKey ? permissionsKey.split(`,`) : []) as PlayerPermission[], [permissionsKey]);

    // Your character's system and weapon names, for the chat box's /roll suggestions (fableUpdates2 task 61). Read
    // through their text, so a roster refetch that leaves them alone keeps the same object and the memoized chat box
    // doesn't redraw. Null for the GM and a player without a character.
    const myCharacter = roster.find((entry) => entry.userId === userId)?.character;
    const rollKey = myCharacter ? JSON.stringify([myCharacter.system, myCharacter.weapons]) : ``;
    const rollCharacter = useMemo((): RollCharacter | null => {
        if (!rollKey) return null;
        const [system, weapons] = JSON.parse(rollKey) as [string, string[]];
        return {system, weapons};
    }, [rollKey]);
    // Whether that's known yet (task 83): the GM has no character; a player's is known once the roster holds their
    // seat. Until then the chat box lists no greyed stats, so a player with a character never sees "no character"
    // while it loads.
    const characterKnown = isGm || roster.some((entry) => entry.userId === userId);

    // Story tags (fableUpdates2 task 19): the game's way and names. Read from the settings' text, so a settings change
    // that leaves them alone (the talking stick) keeps the same object and redraws no message.
    const storyKey = JSON.stringify(settings.storyTags ?? null);
    const story = useMemo(() => readStory(JSON.parse(storyKey)), [storyKey]);
    // The GM's "Change tag" (storyTagMenu.tsx), while tagging is on; the names in use are read when the form opens
    const messagesNow = useRef(messages);
    useEffect(() => {
        messagesNow.current = messages;
    }, [messages]);
    // Taken apart first: ESLint's React Compiler check takes `story.current` in a closure for a ref (task 47)
    const storyMenu = useMemo<StoryMenuInfo | null>(() => {
        const {scheme, topLabel, current} = story;
        return isGm && scheme !== `none` ? {
            scheme, word: topLabel ?? `Act`,
            names: () => storyNames(messagesNow.current, current),
        } : null;
    }, [isGm, story]);

    // Pinned messages in this chat, newest first (the list is oldest first); a result whose roll is pinned too is drawn
    // on the roll's card (task 43)
    const pinned = useMemo(() => pinnedWithoutAttached(messages
        .filter((m) => m.isPinned && !m.deleted && m.channel.includes(name)))
        .reverse(), [messages, name]);

    // How each GM prompt has been answered, for its card, and the GM's hidden-DC notes (usePromptStates.ts)
    const {promptStates, dcNotes} = usePromptStates(messages, game, roster, userId, tags);

    // The GM's rolls for players and the on_timeout=gm toast (task 31), for the prompts drawn in this chat
    usePlayerRolls(isGm, name, promptStates, messagesById, game);

    // This chat's messages in order (the list is already sorted), each flagged with whether it starts a new group
    // (shows a header). The original objects are kept so ChatMessage's memo can skip unchanged rows.
    // Each row also has its story tag as the way shows it, and a divider where that changes (task 19): above a tagged
    // row whose tag differs from the last tagged row before it. Untagged rows get none and don't end a stretch.
    // And a date divider where the viewer's day changes (task 86): above a row whose day differs from the last row
    // with a time before it, the chat's first row too. A row whose time can't be read gets none and doesn't end a day.
    // The GM's hidden-DC notes are not drawn (task 32: their DC is on the prompt's card).
    // A dice result whose /roll is drawn here is not a row: it is drawn inside the roll's row (task 43, attachedResults.ts),
    // so the new-message count and line, which count rows, count a roll once.
    // In the story tag view (task 59) only the rows it takes in are kept; a result drawn inside its roll's row goes with
    // the roll.
    const {rows, results, attachedTo} = useMemo(() => {
        const {kept, results, attachedTo} = attachResults(messages.filter((m) =>
            m.channel.includes(name) && (showDeleted || !m.deleted) && !dcNotes.has(m.id)));
        const channelMessages = view ? kept.filter((m) => inView(m.tags, story.scheme, view)) : kept;
        const out: { message: CachedMessage, header: boolean, storyTag: string, divider: boolean, newDay: boolean }[] = [];
        let lastTag = ``;
        let lastDay: number | null = null;
        // A GM's prompt is drawn without a header (chatMessage.tsx), so the message after one starts a new group
        for (let i = 0; i < channelMessages.length; i++) {
            const m = channelMessages[i];
            const prev = channelMessages[i - 1];
            const gap = prev ? createdMs(m) - createdMs(prev) : 0;
            const storyTag = storyLabel(m.tags, story.scheme);
            const divider = !!storyTag && storyTag !== lastTag;
            if (storyTag) lastTag = storyTag;
            const day = localDay(createdMs(m));
            const newDay = day !== null && day !== lastDay;
            if (day !== null) lastDay = day;
            // The row under a divider (a story tag's or a date's) starts a new group
            const header = i === 0 || prev.playerId !== m.playerId || !!prev.system !== !!m.system
                || gap > GROUP_GAP_MS || !!m.replyTo || promptStates.has(prev.id) || divider || newDay;
            out.push({message: m, header, storyTag, divider, newDay});
        }
        return {rows: out, results, attachedTo};
    }, [messages, name, showDeleted, promptStates, dcNotes, story.scheme, view]);

    // In the story tag view (task 59), only the view's pins; a result drawn inside its roll's row goes with the roll, as
    // in the rows
    const shownPins = useMemo(() => view ? pinned.filter((m) => {
        const rollId = attachedTo.get(m.id);
        const shownWith = (rollId ? messagesById.get(rollId) : undefined) ?? m;
        return inView(shownWith.tags, story.scheme, view);
    }) : pinned, [pinned, view, attachedTo, messagesById, story.scheme]);

    // The scrolling (useChatScroll.ts): the first drawn row, the new-message count and line, the jump to a message
    const {messageAreaRef, windowEnd, start, awayFrom, newCount, newLineIndex, onScroll, toLatest, jumpToMessage}
        = useChatScroll(rows, results, attachedTo, userId);

    const notice = name === `canon` ? `Only the GM can post in Canon.`
        : name === `turn` ? `Wait for your turn to post.`
            : `You're muted in Open chat.`;

    return (
        <section className="panel chat-window" data-channel={name}>
            <header className={`panel__bar`}>
                <ChannelTitle name={name}/>
                <PinnedChatMessages pinned={shownPins} results={results} game={game} isGm={isGm} onJump={jumpToMessage}
                                    canPin={permissions.includes(`pin`)} scheme={story.scheme}/>
            </header>

            <div className={`chat-window__body`}>
                <div className={`message-area chat-window__messages thin-scrollbar`} ref={messageAreaRef} onScroll={onScroll}>
                    {/* The first drawn row, and the row under the "New messages" line, always show their header; the
                        first drawn row also shows its date, and its story tag divider when it has a tag. In order:
                        "New messages", the date, the story tag, the message (task 86) */}
                    {rows.slice(start).map(({message, header, storyTag, divider, newDay}, i) => {
                        const date = newDay || i === 0 ? dayLabel(message) : ``;
                        return <Fragment key={message.id}>
                            {start + i === newLineIndex && <div className={`chat-window__new-line`}>New messages</div>}
                            {date && <div className={`chat-window__date`}>{date}</div>}
                            {(divider || (i === 0 && !!storyTag)) && <div className={`chat-window__story`}>{storyTag}</div>}
                            <ChatMessage message={message} header={header || i === 0 || start + i === newLineIndex}
                                         game={game} userId={userId} channelName={name} canTalk={canTalk}
                                         onReply={setReplyTo} onJump={jumpToMessage} onRetry={retry} onDiscard={discard}
                                         promptState={promptStates.get(message.id)}
                                         repliedMessage={message.replyTo ? messagesById.get(message.replyTo) : undefined}
                                         storyTag={storyTag} storyMenu={storyMenu} tags={tags}
                                         results={results.get(message.id)} permissions={permissions}/>
                        </Fragment>;
                    })}
                    <div ref={windowEnd}/>
                </div>

                {awayFrom && <LatestButton newCount={newCount} onClick={toLatest}/>}
            </div>

            <div className={`chat-window__composer`}>
                {/* Stays mounted while you can't talk, so a half-written message isn't lost. Players never get one in
                    Canon, where they can never post. */}
                {(name !== `canon` || isGm) &&
                  <ChatInput hidden={!canTalk} name={name} game={game} replyTo={activeReply} onCancelReply={cancelReply}
                             userId={userId} onSend={send} tags={tags} character={rollCharacter}
                             characterKnown={characterKnown} canUpload={canUpload} permissions={permissions}/>}
                {!canTalk && <div className={`chat-window__notice`}>{notice}</div>}
            </div>
        </section>)
});

// The chat's name and what it is for, in its bar
function ChannelTitle({name}: { name: ChatChannel }) {
    return (
        <div className={`panel__title`}>
            <span className={`panel__name`}>{name}</span>
            <span className={`panel__desc`}>{CHANNEL_DESCRIPTIONS[name]}</span>
        </div>
    );
}

// Back to the latest message, while you're away from the bottom, with the count of other people's new messages
function LatestButton({newCount, onClick}: { newCount: number, onClick: () => void }) {
    return (
        <button type="button" onClick={onClick}
                className={`chat-window__latest ${newCount > 0 ? `chat-window__latest--new` : ``}`}
                aria-label={newCount > 0 ? `${newCount} new, jump to the latest message` : `Jump to the latest message`}>
            <ArrowDownIcon/>
            <span aria-live="polite">{newCount > 0 && `${newCount} new message${newCount === 1 ? `` : `s`}`}</span>
        </button>
    );
}

// Lucide "arrow-down" icon (ISC license)
function ArrowDownIcon() {
    return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
             strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 5v14"/>
            <path d="m19 12-7 7-7-7"/>
        </svg>
    );
}
