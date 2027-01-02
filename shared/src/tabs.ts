/* Tabs: their filters, menus and sorting, which notes they show, and moving notes between them. */

import { isCustomLifetime, isLifetimeTag, LIFETIME_ACTIVE, LIFETIME_ARCHIVED, LIFETIME_BIN, LIFETIME_CATEGORY_ID, LIFETIME_NEW, LIFETIME_WAITING, lifetimeIn, lifetimeOf } from "./lifetime";
import { isAncestor, isLongForm, type Note } from "./notes";
import { noteMatchesProperties, noteUnderParents, PROPERTIES_CATEGORY, type PropertyContext } from "./properties";
import { sharedTagIdsOf } from "./sharing";
import { nameClashesWithSpokenName, spokenNameError } from "./sms";
import type { Category } from "./tags";
import { sameName, validateName } from "./validation";

/**
 * One category in a tab's filter: a note matches it if it has at least one of the ticked tags (when any
 * are ticked) and none of the crossed ones.
 */
export interface TabFilter {
  categoryId: number;
  /** The ticked tags from that category. Empty only when some are crossed. */
  tagIds: number[];
  /** A tab's crossed ("not") tags from that category: notes with any of them aren't shown. Missing: none. */
  notTagIds?: number[];
}

/** A named filter. Notes are shown when they match every category in `categories`. */
export interface Tab {
  /** Unique id assigned by the server, starting at 1. The built-in "All" tab isn't stored and has no id. */
  id: number;
  name: string;
  categories: TabFilter[];
  /** "left": shown in the left strip. Missing: along the top (the usual place). */
  placement?: TabPlacement;
  /** An easier name to say when adding notes by text message. Missing: none. */
  spokenName?: string;
  /**
   * The category the tab's notes are sorted by (see `sortByCategory`). Missing: the usual shared order.
   * Lifetime and "Shared with me" can be chosen, but not a category the tab filters to a single tag.
   */
  sortCategoryId?: number;
  /**
   * With `sortCategoryId`: notes with no tag in the sort category come first rather than last. Only true is
   * stored; missing: last.
   */
  untaggedFirst?: boolean;
  /**
   * Rules about the notes themselves (see `PROPERTIES_CATEGORY`), as the filter row's Properties dropdown
   * stores them: a ticked rule's id, or a crossed one's negative. Missing: none.
   */
  properties?: number[];
  /**
   * Parent notes: long notes (the user's own, or shared with them) whose trees the tab is limited to. A
   * note is shown if it's one of them or under one, at any depth (see `noteUnderParents`). The first is
   * the parent new notes get. Ids of notes since deleted are ignored. Missing: none.
   */
  parents?: number[];
  /** Show in hierarchy: child notes are listed under their parents, indented. Only true is stored; missing: off. */
  hierarchy?: boolean;
  /**
   * Similar notes while typing (see `findSimilarNotes`): while a new regular note is typed on this tab, notes like it
   * from the whole notebook are shown above the add area. Only true is stored; missing: off.
   */
  similarNotes?: boolean;
  /**
   * "whiteboard": the tab shows its notes placed anywhere on a board (see `WhiteboardNote`) instead of in a
   * list. Missing: a list. Its `hierarchy` and `sortCategoryId` are kept, but only apply as a list.
   */
  layout?: TabLayout;
  /**
   * A "pseudo-tab": this long note, pinned to the tab bar. Selecting the tab opens the note's editor
   * (with no Finish button) where the list would be, instead of listing notes. Its `categories` are empty,
   * and it has no spoken name, sort, properties or hierarchy.
   */
  noteId?: number;
  /**
   * A menu tab: it holds the tabs whose `menuId` is its id, and clicking it opens a dropdown of them. It's
   * never selected itself. Its `categories` are empty, and it has only a name and a placement.
   */
  menu?: true;
  /**
   * The menu tab this tab is in (see `menu`): it shows only in that menu's dropdown, not in the tab bars.
   * Its own `placement` is kept but not used meanwhile. Missing: directly in a tab bar.
   */
  menuId?: number;
}

/** True if the tab is a pseudo-tab: a long note pinned to the tab bar (see `Tab.noteId`). */
export function isNoteTab(tab: Pick<Tab, "noteId">): boolean {
  return tab.noteId !== undefined;
}

