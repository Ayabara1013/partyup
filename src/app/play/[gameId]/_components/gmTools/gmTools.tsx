import type {FormEvent} from "react";
import {MouseEvent, useEffect, useId, useState} from "react";
import toast from "react-hot-toast";
import {useContextMenuSetter} from "@/app/(context)/contextMenuContext";
import {usePopupModal} from "@/app/(context)/popupModalContext";
import {useAuthManager} from "@/app/(context)/authContext";
import {findAuthor} from "@/app/play/[gameId]/_components/chat/message/messageUtil";
import {supabaseInGame} from "@/lib/supabase/db/inGame";
import {GraveCharacter, RosterEntry, supabaseCharacter} from "@/lib/supabase/db/character";
import {menuPositionStyle} from "@/components/ui/menuPosition";
import {SUBTLE_BUTTON} from "@/components/ui/buttonClasses";
import type {TagNode, TagSet} from "@/lib/assets/rollPrompts";
import TagEditor from "@/app/play/[gameId]/_components/gmTools/tagEditor";
import EmoteEditor from "@/app/play/[gameId]/_components/gmTools/emoteEditor";
import GmOptionDialog from "@/app/play/[gameId]/_components/gmTools/gmOptionDialog";
import GmLibrary from "@/app/play/[gameId]/_components/gmTools/gmLibrary";
import GmItems from "@/app/play/[gameId]/_components/gmTools/gmItems";
import {AskKind, AskTarget, usePromptDialog} from "@/app/play/[gameId]/_components/gmTools/promptDialog";
import PermissionsMenu from "@/app/play/[gameId]/_components/gmTools/permissionsMenu";
import {
    effectText, MOD_RE, patternText, readPattern, supabaseModifiers, TagModifier
} from "@/lib/supabase/db/modifiers";

type GMToolsProps = {
    game: any;
    settings: any;
    roster: RosterEntry[];
    graveyard: GraveCharacter[];
    showDeleted: boolean;
    onShowDeletedChange: (on: boolean) => void;
    tags: TagSet;          // the game's tags: the tree once loaded (fableUpdates2 task 33)
    modifierUse: string | null; // the newest dice result that used a modifier: the Modifiers list reloads (task 35)
    tagNodes: TagNode[] | null; // the game's tag tree as read, for "Tags" (task 36); null until it has loaded
    onTagsChanged: () => void;  // the page reads the tree again after the GM changes a tag (task 36)
    onRosterChanged: () => void; // the page reads the roster again: a removed seat's Realtime event may not arrive (task 78)
    onViewSheet: (characterId: string, playerName: string) => void; // opens a character's sheet, with "Edit" (task 79)
};

// GM Tools' tabs (fableUpdates2 task 45; Library since task 68, Items since task 82): one shows at a time, General
// first whenever the page opens
type GmTab = `general` | `display` | `other` | `library` | `items`;
const GM_TABS: { id: GmTab, label: string }[] = [
    {id: `general`, label: `General`},
    {id: `display`, label: `Display`},
    {id: `other`, label: `Other`},
    {id: `library`, label: `Library`},
    {id: `items`, label: `Items`},
];

