'use client';

import {createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore} from "react";
import type {ReactNode} from "react";
import {supabaseLibrary} from "@/lib/supabase/db/library";
import type {LibraryCard, PictureAddress} from "@/lib/supabase/db/library";
import {findEntries} from "@/lib/supabase/util/libraryCards";
import {usePopupModal} from "@/app/(context)/popupModalContext";

// The GM library's cards in the chat (fableUpdates2 task 73). A card is a message's <entry:id> token
// (util/libraryCards.ts); it shows the entry as it is now, read through library_cards, which gives each member only
// the entries shown to them, and the GM their own. Players can't hear about changes to the library (Realtime only
// tells those who can read a row), so the cards on screen are asked for again every minute and when the page is shown
// again, and a card drawn for the first time (a new card, a scroll back) asks at once: a change or a take-back reaches
// players within a minute. Uploaded pictures are read through addresses that work for 10 minutes, so a taken-back
// picture's address soon stops working; a drawn picture keeps the address it loaded with. Outside the play page (the
// Settings preview) there are no cards.

const BATCH = 100;                   // ids per request (library_cards' limit)
const POLL_MS = 60 * 1000;           // the drawn cards are asked for again this often
const RETRY_MS = 30 * 1000;          // after a failed request, its cards are asked for again
const STALE_MS = 5 * 1000;           // a card drawn again asks again when what is known is older than this
const PICTURE_SECONDS = 10 * 60;     // an uploaded picture's address works this long
const MARGIN_MS = 2 * 60 * 1000;     // an address this close to expiring counts as expired

type CardStore = {
    peek: (id: string) => LibraryCard | null | undefined; // null: not shown to you (or gone); undefined: not asked yet
    draw: (id: string) => () => void;                     // a card on screen: asked for, and again while drawn
    again: () => void;                                     // the drawn cards are asked for again now
    picture: (path: string) => string | null | undefined;  // an uploaded picture's address (null: none can be had)
    wantPicture: (path: string) => void;
    refreshPicture: (path: string) => Promise<string | null>;
    subscribe: (listener: () => void) => () => void;
};

// Asks for a set of keys together, a moment after the first is asked for
function batcher(run: (keys: string[]) => Promise<void>) {
    const queued = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    return (key: string) => {
        queued.add(key);
        timer ??= setTimeout(() => {
            timer = null;
            const keys = [...queued];
            queued.clear();
            void run(keys);
        }, 0);
    };
}

