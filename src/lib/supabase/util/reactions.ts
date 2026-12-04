// Reactions on a chat message (fableUpdates2 task 60): game_chat_messages.reactions, one entry per emoji in the order
// each was first used, with who reacted in order. Only the database function toggle_reaction writes it.
export type Reaction = { emoji: string, users: string[] };

// A message's reactions as the chat draws them: anything unexpected reads as none, an entry nobody is left in is
// dropped, and a custom emoji (`custom:<id>`, kept for later) is hidden until the app can draw one
export function readReactions(value: unknown): Reaction[] {
    if (!Array.isArray(value)) return [];
    const reactions: Reaction[] = [];
    for (const entry of value) {
        if (!entry || typeof entry !== `object`) continue;
        const {emoji, users} = entry as { emoji?: unknown, users?: unknown };
        if (typeof emoji !== `string` || emoji.startsWith(`custom:`) || !Array.isArray(users)) continue;
        const ids = users.filter((id): id is string => typeof id === `string`);
        if (ids.length > 0) reactions.push({emoji, users: ids});
    }
    return reactions;
}

// The database's check on an emoji (toggle_reaction), so the app never sends one it refuses: 1 to 32 characters (code
// points, as Postgres counts them), no ASCII space or control character, at least one character outside ASCII, and
// not `custom:`
export function reactionEmojiOk(emoji: string): boolean {
    const chars = [...emoji];
    if (chars.length < 1 || chars.length > 32 || emoji.startsWith(`custom:`)) return false;
    let outsideAscii = false;
    for (const char of chars) {
        const code = char.codePointAt(0) ?? 0;
        if (code <= 0x20 || code === 0x7f) return false;
        if (code > 0x7f) outsideAscii = true;
    }
    return outsideAscii;
}
