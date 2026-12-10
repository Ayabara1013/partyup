'use client';

import Link from "next/link";
import Avatar from "@/components/ui/avatar";
import {dirHref} from "@/lib/routing/directoy";
import {emotesToNames} from "@/lib/supabase/util/emotes";
import type {Conversation} from "@/lib/supabase/db/directMessages";

// When the newest message came: its time today, else its date
function when(time: string | null) {
    if (!time) return ``;
    const date = new Date(time);
    return date.toDateString() === new Date().toDateString()
        ? date.toLocaleTimeString([], {hour: `numeric`, minute: `2-digit`})
        : date.toLocaleDateString();
}

// The newest message on one line: "You: " before yours, custom emotes as :name:
function preview(conversation: Conversation, userId: string) {
    if (!conversation.lastMessageAt) return `No messages yet.`;
    if (conversation.lastDeleted) return `Message deleted.`;
    // The database gives the first 120 characters: an emote or mention cut off at the end is left out
    const text = emotesToNames(conversation.lastBody ?? ``).replace(/<[:@][^>]*$/, ``).replace(/\s+/g, ` `).trim();
    return conversation.lastSenderId === userId ? `You: ${text}` : text;
}

// Your conversations, newest first (fableUpdates2 task 97): the other person's picture and name, when the newest message
// came, a line of it, and how many of theirs you haven't read. One with no messages shows only while it's open (the
// person who opened it from a card or the Friends page; the other person sees it once a message comes).
export default function ConversationList({conversations, openId, userId}: {
    conversations: Conversation[] | null, openId: string | null, userId: string,
}) {
    if (conversations === null) return <p className="panel__hint">Your conversations haven&apos;t loaded.</p>;
    const shown = conversations.filter((c) => c.lastMessageAt || c.id === openId);
    if (shown.length === 0) {
        return (
            <p className="panel__hint">
                No conversations yet. Start one with &quot;Message&quot; on the Friends page or on someone&apos;s card in a
                game.
            </p>
        );
    }

    return (
        <ul className="messages-list">
            {shown.map((conversation) => {
                const name = conversation.otherName ?? `A former user`;
                const open = conversation.id === openId;
                return (
                    <li key={conversation.id}>
                        <Link href={dirHref.messages.with(conversation.id)} aria-current={open ? `page` : undefined}
                              className={`messages-list__item ${open ? `messages-list__item--open` : ``}`}>
                            <Avatar src={conversation.otherImageUrl} name={name} imageClassName="messages-list__avatar"
                                    fallbackClassName="messages-list__avatar messages-list__avatar--fallback"/>
                            <span className="messages-list__text">
                                <span className="messages-list__top">
                                    <span className="messages-list__name">{name}</span>
                                    <span className="messages-list__time">{when(conversation.lastMessageAt)}</span>
                                </span>
                                <span className="messages-list__preview">{preview(conversation, userId)}</span>
                            </span>
                            {conversation.unread > 0 &&
                              <span className="messages-list__unread badge badge-primary badge-sm"
                                    aria-label={`${conversation.unread} unread`}>
                                  {conversation.unread > 99 ? `99+` : conversation.unread}
                              </span>}
                        </Link>
                    </li>
                );
            })}
        </ul>
    );
}
