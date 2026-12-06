import toast from "react-hot-toast";
import {supabase} from "@/lib/supabase/client/client";
import type {CharacterSheet} from "@/lib/assets/classes/characterSheet";
import {type LiveHandle, openLive} from "@/lib/supabase/util/liveChannel";
import {getsUnarmed, UNARMED} from "@/lib/character/unarmed";

// Characters live in "game_character" (whole sheet in `data`). Rules are enforced by database functions:
// one living character per player per game, creating needs game_player.can_create_character,
// and only the GM can send a character to the grave (game.graveyard) or allow a new one. The GM can also remove a
// player (their character is archived) and give a removed player's character to a seated player (fableUpdates2 task 78).

export type RosterCharacter = { id: string, name: string, system: string };

// A sheet's hit points, and what the GM's "Apply" does to them (fableUpdates2 task 84)
export type HitPoints = { current: number, maximum: number, temporary: number };
export type ApplyKind = `damage` | `healing`;

// What the player card shows; read straight out of the stored sheet (no full sheet download)
export type CharacterSummary = RosterCharacter & {
    lineage: string;      // D&D race / PF2e ancestry (+ heritage)
    className: string;    // "Wizard", or "Fighter 3 / Wizard 2" for a D&D multiclass
    level: number;
    hitPoints: HitPoints | null;
    dead: boolean;        // only dead characters can be sent to the grave
    weapons: string[];    // the weapon names, for an attack prompt's picker (fableUpdates2 task 37)
    passivePerception: number | null; // a passive Perception prompt's value (fableUpdates2 task 32); null without one
};

// D&D 5e: the sheet's passive Perception; Pathfinder: 10 + Perception (the owner's choice, task 32); null without it
function passivePerceptionOf(c: { system?: unknown, passivePerception?: unknown, perception?: unknown }): number | null {
    const total = (stat: unknown) => {
        const value = (stat as { total?: unknown } | null)?.total;
        return typeof value === `number` && Number.isFinite(value) ? value : null;
    };
    if (c.system === `dnd5e`) return total(c.passivePerception);
    if (c.system !== `pf2e`) return null;
    const perception = total(c.perception);
    return perception === null ? null : 10 + perception;
}

// A character's weapon names, as the roll function reads its weapons (character_stats.ts weaponsOf): D&D 5e
// `attacks`, Pathfinder `strikes`. In sheet order, each name once (any case), empty names left out; then the weapon
// items it holds with Equipped on (`held`, its character_items rows with their items; fableUpdates2 task 87), D&D 5e
// and Pathfinder only, in name order, each whose name isn't one already listed; then Unarmed, which every D&D 5e and
// Pathfinder character has unless one of these is its own (fableUpdates2 task 81).
type HeldRow = { equipped?: unknown, item?: { name?: unknown, kind?: unknown } | null } | null;
type WeaponLists = { system?: unknown, attacks?: unknown, strikes?: unknown, held?: unknown };
// Names compared like the roll function's tags: ignoring case, spaces and punctuation
const weaponKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, ``);
// The character_items rows the roster read and get.weapons take in, with each item's name and kind
const HELD_ITEMS = `held:character_items (equipped, item:item_id (name, kind))`;
function weaponNames(c: WeaponLists | null | undefined): string[] {
    const raw = c?.system === `dnd5e` ? c.attacks : c?.strikes;
    const list: unknown[] = Array.isArray(raw) ? raw : [];
    const names: string[] = [];
    for (const weapon of list) {
        const name = String((weapon as { name?: unknown } | null)?.name ?? ``).trim();
        if (name && !names.some((n) => n.toLowerCase() === name.toLowerCase())) names.push(name);
    }
    if ((c?.system === `dnd5e` || c?.system === `pf2e`) && Array.isArray(c.held)) {
        const items = (c.held as HeldRow[])
            .filter((h) => h?.equipped === true && h.item?.kind === `weapon`)
            .map((h) => String(h?.item?.name ?? ``).trim())
            .sort((a, b) => a.localeCompare(b, `en`)); // as the roll function orders them (weaponsOf)
        for (const name of items) {
            const key = weaponKey(name);
            if (key && !names.some((n) => weaponKey(n) === key)) names.push(name);
        }
    }
    if (c && getsUnarmed(c.system, names)) names.push(UNARMED);
    return names;
}

