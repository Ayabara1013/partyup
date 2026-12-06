import {MENTION_RE} from "@/lib/supabase/util/mentions";
import {EMOTE_TOKEN_RE} from "@/lib/supabase/util/emotes";
import {findLinks} from "@/lib/util/links";

// A mention (group 1: the user's id) or a custom emote (groups 2 and 3: the name it was sent with and its id; task 69)
const TOKEN_RE = new RegExp(`${MENTION_RE.source}|${EMOTE_TOKEN_RE.source}`, `g`);

const markdownParser = {
    toDisplay: function (text: string, players: Array<any>) {

        function newLineParserDisplay(text: string) {
            let baseArray = [];
            let newLineSplit = text.split('\n');
            for (let i = 0; i < newLineSplit.length; i++) {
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
        // drawn as the game's picture by chatMessageRenderer.tsx); everything else is text, with its links (task 67)
        function optionParserDisplay(text: string, baseElement: any) {
            let last = 0;
            for (const match of text.matchAll(TOKEN_RE)) {
                const index = match.index ?? 0;
                if (index > last) textParserDisplay(text.slice(last, index), baseElement);
                if (match[1]) {
                    const player = players.find((p: any) => p?.id === match[1]);
                    baseElement.children.push({
                        type: `badge`,
                        featureType: `mention`,
                        value: match[0],
                        children: [{text: `@${player?.name ?? `Unknown`}`}]
                    });
                } else {
                    baseElement.children.push({
                        type: `badge`,
                        featureType: `emote`,
                        value: match[0],
                        children: [{text: `:${match[2]}:`}]
                    });
                }
                last = index + match[0].length;
            }
            if (last < text.length) textParserDisplay(text.slice(last), baseElement);
            if (baseElement.children.length === 0) baseElement.children.push({text: ``});
        }

        return newLineParserDisplay(text)

    },
}


export default markdownParser;