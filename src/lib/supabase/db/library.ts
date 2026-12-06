import toast from "react-hot-toast";
import {supabase} from "@/lib/supabase/client/client";
import {fileExt, fileKind, TYPE_BY_EXT} from "@/lib/supabase/util/messageFiles";
import {LIBRARY_PICTURE_MAX} from "@/lib/assets/libraryStats";

// The GM library (fableUpdates2 task 68): a game's people and creatures, in the table game_library, read and written
// only by the game's GM (its rules). An entry's picture is a link (image_url) or a file uploaded into the private
// bucket library-pictures (image_path, <game id>/<file id>.<ext>), which only the game's GM can upload, read and
// remove; the app shows those through addresses that work for an hour. A new picture is a new file, never replaced.
// Task 73: the GM shows an entry to every member or to chosen players (shown_all, shown_to) and posts its card in the
// chat; players read only a shown entry's picture, name and description for players (player_notes), through the
// function library_cards, never its stats or notes, and its uploaded picture through the bucket's rule for shown ones.
const TABLE = `game_library`;
const BUCKET = `library-pictures`;
export const ADDRESS_SECONDS = 60 * 60;
export const PLAYER_NOTES_MAX = 2000; // the column's check

export type LibraryEntry = {
    id: string;
    name: string;
    imageUrl: string;  // a link (https://), or ""
    imagePath: string; // an uploaded picture's place in the bucket, or ""
    notes: string;
    stats: Record<string, string>; // the stat block by key (libraryStats.ts)
    playerNotes: string; // the description for players (task 73)
    shownAll: boolean;   // shown to every member of the game
    shownTo: string[];   // shown to these players
};
// What the edit form saves; who sees it changes only through show and takeBack
export type LibraryValues = Omit<LibraryEntry, `id` | `shownAll` | `shownTo`>;
export type PictureAddress = { url: string, expires: number }; // expires: ms since the epoch
// A shown entry as a member reads it (library_cards): `shown` is false only for the GM, on an entry taken back
export type LibraryCard = {
    id: string, name: string, imageUrl: string, imagePath: string, playerNotes: string, shown: boolean
};

type LibraryRow = {
    id: string, name: string, image_url: string, image_path: string, notes: string, stats: unknown,
    player_notes: string, shown_all: boolean, shown_to: string[] | null,
};
const COLUMNS = `id, name, image_url, image_path, notes, stats, player_notes, shown_all, shown_to`;

// Stats as saved: an object of strings (anything else is left out)
const readStats = (stats: unknown): Record<string, string> =>
    stats && typeof stats === `object` && !Array.isArray(stats)
        ? Object.fromEntries(Object.entries(stats).filter(([, v]) => typeof v === `string`)) as Record<string, string>
        : {};

const fromRow = (row: LibraryRow): LibraryEntry => ({
    id: row.id, name: row.name, imageUrl: row.image_url, imagePath: row.image_path, notes: row.notes,
    stats: readStats(row.stats), playerNotes: row.player_notes ?? ``, shownAll: !!row.shown_all,
    shownTo: row.shown_to ?? [],
});
const toRow = (v: LibraryValues) => ({
    name: v.name.trim(), image_url: v.imageUrl.trim(), image_path: v.imagePath, notes: v.notes.trim(), stats: v.stats,
    player_notes: v.playerNotes.trim(),
});

type CardRow = {
    id: string, name: string, image_url: string | null, image_path: string | null, player_notes: string | null,
    shown: boolean | null,
};

const fail = (error: { message?: string } | null, words: string) => {
    console.error(words, error);
    toast.error(words);
    return null;
};

