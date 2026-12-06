import {useRef} from "react";
import type {MouseEvent} from "react";
import {HoverPopup, useHoverPopup} from "@/app/(context)/hoverPopupContext";
import ChatMessageRenderer from "@/app/play/[gameId]/_components/chat/message/chatMessageRenderer";
import Avatar from "@/components/ui/avatar";
import {authorName, findAuthor, formatDiscordTime, gameMembers, marksShown, previewText} from "@/app/play/[gameId]/_components/chat/message/messageUtil";
import MessageEmbeds from "@/app/play/[gameId]/_components/chat/message/messageEmbeds";
import {isLinkOnly, mediaLinks} from "@/lib/util/links";
import type {MediaLink} from "@/lib/util/links";
import {useFileAddress} from "@/app/play/[gameId]/_components/messageFiles";
import {findFiles} from "@/lib/supabase/util/messageFiles";
import markdownParser from "@/components/slatejs/util/markdownParser";

type ReplyPreviewProps = { replied?: any, game: any, onJump: (messageId: string) => void };

// The line at the top of a message that answers another: the original's avatar, name and text (all of it in the popup
// on hover), or "Original message was deleted"; a click jumps to the original
export default function ReplyPreview({replied, game, onJump}: ReplyPreviewProps) {
    if (!replied || replied.deleted) {
        return <div className="reply reply--missing">Original message was deleted</div>;
    }
    return <RepliedLine replied={replied} game={game} onJump={onJump}/>;
}

// The popup is drawn over the page while the mouse is on the line or the popup (hoverPopupContext.tsx; fableUpdates2
// task 71, at the owner's word: inside the chat it added scrolling to the messages at the bottom of a window), below
// the line or above it where there's more room
function RepliedLine({replied, game, onJump}: ReplyPreviewProps) {
    const line = useRef<HTMLDivElement>(null);
    const popup = useHoverPopup();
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
    // hides when the mouse leaves, and a sound would play on with nothing to stop it, so a sound stays a link. Not those in
    // code or a spoiler, and a /roll message or a dice result drawn without markdown (task 72).
    const text = replied.messageText ?? ``;
    const plain = !marksShown(replied);
    const media = mediaLinks(plain ? text : markdownParser.shownText(text));
    const thumb = media.find((m) => m.kind === `picture`);
    const linkOnly = isLinkOnly(text) && media[0]?.kind === `picture`;
    // Only uploaded files, a sound first (task 71): their text has nothing to draw, so the popup says what they are
    const filesOnly = !linkOnly && isLinkOnly(text) && findFiles(text).length > 0;

    return (
        <div ref={line} className="reply" onClick={jumpToOriginal} onMouseEnter={popup.show} onMouseLeave={popup.hide}>
            <Avatar src={avatarUrl} name={name} imageClassName="reply__avatar" fallbackClassName="reply__avatar reply__avatar--fallback"/>
            <span className="reply__name">{name}</span>
            {/* The original's first picture, one line tall (task 67); a click on it jumps, as on the rest of the line */}
            {thumb && <ReplyThumb picture={thumb}/>}
            <span className="reply__text">{previewText(replied, game)}</span>

            {/* A click in it jumps too, as before (a portal's events reach the line) */}
            {popup.open &&
              <HoverPopup anchor={line} className="reply__popup" onClose={popup.close}>
                  <div className="msg__header">
                      <span className="msg__name">{name}</span>
                      <time className="msg__time">{created}</time>
                  </div>
                  <div className="msg__body">
                      {!linkOnly && (filesOnly
                          ? <span>{previewText(replied, game)}</span>
                          : <ChatMessageRenderer messageText={replied.messageText} players={gameMembers(game)} plain={plain}/>)}
                  </div>
                  <MessageEmbeds text={text} small linkOnly={linkOnly} sounds={false} plain={plain}/>
              </HoverPopup>}
        </div>
    );
}

// The line's picture: a linked one by its address, an uploaded one (task 71) by the address messageFiles.tsx gets
function ReplyThumb({picture}: { picture: MediaLink }) {
    return picture.file ? <FileThumb rel={picture.url}/> : <Thumb src={picture.url}/>;
}

function FileThumb({rel}: { rel: string }) {
    const {url} = useFileAddress(rel);
    return url ? <Thumb src={url}/> : null;
}

function Thumb({src}: { src: string }) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className="reply__thumb" src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"/>;
}
