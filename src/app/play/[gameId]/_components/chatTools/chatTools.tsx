import {useState} from "react";
import toast from "react-hot-toast";
import {usePopupModal} from "@/app/(context)/popupModalContext";
import ChatColourPicker from "@/components/ui/chatColourPicker";
import {useLinkTrust} from "@/app/play/[gameId]/_components/linkTrust";

// A game's member as the game lists carry them (game.ts), with their chat colour (fableUpdates2 task 22)
type Member = { id: string, chatColor?: string | null } | null | undefined;

type ChatToolsProps = {
    isGm: boolean,
    players: Member[],
    userId: string | undefined,
    // Create Character (task 48): given only once the player's seat has been read, while they have no living
    // character, in a game whose system the creator supports; allowed once the GM allows a new character
    create: { allowed: boolean, open: () => void, preload: () => void } | null,
    // View Character (task 41): the player's own character's sheet, given only while they have one
    view: { open: () => void, preload: () => void } | null,
    // Drops this game's cached chat log and re-downloads every message (useGameMessages)
    reload: () => Promise<void>,
};

// The tool row's Chat Tools panel (was Dev. Misc in the play page, fableUpdates2 task 52): small buttons; what each
// does is its title, shown on hover (task 39)
export default function ChatTools({isGm, players, userId, create, view, reload}: ChatToolsProps) {
    const {showModal, hideModal, setTitle, setModalChildren} = usePopupModal();

    // A player's chat colour (task 40): theirs from the game's members, which the page recolours after a save
    // (withReloadedColours); the picker opens in the shared popup, fresh each time, and Save closes it
    const colour = players.find((p) => p?.id === userId)?.chatColor ?? null;
    const openColourPicker = () => {
        setTitle(`Your colour`);
        setModalChildren(<ChatColourPicker key={Date.now()} onSaved={hideModal}/>);
        showModal();
    };

    async function clearLocalMessages() {
        await reload();
        toast.success(`Cleared local messages and reloaded chat.`);
    }

    // Whether this game's links open without the warning (fableUpdates2 task 67, linkTrust.tsx): a toggle, always shown
    // on the play page; off until the trust is read. It waits while a change saves, so two quick clicks don't race.
    const linkTrust = useLinkTrust();
    const [savingTrust, setSavingTrust] = useState(false);
    async function trustLinks(on: boolean) {
        if (!linkTrust) return;
        setSavingTrust(true);
        const saved = await linkTrust.setTrusted(on);
        setSavingTrust(false);
        if (saved) toast.success(on ? `Links in this game open without asking.` : `Links in this game will ask before opening again.`);
    }

    return (
        <section className='panel tool-row__element'>
            <header className='panel__bar'>
                <div className='panel__title'>
                    <span className='panel__name'>Chat Tools</span>
                </div>
            </header>
            <div className='panel__body panel__actions'>
                {create &&
                  <button className="panel-action soft-card" disabled={!create.allowed} onClick={create.open}
                          onPointerEnter={create.allowed ? create.preload : undefined}
                          onFocus={create.allowed ? create.preload : undefined}
                          title={create.allowed
                              ? `Build your character sheet for this game.`
                              : `Ask your GM to allow a new character.`}>
                      <span className="panel-action__title">Create Character</span>
                  </button>
                }
                {view &&
                  <button className="panel-action soft-card" title="Your character's sheet."
                          onClick={view.open} onPointerEnter={view.preload} onFocus={view.preload}>
                      <span className="panel-action__title">View Character</span>
                  </button>
                }
                {/* A player's chat colour, also on the Settings page (task 22) */}
                {!isGm &&
                  <button className="panel-action soft-card" onClick={openColourPicker}
                          title="Tints your messages in every game, for everyone.">
                      <span className="panel-action__dot" style={{backgroundColor: colour ?? undefined}}/>
                      <span className="panel-action__title">Your Colour</span>
                  </button>
                }
                <button className="panel-action soft-card" onClick={clearLocalMessages}
                        title="Messages are cached in your browser. Clear them to re-download this game's chat.">
                    <span className="panel-action__title">Clear Local Messages</span>
                </button>
                {linkTrust &&
                  <label className="panel-action soft-card"
                         title={linkTrust.trusted
                             ? `Links in this game open without a warning. Turn off to be asked again.`
                             : `Links in this game ask before opening. Turn on to open them without asking.`}>
                      <span className="panel-action__title">Trusted Links</span>
                      <input type="checkbox" className="toggle toggle-primary toggle-sm" checked={linkTrust.trusted}
                             disabled={savingTrust} onChange={(e) => void trustLinks(e.target.checked)}/>
                  </label>
                }
            </div>
        </section>
    );
}
