import {KeyboardEvent, useState} from "react";
import {supabaseInGame} from "@/lib/supabase/db/inGame";
import {mentionsToNames, namesToMentions} from "@/app/play/[gameId]/_components/chat/message/messageUtil";
import {emotesForEditing, namesToEmotes} from "@/lib/supabase/util/emotes";
import {useGameEmotes} from "@/app/play/[gameId]/_components/emotesContext";

type MessageEditorProps = {
    message: any;
    game: any;
    onClose: () => void;
};

// Inline Discord-style editor for a chat message: Enter saves, Shift+Enter adds a line, Escape cancels.
export default function ChatMessageEditor({message, game, onClose}: MessageEditorProps) {
    // Show mentions as @Name and custom emotes as :name: while editing (task 69); they're turned back into <@id> and
    // emotes on save: the message's own (a renamed one under its new name, a deleted one as it was), then a newly typed
    // :name: of the game's. Saving the draft unchanged changes nothing.
    const {list: emotes, byId} = useGameEmotes();
    const [start] = useState(() => emotesForEditing(mentionsToNames(message.messageText ?? ``, game), byId));
    const initial = start.shown;
    const [draft, setDraft] = useState(initial);

    const save = async () => {
        if (draft === initial) return onClose();
        const text = namesToEmotes(namesToMentions(draft.trim(), game), emotes, start.kept);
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
