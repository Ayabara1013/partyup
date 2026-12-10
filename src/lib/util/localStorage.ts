import type {StoryTags} from "@/lib/supabase/util/storyTags";

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

export type ChatChannel = `canon` | `turn` | `open`;

export type CachedMessage = {
    id: string;
    channel: ChatChannel[];
    createdAt: string;
    updatedAt: string;
    gmHiddenUntil?: string | null; // a player's prompt hidden from the GM until then, and its replies (task 88)
    revealedTo?: `gm` | `everyone` | null; // a prompt its sender revealed, and when (task 89; set only by reveal_prompt)
    revealedAt?: string | null;
    [key: string]: any;
};

export type GameSettings = {
    loaded: boolean;
    rollingStick: any;
    talkingStick: string;
    openMute?: any;
    storyTags?: StoryTags; // fableUpdates2 task 19
};

// v3: only the fields the chat UI reads are saved; v4: saved as {cursor, messages} so the sync cursor is written
// together with the messages it covers; v5: one copy per account and game (fableUpdates2 task 32: the GM's copy holds
// GM-only rows, which another account signing in on the same browser must not load). Older versions are dropped by
// lsInGame.clear.legacy.
const CHAT_LOG_VERSION = 5;

// A game's saved chat: the messages plus the sync cursor (newest updatedAt among fetched rows) they are complete up to
export type SavedChat = {
    cursor: string | null;
    messages: CachedMessage[];
};

const keys = {
    chatLog: (gid: string, uid: string) => `${uid}-${gid}-chatLog-v${CHAT_LOG_VERSION}`,
    settings: (gid: string) => `${gid}-settings`,
};

const hasStorage = () => typeof window !== `undefined` && !!window.localStorage;


function read<T>(key: string, fallback: T): T {
    if (!hasStorage()) return fallback;
    try {
        const raw = localStorage.getItem(key);
        return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
        localStorage.removeItem(key); // corrupt entry, drop it
        return fallback;
    }
}

function write(key: string, value: Json | unknown) {
    if (!hasStorage() || value === undefined) return;
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
        console.warn(`localStorage write failed for ${key}`, e); // quota exceeded / private mode
    }
}

function remove(key: string) {
    if (hasStorage()) localStorage.removeItem(key);
}

function normalizeMessage(m: any): CachedMessage {
    return {...m, channel: Array.isArray(m.channel) ? m.channel : [m.channel]};
}

// The fields the chat keeps (the same columns as MESSAGE_COLUMNS in inGame.ts). Messages are kept with only
// these, in memory (useGameMessages) and in the saved copy.
const SAVED_MESSAGE_FIELDS = [`id`, `channel`, `createdAt`, `updatedAt`, `editedAt`, `playerId`, `system`,
    `messageText`, `log`, `deleted`, `isPinned`, `replyTo`, `locked`, `tags`, `promptTagId`, `visibleTo`,
    `reactions`, `gmHiddenUntil`, `revealedTo`, `revealedAt`] as const; // reactions: fableUpdates2 task 60 (a copy
                                            // saved before reads as none); gmHiddenUntil: task 88 (none before it);
                                            // revealedTo, revealedAt: task 89 (the same)

export function slimMessage(message: CachedMessage): CachedMessage {
    const saved: Record<string, unknown> = {};
    for (const field of SAVED_MESSAGE_FIELDS) {
        if (message[field] !== undefined) saved[field] = message[field];
    }
    return saved as CachedMessage;
}

const lsInGame = {
    get: {
        // A game's saved chat for the signed-in account (uid)
        chatLog: (gid: string, uid: string): SavedChat => {
            const saved = read<{ cursor?: string | null; messages?: any[] } | null>(keys.chatLog(gid, uid), null);
            return {
                cursor: typeof saved?.cursor === `string` ? saved.cursor : null,
                messages: Array.isArray(saved?.messages) ? saved.messages.map(normalizeMessage) : [],
            };
        },
        settings: (gid: string): GameSettings =>
            read<GameSettings>(keys.settings(gid), {loaded: false, rollingStick: ``, talkingStick: ``, openMute: null}),
    },
    set: {
        chatLog: (gid: string, uid: string, messages: CachedMessage[], cursor: string | null) => {
            if (gid && uid && messages) write(keys.chatLog(gid, uid), {cursor, messages: messages.map(slimMessage)});
        },
        settings: (gid: string, settings: GameSettings) => {
            if (gid && settings) write(keys.settings(gid), settings);
        },
    },
    clear: {
        chatLog: (gid: string, uid: string) => remove(keys.chatLog(gid, uid)),
        legacy: () => {
            // remove chat logs from older cache versions
            if (!hasStorage()) return;
            Object.keys(localStorage)
                .filter((k) => /-chatLog(-v\d+)?$/.test(k) && !k.endsWith(`-v${CHAT_LOG_VERSION}`))
                .forEach(remove);
        },
    },
};


export {
    lsInGame
}