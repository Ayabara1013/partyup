import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import {createdMs} from "@/lib/supabase/util/msgArrayManipulation";
import {readReactions} from "@/lib/supabase/util/reactions";
import type {CachedMessage} from "@/lib/util/localStorage";

// Within this distance of the bottom, the window follows new messages
const NEAR_BOTTOM_PX = 80;

// Rows drawn when a window opens, and how many more each time the reader scrolls up to the top of them
const FIRST_ROWS = 250;
const MORE_ROWS = 50;
// Within this distance of the top, scrolling up draws earlier rows
const NEAR_TOP_PX = 4;

// Where the drawn rows start: a row's created time and id (the list is sorted by both), so the start stays put when
// messages are added at the end or deleted
type RowStart = { ms: number, id: string };
const rowStart = (m: CachedMessage): RowStart => ({ms: createdMs(m), id: m.id});
const atOrAfter = (m: CachedMessage, s: RowStart) => createdMs(m) > s.ms || (createdMs(m) === s.ms && m.id >= s.id);
const after = (m: CachedMessage, s: RowStart) => createdMs(m) > s.ms || (createdMs(m) === s.ms && m.id > s.id);

// Index of the first row after a position (rows.length if none). The rows are sorted, so it walks back from the end.
function firstAfter(rows: { message: CachedMessage }[], from: RowStart) {
    let i = rows.length;
    while (i > 0 && after(rows[i - 1].message, from)) i--;
    return i;
}

// Scrolls a drawn message into the middle of its chat and flashes it
function flashRow(area: HTMLElement | null, messageId: string) {
    const el = area?.querySelector(`[data-msg-id="${messageId}"]`);
    if (!el) return;
    el.scrollIntoView({behavior: `smooth`, block: `center`});
    el.classList.add(`msg--flash`);
    setTimeout(() => el.classList.remove(`msg--flash`), 1500);
}

// Scrolls a chat to its end marker, below the last row
function scrollToEnd(end: HTMLElement | null) {
    end?.scrollIntoView({behavior: `smooth`, block: `start`});
}

