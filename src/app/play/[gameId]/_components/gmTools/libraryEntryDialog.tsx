import type {FormEvent, RefObject} from "react";
import {useId, useState} from "react";
import toast from "react-hot-toast";
import {LibraryEntry, LibraryValues, PLAYER_NOTES_MAX, supabaseLibrary} from "@/lib/supabase/db/library";
import {cleanStats, LIBRARY_LIMITS, LIBRARY_PICTURE_ACCEPT, LibraryField} from "@/lib/assets/libraryStats";
import {supabaseInGame} from "@/lib/supabase/db/inGame";
import {entryToken} from "@/lib/supabase/util/libraryCards";
import {LibraryPicture, useRefreshLibraryCards} from "@/app/play/[gameId]/_components/libraryCards";

// Moved to libraryCards.tsx (task 73), which draws it on the cards too; still exported here for gmLibrary.tsx
export {LibraryPicture};

type LibraryEntryDialogProps = {
    dialogRef: RefObject<HTMLDialogElement | null>; // gmLibrary.tsx opens it (showModal) and closes it
    gameId: string;
    gmUid: string;            // the card is posted as the GM (task 73)
    players: { id: string, name: string }[]; // the seated players, for "Show"
    fields: LibraryField[];   // the game's system's stat block
    entry: LibraryEntry | null; // the entry shown; null for a new one (or none yet)
    isNew: boolean;
    pictureOf: (entry: LibraryEntry) => string | undefined; // its picture's address (a link or an uploaded one's)
    onPictureFail: (entry: LibraryEntry) => void;           // an uploaded picture's address is asked for again
    onSaved: (entry: LibraryEntry) => void;  // saved, added, copied, shown or taken back: the popup shows it
    onDeleted: (entry: LibraryEntry) => void;
};

// What the edit form holds: the picture as a link, a picked file (it wins), or taken away
type Draft = {
    name: string, link: string, file: File | null, removePicture: boolean, notes: string,
    stats: Record<string, string>, playerNotes: string,
};
const draftOf = (entry: LibraryEntry | null): Draft => ({
    name: entry?.name ?? ``, link: entry?.imageUrl ?? ``, file: null, removePicture: false, notes: entry?.notes ?? ``,
    stats: {...entry?.stats}, playerNotes: entry?.playerNotes ?? ``,
});

// "Show" (task 73): to everyone or to the players ticked, its card posted in this chat
type Channel = `open` | `turn` | `canon`;
const CHANNELS: { id: Channel, label: string }[] = [{id: `open`, label: `Open`}, {id: `turn`, label: `Turn`},
    {id: `canon`, label: `Canon`}];
type ShowPick = { everyone: boolean, ids: string[], channel: Channel };
const NEW_PICK: ShowPick = {everyone: true, ids: [], channel: `open`};

// "Shown to everyone", "Shown to Anna, Tony", or null when nobody sees it
export function shownLine(entry: LibraryEntry, players: { id: string, name: string }[]): string | null {
    if (entry.shownAll) return `Shown to everyone`;
    if (entry.shownTo.length === 0) return null;
    return `Shown to ${entry.shownTo.map((id) => players.find((p) => p.id === id)?.name ?? `a former player`).join(`, `)}`;
}

// "Goblin (copy)", cut to fit the name's length
const copyName = (name: string) => `${name.slice(0, LIBRARY_LIMITS.name - 7).trim()} (copy)`;

