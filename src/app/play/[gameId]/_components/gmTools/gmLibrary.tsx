import {useEffect, useRef, useState} from "react";
import {SUBTLE_BUTTON} from "@/components/ui/buttonClasses";
import {LibraryEntry, PictureAddress, supabaseLibrary} from "@/lib/supabase/db/library";
import {blockStats, libraryFields, matchesSearch} from "@/lib/assets/libraryStats";
import LibraryEntryDialog, {LibraryPicture} from "@/app/play/[gameId]/_components/gmTools/libraryEntryDialog";

type GmLibraryProps = {
    gameId: string;
    gmUid: string;                          // "Show" posts the card as the GM (task 73)
    players: { id: string, name: string }[]; // the seated players, for "Show"
    system: string | undefined; // the game's system: its stat block (libraryStats.ts)
    active: boolean;            // the Library tab is shown: the list loads again each time it is
};

const ADDRESS_MARGIN_MS = 5 * 60 * 1000; // an address that expires within five minutes is asked for again

const byName = (a: LibraryEntry, b: LibraryEntry) => a.name.localeCompare(b.name);

// GM Tools' Library tab (fableUpdates2 task 68): the game's people and creatures, seen only by its GM. A search field
// (name and notes) and "New entry", then the entries as blocks: the picture (or the name's first letter), the name and
// a few stats. A block opens the entry in the library's popup (libraryEntryDialog.tsx). The list loads each time the
// tab is opened and after each change; uploaded pictures' addresses are kept until near their hour's end, so the
// browser's cache serves the pictures again (Free egress), and a picture that fails asks for its address once more.
// A block of an entry shown to players says "Shown" (task 73).
export default function GmLibrary({gameId, gmUid, players, system, active}: GmLibraryProps) {
    const fields = libraryFields(system);
    const [list, setList] = useState<LibraryEntry[] | null>(null);
    const [addresses, setAddresses] = useState<Map<string, PictureAddress>>(new Map());
    const [version, setVersion] = useState(0); // bumped to load again
    const [query, setQuery] = useState(``);
    const [shownId, setShownId] = useState<string | null>(null); // the popup's entry; `new` for a new one
    const dialog = useRef<HTMLDialogElement>(null);
    const known = useRef(new Map<string, PictureAddress>()); // the addresses had so far
    const retried = useRef(new Set<string>());               // pictures whose address was asked for again

    const reload = () => setVersion((v) => v + 1);

    useEffect(() => {
        if (!active) return;
        let live = true;
        void (async () => {
            const rows = await supabaseLibrary.get.list(gameId);
            if (!live || !rows) return;
            setList(rows);
            const soon = Date.now() + ADDRESS_MARGIN_MS;
            const need = [...new Set(rows.map((r) => r.imagePath).filter((p) => p && !((known.current.get(p)?.expires ?? 0) > soon)))];
            if (need.length === 0) return;
            const found = await supabaseLibrary.pictures.addresses(need);
            if (!live || !found) return;
            found.forEach((address, path) => known.current.set(path, address));
            setAddresses(new Map(known.current));
        })();
        return () => {
            live = false;
        };
    }, [gameId, active, version]);

    // An uploaded picture that didn't load (its address expired early, or the picture was just uploaded elsewhere):
    // its address is asked for once more
    const pictureFailed = async (entry: LibraryEntry) => {
        const path = entry.imagePath;
        if (!path || retried.current.has(path)) return;
        retried.current.add(path);
        const found = await supabaseLibrary.pictures.addresses([path]);
        const address = found?.get(path);
        if (!address) return;
        known.current.set(path, address);
        setAddresses(new Map(known.current));
    };
    const pictureOf = (entry: LibraryEntry) => entry.imageUrl || addresses.get(entry.imagePath)?.url;

    const open = (id: string) => {
        setShownId(id);
        dialog.current?.showModal();
    };
    // Saved, added or copied: in the list at once (the popup shows it), then the list and addresses load again
    const saved = (entry: LibraryEntry) => {
        setList((rows) => [...(rows ?? []).filter((r) => r.id !== entry.id), entry].sort(byName));
        setShownId(entry.id);
        reload();
    };
    const deleted = (entry: LibraryEntry) => {
        dialog.current?.close();
        setShownId(null);
        setList((rows) => (rows ?? []).filter((r) => r.id !== entry.id));
    };

    const shownEntries = (list ?? []).filter((e) => matchesSearch(e.name, e.notes, query));

    return (
        <div className="gm-library">
            <div className="gm-library__bar">
                <input className="field__input gm-library__search" type="search" placeholder="Search" value={query}
                       aria-label="Search the library" onChange={(e) => setQuery(e.target.value)}/>
                <button type="button" className={SUBTLE_BUTTON} aria-haspopup="dialog" onClick={() => open(`new`)}>
                    New entry
                </button>
            </div>
            {list === null && <p className="panel__hint">Loading the library…</p>}
            {list?.length === 0 &&
              <p className="panel__hint">No entries yet. The people and creatures you add here are seen only by
                  you.</p>}
            {list && list.length > 0 && shownEntries.length === 0 &&
              <p className="panel__hint">No entry matches &quot;{query.trim()}&quot;.</p>}
            {shownEntries.length > 0 &&
              <div className="gm-library__grid">
                  {shownEntries.map((entry) => {
                      const stats = blockStats(fields, entry.stats);
                      const isShown = entry.shownAll || entry.shownTo.length > 0;
                      return (
                          <button key={entry.id} type="button" className="gm-library__block" aria-haspopup="dialog"
                                  onClick={() => open(entry.id)}>
                              <span className="gm-library__picture">
                                  <span className="gm-library__initial" aria-hidden="true">{entry.name.charAt(0)}</span>
                                  <LibraryPicture src={pictureOf(entry)} alt=""
                                                  onFail={() => void pictureFailed(entry)}/>
                              </span>
                              <span className="gm-library__name">{entry.name}</span>
                              {(stats || isShown) &&
                                <span className="gm-library__stats">
                                    {stats}{stats && isShown && ` · `}
                                    {isShown && <span className="gm-library__shown">Shown</span>}
                                </span>}
                          </button>
                      );
                  })}
              </div>}
            <LibraryEntryDialog dialogRef={dialog} gameId={gameId} gmUid={gmUid} players={players} fields={fields}
                                entry={list?.find((e) => e.id === shownId) ?? null} isNew={shownId === `new`}
                                pictureOf={pictureOf} onPictureFail={(entry) => void pictureFailed(entry)}
                                onSaved={saved} onDeleted={deleted}/>
        </div>
    );
}
