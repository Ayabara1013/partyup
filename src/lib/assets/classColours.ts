// A user's chat colour defaults from their character's class (owner, 2026-11-13: "use official Magic the Gathering
// class colours as a base"). Magic publishes colour names, not codes, so the five base colours are picked by eye for
// the dark theme (black is a grey, a true black would not show on a dark panel). The class table follows the Class
// cards of "Adventures in the Forgotten Realms"; a class with two colours takes the first (Bard red and green, Fighter
// red and white, Monk white and blue, Rogue blue and black, Sorcerer blue and red). Pathfinder 2e classes that share a
// D&D class's name take its colour; the others (Alchemist, Champion, Investigator, Oracle, Swashbuckler, Witch) have no
// default (fableUpdates2 task 22).
import type {CharacterSheet} from "@/lib/assets/classes/characterSheet";

export const BASE_COLOURS = [
    {name: `White`, value: `#f8f6d8`},
    {name: `Blue`, value: `#0e68ab`},
    {name: `Black`, value: `#a69f9d`},
    {name: `Red`, value: `#d3202a`},
    {name: `Green`, value: `#00733e`},
] as const;

type BaseName = (typeof BASE_COLOURS)[number][`name`];

const CLASS_COLOURS: Record<string, BaseName> = {
    barbarian: `Red`,
    bard: `Red`,
    cleric: `White`,
    druid: `Green`,
    fighter: `Red`,
    monk: `White`,
    paladin: `White`,
    ranger: `Green`,
    rogue: `Blue`,
    sorcerer: `Blue`,
    warlock: `Black`,
    wizard: `Blue`,
};

// The default colour for a new character's class (#rrggbb), or null when its class has none
export function classColour(sheet: CharacterSheet): string | null {
    const className = sheet.system === `dnd5e` ? sheet.classes[0]?.name : sheet.class?.name;
    const base = CLASS_COLOURS[(className ?? ``).trim().toLowerCase()];
    return BASE_COLOURS.find((c) => c.name === base)?.value ?? null;
}

// A faint tint of a colour over whatever is behind it (about an eighth), as the chat rows use it
export const tintOf = (colour: string, percent = 12) => `color-mix(in srgb, ${colour} ${percent}%, transparent)`;
