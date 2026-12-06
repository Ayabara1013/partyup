// The GM library's stat block (fableUpdates2 task 68): one for people and creatures alike, by the game's system
// (game.system). Every field is short free text ("27 (5d8 + 5)", "16 (+3)", "d8"), kept in game_library.stats by its
// key; empty fields aren't stored. A key two systems share (ac, hp, speed, actions) carries over if the system changes,
// and a key the current system doesn't show is kept as it was.

export type LibraryField = {
    key: string;
    label: string;
    max: number;     // the most characters
    long?: boolean;  // a text area, drawn under the others (attacks and actions, stunts)
    short?: string;  // shown on the entry's block: "AC 15"; "" shows the value alone
};

const text = (key: string, label: string, max: number, extra: Partial<LibraryField> = {}): LibraryField =>
    ({key, label, max, ...extra});
const scores = (labels: string[], max: number) => labels.map((label) => text(label.toLowerCase(), label, max));

const LIBRARY_FIELDS: Record<string, LibraryField[]> = {
    dnd5e: [
        text(`ac`, `Armour class`, 40, {short: `AC`}),
        text(`hp`, `Hit points`, 40, {short: `HP`}),
        text(`speed`, `Speed`, 80),
        ...scores([`STR`, `DEX`, `CON`, `INT`, `WIS`, `CHA`], 12),
        text(`saves`, `Saves`, 200),
        text(`actions`, `Attacks and actions`, 4000, {long: true}),
    ],
    pf2e: [
        text(`ac`, `Armour class`, 40, {short: `AC`}),
        text(`hp`, `Hit points`, 40, {short: `HP`}),
        text(`speed`, `Speed`, 80),
        ...scores([`Str`, `Dex`, `Con`, `Int`, `Wis`, `Cha`], 12),
        text(`fort`, `Fortitude`, 12),
        text(`ref`, `Reflex`, 12),
        text(`will`, `Will`, 12),
        text(`actions`, `Attacks and actions`, 4000, {long: true}),
    ],
    // Fate Accelerated has no armour class or ability scores: aspects, the six approaches, stress and stunts
    fae: [
        text(`concept`, `High concept`, 120, {short: ``}),
        text(`trouble`, `Trouble`, 120),
        ...scores([`Careful`, `Clever`, `Flashy`, `Forceful`, `Quick`, `Sneaky`], 4),
        text(`stress`, `Stress`, 40),
        text(`aspects`, `Other aspects`, 1000, {long: true}),
        text(`stunts`, `Stunts`, 4000, {long: true}),
    ],
    // Savage Worlds: attributes as dice, Pace, Parry and Toughness
    swade: [
        ...scores([`Agility`, `Smarts`, `Spirit`, `Strength`, `Vigor`], 8),
        text(`pace`, `Pace`, 12),
        text(`parry`, `Parry`, 12, {short: `Parry`}),
        text(`toughness`, `Toughness`, 20, {short: `Toughness`}),
        text(`skills`, `Skills`, 1000, {long: true}),
        text(`actions`, `Edges, abilities and attacks`, 4000, {long: true}),
    ],
};

// The fields of a game's system; none for a system without its own (name, picture and notes only)
export const libraryFields = (system: string | undefined): LibraryField[] => LIBRARY_FIELDS[system ?? ``] ?? [];

export const LIBRARY_PICTURE_MAX = 5 * 1024 * 1024; // the bucket's file_size_limit (5 MB)
export const LIBRARY_PICTURE_ACCEPT = `image/png,image/jpeg,image/gif,image/webp,.png,.jpg,.jpeg,.gif,.webp`;
export const LIBRARY_LIMITS = {name: 80, link: 2048, notes: 10000}; // as the table's checks

// What an entry's block shows under its name: "AC 15 · HP 27"
export function blockStats(fields: LibraryField[], stats: Record<string, string>): string {
    return fields.filter((f) => f.short !== undefined && stats[f.key])
        .map((f) => f.short ? `${f.short} ${stats[f.key]}` : stats[f.key]).join(` · `);
}

// The stats to save: the entry's own, with the shown fields as edited (trimmed, cut to their length; empty ones taken
// out). Keys the system doesn't show stay as they were.
export function cleanStats(fields: LibraryField[], base: Record<string, string>, edited: Record<string, string>) {
    const out: Record<string, string> = {...base};
    for (const f of fields) {
        const value = (edited[f.key] ?? ``).trim().slice(0, f.max);
        if (value) out[f.key] = value;
        else delete out[f.key];
    }
    return out;
}

// The search: every word of it somewhere in the name or the notes, whatever the case
export function matchesSearch(name: string, notes: string, query: string): boolean {
    const haystack = `${name}\n${notes}`.toLowerCase();
    return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
}
