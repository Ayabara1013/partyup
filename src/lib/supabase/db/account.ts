import toast from "react-hot-toast";
import {supabase} from "@/lib/supabase/client/client";
import {objectToCamel} from "@/lib/util/camelSnake";
import {type LiveHandle, openLive} from "@/lib/supabase/util/liveChannel";

// A member's chat colour and name as live.colours gives them (fableUpdates2 tasks 75 and 91); the name only when the
// row carried one
export type MemberLooks = { chatColor: string | null, name?: string };

const supabaseAccount = {
    get: {
        // The signed-in user's own profile row: their name (the one everyone sees; the session's is the sign-in
        // provider's, fableUpdates2 task 91), when they last changed it, and their chat colour; null on an error
        profile: async (userId: string) => {
            const {data, error} = await supabase.from(`user`).select(`id,name,image_url,chat_color,name_changed_at`)
                .eq(`id`, userId).single();
            if (error) return null;
            return objectToCamel(data) as {
                id: string, name: string, imageUrl: string | null, chatColor: string | null, nameChangedAt: string | null,
            };
        },
        // Other people's names, pictures and chat colours, shaped like the game lists' members (fableUpdates2 task 78:
        // removed players, and players seated after the play page loaded). Every signed-in user may read them
        // (user_select_signed_in). At most 100; an empty list on an error.
        people: async (ids: string[]) => {
            if (ids.length === 0) return [];
            const {data, error} = await supabase.from(`user`).select(`id,name,image_url,chat_color`).in(`id`, ids.slice(0, 100));
            if (error) return [];
            return objectToCamel(data ?? []) as { id: string, name: string, imageUrl: string | null, chatColor: string | null }[];
        },
        // The signed-in user's own settings row (fableUpdates2 task 27): only its owner can read it (policy
        // user_settings_select_own). Null when there is none yet, undefined on an error.
        settings: async (userId: string) => {
            const {data, error} = await supabase.from(`user_settings`).select(`custom_css,updated_at`)
                .eq(`user_id`, userId).maybeSingle();
            if (error) return undefined;
            return data ? objectToCamel(data) as { customCss: string, updatedAt: string } : null;
        },
        // The games whose chat links open without the warning (fableUpdates2 task 67; user_settings.trusted_link_games,
        // read only by its owner). An empty list while there is no row, undefined on an error.
        trustedLinkGames: async (userId: string): Promise<string[] | undefined> => {
            const {data, error} = await supabase.from(`user_settings`).select(`trusted_link_games`)
                .eq(`user_id`, userId).maybeSingle();
            if (error) return undefined;
            return (data?.trusted_link_games as string[] | undefined) ?? [];
        },
        // The people whose links in direct messages open without the warning (fableUpdates2 task 97;
        // user_settings.trusted_link_users, read only by its owner). An empty list while there is no row, undefined on
        // an error.
        trustedLinkUsers: async (userId: string): Promise<string[] | undefined> => {
            const {data, error} = await supabase.from(`user_settings`).select(`trusted_link_users`)
                .eq(`user_id`, userId).maybeSingle();
            if (error) return undefined;
            return (data?.trusted_link_users as string[] | undefined) ?? [];
        },
    },
    set: {
        // The signed-in user's new name (fableUpdates2 task 91), through the database function set_my_name, which checks
        // the rule, that nobody else has it whatever its capitals, and that the name didn't change in the last week, and
        // refuses in words, shown as a toast. The name saved, or null when it was refused.
        name: async (name: string): Promise<string | null> => {
            const {data, error} = await supabase.rpc(`set_my_name`, {p_name: name});
            if (error) {
                toast.error(error.message || `Could not change your name.`);
                return null;
            }
            return typeof data === `string` ? data : name;
        },
        // The user's chat colour (#rrggbb) or null for none. The database lets a user change only their own colour
        // (policy user_update_own, trigger user_guard). True when saved.
        chatColor: async (userId: string, color: string | null) => {
            const {error} = await supabase.from(`user`).update({chat_color: color}).eq(`id`, userId);
            if (error) {
                toast.error(`Could not save your colour.`);
                return false;
            }
            return true;
        },
        // A class default: set only while the user has no colour, in the same update, so it never replaces one.
        // True when it set the colour.
        defaultChatColor: async (userId: string, color: string) => {
            const {data, error} = await supabase.from(`user`).update({chat_color: color})
                .eq(`id`, userId).is(`chat_color`, null).select(`id`);
            return !error && (data?.length ?? 0) > 0;
        },
        // The user's theme (fableUpdates2 task 27), '' for none: inserts or updates their own settings row. The app
        // checks the text first (themeCss.ts); the database limits only its length. True when saved.
        customCss: async (userId: string, css: string) => {
            const {error} = await supabase.from(`user_settings`)
                .upsert({user_id: userId, custom_css: css}, {onConflict: `user_id`});
            if (error) {
                toast.error(`Could not save your theme.`);
                return false;
            }
            return true;
        },
        // Trusts a game's chat links, or stops (task 67). Reads the list again first, so a game trusted in another tab
        // stays, then saves only that column (the theme isn't touched). The new list, or null when it couldn't be saved.
        trustLinks: async (userId: string, gameId: string, on: boolean): Promise<string[] | null> => {
            const current = await supabaseAccount.get.trustedLinkGames(userId);
            if (current) {
                const list = on ? [...current.filter((id) => id !== gameId), gameId] : current.filter((id) => id !== gameId);
                const {error} = await supabase.from(`user_settings`)
                    .upsert({user_id: userId, trusted_link_games: list}, {onConflict: `user_id`});
                if (!error) return list;
            }
            toast.error(on ? `Could not trust this game's links.` : `Could not stop trusting this game's links.`);
            return null;
        },
        // Trusts a person's links in direct messages, or stops (task 97), as trustLinks: the list read again first, then
        // only that column saved. The new list, or null when it couldn't be saved.
        trustLinkUser: async (userId: string, personId: string, on: boolean): Promise<string[] | null> => {
            const current = await supabaseAccount.get.trustedLinkUsers(userId);
            if (current) {
                const list = on
                    ? [...current.filter((id) => id !== personId), personId]
                    : current.filter((id) => id !== personId);
                const {error} = await supabase.from(`user_settings`)
                    .upsert({user_id: userId, trusted_link_users: list}, {onConflict: `user_id`});
                if (!error) return list;
            }
            toast.error(on ? `Could not trust this person's links.` : `Could not stop trusting this person's links.`);
            return null;
        },
    },
    live: {
        // Comes back by itself if the server closes it (openLive, fableUpdates2 task 38); onRejoined runs after a rejoin
        // or a rebuild, as notifications sent meanwhile are missed. A new topic each time, so opening it again at once
        // never picks up the channel still being removed.
        notifications: (userId: string, handler: (payload: any) => void, onRejoined?: () => void): LiveHandle => openLive(() =>
            supabase
                .channel(`notifications-${userId}-${crypto.randomUUID()}`)
                .on(
                    "postgres_changes",
                    {
                        event: "INSERT",
                        schema: "public",
                        table: "notifications",
                        filter: `user_id=eq.${userId}`,
                    },
                    (payload) => {
                        handler(objectToCamel([payload.new]));
                    }
                ),
            {onSubscribed: (again) => again && onRejoined?.()}
        ),
        // A game's members' chat colours and names as they change (fableUpdates2 tasks 75 and 91): onChange with the
        // member's id, colour and name whenever their row is updated (in the app, the colour, or the name through
        // set_my_name), and with every member's on each join: the first, as the page's may come from game lists loaded
        // earlier (a game opened from Your Games), and after a rejoin or a rebuild, as changes meanwhile are missed. A
        // failed read changes nothing. Realtime takes at most 100 values in a filter's list; a game has its GM and its
        // players.
        colours: (gameId: string, userIds: string[], onChange: (members: Map<string, MemberLooks>) => void): LiveHandle => {
            const ids = userIds.slice(0, 100);
            const looks = (row: { chat_color?: string | null, name?: string | null }): MemberLooks =>
                ({chatColor: row.chat_color ?? null, ...(row.name ? {name: row.name} : {})});
            const readAll = async () => {
                const {data, error} = await supabase.from(`user`).select(`id,chat_color,name`).in(`id`, ids);
                if (!error && data) onChange(new Map(data.map((row) => [row.id as string, looks(row)])));
            };
            return openLive(() =>
                    supabase
                        .channel(`colours-${gameId}-${crypto.randomUUID()}`)
                        .on(
                            `postgres_changes`,
                            {event: `UPDATE`, schema: `public`, table: `user`, filter: `id=in.(${ids.join(`,`)})`},
                            (payload) => {
                                const row = payload.new as { id?: string, chat_color?: string | null, name?: string | null };
                                if (row.id) onChange(new Map([[row.id, looks(row)]]));
                            }
                        ),
                {onSubscribed: () => void readAll()}
            );
        },
    },
}
export {supabaseAccount}
