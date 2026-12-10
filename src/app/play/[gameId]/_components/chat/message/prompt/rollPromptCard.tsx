import {Fragment, ReactNode, useState} from "react";
import {PlayerCardTrigger} from "@/app/play/[gameId]/_components/player/playerCard";
import {supabaseInGame} from "@/lib/supabase/db/inGame";
import {capitalize} from "@/lib/util/strings";
import {
    attackFormula, CountedRoll, damageFormula, edgeLabel, forcedRollCommand, groupPasses, rollableWeapon, succeeded,
    timeLeftText
} from "@/lib/assets/rollPrompts";
import {AskedHeading, AskedLines, playerName, promptPeople, PromptReveal, RollPromptCardProps, useDeadlineNow} from "@/app/play/[gameId]/_components/chat/message/prompt/promptCardParts";

// A forced answer's words (fableUpdates2 task 31): the GM rolled for the player, "late" after the time limit
const forcedWords = (answer: string | undefined) =>
    answer?.startsWith(`forced`) ? ` by the GM [@forced]${answer === `forced late` ? ` (late)` : ``}` : ``;

// A roll prompt's card: whom it asks for what, its tag path (the prompt's identifier) and the reason; for the GM only,
// the tokens this version doesn't act on yet (they can include a DC meant to stay hidden, so players never see them).
// An asked player gets a Roll button while they haven't rolled and it is in time: it sends "/roll <formula>" as a reply
// to the prompt (which ties the roll to its tag). A prompt in Turn is answered in Turn, without the talking stick (the
// database doesn't check it). A prompt in Open is answered in Open, and only while the player may post there: muted,
// they read "You're muted in Open chat" instead (an Open message is only drawn in the Open chat, so canTalk is that
// mute). One player: everyone else reads whom it waits for. A group (task 28): a line per asked player with "Rolled",
// "Waiting" or "Time's up". Open: any seated player may roll until someone has, then "Rolled by P". The time left counts
// down on each reader's clock; once over, whoever hasn't rolled reads "Time's up" and has no button. Task 31: a roll the
// GM made for a player reads "Rolled for P by the GM [@forced]" (a line: "Rolled by the GM [@forced]"), with "(late)"
// after the time limit; on_timeout=gm reads "Time's up: GM to decide".
// Task 37, an attack: "@P, attack with Longsword"; without a weapon, the reader's own weapons are their action, a button
// each rolling that weapon's attack. Once a player's attack roll has its result without an error, they get "Roll
// damage" (in Open only while not muted), sending "/roll [Longsword damage]" in reply to that result; after a forced
// attack the GM's card also has "Roll damage for P" ("Roll damage" on a line), rolling it for P. Then "Rolled, damage
// rolled". Damage has no time limit; a deleted card has no buttons.
// Task 29: everyone reads the args the prompt uses under its tag ("DC 15 · +2 · 3 rolls · Group"). With repeat= the Roll
// button rolls that many times. After "Rolled": with a DC (D&D 5e, Pathfinder) each roll's total and outcome ("Rolled:
// 12 Failure, 17 Success"); with repeats and no DC, or in another system, the totals; a result with an error reads
// "couldn't roll", one not in yet "…". A group card with `group` reads "Group passes: 2 of 3 succeeded" (or fails) once
// every asked player has a result or the time is up; no roll or an error counts as not succeeding.
// Task 32: the args also read "Blind" or "Secret"; a hidden DC reads "DC hidden" for players and "DC 15 (hidden)" for
// the GM (the DC from their note), and only the GM gets outcomes and the group's verdict by it. A blind roll's result
// reaches only the GM, so players read "Rolled" without totals. A GM-only card has the "GM ONLY" tag. Task 85: a
// player's blind prompt's results reach the GM and its prompter, who also reads the totals. Task 89: once its sender
// reveals it to everyone, every reader gets a blind prompt's totals and a hidden DC ("DC 15 (revealed)") with the
// outcomes by it; the reveal's line and the sender's Reveal buttons close the card (PromptReveal).
export default function RollPromptCard(
    {prompt, state, messageId, channels, game, userId, isGm, canTalk, edited, deleted, sentAt, gmOnly}: RollPromptCardProps
) {
    const {single, done, mine, myAnswer, claimer} = promptPeople(state, game, userId, deleted);
    const now = useDeadlineNow(done ? null : prompt.deadline);
    const [sending, setSending] = useState(false);
    const expired = prompt.deadline !== null && now >= prompt.deadline;
    const inOpen = channels.includes(`open`);
    const canRoll = mine && myAnswer === undefined && (!inOpen || canTalk);
    const attack = prompt.attack ?? null;

    // Posts a roll as the reader, in reply to the prompt, or (an attack's damage) to the attack's result; times: one
    // after another (repeat=, task 29), stopping at one that wasn't sent
    const post = async (text: string, replyTo: string, times = 1) => {
        if (sending || !userId) return;
        setSending(true);
        for (let i = 0; i < times; i++) {
            const sent = await supabaseInGame.set.addMessage(game.id, text, userId, inOpen ? `open` : `turn`, null, replyTo);
            if (!sent) break;
        }
        setSending(false);
    };
    const roll = (formula: string) => {
        if (canRoll) void post(`/roll ${formula}`, messageId, attack ? 1 : prompt.repeat);
    };

    const name = single ? playerName(game, state.asked[0]) : ``;
    // An attack without a weapon: the reader's weapons to pick from (task 37)
    const weapons = state.weapons === undefined ? undefined : state.weapons?.filter(rollableWeapon) ?? null;
    const picker = !attack ? null
        : weapons === undefined ? <span>Reading weapons…</span>
            : weapons === null ? <span>You have no character in this game</span>
                : weapons.length === 0 ? <span>No weapons on your character</span>
                    : <div className="msg__prompt-options">
                        {weapons.map((weapon) =>
                            <button key={weapon} type="button" className="btn btn-outline btn-xs" disabled={sending}
                                    onClick={() => roll(attackFormula(weapon, attack.edge))}>{weapon}</button>)}
                    </div>;
    // The reader's own action while they may still roll: the button (or the weapons), or why not
    const action = !canRoll
        ? <span>You&apos;re muted in Open chat</span>
        : attack && attack.weapon === null
            ? picker
            : <button type="button" className="btn btn-primary btn-xs" onClick={() => roll(prompt.formula)} disabled={sending}>Roll</button>;

    // An attack's damage for a player (task 37): ", damage rolled" once rolled; before that, after a result without an
    // error, the reader's button: the player's own, or the GM's after a forced attack (line: on a group card's line)
    const attackOf = (playerId: string | null) => playerId ? state.attacks?.get(playerId) : undefined;
    const damageDone = (playerId: string | null) => attackOf(playerId)?.damage ? `, damage rolled` : ``;
    const damageButton = (playerId: string | null, line: boolean): ReactNode => {
        const hit = attackOf(playerId);
        if (!playerId || !hit || !hit.weapon || !hit.result || hit.failed || hit.damage || deleted) return null;
        const damage = damageFormula(hit.weapon);
        const result = hit.result;
        if (playerId === userId && (!inOpen || canTalk)) {
            return <button type="button" className="btn btn-primary btn-xs" disabled={sending}
                           onClick={() => post(`/roll ${damage}`, result)}>Roll damage</button>;
        }
        if (isGm && hit.forced) {
            return <button type="button" className="btn btn-primary btn-xs" disabled={sending}
                           onClick={() => post(forcedRollCommand(damage, playerId), result)}>
                {line ? `Roll damage` : `Roll damage for ${playerName(game, playerId)}`}
            </button>;
        }
        return null;
    };
    // The player a single or open card's answer is from
    const answerer = single ? state.asked[0] : claimer;
    const time = prompt.deadline !== null
        ? <span className="msg__prompt-time">{timeLeftText(prompt.deadline, now)}</span> : null;
    const overText = prompt.onTimeout === `gm` ? `Time's up: GM to decide` : `Time's up`;
    // The one answer of a single or open card (task 31: forced or not)
    const onlyAnswer = single ? state.answers.get(state.asked[0]) : claimer ? state.answers.get(claimer) : undefined;

    // Task 29: the args the prompt uses; a player's rolls after "Rolled" (with a DC or repeats); the group's verdict.
    // Task 32: the DC is the text's, else the GM's hidden-DC note's (only the GM has it); a blind roll's results only
    // reach the GM, and a player's prompter (task 85). Task 89: revealed to everyone, both reach every reader.
    const dc = prompt.dc ?? state.hiddenDc ?? null;
    const shown = state.revealed?.to === `everyone`;
    const dcArg = prompt.hiddenDc
        ? (dc === null || !(isGm || shown) ? `DC hidden` : `DC ${dc} (${shown ? `revealed` : `hidden`})`)
        : dc !== null && `DC ${dc}`;
    const seesResults = isGm || shown || prompt.visibility !== `blind` || (!!userId && userId === state.by);
    const args = [prompt.visibility === `blind` && `Blind`, prompt.visibility === `secret` && `Secret`, dcArg, prompt.mod,
        prompt.repeat > 1 && `${prompt.repeat} rolls`, prompt.group && `Group`].filter((arg): arg is string => !!arg);
    const rollText = (r: CountedRoll): ReactNode => r.failed ? `couldn't roll`
        : r.result === null || r.total === null ? `…`
            : r.outcome
                ? <span className={`msg__prompt-outcome msg__prompt-outcome--${r.outcome.replace(` `, `-`)}`}>
                    {r.total} {capitalize(r.outcome)}
                </span>
                : `${r.total}`;
    const rollsText = (playerId: string | null): ReactNode => {
        const rolls = playerId ? state.rolls?.get(playerId) ?? [] : [];
        if (!seesResults || rolls.length === 0 || (dc === null && prompt.repeat <= 1)) return null;
        return <>: {rolls.map((r, i) => <Fragment key={i}>{i > 0 && `, `}{rollText(r)}</Fragment>)}</>;
    };
    const verdict = (() => {
        if (!prompt.group || state.asked.length === 0 || dc === null || !seesResults) return null;
        const firstRolls = state.asked.map((id) => state.rolls?.get(id)?.[0]);
        // Settled: each asked player's roll has its result, or the time is up for one who hasn't rolled
        if (!firstRolls.every((r) => r ? r.result !== null : expired)) return null;
        const successes = firstRolls.filter((r) => succeeded(r?.outcome ?? null)).length;
        const passes = groupPasses(successes, state.asked.length);
        return <div className="msg__prompt-status">
            <span className={`msg__prompt-outcome msg__prompt-outcome--${passes ? `success` : `failure`}`}>
                Group {passes ? `passes` : `fails`}: {successes} of {state.asked.length} succeeded
            </span>
        </div>;
    })();

    return (
        <div className="msg__prompt" title={sentAt}>
            <div className="msg__prompt-ask">
                {single
                    ? <PlayerCardTrigger userId={state.asked[0]} className="mention">@{name}</PlayerCardTrigger>
                    : <AskedHeading state={state} game={game}/>}
                {attack
                    ? <>, attack{attack.weapon && <> with <strong>{attack.weapon}</strong></>}{edgeLabel(attack.edge)}</>
                    : <>, roll <strong>{prompt.label}</strong></>}
                {edited && <span className="msg__edited">(edited)</span>}
                {deleted && <span className="msg__tag msg__tag--deleted">DELETED</span>}
                {gmOnly}
            </div>
            {prompt.tag !== prompt.label && <div className="msg__prompt-tag">{prompt.tag}</div>}
            {prompt.reason && <div className="msg__prompt-reason">“{prompt.reason}”</div>}
            {args.length > 0 && <div className="msg__prompt-args">{args.join(` · `)}</div>}
            {isGm && prompt.unused.length > 0 &&
              <div className="msg__prompt-unused">Not used yet: {prompt.unused.join(` `)}</div>}
            {single || state.open
                ? <div className="msg__prompt-status">
                    {done
                        ? <>
                            <span className="msg__prompt-done">
                                {claimer
                                    ? forcedWords(onlyAnswer)
                                        ? <>Rolled for <PlayerCardTrigger userId={claimer} className="msg__prompt-player-name">{playerName(game, claimer)}</PlayerCardTrigger>{forcedWords(onlyAnswer)}</>
                                        : <>Rolled by <PlayerCardTrigger userId={claimer} className="msg__prompt-player-name">{playerName(game, claimer)}</PlayerCardTrigger></>
                                    : forcedWords(onlyAnswer) ? `Rolled for ${name}${forcedWords(onlyAnswer)}` : `Rolled`}
                                {rollsText(answerer)}
                                {damageDone(answerer)}
                            </span>
                            {damageButton(answerer, false)}
                        </>
                        : expired
                            ? <span className="msg__prompt-over">{overText}</span>
                            : <>
                                {mine ? action : <span>{single ? `Waiting for ${name}` : `Anyone may roll`}</span>}
                                {time}
                            </>}
                </div>
                : <>
                    <AskedLines state={state} game={game} userId={userId} expired={expired}
                                answerText={(answer, playerId) => {
                                    const button = damageButton(playerId, true);
                                    return <>{`Rolled${forcedWords(answer)}`}{rollsText(playerId)}{damageDone(playerId)}{button && <> {button}</>}</>;
                                }} overText={overText}
                                action={mine ? action : <span>Waiting</span>}/>
                    {!done && !expired && time && <div className="msg__prompt-status">{time}</div>}
                    {verdict}
                </>}
            <PromptReveal state={state} game={game} userId={userId} messageId={messageId} deleted={deleted}/>
        </div>
    );
}
