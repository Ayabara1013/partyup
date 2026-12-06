import {Fragment, ReactNode, useEffect, useState} from "react";
import {PlayerCardTrigger} from "@/app/play/[gameId]/_components/player/playerCard";
import {findAuthor} from "@/app/play/[gameId]/_components/chat/message/messageUtil";
import {DAY, HOUR, MINUTE, PromptState, RollPrompt} from "@/lib/assets/rollPrompts";

// What the prompt cards share (rollPromptCard.tsx, passivePromptCard.tsx, talkPromptCard.tsx): their props, a player's
// name, whom a card asks and its line per asked player, and the countdown

export type PromptCardProps = {
    state: PromptState; // whom the prompt asks and their answers (chatWindow.tsx)
    messageId: string;
    channels: string[];
    game: { id: string, players?: { id: string }[] };
    userId: string | undefined;
    isGm: boolean;   // the reader is the game's GM
    canTalk: boolean; // the reader may post in the chat drawing the card (in Open: not muted by the GM)
    edited: boolean;
    deleted: boolean;
    sentAt: string; // the message's time, for the tooltip
    gmOnly: ReactNode; // the "GM ONLY" tag on a GM-only row (task 32), else null
};

export type RollPromptCardProps = PromptCardProps & { prompt: RollPrompt };

export const playerName = (game: unknown, id: string) => findAuthor(game, id)?.name ?? `Unknown player`;

// What a card needs to know about its prompt's players and the reader (fableUpdates2 task 28). single: one picked
// player or a @char: (the card reads as it did before groups: "@P, roll Stealth"); otherwise a line per asked player,
// or an open prompt. done: every asked player answered (open: someone claimed it), so no countdown runs. mine: the
// reader is asked (open: any seated player but a player prompter (task 85) while nobody has claimed it; never the GM);
// myAnswer: theirs, if any.
export function promptPeople(state: PromptState, game: PromptCardProps[`game`], userId: string | undefined, deleted: boolean) {
    const {target} = state.prompt;
    const single = target.kind === `char` || (target.kind === `players` && target.ids.length === 1);
    const done = state.open ? state.answers.size > 0 : state.asked.every((id) => state.answers.has(id));
    const seated = !!userId && (game.players ?? []).some((player) => player.id === userId);
    const mine = !!userId && !deleted
        && (state.open ? seated && userId !== state.by && state.answers.size === 0 : state.asked.includes(userId));
    const claimer = state.open ? [...state.answers.keys()][0] ?? null : null;
    return {single, done, mine, myAnswer: userId ? state.answers.get(userId) : undefined, claimer};
}

// Whom a group card names: "The party", "Everyone", "Anyone", or the picked players
export function AskedHeading({state, game}: { state: PromptState, game: unknown }) {
    const {kind} = state.prompt.target;
    if (kind === `party`) return <>The party</>;
    if (kind === `all`) return <>Everyone</>;
    if (state.open) return <>Anyone</>;
    return <>{state.asked.map((id, i) =>
        <Fragment key={id}>
            {i > 0 && `, `}
            <PlayerCardTrigger userId={id} className="mention">@{playerName(game, id)}</PlayerCardTrigger>
        </Fragment>)}</>;
}

// A group card's line per asked player: their name, then their answer (answerText gets the player too: an attack's
// damage, task 37), "Time's up" (or overText), the reader's own action (on their line), or "Waiting"
export function AskedLines({state, game, userId, expired, answerText, action, overText = `Time's up`}: {
    state: PromptState, game: unknown, userId: string | undefined, expired: boolean,
    answerText: (answer: string, playerId: string) => ReactNode, action: ReactNode, overText?: string,
}) {
    if (state.asked.length === 0) {
        return <div className="msg__prompt-status">
            <span>{state.prompt.target.kind === `party` ? `No player has a living character` : `No players to ask`}</span>
        </div>;
    }
    return (
        <ul className="msg__prompt-players">
            {state.asked.map((id) => {
                const answer = state.answers.get(id);
                return (
                    <li key={id} className="msg__prompt-player">
                        <PlayerCardTrigger userId={id} className="msg__prompt-player-name">{playerName(game, id)}</PlayerCardTrigger>
                        {answer !== undefined
                            ? <span className="msg__prompt-done">{answerText(answer, id)}</span>
                            : expired
                                ? <span className="msg__prompt-over">{overText}</span>
                                : id === userId ? action : <span>Waiting</span>}
                    </li>
                );
            })}
        </ul>
    );
}

// The time for a countdown to a deadline (ms). It redraws when the minute shown changes in the last hour, when the
// last hour starts (checked at least daily) and at the end, and right away when the drawn time is a minute or more
// old (the card was answered, then its answer deleted). Nothing runs without a deadline.
export function useDeadlineNow(deadline: number | null) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (deadline === null) return;
        const current = Date.now();
        const left = deadline - current;
        if (left <= 0 && now >= deadline) return; // over, and drawn as over
        const stale = left <= 0 || current - now >= MINUTE;
        const wait = stale ? 0 : left > HOUR ? Math.min(left - HOUR, DAY) : (left % MINUTE || MINUTE);
        const timer = setTimeout(() => setNow(Date.now()), wait + 20);
        return () => clearTimeout(timer);
    }, [deadline, now]);
    return now;
}
