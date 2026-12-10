'use client';

import '@/styles/play/play.scss';
import toast from "react-hot-toast";
import {type ComponentProps, type ReactNode, use, useCallback, useEffect, useMemo, useRef, useState} from "react";
import dynamic from "next/dynamic";
import {useRouter} from "next/navigation";
import {useAuthManager} from "@/app/(context)/authContext";
import {usePopupModal} from "@/app/(context)/popupModalContext";

import {dirHref} from "@/lib/routing/directoy";
import {lsInGame} from "@/lib/util/localStorage";
import {supabaseInGame} from "@/lib/supabase/db/inGame";

import {ChatWindow} from "@/app/play/[gameId]/_components/chat/window/chatWindow";
import {useGameMessages} from "@/app/play/[gameId]/_components/chat/useGameMessages";
import GMTools from "@/app/play/[gameId]/_components/gmTools/gmTools";
import PlayerSettingDisplay from "@/app/play/[gameId]/_components/playerSettingsDisplay";
import GameHeader from "@/app/play/[gameId]/_components/gameHeader";
import ChatTools from "@/app/play/[gameId]/_components/chatTools/chatTools";
import type CharacterFormComponent from "@/app/play/[gameId]/_components/character/characterForm";
import type {CharacterSystem} from "@/app/play/[gameId]/_components/character/characterForm";
import type CharacterSheetViewComponent from "@/app/play/[gameId]/_components/character/characterSheetView";
import {useCharacterRoster} from "@/app/play/[gameId]/_components/character/useCharacterRoster";
import {PlayerCardProvider} from "@/app/play/[gameId]/_components/player/playerCard";
import {supabaseCharacter} from "@/lib/supabase/db/character";
import {type MemberLooks, supabaseAccount} from "@/lib/supabase/db/account";
import {classColour} from "@/lib/assets/classColours";
import type {CharacterSheet} from "@/lib/assets/classes/characterSheet";
import {readStory, STORY_OFF, storyNames, storyViews} from "@/lib/supabase/util/storyTags";
import {supabaseTags} from "@/lib/supabase/db/tags";
import {codeTags, treeTags} from "@/lib/assets/rollPrompts";
import type {TagNode} from "@/lib/assets/rollPrompts";
import {supabaseEmotes} from "@/lib/supabase/db/emotes";
import {supabaseEmoteSets} from "@/lib/supabase/db/emoteSets";
import type {EmoteSet} from "@/lib/supabase/db/emoteSets";
import {customReactionId, EMOTE_TOKEN_RE} from "@/lib/supabase/util/emotes";
import type {Emote} from "@/lib/supabase/util/emotes";
import {GameEmotesContext} from "@/app/play/[gameId]/_components/emotesContext";
import type {GameEmotes} from "@/app/play/[gameId]/_components/emotesContext";
import {LinkTrustProvider} from "@/app/play/[gameId]/_components/linkTrust";
import {MessageFilesProvider} from "@/app/play/[gameId]/_components/messageFiles";
import {LibraryCardsProvider} from "@/app/play/[gameId]/_components/libraryCards";

// Systems the character creator supports
const CHARACTER_SYSTEMS: CharacterSystem[] = [`dnd5e`, `pf2e`];

// What the popup shows while the character creator or the sheet downloads (fableUpdates2 task 53)
function PopupSpinner() {
    return <div className="panel__loading"><span className="loading loading-spinner loading-md"/></div>;
}

// The character creator is downloaded only when it is opened, or about to be (its button hovered or focused)
const loadCharacterForm = () => import("@/app/play/[gameId]/_components/character/characterForm");
const CharacterForm = dynamic<ComponentProps<typeof CharacterFormComponent>>(
    () => loadCharacterForm().catch(() => CreatorUnavailable), {ssr: false, loading: PopupSpinner});
const preloadCharacterForm = () => {
    loadCharacterForm().catch(() => {}); // opening the creator reports a failure
};

// A failed download: say so and close the popup instead of breaking the page
function CreatorUnavailable({onClose}: { onClose: () => void }) {
    useEffect(() => {
        toast.error(`Could not load the character creator. Check your connection and reload the page.`, {id: `creator-load`});
        onClose();
    }, [onClose]);
    return null;
}

