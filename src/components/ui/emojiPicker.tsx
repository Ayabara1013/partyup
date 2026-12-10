'use client';

import '@/styles/emojiPicker.scss';
import {useMemo} from "react";
import {
    Categories, CategoryNav, Empty, List, LoadError, Loading, Preview, Root, Search, SkinTone, Viewport,
} from "emoji-picker-react/primitives";
import type {CategoryConfig, CategoryIcons, CustomEmoji, EmojiClickData} from "emoji-picker-react/primitives";
import type {Emote} from "@/lib/supabase/util/emotes";

// Each category's tab, drawn as one of its emojis: a picker built from the parts has no icons of its own
const tabIcon = (emoji: string) => <span aria-hidden="true">{emoji}</span>;
const CATEGORY_ICONS: CategoryIcons = {
    [Categories.CUSTOM]: tabIcon(`⭐`),
    [Categories.SUGGESTED]: tabIcon(`🕒`),
    [Categories.SMILEYS_PEOPLE]: tabIcon(`😀`),
    [Categories.ANIMALS_NATURE]: tabIcon(`🐻`),
    [Categories.FOOD_DRINK]: tabIcon(`🍔`),
    [Categories.TRAVEL_PLACES]: tabIcon(`✈️`),
    [Categories.ACTIVITIES]: tabIcon(`⚽`),
    [Categories.OBJECTS]: tabIcon(`💡`),
    [Categories.SYMBOLS]: tabIcon(`🔣`),
    [Categories.FLAGS]: tabIcon(`🏁`),
};

// The sections in order: the game's emotes first, as "Emotes" (task 69; the package hides an empty section), then a
// section per emote set on in the game (task 95, added below), then the package's own with their usual names
const GAME_EMOTES: CategoryConfig = {category: Categories.CUSTOM, name: `Emotes`};
const PACKAGE_CATEGORIES = [
    Categories.SUGGESTED, Categories.SMILEYS_PEOPLE, Categories.ANIMALS_NATURE, Categories.FOOD_DRINK,
    Categories.TRAVEL_PLACES, Categories.ACTIVITIES, Categories.OBJECTS, Categories.SYMBOLS, Categories.FLAGS,
];

// The app's emoji picker (fableUpdates2 task 65), used by the chat box's emoji button and a message menu's "React".
// Built from emoji-picker-react's parts (`emoji-picker-react/primitives`), which keep the search (28 languages), the
// keyboard moves, the ARIA roles and the virtual list; every part is drawn by the app (emojiPicker.scss), so a theme
// can restyle it. Native emojis only, so nothing is fetched from another site. "Frequently used" is the package's own
// list in this browser (localStorage `epr_suggested`). Load it with next/dynamic (ssr: false) where it opens.
// Task 69: the game's custom emotes (the package's `customEmojis`) as its first section; a pick of one goes to
// onPickEmote instead of onPick. Task 95: each emote set on in the game as a section of its own after it (the
// package's groups of custom emojis), named after the set, its first emote's picture as its tab.
export default function EmojiPicker({onPick, emotes = [], onPickEmote}: {
    onPick: (emoji: string) => void, emotes?: Emote[], onPickEmote?: (emote: Emote) => void,
}) {
    const customEmojis = useMemo<CustomEmoji[]>(() => emotes.map((emote) => ({
        id: emote.id, names: [emote.name], imgUrl: emote.url, ...(emote.set ? {group: emote.set.id} : {}),
    })), [emotes]);
    const categories = useMemo(() => {
        const sets = new Map<string, CategoryConfig>();
        for (const emote of emotes) {
            if (!emote.set || sets.has(emote.set.id)) continue;
            sets.set(emote.set.id, {
                category: Categories.CUSTOM, name: emote.set.name, group: emote.set.id,
                // A plain picture, as emoteImage.tsx draws one; the tab's name is the set's (its aria-label)
                // eslint-disable-next-line @next/next/no-img-element
                icon: <img className="emote" src={emote.url} alt="" draggable={false}/>,
            });
        }
        return [GAME_EMOTES, ...sets.values(), ...PACKAGE_CATEGORIES];
    }, [emotes]);

    // A custom emote's click data carries its id as `unified`
    const click = (data: EmojiClickData) => {
        if (!data.isCustom) return onPick(data.emoji);
        const emote = emotes.find((e) => e.id === data.unified) ?? emotes.find((e) => e.name === data.names[0]);
        if (emote) onPickEmote?.(emote);
    };

    return (
        <Root className="emoji-picker" emojiStyle="native" suggestedEmojisMode="frequent" autoFocusSearch
              categories={categories} customEmojis={customEmojis}
              categoryIcons={CATEGORY_ICONS} previewConfig={{defaultCaption: `Pick an emoji`}}
              onEmojiClick={click}>
            <Search className="emoji-picker__search"><SkinTone/></Search>
            <CategoryNav className="emoji-picker__tabs"/>
            <Viewport className="emoji-picker__grid">
                <List/>
                <Empty className="emoji-picker__empty">No emoji found</Empty>
                <Loading/>
                <LoadError/>
            </Viewport>
            <Preview className="emoji-picker__name"/>
        </Root>
    );
}
