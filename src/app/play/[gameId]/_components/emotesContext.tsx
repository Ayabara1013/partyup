'use client';

import {createContext, useContext} from "react";
import type {Emote, EmoteSetRef} from "@/lib/supabase/util/emotes";

// The game's custom emotes for the play page (fableUpdates2 task 69), read by page.tsx: the chats draw a message's
// <:name:id> and a custom reaction with them, the pickers and the chat box's ":" list offer them, GM Tools changes them.
// Task 95: with the emotes of the sets on in the game, used the same way.
export type GameEmotes = {
    list: Emote[]; // the game's own by name, then each set's by name, the sets in the order they were turned on
    byId: ReadonlyMap<string, Emote>;
    sets: EmoteSetRef[]; // the sets on in the game, in that order (an empty one too)
    loaded: boolean;
    reload: () => void; // read the list again: a picker opening, the GM's change
};

// Outside the play page (the Settings preview): no emotes, so tokens show as :name:
const NONE: GameEmotes = {list: [], byId: new Map(), sets: [], loaded: false, reload: () => {}};

export const GameEmotesContext = createContext<GameEmotes>(NONE);

export const useGameEmotes = () => useContext(GameEmotesContext);