// The read-only character sheet (fableUpdates2 task 41), downloaded the same way: when opened, or about to be
const loadCharacterSheetView = () => import("@/app/play/[gameId]/_components/character/characterSheetView");
const CharacterSheetView = dynamic<ComponentProps<typeof CharacterSheetViewComponent>>(
    () => loadCharacterSheetView().catch(() => SheetUnavailable), {ssr: false, loading: PopupSpinner});
const preloadCharacterSheetView = () => {
    loadCharacterSheetView().catch(() => {}); // opening the sheet reports a failure
};

function SheetUnavailable() {
    const {hideModal} = usePopupModal();
    useEffect(() => {
        toast.error(`Could not load the character sheet. Check your connection and reload the page.`, {id: `sheet-load`});
        hideModal();
    }, [hideModal]);
    return null;
}

// What the page puts in the app's popup (fableUpdates2 task 53): the creator or a sheet. It tells the page while it's
// there, so the page can take it out (a character created, the permission withdrawn, leaving the page) without
// touching another popup that has replaced it.
type PageContent = `creator` | `sheet`;

function InPopup({content, onShown, children}: {
    content: PageContent, onShown: (content: PageContent | null) => void, children: ReactNode
}) {
    useEffect(() => {
        onShown(content);
        return () => onShown(null);
    }, [content, onShown]);
    return <>{children}</>;
}

// A game's members as the game lists carry them (game.ts), with their chat colours (fableUpdates2 task 22) and names
type Member = { id: string, chatColor?: string | null, name?: string } | null | undefined;
type WithMembers = { gm?: Member, players?: Member[] };

// The members' chat colours and names, as one string to compare
const memberLooks = (game: WithMembers): string =>
    [game.gm, ...(game.players ?? [])].map((m) => `${m?.id}:${m?.chatColor ?? ``}:${m?.name ?? ``}`).join(`,`);

// The game with the given members' chat colours and names (fableUpdates2 tasks 75 and 91); nothing else changes
const withLooks = <T extends WithMembers>(game: T, looks: Map<string, MemberLooks>): T =>
    withReloadedLooks(game, {players: [...looks].map(([id, member]) => ({id, ...member}))});

// The members' ids, as one string: whose rows the colour channel listens to (fableUpdates2 task 75)
const memberIdList = (game: WithMembers): string =>
    [game.gm, ...(game.players ?? [])].flatMap((m) => m?.id ? [m.id] : []).join(`,`);

// The ids the page needs a name for that aren't among the members it loaded (fableUpdates2 task 78): the game's
// removed players (their old messages keep their names) and players seated since the page loaded. One sorted string.
const otherPeopleIds = (game: WithMembers & { removedPlayers?: string[] | null }, roster: { userId: string }[]): string => {
    const members = new Set(memberIdList(game).split(`,`));
    const ids = new Set([...(game.removedPlayers ?? []), ...roster.map((entry) => entry.userId)]);
    return [...ids].filter((id) => id && !members.has(id)).sort().join(`,`);
};

// The game with its members' chat colours and names (fableUpdates2 task 91) taken from a reloaded copy of it; nothing
// else changes. A reloaded member without a name keeps the one they had.
function withReloadedLooks<T extends WithMembers>(game: T, reloaded: WithMembers): T {
    const looks = new Map([reloaded.gm, ...(reloaded.players ?? [])].flatMap((m) => m ? [[m.id, m] as const] : []));
    const restyle = (m: Member): Member => {
        const fresh = m && looks.get(m.id);
        return m && fresh ? {...m, chatColor: fresh.chatColor ?? null, ...(fresh.name ? {name: fresh.name} : {})} : m;
    };
    return {...game, gm: restyle(game.gm), players: (game.players ?? []).map(restyle)};
}

// Reads a game's tag tree into state (fableUpdates2 tasks 33 and 36); the function returned drops a read still under way
// (an effect's cleanup). A failed read keeps what was there.
function readTagTree(gameId: string, set: (tree: { gameId: string, nodes: TagNode[] }) => void) {
    let current = true;
    void supabaseTags.get.tree(gameId).then((nodes) => {
        if (current && nodes) set({gameId, nodes});
    });
    return () => {
        current = false;
    };
}

