import type {FormEvent} from "react";
import {useCallback, useEffect, useMemo, useState} from "react";
import toast from "react-hot-toast";
import {usePopupModal} from "@/app/(context)/popupModalContext";
import {supabaseInGame} from "@/lib/supabase/db/inGame";
import {supabaseCharacter} from "@/lib/supabase/db/character";
import {
    dcToken, lengthLimit, localLimit, modToken, promptableWeapon, promptCommand, promptDateToUtc, promptQuote,
    promptSendPlan, promptTagIdOf, RollGroup, RollTag, searchTags, startsLikeDice, TagSet
} from "@/lib/assets/rollPrompts";

// The prompt dialog (fableUpdates2 task 34, the owner's spec "Right-click prompt dialog"): asks a player, or the party,
// for a roll, a reply or a choice. A roll's tag is picked from the game's tags (the tree once loaded, task 33) or found
// by searching, or dice are typed; in D&D 5e and Pathfinder an attack comes first (task 37). The preview shows the command as the GM would type it; Send posts exactly that to
// Turn as the GM, through the same "by" rewrite and send plan (task 32: GM-only rows, a hidden DC's note) as typed text
// (rollPrompts.ts), so the dialog only builds the command.
// Opened from GM Tools' player menu and "Ask the party", and from the GM's menu on a player's message (chatMessage.tsx),
// in the app's popup (popupModalContext.tsx: Escape, the corner close and a click outside close it).

export type AskKind = `roll` | `reply` | `choice`;

export type AskTarget = {
    mention: string;        // what the command carries: "<@id>", or "@party"
    preview: string;        // the same as the GM would type it: "@Name", "@party"
    label: string;          // in the title and the send button: "Ask Anna", "Ask the party"
    stickTo: string | null; // the one player a reply asks (and hands the talking stick), and whose weapons an attack
                            // lists (task 37); null: no Reply, and an attack only as "they pick"
};

// The systems whose sheets have weapons, for the Attack group (fableUpdates2 task 37)
const ATTACK_SYSTEMS = new Set([`dnd5e`, `pf2e`]);

type AskGame = { id: string, gmUid: string, system?: string };

// The time limits: the spec's durations added to the prompt ("length" becomes the typed duration, "by" the picked date
// and time)
const TIME_LIMITS = [
    {value: ``, label: `None`},
    {value: `10m`, label: `10 minutes`},
    {value: `1h`, label: `1 hour`},
    {value: `1d`, label: `1 day`},
    {value: `length`, label: `Custom length`},
    {value: `by`, label: `Date and time`},
];

// "Roll with": the spec's adv / dis added to the roll's command (fableUpdates2 task 30)
const EDGES = [
    {value: ``, label: `Normal`},
    {value: `adv`, label: `Advantage`},
    {value: `dis`, label: `Disadvantage`},
];

// "Visibility": the spec's blind / secret added to a roll's command (fableUpdates2 task 32)
const VISIBILITIES = [
    {value: ``, label: `Everyone`},
    {value: `blind`, label: `Blind (only you see the result)`},
    {value: `secret`, label: `Secret (only you see it all)`},
];

// A choice offers this many option fields at most (a typed choice may have up to 10)
const MENU_OPTIONS = 6;

const KINDS: { value: AskKind, label: string }[] = [
    {value: `roll`, label: `Roll`},
    {value: `reply`, label: `Reply`},
    {value: `choice`, label: `Choice`},
];

// What the command carries: a tag path, "roll" and dice, or the GM's own tokens (head "")
type Choice = { head: string, rest: string };

// Typed text that is no listed tag: dice go after "roll"; anything else is sent as the GM's own tokens (a tag, args)
const typedChoice = (text: string): Choice =>
    startsLikeDice(text) ? {head: `roll`, rest: text.trim()} : {head: ``, rest: text.trim()};
const tagChoice = (tag: RollTag): Choice => ({head: tag.path, rest: ``});
const sameChoice = (a: Choice | null, b: Choice | null) => !!a && !!b && a.head === b.head && a.rest === b.rest;

// Every opening, from GM Tools or a message, gets a new key, so the dialog starts empty and focuses its first field
let openings = 0;

// Opens the dialog for a target, on a tab
export function usePromptDialog() {
    const {showModal, hideModal, setTitle, setModalChildren} = usePopupModal();
    return useCallback((game: AskGame, tags: TagSet, target: AskTarget, kind: AskKind = `roll`) => {
        openings += 1;
        setTitle(`Ask ${target.label}`);
        setModalChildren(<PromptDialog key={openings} game={game} tags={tags} target={target} start={kind}
                                       onClose={hideModal}/>);
        showModal();
    }, [showModal, hideModal, setTitle, setModalChildren]);
}

