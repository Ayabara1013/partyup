import type {FormEvent, RefObject} from "react";
import {useId, useState} from "react";
import toast from "react-hot-toast";
import {GameItem, Holding, ItemValues, supabaseItems} from "@/lib/supabase/db/items";
import {fieldsFor, ITEM_KINDS, ITEM_LIMITS, ItemField, itemLine} from "@/lib/assets/itemFields";
import {cleanStats} from "@/lib/assets/libraryStats";

// A living character the item can be given to, and its player's name
export type GiveTarget = { id: string, name: string, player: string };

type ItemDialogProps = {
    dialogRef: RefObject<HTMLDialogElement | null>; // gmItems.tsx opens it (showModal) and closes it
    gameId: string;
    fields: ItemField[];       // the game's system's fields
    characters: GiveTarget[];  // for "Give to"
    item: GameItem | null;     // the item shown; null for a new one (or none yet)
    isNew: boolean;
    holdings: Holding[];       // who holds the item shown
    onSaved: (item: GameItem) => void; // saved or added: the popup shows it
    onDeleted: (item: GameItem) => void;
    onGiven: () => void; // given: who holds it loads again
    // A holder's count or Equipped (0 takes it back), shown at once and saved (gmItems.tsx); true when saved
    onChangeHeld: (holding: Holding, quantity: number, equipped?: boolean) => Promise<boolean>;
};
// What the popup is saving: its button shows the spinner, and the other buttons wait
type Working = `save` | `give` | `held` | `delete` | null;

type Draft = { name: string, kind: string, description: string, details: Record<string, string> };
const draftOf = (item: GameItem | null): Draft => ({
    name: item?.name ?? ``, kind: item?.kind ?? `gear`, description: item?.description ?? ``, details: {...item?.details},
});

