import type {FormEvent} from "react";
import {useEffect, useId, useState} from "react";
import toast from "react-hot-toast";
import {type ApplyKind, type RosterEntry, supabaseCharacter} from "@/lib/supabase/db/character";
import {findAuthor} from "@/app/play/[gameId]/_components/chat/message/messageUtil";

type ApplyRollFormProps = {
    resultId: string;
    gameId: string;
    game: Parameters<typeof findAuthor>[0]; // for the players' names
    total: number | null; // the result's total: the amount it starts with
    totals: string;       // its totals by type, shown under the amount ("Slashing: 7, Fire: 3")
    onDone: () => void;   // applied: the popup closes
};

// The most the database applies at once (apply_to_character)
const MAX_AMOUNT = 9999;

// The GM's "Apply" on a dice result in Canon or Turn (fableUpdates2 task 84), in the app's popup: a living character,
// Damage or Healing, and the amount (the result's total to start with). The characters are read when it opens, so the
// hit points shown are as they are now. The database takes the amount off (temporary hit points first, not below 0) or
// adds it (up to the maximum) and writes a note replying to the result; refused, the reason shows in a toast.
export default function ApplyRollForm({resultId, gameId, game, total, totals, onDone}: ApplyRollFormProps) {
    const [roster, setRoster] = useState<RosterEntry[] | null>(null); // null while loading
    const [characterId, setCharacterId] = useState(``);
    const [kind, setKind] = useState<ApplyKind>(`damage`);
    const [amount, setAmount] = useState(total !== null && total > 0 ? String(total) : ``);
    const [working, setWorking] = useState(false);
    const kindName = useId();

    useEffect(() => {
        let live = true;
        supabaseCharacter.get.roster(gameId)
            .then((read) => {
                if (live) setRoster(read);
            })
            .catch((error: unknown) => { // thrown (offline): no characters to pick
                console.error(`Could not load the characters.`, error);
                if (live) setRoster([]);
            });
        return () => {
            live = false;
        };
    }, [gameId]);

    // The seated players' living characters, with their player's name
    const characters = (roster ?? []).flatMap((entry) => entry.character
        ? [{...entry.character, player: findAuthor(game, entry.userId)?.name ?? ``}] : []);

    const apply = async (e: FormEvent) => {
        e.preventDefault();
        const value = Number(amount);
        if (!characterId) return void toast.error(`Pick a character.`);
        if (!Number.isInteger(value) || value < 1 || value > MAX_AMOUNT) {
            return void toast.error(`Apply between 1 and 9,999.`);
        }
        setWorking(true);
        const done = await supabaseCharacter.set.applyRoll(resultId, characterId, value, kind);
        setWorking(false);
        if (!done) return;
        const name = characters.find((c) => c.id === characterId)?.name ?? `The character`;
        const {before, after} = done;
        const temporary = before.temporary !== after.temporary
            ? ` (temporary ${before.temporary} → ${after.temporary})` : ``;
        toast.success(`${name}: ${before.current} → ${after.current} hit points${temporary}.`);
        onDone();
    };

    if (roster === null) return <div className="apply-roll__loading"><span className="loading loading-spinner"/></div>;

    return (
        <form className="apply-roll" onSubmit={apply}>
            <label className="field">
                <span className="field__label">Character</span>
                <select className="select select-bordered select-sm" value={characterId}
                        disabled={working || characters.length === 0} onChange={(e) => setCharacterId(e.target.value)}>
                    <option value="">{characters.length ? `Pick a character` : `No characters yet`}</option>
                    {characters.map((c) => {
                        const hp = c.hitPoints;
                        const hpText = hp
                            ? ` · ${hp.current} / ${hp.maximum} HP${hp.temporary > 0 ? ` +${hp.temporary}` : ``}` : ``;
                        return <option key={c.id} value={c.id}>
                            {c.player ? `${c.name} (${c.player})` : c.name}{hpText}
                        </option>;
                    })}
                </select>
            </label>
            <fieldset className="apply-roll__kinds" disabled={working}>
                <legend className="field__label">Apply as</legend>
                {([[`damage`, `Damage`], [`healing`, `Healing`]] as const).map(([value, label]) =>
                    <label key={value} className="apply-roll__kind">
                        <input type="radio" className="radio radio-sm" name={kindName} value={value}
                               checked={kind === value} onChange={() => setKind(value)}/>
                        {label}
                    </label>)}
            </fieldset>
            <label className="field">
                <span className="field__label">Amount</span>
                <input className="field__input" type="number" min={1} max={MAX_AMOUNT} value={amount}
                       disabled={working} onChange={(e) => setAmount(e.target.value)}/>
                {totals && <span className="apply-roll__totals">Rolled: {totals}</span>}
            </label>
            <div className="apply-roll__actions">
                <button type="submit" className="btn btn-primary btn-sm" disabled={working || !characterId}>
                    {working ? <span className="loading loading-spinner loading-xs"/> : `Apply`}
                </button>
            </div>
        </form>
    );
}
