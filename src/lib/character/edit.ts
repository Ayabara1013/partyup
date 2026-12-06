// Editing a saved character sheet with the creator's form (fableUpdates2 task 79): the form's draft read back from a
// sheet, and an edited draft written into the saved sheet. Pure functions. Only what the creator asks for, and what it
// works out from that, changes; everything else on the sheet (inventory, spells, conditions, notes, ...) is kept.
// A saved sheet is untrusted JSON, so every value read from it has a fallback.
import {
    Ability, CharacterSheet, Dnd5eCharacter, Dnd5eSkill, Dnd5eTraining, DND5E_SKILL_ABILITIES, HitPoints, Pf2eCharacter,
    Pf2eProficiency, pf2eProficiencyBonus, Pf2eSkill, PF2E_SKILL_ABILITIES, SixAbilities,
} from "@/lib/assets/classes/characterSheet";
import {buildDnd5eSheet, buildPf2eSheet, Dnd5eDraft, Pf2eDraft, SharedDraft} from "@/lib/character/build";
import {PF2E_CLASSES} from "@/lib/character/options";

const ABILITIES: Ability[] = [`strength`, `dexterity`, `constitution`, `intelligence`, `wisdom`, `charisma`];
const TRAININGS: Dnd5eTraining[] = [`none`, `half`, `proficient`, `expertise`];
const RANKS: Pf2eProficiency[] = [`untrained`, `trained`, `expert`, `master`, `legendary`];
const UNARMORED = `Unarmored (10 + DEX)`; // build.ts's note on a D&D armour class worked out as 10 + DEX

const text = (value: unknown) => typeof value === `string` ? value : ``;
const whole = (value: unknown, fallback: number) => typeof value === `number` && Number.isFinite(value) ? Math.trunc(value) : fallback;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const six = <T, >(create: (ability: Ability) => T) => Object.fromEntries(ABILITIES.map((a) => [a, create(a)])) as SixAbilities<T>;
const training = (value: unknown): Dnd5eTraining => TRAININGS.includes(value as Dnd5eTraining) ? value as Dnd5eTraining : `none`;
const rank = (value: unknown, fallback: Pf2eProficiency): Pf2eProficiency =>
    RANKS.includes(value as Pf2eProficiency) ? value as Pf2eProficiency : fallback;

// ---------- Sheet to draft ----------

function sharedDraft(sheet: Dnd5eCharacter | Pf2eCharacter, speed: number): SharedDraft {
    return {
        name: text(sheet.name),
        background: text(sheet.background),
        languages: Array.isArray(sheet.languages) ? sheet.languages.filter((l) => typeof l === `string`).join(`, `) : ``,
        size: text(sheet.size) || `Medium`,
        speed: whole(sheet.movement?.speed, speed),
        appearance: text(sheet.biography?.appearance),
        backstory: text(sheet.biography?.backstory),
    };
}

export function dnd5eDraftFromSheet(sheet: Dnd5eCharacter): Dnd5eDraft {
    const first = Array.isArray(sheet.classes) ? sheet.classes[0] : undefined; // the creator makes one class
    const armor = sheet.armorClass;
    return {
        ...sharedDraft(sheet, 30),
        race: text(sheet.race),
        className: text(first?.name),
        subclass: text(first?.subclass),
        level: clamp(whole(first?.level, 1), 1, 20),
        alignment: text(sheet.alignment),
        scores: six((a) => whole(sheet.abilities?.[a]?.score, 10)),
        skills: Object.fromEntries((Object.keys(DND5E_SKILL_ABILITIES) as Dnd5eSkill[])
            .map((skill) => [skill, training(sheet.skills?.[skill]?.training)])) as Dnd5eDraft[`skills`],
        armorClass: !armor || armor.notes === UNARMORED ? null : whole(armor.total, 10),
        personalityTraits: text(sheet.personalityTraits),
        ideals: text(sheet.ideals),
        bonds: text(sheet.bonds),
        flaws: text(sheet.flaws),
    };
}

export function pf2eDraftFromSheet(sheet: Pf2eCharacter): Pf2eDraft {
    const level = clamp(whole(sheet.level, 1), 1, 20);
    const attributes = six((a) => whole(sheet.attributes?.[a]?.modifier, 0));
    const armorProficiency = rank(sheet.armorClass?.proficiency, `trained`);
    const dexterityCap = typeof sheet.armorClass?.dexterityCap === `number` ? clamp(whole(sheet.armorClass.dexterityCap, 0), 0, 5) : null;
    const className = text(sheet.class?.name);
    const keyAttribute = sheet.class?.keyAttribute;
    const option = PF2E_CLASSES.find((c) => c.name === className);

    // Not kept on the sheet: worked back from what the creator built with them (build.ts pf2eSummary)
    const maximum = whole(sheet.hitPoints?.maximum, NaN);
    const ancestryHp = option && Number.isFinite(maximum)
        ? clamp(maximum - (option.hp + attributes.constitution) * level, 0, 20) : 8;
    const dexterity = dexterityCap === null ? attributes.dexterity : Math.min(attributes.dexterity, dexterityCap);
    const armorTotal = whole(sheet.armorClass?.total, NaN);
    const armorItemBonus = Number.isFinite(armorTotal)
        ? clamp(armorTotal - 10 - dexterity - pf2eProficiencyBonus(armorProficiency, level), 0, 6) : 0;

    return {
        ...sharedDraft(sheet, 25),
        ancestry: text(sheet.ancestry),
        heritage: text(sheet.heritage),
        ancestryHp,
        className,
        keyAttribute: ABILITIES.includes(keyAttribute as Ability) ? keyAttribute as Ability : `strength`,
        level,
        attributes,
        perception: rank(sheet.perception?.proficiency, `trained`),
        saves: {
            fortitude: rank(sheet.savingThrows?.fortitude?.proficiency, `trained`),
            reflex: rank(sheet.savingThrows?.reflex?.proficiency, `trained`),
            will: rank(sheet.savingThrows?.will?.proficiency, `trained`),
        },
        skills: Object.fromEntries((Object.keys(PF2E_SKILL_ABILITIES) as Pf2eSkill[])
            .map((skill) => [skill, rank(sheet.skills?.[skill]?.proficiency, `untrained`)])) as Pf2eDraft[`skills`],
        armorProficiency,
        armorItemBonus,
        dexterityCap,
    };
}

