// Dice results drawn inside their roll's row (fableUpdates2 task 43). The command_roll edge function writes a result
// as a system row replying to its /roll message, so a result is a system row with replyTo pointing at a non-system
// row. The GM's "Apply" notes (apply_to_character, fableUpdates2 task 84) are system rows too, but reply to a result,
// so they stay rows of their own. Pure, so a scratch test can run it.

type ChatRow = { id: string, system?: unknown, replyTo?: string | null };

// One chat's drawn messages, in order: the messages that are rows (kept), each roll's results in order (by the roll's
// id), and each attached result's roll. A result attaches when the message it replies to is a non-system message of
// the same list; otherwise (its roll deleted and hidden, in another chat, or not loaded) it stays a row of its own.
export function attachResults<T extends ChatRow>(messages: T[]) {
    const rolls = new Set(messages.filter((m) => !m.system).map((m) => m.id));
    const kept: T[] = [];
    const results = new Map<string, T[]>();
    const attachedTo = new Map<string, string>();
    for (const m of messages) {
        if (m.system && m.replyTo && rolls.has(m.replyTo)) {
            results.set(m.replyTo, [...(results.get(m.replyTo) ?? []), m]);
            attachedTo.set(m.id, m.replyTo);
        } else {
            kept.push(m);
        }
    }
    return {kept, results, attachedTo};
}

// A chat's pinned list without the results whose roll is pinned too: the roll's card shows them
export function pinnedWithoutAttached<T extends ChatRow>(pinned: T[]): T[] {
    const rolls = new Set(pinned.filter((m) => !m.system).map((m) => m.id));
    return pinned.filter((m) => !(m.system && m.replyTo && rolls.has(m.replyTo)));
}