// A chat window's scrolling: following new messages, the new-message count and line, the button back to the latest,
// earlier rows drawn at the top with your place kept, and the jump to a message. Returns what the window draws with.
export function useChatScroll(
    rows: { message: CachedMessage }[], results: Map<string, CachedMessage[]>, attachedTo: Map<string, string>,
    userId: string | undefined
) {
    const windowEnd = useRef<HTMLDivElement | null>(null);
    const messageAreaRef = useRef<HTMLDivElement | null>(null);

    // Follows new messages only while the reader is at the bottom: scrolling up stops it, scrolling back down
    // resumes it. Only an upward scroll turns it off, so the smooth scroll to a new message never does.
    const followNew = useRef(true);
    const lastScrollTop = useRef(0);

    // null: the last FIRST_ROWS rows, sliding with new messages while you follow them. Set the first time you scroll
    // up (and moved up when earlier rows are drawn or you jump), so new messages don't push rows out above you.
    const [startAt, setStartAt] = useState<RowStart | null>(null);
    const start = useMemo(() => {
        const latest = Math.max(0, rows.length - FIRST_ROWS);
        if (!startAt) return latest;
        const i = rows.findIndex(({message}) => atOrAfter(message, startAt));
        return i < 0 ? latest : i;
    }, [rows, startAt]);
    const startOf = (i: number): RowStart => rowStart(rows[i].message);

    // Set when you leave the bottom: the last row then. Rows after it are new to you; the button shows while it's set.
    const [awayFrom, setAwayFrom] = useState<RowStart | null>(null);

    // Messages that became the newest in this chat since you left the bottom, not counting your own. Edits and pins
    // change no row; a new message deleted before you're back leaves the rows, so it drops out of the count.
    const newCount = useMemo(() => {
        if (!awayFrom) return 0;
        let count = 0;
        for (let i = rows.length - 1; i >= 0 && after(rows[i].message, awayFrom); i--) {
            const m = rows[i].message;
            if (m.system || !userId || m.playerId !== userId) count++;
        }
        return count;
    }, [rows, awayFrom, userId]);

    // The line: above the first new row while you're away; it goes once you're back at the bottom
    const newLineIndex = useMemo(() => {
        if (!awayFrom || newCount === 0) return -1;
        const i = firstAfter(rows, awayFrom);
        return i < rows.length ? i : -1;
    }, [rows, awayFrom, newCount]);

    // Back at the bottom (scrolled there, or the button): the button and the line go
    const backAtBottom = () => {
        followNew.current = true;
        if (awayFrom) setAwayFrom(null);
    };

    const toLatest = () => {
        backAtBottom();
        scrollToEnd(windowEnd.current);
    };

    // Scroll position before earlier rows are drawn above, to keep the view where it was
    const restoreFrom = useRef<{ height: number, top: number } | null>(null);

    const onScroll = () => {
        const area = messageAreaRef.current;
        if (!area) return;
        const up = area.scrollTop < lastScrollTop.current;
        if (area.scrollHeight - area.scrollTop - area.clientHeight < NEAR_BOTTOM_PX) backAtBottom();
        else if (up) {
            followNew.current = false;
            // Leaving the bottom: what comes after the current last row is new (set once per trip up)
            if (!awayFrom && rows.length > 0) setAwayFrom(startOf(rows.length - 1));
        }
        lastScrollTop.current = area.scrollTop;
        if (!up || rows.length === 0) return;

        if (area.scrollTop <= NEAR_TOP_PX && start > 0) {
            // Reached the first drawn row: draw MORE_ROWS earlier ones and keep your place
            restoreFrom.current = {height: area.scrollHeight, top: area.scrollTop};
            setStartAt(startOf(Math.max(0, start - MORE_ROWS)));
        } else if (!startAt && !followNew.current) {
            setStartAt(startOf(start)); // reading back: stop sliding (same rows, nothing moves)
        }
    };

    // After earlier rows are drawn above: move the scroll position down by their height, so the view stays put
    useLayoutEffect(() => {
        const area = messageAreaRef.current;
        const from = restoreFrom.current;
        if (!area || !from) return;
        restoreFrom.current = null;
        area.scrollTop = from.top + (area.scrollHeight - from.height);
    }, [start]);

    // Scrolls to a message of this chat and flashes it. If it isn't drawn yet, or is drawn but so close to the first
    // drawn row that scrolling there would reach the top (and draw more mid-scroll), it first draws a batch above it.
    // Stable: it reads the rows through a ref. A result drawn inside its roll's row (task 43) is found by that row; its
    // panel carries the result's id, so the panel is what flashes.
    const view = useRef({rows, start, attachedTo});
    useEffect(() => {
        view.current = {rows, start, attachedTo};
    }, [rows, start, attachedTo]);
    const pendingJump = useRef<string | null>(null);
    const jumpToMessage = useCallback((messageId: string) => {
        const {rows, start, attachedTo} = view.current;
        const rowId = attachedTo.get(messageId) ?? messageId;
        const i = rows.findIndex(({message}) => message.id === rowId);
        if (i < 0) return; // not in this chat
        if (i >= start && (start === 0 || i - start >= MORE_ROWS)) return flashRow(messageAreaRef.current, messageId);
        pendingJump.current = messageId;
        const from = rows[Math.max(0, i - MORE_ROWS)].message;
        setStartAt(rowStart(from));
    }, []);
    useEffect(() => {
        const id = pendingJump.current;
        if (!id) return;
        pendingJump.current = null;
        flashRow(messageAreaRef.current, id);
    }, [start]);

    // Scroll when this chat gets a new last message (not for edits, pins or deletes further up).
    // Your own new message always scrolls into view, and following resumes from there.
    const lastMessage = rows.length > 0 ? rows[rows.length - 1].message : null;
    const lastRowId = lastMessage?.id ?? null;
    const lastIsMine = !!lastMessage && !lastMessage.system && !!userId && lastMessage.playerId === userId;
    useEffect(() => {
        if (!lastRowId) return;
        if (lastIsMine) followNew.current = true;
        if (followNew.current) scrollToEnd(windowEnd.current);
    }, [lastRowId, lastIsMine]);
    // A result arriving inside the last row (task 43) adds no row, only height: scroll on while following new messages.
    // Only when the same last row gains a result that isn't deleted, so "Show deleted messages" or a delete doesn't scroll.
    const lastResultCount = lastRowId ? results.get(lastRowId)?.filter((result) => !result.deleted).length ?? 0 : 0;
    const seenResults = useRef({rowId: lastRowId, count: lastResultCount});
    useEffect(() => {
        const seen = seenResults.current;
        seenResults.current = {rowId: lastRowId, count: lastResultCount};
        if (seen.rowId === lastRowId && lastResultCount > seen.count && followNew.current) {
            scrollToEnd(windowEnd.current);
        }
    }, [lastRowId, lastResultCount]);
    // A reaction's new chip on the last row or one of its results (fableUpdates2 task 60) adds height the same way:
    // scroll on while following new messages. Only when the same last row gains a chip; one going doesn't scroll.
    const lastChipCount = lastMessage
        ? [lastMessage, ...(results.get(lastMessage.id) ?? [])].reduce((n, m) => n + readReactions(m.reactions).length, 0)
        : 0;
    const seenChips = useRef({rowId: lastRowId, count: lastChipCount});
    useEffect(() => {
        const seen = seenChips.current;
        seenChips.current = {rowId: lastRowId, count: lastChipCount};
        if (seen.rowId === lastRowId && lastChipCount > seen.count && followNew.current) {
            scrollToEnd(windowEnd.current);
        }
    }, [lastRowId, lastChipCount]);
    // A picture that loads after the scroll to the end (a message's pictures, fableUpdates2 task 67) adds its height
    // then: scroll on while following new messages. `load` doesn't bubble, so it's caught on its way down to the
    // picture; loads in the same frame scroll once. Not a picture in a reply's hover box, which loads only while hovered.
    useEffect(() => {
        const area = messageAreaRef.current;
        if (!area) return;
        let frame = 0;
        const onLoad = (event: Event) => {
            if (!(event.target instanceof HTMLImageElement) || event.target.closest(`.reply__popup`)) return;
            if (!followNew.current || frame) return;
            frame = requestAnimationFrame(() => {
                frame = 0;
                if (followNew.current) scrollToEnd(windowEnd.current);
            });
        };
        area.addEventListener(`load`, onLoad, true);
        return () => {
            area.removeEventListener(`load`, onLoad, true);
            cancelAnimationFrame(frame);
        };
    }, []);

    return {messageAreaRef, windowEnd, start, awayFrom, newCount, newLineIndex, onScroll, toLatest, jumpToMessage};
}