/** True if the tab is a menu tab, which holds other tabs (see `Tab.menu`). */
export function isMenuTab(tab: Pick<Tab, "menu">): boolean {
  return tab.menu === true;
}

/** True if the tab lists notes by its filters: neither a pinned note (`noteId`) nor a menu tab. */
export function isFilterTab(tab: Pick<Tab, "noteId" | "menu">): boolean {
  return !isNoteTab(tab) && !isMenuTab(tab);
}

/** The menu's first character, an arrow and the tab's name: what a menu tab shows while `tab`, in it, is selected. */
export function menuTabLabel(menuName: string, tabName: string): string {
  return `${Array.from(menuName)[0] ?? ""} → ${tabName}`;
}

/** The tabs in the menu `menuId`, in the tabs' order. */
export function menuMembers<T extends Pick<Tab, "menuId">>(tabs: readonly T[], menuId: number): T[] {
  return tabs.filter((tab) => tab.menuId === menuId);
}

/**
 * The entries of a tab bar: each tab directly in it, and each menu tab that holds at least one tab (an
 * empty menu isn't shown), in the tabs' order. A tab in a menu isn't an entry of its own.
 */
export function tabBarEntries<T extends Pick<Tab, "id" | "menu" | "menuId">>(tabs: readonly T[]): T[] {
  return tabs.filter((tab) => tab.menuId === undefined && (!isMenuTab(tab) || tabs.some((other) => other.menuId === tab.id)));
}

/** The category a tab is sorted by, with where its untagged notes go (see `Tab.untaggedFirst`). */
export type SortCategory = Category & { untaggedFirst?: boolean };

/**
 * The category a tab is sorted by, if it's sorted and the category still exists. With `untaggedFirst`, a copy
 * of the category that says so; otherwise the category itself.
 */
export function tabSortCategory(tab: Pick<Tab, "sortCategoryId" | "untaggedFirst"> | undefined, categories: readonly Category[]): SortCategory | undefined {
  if (tab?.sortCategoryId === undefined) return undefined;
  const category = categories.find((c) => c.id === tab.sortCategoryId);
  return category && tab.untaggedFirst === true ? { ...category, untaggedFirst: true } : category;
}

/**
 * Which of a tab's sort groups a note is in: the place, in the category's tag order, of the first of its
 * tags in `category` (its Lifetime, for Lifetime), or, if it has none, after them all (before them all, -1,
 * when the category's `untaggedFirst` is set). `tagIds`: the note's tags, if not its own (a note about to be
 * moved to another tab).
 */
export function sortGroupOf(note: Note, category: SortCategory, tagIds: number[] = note.tagIds): number {
  const ids = category.id === LIFETIME_CATEGORY_ID ? [lifetimeOf({ ...note, tagIds })] : tagIds;
  const index = category.tags.findIndex((tag) => ids.includes(tag.id));
  if (index >= 0) return index;
  return category.untaggedFirst === true ? -1 : category.tags.length;
}

/**
 * Notes (already in the shared order) sorted by `category`, for a tab that's sorted by it: grouped by
 * their tag in it, in the category's tag order, with notes that have none last (first with `untaggedFirst`).
 * Within each group they keep the order they're in. No category (or one that no longer exists): as they are.
 */
export function sortByCategory<T extends Note>(notes: T[], category: SortCategory | undefined): T[] {
  if (!category) return notes;
  return notes
    .map((note, index) => ({ note, index, group: sortGroupOf(note, category) }))
    .sort((a, b) => a.group - b.group || a.index - b.index)
    .map(({ note }) => note);
}

/** Body of POST /api/tabs and PUT /api/tabs/:id. */
export interface TabRequest {
  name: string;
  categories: TabFilter[];
  /** Where the tab shows: "left" for the left strip; missing means the top strip. */
  placement?: TabPlacement;
  /** An easier name to say when adding notes by text message; missing or empty means none. */
  spokenName?: string;
  /** The category the tab's notes are sorted by; missing means the usual shared order. */
  sortCategoryId?: number;
  /** With `sortCategoryId`: notes with no tag in it come first; missing or false means last. */
  untaggedFirst?: boolean;
  /** Ticked (id) and crossed (negative id) Properties rules; missing or empty means none. */
  properties?: number[];
  /** Parent notes the tab is limited to (long notes' ids, in order: the first is new notes' parent); missing or empty means none. */
  parents?: number[];
  /** Show in hierarchy (child notes listed under their parents); missing or false means off. */
  hierarchy?: boolean;
  /** Similar notes while typing; missing or false means off. */
  similarNotes?: boolean;
  /** "whiteboard" for a whiteboard tab; missing or "list" means a list. */
  layout?: TabLayout;
  /**
   * Pins this long note to the tab bar (a pseudo-tab, see `Tab.noteId`). Then only `name` and
   * `placement` are used besides this: send `categories: []`.
   */
  noteId?: number;
  /** Makes a menu tab (see `Tab.menu`). Then only `name` and `placement` are used besides this: send `categories: []`. */
  menu?: true;
  /** The menu tab to put this tab in (null is also accepted); missing means none. Not for a menu tab. */
  menuId?: number;
}

