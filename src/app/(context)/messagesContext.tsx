'use client';

import {createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState} from "react";
import toast from "react-hot-toast";
import {useAuthManager} from "@/app/(context)/authContext";
import {supabaseDirectMessages} from "@/lib/supabase/db/directMessages";
import type {Conversation} from "@/lib/supabase/db/directMessages";

// Direct messages on every page (fableUpdates2 task 97): your conversations with their unread counts (the nav bar's
// count, the Messages page's list), read when you sign in and again each time one of your conversation_members rows
// changes (a message arriving, a new conversation, your reading one), a message in one is edited or deleted (the
// preview, an unread count), and after the channel comes back. A message from
// someone shows a toast unless its conversation is open on screen (the Messages page says which, setViewing).
type MessagesContextType = {
    conversations: Conversation[] | null; // null until the first read (signed out, or it failed)
    unread: number; // messages from others you haven't read, in every conversation
    reload: () => Promise<void>;
    setViewing: (conversationId: string | null) => void;
};

const MessagesContext = createContext<MessagesContextType>({
    conversations: null,
    unread: 0,
    reload: async () => {},
    setViewing: () => {},
});

export function MessagesProvider({children}: { children: ReactNode }) {
    const {user} = useAuthManager();
    const userId = user?.id ?? null;
    // The list as last read, with whose it is, so another account signing in never sees the last one's
    const [read, setRead] = useState<{ userId: string, list: Conversation[] } | null>(null);
    const request = useRef(0);
    const viewing = useRef<string | null>(null);
    // Each conversation's unread count as last read, to tell when one goes up; null until the first read (no toasts
    // for what was already there)
    const known = useRef<Map<string, number> | null>(null);

    // A read's answer: dropped when a newer read started since (`id`), or on an error (what was there stays). A
    // conversation whose unread count went up shows a toast, unless it's open on screen.
    const apply = useCallback((id: number, forUserId: string, list: Conversation[] | null) => {
        if (id !== request.current || !list) return;
        const before = known.current;
        if (before) {
            for (const conversation of list) {
                const onScreen = viewing.current === conversation.id && document.visibilityState === `visible`;
                if (conversation.unread > (before.get(conversation.id) ?? 0) && !onScreen) {
                    toast(`New message from ${conversation.otherName ?? `someone`}.`);
                }
            }
        }
        known.current = new Map(list.map((conversation) => [conversation.id, conversation.unread]));
        setRead({userId: forUserId, list});
    }, []);

    const reload = useCallback(async () => {
        if (!userId) return;
        const id = ++request.current;
        apply(id, userId, await supabaseDirectMessages.get.conversations());
    }, [userId, apply]);

    // Read when you sign in, then on each change to your member rows or edit or delete in your conversations (live.mine).
    // Signing out or in as someone else starts over (no toasts for what the first read finds); a read started before
    // that is dropped.
    useEffect(() => {
        known.current = null;
        if (!userId) return;
        let active = true;
        const read = () => {
            const id = ++request.current;
            void supabaseDirectMessages.get.conversations().then((list) => {
                if (active) apply(id, userId, list);
            });
        };
        read();
        const live = supabaseDirectMessages.live.mine(userId, read);
        return () => {
            active = false;
            live.close();
        };
    }, [userId, apply]);

    const setViewing = useCallback((conversationId: string | null) => {
        viewing.current = conversationId;
    }, []);

    const conversations = read && read.userId === userId ? read.list : null;
    const unread = useMemo(() => (conversations ?? []).reduce((sum, c) => sum + c.unread, 0), [conversations]);
    const value = useMemo(() => ({conversations, unread, reload, setViewing}),
        [conversations, unread, reload, setViewing]);

    return <MessagesContext.Provider value={value}>{children}</MessagesContext.Provider>;
}

export const useMessages = () => useContext(MessagesContext);
