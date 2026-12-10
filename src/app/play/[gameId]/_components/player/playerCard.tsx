'use client'

import '@/styles/play/playerCard.scss';
import {createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState} from "react";
import type {RosterEntry} from "@/lib/supabase/db/character";
import {gameMembers} from "@/app/play/[gameId]/_components/chat/message/messageUtil";
import Avatar from "@/components/ui/avatar";
import {SUBTLE_BUTTON_XS} from "@/components/ui/buttonClasses";
import toast from "react-hot-toast";
import Link from "next/link";
import {dirHref} from "@/lib/routing/directoy";
import {supabaseFriends} from "@/lib/supabase/db/friends";
import type {FriendState} from "@/lib/supabase/db/friends";

type OpenCard = (userId: string, anchor: HTMLElement) => void;

// Only the (stable) open function is shared, so memoized chat messages don't re-render when a card opens or closes
const PlayerCardContext = createContext<OpenCard | null>(null);

// Outside the play page there's no provider: callers fall back to plain, non-clickable text
export const usePlayerCard = () => useContext(PlayerCardContext);

const CARD_WIDTH = 288; // matches .player-card width (18rem)
const GAP = 6;
// The room kept below a name for the card, or it opens above (260 since fableUpdates2 task 96's friend row; was 220)
const CARD_HEIGHT = 260;

type CardState = { userId: string, top: number, left: number };

type PlayerCardProviderProps = {
    game: any;
    roster: RosterEntry[];
    currentUserId: string | undefined;
    onViewSheet?: ViewSheet; // opens a character's read-only sheet (fableUpdates2 task 41)
    children: ReactNode;
};

type ViewSheet = (characterId: string, playerName: string) => void;

export function PlayerCardProvider({game, roster, currentUserId, onViewSheet, children}: PlayerCardProviderProps) {
    const [card, setCard] = useState<CardState | null>(null);
    const cardRef = useRef<HTMLDivElement | null>(null);

    // Below the clicked name, kept inside the window (flips above when there's no room below)
    const open = useCallback<OpenCard>((userId, anchor) => {
        const rect = anchor.getBoundingClientRect();
        const left = Math.min(Math.max(8, rect.left), window.innerWidth - CARD_WIDTH - 8);
        const below = rect.bottom + GAP;
        const top = below + CARD_HEIGHT > window.innerHeight ? Math.max(8, rect.top - GAP - CARD_HEIGHT) : below;
        setCard((current) => current?.userId === userId && current.top === top && current.left === left ? null : {userId, top, left});
    }, []);

    // Close on outside click, Escape, or when the chat scrolls / the window resizes
    useEffect(() => {
        if (!card) return;
        const close = () => setCard(null);
        const onPointerDown = (e: PointerEvent) => {
            const target = e.target as HTMLElement;
            if (cardRef.current?.contains(target) || target.closest(`[data-player-card-trigger]`)) return;
            close();
        };
        const onKey = (e: KeyboardEvent) => e.key === `Escape` && close();
        document.addEventListener(`pointerdown`, onPointerDown);
        document.addEventListener(`keydown`, onKey);
        document.addEventListener(`scroll`, close, true);
        window.addEventListener(`resize`, close);
        return () => {
            document.removeEventListener(`pointerdown`, onPointerDown);
            document.removeEventListener(`keydown`, onKey);
            document.removeEventListener(`scroll`, close, true);
            window.removeEventListener(`resize`, close);
        };
    }, [card]);

    const member = useMemo(() => {
        if (!card) return null;
        const user = gameMembers(game).find((p: any) => p.id === card.userId);
        return user ? {user, isGm: user.id === game?.gm?.id} : null;
    }, [card, game]);

    const seat = card ? roster.find((entry) => entry.userId === card.userId) : undefined;

    return (
        <PlayerCardContext.Provider value={open}>
            {children}
            {card && member &&
              <div ref={cardRef} className="player-card popup-surface" style={{top: card.top, left: card.left}} role="dialog"
                   aria-label={`${member.user.name}'s profile`}>
                  <PlayerCardContent user={member.user} isGm={member.isGm} isYou={member.user.id === currentUserId}
                                     seat={seat} onViewSheet={onViewSheet && ((characterId, playerName) => {
                                         setCard(null); // the card closes, the sheet opens in the app's popup
                                         onViewSheet(characterId, playerName);
                                     })}/>
              </div>
            }
        </PlayerCardContext.Provider>
    );
}

