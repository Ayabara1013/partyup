'use client';

import '@/styles/games/play/play.scss';
import toast from "react-hot-toast";
import {type ComponentProps, use, useCallback, useEffect, useMemo, useState} from "react";
import dynamic from "next/dynamic";
import {useRouter} from "next/navigation";
import {useAuthManager} from "@/app/(context)/authContext";
import {usePopupModal} from "@/app/(context)/popupModalContext";

import {dirHref} from "@/lib/routing/directoy";
import {lsInGame} from "@/lib/util/localStorage";
import {supabaseInGame} from "@/lib/supabase/db/inGame";

import {ChatWindow} from "@/app/games/play/[gameId]/(components)/chat/window/chatWindow";
import {useGameMessages} from "@/app/games/play/[gameId]/(components)/chat/useGameMessages";
import GMTools from "@/app/games/play/[gameId]/(components)/gmTools";
import PlayerSettingDisplay from "@/app/games/play/[gameId]/(components)/playerSettingsDisplay";
import GameHeader from "@/app/games/play/[gameId]/(components)/gameHeader";
import type CharacterFormComponent from "@/app/games/play/[gameId]/(components)/character/characterForm";
import type {CharacterSystem} from "@/app/games/play/[gameId]/(components)/character/characterForm";
import type CharacterSheetViewComponent from "@/app/games/play/[gameId]/(components)/character/characterSheetView";
import {useCharacterRoster} from "@/app/games/play/[gameId]/(components)/character/useCharacterRoster";
import {PlayerCardProvider} from "@/app/games/play/[gameId]/(components)/player/playerCard";
import {supabaseCharacter} from "@/lib/supabase/db/character";
import {supabaseAccount} from "@/lib/supabase/db/account";
import {classColour} from "@/lib/assets/classColours";
import ChatColourPicker from "@/components/ui/chatColourPicker";
import type {CharacterSheet} from "@/lib/assets/classes/characterSheet";
import {readStory, STORY_OFF, storyNames} from "@/lib/supabase/util/storyTags";
import {supabaseTags} from "@/lib/supabase/db/tags";
import {codeTags, treeTags} from "@/lib/assets/rollPrompts";
import type {TagNode} from "@/lib/assets/rollPrompts";

// Systems the character creator supports
const CHARACTER_SYSTEMS: CharacterSystem[] = [`dnd5e`, `pf2e`];

// The character creator is downloaded only when it is opened, or about to be (its button hovered or focused)
const loadCharacterForm = () => import("@/app/games/play/[gameId]/(components)/character/characterForm");
const CharacterForm = dynamic<ComponentProps<typeof CharacterFormComponent>>(
    () => loadCharacterForm().catch(() => CreatorUnavailable), {ssr: false});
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
const loadCharacterSheetView = () => import("@/app/games/play/[gameId]/(components)/character/characterSheetView");
const CharacterSheetView = dynamic<ComponentProps<typeof CharacterSheetViewComponent>>(
    () => loadCharacterSheetView().catch(() => SheetUnavailable), {ssr: false});
const preloadCharacterSheetView = () => {
    loadCharacterSheetView().catch(() => {}); // opening the sheet reports a failure
};

function SheetUnavailable({onClose}: { onClose: () => void }) {
    useEffect(() => {
        toast.error(`Could not load the character sheet. Check your connection and reload the page.`, {id: `sheet-load`});
        onClose();
    }, [onClose]);
    return null;
}

// A game's members as the game lists carry them (game.ts), with their chat colours (fableUpdates2 task 22)
type Member = { id: string, chatColor?: string | null } | null | undefined;
type WithMembers = { gm?: Member, players?: Member[] };

// The members' chat colours, as one string to compare
const memberColours = (game: WithMembers): string =>
    [game.gm, ...(game.players ?? [])].map((m) => `${m?.id}:${m?.chatColor ?? ``}`).join(`,`);

