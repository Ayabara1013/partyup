// Pathfinder 2e (Remaster), pack version "pf2e-remaster" (fableUpdates2 task 33; the spec's "System pack examples":
// Perception is its own node, not a skill). Labels and roll tags are the ones GM Tools used before the tree (task 20).
// See core.ts for the shape.
import type {TagPack} from "@/lib/assets/tagPacks/core";

// [key, label, default attribute, core node]
const SKILLS: [string, string, string, string][] = [
    [`acrobatics`, `Acrobatics`, `dex`, `check.physical.agility`],
    [`arcana`, `Arcana`, `int`, `check.mental.lore.arcana`],
    [`athletics`, `Athletics`, `str`, `check.physical.might`],
    [`crafting`, `Crafting`, `int`, `check.mental.lore.tech`],
    [`deception`, `Deception`, `cha`, `check.social.deception`],
    [`diplomacy`, `Diplomacy`, `cha`, `check.social.persuasion`],
    [`intimidation`, `Intimidation`, `cha`, `check.social.presence`],
    [`medicine`, `Medicine`, `wis`, `check.mental.awareness`],
    [`nature`, `Nature`, `wis`, `check.mental.lore.nature`],
    [`occultism`, `Occultism`, `int`, `check.mental.lore`],
    [`performance`, `Performance`, `cha`, `check.social.presence`],
    [`religion`, `Religion`, `wis`, `check.mental.lore.religion`],
    [`society`, `Society`, `int`, `check.mental.lore.history`],
    [`stealth`, `Stealth`, `dex`, `check.physical.agility`],
    [`survival`, `Survival`, `wis`, `check.mental.awareness`],
    [`thievery`, `Thievery`, `dex`, `check.physical.agility`],
];

const TOP = {die: `1d20`, result: `degrees`};

export const PF2E_REMASTER_PACK: TagPack = {
    systemId: `pf2e`,
    packVersion: `pf2e-remaster`,
    nodes: [
        {
            key: `perception`, label: `Perception`, kind: `check`, mapsTo: `check.mental.awareness`,
            defaults: {...TOP, ability: `wis`, roll: `perception`},
        },
        {
            key: `save`, label: `Saving throw`, kind: `save`, mapsTo: `save`, defaults: TOP, children: [
                {
                    key: `fort`, label: `Fortitude save`, aliases: [`fortitude`, `fort_save`], mapsTo: `save.physical`,
                    defaults: {ability: `con`, roll: `fortitude save`},
                },
                {
                    key: `ref`, label: `Reflex save`, aliases: [`reflex`, `ref_save`], mapsTo: `save.physical`,
                    defaults: {ability: `dex`, roll: `reflex save`},
                },
                {key: `will`, label: `Will save`, mapsTo: `save.mental`, defaults: {ability: `wis`, roll: `will save`}},
            ],
        },
        {
            key: `skill`, label: `Skill`, kind: `check`, mapsTo: `check`, defaults: TOP,
            children: SKILLS.map(([key, label, ability, core]) => ({
                key, label, mapsTo: core, defaults: {ability, roll: label.toLowerCase()},
            })),
        },
        // Weapon attacks come with their own task (37), so a strike has no roll yet
        {
            key: `strike`, label: `Strike`, kind: `attack`, mapsTo: `attack`, defaults: TOP, children: [
                {key: `melee`, label: `Melee strike`, mapsTo: `attack.melee`},
                {key: `ranged`, label: `Ranged strike`, mapsTo: `attack.ranged`},
            ],
        },
    ],
};
