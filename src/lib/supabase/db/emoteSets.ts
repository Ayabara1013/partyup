import toast from "react-hot-toast";
import {supabase} from "@/lib/supabase/client/client";
import {EMOTE_TYPES} from "@/lib/supabase/util/emotes";
import type {Emote, EmoteSetRef} from "@/lib/supabase/util/emotes";

// The bucket a set's pictures are uploaded to (public: read by their address), one per emote:
// <owner's id>/<emote id>.<ext>
const BUCKET = `emote-sets`;

// An emote set with its emotes, by name
export type EmoteSet = EmoteSetRef & { emotes: Emote[] };

// The rows as selected below
type SetEmoteRow = { id: string, name: string, image_path: string };
type SetRow = { id: string, name: string, set_emotes: SetEmoteRow[] | null };

const SET_COLUMNS = `id, name, set_emotes(id, name, image_path)`;

const toSet = (row: SetRow): EmoteSet => {
    const ref: EmoteSetRef = {id: row.id, name: row.name};
    const emotes = (row.set_emotes ?? []).map((emote): Emote => ({
        id: emote.id,
        name: emote.name,
        url: supabase.storage.from(BUCKET).getPublicUrl(emote.image_path).data.publicUrl,
        set: ref,
    }));
    emotes.sort((a, b) => a.name.localeCompare(b.name));
    return {...ref, emotes};
};

// A GM's own emote sets (fableUpdates2 task 95; tables emote_sets, set_emotes and game_emote_sets). You read your own
// sets, and a game's members read the sets on in it; only a set's owner changes it, and only a game's GM turns their
// set on there, through the database functions below, which check the owner, the names and the limits and refuse in
// words, shown as a toast (as emotes.ts).
const supabaseEmoteSets = {
    get: {
        // How many sets you may have (my_emote_set_limit: 1 for everyone for now); null on an error
        limit: async (): Promise<number | null> => {
            const {data, error} = await supabase.rpc(`my_emote_set_limit`);
            if (error || typeof data !== `number`) {
                console.error(`Could not read how many emote sets you may have.`, error);
                return null;
            }
            return data;
        },
        // Your sets with their emotes, oldest first; null on an error. The read rule also shows the sets on in your
        // games, other people's included, so only yours are asked for.
        mine: async (userId: string): Promise<EmoteSet[] | null> => {
            const {data, error} = await supabase.from(`emote_sets`)
                .select(SET_COLUMNS).eq(`owner_id`, userId).order(`created_at`);
            if (error || !data) {
                console.error(`Could not load your emote sets.`, error);
                return null;
            }
            return (data as SetRow[]).map(toSet);
        },
        // The sets on in a game, in the order they were turned on, with their emotes; null on an error
        forGame: async (gameId: string): Promise<EmoteSet[] | null> => {
            const {data, error} = await supabase.from(`game_emote_sets`)
                .select(`emote_sets(${SET_COLUMNS})`).eq(`game_id`, gameId).order(`created_at`);
            if (error || !data) {
                console.error(`Could not load the game's emote sets.`, error);
                return null;
            }
            return (data as unknown as { emote_sets: SetRow | null }[])
                .flatMap((row) => row.emote_sets ? [toSet(row.emote_sets)] : []);
        },
    },
    set: {
        // A new set (add_emote_set); its id, or null when refused
        make: async (name: string): Promise<string | null> => {
            const {data, error} = await supabase.rpc(`add_emote_set`, {p_name: name});
            if (error || typeof data !== `string`) {
                if (error) console.error(error);
                toast.error(error?.message || `Could not make the set.`);
                return null;
            }
            return data;
        },
        rename: async (setId: string, name: string): Promise<boolean> => {
            const {error} = await supabase.rpc(`rename_emote_set`, {p_set_id: setId, p_name: name});
            if (error) toast.error(error.message || `Could not rename the set.`);
            return !error;
        },
        // The set, with its emotes and the games it's on in, then its pictures; if they can't be removed the set is
        // still gone (the files stay unused)
        remove: async (setId: string): Promise<boolean> => {
            const {data, error} = await supabase.rpc(`delete_emote_set`, {p_set_id: setId});
            if (error) {
                toast.error(error.message || `Could not delete the set.`);
                return false;
            }
            const paths = Array.isArray(data) ? data.filter((path): path is string => typeof path === `string`) : [];
            if (paths.length > 0) {
                const {error: removeError} = await supabase.storage.from(BUCKET).remove(paths);
                if (removeError) console.error(`The set is deleted, but its pictures could not be removed.`, removeError);
            }
            return true;
        },
        // The picture first (the bucket checks its size and type), into your own folder, then the row, which
        // add_set_emote refuses without the picture; a refused row takes its picture away again
        addEmote: async (setId: string, userId: string, name: string, file: File): Promise<boolean> => {
            const ext = EMOTE_TYPES[file.type];
            if (!ext) {
                toast.error(`A picture must be PNG, GIF, WebP or JPEG.`);
                return false;
            }
            const id = crypto.randomUUID();
            const path = `${userId}/${id}.${ext}`;
            const bucket = supabase.storage.from(BUCKET);
            // Never replaced (a new picture is a new emote), so browsers may keep it
            const {error: uploadError} = await bucket.upload(path, file,
                {contentType: file.type, upsert: false, cacheControl: `31536000`});
            if (uploadError) {
                console.error(uploadError);
                toast.error(uploadError.message || `Could not upload the picture.`);
                return false;
            }
            const {error} = await supabase.rpc(`add_set_emote`,
                {p_set_id: setId, p_id: id, p_name: name, p_ext: ext});
            if (error) {
                console.error(error);
                toast.error(error.message || `Could not add the emote.`);
                const {error: removeError} = await bucket.remove([path]);
                if (removeError) console.error(`Could not remove the refused emote's picture.`, removeError);
                return false;
            }
            return true;
        },
        renameEmote: async (emoteId: string, name: string): Promise<boolean> => {
            const {error} = await supabase.rpc(`rename_set_emote`, {p_emote_id: emoteId, p_name: name});
            if (error) toast.error(error.message || `Could not rename the emote.`);
            return !error;
        },
        // The row, then its picture (as emotes.ts remove)
        removeEmote: async (emoteId: string): Promise<boolean> => {
            const {data, error} = await supabase.rpc(`delete_set_emote`, {p_emote_id: emoteId});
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
        // Your set on or off in a game you run as GM (set_game_emote_set)
        turn: async (gameId: string, setId: string, on: boolean): Promise<boolean> => {
            const {error} = await supabase.rpc(`set_game_emote_set`, {p_game_id: gameId, p_set_id: setId, p_on: on});
            if (error) toast.error(error.message || `Could not change the game's emote sets.`);
            return !error;
        },
    },
};
export {supabaseEmoteSets};
