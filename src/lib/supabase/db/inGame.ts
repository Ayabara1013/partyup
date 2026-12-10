import {objectToCamel, objectToSnake} from "@/lib/util/camelSnake";
import {supabase} from "@/lib/supabase/client/client";
import toast from "react-hot-toast";
import type {CachedMessage, ChatChannel} from "@/lib/util/localStorage";
import type {StoryTags} from "@/lib/supabase/util/storyTags";
import {type LiveHandle, openLive} from "@/lib/supabase/util/liveChannel";

// The message columns the chat reads (useGameMessages trims realtime rows to the same fields)
const MESSAGE_COLUMNS = `id, created_at, updated_at, edited_at, player_id, channel, message_text, log, system,
    deleted, is_pinned, reply_to, locked, tags, prompt_tag_id, visible_to, reactions, gm_hidden_until, revealed_to,
    revealed_at`;

// Pages are read until one comes back empty, so a lower "Max rows" setting (1000 on 2026-11-12) still works
const MESSAGE_PAGE_SIZE = 1000;

type MessageHandlers = {
    change: (rows: CachedMessage[]) => void; // inserted or updated rows
    delete: (id: string) => void;            // a hard-deleted row (may belong to another game: deletes can't be filtered)
    subscribed: () => void;                  // after every join and re-join, so the caller can fetch what it missed
};

// The channels a new message goes to: GM canon posts also go to turn so players can respond to them. Shared by
// addMessage and the sender's pending copy (useGameMessages.ts).
export const messageChannels = (channel: string): ChatChannel[] =>
    channel === `canon` ? [`canon`, `turn`] : [channel as ChatChannel];

// The game's messages whose `column` (a timestamp) is at or after `since` (every message when null), in that order.
// Pages by (column, id): rows written by one statement share an updated_at, and the id keeps paging moving.
// Timestamps go back exactly as the server sent them (microseconds). Null if any page fails.
async function messagesFrom(gameId: string, column: `updated_at` | `gm_hidden_until`, since: string | null) {
    const rows: Record<string, string>[] = [];
    let last: Record<string, string> | null = null;
    for (; ;) {
        let query = supabase.from(`game_chat_messages`).select(MESSAGE_COLUMNS).eq(`game_id`, gameId);
        if (last) {
            query = query.or(`${column}.gt."${last[column]}",and(${column}.eq."${last[column]}",id.gt.${last.id})`);
        } else if (since) {
            query = query.gte(column, since);
        }
        const {data, error} = await query.order(column).order(`id`).limit(MESSAGE_PAGE_SIZE);
        if (error) return null;
        if (!data?.length) return rows;
        rows.push(...(data as unknown as Record<string, string>[]));
        last = rows[rows.length - 1];
    }
}

