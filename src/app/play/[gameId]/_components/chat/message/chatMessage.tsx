import {CSSProperties, memo, ReactNode, useMemo, useState} from "react";
import ChatMessageRenderer from "@/app/play/[gameId]/_components/chat/message/chatMessageRenderer";
import {PlayerCardTrigger} from "@/app/play/[gameId]/_components/player/playerCard";
import ChatMessageEditor from "@/app/play/[gameId]/_components/chat/message/chatMessageEditor";
import Avatar from "@/components/ui/avatar";
import type {StoryMenuInfo} from "@/app/play/[gameId]/_components/chat/message/storyTagMenu";
import {authorName, findAuthor, formatDiscordTime, gameMembers, isBigEmoteText, marksShown, mentionToken, visibilityLabel} from "@/app/play/[gameId]/_components/chat/message/messageUtil";
import {useGameEmotes} from "@/app/play/[gameId]/_components/emotesContext";
import MessageEmbeds from "@/app/play/[gameId]/_components/chat/message/messageEmbeds";
import {isLinkOnly} from "@/lib/util/links";
import {findEntries, withoutEntries} from "@/lib/supabase/util/libraryCards";
import {LibraryCards} from "@/app/play/[gameId]/_components/libraryCards";
import type {Prompt, PromptState, TagSet} from "@/lib/assets/rollPrompts";
import type {CachedMessage} from "@/lib/util/localStorage";
import type {PlayerPermission} from "@/lib/supabase/db/character";
import {useMessageMenu} from "@/app/play/[gameId]/_components/chat/message/messageMenu";
import {AttachedResult, DiceLines} from "@/app/play/[gameId]/_components/chat/message/rollResult";
import ReplyPreview from "@/app/play/[gameId]/_components/chat/message/replyPreview";
import ReactionChips from "@/app/play/[gameId]/_components/chat/message/reactionChips";
import RollPromptCard from "@/app/play/[gameId]/_components/chat/message/prompt/rollPromptCard";
import PassivePromptCard from "@/app/play/[gameId]/_components/chat/message/prompt/passivePromptCard";
import TalkPromptCard from "@/app/play/[gameId]/_components/chat/message/prompt/talkPromptCard";
import type {PromptCardProps} from "@/app/play/[gameId]/_components/chat/message/prompt/promptCardParts";

export type ChatMessageProps = {
    message: any;
    header: boolean;
    game: any;
    userId: string | undefined;
    channelName: string;
    canTalk: boolean;
    promptState?: PromptState; // a prompt (the GM's, or a player's, task 85): whom it asks and their answers
                               // (chatWindow.tsx); drawn as its card
    repliedMessage?: any;
    onReply: (message: any) => void;
    onJump: (messageId: string) => void; // the chat window's scroll-to-message (draws earlier rows if needed)
    onRetry: (message: CachedMessage) => void; // "Retry" on your own copy marked "Not sent" (useGameMessages.ts)
    onDiscard: (id: string) => void;           // "Discard" on it
    storyTag?: string;                // the message's act or book and chapter as the game's way shows them (task 19)
    storyMenu?: StoryMenuInfo | null; // the GM's "Change tag", while tagging is on (storyTagMenu.tsx)
    tags?: TagSet;                    // the game's tags, for the GM's "Ask <name> for a roll" (promptDialog.tsx, task 34)
    results?: CachedMessage[];        // a /roll message's dice results, drawn inside its row (task 43, attachedResults.ts)
    permissions?: PlayerPermission[]; // what the GM let you do (task 55): the menu's Delete, Pin and Canon (messageMenu.tsx)
};

// Rows from the database get a new updated_at on every change (trigger-owned), so id + updatedAt
// is enough to tell whether a message changed, even though the page re-creates message objects.
const sameMessage = (a: any, b: any) =>
    a === b || (!!a && !!b && a.id === b.id && a.updatedAt === b.updatedAt);

// A roll's attached results (task 43): the same ones in the same order, each unchanged; none and an empty list are alike
const sameResults = (a?: CachedMessage[], b?: CachedMessage[]) =>
    a === b || ((a?.length ?? 0) === (b?.length ?? 0) && (a ?? []).every((m, i) => sameMessage(m, b?.[i])));

