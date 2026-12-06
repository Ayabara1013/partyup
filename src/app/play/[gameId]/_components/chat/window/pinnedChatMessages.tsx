'use client'

import {Fragment, useEffect, useRef, useState} from "react";
import ChatMessageRenderer from "@/app/play/[gameId]/_components/chat/message/chatMessageRenderer";
import MessageEmbeds from "@/app/play/[gameId]/_components/chat/message/messageEmbeds";
import {isLinkOnly} from "@/lib/util/links";
import {findEntries, withoutEntries} from "@/lib/supabase/util/libraryCards";
import {LibraryCards} from "@/app/play/[gameId]/_components/libraryCards";
import {supabaseInGame} from "@/lib/supabase/db/inGame";
import Avatar from "@/components/ui/avatar";
import {summarizeDiceLog} from "@/lib/supabase/util/diceLog";
import {
    authorName, findAuthor, formatDiscordTime, gameMembers, marksShown, visibilityLabel
} from "@/app/play/[gameId]/_components/chat/message/messageUtil";
import {groupPinned, StoryScheme} from "@/lib/supabase/util/storyTags";
import type {CachedMessage} from "@/lib/util/localStorage";
import {ResultPanel} from "@/app/play/[gameId]/_components/chat/message/rollResult";

type PinnedMessagesProps = {
    pinned: any[];
    results: Map<string, CachedMessage[]>; // each roll's dice results in this chat, drawn on a pinned roll's card (task 43)
    game: any;
    isGm: boolean;
    canPin: boolean; // the GM let you pin (fableUpdates2 task 55): Unpin on any card but the GM's own messages
    onJump: (messageId: string) => void;
    scheme: StoryScheme; // the game's story tags way (fableUpdates2 task 19)
};

// Pin button for a chat window header; opens a Discord-style "Pinned Messages" popover. While story tags are on, the
// pins are grouped by tag (storyTags.ts groupPinned: story order, untagged last, newest first inside a group); with
// no tagged pin, or tagging off, they are one list, newest first.
export default function PinnedChatMessages({pinned, results, game, isGm, canPin, onJump, scheme}: PinnedMessagesProps) {
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement | null>(null);
    const groups = open && scheme !== `none` ? groupPinned(pinned, scheme) : null;
    const grouped = groups?.some((group) => group.label) ? groups : null;

    // Close on outside click or Escape
    useEffect(() => {
        if (!open) return;
        const onPointerDown = (e: PointerEvent) => {
            if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === `Escape`) setOpen(false);
        };
        document.addEventListener(`pointerdown`, onPointerDown);
        document.addEventListener(`keydown`, onKeyDown);
        return () => {
            document.removeEventListener(`pointerdown`, onPointerDown);
            document.removeEventListener(`keydown`, onKeyDown);
        };
    }, [open]);

    const card = (message: CachedMessage) =>
        <PinnedCard key={message.id} message={message} game={game} isGm={isGm}
                    canUnpin={isGm || (canPin && message.playerId !== game.gmUid)}
                    results={results.get(message.id)?.filter((result) => !result.deleted)}
                    onJump={() => {
                        setOpen(false);
                        onJump(message.id);
                    }}/>;

    return (
        <div className="pinned" ref={rootRef}>
            <button className={`pinned__button ${open ? `pinned__button--open` : ``}`}
                    onClick={() => setOpen((o) => !o)} aria-label="Pinned messages" title="Pinned Messages">
                <PinIcon/>
                {pinned.length > 0 && <span className="pinned__count">{pinned.length}</span>}
            </button>

            {open &&
              <div className="pinned__popover popup-surface">
                <div className="pinned__title">Pinned Messages</div>
                <div className="pinned__list">
                    {pinned.length === 0
                        ? <div className="pinned__empty">This chat doesn't have any pinned messages yet.</div>
                        : grouped
                            ? grouped.map((group) =>
                                <Fragment key={group.label}>
                                    <div className="pinned__group">{group.label || `Untagged`}</div>
                                    {group.messages.map(card)}
                                </Fragment>)
                            : pinned.map(card)
                    }
                </div>
              </div>
            }
        </div>
    );
}

