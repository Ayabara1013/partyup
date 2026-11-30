// What a user's theme can target (fableUpdates2 task 27), shown on Settings > Theme. Taken from
// fableUpdates2/design/css-classes.md: when that file adds names a theme would want, add them here too.

export type ThemeReferenceItem = { name: string, note: string };
export type ThemeReferenceGroup = { title: string, intro: string, items: ThemeReferenceItem[] };

// Ready-made rules; each passes themeProblems (themeCss.ts)
export const THEME_EXAMPLES = `/* DaisyUI's colours are three numbers: lightness, chroma (strength), hue (0 to 360) */
:root { --p: 70% 0.2 30; }

/* The page behind the panels: an ordinary colour */
:root { --pu-page-bg: #101820; }

/* Every panel, with the primary colour at 40% */
.panel { border: 1px solid oklch(var(--p) / 0.4); }

/* Only the Canon chat */
[data-channel="canon"] .msg__body { font-style: italic; }

/* Only your own messages */
.msg[data-own] { background-color: oklch(var(--p) / 0.08); }`;

export const THEME_REFERENCE: ThemeReferenceGroup[] = [
    {
        title: `DaisyUI colours`,
        intro: `Three numbers each: lightness, chroma, hue. Use them as oklch(var(--p)), or oklch(var(--p) / 0.5) to see through.`,
        items: [
            {name: `--p`, note: `primary: buttons, panel names, highlights`},
            {name: `--pc`, note: `text on the primary colour`},
            {name: `--s / --sc`, note: `secondary, and text on it`},
            {name: `--a / --ac`, note: `accent: dice badges, prompt cards, and text on it`},
            {name: `--n / --nc`, note: `neutral: panels, and their text`},
            {name: `--b1 / --b2 / --b3`, note: `base: inputs, menus, popups`},
            {name: `--bc`, note: `text on the base colours`},
            {name: `--in / --su / --wa / --er`, note: `info, success, warning (a message that mentions you), error`},
        ],
    },
    {
        title: `App colours`,
        intro: `Ordinary CSS colours (#rrggbb, a name, rgb(), oklch()), except the corner radius.`,
        items: [
            {name: `--pu-page-bg`, note: `the page background`},
            {name: `--pu-page-text`, note: `the page text`},
            {name: `--pu-mention`, note: `the @mention pill (30% behind its text, full on hover)`},
            {name: `--pu-mention-text / --pu-mention-text-hover`, note: `the pill's text, and on hover`},
            {name: `--pu-shadow`, note: `every shadow, mixed in at its own strength`},
            {name: `--pu-panel-radius`, note: `the corners of a panel (a length, e.g. 0.75rem)`},
            {name: `--pu-system-avatar-bg / --pu-system-avatar-text`, note: `the System picture on dice results`},
        ],
    },
    {
        title: `Blocks`,
        intro: `Class names are block__part--variant. The main ones:`,
        items: [
            {name: `.panel`, note: `every card: __bar, __name, __desc, __body, __hint, __footer`},
            {name: `.app-nav`, note: `the top bar: __brand, __link (--active), __avatar, __menu`},
            {name: `.chat-window`, note: `a chat: __messages, __composer, __notice, __latest, __story (the act or chapter divider)`},
            {name: `.msg`, note: `a message row: __avatar, __name, __time, __body, __dice, __prompt; --mention, --deleted, --prompt`},
            {name: `.chat-composer`, note: `the message box: __field, __editor`},
            {name: `.mention`, note: `an @mention pill`},
            {name: `.pinned`, note: `Pinned Messages: __button, __popover, __card, __group (a story tag's heading)`},
            {name: `.player-card`, note: `the card a name opens: __name, __character, __bar`},
            {name: `.game-card / .game-tile`, note: `the Your Games cards (.game-tile is shared with Discover)`},
            {name: `.discover-card`, note: `a Discover card`},
            {name: `.home`, note: `the home page: __hero, __actions, __active`},
            {name: `.context-menu`, note: `right-click menus`},
            {name: `.field`, note: `a form field: __label, __input, __error`},
            {name: `.popup-surface`, note: `menus and popups`},
        ],
    },
    {
        title: `Data attributes`,
        intro: `For telling apart things that share a class.`,
        items: [
            {name: `[data-page="…"]`, note: `each page's root: home, discover, your-games, game-form, invite, profile, settings, auth, play`},
            {name: `[data-role="gm"] / [data-role="player"]`, note: `the play page, by your role in that game`},
            {name: `[data-channel="canon"]`, note: `a chat window: canon, turn or open`},
            {name: `.msg[data-system]`, note: `dice results`},
            {name: `.msg[data-own]`, note: `your own messages`},
            {name: `.msg[data-pinned] / [data-locked]`, note: `pinned, locked messages`},
            {name: `.msg[data-deleted]`, note: `deleted messages (only the GM sees them)`},
            {name: `.msg[data-author="…"]`, note: `one player's messages (their user id)`},
        ],
    },
];
