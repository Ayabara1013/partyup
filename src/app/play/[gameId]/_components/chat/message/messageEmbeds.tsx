'use client';

import {useMemo, useState} from "react";
import {linkFileName, mediaLinks} from "@/lib/util/links";
import {useOpenLink} from "@/app/play/[gameId]/_components/linkTrust";

// A message's pictures and sounds (fableUpdates2 task 67), under its text: each link to a picture as the picture, at most
// 20rem tall and the chat's width (4rem when `small`: a Pinned Messages card, a reply's hover box), and a click opens it
// full size in a new tab, through the warning unless the game's links are trusted; each link to a sound as the browser's
// audio player, which loads nothing until Play. At most MEDIA_MAX (links.ts); the rest stay links in the text.
// Pictures load lazily and without a referrer, from their own site. A picture that fails to load, or a sound that fails
// to play, is dropped. `linkOnly`: the message is just this link and its text isn't drawn, so a failed one shows its link
// instead of nothing. `sounds={false}`: pictures only (a reply's hover box, which hides while a sound would play on).
export default function MessageEmbeds({text, small = false, linkOnly = false, sounds = true}: {
    text: string,
    small?: boolean,
    linkOnly?: boolean,
    sounds?: boolean,
}) {
    const media = useMemo(() => mediaLinks(text).filter((m) => sounds || m.kind === `picture`), [text, sounds]);
    if (media.length === 0) return null;
    return (
        <div className={`msg-embeds ${small ? `msg-embeds--small` : ``}`}>
            {media.map(({url, kind}) => kind === `picture`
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
