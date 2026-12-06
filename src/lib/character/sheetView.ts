// What the read-only character sheet view draws (fableUpdates2 task 41), worked out from a saved sheet: the creator's
// summary strip, then the creator's sections in its order, with the saved values in place of the fields. A sheet is
// untrusted JSON (game_character.data), so every value is read defensively; a missing or odd one shows "—".
import type {Ability, Dnd5eSkill, Pf2eSkill} from "@/lib/assets/classes/characterSheet";
import {DND5E_SKILL_ABILITIES, PF2E_SKILL_ABILITIES} from "@/lib/assets/classes/characterSheet";
import {ABILITIES, ABILITY_SHORT, DND5E_SKILL_LABELS, PF2E_SKILL_LABELS} from "@/lib/character/options";
import {signed} from "@/lib/character/build";
import {capitalize} from "@/lib/util/strings";
import {getsUnarmed, UNARMED, unarmedAttack} from "@/lib/character/unarmed";
import {itemFields, itemLine} from "@/lib/assets/itemFields";
import type {HeldItem} from "@/lib/supabase/db/items";

// The summary strip's props (summaryStrip.tsx)
export type StripView = { title: string, subtitle: string, stats: [string, string][], saves: [string, string][] };
// A value where the creator has a field; wide ones take the whole row, a note is a hint under the value
export type ValueItem = { label: string, value: string, wide?: boolean, note?: string };
export type AbilityItem = { ability: Ability, label: string, short: string, value: string, mod: string, isKey: boolean };
// A save, Perception or skill: its total and training, like the creator's skill rows
export type CheckRow = { name: string, ability: string, total: string, training: string, trained: boolean };
export type AttackRow = { name: string, bonus: string, damage: string, notes: string };
// An item the character holds (fableUpdates2 task 82): "×2" (empty for one), its line, the description for players
export type ItemRow = {
    id: string, name: string, quantity: string, equipped: boolean, line: string, description: string,
};

export type SheetSection =
    | { kind: `values`, heading: string, items: ValueItem[], long?: boolean } // long: Personality and Story text
    | { kind: `abilities`, heading: string, items: AbilityItem[] }
    | { kind: `checks`, heading: string, rows: CheckRow[] }
    | { kind: `attacks`, heading: string, items: AttackRow[] }
    | { kind: `items`, heading: string, items: ItemRow[] };

export type SheetView = { systemLabel: string, strip: StripView, sections: SheetSection[] };

export const DASH = `—`;

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => v && typeof v === `object` && !Array.isArray(v) ? v as Json : {};
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const num = (v: unknown): number | null => typeof v === `number` && Number.isFinite(v) ? v : null;
const text = (v: unknown): string => typeof v === `string` ? v.trim() : ``;
const orDash = (s: string) => s || DASH;
const showNum = (v: unknown) => num(v) === null ? DASH : String(v);
const showSigned = (v: unknown) => num(v) === null ? DASH : signed(v as number);
const total = (stat: unknown) => obj(stat).total;

// "12 / 15", with "+3" for temporary hit points
function hitPoints(v: unknown) {
    const hp = obj(v);
    const current = num(hp.current), maximum = num(hp.maximum), temporary = num(hp.temporary);
    if (current === null || maximum === null) return DASH;
    return `${current} / ${maximum}${temporary ? ` +${temporary}` : ``}`;
}

function speed(v: unknown) {
    const movement = obj(v);
    const value = num(movement.speed);
    return value === null ? DASH : `${value} ${movement.unit === `m` ? `m` : `ft`}`;
}

const names = (v: unknown) => list(v).map(text).filter(Boolean).join(`, `);

// "1d8+3 slashing + 1d6 fire"
const damage = (v: unknown) => orDash(list(v)
    .map((d) => [text(obj(d).expression), text(obj(d).type)].filter(Boolean).join(` `))
    .filter(Boolean).join(` + `));

