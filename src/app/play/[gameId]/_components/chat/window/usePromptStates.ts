import {useMemo} from "react";
import {createdMs} from "@/lib/supabase/util/msgArrayManipulation";
import type {CachedMessage} from "@/lib/util/localStorage";
import {
    askedPlayers, AttackRoll, CountedRoll, hiddenDcNote, isRollCommand, needsRoster, playerPromptRefusal, PromptReveal,
    PromptSeat, PromptState, readPrompt, rollAsPlayer, rollNumbers, rollOutcome, TagSet, weaponOfRoll
} from "@/lib/assets/rollPrompts";
import type {Prompt} from "@/lib/assets/rollPrompts";
import type {RosterEntry} from "@/lib/supabase/db/character";

// Each prompt's state for its card (whom it asks and the answers), read from every message of the game, and the GM's
// hidden-DC notes, which the chat leaves out (chatWindow.tsx). A prompt is the GM's, or a player's the GM allowed
// (fableUpdates2 task 85).
export function usePromptStates(
    messages: CachedMessage[], game: { gmUid: string, players?: { id: string }[] }, roster: RosterEntry[],
    userId: string | undefined, tags: TagSet
) {
    // The seats a prompt's target reads (rollPrompts.ts askedPlayers): every player with their current character.
    // rosterReady: the roster has loaded (a game with players has a roster row per seat); until then a prompt to
    // @party or @char:Name has no state, so it is drawn as a plain message.
    // myWeapons: the reader's weapon names, for an attack prompt without a weapon (fableUpdates2 task 37); null without a
    // character, undefined until the roster has loaded.
    // perceptions: each seated player's passive Perception, for a passive check (task 32); null without one.
    const {seats, rosterReady, myWeapons, perceptions} = useMemo(() => {
        const players: { id: string }[] = game.players ?? [];
        const perceptions = new Map<string, number | null>();
        const seats: PromptSeat[] = players.map((player) => {
            const character = roster.find((entry) => entry.userId === player.id)?.character;
            perceptions.set(player.id, character?.passivePerception ?? null);
            return {id: player.id, character: character ? {name: character.name, dead: character.dead} : null};
        });
        const rosterReady = players.length === 0 || roster.length > 0;
        const mine = roster.find((entry) => entry.userId === userId)?.character;
        return {seats, rosterReady, myWeapons: rosterReady ? mine?.weapons ?? null : undefined, perceptions};
    }, [game.players, roster, userId]);

    // Every GM prompt (rollPrompts.ts) as the chat shows it: whom it asks now and each answer in time (fableUpdates2
    // task 28). A roll: an asked player's /roll reply to it. A choice: their first reply to it that is one of the options.
    // A reply prompt (one player): any other message of theirs that replies to it or comes after it in Turn. A player's
    // first answer counts; an open prompt is claimed by the first seated player to answer. Never a deleted message, one
    // marked "Not sent" (your own, still sending, counts) or one sent after the time limit. Read from every message of
    // the game (oldest first), as the answer may be in another chat. A prompt whose target asks nobody it can read (a
    // @char: with no match) has no state: it is a plain message.
    // An attack prompt (task 37) also records each counted roll with its weapon, then that roll's result (the system
    // message replying to it; failed when its log has an error), then whether damage was rolled: the attacker's /roll,
    // or the GM's "/roll … as <@attacker>", replying to that result (not deleted, not "Not sent"), with no time limit.
    // Any other roll prompt (task 29) records each player's counted rolls: the first is their answer, and with repeat=
    // their further rolls join it, up to that many (in time, not deleted, not "Not sent"); each roll's result (the
    // first system message replying to it) gives its total, natural d20, error, and its outcome against the DC.
    // Task 32: a secret prompt or a passive check counts only on a GM-only row (visible_to; on a row everyone can read,
    // sent by older code or edited in, it is a plain message and nothing is rolled). A passive check asks no roll; an
    // open one lists every seated player, each with their passive value. The GM's note "dc=15" replying to a hidden_dc
    // prompt (GM-only, so only the GM's browser has it) gives that prompt its DC, and is left out of the chat (dcNotes;
    // shown once it is "Not sent", for its Retry). Outcomes are worked out after the whole chat is read, so the note's DC
    // applies to every roll.
    // Task 85: a player's prompt (the database lets only a player the GM allowed send one) is read like the GM's,
    // except one with what playerPromptRefusal names, which is a plain message; it never asks its prompter or the GM
    // (picked players who are only those: a plain message), and the prompter can't claim their own open prompt. Their
    // prompt message can still answer someone else's reply prompt.
    // Task 89: a prompt its sender revealed to everyone counts like a GM-only one (its rows are no longer GM-only): a
    // secret prompt or a passive check stays a card, and the GM's note still gives a hidden DC, now to every reader.
    // The reader's own prompts also get what their Reveal buttons need, read from the rows the database function
    // reveal_prompt would change: the prompt; its rolls (the GM's "as" ones too), or for a reply or choice prompt the
    // replies of players other than its sender and the GM; the dice results replying to those; an attack's damage rolls
    // replying to its results and their results; the GM's DC note on their own prompt. Any of them with a visible_to list
    // or a hiding time (deleted ones too, not your own copies still sending or not sent) is still hidden; the reader
    // has only rows they can read, as the function changes only those.
    const {promptStates, dcNotes} = useMemo(() => {
        const states = new Map<string, PromptState>();
        const dcNotes = new Set<string>();
        // The reader's own prompts' messages (task 89)
        const ownPrompts = new Map<string, CachedMessage>();
        const seated = new Set(seats.map((seat) => seat.id));
        const replyPrompts: { id: string, at: number }[] = [];
        // Attack rolls by their message id, and the same rolls by their result's id (task 37)
        const attackRolls = new Map<string, { roll: AttackRoll, playerId: string }>();
        const attackResults = new Map<string, { roll: AttackRoll, playerId: string }>();
        // Other counted rolls by their message id, with their prompt's state (task 29)
        const promptRolls = new Map<string, { roll: CountedRoll, state: PromptState }>();
        const inTime = (m: CachedMessage, deadline: number | null) => deadline === null || createdMs(m) <= deadline;
        // Whether the prompt asks this player: an open one only while nobody has claimed it, and only a seated player
        const mayAnswer = (state: PromptState, playerId: string) => state.open
            ? state.answers.size === 0 && seated.has(playerId) && playerId !== state.by
            : state.asked.includes(playerId);
        // Each returns whether the roll counted
        const answer = (state: PromptState, m: CachedMessage, value: string) => {
            const playerId = m.playerId;
            if (!inTime(m, state.prompt.deadline) || state.answers.has(playerId)) return false;
            if (!mayAnswer(state, playerId)) return false;
            state.answers.set(playerId, value);
            return true;
        };
        // The GM's roll for a player (task 31): counts also after the time limit, then marked late
        const forcedAnswer = (state: PromptState, m: CachedMessage, playerId: string) => {
            if (state.answers.has(playerId)) return false;
            if (!mayAnswer(state, playerId)) return false;
            state.answers.set(playerId, inTime(m, state.prompt.deadline) ? `forced` : `forced late`);
            return true;
        };
        // A counted roll on an attack prompt is that player's attack
        const countAttack = (state: PromptState, m: CachedMessage, playerId: string, forced: boolean) => {
            if (`verb` in state.prompt || !state.prompt.attack) return;
            const roll: AttackRoll = {weapon: weaponOfRoll(m.messageText), result: null, failed: false, forced, damage: false};
            (state.attacks ??= new Map()).set(playerId, roll);
            attackRolls.set(m.id, {roll, playerId});
        };
        // Any other roll prompt's counted roll joins that player's list (task 29)
        const countRoll = (state: PromptState, m: CachedMessage, playerId: string) => {
            if (`verb` in state.prompt || state.prompt.attack) return;
            const roll: CountedRoll = {result: null, total: null, natural: null, failed: false, outcome: null};
            const rolls = (state.rolls ??= new Map());
            rolls.set(playerId, [...(rolls.get(playerId) ?? []), roll]);
            promptRolls.set(m.id, {roll, state});
        };
        // A further roll of a player who has answered with a roll of their own, while repeat= allows it, in time
        // A prompt's state, by the GM or a player (task 85); false when it has none (a plain message)
        const addPrompt = (m: CachedMessage, prompt: Prompt): boolean => {
            const by = m.playerId;
            const byGm = by === game.gmUid;
            const passive = !(`verb` in prompt) && !!prompt.passive;
            if ((needsRoster(prompt.target) || passive) && !rosterReady) return false;
            const revealed: PromptReveal | null = (m.revealedTo === `gm` || m.revealedTo === `everyone`) && m.revealedAt
                ? {to: m.revealedTo, at: m.revealedAt} : null;
            if (!(`verb` in prompt) && (prompt.visibility === `secret` || passive) && !Array.isArray(m.visibleTo)
                && revealed?.to !== `everyone`) return false;
            const found = passive && prompt.target.kind === `open`
                ? {ids: seats.map((seat) => seat.id), open: false}
                : askedPlayers(prompt.target, byGm ? seats : seats.filter((seat) => seat.id !== by));
            if (!found) return false;
            const ids = byGm ? found.ids : found.ids.filter((id) => id !== by && id !== game.gmUid);
            if (!byGm && prompt.target.kind === `players` && ids.length === 0) return false;
            if (userId && by === userId && !m.sendState) ownPrompts.set(m.id, m);
            states.set(m.id, {
                prompt, by, asked: ids, open: found.open, answers: new Map(), key: ``, revealed,
                // An attack without a weapon: the reader picks from their own (task 37)
                ...(!(`verb` in prompt) && prompt.attack && prompt.attack.weapon === null ? {weapons: myWeapons} : {}),
                // A passive check's values (task 32): only Perception has one
                ...(passive ? {
                    passives: new Map(ids.map((id) => [id,
                        !(`verb` in prompt) && prompt.passive === `perception` ? perceptions.get(id) ?? null : null])),
                } : {}),
            });
            if (`verb` in prompt && prompt.verb === `reply` && !m.deleted && m.sendState !== `failed`) {
                replyPrompts.push({id: m.id, at: createdMs(m)});
            }
            return true;
        };
        const moreRoll = (state: PromptState, m: CachedMessage) => {
            if (`verb` in state.prompt || state.prompt.repeat <= 1 || !inTime(m, state.prompt.deadline)) return false;
            const count = state.rolls?.get(m.playerId)?.length ?? 0;
            return state.answers.get(m.playerId) === `` && count > 0 && count < state.prompt.repeat;
        };

        for (const m of messages) {
            if (m.system) {
                // A counted roll's result (task 29): the first one replying to it
                const counted = m.replyTo ? promptRolls.get(m.replyTo) : undefined;
                if (counted && counted.roll.result === null && !m.deleted) {
                    const {total, natural} = rollNumbers(m.log);
                    Object.assign(counted.roll, {result: m.id, total, natural, failed: !!m.log?.error});
                }
                // An attack roll's result (task 37): the first one replying to it
                const attack = m.replyTo ? attackRolls.get(m.replyTo) : undefined;
                if (attack && attack.roll.result === null && !m.deleted) {
                    attack.roll.result = m.id;
                    attack.roll.failed = !!m.log?.error;
                    attackResults.set(m.id, attack);
                }
                continue;
            }
            // A roll replying to an attack's result: its damage, when the attacker rolled it or the GM for them (task 37)
            const hit = m.replyTo ? attackResults.get(m.replyTo) : undefined;
            if (hit && isRollCommand(m.messageText)) {
                const by = m.playerId === game.gmUid ? rollAsPlayer(m.messageText) : m.playerId;
                if (by === hit.playerId && !m.deleted && m.sendState !== `failed`) hit.roll.damage = true;
                continue;
            }
            if (m.playerId === game.gmUid) {
                // The GM's "/roll … as <@P>" in reply to a roll prompt answers it for P (task 31)
                const forcedFor = m.replyTo ? rollAsPlayer(m.messageText) : null;
                if (forcedFor) {
                    const state = states.get(m.replyTo);
                    if (state && !(`verb` in state.prompt) && !m.deleted && m.sendState !== `failed`
                        && forcedAnswer(state, m, forcedFor)) {
                        countAttack(state, m, forcedFor, true);
                        countRoll(state, m, forcedFor);
                    }
                    continue;
                }
                // The GM's hidden-DC note (task 32): the first one gives the DC; left out of the chat unless "Not sent"
                const noted = m.replyTo ? states.get(m.replyTo) : undefined;
                const noteDc = noted && !(`verb` in noted.prompt) && noted.prompt.hiddenDc
                && (Array.isArray(m.visibleTo) || noted.revealed?.to === `everyone`)
                    ? hiddenDcNote(m.messageText) : null;
                if (noted && noteDc !== null) {
                    if (m.sendState !== `failed`) dcNotes.add(m.id);
                    if (!m.deleted && m.sendState !== `failed` && noted.hiddenDc === undefined) noted.hiddenDc = noteDc;
                    continue;
                }
                const prompt = readPrompt(m.messageText, m.createdAt, tags, m.promptTagId ?? null);
                if (prompt) addPrompt(m, prompt);
                continue;
            }
            // A player's prompt (task 85); if it is one, it still goes on below, as their message
            const playerPrompt = readPrompt(m.messageText, m.createdAt, tags, m.promptTagId ?? null);
            if (playerPrompt && !playerPromptRefusal(playerPrompt)) addPrompt(m, playerPrompt);
            if (m.deleted || m.sendState === `failed`) continue;

            const state = m.replyTo ? states.get(m.replyTo) : undefined;
            if (isRollCommand(m.messageText)) {
                if (state && !(`verb` in state.prompt)) {
                    if (answer(state, m, ``)) {
                        countAttack(state, m, m.playerId, false);
                        countRoll(state, m, m.playerId);
                    } else if (moreRoll(state, m)) {
                        countRoll(state, m, m.playerId);
                    }
                }
                continue;
            }
            if (state && `verb` in state.prompt && state.prompt.verb === `choice`) {
                const text = String(m.messageText ?? ``).trim().toLowerCase();
                const pick = state.prompt.options.find((option) => option.toLowerCase() === text);
                if (pick !== undefined) answer(state, m, pick);
            }
            for (const reply of replyPrompts) {
                if (m.replyTo === reply.id || (m.channel.includes(`turn`) && createdMs(m) > reply.at)) {
                    answer(states.get(reply.id)!, m, ``);
                }
            }
        }

        // Each counted roll's outcome against its prompt's DC: the text's, else the GM's hidden-DC note's (task 32)
        for (const {roll, state} of promptRolls.values()) {
            const dc = `verb` in state.prompt ? null : state.prompt.dc ?? state.hiddenDc ?? null;
            roll.outcome = !roll.failed && roll.total !== null && dc !== null
                ? rollOutcome(tags.system, dc, roll.total, roll.natural) : null;
        }

        // What the reader's own prompts' Reveal buttons need (task 89)
        if (ownPrompts.size > 0) {
            const replies = new Map<string, CachedMessage[]>();
            for (const m of messages) {
                if (!m.replyTo || m.sendState) continue;
                const list = replies.get(m.replyTo);
                if (list) list.push(m);
                else replies.set(m.replyTo, [m]);
            }
            const repliesTo = (rows: CachedMessage[], keep: (m: CachedMessage) => boolean) =>
                rows.flatMap((row) => (replies.get(row.id) ?? []).filter(keep));
            const hidden = (m: CachedMessage) => Array.isArray(m.visibleTo) || !!m.gmHiddenUntil;
            for (const [id, m] of ownPrompts) {
                const state = states.get(id)!;
                const talk = `verb` in state.prompt;
                const answers = repliesTo([m], (r) => !r.system && (talk
                    ? !isRollCommand(r.messageText) && r.playerId !== m.playerId && r.playerId !== game.gmUid
                    : isRollCommand(r.messageText)
                        || (m.playerId === game.gmUid && r.playerId === game.gmUid && hiddenDcNote(r.messageText) !== null)));
                const results = repliesTo(answers, (r) => !!r.system);
                const damage = !(`verb` in state.prompt) && state.prompt.attack
                    ? repliesTo(results, (r) => !r.system && isRollCommand(r.messageText)) : [];
                const rows = [m, ...answers, ...results, ...damage, ...repliesTo(damage, (r) => !!r.system)];
                state.gmHiddenUntil = m.gmHiddenUntil ? Date.parse(m.gmHiddenUntil) : null;
                state.stillHidden = rows.some(hidden);
            }
        }

        // The key also carries what a roll card asks for, so a card redraws when the tree has loaded (a renamed tag), an
        // attack card's rolls and the reader's weapons (task 37), the other roll cards' rolls (task 29), a hidden DC
        // and passive values (task 32), and the reveal and what its buttons need (task 89)
        for (const state of states.values()) {
            const answers = [...state.answers].map(([playerId, value]) => `${playerId}=${value}`).join(`,`);
            const asks = `verb` in state.prompt ? `` : `${state.prompt.label}|${state.prompt.formula}`;
            const attacks = state.attacks ? JSON.stringify([...state.attacks]) : ``;
            const weapons = state.weapons === undefined ? `` : JSON.stringify(state.weapons);
            const rolls = state.rolls ? JSON.stringify([...state.rolls]) : ``;
            const secrets = `${state.hiddenDc ?? ``}|${state.passives ? JSON.stringify([...state.passives]) : ``}`;
            const reveal = `${state.revealed?.to ?? ``}@${state.revealed?.at ?? ``}|${state.gmHiddenUntil ?? ``}|${state.stillHidden ?? ``}`;
            state.key = `${state.open ? `open` : state.asked.join(`,`)}|${answers}|${asks}|${attacks}|${weapons}|${rolls}|${secrets}|${reveal}`;
        }
        return {promptStates: states, dcNotes};
    }, [messages, game.gmUid, tags, seats, rosterReady, myWeapons, perceptions, userId]);
    return {promptStates, dcNotes};
}
