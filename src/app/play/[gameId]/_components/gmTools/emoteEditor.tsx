import type {FormEvent} from "react";
import {useRef, useState} from "react";
import toast from "react-hot-toast";
import {supabaseEmotes} from "@/lib/supabase/db/emotes";
import {EMOTE_FILE_MAX, EMOTE_MAX, EMOTE_NAME_RE, EMOTE_TYPES} from "@/lib/supabase/util/emotes";
import type {Emote} from "@/lib/supabase/util/emotes";
import EmoteImage from "@/components/ui/emoteImage";
import {useGameEmotes} from "@/app/play/[gameId]/_components/emotesContext";
import GmOptionDialog from "@/app/play/[gameId]/_components/gmTools/gmOptionDialog";

// GM Tools' "Emotes" (fableUpdates2 task 69): the game's custom emotes, which every member can send (the picker, the
// ":" list, a typed :name:) and react with. The GM adds one with a name and a picture, renames it (old messages show
// the new name: their tokens hold its id) or deletes it (old messages show its :name:). The database functions
// add_emote, rename_emote and delete_emote check the GM, the name and the limit again; the bucket checks the picture.

const NAME_RULE = `2 to 32 letters, digits or _`;
const ACCEPT = Object.keys(EMOTE_TYPES).join(`,`);

export default function EmoteEditor({gameId}: { gameId: string }) {
    const {list, loaded, reload} = useGameEmotes();
    const [renaming, setRenaming] = useState<string | null>(null);
    const [newName, setNewName] = useState(``);
    const [deleting, setDeleting] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const rename = async (e: FormEvent, emote: Emote) => {
        e.preventDefault();
        const name = newName.trim();
        if (!EMOTE_NAME_RE.test(name)) return void toast.error(`A name: ${NAME_RULE}.`);
        if (name === emote.name) return setRenaming(null);
        setBusy(true);
        const ok = await supabaseEmotes.set.rename(emote.id, name);
        setBusy(false);
        if (!ok) return;
        toast.success(`:${emote.name}: is now :${name}:.`);
        setRenaming(null);
        reload();
    };

    const remove = async (emote: Emote) => {
        setBusy(true);
        const ok = await supabaseEmotes.set.remove(emote.id);
        setBusy(false);
        if (!ok) return;
        toast.success(`:${emote.name}: deleted.`);
        setDeleting(null);
        reload();
    };

    return (
        <GmOptionDialog name="Emotes" count={loaded ? `${list.length} / ${EMOTE_MAX}` : `…`} className="gm-emotes">
            {!loaded && <p className="panel__hint">The emotes haven&apos;t loaded.</p>}
            {loaded && list.length === 0 &&
              <p className="panel__hint">None yet. An emote added here can be sent and used as a reaction by everyone in
                  the game.</p>}
            {list.length > 0 &&
              <ul className="gm-emotes__list">
                  {list.map((emote) =>
                      <li key={emote.id} className="gm-emotes__item">
                          <EmoteImage name={emote.name} url={emote.url} className="emote gm-emotes__image"/>
                          {renaming === emote.id
                              ? <form className="gm-emotes__rename" onSubmit={(e) => rename(e, emote)}>
                                  <input className="field__input" type="text" maxLength={32} value={newName}
                                         aria-label={`New name for :${emote.name}:`} autoFocus
                                         onChange={(e) => setNewName(e.target.value)}/>
                                  <button type="submit" className="btn btn-primary btn-xs" disabled={busy}>Save</button>
                                  <button type="button" className="btn btn-ghost btn-xs"
                                          onClick={() => setRenaming(null)}>Cancel</button>
                              </form>
                              : <code className="gm-emotes__name">:{emote.name}:</code>}
                          {deleting === emote.id
                              ? <span className="gm-emotes__confirm">
                                  Delete :{emote.name}:? Old messages show :{emote.name}:.
                                  <button type="button" className="btn btn-error btn-xs" disabled={busy}
                                          onClick={() => remove(emote)}>Delete</button>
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
            {loaded && (list.length < EMOTE_MAX
                ? <EmoteForm gameId={gameId} onAdded={reload}/>
                : <p className="panel__hint">This game has {EMOTE_MAX} emotes, the most it can have.</p>)}
        </GmOptionDialog>
    );
}

// Adding an emote: its name and its picture, checked here before the upload (the bucket and add_emote check again)
function EmoteForm({gameId, onAdded}: { gameId: string, onAdded: () => void }) {
    const [name, setName] = useState(``);
    const [file, setFile] = useState<File | null>(null);
    const [saving, setSaving] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);

    const add = async (e: FormEvent) => {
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
            ok = await supabaseEmotes.set.add(gameId, trimmed, file);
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
        <form className="gm-emotes__form" onSubmit={add}>
            <label className="field">
                <span className="field__label">Name</span>
                <input className="field__input" type="text" maxLength={32} placeholder="wave" value={name}
                       onChange={(e) => setName(e.target.value)}/>
            </label>
            <label className="field">
                <span className="field__label">Picture <span className="field__optional">PNG, GIF, WebP or JPEG, 256 KB at most</span></span>
                <input ref={fileRef} className="file-input file-input-bordered file-input-sm gm-emotes__file" type="file"
                       accept={ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)}/>
            </label>
            <button type="submit" className="btn btn-primary btn-sm gm-emotes__add" disabled={saving}>
                {saving ? <span className="loading loading-spinner loading-xs"/> : `Add`}
            </button>
        </form>
    );
}