const basics = (s: Json): SheetSection => ({
    kind: `values`, heading: `Basics`, items: [
        {label: `Size`, value: orDash(text(s.size))},
        {label: `Languages`, value: orDash(names(s.languages)), wide: true},
    ],
});

// Only the filled-in values; no section at all when none is
function optional(heading: string, items: ValueItem[]): SheetSection[] {
    const filled = items.filter((item) => item.value);
    return filled.length ? [{kind: `values`, heading, items: filled, long: true}] : [];
}

const attacks = (heading: string, items: AttackRow[]): SheetSection[] => items.length ? [{kind: `attacks`, heading, items}] : [];

// Every character's Unarmed, after the sheet's weapons, unless the sheet lists its own (fableUpdates2 task 81)
function unarmedRow(system: string, s: Json, weapons: unknown[]): AttackRow[] {
    if (!getsUnarmed(system, weapons.map((w) => text(obj(w).name)))) return [];
    const {bonus, damage} = unarmedAttack(system, s);
    return [{name: UNARMED, bonus: showSigned(bonus), damage: damage ?? DASH, notes: `Every character has it (not stored on the sheet)`}];
}

// The game's items the character holds (fableUpdates2 task 82), read from character_items and game_items with the
// sheet; no section when it holds none
function heldItems(system: string, held: HeldItem[]): SheetSection[] {
    if (held.length === 0) return [];
    const fields = itemFields(system);
    return [{
        kind: `items`, heading: `Items`, items: held.map(({id, quantity, equipped, item}) => ({
            id, name: item.name, quantity: quantity > 1 ? `×${quantity}` : ``, equipped,
            line: itemLine(fields, item.kind, item.details), description: item.description,
        })),
    }];
}

const story = (s: Json) => optional(`Story`, [
    {label: `Appearance`, value: text(obj(s.biography).appearance)},
    {label: `Backstory`, value: text(obj(s.biography).backstory)},
]);

// ---------- D&D 5e ----------

const DND5E_TRAINING: Record<string, string> = {proficient: `Proficient`, expertise: `Expertise`, half: `Half proficient`};

function dnd5eCheck(name: string, ability: string, check: unknown): CheckRow {
    const training = text(obj(check).training);
    return {name, ability, total: showSigned(total(check)), training: DND5E_TRAINING[training] ?? DASH, trained: training in DND5E_TRAINING};
}

