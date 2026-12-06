import type {MouseEvent} from "react";
import {useContextMenuSetter} from "@/app/(context)/contextMenuContext";
import {menuPositionStyle} from "@/components/ui/menuPosition";
import {summarizeDiceLog} from "@/lib/supabase/util/diceLog";
import {supabaseInGame} from "@/lib/supabase/db/inGame";
import RollMenu from "@/app/play/[gameId]/_components/chat/message/rollMenu";
import StoryTagMenu, {StoryMenuInfo} from "@/app/play/[gameId]/_components/chat/message/storyTagMenu";
import ReactionMenu, {ReactItem} from "@/app/play/[gameId]/_components/chat/message/reactionMenu";
import {useGameEmotes} from "@/app/play/[gameId]/_components/emotesContext";
import type {TagSet} from "@/lib/assets/rollPrompts";
import type {CachedMessage} from "@/lib/util/localStorage";
import {usePromptDialog} from "@/app/play/[gameId]/_components/gmTools/promptDialog";
import type {ChatMessageProps} from "@/app/play/[gameId]/_components/chat/message/chatMessage";
import type {PlayerPermission} from "@/lib/supabase/db/character";
import {findEntries} from "@/lib/supabase/util/libraryCards";

export type MessageMenuProps = {
    message: ChatMessageProps[`message`];
    game: ChatMessageProps[`game`];
    userId: string | undefined;
    channelName: string;
    canTalk: boolean;
    storyMenu?: StoryMenuInfo | null;
    tags?: TagSet;
    onReply: ChatMessageProps[`onReply`];
    onEdit: () => void; // "Edit Message": the row shows its editor
    results?: CachedMessage[]; // a roll's attached results: unpinning the roll unpins them too (task 43)
    permissions?: PlayerPermission[]; // what the GM let you do (task 55): delete, pin, canon; none for most players
};

