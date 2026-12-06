import toast from "react-hot-toast";
import {supabase} from "@/lib/supabase/client/client";

// A game's items (fableUpdates2 task 82), in the table game_items: written only by the game's GM (its rules), read by
// the GM, and by the game's players only while a character in their game holds the item. Who holds what is in
// character_items (a quantity and Equipped for each character and item), read by the game's members and written only
// through give_item and set_held_item, which only the game's GM may call.
const TABLE = `game_items`;
const HELD = `character_items`;

export type GameItem = {
    id: string;
    name: string;
    kind: string;                    // weapon, armour, gear or consumable (itemFields.ts)
    description: string;
    details: Record<string, string>; // price, weight or Bulk, a weapon's damage... by key (itemFields.ts)
};
export type ItemValues = Omit<GameItem, `id`>;
// Who holds an item, as the GM's Items tab lists it
export type Holding = {
    id: string, itemId: string, characterId: string, characterName: string, archived: boolean, quantity: number,
    equipped: boolean,
};
// An item a character holds, as their sheet shows it
export type HeldItem = { id: string, quantity: number, equipped: boolean, item: GameItem };

type ItemRow = { id: string, name: string, kind: string, description: string | null, details: unknown };
const COLUMNS = `id, name, kind, description, details`;
type HoldingRow = {
    id: string, item_id: string, character_id: string, quantity: number, equipped: boolean,
    character: { name: string | null, archived: boolean | null } | null,
};
type HeldRow = { id: string, quantity: number, equipped: boolean, item: ItemRow | null };

// Details as saved: an object of strings (anything else is left out)
const readDetails = (details: unknown): Record<string, string> =>
    details && typeof details === `object` && !Array.isArray(details)
        ? Object.fromEntries(Object.entries(details).filter(([, v]) => typeof v === `string`)) as Record<string, string>
        : {};

const fromRow = (row: ItemRow): GameItem => ({
    id: row.id, name: row.name, kind: row.kind, description: row.description ?? ``, details: readDetails(row.details),
});
const toRow = (v: ItemValues) => ({
    name: v.name.trim(), kind: v.kind, description: v.description.trim(), details: v.details,
});

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

// Logs and toasts; a function's own sentence ("Only the GM can give items.") when it raised one
const fail = (error: { message?: string } | null, words: string, own = false) => {
    console.error(words, error);
    toast.error(own && error?.message ? error.message : words);
    return null;
};

const supabaseItems = {
    get: {
        // A game's items by name (the GM's); null on an error
        list: async (gameId: string): Promise<GameItem[] | null> => {
            const {data, error} = await supabase.from(TABLE).select(COLUMNS).eq(`game_id`, gameId).order(`name`);
            if (error || !data) {
                console.error(`Could not load the items.`, error);
                return null;
            }
            return (data as ItemRow[]).map(fromRow);
        },
        // Who holds what in a game, with the characters' names; null on an error
        holdings: async (gameId: string): Promise<Holding[] | null> => {
            const {data, error} = await supabase.from(HELD)
                .select(`id, item_id, character_id, quantity, equipped, character:game_character(name, archived)`)
                .eq(`game_id`, gameId);
            if (error || !data) {
                console.error(`Could not load who holds the items.`, error);
                return null;
            }
            return (data as unknown as HoldingRow[]).map((row) => ({
                id: row.id, itemId: row.item_id, characterId: row.character_id,
                characterName: row.character?.name || `A character`, archived: !!row.character?.archived,
                quantity: row.quantity, equipped: !!row.equipped,
            })).sort((a, b) => a.characterName.localeCompare(b.characterName));
        },
        // The items a character holds, by name, for their sheet; null on an error
        held: async (characterId: string): Promise<HeldItem[] | null> => {
            const {data, error} = await supabase.from(HELD)
                .select(`id, quantity, equipped, item:game_items(${COLUMNS})`).eq(`character_id`, characterId);
            if (error || !data) {
                console.error(`Could not load the character's items.`, error);
                return null;
            }
            // An item the caller can't read comes back null, and is left out
            return (data as unknown as HeldRow[]).flatMap((row) => row.item
                ? [{id: row.id, quantity: row.quantity, equipped: !!row.equipped, item: fromRow(row.item)}]
                : []).sort((a, b) => byName(a.item, b.item));
        },
    },
    set: {
        // The saved item, or null with a toast
        add: async (gameId: string, values: ItemValues): Promise<GameItem | null> => {
            const {data, error} = await supabase.from(TABLE).insert({game_id: gameId, ...toRow(values)})
                .select(COLUMNS).single();
            return error || !data ? fail(error, `Could not add the item.`) : fromRow(data as ItemRow);
        },
        update: async (id: string, values: ItemValues): Promise<GameItem | null> => {
            const {data, error} = await supabase.from(TABLE).update(toRow(values)).eq(`id`, id)
                .select(COLUMNS).single();
            return error || !data ? fail(error, `Could not save the item.`) : fromRow(data as ItemRow);
        },
        // Deleting an item takes it from every character holding it (the database's cascade)
        remove: async (id: string): Promise<boolean> => {
            const {error} = await supabase.from(TABLE).delete().eq(`id`, id);
            if (!error) return true;
            fail(error, `Could not delete the item.`);
            return false;
        },
        // Gives a character more of an item; the quantity they hold now, or null with a toast
        give: async (itemId: string, characterId: string, quantity: number): Promise<number | null> => {
            const {data, error} = await supabase.rpc(`give_item`,
                {p_item_id: itemId, p_character_id: characterId, p_quantity: quantity});
            return error || typeof data !== `number` ? fail(error, `Could not give the item.`, true) : data;
        },
        // Sets what a character holds: 0 takes the item back; `equipped` left out keeps it. True when saved.
        held: async (id: string, quantity: number, equipped?: boolean): Promise<boolean> => {
            const {error} = await supabase.rpc(`set_held_item`,
                {p_id: id, p_quantity: quantity, p_equipped: equipped ?? null});
            if (!error) return true;
            fail(error, `Could not change what the character holds.`, true);
            return false;
        },
    },
};
export {supabaseItems};