/** Where a tab shows on the notes page: along the top, or down the left-hand side. */
export type TabPlacement = "top" | "left";

/** How a tab shows its notes: in a list (the usual way), or placed anywhere on a whiteboard. */
export type TabLayout = "list" | "whiteboard";

/** Body of PUT /api/tabs/all: the built-in "All" tab's settings. */
export interface AllTabRequest {
  placement: TabPlacement;
  /** Show in hierarchy (child notes listed under their parents); missing means off. */
  hierarchy?: boolean;
}

/**
 * Body of PUT /api/notes/:id/tab-move: dragging a note onto another tab in edit-order mode. The server
 * works out the tags with `tagsForTabMove`, from the note as it is then.
 */
export interface TabMoveRequest {
  toTabId: number;
  /** The tab it was dragged from; undefined for "All". */
  fromTabId?: number;
  /** The note's lastModifiedDateTime when it was dropped: refused if it has changed since. */
  baseModifiedDateTime?: string;
  /**
   * Side by side, a note dragged into another column also gets a new place: the whole new shared order
   * (as `PUT /api/notes/order` takes it), saved in the same change as the tags.
   */
  noteOrder?: number[];
  /** With Show in hierarchy: its new parent (a long note's id, or null for the top level). Left out, it keeps its parent. */
  parentId?: number | null;
}

/** One category's tags before and after a move to a tab (only categories that change). */
export interface TabMoveChange {
  categoryId: number;
  removed: number[];
  added: number[];
}

export type TabMove = { ok: true; tagIds: number[]; changes: TabMoveChange[] } | { ok: false; error: string };

/**
 * The tags a note gets when it's dragged onto tab `to` from tab `from` (undefined: "All"). `categories`
 * includes Lifetime. For each of `to`'s filters the note keeps a tag it already has, or else gets the
 * filter's first tag (in a single-select category, replacing the one it had; Lifetime never becomes
 * New), and the tags `to` crosses are taken off (a crossed Lifetime becomes Active, or failing that Waiting
 * or Archived). Then the tags of `from`'s filters are taken off, in categories `to` doesn't filter on (never
 * Lifetime, which every note has one of), so the note leaves the tab it came from.
 */
