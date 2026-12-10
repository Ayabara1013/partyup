import toast from "react-hot-toast";
import {supabase} from "@/lib/supabase/client/client";
import {type LiveHandle, openLive} from "@/lib/supabase/util/liveChannel";
import type {Emote, EmoteSetRef} from "@/lib/supabase/util/emotes";

// The database's limits (fableUpdates2 task 97): a message's length (direct_messages_body_check and the functions) and
// how many one person may send in a minute (private.direct_message_rate_limit); change both together
export const DIRECT_MESSAGE_MAX = 2000;
export const DIRECT_MESSAGE_RATE = 30;
// How many messages one read brings ("Load earlier messages" for more)
export const DIRECT_MESSAGES_PAGE = 50;

// One of your conversations, as my_conversations gives it: the other person (null when their account is gone), the
// newest message (its time, its first 120 characters, who sent it, whether it's deleted), how many of theirs you
// haven't read, and whether you can message them now (friends or in a game together, no block either way)
export type Conversation = {
    id: string,
    otherId: string | null,
    otherName: string | null,
    otherImageUrl: string | null,
    lastMessageAt: string | null,
    lastBody: string | null,
    lastSenderId: string | null,
    lastDeleted: boolean,
    unread: number,
    canMessage: boolean,
};

// A message. A deleted one keeps its place with no text and no reactions (`body` ""). `reactions` as game chat's
// (readReactions in reactions.ts).
export type DirectMessage = {
    id: string,
    conversationId: string,
    senderId: string | null,
    body: string,
    createdAt: string,
    editedAt: string | null,
    deleted: boolean,
    reactions: unknown,
};

// A conversation's custom emotes (conversation_emotes): yours, which you send and react with, and every one in it
// (yours and the other person's), which messages and reactions are drawn with
export type ConversationEmotes = { mine: Emote[], all: Emote[] };

// The rows as the database gives them
type ConversationRow = {
    conversation_id: string, other_id: string | null, other_name: string | null, other_image_url: string | null,
    last_message_at: string | null, last_body: string | null, last_sender_id: string | null,
    last_deleted: boolean | null, unread: number | null, can_message: boolean | null,
};
type MessageRow = {
    id: string, conversation_id: string, sender_id: string | null, body: string, created_at: string,
    edited_at: string | null, deleted: boolean, reactions: unknown,
};
type EmoteRow = {
    id: string, name: string, image_path: string, set_id: string, set_name: string, owner_id: string,
};

const MESSAGE_COLUMNS = `id, conversation_id, sender_id, body, created_at, edited_at, deleted, reactions`;
// The bucket of the sets' pictures (public: read by their address), as emoteSets.ts
const EMOTE_BUCKET = `emote-sets`;

const toConversation = (row: ConversationRow): Conversation => ({
    id: row.conversation_id,
    otherId: row.other_id,
    otherName: row.other_name,
    otherImageUrl: row.other_image_url,
    lastMessageAt: row.last_message_at,
    lastBody: row.last_body,
    lastSenderId: row.last_sender_id,
    lastDeleted: !!row.last_deleted,
    unread: row.unread ?? 0,
    canMessage: !!row.can_message,
});

const toMessage = (row: MessageRow): DirectMessage => ({
    id: row.id,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    body: row.body ?? ``,
    createdAt: row.created_at,
    editedAt: row.edited_at,
    deleted: !!row.deleted,
    reactions: row.reactions ?? [],
});

// A refusal from the database, as a toast in its words
const refused = (error: { message?: string } | null, fallback: string) => {
    if (error) console.error(error);
    toast.error(error?.message || fallback);
};

