/*
 * Temporary tabs (see Specs/tabs.md, "Temporary tabs"): a long note's "View complete hierarchy" opens one.
 * It lists what "All" lists, always in hierarchy, with its own filter row (kept in memory, not on the
 * device), starting with just that note ticked in the Long filter. It's never stored: it goes as soon as
 * it isn't shown (another tab is chosen, by a tab, Back or Forward), and on a reload.
 *
 * Its id is negative, so it can't be a stored tab's (those start at 1), and each one gets a new id that's
 * never used again in this browser tab, so an old history entry can't land on a later temporary tab: an
 * entry whose temporary tab has gone goes to "All".
 */
import type { Note, Tab } from "@nwsnotes/shared";
import { shortTitle } from "./parents";

/** A temporary tab: its id, and the long note whose hierarchy it shows (with its title then, in case it goes). */
export interface TemporaryTab {
  id: number;
  noteId: number;
  title: string;
}

/** True for a temporary tab's id (negative); "All" (undefined or null) and stored tabs aren't. */
export function isTemporaryTabId(id: number | null | undefined): id is number {
  return typeof id === "number" && id < 0;
}

/** The temporary tab's name in the strips: "Hierarchy: " and its note's title (as it is now), cut short. */
const TITLE_MAX = 30;

const COUNTER_KEY = "nwsnotes.temporaryTabCounter";
/** If this browser tab's storage can't be used: counted here (from a random start, as below). */
let fallbackCounter: number | undefined;

/**
 * A new temporary tab's id. Counted down in this browser tab's session storage, which outlives a reload
 * as its history does. The count starts at a random number, so another browser tab (whose side-by-side
 * columns are remembered on the same device) doesn't count from the same place.
 */
export function newTemporaryTabId(): number {
  const start = () => 1 + Math.floor(Math.random() * 1_000_000);
  try {
    const stored = Number(window.sessionStorage.getItem(COUNTER_KEY));
    const next = Number.isInteger(stored) && stored > 0 ? stored + 1 : start();
    window.sessionStorage.setItem(COUNTER_KEY, String(next));
    return -next;
  } catch {
    fallbackCounter = fallbackCounter === undefined ? start() : fallbackCounter + 1;
    return -fallbackCounter;
  }
}

/**
 * A temporary tab as a tab: no filters (so it lists what "All" lists, its Long filter choosing the note), always
 * in hierarchy. Side by side (`inColumn`), where columns have no filter row, it's limited to the note as its
 * parent note instead, so a column still lists just the note and everything under it.
 */
export function temporaryTabAsTab(tab: TemporaryTab, notes: Note[] | undefined, inColumn: boolean): Tab {
  const note = notes?.find((other) => other.id === tab.noteId);
  const title = note?.titleText !== undefined ? shortTitle(note, TITLE_MAX) : tab.title;
  return { id: tab.id, name: `Hierarchy: ${title}`, categories: [], hierarchy: true, ...(inColumn && { parents: [tab.noteId] }) };
}