export function tagsForTabMove(note: Note, categories: Category[], to: Tab, from: Tab | undefined): TabMove {
  let tagIds = note.tagIds.some(isLifetimeTag) ? [...note.tagIds] : [...note.tagIds, LIFETIME_ACTIVE];
  for (const filter of to.categories) {
    const category = categories.find((c) => c.id === filter.categoryId);
    // Its crossed tags come off (a crossed Lifetime is replaced: every note has one).
    const crossed = filter.notTagIds ?? [];
    if (category?.id === LIFETIME_CATEGORY_ID && lifetimeIn(crossed, lifetimeOf({ ...note, tagIds })) && filter.tagIds.length === 0) {
      const replacement = [LIFETIME_ACTIVE, LIFETIME_WAITING, LIFETIME_ARCHIVED].find((id) => !crossed.includes(id));
      if (replacement === undefined) return { ok: false, error: `"${to.name}" doesn't show notes that can be moved into it.` };
      tagIds = [...tagIds.filter((id) => !isLifetimeTag(id)), replacement];
    } else if (category?.id !== LIFETIME_CATEGORY_ID) {
      tagIds = tagIds.filter((id) => !crossed.includes(id));
    }
    if (filter.tagIds.length === 0) continue;
    // A note shared with the user that already has one of the shared tags the tab shows is in it already.
    if (category?.shared && filter.tagIds.some((id) => tagIds.includes(id))) continue;
    if (!category || category.shared) {
      return { ok: false, error: `"${to.name}" shows tags shared with you, so your own notes can't be moved into it.` };
    }
    const options = filter.tagIds.filter((id) => category.tags.some((tag) => tag.id === id));
    const lifetimeFilter = category.id === LIFETIME_CATEGORY_ID;
    if (lifetimeFilter ? lifetimeIn(options, lifetimeOf({ ...note, tagIds })) : options.some((id) => tagIds.includes(id))) continue;
    // Moving never makes a note New, or puts it in a custom Active state (only editing does).
    const pick = options.find((id) => id !== LIFETIME_NEW && !isCustomLifetime(id));
    if (pick === undefined) {
      const custom = options.length > 0 && options.every(isCustomLifetime);
      return {
        ok: false,
        error: custom
          ? `Notes are only put in a custom Active state by editing them, so they can't be moved to "${to.name}".`
          : options.length > 0
            ? `Notes can't be made New, so they can't be moved to "${to.name}".`
            : `"${to.name}" has no tags to give the note.`,
      };
    }
    if (!category.multiSelect) tagIds = tagIds.filter((id) => !category.tags.some((tag) => tag.id === id));
    tagIds.push(pick);
  }
  for (const filter of from?.categories ?? []) {
    if (filter.categoryId === LIFETIME_CATEGORY_ID || to.categories.some((f) => f.categoryId === filter.categoryId)) continue;
    tagIds = tagIds.filter((id) => !filter.tagIds.includes(id));
  }
  // The Lifetime tag stays last, as everywhere else.
  const lifetime = tagIds.find(isLifetimeTag)!;
  tagIds = [...tagIds.filter((id) => id !== lifetime), lifetime];
  const changes: TabMoveChange[] = [];
  for (const category of categories) {
    const inCategory = (ids: number[]) => category.tags.filter((tag) => ids.includes(tag.id)).map((tag) => tag.id);
    const before = inCategory(category.id === LIFETIME_CATEGORY_ID ? [lifetimeOf(note)] : note.tagIds);
    const after = inCategory(tagIds);
    const removed = before.filter((id) => !after.includes(id));
    const added = after.filter((id) => !before.includes(id));
    if (removed.length > 0 || added.length > 0) changes.push({ categoryId: category.id, removed, added });
  }
  return { ok: true, tagIds, changes };
}

/**
 * `tagsForTabMove` for a note shared with the user (`note` as they see it: its shared tags, their own tags,
 * then its Lifetime). Only the user's own tags can change: a tab that needs a shared tag the note doesn't have,
 * crosses one it has, or would change its Lifetime is refused, and the shared tags of the tab it came from stay
 * on it. `categories`: the user's own, "Shared with me" and Lifetime.
 */
export function tagsForSharedNoteTabMove(note: Note, categories: Category[], to: Tab, from: Tab | undefined): TabMove {
  const refused: TabMove = { ok: false, error: `You can't change the tags of ${note.shared?.ownerName ?? "their owner"}'s notes.` };
  const sharedIds = sharedTagIdsOf(categories);
  const needsSharedChange = to.categories.some((filter) => {
    if (!categories.find((category) => category.id === filter.categoryId)?.shared) return false;
    return (filter.tagIds.length > 0 && !filter.tagIds.some((id) => note.tagIds.includes(id))) || (filter.notTagIds ?? []).some((id) => note.tagIds.includes(id));
  });
  if (needsSharedChange) return refused;
  const move = tagsForTabMove(note, categories, to, from);
  if (!move.ok) return move;
  const lifetime = lifetimeOf(note);
  if (lifetimeOf({ ...note, tagIds: move.tagIds }) !== lifetime) return refused;
  const shared = note.tagIds.filter((id) => sharedIds.has(id));
  const own = move.tagIds.filter((id) => !sharedIds.has(id) && !isLifetimeTag(id));
  const changes = move.changes.filter((change) => !categories.find((category) => category.id === change.categoryId)?.shared);
  return { ok: true, tagIds: [...shared, ...own, lifetime], changes };
}

export const TABS_MAX = 40;

/** Name of the built-in tab, which shows every note. It can't be used for another tab. */
export const ALL_TAB_NAME = "All";
export const TAB_NAME_MAX_LENGTH = 20;

