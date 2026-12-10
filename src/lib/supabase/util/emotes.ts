// Custom emotes (fableUpdates2 task 69): each game's own pictures, added by its GM (table game_emotes, Storage bucket
// game-emotes). Stored in message text as <:name:id>, as mentions are <@userId>, so a renamed emote keeps working and
// a deleted one still shows its name; a reaction with one is `custom:<id>` (the database's toggle_reaction).
// Task 95: a GM's own emote set (tables emote_sets and set_emotes, bucket emote-sets), turned on in any game they run
// as GM (game_emote_sets); there its emotes are used like the game's own, with the same tokens.
export type EmoteSetRef = { id: string, name: string };
// set: the emote set it comes from (task 95); none for the game's own
export type Emote = { id: string, name: string, url: string, set?: EmoteSetRef };

export const EMOTE_MAX = 10; // per game (add_emote)
export const SET_EMOTE_MAX = 30; // per set (add_set_emote)
export const EMOTE_FILE_MAX = 256 * 1024; // the bucket's file_size_limit
// The bucket's allowed types, with the extension each picture is stored under (add_emote's p_ext)
export const EMOTE_TYPES: Record<string, string> = {
    'image/png': `png`, 'image/gif': `gif`, 'image/webp': `webp`, 'image/jpeg': `jpg`,
};

// A name: 2 to 32 letters, digits or _ (the table's check); unique in a game, or in a set, whatever its case
export const EMOTE_NAME_RE = /^[A-Za-z0-9_]{2,32}$/;

// A set's name (task 95): 1 to 32 characters once trimmed, no control characters (emote_sets' check, which counts
// characters as Postgres does, not UTF-16 units); unique among your sets whatever its case
export const EMOTE_SET_NAME_MAX = 32;
export function emoteSetNameOk(name: string): boolean {
    const chars = [...name];
    return chars.length >= 1 && chars.length <= EMOTE_SET_NAME_MAX && name === name.trim()
        && !chars.some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
}
const UUID = `[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`;
// <:name:id> in message text: group 1 the name it was sent with, group 2 the emote's id
export const EMOTE_TOKEN_RE = new RegExp(`<:([A-Za-z0-9_]{2,32}):(${UUID})>`, `g`);

export const emoteToken = (emote: Pick<Emote, `id` | `name`>) => `<:${emote.name}:${emote.id}>`;

// "<:name:id>" -> its name and id, or undefined when the string isn't exactly one token
const EMOTE_ONLY_RE = new RegExp(`^<:([A-Za-z0-9_]{2,32}):(${UUID})>$`);
export function emoteTokenParts(value: string): { name: string, id: string } | undefined {
    const match = EMOTE_ONLY_RE.exec(value);
    return match ? {name: match[1], id: match[2]} : undefined;
}

// <:name:id> -> :name: (single-line previews; the Edit Message box uses emotesForEditing)
export const emotesToNames = (text: string) => text.replace(EMOTE_TOKEN_RE, (_, name: string) => `:${name}:`);

// What namesToEmotes leaves as it is: tokens, mentions, and a /roll's [...] (whose "[athletics:con:expertise]" has
// colons of its own)
const KEEP_RE = new RegExp(`(<:[A-Za-z0-9_]{2,32}:${UUID}>|<@[0-9a-fA-F-]{36}>|\\[[^\\]\\n]*\\])`);

// A :name: typed in full -> that emote of the game (any case), on send and when an edit is saved. Commands (a line
// starting with "/") are sent as typed, so a roll's text never changes. `kept` (an edit, emotesForEditing): the
// edited message's own emotes by the :name: the box showed, put back first, commands included. Two with one name
// (task 95: the game's own and a set's, or two sets'): the first in `emotes` wins, so the game's own, then the sets in
// the order they were turned on.
export function namesToEmotes(text: string, emotes: Emote[], kept?: ReadonlyMap<string, string>): string {
    const command = text.trimStart().startsWith(`/`);
    const byName = new Map<string, string>();
    if (!command) {
        for (const emote of emotes) {
            const key = emote.name.toLowerCase();
            if (!byName.has(key)) byName.set(key, emoteToken(emote));
        }
    }
    kept?.forEach((token, name) => byName.set(name, token));
    if (byName.size === 0 || !text.includes(`:`)) return text;
    return text.split(KEEP_RE).map((part, i) => i % 2 === 1 ? part
        : part.replace(/:([A-Za-z0-9_]{2,32}):/g, (typed, name: string) => byName.get(name.toLowerCase()) ?? typed))
        .join(``);
}

// The Edit Message box: a message's emotes as :name:, under the current name of each the game has (a renamed one) or
// the name it was sent with (a deleted one), and `kept`, the token each such :name: goes back to on save (the
// current name's for the game's, the message's own for a deleted one), so an edit never loses them. A second, other
// emote under a :name: already used (task 95: the game's own and a set's can share a name) stays as its token, which
// a save keeps as it is, so neither turns into the other.
export function emotesForEditing(text: string, byId: ReadonlyMap<string, Emote>) {
    const kept = new Map<string, string>();
    const shown = text.replace(EMOTE_TOKEN_RE, (token: string, name: string, id: string) => {
        const emote = byId.get(id);
        const label = emote?.name ?? name;
        const back = emote ? emoteToken(emote) : token;
        const key = label.toLowerCase();
        if (kept.has(key) && kept.get(key) !== back) return token;
        kept.set(key, back);
        return `:${label}:`;
    });
    return {shown, kept};
}

// A reaction with a custom emote (toggle_reaction checks it is one of the message's game's emotes, or since task 95
// of a set on in that game)
const CUSTOM_REACTION_RE = new RegExp(`^custom:(${UUID})$`);
export const customReaction = (emoteId: string) => `custom:${emoteId}`;
export const customReactionId = (emoji: string): string | undefined => CUSTOM_REACTION_RE.exec(emoji)?.[1];