// ---------- Draft into the saved sheet ----------

// Hit points with a new maximum (decision 4a): current moves by as much as the maximum did, between 0 and the new
// maximum; temporary is kept. A sheet without a usable maximum starts at full.
function movedHitPoints(saved: HitPoints | undefined, maximum: number): HitPoints {
    const oldMaximum = whole(saved?.maximum, maximum);
    const current = whole(saved?.current, oldMaximum);
    return {...saved, current: clamp(current + maximum - oldMaximum, 0, maximum), maximum, temporary: whole(saved?.temporary, 0)};
}

// D&D hit dice from the new class and level; the remaining dice move like current hit points
function movedHitDice(saved: Dnd5eCharacter[`hitDice`] | undefined, built: Dnd5eCharacter[`hitDice`]): Dnd5eCharacter[`hitDice`] {
    const list = Array.isArray(saved) ? saved : [];
    const fresh = built[0];
    if (!fresh) return list;
    const before = list[0];
    const oldTotal = whole(before?.total, fresh.total);
    const remaining = clamp(whole(before?.remaining, oldTotal) + fresh.total - oldTotal, 0, fresh.total);
    return [{...before, ...fresh, remaining}, ...list.slice(1)];
}

// The shared fields the creator sets (build.ts applyShared); the rest of movement and biography is kept
function sharedFields(saved: Dnd5eCharacter | Pf2eCharacter, built: Dnd5eCharacter | Pf2eCharacter) {
    return {
        name: built.name,
        background: built.background,
        languages: built.languages,
        size: built.size,
        movement: {...built.movement, ...saved.movement, speed: built.movement.speed},
        biography: {...built.biography, ...saved.biography, appearance: built.biography.appearance, backstory: built.biography.backstory},
    };
}

function applyDnd5eDraft(saved: Dnd5eCharacter, draft: Dnd5eDraft): Dnd5eCharacter {
    const built = buildDnd5eSheet(draft, saved.id, text(saved.playerName));
    const otherClasses = Array.isArray(saved.classes) ? saved.classes.slice(1) : [];
    return {
        ...saved,
        ...sharedFields(saved, built),
        race: built.race,
        alignment: built.alignment,
        classes: [...built.classes, ...otherClasses],
        proficiencyBonus: built.proficiencyBonus,
        abilities: built.abilities,
        savingThrows: built.savingThrows,
        skills: built.skills,
        armorClass: built.armorClass,
        initiative: built.initiative,
        passivePerception: built.passivePerception,
        hitPoints: built.hitPoints.maximum > 0 ? movedHitPoints(saved.hitPoints, built.hitPoints.maximum) : saved.hitPoints,
        hitDice: movedHitDice(saved.hitDice, built.hitDice),
        personalityTraits: built.personalityTraits,
        ideals: built.ideals,
        bonds: built.bonds,
        flaws: built.flaws,
    };
}

function applyPf2eDraft(saved: Pf2eCharacter, draft: Pf2eDraft): Pf2eCharacter {
    const built = buildPf2eSheet(draft, saved.id, text(saved.playerName));
    return {
        ...saved,
        ...sharedFields(saved, built),
        level: built.level,
        ancestry: built.ancestry,
        heritage: built.heritage,
        class: {...built.class, notes: text(saved.class?.notes)},
        attributes: six((a) => ({...built.attributes[a], partialBoost: saved.attributes?.[a]?.partialBoost === true})),
        perception: built.perception,
        savingThrows: built.savingThrows,
        skills: built.skills,
        armorClass: {...built.armorClass, shieldBonus: whole(saved.armorClass?.shieldBonus, 0)},
        classDC: built.classDC,
        hitPoints: built.hitPoints.maximum > 0 ? movedHitPoints(saved.hitPoints, built.hitPoints.maximum) : saved.hitPoints,
    };
}

// The saved sheet with the edited draft written in; the same id and player name. The draft must be of the sheet's system.
export function applyDraft(saved: CharacterSheet, draft: Dnd5eDraft | Pf2eDraft): CharacterSheet {
    return saved.system === `dnd5e`
        ? applyDnd5eDraft(saved, draft as Dnd5eDraft)
        : applyPf2eDraft(saved, draft as Pf2eDraft);
}
