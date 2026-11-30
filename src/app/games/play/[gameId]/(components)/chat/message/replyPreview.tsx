import ChatMessageRenderer from "@/app/games/play/[gameId]/(components)/chat/message/chatMessageRenderer";
import Avatar from "@/components/ui/avatar";
import {authorName, findAuthor, formatDiscordTime, gameMembers, previewText} from "@/app/games/play/[gameId]/(components)/chat/message/messageUtil";

// The line at the top of a message that answers another: the original's avatar, name and text (all of it in the popup
// on hover), or "Original message was deleted"; a click jumps to the original
export default function ReplyPreview({replied, game, onJump}: { replied?: any, game: any, onJump: (messageId: string) => void }) {
    if (!replied || replied.deleted) {
        return <div className="reply reply--missing">Original message was deleted</div>;
    }

    const name = authorName(replied, game);
    const avatarUrl = replied.system ? null : findAuthor(game, replied.playerId)?.imageUrl;
    const created = replied.createdAt ? formatDiscordTime(new Date(replied.createdAt)) : ``;

    // Through the chat window, which draws earlier rows first when the original isn't drawn
    const jumpToOriginal = () => onJump(replied.id);

    return (
        <div className="reply" onClick={jumpToOriginal}>
            <Avatar src={avatarUrl} name={name} imageClassName="reply__avatar" fallbackClassName="reply__avatar reply__avatar--fallback"/>
            <span className="reply__name">{name}</span>
            <span className="reply__text">{previewText(replied, game)}</span>

            <div className="reply__popup">
                <div className="msg__header">
                    <span className="msg__name">{name}</span>
                    <time className="msg__time">{created}</time>
                </div>
                <div className="msg__body">
                    <ChatMessageRenderer messageText={replied.messageText} players={gameMembers(game)}/>
                </div>
            </div>
        </div>
    );
}
