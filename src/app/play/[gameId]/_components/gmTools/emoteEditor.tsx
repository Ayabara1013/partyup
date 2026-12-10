import {useMemo, useState} from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import {supabaseEmotes} from "@/lib/supabase/db/emotes";
import {supabaseEmoteSets} from "@/lib/supabase/db/emoteSets";
import type {EmoteSet} from "@/lib/supabase/db/emoteSets";
import {EMOTE_MAX, SET_EMOTE_MAX} from "@/lib/supabase/util/emotes";
import {dirHref} from "@/lib/routing/directoy";
import EmoteListEditor from "@/components/ui/emoteListEditor";
import {useAuthManager} from "@/app/(context)/authContext";
import {useGameEmotes} from "@/app/play/[gameId]/_components/emotesContext";
import GmOptionDialog from "@/app/play/[gameId]/_components/gmTools/gmOptionDialog";

// GM Tools' "Emotes" (fableUpdates2 task 69): the game's custom emotes, which every member can send (the picker, the
// ":" list, a typed :name:) and react with. The GM adds one with a name and a picture, renames it or deletes it
// (emoteListEditor.tsx); the database functions add_emote, rename_emote and delete_emote check the GM, the name and
// the limit again; the bucket checks the picture.
// Task 95: under them, your own emote set (made on Your Emotes) with a switch to turn it on in this game, where its
// emotes are then everyone's too (set_game_emote_set). The count on the button is the game's own.
export default function EmoteEditor({gameId}: { gameId: string }) {
    const {list, sets, loaded, reload} = useGameEmotes();
    const own = useMemo(() => list.filter((emote) => !emote.set), [list]);
    const userId = useAuthManager().user?.id;
    // Your sets, read each time the dialog opens (a set made or changed on Your Emotes meanwhile); undefined until the
    // first read comes back, null after a failed one
    const [mine, setMine] = useState<EmoteSet[] | null | undefined>(undefined);
    const readMine = () => {
        if (userId) void supabaseEmoteSets.get.mine(userId).then(setMine);
    };

    return (
        <GmOptionDialog name="Emotes" count={loaded ? `${own.length} / ${EMOTE_MAX}` : `…`} className="gm-emotes"
                        onOpen={readMine}>
            <EmoteListEditor block="gm-emotes" emotes={own} max={EMOTE_MAX} loaded={loaded}
                             empty="None yet. An emote added here can be sent and used as a reaction by everyone in the game."
                             full={`This game has ${EMOTE_MAX} emotes, the most it can have.`}
                             add={(name, file) => supabaseEmotes.set.add(gameId, name, file)}
                             rename={(emote, name) => supabaseEmotes.set.rename(emote.id, name)}
                             remove={(emote) => supabaseEmotes.set.remove(emote.id)}
                             onChange={reload}/>
            <YourSets gameId={gameId} mine={mine} onIds={sets.map((set) => set.id)} known={loaded} onChange={reload}/>
        </GmOptionDialog>
    );
}

// Your emote sets (task 95), each with a switch for this game: on, its emotes are everyone's here; off, they go (old
// messages show their :name:, as a deleted emote's). Saved at once; the switch shows the value being saved until the
// game's list comes back with it (a failed save goes back), as GM Tools' Files switch. known: the game's sets have
// loaded (until then the switches wait, so none shows off when it's on). mine: undefined while your sets are read.
function YourSets({gameId, mine, onIds, known, onChange}: {
    gameId: string, mine: EmoteSet[] | null | undefined, onIds: string[], known: boolean, onChange: () => void,
}) {
    const [saving, setSaving] = useState(false);
    const [pending, setPending] = useState<{ id: string, on: boolean } | null>(null);
    if (pending && !saving && onIds.includes(pending.id) === pending.on) setPending(null); // the list caught up

    const turn = async (set: EmoteSet, on: boolean) => {
        setSaving(true);
        setPending({id: set.id, on});
        const ok = await supabaseEmoteSets.set.turn(gameId, set.id, on);
        setSaving(false);
        if (!ok) return setPending(null);
        toast.success(on ? `${set.name} is on in this game.` : `${set.name} is off in this game.`);
        onChange();
    };

    return (
        <div className="gm-emotes__sets">
            <h2 className="gm-emotes__heading">Your emote set</h2>
            {mine === undefined
                ? null
                : mine === null
                ? <p className="panel__hint">Your sets haven&apos;t loaded.</p>
                : mine.length === 0
                    ? <p className="panel__hint">
                        You have none yet. On <Link href={dirHref.user.emotes} target="_blank" rel="noreferrer">Your
                        Emotes</Link> you can make a set of up to {SET_EMOTE_MAX} emotes and turn it on in any game you
                        run.
                    </p>
                    : mine.map((set) =>
                        <label key={set.id} className="gm-switch gm-emotes__set">
                            <span>{set.name} ({set.emotes.length} {set.emotes.length === 1 ? `emote` : `emotes`})</span>
                            <input type="checkbox" className="toggle toggle-primary toggle-sm" disabled={saving || !known}
                                   checked={pending?.id === set.id ? pending.on : onIds.includes(set.id)}
                                   onChange={(e) => void turn(set, e.target.checked)}/>
                        </label>)}
        </div>
    );
}
