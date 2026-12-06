import type {LibraryField} from "@/lib/assets/libraryStats";

// A game's items (fableUpdates2 task 82): what the GM writes about an item besides its name, kind and description, by
// the game's system (game.system). Every field is short free text ("15 gp", "3 lb", "L", "1d8"), kept in
// game_items.details by its key, as the GM library's stat block (libraryStats.ts), and saved with its cleanStats;
// empty fields aren't stored. A weapon's fields show only for a weapon, and a key the form doesn't show is kept as it
// was. Task 87 rolls a held weapon from them (the roll function's character_stats.ts itemWeaponOf): its Damage, its
// Properties (D&D 5e) or Traits (PF2e: also its Category, matched to the sheet's weapon proficiencies, and Range).

export type ItemKind = `weapon` | `armour` | `gear` | `consumable`;
export const ITEM_KINDS: { id: ItemKind, label: string }[] = [
    {id: `weapon`, label: `Weapon`},
    {id: `armour`, label: `Armour`},
    {id: `gear`, label: `Gear`},
    {id: `consumable`, label: `Consumable`},
];
export const kindLabel = (kind: string) => ITEM_KINDS.find((k) => k.id === kind)?.label ?? `Gear`;

// LibraryField's shape (`short`: the word before its value in an item's line, "Bulk L"), with a sample, and `weapon`
// for a field only a weapon has
export type ItemField = LibraryField & { placeholder: string, weapon?: boolean };

const field = (key: string, label: string, max: number, placeholder: string, extra: Partial<ItemField> = {}): ItemField =>
    ({key, label, max, placeholder, ...extra});

const ITEM_FIELDS: Record<string, ItemField[]> = {
    dnd5e: [
        field(`price`, `Price`, 40, `15 gp`),
        field(`weight`, `Weight`, 20, `3 lb`),
        field(`damage`, `Damage`, 40, `1d8`, {weapon: true}),
        field(`damageType`, `Damage type`, 40, `slashing`, {weapon: true}),
        field(`properties`, `Properties`, 200, `Versatile (1d10)`, {weapon: true}),
    ],
    pf2e: [
        field(`price`, `Price`, 40, `1 gp`),
        field(`bulk`, `Bulk`, 12, `1, L or —`, {short: `Bulk`}),
        field(`damage`, `Damage`, 40, `1d8`, {weapon: true}),
        field(`damageType`, `Damage type`, 40, `slashing`, {weapon: true}),
        field(`traits`, `Traits`, 200, `Sweep, versatile P`, {weapon: true}),
        field(`category`, `Category`, 20, `martial`, {weapon: true}),
        field(`range`, `Range`, 20, `60 ft`, {weapon: true, short: `Range`}),
    ],
};

// The fields of a game's system; none for a system without its own (name, kind and description only)
export const itemFields = (system: string | undefined): ItemField[] => ITEM_FIELDS[system ?? ``] ?? [];
// The fields shown for an item of this kind
export const fieldsFor = (fields: ItemField[], kind: string) => fields.filter((f) => !f.weapon || kind === `weapon`);

export const ITEM_LIMITS = {name: 80, description: 4000, quantity: 9999}; // as the tables' checks

// What an item's row and the sheet show under its name: "Weapon · 15 gp · 3 lb · 1d8 slashing · Versatile (1d10)"
export function itemLine(fields: ItemField[], kind: string, details: Record<string, string>): string {
    const parts = [kindLabel(kind)];
    for (const f of fieldsFor(fields, kind)) {
        const value = details[f.key];
        if (!value) continue;
        if (f.key === `damage`) parts.push([value, details.damageType].filter(Boolean).join(` `));
        else if (f.key !== `damageType` || !details.damage) parts.push(f.short ? `${f.short} ${value}` : value);
    }
    return parts.join(` · `);
}
