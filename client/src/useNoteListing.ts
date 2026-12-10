/*
 * What the notes page lists (Specs/tabs.md, Specs/notes.md): the notes a tab and its filter row show, in
 * order, as a tree with Show in hierarchy; side by side, each column's; and the filter row's note counts.
 * Only works things out from what it's given: the filter row's choices are changed on the page.
 */
import { useCallback, useMemo } from "react";
import {
  isLongForm,
  noteMatchesFilters,
  noteMatchesProperties,
  noteMatchesTab,
  noteUnderParents,
  orderNotes,
  propertyContextOf,
  PROPERTIES_CATEGORY,
  PROPERTIES_CATEGORY_ID,
  sortByCategory,
  validProperties,
  type Category,
  type Note,
  type Tab,
} from "@nwsnotes/shared";
import { collapseTree, hierarchyTree, LONG_FORM_COLLAPSED_ID, LONG_FORM_FILTER_ID, longFormTree, treeNoteIds } from "./parents";
import { hasNoTagIn, noneCategories, selectionToFilters, type TagSelection } from "./TagPickers";
import { sideCollapsedKey } from "./extraFilters";
import { aloneTagIds, matchesSearch, treeDepths } from "./notesPageHelpers";
import type { SideBySideView } from "./NotesPage";

export interface NoteListingInput {
  /** Every note. */
  notes: Note[];
  /** All categories, including the built-in Lifetime one. */
  categories: Category[];
  /** The selected tab, or undefined for "All". */
  selectedTab: Tab | undefined;
  /** The filter row's choices (tags, "(None)", Properties, Long ticks and collapsed notes). */
  extraSelection: TagSelection;
  /** The shared order of the notes. */
  noteOrder: number[];
  /** Whether the built-in "All" tab has Show in hierarchy on. */
  allTabHierarchy: boolean;
  /** Side-by-side tabs, when they're showing. */
  sideBySide: SideBySideView | undefined;
  /** Side by side: each tab's collapsed notes (by `sideCollapsedKey`). */
  sideCollapsed: Record<string, number[]>;
  /** The search's words (lower case); none when there's no search. */
  searchWords: string[];
  /** The time due dates are compared with (ms). */
  now: number;
  /** How many hours back "Created recently" and "Modified recently" look (the user's setting). */
  recentHours: number | undefined;
}