const propsEqual = (prev: ChatMessageProps, next: ChatMessageProps) =>
    prev.header === next.header
    && prev.game === next.game
    && prev.userId === next.userId
    && prev.channelName === next.channelName
    && prev.canTalk === next.canTalk
    // A prompt's text follows the message (compared below); the key covers whom it asks and their answers
    && prev.promptState?.key === next.promptState?.key
    && prev.onReply === next.onReply
    && prev.onJump === next.onJump
    && prev.onRetry === next.onRetry
    && prev.onDiscard === next.onDiscard
    && prev.storyTag === next.storyTag
    && prev.storyMenu === next.storyMenu
    && prev.tags === next.tags
    && prev.permissions === next.permissions
    // Your own copy going from sending to "Not sent" keeps its id and updatedAt
    && prev.message?.sendState === next.message?.sendState
    && sameMessage(prev.message, next.message)
    && sameMessage(prev.repliedMessage, next.repliedMessage)
    && sameResults(prev.results, next.results);

export const ChatMessage = memo(function ChatMessage(
    {message, header, game, userId, channelName, canTalk, promptState, repliedMessage, onReply, onJump, onRetry, onDiscard, storyTag, storyMenu, tags, results, permissions}: ChatMessageProps
) {
    const channels: string[] = Array.isArray(message.channel) ? message.channel : [message.channel];
    const author = findAuthor(game, message.playerId);
    const name = authorName(message, game);
    // A GM message that reads as a prompt (rollPrompts.ts: a roll, a reply or a choice) is drawn as its card, in a row
    // of its own; the chat window read it and whom it asks (promptState)
    const prompt = promptState?.prompt ?? null;
    // Highlighted for you: a message that mentions you, or a prompt that asks you (also through @party or @all)
    const isMentioned = !message.system && !!userId
        && (!!message.messageText?.includes(mentionToken(userId)) || !!promptState?.asked.includes(userId));

    const members = useMemo(() => gameMembers(game), [game]);
    const {created, shortTime, fullTime} = useMemo(() => {
        const created = message.createdAt ? new Date(message.createdAt) : null;
        return {
            created,
            shortTime: created ? created.toLocaleTimeString([], {hour: `numeric`, minute: `2-digit`}) : ``,
            fullTime: created ? formatDiscordTime(created) : ``,
        };
    }, [message.createdAt]);
    // A time tooltip, with the message's act or book and chapter as a second line (fableUpdates2 task 19)
    const timeTitle = (time: string) => [time, storyTag].filter(Boolean).join(`\n`);
    const avatarUrl = message.system ? null : author?.imageUrl;
    // Whose player card the avatar and the name open: nobody's on a dice result
    const authorId: string | null = message.system ? null : message.playerId;
    // The author's chat colour (fableUpdates2 task 22) tints their message rows; never a dice result
    const tint: string | null = !message.system && author?.chatColor ? author.chatColor : null;

    const isGm = game.gmUid === userId;
    const isAuthor = !message.system && !!userId && message.playerId === userId;
    // A row only some members read (visible_to, fableUpdates2 task 32): "GM ONLY" when no player reads it; a library
    // card shown to chosen players (task 73) reads "Shown to Anna, Tony" for the GM, and has no label for its players;
    // a player's prompt hidden from the GM and its replies (task 88) read "Hidden from the GM until …" for their
    // players until then. Prompt cards show it in their first line.
    const visibility = visibilityLabel(message, game, isGm);
    const gmOnlyTag = visibility
        ? <span className={`msg__tag ${visibility.gmOnly ? `msg__tag--gm-only` : `msg__tag--shown`}`}>{visibility.text}</span>
        : null;
    // What a theme can tell apart on a row (fableUpdates2/design/css-classes.md): present (empty) when true,
    // absent otherwise. All of it follows the message (id + updatedAt) and userId, which propsEqual compares.
    const rowData = {
        [`data-system`]: message.system ? `` : undefined,
        [`data-own`]: isAuthor ? `` : undefined,
        [`data-pinned`]: message.isPinned ? `` : undefined,
        [`data-locked`]: message.locked ? `` : undefined,
        [`data-deleted`]: message.deleted ? `` : undefined,
        [`data-author`]: message.system ? undefined : message.playerId,
    };

    const [editing, setEditing] = useState(false);
    const openMessageMenu = useMessageMenu({
        message, game, userId, channelName, canTalk, storyMenu, tags, onReply, onEdit: () => setEditing(true), results,
        permissions,
    });

    // Your own message before the database has it (fableUpdates2 task 23): dimmed while it sends (msg--pending),
    // marked when it wasn't sent (msg--failed); SendStatus draws the words and buttons. Only you see it.
    const sendState: `pending` | `failed` | undefined = message.sendState;
    const sendClass = sendState ? `msg--${sendState}` : ``;
    const sendStatus = <SendStatus message={message} onRetry={onRetry} onDiscard={onDiscard}/>;
    // The message's reactions (fableUpdates2 task 60): the last thing in its row, under its text, dice lines and
    // attached results (task 74); under a prompt's card. They follow the message (a reaction bumps updatedAt, which
    // propsEqual compares).
    const reactionChips = <ReactionChips messageId={message.id} reactions={message.reactions} game={game} userId={userId}
                                         disabled={!!message.deleted}/>;

    // A prompt is not wrapped as a message: no avatar and no header with the GM's name and the time (the time is in
    // the card's tooltip). The row keeps the message's menu, highlight, deleted look and jump target; the message after
    // it shows its header (chatWindow.tsx).
    if (prompt) {
        return (
            <div className={`msg msg--prompt ${isMentioned ? `msg--mention` : ``} ${message.deleted ? `msg--deleted` : ``} ${sendClass}`}
                 onContextMenu={openMessageMenu} data-msg-id={message.id} {...rowData}>
                {message.replyTo && <ReplyPreview replied={repliedMessage} game={game} onJump={onJump}/>}
                {editing
                    ? <ChatMessageEditor message={message} game={game} onClose={() => setEditing(false)}/>
                    : <PromptCard prompt={prompt} state={promptState!} messageId={message.id} channels={channels} game={game}
                                  userId={userId} isGm={isGm} canTalk={canTalk} gmOnly={gmOnlyTag}
                                  edited={!!message.editedAt} deleted={!!message.deleted}
                                  sentAt={timeTitle(created?.toLocaleString() ?? ``)} onAnswer={() => onReply(message)}/>}
                {reactionChips}
                {sendStatus}
            </div>
        );
    }

    return (
        <div className={`msg ${header ? `msg--header` : ``} ${tint ? `msg--tinted` : ``} ${isMentioned ? `msg--mention` : ``} ${message.deleted ? `msg--deleted` : ``} ${sendClass}`}
             style={tint ? {[`--msg-tint`]: tint} as CSSProperties : undefined}
             onContextMenu={openMessageMenu} data-msg-id={message.id} {...rowData}>
            {message.replyTo && <ReplyPreview replied={repliedMessage} game={game} onJump={onJump}/>}
            <MessageGutter header={header} authorId={authorId} system={!!message.system} name={name} avatarUrl={avatarUrl}
                           time={shortTime} timeTitle={timeTitle(fullTime)}/>
            <div className="msg__content">
                {header &&
                  <MessageHeader authorId={authorId} system={!!message.system} name={name} time={fullTime}
                                 timeTitle={timeTitle(created?.toLocaleString() ?? ``)}/>}
                {editing
                    ? <ChatMessageEditor message={message} game={game} onClose={() => setEditing(false)}/>
                    : <MessageBody message={message} members={members} gmOnly={gmOnlyTag}/>}
                <DiceLines log={message.log}/>
                {/* A /roll message's dice results, each a panel inside this row (fableUpdates2 task 43) */}
                {results?.map((result) =>
                    <AttachedResult key={result.id} result={result} game={game} userId={userId} channelName={channelName}
                                    canTalk={canTalk} storyMenu={storyMenu} tags={tags} onReply={onReply}
                                    permissions={permissions}/>)}
                {reactionChips}
                {sendStatus}
            </div>
        </div>
    )
}, propsEqual);

