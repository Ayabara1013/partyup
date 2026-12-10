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
            {name: `.app-nav`, note: `the top bar: __brand, __link (--active), __avatar, __menu, __count (unread messages), __dot`},
            {name: `.chat-window`, note: `a chat: __messages, __composer, __notice, __latest, __date (the day divider), __story (the act or chapter divider)`},
            {name: `.msg`, note: `a message row: __avatar, __name, __time, __body, __dice, __prompt; --mention, --deleted, --prompt`},
            {name: `.chat-composer`, note: `the message box: __field, __editor, __emoji (the emoji button)`},
            {name: `.mention`, note: `an @mention pill`},
            {name: `.pinned`, note: `Pinned Messages: __button, __popover, __card, __group (a story tag's heading)`},
            {name: `.player-card`, note: `the card a name opens: __name, __character, __bar`},
            {name: `.game-card / .game-tile`, note: `the Your Games cards (.game-tile is shared with Discover)`},
            {name: `.discover-card`, note: `a Discover card`},
            {name: `.home`, note: `the home page: __hero, __actions, __active`},
            {name: `.messages-page`, note: `Messages: __list, __conversation`},
            {name: `.messages-list`, note: `your conversations: __item (--open), __avatar, __name, __time, __preview, __unread`},
            {name: `.messages-conversation`, note: `the open conversation: __bar, __who, __avatar, __name, __trust, __list, __earlier`},
            {name: `.dm-message`, note: `a direct message, with .msg: --deleted, __more, __deleted`},
            {name: `.messages-composer`, note: `the message box around .chat-composer: --closed, __input, __count (--over)`},
            {name: `.context-menu`, note: `right-click menus`},
            {name: `.field`, note: `a form field: __label, __input, __error`},
            {name: `.popup-surface`, note: `menus and popups`},
        ],
    },
    // Every block of the play page (fableUpdates2 task 63), from css-classes.md's "Play page", "Chat" and "Player card"
    {
        title: `Play page`,
        intro: `Every block of the play page, with its parts. Signed in, the Play page preview above draws most of them.`,
        items: [
            {name: `.play-page`, note: `the page's root (data-page="play", data-role): __loading`},
            {name: `.chat-row`, note: `the three chats side by side: __canon (the header over the Canon chat)`},
            {name: `.game-header`, note: `the header panel above Canon: __name (the game's name)`},
            {name: `.story-view`, note: `"View" in the header: __label, __select, __clear (--hidden)`},
            {name: `.chat-window`, note: `a chat: __body, __messages, __date (the day divider), __story (the act or chapter divider), __new-line, __latest (--new), __composer, __notice`},
            {name: `.msg`, note: `a message row: --header, --tinted, --mention, --deleted, --pending, --failed, --flash, --prompt; __gutter, __avatar (--fallback, --system), __avatar-trigger, __hover-time, __content, __header, __name, __tag (--deleted, --gm-only, --shown), __time, __body (--emoji), __link (an address in a message), __code (inline code), __code-block, __quote, __spoiler (--shown: opened), __edited, __locked, __send-status, __dice (--error), __dice-totals, __editor`},
            {name: `.msg__prompt`, note: `a GM prompt's card: __prompt-ask, -tag, -reason, -question, -options, -option (--picked), -args, -unused, -status, -time, -done, -over, -players, -player, -player-name, -outcome (--success, --failure, --critical-success, --critical-failure)`},
            {name: `.roll-result`, note: `a dice result inside its /roll message: __text, then the dice lines (.msg__dice), __apply (the GM's Apply)`},
            {name: `.apply-roll`, note: `the GM's Apply roll popup: __loading, __kinds, __kind, __totals, __actions`},
            {name: `.reactions`, note: `a message's reactions: __chip (--mine), __emoji, __emote (a custom emote's picture), __count`},
            {name: `.msg-embeds`, note: `a message's pictures and sounds from links, under its text, and its uploaded ones: __item (the link around a picture), __picture, __audio, __missing ("File unavailable"); --small (a pinned card, a reply's popup)`},
            {name: `.library-cards`, note: `a message's GM library cards, under its text: --small (a pinned card)`},
            {name: `.library-card`, note: `one library card (a button): __picture, __initial, __name, __text (the description for players); --loading, --gone ("No longer shown.")`},
            {name: `.library-card-view`, note: `a library card opened in the app's popup: __picture, __text`},
            {name: `.leave-site`, note: `the warning before a link opens (in the app's popup): __lead, __address, __site, __trust (the toggle), __note, __actions`},
            {name: `.reply`, note: `the message a reply answers, above it: --missing, __avatar, __name, __thumb (its first picture), __text, __popup (in the .hover-layer)`},
            {name: `.chat-composer`, note: `the message box: __field, __editor, __popups, --hidden, __emoji (the emoji button, --open), __emoji-popup, __attach (the paperclip), __uploading ("Uploading a file…")`},
            {name: `.emoji-picker`, note: `the emoji picker (the chat box's and React's): __search, __tabs, __grid, __empty, __name; its parts as [data-epr-part="search-input"], "category-tab" ([aria-selected]), "category-label", "emoji" ([data-epr-active]), "variation-picker", "skin-tone-button"`},
            {name: `.chat-options`, note: `the suggestions above the box: __title, __item (--active; --unavailable: a /roll stat without a character, greyed), __note, __image (a custom emote's picture)`},
            {name: `.chat-reply-bar`, note: `"Replying to" above the box: __label, __name, __text`},
            {name: `.mention`, note: `an @mention pill`},
            {name: `.emote / .emote-badge`, note: `a custom emote's picture (in a message); in the chat box, its badge: --selected, __text (its :name:, hidden)`},
            {name: `.file-badge`, note: `an uploaded picture or sound in the chat box, before sending: --selected, __icon, __name`},
            {name: `.pinned`, note: `Pinned Messages: __button (--open), __count, __popover, __title, __list, __empty, __group, __card, __content, __avatar, __actions`},
            {name: `.player-card-trigger`, note: `a name, picture or @mention that opens a player card`},
            {name: `.player-card`, note: `the card: __player, __avatar, __who, __name, __you, __character, __character-name, __line, __facts, __hp, __temp, __bar (--ok, --low, --critical), __sheet, __friend (Add friend, or where you stand with them)`},
            {name: `.tool-row`, note: `the panels under the chats: __element`},
            {name: `.talking-stick`, note: `a player's Turn panel: __name (the holder), __players`},
            {name: `.panel-action`, note: `Chat Tools' buttons: __title, __dot (your colour)`},
            {name: `.gm-tabs / .gm-tab`, note: `GM Tools' tabs (__tab, --active) and each tab's content`},
            {name: `.gm-players`, note: `GM Tools' players row: __character`},
            {name: `.gm-party / .gm-switch`, note: `"Ask the party", "Show deleted messages"`},
            {name: `.gm-story`, note: `the GM's story tags in the header: __button, __current, __panel, __form, __save`},
            {name: `.gm-options`, note: `GM Tools' Other tab, a button per option: __button, __count`},
            {name: `.gm-dialog`, note: `an option's dialog, on .modal: __box (on .modal-box.popup-modal)`},
            {name: `.gm-modifiers`, note: `GM Tools' Modifiers, in its dialog: __group, __who, __item, __source, __pattern, __uses, __form, __add`},
            {name: `.gm-tags`, note: `GM Tools' Tags, in its dialog: __list, __item (--retired), __label, __path, __detail, __rename, __form, __preview, __add`},
            {name: `.gm-emotes`, note: `GM Tools' Emotes, in its dialog: __list, __item, __image, __name, __rename, __confirm, __form, __file, __add; your emote set's switch: __sets, __heading, __set`},
            {name: `.hover-layer`, note: `popups shown on hover, over the page: __popup (a reply's .reply__popup)`},
            {name: `.gm-files`, note: `GM Tools' Files, in its dialog: "Players can upload files" (a .gm-switch)`},
            {name: `.gm-library`, note: `GM Tools' Library tab: __bar, __search, __grid, __block, __picture, __initial, __name, __stats, __shown ("Shown")`},
            {name: `.library-entry`, note: `the library's popup, in a .gm-dialog: __title, __picture, __stats, __stat, __label, __text, __actions, __confirm, __form, __picture-field, __shown (who sees it, Show, Take back), __show (the Show step), __choice`},
            {name: `.gm-items`, note: `GM Tools' Items tab: __bar, __search, __list, __row, __name, __line`},
            {name: `.item-entry`, note: `an item's popup, in a .gm-dialog: __title, __line, __text, __section (Held by), __holder, __who, __count, __choice, __give, __give-to, __quantity, __actions, __confirm, __form, __fields`},
            {name: `.gm-grave`, note: `the graveyard, in its dialog: __name, __give ("Give to ..." on a removed player's character)`},
            {name: `.gm-remove`, note: `the "Remove from game" popup: __actions`},
            {name: `.prompt-dialog`, note: `the GM's prompt dialog: __kinds, __tags, __group, __tag (--nested, --picked), __path, __fields, __switch, __preview, __actions`},
        ],
    },
    // The character creator and sheet (task 63 decision 6), from css-classes.md's "Character creator"
    {
        title: `Character creator and sheet`,
        intro: `They open in the app's popup on the play page (not in the preview).`,
        items: [
            {name: `.character-form`, note: `the creator and the sheet: __body, __desc, __section, __heading-row, __heading, __heading-actions, __grid (--two), __span-2, __span-3, __footer, __error, __status`},
            {name: `.character-summary`, note: `the summary at the top: __who, __name, __stats, __stat, __saves, __saves-label`},
            {name: `.ability-grid / .ability-box`, note: `the ability scores: --key, __label, __input, __mod, __value, __stepper (− and + either side of the field), __step (those buttons)`},
            {name: `.skill-list / .skill-row`, note: `the skills: --trained, __name, __ability, __total, __select, __training`},
            {name: `.sheet-value`, note: `a saved value on the sheet: __text (--long)`},
            {name: `.sheet-attack`, note: `an attack or strike on the sheet: __name, __bonus, __damage, __notes`},
            {name: `.sheet-item`, note: `an item the character holds, on the sheet: __name, __quantity (×2), __equipped, __line, __text`},
        ],
    },
    {
        title: `Data attributes`,
        intro: `For telling apart things that share a class.`,
        items: [
            {name: `[data-page="…"]`, note: `each page's root: home, discover, your-games, game-form, invite, profile, settings, emotes, friends, messages, auth, play`},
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
