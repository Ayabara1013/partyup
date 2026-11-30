'use client';

import {useCallback, useEffect, useRef, useState} from "react";
import {messageChannels, supabaseInGame} from "@/lib/supabase/db/inGame";
import {CachedMessage, lsInGame, slimMessage} from "@/lib/util/localStorage";
import msgArrayManipulation, {MessageState} from "@/lib/supabase/util/msgArrayManipulation";

const EMPTY: MessageState = {list: [], byId: new Map(), cursor: null};

// The saved copy is written this long after the last change (and right away when the page is hidden)
const SAVE_DELAY_MS = 1000;

// A catch-up starts this long before the cursor: updated_at is the time a transaction started, so a row with a
// slightly older time can commit after the cursor was taken. Rows fetched twice are merged by id.
const CATCH_UP_OVERLAP_MS = 10_000;

// After a failed catch-up the next try waits this long, doubling per failure up to the maximum
const RETRY_FIRST_MS = 5_000;
const RETRY_MAX_MS = 60_000;

// Your own message shows at once while it is saved (fableUpdates2 task 23). With no answer from the database within
// this time it is marked "Not sent".
const SEND_TIMEOUT_MS = 15_000;

// Your own copy of a message before the database has it: `pending` while it is saved, `failed` ("Not sent") after an
// error or the time limit. Kept on the copy as `sendState`, with `outgoing` to send it again.
export type SendState = `pending` | `failed`;
type Outgoing = {
    text: string, userId: string, channel: string, replyTo: string | null, onSaved?: () => void,
    promptTagId?: string | null, // a GM's roll prompt's tag (fableUpdates2 task 33)
    visibleTo?: string[] | null, // a GM-only message: `[]` (fableUpdates2 task 32)
};

// The composer's send: `onSaved` runs once the message is saved (also after a Retry). Returns the message's id, so a
// GM-only note can reply to the prompt just sent (task 32: the hidden DC).
export type SendMessage = (
    text: string, userId: string, channel: string, replyTo: string | null, onSaved?: () => void,
    promptTagId?: string | null, visibleTo?: string[] | null,
) => string;

// Where a catch-up starts: everything without a (readable) cursor, else just before it
function catchUpStart(cursor: string | null): string | null {
    const ms = cursor === null ? NaN : Date.parse(cursor);
    return Number.isNaN(ms) ? null : new Date(ms - CATCH_UP_OVERLAP_MS).toISOString();
}

