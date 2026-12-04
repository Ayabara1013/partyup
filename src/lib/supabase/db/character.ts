import toast from "react-hot-toast";
import {supabase} from "@/lib/supabase/client/client";
import type {CharacterSheet} from "@/lib/assets/classes/characterSheet";
import {type LiveHandle, openLive} from "@/lib/supabase/util/liveChannel";

// Characters live in "game_character" (whole sheet in `data`). Rules are enforced by database functions:
// one living character per player per game, creating needs game_player.can_create_character,
// and only the GM can send a character to the grave (game.graveyard) or allow a new one.

export type RosterCharacter = { id: string, name: string, system: string };

// What the player card shows; read straight out of the stored sheet (no full sheet download)
export type CharacterSummary = RosterCharacter & {
    lineage: string;      // D&D race / PF2e ancestry (+ heritage)
    className: string;    // "Wizard", or "Fighter 3 / Wizard 2" for a D&D multiclass
    level: number;
    hitPoints: { current: number, maximum: number, temporary: number } | null;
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
// `attacks`, Pathfinder `strikes`. In sheet order, each name once (any case), empty names left out.
type WeaponLists = { system?: unknown, attacks?: unknown, strikes?: unknown };
function weaponNames(c: WeaponLists | null | undefined): string[] {
    const raw = c?.system === `dnd5e` ? c.attacks : c?.strikes;
    const list: unknown[] = Array.isArray(raw) ? raw : [];
    const names: string[] = [];
    for (const weapon of list) {
        const name = String((weapon as { name?: unknown } | null)?.name ?? ``).trim();
        if (name && !names.some((n) => n.toLowerCase() === name.toLowerCase())) names.push(name);
    }
    return names;
}

// Dead by the sheet: D&D 5e at 3 failed death saves, Pathfinder 2e at Dying 4.
// (The database function send_character_to_grave applies the same rule.)
export const DND5E_DEATH_FAILURES = 3;
export const PF2E_DEAD_AT_DYING = 4;

// What the GM can let a player do (fableUpdates2 task 55): delete, pin, and add or remove Canon on any message but the
// GM's own, and move the talking stick. "Admin" in GM Tools gives or takes all four; the database keeps only the list.
export const PLAYER_PERMISSIONS = [`delete`, `pin`, `canon`, `talking_stick`] as const;
export type PlayerPermission = typeof PLAYER_PERMISSIONS[number];
const isPlayerPermission = (value: unknown): value is PlayerPermission =>
    (PLAYER_PERMISSIONS as readonly unknown[]).includes(value);

export type RosterEntry = {
    userId: string;
    canCreateCharacter: boolean;
    permissions: PlayerPermission[];    // what the GM let this player do (task 55); empty for most
    character: CharacterSummary | null; // the player's living character
};

export type GraveCharacter = RosterCharacter & { ownerUid: string, archivedAt: string };

// One character's whole row, for the read-only sheet view (fableUpdates2 task 41); `sheet` is untrusted JSON
export type CharacterRow = RosterCharacter & { ownerUid: string | null, sheet: CharacterSheet };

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
                    attacks:data->attacks, strikes:data->strikes,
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

        // One player's weapon names (their living character's), for the GM's prompt dialog (fableUpdates2 task 37);
        // null when they have no character, or the read failed
        weapons: async (gameId: string, userId: string): Promise<string[] | null> => {
            const {data, error} = await supabase.from(`game_player`)
                .select(`character:character_id (system, attacks:data->attacks, strikes:data->strikes)`)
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
                .select(`id, name, system, owner_uid, data`)
                .eq(`id`, characterId).maybeSingle();
            if (error) {
                console.error(error);
                return null;
            }
            return data ? {id: data.id, name: data.name, system: data.system, ownerUid: data.owner_uid, sheet: data.data} : null;
        },

        // Characters the GM sent to the grave, most recent first
        graveyard: async (gameId: string): Promise<GraveCharacter[]> => {
            const {data, error} = await supabase.from(`game_character`)
                .select(`id, name, system, owner_uid, archived_at`)
                .eq(`game_id`, gameId).eq(`archived`, true)
                .order(`archived_at`, {ascending: false});
            if (error) {
                console.error(error);
                return [];
            }
            return (data ?? []).map((c: any) => ({id: c.id, name: c.name, system: c.system, ownerUid: c.owner_uid, archivedAt: c.archived_at}));
        },
    },

    live: {
        // Calls onChange whenever a seat or a character in this game changes (refetch on change), and after a rejoin or
        // a rebuild, as changes meanwhile are missed (openLive, fableUpdates2 task 38); close the handle to stop
        roster: (gameId: string, onChange: () => void): LiveHandle => openLive(() => supabase
                .channel(`roster-${gameId}-${crypto.randomUUID()}`)
                .on(`postgres_changes`, {event: `*`, schema: `public`, table: `game_player`, filter: `game_id=eq.${gameId}`}, onChange)
                .on(`postgres_changes`, {event: `*`, schema: `public`, table: `game_character`, filter: `game_id=eq.${gameId}`}, onChange),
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
