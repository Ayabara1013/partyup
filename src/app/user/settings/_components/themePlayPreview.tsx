'use client';

// The play page's own styles: loaded with this component, the first time Settings' "Play page preview" opens. Each
// top-level selector in them is a play page block, so they change nothing on Settings itself (task 63's plan).
import '@/styles/play/play.scss';
import '@/styles/play/chatWindow.scss';
import '@/styles/play/playerCard.scss';
import {CSSProperties, ReactNode, useLayoutEffect, useRef, useState} from "react";
import {SUBTLE_BUTTON_XS} from "@/components/ui/buttonClasses";

// Settings > Theme's "Play page preview" (fableUpdates2 task 63): a picture of the play page for writing a theme. The
// markup is COPIED from the play page's components (page.tsx, chatWindow.tsx, chatMessage.tsx, rollResult.tsx,
// rollPromptCard.tsx, reactionChips.tsx, chatInput.tsx, gameHeader.tsx, storyViewPicker.tsx, pinnedChatMessages.tsx,
// gmTools.tsx, playerSettingsDisplay.tsx, chatTools.tsx, playerCard.tsx) with made-up people and messages: when one of
// those changes its classes or data attributes, change the sample here too. Its root carries data-page="play" and
// data-role like the real page, so a theme's rules for the play page show on it: the saved theme, and the editor's text
// after Preview (userTheme.tsx applies both to the whole page you're on). Nothing in it can be clicked or focused.
//
// The play page has no narrow layout (three chats side by side at every width), and Settings is one 36rem column: the
// sample is drawn at 60rem x 42rem (user.scss: wide and tall enough for GM Tools' players and "Ask the party" on one
// line, as on a laptop) and shrunk to the frame's width; "Real size" shows it at full size, scrolling. Its transform
// also makes the player card (position: fixed on the play page) place itself inside it.

type Role = `player` | `gm`;
type Person = { id: string, name: string, colour?: string };

// The people in the sample. "You" are Rowan as a player, Morgan as the GM.
const MORGAN: Person = {id: `sample-gm`, name: `Morgan`};
const ROWAN: Person = {id: `sample-rowan`, name: `Rowan`, colour: `#5b9bd5`};
const MIRA: Person = {id: `sample-mira`, name: `Mira`, colour: `#d08c4a`};
const TOBIN: Person = {id: `sample-tobin`, name: `Tobin`};
// A chat's first row shows its date (chatWindow.tsx, fableUpdates2 task 86); the play page writes it in the viewer's
// language, the sample in one fixed form
const SAMPLE_DATE = `Monday, 7 December 2026`;