// The game's chat (every channel): oldest first, indexed by message id.
// The list lives in memory; localStorage only keeps a copy for the next visit, one per account (userId) and game
// (fableUpdates2 task 32: the GM's copy holds GM-only rows).
export function useGameMessages(gameId: string, userId: string | null, enabled: boolean) {
    const [state, setState] = useState<MessageState>(EMPTY);
    const loadedFor = useRef<string | null>(null);
    const pendingSave = useRef<MessageState | null>(null);

    // Where the next catch-up starts (state.cursor is the copy saved together with the list)
    const cursor = useRef<string | null>(null);
    // One catch-up at a time: a request while one runs makes it run once more, and waits for that
    const running = useRef<Promise<void> | null>(null);
    const runAgain = useRef(false);
    // Bumped by "Clear Local Messages", so a catch-up already under way drops its result
    const generation = useRef(0);
    // Ids of hard-deleted messages: a fetch that started before the delete must not bring them back
    const deletedIds = useRef(new Set<string>());
    // A failed catch-up is tried again on a timer (also when the realtime connection stays up)
    const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const failures = useRef(0);
    const catchUpRef = useRef<() => Promise<void>>(async () => {});
    // True while the realtime effect is set up, so no retry is scheduled after leaving the page
    const active = useRef(false);
    // The list as last drawn, so Retry can check that its copy is still "Not sent"
    const latest = useRef<MessageState>(EMPTY);
    useEffect(() => {
        latest.current = state;
    }, [state]);

    // Every row is kept with only the fields the chat reads (realtime rows arrive with every column)
    const merge = useCallback((rows: CachedMessage[]) =>
        setState((prev) => msgArrayManipulation.mergeMessages(prev, rows.map(slimMessage))), []);

    const remove = useCallback((id: string) => {
        deletedIds.current.add(id);
        setState((prev) => msgArrayManipulation.removeMessage(prev, id));
    }, []);

    const cancelRetry = useCallback(() => {
        if (retryTimer.current) clearTimeout(retryTimer.current);
        retryTimer.current = null;
    }, []);

    // Fetches what changed since the cursor and merges it. Only fetched rows move the cursor; a failed fetch leaves
    // it alone and is tried again after a delay (or sooner by the next catch-up).
    const catchUp = useCallback((): Promise<void> => {
        cancelRetry();
        if (running.current) {
            runAgain.current = true;
            return running.current;
        }
        const run = (async () => {
            let failed = false;
            try {
                do {
                    runAgain.current = false;
                    const startedIn = generation.current;
                    const fetched = await supabaseInGame.get.messagesSince(gameId, catchUpStart(cursor.current));
                    if (startedIn !== generation.current) continue;
                    failed = !fetched;
                    if (!fetched) continue;
                    failures.current = 0;

                    const rows = fetched.map(slimMessage);
                    const next = msgArrayManipulation.advanceCursor(cursor.current, rows);
                    const kept = rows.filter((row) => !deletedIds.current.has(row.id));
                    cursor.current = next;
                    setState((prev) => {
                        const merged = msgArrayManipulation.mergeMessages(prev, kept);
                        return merged.cursor === next ? merged : {...merged, cursor: next};
                    });
                } while (runAgain.current);
            } finally {
                running.current = null;
            }
            if (failed && active.current) {
                const delay = Math.min(RETRY_FIRST_MS * 2 ** failures.current, RETRY_MAX_MS);
                failures.current += 1;
                retryTimer.current = setTimeout(() => catchUpRef.current(), delay);
            }
        })();
        running.current = run;
        return run;
    }, [gameId, cancelRetry]);

    useEffect(() => {
        catchUpRef.current = catchUp;
    }, [catchUp]);

    // Cached copy first (this account's), then a catch-up from its cursor (everything when there is no copy)
    const load = useCallback(async (uid: string) => {
        lsInGame.clear.legacy();
        const saved = lsInGame.get.chatLog(gameId, uid);
        cursor.current = saved.cursor;
        setState((prev) => ({
            ...msgArrayManipulation.mergeMessages(prev, saved.messages.map(slimMessage)),
            cursor: saved.cursor
        }));
        await catchUp();
    }, [gameId, catchUp]);

    // Drops the list from memory, and a catch-up under way with it (a new copy is loaded after this)
    const dropped = useRef<MessageState | null>(null);
    const forget = useCallback(() => {
        generation.current += 1;
        dropped.current = latest.current;
        pendingSave.current = null;
        cursor.current = null;
        setState(EMPTY);
    }, []);

    // Once per game and account, as soon as the page knows the visitor belongs to it. Another account on a page that
    // stays open (task 32) starts from an empty list, so it never keeps or saves the last account's rows.
    useEffect(() => {
        const identity = userId ? `${userId}|${gameId}` : null;
        if (!enabled || !identity || loadedFor.current === identity) return;
        if (loadedFor.current !== null) forget();
        loadedFor.current = identity;
        // Shows the cached copy right away (one extra render, once per game), then merges what the fetch returns
        load(userId!);
    }, [enabled, gameId, userId, load, forget]);

    // Realtime: rows are merged, hard deletes removed. Every (re)join and every return to the tab runs a catch-up, so
    // messages sent before the subscription started or while the connection was down are still fetched. A channel the
    // server closes is built again (fableUpdates2 task 38), and its join runs the catch-up too.
    useEffect(() => {
        if (!enabled) return;
        active.current = true;
        const live = supabaseInGame.live.messages(gameId, {change: merge, delete: remove, subscribed: catchUp});
        const onVisibility = () => {
            if (document.visibilityState === `visible`) catchUp();
        };
        document.addEventListener(`visibilitychange`, onVisibility);
        return () => {
            active.current = false;
            cancelRetry();
            document.removeEventListener(`visibilitychange`, onVisibility);
            live.close();
        };
    }, [enabled, gameId, merge, remove, catchUp, cancelRetry]);

    // Your own copy, from one send state to the other; nothing once the saved row has replaced it
    const setSendState = useCallback((id: string, from: SendState, to: SendState) => setState((prev) => {
        const current = prev.byId.get(id);
        if (current?.sendState !== from) return prev;
        return msgArrayManipulation.mergeMessages(prev, [{...current, sendState: to}]);
    }), []);

    // Sends go out one at a time, in the order they were made: the database gives a row its time when it is saved, so
    // messages sent at once could be saved, and shown to everyone, in another order (fableUpdates2 task 23, check 2)
    const sendQueue = useRef<Promise<void>>(Promise.resolve());

    // Saves your copy under its own id once the sends before it are saved or have failed. The saved row replaces it.
    // An error, or no answer within the time limit (counted from the send), marks it "Not sent" and lets the next send
    // go; after an error a catch-up runs at once: it brings the row if the message was saved after all. A copy whose
    // time ran out while it waited is not sent (Retry sends it again, last in line).
    const deliver = useCallback((id: string, out: Outgoing) => {
        let timedOut = false;
        let release = () => {};
        const timer = setTimeout(() => {
            timedOut = true;
            setSendState(id, `pending`, `failed`);
            release(); // a hung save doesn't hold up the messages after it
        }, SEND_TIMEOUT_MS);

        const save = async () => {
            const row = await supabaseInGame.set.addMessage(gameId, out.text, out.userId, out.channel, null, out.replyTo, id,
                out.promptTagId ?? null, out.visibleTo ?? null);
            clearTimeout(timer);
            if (row) {
                merge([row]);
                out.onSaved?.();
                return;
            }
            setSendState(id, `pending`, `failed`);
            void catchUp();
        };

        sendQueue.current = sendQueue.current.then(() => new Promise<void>((done) => {
            release = done;
            if (timedOut) return done();
            void save().finally(done);
        }));
    }, [gameId, merge, setSendState, catchUp]);

    // Your message from the composer: drawn at once as a pending copy (only you see it), then saved
    const send = useCallback<SendMessage>((text, userId, channel, replyTo, onSaved, promptTagId = null, visibleTo = null) => {
        const id = crypto.randomUUID();
        const now = new Date().toISOString();
        const out: Outgoing = {text, userId, channel, replyTo, onSaved, promptTagId, visibleTo};
        const copy: CachedMessage = {
            id, channel: messageChannels(channel), createdAt: now, updatedAt: now, playerId: userId, system: false,
            messageText: text, replyTo, promptTagId, visibleTo, sendState: `pending` satisfies SendState, outgoing: out,
        };
        setState((prev) => msgArrayManipulation.mergeMessages(prev, [copy]));
        deliver(id, out);
        return id;
    }, [deliver]);

    // "Retry" on a copy marked "Not sent": sent again with the same id, so it can never be saved twice
    const retry = useCallback((message: CachedMessage) => {
        const current = latest.current.byId.get(message.id);
        if (current?.sendState !== `failed` || !current.outgoing) return;
        setSendState(message.id, `failed`, `pending`);
        deliver(message.id, current.outgoing);
    }, [setSendState, deliver]);

    // "Discard" on a copy marked "Not sent". The id is not recorded as deleted: a message that was saved after all
    // comes back with the next catch-up.
    const discard = useCallback((id: string) => setState((prev) =>
        prev.byId.get(id)?.sendState === `failed` ? msgArrayManipulation.removeMessage(prev, id) : prev), []);

    // Your copies that are sending or not sent are never saved: after a reload only the database's messages are shown.
    // Saved under the signed-in account (task 32).
    const saveNow = useCallback(() => {
        const toSave = pendingSave.current;
        if (!toSave || !userId) return;
        lsInGame.set.chatLog(gameId, userId, toSave.list.filter((m) => !m.sendState), toSave.cursor);
        pendingSave.current = null;
    }, [gameId, userId]);

    // A list forget() dropped is still drawn until the next render; it is never saved (under another account's key)
    useEffect(() => {
        if (state.list.length === 0 || state === dropped.current) return;
        pendingSave.current = state;
        const timer = setTimeout(saveNow, SAVE_DELAY_MS);
        return () => clearTimeout(timer);
    }, [state, saveNow]);

    useEffect(() => {
        const onVisibility = () => {
            if (document.visibilityState === `hidden`) saveNow();
        };
        document.addEventListener(`visibilitychange`, onVisibility);
        window.addEventListener(`pagehide`, saveNow);
        return () => {
            document.removeEventListener(`visibilitychange`, onVisibility);
            window.removeEventListener(`pagehide`, saveNow);
            saveNow(); // leaving the play page
        };
    }, [saveNow]);

    // "Clear Local Messages": forget the saved copy and download every message again
    const reload = useCallback(async () => {
        if (!userId) return;
        forget();
        lsInGame.clear.chatLog(gameId, userId);
        await load(userId);
    }, [gameId, userId, load, forget]);

    return {messages: state.list, messagesById: state.byId, reload, send, retry, discard};
}
