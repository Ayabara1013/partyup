'use client';

import '@/styles/user.scss';
import {Fragment, useEffect, useState} from "react";
import toast from "react-hot-toast";
import ChatColourPicker from "@/components/ui/chatColourPicker";
import {useAuthManager} from "@/app/(context)/authContext";
import {UserTheme, useUserTheme} from "@/components/ui/userTheme";
import {SUBTLE_BUTTON} from "@/components/ui/buttonClasses";
import {THEME_MAX_LENGTH, themeProblems} from "@/lib/util/themeCss";
import {THEME_EXAMPLES, THEME_REFERENCE} from "@/lib/assets/themeReference";

// Settings: the lobby's chat colour (fableUpdates2 task 22): it tints the user's messages in every game, for everyone. A
// new character gives the class's colour only while the user has none, so a colour chosen here stays until it is
// changed. Several people may have the same colour. Then the user's own theme (task 27), on their own screen only.
export default function SettingsPage() {
    return (
        <div className="account-page" data-page="settings">
            <section className="panel">
                <header className="panel__bar">
                    <div className="panel__title">
                        <span className="panel__name">Settings</span>
                        <span className="panel__desc">Lobby</span>
                    </div>
                </header>
                <div className="panel__body">
                    <div className="field">
                        <span className="field__label">Your colour</span>
                        <p className="panel__hint">
                            Tints your messages in every game, for everyone. A new character gives you its class&apos;s
                            colour while you have none.
                        </p>
                        <ChatColourPicker/>
                    </div>
                </div>
            </section>
            <ThemePanel/>
        </div>
    );
}

// The user's own CSS (fableUpdates2 task 27): written here, checked (themeCss.ts), previewed, saved with the account and
// applied on every page by UserThemeProvider. The reference lists what it can target (design/css-classes.md).
function ThemePanel() {
    const {user, userLoading} = useAuthManager();
    const theme = useUserTheme();

    return (
        <section className="panel theme-panel">
            <header className="panel__bar">
                <div className="panel__title">
                    <span className="panel__name">Theme</span>
                    <span className="panel__desc">Your own CSS</span>
                </div>
            </header>
            <div className="panel__body">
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
                        : <ThemeEditor key={user.id} saved={theme.saved} theme={theme}/>}
                <ThemeReference/>
            </div>
        </section>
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
