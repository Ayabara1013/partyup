import type {ReactNode} from "react";
import {useState} from "react";
import {PLAYER_PERMISSIONS, PlayerPermission, supabaseCharacter} from "@/lib/supabase/db/character";

// Each permission as the menu names it (fableUpdates2 task 55, decision 3; "Send prompts", task 85)
const LABELS: Record<PlayerPermission, string> = {
    delete: `Delete messages`,
    pin: `Pin messages`,
    canon: `Canon messages`,
    talking_stick: `Move talking stick`,
    prompt: `Send prompts`,
};

type PermissionsMenuProps = {
    items: ReactNode;                // the player menu's usual items (gmTools.tsx); each closes the menu
    gameId: string;
    player: { id: string, name: string };
    permissions: PlayerPermission[]; // the player's permissions when the menu opened
    last?: ReactNode;                // drawn after "Permissions": "Remove from game" (fableUpdates2 task 78)
};

// GM Tools' player menu for a seated player (fableUpdates2 task 55): the usual items, then "Permissions", which turns
// the same menu into a second step, as Modify roll does (rollMenu.tsx): a switch for each permission, then "Make admin"
// (all five, task 85) or "Remove admin" (takes all five). Every entry of the step is marked data-menu-keep-open, so its clicks
// leave the menu open (contextMenuContext.tsx). A click saves at once; the switches change when the database has
// saved it, and a refusal (toasted) leaves them as they were. The roster reloads by itself, but the menu was drawn
// with the list it had when it opened, so it keeps its own copy.
export default function PermissionsMenu({items, gameId, player, permissions, last}: PermissionsMenuProps) {
    const [step, setStep] = useState<`first` | `permissions`>(`first`);
    const [current, setCurrent] = useState<PlayerPermission[]>(permissions);
    const [saving, setSaving] = useState(false);
    const isAdmin = PLAYER_PERMISSIONS.every((p) => current.includes(p));

    const save = async (next: PlayerPermission[]) => {
        if (saving) return;
        setSaving(true);
        const list = PLAYER_PERMISSIONS.filter((p) => next.includes(p)); // in the menu's order
        if (await supabaseCharacter.set.playerPermissions(gameId, player.id, list)) setCurrent(list);
        setSaving(false);
    };
    const toggle = (permission: PlayerPermission) =>
        save(current.includes(permission) ? current.filter((p) => p !== permission) : [...current, permission]);

    if (step === `first`) {
        return <>
            {items}
            <li className="btn btn-ghost btn-sm" data-menu-keep-open onClick={() => setStep(`permissions`)}>Permissions</li>
            {last}
        </>;
    }

    return <>
        <li className="btn btn-ghost btn-sm context-menu__back" data-menu-keep-open onClick={() => setStep(`first`)}>
            <ChevronLeftIcon/>
            Back
        </li>
        <li className="context-menu__heading" data-menu-keep-open>{player.name} may</li>
        {PLAYER_PERMISSIONS.map((permission) => {
            const on = current.includes(permission);
            return (
                <li key={permission} role="menuitemcheckbox" aria-checked={on} aria-disabled={saving || undefined}
                    className="btn btn-ghost btn-sm context-menu__switch" data-menu-keep-open
                    onClick={() => void toggle(permission)}>
                    {LABELS[permission]}
                    {/* Only shows the state: the whole entry is the click */}
                    <input type="checkbox" className="toggle toggle-primary toggle-xs" checked={on} readOnly
                           tabIndex={-1} aria-hidden="true"/>
                </li>
            );
        })}
        <li className="btn btn-ghost btn-sm" data-menu-keep-open
            onClick={() => void save(isAdmin ? [] : [...PLAYER_PERMISSIONS])}>
            {isAdmin ? `Remove admin` : `Make admin`}
        </li>
    </>;
}

// Lucide "chevron-left" icon (ISC license)
function ChevronLeftIcon() {
    return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
             strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6"/>
        </svg>
    );
}
