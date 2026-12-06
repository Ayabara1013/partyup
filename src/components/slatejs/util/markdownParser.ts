import {MENTION_RE} from "@/lib/supabase/util/mentions";
import {EMOTE_TOKEN_RE} from "@/lib/supabase/util/emotes";
import {findLinks} from "@/lib/util/links";
import {FILE_TOKEN_RE} from "@/lib/supabase/util/messageFiles";
import {ENTRY_TOKEN_RE} from "@/lib/supabase/util/libraryCards";

// A mention (group 1: the user's id), a custom emote (groups 2 and 3: the name it was sent with and its id; task 69),
// an uploaded file (group 4: its place under the game's folder; task 71) or a GM library card (group 5: the entry's id;
// task 73)
const TOKEN_RE = new RegExp(`${MENTION_RE.source}|${EMOTE_TOKEN_RE.source}|${FILE_TOKEN_RE.source}|${ENTRY_TOKEN_RE.source}`, `g`);
// A line that held only files and cards (and spaces) once they're taken out: not drawn, they show under the text
const fileOnlyLine = (line: string) =>
    line.trim() !== `` && line.replace(FILE_TOKEN_RE, ``).replace(ENTRY_TOKEN_RE, ``).trim() === ``;

// The game's members, as the chat passes them: a mention shows its member's name
type Member = { id?: string, name?: string } | null | undefined;

// A token's badge: a mention's pill or a custom emote's picture (fableUpdates2 task 69, drawn by
// chatMessageRenderer.tsx); null for an uploaded file or a library card, drawn under the text (tasks 71 and 73)
function tokenBadge(match: RegExpMatchArray, players: Member[]): object | null {
    if (match[4] || match[5]) return null;
    if (match[1]) {
        const player = players.find((p) => p?.id === match[1]);
        return {
            type: `badge`,
            featureType: `mention`,
            value: match[0],
            children: [{text: `@${player?.name ?? `Unknown`}`}]
        };
    }
    return {
        type: `badge`,
        featureType: `emote`,
        value: match[0],
        children: [{text: `:${match[2]}:`}]
    };
}

const markdownParser = {
    // `marks`: the text's markdown is read (fableUpdates2 task 72); false for a /roll message and a dice result
    // (decision 5), drawn as before task 72
    toDisplay: function (text: string, players: Array<any>, marks = true) {
        if (marks) return blocksToDisplay(readBlocks(text), players);

        function newLineParserDisplay(text: string) {
            let baseArray = [];
            let newLineSplit = text.split('\n');
            for (let i = 0; i < newLineSplit.length; i++) {
                if (fileOnlyLine(newLineSplit[i])) continue;
                baseArray.push(paragraphParserDisplay(newLineSplit[i]));
            }
            return baseArray;
        }

        function paragraphParserDisplay(text: string) {
            let baseElement = {
                type: `paragraph`,
                children: []
            }
            optionParserDisplay(text, baseElement);
            return baseElement;
        }

        // Text between the tokens: each http:// or https:// address in it becomes a link (fableUpdates2 task 67, drawn by
        // chatMessageRenderer.tsx); the rest stays text
        function textParserDisplay(text: string, baseElement: { children: object[] }) {
            let last = 0;
            for (const link of findLinks(text)) {
                if (link.start > last) baseElement.children.push({text: text.slice(last, link.start)});
                baseElement.children.push({type: `link`, url: link.url, children: [{text: link.url}]});
                last = link.end;
            }
            if (last < text.length) baseElement.children.push({text: text.slice(last)});
        }

        // Splits out <@userId> mentions into mention badges and <:name:id> into emote badges (fableUpdates2 task 69,
        // drawn as the game's picture by chatMessageRenderer.tsx); a <file:...> is left out (task 71: the file is drawn
        // under the text, messageEmbeds.tsx), and an <entry:...> (task 73: its card is drawn under the text,
        // libraryCards.tsx); everything else is text, with its links (task 67)
        function optionParserDisplay(text: string, baseElement: any) {
            let last = 0;
            for (const match of text.matchAll(TOKEN_RE)) {
                const index = match.index ?? 0;
                if (index > last) textParserDisplay(text.slice(last, index), baseElement);
                const badge = tokenBadge(match, players);
                if (badge) baseElement.children.push(badge);
                last = index + match[0].length;
            }
            if (last < text.length) textParserDisplay(text.slice(last), baseElement);
            if (baseElement.children.length === 0) baseElement.children.push({text: ``});
        }

        return newLineParserDisplay(text)

    },

    // The text for a one-line preview (fableUpdates2 task 72, decision 6): the marks taken out, code without its
    // backticks, a spoiler as "[spoiler]", a quote without its "> "; tokens stay as written for previewText
    toPreview: (text: string) => blocksToText(readBlocks(text), `preview`),

    // The text whose addresses and files are drawn under the message (task 72, decision 7): code and spoilers left out
    // (an uploaded file in them kept, since it shows nowhere else), each address standing apart
    shownText: (text: string) => blocksToText(readBlocks(text), `shown`),
}

