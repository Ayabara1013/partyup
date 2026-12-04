import {useEffect, useId, useRef, useState} from "react";
import {gameSystems} from "@/lib/assets/gameSystems";
import {safetyChecks, SAFETY_COLUMNS} from "@/lib/assets/safetyChecks";
import SearchSelect from "@/components/ui/searchSelect";

export type DiscoverFilterState = {
    search: string;
    sortBy: `time` | `name`;
    systems: string[];
    safetyChecks: string[]; // sc0..sc3 columns that must be on
    hideAgeRestricted: boolean;
    premade: string | null; // only games running this premade campaign; null = any
};

export const DEFAULT_FILTERS: DiscoverFilterState = {
    search: ``,
    sortBy: `time`,
    systems: gameSystems.array.map((s) => s.value),
    safetyChecks: [],
    hideAgeRestricted: true,
    premade: null,
};

type DiscoverFiltersProps = {
    filters: DiscoverFilterState;
    onChange: (filters: DiscoverFilterState) => void;
};

const toggle = (list: string[], value: string) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

// A chosen premade campaign stays only while one of the ticked systems lists it
const keepPremade = (systems: string[], premade: string | null) =>
    premade && gameSystems.array.some((s) => systems.includes(s.value) && s.premade.includes(premade)) ? premade : null;

// The Filters button's badge: how many of the popover's settings differ from the defaults. The systems narrowed, a
// premade campaign and age-restricted games shown count one each, every required safety tool one.
const changedCount = (filters: DiscoverFilterState) =>
    (DEFAULT_FILTERS.systems.every((s) => filters.systems.includes(s)) ? 0 : 1)
    + (filters.premade ? 1 : 0)
    + filters.safetyChecks.length
    + (filters.hideAgeRestricted === DEFAULT_FILTERS.hideAgeRestricted ? 0 : 1);

// Discover's filter bar (fableUpdates2 task 62): the search, the sort and a Filters button in one row above the results
// (two rows on a phone: discover.scss). The button opens a popover with the other filters and Reset; each change
// applies at once and the popover stays open. It closes with the button, a click outside it, or Escape.
export default function DiscoverFilters({filters, onChange}: DiscoverFiltersProps) {
    const set = (patch: Partial<DiscoverFilterState>) => onChange({...filters, ...patch});
    const [open, setOpen] = useState(false);
    const menuRef = useRef<HTMLDivElement | null>(null);
    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const popoverId = useId();

    // While open, as the Pinned popover (pinnedChatMessages.tsx): a click outside the button and the popover closes
    // it, and so does Escape, except one already handled (the premade campaign's open list closes only itself:
    // searchSelect.tsx) or one ending an input method's candidates. Escape from inside puts the focus back on the button.
    useEffect(() => {
        if (!open) return;
        const onPointerDown = (e: PointerEvent) => {
            if (!menuRef.current?.contains(e.target as Node)) setOpen(false);
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== `Escape` || e.defaultPrevented || e.isComposing) return;
            if (menuRef.current?.contains(document.activeElement)) buttonRef.current?.focus();
            setOpen(false);
        };
        document.addEventListener(`pointerdown`, onPointerDown);
        document.addEventListener(`keydown`, onKeyDown);
        return () => {
            document.removeEventListener(`pointerdown`, onPointerDown);
            document.removeEventListener(`keydown`, onKeyDown);
        };
    }, [open]);

    // The premade campaigns of the ticked systems, grouped by system
    const premadeGroups = gameSystems.array
        .filter((s) => filters.systems.includes(s.value) && s.premade.length > 0)
        .map((s) => ({label: s.title, options: s.premade}));
    const count = changedCount(filters);

    return (
        <section className="panel discover__filters">
            <div className="discover-filters">
                <input className="field__input discover-filters__search" type="search" value={filters.search}
                       aria-label="Search" placeholder="Name, description or tag (separate with ;)"
                       onChange={(e) => set({search: e.target.value})}/>

                <label className="discover-filters__sort">
                    <span className="discover-filters__sort-label">Sort</span>
                    <select className="field__input" value={filters.sortBy}
                            onChange={(e) => set({sortBy: e.target.value as DiscoverFilterState[`sortBy`]})}>
                        <option value="time">Newest</option>
                        <option value="name">Name</option>
                    </select>
                </label>

                <div className="discover-filters__menu" ref={menuRef}>
                    <button type="button" ref={buttonRef} className="btn btn-sm discover-filters__button"
                            aria-expanded={open} aria-controls={open ? popoverId : undefined}
                            aria-label={count > 0 ? `Filters, ${count} changed` : `Filters`}
                            onClick={() => setOpen((o) => !o)}>
                        Filters
                        {count > 0 && <span className="badge badge-primary badge-sm discover-filters__count">{count}</span>}
                    </button>

                    {open &&
                      <div id={popoverId} role="dialog" aria-label="Filters"
                           className="discover-filters__popover popup-surface">
                          <div className="discover-filters__popover-bar">
                              <span className="panel__name">Filters</span>
                              <button type="button" className="btn btn-xs btn-ghost"
                                      onClick={() => onChange(DEFAULT_FILTERS)}>Reset</button>
                          </div>

                          <fieldset className="field">
                              <legend className="field__label">Systems</legend>
                              {gameSystems.array.map((system) =>
                                  <label key={system.value} className="discover-filters__check">
                                      <input type="checkbox" className="checkbox checkbox-primary checkbox-sm"
                                             checked={filters.systems.includes(system.value)}
                                             onChange={() => {
                                                 const systems = toggle(filters.systems, system.value);
                                                 set({systems, premade: keepPremade(systems, filters.premade)});
                                             }}/>
                                      {system.title}
                                  </label>
                              )}
                          </fieldset>

                          {premadeGroups.length > 0 &&
                            <div className="field">
                                <label className="field__label" htmlFor="discover-premade">Premade campaign</label>
                                <SearchSelect id="discover-premade" groups={premadeGroups} value={filters.premade}
                                              noneLabel="Any" onChange={(premade) => set({premade})}/>
                            </div>}

                          <fieldset className="field">
                              <legend className="field__label">Safety tools required</legend>
                              {safetyChecks.array.map((check, i) =>
                                  <label key={check.value} className="discover-filters__check">
                                      <input type="checkbox" className="checkbox checkbox-primary checkbox-sm"
                                             checked={filters.safetyChecks.includes(SAFETY_COLUMNS[i])}
                                             onChange={() => set({safetyChecks: toggle(filters.safetyChecks, SAFETY_COLUMNS[i])})}/>
                                      {check.title}
                                  </label>
                              )}
                          </fieldset>

                          <label className="discover-filters__check">
                              <input type="checkbox" className="toggle toggle-primary toggle-sm"
                                     checked={filters.hideAgeRestricted}
                                     onChange={(e) => set({hideAgeRestricted: e.target.checked})}/>
                              Hide age-restricted games
                          </label>
                      </div>}
                </div>
            </div>
        </section>
    );
}
