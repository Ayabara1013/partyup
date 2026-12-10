'use client';

import {useId, useState} from "react";
import {linkSite} from "@/lib/util/links";

// The warning before a link in a message opens (fableUpdates2 task 67), shown in the app's popup by linkTrust.tsx: the
// address with its site in bold (the site the browser will go to, whatever the text around it says), a toggle to trust
// all of this game's links, Cancel and Go. Go opens the link in a new tab inside the click, so a popup blocker lets it
// through, then saves the trust when the toggle is on. Cancel, ✕, Escape or a click outside save nothing. `label` and
// `note`: the toggle's text and the line under it when the trust isn't a game's (a person's in direct messages, task 97).
// No `onTrust`: no toggle and no note (a former user's links in direct messages).
export default function LinkWarning({url, onClose, onTrust, label, note}: {
    url: string,
    onClose: () => void,
    onTrust?: () => void,
    label?: string,
    note?: string,
}) {
    const [trustAll, setTrustAll] = useState(false);
    const toggleId = useId();
    const {before, site, after} = linkSite(url);

    const go = () => {
        window.open(url, `_blank`, `noopener,noreferrer`);
        onClose();
        if (trustAll) onTrust?.();
    };

    return (
        <div className="leave-site">
            <p className="leave-site__lead">This link goes to another site:</p>
            <p className="leave-site__address">
                {before}<strong className="leave-site__site">{site}</strong>{after}
            </p>
            {onTrust && <>
                <label className="leave-site__trust" htmlFor={toggleId}>
                    <input id={toggleId} type="checkbox" className="toggle toggle-sm toggle-primary" checked={trustAll}
                           onChange={(e) => setTrustAll(e.target.checked)}/>
                    {label ?? `Trust all links in this game`}
                </label>
                <p className="leave-site__note">{note ?? `They open without asking. Turn this off in Chat Tools.`}</p>
            </>}
            <div className="leave-site__actions">
                <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>Cancel</button>
                <button type="button" className="btn btn-sm btn-primary" onClick={go}>Go</button>
            </div>
        </div>
    );
}
