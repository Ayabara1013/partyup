import {useEffect, useMemo, useRef, useState} from "react";
import {createdMs} from "@/lib/supabase/util/msgArrayManipulation";
import type {CachedMessage, ChatChannel} from "@/lib/util/localStorage";
import toast from "react-hot-toast";
import {DAY, forcedRollCommand, PromptState} from "@/lib/assets/rollPrompts";
import {supabaseInGame} from "@/lib/supabase/db/inGame";

// The GM's browser rolls for players (fableUpdates2 task 31): a forced prompt only this long after it was sent (an
// older "/prompt!" line was a plain message before this task and must not start rolling), with a short random wait
// before each roll so that a second GM tab sees the first one's roll
const FORCED_FRESH_MS = 5 * 60_000;
const ROLL_WAIT_MIN_MS = 500;
const ROLL_WAIT_MAX_MS = 2500;

// visibleTo: `[]` for a secret prompt's roll, so it and its result are the GM's only (task 32)
type PromptRoll = { promptId: string, playerId: string, formula: string, channel: ChatChannel, visibleTo: string[] | null };

// The rolls the GM's browser makes for players (fableUpdates2 task 31), in the chat a prompt is answered in (Turn for a
// prompt in Turn or Canon, Open for one in Open), so the three chat windows don't all roll. For each asked, seated player
// without an answer: a forced prompt is rolled at once (only while fresh), an on_timeout=auto prompt once its time is
// up (whenever the GM's page sees that, so late if the GM was away). Each roll is "/roll <formula> as <@player>" in
// reply to the prompt (the edge function rolls it with the player's character); once per tab, one at a time, after a
// short random wait and a fresh look at the answers. An on_timeout=gm prompt whose time runs out while the page is open
// gets one toast. Open prompts are never rolled for (nobody is asked), nor passive checks (nothing to roll, task 32).
export function usePlayerRolls(
    enabled: boolean, name: ChatChannel, promptStates: Map<string, PromptState>,
    messagesById: Map<string, CachedMessage>, game: { id: string, gmUid: string, players?: { id: string, name: string }[] }
) {
    const [now, setNow] = useState(() => Date.now());
    const [openedAt] = useState(() => Date.now());
    const rolled = useRef(new Set<string>()); // "<prompt id>:<player id>", rolled (or tried) from this tab
    const told = useRef(new Set<string>());   // on_timeout=gm prompts already toasted
    const queue = useRef<Promise<void>>(Promise.resolve());
    const latest = useRef(promptStates);
    const active = useRef(true);
    useEffect(() => {
        latest.current = promptStates;
    }, [promptStates]);
    useEffect(() => {
        active.current = true;
        return () => {
            active.current = false;
        };
    }, []);

    const {due, alerts, next} = useMemo(() => {
        const due: PromptRoll[] = [];
        const alerts: { promptId: string, text: string }[] = [];
        let next = Infinity; // the next time limit this chat waits for
        if (!enabled) return {due, alerts, next};
        const players = game.players ?? [];
        const seated = new Set(players.map((player) => player.id));
        for (const [id, state] of promptStates) {
            const m = messagesById.get(id);
            const prompt = state.prompt;
            if (!m || `verb` in prompt || prompt.passive || state.open || m.deleted || m.sendState) continue;
            const channel: ChatChannel = m.channel.includes(`open`) ? `open` : `turn`;
            if (channel !== name || !m.channel.includes(channel)) continue;
            const missing = state.asked.filter((playerId) => seated.has(playerId) && !state.answers.has(playerId));
            if (missing.length === 0) continue;
            const over = prompt.deadline !== null && now >= prompt.deadline;
            if ((prompt.forced && now - createdMs(m) < FORCED_FRESH_MS) || (over && prompt.onTimeout === `auto`)) {
                const visibleTo = prompt.visibility === `secret` ? [] : null;
                for (const playerId of missing) due.push({promptId: id, playerId, formula: prompt.formula, channel, visibleTo});
            } else if (over && prompt.onTimeout === `gm` && prompt.deadline! >= openedAt) {
                const names = missing.map((playerId) => players.find((p) => p.id === playerId)?.name ?? `a player`);
                alerts.push({promptId: id, text: `Time's up: ${prompt.label} for ${names.join(`, `)}`});
            } else if (!over && prompt.deadline !== null && prompt.onTimeout !== `skip`) {
                next = Math.min(next, prompt.deadline);
            }
        }
        return {due, alerts, next};
    }, [enabled, name, promptStates, messagesById, game.players, now, openedAt]);

    useEffect(() => {
        for (const roll of due) {
            const key = `${roll.promptId}:${roll.playerId}`;
            if (rolled.current.has(key)) continue;
            rolled.current.add(key);
            queue.current = queue.current.then(async () => {
                const wait = ROLL_WAIT_MIN_MS + Math.random() * (ROLL_WAIT_MAX_MS - ROLL_WAIT_MIN_MS);
                await new Promise((resolve) => setTimeout(resolve, wait));
                // Gone (left the page, the prompt deleted) or answered meanwhile (another tab, the player): nothing
                if (!active.current || (latest.current.get(roll.promptId)?.answers.has(roll.playerId) ?? true)) return;
                await supabaseInGame.set.addMessage(game.id, forcedRollCommand(roll.formula, roll.playerId), game.gmUid,
                    roll.channel, null, roll.promptId, undefined, null, roll.visibleTo);
            });
        }
    }, [due, game.id, game.gmUid]);

    useEffect(() => {
        for (const alert of alerts) {
            if (told.current.has(alert.promptId)) continue;
            told.current.add(alert.promptId);
            toast(alert.text);
        }
    }, [alerts]);

    // Wakes at the next time limit (a long one: at most a day ahead, then again)
    useEffect(() => {
        if (next === Infinity) return;
        const timer = setTimeout(() => setNow(Date.now()), Math.min(Math.max(0, next - Date.now()) + 250, DAY));
        return () => clearTimeout(timer);
    }, [next]);
}
