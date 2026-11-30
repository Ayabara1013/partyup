'use client'

import Link from 'next/link';
import {usePathname} from "next/navigation";
import {ReactNode, useEffect} from "react";
import {dirHref} from "@/lib/routing/directoy";
import {useAuthManager} from "@/app/(context)/authContext";
import Avatar from "@/components/ui/avatar";

const NAV_LINKS = [
    {href: dirHref.discover, label: `Discover`},
    {href: dirHref.games.root, label: `Your Games`},
];

const BRAND = `PartyUp`;
// A game's own pages show its name in the tab (the bar always reads "PartyUp", fableUpdates2 task 42)
const GAME_PAGE_RE = /^\/games\/(?:play|edit)\/([^/]+)/;

type NamedGame = { id: string, name?: string };

export default function NavBar() {
    const {user, signOut, gmGames, playerGames} = useAuthManager()
    const pathname = usePathname();
    const gameName = gamePageName(pathname, gmGames, playerGames);

    // The tab shows the game; the layout's "PartyUp" comes back when leaving
    useEffect(() => {
        if (!gameName) return;
        const previous = document.title;
        document.title = `${gameName} | ${BRAND}`;
        return () => {
            document.title = previous;
        };
    }, [gameName]);

    // Daisy dropdowns stay open while focused; blurring closes them after a choice
    function closeMenu() {
        (document.activeElement as HTMLElement | null)?.blur();
    }

    return (
        <nav className="app-nav navbar">
            <div className="navbar-start">
                <Link href={dirHref.home} className="app-nav__brand">{BRAND}</Link>
            </div>

            <div className="navbar-center app-nav__links">
                <ul className="app-nav__link-list">
                    {NAV_LINKS.map((link) =>
                        <NavLink key={link.label} href={link.href} active={!!link.href && pathname.startsWith(link.href)}>
                            {link.label}
                        </NavLink>
                    )}
                </ul>
            </div>

            <div className="navbar-end">
                <div className="dropdown dropdown-end">
                    <NavBarAvatar name={user?.userMetadata?.name}
                                  src={user?.userMetadata?.avatarUrl ?? user?.userMetadata?.picture}/>
                    <ul tabIndex={-1} className="app-nav__menu menu dropdown-content popup-surface">
                        {user
                            ? <>
                                <li className="menu-title">{user.userMetadata.name}</li>
                                {/* The page links live here on small screens */}
                                {NAV_LINKS.map((link) =>
                                    <li key={link.label} className="app-nav__menu-link">
                                        <Link href={link.href} onClick={closeMenu}>{link.label}</Link>
                                    </li>
                                )}
                                <li><Link href={dirHref.user.profile} onClick={closeMenu}>Your Profile</Link></li>
                                <li><Link href={dirHref.user.settings} onClick={closeMenu}>Settings</Link></li>
                                <li><Link href={dirHref.home} onClick={() => { closeMenu(); signOut(); }}>Log Out</Link></li>
                            </>
                            : <li><Link href={dirHref.user.signin} onClick={closeMenu}>Log In</Link></li>
                        }
                    </ul>
                </div>
            </div>
        </nav>
    )
}

// The game's name on its play and edit pages, for the tab, from the lists the auth context already holds; null
// elsewhere, while the lists load, or for a game the visitor is not in
function gamePageName(pathname: string, gmGames: NamedGame[], playerGames: NamedGame[]) {
    const gameId = GAME_PAGE_RE.exec(pathname)?.[1];
    if (!gameId) return null;
    const game = gmGames.find((g) => g.id === gameId) ?? playerGames.find((g) => g.id === gameId);
    return game?.name || null;
}

function NavLink({href, active, children}: { href: string, active: boolean, children: ReactNode }) {
    return (
        <li>
            <Link className={`app-nav__link ${active ? `app-nav__link--active` : ``}`} href={href}
                  aria-current={active ? `page` : undefined}>
                {children}
            </Link>
        </li>
    )
}

// Same look as the chat avatars: the profile picture, or the name's initial on primary
function NavBarAvatar({name, src}: { name?: string, src?: string }) {
    return (
        <div tabIndex={0} role="button" className="btn btn-ghost btn-circle" aria-label="Account menu">
            <Avatar src={src} name={name} imageClassName="app-nav__avatar" fallbackClassName="app-nav__avatar app-nav__avatar--fallback"/>
        </div>
    )
}