export function useNoteListing({
  notes,
  categories,
  selectedTab,
  extraSelection,
  noteOrder,
  allTabHierarchy,
  sideBySide,
  sideCollapsed,
  searchWords,
  now,
  recentHours,
}: NoteListingInput) {
  // The tab's own filters, plus the additional filters chosen in the row above the list (for the
  // categories the tab doesn't filter on).
  const tabFilters = useMemo(() => selectedTab?.categories ?? [], [selectedTab]);
  /**
   * Tags the tab itself filters on alone in their category: their pills are left off the notes, since
   * every note on the tab has them. When the filter allows several tags, the pill says which one a note
   * has, so it shows. Other tags of the category (in a multi-select one) still show, as do the additional
   * filters' tags.
   */
  const filteredAloneTagIds = useMemo(() => aloneTagIds(tabFilters), [tabFilters]);
  /**
   * The filter row's categories: those the tab doesn't tick tags in. A category the tab only crosses tags
   * in stays, without the crossed tags (its notes can't have them).
   */
  const extraCategories = useMemo(
    () =>
      categories.flatMap((category) => {
        const filter = tabFilters.find((f) => f.categoryId === category.id);
        if (!filter) return [category];
        if (filter.tagIds.length > 0) return [];
        const crossed = filter.notTagIds ?? [];
        return [{ ...category, tags: category.tags.filter((tag) => !crossed.includes(tag.id)) }];
      }),
    [categories, tabFilters],
  );
  /** The tab's crossed tags: new notes can't have them (greyed out in the add area). */
  const excludedTagIds = useMemo(() => new Set(tabFilters.flatMap((filter) => filter.notTagIds ?? [])), [tabFilters]);
  /** The tab's filters and the row's, one per category: the row's ticks in a category the tab only crosses go with its crosses. */
  const allFilters = useMemo(() => {
    const row = selectionToFilters(extraCategories, extraSelection);
    return [
      ...tabFilters.map((filter) => {
        const ticked = row.find((other) => other.categoryId === filter.categoryId);
        return ticked ? { ...filter, tagIds: ticked.tagIds } : filter;
      }),
      ...row.filter((filter) => !tabFilters.some((other) => other.categoryId === filter.categoryId)),
    ];
  }, [tabFilters, extraCategories, extraSelection]);
  /** The filter row's dropdowns with "(None)" ticked: listed notes have none of their tags. */
  const noneFilters = useMemo(() => noneCategories(extraCategories, extraSelection), [extraCategories, extraSelection]);

  /** The filter row's ticked "Properties" rules (kept with the row's tag choices, under a made-up category id). */
  const properties = useMemo(() => validProperties(extraSelection[PROPERTIES_CATEGORY_ID]), [extraSelection]);
  /** What the Properties rules are checked against: the time, which notes have child notes, and each note's parent. */
  const propertyContext = useMemo(() => propertyContextOf(notes, now, recentHours), [now, notes, recentHours]);
  /** The tab's own Properties rules (its definition's, not the filter row's): notes must match both. */
  const tabProperties = useMemo(() => validProperties(selectedTab?.properties), [selectedTab]);
  /** The tab's parent notes: only they and the notes under them are listed (ids of notes since deleted are ignored). */
  const tabParents = useMemo(() => selectedTab?.parents ?? [], [selectedTab]);
  /** The tab's own rules besides its tags: its Properties and its parent notes. */
  const inTabProperties = useCallback(
    (note: Note) => noteMatchesProperties(note, tabProperties, propertyContext) && noteUnderParents(note, tabParents, propertyContext),
    [tabProperties, tabParents, propertyContext],
  );

  /**
   * The "Long" dropdown's options: the long notes this tab shows when the filter row is clear,
   * as a tree (each one's long child notes indented under it). With none, there's no dropdown.
   */
  const longFormOptions = useMemo(
    () => longFormTree(notes.filter((note) => isLongForm(note) && noteMatchesFilters(note, tabFilters) && inTabProperties(note)), noteOrder),
    [notes, tabFilters, inTabProperties, noteOrder],
  );
  /** The ticked long notes (kept with the row's tag choices, under a made-up category id), if they're still options. */
  const longFormTicks = useMemo(() => {
    const options = new Set(longFormOptions.map(({ note }) => note.id));
    return (extraSelection[LONG_FORM_FILTER_ID] ?? []).filter((id) => options.has(id));
  }, [extraSelection, longFormOptions]);
  /** While some are ticked, only the notes in their trees are listed: them, and every note under them. */
  const longFormShown = useMemo(() => (longFormTicks.length > 0 ? treeNoteIds(notes, longFormTicks) : undefined), [notes, longFormTicks]);
  const inLongFormTree = useCallback((note: Note) => longFormShown === undefined || longFormShown.has(note.id), [longFormShown]);

  /**
   * Show in hierarchy, each tab's own setting ("All" too, set on its settings page): child notes are listed
   * under their parents, indented. In edit-order mode too, where dragging a note sideways changes its parent.
   */
  const showHierarchy = useCallback((tab: Tab | undefined) => (tab ? tab.hierarchy === true : allTabHierarchy), [allTabHierarchy]);
  const hierarchyOn = showHierarchy(selectedTab);
  /**
   * With Show in hierarchy (and the filter row, so not side by side): the notes whose caret hides the notes
   * under them (kept with the row's choices, under a made-up id), if they're still Long options.
   */
  const collapsedIds = useMemo(() => {
    if (!hierarchyOn) return new Set<number>();
    const options = new Set(longFormOptions.map(({ note }) => note.id));
    return new Set((extraSelection[LONG_FORM_COLLAPSED_ID] ?? []).filter((id) => options.has(id)));
  }, [hierarchyOn, extraSelection, longFormOptions]);
  /** The category a tab is sorted by, if it's sorted (and the category still exists). */
  const sortCategoryOf = useCallback(
    (tab: Tab | undefined) => (tab?.sortCategoryId === undefined ? undefined : categories.find((category) => category.id === tab.sortCategoryId)),
    [categories],
  );
  const sortCategory = sortCategoryOf(selectedTab);
  const { tree: visibleTree, parents: treeParents } = useMemo(() => {
    const matching = notes.filter(
      (note) =>
        noteMatchesFilters(note, allFilters) &&
        hasNoTagIn(note, noneFilters) &&
        inTabProperties(note) &&
        noteMatchesProperties(note, properties, propertyContext) &&
        inLongFormTree(note) &&
        matchesSearch(note, searchWords),
    );
    // A collapsed note's caret hides the notes under it, all the way down.
    return collapseTree(hierarchyTree(sortByCategory(orderNotes(matching, noteOrder), sortCategory), notes, hierarchyOn), collapsedIds);
  }, [notes, allFilters, noneFilters, inTabProperties, properties, inLongFormTree, propertyContext, searchWords, noteOrder, hierarchyOn, sortCategory, collapsedIds]);
  /** Collapsed notes that have notes under them in the list: their caret points right, and the Long filter shows them with a grey tick. */
  const hidingChildren = useMemo(() => new Set([...collapsedIds].filter((id) => treeParents.has(id))), [collapsedIds, treeParents]);
  /** Whether a note is hidden by a collapsed note above it (its parent, or that note's parent, and so on). */
  function insideCollapsed(note: Note): boolean {
    const seen = new Set<number>([note.id]);
    let parentId = note.parentId;
    while (parentId !== undefined && !seen.has(parentId)) {
      if (collapsedIds.has(parentId)) return true;
      seen.add(parentId);
      parentId = notes.find((other) => other.id === parentId)?.parentId;
    }
    return false;
  }
  const visibleNotes = useMemo(() => visibleTree.map(({ note }) => note), [visibleTree]);
  const visibleDepths = useMemo(() => treeDepths(visibleTree), [visibleTree]);

  /** Side by side: each column's notes, by its tab's own filters (the Active column's are the list's own). */
  // The columns are a fresh object each render: what matters is which tabs they show, and those tabs' filters.
  const columnFiltersKey = JSON.stringify(
    sideBySide?.columns.map((column) => [
      column.tab?.id ?? null,
      column.tab?.categories ?? [],
      column.tab?.properties ?? [],
      column.tab?.parents ?? [],
      column.tab?.sortCategoryId ?? null,
      column.tab?.hierarchy ?? null,
    ]),
  );
  /** Each column's tree, in full (before its collapsed notes hide anything). */
  const fullColumnTrees = useMemo(
    () =>
      sideBySide?.columns.map((column, index) =>
        index === sideBySide.active
          ? visibleTree
          : hierarchyTree(
              sortByCategory(
                orderNotes(
                  notes.filter((note) => noteMatchesTab(note, column.tab, propertyContext)),
                  noteOrder,
                ),
                sortCategoryOf(column.tab),
              ),
              notes,
              showHierarchy(column.tab),
            ),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [columnFiltersKey, sideBySide?.active, visibleTree, notes, noteOrder, showHierarchy, sortCategoryOf, propertyContext],
  );
  /**
   * Side by side, with Show in hierarchy: each column's notes with notes under them (`parents`, which have a
   * caret) and those collapsed (`collapsed`, hiding those notes), by its tab's collapsed notes.
   */
  const columnCollapse = useMemo(
    () =>
      fullColumnTrees?.map((tree, index) => {
        const column = sideBySide?.columns[index];
        const on = showHierarchy(column?.tab);
        const collapsed = new Set(on ? (sideCollapsed[sideCollapsedKey(column?.tab?.id)] ?? []) : []);
        const { tree: shown, parents } = collapseTree(tree, collapsed);
        return { on, tree: shown, parents, collapsed: new Set([...collapsed].filter((id) => parents.has(id))) };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fullColumnTrees, sideCollapsed, showHierarchy],
  );
  const columnTrees = useMemo(() => columnCollapse?.map(({ tree }) => tree), [columnCollapse]);
  const columnNotes = useMemo(() => columnTrees?.map((tree) => tree.map(({ note }) => note)), [columnTrees]);
  const columnDepths = useMemo(() => columnTrees?.map(treeDepths), [columnTrees]);

  /** The filter row's ticked tags, as filters (the reset button only shows while there are some). */
  const extraFilters = useMemo(() => selectionToFilters(extraCategories, extraSelection), [extraCategories, extraSelection]);

  /** Whether the row narrows the list at all: a tag, "(None)", property or long note ticked (the reset button shows, and the row is yellow). */
  const rowFiltering =
    extraFilters.length > 0 || noneFilters.length > 0 || properties.length > 0 || longFormTicks.length > 0 || hidingChildren.size > 0;

  /**
   * The filter row's note counts: for each tag, the notes listed if it were the only tag ticked in its
   * dropdown, with every other filter (the tab, the other dropdowns, Properties, the search) as it is.
   * "(None)" counts the notes listed if it were ticked instead. Properties' counts work the same way,
   * with its own ticks left out.
   */
  const filterCounts = useMemo(() => {
    const searchedAnywhere = notes.filter((note) => matchesSearch(note, searchWords) && inTabProperties(note));
    const searched = searchedAnywhere.filter(inLongFormTree);
    const withProperties = searched.filter((note) => noteMatchesProperties(note, properties, propertyContext));
    const byTag = new Map<number, number>();
    const byNone = new Map<number, number>();
    for (const category of extraCategories) {
      const others = [...tabFilters, ...extraFilters.filter((filter) => filter.categoryId !== category.id)];
      const otherNones = noneFilters.filter((none) => none.id !== category.id);
      const rest = withProperties.filter((note) => hasNoTagIn(note, otherNones));
      for (const tag of category.tags) {
        // The tag's filter goes with the others, not after them: ticking Bin is what lets Bin notes through.
        const filters = [...others, { categoryId: category.id, tagIds: [tag.id] }];
        byTag.set(tag.id, rest.filter((note) => noteMatchesFilters(note, filters)).length);
      }
      if (!category.system) {
        byNone.set(category.id, rest.filter((note) => noteMatchesFilters(note, others) && hasNoTagIn(note, [category])).length);
      }
    }
    // Properties' rules aren't tags, so they have their own map (their ids would clash with tag ids).
    const byProperty = new Map<number, number>();
    const tagged = searched.filter((note) => noteMatchesFilters(note, allFilters) && hasNoTagIn(note, noneFilters));
    // A crossed rule's count (under its negative id) is of the notes it doesn't match.
    for (const rule of PROPERTIES_CATEGORY.tags) {
      byProperty.set(rule.id, tagged.filter((note) => noteMatchesProperties(note, [rule.id], propertyContext)).length);
      byProperty.set(-rule.id, tagged.filter((note) => noteMatchesProperties(note, [-rule.id], propertyContext)).length);
    }
    // The Long dropdown's: the notes listed if that long note were the only one ticked.
    const byLongForm = new Map<number, number>();
    const others = searchedAnywhere.filter(
      (note) => noteMatchesFilters(note, allFilters) && hasNoTagIn(note, noneFilters) && noteMatchesProperties(note, properties, propertyContext),
    );
    for (const { note } of longFormOptions) {
      const tree = treeNoteIds(notes, [note.id]);
      byLongForm.set(note.id, others.filter((other) => tree.has(other.id)).length);
    }
    return { byTag, byNone, byProperty, byLongForm, total: visibleNotes.length };
  }, [
    notes,
    searchWords,
    inTabProperties,
    inLongFormTree,
    properties,
    propertyContext,
    extraCategories,
    tabFilters,
    extraFilters,
    noneFilters,
    allFilters,
    longFormOptions,
    visibleNotes.length,
  ]);

  return {
    tabFilters,
    filteredAloneTagIds,
    extraCategories,
    excludedTagIds,
    allFilters,
    noneFilters,
    properties,
    propertyContext,
    tabProperties,
    tabParents,
    longFormOptions,
    longFormTicks,
    longFormShown,
    hierarchyOn,
    collapsedIds,
    sortCategoryOf,
    sortCategory,
    treeParents,
    hidingChildren,
    insideCollapsed,
    visibleNotes,
    visibleDepths,
    columnNotes,
    columnDepths,
    columnCollapse,
    rowFiltering,
    filterCounts,
  };
}
