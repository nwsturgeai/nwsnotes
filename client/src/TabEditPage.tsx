import { useState, type FormEvent } from "react";
import {
  ALL_TAB_NAME,
  isLongForm,
  lifetimeOf,
  LIFETIME_BIN,
  PROPERTIES_CATEGORY,
  PROPERTIES_CATEGORY_ID,
  SPOKEN_NAME_MAX_LENGTH,
  TAB_NAME_MAX_LENGTH,
  validProperties,
  isMenuTab,
  menuMembers,
  validateMenuTab,
  validateNoteTab,
  validateTab,
  withoutMarkers,
  type Category,
  type Note,
  type Tab,
  type TabLayout,
  type TabPlacement,
  type TabRequest,
} from "@nwsnotes/shared";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faXmark } from "@fortawesome/free-solid-svg-icons";
import { ApiError, api } from "./api";
import { ParentDialog } from "./ParentDialog";
import { shortTitle } from "./parents";
import { SaveBar } from "./SaveBar";
import { TagPickers, type TagSelection } from "./TagPickers";
import "./TabEditPage.css";

interface Props {
  /**
   * "new" to add a tab; "new-note" to pin a long note as a tab; "new-menu" to add a menu tab; "all" for
   * the built-in tab, whose only setting is where it shows.
   */
  id: number | "new" | "new-note" | "new-menu" | "all";
  tabs: Tab[];
  /** Every note the user can see, for choosing the long note to pin, or a tab's parent notes. */
  notes: Note[];
  /** Where the built-in "All" tab shows. */
  allTabPlacement: TabPlacement;
  /** Whether the built-in "All" tab shows child notes under their parents. */
  allTabHierarchy: boolean;
  onAllTabSaved: (settings: { placement: TabPlacement; hierarchy: boolean }) => void;
  categories: Category[];
  onSaved: (tab: Tab) => void;
  onDeleted: (id: number) => void;
  /** Returns to the settings page (after saving, cancelling or deleting). */
  onClose: () => void;
  onSessionExpired: () => void;
}

/** Adding and editing a tab share this page. */
export function TabEditPage(props: Props) {
  if (props.id === "all") return <AllTabForm {...props} />;
  const existing = typeof props.id === "number" ? props.tabs.find((t) => t.id === props.id) : undefined;
  if (typeof props.id === "number" && !existing) {
    return (
      <main className="settings-page">
        <h1>Tab not found</h1>
        <p>There is no tab with id {props.id}. It may have been deleted on another page.</p>
        <button type="button" className="button" onClick={props.onClose}>
          Back to settings
        </button>
      </main>
    );
  }
  // Keyed so that switching between tabs starts a fresh form.
  if (props.id === "new-menu" || (existing && isMenuTab(existing))) return <MenuTabForm key={String(props.id)} {...props} existing={existing} />;
  if (props.id === "new-note" || existing?.noteId !== undefined) return <NoteTabForm key={String(props.id)} {...props} existing={existing} />;
  return <TabForm key={String(props.id)} {...props} existing={existing} />;
}