/**
 * True if a note is shown under these filters (a tab's own plus any additional filters): it must have,
 * for every filter, at least one of that filter's ticked tags (if it ticks any) and none of its crossed
 * ones. Bin notes are hidden unless a filter ticks Bin (crossing other Lifetime tags doesn't show them).
 */
export function noteMatchesFilters(note: Note, filters: TabFilter[], includeBin = false): boolean {
  const lifetime = lifetimeOf(note);
  if (!includeBin && lifetime === LIFETIME_BIN && !filters.some((filter) => filter.categoryId === LIFETIME_CATEGORY_ID && filter.tagIds.includes(LIFETIME_BIN))) {
    return false;
  }
  return filters.every((filter) => {
    const has = (id: number) => (filter.categoryId === LIFETIME_CATEGORY_ID ? lifetimeIn([id], lifetime) : note.tagIds.includes(id));
    return (filter.tagIds.length === 0 || filter.tagIds.some(has)) && !(filter.notTagIds ?? []).some(has);
  });
}

/**
 * A tab's filters with some tags taken out (deleted, or no longer shared), ticked or crossed; a filter
 * left with neither is dropped.
 */
export function filtersWithoutTags(filters: TabFilter[], gone: (tagId: number) => boolean): TabFilter[] {
  return filters.flatMap((filter) => {
    const tagIds = filter.tagIds.filter((id) => !gone(id));
    const notTagIds = (filter.notTagIds ?? []).filter((id) => !gone(id));
    if (tagIds.length === 0 && notTagIds.length === 0) return [];
    return [{ categoryId: filter.categoryId, tagIds, ...(notTagIds.length > 0 && { notTagIds }) }];
  });
}

/** Whether a tab with these filters shows New notes as far as Lifetime goes (so whether texted notes, always New, show in it). */
export function filtersShowNew(filters: TabFilter[]): boolean {
  const lifetime = filters.find((filter) => filter.categoryId === LIFETIME_CATEGORY_ID);
  return !lifetime || ((lifetime.tagIds.length === 0 || lifetime.tagIds.includes(LIFETIME_NEW)) && !(lifetime.notTagIds ?? []).includes(LIFETIME_NEW));
}

/**
 * True if a tab (the built-in "All" when undefined) shows a note: it matches the tab's tag filters, its
 * Properties rules (see `noteMatchesProperties`) and its parent notes (see `noteUnderParents`).
 */
export function noteMatchesTab(note: Note, tab: Pick<Tab, "categories" | "properties" | "parents"> | undefined, context: PropertyContext): boolean {
  return (
    noteMatchesFilters(note, tab?.categories ?? []) &&
    noteMatchesProperties(note, tab?.properties ?? [], context) &&
    noteUnderParents(note, tab?.parents, context)
  );
}

/**
 * The parent a note dragged onto tab `to` needs, to be shown there: undefined if it's already one of the
 * tab's parent notes or under one (or the tab has none in its notebook); otherwise the first of them in
 * its notebook that isn't inside the note itself (undefined if there's none). `notebook`: the notes in
 * the same notebook as the note (a parent must be in it); `note` as it will be (e.g. with the parent a
 * drop gave it).
 */
export function parentForTabMove(note: Note, to: Pick<Tab, "parents">, notebook: readonly Note[]): number | undefined {
  const inNotebook = (to.parents ?? []).filter((id) => notebook.some((other) => other.id === id && isLongForm(other)));
  if (inNotebook.length === 0) return undefined;
  const parentOf = new Map(notebook.map((other) => [other.id, other.parentId]));
  parentOf.set(note.id, note.parentId);
  if (noteUnderParents(note, inNotebook, { now: 0, parentIds: new Set(), parentOf })) return undefined;
  // A note can't go inside one of its own child notes, which would make a loop.
  return inNotebook.find((id) => !isAncestor(notebook, note.id, id));
}

/** Checks a request's `menuId`: missing or null for none, else an existing menu tab's id. */
function validateMenuId(raw: unknown, tabs: readonly Tab[]): { ok: true; menuId: number | undefined } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, menuId: undefined };
  const menu = tabs.find((tab) => tab.id === raw);
  if (!menu || !isMenuTab(menu)) return { ok: false, error: `Tab ${String(raw)} isn't a menu, so a tab can't be put in it.` };
  return { ok: true, menuId: menu.id };
}

/**
 * Checks a tab being added (`existing` undefined) or edited, against all current tabs and categories.
 * Returns the cleaned request: name trimmed, filters in category order with their tags in tag order.
 */
