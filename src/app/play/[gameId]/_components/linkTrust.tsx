'use client';

import {createContext, useContext, useEffect, useState} from "react";
import type {MouseEvent, ReactNode} from "react";
import {usePopupModal} from "@/app/(context)/popupModalContext";
import {supabaseAccount} from "@/lib/supabase/db/account";
import LinkWarning from "@/app/play/[gameId]/_components/chat/message/linkWarning";

// Whether the signed-in user trusts this game's links (fableUpdates2 task 67). Trusted, a link in a message opens at once
// in a new tab; otherwise a click shows a warning first (linkWarning.tsx), whose toggle can trust the game, and Chat
// Tools' "Trusted Links" toggle turns it on or off. The trusted games are kept with the account
// (user_settings.trusted_link_games), so the choice holds on every browser; read when the page opens and each time its
// tab is shown again. Until they are read, or if they can't be, every link warns.
export type LinkTrust = {
    trusted: boolean;
    setTrusted: (on: boolean) => Promise<boolean>; // true when saved
};

const LinkTrustContext = createContext<LinkTrust | null>(null);

export function LinkTrustProvider({gameId, userId, children}: {
    gameId: string,
    userId: string | undefined,
    children: ReactNode,
}) {
    // Whose list it is, so another account signing in on the page doesn't use the last one's
    const [trustedGames, setTrustedGames] = useState<{ userId: string, list: string[] } | null>(null);

    // Read on opening, and again each time the tab is shown, so a change made in another tab or browser counts here too
    useEffect(() => {
        if (!userId) return;
        let current = true;
        const read = () => void supabaseAccount.get.trustedLinkGames(userId).then((list) => {
            if (current && list) setTrustedGames({userId, list});
        });
        const onVisible = () => {
            if (document.visibilityState === `visible`) read();
        };
        read();
        document.addEventListener(`visibilitychange`, onVisible);
        return () => {
            current = false;
            document.removeEventListener(`visibilitychange`, onVisible);
        };
    }, [userId]);

    const trusted = !!userId && trustedGames?.userId === userId && trustedGames.list.includes(gameId);
    const setTrusted = async (on: boolean) => {
        if (!userId) return false;
        const list = await supabaseAccount.set.trustLinks(userId, gameId, on);
        if (!list) return false;
        setTrustedGames({userId, list});
        return true;
    };

    return <LinkTrustContext.Provider value={{trusted, setTrusted}}>{children}</LinkTrustContext.Provider>;
}

// This game's trust, for Chat Tools; null outside the play page
export const useLinkTrust = () => useContext(LinkTrustContext);

// The props of a link to another site in a message: it opens in a new tab, at once when the game is trusted, else after
// the warning; a middle click or a click with a modifier key warns too. The click still bubbles, so an open menu closes
// (contextMenuContext.tsx listens on window); the reply bar skips its jump for it. Outside the play page (the Settings
// preview) there is no trust to ask about: an ordinary link.
export function useOpenLink() {
    const trust = useContext(LinkTrustContext);
    const {showModal, hideModal, setTitle, setModalChildren} = usePopupModal();

    const open = (event: MouseEvent<HTMLAnchorElement>, url: string) => {
        if (!trust || trust.trusted) return; // the browser opens it (target="_blank")
        event.preventDefault();
        setTitle(`Leaving Tavern`);
        setModalChildren(<LinkWarning key={Date.now()} url={url} onClose={hideModal}
                                      onTrust={() => void trust.setTrusted(true)}/>);
        showModal();
    };

    return (url: string) => ({
        href: url,
        target: `_blank`,
        rel: `noopener noreferrer`,
        onClick: (event: MouseEvent<HTMLAnchorElement>) => open(event, url),
        onAuxClick: (event: MouseEvent<HTMLAnchorElement>) => {
            if (event.button === 1) open(event, url);
        },
    });
}