// ---- Markdown (fableUpdates2 task 72) ----
// A Discord-like set (decision 1): bold **, italics * and _, underline __, strike ~~, inline code `, code blocks between
// two ``` lines, quotes ("> " lines) and spoilers ||. A mark closes on its own line; a backslash before a mark shows it
// as typed. _ and __ only mark at the edges of words (decision 2): [sleight_of_hand] stays as typed.

type Mark = `bold` | `italic` | `underline` | `strike` | `spoiler`;
type Inline =
    | { kind: `text`, text: string }
    | { kind: `token`, raw: string }  // a mention, emote, file or card, as written
    | { kind: `link`, url: string }
    | { kind: `code`, raw: string }   // inline code's text, its tokens as written
    | { kind: `mark`, mark: Mark, children: Inline[] };
type Block =
    | { kind: `paragraph`, children: Inline[], filesOnly: boolean }  // filesOnly: a fileOnlyLine, not drawn
    | { kind: `quote`, lines: Inline[][] }
    | { kind: `codeBlock`, raw: string };

// What a backslash shows as typed
const ESCAPABLE = "\\*_~|`>";
// A code block opens with ``` (a language name after it is ignored) and closes with a line of only ```
const FENCE_OPEN_RE = /^\s*```[\w+#.-]*\s*$/;
const FENCE_CLOSE_RE = /^\s*```\s*$/;
const QUOTE_START = `> `;
// Tried in this order where a mark could open
const MARKS: { delim: string, mark: Mark }[] = [
    {delim: `||`, mark: `spoiler`},
    {delim: `**`, mark: `bold`},
    {delim: `__`, mark: `underline`},
    {delim: `~~`, mark: `strike`},
    {delim: `*`, mark: `italic`},
    {delim: `_`, mark: `italic`},
];
// While a line's marks are read, each token and each piece of inline code stands in it as one character of Unicode's
// private use area, so no mark can split it (characters of that area the text already holds become such pieces too)
const ATOM_FIRST = 0xE000;
const ATOM_COUNT = 0xF8FF - ATOM_FIRST + 1;
const PRIVATE_USE_RE = /[-]/g;
const isAtom = (ch: string | undefined) =>
    ch !== undefined && ch.charCodeAt(0) >= ATOM_FIRST && ch.charCodeAt(0) < ATOM_FIRST + ATOM_COUNT;
const isSpace = (ch: string | undefined) => ch === undefined || /\s/.test(ch);
const isWordChar = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);
const runAt = (s: string, i: number, ch: string) => {
    let j = i;
    while (s[j] === ch) j++;
    return j - i;
};

function readBlocks(text: string): Block[] {
    const lines = text.split(`\n`);
    const blocks: Block[] = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (FENCE_OPEN_RE.test(line)) {
            let close = i + 1;
            while (close < lines.length && !FENCE_CLOSE_RE.test(lines[close])) close++;
            if (close < lines.length) {
                blocks.push({kind: `codeBlock`, raw: lines.slice(i + 1, close).join(`\n`)});
                i = close;
                continue;
            }
        }
        if (line.startsWith(QUOTE_START)) {
            const children = readInline(line.slice(QUOTE_START.length));
            // The quote before it, past lines of only files (not drawn)
            const last = blocks.findLast((block) => block.kind !== `paragraph` || !block.filesOnly);
            if (last?.kind === `quote`) last.lines.push(children);
            else blocks.push({kind: `quote`, lines: [children]});
            continue;
        }
        blocks.push({kind: `paragraph`, children: readInline(line), filesOnly: fileOnlyLine(line)});
    }
    return blocks;
}

