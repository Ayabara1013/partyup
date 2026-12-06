'use client';

import {useMemo, useRef, useState} from "react";
import type {MouseEvent} from "react";
import {linkFileName, mediaLinks} from "@/lib/util/links";
import {useOpenLink} from "@/app/play/[gameId]/_components/linkTrust";
import {useFileAddress} from "@/app/play/[gameId]/_components/messageFiles";
import markdownParser from "@/components/slatejs/util/markdownParser";

// A message's pictures and sounds (fableUpdates2 task 67), under its text: each link to a picture as the picture, at most
// 20rem tall and the chat's width (4rem when `small`: a Pinned Messages card, a reply's hover box), and a click opens it
// full size in a new tab, through the warning unless the game's links are trusted; each link to a sound as the browser's
// audio player, which loads nothing until Play. At most MEDIA_MAX (links.ts); the rest stay links in the text.
// Pictures load lazily and without a referrer, from their own site. A picture that fails to load, or a sound that fails
// to play, is dropped. `linkOnly`: the message is just this link and its text isn't drawn, so a failed one shows its link
// instead of nothing. `sounds={false}`: pictures only (a reply's hover box, which hides while a sound would play on).
// Files uploaded into the message (task 71) are drawn the same way from their address (messageFiles.tsx), and a click
// on one opens it with no warning: it is the app's own (task 67, decision T3 (a)). An address in code or in a spoiler
// gets nothing here (task 72, decision 7), unless the message is drawn without markdown (`plain`: a /roll message, a dice
// result).
export default function MessageEmbeds({text, small = false, linkOnly = false, sounds = true, plain = false}: {
    text: string,
    small?: boolean,
    linkOnly?: boolean,
    sounds?: boolean,
    plain?: boolean,
}) {
    const media = useMemo(() => mediaLinks(plain ? text : markdownParser.shownText(text))
        .filter((m) => sounds || m.kind === `picture`), [text, sounds, plain]);
    if (media.length === 0) return null;
    return (
        <div className={`msg-embeds ${small ? `msg-embeds--small` : ``}`}>
            {media.map(({url, kind, file}) => file
                ? kind === `picture`
                    ? <FilePicture key={url} rel={url} linkOnly={linkOnly}/>
                    : <FileSound key={url} rel={url} linkOnly={linkOnly}/>
                : kind === `picture`
                    ? <EmbedPicture key={url} url={url} linkOnly={linkOnly}/>
                    : <EmbedSound key={url} url={url} linkOnly={linkOnly}/>)}
        </div>
    );
}

// What a failed picture or sound leaves: its link in a link-only message, else nothing (the text has the link)
function FailedLink({url, linkOnly}: { url: string, linkOnly: boolean }) {
    const linkProps = useOpenLink();
    return linkOnly ? <a className="msg__link" {...linkProps(url)}>{url}</a> : null;
}

