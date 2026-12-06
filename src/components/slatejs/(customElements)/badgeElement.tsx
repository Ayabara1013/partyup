import {ReactNode} from "react";
import {RenderElementProps, useSelected} from "slate-react";
import InlineChromiumBugfix from "@/components/slatejs/util/inLineChromiumBugFix";
import {BadgeElementData} from "@/components/slatejs/util/slateTypes";
import EmoteImage from "@/components/ui/emoteImage";

// Class per badge type (styles in globals.scss). Mentions use the shared Discord-style pill; a custom emote (task 69)
// is its picture; an uploaded file (task 71) a chip with an icon and its name.
const BADGE_CLASSES: Record<string, string> = {
    mention: `mention`,
    command: `slate-badge slate-badge--command`,
    dice: `slate-badge slate-badge--dice`,
    emote: `emote-badge`,
    file: `file-badge`,
};

// The class the badge the cursor is on adds, by badge type
const SELECTED_CLASSES: Record<string, string> = {
    mention: `mention--selected`, emote: `emote-badge--selected`, file: `file-badge--selected`,
};

type BadgeElementProps = {
    attributes?: RenderElementProps[`attributes`];
    children: ReactNode;
    element: BadgeElementData;
};

export default function BadgeElement({attributes, children, element}: BadgeElementProps) {
    const selected = useSelected();
    const className = BADGE_CLASSES[element.featureType ?? ``] ?? `slate-badge`;
    // The badge the cursor is on (arrowing onto it): its own block's variant
    const selectedClass = SELECTED_CLASSES[element.featureType ?? ``] ?? `slate-badge--selected`;
    // An emote shows its picture; its :name: text stays for Slate, not shown
    const emote = element.featureType === `emote`;
    // A file: a picture or a note icon by its token's ending, then its name (its text)
    const file = element.featureType === `file`;
    const sound = file && /\.(?:mp3|ogg|wav|m4a)>$/.test(element.value ?? ``);

    return (
        <span {...attributes} contentEditable={false} className={selected ? `${className} ${selectedClass}` : className}>
            <InlineChromiumBugfix/>
            {emote && <EmoteImage name={element.label ?? ``} url={element.image}/>}
            {file && (sound ? <SoundIcon/> : <PictureIcon/>)}
            {emote ? <span className="emote-badge__text">{children}</span>
                : file ? <span className="file-badge__name">{children}</span> : children}
            <InlineChromiumBugfix/>
        </span>
    );
}

// Lucide "image" and "music" icons (ISC license), for a file's chip
function PictureIcon() {
    return (
        <svg className="file-badge__icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
             strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect width="18" height="18" x="3" y="3" rx="2" ry="2"/>
            <circle cx="9" cy="9" r="2"/>
            <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>
        </svg>
    );
}

function SoundIcon() {
    return (
        <svg className="file-badge__icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
             strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 18V5l12-2v13"/>
            <circle cx="6" cy="18" r="3"/>
            <circle cx="18" cy="16" r="3"/>
        </svg>
    );
}
