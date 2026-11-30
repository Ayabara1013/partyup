'use client'

import '@/styles/games/character.scss';
import {useEffect, useState} from "react";
import {supabaseCharacter} from "@/lib/supabase/db/character";
import {type SheetSection, type SheetView, sheetView} from "@/lib/character/sheetView";
import SummaryStrip from "./summaryStrip";

type CharacterSheetViewProps = {
    characterId: string;
    playerName: string;
    onClose: () => void;
};

// A character's saved sheet, read-only (fableUpdates2 task 41): in the creator's popup over the Canon chat and laid out
// like the creator (its summary strip, then its sections with the saved values in place of the fields). The sheet is
// read once when it opens; Escape and ✕ close it. Like the creator, the play page downloads it on demand.
export default function CharacterSheetView({characterId, playerName, onClose}: CharacterSheetViewProps) {
    const [view, setView] = useState<SheetView | null | undefined>(undefined); // undefined while loading, null if the read failed
    const [name, setName] = useState(``);

    useEffect(() => {
        let live = true;
        supabaseCharacter.get.sheet(characterId).then((row) => {
            if (!live) return;
            setName(row?.name ?? ``);
            setView(row ? sheetView(row.sheet) : null);
        });
        return () => {
            live = false;
        };
    }, [characterId]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === `Escape`) onClose();
        };
        document.addEventListener(`keydown`, onKey);
        return () => document.removeEventListener(`keydown`, onKey);
    }, [onClose]);

    const title = view?.strip.title || name || `Character sheet`;

    return (
        <div className="character-popup">
            <section className="panel character-form" role="dialog" aria-label={`${title}: character sheet`}>
                <header className="panel__bar">
                    <div className="panel__title">
                        <span className="panel__name">{title}</span>
                        <span className="panel__desc">{[playerName, view?.systemLabel].filter(Boolean).join(` · `)}</span>
                    </div>
                    <button type="button" className="btn btn-sm btn-ghost btn-circle" onClick={onClose} aria-label="Close">✕</button>
                </header>

                <div className="panel__body character-form__body">
                    {view === undefined &&
                      <div className="character-form__status"><span className="loading loading-spinner loading-md"/></div>}
                    {view === null && <p className="character-form__status panel__hint">Could not load this sheet.</p>}
                    {view && <>
                        <SummaryStrip {...view.strip}/>
                        {view.sections.map((section) => <SheetSectionView key={section.heading} section={section}/>)}
                    </>}
                </div>
            </section>
        </div>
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
        </section>
    );
}