// The row's left column: on a row with a header, the author's avatar (it opens their player card; a dice result's is the
// system avatar); otherwise the time, shown on hover
function MessageGutter({header, authorId, system, name, avatarUrl, time, timeTitle}: {
    header: boolean, authorId: string | null, system: boolean, name: string, avatarUrl?: string | null, time: string,
    timeTitle: string,
}) {
    return (
        <div className="msg__gutter">
            {header
                ? <PlayerCardTrigger userId={authorId} className="msg__avatar-trigger">
                    <Avatar src={avatarUrl} name={name} imageClassName="msg__avatar"
                            fallbackClassName={system ? `msg__avatar msg__avatar--fallback msg__avatar--system` : `msg__avatar msg__avatar--fallback`}/>
                </PlayerCardTrigger>
                : <time className="msg__hover-time" title={timeTitle}>{time}</time>
            }
        </div>
    );
}

// The first row of a run: the author's name (it opens their player card), SYSTEM on a dice result, and the time
function MessageHeader({authorId, system, name, time, timeTitle}: {
    authorId: string | null, system: boolean, name: string, time: string, timeTitle: string,
}) {
    return (
        <div className="msg__header">
            <PlayerCardTrigger userId={authorId} className="msg__name">{name}</PlayerCardTrigger>
            {system && <span className="msg__tag">SYSTEM</span>}
            <time className="msg__time" title={timeTitle}>{time}</time>
        </div>
    );
}

