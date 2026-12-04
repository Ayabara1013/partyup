import type {FormEvent} from "react";
import {useState} from "react";
import toast from "react-hot-toast";
import type {TagNode} from "@/lib/assets/rollPrompts";
import {supabaseTags} from "@/lib/supabase/db/tags";

// GM Tools' "Tags" (fableUpdates2 task 36): the game's own tags (homebrew) and a form to add one. The GM puts a tag under
// a pack or homebrew node, names it, may give it other names, a core node it maps to and a formula; renames it (the old
// name keeps working when typed) or retires it (gone from the menu and typed prompts; old prompts still show it). The
// database functions add_tag, rename_tag and retire_tag check the parent, the names and the limits again.

const LABEL_MAX = 40;    // as add_tag and rename_tag allow
const NAMES_MAX = 10;    // other names given when adding
const FORMULA_MAX = 100;

// The path level a name gives, as add_tag makes it: "Sea Legs" -> "sea_legs"
const levelOf = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, `_`).replace(/^_+|_+$/g, ``);
// Other names as add_tag stores them, the way a typed prompt joins its words: "sea legs, Sailor" -> sea_legs, sailor
const namesOf = (text: string) =>
    [...new Set(text.split(`,`).map((n) => n.trim().toLowerCase().replace(/\s+/g, `_`)).filter(Boolean))];
// Brackets in pairs, none inside another ("1d20 + [wisdom] + 2"), as add_tag checks; the dice are read when rolled
const FORMULA_RE = /^[^[\]]*(\[[^[\]]+\][^[\]]*)*$/;

// What a tag rolls, as its prompt sends it
const rollsText = (n: Pick<TagNode, `formula` | `roll` | `label`>) => n.formula ?? `1d20 + [${n.roll ?? n.label.toLowerCase()}]`;
// A node in a list of choices: indented by its depth, with its path ("Constitution save (save>con)")
const optionText = (n: TagNode) => `${`  `.repeat(n.path.split(`>`).length - 1)}${n.label} (${n.path})`;
const byPath = (a: TagNode, b: TagNode) => a.path.localeCompare(b.path);

type TagEditorProps = {
    gameId: string;
    nodes: TagNode[] | null; // the game's tree; null until it has loaded, or when it can't be read
    onChanged: () => void;   // the page reads the tree again, so the menu, the dialog and prompts see the change
};

export default function TagEditor({gameId, nodes, onChanged}: TagEditorProps) {
    const [renaming, setRenaming] = useState<string | null>(null); // the id of the tag being renamed
    const [newLabel, setNewLabel] = useState(``);
    const [busy, setBusy] = useState(false);

    const homebrew = (nodes ?? []).filter((n) => n.layer === `homebrew`);
    // Live tags by path, then the retired ones
    const listed = [...homebrew.filter((n) => !n.deprecated).sort(byPath), ...homebrew.filter((n) => n.deprecated).sort(byPath)];
    const live = homebrew.filter((n) => !n.deprecated).length;
    const byId = new Map((nodes ?? []).map((n) => [n.id, n]));

    const rename = async (e: FormEvent, tag: TagNode) => {
        e.preventDefault();
        const label = newLabel.trim();
        if (!label || label.length > LABEL_MAX) return void toast.error(`A name: 1 to ${LABEL_MAX} characters.`);
        if (label === tag.label) return setRenaming(null);
        setBusy(true);
        const ok = await supabaseTags.set.rename(tag.id, label);
        setBusy(false);
        if (!ok) return;
        toast.success(`${tag.label} is now ${label}.`);
        setRenaming(null);
        onChanged();
    };

    const retire = async (tag: TagNode) => {
        setBusy(true);
        const ok = await supabaseTags.set.retire(tag.id);
        setBusy(false);
        if (!ok) return;
        toast.success(`${tag.label} retired.`);
        onChanged();
    };

    return (
        <details className="gm-tags">
            <summary>
                Tags
                <span className="gm-tags__count">{nodes ? live : `…`}</span>
            </summary>
            {!nodes && <p className="panel__hint">The tag tree hasn&apos;t loaded.</p>}
            {nodes && listed.length === 0 &&
              <p className="panel__hint">None yet. A tag added here is asked for like the pack&apos;s.</p>}
            {listed.length > 0 &&
              <ul className="gm-tags__list">
                  {listed.map((tag) => {
                      const core = tag.mapsTo ? byId.get(tag.mapsTo) : undefined;
                      return (
                          <li key={tag.id} className={`gm-tags__item ${tag.deprecated ? `gm-tags__item--retired` : ``}`}>
                              {renaming === tag.id
                                  ? <form className="gm-tags__rename" onSubmit={(e) => rename(e, tag)}>
                                      <input className="field__input" type="text" maxLength={LABEL_MAX} value={newLabel}
                                             aria-label={`New name for ${tag.label}`} autoFocus
                                             onChange={(e) => setNewLabel(e.target.value)}/>
                                      <button type="submit" className="btn btn-primary btn-xs" disabled={busy}>Save</button>
                                      <button type="button" className="btn btn-ghost btn-xs"
                                              onClick={() => setRenaming(null)}>Cancel</button>
                                  </form>
                                  : <span className="gm-tags__label">{tag.label}</span>}
                              <code className="gm-tags__path">{tag.path}</code>
                              <span className="gm-tags__detail">rolls <code>{rollsText(tag)}</code></span>
                              {core && <span className="gm-tags__detail">maps to {core.label}</span>}
                              {tag.aliases.length > 0 &&
                                <span className="gm-tags__detail">also {tag.aliases.join(`, `)}</span>}
                              {tag.deprecated
                                  ? <span className="gm-tags__detail">retired</span>
                                  : renaming !== tag.id && <>
                                  <button type="button" className="btn btn-ghost btn-xs" disabled={busy}
                                          onClick={() => {
                                              setRenaming(tag.id);
                                              setNewLabel(tag.label);
                                          }}>Rename</button>
                                  <button type="button" className="btn btn-ghost btn-xs" disabled={busy}
                                          onClick={() => retire(tag)}>Retire</button>
                              </>}
                          </li>
                      );
                  })}
              </ul>}
            {nodes && <TagForm gameId={gameId} nodes={nodes} onAdded={onChanged}/>}
        </details>
    );
}