// Dead by the sheet: D&D 5e at 3 failed death saves, Pathfinder 2e at Dying 4.
// (The database function send_character_to_grave applies the same rule.)
export const DND5E_DEATH_FAILURES = 3;
export const PF2E_DEAD_AT_DYING = 4;

// What the GM can let a player do (fableUpdates2 task 55): delete, pin, and add or remove Canon on any message but the
// GM's own, and move the talking stick; send prompts to other players (task 85). "Admin" in GM Tools gives or takes all
// five; the database keeps only the list.
export const PLAYER_PERMISSIONS = [`delete`, `pin`, `canon`, `talking_stick`, `prompt`] as const;
export type PlayerPermission = typeof PLAYER_PERMISSIONS[number];
const isPlayerPermission = (value: unknown): value is PlayerPermission =>
    (PLAYER_PERMISSIONS as readonly unknown[]).includes(value);

export type RosterEntry = {
    userId: string;
    canCreateCharacter: boolean;
    permissions: PlayerPermission[];    // what the GM let this player do (task 55); empty for most
    character: CharacterSummary | null; // the player's living character
};

// `removed`: archived when its player was removed (fableUpdates2 task 78), not sent to the grave as dead; only such a
// character can be given to a seated player
export type GraveCharacter = RosterCharacter & { ownerUid: string, archivedAt: string, removed: boolean };

// One character's whole row, for the read-only sheet view (fableUpdates2 task 41); `sheet` is untrusted JSON
// `archived`: in the graveyard or archived at a removal; such a sheet can't be edited (fableUpdates2 task 79)
export type CharacterRow = RosterCharacter & { ownerUid: string | null, archived: boolean, sheet: CharacterSheet };

// Normalizes the D&D / PF2e sheet fields picked by the roster query into one shape
export function summarizeCharacter(c: any): CharacterSummary {
    const dndClasses: { name: string, level: number }[] = Array.isArray(c.classes) ? c.classes : [];
    const isDnd = c.system === `dnd5e`;
    return {
        id: c.id,
        name: c.name,
        system: c.system,
        lineage: isDnd ? (c.race ?? ``) : [c.ancestry, c.heritage].filter(Boolean).join(` · `),
        // Single class: just the name (level is shown separately); multiclass: each class with its levels
        className: isDnd
            ? dndClasses.length > 1 ? dndClasses.map((k) => `${k.name} ${k.level}`).join(` / `) : (dndClasses[0]?.name ?? ``)
            : (c.pfClass ?? ``),
        level: isDnd ? dndClasses.reduce((sum, k) => sum + (Number(k.level) || 0), 0) : Number(c.level) || 0,
        hitPoints: c.hitPoints && typeof c.hitPoints === `object` ? c.hitPoints : null,
        dead: isDnd
            ? (Number(c.deathSaves?.failures) || 0) >= DND5E_DEATH_FAILURES
            : (Number(c.dying) || 0) >= PF2E_DEAD_AT_DYING,
        weapons: weaponNames(c),
        passivePerception: passivePerceptionOf(c),
    };
}

