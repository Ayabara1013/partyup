'use client';

import type {FormEvent, ReactNode} from "react";
import {useRef, useState} from "react";
import toast from "react-hot-toast";
import {EMOTE_FILE_MAX, EMOTE_NAME_RE, EMOTE_TYPES} from "@/lib/supabase/util/emotes";
import type {Emote} from "@/lib/supabase/util/emotes";
import EmoteImage from "@/components/ui/emoteImage";

// A list of custom emotes to change, and the form to add one (fableUpdates2 task 95: moved out of GM Tools' Emotes,
// task 69, so Your Emotes uses it for a set's emotes too). Each emote is renamed in place (old messages show the new
// name: their tokens hold its id) or deleted after a question (old messages show its :name:). The add, rename and
// delete calls are the caller's (a game's emotes or a set's); the database checks them again and the bucket checks
// the picture. Its classes are `block`'s parts: gm-emotes in GM Tools (its classes as before, so themes still match),
// set-emotes on Your Emotes.

const NAME_RULE = `2 to 32 letters, digits or _`;
const ACCEPT = Object.keys(EMOTE_TYPES).join(`,`);

type EmoteListEditorProps = {
    block: string;           // the class block: gm-emotes or set-emotes
    emotes: Emote[];         // by name
    max: number;             // the most the list can hold
    loaded: boolean;
    empty: ReactNode;        // the hint when there are none
    full: ReactNode;         // the hint at `max`, instead of the form
    add: (name: string, file: File) => Promise<boolean>;
    rename: (emote: Emote, name: string) => Promise<boolean>;
    remove: (emote: Emote) => Promise<boolean>;
    onChange: () => void;    // after an add, a rename or a delete (read the list again)
};

export default function EmoteListEditor(props: EmoteListEditorProps) {
    const {block, emotes, max, loaded, empty, full, add, rename, remove, onChange} = props;
    const [renaming, setRenaming] = useState<string | null>(null);
    const [newName, setNewName] = useState(``);
    const [deleting, setDeleting] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const saveName = async (e: FormEvent, emote: Emote) => {
        e.preventDefault();
        const name = newName.trim();
        if (!EMOTE_NAME_RE.test(name)) return void toast.error(`A name: ${NAME_RULE}.`);
        if (name === emote.name) return setRenaming(null);
        setBusy(true);
        // Something thrown (a network failure) ends the waiting too
        let ok = false;
        try {
            ok = await rename(emote, name);
        } catch (error) {
            console.error(error);
            toast.error(`Could not rename the emote.`);
        } finally {
            setBusy(false);
        }
        if (!ok) return;
        toast.success(`:${emote.name}: is now :${name}:.`);
        setRenaming(null);
        onChange();
    };

    const drop = async (emote: Emote) => {
        setBusy(true);
        let ok = false;
        try {
            ok = await remove(emote);
        } catch (error) {
            console.error(error);
            toast.error(`Could not delete the emote.`);
        } finally {
            setBusy(false);
        }
        if (!ok) return;
        toast.success(`:${emote.name}: deleted.`);
        setDeleting(null);
        onChange();
    };

    return <>
        {!loaded && <p className="panel__hint">The emotes haven&apos;t loaded.</p>}
        {loaded && emotes.length === 0 && <p className="panel__hint">{empty}</p>}
        {emotes.length > 0 &&
          <ul className={`${block}__list`}>
              {emotes.map((emote) =>
                  <li key={emote.id} className={`${block}__item`}>
                      <EmoteImage name={emote.name} url={emote.url} className={`emote ${block}__image`}/>
                      {renaming === emote.id
                          ? <form className={`${block}__rename`} onSubmit={(e) => saveName(e, emote)}>
                              <input className="field__input" type="text" maxLength={32} value={newName}
                                     aria-label={`New name for :${emote.name}:`} autoFocus
                                     onChange={(e) => setNewName(e.target.value)}/>
                              <button type="submit" className="btn btn-primary btn-xs" disabled={busy}>Save</button>
                              <button type="button" className="btn btn-ghost btn-xs"
                                      onClick={() => setRenaming(null)}>Cancel</button>
                          </form>
                          : <code className={`${block}__name`}>:{emote.name}:</code>}
                      {deleting === emote.id
                          ? <span className={`${block}__confirm`}>
                              Delete :{emote.name}:? Old messages show :{emote.name}:.
                              <button type="button" className="btn btn-error btn-xs" disabled={busy}
                                      onClick={() => drop(emote)}>Delete</button>
                              <button type="button" className="btn btn-ghost btn-xs"
                                      onClick={() => setDeleting(null)}>Cancel</button>
                          </span>
                          : renaming !== emote.id && <>
                          <button type="button" className="btn btn-ghost btn-xs" disabled={busy}
                                  onClick={() => {
                                      setRenaming(emote.id);
                                      setNewName(emote.name);
                                  }}>Rename</button>
                          <button type="button" className="btn btn-ghost btn-xs" disabled={busy}
                                  onClick={() => setDeleting(emote.id)}>Delete</button>
                      </>}
                  </li>)}
          </ul>}
        {loaded && (emotes.length < max
            ? <EmoteForm block={block} add={add} onAdded={onChange}/>
            : <p className="panel__hint">{full}</p>)}
    </>;
}

// Adding an emote: its name and its picture, checked here before the upload (the bucket and the database check again)
function EmoteForm({block, add, onAdded}: {
    block: string, add: (name: string, file: File) => Promise<boolean>, onAdded: () => void,
}) {
    const [name, setName] = useState(``);
    const [file, setFile] = useState<File | null>(null);
    const [saving, setSaving] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (saving) return;
        const trimmed = name.trim();
        if (!EMOTE_NAME_RE.test(trimmed)) return void toast.error(`A name: ${NAME_RULE}.`);
        if (!file) return void toast.error(`Choose a picture.`);
        if (!EMOTE_TYPES[file.type]) return void toast.error(`A picture must be PNG, GIF, WebP or JPEG.`);
        if (file.size > EMOTE_FILE_MAX) return void toast.error(`A picture can be 256 KB at most.`);
        setSaving(true);
        // Something thrown (crypto.randomUUID outside a secure page, a network failure) ends the saving too
        let ok = false;
        try {
            ok = await add(trimmed, file);
        } catch (error) {
            console.error(error);
            toast.error(`Could not add the emote.`);
        } finally {
            setSaving(false);
        }
        if (!ok) return;
        toast.success(`:${trimmed}: added.`);
        setName(``);
        setFile(null);
        if (fileRef.current) fileRef.current.value = ``;
        onAdded();
    };

    return (
        <form className={`${block}__form`} onSubmit={submit}>
            <label className="field">
                <span className="field__label">Name</span>
                <input className="field__input" type="text" maxLength={32} placeholder="wave" value={name}
                       onChange={(e) => setName(e.target.value)}/>
            </label>
            <label className="field">
                <span className="field__label">Picture <span className="field__optional">PNG, GIF, WebP or JPEG, 256 KB at most</span></span>
                <input ref={fileRef} className={`file-input file-input-bordered file-input-sm ${block}__file`}
                       type="file" accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)}/>
            </label>
            <button type="submit" className={`btn btn-primary btn-sm ${block}__add`} disabled={saving}>
                {saving ? <span className="loading loading-spinner loading-xs"/> : `Add`}
            </button>
        </form>
    );
}
