import {KeyboardEvent, useState} from "react";
import toast from "react-hot-toast";
import {supabaseInGame} from "@/lib/supabase/db/inGame";
import {mentionsToNames, namesToMentions} from "@/app/play/[gameId]/_components/chat/message/messageUtil";
import {emotesForEditing, namesToEmotes} from "@/lib/supabase/util/emotes";
import {useGameEmotes} from "@/app/play/[gameId]/_components/emotesContext";
import {filesForEditing, labelsToFiles} from "@/lib/supabase/util/messageFiles";
import {codeTags, playerPromptRefusal, readPrompt} from "@/lib/assets/rollPrompts";

type MessageEditorProps = {
    message: any;
    game: any;
    onClose: () => void;
};

// Inline Discord-style editor for a chat message: Enter saves, Shift+Enter adds a line, Escape cancels.
export default function ChatMessageEditor({message, game, onClose}: MessageEditorProps) {
    // Show mentions as @Name and custom emotes as :name: while editing (task 69); they're turned back into <@id> and
    // emotes on save: the message's own (a renamed one under its new name, a deleted one as it was), then a newly typed
    // :name: of the game's. Saving the draft unchanged changes nothing. Uploaded files show as "[picture 1]", "[sound 1]"
    // ... and go back to their tokens on save (fableUpdates2 task 71); one taken out leaves the message (the file stays).
    const {list: emotes, byId} = useGameEmotes();
    const [start] = useState(() => {
        const withEmotes = emotesForEditing(mentionsToNames(message.messageText ?? ``, game), byId);
        const withFiles = filesForEditing(withEmotes.shown);
        return {shown: withFiles.shown, kept: withEmotes.kept, files: withFiles.kept};
    });
    const initial = start.shown;
    const [draft, setDraft] = useState(initial);

    const save = async () => {
        if (draft === initial) return onClose();
        const text = labelsToFiles(namesToEmotes(namesToMentions(draft.trim(), game), emotes, start.kept), start.files);
        // A player's prompt (fableUpdates2 task 85) gets the chat box's refusals, so an edit never quietly turns its card
        // into plain text; the editor stays open. The words decide it, so the code's tags do (codeTags).
        const prompt = message.playerId !== game.gmUid && text ? readPrompt(text, message.createdAt, codeTags(game.system)) : null;
        const refusal = prompt && playerPromptRefusal(prompt, message.playerId, game.gmUid);
        if (refusal) return void toast.error(refusal);
        if (text && text !== message.messageText) {
            if (!await supabaseInGame.edit.message.text(message.id, text)) return;
        }
        onClose();
    }

    const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === `Enter` && !e.shiftKey) {
            e.preventDefault();
            save();
        } else if (e.key === `Escape`) {
            onClose();
        }
    }

    return (
        <div className="msg__editor">
            <textarea className="textarea textarea-bordered textarea-sm msg__editor-input"
                      value={draft} autoFocus rows={Math.min(6, draft.split(`\n`).length)}
                      onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown}/>
            <div className="msg__editor-hint">
                escape to <button className="link" onClick={onClose}>cancel</button>
                {` • `}enter to <button className="link" onClick={save}>save</button>
            </div>
        </div>
    );
}
