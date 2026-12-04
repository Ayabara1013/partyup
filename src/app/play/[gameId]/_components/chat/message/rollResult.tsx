import {type MouseEvent, type ReactNode, useMemo} from "react";
import ChatMessageRenderer from "@/app/play/[gameId]/_components/chat/message/chatMessageRenderer";
import {gameMembers} from "@/app/play/[gameId]/_components/chat/message/messageUtil";
import {type MessageMenuProps, useMessageMenu} from "@/app/play/[gameId]/_components/chat/message/messageMenu";
import type {ChatMessageProps} from "@/app/play/[gameId]/_components/chat/message/chatMessage";
import {summarizeDiceLog} from "@/lib/supabase/util/diceLog";
import ReactionChips from "@/app/play/[gameId]/_components/chat/message/reactionChips";
import type {CachedMessage} from "@/lib/util/localStorage";

// A dice result as a panel inside its /roll message's row, and on a pinned roll's card (fableUpdates2 task 43): the
// result's text and tags, then its dice lines or the error, as its own row showed them. In the chat it carries the
// result's id (a jump to the result flashes it) and opens the result's own menu.
export function ResultPanel({result, game, id, onContextMenu, children}: {
    result: CachedMessage, game: ChatMessageProps[`game`], id?: string, onContextMenu?: (e: MouseEvent<HTMLElement>) => void,
    children?: ReactNode, // drawn last: the chat's reactions (fableUpdates2 task 60), never on a pinned card
}) {
    const members = useMemo(() => gameMembers(game), [game]);
    return (
        <div className="roll-result" onContextMenu={onContextMenu} data-msg-id={id}
             data-pinned={result.isPinned ? `` : undefined} data-deleted={result.deleted ? `` : undefined}>
            <div className="roll-result__text">
                <ChatMessageRenderer messageText={result.messageText} players={members}/>
                {result.editedAt && <span className="msg__edited">(edited)</span>}
                {result.deleted && <span className="msg__tag msg__tag--deleted">DELETED</span>}
                {/* A blind or secret roll's result (visible_to, task 32): only the GM has it */}
                {Array.isArray(result.visibleTo) && <span className="msg__tag msg__tag--gm-only">GM ONLY</span>}
            </div>
            <DiceLines log={result.log}/>
            {children}
        </div>
    );
}

// An attached result in the chat: its panel, whose right-click opens the result's menu instead of the roll's, with the
// result's own reactions under its dice lines (fableUpdates2 task 60)
export function AttachedResult({result, ...menu}: Omit<MessageMenuProps, `message` | `onEdit`> & { result: CachedMessage }) {
    const openMenu = useMessageMenu({...menu, message: result, onEdit: () => {}});
    return (
        <ResultPanel result={result} game={menu.game} id={result.id} onContextMenu={(e) => {
            e.stopPropagation(); // the roll's row would open its own menu
            openMenu(e);
        }}>
            <ReactionChips messageId={result.id} reactions={result.reactions} game={menu.game} userId={menu.userId}
                           disabled={!!result.deleted}/>
        </ResultPanel>
    );
}

// A message's dice lines and totals, or the error, as summarizeDiceLog reads its log; nothing without one. The row and
// ResultPanel both draw it (fableUpdates2 task 46: one copy instead of two).
export function DiceLines({log}: { log: CachedMessage[`log`] }) {
    const dice = useMemo(() => summarizeDiceLog(log), [log]);
    if (!dice) return null;
    return dice.error
        ? <div className="msg__dice msg__dice--error">{dice.error}</div>
        : <div className="msg__dice">
            {dice.lines.map((line, i) => <div key={i}>{line}</div>)}
            {dice.totals && <div className="msg__dice-totals">{dice.totals}</div>}
        </div>;
}
