import { useCallback, useEffect, useState } from "react";
import type { TagSelection } from "./TagPickers";

/** Local-storage key for a tab's additional filters ("all" for the built-in tab). */
function storageKey(tabId: number | undefined): string {
  return `nwsnotes.extraFilters.${tabId ?? "all"}`;
}

function load(tabId: number | undefined): TagSelection {
  try {
    const stored = window.localStorage.getItem(storageKey(tabId));
    const parsed: unknown = stored ? JSON.parse(stored) : {};
    return typeof parsed === "object" && parsed !== null ? (parsed as TagSelection) : {};
  } catch {
    // Storage can be unavailable (e.g. blocked site data); the choices then last until reload.
    return {};
  }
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

  const set = useCallback(
    (selection: TagSelection) => {
      setState({ tabId, selection });
      try {
        window.localStorage.setItem(storageKey(tabId), JSON.stringify(selection));
      } catch {
        // See load().
      }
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

/** Local-storage key for the side-by-side columns' collapsed notes, by tab ("all" for the built-in tab). */
const SIDE_COLLAPSED_KEY = "nwsnotes.sideBySideCollapsed";

function loadSideCollapsed(): Record<string, number[]> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(SIDE_COLLAPSED_KEY) ?? "{}");
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).map(([tab, ids]) => [tab, Array.isArray(ids) ? ids.filter((id): id is number => Number.isInteger(id)) : []]),
    );
  } catch {
    return {};
  }
}

/** The key a tab's collapsed notes are kept under side by side. */
export function sideCollapsedKey(tabId: number | undefined): string {
  return String(tabId ?? "all");
}

/**
 * Side by side, with Show in hierarchy: the notes whose caret hides the notes under them, for each tab (by
 * `sideCollapsedKey`), so every column showing a tab shows it the same. Remembered on this device, apart
 * from the one-tab list's own (kept with its filter row's choices, which side by side has none of).
 */
export function useSideCollapsed(): [Record<string, number[]>, (tabId: number | undefined, noteId: number) => void] {
  const [collapsed, setCollapsed] = useState(loadSideCollapsed);
  const toggle = useCallback((tabId: number | undefined, noteId: number) => {
    setCollapsed((before) => {
      const key = sideCollapsedKey(tabId);
      const ids = before[key] ?? [];
      const next = { ...before, [key]: ids.includes(noteId) ? ids.filter((id) => id !== noteId) : [...ids, noteId] };
      try {
        window.localStorage.setItem(SIDE_COLLAPSED_KEY, JSON.stringify(next));
      } catch {
        // Storage can be unavailable; the choice then lasts until reload.
      }
      return next;
    });
  }, []);
  return [collapsed, toggle];
}
