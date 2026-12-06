import toast from "react-hot-toast";
import {supabase} from "@/lib/supabase/client/client";
import {EMOTE_TYPES} from "@/lib/supabase/util/emotes";
import type {Emote} from "@/lib/supabase/util/emotes";

// The bucket the pictures are uploaded to (public: read by their address), one per emote: <game id>/<emote id>.<ext>
const BUCKET = `game-emotes`;

// A game_emotes row as selected below
type EmoteRow = { id: string, name: string, image_path: string };

const toEmote = (row: EmoteRow): Emote => ({
    id: row.id,
    name: row.name,
    url: supabase.storage.from(BUCKET).getPublicUrl(row.image_path).data.publicUrl,
});

// A game's custom emotes (fableUpdates2 task 69; table game_emotes). Its members read them; only its GM changes them,
// through the database functions add_emote, rename_emote and delete_emote, which check the GM, the name and the limit
// and refuse in words, shown as a toast (as the tag functions, tags.ts).
const supabaseEmotes = {
    get: {
        // A game's emotes by name; null on an error (the page keeps the list it had)
        list: async (gameId: string): Promise<Emote[] | null> => {
            const {data, error} = await supabase.from(`game_emotes`)
                .select(`id, name, image_path`).eq(`game_id`, gameId).order(`name`);
            if (error || !data) {
                console.error(`Could not load the game's emotes.`, error);
                return null;
            }
            return (data as EmoteRow[]).map(toEmote);
        },
    },
    set: {
        // The picture first (the bucket checks its size and type), then the row, which add_emote refuses without the
        // picture; a refused row takes its picture away again
        add: async (gameId: string, name: string, file: File): Promise<boolean> => {
            const ext = EMOTE_TYPES[file.type];
            if (!ext) {
                toast.error(`A picture must be PNG, GIF, WebP or JPEG.`);
                return false;
            }
            const id = crypto.randomUUID();
            const path = `${gameId}/${id}.${ext}`;
            const bucket = supabase.storage.from(BUCKET);
            // Never replaced (a new picture is a new emote), so browsers may keep it
            const {error: uploadError} = await bucket.upload(path, file,
                {contentType: file.type, upsert: false, cacheControl: `31536000`});
            if (uploadError) {
                console.error(uploadError);
                toast.error(uploadError.message || `Could not upload the picture.`);
                return false;
            }
            const {error} = await supabase.rpc(`add_emote`, {p_game_id: gameId, p_id: id, p_name: name, p_ext: ext});
            if (error) {
                console.error(error);
                toast.error(error.message || `Could not add the emote.`);
                const {error: removeError} = await bucket.remove([path]);
                if (removeError) console.error(`Could not remove the refused emote's picture.`, removeError);
                return false;
            }
            return true;
        },
        rename: async (emoteId: string, name: string): Promise<boolean> => {
            const {error} = await supabase.rpc(`rename_emote`, {p_emote_id: emoteId, p_name: name});
            if (error) toast.error(error.message || `Could not rename the emote.`);
            return !error;
        },
        // The row, then its picture; if the picture can't be removed the emote is still gone (the file stays unused)
        remove: async (emoteId: string): Promise<boolean> => {
            const {data, error} = await supabase.rpc(`delete_emote`, {p_emote_id: emoteId});
            if (error) {
                toast.error(error.message || `Could not delete the emote.`);
                return false;
            }
            if (typeof data === `string`) {
                const {error: removeError} = await supabase.storage.from(BUCKET).remove([data]);
                if (removeError) console.error(`The emote is deleted, but its picture could not be removed.`, removeError);
            }
            return true;
        },
    },
};
export {supabaseEmotes};