function TabForm({
  tabs,
  notes,
  categories,
  existing,
  onSaved,
  onDeleted,
  onClose,
  onSessionExpired,
}: Props & { existing: Tab | undefined }) {
  // The form starts from the saved tab and isn't changed by live updates while open.
  const [name, setName] = useState(existing?.name ?? "");
  const [spokenName, setSpokenName] = useState(existing?.spokenName ?? "");
  /**
   * Each category's ticked tags, and its crossed ones as their negative ids, as the tri-state check-lists
   * hold them. (Lifetime's tags are negative, so crossed they're positive: within one category that's
   * never ambiguous.)
   */
  const [selection, setSelection] = useState<TagSelection>(() =>
    Object.fromEntries((existing?.categories ?? []).map((filter) => [filter.categoryId, [...filter.tagIds, ...(filter.notTagIds ?? []).map((id) => -id)]])),
  );
  /** A category's ticked and crossed tags, in tag order. */
  const ticksOf = (category: Category) => category.tags.filter((tag) => (selection[category.id] ?? []).includes(tag.id)).map((tag) => tag.id);
  const crossesOf = (category: Category) => category.tags.filter((tag) => (selection[category.id] ?? []).includes(-tag.id)).map((tag) => tag.id);
  /** The Properties rules: a ticked rule's id, or a crossed one's negative. */
  const [properties, setProperties] = useState<number[]>(() => validProperties(existing?.properties));
  /** The parent notes the tab is limited to, in order (the first is new notes' parent). Notes since deleted are left out. */
  const [parents, setParents] = useState<number[]>(() => (existing?.parents ?? []).filter((id) => notes.some((note) => note.id === id)));
  /** The Parent pop-up is open, to add a parent note. */
  const [choosingParent, setChoosingParent] = useState(false);
  const [placement, setPlacement] = useState<TabPlacement>(existing?.placement ?? "top");
  const [menuId, setMenuId] = useState<number | undefined>(() => startingMenuId(existing, tabs));
  const [hierarchy, setHierarchy] = useState(existing?.hierarchy === true);
  const [similarNotes, setSimilarNotes] = useState(existing?.similarNotes === true);
  const [layout, setLayout] = useState<TabLayout>(existing?.layout ?? "list");
  // A sort by a category that's gone (e.g. "Shared with me", once nothing is shared) starts cleared.
  const [sortCategoryId, setSortCategoryId] = useState<number | undefined>(() =>
    categories.some((category) => category.id === existing?.sortCategoryId) ? existing?.sortCategoryId : undefined,
  );
  const [untaggedFirst, setUntaggedFirst] = useState(existing?.untaggedFirst === true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  /** Runs a save or delete, showing any failure on the page and keeping the edits. */
  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setError(`${failure}: ${err instanceof Error ? err.message : String(err)}`);
      setBusy(false);
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const request: TabRequest = {
      name,
      // Categories with nothing ticked or crossed aren't part of the filter.
      categories: categories.flatMap((category) => {
        const tagIds = ticksOf(category);
        const notTagIds = crossesOf(category);
        return tagIds.length > 0 || notTagIds.length > 0 ? [{ categoryId: category.id, tagIds, ...(notTagIds.length > 0 && { notTagIds }) }] : [];
      }),
      ...(placement === "left" && { placement }),
      ...(menuId !== undefined && { menuId }),
      ...(spokenName.trim() !== "" && { spokenName }),
      ...(sortCategoryId !== undefined && { sortCategoryId }),
      ...(sortCategoryId !== undefined && untaggedFirst && { untaggedFirst }),
      ...(properties.length > 0 && { properties }),
      ...(parents.length > 0 && { parents }),
      ...(hierarchy && { hierarchy }),
      ...(similarNotes && { similarNotes }),
      // Hierarchy and sort keep their values while Whiteboard is chosen, and come back with List.
      ...(layout === "whiteboard" && { layout }),
    };
    const longNoteIds = new Set(notes.filter(isLongForm).map((note) => note.id));
    const check = validateTab(request, tabs, categories, existing, longNoteIds);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    void run(async () => {
      onSaved(existing ? await api.updateTab(existing.id, check.tab) : await api.addTab(check.tab));
    }, "The tab wasn't saved");
  }

  function remove() {
    if (!existing || busy) return;
    if (!window.confirm(`Delete the tab "${existing.name}"?`)) return;
    void run(async () => {
      await api.deleteTab(existing.id);
      onDeleted(existing.id);
    }, "The tab wasn't deleted");
  }

  return (
    <main className="settings-page">
      <h1>{existing ? "Edit tab" : "New tab"}</h1>
      <form className="category-form" onSubmit={save}>
        <label htmlFor="tab-name">Name</label>
        <input
          id="tab-name"
          type="text"
          value={name}
          maxLength={TAB_NAME_MAX_LENGTH}
          autoComplete="off"
          autoFocus={!existing}
          disabled={busy}
          onChange={(event) => setName(event.target.value)}
        />

        <label htmlFor="tab-spoken-name">Spoken name (optional)</label>
        <input
          id="tab-spoken-name"
          type="text"
          value={spokenName}
          maxLength={SPOKEN_NAME_MAX_LENGTH}
          autoComplete="off"
          disabled={busy}
          aria-describedby="tab-spoken-name-hint"
          onChange={(event) => setSpokenName(event.target.value)}
        />
        <p className="hint" id="tab-spoken-name-hint">
          An easier name to say when adding notes by text message or Alexa, e.g. "do it yourself" for "DIY".
        </p>

        {menuId === undefined && <PlacementSwitch placement={placement} onChange={setPlacement} disabled={busy} />}
        <InMenuSelect tabs={tabs} menuId={menuId} onChange={setMenuId} disabled={busy} />
        <LayoutSwitch layout={layout} onChange={setLayout} disabled={busy} />
        {/* A board has no hierarchy or sorting: these keep their values, and come back with List. */}
        {layout === "list" && <HierarchySwitch on={hierarchy} onChange={setHierarchy} disabled={busy} />}
        <SimilarNotesSwitch on={similarNotes} onChange={setSimilarNotes} disabled={busy} />

        <fieldset>
          <legend>Show notes with</legend>
          <p className="hint">
            {categories.length === 0 && "There are no categories yet, so only properties can be used. "}
            Each box ticks, then crosses, then clears. A note must have at least one ticked tag from each category where
            you tick any, and none of the crossed tags. Properties work the same way: a note must have one of the ticked
            properties and none of the crossed ones. With parent notes, only they and the notes inside them are shown.
          </p>
          <div className="tab-filter-pickers">
            {/* Like Properties: each box ticks, then crosses (notes without that tag), then clears. */}
            <TagPickers categories={categories} selection={selection} onChange={setSelection} disabled={busy} checkLists showSharing triState />
            {/* Rules about the notes themselves, as in the notes page's filter row. */}
            <TagPickers
              categories={[PROPERTIES_CATEGORY]}
              selection={{ [PROPERTIES_CATEGORY_ID]: properties }}
              onChange={(next) => setProperties(validProperties(next[PROPERTIES_CATEGORY_ID]))}
              disabled={busy}
              checkLists
              triState
            />
          </div>
          <div className="tab-parents" role="group" aria-label="Parent notes" aria-describedby="tab-parents-hint">
            <span className="tab-parents-heading">Parent notes</span>
            {parents.map((id, index) => {
              const note = notes.find((other) => other.id === id);
              const title = note ? withoutMarkers(note.titleText ?? "") : `Note ${id}`;
              return (
                <span key={id} className="tag-pill parent-pill tab-parent-pill" title={index === 0 ? `${title} (new notes go inside this one)` : title}>
                  {note ? shortTitle(note, 30) : title}
                  {note?.shared && <span className="parent-dialog-owner"> ({note.shared.ownerName})</span>}
                  <button
                    type="button"
                    className="tab-parent-remove"
                    aria-label={`Remove the parent note ${title}`}
                    title="Remove"
                    disabled={busy}
                    onClick={() => setParents(parents.filter((other) => other !== id))}
                  >
                    <FontAwesomeIcon icon={faXmark} />
                  </button>
                </span>
              );
            })}
            <button type="button" className="button" disabled={busy} onClick={() => setChoosingParent(true)}>
              Add parent note
            </button>
          </div>
          <p className="hint" id="tab-parents-hint">
            Limits the tab to these long notes and everything inside them (their child notes, their children's, and so on).
            New notes added on the tab go inside the first one.
          </p>
        </fieldset>
        {choosingParent && (
          <ParentDialog
            parentId={undefined}
            owner={undefined}
            forTab={{ already: new Set(parents) }}
            onSet={(id) => {
              if (id !== undefined && !parents.includes(id)) setParents([...parents, id]);
              setChoosingParent(false);
            }}
            onCancel={() => setChoosingParent(false)}
          />
        )}

        {layout === "list" && (
          <>
        <label htmlFor="tab-sort">Sort by</label>
        <select
          id="tab-sort"
          value={sortCategoryId ?? ""}
          disabled={busy}
          aria-describedby="tab-sort-hint"
          onChange={(event) => setSortCategoryId(event.target.value === "" ? undefined : Number(event.target.value))}
        >
          <option value="">Nothing (the usual order)</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </select>
        <p className="hint" id="tab-sort-hint">
          Groups the tab's notes by their tag in this category, in the category's tag order, with notes that have none
          first or last (below). Within each group, notes keep your order.
        </p>
        {sortCategoryId !== undefined && (
          <>
            <label htmlFor="tab-sort-untagged">Notes with no tag in it</label>
            <select
              id="tab-sort-untagged"
              value={untaggedFirst ? "first" : "last"}
              disabled={busy}
              onChange={(event) => setUntaggedFirst(event.target.value === "first")}
            >
              <option value="last">At the end</option>
              <option value="first">At the start</option>
            </select>
          </>
        )}
          </>
        )}

        <SaveBar error={error}>
          <button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
          <button type="button" className="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          {existing && (
            <button type="button" className="button danger" disabled={busy} onClick={remove}>
              Delete
            </button>
          )}
        </SaveBar>
      </form>
    </main>
  );
}

