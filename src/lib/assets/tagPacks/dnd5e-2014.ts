// D&D 5e (2014 rules), pack version "5e-2014" (fableUpdates2 task 33; the spec's "System pack examples"). Labels and
// roll tags are the ones GM Tools used before the tree (task 20), so prompts read the same. See core.ts for the shape.
import type {PackNode, TagPack} from "@/lib/assets/tagPacks/core";

const ABILITIES: { key: string, name: string, core: string, save: string }[] = [
    {key: `str`, name: `Strength`, core: `check.physical.might`, save: `save.physical`},
    {key: `dex`, name: `Dexterity`, core: `check.physical.agility`, save: `save.physical`},
    {key: `con`, name: `Constitution`, core: `check.physical.endurance`, save: `save.physical`},
    {key: `int`, name: `Intelligence`, core: `check.mental.reason`, save: `save.mental`},
    {key: `wis`, name: `Wisdom`, core: `check.mental.awareness`, save: `save.mental`},
    {key: `cha`, name: `Charisma`, core: `check.social.presence`, save: `save.mental`},
];

// [key, label, default ability, core node]
const SKILLS: [string, string, string, string][] = [
    [`acrobatics`, `Acrobatics`, `dex`, `check.physical.agility`],
    [`animal_handling`, `Animal Handling`, `wis`, `check.mental.awareness`],
    [`arcana`, `Arcana`, `int`, `check.mental.lore.arcana`],
    [`athletics`, `Athletics`, `str`, `check.physical.might`],
    [`deception`, `Deception`, `cha`, `check.social.deception`],
    [`history`, `History`, `int`, `check.mental.lore.history`],
    [`insight`, `Insight`, `wis`, `check.social.insight`],
    [`intimidation`, `Intimidation`, `cha`, `check.social.presence`],
    [`investigation`, `Investigation`, `int`, `check.mental.reason`],
    [`medicine`, `Medicine`, `wis`, `check.mental.awareness`],
    [`nature`, `Nature`, `int`, `check.mental.lore.nature`],
    [`perception`, `Perception`, `wis`, `check.mental.awareness`],
    [`performance`, `Performance`, `cha`, `check.social.presence`],
    [`persuasion`, `Persuasion`, `cha`, `check.social.persuasion`],
    [`religion`, `Religion`, `int`, `check.mental.lore.religion`],
    [`sleight_of_hand`, `Sleight of Hand`, `dex`, `check.physical.agility`],
    [`stealth`, `Stealth`, `dex`, `check.physical.agility`],
    [`survival`, `Survival`, `wis`, `check.mental.awareness`],
];

const TOP = {die: `1d20`, result: `pass_fail`};

const saves: PackNode[] = ABILITIES.map((a) => ({
    key: a.key, label: `${a.name} save`, aliases: [`${a.key}_save`], mapsTo: a.save,
    defaults: {ability: a.key, roll: `${a.key} save`},
    // Concentration under the Con save, so Con-save modifiers reach it (the spec's table)
    ...(a.key === `con` && {
        children: [{
            key: `concentration`, label: `Concentration`, mapsTo: `save.physical`,
            defaults: {ability: `con`, roll: `con save`},
        }],
    }),
}));

export const DND5E_2014_PACK: TagPack = {
    systemId: `dnd5e`,
    packVersion: `5e-2014`,
    nodes: [
        {
            key: `ability`, label: `Ability check`, kind: `check`, mapsTo: `check`, defaults: TOP,
            children: ABILITIES.map((a) => ({
                key: a.key, label: `${a.name} check`, mapsTo: a.core,
                defaults: {ability: a.key, roll: a.name.toLowerCase()},
            })),
        },
        {
            key: `save`, label: `Saving throw`, kind: `save`, mapsTo: `save`, defaults: TOP,
            // A death save has nothing on the sheet to read, so it has no roll and isn't offered yet
            children: [...saves, {key: `death`, label: `Death save`, mapsTo: `save.death`}],
        },
        {
            key: `skill`, label: `Skill`, kind: `check`, mapsTo: `check`, defaults: TOP,
            children: SKILLS.map(([key, label, ability, core]) => ({
                key, label, mapsTo: core, defaults: {ability, roll: label.toLowerCase()},
            })),
        },
        // Initiative under the Dex check (the spec's table: Jack of All Trades applies)
        {
            key: `check`, label: `Check`, kind: `check`, mapsTo: `check`, defaults: TOP, children: [{
                key: `dex`, label: `Dexterity`, mapsTo: `check.physical.agility`, children: [{
                    key: `initiative`, label: `Initiative`, kind: `initiative`, mapsTo: `initiative`,
                    defaults: {ability: `dex`, roll: `initiative`},
                }],
            }],
        },
    ],
};
