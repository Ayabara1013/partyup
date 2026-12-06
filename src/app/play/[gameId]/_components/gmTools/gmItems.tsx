import {useEffect, useRef, useState} from "react";
import {SUBTLE_BUTTON} from "@/components/ui/buttonClasses";
import {GameItem, Holding, supabaseItems} from "@/lib/supabase/db/items";
import {itemFields, itemLine} from "@/lib/assets/itemFields";
import {matchesSearch} from "@/lib/assets/libraryStats";
import type {RosterEntry} from "@/lib/supabase/db/character";
import ItemDialog, {GiveTarget} from "@/app/play/[gameId]/_components/gmTools/itemDialog";

type GmItemsProps = {
    gameId: string;
    system: string | undefined;              // the game's system: an item's fields (itemFields.ts)
    roster: RosterEntry[];                   // the seats: their living characters can be given items
    players: { id: string, name: string }[]; // the seated players' names, beside their characters'
    active: boolean;                         // the Items tab is shown: the list loads again each time it is
};

const byName = (a: GameItem, b: GameItem) => a.name.localeCompare(b.name);

// GM Tools' Items tab (fableUpdates2 task 82): the game's items, kept by its GM. A search field (name and
// description) and "New item", then the items as rows: the name over its line ("Weapon · 15 gp · held by 2"). A row
// opens the item in its popup (itemDialog.tsx), where the GM gives it to characters and takes it back. The items and
// who holds them load each time the tab is opened and after each change. Players see an item only while a character
// in their game holds it, on that character's sheet.
export default function GmItems({gameId, system, roster, players, active}: GmItemsProps) {
    const fields = itemFields(system);
    const [list, setList] = useState<GameItem[] | null>(null);
    const [holdings, setHoldings] = useState<Holding[]>([]);
    const [version, setVersion] = useState(0); // bumped to load again
    const [query, setQuery] = useState(``);
    const [shownId, setShownId] = useState<string | null>(null); // the popup's item; `new` for a new one
    const dialog = useRef<HTMLDialogElement>(null);
    const changing = useRef(0); // holder changes being saved: a load that lands meanwhile keeps the holdings shown

    const reload = () => setVersion((v) => v + 1);

    useEffect(() => {
        if (!active) return;
        let live = true;
        void (async () => {
            const [items, held] = await Promise.all([supabaseItems.get.list(gameId), supabaseItems.get.holdings(gameId)]);
            if (!live) return;
            if (items) setList(items);
            if (held && changing.current === 0) setHoldings(held);
        })();
        return () => {
            live = false;
        };
    }, [gameId, active, version]);

    // The living characters, for "Give to": "Brakka (Tony Pham)"
    const characters: GiveTarget[] = roster.flatMap((seat) => seat.character ? [{
        id: seat.character.id, name: seat.character.name, player: players.find((p) => p.id === seat.userId)?.name ?? ``,
    }] : []);

    const open = (id: string) => {
        setShownId(id);
        dialog.current?.showModal();
    };
    // Saved or added: in the list at once (the popup shows it), then the list loads again
    const saved = (item: GameItem) => {
        setList((rows) => [...(rows ?? []).filter((r) => r.id !== item.id), item].sort(byName));
        setShownId(item.id);
        reload();
    };
    const deleted = (item: GameItem) => {
        dialog.current?.close();
        setShownId(null);
        setList((rows) => (rows ?? []).filter((r) => r.id !== item.id));
        setHoldings((rows) => rows.filter((h) => h.itemId !== item.id));
    };
    // A holder's count or Equipped (0 takes the item back): shown at once, then saved, then who holds what loads
    // again, which also puts back a change that failed. True when saved.
    const changeHeld = async (holding: Holding, quantity: number, equipped?: boolean) => {
        changing.current += 1;
        setHoldings((rows) => quantity === 0
            ? rows.filter((h) => h.id !== holding.id)
            : rows.map((h) => h.id === holding.id ? {...h, quantity, equipped: equipped ?? h.equipped} : h));
        const ok = await supabaseItems.set.held(holding.id, quantity, equipped);
        changing.current -= 1;
        reload();
        return ok;
    };

    const holdersOf = (itemId: string) => holdings.filter((h) => h.itemId === itemId);
    const shownItems = (list ?? []).filter((item) => matchesSearch(item.name, item.description, query));

    return (
        <div className="gm-items">
            <div className="gm-items__bar">
                <input className="field__input gm-items__search" type="search" placeholder="Search" value={query}
                       aria-label="Search the items" onChange={(e) => setQuery(e.target.value)}/>
                <button type="button" className={SUBTLE_BUTTON} aria-haspopup="dialog" onClick={() => open(`new`)}>
                    New item
                </button>
            </div>
            {list === null && <p className="panel__hint">Loading the items…</p>}
            {list?.length === 0 &&
              <p className="panel__hint">No items yet. Players see an item once you give it to their character.</p>}
            {list && list.length > 0 && shownItems.length === 0 &&
              <p className="panel__hint">No item matches &quot;{query.trim()}&quot;.</p>}
            {shownItems.length > 0 &&
              <div className="gm-items__list">
                  {shownItems.map((item) => {
                      const holders = holdersOf(item.id).length;
                      return (
                          <button key={item.id} type="button" className="gm-items__row" aria-haspopup="dialog"
                                  onClick={() => open(item.id)}>
                              <span className="gm-items__name">{item.name}</span>
                              <span className="gm-items__line">
                                  {itemLine(fields, item.kind, item.details)}{holders > 0 && ` · held by ${holders}`}
                              </span>
                          </button>
                      );
                  })}
              </div>}
            <ItemDialog dialogRef={dialog} gameId={gameId} fields={fields} characters={characters}
                        item={list?.find((i) => i.id === shownId) ?? null} isNew={shownId === `new`}
                        holdings={shownId ? holdersOf(shownId) : []}
                        onSaved={saved} onDeleted={deleted} onGiven={reload} onChangeHeld={changeHeld}/>
        </div>
    );
}