const supabaseInGame = {
    get: {
        // Every message of the game changed at or after `since` (all of them when null), oldest change first; then,
        // after a `since`, the rows whose hiding from the GM ended at or after it (fableUpdates2 task 88): the end
        // writes nothing, so their updated_at stays when they were sent. The read rule lets the GM have only those
        // whose time has passed, so the next catch-up still covers the others; their readers get them again, merged
        // by id. Null if any page fails.
        messagesSince: async (gameId: string, since: string | null): Promise<CachedMessage[] | null> => {
            const changed = await messagesFrom(gameId, `updated_at`, since);
            if (!changed) return null;
            const shown = since ? await messagesFrom(gameId, `gm_hidden_until`, since) : [];
            if (!shown) return null;
            return objectToCamel([...changed, ...shown]) as CachedMessage[];
        },
        // null when the row can't be read (the page offers a retry)
        settings: async (gameId: string) => {
            const {data, error} = await supabase.from(`game_settings`).select()
                .eq(`game_id`, gameId).single();
            return error || !data ? null : objectToCamel(data);
        }
    },
    // Both come back by themselves if the server closes them (openLive, fableUpdates2 task 38); close the handle to stop
    live: {
        messages: (gameId: string, on: MessageHandlers): LiveHandle => openLive(() =>
            supabase
                .channel(`messages-${gameId}-${crypto.randomUUID()}`)
                .on(
                    `postgres_changes`,
                    {
                        event: `*`,
                        schema: `public`,
                        table: `game_chat_messages`,
                        filter: `game_id=eq.${gameId}`
                    },
                    (payload) => {
                        // A DELETE carries only the old row's id
                        if (payload.eventType === `DELETE`) {
                            if (payload.old?.id) on.delete(payload.old.id);
                        } else {
                            on.change(objectToCamel([payload.new]) as CachedMessage[]);
                        }
                    }
                ),
            {onSubscribed: () => on.subscribed()}
        ),
        // onRejoined: after a rejoin or a rebuild, so the caller can read the row again (changes meanwhile are missed)
        settings: (gameId: string, handler: (payload: any) => void, onRejoined?: () => void): LiveHandle => openLive(() =>
            supabase
                .channel(`settings-${gameId}-${crypto.randomUUID()}`)
                .on(
                    `postgres_changes`,
                    {
                        event: `*`,
                        schema: `public`,
                        table: `game_settings`,
                        filter: `game_id=eq.${gameId}`
                    },
                    (payload) => {
                        if (payload.eventType !== `DELETE`) handler(objectToCamel(payload.new)); // no row on a delete
                    }
                ),
            {onSubscribed: (again) => again && onRejoined?.()}
        ),
    },
    set: {
        // The saved row (the columns the chat reads), or null on an error. `id`: chosen by the caller, so the sender's
        // pending copy and the saved row are the same message (useGameMessages.ts, fableUpdates2 task 23).
        // `promptTagId`: a GM's roll prompt's tag (prompt_tag_id, fableUpdates2 task 33; only the GM may send one).
        // `visibleTo`: who besides the GM may read it (visible_to, task 32; `[]` the GM only; only the GM may send one,
        // and a player with their prompt hidden from the GM: them and the players it asks, task 88).
        addMessage: async (gameId: string, messageText: string, userId: string, channel: string, promptInfo: any = null, replyTo: string | null = null, id?: string, promptTagId: string | null = null, visibleTo: string[] | null = null): Promise<CachedMessage | null> => {
            const {data, error} = await supabase.from(`game_chat_messages`).insert([objectToSnake({
                ...(id && {id}),
                gameId,
                messageText,
                playerId: userId,
                channel: messageChannels(channel),
                promptInfo: promptInfo,
                ...(replyTo && {replyTo}),
                ...(promptTagId && {promptTagId}),
                ...(visibleTo && {visibleTo}),
                tags: []
            })]).select(MESSAGE_COLUMNS).single();

            if (error) {
                toast.error(`Could not send message.`);
                return null;
            }
            return objectToCamel(data) as CachedMessage;
        },
        talkingStick: async (gameId: string, playerId: string) => {
            const {data, error} = await supabase.from(`game_settings`)
                .update(objectToSnake({talkingStick: playerId})).eq(`game_id`, gameId).select(`game_id`).single();
            if (error) toast.error(`Could not update talking stick.`)
        },
        // The GM's story tags settings (fableUpdates2 task 19). Sent as they are: objectToSnake would also rename the
        // keys inside the value (topLabel), which the column's check reads. False on an error.
        storyTags: async (gameId: string, storyTags: StoryTags) => {
            const {error} = await supabase.from(`game_settings`)
                .update({story_tags: storyTags}).eq(`game_id`, gameId).select(`game_id`).single();
            if (error) toast.error(`Could not save the story tags.`);
            return !error;
        },
        // The GM's "Players can upload files" (fableUpdates2 task 71; the bucket's upload rule reads it). False on an error.
        playerUploads: async (gameId: string, on: boolean) => {
            const {error} = await supabase.from(`game_settings`)
                .update({player_uploads: on}).eq(`game_id`, gameId).select(`game_id`).single();
            if (error) toast.error(`Could not change who can upload files.`);
            return !error;
        },
        // Adds your reaction with this emoji, or takes it back (fableUpdates2 task 60): the database function checks
        // that you can read the message and the emoji's limits. Returns the message's reactions after the change (the
        // chips show them until the row comes back on the chat's channel, reactionChips.tsx), or null on a refusal
        // (its sentence in a toast).
        reaction: async (messageId: string, emoji: string): Promise<unknown[] | null> => {
            const {data, error} = await supabase.rpc(`toggle_reaction`, {p_message_id: messageId, p_emoji: emoji});
            if (error) {
                toast.error(error.message);
                return null;
            }
            return Array.isArray(data) ? data : [];
        },
        // Reveals your prompt (fableUpdates2 task 89): to the GM (your prompt still hidden from the GM, task 88) or to
        // everyone (its answers, their dice results and a hidden DC's note). The database function reveal_prompt checks
        // that you sent it and that something is still hidden, and changes the rows, which come back on the chat's
        // channel. False on a refusal (its sentence in a toast).
        revealPrompt: async (messageId: string, to: `gm` | `everyone`): Promise<boolean> => {
            const {error} = await supabase.rpc(`reveal_prompt`, {p_message_id: messageId, p_to: to});
            if (error) toast.error(error.message);
            return !error;
        },
    },
    edit: {
        message: {
            channel: async (messageId: string, channel: string[]) => {
                const {data, error} = await supabase.from(`game_chat_messages`)
                    .update({channel})
                    .eq(`id`, messageId).select(`id`).single();
                if (error) {
                    toast.error(`Could not update message.`);
                    return null;
                }
                return objectToCamel(data);
            },
            text: async (messageId: string, messageText: string) => {
                // Fails if the message is locked (chat_message_lock trigger)
                const {data, error} = await supabase.from(`game_chat_messages`)
                    .update(objectToSnake({messageText}))
                    .eq(`id`, messageId).select(`id`).single();
                if (error) {
                    toast.error(`Could not edit message.`);
                    return null;
                }
                return objectToCamel(data);
            },
            locked: async (messageId: string, locked: boolean) => {
                const {data, error} = await supabase.from(`game_chat_messages`)
                    .update({locked})
                    .eq(`id`, messageId).select(`id`).single();
                if (error) {
                    toast.error(`Could not ${locked ? `lock` : `unlock`} message.`);
                    return null;
                }
                return objectToCamel(data);
            },
            pinned: async (messageId: string, isPinned: boolean) => {
                const {data, error} = await supabase.from(`game_chat_messages`)
                    .update(objectToSnake({isPinned}))
                    .eq(`id`, messageId).select(`id`).single();
                if (error) {
                    toast.error(`Could not ${isPinned ? `pin` : `unpin`} message.`);
                    return null;
                }
                return objectToCamel(data);
            },
            // A message's story tags (fableUpdates2 task 19, storyTags.ts): only the GM (chat_message_access). False on
            // an error.
            tags: async (messageId: string, tags: string[]) => {
                const {error} = await supabase.from(`game_chat_messages`)
                    .update({tags})
                    .eq(`id`, messageId).select(`id`).single();
                if (error) toast.error(`Could not change the tag.`);
                return !error;
            },
            // Soft delete (true) or restore (false): the row stays; the UI hides `deleted` messages unless the GM shows them
            delete: async (messageId: string, deleted: boolean) => {
                const {data, error} = await supabase.from(`game_chat_messages`)
                    .update({deleted})
                    .eq(`id`, messageId).select(`id`).single();
                if (error) {
                    toast.error(`Could not ${deleted ? `delete` : `restore`} message.`);
                    return null;
                }
                return objectToCamel(data);
            }
        },
        // The GM's changes to a dice result: database functions that check the GM and the limits
        roll: {
            adjust: async (messageId: string, value: number, label: string | null, group: number) => {
                const {error} = await supabase.rpc(`adjust_roll`, {
                    p_message_id: messageId, p_value: value, p_label: label, p_group: group,
                });
                if (error) toast.error(error.message);
                return !error;
            },
            reset: async (messageId: string) => {
                const {error} = await supabase.rpc(`reset_roll`, {p_message_id: messageId});
                if (error) toast.error(error.message);
                return !error;
            },
            // Rolls the result's dice again (fableUpdates2 task 56); the GM's circumstances stay
            reroll: async (messageId: string) => {
                const {error} = await supabase.rpc(`reroll_roll`, {p_message_id: messageId});
                if (error) toast.error(error.message);
                return !error;
            },
        },
    }
}
export {supabaseInGame}