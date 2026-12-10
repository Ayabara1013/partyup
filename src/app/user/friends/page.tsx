'use client'

import '@/styles/user.scss';
import type {FormEvent} from "react";
import {useCallback, useEffect, useState} from "react";
import toast from "react-hot-toast";
import Link from "next/link";
import {useAuthManager} from "@/app/(context)/authContext";
import Avatar from "@/components/ui/avatar";
import {dirHref} from "@/lib/routing/directoy";
import {FRIEND_REQUEST_MAX, supabaseFriends} from "@/lib/supabase/db/friends";
import type {FriendLists, Person} from "@/lib/supabase/db/friends";
import {USER_NAME_MAX, USER_NAME_RE, USER_NAME_RULE} from "@/lib/util/userName";

// Which list someone is in, for their buttons
type Kind = `toYou` | `friend` | `sent` | `blocked`;

// Friends (fableUpdates2 task 96): add someone by their name, answer the requests sent to you, and see your friends,
// the requests you sent and the people you blocked. Friends are mutual: a request, then an accept. The database's
// functions check every change (blocks both ways, at most 50 requests waiting from one person, what's already there)
// and refuse in words.
export default function FriendsPage() {
    const {user, friendsVersion} = useAuthManager();
    const userId = user?.id;
    // The lists as last read, with whose they are, so another account's are never shown
    const [loaded, setLoaded] = useState<{ userId: string, lists: FriendLists } | null>(null);
    const lists = loaded && loaded.userId === userId ? loaded.lists : null;
    const [loads, setLoads] = useState(0);
    const reload = useCallback(() => setLoads((n) => n + 1), []);

    // Your lists, again after each change and with each friend notification; a failed read keeps what was there
    useEffect(() => {
        if (!userId) return;
        let current = true;
        void supabaseFriends.get.lists(userId).then((found) => {
            if (current && found) setLoaded({userId, lists: found});
        });
        return () => {
            current = false;
        };
    }, [userId, loads, friendsVersion]);

    if (!userId) return null; // signed out: the auth context sends you to the login page

    return (
        <div className="account-page" data-page="friends">
            <section className="panel friends">
                <header className="panel__bar">
                    <div className="panel__title">
                        <span className="panel__name">Friends</span>
                    </div>
                </header>
                <div className="panel__body">
                    <p className="panel__hint">
                        Add someone by their name, or from their card in a game you share. You&apos;re friends once
                        they accept.
                    </p>
                    <AddFriend onSent={reload}/>
                    {lists === null
                        ? <p className="panel__hint">Your friends haven&apos;t loaded.</p>
                        : <>
                            {lists.toYou.length > 0 &&
                              <FriendList title={`Requests to you (${lists.toYou.length})`} people={lists.toYou}
                                          kind="toYou" onChange={reload}/>}
                            <FriendList title={`Your friends (${lists.friends.length})`} people={lists.friends}
                                        kind="friend" empty="None yet." onChange={reload}/>
                            <FriendList title={`Requests you sent (${lists.sent.length} / ${FRIEND_REQUEST_MAX})`}
                                        people={lists.sent} kind="sent" empty="None waiting for an answer."
                                        onChange={reload}/>
                            {lists.blocked.length > 0 &&
                              <FriendList title={`Blocked (${lists.blocked.length})`} people={lists.blocked}
                                          kind="blocked" onChange={reload}/>}
                        </>}
                </div>
            </section>
        </div>
    );
}

// Asking someone by their name: the name rule checked here first, then who has it (any capitals); request_friend
// checks the rest (yourself, blocks, a request already there, your limit) and refuses in words
function AddFriend({onSent}: { onSent: () => void }) {
    const [name, setName] = useState(``);
    const [sending, setSending] = useState(false);

    const send = async (e: FormEvent) => {
        e.preventDefault();
        if (sending) return;
        const trimmed = name.trim();
        if (!USER_NAME_RE.test(trimmed)) return void toast.error(`Names are ${USER_NAME_RULE}.`);
        setSending(true);
        const person = await supabaseFriends.get.byName(trimmed);
        const result = person ? await supabaseFriends.set.request(person.id) : null;
        setSending(false);
        if (person === null) return void toast.error(`No one is called ${trimmed}.`);
        if (!person || !result) return;
        toast.success(result === `accepted`
            ? `You and ${person.name} are now friends.`
            : `Friend request sent to ${person.name}.`);
        setName(``);
        onSent();
    };

    return (
        <form className="friends__add" onSubmit={send}>
            <label className="field">
                <span className="field__label">Add a friend</span>
                <input className="field__input" type="text" maxLength={USER_NAME_MAX} placeholder="Their name"
                       autoComplete="off" value={name} onChange={(e) => setName(e.target.value)}/>
            </label>
            <button type="submit" className="btn btn-primary btn-sm" disabled={sending}>
                {sending ? <span className="loading loading-spinner loading-xs"/> : `Send request`}
            </button>
        </form>
    );
}