export function PlayerCardContent({user, isGm, isYou, seat, onViewSheet}: {
    user: any, isGm: boolean, isYou: boolean, seat?: RosterEntry, onViewSheet?: ViewSheet
}) {
    const character = seat?.character;
    const hp = character?.hitPoints;
    const hpPercent = hp && hp.maximum > 0 ? Math.min(100, Math.max(0, (hp.current / hp.maximum) * 100)) : 0;
    const hpTone = hpPercent > 50 ? `ok` : hpPercent > 25 ? `low` : `critical`;

    return (
        <>
            <header className="player-card__player">
                <Avatar src={user.imageUrl} name={user.name} imageClassName="player-card__avatar"
                        fallbackClassName="player-card__avatar player-card__avatar--fallback"/>
                <div className="player-card__who">
                    <span className="player-card__name">{user.name}{isYou && <span className="player-card__you"> (you)</span>}</span>
                    <span className={`badge badge-sm ${isGm ? `badge-primary` : `badge-primary badge-outline`}`}>{isGm ? `Game Master` : `Player`}</span>
                </div>
            </header>

            {/* The player wraps their character */}
            <div className="player-card__character">
                {isGm
                    ? <p className="panel__hint">Runs this game.</p>
                    : !character
                        ? <p className="panel__hint">No character yet.</p>
                        : <>
                            <div className="player-card__character-name">{character.name}</div>
                            <div className="player-card__line">
                                {[character.lineage, character.className].filter(Boolean).join(` · `) || `—`}
                            </div>
                            <dl className="player-card__facts">
                                <div><dt>Level</dt><dd>{character.level || `—`}</dd></div>
                                <div className="player-card__hp">
                                    <dt>Health</dt>
                                    <dd>
                                        {hp ? <>{hp.current} / {hp.maximum}{hp.temporary > 0 && <span className="player-card__temp"> +{hp.temporary}</span>}</> : `—`}
                                    </dd>
                                </div>
                            </dl>
                            {hp && hp.maximum > 0 &&
                              <div className={`player-card__bar player-card__bar--${hpTone}`} role="meter" aria-label="Health"
                                   aria-valuemin={0} aria-valuemax={hp.maximum} aria-valuenow={hp.current}>
                                  <span style={{width: `${hpPercent}%`}}/>
                              </div>}
                            {onViewSheet &&
                              <button type="button" className={`${SUBTLE_BUTTON_XS} player-card__sheet`}
                                      onClick={() => onViewSheet(character.id, user.name)}>View sheet</button>}
                        </>}
            </div>

            {/* Someone else's: where you stand with them (fableUpdates2 task 96) */}
            {!isYou && <FriendRow key={user.id} userId={user.id} name={user.name}/>}
        </>
    );
}

// Under someone else's card (fableUpdates2 task 96): "Add friend", "Accept friend request", or where you stand, read
// when the card opens; a failed read offers "Add friend" (request_friend refuses what doesn't fit, in words). Task 97:
// "Message" first, from the start: your conversation with them, in a new tab, so the game stays open.
function FriendRow({userId, name}: { userId: string, name: string }) {
    const [state, setState] = useState<FriendState | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        let current = true;
        void supabaseFriends.get.with(userId).then((found) => {
            if (current) setState(found ?? `none`);
        });
        return () => {
            current = false;
        };
    }, [userId]);

    // After a refusal (things changed meanwhile), where you stand, read again
    const readAgain = async () => {
        const found = await supabaseFriends.get.with(userId);
        if (found) setState(found);
    };

    const add = async () => {
        setBusy(true);
        const result = await supabaseFriends.set.request(userId);
        setBusy(false);
        if (!result) return void readAgain();
        toast.success(result === `accepted` ? `You and ${name} are now friends.` : `Friend request sent to ${name}.`);
        setState(result === `accepted` ? `friends` : `sent`);
    };

    const accept = async () => {
        setBusy(true);
        const ok = await supabaseFriends.set.answer(userId, true);
        setBusy(false);
        if (!ok) return void readAgain();
        toast.success(`You and ${name} are now friends.`);
        setState(`friends`);
    };

    return (
        <div className="player-card__friend">
            <Link href={dirHref.messages.to(userId)} target="_blank" rel="noopener" className={SUBTLE_BUTTON_XS}>
                Message
            </Link>
            {state === `none` &&
              <button type="button" className={SUBTLE_BUTTON_XS} disabled={busy}
                      onClick={() => void add()}>Add friend</button>}
            {state === `toYou` &&
              <button type="button" className={SUBTLE_BUTTON_XS} disabled={busy}
                      onClick={() => void accept()}>Accept friend request</button>}
            {state === `sent` && <span className="panel__hint">Request sent.</span>}
            {state === `friends` && <span className="panel__hint">Friends.</span>}
        </div>
    );
}

// Clickable name / avatar / mention that opens a player's card. Without a provider (or a user id) it renders plain.
export function PlayerCardTrigger({userId, className, children}: { userId?: string | null, className?: string, children: ReactNode }) {
    const open = usePlayerCard();
    if (!open || !userId) return <span className={className}>{children}</span>;
    return (
        <button type="button" className={`player-card-trigger ${className ?? ``}`} data-player-card-trigger
                onClick={(e) => {
                    e.stopPropagation();
                    open(userId, e.currentTarget);
                }}>
            {children}
        </button>
    );
}