function readInline(line: string): Inline[] {
    const atoms: Inline[] = [];
    const atom = (node: Inline) => {
        atoms.push(node);
        return String.fromCharCode(ATOM_FIRST + atoms.length - 1);
    };
    // Back from stand-ins to the text as written (inside inline code)
    const restore = (s: string) => s.replace(PRIVATE_USE_RE, (ch) => {
        const node = atoms[ch.charCodeAt(0) - ATOM_FIRST];
        return node?.kind === `token` ? node.raw : node?.kind === `text` ? node.text : ``;
    });

    let s = line.replace(PRIVATE_USE_RE, (ch) => atom({kind: `text`, text: ch}));
    s = s.replace(TOKEN_RE, (raw) => atom({kind: `token`, raw}));
    s = takeCode(s, (raw) => atom({kind: `code`, raw: restore(raw)}));
    if (atoms.length > ATOM_COUNT) return [{kind: `text`, text: line}];
    return readMarks(s, 0, s.length, atoms);
}

// Inline code: a run of backticks up to the next run of as many; one space inside each end is dropped, as markdown does.
// A run without its pair stays as typed.
function takeCode(s: string, code: (raw: string) => string): string {
    let out = ``;
    let i = 0;
    while (i < s.length) {
        if (s[i] === `\\` && i + 1 < s.length && ESCAPABLE.includes(s[i + 1])) {
            out += s.slice(i, i + 2);
            i += 2;
            continue;
        }
        if (s[i] !== '`') {
            out += s[i];
            i++;
            continue;
        }
        const run = runAt(s, i, '`');
        let close = i + run;
        while (close < s.length && !(s[close] === '`' && runAt(s, close, '`') === run)) {
            close += s[close] === '`' ? runAt(s, close, '`') : 1;
        }
        if (close >= s.length) {
            out += s.slice(i, i + run);
            i += run;
            continue;
        }
        let raw = s.slice(i + run, close);
        if (raw.length > 1 && raw.startsWith(` `) && raw.endsWith(` `) && raw.trim() !== ``) raw = raw.slice(1, -1);
        out += code(raw);
        i = close + run;
    }
    return out;
}

// s[start, end): stand-ins, escapes, addresses, marks and text
function readMarks(s: string, start: number, end: number, atoms: Inline[]): Inline[] {
    const out: Inline[] = [];
    let text = ``;
    const flush = () => {
        if (text) out.push({kind: `text`, text});
        text = ``;
    };
    let i = start;
    next: while (i < end) {
        const ch = s[i];
        if (isAtom(ch)) {
            flush();
            out.push(atoms[ch.charCodeAt(0) - ATOM_FIRST]);
            i++;
            continue;
        }
        if (ch === `\\` && i + 1 < end && ESCAPABLE.includes(s[i + 1])) {
            text += s[i + 1];
            i += 2;
            continue;
        }
        const url = linkAt(s, i, end);
        if (url) {
            flush();
            out.push({kind: `link`, url});
            i += url.length;
            continue;
        }
        for (const {delim, mark} of MARKS) {
            if (!s.startsWith(delim, i) || !canOpen(s, i, end, delim)) continue;
            const close = findCloser(s, i + delim.length, end, delim);
            if (close < 0) continue;
            flush();
            out.push({kind: `mark`, mark, children: readMarks(s, i + delim.length, close, atoms)});
            i = close + delim.length;
            continue next;
        }
        text += ch;
        i++;
    }
    flush();
    return out;
}

