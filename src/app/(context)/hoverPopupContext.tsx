'use client';
import {createContext, useContext, useEffect, useLayoutEffect, useRef, useState} from "react";
import type {ReactNode, RefObject} from "react";
import {createPortal} from "react-dom";

// A layer over the whole page for popups shown while the mouse is over something (a reply's hover box; fableUpdates2
// task 71, at the owner's word), as popupModalContext.tsx's dialog is for the app's popup: a popup drawn here is never
// cut off by, and never adds scrolling to, the box its anchor sits in (a chat's messages). It goes into the layer
// through a portal, so its content keeps the contexts of the component that draws it (the play page's emotes, files
// and player cards). It is placed against its anchor: below it, or above it when there's more room there, inside the
// window, and closes when anything else scrolls or the window is resized.

const EDGE_GAP_PX = 8;     // space kept between a popup and the window's edges
const HIDE_DELAY_MS = 120; // the mouse may cross from the anchor to its popup without it closing

const HoverLayerContext = createContext<HTMLElement | null>(null);

export function HoverPopupProvider({children}: { children: ReactNode }) {
    const [layer, setLayer] = useState<HTMLDivElement | null>(null);
    return (
        <HoverLayerContext.Provider value={layer}>
            {children}
            <div ref={setLayer} className="hover-layer"/>
        </HoverLayerContext.Provider>
    );
}

// Whether the popup shows. Put show and hide on the anchor's onMouseEnter and onMouseLeave, and draw the HoverPopup
// inside the anchor: React counts it as inside (a portal follows the React tree), so moving onto the popup doesn't
// leave the anchor. hide waits a moment, so crossing a gap between them keeps it; close is at once.
export function useHoverPopup() {
    const [state, setState] = useState<`closed` | `open` | `closing`>(`closed`);
    useEffect(() => {
        if (state !== `closing`) return;
        const timer = setTimeout(() => setState(`closed`), HIDE_DELAY_MS);
        return () => clearTimeout(timer);
    }, [state]);
    return {
        open: state !== `closed`,
        show: () => setState(`open`),
        hide: () => setState((s) => s === `closed` ? s : `closing`),
        close: () => setState(`closed`),
    };
}

// The popup, in the layer. `className` gives it its look; its width can follow the anchor's through the CSS variable
// --hover-anchor-width (set here).
export function HoverPopup({anchor, className, onClose, children}: {
    anchor: RefObject<HTMLElement | null>,
    className: string,
    onClose: () => void,
    children: ReactNode,
}) {
    const layer = useContext(HoverLayerContext);
    const ref = useRef<HTMLDivElement>(null);

    // Placed before it is painted, and again when its size changes (a picture in it loading)
    useLayoutEffect(() => {
        const box = ref.current;
        const at = anchor.current;
        if (!box || !at) return;
        const place = () => {
            const a = at.getBoundingClientRect();
            box.style.setProperty(`--hover-anchor-width`, `${a.width}px`);
            box.style.maxHeight = ``;
            const b = box.getBoundingClientRect();
            const width = document.documentElement.clientWidth;
            const height = document.documentElement.clientHeight;
            const below = height - EDGE_GAP_PX - a.bottom;
            const above = a.top - EDGE_GAP_PX;
            const downward = b.height <= below || below >= above;
            const room = Math.max(0, downward ? below : above);
            if (b.height > room) box.style.maxHeight = `${room}px`;
            box.style.top = `${downward ? a.bottom : a.top - Math.min(b.height, room)}px`;
            box.style.left = `${Math.max(EDGE_GAP_PX, Math.min(a.left, width - EDGE_GAP_PX - b.width))}px`;
            box.style.visibility = `visible`;
        };
        place();
        const observer = new ResizeObserver(place);
        observer.observe(box);
        return () => observer.disconnect();
    }, [anchor, layer]);

    // Its anchor moves when the page or its box scrolls (a jump to the original too): it closes rather than float apart
    useEffect(() => {
        const onScroll = (event: Event) => {
            if (event.target instanceof Node && ref.current?.contains(event.target)) return; // its own scrolling
            onClose();
        };
        window.addEventListener(`scroll`, onScroll, true);
        window.addEventListener(`resize`, onClose);
        return () => {
            window.removeEventListener(`scroll`, onScroll, true);
            window.removeEventListener(`resize`, onClose);
        };
    }, [onClose]);

    if (!layer) return null;
    return createPortal(<div ref={ref} className={`hover-layer__popup ${className}`}>{children}</div>, layer);
}
