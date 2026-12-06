import {memo, useEffect, useRef} from "react";
import EmoteImage from "@/components/ui/emoteImage";

export type ChatOption = {
    name: string;
    value: string;
    note?: string; // a short hint after the name (the GM's /prompt steps, fableUpdates2 task 58)
    image?: string; // a custom emote's picture, before its name (the ":" list, task 69)
    unavailable?: boolean; // greyed, still picked like any other (a /roll's stats without a character, task 83)
};

type ChatOptionHeaderProps = {
    title: string;
    list: ChatOption[];
    highlightIndex: number; // -1: none
    onSelect: (index: number) => void;
};

// Mention / command suggestions shown above the chat input.
function ChatOptionHeader({title, list, highlightIndex, onSelect}: ChatOptionHeaderProps) {
    const listRef = useRef<HTMLDivElement>(null);

    // The highlighted entry stays in view when the arrows move past the list's edge (a /prompt step lists up to 24,
    // task 58), by scrolling the list only, not the page. With none highlighted (a step that opened by itself, maybe
    // in the same box as the step before), the list starts at its top.
    useEffect(() => {
        const box = listRef.current;
        if (!box) return;
        const item = box.querySelector<HTMLElement>(`[aria-selected="true"]`);
        if (!item) {
            box.scrollTop = 0;
            return;
        }
        const outer = box.getBoundingClientRect(), inner = item.getBoundingClientRect();
        if (inner.top < outer.top) box.scrollTop -= outer.top - inner.top;
        else if (inner.bottom > outer.bottom) box.scrollTop += inner.bottom - outer.bottom;
    }, [highlightIndex, list]);

    if (list.length === 0) return null;

    return (
        <div ref={listRef} className="chat-options popup-surface" role="listbox">
            {title && <div className="chat-options__title">{title}</div>}
            {list.map((item, i) =>
                <button key={`${item.value}-${i}`} role="option" aria-selected={i === highlightIndex}
                    className={[
                        `chat-options__item`,
                        i === highlightIndex && `chat-options__item--active`,
                        item.unavailable && `chat-options__item--unavailable`, // greyed (task 83)
                    ].filter(Boolean).join(` `)}
                    // Keep focus in the editor while clicking an option
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => onSelect(i)}>
                    {item.image && <EmoteImage name={item.name.replace(/^:|:$/g, ``)} url={item.image}
                                               className="emote chat-options__image"/>}
                    {item.name}
                    {item.note && <span className="chat-options__note">{item.note}</span>}
                </button>
            )}
        </div>
    );
}

export default memo(ChatOptionHeader);
