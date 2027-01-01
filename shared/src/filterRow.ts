/*
 * The notes page's filter row (Specs/tabs.md, "Additional tab filters"): which categories it has on a tab,
 * and which notes a tab lists with some choices in it. The notes page and the Conversation page's voice
 * commands both use these, so they agree.
 */
import { withoutImageLines } from "./images";
import { descendantIds, isLongForm, type Note, orderNotes } from "./notes";
import { noteMatchesProperties, noteUnderParents, PROPERTIES_CATEGORY_ID, type PropertyContext, validProperties } from "./properties";
import { noteMatchesFilters, sortByCategory, type Tab, type TabFilter } from "./tabs";
import type { Category } from "./tags";

/**
 * The filter row's choices for a tab: category id -> the tag ids ticked in its dropdown. Made-up ids
 * keep its other choices: Properties (`PROPERTIES_CATEGORY_ID`), the Long filter (`FILTER_ROW_LONG_ID`)
 * and collapsed notes (`FILTER_ROW_COLLAPSED_ID`).
 */
export type FilterRowChoices = Record<number, number[]>;

/**
 * The "(None)" choice, kept in a category's choices in place of tag ids: only notes with none of the
 * category's tags. Tag ids start at 1 (and Lifetime's are negative), so 0 can't clash.
 */
export const FILTER_ROW_NONE_ID = 0;

/**
 * The "Long" dropdown's ticked long notes are kept under this id, which is never a real category's (user
 * categories start at 1, Lifetime is -1, Properties is -1000).
 */
export const FILTER_ROW_LONG_ID = -1001;

/** With Show in hierarchy: the notes whose caret hides the notes under them, kept under this id. */
export const FILTER_ROW_COLLAPSED_ID = -1002;

/**
 * The filter row's categories on a tab: those the tab doesn't tick tags in. A category the tab only
 * crosses tags in stays, without the crossed tags (its notes can't have them).
 */
export function filterRowCategories(categories: Category[], tab: Pick<Tab, "categories"> | undefined): Category[] {
  const tabFilters = tab?.categories ?? [];
  return categories.flatMap((category) => {
    const filter = tabFilters.find((f) => f.categoryId === category.id);
    if (!filter) return [category];
    if (filter.tagIds.length > 0) return [];
    const crossed = filter.notTagIds ?? [];
    return [{ ...category, tags: category.tags.filter((tag) => !crossed.includes(tag.id)) }];
  });
}

/**
 * The row's ticked tags, as filters (one per category with a tag ticked). A category with "(None)" ticked
 * too is left out: `passesNoneChoices` checks it, as its notes may have none of its tags instead.
 */
export function choicesToFilters(categories: Category[], choices: FilterRowChoices): TabFilter[] {
  return categories
    .filter((category) => !(choices[category.id] ?? []).includes(FILTER_ROW_NONE_ID))
    .map((category) => ({
      categoryId: category.id,
      tagIds: category.tags.filter((tag) => (choices[category.id] ?? []).includes(tag.id)).map((tag) => tag.id),
    }))
    .filter((filter) => filter.tagIds.length > 0);
}

/** The categories whose dropdown has "(None)" ticked. Lifetime has no "(None)": every note has one. */
export function noneChoiceCategories(categories: Category[], choices: FilterRowChoices): Category[] {
  return categories.filter((category) => !category.system && (choices[category.id] ?? []).includes(FILTER_ROW_NONE_ID));
}

/** Whether a note has none of the tags of any of these categories. */
export function hasNoTagIn(note: Note, categories: Category[]): boolean {
  return categories.every((category) => !category.tags.some((tag) => note.tagIds.includes(tag.id)));
}

/**
 * Whether a note passes the dropdowns with "(None)" ticked (`noneCategories`): in each, it has none of the
 * category's tags, or one of the tags ticked with "(None)".
 */
export function passesNoneChoices(note: Note, noneCategories: Category[], choices: FilterRowChoices): boolean {
  return noneCategories.every(
    (category) => hasNoTagIn(note, [category]) || category.tags.some((tag) => (choices[category.id] ?? []).includes(tag.id) && note.tagIds.includes(tag.id)),
  );
}

/**
 * The tab's filters and the row's, one per category: the row's ticks in a category the tab only crosses
 * go with its crosses.
 */
export function withRowFilters(tabFilters: TabFilter[], rowFilters: TabFilter[]): TabFilter[] {
  return [
    ...tabFilters.map((filter) => {
      const ticked = rowFilters.find((other) => other.categoryId === filter.categoryId);
      return ticked ? { ...filter, tagIds: ticked.tagIds } : filter;
    }),
    ...rowFilters.filter((filter) => !tabFilters.some((other) => other.categoryId === filter.categoryId)),
  ];
}

/** Whether the row has anything chosen that narrows the list (collapsed notes aside). */
export function filterRowFiltering(choices: FilterRowChoices): boolean {
  return Object.entries(choices).some(([id, chosen]) => Number(id) !== FILTER_ROW_COLLAPSED_ID && chosen.length > 0);
}

/**
 * The notes a tab lists with these filter-row choices, as a flat list (no hierarchy, so collapsed notes
 * hide nothing; no search): in the shared order, sorted by the tab's category if it has one.
 */
export function filterRowNotes(
  notes: Note[],
  categories: Category[],
  tab: Tab | undefined,
  choices: FilterRowChoices,
  noteOrder: number[],
  context: PropertyContext,
): Note[] {
  const tabFilters = tab?.categories ?? [];
  const rowCategories = filterRowCategories(categories, tab);
  const filters = withRowFilters(tabFilters, choicesToFilters(rowCategories, choices));
  const none = noneChoiceCategories(rowCategories, choices);
  const tabProperties = validProperties(tab?.properties);
  const inTabRules = (note: Note) => noteMatchesProperties(note, tabProperties, context) && noteUnderParents(note, tab?.parents, context);
  const properties = validProperties(choices[PROPERTIES_CATEGORY_ID]);
  // The Long filter: only the ticked long notes (if they're still options) and the notes under them.
  const longOptions = new Set(notes.filter((note) => isLongForm(note) && noteMatchesFilters(note, tabFilters) && inTabRules(note)).map((note) => note.id));
  const longTicks = (choices[FILTER_ROW_LONG_ID] ?? []).filter((id) => longOptions.has(id));
  const longShown = longTicks.length > 0 ? new Set(longTicks.flatMap((id) => [id, ...descendantIds(notes, id)])) : undefined;
  const listed = notes.filter(
    (note) =>
      noteMatchesFilters(note, filters) &&
      passesNoneChoices(note, none, choices) &&
      inTabRules(note) &&
      noteMatchesProperties(note, properties, context) &&
      (longShown === undefined || longShown.has(note.id)),
  );
  const sortCategory = tab?.sortCategoryId === undefined ? undefined : categories.find((category) => category.id === tab.sortCategoryId);
  return sortByCategory(orderNotes(listed, noteOrder), sortCategory);
}

/** The search box's text as the words a note must have (lower case). */
export function searchWordsOf(text: string): string[] {
  return text.toLowerCase().split(/\s+/).filter(Boolean);
}

/**
 * Search: whether every word appears (ignoring case) in the note's typed title or typed long
 * details (not their images). With words to find, a handwritten title never matches. No words: every note matches.
 */
export function matchesSearch(note: Note, words: string[]): boolean {
  if (words.length === 0) return true;
  if (note.titleText === undefined) return false;
  // An image's line ("[image:…]") isn't searched.
  const text = `${note.titleText}\n${withoutImageLines(note.detailsText ?? "")}`.toLowerCase();
  return words.every((word) => text.includes(word));
}