function dnd5eView(s: Json, held: HeldItem[]): SheetView {
    const classes = list(s.classes).map(obj).filter((k) => text(k.name));
    const level = classes.reduce((sum, k) => sum + (num(k.level) ?? 0), 0);
    const classLine = classes.map((k) => `${text(k.name)} ${num(k.level) ?? ``}`.trim()).join(` / `);
    const abilities = obj(s.abilities), saves = obj(s.savingThrows), skills = obj(s.skills);
    const skillKeys = Object.keys(DND5E_SKILL_LABELS) as Dnd5eSkill[];
    const skillRows = skillKeys.map((k) => dnd5eCheck(DND5E_SKILL_LABELS[k], ABILITY_SHORT[DND5E_SKILL_ABILITIES[k]], skills[k]));
    const armorClass = obj(s.armorClass);
    const hitDice = list(s.hitDice).map(obj).map((h) => {
        const count = num(h.total), die = text(h.die), left = num(h.remaining);
        if (count === null || !die) return ``;
        return `${count}${die}${left !== null && left !== count ? ` (${left} left)` : ``}`;
    }).filter(Boolean).join(`, `);

    return {
        systemLabel: `D&D 5e`,
        strip: {
            title: text(s.name),
            subtitle: orDash([text(s.race), classLine].filter(Boolean).join(` · `)),
            stats: [
                [`Hit points`, hitPoints(s.hitPoints)], [`Armor class`, showNum(total(s.armorClass))],
                [`Initiative`, showSigned(total(s.initiative))], [`Proficiency`, showSigned(s.proficiencyBonus)],
                [`Passive perception`, showNum(total(s.passivePerception))],
                [`Skills trained`, String(skillRows.filter((r) => r.trained).length)],
            ],
            saves: ABILITIES.map((a) => [a.short, showSigned(total(saves[a.key]))]),
        },
        sections: [
            basics(s),
            {
                kind: `values`, heading: `Class & origin`, items: [
                    {label: `Class`, value: orDash(classLine)},
                    {label: `Level`, value: level ? String(level) : DASH},
                    {label: `Subclass`, value: orDash(classes.map((k) => text(k.subclass)).filter(Boolean).join(`, `))},
                    {label: `Race`, value: orDash(text(s.race))},
                    {label: `Background`, value: orDash(text(s.background))},
                    {label: `Alignment`, value: orDash(text(s.alignment))},
                ],
            },
            {
                kind: `abilities`, heading: `Ability scores`, items: ABILITIES.map(({key, label, short}) => ({
                    ability: key, label, short, value: showNum(obj(abilities[key]).score),
                    mod: showSigned(obj(abilities[key]).modifier), isKey: false,
                })),
            },
            {kind: `checks`, heading: `Saving throws`, rows: ABILITIES.map(({key, label}) => dnd5eCheck(label, ``, saves[key]))},
            {kind: `checks`, heading: `Skills`, rows: skillRows},
            {
                kind: `values`, heading: `Defenses & movement`, items: [
                    {label: `Armor class`, value: showNum(armorClass.total), note: text(armorClass.notes) || undefined},
                    {label: `Initiative`, value: showSigned(total(s.initiative))},
                    {label: `Speed`, value: speed(s.movement)},
                    {label: `Hit points`, value: hitPoints(s.hitPoints)},
                    {label: `Hit dice`, value: orDash(hitDice)},
                ],
            },
            ...attacks(`Attacks`, [...list(s.attacks).map(obj).map((a) => ({
                name: orDash(text(a.name)), bonus: showSigned(total(a.attackBonus)), damage: damage(a.damage),
                notes: [text(a.range), names(a.properties), text(a.notes)].filter(Boolean).join(` · `),
            })), ...unarmedRow(`dnd5e`, s, list(s.attacks))]),
            ...heldItems(`dnd5e`, held),
            ...optional(`Personality`, [
                {label: `Personality traits`, value: text(s.personalityTraits)},
                {label: `Ideals`, value: text(s.ideals)},
                {label: `Bonds`, value: text(s.bonds)},
                {label: `Flaws`, value: text(s.flaws)},
            ]),
            ...story(s),
        ],
    };
}

// ---------- Pathfinder 2e ----------

const PF2E_RANKS = [`untrained`, `trained`, `expert`, `master`, `legendary`];
const rankOf = (stat: unknown) => {
    const rank = text(obj(stat).proficiency);
    return PF2E_RANKS.includes(rank) ? rank : ``;
};

function pf2eCheck(name: string, ability: string, stat: unknown): CheckRow {
    const rank = rankOf(stat);
    return {name, ability, total: showSigned(total(stat)), training: rank ? capitalize(rank) : DASH, trained: !!rank && rank !== `untrained`};
}

