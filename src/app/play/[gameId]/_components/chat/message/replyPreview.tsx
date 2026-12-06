import type {MouseEvent} from "react";
import ChatMessageRenderer from "@/app/play/[gameId]/_components/chat/message/chatMessageRenderer";
import Avatar from "@/components/ui/avatar";
import {authorName, findAuthor, formatDiscordTime, gameMembers, previewText} from "@/app/play/[gameId]/_components/chat/message/messageUtil";
import MessageEmbeds from "@/app/play/[gameId]/_components/chat/message/messageEmbeds";
import {isLinkOnly, mediaLinks} from "@/lib/util/links";

// The line at the top of a message that answers another: the original's avatar, name and text (all of it in the popup
// on hover), or "Original message was deleted"; a click jumps to the original
export default function ReplyPreview({replied, game, onJump}: { replied?: any, game: any, onJump: (messageId: string) => void }) {
    if (!replied || replied.deleted) {
        return <div className="reply reply--missing">Original message was deleted</div>;
    }

    const name = authorName(replied, game);
    const avatarUrl = replied.system ? null : findAuthor(game, replied.playerId)?.imageUrl;
    const created = replied.createdAt ? formatDiscordTime(new Date(replied.createdAt)) : ``;

    // Through the chat window, which draws earlier rows first when the original isn't drawn. Not for a click on a link or
    // a picture in the hover box (task 67): that one opens the link.
    const jumpToOriginal = (event: MouseEvent<HTMLDivElement>) => {
        if (event.target instanceof Element && event.target.closest(`a`)) return;
        onJump(replied.id);
    };

    // Its pictures (task 67): the first in the line, all of them small in the popup. No sound players there: the popup
    // hides when the mouse leaves, and a sound would play on with nothing to stop it, so a sound stays a link.
    const text = replied.messageText ?? ``;
    const media = mediaLinks(text);
    const thumb = media.find((m) => m.kind === `picture`)?.url;
    const linkOnly = isLinkOnly(text) && media[0]?.kind === `picture`;

    return (
        <div className="reply" onClick={jumpToOriginal}>
            <Avatar src={avatarUrl} name={name} imageClassName="reply__avatar" fallbackClassName="reply__avatar reply__avatar--fallback"/>
            <span className="reply__name">{name}</span>
            {/* The original's first picture, one line tall (task 67); a click on it jumps, as on the rest of the line */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {thumb && <img className="reply__thumb" src={thumb} alt="" loading="lazy" decoding="async"
                           referrerPolicy="no-referrer"/>}
            <span className="reply__text">{previewText(replied, game)}</span>

            <div className="reply__popup">
                <div className="msg__header">
                    <span className="msg__name">{name}</span>
                    <time className="msg__time">{created}</time>
                </div>
                <div className="msg__body">
                    {!linkOnly && <ChatMessageRenderer messageText={replied.messageText} players={gameMembers(game)}/>}
                </div>
                <MessageEmbeds text={text} small linkOnly={linkOnly} sounds={false}/>
            </div>
        </div>
    );
}