// canUnpin: the GM, or a player the GM let pin, on a message that isn't the GM's (the database's rule, task 55)
function PinnedCard({message, game, isGm, canUnpin, results, onJump}: {
    message: any, game: any, isGm: boolean, canUnpin: boolean, results?: CachedMessage[], onJump: () => void
}) {
    const name = authorName(message, game);
    // A dice result: the plain System avatar the chat shows, and its dice lines under the text
    const avatarUrl = message.system ? null : findAuthor(game, message.playerId)?.imageUrl;
    const dice = message.system ? summarizeDiceLog(message.log) : null;
    const time = message.createdAt ? formatDiscordTime(new Date(message.createdAt)) : ``;
    // Its pictures and sounds, small (task 67); only those for a message that is just one such link. Its library cards,
    // small (task 73); only those for a message of only cards.
    const text = message.messageText ?? ``;
    const rest = withoutEntries(text);
    const cardsOnly = rest.trim() === `` && findEntries(text).length > 0;
    const linkOnly = !cardsOnly && isLinkOnly(rest);
    // A /roll message or a dice result is drawn without markdown (task 72)
    const plain = !marksShown(message);
    // "GM ONLY", or "Shown to …" for the GM on a card shown to chosen players (visible_to, tasks 32 and 73), or
    // "Hidden from the GM until …" for the players of a prompt hidden from the GM (task 88)
    const visibility = visibilityLabel(message, game, isGm);

    return (
        <div className="pinned__card">
            <Avatar src={avatarUrl} name={name} imageClassName="pinned__avatar"
                    fallbackClassName={message.system
                        ? `pinned__avatar msg__avatar--fallback msg__avatar--system`
                        : `pinned__avatar pinned__avatar--fallback`}/>
            <div className="pinned__content">
                <div className="msg__header">
                    <span className="msg__name">{name}</span>
                    {visibility &&
                      <span className={`msg__tag ${visibility.gmOnly ? `msg__tag--gm-only` : `msg__tag--shown`}`}>
                          {visibility.text}
                      </span>}
                    <time className="msg__time">{time}</time>
                </div>
                <div className="msg__body">
                    {!linkOnly && !cardsOnly &&
                      <ChatMessageRenderer messageText={message.messageText} players={gameMembers(game)} plain={plain}/>}
                </div>
                <MessageEmbeds text={text} small linkOnly={linkOnly} plain={plain}/>
                <LibraryCards text={text} small/>
                {dice && (dice.error
                    ? <div className="msg__dice msg__dice--error">{dice.error}</div>
                    : <div className="msg__dice">
                        {dice.lines.map((line, i) => <div key={i}>{line}</div>)}
                        {dice.totals && <div className="msg__dice-totals">{dice.totals}</div>}
                    </div>)}
                {/* A pinned roll's dice results, as in the chat (task 43) */}
                {results?.map((result) => <ResultPanel key={result.id} result={result} game={game}/>)}
            </div>
            <div className="pinned__actions">
                <button className="btn btn-xs" onClick={onJump}>Jump</button>
                {canUnpin &&
                  <button className="btn btn-xs btn-ghost btn-circle" aria-label="Unpin message" title="Unpin"
                          onClick={() => {
                              void supabaseInGame.edit.message.pinned(message.id, false);
                              // A roll's card also holds its pinned results (task 43): they go with it, or they'd come
                              // back as cards of their own
                              for (const result of results ?? []) {
                                  if (result.isPinned) void supabaseInGame.edit.message.pinned(result.id, false);
                              }
                          }}>✕
                  </button>
                }
            </div>
        </div>
    );
}

// Lucide "pin" icon (ISC license)
function PinIcon() {
    return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
             strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 17v5"/>
            <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>
        </svg>
    );
}
