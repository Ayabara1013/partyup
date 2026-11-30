import toast from "react-hot-toast";
import {supabase} from "@/lib/supabase/client/client";

// The GM's modifiers on tags (fableUpdates2 task 35; table tag_modifiers): a source ("Bless"), a tag pattern it applies
// to (an lquery: "attack|save.*", where "|" joins alternatives inside one level), an effect ("+1d4", "-2", advantage or
// disadvantage) and optionally a number of uses, for one character or the whole party. The roll function adds them to matching rolls and spends the uses
// (database function take_roll_modifiers); members read them, the game's GM writes them.

export type ModifierEffect = { mod: string } | { edge: 1 | -1 };

export type TagModifier = {
    id: string;
    characterId: string | null; // null: the whole party
    systemId: string | null;    // null: any system (the tag's pack path or its core path); else that pack's paths only
    appliesTo: string;          // stored with "."
    effect: ModifierEffect;
    uses: number | null;        // null: until removed
    source: string;
};

export type NewModifier = Omit<TagModifier, `id`>;

type ModifierRow = {
    id: string, character_id: string | null, system_id: string | null, applies_to: string,
    effect: ModifierEffect, uses: number | null, source: string,
};

// The qualifier written before a pattern, as for typed prompts (rollPrompts.ts QUALIFIERS): "5e:ability.*"
const QUALIFIERS = new Map([[`5e`, `dnd5e`], [`dnd5e`, `dnd5e`], [`pf2e`, `pf2e`]]);
const QUALIFIER_OF = new Map([[`dnd5e`, `5e`], [`pf2e`, `pf2e`]]);

// What the GM typed in "Applies to": an optional qualifier, then the pattern (">" accepted for "."). The database
// checks the pattern itself (an lquery).
export function readPattern(text: string): { systemId: string | null, appliesTo: string } | { error: string } {
    const trimmed = text.trim().replace(/\s+/g, ``);
    const match = /^([a-z0-9]+):(.+)$/i.exec(trimmed);
    const systemId = match ? QUALIFIERS.get(match[1].toLowerCase()) : undefined;
    if (match && !systemId) return {error: `"${match[1]}:" isn't a system. Use 5e: or pf2e:, or no prefix.`};
    const appliesTo = (match ? match[2] : trimmed).replace(/>/g, `.`).toLowerCase();
    if (!appliesTo) return {error: `Write what the modifier applies to, such as save.*`};
    return {systemId: systemId ?? null, appliesTo};
}

// The pattern as the GM writes it: "5e:ability.*", "attack|save.*"
export const patternText = (m: Pick<TagModifier, `systemId` | `appliesTo`>) =>
    `${m.systemId ? `${QUALIFIER_OF.get(m.systemId) ?? m.systemId}:` : ``}${m.appliesTo}`;

// The effect as shown: "+1d4", "Advantage", "Disadvantage"
export const effectText = (effect: ModifierEffect) =>
    `mod` in effect ? effect.mod : effect.edge > 0 ? `Advantage` : `Disadvantage`;

// A bonus or penalty the roll function can add: "+1d4", "-1d6", "+2" (a sign, then dice or a number)
export const MOD_RE = /^[+-]([1-9][0-9]?d[1-9][0-9]{0,2}|[1-9][0-9]{0,2})$/i;

const fromRow = (row: ModifierRow): TagModifier => ({
    id: row.id, characterId: row.character_id, systemId: row.system_id, appliesTo: String(row.applies_to),
    effect: row.effect, uses: row.uses, source: row.source,
});

const fail = (error: { message?: string } | null, fallback: string) => {
    console.error(error);
    toast.error(error?.message || fallback);
    return false;
};

const supabaseModifiers = {
    get: {
        // A game's modifiers, oldest first; null on an error
        list: async (gameId: string): Promise<TagModifier[] | null> => {
            const {data, error} = await supabase.from(`tag_modifiers`)
                .select(`id, character_id, system_id, applies_to, effect, uses, source`)
                .eq(`game_id`, gameId).order(`created_at`);
            if (error || !data) {
                console.error(`Could not load the modifiers.`, error);
                return null;
            }
            return (data as ModifierRow[]).map(fromRow);
        },
    },
    set: {
        add: async (gameId: string, m: NewModifier) => {
            const {error} = await supabase.from(`tag_modifiers`).insert({
                game_id: gameId, character_id: m.characterId, system_id: m.systemId, applies_to: m.appliesTo,
                effect: m.effect, uses: m.uses, source: m.source.trim(),
            });
            // The database checks the pattern (an lquery); its own message ("lquery syntax error at character 9") is
            // put in the GM's words
            if (error && /lquery syntax error/i.test(error.message ?? ``)) {
                return fail({message: `"${m.appliesTo}" isn't a pattern the roller reads. Write save.*, check.*, or `
                        + `attack|save.* ("|" picks between names at one level).`}, ``);
            }
            return error ? fail(error, `Could not add the modifier.`) : true;
        },
        // The GM refills a modifier with uses ("+1 use")
        uses: async (id: string, uses: number) => {
            const {error} = await supabase.from(`tag_modifiers`).update({uses}).eq(`id`, id);
            return error ? fail(error, `Could not change the uses.`) : true;
        },
        remove: async (id: string) => {
            const {error} = await supabase.from(`tag_modifiers`).delete().eq(`id`, id);
            return error ? fail(error, `Could not remove the modifier.`) : true;
        },
    },
};

export {supabaseModifiers};
