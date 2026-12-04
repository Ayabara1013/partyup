'use client';

import '@/styles/user.scss';
import {Fragment, useEffect, useId, useState} from "react";
import dynamic from "next/dynamic";
import toast from "react-hot-toast";
import ChatColourPicker from "@/components/ui/chatColourPicker";
import {useAuthManager} from "@/app/(context)/authContext";
import {UserTheme, useUserTheme} from "@/components/ui/userTheme";
import {SUBTLE_BUTTON} from "@/components/ui/buttonClasses";
import {THEME_MAX_LENGTH, themeProblems} from "@/lib/util/themeCss";
import {THEME_EXAMPLES, THEME_REFERENCE} from "@/lib/assets/themeReference";

// The page's tabs (fableUpdates2 task 64)
type SettingsTab = `lobby` | `theme`;
const SETTINGS_TABS: { id: SettingsTab, label: string }[] = [
    {id: `lobby`, label: `Lobby`},
    {id: `theme`, label: `Theme`},
];

// Settings: one panel with two tabs in its bar (fableUpdates2 task 64), as GM Tools' (task 45). Lobby: the lobby's chat
// colour (task 22): it tints the user's messages in every game, for everyone. A new character gives the class's colour
// only while the user has none, so a colour chosen here stays until it is changed. Several people may have the same
// colour. Theme: the user's own theme (task 27), on their own screen only.
// The tab not shown stays mounted, hidden, so a half-written theme, a running preview and an opened play page preview
// are kept. Lobby shows first, or Theme when the page was loaded with ?theme=off (the address for fixing a theme):
// `off` is false while the page hydrates and true right after (userTheme.tsx), so no effect is needed, and a click
// always wins.
export default function SettingsPage() {
    const {off} = useUserTheme();
    const [chosen, setChosen] = useState<SettingsTab | null>(null);
    const tab = chosen ?? (off ? `theme` : `lobby`);
    const tabsId = useId();

    return (
        <div className="account-page" data-page="settings">
            <section className="panel">
                <header className="panel__bar">
                    <div className="panel__title">
                        <span className="panel__name">Settings</span>
                    </div>
                    <div className="settings-tabs" role="tablist" aria-label="Settings">
                        {SETTINGS_TABS.map((t) =>
                            <button key={t.id} type="button" role="tab" id={`${tabsId}-${t.id}-tab`}
                                    aria-selected={tab === t.id} aria-controls={`${tabsId}-${t.id}`}
                                    className={`settings-tabs__tab ${tab === t.id ? `settings-tabs__tab--active` : ``}`}
                                    onClick={() => setChosen(t.id)}>
                                {t.label}
                            </button>)}
                    </div>
                </header>
                <div className="panel__body">
                    <div className="settings-tab" role="tabpanel" id={`${tabsId}-lobby`}
                         aria-labelledby={`${tabsId}-lobby-tab`} hidden={tab !== `lobby`}>
                        <div className="field">
                            <span className="field__label">Your colour</span>
                            <p className="panel__hint">
                                Tints your messages in every game, for everyone. A new character gives you its
                                class&apos;s colour while you have none.
                            </p>
                            <ChatColourPicker/>
                        </div>
                    </div>
                    <div className="settings-tab theme-panel" role="tabpanel" id={`${tabsId}-theme`}
                         aria-labelledby={`${tabsId}-theme-tab`} hidden={tab !== `theme`}>
                        <ThemeTab/>
                    </div>
                </div>
            </section>
        </div>
    );
}

// The Theme tab's content: the user's own CSS (fableUpdates2 task 27), written here, checked (themeCss.ts), previewed,
// saved with the account and applied on every page by UserThemeProvider. The reference lists what it can target
// (design/css-classes.md).
function ThemeTab() {
    const {user, userLoading} = useAuthManager();
    const theme = useUserTheme();

    return (
        <>
            <p className="panel__hint theme-panel__note">
                Only you see your theme, on every page. It can&apos;t load anything from another site. If it hides
                something you need, add <code>?theme=off</code> to any address (for
                example <code>/user/settings?theme=off</code>) to see that page without it.
            </p>
            {theme.off &&
              <p className="theme-panel__notice">
                  Your theme is off on this page (<code>?theme=off</code>). Preview still works; reload without
                  it to see the saved theme again.
              </p>}
            {!user
                ? userLoading
                    ? <div className="panel__loading"><span className="loading loading-spinner loading-sm"/></div>
                    : <p className="panel__hint">Sign in to set a theme.</p>
                : theme.saved === undefined
                    ? <div className="panel__loading"><span className="loading loading-spinner loading-sm"/></div>
                    : <>
                        <ThemeEditor key={user.id} saved={theme.saved} theme={theme}/>
                        <PlayPreviewSection/>
                    </>}
            <ThemeReference/>
        </>
    );
}

