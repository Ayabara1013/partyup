// Links in a message (fableUpdates2 task 67): an address written in the text becomes a link, and a link to a picture or
// a sound is also drawn under the text, as the picture or an audio player. The file stays on its own site. Files
// uploaded into the message (task 71, <file:...> tokens) are drawn the same way, as the app's own.
import {fileKind, findFiles, relExt} from "@/lib/supabase/util/messageFiles";

export type LinkKind = `picture` | `sound` | `page`;
export type FoundLink = { url: string, start: number, end: number };
// `file`: one of the app's own files (task 71), whose url is its place under the game's folder, not an address
export type MediaLink = { url: string, kind: Exclude<LinkKind, `page`>, file?: boolean };

// Pictures and sounds drawn per message; further ones stay links (decision 6)
export const MEDIA_MAX = 4;

// An address runs from http:// or https:// to the first space, < or > (mentions and emote tokens start with <). Group 1
// is what comes before it: the text's start or anything but a letter or digit, so "map_https://..." is a link and
// "xhttps://..." isn't (written without a lookbehind, which older Safari can't read)
const ADDRESS_RE = /(^|[^a-z0-9])(https?:\/\/[^\s<>]+)/gi;
// Left out at the end: what usually ends the sentence around a link rather than the link
const TRAILING = `.,;:!?'"`;
const OPENER: Record<string, string> = {")": `(`, "]": `[`, "}": `{`};

// By the path's ending, whatever its case; a query string doesn't count
const PICTURE_ENDINGS = [`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`];
const SOUND_ENDINGS = [`.mp3`, `.ogg`, `.wav`, `.m4a`];

const count = (text: string, char: string) => text.split(char).length - 1;

// The address without the sentence's end: a full stop, comma, quote ..., or a closing bracket it didn't open, so
// "(see https://en.wikipedia.org/wiki/Dragon_(disambiguation))." keeps the page's own brackets
function trimEnd(raw: string): string {
    let url = raw;
    while (url.length > 0) {
        const last = url[url.length - 1];
        if (TRAILING.includes(last)) url = url.slice(0, -1);
        else if (OPENER[last] && count(url, last) > count(url, OPENER[last])) url = url.slice(0, -1);
        else break;
    }
    return url;
}

function parse(url: string): URL | null {
    try {
        const parsed = new URL(url);
        return parsed.hostname ? parsed : null;
    } catch {
        return null;
    }
}

// The addresses in a text, in order, with where each starts and ends; one the browser can't read stays text
export function findLinks(text: string): FoundLink[] {
    const links: FoundLink[] = [];
    for (const match of text.matchAll(ADDRESS_RE)) {
        const url = trimEnd(match[2]);
        if (!parse(url)) continue;
        const start = (match.index ?? 0) + match[1].length;
        links.push({url, start, end: start + url.length});
    }
    return links;
}

export function linkKind(url: string): LinkKind {
    const path = parse(url)?.pathname.toLowerCase() ?? ``;
    if (PICTURE_ENDINGS.some((ending) => path.endsWith(ending))) return `picture`;
    if (SOUND_ENDINGS.some((ending) => path.endsWith(ending))) return `sound`;
    return `page`;
}

// A message's first pictures and sounds, links and uploaded files together in the text's order, at most MEDIA_MAX; the
// same address or file twice is drawn once. Files come first for the places: one left out would show nowhere (its token
// isn't drawn in the text), while a link left out stays a link.
export function mediaLinks(text: string): MediaLink[] {
    const files: (MediaLink & { start: number })[] = [];
    for (const {rel, start} of findFiles(text)) {
        if (files.length < MEDIA_MAX && !files.some((f) => f.url === rel)) {
            files.push({url: rel, kind: fileKind(relExt(rel)), file: true, start});
        }
    }
    const links: (MediaLink & { start: number })[] = [];
    for (const {url, start} of findLinks(text)) {
        const kind = linkKind(url);
        if (kind === `page` || links.some((l) => l.url === url)) continue;
        if (files.length + links.length === MEDIA_MAX) break;
        links.push({url, kind, start});
    }
    return [...files, ...links].sort((a, b) => a.start - b.start)
        .map(({url, kind, file}) => file ? {url, kind, file} : {url, kind});
}

// Only the pictures or players are shown, not the text: the message is one picture or sound link and nothing else
// (decision 7), or nothing but uploaded files (task 71); white space aside
export function isLinkOnly(text: string): boolean {
    const files = findFiles(text);
    if (files.length > 0) {
        let rest = text;
        for (const {start, end} of [...files].reverse()) rest = rest.slice(0, start) + rest.slice(end);
        return rest.trim() === ``;
    }
    const trimmed = text.trim();
    const links = findLinks(trimmed);
    return links.length === 1 && links[0].start === 0 && links[0].end === trimmed.length
        && linkKind(links[0].url) !== `page`;
}

// The address around its site, for the warning: "https://", "example.com", "/maps/keep.png". The site is the one the
// browser will go to (an international name in its xn-- form), whatever the address looks like.
export function linkSite(url: string): { before: string, site: string, after: string } {
    const parsed = parse(url);
    if (!parsed) return {before: ``, site: url, after: ``};
    const user = parsed.username ? `${parsed.username}@` : ``;
    return {before: `${parsed.protocol}//${user}`, site: parsed.host, after: `${parsed.pathname}${parsed.search}${parsed.hash}`};
}

// The file's name, for a picture's alt text: "keep.png"
export function linkFileName(url: string): string {
    const path = parse(url)?.pathname ?? ``;
    const name = path.slice(path.lastIndexOf(`/`) + 1);
    try {
        return decodeURIComponent(name);
    } catch {
        return name;
    }
}
