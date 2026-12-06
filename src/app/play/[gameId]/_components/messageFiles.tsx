'use client';

import {createContext, useContext, useEffect, useMemo, useSyncExternalStore} from "react";
import type {ReactNode} from "react";
import {supabaseMessageFiles} from "@/lib/supabase/db/messageFiles";
import type {FileAddress} from "@/lib/supabase/db/messageFiles";
import {filePath} from "@/lib/supabase/util/messageFiles";

// The addresses of the game's message files (fableUpdates2 task 71). The bucket is private, so each file is read
// through an address that works for an hour (db/messageFiles.ts). The files a page draws ask for theirs together, in
// one request; each is kept in memory and in localStorage until five minutes before it expires, so a reload within the
// hour reuses it and the browser's cache serves the file instead of downloading it again (the Free plan's egress). A
// drawn picture keeps the address it loaded with; a click or Play after it expired asks for a new one
// (messageEmbeds.tsx). Outside the play page (the Settings preview) there are no addresses.

const MARGIN_MS = 5 * 60 * 1000; // an address this close to expiring counts as expired
const BATCH = 100;                // addresses per request
const RETRY_MS = 30 * 1000;       // after a failed request, its files are asked for again
// Per account and game: another account signed in on this browser never reuses them
const storeKey = (userId: string, gameId: string) => `pu-file-addresses:${userId}:${gameId}`;

export type FileAddresses = {
    peek: (rel: string) => string | null | undefined; // the last address; null: none can be had; undefined: not asked yet
    fresh: (rel: string) => boolean;                  // the address still works for a while
    want: (rel: string) => void;                      // asks for one unless it has a fresh one (batched)
    refresh: (rel: string) => Promise<string | null>; // asks for a new one now
    subscribe: (listener: () => void) => () => void;
};

// One per game: rel is a file's place under the game's folder ("<user id>/<file id>.<ext>", the token's). Nothing is
// saved without a signed-in user.
function createAddresses(gameId: string, userId: string | undefined): FileAddresses {
    const known = new Map<string, FileAddress | null>();
    const listeners = new Set<() => void>();
    const queued = new Set<string>();
    const asking = new Set<string>();
    const waiting = new Map<string, ((url: string | null) => void)[]>();
    let timer: ReturnType<typeof setTimeout> | null = null;

    const isFresh = (a: FileAddress | null | undefined) => !!a && a.expires - MARGIN_MS > Date.now();

    // The saved ones that still work (none on the server, or when localStorage can't be read)
    if (typeof window !== `undefined` && userId) {
        try {
            const saved = JSON.parse(localStorage.getItem(storeKey(userId, gameId)) ?? `{}`) as Record<string, FileAddress>;
            for (const [rel, a] of Object.entries(saved)) {
                if (a && typeof a.url === `string` && typeof a.expires === `number` && isFresh(a)) known.set(rel, a);
            }
        } catch {
            // nothing saved, or not readable: ask again
        }
    }

    const save = () => {
        if (!userId) return;
        const out: Record<string, FileAddress> = {};
        known.forEach((a, rel) => {
            if (a && isFresh(a)) out[rel] = a;
        });
        try {
            localStorage.setItem(storeKey(userId, gameId), JSON.stringify(out));
        } catch {
            // full or blocked: they're still kept in memory
        }
    };

    const flush = async () => {
        timer = null;
        const rels = [...queued];
        queued.clear();
        for (let i = 0; i < rels.length; i += BATCH) {
            const part = rels.slice(i, i + BATCH);
            part.forEach((rel) => asking.add(rel));
            const found = await supabaseMessageFiles.addresses(part.map((rel) => filePath(gameId, rel)));
            // A failed request keeps an older address, else none yet (still "asking"), and its files are asked for
            // again in a while; a file the answer leaves out has none (null)
            if (!found) setTimeout(() => part.forEach((rel) => want(rel)), RETRY_MS);
            for (const rel of part) {
                asking.delete(rel);
                const a = found?.get(filePath(gameId, rel));
                if (a) known.set(rel, a);
                else if (found && !known.get(rel)) known.set(rel, null);
                const url = known.get(rel)?.url ?? null;
                waiting.get(rel)?.forEach((resolve) => resolve(url));
                waiting.delete(rel);
            }
        }
        save();
        listeners.forEach((listener) => listener());
    };

    const ask = (rel: string) => {
        if (asking.has(rel)) return;
        queued.add(rel);
        timer ??= setTimeout(() => void flush(), 0);
    };

    const want = (rel: string) => {
        const a = known.get(rel);
        if (a === null || isFresh(a) || queued.has(rel)) return;
        ask(rel);
    };

    return {
        peek: (rel) => {
            const a = known.get(rel);
            return a === undefined ? undefined : a?.url ?? null;
        },
        fresh: (rel) => isFresh(known.get(rel)),
        want,
        refresh: (rel) => new Promise((resolve) => {
            waiting.set(rel, [...(waiting.get(rel) ?? []), resolve]);
            queued.add(rel);
            timer ??= setTimeout(() => void flush(), 0);
        }),
        subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
}

const MessageFilesContext = createContext<FileAddresses | null>(null);

export function MessageFilesProvider({gameId, userId, children}: { gameId: string, userId?: string, children: ReactNode }) {
    const addresses = useMemo(() => createAddresses(gameId, userId), [gameId, userId]);
    return <MessageFilesContext.Provider value={addresses}>{children}</MessageFilesContext.Provider>;
}

const noSubscribe = () => () => {};

// A file's address: a string once known, null when none can be had (not a member, a missing file, outside the play
// page), undefined while it's asked for. `fresh` and `refresh` for a click or Play on a file drawn an hour ago.
export function useFileAddress(rel: string) {
    const addresses = useContext(MessageFilesContext);
    const url = useSyncExternalStore(addresses?.subscribe ?? noSubscribe,
        () => addresses ? addresses.peek(rel) : null, () => undefined);
    useEffect(() => {
        addresses?.want(rel);
    }, [addresses, rel]);
    return {
        url,
        fresh: () => !!addresses?.fresh(rel),
        refresh: async () => addresses ? addresses.refresh(rel) : null,
    };
}