export default function GMTools({
    game, settings, roster, graveyard, showDeleted, onShowDeletedChange, tags, modifierUse, tagNodes, onTagsChanged,
    onRosterChanged, onViewSheet,
}: GMToolsProps) {
    // Players removed from this page (fableUpdates2 task 78): the page keeps the members it loaded, so GM Tools hides
    // them itself while they have no seat (one who joins again and is seated shows again)
    const [removedIds, setRemovedIds] = useState<string[]>([]);
    const players: any[] = (game.players ?? []).filter((p: { id: string }) =>
        !removedIds.includes(p.id) || roster.some((entry) => entry.userId === p.id));
    const setContextMenu = useContextMenuSetter();
    const {showModal, hideModal, setTitle, setModalChildren} = usePopupModal();
    const {updateGames} = useAuthManager();
    const openPrompt = usePromptDialog();
    const [tab, setTab] = useState<GmTab>(`general`);
    const tabsId = useId();

    // Where a menu opens: at the pointer, or under the button for keyboard clicks
    const menuPlace = (e: MouseEvent<HTMLButtonElement>) => {
        e.preventDefault();
        e.stopPropagation(); // the menu closes on window clicks; don't let this click reach the window
        const rect = e.currentTarget.getBoundingClientRect();
        const fromKeyboard = e.clientX === 0 && e.clientY === 0;
        return {x: fromKeyboard ? rect.left : e.clientX, y: fromKeyboard ? rect.bottom : e.clientY};
    };

    // Left or right click on a player opens the same menu
    const openPlayerMenu = (e: MouseEvent<HTMLButtonElement>, player: any) => {
        const {x, y} = menuPlace(e);

        const seat = roster.find((entry) => entry.userId === player.id);
        const character = seat?.character;
        const hasTalkingStick = settings.talkingStick === player.id;
        const close = () => setContextMenu({clicked: false});

        const item = (key: string, label: string, onClick?: () => void, tone = ``) =>
            <li key={key} className={`btn btn-ghost btn-sm ${tone} ${onClick ? `` : `btn-disabled`}`}
                onClick={onClick ? () => { close(); onClick(); } : undefined}>{label}</li>;

        const options = [
            item(`stick`, hasTalkingStick ? `Take back talking stick` : `Give talking stick`,
                () => supabaseInGame.set.talkingStick(game.id, hasTalkingStick ? `` : player.id)),
        ];
        // The player's living character's sheet, where the GM can edit it (fableUpdates2 task 79)
        if (character) options.push(item(`sheet`, `View sheet`, () => onViewSheet(character.id, player.name)));
        if (seat && !character) {
            options.push(seat.canCreateCharacter
                ? item(`revoke`, `Revoke new character`, () => supabaseCharacter.set.allowNewCharacter(game.id, player.id, false))
                : item(`allow`, `Allow new character`, () => supabaseCharacter.set.allowNewCharacter(game.id, player.id, true)));
        }
        // Only dead characters can go to the grave
        if (character?.dead) {
            options.push(item(`grave`, `Send ${character.name} to grave`, async () => {
                if (await supabaseCharacter.set.sendToGrave(character.id)) toast(`${character.name} was sent to the grave.`);
            }, `context-menu__danger`));
        }

        // "Ask for a roll / a reply / a choice" open the prompt dialog on that tab, with the player set (task 34)
        const target: AskTarget = {mention: `<@${player.id}>`, preview: `@${player.name}`, label: player.name, stickTo: player.id};
        const ask = (key: AskKind, label: string) => item(`ask-${key}`, label, () => openPrompt(game, tags, target, key));
        options.push(ask(`roll`, `Ask for a roll`), ask(`reply`, `Ask for a reply`), ask(`choice`, `Ask for a choice`));

        // A seated player's menu ends in "Permissions", a second step (task 55, permissionsMenu.tsx), then "Remove from
        // game" (task 78), which asks first. A new key per opening makes every opening start at the first level.
        setContextMenu({
            clicked: true, style: menuPositionStyle(x, y),
            options: seat
                ? <PermissionsMenu key={e.timeStamp} items={options} gameId={game.id} player={player}
                                   permissions={seat.permissions}
                                   last={item(`remove`, `Remove from game`, () => confirmRemove(player), `context-menu__danger`)}/>
                : options,
        });
    };

    // Removing a player (fableUpdates2 task 78): the database clears a stick they hold, archives their character into
    // the Graveyard, deletes their seat and tells them. Then the roster and the game lists are read again.
    const removePlayer = async (player: { id: string, name: string }) => {
        if (!await supabaseCharacter.set.removePlayer(game.id, player.id)) return false;
        toast(`${player.name} was removed.`);
        setRemovedIds((ids) => [...ids, player.id]);
        hideModal();
        onRosterChanged();
        void updateGames();
        return true;
    };
    const confirmRemove = (player: { id: string, name: string }) => {
        setTitle(`Remove player`);
        setModalChildren(<RemovePlayerConfirm key={`${player.id}-${Date.now()}`} gameName={game.name} player={player}
                                              onCancel={hideModal} onRemove={() => removePlayer(player)}/>);
        showModal();
    };

    // "Ask the party" (fableUpdates2 task 28): the prompt dialog for a roll or a choice, sent to @party (the seated
    // players whose character is alive, read when the card is drawn). No reply: it hands over the one talking stick.
    const openParty = (e: MouseEvent<HTMLButtonElement>) => {
        e.preventDefault();
        openPrompt(game, tags, {mention: `@party`, preview: `@party`, label: `the party`, stickTo: null});
    };

    return (
        <section className='panel tool-row__element'>
            <header className='panel__bar'>
                <div className='panel__title'>
                    <span className='panel__name'>GM Tools</span>
                </div>
                <div className="gm-tabs" role="tablist" aria-label="GM Tools">
                    {GM_TABS.map((t) =>
                        <button key={t.id} type="button" role="tab" id={`${tabsId}-${t.id}-tab`}
                                aria-selected={tab === t.id} aria-controls={`${tabsId}-${t.id}`}
                                className={`gm-tabs__tab ${tab === t.id ? `gm-tabs__tab--active` : ``}`}
                                onClick={() => setTab(t.id)}>
                            {t.label}
                        </button>)}
                </div>
            </header>
            {/* The tabs not shown stay mounted (hidden), so an open section or a half-filled form is kept */}
            <div className='panel__body'>
              <div className="gm-tab" role="tabpanel" id={`${tabsId}-general`} aria-labelledby={`${tabsId}-general-tab`}
                   hidden={tab !== `general`}>
                <p className='panel__hint'>{players.length === 0 ? `No players have joined yet.` : `Click a player for options`}</p>
                <div className="gm-players">
                    {players.map((player: any) => {
                        const character = roster.find((entry) => entry.userId === player.id)?.character;
                        const hasTalkingStick = settings.talkingStick === player.id;
                        return (
                            <button key={player.id} aria-haspopup="menu"
                                    className={`btn btn-sm ${hasTalkingStick ? `btn-primary` : `btn-ghost subtle-button`}`}
                                    title={hasTalkingStick ? `Has the talking stick` : undefined}
                                    onClick={(e) => openPlayerMenu(e, player)}
                                    onContextMenu={(e) => openPlayerMenu(e, player)}>
                                {player.name}
                                {character && <span className="gm-players__character">({character.name}{character.dead ? ` †` : ``})</span>}
                            </button>
                        );
                    })}
                    <button type="button" className={`${SUBTLE_BUTTON} gm-party`} aria-haspopup="dialog"
                            disabled={players.length === 0} onClick={openParty} onContextMenu={openParty}>
                        Ask the party
                    </button>
                </div>
              </div>

              <div className="gm-tab" role="tabpanel" id={`${tabsId}-display`} aria-labelledby={`${tabsId}-display-tab`}
                   hidden={tab !== `display`}>
                {/* Shows deleted messages in all three chats, on the GM's screen only */}
                <label className="gm-switch">
                    <span>Show deleted messages</span>
                    <input type="checkbox" className="toggle toggle-primary toggle-sm" checked={showDeleted}
                           onChange={(e) => onShowDeletedChange(e.target.checked)}/>
                </label>
              </div>

              <div className="gm-tab" role="tabpanel" id={`${tabsId}-other`} aria-labelledby={`${tabsId}-other-tab`}
                   hidden={tab !== `other`}>
                {/* One button per option, each opening it in a dialog (task 70, gmOptionDialog.tsx) */}
                <div className="gm-options">
                  <ModifierControls game={game} players={players} roster={roster} modifierUse={modifierUse}/>

                  <TagEditor gameId={game.id} nodes={tagNodes} onChanged={onTagsChanged}/>

                  {/* The game's custom emotes (task 69), read from the play page's list (emotesContext.tsx) */}
                  <EmoteEditor gameId={game.id}/>

                  {/* Who can upload files into messages (task 71) */}
                  <FileOptions gameId={game.id} playerUploads={!!settings.playerUploads}/>

                  {graveyard.length > 0 &&
                    <GmOptionDialog name="Graveyard" count={graveyard.length} className="gm-grave">
                        <ul>
                            {graveyard.map((c) =>
                                <li key={c.id}>
                                    <span className="gm-grave__name">{c.name}</span>
                                    <span className="panel__hint"> · {findAuthor(game, c.ownerUid)?.name ?? `former player`}</span>
                                    {/* A removed player's character can go to a seated player without one (task 78) */}
                                    {c.removed && <GiveCharacter character={c} roster={roster}
                                                                 nameOf={(id) => findAuthor(game, id)?.name ?? `New player`}/>}
                                </li>)}
                        </ul>
                    </GmOptionDialog>
                  }
                </div>
              </div>

              <div className="gm-tab" role="tabpanel" id={`${tabsId}-library`} aria-labelledby={`${tabsId}-library-tab`}
                   hidden={tab !== `library`}>
                {/* The game's people and creatures, seen only by the GM (task 68, gmLibrary.tsx) unless shown to
                    players as a card in the chat (task 73) */}
                <GmLibrary gameId={game.id} gmUid={game.gmUid} players={players} system={game.system}
                           active={tab === `library`}/>
              </div>

              <div className="gm-tab" role="tabpanel" id={`${tabsId}-items`} aria-labelledby={`${tabsId}-items-tab`}
                   hidden={tab !== `items`}>
                {/* The game's items, kept by the GM and given to characters (task 82, gmItems.tsx) */}
                <GmItems gameId={game.id} system={game.system} roster={roster} players={players}
                         active={tab === `items`}/>
              </div>
            </div>
        </section>
    )
}