// The message's text, then "(edited)", the lock, DELETED and GM ONLY (or "Shown to …") when they apply; under it, its
// pictures and sounds, then its library cards (task 73)
function MessageBody({message, members, gmOnly}: {
    message: ChatMessageProps[`message`], members: ReturnType<typeof gameMembers>, gmOnly: ReactNode,
}) {
    // Only one to five emotes: drawn at three times the size (task 66). A custom emote the game no longer has counts as
    // text once the game's emotes have loaded.
    const {byId, loaded} = useGameEmotes();
    const text = message.messageText ?? ``;
    const big = !message.deleted && isBigEmoteText(text, loaded ? (id) => byId.has(id) : undefined);
    // Only library cards (task 73): no text line. Otherwise, without its cards, only a link to a picture or a sound:
    // only the picture or player (task 67)
    const rest = withoutEntries(text);
    const cardsOnly = rest.trim() === `` && findEntries(text).length > 0;
    const linkOnly = !cardsOnly && isLinkOnly(rest);
    // A /roll message is drawn without markdown (task 72)
    const plain = !marksShown(message);
    return (
        <>
            <div className={`msg__body ${big ? `msg__body--emoji` : ``}`}>
                {!linkOnly && !cardsOnly && <ChatMessageRenderer messageText={message.messageText} players={members} plain={plain}/>}
                {message.editedAt && <span className="msg__edited">(edited)</span>}
                {message.locked && <span className="msg__locked" title="Locked">🔒</span>}
                {message.deleted && <span className="msg__tag msg__tag--deleted">DELETED</span>}
                {gmOnly}
            </div>
            {/* Outside .msg__body, whose last div is drawn inline so "(edited)" follows the text */}
            <MessageEmbeds text={text} linkOnly={linkOnly} plain={plain}/>
            <LibraryCards text={text}/>
        </>
    );
}

// Your own message before the database has it (fableUpdates2 task 23): "Sending…", or "Not sent" with Retry and
// Discard; nothing once it is in
function SendStatus({message, onRetry, onDiscard}: Pick<ChatMessageProps, `message` | `onRetry` | `onDiscard`>) {
    if (message.sendState === `pending`) return <div className="msg__send-status">Sending…</div>;
    if (message.sendState !== `failed`) return null;
    return (
        <div className="msg__send-status msg__send-status--failed">
            <span>Not sent</span>
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => onRetry(message)}>Retry</button>
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => onDiscard(message.id)}>Discard</button>
        </div>
    );
}

// A prompt's card (prompt/): a reply or a choice (a talk prompt has a verb), a passive check, or a roll
function PromptCard({prompt, onAnswer, ...card}: PromptCardProps & { prompt: Prompt, onAnswer: () => void }) {
    if (`verb` in prompt) return <TalkPromptCard prompt={prompt} onAnswer={onAnswer} {...card}/>;
    return prompt.passive ? <PassivePromptCard prompt={prompt} {...card}/> : <RollPromptCard prompt={prompt} {...card}/>;
}