export function validateTab(
  raw: unknown,
  tabs: Tab[],
  categories: Category[],
  existing?: Tab,
  /** The long notes that can be a tab's parent notes: the user's own and those shared with them. */
  longNoteIds: ReadonlySet<number> = new Set(),
): { ok: true; tab: TabRequest } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "The tab is missing." };
  }
  if (!existing && tabs.length >= TABS_MAX) {
    return { ok: false, error: `You can have at most ${TABS_MAX} tabs, as well as "${ALL_TAB_NAME}".` };
  }
  const input = raw as Partial<Record<keyof TabRequest, unknown>>;

  const name = validateName(input.name, "The tab name", TAB_NAME_MAX_LENGTH);
  if (!name.ok) return name;
  if (sameName(name.value, ALL_TAB_NAME)) {
    return { ok: false, error: `The name "${ALL_TAB_NAME}" is used by the built-in tab that shows every note.` };
  }
  const others = tabs.filter((other) => other.id !== existing?.id);
  const clash = others.find((other) => sameName(other.name, name.value));
  if (clash) {
    return { ok: false, error: `There is already a tab called "${clash.name}".` };
  }
  const spokenClash = nameClashesWithSpokenName(name.value, others);
  if (spokenClash) {
    return { ok: false, error: `The tab "${spokenClash.name}" already uses that as its spoken name.` };
  }
  if (input.spokenName !== undefined && input.spokenName !== null && typeof input.spokenName !== "string") {
    return { ok: false, error: "The spoken name must be text." };
  }
  const spokenName = typeof input.spokenName === "string" ? input.spokenName.trim() : "";
  if (spokenName !== "") {
    const error = spokenNameError(spokenName, name.value, others);
    if (error) return { ok: false, error };
  }

  if (!Array.isArray(input.categories)) {
    return { ok: false, error: "The tab's filters are missing." };
  }
  const filters: TabFilter[] = [];
  for (const rawFilter of input.categories as unknown[]) {
    const filter = (typeof rawFilter === "object" && rawFilter !== null ? rawFilter : {}) as Partial<
      Record<keyof TabFilter, unknown>
    >;
    const category = categories.find((c) => c.id === filter.categoryId);
    if (!category) {
      return { ok: false, error: `Category ${String(filter.categoryId)} doesn't exist.` };
    }
    if (filters.some((f) => f.categoryId === category.id)) {
      return { ok: false, error: `The category "${category.name}" appears twice.` };
    }
    if (!Array.isArray(filter.tagIds) || (filter.notTagIds !== undefined && filter.notTagIds !== null && !Array.isArray(filter.notTagIds))) {
      return { ok: false, error: `The "${category.name}" filter's tags must be lists.` };
    }
    const tagIds = filter.tagIds as unknown[];
    const notTagIds = (filter.notTagIds ?? []) as unknown[];
    if (tagIds.length === 0 && notTagIds.length === 0) {
      return { ok: false, error: `Choose at least one "${category.name}" tag, or leave that category out.` };
    }
    const all = [...tagIds, ...notTagIds];
    for (const [index, id] of all.entries()) {
      if (!category.tags.some((tag) => tag.id === id)) {
        return { ok: false, error: `Tag ${String(id)} isn't in the category "${category.name}".` };
      }
      if (all.indexOf(id) !== index) {
        return { ok: false, error: `Tag ${String(id)} appears twice in "${category.name}".` };
      }
    }
    // In tag order.
    const inOrder = (ids: unknown[]) => category.tags.map((tag) => tag.id).filter((id) => ids.includes(id));
    filters.push({
      categoryId: category.id,
      tagIds: inOrder(tagIds),
      ...(notTagIds.length > 0 && { notTagIds: inOrder(notTagIds) }),
    });
  }
  filters.sort((a, b) => a.categoryId - b.categoryId);

  if (input.properties !== undefined && input.properties !== null && !Array.isArray(input.properties)) {
    return { ok: false, error: "The tab's properties must be a list." };
  }
  const rawProperties = (input.properties ?? []) as unknown[];
  for (const [index, id] of rawProperties.entries()) {
    if (typeof id !== "number" || !PROPERTIES_CATEGORY.tags.some((rule) => rule.id === Math.abs(id))) {
      return { ok: false, error: `Property ${String(id)} doesn't exist.` };
    }
    if (rawProperties.some((other, before) => before < index && Math.abs(other as number) === Math.abs(id))) {
      const rule = PROPERTIES_CATEGORY.tags.find((tag) => tag.id === Math.abs(id))!;
      return { ok: false, error: `The property "${rule.name}" appears twice.` };
    }
  }
  // In the dropdown's order.
  const properties = PROPERTIES_CATEGORY.tags.flatMap((rule) =>
    rawProperties.includes(rule.id) ? [rule.id] : rawProperties.includes(-rule.id) ? [-rule.id] : [],
  );

  if (input.parents !== undefined && input.parents !== null && !Array.isArray(input.parents)) {
    return { ok: false, error: "The tab's parent notes must be a list." };
  }
  const parents = (input.parents ?? []) as unknown[];
  for (const [index, id] of parents.entries()) {
    // One the tab already has stays allowed (e.g. a shared note now in its owner's Bin).
    if (typeof id !== "number" || !(longNoteIds.has(id) || existing?.parents?.includes(id))) {
      return { ok: false, error: `Note ${String(id)} isn't a long note you can see, so it can't be a parent note of the tab.` };
    }
    if (parents.indexOf(id) !== index) return { ok: false, error: `Note ${id} is a parent note of the tab twice.` };
  }

  if (filters.length === 0 && properties.length === 0 && parents.length === 0) {
    return {
      ok: false,
      error: `A tab needs at least one tag, property or parent note; otherwise it would show the same notes as "${ALL_TAB_NAME}".`,
    };
  }

  if (input.placement !== undefined && input.placement !== "top" && input.placement !== "left") {
    return { ok: false, error: '"placement" must be "top" or "left".' };
  }
  let sortCategoryId: number | undefined;
  if (input.sortCategoryId !== undefined && input.sortCategoryId !== null) {
    const sortCategory = categories.find((c) => c.id === input.sortCategoryId);
    if (!sortCategory) return { ok: false, error: `Category ${String(input.sortCategoryId)} doesn't exist, so the tab can't be sorted by it.` };
    sortCategoryId = sortCategory.id;
  }
  if (input.untaggedFirst !== undefined && input.untaggedFirst !== null && typeof input.untaggedFirst !== "boolean") {
    return { ok: false, error: '"untaggedFirst" must be true or false.' };
  }
  if (input.hierarchy !== undefined && input.hierarchy !== null && typeof input.hierarchy !== "boolean") {
    return { ok: false, error: '"hierarchy" must be true or false.' };
  }
  if (input.similarNotes !== undefined && input.similarNotes !== null && typeof input.similarNotes !== "boolean") {
    return { ok: false, error: '"similarNotes" must be true or false.' };
  }
  if (input.layout !== undefined && input.layout !== null && input.layout !== "list" && input.layout !== "whiteboard") {
    return { ok: false, error: '"layout" must be "list" or "whiteboard".' };
  }
  const menuId = validateMenuId(input.menuId, tabs);
  if (!menuId.ok) return menuId;
  // Top is the usual place, so only "left" is stored; likewise a list, so only "whiteboard".
  return {
    ok: true,
    tab: {
      name: name.value,
      categories: filters,
      ...(input.placement === "left" && { placement: "left" }),
      ...(spokenName !== "" && { spokenName }),
      ...(sortCategoryId !== undefined && { sortCategoryId }),
      // Only kept with a sort.
      ...(sortCategoryId !== undefined && input.untaggedFirst === true && { untaggedFirst: true }),
      ...(properties.length > 0 && { properties }),
      ...(parents.length > 0 && { parents: parents as number[] }),
      ...(input.hierarchy === true && { hierarchy: true }),
      ...(input.similarNotes === true && { similarNotes: true }),
      ...(input.layout === "whiteboard" && { layout: "whiteboard" }),
      ...(menuId.menuId !== undefined && { menuId: menuId.menuId }),
    },
  };
}

