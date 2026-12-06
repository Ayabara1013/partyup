import toast from "react-hot-toast";
import {supabase} from "@/lib/supabase/client/client";
import {fileExt, filePath, MESSAGE_FILE_MAX, TYPE_BY_EXT} from "@/lib/supabase/util/messageFiles";

// The private bucket chat messages' files go to (fableUpdates2 task 71): <game id>/<uploader's user id>/<file id>.<ext>.
// Its rules (storage.objects): the game's GM may upload, a seated player too while the GM's "Players can upload files"
// is on, under the game's file limit (none for now); the game's members may read; an uploader may remove their own.
const BUCKET = `message-files`;
// How long an address works (decision 1 (a): about an hour; messageFiles.tsx asks for new ones)
export const ADDRESS_SECONDS = 60 * 60;

export type FileAddress = { url: string, expires: number }; // expires: ms since the epoch

const supabaseMessageFiles = {
    // Uploads a picked file into the game's folder, under your own. Returns its place under the game's folder
    // ("<user id>/<file id>.<ext>", what the message's token holds), or null with a toast saying why. Never replaced (a
    // new file is a new id), so browsers may keep it.
    upload: async (gameId: string, userId: string, file: File): Promise<string | null> => {
        const ext = fileExt(file);
        if (!ext) {
            toast.error(`"${file.name}" isn't a picture (PNG, JPEG, GIF, WebP) or a sound (MP3, OGG, WAV, M4A).`);
            return null;
        }
        if (file.size > MESSAGE_FILE_MAX) {
            toast.error(`"${file.name}" is over 5 MB.`);
            return null;
        }
        const rel = `${userId}/${crypto.randomUUID()}.${ext}`;
        const {error} = await supabase.storage.from(BUCKET).upload(filePath(gameId, rel), file,
            {contentType: TYPE_BY_EXT[ext], upsert: false, cacheControl: `31536000`});
        if (error) {
            console.error(error);
            // A refused rule comes back as a row-level security error: the GM turned uploads off, or the game is full
            toast.error(/row-level security/i.test(error.message)
                ? `You can't upload files in this game right now.`
                : error.message || `Could not upload "${file.name}".`);
            return null;
        }
        return rel;
    },

    // Your own files taken out of a message before it was sent (places under the game's folder); a failure only logs
    remove: async (gameId: string, rels: string[]) => {
        if (rels.length === 0) return;
        const {error} = await supabase.storage.from(BUCKET).remove(rels.map((rel) => filePath(gameId, rel)));
        if (error) console.error(`Could not remove files taken out of a message.`, error);
    },

    // Addresses for files (full places in the bucket), an hour each, in one request. A file whose address can't be had
    // (not a member, no such file) is left out; null when the request fails.
    addresses: async (paths: string[]): Promise<Map<string, FileAddress> | null> => {
        const expires = Date.now() + ADDRESS_SECONDS * 1000;
        const {data, error} = await supabase.storage.from(BUCKET).createSignedUrls(paths, ADDRESS_SECONDS);
        if (error || !data) {
            console.error(`Could not get the files' addresses.`, error);
            return null;
        }
        const found = new Map<string, FileAddress>();
        for (const item of data) {
            if (item.path && item.signedUrl && !item.error) found.set(item.path, {url: item.signedUrl, expires});
        }
        return found;
    },
};
export {supabaseMessageFiles};
