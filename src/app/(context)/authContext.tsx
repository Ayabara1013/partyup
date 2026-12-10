'use client'
import {User} from "@supabase/supabase-js";
import {createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState} from "react";
import {supabase} from "@/lib/supabase/client/client"
import {useRouter} from "next/navigation";
import {loginHref} from "@/lib/routing/nextPath";
import {pendingInvite} from "@/lib/routing/pendingInvite";
import {supabaseGame} from "@/lib/supabase/db/game";
import {CamelCase, objectToCamel} from "@/lib/util/camelSnake";
import {supabaseAccount} from "@/lib/supabase/db/account";
import toast from "react-hot-toast";

type CamelUser = CamelCase<User>
// The signed-in user's own profile row as the app shows it (public.user, fableUpdates2 task 91): the name everyone sees,
// which isn't the sign-in provider's that the session carries, and when they last changed it; and the picture everyone
// sees, set when the account was made (fableUpdates2 task 92: the session's follows whichever sign-in method was used
// last)
export type UserProfile = { name: string, nameChangedAt: string | null, imageUrl: string | null };
type AuthContextType = {
    user: CamelUser | null;
    // Null while it loads, while signed out, and when it couldn't be read
    profile: UserProfile | null;
    // Reads the profile again (after a rename on Settings, with the name saved: if the read fails, that name and the
    // time now are shown instead); resolves once it is read
    reloadProfile: (saved?: string) => Promise<void>;
    userLoading: boolean;
    gamesLoading: boolean;
    signOut: () => Promise<void>,
    gmGames: Array<any>,
    playerGames: Array<any>,
    updateGames: () => Promise<void>,
    // Goes up by one with each friend notification, and when the notifications come back after a break, so the Friends
    // page reads its lists again (fableUpdates2 task 96)
    friendsVersion: number,
};

const AuthManagerContext = createContext<AuthContextType | null>(null);

// Toast for each notification type: one text for everyone, or one for the GM and one for players that names the game
type gameToast = (name: string) => string;
const notificationToast: Record<string, { text?: string, gm?: gameToast, player?: gameToast }> = {
    game_created: {text: `Game Created successfully.`},
    join_request_created: {text: `Someone requested to join a game.`},
    game_joined_as_player: {text: `You have joined a game.`},
    player_joined: {text: `You accepted a player to your game.`},
    game_edited: {gm: (name) => `You updated: ${name}.`, player: (name) => `${name} has been updated.`},
    game_started: {gm: (name) => `You started: ${name}.`, player: (name) => `${name} has started.`},
    game_stopped: {gm: (name) => `You stopped: ${name}.`, player: (name) => `${name} has stopped.`},
    // The GM removed you (fableUpdates2 task 78); the lists reload and an open play page of that game sends you away
    player_removed: {player: (name) => `You were removed from ${name}.`},
};

// Friend notifications (fableUpdates2 task 96): a toast naming the other person (data.user_name); the game lists stay
const friendToast: Record<string, (name: string) => string> = {
    friend_request: (name) => `${name} sent you a friend request.`,
    friend_accepted: (name) => `${name} accepted your friend request.`,
};

// Whether the game lists already show what a notification reports, so it needs no refresh. `game_edited` can't be
// told from the lists (any field may have changed), so it always refreshes.
type ListGame = { started?: boolean, players?: { id: string }[], joinRequests?: { id: string }[] };
function listsShow(type: string, data: { userId?: string, requestUserId?: string },
                   gmGame: ListGame | undefined, playerGame: ListGame | undefined): boolean {
    switch (type) {
        case `game_created`:
            return !!gmGame;
        case `game_started`:
        case `game_stopped`: {
            const game = gmGame ?? playerGame;
            return !!game && game.started === (type === `game_started`);
        }
        case `game_joined_as_player`:
            return !!playerGame;
        case `player_joined`:
            return !!gmGame?.players?.some((p) => p?.id === data.userId);
        case `join_request_created`:
            return !!gmGame?.joinRequests?.some((u) => u?.id === data.requestUserId);
        default:
            return false;
    }
}