function EmbedPicture({url, linkOnly}: { url: string, linkOnly: boolean }) {
    const linkProps = useOpenLink();
    const [failed, setFailed] = useState(false);
    if (failed) return <FailedLink url={url} linkOnly={linkOnly}/>;
    return (
        <a className="msg-embeds__item" {...linkProps(url)}>
            {/* A plain <img>: next/image would need every site's host in next.config and send the picture through Next */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="msg-embeds__picture" src={url} alt={linkFileName(url)} loading="lazy" decoding="async"
                 referrerPolicy="no-referrer" onError={() => setFailed(true)}/>
        </a>
    );
}

// Nothing loads until Play, so a missing file is found only then
function EmbedSound({url, linkOnly}: { url: string, linkOnly: boolean }) {
    const [failed, setFailed] = useState(false);
    if (failed) return <FailedLink url={url} linkOnly={linkOnly}/>;
    return <audio className="msg-embeds__audio" src={url} controls preload="none" onError={() => setFailed(true)}/>;
}

// ---------- The app's own files (task 71) ----------

// A file that can't be shown (no address: not a member, the file is gone; or it fails to load): a line in a message of
// only files, so it isn't empty; else nothing
function MissingFile({linkOnly}: { linkOnly: boolean }) {
    return linkOnly ? <span className="msg-embeds__missing">File unavailable</span> : null;
}

// The address the file was first drawn with is kept, so a later new address for the same file (another place drawing
// it after the hour) doesn't make this picture download again. A load that fails with an expired address asks for a
// new one once.
function useShownAddress(rel: string) {
    const address = useFileAddress(rel);
    const [shown, setShown] = useState<string | null | undefined>(undefined);
    const [retried, setRetried] = useState(false);
    // Set while rendering, React's way to follow a value: the first address that comes
    if (shown === undefined && address.url !== undefined) setShown(address.url);
    // A working address other than the one drawn (another place drawing the file already took a new one), or null
    const newer = () => address.fresh() && address.url && address.url !== shown ? address.url : null;
    // Whether the drawn address still works: it is the store's own and that one is fresh
    const shownFresh = () => address.fresh() && address.url === shown;
    const retry = async () => {
        if (retried || shownFresh()) return false;
        setRetried(true);
        const url = newer() ?? await address.refresh();
        if (url) setShown(url);
        return !!url;
    };
    return {shown, address, retry, setShown, newer, shownFresh};
}

function FilePicture({rel, linkOnly}: { rel: string, linkOnly: boolean }) {
    const {shown, address, retry, newer, shownFresh} = useShownAddress(rel);
    const [failed, setFailed] = useState(false);
    if (shown === undefined) return null; // asking for its address
    if (shown === null || failed) return <MissingFile linkOnly={linkOnly}/>;

    // Opens full size in a new tab, no warning. After the hour the drawn address no longer works: a newer one is used if
    // there is one, else a new tab is opened at once (inside the click, so it isn't blocked) and sent to a new address.
    const open = (event: MouseEvent<HTMLAnchorElement>) => {
        if (shownFresh()) return;
        event.preventDefault();
        const url = newer();
        if (url) return void window.open(url, `_blank`, `noopener,noreferrer`);
        const tab = window.open(``, `_blank`);
        void address.refresh().then((url) => {
            if (!tab) return;
            if (!url) return tab.close();
            tab.opener = null;
            tab.location.href = url;
        });
    };

    return (
        <a className="msg-embeds__item" href={shown} target="_blank" rel="noopener noreferrer" onClick={open}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="msg-embeds__picture" src={shown} alt="Picture" loading="lazy" decoding="async"
                 onError={() => void retry().then((ok) => {
                     if (!ok) setFailed(true);
                 })}/>
        </a>
    );
}

// Nothing loads until Play. Play after the hour first takes a new address, then plays.
function FileSound({rel, linkOnly}: { rel: string, linkOnly: boolean }) {
    const {shown, address, setShown, newer, shownFresh} = useShownAddress(rel);
    const [failed, setFailed] = useState(false);
    const player = useRef<HTMLAudioElement>(null);
    // While its address is asked for, the player without it: its room is taken at once, so a chat that follows new
    // messages stays at the end when the address comes (a picture scrolls it on load, useChatScroll.ts)
    if (shown === undefined) return <audio className="msg-embeds__audio" controls preload="none"/>;
    if (shown === null || failed) return <MissingFile linkOnly={linkOnly}/>;

    const playWith = (url: string) => {
        setShown(url);
        // The new address is set on the next render; play it then (still inside Play's user gesture window)
        requestAnimationFrame(() => void player.current?.play().catch(() => {}));
    };
    const onPlay = () => {
        if (shownFresh()) return;
        player.current?.pause();
        const url = newer();
        if (url) return playWith(url);
        void address.refresh().then((fresh) => fresh ? playWith(fresh) : setFailed(true));
    };

    return <audio ref={player} className="msg-embeds__audio" src={shown} controls preload="none" onPlay={onPlay}
                  onError={() => {
                      if (shownFresh()) setFailed(true);
                  }}/>;
}
