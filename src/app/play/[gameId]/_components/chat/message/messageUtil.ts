import {MENTION_RE} from "@/lib/supabase/util/mentions";
import {EMOTE_TOKEN_RE, emotesToNames} from "@/lib/supabase/util/emotes";

export const mentionToken = (userId: string) => `<@${userId}>`;

// The GM and every player. `order` only changes the suggestion list in chatOptionsHook, which listed players first.
export function gameMembers(game: any, order: `gmFirst` | `playersFirst` = `gmFirst`): any[] {
    if (!game) return [];
    const members = order === `playersFirst` ? [...(game.players ?? []), game.gm] : [game.gm, ...(game.players ?? [])];
    return members.filter(Boolean);
}

export function findAuthor(game: any, playerId: string | null | undefined) {
    if (!game || !playerId) return undefined;
    return gameMembers(game).find((p: any) => p?.id === playerId);
}

export function authorName(message: any, game: any) {
    if (message.system) return `System`;
    return findAuthor(game, message.playerId)?.name ?? `Unknown player`;
}

// <@id> -> @Name
export function mentionsToNames(text: string, game: any) {
    return text.replace(MENTION_RE, (_, id) => `@${findAuthor(game, id)?.name ?? `Unknown`}`);
}

// @Name -> <@id>, longest names first so "@Ann Lee" wins over "@Ann"
export function namesToMentions(text: string, game: any) {
    const members = [...gameMembers(game)].sort((a, b) => (b.name ?? ``).length - (a.name ?? ``).length);
    let out = text;
    for (const member of members) {
        if (!member.name) continue;
        const escaped = member.name.replace(/[.*+?^${}()|[\]\\]/g, `\\$&`);
        out = out.replace(new RegExp(`@${escaped}(?![\\w])`, `g`), mentionToken(member.id));
    }
    return out;
}

// Single-line plain text for previews; CSS truncates the overflow. A custom emote shows as :name: (task 69).
export function previewText(message: any, game: any) {
    return emotesToNames(mentionsToNames(message.messageText ?? ``, game)).replace(/\s+/g, ` `).trim();
}

// A message of only one to five emotes is drawn at three times the size (fableUpdates2 task 66): true when the text
// holds nothing but emojis, custom emote tokens (<:name:id>) and white space, and one to five of them. An emoji is one
// grapheme drawn as an emoji: a pictograph in emoji form (emoji presentation or U+FE0F), a flag or a keycap, so ©,
// ™ or ↔ written as text don't count. `hasEmote`: whether the game still has a custom emote (left out while the
// game's emotes load, when every token counts). Browsers without Intl.Segmenter draw every message as usual.
const BIG_EMOTES_MAX = 5;
const FLAG_OR_KEYCAP_RE = /\p{Regional_Indicator}{2}|⃣/u;
const PICTOGRAPH_RE = /\p{Extended_Pictographic}/u;
const AS_EMOJI_RE = /\p{Emoji_Presentation}|️/u;
const isEmoji = (g: string) => FLAG_OR_KEYCAP_RE.test(g) || (PICTOGRAPH_RE.test(g) && AS_EMOJI_RE.test(g));
let graphemes: Intl.Segmenter | null | undefined;

export function isBigEmoteText(text: string, hasEmote?: (id: string) => boolean): boolean {
    graphemes ??= typeof Intl !== `undefined` && `Segmenter` in Intl
        ? new Intl.Segmenter(undefined, {granularity: `grapheme`}) : null;
    if (!graphemes) return false;
    // Split at the tokens, keeping the token's two groups: text, name, id, text, name, id, ..., text
    const parts = text.split(EMOTE_TOKEN_RE);
    let count = 0;
    for (let i = 0; i < parts.length; i += 3) {
        for (const {segment} of graphemes.segment(parts[i])) {
            if (/^\s+$/.test(segment)) continue;
            if (!isEmoji(segment) || ++count > BIG_EMOTES_MAX) return false;
        }
        const id = parts[i + 2];
        if (id === undefined) continue;
        if ((hasEmote && !hasEmote(id)) || ++count > BIG_EMOTES_MAX) return false;
    }
    return count > 0;
}

// "Today at 3:42 PM", "Yesterday at …", or the date
export function formatDiscordTime(date: Date) {
    const time = date.toLocaleTimeString([], {hour: `numeric`, minute: `2-digit`});
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (date.toDateString() === today.toDateString()) return `Today at ${time}`;
    if (date.toDateString() === yesterday.toDateString()) return `Yesterday at ${time}`;
    return `${date.toLocaleDateString()} ${time}`;
}