// Direct messages (fableUpdates2 task 97; tables conversations, conversation_members and direct_messages). A
// conversation's two people read it; nobody else does. Every change goes through the database functions below, which
// check who may message whom (friends, or people in a game together; no block either way), the length and the rate,
// and refuse in words, shown as a toast.
const supabaseDirectMessages = {
    get: {
        // Your conversations, newest first; null on an error
        conversations: async (): Promise<Conversation[] | null> => {
            const {data, error} = await supabase.rpc(`my_conversations`);
            if (error || !Array.isArray(data)) {
                console.error(`Could not load your conversations.`, error);
                return null;
            }
            return (data as ConversationRow[]).map(toConversation);
        },
        // A conversation's newest messages, or those up to `before` (a message's created_at: that time is included, so
        // two with one time are never skipped; the caller drops the copies), oldest first; null on an error
        messages: async (conversationId: string, before?: string): Promise<DirectMessage[] | null> => {
            let query = supabase.from(`direct_messages`).select(MESSAGE_COLUMNS).eq(`conversation_id`, conversationId);
            if (before) query = query.lte(`created_at`, before);
            const {data, error} = await query.order(`created_at`, {ascending: false}).order(`id`, {ascending: false})
                .limit(DIRECT_MESSAGES_PAGE);
            if (error || !data) {
                console.error(`Could not load the messages.`, error);
                return null;
            }
            return (data as MessageRow[]).map(toMessage).reverse();
        },
        // The conversation's custom emotes (both people's own sets); null on an error
        emotes: async (conversationId: string, userId: string): Promise<ConversationEmotes | null> => {
            const {data, error} = await supabase.rpc(`conversation_emotes`, {p_conversation_id: conversationId});
            if (error || !Array.isArray(data)) {
                console.error(`Could not load the conversation's emotes.`, error);
                return null;
            }
            const rows = data as EmoteRow[];
            const toEmote = (row: EmoteRow): Emote => {
                const set: EmoteSetRef = {id: row.set_id, name: row.set_name};
                const url = supabase.storage.from(EMOTE_BUCKET).getPublicUrl(row.image_path).data.publicUrl;
                return {id: row.id, name: row.name, url, set};
            };
            return {mine: rows.filter((row) => row.owner_id === userId).map(toEmote), all: rows.map(toEmote)};
        },
    },
    set: {
        // The conversation with someone (open_conversation): made if it's new and you may message them; null when
        // refused (its toast shown)
        open: async (userId: string): Promise<string | null> => {
            const {data, error} = await supabase.rpc(`open_conversation`, {p_user_id: userId});
            if (error || typeof data !== `string`) {
                refused(error, `Could not open the conversation.`);
                return null;
            }
            return data;
        },
        // Sends a message; the new row, or null when refused (its toast shown)
        send: async (conversationId: string, body: string): Promise<DirectMessage | null> => {
            const {data, error} = await supabase.rpc(`send_direct_message`,
                {p_conversation_id: conversationId, p_body: body});
            if (error || !data) {
                refused(error, `Could not send the message.`);
                return null;
            }
            return toMessage(data as MessageRow);
        },
        // Edits your message; the row, or null when refused (its toast shown)
        edit: async (messageId: string, body: string): Promise<DirectMessage | null> => {
            const {data, error} = await supabase.rpc(`edit_direct_message`, {p_message_id: messageId, p_body: body});
            if (error || !data) {
                refused(error, `Could not edit the message.`);
                return null;
            }
            return toMessage(data as MessageRow);
        },
        // Deletes your message (it keeps its place as "Message deleted.")
        remove: async (messageId: string): Promise<boolean> => {
            const {error} = await supabase.rpc(`delete_direct_message`, {p_message_id: messageId});
            if (error) refused(error, `Could not delete the message.`);
            return !error;
        },
        // Adds your reaction or takes it back; the message's new reactions, or null when refused (its toast shown)
        reaction: async (messageId: string, emoji: string): Promise<unknown[] | null> => {
            const {data, error} = await supabase.rpc(`toggle_direct_message_reaction`,
                {p_message_id: messageId, p_emoji: emoji});
            if (error || !Array.isArray(data)) {
                refused(error, `Could not save your reaction.`);
                return null;
            }
            return data;
        },
        // You have read the conversation up to now (no toast: the unread count stays as it was on an error)
        read: async (conversationId: string): Promise<boolean> => {
            const {error} = await supabase.rpc(`mark_conversation_read`, {p_conversation_id: conversationId});
            if (error) console.error(`Could not mark the conversation read.`, error);
            return !error;
        },
    },
    live: {
        // An open conversation's messages as they arrive or change (a new one, an edit, a delete, a reaction); each
        // comes back by itself if the server closes it (openLive). onJoined runs each time it's joined, the first time
        // too: changes between a read and the join (or while it was away) are missed otherwise. A new topic each time,
        // as the other channels.
        messages: (conversationId: string, onRow: (message: DirectMessage) => void, onJoined?: () => void): LiveHandle =>
            openLive(() => {
                const filter = `conversation_id=eq.${conversationId}`;
                const handle = (payload: { new: unknown }) => {
                    const row = payload.new as MessageRow | null;
                    if (row?.id) onRow(toMessage(row));
                };
                return supabase
                    .channel(`direct-messages-${conversationId}-${crypto.randomUUID()}`)
                    .on(`postgres_changes`, {event: `INSERT`, schema: `public`, table: `direct_messages`, filter}, handle)
                    .on(`postgres_changes`, {event: `UPDATE`, schema: `public`, table: `direct_messages`, filter}, handle);
            }, {onSubscribed: () => onJoined?.()}),
        // Your own conversation_members rows: a new conversation with you, a message arriving in one (the trigger moves
        // its last_message_at), your reading one. And an edit or delete in any of your conversations (only their rows
        // reach you, direct_messages_select_members), which can change a preview or an unread count but no member row;
        // a reaction alone (on a message never edited) doesn't call. onChange on each, and each time it's joined (the
        // first time too).
        mine: (userId: string, onChange: () => void): LiveHandle =>
            openLive(() => supabase
                .channel(`conversation-members-${userId}-${crypto.randomUUID()}`)
                .on(`postgres_changes`,
                    {event: `*`, schema: `public`, table: `conversation_members`, filter: `user_id=eq.${userId}`},
                    () => onChange())
                .on(`postgres_changes`, {event: `UPDATE`, schema: `public`, table: `direct_messages`},
                    (payload: { new: unknown }) => {
                        const row = payload.new as MessageRow | null;
                        if (row && (row.deleted || row.edited_at)) onChange();
                    }),
            {onSubscribed: () => onChange()}),
    },
};

export {supabaseDirectMessages};