/**
 * Checks a pseudo-tab being added (`existing` undefined) or edited: a long note pinned to the tab bar.
 * `longFormNoteIds`: the long notes the user can see (their own and those shared with them). A note can
 * be pinned once, and a pseudo-tab counts towards the limit on tabs. Returns the cleaned request.
 */
export function validateNoteTab(
  raw: unknown,
  tabs: Tab[],
  longFormNoteIds: ReadonlySet<number>,
  existing?: Tab,
): { ok: true; tab: TabRequest } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "The tab is missing." };
  }
  if (!existing && tabs.length >= TABS_MAX) {
    return { ok: false, error: `You can have at most ${TABS_MAX} tabs, as well as "${ALL_TAB_NAME}".` };
  }
  const input = raw as Partial<Record<keyof TabRequest, unknown>>;

  const name = validateName(input.name, "The tab name", TAB_NAME_MAX_LENGTH);
  if (!name.ok) return name;
  if (sameName(name.value, ALL_TAB_NAME)) {
    return { ok: false, error: `The name "${ALL_TAB_NAME}" is used by the built-in tab that shows every note.` };
  }
  const others = tabs.filter((other) => other.id !== existing?.id);
  const clash = others.find((other) => sameName(other.name, name.value));
  if (clash) {
    return { ok: false, error: `There is already a tab called "${clash.name}".` };
  }
  const spokenClash = nameClashesWithSpokenName(name.value, others);
  if (spokenClash) {
    return { ok: false, error: `The tab "${spokenClash.name}" already uses that as its spoken name.` };
  }

  const noteId = input.noteId;
  if (typeof noteId !== "number" || !Number.isInteger(noteId)) {
    return { ok: false, error: '"noteId" must be a note id.' };
  }
  if (!longFormNoteIds.has(noteId)) {
    return { ok: false, error: `Note ${noteId} isn't a long note you can see, so it can't be pinned to a tab.` };
  }
  const pinned = others.find((other) => other.noteId === noteId);
  if (pinned) {
    return { ok: false, error: `That note is already pinned, as the tab "${pinned.name}".` };
  }
  if (existing && existing.noteId !== noteId) {
    return { ok: false, error: "A pinned tab's note can't be changed. Remove the tab and pin the other note." };
  }
  if (input.placement !== undefined && input.placement !== "top" && input.placement !== "left") {
    return { ok: false, error: '"placement" must be "top" or "left".' };
  }
  if (input.layout === "whiteboard") {
    return { ok: false, error: "A pinned note's tab can't be a whiteboard." };
  }
  const menuId = validateMenuId(input.menuId, tabs);
  if (!menuId.ok) return menuId;
  return {
    ok: true,
    tab: {
      name: name.value,
      categories: [],
      noteId,
      ...(input.placement === "left" && { placement: "left" }),
      ...(menuId.menuId !== undefined && { menuId: menuId.menuId }),
    },
  };
}