export default function ThemePlayPreview() {
    const [role, setRole] = useState<Role>(`player`);
    const [real, setReal] = useState(false);
    const [fit, setFit] = useState(1);
    const frameRef = useRef<HTMLDivElement | null>(null);
    const sampleRef = useRef<HTMLDivElement | null>(null);

    // How much the sample shrinks to fit the frame: the frame's width over the sample's (its offsetWidth ignores its
    // transform), never above 1, rounded down so the shrunk sample never pokes past the frame. Measured before the first
    // paint and again whenever the frame's width or the sample's changes (a theme's root font size changes its rem width).
    useLayoutEffect(() => {
        const frame = frameRef.current, sample = sampleRef.current;
        if (!frame || !sample) return;
        const measure = () => {
            const width = sample.offsetWidth;
            if (width > 0) setFit(Math.min(1, Math.floor((frame.clientWidth / width) * 1000) / 1000));
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(frame);
        observer.observe(sample);
        return () => observer.disconnect();
    }, []);

    const roleButton = (value: Role, label: string) =>
        <button type="button" aria-pressed={role === value} onClick={() => setRole(value)}
                className={role === value ? `btn btn-xs btn-primary` : SUBTLE_BUTTON_XS}>{label}</button>;

    return (
        <div className="theme-preview">
            <div className="theme-preview__controls">
                <div className="theme-preview__roles" role="group" aria-label="See the play page as">
                    <span className="theme-preview__label">See as</span>
                    {roleButton(`player`, `Player`)}
                    {roleButton(`gm`, `GM`)}
                </div>
                <label className="theme-preview__real">
                    <input type="checkbox" className="toggle toggle-primary toggle-xs" checked={real}
                           onChange={(e) => setReal(e.target.checked)}/>
                    Real size
                </label>
            </div>
            <p className="panel__hint theme-preview__hint">
                Made-up messages in the play page&apos;s own markup. Rules for <code>[data-page=&quot;play&quot;]</code>,{` `}
                <code>[data-role]</code>, <code>[data-channel]</code> and <code>.msg[data-…]</code> show here; the
                nav bar isn&apos;t in it. It sits inside Settings, so rules for{` `}
                <code>[data-page=&quot;settings&quot;]</code> reach it too.
            </p>
            <div ref={frameRef} className={`theme-preview__frame thin-scrollbar ${real ? `theme-preview__frame--real` : ``}`}
                 style={{[`--theme-preview-scale`]: real ? 1 : fit} as CSSProperties}>
                <div ref={sampleRef} className="theme-preview__sample" aria-hidden="true" inert>
                    <PlaySample role={role}/>
                </div>
            </div>
        </div>
    );
}

// The play page (page.tsx): the chat row over the tool row, and a player card open over the Open chat (where it hides
// least: the Turn chat's dice result and prompt stay in view)
function PlaySample({role}: { role: Role }) {
    const isGm = role === `gm`;
    const you = isGm ? MORGAN : ROWAN;
    const rootRef = useRef<HTMLDivElement | null>(null);

    // Each chat shows its newest messages, as on the play page (useChatScroll.ts): at first, when "See as" changes them,
    // and whenever a chat or one of its rows changes size (a previewed theme's fonts or spacing). Nothing in the sample
    // can be scrolled by hand, so it always stays at the bottom.
    useLayoutEffect(() => {
        const areas = [...(rootRef.current?.querySelectorAll<HTMLElement>(`.chat-window__messages`) ?? [])];
        const toNewest = () => areas.forEach((area) => area.scrollTop = area.scrollHeight);
        toNewest();
        const observer = new ResizeObserver(toNewest);
        areas.forEach((area) => {
            observer.observe(area);
            [...area.children].forEach((row) => observer.observe(row));
        });
        return () => observer.disconnect();
    }, [role]);

    return (
        <div ref={rootRef} className="play-page" data-page="play" data-role={role}>
            <div className="chat-row">
                <div className="chat-row__canon">
                    <header className="panel game-header">
                        <h1 className="game-header__name">The Road North</h1>
                        <div className="story-view">
                            <label className="story-view__label">View</label>
                            <select className="select select-bordered select-xs story-view__select" defaultValue="">
                                <option value="">Show all</option>
                            </select>
                            <button type="button" className={`${SUBTLE_BUTTON_XS} story-view__clear story-view__clear--hidden`}>×</button>
                        </div>
                        {isGm &&
                          <div className="gm-story">
                              <button type="button" className={`${SUBTLE_BUTTON_XS} gm-story__button`}>
                                  Story tags
                                  <span className="gm-story__current">Act 1</span>
                              </button>
                          </div>}
                    </header>
                    <Chat channel="canon" description="The story so far" pins={1} composer={isGm}
                          notice={isGm ? null : `Only the GM can post in Canon.`}>
                        <div className="chat-window__date">{SAMPLE_DATE}</div>
                        <div className="chat-window__story">Act 1</div>
                        <Row who={MORGAN} you={you} header time="8:30 PM">
                            <Text>The caravan leaves Highmoor at dawn. Rain has turned the road to mud.</Text>
                        </Row>
                        <Row who={MORGAN} you={you} time="8:31 PM">
                            <Text>By noon you reach the old watchtower.</Text>
                        </Row>
                        {/* In Canon, which has room: Mira's open player card covers the end of Open */}
                        <Row who={MORGAN} you={you} time="8:32 PM">
                            <MarkdownSample/>
                        </Row>
                    </Chat>
                </div>

                <Chat channel="turn" description="In character, on your turn" pins={0} composer>
                    <div className="chat-window__date">{SAMPLE_DATE}</div>
                    <Row who={ROWAN} you={you} header time="8:38 PM">
                        <Text>/roll 1d20 + [stealth]</Text>
                        <div className="roll-result">
                            <div className="roll-result__text"><Paragraph>Rowan rolled 15</Paragraph></div>
                            <div className="msg__dice">
                                <div>1d20 -&gt; 12 + 3 (Stealth) = 15</div>
                            </div>
                        </div>
                    </Row>
                    <Row who={MORGAN} you={you} header time="8:40 PM" mention={!isGm}>
                        <Text><Mention name="Rowan"/>, you spot a figure on the stairs.</Text>
                    </Row>
                    {/* A prompt's row has no gutter or header (chatMessage.tsx) */}
                    <div className={`msg msg--prompt ${isGm ? `` : `msg--mention`}`} data-author={MORGAN.id}
                         data-own={isGm ? `` : undefined}>
                        <div className="msg__prompt">
                            <div className="msg__prompt-ask"><Mention name="Rowan"/>, roll <strong>Perception</strong></div>
                            <div className="msg__prompt-reason">“Something moves in the tower&apos;s shadow.”</div>
                            <div className="msg__prompt-args">DC 13</div>
                            <div className="msg__prompt-status">
                                {isGm
                                    ? <span>Waiting for Rowan</span>
                                    : <button type="button" className="btn btn-primary btn-xs">Roll</button>}
                                <span className="msg__prompt-time">4 min left</span>
                            </div>
                        </div>
                    </div>
                </Chat>

                <Chat channel="open" description="Out of character" pins={0} composer>
                    <div className="chat-window__date">{SAMPLE_DATE}</div>
                    <Row who={MIRA} you={you} header time="8:33 PM">
                        <Text>Anyone else hungry?</Text>
                        <div className="reactions">
                            <button type="button" className={`reactions__chip ${isGm ? `` : `reactions__chip--mine`}`}
                                    aria-pressed={!isGm}>
                                <span className="reactions__emoji">😂</span>
                                <span className="reactions__count">2</span>
                            </button>
                        </div>
                    </Row>
                    {/* Rowan's line before the card: as a player, it's your own message (.msg[data-own]) */}
                    <Row who={ROWAN} you={you} header time="8:34 PM">
                        <Text>Always.</Text>
                    </Row>
                    <div className="chat-window__new-line">New messages</div>
                    <Row who={TOBIN} you={you} header time="8:41 PM">
                        <Text>I packed sandwiches.</Text>
                    </Row>
                </Chat>
            </div>

            <div className="tool-row">
                {isGm ? <GmToolsSample/> : <TurnPanelSample/>}
                <section className="panel tool-row__element">
                    <header className="panel__bar">
                        <div className="panel__title"><span className="panel__name">Chat Tools</span></div>
                    </header>
                    <div className="panel__body panel__actions">
                        {!isGm && <>
                          <button type="button" className="panel-action soft-card">
                              <span className="panel-action__title">View Character</span>
                          </button>
                          <button type="button" className="panel-action soft-card">
                              <span className="panel-action__dot" style={{backgroundColor: ROWAN.colour}}/>
                              <span className="panel-action__title">Your Colour</span>
                          </button>
                        </>}
                        <button type="button" className="panel-action soft-card">
                            <span className="panel-action__title">Clear Local Messages</span>
                        </button>
                    </div>
                </section>
            </div>

            <PlayerCardSample/>
        </div>
    );
}

// A chat (chatWindow.tsx): its bar with the Pinned button, the messages, and the box or the notice
function Chat({channel, description, pins, composer, notice = null, children}: {
    channel: string, description: string, pins: number, composer: boolean, notice?: string | null, children: ReactNode,
}) {
    return (
        <section className="panel chat-window" data-channel={channel}>
            <header className="panel__bar">
                <div className="panel__title">
                    <span className="panel__name">{channel}</span>
                    <span className="panel__desc">{description}</span>
                </div>
                <div className="pinned">
                    <button type="button" className="pinned__button" aria-label="Pinned messages">
                        <PinIcon/>
                        {pins > 0 && <span className="pinned__count">{pins}</span>}
                    </button>
                </div>
            </header>
            <div className="chat-window__body">
                <div className="message-area chat-window__messages thin-scrollbar">{children}</div>
            </div>
            <div className="chat-window__composer">
                {composer &&
                  <div className="chat-composer">
                      <div className="chat-composer__popups"/>
                      <div className="chat-composer__field">
                          <div className="chat-composer__editor">
                              {/* Slate's placeholder, as it draws it */}
                              <span style={{opacity: 0.333, pointerEvents: `none`, userSelect: `none`}}>Message #{channel}</span>
                          </div>
                          {/* The emoji button (fableUpdates2 task 65), inert like the rest of the sample */}
                          <button type="button" className="chat-composer__emoji" aria-label="Emoji" tabIndex={-1}>
                              <SmileIcon/>
                          </button>
                      </div>
                  </div>}
                {notice && <div className="chat-window__notice">{notice}</div>}
            </div>
        </section>
    );
}

// A message row (chatMessage.tsx): the avatar and header on the first row of a run, the time on hover otherwise
function Row({who, you, header = false, time, mention = false, children}: {
    who: Person, you: Person, header?: boolean, time: string, mention?: boolean, children: ReactNode,
}) {
    return (
        <div className={`msg ${header ? `msg--header` : ``} ${who.colour ? `msg--tinted` : ``} ${mention ? `msg--mention` : ``}`}
             style={who.colour ? {[`--msg-tint`]: who.colour} as CSSProperties : undefined}
             data-own={who.id === you.id ? `` : undefined} data-author={who.id}>
            <div className="msg__gutter">
                {header
                    ? <button type="button" className="player-card-trigger msg__avatar-trigger">
                        <span className="avatar-fallback msg__avatar msg__avatar--fallback">{who.name.charAt(0)}</span>
                    </button>
                    : <time className="msg__hover-time">{time}</time>}
            </div>
            <div className="msg__content">
                {header &&
                  <div className="msg__header">
                      <button type="button" className="player-card-trigger msg__name">{who.name}</button>
                      <time className="msg__time">Today at {time}</time>
                  </div>}
                {children}
            </div>
        </div>
    );
}

// A message's text (MessageBody, ChatMessageRenderer): a paragraph of spans and mention pills
function Text({children}: { children: ReactNode }) {
    return <div className="msg__body"><Paragraph>{children}</Paragraph></div>;
}

function Paragraph({children}: { children: ReactNode }) {
    return <div className="relative"><span>{children}</span></div>;
}

// A message with markdown (chatMessageRenderer.tsx, fableUpdates2 task 72): a quote line, then bold, italics, inline
// code and a spoiler, which opens on a click as in the chat
function MarkdownSample() {
    const [shown, setShown] = useState(false);
    return (
        <div className="msg__body">
            <blockquote className="msg__quote"><Paragraph>Turn back, travellers.</Paragraph></blockquote>
            <div className="relative">
                <span>The note is in </span><strong><span>red ink</span></strong><span>, still </span><em><span>wet</span></em>
                <span>, sealed </span><code className="msg__code">MXIV</code><span>. </span>
                {shown
                    ? <span className="msg__spoiler msg__spoiler--shown"><span>Someone watches from the top.</span></span>
                    : <span className="msg__spoiler" role="button" tabIndex={0} aria-label="Spoiler: show"
                            onClick={() => setShown(true)}><span>Someone watches from the top.</span></span>}
            </div>
        </div>
    );
}

function Mention({name}: { name: string }) {
    return <button type="button" className="player-card-trigger mention">@{name}</button>;
}

// GM Tools (gmTools.tsx), the General tab open
function GmToolsSample() {
    const players = [{who: ROWAN, character: `Corin`, stick: true}, {who: MIRA, character: `Sable`, stick: false},
        {who: TOBIN, character: `Brask`, stick: false}];
    return (
        <section className="panel tool-row__element">
            <header className="panel__bar">
                <div className="panel__title"><span className="panel__name">GM Tools</span></div>
                <div className="gm-tabs" role="tablist" aria-label="GM Tools">
                    <button type="button" role="tab" aria-selected className="gm-tabs__tab gm-tabs__tab--active">General</button>
                    <button type="button" role="tab" aria-selected={false} className="gm-tabs__tab">Display</button>
                    <button type="button" role="tab" aria-selected={false} className="gm-tabs__tab">Other</button>
                </div>
            </header>
            <div className="panel__body">
                <div className="gm-tab" role="tabpanel">
                    <p className="panel__hint">Click a player for options</p>
                    <div className="gm-players">
                        {players.map(({who, character, stick}) =>
                            <button key={who.id} type="button"
                                    className={`btn btn-sm ${stick ? `btn-primary` : `btn-ghost subtle-button`}`}>
                                {who.name}
                                <span className="gm-players__character">({character})</span>
                            </button>)}
                        <button type="button" className="btn btn-sm btn-ghost subtle-button gm-party">Ask the party</button>
                    </div>
                </div>
            </div>
        </section>
    );
}

// A player's Turn panel (playerSettingsDisplay.tsx): who has the talking stick
function TurnPanelSample() {
    return (
        <section className="panel tool-row__element">
            <header className="panel__bar">
                <div className="panel__title">
                    <span className="panel__name">Turn</span>
                    <span className="panel__desc">Talking stick</span>
                </div>
            </header>
            <div className="panel__body">
                <div className="talking-stick">
                    <span className="badge badge-primary badge-lg talking-stick__name">{ROWAN.name}</span>
                    <span className="panel__hint">has the talking stick</span>
                </div>
            </div>
        </section>
    );
}

// Mira's player card (playerCard.tsx), open; placed inside the sample (its transform holds the card's position: fixed)
function PlayerCardSample() {
    return (
        <div className="player-card popup-surface" style={{top: `19.5rem`, left: `41rem`}} role="dialog"
             aria-label={`${MIRA.name}'s profile`}>
            <header className="player-card__player">
                <span className="avatar-fallback player-card__avatar player-card__avatar--fallback">{MIRA.name.charAt(0)}</span>
                <div className="player-card__who">
                    <span className="player-card__name">{MIRA.name}</span>
                    <span className="badge badge-sm badge-primary badge-outline">Player</span>
                </div>
            </header>
            <div className="player-card__character">
                <div className="player-card__character-name">Sable</div>
                <div className="player-card__line">Elf · Ranger</div>
                <dl className="player-card__facts">
                    <div><dt>Level</dt><dd>3</dd></div>
                    <div className="player-card__hp">
                        <dt>Health</dt>
                        <dd>18 / 24</dd>
                    </div>
                </dl>
                <div className="player-card__bar player-card__bar--ok" role="meter" aria-label="Health"
                     aria-valuemin={0} aria-valuemax={24} aria-valuenow={18}>
                    <span style={{width: `75%`}}/>
                </div>
                <button type="button" className={`${SUBTLE_BUTTON_XS} player-card__sheet`}>View sheet</button>
            </div>
        </div>
    );
}

// Lucide "pin" icon (ISC license), as the Pinned button draws it
function PinIcon() {
    return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
             strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 17v5"/>
            <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>
        </svg>
    );
}

// Lucide "smile" icon (ISC license), as the chat box's emoji button (chatInput.tsx)
function SmileIcon() {
    return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
             strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10"/>
            <path d="M8 14s1.5 2 4 2 4-2 4-2"/>
            <line x1="9" x2="9.01" y1="9" y2="9"/>
            <line x1="15" x2="15.01" y1="9" y2="9"/>
        </svg>
    );
}
