import {type KeyboardEvent, type MouseEvent, type ReactNode, useMemo, useState} from "react";
import markdownParser from "@/components/slatejs/util/markdownParser";
import {mentionUserId} from "@/lib/supabase/util/mentions";
import BadgeElement from "@/components/slatejs/(customElements)/badgeElement";
import DefaultElement from "@/components/slatejs/(customElements)/defaultElement";
import {PlayerCardTrigger} from "@/app/play/[gameId]/_components/player/playerCard";
import {emoteTokenParts} from "@/lib/supabase/util/emotes";
import EmoteImage from "@/components/ui/emoteImage";
import {useGameEmotes} from "@/app/play/[gameId]/_components/emotesContext";
import {useOpenLink} from "@/app/play/[gameId]/_components/linkTrust";

// `plain`: drawn without markdown, as before fableUpdates2 task 72 (a /roll message, a dice result: decision 5)
export default function ChatMessageRenderer({messageText, players, className, plain = false}: {
    messageText: string,
    players: Array<any>,
    className?: string,
    plain?: boolean
}) {
    const messageArray = useMemo(() => markdownParser.toDisplay(messageText ?? ``, players, !plain),
        [messageText, players, plain]);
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
        // Markdown (fableUpdates2 task 72): a quote's lines, a code block, inline code and the marks
        case `quote`:
            return (
                <blockquote className="msg__quote">
                    {messageObject.children.map((obj: unknown, index: number) => {
                        return (<ObjectRenderer className={className} key={index} messageObject={obj}/>)
                    })}
                </blockquote>
            )
        case `codeBlock`:
            return <pre className="msg__code-block"><code>{messageObject.text}</code></pre>;
        case `code`:
            return <code className="msg__code">{messageObject.text}</code>;
        case `mark`:
            return (
                <MessageMark mark={messageObject.mark}>
                    {messageObject.children.map((obj: unknown, index: number) => {
                        return (<ObjectRenderer key={index} messageObject={obj}/>)
                    })}
                </MessageMark>
            )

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

// A mark in a message (fableUpdates2 task 72): bold, italics, underline and strike as the browser draws them, a spoiler
// hidden until clicked
function MessageMark({mark, children}: { mark: string, children: ReactNode }) {
    switch (mark) {
        case `bold`:
            return <strong>{children}</strong>;
        case `italic`:
            return <em>{children}</em>;
        case `underline`:
            return <u>{children}</u>;
        case `strike`:
            return <s>{children}</s>;
        default:
            return <Spoiler>{children}</Spoiler>;
    }
}

// A spoiler (task 72): a block over its text, which keeps its place, until a click or Enter / Space shows it, for whoever
// clicks, while it's on the page. Hidden, nothing in it can be clicked (chatWindow.scss); the click doesn't reach the
// message around it (a reply's hover box would jump to the original).
function Spoiler({children}: { children: ReactNode }) {
    const [shown, setShown] = useState(false);
    if (shown) return <span className="msg__spoiler msg__spoiler--shown">{children}</span>;
    const show = (event: MouseEvent | KeyboardEvent) => {
        event.preventDefault();
        event.stopPropagation();
        setShown(true);
    };
    return (
        <span className="msg__spoiler" role="button" tabIndex={0} aria-label="Spoiler: show" onClick={show}
              onKeyDown={(event) => {
                  if (event.key === `Enter` || event.key === ` `) show(event);
              }}>
            {children}
        </span>
    );
}