/** The longest a pinned note's name is cut to when it's used as the tab's name. */
function tabNameFor(title: string): string {
  const trimmed = title.trim();
  return trimmed.length <= TAB_NAME_MAX_LENGTH ? trimmed : `${trimmed.slice(0, TAB_NAME_MAX_LENGTH - 1).trimEnd()}…`;
}

/**
 * Pinning a long note to the tab bar (a pseudo-tab), or editing or removing one: the note (chosen from
 * a searchable list, and not changeable afterwards), the tab's name and where it shows.
 */
function NoteTabForm({
  tabs,
  notes,
  existing,
  onSaved,
  onDeleted,
  onClose,
  onSessionExpired,
}: Props & { existing: Tab | undefined }) {
  const pinnable = notes
    .filter((note) => isLongForm(note) && lifetimeOf(note) !== LIFETIME_BIN)
    .sort((a, b) => b.createdDateTime.localeCompare(a.createdDateTime));
  const [noteId, setNoteId] = useState<number | undefined>(existing?.noteId);
  const [name, setName] = useState(existing?.name ?? "");
  /** Whether the name has been typed in: until then it follows the chosen note's title. */
  const [nameEdited, setNameEdited] = useState(existing !== undefined);
  const [placement, setPlacement] = useState<TabPlacement>(existing?.placement ?? "top");
  const [menuId, setMenuId] = useState<number | undefined>(() => startingMenuId(existing, tabs));
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const pinnedBy = (id: number) => tabs.find((tab) => tab.noteId === id && tab.id !== existing?.id);
  const chosen = notes.find((note) => note.id === noteId);
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const listed = pinnable.filter((note) => words.every((word) => (note.titleText ?? "").toLowerCase().includes(word)));

  function choose(note: Note) {
    setNoteId(note.id);
    if (!nameEdited) setName(tabNameFor(note.titleText ?? ""));
  }

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setError(`${failure}: ${err instanceof Error ? err.message : String(err)}`);
      setBusy(false);
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (noteId === undefined) {
      setError("Choose the long note to pin.");
      return;
    }
    const request: TabRequest = { name, categories: [], noteId, ...(placement === "left" && { placement }), ...(menuId !== undefined && { menuId }) };
    const check = validateNoteTab(request, tabs, new Set(pinnable.map((note) => note.id)), existing);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    void run(async () => {
      onSaved(existing ? await api.updateTab(existing.id, check.tab) : await api.addTab(check.tab));
    }, "The tab wasn't saved");
  }

  function remove() {
    if (!existing || busy) return;
    if (!window.confirm(`Remove the tab "${existing.name}"? The note isn't deleted.`)) return;
    void run(async () => {
      await api.deleteTab(existing.id);
      onDeleted(existing.id);
    }, "The tab wasn't removed");
  }

  return (
    <main className="settings-page">
      <h1>{existing ? "Edit pinned note" : "Pin a long note"}</h1>
      <form className="category-form" onSubmit={save}>
        {existing ? (
          <>
            <span className="placement-heading">Note</span>
            <p>{chosen?.titleText ?? "This note is no longer available. Remove the tab."}</p>
          </>
        ) : (
          <fieldset>
            <legend>Note</legend>
            <p className="hint">Clicking the tab opens this note's editor in place of the list of notes.</p>
            <input
              type="search"
              aria-label="Search long notes"
              placeholder="Search long notes"
              value={search}
              autoComplete="off"
              autoFocus
              disabled={busy}
              onChange={(event) => setSearch(event.target.value)}
            />
            {pinnable.length === 0 ? (
              <p className="hint">There are no long notes to pin yet.</p>
            ) : listed.length === 0 ? (
              <p className="hint">No long notes match.</p>
            ) : (
              <ul className="pin-note-list" role="radiogroup" aria-label="Long note">
                {listed.map((note) => {
                  const taken = pinnedBy(note.id);
                  return (
                    <li key={note.id}>
                      <label className={taken ? "disabled" : undefined} title={taken ? `Already pinned, as "${taken.name}"` : undefined}>
                        <input
                          type="radio"
                          name="pinned-note"
                          checked={noteId === note.id}
                          disabled={busy || taken !== undefined}
                          onChange={() => choose(note)}
                        />
                        <span>{note.titleText}</span>
                        {taken && <span className="category-kind">pinned</span>}
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </fieldset>
        )}

        <label htmlFor="tab-name">Tab name</label>
        <input
          id="tab-name"
          type="text"
          value={name}
          maxLength={TAB_NAME_MAX_LENGTH}
          autoComplete="off"
          disabled={busy}
          onChange={(event) => {
            setName(event.target.value);
            setNameEdited(true);
          }}
        />

        {menuId === undefined && <PlacementSwitch placement={placement} onChange={setPlacement} disabled={busy} />}
        <InMenuSelect tabs={tabs} menuId={menuId} onChange={setMenuId} disabled={busy} />

        <SaveBar error={error}>
          <button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
          <button type="button" className="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          {existing && (
            <button type="button" className="button danger" disabled={busy} onClick={remove}>
              Remove
            </button>
          )}
        </SaveBar>
      </form>
    </main>
  );
}

/** The menu a tab starts in on its page: its own, if that menu is still there. */
function startingMenuId(existing: Tab | undefined, tabs: Tab[]): number | undefined {
  const menuId = existing?.menuId;
  return tabs.some((tab) => tab.id === menuId && isMenuTab(tab)) ? menuId : undefined;
}

/**
 * "In menu:": which menu tab the tab is in, if any (see Specs/tabs.md, "Menu tabs"). Only shown once there's a
 * menu tab. While a menu is chosen, the tab shows only in that menu, so the Top / Left switch is hidden.
 */
function InMenuSelect({
  tabs,
  menuId,
  onChange,
  disabled,
}: {
  tabs: Tab[];
  menuId: number | undefined;
  onChange: (menuId: number | undefined) => void;
  disabled: boolean;
}) {
  const menus = tabs.filter(isMenuTab);
  if (menus.length === 0) return null;
  return (
    <div className="placement-setting">
      <label className="placement-heading" htmlFor="tab-menu">
        In menu:
      </label>
      <select
        id="tab-menu"
        value={menuId === undefined ? "" : String(menuId)}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value === "" ? undefined : Number(event.target.value))}
      >
        <option value="">None</option>
        {menus.map((menu) => (
          <option key={menu.id} value={String(menu.id)}>
            {menu.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * Adding a menu tab, or editing or deleting one: only a name and where it shows. Its tabs are put in it on their
 * own pages ("In menu:"). Deleting it puts them back in the tab bars.
 */
function MenuTabForm({ tabs, existing, onSaved, onDeleted, onClose, onSessionExpired }: Props & { existing: Tab | undefined }) {
  const [name, setName] = useState(existing?.name ?? "");
  const [placement, setPlacement] = useState<TabPlacement>(existing?.placement ?? "top");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const members = existing ? menuMembers(tabs, existing.id) : [];

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setError(`${failure}: ${err instanceof Error ? err.message : String(err)}`);
      setBusy(false);
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const request: TabRequest = { name, categories: [], menu: true, ...(placement === "left" && { placement }) };
    const check = validateMenuTab(request, tabs, existing);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    void run(async () => {
      onSaved(existing ? await api.updateTab(existing.id, check.tab) : await api.addTab(check.tab));
    }, "The menu wasn't saved");
  }

  function remove() {
    if (!existing || busy) return;
    if (!window.confirm(`Delete the menu "${existing.name}"? Its tabs go back to the tab bars.`)) return;
    void run(async () => {
      await api.deleteTab(existing.id);
      onDeleted(existing.id);
    }, "The menu wasn't deleted");
  }

  return (
    <main className="settings-page">
      <h1>{existing ? "Edit menu" : "New menu"}</h1>
      <form className="category-form" onSubmit={save}>
        <p className="hint">
          A menu holds other tabs: clicking it lists them. To put a tab in this menu, open the tab and choose the menu under "In menu".
        </p>
        <label htmlFor="tab-name">Name</label>
        <input
          id="tab-name"
          type="text"
          value={name}
          maxLength={TAB_NAME_MAX_LENGTH}
          autoComplete="off"
          autoFocus={!existing}
          disabled={busy}
          onChange={(event) => setName(event.target.value)}
        />

        <PlacementSwitch placement={placement} onChange={setPlacement} disabled={busy} />

        {existing && (
          <p className="hint">{members.length === 0 ? "No tabs yet: it isn't shown until a tab is put in it." : `Tabs: ${members.map((tab) => tab.name).join(", ")}`}</p>
        )}

        <SaveBar error={error}>
          <button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
          <button type="button" className="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          {existing && (
            <button type="button" className="button danger" disabled={busy} onClick={remove}>
              Delete
            </button>
          )}
        </SaveBar>
      </form>
    </main>
  );
}

/** Where a tab shows: a switch between "Top" (off) and "Left" (on). */
function PlacementSwitch({
  placement,
  onChange,
  disabled,
}: {
  placement: TabPlacement;
  onChange: (placement: TabPlacement) => void;
  disabled: boolean;
}) {
  return (
    <div className="placement-setting">
      <span className="placement-heading">Where the tab shows</span>
      <label className="switch">
        <span className="switch-label">Top</span>
        <input
          type="checkbox"
          role="switch"
          aria-label="Show on the left"
          checked={placement === "left"}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked ? "left" : "top")}
        />
        <span className="switch-track" aria-hidden="true" />
        <span className="switch-label">Left</span>
      </label>
    </div>
  );
}

/** How a tab shows its notes: a switch between "List" (off) and "Whiteboard" (on). */
function LayoutSwitch({ layout, onChange, disabled }: { layout: TabLayout; onChange: (layout: TabLayout) => void; disabled: boolean }) {
  return (
    <div className="placement-setting">
      <span className="placement-heading">Layout</span>
      <label className="switch">
        <span className="switch-label">List</span>
        <input
          type="checkbox"
          role="switch"
          aria-label="Show as a whiteboard"
          checked={layout === "whiteboard"}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked ? "whiteboard" : "list")}
        />
        <span className="switch-track" aria-hidden="true" />
        <span className="switch-label">Whiteboard</span>
      </label>
    </div>
  );
}

