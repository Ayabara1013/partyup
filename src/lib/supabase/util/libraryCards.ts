// A GM library entry shown to players (fableUpdates2 task 73). The card the GM posts in the chat is a message holding
// the entry as a token, <entry:<entry id>>, as an uploaded file is <file:...> (messageFiles.ts). The text around it is
// drawn as usual and the card under it (libraryCards.tsx), from what the entry is now (library_cards): its picture, name
// and description for players, or "No longer shown." once the GM takes it back or for someone it wasn't shown to.

const UUID = `[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`;
// <entry:...> in message text: group 1 the entry's id
export const ENTRY_TOKEN_RE = new RegExp(`<entry:(${UUID})>`, `g`);
export const entryToken = (id: string) => `<entry:${id}>`;

// The entries in a text, in order, each once
export function findEntries(text: string): string[] {
    return [...new Set([...text.matchAll(ENTRY_TOKEN_RE)].map((m) => m[1]))];
}

// The text with its cards taken out: what is left to draw as text
export const withoutEntries = (text: string) => text.replace(ENTRY_TOKEN_RE, ``);

// <entry:...> -> [card], for one-line previews (the reply line, a pinned card's preview)
export const cardsToLabels = (text: string) => text.replace(ENTRY_TOKEN_RE, `[card]`);
