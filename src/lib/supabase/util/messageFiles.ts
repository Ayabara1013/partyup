// Files uploaded into chat messages (fableUpdates2 task 71): pictures and sounds kept by the app in the private Storage
// bucket message-files, as <game id>/<uploader's user id>/<file id>.<ext>. Only the game's members can read them,
// through addresses that expire (messageFiles.tsx asks for them). A message holds each file as a token,
// <file:<user id>/<file id>.<ext>>, as mentions are <@userId> and custom emotes <:name:id>; the game's id comes from the
// message's game. The text around it is drawn as usual and the file under it (messageEmbeds.tsx).

export type FileKind = `picture` | `sound`;

export const MESSAGE_FILE_MAX = 5 * 1024 * 1024; // the bucket's file_size_limit (5 MB)
export const FILES_PER_MESSAGE = 4;              // decision 6, as links.ts' MEDIA_MAX

// The extension each file is stored under, by the type the browser reports. Browsers name some sounds differently
// (a WAV as audio/x-wav, an M4A as audio/x-m4a, an MP3 as audio/mp3); each is saved under the bucket's own type.
const EXT_BY_TYPE: Record<string, string> = {
    'image/png': `png`, 'image/jpeg': `jpg`, 'image/gif': `gif`, 'image/webp': `webp`,
    'audio/mpeg': `mp3`, 'audio/mp3': `mp3`, 'audio/ogg': `ogg`,
    'audio/wav': `wav`, 'audio/x-wav': `wav`, 'audio/wave': `wav`, 'audio/vnd.wave': `wav`,
    'audio/mp4': `m4a`, 'audio/x-m4a': `m4a`, 'audio/m4a': `m4a`,
};
// A file the browser gives no known type for (or calls an .ogg video/ogg): by its name's ending
const EXT_BY_ENDING: Record<string, string> = {
    png: `png`, jpg: `jpg`, jpeg: `jpg`, gif: `gif`, webp: `webp`, mp3: `mp3`, ogg: `ogg`, oga: `ogg`, wav: `wav`,
    m4a: `m4a`,
};
// The bucket's allowed types (allowed_mime_types), by extension
export const TYPE_BY_EXT: Record<string, string> = {
    png: `image/png`, jpg: `image/jpeg`, gif: `image/gif`, webp: `image/webp`,
    mp3: `audio/mpeg`, ogg: `audio/ogg`, wav: `audio/wav`, m4a: `audio/mp4`,
};
const PICTURE_EXTS = new Set([`png`, `jpg`, `gif`, `webp`]);

// What the file picker offers
export const FILE_ACCEPT = [...Object.keys(EXT_BY_TYPE), ...Object.keys(EXT_BY_ENDING).map((e) => `.${e}`)].join(`,`);

// The extension a picked file is stored under, or null for one the bucket doesn't take
export function fileExt(file: { type: string, name: string }): string | null {
    const byType = EXT_BY_TYPE[file.type.toLowerCase()];
    if (byType) return byType;
    const dot = file.name.lastIndexOf(`.`);
    return dot < 0 ? null : EXT_BY_ENDING[file.name.slice(dot + 1).toLowerCase()] ?? null;
}

export const fileKind = (ext: string): FileKind => PICTURE_EXTS.has(ext) ? `picture` : `sound`;

// A file's place in the bucket under its game's folder ("<user id>/<file id>.<ext>"), and its extension
const REL_PATH = `[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(?:png|jpg|gif|webp|mp3|ogg|wav|m4a)`;
// <file:...> in message text: group 1 the file's place under its game's folder
export const FILE_TOKEN_RE = new RegExp(`<file:(${REL_PATH})>`, `g`);
export const relExt = (rel: string) => rel.slice(rel.lastIndexOf(`.`) + 1);
export const fileToken = (rel: string) => `<file:${rel}>`;
// The full place in the bucket, for an address
export const filePath = (gameId: string, rel: string) => `${gameId}/${rel}`;

// The files in a text, in order, with where each token starts and ends
export function findFiles(text: string): { rel: string, start: number, end: number }[] {
    return [...text.matchAll(FILE_TOKEN_RE)].map((m) => ({
        rel: m[1], start: m.index ?? 0, end: (m.index ?? 0) + m[0].length,
    }));
}

const label = (rel: string) => fileKind(relExt(rel)) === `picture` ? `[picture]` : `[sound]`;

// <file:...> -> [picture] or [sound], for one-line previews (the reply line, a pinned card's preview)
export const filesToLabels = (text: string) => text.replace(FILE_TOKEN_RE, (_, rel: string) => label(rel));

const LABEL_RE = /\[(?:picture|sound) \d+]/g;

// The Edit Message box: a message's files as "[picture 1]", "[sound 1]", ..., and `kept`, the token each label goes
// back to on save (labelsToFiles), so an edit keeps them; a label taken out drops that file from the message (the file
// itself stays, decision 7 (a)). A label the text already holds as words is skipped, so it stays words on save.
export function filesForEditing(text: string) {
    const kept = new Map<string, string>();
    const taken = new Set(text.replace(FILE_TOKEN_RE, ``).match(LABEL_RE) ?? []);
    const counts: Record<FileKind, number> = {picture: 0, sound: 0};
    const shown = text.replace(FILE_TOKEN_RE, (token: string, rel: string) => {
        const kind = fileKind(relExt(rel));
        let name;
        do name = `[${kind} ${++counts[kind]}]`; while (taken.has(name));
        kept.set(name, token);
        return name;
    });
    return {shown, kept};
}

export function labelsToFiles(text: string, kept: ReadonlyMap<string, string>): string {
    if (kept.size === 0) return text;
    return text.replace(LABEL_RE, (name) => kept.get(name) ?? name);
}