/** Similar notes while typing (see Specs/similar-notes.md): a switch between "Off" and "On". */
function SimilarNotesSwitch({ on, onChange, disabled }: { on: boolean; onChange: (on: boolean) => void; disabled: boolean }) {
  return (
    <div className="placement-setting">
      <span className="placement-heading">Similar notes while typing</span>
      <label className="switch">
        <span className="switch-label">Off</span>
        <input
          type="checkbox"
          role="switch"
          aria-label="Similar notes while typing"
          aria-describedby="tab-similar-notes-hint"
          checked={on}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="switch-track" aria-hidden="true" />
        <span className="switch-label">On</span>
      </label>
      <p className="hint" id="tab-similar-notes-hint">
        While you type a new note on this tab, notes like it from your whole notebook are shown above the box.
      </p>
    </div>
  );
}

/** Show in hierarchy: a switch listing child notes under their parents, indented. */
function HierarchySwitch({ on, onChange, disabled }: { on: boolean; onChange: (on: boolean) => void; disabled: boolean }) {
  return (
    <div className="placement-setting">
      <label className="switch">
        <input
          type="checkbox"
          role="switch"
          aria-label="Show in hierarchy"
          aria-describedby="tab-hierarchy-hint"
          checked={on}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="switch-track" aria-hidden="true" />
        <span className="switch-label">Show in hierarchy</span>
      </label>
      <p className="hint" id="tab-hierarchy-hint">
        Lists each child note under its parent, indented. While you're editing the order, drag a note sideways to put it inside another note or take it out.
      </p>
    </div>
  );
}

/** The built-in "All" tab: its name and filters can't change, so its only settings are where it shows and Show in hierarchy. */
function AllTabForm({ allTabPlacement, allTabHierarchy, onAllTabSaved, onClose, onSessionExpired }: Props) {
  const [placement, setPlacement] = useState(allTabPlacement);
  const [hierarchy, setHierarchy] = useState(allTabHierarchy);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await api.setAllTab({ placement, hierarchy });
      onAllTabSaved({ placement, hierarchy });
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setError(`The tab wasn't saved: ${err instanceof Error ? err.message : String(err)}`);
      setBusy(false);
    }
  }

  return (
    <main className="settings-page">
      <h1>{ALL_TAB_NAME} tab</h1>
      <p>The built-in tab that shows every note. Its name and filters can't be changed, and it can't be deleted.</p>
      <form className="category-form" onSubmit={(event) => void save(event)}>
        <PlacementSwitch placement={placement} onChange={setPlacement} disabled={busy} />
        <HierarchySwitch on={hierarchy} onChange={setHierarchy} disabled={busy} />
        <SaveBar error={error}>
          <button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
          <button type="button" className="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
        </SaveBar>
      </form>
    </main>
  );
}
