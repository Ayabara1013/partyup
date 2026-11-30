import {PlayerCardTrigger} from "@/app/games/play/[gameId]/(components)/player/playerCard";
import {AskedHeading, playerName, RollPromptCardProps} from "@/app/games/play/[gameId]/(components)/chat/message/prompt/promptCardParts";

// A passive check's card (fableUpdates2 task 32), on a GM-only row, so only the GM sees it: whom it asks (an open one:
// everyone seated), the check ("Passive Perception"), and a line per asked player with their value from the roster
// (D&D 5e the sheet's, Pathfinder 10 + Perception), or "no passive value yet" (no character, no value, or a passive
// other than Perception). Nothing is rolled, so there are no buttons or time limit.
export default function PassivePromptCard({prompt, state, game, isGm, edited, deleted, sentAt, gmOnly}: RollPromptCardProps) {
    const {target} = prompt;
    const single = target.kind === `char` || (target.kind === `players` && target.ids.length === 1);
    return (
        <div className="msg__prompt" title={sentAt}>
            <div className="msg__prompt-ask">
                {single
                    ? <PlayerCardTrigger userId={state.asked[0]} className="mention">@{playerName(game, state.asked[0])}</PlayerCardTrigger>
                    : target.kind === `open` ? <>Everyone</> : <AskedHeading state={state} game={game}/>}
                <>, <strong>{prompt.label}</strong></>
                {edited && <span className="msg__edited">(edited)</span>}
                {deleted && <span className="msg__tag msg__tag--deleted">DELETED</span>}
                {gmOnly}
            </div>
            {prompt.reason && <div className="msg__prompt-reason">“{prompt.reason}”</div>}
            {isGm && prompt.unused.length > 0 &&
              <div className="msg__prompt-unused">Not used yet: {prompt.unused.join(` `)}</div>}
            {state.asked.length === 0
                ? <div className="msg__prompt-status">
                    <span>{target.kind === `party` ? `No player has a living character` : `No players to ask`}</span>
                </div>
                : <ul className="msg__prompt-players">
                    {state.asked.map((id) => {
                        const value = state.passives?.get(id) ?? null;
                        return (
                            <li key={id} className="msg__prompt-player">
                                <PlayerCardTrigger userId={id} className="msg__prompt-player-name">{playerName(game, id)}</PlayerCardTrigger>
                                <span className="msg__prompt-done">{value ?? `no passive value yet`}</span>
                            </li>
                        );
                    })}
                </ul>}
        </div>
    );
}
