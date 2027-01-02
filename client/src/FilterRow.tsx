/*
 * The row above the notes page's list (Specs/tabs.md): its dropdowns, reset and search wrap together like
 * words, with the edit-order button top-right. When they wrap onto more than one line, a chevron shrinks
 * the row to its first line, and back: one choice for every tab, remembered on this device. Collapsing
 * brings what narrows the list (chosen dropdowns, reset, search) to the front, so it stays in sight.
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
 * While collapsed: the row's items that were narrowing the list when it collapsed (dropdowns with something
 * chosen, an open search), kept until it expands again, so a dropdown unticked while collapsed stays where
 * it is. `key`: the tab it was taken on; `dropdowns`: every dropdown then, so a new set of them (another
 * tab, or back from edit-order mode) takes it again.
 */
type CollapsedLead = { key: unknown; dropdowns: HTMLElement[]; chosen: Set<HTMLElement>; search: boolean };

function sameItems(a: HTMLElement[], b: HTMLElement[]) {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

/** The reset and search buttons' class names, which the row finds them by. */
const SEARCH_BUTTON_CLASS = "filter-search-button";
const RESET_BUTTON_CLASS = "filter-reset-button";

/**
 * `filtering`: the row narrows the list (it's yellow). `children`: what wraps; `end`: the buttons that
 * stay top-right, after the chevron. `tabKey`: the tab shown, so collapsing puts its own choices first.
 */
export function FilterRow({ filtering, end, tabKey, children }: { filtering: boolean; end: ReactNode; tabKey?: unknown; children: ReactNode }) {
  const [rowCollapsedSetting, setRowCollapsed] = useFilterRowCollapsed();
  const rowMainRef = useRef<HTMLDivElement>(null);
  /** The row's height when collapsed (px) when it wraps onto more than one line, otherwise undefined. */
  const [collapsedHeight, setCollapsedHeight] = useState<number>();
  const rowCollapsed = rowCollapsedSetting && collapsedHeight !== undefined;
  const leadRef = useRef<CollapsedLead | undefined>(undefined);
  useLayoutEffect(() => {
    const main = rowMainRef.current;
    if (!main) return;
    function measure() {
      if (!main) return;
      // The row's items: the dropdowns' own wrapper has no box ("display: contents"), so its children are items.
      const items = [...main.children].flatMap((child) =>
        getComputedStyle(child).display === "contents" ? [...child.children] : [child],
      ) as HTMLElement[];
      // First in their usual order, to see whether the row wraps (which doesn't depend on the order).
      for (const item of items) {
        item.style.order = "";
        delete item.dataset.compact;
      }
      const top = main.getBoundingClientRect().top;
      const firstLineBottom = (rects: DOMRect[]) => {
        // Items are centred on their line, so one on a later line starts below the bottom of the very first.
        const first = rects.reduce((a, b) => (b.top < a.top ? b : a));
        return Math.max(...rects.filter((rect) => rect.top < first.bottom).map((rect) => rect.bottom));
      };
      let rects = items.map((item) => item.getBoundingClientRect());
      if (rects.length === 0) {
        leadRef.current = undefined;
        return setCollapsedHeight(undefined);
      }
      let lineBottom = firstLineBottom(rects);
      const wraps = rects.some((rect) => rect.top >= lineBottom);
      if (!wraps || !rowCollapsedSetting) {
        leadRef.current = undefined;
        items.forEach((item) => (item.inert = false));
        return setCollapsedHeight(wraps ? Math.ceil(lineBottom - top) : undefined);
      }

      // Collapsed: what was narrowing the list when it collapsed comes first, followed by reset and search.
      let lead = leadRef.current;
      const dropdowns = items.filter((item) => item.classList.contains("tag-dropdown"));
      if (!lead || lead.key !== tabKey || !sameItems(lead.dropdowns, dropdowns)) {
        lead = {
          key: tabKey,
          dropdowns,
          chosen: new Set(dropdowns.filter((item) => item.querySelector(":scope > .tag-dropdown-button:not(.unset)"))),
          search: items.some((item) => item.classList.contains("filter-search")),
        };
        leadRef.current = lead;
      }
      const searchBox = items.find((item) => item.classList.contains("filter-search"));
      const leading = lead.chosen.size > 0 || lead.search;
      const shown: HTMLElement[] = [];
      for (const item of items) {
        const tail = item.classList.contains(RESET_BUTTON_CLASS) || item.classList.contains(SEARCH_BUTTON_CLASS) || item === searchBox;
        if (lead.chosen.has(item)) item.style.order = "-2";
        else if (leading && tail) item.style.order = "-1";
        if (lead.chosen.has(item) || (leading && tail)) shown.push(item);
      }
      // The search box joins the line after the search button, rather than taking a line of its own.
      if (searchBox) {
        searchBox.dataset.compact = "";
        shown.push(searchBox);
      }
      rects = items.map((item) => item.getBoundingClientRect());
      lineBottom = firstLineBottom(rects);
      // As many lines as it takes to show those (normally just the first).
      const keepBottom = Math.max(lineBottom, ...shown.map((item) => rects[items.indexOf(item)]!.bottom));
      const visible = rects.map((rect) => rect.top < keepBottom);
      const bottom = Math.max(...rects.filter((_, index) => visible[index]).map((rect) => rect.bottom));
      setCollapsedHeight(Math.ceil(bottom - top));
      // While collapsed, what's hidden can't be reached with Tab either.
      items.forEach((item, index) => (item.inert = !visible[index]));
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
        style={rowCollapsed ? { maxHeight: collapsedHeight } : undefined}
      >
        {children}
      </div>
      <div className="filter-row-end">
        {/* Only while the row takes more than one line (or would, when collapsed). */}
        {collapsedHeight !== undefined && (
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

/** Edit-order mode: in place of the filters, buttons that select every listed note, or none (until a pill is clicked: `fixed`). */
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
 * Edit-order mode: in place of the dropdowns and search, buttons that change the listed notes' Lifetime (or, with
 * notes `selected`, the selected notes'): the `waiting` notes that may be archived, and the `archived` ones that may
 * be binned (`anyArchived`: whether there are Archived notes in the list at all, binnable or not).
 */
export function ListLifetimeButtons({
  waiting,
  archived,
  anyArchived,
  selected,
  disabled,
  onChange,
}: {
  waiting: number[];
  archived: number[];
  anyArchived: boolean;
  selected: boolean;
  disabled: boolean;
  onChange: (action: "waiting-to-archived" | "archived-to-bin", noteIds: number[]) => void;
}) {
  return (
    <div className="list-lifetime" role="group" aria-label="Lifetime of the listed notes">
      {waiting.length > 0 && (
        <button
          type="button"
          className="small-button"
          title={selected ? "Archive the selected Waiting notes" : "Archive every Waiting note in this list"}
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
          title={selected ? "Move the selected Archived notes to the bin" : "Move every Archived note in this list to the bin"}
          disabled={disabled}
          onClick={() => onChange("archived-to-bin", archived)}
        >
          Archived → Bin ({archived.length})
        </button>
      ) : (
        // With notes selected, only when some of them are Archived.
        anyArchived && !selected && <span className="list-lifetime-note">No permission to move to bin</span>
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
  /** Held still (an edit, or notes selected), and why. */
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
          className={RESET_BUTTON_CLASS}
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
        className={SEARCH_BUTTON_CLASS}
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