// ---------- Files (fableUpdates2 task 71) ----------

// "Players can upload files": off by default, so only the GM's paperclip shows. Saved at once; the switch shows the
// value being saved, and then the saved one, until the game's settings come back on their channel with it (a failed
// save goes back to the settings' value). It waits while a change saves.
function FileOptions({gameId, playerUploads}: { gameId: string, playerUploads: boolean }) {
    const [saving, setSaving] = useState(false);
    const [pending, setPending] = useState<boolean | null>(null);
    if (pending !== null && !saving && pending === playerUploads) setPending(null); // the settings caught up
    const on = pending ?? playerUploads;
    const change = async (value: boolean) => {
        setSaving(true);
        setPending(value);
        if (!await supabaseInGame.set.playerUploads(gameId, value)) setPending(null);
        setSaving(false);
    };
    return (
        <GmOptionDialog name="Files" count={on ? `on` : `off`} className="gm-files">
            <label className="gm-switch">
                <span>Players can upload files</span>
                <input type="checkbox" className="toggle toggle-primary toggle-sm" checked={on}
                       disabled={saving} onChange={(e) => void change(e.target.checked)}/>
            </label>
            <p className="panel__hint">
                You can always upload. Pictures and sounds, up to 5 MB each and 4 in a message, kept with the game; no
                limit per game for now.
            </p>
        </GmOptionDialog>
    );
}

