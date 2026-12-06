import {type MouseEvent, type ReactNode, useMemo} from "react";
import ChatMessageRenderer from "@/app/play/[gameId]/_components/chat/message/chatMessageRenderer";
import {gameMembers} from "@/app/play/[gameId]/_components/chat/message/messageUtil";
import {type MessageMenuProps, useMessageMenu} from "@/app/play/[gameId]/_components/chat/message/messageMenu";
import type {ChatMessageProps} from "@/app/play/[gameId]/_components/chat/message/chatMessage";
import {summarizeDiceLog} from "@/lib/supabase/util/diceLog";
import ReactionChips from "@/app/play/[gameId]/_components/chat/message/reactionChips";
import ApplyRollForm from "@/app/play/[gameId]/_components/chat/message/applyRollForm";
import {usePopupModal} from "@/app/(context)/popupModalContext";
import {SUBTLE_BUTTON_XS} from "@/components/ui/buttonClasses";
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
                {/* Without markdown (task 72, decision 5) */}
                <ChatMessageRenderer messageText={result.messageText} players={members} plain/>
                {result.editedAt && <span className="msg__edited">(edited)</span>}
                {result.deleted && <span className="msg__tag msg__tag--deleted">DELETED</span>}
                {/* A blind or secret roll's result (visible_to, task 32): only the GM has it (an empty list); a player's
                    blind prompt's result, its prompter and the GM (a list, task 85; elsewhere a list is only a library
                    card's, task 73, never a result) */}
                {Array.isArray(result.visibleTo) && (result.visibleTo.length === 0
                    ? <span className="msg__tag msg__tag--gm-only">GM ONLY</span>
                    : <span className="msg__tag msg__tag--gm-only">HIDDEN</span>)}
            </div>
            <DiceLines log={result.log}/>
            {children}
        </div>
    );
}

// An attached result in the chat: its panel, whose right-click opens the result's menu instead of the roll's, with the
// result's own reactions under its dice lines (fableUpdates2 task 60). The GM's "Apply" (fableUpdates2 task 84), in
// Canon and Turn on a result that isn't deleted and has a total, opens the app's popup to take it off or add it to a
// character's hit points (applyRollForm.tsx); never on a pinned card (ResultPanel alone).
export function AttachedResult({result, ...menu}: Omit<MessageMenuProps, `message` | `onEdit`> & { result: CachedMessage }) {
    const openMenu = useMessageMenu({...menu, message: result, onEdit: () => {}});
    const {setTitle, setModalChildren, showModal, hideModal} = usePopupModal();
    const isGm = !!menu.userId && menu.game?.gmUid === menu.userId;
    const total = typeof result.log?.total === `number` && !result.log?.error ? result.log.total as number : null;
    const canApply = isGm && (menu.channelName === `canon` || menu.channelName === `turn`) && !result.deleted
        && total !== null;

    const openApply = () => {
        setTitle(`Apply roll`);
        // A new key each time: the form starts empty and reads the characters again
        const totals = summarizeDiceLog(result.log)?.totals ?? ``;
        setModalChildren(<ApplyRollForm key={`${result.id}-${Date.now()}`} resultId={result.id} gameId={menu.game.id}
                                        game={menu.game} total={total} totals={totals} onDone={hideModal}/>);
        showModal();
    };

    return (
        <ResultPanel result={result} game={menu.game} id={result.id} onContextMenu={(e) => {
            e.stopPropagation(); // the roll's row would open its own menu
            openMenu(e);
        }}>
            {canApply &&
              <button type="button" className={`${SUBTLE_BUTTON_XS} roll-result__apply`} aria-haspopup="dialog"
                      onClick={openApply}>Apply</button>}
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