// An address starting at i, as findLinks finds one (task 67), ending by `end` (so the mark around it closes after it)
function linkAt(s: string, i: number, end: number): string | null {
    if (!/^https?:\/\//i.test(s.slice(i, Math.min(end, i + 8)))) return null;
    if (i > 0 && /[a-z0-9]/i.test(s[i - 1])) return null;
    let stop = i;
    while (stop < end && !isAtom(s[stop])) stop++;
    const first = findLinks(s.slice(i, stop))[0];
    return first && first.start === 0 ? first.url : null;
}

// * and ** open before a non-space; _ and __ also not inside a word; ~~ and || only need something after them
function canOpen(s: string, i: number, end: number, delim: string): boolean {
    const after = i + delim.length;
    if (after >= end) return false;
    const c = delim[0];
    if (c === `~` || c === `|`) return true;
    if (isSpace(s[after])) return false;
    return !(c === `_` && isWordChar(s[i - 1]));
}

// Where the mark's closer starts, or -1: the first run of its character after `from`, before `end`, that can close it.
// A closer is the end of its run (***x*** is bold around italics); a single * or _ skips runs of two (a bold inside it).
function findCloser(s: string, from: number, end: number, delim: string): number {
    const c = delim[0];
    let j = from;
    while (j < end) {
        if (s[j] === `\\` && j + 1 < end && ESCAPABLE.includes(s[j + 1])) {
            j += 2;
            continue;
        }
        if (s[j] !== c) {
            j++;
            continue;
        }
        const run = Math.min(runAt(s, j, c), end - j);
        const usable = delim.length === 2 ? run >= 2 : run % 2 === 1;
        const close = j + run - delim.length;
        if (usable && close > from && canClose(s, j, run, c)) return close;
        j += run;
    }
    return -1;
}

function canClose(s: string, j: number, run: number, c: string): boolean {
    if (c === `~` || c === `|`) return true;
    if (isSpace(s[j - 1])) return false;
    return !(c === `_` && isWordChar(s[j + run]));
}

// ---- Drawing and plain text (task 72) ----

// Tokens as text inside code: a mention as @name, an emote as :name:, a file or a card left out
function tokensAsText(raw: string, players: Member[]): string {
    return raw.replace(TOKEN_RE, (...match: string[]) => {
        if (match[4] || match[5]) return ``;
        if (match[1]) return `@${players.find((p) => p?.id === match[1])?.name ?? `Unknown`}`;
        return `:${match[2]}:`;
    });
}

function inlineToDisplay(nodes: Inline[], players: Member[]): object[] {
    const out: object[] = [];
    for (const node of nodes) {
        if (node.kind === `text`) out.push({text: node.text});
        else if (node.kind === `link`) out.push({type: `link`, url: node.url, children: [{text: node.url}]});
        else if (node.kind === `code`) out.push({type: `code`, text: tokensAsText(node.raw, players)});
        else if (node.kind === `mark`) out.push({type: `mark`, mark: node.mark, children: inlineToDisplay(node.children, players)});
        else {
            const match = [...node.raw.matchAll(TOKEN_RE)][0];
            const badge = match ? tokenBadge(match, players) : null;
            if (badge) out.push(badge);
        }
    }
    return out;
}

function paragraphToDisplay(nodes: Inline[], players: Member[]) {
    const children = inlineToDisplay(nodes, players);
    if (children.length === 0) children.push({text: ``});
    return {type: `paragraph`, children};
}

function blocksToDisplay(blocks: Block[], players: Member[]): object[] {
    const out: object[] = [];
    for (const block of blocks) {
        if (block.kind === `codeBlock`) out.push({type: `codeBlock`, text: tokensAsText(block.raw, players)});
        else if (block.kind === `quote`) out.push({type: `quote`, children: block.lines.map((line) => paragraphToDisplay(line, players))});
        else if (!block.filesOnly) out.push(paragraphToDisplay(block.children, players));
    }
    return out;
}

// The uploaded files in a piece the shown text leaves out (code, a spoiler), each standing apart
const filesIn = (text: string) => (text.match(FILE_TOKEN_RE) ?? []).map((token) => ` ${token} `).join(``);

function inlineToText(nodes: Inline[], how: `preview` | `shown`): string {
    return nodes.map((node) => {
        if (node.kind === `text`) return node.text;
        if (node.kind === `token`) return node.raw;
        if (node.kind === `link`) return how === `shown` ? ` ${node.url} ` : node.url;
        if (node.kind === `code`) return how === `shown` ? filesIn(node.raw) : node.raw;
        if (node.mark !== `spoiler`) return inlineToText(node.children, how);
        return how === `shown` ? filesIn(inlineToText(node.children, how)) : `[spoiler]`;
    }).join(``);
}

function blocksToText(blocks: Block[], how: `preview` | `shown`): string {
    return blocks.map((block) => {
        if (block.kind === `codeBlock`) return how === `shown` ? filesIn(block.raw) : block.raw;
        if (block.kind === `quote`) return block.lines.map((line) => inlineToText(line, how)).join(`\n`);
        return inlineToText(block.children, how);
    }).join(`\n`);
}


export default markdownParser;