function pf2eView(s: Json, held: HeldItem[]): SheetView {
    const level = num(s.level);
    const pfClass = obj(s.class);
    const className = text(pfClass.name);
    const keyAttribute = ABILITIES.find((a) => a.key === pfClass.keyAttribute);
    const attributes = obj(s.attributes), saves = obj(s.savingThrows), skills = obj(s.skills);
    const skillKeys = Object.keys(PF2E_SKILL_LABELS) as Pf2eSkill[];
    const skillRows = skillKeys.map((k) => pf2eCheck(PF2E_SKILL_LABELS[k], ABILITY_SHORT[PF2E_SKILL_ABILITIES[k]], skills[k]));
    const armorClass = obj(s.armorClass);
    const armorRank = rankOf(armorClass);
    const dexCap = num(armorClass.dexterityCap);

    return {
        systemLabel: `Pathfinder 2e`,
        strip: {
            title: text(s.name),
            subtitle: orDash([text(s.ancestry), className && `${className} ${level ?? ``}`.trim()].filter(Boolean).join(` · `)),
            stats: [
                [`Hit points`, hitPoints(s.hitPoints)], [`Armor class`, showNum(armorClass.total)],
                [`Perception`, showSigned(total(s.perception))], [`Class DC`, showNum(total(s.classDC))],
                [`Speed`, speed(s.movement)], [`Skills trained`, String(skillRows.filter((r) => r.trained).length)],
            ],
            saves: [[`Fort`, showSigned(total(saves.fortitude))], [`Ref`, showSigned(total(saves.reflex))],
                [`Will`, showSigned(total(saves.will))]],
        },
        sections: [
            basics(s),
            {
                kind: `values`, heading: `Class & ancestry`, items: [
                    {label: `Class`, value: orDash(className)},
                    {label: `Level`, value: level === null ? DASH : String(level)},
                    {label: `Key attribute`, value: keyAttribute?.label ?? DASH},
                    {label: `Ancestry`, value: orDash(text(s.ancestry))},
                    {label: `Heritage`, value: orDash(text(s.heritage))},
                    {label: `Background`, value: orDash(text(s.background))},
                ],
            },
            {
                kind: `abilities`, heading: `Attribute modifiers`, items: ABILITIES.map(({key, label, short}) => ({
                    ability: key, label, short, value: showSigned(obj(attributes[key]).modifier),
                    mod: key === keyAttribute?.key ? `key` : ``, isKey: key === keyAttribute?.key,
                })),
            },
            {
                kind: `checks`, heading: `Proficiencies`, rows: [
                    pf2eCheck(`Perception`, ABILITY_SHORT.wisdom, s.perception),
                    pf2eCheck(`Fortitude`, ABILITY_SHORT.constitution, saves.fortitude),
                    pf2eCheck(`Reflex`, ABILITY_SHORT.dexterity, saves.reflex),
                    pf2eCheck(`Will`, ABILITY_SHORT.wisdom, saves.will),
                    ...skillRows,
                ],
            },
            {
                kind: `values`, heading: `Armor & movement`, items: [
                    {label: `Armor class`, value: showNum(armorClass.total)},
                    {label: `Armor proficiency`, value: armorRank ? capitalize(armorRank) : DASH},
                    {label: `Dex cap`, value: dexCap === null ? `None` : String(dexCap)},
                    {label: `Speed`, value: speed(s.movement)},
                    {label: `Hit points`, value: hitPoints(s.hitPoints)},
                ],
            },
            ...attacks(`Strikes`, [...list(s.strikes).map(obj).map((a) => ({
                name: orDash(text(a.name)), bonus: showSigned(total(a.attack)), damage: damage(a.damage),
                notes: [a.kind === `ranged` ? `Ranged` : a.kind === `melee` ? `Melee` : ``, text(a.range), names(a.traits),
                    text(a.notes)].filter(Boolean).join(` · `),
            })), ...unarmedRow(`pf2e`, s, list(s.strikes))]),
            ...heldItems(`pf2e`, held),
            ...story(s),
        ],
    };
}

// ---------- Any sheet ----------

// `held`: the game's items the character holds (fableUpdates2 task 82)
export function sheetView(sheet: unknown, held: HeldItem[] = []): SheetView {
    const s = obj(sheet);
    if (s.system === `dnd5e`) return dnd5eView(s, held);
    if (s.system === `pf2e`) return pf2eView(s, held);
    // A system the app doesn't know: its name, the shared basics and story
    return {
        systemLabel: text(s.system),
        strip: {title: text(s.name), subtitle: DASH, stats: [[`Hit points`, hitPoints(s.hitPoints)], [`Speed`, speed(s.movement)]], saves: []},
        sections: [basics(s), ...heldItems(text(s.system), held), ...story(s)],
    };
}