// ---------- Modifiers (fableUpdates2 task 35) ----------

type ModifierKind = `mod` | `adv` | `dis`;
type ModifierPreset = { source: string, kind: ModifierKind, amount: string, appliesTo: string, uses: string };

// D&D 5e's usual ones (the owner's spec, "Inheritance"); Exhaustion 1 covers every ability check, skills and Initiative
// included, as 5e's rule says (first approval, decision 7). Patterns are lquery: "|" joins alternatives inside one
// level, so the spec's "attack.*, save.*" is attack|save.* (the owner's choice, 2026-11-25)
const PRESETS_5E: ModifierPreset[] = [
    {source: `Bless`, kind: `mod`, amount: `+1d4`, appliesTo: `attack|save.*`, uses: ``},
    {source: `Bane`, kind: `mod`, amount: `-1d4`, appliesTo: `attack|save.*`, uses: ``},
    {source: `Guidance`, kind: `mod`, amount: `+1d4`, appliesTo: `check.*`, uses: `1`},
    {source: `Exhaustion 1`, kind: `dis`, amount: ``, appliesTo: `check.*`, uses: ``},
];

type ModifierTarget = { id: string, label: string }; // a character: "Anna (Grog)"

// The popup "Remove from game" opens (fableUpdates2 task 78): what removing does, then Cancel or Remove
function RemovePlayerConfirm({gameName, player, onCancel, onRemove}: {
    gameName: string, player: { id: string, name: string }, onCancel: () => void, onRemove: () => Promise<boolean>,
}) {
    const [busy, setBusy] = useState(false);
    const remove = async () => {
        setBusy(true);
        if (!await onRemove()) setBusy(false); // a refusal is toasted; the popup stays
    };
    return (
        <div className="gm-remove">
            <p>Remove <strong>{player.name}</strong> from {gameName}? Their character goes to the Graveyard and their
                messages stay. They can ask to join again.</p>
            <div className="gm-remove__actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel} disabled={busy}>Cancel</button>
                <button type="button" className="btn btn-error btn-sm" onClick={() => void remove()} disabled={busy}>
                    {busy ? <span className="loading loading-spinner loading-xs"/> : `Remove`}
                </button>
            </div>
        </div>
    );
}