const supabaseCharacter = {
    get: {
        // Every player's seat in the game: their living character and whether they may create one
        roster: async (gameId: string): Promise<RosterEntry[]> => {
            const {data, error} = await supabase.from(`game_player`)
                .select(`user_id, can_create_character, permissions, character:character_id (
                    id, name, system,
                    race:data->>race, ancestry:data->>ancestry, heritage:data->>heritage,
                    level:data->level, classes:data->classes, pfClass:data->class->>name,
                    hitPoints:data->hitPoints, deathSaves:data->deathSaves, dying:data->dying,
                    attacks:data->attacks, strikes:data->strikes, ${HELD_ITEMS},
                    passivePerception:data->passivePerception, perception:data->perception)`)
                .eq(`game_id`, gameId);
            if (error) {
                console.error(error);
                return [];
            }
            return (data ?? []).map((row: any) => ({
                userId: row.user_id,
                canCreateCharacter: row.can_create_character,
                permissions: Array.isArray(row.permissions) ? row.permissions.filter(isPlayerPermission) : [],
                character: row.character ? summarizeCharacter(row.character) : null,
            }));
        },

        // One player's weapon names (their living character's, with its equipped weapon items, task 87), for the GM's
        // prompt dialog (fableUpdates2 task 37); null when they have no character, or the read failed
        weapons: async (gameId: string, userId: string): Promise<string[] | null> => {
            const {data, error} = await supabase.from(`game_player`)
                .select(`character:character_id (system, attacks:data->attacks, strikes:data->strikes, ${HELD_ITEMS})`)
                .eq(`game_id`, gameId).eq(`user_id`, userId).maybeSingle();
            if (error) {
                console.error(error);
                return null;
            }
            const character = (data as { character?: WeaponLists | null } | null)?.character;
            return character ? weaponNames(character) : null;
        },

        // One character's whole sheet, for the read-only sheet view (fableUpdates2 task 41); every member of the game may
        // read it (game_character_select_members). null when it isn't there, or the read failed.
        sheet: async (characterId: string): Promise<CharacterRow | null> => {
            const {data, error} = await supabase.from(`game_character`)
                .select(`id, name, system, owner_uid, archived, data`)
                .eq(`id`, characterId).maybeSingle();
            if (error) {
                console.error(error);
                return null;
            }
            return data ? {
                id: data.id, name: data.name, system: data.system, ownerUid: data.owner_uid, archived: !!data.archived, sheet: data.data,
            } : null;
        },

        // The game's archived characters, most recent first: those the GM sent to the grave (game.graveyard) and those
        // archived when their player was removed (fableUpdates2 task 78). If the game's own list can't be read, none
        // counts as removed (nothing is offered to give).
        graveyard: async (gameId: string): Promise<GraveCharacter[]> => {
            const [characters, game] = await Promise.all([
                supabase.from(`game_character`)
                    .select(`id, name, system, owner_uid, archived_at`)
                    .eq(`game_id`, gameId).eq(`archived`, true)
                    .order(`archived_at`, {ascending: false}),
                supabase.from(`game`).select(`graveyard`).eq(`id`, gameId).maybeSingle(),
            ]);
            if (characters.error) {
                console.error(characters.error);
                return [];
            }
            if (game.error) console.error(game.error);
            const sentToGrave = game.data ? new Set<string>((game.data.graveyard as string[] | null) ?? []) : null;
            return (characters.data ?? []).map((c: any) => ({
                id: c.id, name: c.name, system: c.system, ownerUid: c.owner_uid, archivedAt: c.archived_at,
                removed: !!sentToGrave && !sentToGrave.has(c.id),
            }));
        },
    },

    live: {
        // Calls onChange whenever a seat, a character or a held item in this game changes (refetch on change), and after
        // a rejoin or a rebuild, as changes meanwhile are missed (openLive, fableUpdates2 task 38); close the handle to
        // stop. A taken-back item (a deleted holding) sends nothing, as the channel is filtered (task 87)
        roster: (gameId: string, onChange: () => void): LiveHandle => openLive(() => supabase
                .channel(`roster-${gameId}-${crypto.randomUUID()}`)
                .on(`postgres_changes`, {event: `*`, schema: `public`, table: `game_player`, filter: `game_id=eq.${gameId}`}, onChange)
                .on(`postgres_changes`, {event: `*`, schema: `public`, table: `game_character`, filter: `game_id=eq.${gameId}`}, onChange)
                .on(`postgres_changes`, {event: `*`, schema: `public`, table: `character_items`, filter: `game_id=eq.${gameId}`}, onChange),
            {onSubscribed: (again) => again && onChange()}
        ),
    },

    set: {
        // Saves the sheet as the player's character (database checks the player is allowed)
        create: async (gameId: string, sheet: CharacterSheet) => {
            const {data, error} = await supabase.rpc(`create_character`, {
                p_game_id: gameId, p_id: sheet.id, p_name: sheet.name, p_system: sheet.system, p_data: sheet,
            });
            if (error) {
                console.error(error);
                toast.error(error.code === `23505` ? `You already have a character in this game.` : error.message || `Could not save the character.`);
                return null;
            }
            return data as string;
        },

        // The character's player or the game's GM: save an edited sheet (fableUpdates2 task 79). The database checks who
        // may, that it isn't archived, and that the sheet is this character's (its id and system); the name comes from it.
        // seenHitPoints: the hit points the edit form opened with (fableUpdates2 task 84): the database adds the form's
        // change to what is stored now, so damage or healing the GM applied meanwhile isn't undone
        update: async (sheet: CharacterSheet, seenHitPoints: unknown = null) => {
            const {error} = await supabase.rpc(`update_character`, {
                p_id: sheet.id, p_data: sheet, p_seen_hit_points: seenHitPoints ?? null,
            });
            if (error) {
                console.error(error);
                toast.error(error.message || `Could not save the character.`);
                return false;
            }
            return true;
        },

        // GM only (fableUpdates2 task 84): a roll's result in Canon or Turn taken off (damage: temporary hit points
        // first, not below 0) or added to (healing: up to the maximum) a living character's hit points; the database
        // also writes a note replying to the result. The hit points before and after, or null (the reason in a toast).
        applyRoll: async (resultId: string, characterId: string, amount: number, kind: ApplyKind) => {
            const {data, error} = await supabase.rpc(`apply_to_character`, {
                p_result_id: resultId, p_character_id: characterId, p_amount: amount, p_kind: kind,
            });
            if (error) {
                console.error(error);
                toast.error(error.message || `Could not apply the roll.`);
                return null;
            }
            return data as { before: HitPoints, after: HitPoints };
        },

        // GM only: archive the character and add it to the game's graveyard
        sendToGrave: async (characterId: string) => {
            const {error} = await supabase.rpc(`send_character_to_grave`, {p_character_id: characterId});
            if (error) {
                console.error(error);
                toast.error(error.message || `Could not send the character to the grave.`);
                return false;
            }
            return true;
        },

        // GM only: let a player create a new character (or take that back)
        allowNewCharacter: async (gameId: string, userId: string, allowed = true) => {
            const {error} = await supabase.rpc(`allow_new_character`, {p_game_id: gameId, p_user_id: userId, p_allowed: allowed});
            if (error) {
                console.error(error);
                toast.error(error.message || `Could not update the player.`);
                return false;
            }
            return true;
        },

        // GM only: take a player out of the game (fableUpdates2 task 78). The database clears a stick they hold,
        // archives their living character, deletes their seat and notifies them.
        removePlayer: async (gameId: string, userId: string) => {
            const {error} = await supabase.rpc(`remove_player`, {p_game_id: gameId, p_user_id: userId});
            if (error) {
                console.error(error);
                toast.error(error.message || `Could not remove the player.`);
                return false;
            }
            return true;
        },

        // GM only: give a removed player's character to a seated player without one (fableUpdates2 task 78); they
        // become its owner
        giveCharacter: async (characterId: string, userId: string) => {
            const {error} = await supabase.rpc(`give_character`, {p_character_id: characterId, p_user_id: userId});
            if (error) {
                console.error(error);
                toast.error(error.message || `Could not give the character.`);
                return false;
            }
            return true;
        },

        // GM only: what a player may do (fableUpdates2 task 55); the database removes repeats and sorts the list
        playerPermissions: async (gameId: string, userId: string, permissions: PlayerPermission[]) => {
            const {error} = await supabase.rpc(`set_player_permissions`, {
                p_game_id: gameId, p_user_id: userId, p_permissions: permissions,
            });
            if (error) {
                console.error(error);
                toast.error(error.message || `Could not update the player's permissions.`);
                return false;
            }
            return true;
        },
    },
};

export {supabaseCharacter};