// The text, its count and problems, Preview / Save / Remove theme. Leaving the page ends a preview.
function ThemeEditor({saved, theme}: { saved: string, theme: UserTheme }) {
    const {preview, save} = theme;
    const [text, setText] = useState(saved);
    const [problems, setProblems] = useState<string[]>([]);
    const [saving, setSaving] = useState(false);

    useEffect(() => () => preview(null), [preview]);

    // Shows what is wrong; true when the text may be previewed or saved
    const check = () => {
        const found = themeProblems(text);
        setProblems(found);
        return found.length === 0;
    };

    const onPreview = () => {
        if (check()) preview(text);
    };

    const store = async (css: string) => {
        if (saving) return;
        setSaving(true);
        const ok = await save(css);
        setSaving(false);
        if (ok) toast.success(css ? `Theme saved.` : `Theme removed.`);
        return ok;
    };

    const onSave = async () => {
        if (check()) await store(text);
    };

    const onRemove = async () => {
        if (await store(``)) {
            setText(``);
            setProblems([]);
        }
    };

    return (
        <>
            <textarea className="textarea textarea-bordered theme-panel__editor" aria-label="Your theme's CSS"
                      value={text} rows={12} spellCheck={false} autoCapitalize="off" autoCorrect="off"
                      placeholder={`:root { --p: 70% 0.2 30; }`}
                      onChange={(e) => {
                          setText(e.target.value);
                          setProblems([]);
                      }}/>
            <span className={`theme-panel__count ${text.length > THEME_MAX_LENGTH ? `theme-panel__count--over` : ``}`}>
                {text.length.toLocaleString(`en-US`)} / {THEME_MAX_LENGTH.toLocaleString(`en-US`)}
            </span>
            {problems.length > 0 &&
              <ul className="theme-panel__problems">
                  {problems.map((problem) => <li key={problem} className="field__error">{problem}</li>)}
              </ul>}
            <div className="theme-panel__actions">
                <button type="button" className={SUBTLE_BUTTON} onClick={onPreview} disabled={saving}>Preview</button>
                <button type="button" className="btn btn-sm btn-primary" onClick={onSave} disabled={saving}>
                    {saving ? <span className="loading loading-spinner loading-xs"/> : `Save`}
                </button>
                <button type="button" className={SUBTLE_BUTTON} onClick={onRemove} disabled={saving || !saved}>
                    Remove theme
                </button>
            </div>
        </>
    );
}

// The play page sample (fableUpdates2 task 63) and the play page's stylesheets it brings: loaded the first time the
// section opens, never on the server. If its code can't be fetched (offline, or a new version deployed since the page
// opened), a line takes its place instead of the error screen.
const ThemePlayPreview = dynamic(() => import(`@/app/user/settings/_components/themePlayPreview`)
    .catch(() => PlayPreviewFailed), {
    ssr: false,
    loading: () => <div className="panel__loading"><span className="loading loading-spinner loading-sm"/></div>,
});

function PlayPreviewFailed() {
    return <p className="panel__hint">The preview couldn&apos;t load. Reload the page to try again.</p>;
}

// "Play page preview": folded until opened, then kept (closing it only hides it). A theme's play page rules show on it,
// the saved theme's and the editor's after Preview.
function PlayPreviewSection() {
    const [opened, setOpened] = useState(false);
    return (
        <details className="theme-panel__ref-group" onToggle={(e) => {
            if (e.currentTarget.open) setOpened(true);
        }}>
            <summary>Play page preview</summary>
            {opened && <ThemePlayPreview/>}
        </details>
    );
}

// What a theme can target, in folding sections (themeReference.ts)
function ThemeReference() {
    return (
        <div className="theme-panel__reference">
            <details className="theme-panel__ref-group" open>
                <summary>Examples</summary>
                <pre className="theme-panel__example">{THEME_EXAMPLES}</pre>
            </details>
            {THEME_REFERENCE.map((group) => (
                <details key={group.title} className="theme-panel__ref-group">
                    <summary>{group.title}</summary>
                    <p className="panel__hint">{group.intro}</p>
                    <dl className="theme-panel__ref-list">
                        {group.items.map((item) => (
                            <Fragment key={item.name}>
                                <dt className="theme-panel__ref-name">{item.name}</dt>
                                <dd>{item.note}</dd>
                            </Fragment>
                        ))}
                    </dl>
                </details>
            ))}
        </div>
    );
}
