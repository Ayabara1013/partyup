import {supabaseInGame} from "@/lib/supabase/db/inGame";

// The player's Turn panel: who has the talking stick. A player the GM let move it (fableUpdates2 task 55) sees the
// players as buttons instead, the holder highlighted as in GM Tools: a click gives a player the stick, a click on the
// holder takes it back.
export default function PlayerSettingDisplay({game, settings, canMoveStick}: { game: any, settings: any, canMoveStick: boolean }) {
    const players: { id: string, name: string }[] = game.players ?? [];
    const holder = players.find((player) => settings.talkingStick === player.id);

    return (
        <section className='panel tool-row__element'>
            <header className='panel__bar'>
                <div className='panel__title'>
                    <span className='panel__name'>Turn</span>
                    <span className='panel__desc'>Talking stick</span>
                </div>
            </header>
            <div className='panel__body'>
                {canMoveStick
                    ? <>
                        <p className='panel__hint'>
                            {players.length === 0
                                ? `No players have joined yet.`
                                : `Click a player to give them the talking stick, or the holder to take it back`}
                        </p>
                        <div className='talking-stick__players'>
                            {players.map((player) => {
                                const hasTalkingStick = settings.talkingStick === player.id;
                                return (
                                    <button key={player.id} type="button" aria-pressed={hasTalkingStick}
                                            className={`btn btn-sm ${hasTalkingStick ? `btn-primary` : `btn-ghost subtle-button`}`}
                                            title={hasTalkingStick ? `Has the talking stick: click to take it back` : undefined}
                                            onClick={() => supabaseInGame.set.talkingStick(game.id, hasTalkingStick ? `` : player.id)}>
                                        {player.name}
                                    </button>
                                );
                            })}
                        </div>
                    </>
                    : holder
                        ? <div className='talking-stick'>
                            <span className='badge badge-primary badge-lg talking-stick__name'>{holder.name}</span>
                            <span className='panel__hint'>has the talking stick</span>
                        </div>
                        : <p className='panel__hint'>Nobody has the talking stick right now.</p>
                }
            </div>
        </section>
    )
}
