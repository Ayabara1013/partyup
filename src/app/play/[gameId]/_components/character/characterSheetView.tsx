'use client'

import '@/styles/games/character.scss';
import {useEffect, useState} from "react";
import toast from "react-hot-toast";
import {usePopupModal} from "@/app/(context)/popupModalContext";
import {type CharacterRow, supabaseCharacter} from "@/lib/supabase/db/character";
import {supabaseItems} from "@/lib/supabase/db/items";
import type {CharacterSheet} from "@/lib/assets/classes/characterSheet";
import {type SheetSection, type SheetView, sheetView} from "@/lib/character/sheetView";
import SummaryStrip from "./summaryStrip";
import CharacterForm from "./characterForm";

type CharacterSheetViewProps = {
    characterId: string;
    playerName: string;
    userId?: string; // who is looking: the character's player may edit it (fableUpdates2 task 79)
    isGm?: boolean;  // the game's GM may edit any player's character (task 79)
};

// The sheet's title: the character's name once it's read
const sheetTitle = (view: SheetView | null | undefined, name: string) => view?.strip.title || name || `Character sheet`;

// A character's saved sheet, read-only (fableUpdates2 task 41): in the app's popup (task 53) and laid out like the
// creator (its summary strip, then its sections with the saved values in place of the fields). The sheet is read once
// when it opens, and its name becomes the popup's title; the popup's ✕, Escape and a click outside close it. Like the
// creator, the play page downloads it on demand.
// "Edit" (fableUpdates2 task 79), for the character's player and the GM while it isn't archived: the creator's form
// takes the view's place, filled in from the sheet; Cancel goes back, Save writes it and the sheet is read again.
// The game's items the character holds (fableUpdates2 task 82) are read with the sheet, each time it opens; if they
// can't be read, the sheet shows without them.
export default function CharacterSheetView({characterId, playerName, userId, isGm = false}: CharacterSheetViewProps) {
    const {setTitle} = usePopupModal();
    const [view, setView] = useState<SheetView | null | undefined>(undefined); // undefined while loading, null if the read failed
    const [row, setRow] = useState<CharacterRow | null>(null);
    const [editing, setEditing] = useState(false);
    const [reads, setReads] = useState(0); // one more after each save, so the sheet is read again

    useEffect(() => {
        let live = true;
        const items = supabaseItems.get.held(characterId).catch(() => null); // thrown (offline): the sheet without them
        Promise.all([supabaseCharacter.get.sheet(characterId), items] as const).then(([read, held]) => {
            if (!live) return;
            const shown = read ? sheetView(read.sheet, held ?? []) : null;
            setRow(read);
            setView(shown);
            setTitle(sheetTitle(shown, read?.name ?? ``));
        }).catch((error: unknown) => { // the sheet's read thrown: "Could not load this sheet." in place of the spinner
            console.error(`Could not load the sheet.`, error);
            if (live) setView(null);
        });
        return () => {
            live = false;
        };
    }, [characterId, setTitle, reads]);

    const name = row?.name ?? ``;
    const title = sheetTitle(view, name);
    const editable = !!view && !!row && !row.archived && (isGm || (!!userId && row.ownerUid === userId)) &&
        (row.sheet?.system === `dnd5e` || row.sheet?.system === `pf2e`);

    const startEditing = () => {
        setTitle(`Edit character`);
        setEditing(true);
    };
    const stopEditing = () => {
        setTitle(title);
        setEditing(false);
    };
    const save = async (sheet: CharacterSheet) => {
        // With the hit points the form opened with, so the GM's Apply meanwhile is kept (fableUpdates2 task 84)
        if (!await supabaseCharacter.set.update(sheet, row?.sheet?.hitPoints)) return false;
        toast.success(`Saved.`);
        setEditing(false);
        setView(undefined);
        setReads((n) => n + 1);
        return true;
    };

    if (editing && row && editable) {
        return <CharacterForm system={row.sheet.system} gameName={playerName} playerName={playerName} sheet={row.sheet}
                              onClose={stopEditing} onSubmit={save}/>;
    }

    return (
        <section className="character-form" aria-label={`${title}: character sheet`}>
            <p className="panel__desc character-form__desc">{[playerName, view?.systemLabel].filter(Boolean).join(` · `)}</p>

            <div className="panel__body character-form__body">
                {view === undefined &&
                  <div className="character-form__status"><span className="loading loading-spinner loading-md"/></div>}
                {view === null && <p className="character-form__status panel__hint">Could not load this sheet.</p>}
                {view && <>
                    <SummaryStrip {...view.strip}/>
                    {view.sections.map((section) => <SheetSectionView key={section.heading} section={section}/>)}
                </>}
            </div>

            {editable &&
              <footer className="character-form__footer panel__footer">
                  <button type="button" className="btn btn-sm btn-primary" onClick={startEditing}>Edit</button>
              </footer>}
        </section>
    );
}

// One of the creator's sections, its fields drawn as values
function SheetSectionView({section}: { section: SheetSection }) {
    return (
        <section className="character-form__section">
            <h3 className="character-form__heading">{section.heading}</h3>

            {section.kind === `values` &&
              <dl className={`character-form__grid ${section.long ? `character-form__grid--two` : ``}`}>
                  {section.items.map((item) =>
                      <div key={item.label} className={`sheet-value ${item.wide ? `character-form__span-3` : ``}`}>
                          <dt className="field__label">{item.label}</dt>
                          <dd className={`sheet-value__text ${section.long ? `sheet-value__text--long` : ``}`}>{item.value}</dd>
                          {item.note && <dd className="panel__hint">{item.note}</dd>}
                      </div>)}
              </dl>}

            {section.kind === `abilities` &&
              <div className="ability-grid">
                  {section.items.map((a) =>
                      <div key={a.ability} className={`ability-box soft-card ${a.isKey ? `ability-box--key` : ``}`} title={a.label}>
                          <span className="ability-box__label">{a.short}</span>
                          <span className="ability-box__value">{a.value}</span>
                          <span className="ability-box__mod">{a.mod || ` `}</span>
                      </div>)}
              </div>}

            {section.kind === `checks` &&
              <div className="skill-list">
                  {section.rows.map((row) =>
                      <div key={row.name} className={`skill-row ${row.trained ? `skill-row--trained` : ``}`}>
                          <span className="skill-row__name">
                              {row.name} {row.ability && <span className="skill-row__ability">{row.ability}</span>}
                          </span>
                          <span className="skill-row__total">{row.total}</span>
                          <span className="skill-row__training">{row.training}</span>
                      </div>)}
              </div>}

            {section.kind === `attacks` &&
              section.items.map((attack, i) =>
                  <div key={i} className="sheet-attack soft-card">
                      <span className="sheet-attack__name">{attack.name}</span>
                      <span className="sheet-attack__bonus">{attack.bonus}</span>
                      <span className="sheet-attack__damage">{attack.damage}</span>
                      {attack.notes && <span className="sheet-attack__notes panel__hint">{attack.notes}</span>}
                  </div>)}

            {section.kind === `items` &&
              section.items.map((item) =>
                  <div key={item.id} className="sheet-item soft-card">
                      <span className="sheet-item__name">
                          {item.name}{item.quantity && <span className="sheet-item__quantity"> {item.quantity}</span>}
                      </span>
                      {item.equipped && <span className="sheet-item__equipped">Equipped</span>}
                      <span className="sheet-item__line">{item.line}</span>
                      {item.description && <span className="sheet-item__text panel__hint">{item.description}</span>}
                  </div>)}
        </section>
    );
}
