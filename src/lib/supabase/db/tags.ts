import toast from "react-hot-toast";
import {supabase} from "@/lib/supabase/client/client";
import type {TagNode} from "@/lib/assets/rollPrompts";

// A tag_nodes row as selected below
type TagRow = {
    id: string, system_id: string | null, game_id: string | null, path: string, label: string,
    aliases: string[] | null, maps_to: string | null,
    defaults: { roll?: unknown, formula?: unknown, order?: unknown } | null, deprecated_at: string | null,
};

// A homebrew tag as the GM adds it (task 36): under a pack or homebrew node (null: the top level), its name, other
// names, the core node it maps to (null: the parent's) and what it rolls (null: 1d20 + [name])
export type NewTag = {
    parentId: string | null;
    label: string;
    aliases: string[];
    mapsTo: string | null;
    formula: string | null;
};

// The tag tree (fableUpdates2 task 33; table tag_nodes, seeded from src/lib/assets/tagPacks/). Every signed-in user
// reads the core and the packs, a game's members its homebrew. Only the game's GM writes, and only its homebrew,
// through the database functions add_tag, rename_tag and retire_tag (task 36), which check the parent, the names and
// the limits.
const supabaseTags = {
    get: {
        // A game's nodes: the core, its system's pack at the version the game pins (game.pack_version, read here so a
        // games list cached before the column existed still works), and its homebrew. Paths come back with ".";
        // they are shown with ">". Null on an error (the caller keeps the tags in the code).
        tree: async (gameId: string): Promise<TagNode[] | null> => {
            const {data: game, error: gameError} = await supabase.from(`game`)
                .select(`system, pack_version`).eq(`id`, gameId).single();
            if (gameError || !game) {
                console.error(`Could not load the game's tag pack version.`, gameError);
                return null;
            }
            const layers = [`and(system_id.is.null,game_id.is.null)`, `game_id.eq.${gameId}`];
            if (game.pack_version) layers.push(`and(system_id.eq."${game.system}",pack_version.eq."${game.pack_version}")`);
            const {data, error} = await supabase.from(`tag_nodes`)
                .select(`id, system_id, game_id, path, label, aliases, maps_to, defaults, deprecated_at`)
                .or(layers.join(`,`));
            if (error || !data) {
                console.error(`Could not load the tag tree.`, error);
                return null;
            }
            return (data as TagRow[]).map((row): TagNode => ({
                id: row.id,
                layer: row.game_id ? `homebrew` : row.system_id ? `pack` : `core`,
                path: String(row.path).replace(/\./g, `>`),
                label: row.label,
                aliases: Array.isArray(row.aliases) ? row.aliases : [],
                roll: typeof row.defaults?.roll === `string` ? row.defaults.roll : null,
                formula: typeof row.defaults?.formula === `string` ? row.defaults.formula : null,
                mapsTo: row.maps_to,
                order: Number(row.defaults?.order) || 0,
                deprecated: row.deprecated_at !== null,
            }));
        },
    },
    // The GM's homebrew tags (task 36). The functions refuse in the GM's words ("Only the GM can change this game's
    // tags", the limits), shown as a toast.
    set: {
        // The new tag's id, or null
        add: async (gameId: string, tag: NewTag): Promise<string | null> => {
            const {data, error} = await supabase.rpc(`add_tag`, {
                p_game_id: gameId, p_parent_id: tag.parentId, p_label: tag.label, p_aliases: tag.aliases,
                p_maps_to: tag.mapsTo, p_formula: tag.formula,
            });
            if (error) {
                console.error(error);
                toast.error(error.message || `Could not add the tag.`);
                return null;
            }
            return data as string;
        },
        rename: async (tagId: string, label: string) => {
            const {error} = await supabase.rpc(`rename_tag`, {p_tag_id: tagId, p_label: label});
            if (error) toast.error(error.message || `Could not rename the tag.`);
            return !error;
        },
        retire: async (tagId: string) => {
            const {error} = await supabase.rpc(`retire_tag`, {p_tag_id: tagId});
            if (error) toast.error(error.message || `Could not retire the tag.`);
            return !error;
        },
    },
};
export {supabaseTags};