// The same emotes, in the same order: a read that changed nothing keeps the list the chats already have
const sameEmotes = (a: Emote[], b: Emote[]) =>
    a.length === b.length && a.every((e, i) => e.id === b[i].id && e.name === b[i].name && e.url === b[i].url);
// The same emote sets (task 95), in the same order, with the same names and emotes
const sameSets = (a: EmoteSet[], b: EmoteSet[]) =>
    a.length === b.length
    && a.every((s, i) => s.id === b[i].id && s.name === b[i].name && sameEmotes(s.emotes, b[i].emotes));

// Reads a game's custom emotes into state (fableUpdates2 task 69), as readTagTree reads the tags: the function returned
// drops a read still under way, and a failed read keeps what was there. Task 95: with the sets on in the game and
// their emotes, read at the same time; a part that fails keeps what it had (no sets, the first time).
function readEmotes(gameId: string, set: (update: (prev: EmoteList | null) => EmoteList | null) => void) {
    let current = true;
    void Promise.all([supabaseEmotes.get.list(gameId), supabaseEmoteSets.get.forGame(gameId)]).then(([list, sets]) => {
        if (!current) return;
        set((prev) => {
            const before = prev?.gameId === gameId ? prev : null;
            const own = list ?? before?.list;
            if (!own) return prev;
            const next: EmoteList = {gameId, list: own, sets: sets ?? before?.sets ?? []};
            return before && sameEmotes(before.list, next.list) && sameSets(before.sets, next.sets) ? before : next;
        });
    });
    return () => {
        current = false;
    };
}

// list: the game's own emotes; sets: the sets on in it, with theirs (task 95)
type EmoteList = { gameId: string, list: Emote[], sets: EmoteSet[] };

type PageProps = {
    params: Promise<{
        gameId: string;
    }>;
};