// An item's popup (fableUpdates2 task 82), drawn inside GM Tools as the Library's (libraryEntryDialog.tsx): the app's
// popup's look (✕, Escape or a click outside closes it); it stays in the page when closed, so a half-filled form is
// kept for that item, and opening another item starts fresh. Read-only: its line, description, who holds it (−/+ for
// the count, Equipped and "Take back", each saved at once) and "Give to"; Edit and Delete. Or its edit form (and a new
// item's): name, kind, the system's fields (a weapon's only for a weapon) and the description.
export default function ItemDialog({
    dialogRef, gameId, fields, characters, item, isNew, holdings, onSaved, onDeleted, onGiven, onChangeHeld,
}: ItemDialogProps) {
    const titleId = useId();
    const shown = isNew ? null : item;
    const key = isNew ? `new` : item?.id ?? ``;
    const [forKey, setForKey] = useState(key);
    const [editing, setEditing] = useState(isNew);
    const [draft, setDraft] = useState<Draft>(() => draftOf(shown));
    const [confirming, setConfirming] = useState(false);
    const [giveTo, setGiveTo] = useState(``); // the character picked
    const [giveCount, setGiveCount] = useState(`1`);
    const [working, setWorking] = useState<Working>(null);
    const busy = working !== null;
    if (forKey !== key) { // another item: start fresh
        setForKey(key);
        setEditing(isNew);
        setDraft(draftOf(shown));
        setConfirming(false);
        setGiveTo(``);
        setGiveCount(`1`);
    }

    const change = (part: Partial<Draft>) => setDraft((d) => ({...d, ...part}));
    const close = () => dialogRef.current?.close();

    const edit = () => {
        setDraft(draftOf(shown));
        setConfirming(false);
        setEditing(true);
    };
    const cancel = () => {
        setDraft(draftOf(shown));
        if (shown) setEditing(false);
        else close();
    };

    // The fields shown for its kind are saved as edited; the others are kept as they were
    const save = async (e: FormEvent) => {
        e.preventDefault();
        if (busy) return;
        const name = draft.name.trim();
        if (!name) return void toast.error(`Give the item a name.`);
        const values: ItemValues = {
            name, kind: draft.kind, description: draft.description,
            details: cleanStats(fieldsFor(fields, draft.kind), shown?.details ?? {}, draft.details),
        };
        setWorking(`save`);
        const saved = shown
            ? await supabaseItems.set.update(shown.id, values)
            : await supabaseItems.set.add(gameId, values);
        setWorking(null);
        if (!saved) return;
        toast.success(`${saved.name} saved.`);
        setEditing(false);
        onSaved(saved);
    };

    // More of it for a character: one who already holds it gets the count added
    const give = async () => {
        if (!shown || busy) return;
        const quantity = Number(giveCount);
        if (!giveTo) return void toast.error(`Pick a character.`);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > ITEM_LIMITS.quantity) {
            return void toast.error(`Give between 1 and 9,999.`);
        }
        setWorking(`give`);
        const held = await supabaseItems.set.give(shown.id, giveTo, quantity);
        setWorking(null);
        if (held === null) return;
        const who = characters.find((c) => c.id === giveTo)?.name ?? `The character`;
        toast.success(`${who} holds ${held} × ${shown.name}.`);
        setGiveTo(``);
        setGiveCount(`1`);
        onGiven();
    };

    // A holder's count or Equipped, shown and saved at once; 0 takes the item back
    const setHeld = async (holding: Holding, quantity: number, equipped?: boolean) => {
        if (!shown || busy) return;
        setWorking(`held`);
        const ok = await onChangeHeld(holding, quantity, equipped);
        setWorking(null);
        if (ok && quantity === 0) toast.success(`${shown.name} taken back from ${holding.characterName}.`);
    };

    const remove = async () => {
        if (!shown || busy) return;
        setWorking(`delete`);
        const ok = await supabaseItems.set.remove(shown.id);
        setWorking(null);
        if (!ok) return;
        toast.success(`${shown.name} deleted.`);
        onDeleted(shown);
    };

    const view = shown && <>
        <h1 id={titleId} className="popup-modal__title item-entry__title">{shown.name}</h1>
        <p className="item-entry__line">{itemLine(fields, shown.kind, shown.details)}</p>
        {shown.description && <p className="item-entry__text">{shown.description}</p>}
        <div className="item-entry__section">
            <span className="field__label">Held by</span>
            {holdings.length === 0 &&
              <p className="panel__hint">Nobody yet. Players see the item once you give it to their character.</p>}
            {holdings.map((holding) =>
                <div key={holding.id} className="item-entry__holder">
                    <span className="item-entry__who">
                        {holding.characterName}{holding.archived && ` (graveyard)`}
                    </span>
                    <span className="item-entry__count" role="group"
                          aria-label={`${holding.characterName} holds ${holding.quantity}`}>
                        <button type="button" className="btn btn-ghost btn-xs" disabled={busy || holding.quantity <= 1}
                                aria-label={`One fewer for ${holding.characterName}`}
                                onClick={() => void setHeld(holding, holding.quantity - 1)}>−</button>
                        <span>{holding.quantity}</span>
                        <button type="button" className="btn btn-ghost btn-xs"
                                disabled={busy || holding.quantity >= ITEM_LIMITS.quantity}
                                aria-label={`One more for ${holding.characterName}`}
                                onClick={() => void setHeld(holding, holding.quantity + 1)}>+</button>
                    </span>
                    <label className="item-entry__choice">
                        <input type="checkbox" className="checkbox checkbox-sm" checked={holding.equipped} disabled={busy}
                               onChange={(e) => void setHeld(holding, holding.quantity, e.target.checked)}/>
                        Equipped
                    </label>
                    <button type="button" className="btn btn-ghost btn-xs" disabled={busy}
                            onClick={() => void setHeld(holding, 0)}>Take back</button>
                </div>)}
        </div>
        <div className="item-entry__give">
            <label className="field item-entry__give-to">
                <span className="field__label">Give to</span>
                <select className="select select-bordered select-sm" value={giveTo}
                        disabled={busy || characters.length === 0} onChange={(e) => setGiveTo(e.target.value)}>
                    <option value="">{characters.length ? `Pick a character` : `No characters yet`}</option>
                    {characters.map((c) =>
                        <option key={c.id} value={c.id}>{c.player ? `${c.name} (${c.player})` : c.name}</option>)}
                </select>
            </label>
            <label className="field item-entry__quantity">
                <span className="field__label">Count</span>
                <input className="field__input" type="number" min={1} max={ITEM_LIMITS.quantity} value={giveCount}
                       onChange={(e) => setGiveCount(e.target.value)}/>
            </label>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy || !giveTo} onClick={give}>
                {working === `give` ? <span className="loading loading-spinner loading-xs"/> : `Give`}
            </button>
        </div>
        {confirming
            ? <div className="item-entry__confirm">
                Delete {shown.name}? It&apos;s taken from every character holding it. This can&apos;t be undone.
                <button type="button" className="btn btn-error btn-sm" disabled={busy} onClick={remove}>Delete</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirming(false)}>Cancel</button>
            </div>
            : <div className="item-entry__actions">
                <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={edit}>Edit</button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                        onClick={() => setConfirming(true)}>Delete</button>
            </div>}
    </>;

    const shownFields = fieldsFor(fields, draft.kind);
    const form = (shown || isNew) &&
        <form key={key} className="item-entry__form" onSubmit={save}>
            <h1 id={titleId} className="popup-modal__title item-entry__title">{shown ? `Edit ${shown.name}` : `New item`}</h1>
            <label className="field">
                <span className="field__label">Name</span>
                <input className="field__input" type="text" maxLength={ITEM_LIMITS.name} value={draft.name}
                       placeholder="Longsword" onChange={(e) => change({name: e.target.value})}/>
            </label>
            <label className="field">
                <span className="field__label">Kind</span>
                <select className="select select-bordered select-sm" value={draft.kind}
                        onChange={(e) => change({kind: e.target.value})}>
                    {ITEM_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                </select>
            </label>
            {shownFields.length > 0 &&
              <div className="item-entry__fields">
                  {shownFields.map((f) =>
                      <label key={f.key} className="field">
                          <span className="field__label">{f.label}</span>
                          <input className="field__input" type="text" maxLength={f.max} placeholder={f.placeholder}
                                 value={draft.details[f.key] ?? ``}
                                 onChange={(e) => change({details: {...draft.details, [f.key]: e.target.value}})}/>
                      </label>)}
              </div>}
            <label className="field">
                <span className="field__label">Description <span className="field__optional">players see it once a
                    character holds the item</span></span>
                <textarea className="field__input" rows={4} maxLength={ITEM_LIMITS.description} value={draft.description}
                          onChange={(e) => change({description: e.target.value})}/>
            </label>
            <div className="item-entry__actions">
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                    {working === `save` ? <span className="loading loading-spinner loading-xs"/> : `Save`}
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
                <div className="item-entry">{editing ? form : view}</div>
            </div>
            <form method="dialog" className="modal-backdrop">
                <button>close</button>
            </form>
        </dialog>
    );
}
