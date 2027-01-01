import { useCallback, useEffect, useMemo, useState } from "react";
import { LONG_FORM_COLLAPSED_ID } from "./parents";
import type { TagSelection } from "./TagPickers";
import { isTemporaryTabId } from "./temporaryTabs";

/** Local-storage key for a tab's additional filters ("all" for the built-in tab). */
function storageKey(tabId: number | undefined): string {
  return `nwsnotes.extraFilters.${tabId ?? "all"}`;
}

/** A tab's filter-row choices, as saved on this device. */
export function loadExtraFilters(tabId: number | undefined): TagSelection {
  return load(tabId);
}

/**
 * Saves a tab's filter-row choices made elsewhere (by a voice command), keeping its collapsed notes
 * unless every choice is cleared (as the reset button does); the notes page picks them up.
 */
export function saveExtraFilters(tabId: number | undefined, selection: TagSelection) {
  const collapsed = load(tabId)[LONG_FORM_COLLAPSED_ID];
  const cleared = Object.keys(selection).length === 0;
  save(tabId, cleared || !collapsed ? selection : { ...selection, [LONG_FORM_COLLAPSED_ID]: collapsed });
}

/** Temporary tabs' choices: kept in memory only, never on the device (see temporaryTabs.ts). */
const temporaryChoices = new Map<number, TagSelection>();

/** A new temporary tab's filter-row choices to start with (just its note ticked in the Long filter). */
export function startTemporaryFilters(tabId: number, selection: TagSelection) {
  temporaryChoices.set(tabId, selection);
}

/** A temporary tab has gone: its choices go too. */
export function forgetTemporaryFilters(tabId: number) {
  temporaryChoices.delete(tabId);
}

function load(tabId: number | undefined): TagSelection {
  if (isTemporaryTabId(tabId)) return temporaryChoices.get(tabId) ?? {};
  try {
    const stored = window.localStorage.getItem(storageKey(tabId));
    const parsed: unknown = stored ? JSON.parse(stored) : {};
    return typeof parsed === "object" && parsed !== null ? (parsed as TagSelection) : {};
  } catch {
    // Storage can be unavailable (e.g. blocked site data); the choices then last until reload.
    return {};
  }
}

/** Told the tab whose saved choices just changed, so every view of them (one tab, or side by side) reloads. */
const listeners = new Set<(tabId: number | undefined) => void>();

function save(tabId: number | undefined, selection: TagSelection) {
  if (isTemporaryTabId(tabId)) temporaryChoices.set(tabId, selection);
  else {
    try {
      window.localStorage.setItem(storageKey(tabId), JSON.stringify(selection));
    } catch {
      // See load().
    }
  }
  for (const listener of listeners) listener(tabId);
}

/**
 * The selected tab's additional filters (the dropdown row above the note list). Each tab keeps its
 * own choices, remembered on this device, and they come back the next time the tab is opened.
 */
export function useExtraFilters(tabId: number | undefined): [TagSelection, (selection: TagSelection) => void] {
  const [state, setState] = useState(() => ({ tabId, selection: load(tabId) }));
  // Switching tab loads that tab's saved choices.
  useEffect(() => {
    if (state.tabId !== tabId) setState({ tabId, selection: load(tabId) });
  }, [tabId, state.tabId]);

  // Changed elsewhere (side by side, collapsing a note in a column showing this tab): reloaded.
  useEffect(() => {
    const listener = (changed: number | undefined) => {
      if (changed === tabId) setState({ tabId, selection: load(tabId) });
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, [tabId]);

  const set = useCallback(
    (selection: TagSelection) => {
      setState({ tabId, selection });
      save(tabId, selection);
    },
    [tabId],
  );

  return [state.tabId === tabId ? state.selection : load(tabId), set];
}

/**
 * Where a set of category choosers is: a tab's add area (its id, or undefined for "All"), or the Parent
 * pop-up's tag filter, which has one for the device wherever it's opened from.
 */
export type ChooserPlace = number | undefined | "parent-dialog";

/** Local-storage key for which categories a tab's add area (or the Parent pop-up) shows as dropdowns ("all" for the built-in tab). */
function collapsedKey(tabId: ChooserPlace): string {
  return `nwsnotes.collapsedCategories.${tabId ?? "all"}`;
}

function loadCollapsed(tabId: ChooserPlace): number[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(collapsedKey(tabId)) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((id): id is number => Number.isInteger(id)) : [];
  } catch {
    return [];
  }
}

/**
 * The categories the add/edit area shows as a dropdown rather than pills, for the selected tab (or in the
 * Parent pop-up's tag filter). Every category starts as pills (new ones too). Each tab keeps its own, and
 * the pop-up one of its own, remembered on this device.
 */
export function useCollapsedCategories(tabId: ChooserPlace): [number[], (categoryIds: number[]) => void] {
  const [state, setState] = useState(() => ({ tabId, collapsed: loadCollapsed(tabId) }));
  useEffect(() => {
    if (state.tabId !== tabId) setState({ tabId, collapsed: loadCollapsed(tabId) });
  }, [tabId, state.tabId]);

  const set = useCallback(
    (collapsed: number[]) => {
      setState({ tabId, collapsed });
      try {
        window.localStorage.setItem(collapsedKey(tabId), JSON.stringify(collapsed));
      } catch {
        // Storage can be unavailable; the choice then lasts until reload.
      }
    },
    [tabId],
  );

  return [state.tabId === tabId ? state.collapsed : loadCollapsed(tabId), set];
}


/** The key a tab's collapsed notes are given by in `useSideCollapsed`'s record ("all" for the built-in tab). */
export function sideCollapsedKey(tabId: number | undefined): string {
  return String(tabId ?? "all");
}

/**
 * Side by side, with Show in hierarchy: the notes whose caret hides the notes under them, for each of the
 * columns' tabs (by `sideCollapsedKey`), and a toggle for one. They're the one-tab list's own: kept with
 * each tab's filter-row choices on this device, so a note collapsed in either view is collapsed in both.
 */
export function useSideCollapsed(
  tabIds: (number | undefined)[],
): [Record<string, number[]>, (tabId: number | undefined, noteId: number) => void] {
  /** Bumped whenever any tab's saved choices change, to read them again. */
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const listener = () => setVersion((v) => v + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  const tabsKey = tabIds.map(sideCollapsedKey).join(",");
  const collapsed = useMemo(
    () => Object.fromEntries(tabIds.map((tabId) => [sideCollapsedKey(tabId), load(tabId)[LONG_FORM_COLLAPSED_ID] ?? []])),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `tabsKey` stands for `tabIds`, a fresh array each render, and `version` is there to read the saved choices again.
    [tabsKey, version],
  );
  const toggle = useCallback((tabId: number | undefined, noteId: number) => {
    const selection = load(tabId);
    const ids = selection[LONG_FORM_COLLAPSED_ID] ?? [];
    save(tabId, { ...selection, [LONG_FORM_COLLAPSED_ID]: ids.includes(noteId) ? ids.filter((id) => id !== noteId) : [...ids, noteId] });
  }, []);
  return [collapsed, toggle];
}