// "Give to ..." on a removed player's character in the Graveyard (fableUpdates2 task 78): the seated players without
// a living character; choosing one gives it to them (they become its owner). Nothing shows while there is none.
function GiveCharacter({character, roster, nameOf}: {
    character: GraveCharacter, roster: RosterEntry[], nameOf: (userId: string) => string,
}) {
    const [busy, setBusy] = useState(false);
    const takers = roster.filter((entry) => !entry.character);
    if (takers.length === 0) return null;
    const give = async (userId: string) => {
        setBusy(true);
        if (await supabaseCharacter.set.giveCharacter(character.id, userId)) {
            toast(`${character.name} was given to ${nameOf(userId)}.`);
        }
        setBusy(false);
    };
    return (
        <select className="select select-bordered select-xs gm-grave__give" value="" disabled={busy}
                aria-label={`Give ${character.name} to a player`}
                onChange={(e) => e.target.value && void give(e.target.value)}>
            <option value="">Give to ...</option>
            {takers.map((entry) => <option key={entry.userId} value={entry.userId}>{nameOf(entry.userId)}</option>)}
        </select>
    );
}

type ModifierControlsProps = {
    game: { id: string, system?: string };
    players: { id: string, name: string }[];
    roster: RosterEntry[];
    modifierUse: string | null;
};

