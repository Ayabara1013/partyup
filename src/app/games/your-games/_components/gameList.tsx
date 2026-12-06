import {memo, ReactNode} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import toast from "react-hot-toast";
import {dirHref} from "@/lib/routing/directoy";
import {usePopupModal} from "@/app/(context)/popupModalContext";
import JoinRequestList from "@/app/games/your-games/_components/joinRequestList";
import {supabaseGame} from "@/lib/supabase/db/game";
import {SUBTLE_BUTTON} from "@/components/ui/buttonClasses";

// Below this many players a game shows its seat count as a warning
const MIN_PLAYERS = 2;

type MyGamesListProps = {
    type: `gm` | `player`;
    games: any[];
    loading: boolean;
    userId: string | undefined;
    updateGames: () => Promise<void>;
    action: ReactNode;
    empty: string;
};

export default function MyGamesList({type, games, loading, userId, updateGames, action, empty}: MyGamesListProps) {
    const title = type === `gm` ? `GM Games` : `Player Games`;

    return (
        <section className="panel games-dashboard__panel">
            <header className="panel__bar">
                <div className="panel__title">
                    <span className="panel__name">{title}</span>
                    {!loading && <span className="panel__desc">{games.length} {games.length === 1 ? `game` : `games`}</span>}
                </div>
                {action}
            </header>
            <div className="panel__body">
                {loading
                    ? <div className="panel__loading"><span className="loading loading-dots loading-md"/></div>
                    : games.length === 0
                        ? <p className="panel__hint panel__empty">{empty}</p>
                        : games.map((game) =>
                            <GameCard key={game.id} game={game} isGm={type === `gm`} userId={userId}
                                      updateGames={updateGames}/>)
                }
            </div>
        </section>
    )
}

type GameCardProps = {
    game: any;
    isGm: boolean;
    userId: string | undefined;
    updateGames: () => Promise<void>;
};

const GameCard = memo(function GameCard({game, isGm, userId, updateGames}: GameCardProps) {
    const players: any[] = game.players ?? [];
    const seats: number = game.maxPlayers;
    const countClass = players.length >= seats ? `game-card__count--full` : players.length < MIN_PLAYERS ? `game-card__count--short` : ``;

    return (
        <article className="game-card soft-card">
            <div className="game-card__top">
                <div className="game-card__info">
                    <span className="game-card__name game-tile__title">{game.name}</span>
                    <span className="badge badge-ghost badge-sm game-card__system">{game.system}</span>
                    {game.premade &&
                      <span className="badge badge-ghost badge-sm game-tile__premade" title={game.premade}><span className="game-tile__premade-text">{game.premade}</span></span>}
                    {!game.isPublic && <span className="badge badge-outline badge-sm">Private</span>}
                    <span className={`badge badge-sm ${game.started ? `badge-success badge-outline` : `badge-ghost`}`}>
                        {game.started ? `In progress` : `Not started`}
                    </span>
                    {!isGm && game.gm && <span className="game-card__gm">GM: {game.gm.name}</span>}
                </div>
                <GameActions game={game} isGm={isGm} updateGames={updateGames}/>
            </div>

            <div className="game-card__seats">
                <span className={`game-card__count game-tile__seat-count ${countClass}`}>{players.length} / {seats}</span>
                <SeatList players={players} seats={seats} userId={userId}/>
            </div>
        </article>
    )
});

function SeatList({players, seats, userId}: { players: any[], seats: number, userId: string | undefined }) {
    const openSeats = Math.max(seats - players.length, 0);

    return (
        <ul className="seat-list">
            {players.map((player, i) =>
                <li key={player.id}
                    className={`seat ${i >= seats ? `seat--over` : player.id === userId ? `seat--you` : `seat--filled`}`}>
                    {player.name}{player.id === userId ? ` (you)` : ``}
                </li>
            )}
            {/* An open seat reads "Empty", started or not; inviting is the card's "Invite" button (fableUpdates2 task 77) */}
            {Array.from({length: openSeats}, (_, i) =>
                <li key={`open-${i}`}><span className="seat seat--empty">Empty</span></li>
            )}
        </ul>
    )
}

function GameActions({game, isGm, updateGames}: { game: any, isGm: boolean, updateGames: () => Promise<void> }) {
    const {push} = useRouter();
    const {showModal, setTitle, setModalChildren} = usePopupModal();
    const requestCount: number = game.joinRequests?.length ?? 0;

    const startGame = async () => {
        if (!await supabaseGame.set.edit.startGame(game.id)) {
            toast.error(`${game.name} failed to start!`);
            return;
        }
        updateGames();
        push(dirHref.games.play(game.id));
    };

    const showJoinRequests = () => {
        setTitle(`Join requests`);
        // Fresh key per open, so the list never keeps another game's (or a stale) request state
        setModalChildren(<JoinRequestList key={`${game.id}-${Date.now()}`} game={game} onAccepted={updateGames}/>);
        showModal();
    };

    const copyInvite = async () => {
        await navigator.clipboard.writeText(dirHref.games.inviteLink(game.inviteCode));
        toast(`Copied invite link`);
    };


    return (
        <div className="game-card__actions">
            {/* "Join requests" on every GM game, started too; "Invite" on every card, GM's and players', full or not
                (fableUpdates2 task 77) */}
            {isGm &&
              <button className={SUBTLE_BUTTON} onClick={showJoinRequests} disabled={requestCount === 0}>
                Join requests
                {requestCount > 0 && <span className="badge badge-sm badge-primary">{requestCount}</span>}
              </button>
            }
            <button className={SUBTLE_BUTTON} onClick={copyInvite} title="Copy invite link">Invite</button>
            {isGm && <Link href={dirHref.games.edit(game.id)} className={SUBTLE_BUTTON}>Edit</Link>}
            {game.started
                ? <Link href={dirHref.games.play(game.id)} className="btn btn-sm btn-primary">Play</Link>
                : isGm && <button className="btn btn-sm btn-primary" onClick={startGame}>Start</button>}
        </div>
    )
}
