'use client'

import '@/styles/user.scss';
import type {FormEvent} from "react";
import {useCallback, useEffect, useState} from "react";
import toast from "react-hot-toast";
import {useAuthManager} from "@/app/(context)/authContext";
import EmoteListEditor from "@/components/ui/emoteListEditor";
import {supabaseEmoteSets} from "@/lib/supabase/db/emoteSets";
import type {EmoteSet} from "@/lib/supabase/db/emoteSets";
import {EMOTE_SET_NAME_MAX, emoteSetNameOk, SET_EMOTE_MAX} from "@/lib/supabase/util/emotes";

const SET_NAME_RULE = `A set's name is 1 to ${EMOTE_SET_NAME_MAX} characters.`;
// The name fields' maxLength counts UTF-16 units, so an emoji takes two; emoteSetNameOk counts characters

// Your Emotes (fableUpdates2 task 95): your own emote set, up to 30 emotes you turn on in any game you run as GM
// (GM Tools' Emotes), where everyone then sends them and reacts with them like the game's own. How many sets you may
// have is the database's (my_emote_set_limit, 1 for now); its functions check every change again.
export default function EmotesPage() {
    const {user} = useAuthManager();
    const userId = user?.id;
    const [sets, setSets] = useState<EmoteSet[] | null>(null);
    const [limit, setLimit] = useState<number | null>(null);
    const [loads, setLoads] = useState(0);
    const reload = useCallback(() => setLoads((n) => n + 1), []);

    // Your sets and your limit, again after each change; a failed read keeps what was there
    useEffect(() => {
        if (!userId) return;
        let current = true;
        void Promise.all([supabaseEmoteSets.get.mine(userId), supabaseEmoteSets.get.limit()]).then(([found, most]) => {
            if (!current) return;
            if (found) setSets(found);
            if (most !== null) setLimit(most);
        });
        return () => {
            current = false;
        };
    }, [userId, loads]);

    if (!userId) return null; // signed out: the auth context sends you to the login page

    return (
        <div className="account-page" data-page="emotes">
            <section className="panel emote-sets">
                <header className="panel__bar">
                    <div className="panel__title">
                        <span className="panel__name">Your Emotes</span>
                    </div>
                </header>
                <div className="panel__body">
                    <p className="panel__hint">
                        A set of up to {SET_EMOTE_MAX} emotes of your own. Turn it on in any game you run as GM (GM
                        Tools, Other, Emotes), and everyone in the game can send them and react with them.
                    </p>
                    {sets === null && <p className="panel__hint">Your sets haven&apos;t loaded.</p>}
                    {sets?.map((set) => <SetPart key={set.id} set={set} userId={userId} onChange={reload}/>)}
                    {sets && limit !== null && sets.length < limit &&
                      <NewSet first={sets.length === 0} onMade={reload}/>}
                </div>
            </section>
        </div>
    );
}

// One of your sets: its name (renamed in place), how full it is, Delete set (asked first), and its emotes
function SetPart({set, userId, onChange}: { set: EmoteSet, userId: string, onChange: () => void }) {
    const [renaming, setRenaming] = useState(false);
    const [name, setName] = useState(set.name);
    const [deleting, setDeleting] = useState(false);
    const [busy, setBusy] = useState(false);

    const saveName = async (e: FormEvent) => {
        e.preventDefault();
        const trimmed = name.trim();
        if (!emoteSetNameOk(trimmed)) return void toast.error(SET_NAME_RULE);
        if (trimmed === set.name) return setRenaming(false);
        setBusy(true);
        const ok = await supabaseEmoteSets.set.rename(set.id, trimmed);
        setBusy(false);
        if (!ok) return;
        toast.success(`${set.name} is now ${trimmed}.`);
        setRenaming(false);
        onChange();
    };

    const remove = async () => {
        setBusy(true);
        const ok = await supabaseEmoteSets.set.remove(set.id);
        setBusy(false);
        if (!ok) return;
        toast.success(`${set.name} deleted.`);
        onChange();
    };

    const count = set.emotes.length;
    return (
        <section className="emote-sets__set" aria-label={set.name}>
            <div className="emote-sets__head">
                {renaming
                    ? <form className="emote-sets__rename" onSubmit={saveName}>
                        <input className="field__input" type="text" maxLength={EMOTE_SET_NAME_MAX * 2} value={name}
                               aria-label={`New name for ${set.name}`} autoFocus
                               onChange={(e) => setName(e.target.value)}/>
                        <button type="submit" className="btn btn-primary btn-xs" disabled={busy}>Save</button>
                        <button type="button" className="btn btn-ghost btn-xs"
                                onClick={() => setRenaming(false)}>Cancel</button>
                    </form>
                    : <h2 className="emote-sets__name">{set.name}</h2>}
                <span className="emote-sets__count">{count} / {SET_EMOTE_MAX}</span>
                {!renaming && !deleting && <>
                    <button type="button" className="btn btn-ghost btn-xs" disabled={busy}
                            onClick={() => {
                                setName(set.name);
                                setRenaming(true);
                            }}>Rename</button>
                    <button type="button" className="btn btn-ghost btn-xs" disabled={busy}
                            onClick={() => setDeleting(true)}>Delete set</button>
                </>}
            </div>
            {deleting &&
              <p className="emote-sets__confirm">
                  Delete {set.name} and its {count} {count === 1 ? `emote` : `emotes`}? They leave every game the set
                  is on in, and old messages show their :name:.
                  <button type="button" className="btn btn-error btn-xs" disabled={busy}
                          onClick={() => void remove()}>Delete</button>
                  <button type="button" className="btn btn-ghost btn-xs"
                          onClick={() => setDeleting(false)}>Cancel</button>
              </p>}
            <EmoteListEditor block="set-emotes" emotes={set.emotes} max={SET_EMOTE_MAX} loaded
                             empty={`None yet. Add up to ${SET_EMOTE_MAX}; they show in every game this set is on in.`}
                             full={`This set has ${SET_EMOTE_MAX} emotes, the most it can have.`}
                             add={(emoteName, file) => supabaseEmoteSets.set.addEmote(set.id, userId, emoteName, file)}
                             rename={(emote, emoteName) => supabaseEmoteSets.set.renameEmote(emote.id, emoteName)}
                             remove={(emote) => supabaseEmoteSets.set.removeEmote(emote.id)}
                             onChange={onChange}/>
        </section>
    );
}

// Making a set: its name, checked here first (add_emote_set checks it again, and your limit)
function NewSet({first, onMade}: { first: boolean, onMade: () => void }) {
    const [name, setName] = useState(``);
    const [saving, setSaving] = useState(false);

    const make = async (e: FormEvent) => {
        e.preventDefault();
        if (saving) return;
        const trimmed = name.trim();
        if (!emoteSetNameOk(trimmed)) return void toast.error(SET_NAME_RULE);
        setSaving(true);
        const id = await supabaseEmoteSets.set.make(trimmed);
        setSaving(false);
        if (!id) return;
        toast.success(`${trimmed} made.`);
        setName(``);
        onMade();
    };

    return (
        <form className="emote-sets__new" onSubmit={make}>
            <label className="field">
                <span className="field__label">{first ? `Make your set` : `New set`}</span>
                <input className="field__input" type="text" maxLength={EMOTE_SET_NAME_MAX * 2} placeholder="Its name"
                       value={name} onChange={(e) => setName(e.target.value)}/>
            </label>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
                {saving ? <span className="loading loading-spinner loading-xs"/> : `Make`}
            </button>
        </form>
    );
}