// "Modifiers": the party's and each character's modifiers, and a form to add one. The roll function spends uses and
// deletes a modifier on its last one, which Realtime can't report on a filtered channel (structure doc gotcha 9), so
// the list loads again when its dialog opens (task 70), after the GM's changes, and when a new result used a modifier
// (modifierUse).
function ModifierControls({game, players, roster, modifierUse}: ModifierControlsProps) {
    const [list, setList] = useState<TagModifier[] | null>(null);
    const [version, setVersion] = useState(0); // bumped to load again
    const reload = () => setVersion((v) => v + 1);

    useEffect(() => {
        let live = true;
        void supabaseModifiers.get.list(game.id).then((rows) => {
            if (live && rows) setList(rows);
        });
        return () => {
            live = false;
        };
    }, [game.id, modifierUse, version]);

    const targets: ModifierTarget[] = roster.flatMap((entry) => entry.character ? [{
        id: entry.character.id,
        label: `${players.find((p) => p.id === entry.userId)?.name ?? `Player`} (${entry.character.name})`,
    }] : []);
    const whoOf = (characterId: string | null) => characterId === null ? `Party`
        : targets.find((t) => t.id === characterId)?.label ?? `Former character`;

    // The party first, then the characters in seat order, then any whose character is gone
    const order = [null, ...targets.map((t) => t.id)];
    const groups = [...new Set((list ?? []).map((m) => m.characterId))]
        .sort((a, b) => (order.indexOf(a) + 1 || order.length + 1) - (order.indexOf(b) + 1 || order.length + 1))
        .map((characterId) => ({characterId, items: (list ?? []).filter((m) => m.characterId === characterId)}));

    const change = async (done: Promise<boolean>) => {
        if (await done) reload();
    };

    return (
        <GmOptionDialog name="Modifiers" count={list ? list.length : `…`} className="gm-modifiers" onOpen={reload}>
            {list && list.length === 0 && <p className="panel__hint">None. Bless, Guidance and the like go here.</p>}
            {groups.map((group) =>
                <div key={group.characterId ?? `party`} className="gm-modifiers__group">
                    <span className="gm-modifiers__who">{whoOf(group.characterId)}</span>
                    <ul>
                        {group.items.map((m) =>
                            <li key={m.id} className="gm-modifiers__item">
                                <span className="gm-modifiers__source">{m.source}</span>
                                <span>{effectText(m.effect)}</span>
                                <code className="gm-modifiers__pattern">{patternText(m)}</code>
                                <span className="gm-modifiers__uses">
                                    {m.uses === null ? `until removed` : `${m.uses} ${m.uses === 1 ? `use` : `uses`} left`}
                                </span>
                                {m.uses !== null && m.uses < 99 &&
                                  <button type="button" className="btn btn-ghost btn-xs"
                                          onClick={() => change(supabaseModifiers.set.uses(m.id, (m.uses ?? 0) + 1))}>
                                      +1 use
                                  </button>}
                                <button type="button" className="btn btn-ghost btn-xs"
                                        onClick={() => change(supabaseModifiers.set.remove(m.id))}>Remove</button>
                            </li>)}
                    </ul>
                </div>)}
            <ModifierForm gameId={game.id} presets={game.system === `dnd5e` ? PRESETS_5E : []} targets={targets}
                          onAdded={reload}/>
        </GmOptionDialog>
    );
}

type ModifierFormProps = {
    gameId: string;
    presets: ModifierPreset[]; // D&D 5e games only
    targets: ModifierTarget[];
    onAdded: () => void;
};