// One list: its heading and its people, or a line when it has none
function FriendList({title, people, kind, empty, onChange}: {
    title: string, people: Person[], kind: Kind, empty?: string, onChange: () => void
}) {
    return (
        <section className="friends__section" aria-label={title}>
            <h2 className="friends__heading">{title}</h2>
            {people.length === 0
                ? <p className="panel__hint">{empty}</p>
                : <ul className="friends__list">
                    {people.map((person) =>
                        <PersonItem key={person.id} person={person} kind={kind} onChange={onChange}/>)}
                </ul>}
        </section>
    );
}

// One person: their picture and name, then their list's buttons. Remove and Block ask first, in place of the buttons.
function PersonItem({person, kind, onChange}: { person: Person, kind: Kind, onChange: () => void }) {
    const [asking, setAsking] = useState<`remove` | `block` | null>(null);
    const [busy, setBusy] = useState(false);
    const {id, name} = person;

    // One change; once it's done, its toast and the lists read again (a refusal is the database's toast)
    const run = async (change: () => Promise<boolean>, done: string) => {
        setBusy(true);
        const ok = await change();
        setBusy(false);
        if (!ok) return;
        setAsking(null);
        toast.success(done);
        onChange();
    };

    return (
        <li className="friends__person">
            <Avatar src={person.imageUrl} name={name} imageClassName="friends__avatar"
                    fallbackClassName="friends__avatar friends__avatar--fallback"/>
            <span className="friends__name">{name}</span>
            {asking === null &&
              <span className="friends__actions">
                  {kind === `toYou` && <>
                      <button type="button" className="btn btn-primary btn-xs" disabled={busy}
                              onClick={() => void run(() => supabaseFriends.set.answer(id, true),
                                  `You and ${name} are now friends.`)}>Accept</button>
                      <button type="button" className="btn btn-ghost btn-xs" disabled={busy}
                              onClick={() => void run(() => supabaseFriends.set.answer(id, false),
                                  `${name}'s request declined.`)}>Decline</button>
                  </>}
                  {/* Your conversation with them (fableUpdates2 task 97) */}
                  {kind === `friend` &&
                    <Link href={dirHref.messages.to(id)} className="btn btn-primary btn-xs">Message</Link>}
                  {kind === `friend` &&
                    <button type="button" className="btn btn-ghost btn-xs" disabled={busy}
                            onClick={() => setAsking(`remove`)}>Remove</button>}
                  {kind === `sent` &&
                    <button type="button" className="btn btn-ghost btn-xs" disabled={busy}
                            onClick={() => void run(() => supabaseFriends.set.remove(id),
                                `Request to ${name} taken back.`)}>Take back</button>}
                  {(kind === `toYou` || kind === `friend`) &&
                    <button type="button" className="btn btn-ghost btn-xs" disabled={busy}
                            onClick={() => setAsking(`block`)}>Block</button>}
                  {kind === `blocked` &&
                    <button type="button" className="btn btn-ghost btn-xs" disabled={busy}
                            onClick={() => void run(() => supabaseFriends.set.unblock(id),
                                `${name} unblocked.`)}>Unblock</button>}
              </span>}
            {asking &&
              <p className="friends__confirm">
                  {asking === `remove`
                      ? `Remove ${name} from your friends?`
                      : `Block ${name}? ${kind === `friend` ? `Your friendship ends` : `Their request is declined`}, `
                      + `and neither of you can send the other a friend request or a message. They aren't told.`}
                  <button type="button" className="btn btn-error btn-xs" disabled={busy}
                          onClick={() => void (asking === `remove`
                              ? run(() => supabaseFriends.set.remove(id), `${name} removed from your friends.`)
                              : run(() => supabaseFriends.set.block(id), `${name} blocked.`))}>
                      {asking === `remove` ? `Remove` : `Block`}
                  </button>
                  <button type="button" className="btn btn-ghost btn-xs" disabled={busy}
                          onClick={() => setAsking(null)}>Cancel</button>
              </p>}
        </li>
    );
}
