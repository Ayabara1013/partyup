import {useState} from "react";
import {PlayerCardTrigger} from "@/app/play/[gameId]/_components/player/playerCard";
import {supabaseInGame} from "@/lib/supabase/db/inGame";
import {TalkPrompt, timeLeftText} from "@/lib/assets/rollPrompts";
import {AskedHeading, AskedLines, playerName, PromptCardProps, promptPeople, PromptReveal, useDeadlineNow} from "@/app/play/[gameId]/_components/chat/message/prompt/promptCardParts";

type TalkPromptCardProps = PromptCardProps & {
    prompt: TalkPrompt;
    onAnswer: () => void;   // starts a reply to the prompt in the composer
};

// A reply or choice prompt's card. Reply (one player): "@P, your turn" and the GM's question; the asked player's Answer
// button starts a reply to the prompt in the composer, so it shows only while they may post in this chat (in Turn: the
// talking stick, which sending the prompt gave them; the GM may have taken it back). Choice: the question and its
// options; an asked player's option buttons post the option as a reply to the prompt, like the Roll button: in Turn
// without the stick, in Open only while not muted. Once answered: "Answered", or the pick (highlighted among the
// options). A choice to a group (task 28): a line per asked player with their pick, "Waiting" or "Time's up"; open: the
// first pick claims it. Time left and "Time's up" as for a roll prompt; the GM also sees the words this version doesn't
// use. Task 89: the reveal's line and the sender's Reveal buttons close the card (PromptReveal): a player's reply
// prompt hidden from the GM (task 88) is revealed to the GM or to everyone with the asked player's answers.
export default function TalkPromptCard(
    {prompt, state, messageId, channels, game, userId, isGm, canTalk, edited, deleted, sentAt, gmOnly, onAnswer}: TalkPromptCardProps
) {
    const {single, done, mine, myAnswer, claimer} = promptPeople(state, game, userId, deleted);
    const now = useDeadlineNow(done ? null : prompt.deadline);
    const [sending, setSending] = useState(false);
    const expired = prompt.deadline !== null && now >= prompt.deadline;
    const inOpen = channels.includes(`open`);
    const canPick = mine && myAnswer === undefined && !expired && (!inOpen || canTalk);

    const choose = async (option: string) => {
        if (sending || !userId || !canPick) return;
        setSending(true);
        await supabaseInGame.set.addMessage(game.id, option, userId, inOpen ? `open` : `turn`, null, messageId);
        setSending(false);
    };

    const name = single ? playerName(game, state.asked[0]) : ``;
    // The pick shown: one player's or the claimer's; on a group card the reader's own (each line shows the others)
    const pick = single ? state.answers.get(state.asked[0]) : claimer ? state.answers.get(claimer) : myAnswer;
    const muted = <span>You&apos;re muted in Open chat</span>;
    const waiting = mine
        ? (inOpen ? muted : <span>Waiting for the talking stick</span>)
        : <span>Waiting for {name}</span>;
    const time = prompt.deadline !== null
        ? <span className="msg__prompt-time">{timeLeftText(prompt.deadline, now)}</span> : null;

    return (
        <div className="msg__prompt" title={sentAt}>
            <div className="msg__prompt-ask">
                {single
                    ? <PlayerCardTrigger userId={state.asked[0]} className="mention">@{name}</PlayerCardTrigger>
                    : <AskedHeading state={state} game={game}/>}
                {prompt.verb === `reply` ? `, your turn` : `, choose`}
                {edited && <span className="msg__edited">(edited)</span>}
                {deleted && <span className="msg__tag msg__tag--deleted">DELETED</span>}
                {gmOnly}
            </div>
            {prompt.question && <div className="msg__prompt-question">{prompt.question}</div>}
            {prompt.verb === `choice` &&
              <div className="msg__prompt-options">
                  {prompt.options.map((option, i) => canPick
                      ? <button key={i} type="button" className="btn btn-outline btn-xs" disabled={sending}
                                onClick={() => choose(option)}>{option}</button>
                      : <span key={i} className={`msg__prompt-option ${option === pick ? `msg__prompt-option--picked` : ``}`}>
                          {option}
                      </span>)}
              </div>}
            {isGm && prompt.unused.length > 0 &&
              <div className="msg__prompt-unused">Not used yet: {prompt.unused.join(` `)}</div>}
            {single
                ? <div className="msg__prompt-status">
                    {done
                        ? <span className="msg__prompt-done">{pick ? `${name} chose ${pick}` : `Answered`}</span>
                        : expired
                            ? <span className="msg__prompt-over">Time&apos;s up</span>
                            : <>
                                {prompt.verb === `reply`
                                    ? (mine && canTalk
                                        ? <button type="button" className="btn btn-primary btn-xs" onClick={onAnswer}>Answer</button>
                                        : waiting)
                                    : !canPick && waiting}
                                {time}
                            </>}
                </div>
                : state.open
                    ? <div className="msg__prompt-status">
                        {claimer
                            ? <span className="msg__prompt-done">
                                <PlayerCardTrigger userId={claimer} className="msg__prompt-player-name">{playerName(game, claimer)}</PlayerCardTrigger>
                                {` chose ${pick}`}
                            </span>
                            : expired
                                ? <span className="msg__prompt-over">Time&apos;s up</span>
                                : <>
                                    {!canPick && (mine ? muted : <span>Anyone may choose</span>)}
                                    {time}
                                </>}
                    </div>
                    : <>
                        <AskedLines state={state} game={game} userId={userId} expired={expired}
                                    answerText={(answer) => `chose ${answer}`}
                                    action={canPick ? <span>Pick an option</span> : mine ? muted : <span>Waiting</span>}/>
                        {!done && !expired && time && <div className="msg__prompt-status">{time}</div>}
                    </>}
            <PromptReveal state={state} game={game} userId={userId} messageId={messageId} deleted={deleted}/>
        </div>
    );
}