const supabaseLibrary = {
    get: {
        // A game's entries by name; null on an error
        list: async (gameId: string): Promise<LibraryEntry[] | null> => {
            const {data, error} = await supabase.from(TABLE).select(COLUMNS).eq(`game_id`, gameId).order(`name`);
            if (error || !data) {
                console.error(`Could not load the library.`, error);
                return null;
            }
            return (data as LibraryRow[]).map(fromRow);
        },
        // The cards asked about (at most 100 ids): the GM's own entries, a member's shown to them; an entry the
        // answer leaves out isn't shown to the caller (or is gone). Null on an error.
        cards: async (ids: string[]): Promise<LibraryCard[] | null> => {
            const {data, error} = await supabase.rpc(`library_cards`, {p_ids: ids});
            if (error || !Array.isArray(data)) {
                console.error(`Could not load the library's cards.`, error);
                return null;
            }
            return (data as CardRow[]).map((row) => ({
                id: row.id, name: row.name, imageUrl: row.image_url ?? ``, imagePath: row.image_path ?? ``,
                playerNotes: row.player_notes ?? ``, shown: !!row.shown,
            }));
        },
    },
    set: {
        // The saved entry, or null with a toast
        add: async (gameId: string, values: LibraryValues): Promise<LibraryEntry | null> => {
            const {data, error} = await supabase.from(TABLE).insert({game_id: gameId, ...toRow(values)})
                .select(COLUMNS).single();
            return error || !data ? fail(error, `Could not add the entry.`) : fromRow(data as LibraryRow);
        },
        update: async (id: string, values: LibraryValues): Promise<LibraryEntry | null> => {
            const {data, error} = await supabase.from(TABLE).update(toRow(values)).eq(`id`, id)
                .select(COLUMNS).single();
            return error || !data ? fail(error, `Could not save the entry.`) : fromRow(data as LibraryRow);
        },
        remove: async (id: string): Promise<boolean> => {
            const {error} = await supabase.from(TABLE).delete().eq(`id`, id);
            if (!error) return true;
            fail(error, `Could not delete the entry.`);
            return false;
        },
        // Shows the entry to every member (`all`), or to more players: added to those it's already shown to. The saved
        // entry, or null with a toast.
        show: async (entry: LibraryEntry, to: `all` | string[]): Promise<LibraryEntry | null> => {
            const change = to === `all` ? {shown_all: true} : {shown_to: [...new Set([...entry.shownTo, ...to])]};
            const {data, error} = await supabase.from(TABLE).update(change).eq(`id`, entry.id)
                .select(COLUMNS).single();
            return error || !data ? fail(error, `Could not show ${entry.name}.`) : fromRow(data as LibraryRow);
        },
        // Shown to nobody: its cards say "No longer shown."
        takeBack: async (entry: LibraryEntry): Promise<LibraryEntry | null> => {
            const {data, error} = await supabase.from(TABLE).update({shown_all: false, shown_to: []}).eq(`id`, entry.id)
                .select(COLUMNS).single();
            return error || !data ? fail(error, `Could not take back ${entry.name}.`) : fromRow(data as LibraryRow);
        },
    },
    pictures: {
        // Uploads a picked picture into the game's folder; its place in the bucket, or null with a toast saying why
        upload: async (gameId: string, file: File): Promise<string | null> => {
            const ext = fileExt(file);
            if (!ext || fileKind(ext) !== `picture`) {
                toast.error(`"${file.name}" isn't a picture (PNG, JPEG, GIF, WebP).`);
                return null;
            }
            if (file.size > LIBRARY_PICTURE_MAX) {
                toast.error(`"${file.name}" is over 5 MB.`);
                return null;
            }
            const path = `${gameId}/${crypto.randomUUID()}.${ext}`;
            const {error} = await supabase.storage.from(BUCKET).upload(path, file,
                {contentType: TYPE_BY_EXT[ext], upsert: false, cacheControl: `31536000`});
            return error ? fail(error, `Could not upload "${file.name}".`) : path;
        },
        // A copy of an uploaded picture under a new file id (a copied entry gets its own), or null with a toast
        copy: async (path: string, gameId: string): Promise<string | null> => {
            const to = `${gameId}/${crypto.randomUUID()}${path.slice(path.lastIndexOf(`.`))}`;
            const {error} = await supabase.storage.from(BUCKET).copy(path, to);
            return error ? fail(error, `Could not copy the picture.`) : to;
        },
        // Pictures no entry uses any more; a failure only logs
        remove: async (paths: string[]) => {
            const places = paths.filter(Boolean);
            if (places.length === 0) return;
            const {error} = await supabase.storage.from(BUCKET).remove(places);
            if (error) console.error(`Could not remove the library's old pictures.`, error);
        },
        // Addresses for pictures, an hour each unless `seconds` says otherwise (players' cards: 10 minutes), in one
        // request; one that can't be had is left out; null on a failure
        addresses: async (paths: string[], seconds = ADDRESS_SECONDS): Promise<Map<string, PictureAddress> | null> => {
            const expires = Date.now() + seconds * 1000;
            const {data, error} = await supabase.storage.from(BUCKET).createSignedUrls(paths, seconds);
            if (error || !data) {
                console.error(`Could not get the library's pictures.`, error);
                return null;
            }
            const found = new Map<string, PictureAddress>();
            for (const item of data) {
                if (item.path && item.signedUrl && !item.error) found.set(item.path, {url: item.signedUrl, expires});
            }
            return found;
        },
    },
};
export {supabaseLibrary};