export function AuthManagerProvider({children}: { children: ReactNode }) {
    const router = useRouter();
    const [user, setUser] = useState<CamelUser | null>(null);
    const [userLoading, setUserLoading] = useState(true);
    const [gamesLoading, setGamesLoading] = useState(true);
    const [gmGames, setGmGames] = useState<Array<any>>([]);
    const [playerGames, setPlayerGames] = useState<Array<any>>([]);
    const [friendsVersion, setFriendsVersion] = useState(0);
    const userId = user?.id ?? null;
    const gamesRequest = useRef(0);
    // The profile as last read, with whose it is, so one read for someone else (signed out, then in as another user)
    // is never shown; an answer older than the newest read is dropped
    const [profileRow, setProfileRow] = useState<UserProfile & { userId: string } | null>(null);
    const profileRequest = useRef(0);
    const profile: UserProfile | null = profileRow && profileRow.userId === userId ? profileRow : null;

    // The lists as last loaded, for the notification handler: set together with the state, because the handler can
    // run before React renders again
    const gmGamesRef = useRef(gmGames);
    const playerGamesRef = useRef(playerGames);
    // The refresh that is running, if any; `again` asks it to go round once more when it finishes
    const refresh = useRef<{ promise: Promise<void>, again: boolean } | null>(null);

    // The listener also reports the initial session, so no separate getSession() call is needed
    useEffect(() => {
        const {data: listener} = supabase.auth.onAuthStateChange((_event, session) => {
            const next = objectToCamel(session)?.user ?? null;
            // Token refreshes and tab refocus re-send the same user: keep the old object so nothing re-renders
            setUser((prev) => prev && next && prev.id === next.id && prev.updatedAt === next.updatedAt ? prev : next);
            setUserLoading(false);
            if (!next) {
                gamesRequest.current++;
                refresh.current = null; // a running refresh doesn't go round again
                gmGamesRef.current = [];
                playerGamesRef.current = [];
                setGmGames([]);
                setPlayerGames([]);
                setGamesLoading(true);
            }
        });
        return () => listener.subscription.unsubscribe();
    }, []);

    // The signed-in user's profile (fableUpdates2 task 91): read when they sign in, and again after a rename. A failed
    // read keeps what was there, or after a rename shows the name saved, changed now.
    const reloadProfile = useCallback(async (saved?: string) => {
        if (!userId) return;
        const request = ++profileRequest.current;
        const row = await supabaseAccount.get.profile(userId);
        if (request !== profileRequest.current) return;
        if (row) setProfileRow({userId, name: row.name, nameChangedAt: row.nameChangedAt, imageUrl: row.imageUrl});
        // The picture as last read, when it was this user's
        else if (saved) setProfileRow((prev) => ({
            userId, name: saved, nameChangedAt: new Date().toISOString(),
            imageUrl: prev?.userId === userId ? prev.imageUrl : null,
        }));
    }, [userId]);

    useEffect(() => {
        void reloadProfile();
    }, [reloadProfile]);

    // One refresh: both lists in parallel; an answer older than the newest request is dropped
    const fetchGames = useCallback(async () => {
        if (!userId) return;
        const request = ++gamesRequest.current;
        const [newGmGame, newPlayerGame] = await Promise.all([
            supabaseGame.get.game.gm(userId),
            supabaseGame.get.game.player(userId),
        ]);
        if (request !== gamesRequest.current) return;
        gmGamesRef.current = newGmGame;
        playerGamesRef.current = newPlayerGame;
        setGmGames(newGmGame);
        setPlayerGames(newPlayerGame);
        setGamesLoading(false);
    }, [userId]);

    // One refresh at a time. A call during a refresh doesn't start another: it asks the running one to go round once
    // more and waits for that, so `await updateGames()` still means "the lists are at least as fresh as my call"
    const updateGames = useCallback((): Promise<void> => {
        if (refresh.current) {
            refresh.current.again = true;
            return refresh.current.promise;
        }
        const state = {promise: Promise.resolve(), again: false};
        state.promise = (async () => {
            try {
                do {
                    state.again = false;
                    await fetchGames();
                } while (state.again && refresh.current === state);
            } finally {
                if (refresh.current === state) refresh.current = null;
            }
        })();
        refresh.current = state;
        return state.promise;
    }, [fetchGames]);

    useEffect(() => {
        if (userLoading) return;

        if (!userId) {
            // Already on a sign-in page (/auth/login, /auth/error): the proxy put the right ?next= there
            if (window.location.pathname.startsWith(`/auth`)) return;
            // Signed out: send them to the login page
            pendingInvite.save(window.location.pathname);
            router.replace(loginHref(window.location.pathname + window.location.search));
            return;
        }

        // Signed in after opening an invite link while signed out: go back to that invite.
        // Anywhere other than the default landing page means the visitor already chose where to go.
        const invite = pendingInvite.take();
        const path = window.location.pathname;
        if (invite && (path === `/home` || path === `/`)) router.replace(invite);

        // Loading the user's games from the server; state is only set after the request resolves
        updateGames();
        // After a rejoin or a rebuild (fableUpdates2 task 38) the lists are loaded once again (the Friends page's too,
        // task 96): notifications sent while the channel was down are missed, and get no toast
        const notifications = supabaseAccount.live.notifications(userId, async (input: any) => {
            const payload = input[0];
            const friend = friendToast[payload.type];
            if (friend) {
                toast(friend(payload.data?.userName || `Someone`));
                setFriendsVersion((n) => n + 1);
                return;
            }
            const message = notificationToast[payload.type];
            if (!message) return;

            // A notification is a hint that something changed. Let a refresh that's already running finish, then look
            // at the lists: if they already show the change, this notification needs no refresh of its own.
            await refresh.current?.promise;
            const gmGame = gmGamesRef.current.find((g) => g.id === payload.data.gameId);
            const playerGame = playerGamesRef.current.find((g) => g.id === payload.data.gameId);
            const game = gmGame ?? playerGame;
            const text = message.text ?? (game && (gmGame ? message.gm : message.player)?.(game.name));
            if (text) toast(text);
            if (!listsShow(payload.type, payload.data, gmGame, playerGame)) updateGames();
        }, () => {
            void updateGames();
            setFriendsVersion((n) => n + 1);
        });
        return () => {
            notifications.close();
        };
    }, [userId, userLoading, updateGames, router]);

    const signOut = useCallback(async () => {
        await supabase.auth.signOut();
    }, []);

    const value = useMemo<AuthContextType>(() => ({
        user, profile, reloadProfile, userLoading, signOut, gmGames, playerGames, gamesLoading, updateGames,
        friendsVersion,
    }), [user, profile, reloadProfile, userLoading, signOut, gmGames, playerGames, gamesLoading, updateGames,
        friendsVersion]);

    return (
        <AuthManagerContext.Provider value={value}>
            {children}
        </AuthManagerContext.Provider>
    )
}

export function useAuthManager() {
    const context = useContext(AuthManagerContext);
    if (!context) {
        throw new Error('useAuthManager must be used within an AuthManagerProvider');
    }
    return context;
}