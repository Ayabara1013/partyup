'use client';

import {useState} from "react";

// One custom emote's picture (fableUpdates2 task 69), in a message, the chat box, a reaction chip, a list or GM Tools;
// its size comes from `className` (globals.scss `.emote`). Without an address (the game has no such emote), or when
// the picture won't load (deleted since this page read the list), its :name: as text.
export default function EmoteImage({name, url, className = `emote`}: { name: string, url?: string, className?: string }) {
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    if (!url || failedUrl === url) return <>{`:${name}:`}</>;
    // A plain <img>: next/image would send these small pictures through Next's optimiser and needs the bucket's host
    // in next.config.ts. The picture is drawn in a fixed square, so nothing moves while it loads.
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={className} src={url} alt={`:${name}:`} title={`:${name}:`} loading="lazy" decoding="async"
                draggable={false} onError={() => setFailedUrl(url)}/>;
}
