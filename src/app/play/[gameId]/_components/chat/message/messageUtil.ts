import {MENTION_RE} from "@/lib/supabase/util/mentions";
import {EMOTE_TOKEN_RE, emotesToNames} from "@/lib/supabase/util/emotes";
import {filesToLabels} from "@/lib/supabase/util/messageFiles";
import {cardsToLabels} from "@/lib/supabase/util/libraryCards";
import {isRollCommand} from "@/lib/assets/rollPrompts";
import markdownParser from "@/components/slatejs/util/markdownParser";

export const mentionToken = (userId: string) => `<@${userId}>`;

// The GM and every player. `order` only changes the suggestion list in chatOptionsHook, which listed players first.
export function gameMembers(game: any, order: `gmFirst` | `playersFirst` = `gmFirst`): any[] {
    if (!game) return [];
    const members = order === `playersFirst` ? [...(game.players ?? []), game.gm] : [game.gm, ...(game.players ?? [])];
    return members.filter(Boolean);
}

// The members first, then the people the play page read besides them: removed players and players seated since it
// loaded (game.otherPeople, fableUpdates2 task 78), so their messages keep their names, pictures and colours
export function findAuthor(game: any, playerId: string | null | undefined) {
    if (!game || !playerId) return undefined;
    return gameMembers(game).find((p: any) => p?.id === playerId)
        ?? (game.otherPeople ?? []).find((p: { id?: string } | null) => p?.id === playerId);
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

// Whether a message's markdown is drawn (fableUpdates2 task 72): not on a dice result (a system row) or a /roll message,
// whose formulas use * for times (decision 5)
export const marksShown = (message: { system?: boolean | null, messageText?: string | null }) =>
    !message.system && !isRollCommand(message.messageText);

// Single-line plain text for previews; CSS truncates the overflow. A custom emote shows as :name: (task 69).
// Uploaded files read "[picture]" / "[sound]" (fableUpdates2 task 71), a library card "[card]" (task 73). Markdown's marks
// are taken out and a spoiler reads "[spoiler]" (task 72).
export function previewText(message: any, game: any) {
    const text = message.messageText ?? ``;
    const plain = marksShown(message) ? markdownParser.toPreview(text) : text;
    return cardsToLabels(filesToLabels(emotesToNames(mentionsToNames(plain, game))))
        .replace(/\s+/g, ` `).trim();
}

// The label of a row only some members read (visible_to, fableUpdates2 task 32), or null: "GM ONLY" when no player
// reads it (an empty list: secret prompts, their rolls, the hidden DC); a list of players (a library card shown to
// chosen players, task 73) reads "Shown to Anna, Tony" for the GM, and has no label for its players. A player's prompt
// hidden from the GM and its replies (task 88) read "Hidden from the GM until Dec 10, 2:00 PM" for their players
// until then (the GM doesn't have them before); after it, "Shown to …" for the GM and nothing for its players.
export function visibilityLabel(
    message: { visibleTo?: string[] | null, gmHiddenUntil?: string | null }, game: unknown, isGm: boolean,
): { gmOnly: boolean, text: string } | null {
    if (!Array.isArray(message.visibleTo)) return null;
    if (message.visibleTo.length === 0) return {gmOnly: true, text: `GM ONLY`};
    const hiddenUntil = message.gmHiddenUntil ? Date.parse(message.gmHiddenUntil) : NaN;
    if (!isGm && hiddenUntil > Date.now()) {
        const until = new Date(hiddenUntil).toLocaleString([], {month: `short`, day: `numeric`, hour: `numeric`, minute: `2-digit`});
        return {gmOnly: false, text: `Hidden from the GM until ${until}`};
    }
    if (!isGm) return null;
    const names = message.visibleTo.map((id) => findAuthor(game, id)?.name ?? `a former player`);
    return {gmOnly: false, text: `Shown to ${names.join(`, `)}`};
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
