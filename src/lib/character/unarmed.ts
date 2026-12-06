// Every D&D 5e and Pathfinder 2e character can fight Unarmed (fableUpdates2 task 81): 1d4 + Strength, bludgeoning, with
// the system's unarmed attack. Nothing is stored on the sheet: the roll function works it out at each roll
// (supabaseMemory/edgeFunctions/command_roll/character_stats.ts, unarmedOf), and this is the same rule for the app's
// weapon lists and the sheet view. A weapon on the sheet with "unarmed" in its name takes its place.
import {type Pf2eProficiency, pf2eProficiencyBonus} from "@/lib/assets/classes/characterSheet";

export const UNARMED = `Unarmed`;

// Names compared like the roll function's tags: ignoring case, spaces and punctuation
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, ``);
const PF2E_RANKS: readonly string[] = [`untrained`, `trained`, `expert`, `master`, `legendary`];

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => v && typeof v === `object` && !Array.isArray(v) ? v as Json : {};
// A number as the roll function reads one (num in character_stats.ts)
const num = (v: unknown): number | null => {
    const n = Number(v);
    return v !== null && v !== undefined && v !== `` && Number.isFinite(n) ? n : null;
};

/** Whether a character of this system, with these weapon names, gets Unarmed: D&D 5e and PF2e, without its own. */
export const getsUnarmed = (system: unknown, names: string[]) =>
    (system === `dnd5e` || system === `pf2e`) && !names.some((name) => norm(name).includes(`unarmed`));

/**
 * Unarmed's attack bonus and damage ("1d4+3 bludgeoning") on a sheet; null where a value they need is missing.
 * D&D 5e: Strength + proficiency bonus. PF2e: Strength + the unarmed rank's bonus (the sheet's weapon proficiency whose
 * category names unarmed attacks, otherwise trained, as every class starts).
 */
export function unarmedAttack(system: string, sheet: Json): { bonus: number | null, damage: string | null } {
    const dnd = system === `dnd5e`;
    const str = num(obj(obj(dnd ? sheet.abilities : sheet.attributes).strength).modifier);
    let bonus: number | null = null;
    if (str !== null && dnd) {
        const prof = num(sheet.proficiencyBonus);
        bonus = prof === null ? null : str + prof;
    } else if (str !== null) {
        const level = num(sheet.level);
        const proficiencies = Array.isArray(sheet.weaponProficiencies) ? sheet.weaponProficiencies : [];
        const listed = proficiencies.map(obj).find((p) => norm(String(p.category ?? ``)).includes(`unarmed`));
        const rank = PF2E_RANKS.includes(String(listed?.proficiency)) ? String(listed?.proficiency) as Pf2eProficiency : `trained`;
        bonus = level === null ? null : str + pf2eProficiencyBonus(rank, level);
    }
    const dice = str === null ? null : str === 0 ? `1d4` : `1d4${str > 0 ? `+` : `-`}${Math.abs(str)}`;
    return {bonus, damage: dice && `${dice} bludgeoning`};
}
