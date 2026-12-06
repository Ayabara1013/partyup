import {useMemo} from "react";
import markdownParser from "@/components/slatejs/util/markdownParser";
import {mentionUserId} from "@/lib/supabase/util/mentions";
import BadgeElement from "@/components/slatejs/(customElements)/badgeElement";
import DefaultElement from "@/components/slatejs/(customElements)/defaultElement";
import {PlayerCardTrigger} from "@/app/play/[gameId]/_components/player/playerCard";
import {emoteTokenParts} from "@/lib/supabase/util/emotes";
import EmoteImage from "@/components/ui/emoteImage";
import {useGameEmotes} from "@/app/play/[gameId]/_components/emotesContext";
import {useOpenLink} from "@/app/play/[gameId]/_components/linkTrust";

export default function ChatMessageRenderer({messageText, players, className}: {
    messageText: string,
    players: Array<any>,
    className?: string
}) {
    const messageArray = useMemo(() => markdownParser.toDisplay(messageText ?? ``, players), [messageText, players]);
    return messageArray.map((item: any, index: number) => {
        return <ObjectRenderer className={className} key={index} messageObject={item}/>
    })
}

function ObjectRenderer({messageObject, className}: { messageObject: any, className?: string }) {
    switch (messageObject.type) {
        case `paragraph`:
            return (
                <DefaultElement className={className}>
                    {messageObject.children.map((obj: any, index: number) => {
                        return (<ObjectRenderer key={index} messageObject={obj}/>)
                    })}
                </DefaultElement>
            )
        case `badge`:
            if (messageObject.featureType === `mention`) {
                // value is "<@userId>"; clicking the pill opens that player's card
                const userId = mentionUserId(messageObject.value ?? ``);
                return <PlayerCardTrigger userId={userId} className="mention">{messageObject.children[0]?.text}</PlayerCardTrigger>
            }
            if (messageObject.featureType === `emote`) return <MessageEmote token={messageObject.value ?? ``}/>;
            return (
                <BadgeElement element={messageObject}>
                    <ObjectRenderer messageObject={messageObject.children[0]}/>
                </BadgeElement>)
        case `link`:
            return <MessageLink url={messageObject.url}/>;

        default:
            return <span>{messageObject.text}</span>
    }
}

// A custom emote in a message (fableUpdates2 task 69): the game's picture under its current name (a rename shows on old
// messages too), or the name it was sent with as :name: when the game has no such emote (deleted)
function MessageEmote({token}: { token: string }) {
    const {byId} = useGameEmotes();
    const parts = emoteTokenParts(token);
    if (!parts) return <span>{token}</span>;
    const emote = byId.get(parts.id);
    return <EmoteImage name={emote?.name ?? parts.name} url={emote?.url}/>;
}

// An address in a message (fableUpdates2 task 67): a link to it in a new tab, after the warning unless the game's links
// are trusted (linkTrust.tsx)
function MessageLink({url}: { url: string }) {
    const linkProps = useOpenLink();
    return <a className="msg__link" {...linkProps(url)}>{url}</a>;
}