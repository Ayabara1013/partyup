import toast from "react-hot-toast";
import {supabase} from "@/lib/supabase/client/client";
import {objectToCamel} from "@/lib/util/camelSnake";
import {type LiveHandle, openLive} from "@/lib/supabase/util/liveChannel";

const supabaseAccount = {
    get: {
        // The signed-in user's own profile row, with their chat colour (the session has the name and picture, not the
        // colour); null on an error
        profile: async (userId: string) => {
            const {data, error} = await supabase.from(`user`).select(`id,name,image_url,chat_color`).eq(`id`, userId).single();
            if (error) return null;
            return objectToCamel(data) as { id: string, name: string, imageUrl: string | null, chatColor: string | null };
        },
        // The signed-in user's own settings row (fableUpdates2 task 27): only its owner can read it (policy
        // user_settings_select_own). Null when there is none yet, undefined on an error.
        settings: async (userId: string) => {
            const {data, error} = await supabase.from(`user_settings`).select(`custom_css,updated_at`)
                .eq(`user_id`, userId).maybeSingle();
            if (error) return undefined;
            return data ? objectToCamel(data) as { customCss: string, updatedAt: string } : null;
        },
    },
    set: {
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
    },
}
export {supabaseAccount}
