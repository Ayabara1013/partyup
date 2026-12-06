import type {ReactNode} from "react";
import {useId, useRef} from "react";
import {SUBTLE_BUTTON} from "@/components/ui/buttonClasses";

type GmOptionDialogProps = {
    name: string;        // the button's label and the dialog's title
    count: ReactNode;    // after the name on the button: "3", "2 / 50", or "…" while loading
    className: string;   // the section's own block (gm-modifiers, gm-tags, ...), on the dialog's content
    onOpen?: () => void; // each time it opens (Modifiers loads its list again)
    children: ReactNode;
};

// One option of GM Tools' Other tab (fableUpdates2 task 70): a button with the option's name and count, opening the
// option in a dialog with the app's popup's look (popupModalContext.tsx: ✕, Escape or a click outside closes it). The
// dialog is drawn here, inside GM Tools, rather than in the app's popup, so its content gets the page's props and
// emotes while it's open. It stays in the page when closed (hidden, .gm-dialog), so a half-filled form is kept.
export default function GmOptionDialog({name, count, className, onOpen, children}: GmOptionDialogProps) {
    const ref = useRef<HTMLDialogElement>(null);
    const titleId = useId();

    const open = () => {
        ref.current?.showModal();
        onOpen?.();
    };

    return (
        <>
            <button type="button" className={`${SUBTLE_BUTTON} gm-options__button`} aria-haspopup="dialog"
                    onClick={open}>
                {name}
                <span className="gm-options__count">{count}</span>
            </button>
            <dialog ref={ref} className="modal gm-dialog" aria-labelledby={titleId}>
                <div className="modal-box popup-modal gm-dialog__box">
                    <form method="dialog">
                        <button className="btn btn-sm btn-circle btn-ghost popup-modal__close" aria-label="Close">✕</button>
                    </form>
                    <h1 id={titleId} className="popup-modal__title">{name}</h1>
                    <div className={className}>{children}</div>
                </div>
                <form method="dialog" className="modal-backdrop">
                    <button>close</button>
                </form>
            </dialog>
        </>
    );
}
