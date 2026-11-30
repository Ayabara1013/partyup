'use client';

import {useEffect, useState} from "react";
import toast from "react-hot-toast";
import {useAuthManager} from "@/app/(context)/authContext";
import {supabaseAccount} from "@/lib/supabase/db/account";
import {BASE_COLOURS, tintOf} from "@/lib/assets/classColours";

type ChatColourPickerProps = {
    onSaved?: () => void; // after a successful save (the play page's popup closes, fableUpdates2 task 40)
};

// The signed-in user's chat colour (fableUpdates2 task 22): the five base colours, any colour, or none, a sample
// message, then Save. It tints their messages in every game, for everyone; saving reloads the game lists, which carry
// everyone's colours. Used by the Settings page and the play page's Your Colour popup (task 40).
export default function ChatColourPicker({onSaved}: ChatColourPickerProps) {
    const {user, updateGames} = useAuthManager();
    const userId = user?.id;
    const [saved, setSaved] = useState<string | null | undefined>(undefined); // undefined while loading
    const [colour, setColour] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!userId) return;
        let live = true;
        supabaseAccount.get.profile(userId).then((profile) => {
            if (!live) return;
            setSaved(profile?.chatColor ?? null);
            setColour(profile?.chatColor ?? null);
        });
        return () => {
            live = false;
        };
    }, [userId]);

    const save = async () => {
        if (!userId || saving) return;
        setSaving(true);
        const ok = await supabaseAccount.set.chatColor(userId, colour);
        setSaving(false);
        if (!ok) return;
        setSaved(colour);
        toast.success(colour ? `Colour saved.` : `Colour removed.`);
        void updateGames();
        onSaved?.();
    };

    if (saved === undefined) return <span className="loading loading-spinner loading-sm"/>;

    return (
        <div className="colour-picker">
            <div className="colour-picker__row">
                {BASE_COLOURS.map((c) =>
                    <button key={c.value} type="button" title={c.name} aria-label={c.name}
                            aria-pressed={colour?.toLowerCase() === c.value}
                            className={`colour-picker__swatch ${colour?.toLowerCase() === c.value ? `colour-picker__swatch--chosen` : ``}`}
                            style={{backgroundColor: c.value}} onClick={() => setColour(c.value)}/>)}
                <input type="color" aria-label="Any colour" title="Any colour" className="colour-picker__any"
                       value={colour ?? `#888888`} onChange={(e) => setColour(e.target.value)}/>
                <button type="button" className="btn btn-ghost btn-sm" disabled={colour === null}
                        onClick={() => setColour(null)}>No colour</button>
            </div>
            {/* A message as the chat draws it: the tint over the chat's background */}
            <div className="colour-picker__sample">
                <div className="colour-picker__sample-msg" style={{backgroundColor: colour ? tintOf(colour) : undefined}}>
                    <span className="colour-picker__sample-name">You</span>
                    <p>This is how your messages look.</p>
                </div>
            </div>
            <div>
                <button type="button" className="btn btn-primary btn-sm" disabled={saving || colour === saved} onClick={save}>
                    {saving ? <span className="loading loading-spinner loading-xs"/> : `Save`}
                </button>
            </div>
        </div>
    );
}