/**
 * Checks a menu tab being added (`existing` undefined) or edited: only a name and a placement. A menu tab
 * counts towards the limit on tabs, and can't itself be in a menu. Returns the cleaned request.
 */
export function validateMenuTab(raw: unknown, tabs: Tab[], existing?: Tab): { ok: true; tab: TabRequest } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "The menu is missing." };
  }
  if (!existing && tabs.length >= TABS_MAX) {
    return { ok: false, error: `You can have at most ${TABS_MAX} tabs, as well as "${ALL_TAB_NAME}".` };
  }
  const input = raw as Partial<Record<keyof TabRequest, unknown>>;
  if (input.menu !== true) return { ok: false, error: '"menu" must be true for a menu tab.' };

  const name = validateName(input.name, "The menu name", TAB_NAME_MAX_LENGTH);
  if (!name.ok) return name;
  if (sameName(name.value, ALL_TAB_NAME)) {
    return { ok: false, error: `The name "${ALL_TAB_NAME}" is used by the built-in tab that shows every note.` };
  }
  const others = tabs.filter((other) => other.id !== existing?.id);
  const clash = others.find((other) => sameName(other.name, name.value));
  if (clash) {
    return { ok: false, error: `There is already a tab called "${clash.name}".` };
  }
  const spokenClash = nameClashesWithSpokenName(name.value, others);
  if (spokenClash) {
    return { ok: false, error: `The tab "${spokenClash.name}" already uses that as its spoken name.` };
  }
  if (input.menuId !== undefined && input.menuId !== null) {
    return { ok: false, error: "A menu can't be put in another menu." };
  }
  if (input.placement !== undefined && input.placement !== "top" && input.placement !== "left") {
    return { ok: false, error: '"placement" must be "top" or "left".' };
  }
  return {
    ok: true,
    tab: { name: name.value, categories: [], menu: true, ...(input.placement === "left" && { placement: "left" }) },
  };
}