// Adding a modifier: who (the party or a character), a preset that fills the fields, the source, the effect (a bonus or
// penalty, advantage or disadvantage), what it applies to (a tag pattern, "5e:" for that pack's paths only) and uses
function ModifierForm({gameId, presets, targets, onAdded}: ModifierFormProps) {
    const id = useId();
    const [who, setWho] = useState(``); // "": the party; else a character's id
    const [preset, setPreset] = useState(``);
    const [source, setSource] = useState(``);
    const [kind, setKind] = useState<ModifierKind>(`mod`);
    const [amount, setAmount] = useState(``);
    const [pattern, setPattern] = useState(``);
    const [uses, setUses] = useState(``);
    const [saving, setSaving] = useState(false);
    // Editing a field a preset filled makes it a custom modifier
    const edit = (set: (value: string) => void) => (value: string) => {
        set(value);
        setPreset(``);
    };

    const pick = (name: string) => {
        setPreset(name);
        const p = presets.find((x) => x.source === name);
        if (!p) return;
        setSource(p.source);
        setKind(p.kind);
        setAmount(p.amount);
        setPattern(p.appliesTo);
        setUses(p.uses);
    };

    const add = async (e: FormEvent) => {
        e.preventDefault();
        if (saving) return;
        if (!source.trim()) return void toast.error(`Name the modifier, such as Bless.`);
        if (kind === `mod` && !MOD_RE.test(amount.trim())) return void toast.error(`Write the bonus or penalty as +1d4, -1d4 or +2.`);
        const read = readPattern(pattern);
        if (`error` in read) return void toast.error(read.error);
        const count = uses.trim() ? Number(uses) : null;
        if (count !== null && !(Number.isInteger(count) && count >= 1 && count <= 99)) {
            return void toast.error(`Uses: a whole number from 1 to 99, or empty for until removed.`);
        }
        setSaving(true);
        const ok = await supabaseModifiers.set.add(gameId, {
            characterId: who || null, systemId: read.systemId, appliesTo: read.appliesTo, uses: count, source,
            effect: kind === `mod` ? {mod: amount.trim().toLowerCase()} : {edge: kind === `adv` ? 1 : -1},
        });
        setSaving(false);
        if (!ok) return;
        toast.success(`${source.trim()} added.`);
        setPreset(``);
        setSource(``);
        setAmount(``);
        setPattern(``);
        setUses(``);
        onAdded();
    };

    return (
        <form className="gm-modifiers__form" onSubmit={add}>
            <label className="field">
                <span className="field__label">For</span>
                <select className="field__input" value={who} onChange={(e) => setWho(e.target.value)}>
                    <option value="">The party</option>
                    {targets.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
            </label>
            {presets.length > 0 &&
              <label className="field">
                  <span className="field__label">Preset <span className="field__optional">optional</span></span>
                  <select className="field__input" value={preset} onChange={(e) => pick(e.target.value)}>
                      <option value="">Custom</option>
                      {presets.map((p) => <option key={p.source} value={p.source}>{p.source}</option>)}
                  </select>
              </label>}
            <label className="field">
                <span className="field__label">Source</span>
                <input className="field__input" type="text" maxLength={40} placeholder="Bless" value={source}
                       onChange={(e) => edit(setSource)(e.target.value)}/>
            </label>
            <label className="field">
                <span className="field__label">Effect</span>
                <select className="field__input" value={kind} onChange={(e) => edit((v) => setKind(v as ModifierKind))(e.target.value)}>
                    <option value="mod">Bonus or penalty</option>
                    <option value="adv">Advantage</option>
                    <option value="dis">Disadvantage</option>
                </select>
            </label>
            {kind === `mod` &&
              <label className="field">
                  <span className="field__label">Amount</span>
                  <input className="field__input" type="text" maxLength={8} placeholder="+1d4" value={amount}
                         onChange={(e) => edit(setAmount)(e.target.value)}/>
              </label>}
            <label className="field">
                <span className="field__label">Applies to</span>
                <input className="field__input" type="text" maxLength={200} placeholder="save.*" list={`${id}-patterns`}
                       value={pattern} onChange={(e) => edit(setPattern)(e.target.value)}/>
            </label>
            <datalist id={`${id}-patterns`}>
                {[`check.*`, `save.*`, `attack.*`, `attack|save.*`, `5e:ability.*`, `5e:skill.*`].map((x) =>
                    <option key={x} value={x}/>)}
            </datalist>
            <label className="field">
                <span className="field__label">Uses <span className="field__optional">optional</span></span>
                <input className="field__input" type="number" min={1} max={99} placeholder="until removed" value={uses}
                       onChange={(e) => edit(setUses)(e.target.value)}/>
            </label>
            <button type="submit" className="btn btn-primary btn-sm gm-modifiers__add" disabled={saving}>
                {saving ? <span className="loading loading-spinner loading-xs"/> : `Add`}
            </button>
        </form>
    );
}