export default function PlayPage({params}: PageProps) {
    const {push} = useRouter();
    const {gameId} = use(params);
    const {user, profile, userLoading, gmGames, playerGames, gamesLoading, updateGames} = useAuthManager();

    const [settings, setSettings] = useState({
        loaded: false,
        rollingStick: '',
        talkingStick: '',
        openMute: null,
        storyTags: STORY_OFF, // fableUpdates2 task 19
        playerUploads: false  // task 71: only the GM uploads files until they let players
    });
    // A failed settings fetch keeps the loading screen, with a retry instead of the spinner
    const [settingsFailed, setSettingsFailed] = useState(false);
    const [settingsAttempt, setSettingsAttempt] = useState(0);
    const [gameObject, setGameObject] = useState<any>(null);

    // The chat: loaded once the visitor is confirmed as the GM or a player of this game. Your own messages from the
    // composer show at once (send), with Retry and Discard when not sent (fableUpdates2 task 23). The saved copy is the
    // signed-in account's own (task 32).
    const {messages, messagesById, reload, send, retry, discard} = useGameMessages(gameId, user?.id ?? null, !!gameObject);
    // The GM's "Show deleted messages" switch (GM Tools): off each time the page opens, never on for a player
    const [showDeleted, setShowDeleted] = useState(false);

    // Characters: one living character per player; the GM sends dead ones to the grave and allows new ones
    const isGm = !!gameObject && gameObject.gmUid === user?.id;
    // only the GM's panel shows the graveyard; GM Tools reloads the roster after removing a player (task 78)
    const {roster, graveyard, refresh: refreshRoster} = useCharacterRoster(gameObject?.id, isGm);

    // The act or book and chapter names used so far, offered when the GM types one in GM Tools (fableUpdates2 task 19)
    const usedStoryNames = useMemo(() => isGm ? storyNames(messages) : null, [isGm, messages]);

    // The story tag view (fableUpdates2 task 59): each member picks an act, book or chapter on their own screen, and
    // every chat shows only its messages. Held here only, not saved. The entries come from the game's way and the names
    // in use, for everyone; the view is the entry with the picked key, so a key no longer listed (the GM changed the
    // way or the names) ends it. Read from the settings' text, so a settings change that leaves the story tags alone
    // keeps the same entries.
    const storyKey = JSON.stringify(settings.storyTags ?? null);
    const story = useMemo(() => readStory(JSON.parse(storyKey)), [storyKey]);
    const storyEntries = useMemo(() => storyViews(messages, story), [messages, story]);
    const [viewKey, setViewKey] = useState<string | null>(null);
    const storyView = useMemo(
        () => storyEntries.find((entry) => entry.key === viewKey) ?? null, [storyEntries, viewKey]);

    // The newest dice result that used a modifier (fableUpdates2 task 35): GM Tools' Modifiers list loads again when it
    // changes, as the roll function spent a use. Only the newest 300 messages are looked at.
    const modifierUse = useMemo(() => {
        if (!isGm) return null;
        for (let i = messages.length - 1; i >= Math.max(0, messages.length - 300); i--) {
            const m = messages[i];
            if (m.system && Array.isArray(m.log?.modifiers) && m.log.modifiers.length > 0) return m.id as string;
        }
        return null;
    }, [isGm, messages]);

    // The game's tag tree, read once per game (fableUpdates2 task 33); the tags in the code until it has loaded, or
    // when it can't be read. Read again after the GM changes a homebrew tag (tagLoads, task 36), and when a prompt names
    // a tag id the tree doesn't have (a tag the GM added after this page read it), so a player's page reads its prompt.
    // A rename or a retire reaches pages already open when they next read the tree.
    const gameSystem: string | undefined = gameObject?.system;
    const [tagTree, setTagTree] = useState<{ gameId: string, nodes: TagNode[] } | null>(null);
    const [tagLoads, setTagLoads] = useState(0);
    const reloadTags = useCallback(() => setTagLoads((n) => n + 1), []);
    const treeLoaded = !!tagTree && tagTree.gameId === gameObject?.id;
    const tags = useMemo(() => treeLoaded && tagTree
        ? treeTags(gameSystem, tagTree.nodes) : codeTags(gameSystem), [treeLoaded, tagTree, gameSystem]);
    // The prompts' tag ids the tree doesn't have, as one string: it changes only when a new one comes, so a tag that
    // still isn't there after a read is read for once
    const missingTagIds = useMemo(() => {
        if (!treeLoaded) return ``;
        const ids = new Set<string>();
        for (const m of messages) if (m.promptTagId && !tags.byId.has(m.promptTagId)) ids.add(m.promptTagId);
        return [...ids].sort().join(`,`);
    }, [treeLoaded, messages, tags]);
    useEffect(() => {
        if (!gameObject?.id) return;
        return readTagTree(gameObject.id, setTagTree);
    }, [gameObject?.id, gameSystem, tagLoads]);
    useEffect(() => {
        if (!gameObject?.id || !missingTagIds) return;
        return readTagTree(gameObject.id, setTagTree);
    }, [gameObject?.id, missingTagIds]);

    // The game's custom emotes (fableUpdates2 task 69) and, since task 95, its sets', read once per game, again when asked
    // (a picker opening, the GM's change), and when a message or a reaction names an emote the list doesn't have (one
    // added since this page read it). Not live: a deleted emote's picture stops loading and shows its :name: instead.
    const [emoteList, setEmoteList] = useState<EmoteList | null>(null);
    const [emoteLoads, setEmoteLoads] = useState(0);
    const reloadEmotes = useCallback(() => setEmoteLoads((n) => n + 1), []);
    const emotesLoaded = !!emoteList && emoteList.gameId === gameObject?.id;
    const gameEmotes = useMemo<GameEmotes>(() => {
        // The game's own first, then each set's (task 95), so a typed :name: takes the game's own
        const sets = emotesLoaded && emoteList ? emoteList.sets : [];
        const list = emotesLoaded && emoteList ? [...emoteList.list, ...sets.flatMap((set) => set.emotes)] : [];
        return {
            list, byId: new Map(list.map((emote) => [emote.id, emote])), sets, loaded: emotesLoaded,
            reload: reloadEmotes,
        };
    }, [emotesLoaded, emoteList, reloadEmotes]);
    // The emote ids messages and reactions name that the list doesn't have, as one string (as missingTagIds)
    const missingEmoteIds = useMemo(() => {
        if (!emotesLoaded) return ``;
        const ids = new Set<string>();
        const note = (id: string | undefined) => {
            if (id && !gameEmotes.byId.has(id)) ids.add(id);
        };
        for (const m of messages) {
            const text: string = m.messageText ?? ``;
            if (text.includes(`<:`)) for (const match of text.matchAll(EMOTE_TOKEN_RE)) note(match[2]);
            if (Array.isArray(m.reactions)) for (const r of m.reactions) note(customReactionId(String(r?.emoji ?? ``)));
        }
        return [...ids].sort().join(`,`);
    }, [emotesLoaded, messages, gameEmotes]);
    useEffect(() => {
        if (!gameObject?.id) return;
        return readEmotes(gameObject.id, setEmoteList);
    }, [gameObject?.id, emoteLoads]);
    useEffect(() => {
        if (!gameObject?.id || !missingEmoteIds) return;
        return readEmotes(gameObject.id, setEmoteList);
    }, [gameObject?.id, missingEmoteIds]);

    // The roster also tells the chats who @party and @char:Name ask in a GM's prompt (fableUpdates2 task 28)
    const chatWindowProps = {
        messages, messagesById, game: gameObject, settings, roster, userId: user?.id, send, retry, discard, tags,
        showDeleted: showDeleted && !!gameObject && gameObject.gmUid === user?.id,
        view: storyView, // the story tag view (task 59)
    };

    const mySeat = roster.find((entry) => entry.userId === user?.id);
    const canCreateCharacter = !!mySeat?.canCreateCharacter && !mySeat.character;
    const myCharacter = mySeat?.character ?? null;

    // The creator and the read-only sheet open in the app's popup (fableUpdates2 task 53), one at a time; inPopup: which
    // of them is in it now (InPopup reports it), if either
    const {showModal, hideModal, setTitle, setModalChildren} = usePopupModal();
    const inPopup = useRef<PageContent | null>(null);
    const setInPopup = useCallback((content: PageContent | null) => {
        inPopup.current = content;
    }, []);
    // Takes the page's creator or sheet (only the one named, if given) out of the popup and closes it
    const closePopup = useCallback((only?: PageContent) => {
        if (!inPopup.current || (only && inPopup.current !== only)) return;
        hideModal();
        setModalChildren(null);
    }, [hideModal, setModalChildren]);
    // The creator goes, with its draft, on Cancel, when a character is created and when the GM withdraws the
    // permission; closing the popup (✕, Escape, a click outside) leaves it there, and Create Character shows it again
    const closeCreator = useCallback(() => closePopup(`creator`), [closePopup]);
    useEffect(() => {
        if (!canCreateCharacter) closeCreator();
    }, [canCreateCharacter, closeCreator]);
    // Leaving the page takes them out too, so they don't stay in the popup over another page
    useEffect(() => () => closePopup(), [closePopup]);

    const createCharacter = async (sheet: CharacterSheet) => {
        if (!gameObject) return false;
        if (!await supabaseCharacter.set.create(gameObject.id, sheet)) return false;
        toast.success(`${sheet.name} is ready.`);
        closeCreator();
        // A user with no chat colour gets the class's (classColours.ts); a colour they have is never replaced. The game
        // lists carry the colours, so they are loaded again when one was given.
        const colour = classColour(sheet);
        if (colour && user && await supabaseAccount.set.defaultChatColor(user.id, colour)) void updateGames();
        return true;
    };

    // The user's own name (fableUpdates2 task 91): the profile's, else theirs among the members the page loaded, so a
    // profile not read yet never leaves a new sheet without its player's name
    const myName = (): string => profile?.name
        ?? [gameObject?.gm, ...(gameObject?.players ?? [])].find((m: Member) => m?.id === user?.id)?.name ?? ``;

    // The same key each time in this game, so a creator still in the popup keeps its draft
    const openCreator = () => {
        setTitle(`Create a character`);
        setModalChildren(
            <InPopup key={`creator:${gameObject.id}`} content={`creator`} onShown={setInPopup}>
                <CharacterForm system={gameObject.system} gameName={gameObject.name}
                               playerName={myName()} onClose={closeCreator} onSubmit={createCharacter}/>
            </InPopup>);
        showModal();
    };

    // A character's sheet, from Chat Tools or a player card (task 41): a new key each time, so it's read again; the
    // popup's title becomes the character's name once it's read. Its player and the GM may edit it there (task 79).
    const userId: string | undefined = user?.id;
    const openSheet = useCallback((characterId: string, playerName: string) => {
        setTitle(`Character sheet`);
        setModalChildren(
            <InPopup key={`sheet:${Date.now()}`} content={`sheet`} onShown={setInPopup}>
                <CharacterSheetView characterId={characterId} playerName={playerName} userId={userId} isGm={isGm}/>
            </InPopup>);
        showModal();
    }, [setTitle, setModalChildren, showModal, setInPopup, userId, isGm]);

    useEffect(() => {
        if (!userLoading && !gamesLoading) {
            if (userLoading) return;

            if (!user) return; // signed out: the auth context sends them to the login page

            if (gamesLoading) return;
            if (isPartOfGame(gmGames, gameId) || isPartOfGame(playerGames, gameId)) return;

            toast.error(`You are neither the GM nor a player of this game. Redirecting to your games.`);
            const t = setTimeout(() => push(dirHref.games.root), 1000);
            return () => clearTimeout(t);
        }
    }, [gmGames, playerGames, user, userLoading, gamesLoading]);

    // Keyed on the id: a new chat colour gives gameObject new members, which must not load the settings again
    const openGameId: string | undefined = gameObject?.id;
    useEffect(() => {
        if (openGameId) {
            let latest = true; // false once a retry (or leaving) replaces this attempt
            supabaseInGame.get.settings(openGameId).then(data => {
                if (!latest) return;
                if (data) {
                    setSettings(data);
                } else {
                    toast.error(`Could not load the game settings.`);
                    setSettingsFailed(true);
                }
            })
            // After a rejoin or a rebuild (fableUpdates2 task 38) the row is read again: changes meanwhile are missed
            const liveSettings = supabaseInGame.live.settings(openGameId, setSettings, () => {
                supabaseInGame.get.settings(openGameId).then((data) => {
                    if (latest && data) setSettings(data);
                });
            });

            return () => {
                latest = false;
                liveSettings.close();
            }
        }
    }, [openGameId, settingsAttempt])

    // The members' chat colours and names as they change (fableUpdates2 tasks 75 and 91): when one of them saves a new
    // colour or name, anywhere, their messages here show it at once. Keyed on the members' ids, so a change doesn't
    // open the channel again.
    const memberIds: string = gameObject ? memberIdList(gameObject) : ``;
    useEffect(() => {
        if (!openGameId || !memberIds) return;
        const liveLooks = supabaseAccount.live.colours(openGameId, memberIds.split(`,`), (looks) =>
            setGameObject((prev: WithMembers | null) => {
                if (!prev) return prev;
                const next = withLooks(prev, looks);
                return memberLooks(next) === memberLooks(prev) ? prev : next;
            }));
        return () => liveLooks.close();
    }, [openGameId, memberIds]);

    // People shown here who aren't among the members the page loaded (fableUpdates2 task 78): removed players and
    // players seated since. Read once per set of ids into gameObject.otherPeople, where findAuthor (messageUtil.ts)
    // looks after the members; later colour merges keep it. People read before are kept (a player seated since the
    // page loaded and then removed leaves the roster, and their messages keep their name).
    const otherIds: string = gameObject ? otherPeopleIds(gameObject, roster) : ``;
    useEffect(() => {
        if (!openGameId || !otherIds) return;
        let current = true;
        void supabaseAccount.get.people(otherIds.split(`,`)).then((people) => {
            if (current) setGameObject((prev: { id?: string, otherPeople?: { id: string }[] } | null) => {
                if (prev?.id !== openGameId) return prev;
                const known = new Map((prev.otherPeople ?? []).map((person) => [person.id, person]));
                people.forEach((person) => known.set(person.id, person));
                return {...prev, otherPeople: [...known.values()]};
            });
        });
        return () => {
            current = false;
        };
    }, [openGameId, otherIds]);

    const retrySettings = () => {
        setSettingsFailed(false);
        setSettingsAttempt((n) => n + 1);
    };


    useEffect(() => {
        if (settings.loaded && gameObject && user) {
            let oldSettings = lsInGame.get.settings(gameObject.id);
            if (oldSettings.talkingStick === user.id && settings.talkingStick !== user.id) toast(`It is no longer your turn.`)
            if (oldSettings.talkingStick !== user.id && settings.talkingStick === user.id) toast(`It is your turn.`)
            lsInGame.set.settings(gameObject.id, settings)
        }
    }, [settings]);

    function isPartOfGame(gameList: any[] | null, gameId: string) {
        const game = gameList?.find((g) => g.id === gameId);
        if (!game) return false;

        // The game stays as first loaded, except the members' chat colours and names: when a reloaded list changes one
        // (a colour saved, a class colour given, or a name changed, task 91), the open chat shows it without a reload
        setGameObject((prev: any) => {
            if (!prev) return game;
            const next = withReloadedLooks(prev, game);
            return memberLooks(next) === memberLooks(prev) ? prev : next;
        });
        return true;
    }

    return (
        <div className="play-page" data-page="play" data-role={gameObject ? (isGm ? `gm` : `player`) : undefined}>
            {settings.loaded ?
                <PlayerCardProvider game={gameObject} roster={roster} currentUserId={user?.id} onViewSheet={openSheet}>
                  <GameEmotesContext.Provider value={gameEmotes}>
                  {/* Whether this game's links open without the warning (fableUpdates2 task 67) */}
                  <LinkTrustProvider gameId={gameId} userId={user?.id}>
                  {/* The addresses of the files uploaded into messages (fableUpdates2 task 71) */}
                  <MessageFilesProvider gameId={gameId} userId={user?.id}>
                  {/* The GM library's cards in the chat, and GM Tools' "Show" (fableUpdates2 task 73) */}
                  <LibraryCardsProvider gameId={gameId} userId={user?.id}>
                    <div className="chat-row">
                        {/* The game's header panel over the Canon chat (fableUpdates2 task 42), with the GM's story tags
                            menu (task 44), and for everyone the story tag view while there is a tag to pick (task 59) */}
                        <div className="chat-row__canon">
                            <GameHeader name={gameObject.name} story={isGm ? {
                                gameId: gameObject.id, tags: readStory(settings.storyTags),
                                names: usedStoryNames ?? {top: [], chapter: []},
                            } : null} view={storyEntries.length > 0 ? {
                                entries: storyEntries, picked: storyView, onPick: setViewKey,
                            } : null}/>
                            <ChatWindow {...chatWindowProps} name={'canon'}/>
                        </div>
                        <ChatWindow {...chatWindowProps} name={'turn'}/>
                        <ChatWindow {...chatWindowProps} name={'open'}/>
                    </div>

                    <div className="tool-row">
                        {gameObject.gmUid === user?.id
                            ? <GMTools game={gameObject} settings={settings} roster={roster} graveyard={graveyard}
                                       showDeleted={showDeleted} onShowDeletedChange={setShowDeleted} tags={tags}
                                       modifierUse={modifierUse} tagNodes={treeLoaded ? tagTree?.nodes ?? null : null}
                                       onTagsChanged={reloadTags} onRosterChanged={refreshRoster} onViewSheet={openSheet}/>
                            : <PlayerSettingDisplay game={gameObject} settings={settings}
                                                    canMoveStick={!!mySeat?.permissions.includes(`talking_stick`)}/>
                        }
                        {/* Chat Tools (was Dev. Misc, fableUpdates2 task 52): Create Character and View Character for a
                            player, which open the creator and the sheet in the app's popup (task 53) */}
                        <ChatTools isGm={isGm} players={gameObject.players ?? []} userId={user?.id} reload={reload}
                                   create={!isGm && CHARACTER_SYSTEMS.includes(gameObject.system) && mySeat && !myCharacter
                                       ? {allowed: canCreateCharacter, open: openCreator, preload: preloadCharacterForm}
                                       : null}
                                   view={!isGm && myCharacter
                                       ? {open: () => openSheet(myCharacter.id, myName()),
                                          preload: preloadCharacterSheetView}
                                       : null}/>
                    </div>
                  </LibraryCardsProvider>
                  </MessageFilesProvider>
                  </LinkTrustProvider>
                  </GameEmotesContext.Provider>
                </PlayerCardProvider> :
                <div className="play-page__loading">
                    {settingsFailed
                        ? <button className={`btn btn-sm`} onClick={retrySettings}>Retry loading the game</button>
                        : <span className={`loading loading-infinity loading-lg`}/>}
                </div>
            }
        </div>
    )
}