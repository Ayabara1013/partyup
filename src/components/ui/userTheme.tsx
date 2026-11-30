'use client';

import {createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore} from "react";
import {useAuthManager} from "@/app/(context)/authContext";
import {supabaseAccount} from "@/lib/supabase/db/account";
import {themeProblems} from "@/lib/util/themeCss";

// A user's own CSS (fableUpdates2 task 27), on their own screen only. It goes last on the page, so it wins every tie
// with the app's stylesheets (all in the head): one <style> at the end of <body>, filled through textContent, never as
// HTML, and only with a text that passes themeProblems. Settings > Theme previews and saves it through useUserTheme().
// "?theme=off" on the address the page was loaded with keeps the saved theme off until the next full load, so a theme
// that hides the page can still be removed.

const STYLE_ID = `pu-user-theme`;
const copyKey = (userId: string) => `pu-theme:${userId}`;

// Read once, from the address the page was loaded with (this module loads with the first page)
const OFF_AT_LOAD = typeof window !== `undefined` && new URLSearchParams(window.location.search).get(`theme`) === `off`;
const noSubscribe = () => () => {};

export type UserTheme = {
    saved: string | undefined;             // the saved theme ('' for none); undefined while it loads or signed out
    off: boolean;                          // the page was loaded with ?theme=off
    preview: (css: string | null) => void; // applies a text without saving it; null ends the preview
    save: (css: string) => Promise<boolean>;
};

const UserThemeContext = createContext<UserTheme | null>(null);

// The browser's copy of the saved theme, so it is on screen as soon as the user is known
function readCopy(userId: string): string | null {
    try {
        return localStorage.getItem(copyKey(userId));
    } catch {
        return null;
    }
}

function writeCopy(userId: string, css: string) {
    try {
        if (css) localStorage.setItem(copyKey(userId), css);
        else localStorage.removeItem(copyKey(userId));
    } catch {
        // storage blocked or full: the theme still comes from the account, a moment later
    }
}

// Puts the text into the page's one theme element at the end of <body>, or removes the element when there is none
function applyCss(css: string) {
    let element = document.getElementById(STYLE_ID);
    if (!css) {
        element?.remove();
        return;
    }
    if (!element) {
        element = document.createElement(`style`);
        element.id = STYLE_ID;
    }
    element.textContent = css;
    if (element !== document.body.lastElementChild) document.body.appendChild(element);
}

export function UserThemeProvider({children}: { children: ReactNode }) {
    const {user} = useAuthManager();
    const userId = user?.id ?? null;
    const [loaded, setLoaded] = useState<{ userId: string, css: string } | null>(null);
    const [previewCss, setPreviewCss] = useState<string | null>(null);
    const off = useSyncExternalStore(noSubscribe, () => OFF_AT_LOAD, () => false);

    // The saved theme from the account; it replaces the browser's copy when they differ. On an error the copy stays.
    useEffect(() => {
        if (!userId) return;
        let live = true;
        supabaseAccount.get.settings(userId).then((row) => {
            if (!live) return;
            if (row === undefined) {
                setLoaded({userId, css: readCopy(userId) ?? ``});
                return;
            }
            const css = row?.customCss ?? ``;
            setLoaded({userId, css});
            writeCopy(userId, css);
        });
        return () => {
            live = false;
        };
    }, [userId]);

    const saved = userId && loaded?.userId === userId ? loaded.css : undefined;
    // What is on screen: a preview, else the saved theme (the browser's copy until it loads), none with ?theme=off or
    // signed out
    const inForce = !userId ? `` : previewCss ?? (off ? `` : saved ?? readCopy(userId) ?? ``);

    useEffect(() => {
        applyCss(themeProblems(inForce).length === 0 ? inForce : ``);
    }, [inForce]);

    useEffect(() => () => applyCss(``), []);

    const preview = useCallback((css: string | null) => setPreviewCss(css), []);
    const save = useCallback(async (css: string) => {
        if (!userId || themeProblems(css).length > 0) return false;
        if (!await supabaseAccount.set.customCss(userId, css)) return false;
        setLoaded({userId, css});
        writeCopy(userId, css);
        setPreviewCss(null);
        return true;
    }, [userId]);

    const value = useMemo(() => ({saved, off, preview, save}), [saved, off, preview, save]);
    return <UserThemeContext.Provider value={value}>{children}</UserThemeContext.Provider>;
}

export function useUserTheme(): UserTheme {
    const theme = useContext(UserThemeContext);
    if (!theme) throw new Error(`useUserTheme is used outside UserThemeProvider`);
    return theme;
}
