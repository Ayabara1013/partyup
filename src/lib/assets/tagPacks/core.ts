// The tag tree (fableUpdates2 task 33, the owner's spec: fableUpdates2/design/prompt-tag-spec.md). Each pack is a
// versioned file seeded into the tag_nodes table: the agnostic core here, and one file per system pack version. A
// seeded version is never changed in place; a change ships as a new pack version that games opt into.
//
// A node's key is one ltree label ([a-z0-9_]); its path is the keys from the top joined with "." (stored) or ">"
// (shown). A kind left out is the parent's. Every pack node maps to a core node (mapsTo, a core path), which is what
// later filters, modifiers and stats use. defaults hold what a node passes down: the roll tag the dice roller reads
// ("roll", only on nodes that can be rolled), the ability, die and result mode. The seed adds each node's place among
// its siblings as defaults.order, which keeps the menu in the order written here.

export type TagKind =
    `check` | `save` | `attack` | `damage` | `heal` | `initiative` | `contest` | `resource` | `passive` | `reaction`
    | `choice` | `reply`;

export type PackNode = {
    key: string;
    label: string;
    kind?: TagKind;
    aliases?: string[];
    mapsTo?: string;
    defaults?: Record<string, string>;
    children?: PackNode[];
};

// systemId is the game's system (null for the core); packVersion is what a game pins (null for the core)
export type TagPack = { systemId: string | null, packVersion: string | null, nodes: PackNode[] };

const leaves = (keys: string[]): PackNode[] =>
    keys.map((key) => ({key, label: key.split(`_`).map((w) => w[0].toUpperCase() + w.slice(1)).join(` `)}));

// The shared spine: no node here is rolled (none has a roll), so the menu never offers one
export const CORE_PACK: TagPack = {
    systemId: null,
    packVersion: null,
    nodes: [
        {
            key: `check`, label: `Check`, kind: `check`, children: [
                {key: `physical`, label: `Physical`, children: leaves([`might`, `agility`, `endurance`])},
                {
                    key: `mental`, label: `Mental`, children: [
                        ...leaves([`reason`, `awareness`, `will`]),
                        {key: `lore`, label: `Lore`, children: leaves([`arcana`, `history`, `nature`, `religion`, `tech`])},
                    ],
                },
                {key: `social`, label: `Social`, children: leaves([`presence`, `deception`, `insight`, `persuasion`])},
            ],
        },
        {
            key: `save`, label: `Save`, kind: `save`, aliases: [`resist`],
            children: leaves([`physical`, `mental`, `magic`, `death`, `sanity`]),
        },
        {key: `attack`, label: `Attack`, kind: `attack`, children: leaves([`melee`, `ranged`, `magic`, `grapple`])},
        // The spec's "{fire, cold, slashing, piercing, bludgeoning, …}"; more types are added as new nodes
        {
            key: `damage`, label: `Damage`, kind: `damage`,
            children: leaves([`fire`, `cold`, `slashing`, `piercing`, `bludgeoning`]),
        },
        {key: `heal`, label: `Heal`, kind: `heal`},
        {key: `initiative`, label: `Initiative`, kind: `initiative`},
        {key: `contest`, label: `Contest`, kind: `contest`},
        {
            key: `resource`, label: `Resource`, kind: `resource`, children: [
                {key: `hp`, label: `Hit Points`},
                {
                    key: `slot`, label: `Spell Slot`,
                    children: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({key: `${n}`, label: `Level ${n} Slot`})),
                },
                ...leaves([`hit_die`, `luck`, `inspiration`, `stress`, `fate`]),
            ],
        },
        {key: `passive`, label: `Passive`, kind: `passive`},
        {key: `reaction`, label: `Reaction`, kind: `reaction`, children: leaves([`opportunity`, `counter`, `interrupt`])},
        {key: `choice`, label: `Choice`, kind: `choice`},
        {key: `reply`, label: `Reply`, kind: `reply`},
    ],
};
