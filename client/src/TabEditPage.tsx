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
  validateNoteTab,
  validateTab,
  type Category,
  type Note,
  type Tab,
  type TabPlacement,
  type TabRequest,
} from "@nwsnotes/shared";
import { ApiError, api } from "./api";
import { TagPickers, type TagSelection } from "./TagPickers";

interface Props {
  /**
   * "new" to add a tab; "new-note" to pin a long-form note as a tab; "all" for the built-in tab, whose
   * only setting is where it shows.
   */
  id: number | "new" | "new-note" | "all";
  tabs: Tab[];
  /** Every note the user can see, for choosing the long-form note to pin. */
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
  const existing = props.id === "new" || props.id === "new-note" ? undefined : props.tabs.find((t) => t.id === props.id);
  if (props.id !== "new" && props.id !== "new-note" && !existing) {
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
  if (props.id === "new-note" || existing?.noteId !== undefined) return <NoteTabForm key={String(props.id)} {...props} existing={existing} />;
  return <TabForm key={String(props.id)} {...props} existing={existing} />;
}

function TabForm({
  tabs,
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
  const [selection, setSelection] = useState<TagSelection>(() =>
    Object.fromEntries((existing?.categories ?? []).map((filter) => [filter.categoryId, filter.tagIds])),
  );
  /** The Properties rules: a ticked rule's id, or a crossed one's negative. */
  const [properties, setProperties] = useState<number[]>(() => validProperties(existing?.properties));
  const [placement, setPlacement] = useState<TabPlacement>(existing?.placement ?? "top");
  const [hierarchy, setHierarchy] = useState(existing?.hierarchy === true);
  // A sort by a category that's gone (e.g. "Shared with me", once nothing is shared) starts cleared.
  const [sortCategoryId, setSortCategoryId] = useState<number | undefined>(() =>
    categories.some((category) => category.id === existing?.sortCategoryId) ? existing?.sortCategoryId : undefined,
  );
  /** Categories the filters fix to a single tag: sorting by one wouldn't change anything. */
  const singleTagCategories = new Set(categories.filter((category) => selection[category.id]?.length === 1).map((category) => category.id));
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
      // Categories with nothing ticked aren't part of the filter.
      categories: categories
        .map((category) => ({
          categoryId: category.id,
          tagIds: category.tags.filter((tag) => (selection[category.id] ?? []).includes(tag.id)).map((tag) => tag.id),
        }))
        .filter((filter) => filter.tagIds.length > 0),
      ...(placement === "left" && { placement }),
      ...(spokenName.trim() !== "" && { spokenName }),
      ...(sortCategoryId !== undefined && { sortCategoryId }),
      ...(properties.length > 0 && { properties }),
      ...(hierarchy && { hierarchy }),
    };
    const check = validateTab(request, tabs, categories, existing);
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

        <PlacementSwitch placement={placement} onChange={setPlacement} disabled={busy} />
        <HierarchySwitch on={hierarchy} onChange={setHierarchy} disabled={busy} />

        <fieldset>
          <legend>Show notes with</legend>
          <p className="hint">
            {categories.length === 0 && "There are no categories yet, so only properties can be used. "}
            Tick the tags to show. A note must have at least one ticked tag from each category you use. In Properties,
            each box ticks, then crosses (notes without it), then clears: a note must have one of the ticked properties
            and none of the crossed ones.
          </p>
          <div className="tab-filter-pickers">
            <TagPickers categories={categories} selection={selection} onChange={setSelection} disabled={busy} checkLists showSharing />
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
        </fieldset>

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
            <option key={category.id} value={category.id} disabled={singleTagCategories.has(category.id)}>
              {category.name}
            </option>
          ))}
        </select>
        <p className="hint" id="tab-sort-hint">
          Groups the tab's notes by their tag in this category, in the category's tag order, with notes that have none
          last. Within each group, notes keep your order.
        </p>

        {error && (
          <p className="save-error" role="alert">
            {error}
          </p>
        )}

        <div className="form-buttons">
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
        </div>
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
 * Pinning a long-form note to the tab bar (a pseudo-tab), or editing or removing one: the note (chosen from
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
      setError("Choose the long-form note to pin.");
      return;
    }
    const request: TabRequest = { name, categories: [], noteId, ...(placement === "left" && { placement }) };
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
      <h1>{existing ? "Edit pinned note" : "Pin a long-form note"}</h1>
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
              aria-label="Search long-form notes"
              placeholder="Search long-form notes"
              value={search}
              autoComplete="off"
              autoFocus
              disabled={busy}
              onChange={(event) => setSearch(event.target.value)}
            />
            {pinnable.length === 0 ? (
              <p className="hint">There are no long-form notes to pin yet.</p>
            ) : listed.length === 0 ? (
              <p className="hint">No long-form notes match.</p>
            ) : (
              <ul className="pin-note-list" role="radiogroup" aria-label="Long-form note">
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

        <PlacementSwitch placement={placement} onChange={setPlacement} disabled={busy} />

        {error && (
          <p className="save-error" role="alert">
            {error}
          </p>
        )}

        <div className="form-buttons">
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
        </div>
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
        {error && (
          <p className="save-error" role="alert">
            {error}
          </p>
        )}
        <div className="form-buttons">
          <button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
          <button type="button" className="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </main>
  );
}
