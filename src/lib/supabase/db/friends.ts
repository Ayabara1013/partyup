import toast from "react-hot-toast";
import {supabase} from "@/lib/supabase/client/client";

// How many friend requests one person may have waiting for an answer: the database's limit
// (private.friend_request_limit, fableUpdates2 task 96); change both together. There's no limit on friends.
export const FRIEND_REQUEST_MAX = 50;

// Someone as the Friends page shows them
export type Person = { id: string, name: string, imageUrl: string | null };

// Your friends (by name), the requests sent to you and by you, and the people you blocked (newest first)
export type FriendLists = { friends: Person[], toYou: Person[], sent: Person[], blocked: Person[] };

// Between you and someone else: nothing, friends, a request you sent, or one they sent you
export type FriendState = `none` | `friends` | `sent` | `toYou`;

// The rows as selected below
type PersonRow = { id: string, name: string, image_url: string | null };
type PairRow = { requested_by: string, status: string, low: PersonRow | null, high: PersonRow | null };
type BlockRow = { blocked: PersonRow | null };

const PERSON = `id, name, image_url`;
const toPerson = (row: PersonRow): Person => ({id: row.id, name: row.name, imageUrl: row.image_url});
const byName = (a: Person, b: Person) => a.name.localeCompare(b.name, undefined, {sensitivity: `base`});

// A name taken literally by ilike: its wildcards and the escape (a name may hold _)
const likeLiteral = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

// A refusal from the database, as a toast in its words
const refused = (error: { message?: string } | null, fallback: string) => {
    if (error) console.error(error);
    toast.error(error?.message || fallback);
};

// Friends (fableUpdates2 task 96; tables friendships, one row per pair, and user_blocks). You read the pairs you're in
// and your own blocks; every change goes through the database functions below, which check blocks (both ways), the
// request limit and what's already there, and refuse in words, shown as a toast. They tell the other person of a
// request and an accept (notifications friend_request and friend_accepted); a decline, a remove and a block tell
// nobody.
const supabaseFriends = {
    get: {
        // Your lists in two reads (the pairs you're in, with both people's names and pictures; your blocks with
        // theirs); null on an error
        lists: async (userId: string): Promise<FriendLists | null> => {
            const [pairs, blocks] = await Promise.all([
                supabase.from(`friendships`)
                    .select(`requested_by, status, low:user!friendships_user_low_fkey(${PERSON}), high:user!friendships_user_high_fkey(${PERSON})`)
                    .order(`created_at`, {ascending: false}),
                supabase.from(`user_blocks`)
                    .select(`blocked:user!user_blocks_blocked_id_fkey(${PERSON})`)
                    .eq(`blocker_id`, userId).order(`created_at`, {ascending: false}),
            ]);
            if (pairs.error || blocks.error || !pairs.data || !blocks.data) {
                console.error(`Could not load your friends.`, pairs.error ?? blocks.error);
                return null;
            }
            const lists: FriendLists = {friends: [], toYou: [], sent: [], blocked: []};
            for (const row of pairs.data as unknown as PairRow[]) {
                const other = row.low?.id === userId ? row.high : row.low;
                if (!other) continue;
                if (row.status === `accepted`) lists.friends.push(toPerson(other));
                else if (row.requested_by === userId) lists.sent.push(toPerson(other));
                else lists.toYou.push(toPerson(other));
            }
            lists.friends.sort(byName);
            for (const row of blocks.data as unknown as BlockRow[]) {
                if (row.blocked) lists.blocked.push(toPerson(row.blocked));
            }
            return lists;
        },
        // Between you and someone else (the player card); null on an error. Every pair you read is one of yours, so
        // the one naming them is yours with them.
        with: async (otherId: string): Promise<FriendState | null> => {
            const {data, error} = await supabase.from(`friendships`).select(`requested_by, status`)
                .or(`user_low.eq.${otherId},user_high.eq.${otherId}`).maybeSingle();
            if (error) {
                console.error(`Could not read whether you're friends.`, error);
                return null;
            }
            const pair = data as { requested_by: string, status: string } | null;
            if (!pair) return `none`;
            if (pair.status === `accepted`) return `friends`;
            return pair.requested_by === otherId ? `toYou` : `sent`;
        },
        // Someone by their name, whatever its capitals (names are unique that way, task 91); null when no one has it,
        // undefined on an error (shown as a toast)
        byName: async (name: string): Promise<Person | null | undefined> => {
            const {data, error} = await supabase.from(`user`).select(PERSON)
                .ilike(`name`, likeLiteral(name)).limit(1).maybeSingle();
            if (error) {
                refused(error, `Could not look for that name.`);
                return undefined;
            }
            return data ? toPerson(data as PersonRow) : null;
        },
    },
    set: {
        // Asks someone to be your friend (request_friend): `pending`, or `accepted` when they had already asked you
        // (theirs accepted); null when refused
        request: async (userId: string): Promise<`pending` | `accepted` | null> => {
            const {data, error} = await supabase.rpc(`request_friend`, {p_user_id: userId});
            if (error || (data !== `pending` && data !== `accepted`)) {
                if (!error) console.error(`request_friend returned`, data);
                refused(error, `Could not send the friend request.`);
                return null;
            }
            return data;
        },
        // Accepts or declines a request they sent you (answer_friend_request)
        answer: async (userId: string, accept: boolean): Promise<boolean> => {
            const {error} = await supabase.rpc(`answer_friend_request`, {p_user_id: userId, p_accept: accept});
            if (error) refused(error, `Could not answer the request.`);
            return !error;
        },
        // Ends the friendship, or takes back the request between you (remove_friend)
        remove: async (userId: string): Promise<boolean> => {
            const {error} = await supabase.rpc(`remove_friend`, {p_user_id: userId});
            if (error) refused(error, `Could not change your friends.`);
            return !error;
        },
        // Blocks someone (block_user): the friendship or request between you ends, and requests stop both ways
        block: async (userId: string): Promise<boolean> => {
            const {error} = await supabase.rpc(`block_user`, {p_user_id: userId});
            if (error) refused(error, `Could not block them.`);
            return !error;
        },
        unblock: async (userId: string): Promise<boolean> => {
            const {error} = await supabase.rpc(`unblock_user`, {p_user_id: userId});
            if (error) refused(error, `Could not unblock them.`);
            return !error;
        },
    },
};
export {supabaseFriends};
