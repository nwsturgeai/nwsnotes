/*
 * The row above the notes page's list (Specs/tabs.md): its dropdowns, reset and search wrap together like
 * words, with the edit-order button top-right. When they wrap onto more than one line, a chevron shrinks
 * the row to its first line, and back: one choice for every tab, remembered on this device.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { faChevronDown, faChevronUp, faMagnifyingGlass, faReplyAll } from "@fortawesome/free-solid-svg-icons";
import { PROPERTIES_CATEGORY, PROPERTIES_CATEGORY_ID, type Category } from "@nwsnotes/shared";
import { IconButton } from "./NoteParts";
import { LONG_FORM_COLLAPSED_ID, LONG_FORM_FILTER_ID, longFormCategory, type TreeEntry } from "./parents";
import { useFilterRowCollapsed } from "./stylusMode";
import { TagPickers, type TagSelection } from "./TagPickers";
import "./FilterRow.css";

/**
 * `filtering`: the row narrows the list (it's yellow). `children`: what wraps; `end`: the buttons that
 * stay top-right, after the chevron.
 */
export function FilterRow({ filtering, end, children }: { filtering: boolean; end: ReactNode; children: ReactNode }) {
  const [rowCollapsedSetting, setRowCollapsed] = useFilterRowCollapsed();
  const rowMainRef = useRef<HTMLDivElement>(null);
  /** The height of the row's first line (px) when it wraps onto more, otherwise undefined. */
  const [firstLineHeight, setFirstLineHeight] = useState<number>();
  const rowCollapsed = rowCollapsedSetting && firstLineHeight !== undefined;
  useLayoutEffect(() => {
    const main = rowMainRef.current;
    if (!main) return;
    function measure() {
      if (!main) return;
      // The row's items: the dropdowns' own wrapper has no box ("display: contents"), so its children are items.
      const items = [...main.children].flatMap((child) =>
        getComputedStyle(child).display === "contents" ? [...child.children] : [child],
      ) as HTMLElement[];
      const first = items[0]?.getBoundingClientRect();
      if (!first) return setFirstLineHeight(undefined);
      // Items are centred on their line, so one on a later line starts below the bottom of the very first.
      const rects = items.map((item) => item.getBoundingClientRect());
      const below = rects.map((rect) => rect.top >= first.bottom);
      const top = main.getBoundingClientRect().top;
      const lineBottom = Math.max(...rects.filter((_, index) => !below[index]).map((rect) => rect.bottom));
      const wraps = below.some(Boolean);
      setFirstLineHeight(wraps ? Math.ceil(lineBottom - top) : undefined);
      // While collapsed, what's hidden can't be reached with Tab either.
      items.forEach((item, index) => (item.inert = rowCollapsedSetting && wraps && below[index]!));
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    return () => observer.disconnect();
  });

  return (
    <div className={filtering ? "filter-row filtered" : "filter-row"} aria-label="More filters for this tab">
      <div
        className={rowCollapsed ? "filter-row-main collapsed" : "filter-row-main"}
        data-saves-edit
        ref={rowMainRef}
        style={rowCollapsed ? { maxHeight: firstLineHeight } : undefined}
      >
        {children}
      </div>
      <div className="filter-row-end">
        {/* Only while the row takes more than one line (or would, when collapsed). */}
        {firstLineHeight !== undefined && (
          <IconButton
            icon={rowCollapsed ? faChevronDown : faChevronUp}
            label={rowCollapsed ? "Show all filters" : "Collapse filters to one row"}
            disabled={false}
            onClick={() => setRowCollapsed(!rowCollapsed)}
          />
        )}
        {end}
      </div>
    </div>
  );
}

/** Multi-select: in place of the filters, buttons that select every listed note, or none (until a pill is clicked: `fixed`). */
export function BulkSelectButtons({ fixed, onSelectAll, onSelectNone }: { fixed: boolean; onSelectAll: () => void; onSelectNone: () => void }) {
  return (
    <div className="bulk-select-all" role="group" aria-label="Select notes">
      <button
        type="button"
        className="small-button"
        title={fixed ? "Selection is fixed once a tag has been clicked" : "Select every note in the list"}
        disabled={fixed}
        onClick={onSelectAll}
      >
        All
      </button>
      <button
        type="button"
        className="small-button"
        title={fixed ? "Selection is fixed once a tag has been clicked" : "Unselect every note"}
        disabled={fixed}
        onClick={onSelectNone}
      >
        None
      </button>
    </div>
  );
}

/**
 * Edit-order mode: in place of the dropdowns and search, buttons that change the listed notes' Lifetime:
 * the `waiting` notes that may be archived, and the `archived` ones that may be binned (`anyArchived`:
 * whether there are Archived notes at all, binnable or not).
 */
export function ListLifetimeButtons({
  waiting,
  archived,
  anyArchived,
  disabled,
  onChange,
}: {
  waiting: number[];
  archived: number[];
  anyArchived: boolean;
  disabled: boolean;
  onChange: (action: "waiting-to-archived" | "archived-to-bin", noteIds: number[]) => void;
}) {
  return (
    <div className="list-lifetime" role="group" aria-label="Lifetime of the listed notes">
      {waiting.length > 0 && (
        <button
          type="button"
          className="small-button"
          title="Archive every Waiting note in this list"
          disabled={disabled}
          onClick={() => onChange("waiting-to-archived", waiting)}
        >
          Waiting → Archive ({waiting.length})
        </button>
      )}
      {archived.length > 0 ? (
        <button
          type="button"
          className="small-button"
          title="Move every Archived note in this list to the bin"
          disabled={disabled}
          onClick={() => onChange("archived-to-bin", archived)}
        >
          Archived → Bin ({archived.length})
        </button>
      ) : (
        anyArchived && <span className="list-lifetime-note">No permission to move to bin</span>
      )}
    </div>
  );
}

/** The filter row's usual controls: the tag, Long and Properties dropdowns, reset, and search. */
export function FilterControls({
  extraCategories,
  extraSelection,
  setExtraSelection,
  rowBlocked,
  rowHint,
  filterCounts,
  longFormOptions,
  longFormTicks,
  longFormShown,
  tickLongForm,
  hierarchyOn,
  hidingChildren,
  toggleCollapsed,
  properties,
  rowFiltering,
  searchOn,
  searchText,
  setSearchText,
  toggleSearch,
}: {
  /** The categories the tab doesn't filter on, each with a dropdown. */
  extraCategories: Category[];
  /** The row's choices, and changing them. */
  extraSelection: TagSelection;
  setExtraSelection: (selection: TagSelection) => void;
  /** Held still (an edit, or multi-select), and why. */
  rowBlocked: boolean;
  rowHint: string;
  /** The note counts beside each choice. */
  filterCounts: {
    byTag: ReadonlyMap<number, number>;
    byNone: ReadonlyMap<number, number>;
    byProperty: ReadonlyMap<number, number>;
    byLongForm: ReadonlyMap<number, number>;
    total: number;
  };
  /** The Long dropdown: its options (a tree), the ticked ones, every note they show, and ticking one. */
  longFormOptions: TreeEntry[];
  longFormTicks: number[];
  longFormShown: ReadonlySet<number> | undefined;
  tickLongForm: (noteId: number, tick: boolean) => void;
  /** With Show in hierarchy: notes whose caret hides the notes under them (a grey tick), and showing them again. */
  hierarchyOn: boolean;
  hidingChildren: ReadonlySet<number>;
  toggleCollapsed: (noteId: number) => void;
  /** The ticked (and crossed) Properties rules. */
  properties: number[];
  /** Whether the row narrows the list (the reset button shows). */
  rowFiltering: boolean;
  /** The search box: shown, its text, and opening or closing it. */
  searchOn: boolean;
  searchText: string;
  setSearchText: (text: string) => void;
  toggleSearch: () => void;
}) {
  /**
   * The search box takes the focus when the button opens it, but not when it's already open as the page
   * opens (a search by voice): on a phone that would bring up the keyboard.
   */
  const focusSearch = useRef(false);
  return (
    <>
      {extraCategories.length > 0 && (
        <TagPickers
          categories={extraCategories}
          selection={extraSelection}
          onChange={setExtraSelection}
          disabled={rowBlocked}
          checkLists
          counts={filterCounts}
          selectAll
          showSharing
          noneOption
        />
      )}
      {/* The tab's long notes, each with the notes inside it; only when the tab has some. */}
      {longFormOptions.length > 0 && (
        <TagPickers
          categories={[longFormCategory(longFormOptions)]}
          selection={{ [LONG_FORM_FILTER_ID]: longFormTicks }}
          onChange={(selection) => {
            // One box changed: which, and whether it's now ticked.
            const next = selection[LONG_FORM_FILTER_ID] ?? [];
            // "clear selection": untick them all.
            if (next.length === 0) {
              setExtraSelection({ ...extraSelection, [LONG_FORM_FILTER_ID]: [] });
              return;
            }
            const added = next.find((id) => !longFormTicks.includes(id));
            const removed = longFormTicks.find((id) => !next.includes(id));
            if (added !== undefined) tickLongForm(added, true);
            else if (removed !== undefined) tickLongForm(removed, false);
          }}
          disabled={rowBlocked}
          checkLists
          clearSelection
          counts={{ byTag: filterCounts.byLongForm, total: filterCounts.total }}
          indents={new Map(longFormOptions.map(({ note, depth }) => [note.id, depth]))}
          foldable
          implied={{
            ids: new Set([...(longFormShown ?? [])].filter((id) => !longFormTicks.includes(id))),
            hint: "Ticked because a note it's inside is ticked",
          }}
          // Show in hierarchy: notes whose caret hides the notes under them have a grey tick; clicking it shows them again.
          {...(hierarchyOn && {
            greyed: {
              ids: hidingChildren,
              hint: "The notes inside it are hidden: click to show them",
              onClick: toggleCollapsed,
              onClear: () => setExtraSelection({ ...extraSelection, [LONG_FORM_FILTER_ID]: [], [LONG_FORM_COLLAPSED_ID]: [] }),
            },
          })}
        />
      )}
      {/* Rules about the notes themselves (long, due dates), after the category dropdowns: each box ticks, then crosses (notes without it), then clears. */}
      <TagPickers
        categories={[PROPERTIES_CATEGORY]}
        selection={{ [PROPERTIES_CATEGORY_ID]: properties }}
        onChange={(selection) => setExtraSelection({ ...extraSelection, [PROPERTIES_CATEGORY_ID]: selection[PROPERTIES_CATEGORY_ID] ?? [] })}
        disabled={rowBlocked}
        checkLists
        triState
        counts={{ byTag: filterCounts.byProperty, total: filterCounts.total }}
      />
      {/* Only while a tag or property is ticked, or words are searched for; otherwise it takes no space. It clears the search too. */}
      {(rowFiltering || (searchOn && searchText.trim() !== "")) && (
        <IconButton
          icon={faReplyAll}
          label={rowBlocked ? rowHint : "Reset filters"}
          disabled={rowBlocked}
          onClick={() => {
            setExtraSelection({});
            if (searchOn) toggleSearch();
          }}
        />
      )}
      <IconButton
        icon={faMagnifyingGlass}
        label={rowBlocked ? rowHint : searchOn ? "Close search" : "Search"}
        disabled={rowBlocked}
        pressed={searchOn}
        onClick={() => {
          focusSearch.current = !searchOn;
          toggleSearch();
        }}
      />
      {searchOn && (
        <input
          className="filter-search"
          type="search"
          aria-label="Search notes"
          placeholder="Search titles and long text"
          autoComplete="off"
          ref={(input) => {
            if (!input || !focusSearch.current) return;
            focusSearch.current = false;
            input.focus();
          }}
          value={searchText}
          disabled={rowBlocked}
          onChange={(event) => setSearchText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              toggleSearch();
            }
          }}
        />
      )}
    </>
  );
}