type TagFormProps = {
    gameId: string;
    nodes: TagNode[];
    onAdded: () => void;
};

// Adding a tag: under which node (or at the top), its name, other names, the core node it maps to and what it rolls.
// The path it will get is shown before Add.
function TagForm({gameId, nodes, onAdded}: TagFormProps) {
    const [parentId, setParentId] = useState(``); // "": the top level
    const [label, setLabel] = useState(``);
    const [names, setNames] = useState(``);
    const [mapsTo, setMapsTo] = useState(``);     // "": the parent's
    const [formula, setFormula] = useState(``);
    const [saving, setSaving] = useState(false);

    // A parent is a live node of the game's pack or homebrew; maps to, a core node
    const parents = nodes.filter((n) => n.layer !== `core` && !n.deprecated).sort(byPath);
    const cores = nodes.filter((n) => n.layer === `core`).sort(byPath);
    const parent = parents.find((n) => n.id === parentId);
    const level = levelOf(label);
    const path = level ? (parent ? `${parent.path}>${level}` : level) : ``;

    const add = async (e: FormEvent) => {
        e.preventDefault();
        if (saving) return;
        const name = label.trim();
        if (!name || name.length > LABEL_MAX) return void toast.error(`A name: 1 to ${LABEL_MAX} characters.`);
        if (!level) return void toast.error(`The name needs a letter or a digit.`);
        const others = namesOf(names);
        if (others.length > NAMES_MAX || others.some((n) => n.length > LABEL_MAX)) {
            return void toast.error(`Other names: up to ${NAMES_MAX}, each up to ${LABEL_MAX} characters.`);
        }
        const dice = formula.trim();
        if (dice.length > FORMULA_MAX || !FORMULA_RE.test(dice)) {
            return void toast.error(`Rolls: dice such as 1d20 + [wisdom] + 2, up to ${FORMULA_MAX} characters.`);
        }
        setSaving(true);
        const id = await supabaseTags.set.add(gameId, {
            parentId: parentId || null, label: name, aliases: others, mapsTo: mapsTo || null, formula: dice || null,
        });
        setSaving(false);
        if (!id) return;
        toast.success(`${name} added as ${path}.`);
        setLabel(``);
        setNames(``);
        setFormula(``);
        onAdded();
    };

    return (
        <form className="gm-tags__form" onSubmit={add}>
            <label className="field">
                <span className="field__label">Under</span>
                <select className="field__input" value={parentId} onChange={(e) => setParentId(e.target.value)}>
                    <option value="">The top level</option>
                    {parents.map((n) => <option key={n.id} value={n.id}>{optionText(n)}</option>)}
                </select>
            </label>
            <label className="field">
                <span className="field__label">Name</span>
                <input className="field__input" type="text" maxLength={LABEL_MAX} placeholder="Sailing" value={label}
                       onChange={(e) => setLabel(e.target.value)}/>
            </label>
            <label className="field">
                <span className="field__label">Other names <span className="field__optional">optional</span></span>
                <input className="field__input" type="text" maxLength={200} placeholder="seafaring, boats" value={names}
                       onChange={(e) => setNames(e.target.value)}/>
            </label>
            <label className="field">
                <span className="field__label">Maps to <span className="field__optional">optional</span></span>
                <select className="field__input" value={mapsTo} onChange={(e) => setMapsTo(e.target.value)}>
                    <option value="">{parent ? `Same as ${parent.label}` : `Nothing`}</option>
                    {cores.map((n) => <option key={n.id} value={n.id}>{optionText(n)}</option>)}
                </select>
            </label>
            <label className="field">
                <span className="field__label">Rolls <span className="field__optional">optional</span></span>
                <input className="field__input" type="text" maxLength={FORMULA_MAX} value={formula}
                       placeholder={`1d20 + [${level ? label.trim().toLowerCase() : `name`}]`}
                       onChange={(e) => setFormula(e.target.value)}/>
            </label>
            <p className="gm-tags__preview">
                {path
                    ? <>Adds <code>{path}</code>, rolling <code>{formula.trim() || `1d20 + [${label.trim().toLowerCase()}]`}</code></>
                    : `Name the tag to see where it goes.`}
            </p>
            <button type="submit" className="btn btn-primary btn-sm gm-tags__add" disabled={saving}>
                {saving ? <span className="loading loading-spinner loading-xs"/> : `Add`}
            </button>
        </form>
    );
}
