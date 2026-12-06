import {ReactNode} from "react";
import {RenderElementProps, useSelected} from "slate-react";
import InlineChromiumBugfix from "@/components/slatejs/util/inLineChromiumBugFix";
import {BadgeElementData} from "@/components/slatejs/util/slateTypes";
import EmoteImage from "@/components/ui/emoteImage";

// Class per badge type (styles in globals.scss). Mentions use the shared Discord-style pill; a custom emote (task 69)
// is its picture.
const BADGE_CLASSES: Record<string, string> = {
    mention: `mention`,
    command: `slate-badge slate-badge--command`,
    dice: `slate-badge slate-badge--dice`,
    emote: `emote-badge`,
};

// The class the badge the cursor is on adds, by badge type
const SELECTED_CLASSES: Record<string, string> = {mention: `mention--selected`, emote: `emote-badge--selected`};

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

    return (
        <span {...attributes} contentEditable={false} className={selected ? `${className} ${selectedClass}` : className}>
            <InlineChromiumBugfix/>
            {emote && <EmoteImage name={element.label ?? ``} url={element.image}/>}
            {emote ? <span className="emote-badge__text">{children}</span> : children}
            <InlineChromiumBugfix/>
        </span>
    );
}
