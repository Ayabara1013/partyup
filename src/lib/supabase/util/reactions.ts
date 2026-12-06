import {customReactionId} from "@/lib/supabase/util/emotes";

// Reactions on a chat message (fableUpdates2 task 60): game_chat_messages.reactions, one entry per emoji in the order
// each was first used, with who reacted in order. Only the database function toggle_reaction writes it.
export type Reaction = { emoji: string, users: string[] };

// A message's reactions as the chat draws them: anything unexpected reads as none, and an entry nobody is left in is
// dropped. A custom emote's entry (`custom:<id>`, task 69) is kept; the chips hide one whose emote the game no longer has.
export function readReactions(value: unknown): Reaction[] {
    if (!Array.isArray(value)) return [];
    const reactions: Reaction[] = [];
    for (const entry of value) {
        if (!entry || typeof entry !== `object`) continue;
        const {emoji, users} = entry as { emoji?: unknown, users?: unknown };
        if (typeof emoji !== `string` || !Array.isArray(users)) continue;
        if (emoji.startsWith(`custom:`) && !customReactionId(emoji)) continue;
        const ids = users.filter((id): id is string => typeof id === `string`);
        if (ids.length > 0) reactions.push({emoji, users: ids});
    }
    return reactions;
}

// The database's check on an emoji (toggle_reaction), so the app never sends one it refuses: 1 to 32 characters (code
// points, as Postgres counts them), no ASCII space or control character, at least one character outside ASCII; or a
// custom emote, `custom:<emote id>` (task 69; the database also checks it is one of the message's game's)
export function reactionEmojiOk(emoji: string): boolean {
    if (emoji.startsWith(`custom:`)) return !!customReactionId(emoji);
    const chars = [...emoji];
    if (chars.length < 1 || chars.length > 32) return false;
    let outsideAscii = false;
    for (const char of chars) {
        const code = char.codePointAt(0) ?? 0;
        if (code <= 0x20 || code === 0x7f) return false;
        if (code > 0x7f) outsideAscii = true;
    }
    return outsideAscii;
}