// The game with its members' chat colours taken from a reloaded copy of it; nothing else changes
function withReloadedColours<T extends WithMembers>(game: T, reloaded: WithMembers): T {
    const colours = new Map([reloaded.gm, ...(reloaded.players ?? [])].map((m) => [m?.id, m?.chatColor ?? null]));
    const recolour = (m: Member): Member => m && colours.has(m.id) ? {...m, chatColor: colours.get(m.id)} : m;
    return {...game, gm: recolour(game.gm), players: (game.players ?? []).map(recolour)};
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

type PageProps = {
    params: Promise<{
        gameId: string;
    }>;
};

export default function PlayPage({params}: PageProps) {
    const {push} = useRouter();
    const {gameId} = use(params);
    const {user, userLoading, gmGames, playerGames, gamesLoading, updateGames} = useAuthManager();
    const {showModal, hideModal, setTitle, setModalChildren} = usePopupModal();

    const [settings, setSettings] = useState({
        loaded: false,
        rollingStick: '',
        talkingStick: '',
        openMute: null,
        storyTags: STORY_OFF // fableUpdates2 task 19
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
    const {roster, graveyard} = useCharacterRoster(gameObject?.id, isGm); // only the GM's panel shows the graveyard

    // The act or book and chapter names used so far, offered when the GM types one in GM Tools (fableUpdates2 task 19)
    const usedStoryNames = useMemo(() => isGm ? storyNames(messages) : null, [isGm, messages]);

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

    // The roster also tells the chats who @party and @char:Name ask in a GM's prompt (fableUpdates2 task 28)
    const chatWindowProps = {
        messages, messagesById, game: gameObject, settings, roster, userId: user?.id, send, retry, discard, tags,
        showDeleted: showDeleted && !!gameObject && gameObject.gmUid === user?.id,
    };

    const [creatorOpen, setCreatorOpen] = useState(false);
    const mySeat = roster.find((entry) => entry.userId === user?.id);
    const canCreateCharacter = !!mySeat?.canCreateCharacter && !mySeat.character;
    const closeCreator = useCallback(() => setCreatorOpen(false), []);

    // The read-only sheet open over the Canon chat (fableUpdates2 task 41): whose, from Dev. Misc or a player card. It
    // and the creator share that spot, so opening one closes the other.
    const [sheetOpen, setSheetOpen] = useState<{ characterId: string, playerName: string } | null>(null);
    const closeSheet = useCallback(() => setSheetOpen(null), []);
    const openSheet = useCallback((characterId: string, playerName: string) => {
        setCreatorOpen(false);
        setSheetOpen({characterId, playerName});
    }, []);
    const myCharacter = mySeat?.character ?? null;

    // A player's chat colour (fableUpdates2 task 40): theirs from the game's members, which the reloaded game lists
    // recolour after a save (withReloadedColours); the picker opens in the shared popup, fresh each time, and Save closes it
    const myColour: string | null = (gameObject?.players ?? []).find((p: Member) => p?.id === user?.id)?.chatColor ?? null;
    const openColourPicker = () => {
        setTitle(`Your colour`);
        setModalChildren(<ChatColourPicker key={Date.now()} onSaved={hideModal}/>);
        showModal();
    };

    const createCharacter = async (sheet: CharacterSheet) => {
        if (!gameObject) return false;
        if (!await supabaseCharacter.set.create(gameObject.id, sheet)) return false;
        toast.success(`${sheet.name} is ready.`);
        setCreatorOpen(false);
        // A user with no chat colour gets the class's (classColours.ts); a colour they have is never replaced. The game
        // lists carry the colours, so they are loaded again when one was given.
        const colour = classColour(sheet);
        if (colour && user && await supabaseAccount.set.defaultChatColor(user.id, colour)) void updateGames();
        return true;
    };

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

        // The game stays as first loaded, except the members' chat colours: when a reloaded list changes one (a colour
        // saved, or a class colour given), the open chat is tinted again without a page reload
        setGameObject((prev: any) => {
            if (!prev) return game;
            const next = withReloadedColours(prev, game);
            return memberColours(next) === memberColours(prev) ? prev : next;
        });
        return true;
    }

    // Drops this game's cached chat log and re-downloads every message from the database
    async function clearLocalMessages() {
        await reload();
        toast.success(`Cleared local messages and reloaded chat.`);
    }

    return (
        <div className="play-page" data-page="play" data-role={gameObject ? (isGm ? `gm` : `player`) : undefined}>
            {settings.loaded ?
                <PlayerCardProvider game={gameObject} roster={roster} currentUserId={user?.id} onViewSheet={openSheet}>
                    <div className="chat-row">
                        {/* The game's header panel over the Canon chat (fableUpdates2 task 42), with the GM's story tags
                            menu (task 44) */}
                        <div className="chat-row__canon">
                            <GameHeader name={gameObject.name} story={isGm ? {
                                gameId: gameObject.id, tags: readStory(settings.storyTags),
                                names: usedStoryNames ?? {top: [], chapter: []},
                            } : null}/>
                            <ChatWindow {...chatWindowProps} name={'canon'}/>
                        </div>
                        <ChatWindow {...chatWindowProps} name={'turn'}/>
                        <ChatWindow {...chatWindowProps} name={'open'}/>

                        {/* Character creator: a popup over the Canon chat (nothing shows while it downloads) */}
                        {creatorOpen && canCreateCharacter &&
                          <CharacterForm system={gameObject.system} gameName={gameObject.name}
                                         playerName={user?.userMetadata?.name ?? ``}
                                         onClose={closeCreator} onSubmit={createCharacter}/>
                        }
                        {/* A character's sheet, read-only, in the same spot (fableUpdates2 task 41) */}
                        {sheetOpen &&
                          <CharacterSheetView key={sheetOpen.characterId} characterId={sheetOpen.characterId}
                                              playerName={sheetOpen.playerName} onClose={closeSheet}/>
                        }
                    </div>

                    <div className="tool-row">
                        {gameObject.gmUid === user?.id
                            ? <GMTools game={gameObject} settings={settings} roster={roster} graveyard={graveyard}
                                       showDeleted={showDeleted} onShowDeletedChange={setShowDeleted} tags={tags}
                                       modifierUse={modifierUse} tagNodes={treeLoaded ? tagTree?.nodes ?? null : null}
                                       onTagsChanged={reloadTags}/>
                            : <PlayerSettingDisplay game={gameObject} settings={settings}/>
                        }
                        <section className='panel tool-row__element'>
                            <header className='panel__bar'>
                                <div className='panel__title'>
                                    <span className='panel__name'>Dev. Misc</span>
                                    <span className='panel__desc'>Dev stuff</span>
                                </div>
                            </header>
                            <div className='panel__body panel__actions'>
                                {/* Small buttons; what each does is its title, shown on hover (fableUpdates2 task 39) */}
                                {/* Create Character: only once your seat has been read, and only while you have no
                                    living character (fableUpdates2 task 48) */}
                                {!isGm && CHARACTER_SYSTEMS.includes(gameObject.system) && mySeat && !myCharacter &&
                                  <button className="panel-action soft-card" disabled={!canCreateCharacter}
                                          onClick={() => {
                                              setSheetOpen(null);
                                              setCreatorOpen(true);
                                          }}
                                          onPointerEnter={canCreateCharacter ? preloadCharacterForm : undefined}
                                          onFocus={canCreateCharacter ? preloadCharacterForm : undefined}
                                          title={canCreateCharacter
                                              ? `Build your character sheet for this game.`
                                              : `Ask your GM to allow a new character.`}>
                                      <span className="panel-action__title">Create Character</span>
                                  </button>
                                }
                                {/* Your own character's sheet (fableUpdates2 task 41); anyone's from their player card */}
                                {!isGm && myCharacter &&
                                  <button className="panel-action soft-card" title="Your character's sheet."
                                          onClick={() => openSheet(myCharacter.id, user?.userMetadata?.name ?? ``)}
                                          onPointerEnter={preloadCharacterSheetView} onFocus={preloadCharacterSheetView}>
                                      <span className="panel-action__title">View Character</span>
                                  </button>
                                }
                                {/* A player's chat colour, also on the Settings page (fableUpdates2 task 22); the picker opens
                                    in a popup (task 40) */}
                                {!isGm &&
                                  <button className="panel-action soft-card" onClick={openColourPicker}
                                          title="Tints your messages in every game, for everyone.">
                                      <span className="panel-action__dot" style={{backgroundColor: myColour ?? undefined}}/>
                                      <span className="panel-action__title">Your Colour</span>
                                  </button>
                                }
                                <button className="panel-action soft-card" onClick={clearLocalMessages}
                                        title="Messages are cached in your browser. Clear them to re-download this game's chat.">
                                    <span className="panel-action__title">Clear Local Messages</span>
                                </button>
                            </div>
                        </section>
                    </div>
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