function createCards(): CardStore {
    const known = new Map<string, { card: LibraryCard | null, at: number }>();
    const drawn = new Map<string, number>(); // id -> how many cards on screen show it
    const asking = new Set<string>();
    const askAgain = new Set<string>(); // asked for while a request for it was out: asked again once it's back
    const addresses = new Map<string, PictureAddress | null>();
    const waiting = new Map<string, ((url: string | null) => void)[]>();
    const listeners = new Set<() => void>();
    const notify = () => listeners.forEach((listener) => listener());
    const isFresh = (a: PictureAddress | null | undefined) => !!a && a.expires - MARGIN_MS > Date.now();

    const askCards = batcher(async (ids) => {
        for (let i = 0; i < ids.length; i += BATCH) {
            const part = ids.slice(i, i + BATCH);
            part.forEach((id) => asking.add(id));
            const found = await supabaseLibrary.get.cards(part);
            part.forEach((id) => asking.delete(id));
            // A failed request keeps what was known, and its cards are asked for again in a while
            if (!found) {
                setTimeout(() => part.forEach((id) => drawn.has(id) && ask(id)), RETRY_MS);
                continue;
            }
            const byId = new Map(found.map((card) => [card.id, card]));
            const at = Date.now();
            for (const id of part) {
                const card = byId.get(id) ?? null;
                known.set(id, {card, at});
                // A picture refused earlier (taken back while its address was asked for) is asked for again now that
                // the entry is shown
                if (card?.shown && card.imagePath && addresses.get(card.imagePath) === null) addresses.delete(card.imagePath);
            }
        }
        notify();
        // An answer read before a change the GM just made (a take-back while a poll was out) is read again
        const again = ids.filter((id) => askAgain.delete(id));
        again.forEach((id) => askCards(id));
    });
    const ask = (id: string) => {
        if (asking.has(id)) askAgain.add(id);
        else askCards(id);
    };

    const askPictures = batcher(async (paths) => {
        const found = await supabaseLibrary.pictures.addresses(paths, PICTURE_SECONDS);
        for (const path of paths) {
            const a = found?.get(path);
            if (a) addresses.set(path, a);
            else if (found && !isFresh(addresses.get(path))) addresses.set(path, null);
            const url = isFresh(addresses.get(path)) ? addresses.get(path)!.url : null;
            waiting.get(path)?.forEach((resolve) => resolve(url));
            waiting.delete(path);
        }
        notify();
    });

    return {
        peek: (id) => known.get(id)?.card,
        draw: (id) => {
            drawn.set(id, (drawn.get(id) ?? 0) + 1);
            const k = known.get(id);
            if (!k || Date.now() - k.at > STALE_MS) ask(id);
            return () => {
                const n = (drawn.get(id) ?? 1) - 1;
                if (n > 0) drawn.set(id, n);
                else drawn.delete(id);
            };
        },
        again: () => drawn.forEach((_, id) => ask(id)),
        picture: (path) => {
            const a = addresses.get(path);
            return a === undefined ? undefined : a?.url ?? null;
        },
        wantPicture: (path) => {
            const a = addresses.get(path);
            if (a === null || isFresh(a)) return;
            askPictures(path);
        },
        refreshPicture: (path) => new Promise((resolve) => {
            waiting.set(path, [...(waiting.get(path) ?? []), resolve]);
            askPictures(path);
        }),
        subscribe: (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
}

const LibraryCardsContext = createContext<CardStore | null>(null);

// One per game and account: another account never sees what this one was shown
export function LibraryCardsProvider({gameId, userId, children}: { gameId: string, userId?: string, children: ReactNode }) {
    // A new store for each game and account (set while rendering, React's way to follow a value)
    const owner = `${gameId}:${userId ?? ``}`;
    const [store, setStore] = useState(() => ({owner, cards: createCards()}));
    if (store.owner !== owner) setStore({owner, cards: createCards()});
    const cards = store.owner === owner ? store.cards : null;
    useEffect(() => {
        if (!cards) return;
        const timer = setInterval(() => {
            if (document.visibilityState === `visible`) cards.again();
        }, POLL_MS);
        const shown = () => {
            if (document.visibilityState === `visible`) cards.again();
        };
        document.addEventListener(`visibilitychange`, shown);
        return () => {
            clearInterval(timer);
            document.removeEventListener(`visibilitychange`, shown);
        };
    }, [cards]);
    return <LibraryCardsContext.Provider value={cards}>{children}</LibraryCardsContext.Provider>;
}

// After the GM shows, takes back or changes an entry: the cards on screen are asked for again now (nothing outside
// the play page)
export function useRefreshLibraryCards() {
    const cards = useContext(LibraryCardsContext);
    return () => cards?.again();
}

// A message's cards, under its text and pictures. `small`: a Pinned Messages card (no description).
export function LibraryCards({text, small = false}: { text: string, small?: boolean }) {
    const cards = useContext(LibraryCardsContext);
    const ids = useMemo(() => findEntries(text), [text]);
    if (!cards || ids.length === 0) return null;
    return (
        <div className={`library-cards ${small ? `library-cards--small` : ``}`}>
            {ids.map((id) => <Card key={id} id={id} cards={cards} small={small}/>)}
        </div>
    );
}

function Card({id, cards, small}: { id: string, cards: CardStore, small: boolean }) {
    const card = useSyncExternalStore(cards.subscribe, () => cards.peek(id), () => undefined);
    useEffect(() => cards.draw(id), [cards, id]);
    // Asked for: its room is taken at once, so a chat that follows new messages stays at the end
    if (card === undefined) return <div className="library-card library-card--loading" aria-busy="true"/>;
    if (!card || !card.shown) return <div className="library-card library-card--gone">No longer shown.</div>;
    return <ShownCard card={card} cards={cards} small={small}/>;
}

function ShownCard({card, cards, small}: { card: LibraryCard, cards: CardStore, small: boolean }) {
    const {showModal, setTitle, setModalChildren} = usePopupModal();
    const picture = useCardPicture(cards, card.imagePath);
    const src = card.imageUrl || picture.src;

    // Larger, in the app's popup. The popup is drawn outside this provider, so it gets the card as it is now.
    const open = () => {
        setTitle(card.name);
        setModalChildren(<LibraryCardView key={Date.now()} src={src} name={card.name} text={card.playerNotes}/>);
        showModal();
    };

    return (
        <button type="button" className="library-card" aria-haspopup="dialog" title="Open the card" onClick={open}>
            <span className="library-card__picture">
                <span className="library-card__initial" aria-hidden="true">{card.name.charAt(0)}</span>
                <LibraryPicture src={src} alt="" onFail={card.imageUrl ? undefined : picture.retry}/>
            </span>
            <span className="library-card__name">{card.name}</span>
            {!small && card.playerNotes && <span className="library-card__text">{card.playerNotes}</span>}
        </button>
    );
}

// An uploaded picture's address. The first one had for its path is kept, so a later new address for it doesn't make
// the picture download again; a load that fails asks for a new one once.
function useCardPicture(cards: CardStore, path: string) {
    const url = useSyncExternalStore(cards.subscribe, () => path ? cards.picture(path) : null, () => undefined);
    const unknown = url === undefined; // not asked yet, or a refused one cleared to be asked again
    useEffect(() => {
        if (path && unknown) cards.wantPicture(path);
    }, [cards, path, unknown]);
    const [shown, setShown] = useState<{ path: string, url: string } | null>(null);
    const [retried, setRetried] = useState<string | null>(null); // the path asked for again
    // Set while rendering, React's way to follow a value: the first address for this path
    if (path && url && shown?.path !== path) setShown({path, url});
    const retry = () => {
        if (!path || retried === path) return;
        setRetried(path);
        void cards.refreshPicture(path).then((fresh) => {
            if (fresh) setShown({path, url: fresh});
        });
    };
    return {src: shown?.path === path ? shown.url : undefined, retry};
}

// An entry's picture (the library's blocks and popup, task 68; the cards); nothing when it has none or it can't be
// loaded (a link that broke, an address that expired)
export function LibraryPicture({src, alt, className, onFail}: {
    src: string | undefined, alt: string, className?: string, onFail?: () => void
}) {
    const [failed, setFailed] = useState<string | null>(null); // the address that failed; a new one is tried
    if (!src || failed === src) return null;
    return (
        // A plain <img>: next/image would need every linked site's host in next.config (as messageEmbeds.tsx)
        // eslint-disable-next-line @next/next/no-img-element
        <img className={className} src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer"
             onError={() => {
                 setFailed(src);
                 onFail?.();
             }}/>
    );
}

// The card in the popup: its picture large and the description for players
function LibraryCardView({src, name, text}: { src: string | undefined, name: string, text: string }) {
    return (
        <div className="library-card-view">
            <LibraryPicture src={src} alt={name} className="library-card-view__picture"/>
            {text
                ? <p className="library-card-view__text">{text}</p>
                : !src && <p className="panel__hint">Nothing more to see.</p>}
        </div>
    );
}