// The library's popup (fableUpdates2 task 68): one entry, read-only with Edit, Copy and Delete, or its edit form (and
// a new entry's). Drawn here, inside GM Tools, as the Other tab's dialogs (gmOptionDialog.tsx, task 70): the app's
// popup's look (✕, Escape or a click outside closes it), and it stays in the page when closed, so a half-filled form
// is kept for that entry; opening another entry starts fresh. Task 73: who the entry is shown to, "Show" (a short step:
// everyone or chosen players, and the chat its card goes in) and "Take back" (nobody sees it any more).
export default function LibraryEntryDialog({
    dialogRef, gameId, gmUid, players, fields, entry, isNew, pictureOf, onPictureFail, onSaved, onDeleted,
}: LibraryEntryDialogProps) {
    const titleId = useId();
    const shown = isNew ? null : entry;
    const key = isNew ? `new` : entry?.id ?? ``;
    const [forKey, setForKey] = useState(key);
    const [editing, setEditing] = useState(isNew);
    const [draft, setDraft] = useState<Draft>(() => draftOf(shown));
    const [confirming, setConfirming] = useState(false);
    const [showing, setShowing] = useState<ShowPick | null>(null); // the "Show" step, while open
    const [busy, setBusy] = useState(false);
    const refreshCards = useRefreshLibraryCards();
    if (forKey !== key) { // another entry: start fresh
        setForKey(key);
        setEditing(isNew);
        setDraft(draftOf(shown));
        setConfirming(false);
        setShowing(null);
    }

    const change = (part: Partial<Draft>) => setDraft((d) => ({...d, ...part}));
    const close = () => dialogRef.current?.close();

    const edit = () => {
        setDraft(draftOf(shown));
        setConfirming(false);
        setShowing(null);
        setEditing(true);
    };
    const cancel = () => {
        setDraft(draftOf(shown));
        if (shown) setEditing(false);
        else close();
    };

    // A new picture is uploaded first; a refused row takes it away again, and a saved row removes the picture it
    // replaced
    const save = async (e: FormEvent) => {
        e.preventDefault();
        if (busy) return;
        const name = draft.name.trim();
        const link = draft.link.trim();
        if (!name) return void toast.error(`Give the entry a name.`);
        if (link && !link.startsWith(`https://`)) return void toast.error(`A picture link must start with https://`);
        setBusy(true);
        let uploaded: string | null = null;
        if (draft.file) {
            uploaded = await supabaseLibrary.pictures.upload(gameId, draft.file);
            if (!uploaded) return setBusy(false);
        }
        const values: LibraryValues = {
            name, notes: draft.notes, playerNotes: draft.playerNotes,
            imageUrl: uploaded ? `` : link,
            imagePath: uploaded ?? (link || draft.removePicture ? `` : shown?.imagePath ?? ``),
            stats: cleanStats(fields, shown?.stats ?? {}, draft.stats),
        };
        const saved = shown
            ? await supabaseLibrary.set.update(shown.id, values)
            : await supabaseLibrary.set.add(gameId, values);
        setBusy(false);
        if (!saved) {
            if (uploaded) void supabaseLibrary.pictures.remove([uploaded]);
            return;
        }
        if (shown?.imagePath && shown.imagePath !== saved.imagePath) void supabaseLibrary.pictures.remove([shown.imagePath]);
        toast.success(`${saved.name} saved.`);
        setEditing(false);
        onSaved(saved);
        refreshCards();
    };

    // Who sees it is saved first, then its card is posted as the GM in the chat picked: to every member (no
    // visible_to), or only to the players ticked (and the GM). A card that couldn't be posted can be posted again.
    const show = async () => {
        if (!shown || !showing || busy) return;
        const to = showing.everyone ? `all` : showing.ids;
        if (to !== `all` && to.length === 0) return void toast.error(`Tick a player, or Everyone.`);
        setBusy(true);
        const saved = await supabaseLibrary.set.show(shown, to);
        if (!saved) return setBusy(false);
        const sent = await supabaseInGame.set.addMessage(gameId, entryToken(saved.id), gmUid, showing.channel, null,
            null, undefined, null, to === `all` ? null : to);
        setBusy(false);
        onSaved(saved);
        refreshCards();
        if (!sent) return; // addMessage said why
        toast.success(`${saved.name} shown.`);
        setShowing(null);
    };

    // Shown to nobody: every card of it says "No longer shown."
    const takeBack = async () => {
        if (!shown || busy) return;
        setBusy(true);
        const saved = await supabaseLibrary.set.takeBack(shown);
        setBusy(false);
        if (!saved) return;
        toast.success(`${saved.name} taken back.`);
        onSaved(saved);
        refreshCards();
    };

    // A copy with its own copy of an uploaded picture, so deleting one never takes the other's
    const copy = async () => {
        if (!shown || busy) return;
        setBusy(true);
        let imagePath = ``;
        if (shown.imagePath) {
            const copied = await supabaseLibrary.pictures.copy(shown.imagePath, gameId);
            if (!copied) return setBusy(false);
            imagePath = copied;
        }
        const saved = await supabaseLibrary.set.add(gameId, {...shown, name: copyName(shown.name), imagePath});
        setBusy(false);
        if (!saved) {
            if (imagePath) void supabaseLibrary.pictures.remove([imagePath]);
            return;
        }
        toast.success(`${saved.name} added.`);
        onSaved(saved);
    };

    const remove = async () => {
        if (!shown || busy) return;
        setBusy(true);
        const ok = await supabaseLibrary.set.remove(shown.id);
        setBusy(false);
        if (!ok) return;
        if (shown.imagePath) void supabaseLibrary.pictures.remove([shown.imagePath]);
        toast.success(`${shown.name} deleted.`);
        onDeleted(shown);
        refreshCards();
    };

    const short = fields.filter((f) => !f.long);
    const long = fields.filter((f) => f.long);
    const picture = shown ? pictureOf(shown) : undefined;
    // The form's current picture: a typed link, else the uploaded one unless taken away; none once a file is picked
    const canRemove = !draft.file && (!!draft.link.trim() || (!draft.removePicture && !!shown?.imagePath));
    const preview = draft.link.trim() || (draft.removePicture ? undefined : picture);

    const view = shown && <>
        <h1 id={titleId} className="popup-modal__title library-entry__title">{shown.name}</h1>
        <LibraryPicture src={picture} alt={shown.name} className="library-entry__picture"
                        onFail={() => onPictureFail(shown)}/>
        {short.some((f) => shown.stats[f.key]) &&
          <div className="library-entry__stats">
              {short.filter((f) => shown.stats[f.key]).map((f) =>
                  <div key={f.key} className="library-entry__stat">
                      <span className="library-entry__label">{f.label}</span>
                      <span>{shown.stats[f.key]}</span>
                  </div>)}
          </div>}
        {[...long.map((f) => ({key: f.key, label: f.label, value: shown.stats[f.key]})),
            {key: `notes`, label: `Notes`, value: shown.notes},
            {key: `playerNotes`, label: `Description for players`, value: shown.playerNotes},
        ].filter((part) => part.value).map((part) =>
            <div key={part.key} className="library-entry__stat">
                <span className="library-entry__label">{part.label}</span>
                <p className="library-entry__text">{part.value}</p>
            </div>)}
        {!fields.some((f) => shown.stats[f.key]) && !shown.notes && !shown.playerNotes &&
          <p className="panel__hint">Nothing written yet.</p>}
        {showing
            ? <fieldset className="library-entry__show" disabled={busy}>
                <legend className="field__label">Show {shown.name} to</legend>
                <label className="library-entry__choice">
                    <input type="checkbox" className="checkbox checkbox-sm" checked={showing.everyone}
                           onChange={(e) => setShowing({...showing, everyone: e.target.checked})}/>
                    Everyone
                </label>
                {players.map((player) =>
                    <label key={player.id} className="library-entry__choice">
                        <input type="checkbox" className="checkbox checkbox-sm" disabled={showing.everyone}
                               checked={showing.everyone || showing.ids.includes(player.id)}
                               onChange={(e) => setShowing({
                                   ...showing,
                                   ids: e.target.checked
                                       ? [...showing.ids, player.id]
                                       : showing.ids.filter((id) => id !== player.id),
                               })}/>
                        {player.name}
                    </label>)}
                {players.length === 0 && <p className="panel__hint">No players have joined yet.</p>}
                <label className="field">
                    <span className="field__label">Post its card in</span>
                    <select className="select select-bordered select-sm" value={showing.channel}
                            onChange={(e) => setShowing({...showing, channel: e.target.value as Channel})}>
                        {CHANNELS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                    </select>
                </label>
                <p className="panel__hint">They see its picture, name and description for players, never its stats or
                    notes.</p>
                <div className="library-entry__actions">
                    <button type="button" className="btn btn-primary btn-sm" onClick={show}>
                        {busy ? <span className="loading loading-spinner loading-xs"/> : `Show`}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowing(null)}>Cancel</button>
                </div>
            </fieldset>
            : <div className="library-entry__shown">
                <span>{shownLine(shown, players) ?? `Not shown to players.`}</span>
                <button type="button" className="btn btn-ghost btn-xs" disabled={busy}
                        onClick={() => {
                            setConfirming(false);
                            setShowing(NEW_PICK);
                        }}>Show</button>
                {shownLine(shown, players) &&
                  <button type="button" className="btn btn-ghost btn-xs" disabled={busy} onClick={takeBack}>
                      Take back
                  </button>}
            </div>}
        {!showing && (confirming
            ? <div className="library-entry__confirm">
                Delete {shown.name}? This can&apos;t be undone.
                <button type="button" className="btn btn-error btn-sm" disabled={busy} onClick={remove}>Delete</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirming(false)}>Cancel</button>
            </div>
            : <div className="library-entry__actions">
                <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={edit}>Edit</button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={copy}>Copy</button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                        onClick={() => setConfirming(true)}>Delete</button>
            </div>)}
    </>;

    // key: another entry's form starts with an empty file field
    const form = (shown || isNew) &&
        <form key={key} className="library-entry__form" onSubmit={save}>
            <h1 id={titleId} className="popup-modal__title library-entry__title">{shown ? `Edit ${shown.name}` : `New entry`}</h1>
            <label className="field">
                <span className="field__label">Name</span>
                <input className="field__input" type="text" maxLength={LIBRARY_LIMITS.name} value={draft.name}
                       placeholder="Grizelda the innkeeper" onChange={(e) => change({name: e.target.value})}/>
            </label>
            <div className="library-entry__picture-field">
                <span className="field__label">Picture <span className="field__optional">optional</span></span>
                {canRemove &&
                  <div className="library-entry__actions">
                      <LibraryPicture src={preview} alt="The current picture"
                                      className="library-entry__picture"/>
                      <button type="button" className="btn btn-ghost btn-xs"
                              onClick={() => change({link: ``, removePicture: true})}>Remove picture</button>
                  </div>}
                <input className="field__input" type="text" inputMode="url" maxLength={LIBRARY_LIMITS.link}
                       placeholder="https://… (a link to a picture)" aria-label="Picture link" value={draft.link}
                       disabled={!!draft.file} onChange={(e) => change({link: e.target.value})}/>
                <input className="file-input file-input-bordered file-input-sm" type="file"
                       accept={LIBRARY_PICTURE_ACCEPT} aria-label="Upload a picture"
                       onChange={(e) => change({file: e.target.files?.[0] ?? null})}/>
                <p className="panel__hint">A link or an upload (PNG, JPEG, GIF or WebP, up to 5 MB) replaces the
                    current picture. Only you can see uploaded pictures, until you show the entry.</p>
            </div>
            {short.length > 0 &&
              <div className="library-entry__stats">
                  {short.map((f) =>
                      <label key={f.key} className="field">
                          <span className="field__label">{f.label}</span>
                          <input className="field__input" type="text" maxLength={f.max} value={draft.stats[f.key] ?? ``}
                                 onChange={(e) => change({stats: {...draft.stats, [f.key]: e.target.value}})}/>
                      </label>)}
              </div>}
            {long.map((f) =>
                <label key={f.key} className="field">
                    <span className="field__label">{f.label}</span>
                    <textarea className="field__input" rows={4} maxLength={f.max} value={draft.stats[f.key] ?? ``}
                              onChange={(e) => change({stats: {...draft.stats, [f.key]: e.target.value}})}/>
                </label>)}
            <label className="field">
                <span className="field__label">Notes <span className="field__optional">only you see them</span></span>
                <textarea className="field__input" rows={4} maxLength={LIBRARY_LIMITS.notes} value={draft.notes}
                          onChange={(e) => change({notes: e.target.value})}/>
            </label>
            <label className="field">
                <span className="field__label">Description for players <span className="field__optional">on its card
                    when you show it</span></span>
                <textarea className="field__input" rows={3} maxLength={PLAYER_NOTES_MAX} value={draft.playerNotes}
                          onChange={(e) => change({playerNotes: e.target.value})}/>
            </label>
            <div className="library-entry__actions">
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                    {busy ? <span className="loading loading-spinner loading-xs"/> : `Save`}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={cancel}>Cancel</button>
            </div>
        </form>;

    return (
        <dialog ref={dialogRef} className="modal gm-dialog" aria-labelledby={titleId}>
            <div className="modal-box popup-modal gm-dialog__box">
                <form method="dialog">
                    <button className="btn btn-sm btn-circle btn-ghost popup-modal__close" aria-label="Close">✕</button>
                </form>
                <div className="library-entry">{editing ? form : view}</div>
            </div>
            <form method="dialog" className="modal-backdrop">
                <button>close</button>
            </form>
        </dialog>
    );
}
