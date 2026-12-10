'use client';

import '@/styles/play/chatWindow.scss';
import '@/styles/messages.scss';
import {Suspense, useEffect, useRef, useState} from "react";
import {useRouter, useSearchParams} from "next/navigation";
import {dirHref} from "@/lib/routing/directoy";
import {supabaseDirectMessages} from "@/lib/supabase/db/directMessages";
import {useAuthManager} from "@/app/(context)/authContext";
import {useMessages} from "@/app/(context)/messagesContext";
import ConversationList from "@/app/messages/_components/conversationList";
import ConversationView from "@/app/messages/_components/conversationView";

// Direct messages (fableUpdates2 task 97): your conversations, and the one in the address (?c=<id>) beside them. On a
// narrow screen one at a time: the list, or the conversation with Back. "Message" on the Friends page and on a player
// card comes here as ?to=<user id>: the conversation with them is opened (made if new, when you may message them) and
// the address becomes its ?c=; a refusal shows its toast and the list. The messages' look comes from the chat's
// styles (chatWindow.scss: markdown, reactions, the link warning), as the Settings preview does.
export default function MessagesPage() {
    // useSearchParams needs a Suspense boundary around it
    return (
        <Suspense fallback={null}>
            <Messages/>
        </Suspense>
    );
}

function Messages() {
    const {user, profile} = useAuthManager();
    const {conversations, reload} = useMessages();
    const router = useRouter();
    const params = useSearchParams();
    const openId = params.get(`c`);
    const toUserId = openId ? null : params.get(`to`);
    const open = openId ? conversations?.find((c) => c.id === openId) : undefined;

    // A conversation opened just now (from a card or the Friends page) may not be in the list yet: read it once more,
    // and only then say it can't be found
    const askedFor = useRef<string | null>(null);
    const [readAgainFor, setReadAgainFor] = useState<string | null>(null);
    useEffect(() => {
        if (!openId || !conversations || open || askedFor.current === openId) return;
        askedFor.current = openId;
        void reload().then(() => setReadAgainFor(openId));
    }, [openId, conversations, open, reload]);

    // ?to=<user id>: once per person (the effect runs twice in development)
    const openedFor = useRef<string | null>(null);
    const userId = user?.id;
    useEffect(() => {
        if (!userId || !toUserId || openedFor.current === toUserId) return;
        openedFor.current = toUserId;
        void supabaseDirectMessages.set.open(toUserId).then((conversationId) => {
            router.replace(conversationId ? dirHref.messages.with(conversationId) : dirHref.messages.root);
        });
    }, [userId, toUserId, router]);

    if (!user) return null; // signed out: the auth context sends you to the login page

    return (
        <div className="messages-page" data-page="messages"
             data-showing={openId || toUserId ? `conversation` : `list`}>
            <section className="panel messages-page__list">
                <header className="panel__bar">
                    <div className="panel__title">
                        <span className="panel__name">Messages</span>
                    </div>
                </header>
                <div className="panel__body">
                    <ConversationList conversations={conversations} openId={openId} userId={user.id}/>
                </div>
            </section>
            <section className="panel messages-page__conversation">
                {open
                    ? <ConversationView key={open.id} conversation={open} userId={user.id}
                                        myName={profile?.name ?? ``} myImageUrl={profile?.imageUrl ?? null}/>
                    : <div className="panel__body">
                        <p className="panel__hint">
                            {toUserId
                                ? `Opening the conversation…`
                                : !openId
                                ? `Pick a conversation, or start one with "Message" on the Friends page or on someone's card in a game.`
                                : conversations && readAgainFor === openId
                                    ? `This conversation can't be found.`
                                    : `Loading the conversation…`}
                        </p>
                    </div>}
            </section>
        </div>
    );
}