// A message's right-click menu (moved out of ChatMessage unchanged in fableUpdates2 task 43, so a roll's row and its
// attached result's panel each open the menu of their own message)
export function useMessageMenu({
    message, game, userId, channelName, canTalk, storyMenu, tags, onReply, onEdit, results, permissions,
}: MessageMenuProps) {
    const setContextMenu = useContextMenuSetter();
    const openPrompt = usePromptDialog();
    // The game's custom emotes for "React" (task 69): the menu is drawn at the app's root, outside the play page's
    // emotes, so they go to it as a prop
    const {list: emotes} = useGameEmotes();

    const channels: string[] = Array.isArray(message.channel) ? message.channel : [message.channel];
    const isGm = game.gmUid === userId;
    const isCanon = channels.includes(`canon`);
    const isAuthor = !message.system && !!userId && message.playerId === userId;
    // The GM may do all of it; a player the GM gave a permission (task 55) uses it on any message but the GM's own (the
    // GM's dice results included), the same rule the database's column rules apply
    const isGmMessage = message.playerId === game.gmUid;
    const may = (permission: PlayerPermission) => isGm || (!isGmMessage && !!permissions?.includes(permission));

    const toggleCanon = async () => {
        const next = isCanon ? channels.filter((c) => c !== `canon`) : [...channels, `canon`];
        await supabaseInGame.edit.message.channel(message.id, next);
    }
    const toggleLock = async () => {
        await supabaseInGame.edit.message.locked(message.id, !message.locked);
    }
    const togglePin = async () => {
        // Unpinning a roll also unpins its pinned results (task 43): the pinned list shows them on the roll's card, so
        // they would otherwise come back as cards of their own
        if (message.isPinned) {
            for (const result of results ?? []) {
                if (result.isPinned && !result.deleted) void supabaseInGame.edit.message.pinned(result.id, false);
            }
        }
        await supabaseInGame.edit.message.pinned(message.id, !message.isPinned);
    }
    const deleteMessage = async () => {
        await supabaseInGame.edit.message.delete(message.id, true);
    }
    const restoreMessage = async () => {
        await supabaseInGame.edit.message.delete(message.id, false);
    }

    return (e: MouseEvent<HTMLElement>) => {
        e.preventDefault();
        // Your copy while sending or not sent is not in the database yet, so nothing can be done to it (no menu)
        if (message.sendState) return;
        const style = menuPositionStyle(e.clientX, e.clientY);
        const item = (key: string, label: string, onClick: () => void) =>
            <li className="btn btn-ghost btn-sm" onClick={onClick} key={key}>{label}</li>;

        // Only the GM sees a deleted message (with "Show deleted messages" on), and can only restore it
        if (message.deleted) {
            if (isGm) setContextMenu({style, options: [item(`restore`, `Restore Message`, restoreMessage)], clicked: true});
            return;
        }

        // Removing canon from a message that is only in canon would leave it in no channel
        const canToggleCanon = may(`canon`) && (channelName === `turn`
            || (channelName === `canon` && channels.some((c) => c !== `canon`)));
        const canReply = canTalk && (channelName === `turn` || channelName === `open`);

        // "React" first, for every member on every message they can see (fableUpdates2 task 60): reacting isn't
        // posting, so the talking stick, the Open mute and Canon don't limit it
        const options = [<ReactItem key="react"/>];
        // System messages only get canon toggle, pin and delete
        if (!message.system && canReply) options.push(item(`reply`, `Reply`, () => onReply(message)));
        // Not a message holding a library card (task 73): its editor would show the card's raw token
        if (isAuthor && !message.locked && findEntries(message.messageText ?? ``).length === 0) {
            options.push(item(`edit`, `Edit Message`, onEdit));
        }
        // The GM's prompt dialog with the message's player set (task 34); right-clicking the avatar opens this menu too
        const player = isGm && !message.system && message.playerId !== game.gmUid
            ? (game.players ?? []).find((p: { id: string, name: string }) => p.id === message.playerId) : null;
        if (player && tags) {
            options.push(item(`ask`, `Ask ${player.name} for a roll`, () => openPrompt(game, tags,
                {mention: `<@${player.id}>`, preview: `@${player.name}`, label: player.name, stickTo: player.id})));
        }
        if (canToggleCanon) options.push(item(`canon`, isCanon ? `Remove from Canon` : `Add to Canon`, toggleCanon));
        // GM and system messages are never locked, so only player messages get the option
        if (isGm && !message.system && message.playerId !== game.gmUid) {
            options.push(item(`lock`, message.locked ? `Unlock Message` : `Lock Message`, toggleLock));
        }
        // Pinning a dice result also pins its /roll message (database trigger chat_message_pin_original)
        if (may(`pin`)) {
            options.push(item(`pin`, message.isPinned ? `Unpin Message` : `Pin Message`, togglePin));
        }
        if (may(`delete`)) options.push(item(`delete`, `Delete Message`, deleteMessage));
        // The GM's menu on a dice result has a second step (Modify roll), and while tagging is on every GM menu has
        // "Change tag" (fableUpdates2 task 19; on a dice result inside RollMenu). A new key per right-click makes every
        // opening start at the first level. ReactionMenu around it all opens the picker step from "React" (task 60).
        const dice = summarizeDiceLog(message.log);
        const isRollResult = !!message.system && !!dice && !dice.error;
        const story = isGm ? storyMenu : null;
        setContextMenu({
            style, clicked: true,
            options: <ReactionMenu key={e.timeStamp} messageId={message.id} reactions={message.reactions} userId={userId}
                                   emotes={emotes}>
                {isGm && isRollResult
                    ? <RollMenu key={e.timeStamp} items={options} messageId={message.id} log={message.log}
                                story={story ? {tags: message.tags, info: story} : null}/>
                    : story
                        ? <StoryTagMenu key={e.timeStamp} items={options} messageId={message.id} tags={message.tags} story={story}/>
                        : options}
            </ReactionMenu>,
        });
    };
}