type PromptDialogProps = {
    game: AskGame;
    tags: TagSet;      // the game's tags: what a roll can ask for, and the id the prompt is sent with (task 33)
    target: AskTarget;
    start: AskKind;    // the tab it opens on
    onClose: () => void;
};

function PromptDialog({game, tags, target, start, onClose}: PromptDialogProps) {
    const kinds = KINDS.filter((k) => k.value !== `reply` || target.stickTo);
    const [kind, setKind] = useState<AskKind>(kinds.some((k) => k.value === start) ? start : `roll`);
    const [search, setSearch] = useState(``);
    const [picked, setPicked] = useState<Choice | null>(null); // the entry clicked; typing again clears it
    const [limit, setLimit] = useState(``);  // a TIME_LIMITS value
    const [length, setLength] = useState(``); // the "Custom length" field ("5m", "2h", "3d")
    const [at, setAt] = useState(``);        // the "Date and time" field (datetime-local, the GM's clock)
    const [edge, setEdge] = useState(``);    // an EDGES value ("Roll with")
    const [forced, setForced] = useState(false); // "Roll now for them" (fableUpdates2 task 31)
    const [dc, setDc] = useState(``);   // "DC" (fableUpdates2 task 29): 1-99
    const [mod, setMod] = useState(``); // "Modifier" (task 29): "+2", "-1", "+1d4"
    const [visibility, setVisibility] = useState(``); // a VISIBILITIES value (task 32)
    const [hideDc, setHideDc] = useState(false);      // "Hide DC" (task 32): hidden_dc
    const [question, setQuestion] = useState(``);      // a reply's or a choice's question
    const [options, setOptions] = useState([``, ``]); // a choice's options (empty ones are left out)
    const [sending, setSending] = useState(false);

    // An attack (task 37): one player's weapons, read when the dialog opens (undefined while reading; null: no
    // character). Several players or the party get "they pick" only.
    const attacks = ATTACK_SYSTEMS.has(tags.system ?? ``);
    const weaponsOf = attacks ? target.stickTo : null;
    const [weapons, setWeapons] = useState<string[] | null | undefined>(undefined);
    useEffect(() => {
        if (!weaponsOf) return;
        let live = true;
        void supabaseCharacter.get.weapons(game.id, weaponsOf).then((list) => {
            if (live) setWeapons(list);
        });
        return () => {
            live = false;
        };
    }, [game.id, weaponsOf]);

    const matches = useMemo(() => searchTags(tags, search), [tags, search]);
    const typed = search.trim() ? typedChoice(search) : null;

    // What Send posts: for a roll the clicked entry, else the top match, else the text as typed
    const filled = options.map((o) => o.trim()).filter(Boolean);
    const choice: Choice | null = kind === `reply`
        ? {head: `reply`, rest: question.trim() ? promptQuote(question) : ``}
        : kind === `choice`
            ? {head: `choice`, rest: [question.trim(), ...filled].filter(Boolean).map(promptQuote).join(` `)}
            : picked ?? (matches[0] ? tagChoice(matches[0]) : typed);

    // A roll also carries "Roll with"'s adv / dis, the DC and Modifier as dc= / mod= (task 29; not for an attack, whose
    // fields are hidden), "Visibility" and "Hide DC" as blind / secret and hidden_dc (task 32; not for an attack either),
    // and "forced" for "Roll now for them" (task 31: the GM's browser then rolls for each asked player at once)
    const isAttack = choice?.head === `attack`;
    const dcText = dc.trim(), modText = mod.replace(/\s+/g, ``);
    const withEdge = (c: Choice): Choice => kind === `roll`
        ? {
            ...c, rest: [
                c.rest, edge, !isAttack && dcText ? `dc=${dcText}` : ``, !isAttack && modText ? `mod=${modText}` : ``,
                !isAttack ? visibility : ``, !isAttack && hideDc ? `hidden_dc` : ``, forced ? `forced` : ``,
            ].filter(Boolean).join(` `),
        } : c;

    // The command as the GM would type it: @Name (or @party), and a picked date on their own clock
    const previewLimit = limit === `by` ? `by ${at ? at.replace(`T`, ` `) : `…`}`
        : limit === `length` ? length.replace(/\s+/g, ``) || `…` : limit;
    const shown = withEdge(choice ?? {head: `…`, rest: ``});
    const preview = promptCommand(shown.head, target.preview, shown.rest, previewLimit);

    const send = async (e: FormEvent) => {
        e.preventDefault();
        if (sending) return;
        if (!choice) return void toast.error(`Pick a tag or type dice.`);
        // Nothing to roll for them until they pick (task 37)
        if (kind === `roll` && forced && choice.head === `attack` && !choice.rest) {
            return void toast.error(`Pick a weapon to roll now for them.`);
        }
        if (kind === `roll` && !isAttack && dcText && !dcToken(dcText)) {
            return void toast.error(`The DC is a whole number from 1 to 99.`);
        }
        if (kind === `roll` && !isAttack && modText && !modToken(modText)) {
            return void toast.error(`The modifier is a number or dice, like +2, -1 or +1d4.`);
        }
        if (kind === `choice` && !question.trim()) return void toast.error(`Write the question.`);
        if (kind === `choice` && filled.length < 2) return void toast.error(`Give at least two options.`);
        const by = limit === `by` ? localLimit(at) : limit === `length` ? lengthLimit(length) : {text: limit};
        if (`error` in by) return void toast.error(by.error);
        const full = withEdge(choice);
        const dated = promptDateToUtc(promptCommand(full.head, target.mention, full.rest, by.text));
        if (`error` in dated) return void toast.error(dated.error);
        // As the chat box sends it (task 32): GM-only for a secret roll, a hidden DC taken out into a GM-only note
        const out = promptSendPlan(dated.text, tags);
        if (`error` in out) return void toast.error(out.error);
        setSending(true);
        const sent = await supabaseInGame.set.addMessage(game.id, out.text, game.gmUid, `turn`, null, null, undefined,
            promptTagIdOf(out.text, tags), out.visibleTo);
        // The hidden DC, in reply to the prompt
        if (sent && out.note) {
            await supabaseInGame.set.addMessage(game.id, out.note, game.gmUid, `turn`, null, sent.id, undefined, null, []);
        }
        // A reply hands the asked player the talking stick
        if (sent && kind === `reply` && target.stickTo) await supabaseInGame.set.talkingStick(game.id, target.stickTo);
        setSending(false);
        if (sent) onClose();
    };

    const setOption = (index: number, value: string) => setOptions(options.map((o, i) => i === index ? value : o));

    // An entry of the tree or of the search results: a click picks it; the one Send would post is marked
    const entry = (key: string, label: string, c: Choice, extra?: { path?: string, nested?: boolean }) =>
        <button key={key} type="button" aria-pressed={sameChoice(c, choice)}
                className={`prompt-dialog__tag ${extra?.nested ? `prompt-dialog__tag--nested` : ``} ${sameChoice(c, choice) ? `prompt-dialog__tag--picked` : ``}`}
                onClick={() => setPicked(c)}>
            <span>{label}</span>
            {extra?.path && <span className="prompt-dialog__path">{extra.path}</span>}
        </button>;

    // A group with several tags folds (closed at first); a tag deeper than the group's first level is indented under
    // its parent (Concentration under Constitution save); a group with one tag is that tag (Initiative, Perception)
    const group = (g: RollGroup) => {
        if (g.tags.length === 1) return entry(g.label, g.label, tagChoice(g.tags[0]));
        const top = Math.min(...g.tags.map((t) => t.path.split(`.`).length));
        return (
            <details key={g.label} className="prompt-dialog__group">
                <summary>{g.label}</summary>
                {g.tags.map((t) => entry(t.path, t.label, tagChoice(t), {nested: t.path.split(`.`).length > top}))}
            </details>
        );
    };

    // The Attack group, first in the tree (task 37): one player's weapons (those a prompt line can carry) and "Their
    // pick"; several players or the party: "Attack (they pick)" only
    const theirPick: Choice = {head: `attack`, rest: ``};
    const listed = weapons?.filter(promptableWeapon) ?? [];
    const attackGroup = !attacks ? null : weaponsOf
        ? <details key="attack" className="prompt-dialog__group">
            <summary>Attack</summary>
            {weapons === undefined ? <p className="panel__hint">Reading weapons…</p>
                : weapons === null ? <p className="panel__hint">No character</p>
                    : listed.length === 0 ? <p className="panel__hint">No weapons on their character</p>
                        : listed.map((weapon) => entry(`attack:${weapon}`, weapon, {head: `attack`, rest: weapon}))}
            {entry(`attack`, `Their pick`, theirPick)}
        </details>
        : entry(`attack`, `Attack (they pick)`, theirPick);

    const timeLimitFields = <>
        <label className="field">
            <span className="field__label">Time limit <span className="field__optional">optional</span></span>
            <select className="field__input" value={limit} onChange={(e) => setLimit(e.target.value)}>
                {TIME_LIMITS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
        </label>
        {limit === `length` &&
          <input className="field__input" type="text" maxLength={6} placeholder="5m, 2h or 3d"
                 aria-label="Time limit length" value={length} onChange={(e) => setLength(e.target.value)} autoFocus/>}
        {limit === `by` &&
          <input className="field__input" type="datetime-local" aria-label="Reply by"
                 value={at} onChange={(e) => setAt(e.target.value)}/>}
    </>;

    return (
        <form className="prompt-dialog" onSubmit={send}>
            {kinds.length > 1 &&
              <div className="prompt-dialog__kinds join">
                  {kinds.map((k) =>
                      <button key={k.value} type="button" aria-pressed={kind === k.value}
                              className={`btn btn-sm join-item ${kind === k.value ? `btn-primary` : `btn-ghost subtle-button`}`}
                              onClick={() => setKind(k.value)}>{k.label}</button>)}
              </div>}

            {kind === `roll` && <>
              <input className="field__input" type="text" maxLength={120} autoFocus aria-label="Search tags"
                     placeholder="Search tags, or type dice (2d6 + 1)" value={search}
                     onChange={(e) => {
                         setSearch(e.target.value);
                         setPicked(null);
                     }}/>
              <div className="prompt-dialog__tags">
                  {typed
                      ? <>
                          {matches.map((t) => entry(t.path, t.label, tagChoice(t), {path: t.path}))}
                          {entry(`typed`, `Use "${search.trim()}" as typed`, typed)}
                      </>
                      : attackGroup || tags.groups.length > 0
                          ? <>{attackGroup}{tags.groups.map(group)}</>
                          : <p className="panel__hint">This game&apos;s system has no tags: type dice to roll.</p>}
              </div>
              <div className="prompt-dialog__fields">
                  {timeLimitFields}
                  <label className="field">
                      <span className="field__label">Roll with</span>
                      <select className="field__input" value={edge} onChange={(e) => setEdge(e.target.value)}>
                          {EDGES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                      </select>
                  </label>
                  {!isAttack && <>
                    <label className="field">
                        <span className="field__label">DC <span className="field__optional">optional</span></span>
                        <input className="field__input" type="text" inputMode="numeric" maxLength={3} placeholder="15"
                               value={dc} onChange={(e) => setDc(e.target.value)}/>
                    </label>
                    <label className="field prompt-dialog__switch">
                        <span className="field__label">Hide DC</span>
                        <input type="checkbox" className="toggle toggle-primary toggle-sm" checked={hideDc}
                               onChange={(e) => setHideDc(e.target.checked)}/>
                    </label>
                    <label className="field">
                        <span className="field__label">Modifier <span className="field__optional">optional</span></span>
                        <input className="field__input" type="text" maxLength={8} placeholder="+2, -1 or +1d4"
                               value={mod} onChange={(e) => setMod(e.target.value)}/>
                    </label>
                    <label className="field">
                        <span className="field__label">Visibility</span>
                        <select className="field__input" value={visibility} onChange={(e) => setVisibility(e.target.value)}>
                            {VISIBILITIES.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
                        </select>
                    </label>
                  </>}
                  <label className="field prompt-dialog__switch">
                      <span className="field__label">Roll now for them</span>
                      <input type="checkbox" className="toggle toggle-primary toggle-sm" checked={forced}
                             onChange={(e) => setForced(e.target.checked)}/>
                  </label>
              </div>
            </>}

            {kind === `reply` && <div className="prompt-dialog__fields">
              <label className="field">
                  <span className="field__label">Question <span className="field__optional">optional</span></span>
                  <input className="field__input" type="text" maxLength={200} value={question} autoFocus
                         onChange={(e) => setQuestion(e.target.value)}/>
              </label>
              {timeLimitFields}
            </div>}

            {kind === `choice` && <div className="prompt-dialog__fields">
              <label className="field">
                  <span className="field__label">Question</span>
                  <input className="field__input" type="text" maxLength={200} value={question} autoFocus
                         onChange={(e) => setQuestion(e.target.value)}/>
              </label>
              <div className="field">
                  <span className="field__label">Options</span>
                  {options.map((option, i) =>
                      <input key={i} className="field__input" type="text" maxLength={60} placeholder={`Option ${i + 1}`}
                             aria-label={`Option ${i + 1}`} value={option} onChange={(e) => setOption(i, e.target.value)}/>)}
                  {options.length < MENU_OPTIONS &&
                    <button type="button" className="btn btn-ghost btn-xs" onClick={() => setOptions([...options, ``])}>
                        Add option
                    </button>}
              </div>
              {timeLimitFields}
            </div>}

            <output className="prompt-dialog__preview" aria-label="Command preview">{preview}</output>

            <div className="prompt-dialog__actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Cancel</button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={sending}>
                    {sending ? <span className="loading loading-spinner loading-xs"/> : `Ask ${target.label}`}
                </button>
            </div>
        </form>
    );
}
