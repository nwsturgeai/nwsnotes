import { nameClashesWithSpokenName, spokenNameError } from "./sms";
import { MAX_IMAGES_PER_NOTE, imageIdsOf, withImageFillers, withoutImageFillers } from "./images";
import type { Template } from "./templates";
import { noteMatchesProperties, noteUnderParents, PROPERTIES_CATEGORY, type PropertyContext } from "./properties";

export * from "./sms";
export * from "./spokenDue";
export * from "./calendarText";
export * from "./alexa";
export * from "./properties";
export * from "./treeDrop";
export * from "./hierarchy";
export * from "./conversation";
export * from "./filterRow";
export * from "./voice";
export * from "./images";
export * from "./whiteboard";
export * from "./templates";
export * from "./shareTarget";
export * from "./similarNotes";

/** A single note, as stored on the server and sent to the website. */
export interface Note {
  /** Unique id assigned by the server, starting at 1. */
  id: number;
  /** Set on typed notes. Exactly one of titleText and titleImage is set. */
  titleText?: string;
  /** Set on handwritten notes: a PNG data URL, at 2× pixel density. */
  titleImage?: string;
  /** ISO 8601, UTC, set by the server. */
  createdDateTime: string;
  /** ISO 8601, UTC, set by the server. */
  lastModifiedDateTime: string;
  /**
   * ISO 8601, UTC: when the note's tags (Lifetime included) were last set or really changed. Set by
   * the server, or the time of a change made offline.
   */
  tagsChangedDateTime: string;
  /** Ids of the note's tags. Tag ids are unique across all categories. */
  tagIds: number[];
  /**
   * Long notes have exactly one of detailsText (at most 10,000 characters) or detailsImage
   * (a PNG data URL); having one is what makes a note long. Both start empty ("").
   */
  detailsText?: string;
  /** Handwritten details: the first page. Any further pages are in detailsMorePages. */
  detailsImage?: string;
  /**
   * Handwritten details' pages after the first, in order, each a PNG data URL or "" (a blank page).
   * Only with detailsImage, and left out when there's just the one page; at most MAX_DETAILS_PAGES - 1.
   */
  detailsMorePages?: string[];
  /**
   * For a child note: its parent's id, a long note in the same notebook. Any note can have one,
   * long notes included, so long notes can form a tree (never a loop).
   */
  parentId?: number;
  /**
   * The id of the user who added the note: its owner, or someone a tag is shared with who added it in
   * the owner's notebook. Set by the server; missing on notes added before it was recorded.
   */
  createdByUserId?: number;
  /** ISO 8601, UTC: when the note is due. Regular and long notes. */
  dueDateTime?: string;
  /** The note has a due date but no reminder ("Remind me?" unticked): no push reminder, and no alert on its Google Calendar event. */
  noReminder?: true;
  /** A Waiting note goes back to Active when its due date is reached ("Note returns from 'Waiting' when due?" ticked). */
  returnWhenDue?: true;
  /** The due date `returnWhenDue` has been dealt with for (or that was already past when set), so it happens once. Set by the server. */
  returnedFor?: string;
  /**
   * From an all-day event in Google Calendar (see Specs/google-calendar.md): its event stays all-day
   * while the note is due at 20:00 (UK time). Set by the server, and dropped when the time changes.
   */
  allDay?: true;
  /** The due date a reminder has been sent for (or that was already past when set), so it's sent once. Set by the server. */
  reminderSentFor?: string;
  /**
   * ISO 8601, UTC: when the note was moved to the Bin. Set by the server on every Bin note (and only on
   * them); the note is deleted once it has been in the Bin for the owner's `binDays` (see Me).
   */
  binnedDateTime?: string;
  /**
   * The random id the page sent when adding the note. An add sent again with the same one (e.g. an
   * offline add retried after its reply was lost) returns this note instead of making a second.
   */
  clientId?: string;
  /**
   * Only on another user's note in a recipient's view (GET /api/notes): whose it is, and what the
   * recipient may do with it. Never stored. Such a note's `tagIds` hold only the tags shared with the
   * recipient (and its Lifetime).
   */
  shared?: NoteShare;
  /**
   * Only in its owner's view (GET /api/notes) of a note away from its creator's notebook (see Specs/sharing.md, "Moving your
   * own notes into a shared tag"): who created it, and which of its tags are shared with them (only the creator can take
   * off the last of those). Never stored.
   */
  creator?: NoteCreator;
}

/** Who created a note that's away from their notebook, as its owner sees it. */
export interface NoteCreator {
  userId: number;
  name: string;
  /** The note's tags that are shared with its creator. */
  tagIds: number[];
}

/** What a recipient may do with notes that have a tag shared with them. Each level includes the ones before it. */
export type SharePermission = "read" | "edit" | "delete";
export const SHARE_PERMISSIONS: SharePermission[] = ["read", "edit", "delete"];
export const SHARE_PERMISSION_NAMES: Record<SharePermission, string> = {
  read: "Read-only",
  edit: "Edit",
  delete: "Edit and delete",
};

/** Whether `permission` includes `needed`. */
export function allows(permission: SharePermission, needed: SharePermission): boolean {
  return SHARE_PERMISSIONS.indexOf(permission) >= SHARE_PERMISSIONS.indexOf(needed);
}

/** The higher of two permission levels. */
export function higherPermission(a: SharePermission, b: SharePermission): SharePermission {
  return allows(a, b) ? a : b;
}

/** On a note shared with the logged-in user: whose it is, and the most they may do with it (from its shared tags). */
export interface NoteShare {
  ownerId: number;
  ownerName: string;
  permission: SharePermission;
  /**
   * The logged-in user created the note, which they moved (or added) into the owner's notebook: they can change its
   * shared tags, and take it back by taking off the last one (see Specs/sharing.md, "Moving your own notes into a shared tag").
   */
  yours?: true;
}

/** The built-in "Shared with me" category, holding every tag shared with the user (only when there are any). */
export const SHARED_CATEGORY_ID = -2;
export const SHARED_CATEGORY_NAME = "Shared with me";

/** Owners' display names are shortened to this many characters (then "…") beside shared tags. */
export const OWNER_NAME_SHOWN = 10;

/** An owner's display name as shown beside their shared tags: "Christophe…" for "Christopher". */
export function shortOwnerName(name: string): string {
  return name.length > OWNER_NAME_SHOWN ? `${name.slice(0, OWNER_NAME_SHOWN)}…` : name;
}

/** A tag's name with its owner's, for a shared tag ("Shopping (Pat)"); other tags' names as they are. */
export function tagLabel(tag: Tag): string {
  return tag.ownerName === undefined ? tag.name : `${tag.name} (${shortOwnerName(tag.ownerName)})`;
}

/** A tag shared with the user, as the share dialog lists who it's shared with. */
export interface TagShare {
  userId: number;
  displayName: string;
  loginName: string;
  permission: SharePermission;
  /**
   * True while the share waits for the person to accept it: they hadn't been linked with the owner by
   * sharing (either way), so they were emailed to ask. Until they accept, they see nothing of it.
   */
  pending?: boolean;
  /** Only in the answer to PUT /api/tags/:id/shares: this save emailed them to ask. */
  asked?: boolean;
}

/** Body of PUT /api/tags/:id/shares: everyone the tag is shared with (a person by login email), replacing the list. */
export interface TagSharesRequest {
  shares: { loginName: string; permission: SharePermission }[];
}

/** GET /api/shares/people: users the logged-in user is already linked with by sharing, either way. */
export interface SharePerson {
  id: number;
  displayName: string;
  loginName: string;
}

/** Body of PUT /api/shared-tags: the recipient's own order and colours for the tags shared with them (every one, once). */
export interface SharedTagsRequest {
  tags: { id: number; hue?: number }[];
}

/** Longest `clientId` the server accepts. */
export const CLIENT_ID_MAX_LENGTH = 64;

export function isLongForm(note: Note): boolean {
  return note.detailsText !== undefined || note.detailsImage !== undefined;
}

/**
 * Whether `ancestorId` is `noteId`'s parent, its parent's parent, and so on up the chain (among `notes`).
 * A note can't be given a parent that is itself or one of its own descendants, which would make a loop.
 */
export function isAncestor(notes: readonly Note[], ancestorId: number, noteId: number): boolean {
  const byId = new Map(notes.map((note) => [note.id, note]));
  const seen = new Set<number>();
  let parentId = byId.get(noteId)?.parentId;
  while (parentId !== undefined && !seen.has(parentId)) {
    if (parentId === ancestorId) return true;
    seen.add(parentId);
    parentId = byId.get(parentId)?.parentId;
  }
  return false;
}

/** The ids of every note below `noteId` (its children, their children, and so on), among `notes`. */
export function descendantIds(notes: readonly Note[], noteId: number): Set<number> {
  const children = new Map<number, number[]>();
  for (const note of notes) {
    if (note.parentId !== undefined) children.set(note.parentId, [...(children.get(note.parentId) ?? []), note.id]);
  }
  const found = new Set<number>();
  const queue = [...(children.get(noteId) ?? [])];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (found.has(id) || id === noteId) continue;
    found.add(id);
    queue.push(...(children.get(id) ?? []));
  }
  return found;
}

/** A tag within a category. */
export interface Tag {
  /** Unique across all categories, assigned by the server, starting at 1. */
  id: number;
  name: string;
  /** The tag's colour, as a hue in whole degrees (0-359); notes with the tag are tinted with it. */
  hue?: number;
  /** Only in "Shared with me": the owner's display name (in full), and what the user may do with its notes. */
  ownerName?: string;
  ownerId?: number;
  permission?: SharePermission;
  /**
   * Only on the user's own tags that they've shared, as the server sends them (never stored): the most
   * any of the people it's shared with may do. Shown as icons on the tag's pills on notes.
   */
  sharedOut?: SharePermission;
  /**
   * Only on the user's own tags, as the server sends them (never stored): true while one of its shares is
   * waiting for the person to accept it. Shown as an hourglass in Settings, in place of the sharing icon.
   */
  sharePending?: boolean;
}

/** A group of tags. Tags can be added and renamed, but not deleted. */
export interface Category {
  /** Unique id assigned by the server, starting at 1. */
  id: number;
  name: string;
  /** True: a note can have several tags from this category. False: at most one. */
  multiSelect: boolean;
  /** In the category's tag order: the order set with the arrows on the category page. */
  tags: Tag[];
  /** True for the built-in Lifetime category, which can't be edited and has no new-note dropdown. */
  system?: boolean;
  /** True for the built-in "Shared with me" category: only its tags' order and colours can be changed, by the user. */
  shared?: boolean;
}

/*
 * The built-in Lifetime category. It isn't stored; the server adds it to the categories it sends.
 * Negative ids can never clash with user categories and tags, whose ids start at 1.
 */
export const LIFETIME_CATEGORY_ID = -1;
export const LIFETIME_NEW = -1;
export const LIFETIME_ACTIVE = -2;
export const LIFETIME_ARCHIVED = -3;
export const LIFETIME_BIN = -4;
/** Added after the others, so its id can't follow the listed order (ids are stored on notes). */
export const LIFETIME_WAITING = -5;
export const LIFETIME_NAME = "Lifetime";

export const LIFETIME_CATEGORY: Category = {
  id: LIFETIME_CATEGORY_ID,
  name: LIFETIME_NAME,
  multiSelect: false,
  system: true,
  tags: [
    { id: LIFETIME_NEW, name: "New" },
    { id: LIFETIME_ACTIVE, name: "Active" },
    { id: LIFETIME_WAITING, name: "Waiting" },
    { id: LIFETIME_ARCHIVED, name: "Archived" },
    { id: LIFETIME_BIN, name: "Bin" },
  ],
};

/** The Lifetime values the note buttons can set (a note only becomes New by being created). */
export type LifetimeChange = "Active" | "Waiting" | "Archived" | "Bin";
export const LIFETIME_CHANGES: Record<LifetimeChange, number> = {
  Active: LIFETIME_ACTIVE,
  Waiting: LIFETIME_WAITING,
  Archived: LIFETIME_ARCHIVED,
  Bin: LIFETIME_BIN,
};

/**
 * The ids reserved for a Personal notebook's own custom Active states (see Specs/lifetime.md, "Custom Active states"):
 * Lifetime tags that behave exactly like Active. At most LIFETIME_STATES_MAX, each with one of these ids.
 */
export const LIFETIME_CUSTOM_IDS: readonly number[] = [-6, -7, -8, -9, -10];
export const LIFETIME_STATES_MAX = LIFETIME_CUSTOM_IDS.length;

/** Body of PUT /api/lifetime-states: every custom Active state, in order. A state without an id is new. */
export interface LifetimeStatesRequest {
  states: { id?: number; name: string; hue?: number }[];
}

/** Whether `id` is one of the ids reserved for custom Active states (whether or not the notebook has that state). */
export function isCustomLifetime(id: number): boolean {
  return LIFETIME_CUSTOM_IDS.includes(id);
}

/** Every Lifetime tag id: the built-in ones and the reserved custom ones. */
export function isLifetimeTag(id: number): boolean {
  return isCustomLifetime(id) || LIFETIME_CATEGORY.tags.some((tag) => tag.id === id);
}

/** Whether a Lifetime behaves as Active: Active itself, or a custom Active state. */
export function isActiveLifetime(id: number): boolean {
  return id === LIFETIME_ACTIVE || isCustomLifetime(id);
}

/** Whether a Lifetime is live (not Archived or Bin): New, Active (or a custom Active state) or Waiting. */
export function isLiveLifetime(id: number): boolean {
  return id === LIFETIME_NEW || id === LIFETIME_WAITING || isActiveLifetime(id);
}

/** A Lifetime as another notebook or person sees it: a custom Active state is only its notebook's own, so it's Active. */
export function portableLifetime(id: number): number {
  return isCustomLifetime(id) ? LIFETIME_ACTIVE : id;
}

/** Tag ids with a custom Active state replaced by Active (for a note going to, or seen from, another notebook). */
export function withPortableLifetime(tagIds: readonly number[]): number[] {
  return tagIds.some(isCustomLifetime) ? tagIds.map(portableLifetime) : [...tagIds];
}

/** The Lifetime category with a notebook's custom Active states: New, Active, the custom states, Waiting, Archived, Bin. */
export function lifetimeCategoryWith(states: readonly Tag[]): Category {
  if (states.length === 0) return LIFETIME_CATEGORY;
  const [newTag, active, ...rest] = LIFETIME_CATEGORY.tags;
  return { ...LIFETIME_CATEGORY, tags: [newTag!, active!, ...states, ...rest] };
}

/** A notebook's custom Active states, from its Lifetime category in `categories` (none if it has none). */
export function lifetimeStatesOf(categories: readonly Category[]): Tag[] {
  return categories.find((category) => category.id === LIFETIME_CATEGORY_ID)?.tags.filter((tag) => isCustomLifetime(tag.id)) ?? [];
}

/**
 * Whether Lifetime `lifetime` is one of a filter's Lifetime tags `ids`. Active stands for every kind of Active, so a
 * note in a custom Active state matches a filter that ticks (or crosses) Active, as well as one naming its own state.
 */
export function lifetimeIn(ids: readonly number[], lifetime: number): boolean {
  return ids.includes(lifetime) || (isCustomLifetime(lifetime) && ids.includes(LIFETIME_ACTIVE));
}

/** Whether a note with Lifetime `current` can be given a custom Active state (or Active) by editing: only New, Active or a custom state. */
export function takesLifetimeChoice(current: number): boolean {
  return current === LIFETIME_NEW || isActiveLifetime(current);
}

/** Why `raw` can't be chosen as a note's Lifetime by editing (undefined if it can): it must be Active or one of `states`. */
export function lifetimeChoiceProblem(raw: unknown, states: readonly Tag[]): string | undefined {
  if (raw === LIFETIME_ACTIVE || states.some((state) => state.id === raw)) return undefined;
  return `"lifetime" must be Active (${LIFETIME_ACTIVE}) or one of your custom Active states.`;
}

/**
 * Checks a new list of custom Active states against the notebook's current ones. New states get the lowest free
 * reserved ids. Names are trimmed, and can't clash with each other or with the built-in Lifetime tags.
 */
export function validateLifetimeStates(raw: unknown, existing: readonly Tag[]): Check<Tag[]> {
  const input = (typeof raw === "object" && raw !== null ? (raw as { states?: unknown }).states : undefined) as unknown;
  if (!Array.isArray(input)) return { ok: false, error: '"states" must be a list of states.' };
  if (input.length > LIFETIME_STATES_MAX) {
    return { ok: false, error: `You can have at most ${LIFETIME_STATES_MAX} custom Active states.` };
  }
  const kept: { id?: number; name: string; hue?: number }[] = [];
  for (const rawState of input as unknown[]) {
    const state = (typeof rawState === "object" && rawState !== null ? rawState : {}) as { id?: unknown; name?: unknown; hue?: unknown };
    if (state.hue !== undefined && state.hue !== null && !(Number.isInteger(state.hue) && (state.hue as number) >= 0 && (state.hue as number) < 360)) {
      return { ok: false, error: "A state's colour must be a hue from 0 to 359." };
    }
    const hue = typeof state.hue === "number" ? { hue: state.hue } : {};
    if (state.id !== undefined) {
      const current = existing.find((tag) => tag.id === state.id);
      if (!current) return { ok: false, error: `State ${String(state.id)} doesn't exist. It may have been deleted on another page.` };
      if (kept.some((other) => other.id === current.id)) return { ok: false, error: `The state "${current.name}" appears twice.` };
      const name = validateName(state.name, `The new name for "${current.name}"`);
      if (!name.ok) return name;
      kept.push({ id: current.id, name: name.value, ...hue });
    } else {
      const name = validateName(state.name, "A state's name");
      if (!name.ok) return name;
      kept.push({ name: name.value, ...hue });
    }
  }
  for (const [index, state] of kept.entries()) {
    const builtIn = LIFETIME_CATEGORY.tags.find((tag) => sameName(tag.name, state.name));
    if (builtIn) return { ok: false, error: `"${builtIn.name}" is a built-in Lifetime; choose another name.` };
    if (sameName(state.name, LIFETIME_NAME)) return { ok: false, error: `A state can't be called "${LIFETIME_NAME}".` };
    if (kept.slice(0, index).some((earlier) => sameName(earlier.name, state.name))) {
      return { ok: false, error: `There is more than one state called "${state.name}".` };
    }
  }
  const used = new Set(kept.flatMap((state) => (state.id === undefined ? [] : [state.id])));
  const free = LIFETIME_CUSTOM_IDS.filter((id) => !used.has(id));
  return { ok: true, value: kept.map((state) => ({ ...state, id: state.id ?? free.shift()! })) };
}

/** A note's Lifetime tag id. Every note has exactly one; Active is assumed if it's missing. */
export function lifetimeOf(note: Pick<Note, "tagIds">): number {
  return note.tagIds.find(isLifetimeTag) ?? LIFETIME_ACTIVE;
}

/** How many days notes stay in the Bin before they're deleted: each user's setting, from 1 to 90, 30 until they change it. */
export const BIN_DAYS_DEFAULT = 30;
export const BIN_DAYS_MIN = 1;
export const BIN_DAYS_MAX = 90;

/** A number of days for notes to stay in the Bin, if `raw` is valid (a whole number from BIN_DAYS_MIN to BIN_DAYS_MAX). */
export function validBinDays(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= BIN_DAYS_MIN && raw <= BIN_DAYS_MAX ? raw : undefined;
}

export const BIN_DAYS_RULE = `The number of days must be a whole number from ${BIN_DAYS_MIN} to ${BIN_DAYS_MAX}.`;

/**
 * `note` (as it's about to be saved) with its `binnedDateTime` brought up to date, given how it was before
 * (`before`, missing for a new note or one that comes back): a note that stays in the Bin keeps its time,
 * one that has just gone in (or comes back in it, e.g. from the History) gets `now`, and any other loses
 * it. Returns `note` itself when nothing changes.
 */
export function withBinnedTime(note: Note, before: Note | undefined, now: string): Note {
  if (lifetimeOf(note) !== LIFETIME_BIN) {
    if (note.binnedDateTime === undefined) return note;
    const { binnedDateTime: _binned, ...rest } = note;
    return rest;
  }
  const kept = before && lifetimeOf(before) === LIFETIME_BIN ? before.binnedDateTime : undefined;
  const binned = kept ?? now;
  return note.binnedDateTime === binned ? note : { ...note, binnedDateTime: binned };
}

/** How many days notes stay New before they become Active: each user's setting, from 1 to 30, 7 until they change it. */
export const NEW_DAYS_DEFAULT = 7;
export const NEW_DAYS_MIN = 1;
export const NEW_DAYS_MAX = 30;

/** A number of days for notes to stay New, if `raw` is valid (a whole number from NEW_DAYS_MIN to NEW_DAYS_MAX). */
export function validNewDays(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= NEW_DAYS_MIN && raw <= NEW_DAYS_MAX ? raw : undefined;
}

export const NEW_DAYS_RULE = `The number of days must be a whole number from ${NEW_DAYS_MIN} to ${NEW_DAYS_MAX}.`;

/**
 * Whether a New note has been New for `days` days or more by `now`. A note is only ever New from when it's
 * created (nothing else makes a note New), so that's counted from its created time.
 */
export function newExpired(note: Note, days: number, now: Date): boolean {
  if (lifetimeOf(note) !== LIFETIME_NEW) return false;
  const created = Date.parse(note.createdDateTime);
  return !Number.isNaN(created) && now.getTime() - created >= days * 24 * 60 * 60 * 1000;
}

/** Whether a Bin note has been in the Bin for `days` days or more by `now`. A note without its time isn't due yet. */
export function binExpired(note: Note, days: number, now: Date): boolean {
  if (lifetimeOf(note) !== LIFETIME_BIN || note.binnedDateTime === undefined) return false;
  const binned = Date.parse(note.binnedDateTime);
  return !Number.isNaN(binned) && now.getTime() - binned >= days * 24 * 60 * 60 * 1000;
}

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

/** Body of PUT /api/notes/order: the shared order of the notes, for every tab. */
export interface NoteOrderRequest {
  noteOrder: number[];
  /**
   * Edit-order mode with Show in hierarchy: the note dragged, and its new parent (a long note's id,
   * or null for the top level), saved in the same change as the order.
   */
  parent?: { noteId: number; parentId: number | null };
}

/** Reply to PUT /api/notes/order: the order saved, and the note given a new parent, if one was. */
export interface NoteOrderResponse {
  noteOrder: number[];
  note?: Note;
}

/**
 * Body of PUT /api/notes/bulk-tags: tags to add to and remove from every listed note (multi-select), and
 * optionally a new parent for them all: a long note's id, or null to take them out of their parents.
 * Left out, each note keeps its own parent.
 */
export interface BulkTagsRequest {
  noteIds: number[];
  addTagIds: number[];
  removeTagIds: number[];
  parentId?: number | null;
  /**
   * Active or one of the notebook's custom Active states: given to each of the notebook's own selected notes that
   * is New, Active or in a custom Active state (others keep their Lifetime). Left out, every Lifetime stays.
   */
  lifetime?: number;
}

/** Notes in the shared order: those in `noteOrder` first (in that order), then the rest as given (creation order). */
export function orderNotes<T extends { id: number }>(notes: T[], noteOrder: number[]): T[] {
  const position = new Map(noteOrder.map((id, index) => [id, index]));
  const listed = notes.filter((note) => position.has(note.id));
  listed.sort((a, b) => position.get(a.id)! - position.get(b.id)!);
  return [...listed, ...notes.filter((note) => !position.has(note.id))];
}

/**
 * Which of a tab's sort groups a note is in: the place, in the category's tag order, of the first of its
 * tags in `category` (its Lifetime, for Lifetime), or after them all if it has none. `tagIds`: the
 * note's tags, if not its own (a note about to be moved to another tab).
 */
export function sortGroupOf(note: Note, category: Category, tagIds: number[] = note.tagIds): number {
  const ids = category.id === LIFETIME_CATEGORY_ID ? [lifetimeOf({ ...note, tagIds })] : tagIds;
  const index = category.tags.findIndex((tag) => ids.includes(tag.id));
  return index < 0 ? category.tags.length : index;
}

/**
 * Notes (already in the shared order) sorted by `category`, for a tab that's sorted by it: grouped by
 * their tag in it, in the category's tag order, with notes that have none last. Within each group they
 * keep the order they're in. No category (or one that no longer exists): as they are.
 */
export function sortByCategory<T extends Note>(notes: T[], category: Category | undefined): T[] {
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

/**
 * A note placed on a whiteboard tab (Specs/whiteboard.md). A note the tab shows that has none is on the
 * tab's bench. Not in the History.
 */
export interface WhiteboardNote {
  tabId: number;
  noteId: number;
  /** The note's top-left corner, in whole CSS pixels in the board's own space (can be negative). */
  x: number;
  y: number;
  /** Notes are drawn in z order, the highest on top. */
  z: number;
}

/** Body of PUT /api/tabs/:id/whiteboard/:noteId: where the note goes on the board. */
export interface WhiteboardPlaceRequest {
  x: number;
  y: number;
  z: number;
}

/** How far from the origin a whiteboard note's x and y can be, and its z. */
export const WHITEBOARD_COORDINATE_MAX = 1_000_000;
export const WHITEBOARD_Z_MAX = 1_000_000_000;

/** Checks the body of PUT /api/tabs/:id/whiteboard/:noteId. */
export function validateWhiteboardPlace(raw: unknown): { ok: true; place: WhiteboardPlaceRequest } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null) return { ok: false, error: "Where the note goes on the board is missing." };
  const input = raw as Partial<Record<keyof WhiteboardPlaceRequest, unknown>>;
  for (const [key, max] of [["x", WHITEBOARD_COORDINATE_MAX], ["y", WHITEBOARD_COORDINATE_MAX], ["z", WHITEBOARD_Z_MAX]] as const) {
    const value = input[key];
    if (typeof value !== "number" || !Number.isInteger(value) || Math.abs(value) > max) {
      return { ok: false, error: `"${key}" must be a whole number from -${max} to ${max}.` };
    }
  }
  return { ok: true, place: { x: input.x as number, y: input.y as number, z: input.z as number } };
}

/** How big a whiteboard label's text is: a title (largest and bold), a heading (larger and bold), the list's size, or smaller. */
export type WhiteboardLabelSize = "title" | "heading" | "normal" | "small";

export const WHITEBOARD_LABEL_SIZES: readonly WhiteboardLabelSize[] = ["title", "heading", "normal", "small"];

/**
 * A text label on a whiteboard tab (Specs/whiteboard.md): plain text that belongs to the board, not to any note,
 * drawn under the notes. Not in the History, and only the user's own (like the notes' places).
 */
export interface WhiteboardLabel {
  tabId: number;
  /** Made by the app (a UUID), so a label added offline needs no temporary id. */
  id: string;
  /** The label's top-left corner, in whole board pixels (can be negative). */
  x: number;
  y: number;
  /** Plain text on one line (it wraps when drawn), 1 to `WHITEBOARD_LABEL_MAX` characters. */
  text: string;
  size: WhiteboardLabelSize;
}

/** Body of PUT /api/tabs/:id/whiteboard-labels/:labelId: the whole label. */
export interface WhiteboardLabelRequest {
  x: number;
  y: number;
  text: string;
  size: WhiteboardLabelSize;
}

/** The most characters a whiteboard label's text can have. */
export const WHITEBOARD_LABEL_MAX = 500;

const LABEL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether this is a whiteboard label's id: a UUID. */
export function isWhiteboardLabelId(id: unknown): id is string {
  return typeof id === "string" && LABEL_ID.test(id);
}

/** A label's text as it's saved: line breaks (from pasting, say) become spaces, and it's trimmed. */
export function labelText(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, " ").trim();
}

/** Checks the body of PUT /api/tabs/:id/whiteboard-labels/:labelId, with its text as it's saved (see `labelText`). */
export function validateWhiteboardLabel(raw: unknown): { ok: true; label: WhiteboardLabelRequest } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null) return { ok: false, error: "The label is missing." };
  const input = raw as Partial<Record<keyof WhiteboardLabelRequest, unknown>>;
  for (const key of ["x", "y"] as const) {
    const value = input[key];
    if (typeof value !== "number" || !Number.isInteger(value) || Math.abs(value) > WHITEBOARD_COORDINATE_MAX) {
      return { ok: false, error: `"${key}" must be a whole number from -${WHITEBOARD_COORDINATE_MAX} to ${WHITEBOARD_COORDINATE_MAX}.` };
    }
  }
  if (typeof input.text !== "string") return { ok: false, error: '"text" must be text.' };
  const text = labelText(input.text);
  if (text.length === 0) return { ok: false, error: "A label needs some text." };
  if (text.length > WHITEBOARD_LABEL_MAX) return { ok: false, error: `A label can have at most ${WHITEBOARD_LABEL_MAX} characters.` };
  if (!WHITEBOARD_LABEL_SIZES.includes(input.size as WhiteboardLabelSize)) return { ok: false, error: '"size" must be "title", "heading", "normal" or "small".' };
  return { ok: true, label: { x: input.x as number, y: input.y as number, text, size: input.size as WhiteboardLabelSize } };
}

/**
 * A rectangle on a whiteboard tab (Specs/whiteboard.md): a plain outline that belongs to the board, not to any note,
 * drawn under the labels and the notes. Not in the History, and only the user's own (like the labels).
 */
export interface WhiteboardRect {
  tabId: number;
  /** Made by the app (`newWhiteboardItemId`, a version 7 UUID), so sorting by id puts newer rectangles last. */
  id: string;
  /** The top-left corner of the outline's outside edge, in whole board pixels (can be negative). */
  x: number;
  y: number;
  /** Its size, in whole board pixels: at least `WHITEBOARD_RECT_MIN_WIDTH` by `WHITEBOARD_RECT_MIN_HEIGHT`. */
  width: number;
  height: number;
  /** Its fill colour, by name; missing for no fill. */
  fill?: WhiteboardRectFill;
}

/** The fill colours a whiteboard rectangle can have, by name (the app decides how each is drawn). */
export const WHITEBOARD_RECT_FILLS = ["yellow", "green", "blue", "pink", "orange", "purple", "grey", "teal"] as const;
export type WhiteboardRectFill = (typeof WHITEBOARD_RECT_FILLS)[number];

/** Body of PUT /api/tabs/:id/whiteboard-rects/:rectId: the whole rectangle. */
export interface WhiteboardRectRequest {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Missing (or null) for no fill. */
  fill?: WhiteboardRectFill;
}

/** The smallest a whiteboard rectangle can be (board pixels), so there's room for its handles and ellipsis button. */
export const WHITEBOARD_RECT_MIN_WIDTH = 60;
export const WHITEBOARD_RECT_MIN_HEIGHT = 40;

/** Whether this is a whiteboard rectangle's id: a UUID (any version, though the app makes version 7 ones). */
export function isWhiteboardRectId(id: unknown): id is string {
  return typeof id === "string" && LABEL_ID.test(id);
}

/** Checks the body of PUT /api/tabs/:id/whiteboard-rects/:rectId. */
export function validateWhiteboardRect(raw: unknown): { ok: true; rect: WhiteboardRectRequest } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null) return { ok: false, error: "The rectangle is missing." };
  const input = raw as Partial<Record<keyof WhiteboardRectRequest, unknown>>;
  for (const [key, min] of [["x", -WHITEBOARD_COORDINATE_MAX], ["y", -WHITEBOARD_COORDINATE_MAX], ["width", WHITEBOARD_RECT_MIN_WIDTH], ["height", WHITEBOARD_RECT_MIN_HEIGHT]] as const) {
    const value = input[key];
    if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > WHITEBOARD_COORDINATE_MAX) {
      return { ok: false, error: `"${key}" must be a whole number from ${min} to ${WHITEBOARD_COORDINATE_MAX}.` };
    }
  }
  const fill = input.fill;
  if (fill !== undefined && fill !== null && !WHITEBOARD_RECT_FILLS.includes(fill as WhiteboardRectFill)) {
    return { ok: false, error: `"fill" must be one of ${WHITEBOARD_RECT_FILLS.map((name) => `"${name}"`).join(", ")}, or missing for no fill.` };
  }
  return {
    ok: true,
    rect: {
      x: input.x as number,
      y: input.y as number,
      width: input.width as number,
      height: input.height as number,
      ...(typeof fill === "string" && { fill: fill as WhiteboardRectFill }),
    },
  };
}

/**
 * A new id for something on a whiteboard: a version 7 UUID (RFC 9562), which starts with the time in milliseconds, so
 * ids sort in the order they were made (to the millisecond; ones made in the same millisecond sort by chance).
 * `random` fills its bytes with random ones (`crypto.getRandomValues` in the app); `now` is for tests.
 */
export function newWhiteboardItemId(random: (bytes: Uint8Array) => void, now = Date.now()): string {
  const bytes = new Uint8Array(16);
  random(bytes);
  let time = Math.max(0, Math.floor(now));
  for (let index = 5; index >= 0; index--) {
    bytes[index] = time % 256;
    time = Math.floor(time / 256);
  }
  bytes[6] = 0x70 | (bytes[6]! & 0x0f);
  bytes[8] = 0x80 | (bytes[8]! & 0x3f);
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Body of PUT /api/tabs/all: the built-in "All" tab's settings. */
export interface AllTabRequest {
  placement: TabPlacement;
  /** Show in hierarchy (child notes listed under their parents); missing means off. */
  hierarchy?: boolean;
}

/** Response of GET /api/notes. */
export interface NotesData {
  notes: Note[];
  categories: Category[];
  tabs: Tab[];
  /** Where the built-in "All" tab shows. */
  allTabPlacement: TabPlacement;
  /** Whether the built-in "All" tab shows child notes under their parents (Show in hierarchy). */
  allTabHierarchy: boolean;
  /** The shared order of the notes, used by every tab ("All" included); notes not in it follow, oldest first. */
  noteOrder: number[];
  /** The notes placed on whiteboard tabs (only notes in `notes`); each tab's other notes are on its bench. */
  whiteboards: WhiteboardNote[];
  /** The text labels on whiteboard tabs, sorted by tab, then id. */
  whiteboardLabels: WhiteboardLabel[];
  /** The rectangles on whiteboard tabs, sorted by tab, then id (so older first). */
  whiteboardRects: WhiteboardRect[];
  /** The notebook's templates (see Specs/templates.md). Missing from data saved on a device before templates existed. */
  templates?: Template[];
}

/**
 * Header of GET /api/notes: where its data is up to, for asking for only what changed since (GET /api/notes/changes,
 * see Specs/offline-and-updates.md, "Only what changed").
 */
export const NOTES_CURSOR_HEADER = "X-Notes-Cursor";

/**
 * Response of GET /api/notes/changes?since=<cursor>: the notes added or changed since the cursor (as GET /api/notes
 * has them), the ids of those gone (deleted, or no longer shared with the user), and each other part of
 * GET /api/notes that changed, whole. `full`: that can't be told (the server restarted, the cursor is too old, or who
 * sees what changed), so everything must be loaded again.
 */
export type NotesChanges =
  | { full: true }
  | ({ full?: undefined; cursor: string; notes: Note[]; removedNoteIds: number[] } & Partial<Omit<NotesData, "notes">>);

/** When a note was created, in milliseconds (0 if it can't be read), for keeping notes in the order they were made. */
function createdMs(note: { createdDateTime: string }): number {
  const ms = Date.parse(note.createdDateTime);
  return Number.isNaN(ms) ? 0 : ms;
}

/** Notes oldest first by creation time, as GET /api/notes sends them, so unordered notes show newest last. Ties keep their order. */
export function byCreation<T extends { createdDateTime: string }>(notes: T[]): T[] {
  return notes
    .map((note, index) => ({ note, index, ms: createdMs(note) }))
    .sort((a, b) => a.ms - b.ms || a.index - b.index)
    .map((entry) => entry.note);
}

/**
 * `data` with `changes` applied (not `full`): changed notes replace theirs where they are, notes gone are taken out,
 * and new ones go in by creation time (after any made at the same time), so the notes stay in GET /api/notes's order.
 */
export function withNotesChanges(data: NotesData, changes: Extract<NotesChanges, { cursor: string }>): NotesData {
  const { full: _full, cursor: _cursor, notes: changed, removedNoteIds, ...parts } = changes;
  const gone = new Set(removedNoteIds);
  const byId = new Map(changed.map((note) => [note.id, note]));
  const notes = data.notes.filter((note) => !gone.has(note.id)).map((note) => {
    const next = byId.get(note.id);
    if (next) byId.delete(note.id);
    return next ?? note;
  });
  for (const note of byCreation([...byId.values()])) {
    const ms = createdMs(note);
    let at = notes.length;
    while (at > 0 && createdMs(notes[at - 1]!) > ms) at--;
    notes.splice(at, 0, note);
  }
  return { ...data, ...parts, notes };
}

/**
 * Makes one shared note order from tabs' own orders (as they were kept before the order was shared),
 * taking the tabs in their order: each tab's order is kept wherever it doesn't conflict with a tab above.
 * Each note not yet placed goes straight after the nearest note before it in that tab's order that is
 * already placed, or, if none is, straight before the first one after it that is (else at the end).
 */
export function mergeNoteOrders(orders: number[][]): number[] {
  const merged: number[] = [];
  const placed = new Set<number>();
  for (const order of orders) {
    const ids = [...new Set(order)];
    ids.forEach((id, index) => {
      if (placed.has(id)) return;
      const before = ids.slice(0, index).findLast((other) => placed.has(other));
      const after = ids.slice(index + 1).find((other) => placed.has(other));
      if (before !== undefined) merged.splice(merged.indexOf(before) + 1, 0, id);
      else if (after !== undefined) merged.splice(merged.indexOf(after), 0, id);
      else merged.push(id);
      placed.add(id);
    });
  }
  return merged;
}

/** A new note's title: typed text or a handwritten image. */
export type NoteTitle = { titleText: string; titleImage?: never } | { titleImage: string; titleText?: never };

/** A long note's details: typed text or a drawing (either may be empty). */
export type NoteDetails =
  | { detailsText: string; detailsImage?: never; detailsMorePages?: never }
  | { detailsImage: string; detailsMorePages?: string[]; detailsText?: never };

/**
 * Body of POST /api/notes and PUT /api/notes/:id. Details make it a long note;
 * parentId makes it a child of a long note (in the same notebook). On a PUT, null takes it out of
 * its parent and leaving it out keeps the parent it has. Also POST only: clientId (see
 * Note), and createdDateTime for a note created offline (used if it's valid and not in the future).
 * Both: tagsChangedDateTime, when the tags were changed offline (used the same way), and
 * dueDateTime (leaving it out of a PUT clears it), with noReminder: true for a due date without a reminder
 * (leaving it out of a PUT turns the reminder on) and returnWhenDue: true for a Waiting note to go back to
 * Active when it's due (leaving it out of a PUT turns that off). waitNow: true, with returnWhenDue, also makes
 * the note Waiting in the same change (the due-date pop-up's "Wait now"); it's only sent once, by that save.
 */
export type NewNoteRequest = NoteTitle & {
  tagIds: number[];
  parentId?: number | null;
  dueDateTime?: string;
  noReminder?: boolean;
  returnWhenDue?: boolean;
  waitNow?: boolean;
  clientId?: string;
  createdDateTime?: string;
  tagsChangedDateTime?: string;
  /**
   * PUT only: the note's lastModifiedDateTime when the edit started. If the note has changed since, the
   * edit is refused (412) rather than replacing that change. Left out (offline changes, or "keep mine"
   * after a refusal), the edit replaces whatever is there.
   */
  baseModifiedDateTime?: string;
  /**
   * PUT only, for the notebook's own note that is New, Active or in a custom Active state: Active, or one of the
   * notebook's custom Active states (the editor's Lifetime dropdown). Left out, the note keeps its Lifetime.
   */
  lifetime?: number;
} & (NoteDetails | { detailsText?: never; detailsImage?: never; detailsMorePages?: never });

/** Body of PUT /api/notes/:id/lifetime. tagsChangedDateTime: when it was changed offline (used if valid and not in the future). */
export interface LifetimeRequest {
  lifetime: LifetimeChange;
  tagsChangedDateTime?: string;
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

/** Whether two notes' tag lists hold the same tags, in any order. */
export function sameTags(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/**
 * A recipient's own tags on one of another user's notes shared with them (see Specs/sharing.md, "Recipients'
 * own tags on shared notes"). Kept in the recipient's notebook: the owner's note never changes. Only the
 * recipient's own tags: never tags shared with them, nor Lifetime.
 */
export interface SharedNoteTags {
  noteId: number;
  tagIds: number[];
  /** When the recipient last changed them (ISO 8601, UTC), or the time of a change made offline. */
  tagsChangedDateTime: string;
}

/**
 * A note's tags split three ways, as someone it's shared with sees them: `shared`, the tags shared with them
 * ("Shared with me"); `lifetime`, its Lifetime tag (if any); and `own`, the rest (the recipient's own tags).
 * `sharedTagIds`: the ids of every tag in "Shared with me".
 */
export function splitSharedNoteTags(tagIds: readonly number[], sharedTagIds: ReadonlySet<number>): { shared: number[]; own: number[]; lifetime?: number } {
  const lifetime = tagIds.find(isLifetimeTag);
  return {
    shared: tagIds.filter((id) => sharedTagIds.has(id)),
    own: tagIds.filter((id) => !sharedTagIds.has(id) && !isLifetimeTag(id)),
    ...(lifetime !== undefined && { lifetime }),
  };
}

/**
 * Why a change to the tags of a note that's away from its creator's notebook can't be made, or undefined if it can (see
 * Specs/sharing.md, "Which shared tags a moved note can have"). `before` and `after` are the note's tags (its Lifetime is
 * ignored); `sharedOut` holds the owner's tags shared with anyone (waiting shares included) and `withCreator` those shared
 * with the note's creator, in use, among the tags that exist after the change; `byCreator` says whether the creator is
 * making it. A tag shared with someone can only be added if it's shared with the creator too, and only the creator can
 * take off the last tag shared with them (which takes the note back: done elsewhere, not by this change).
 */
export function awayNoteTagsProblem(change: {
  before: readonly number[];
  after: readonly number[];
  sharedOut: ReadonlySet<number>;
  withCreator: ReadonlySet<number>;
  byCreator: boolean;
  creatorName: string;
  tagName: (tagId: number) => string;
}): string | undefined {
  const { before, after, sharedOut, withCreator, creatorName, tagName } = change;
  const notTheirs = after.find((id) => !before.includes(id) && !isLifetimeTag(id) && sharedOut.has(id) && !withCreator.has(id));
  if (notTheirs !== undefined) return `"${tagName(notTheirs)}" isn't shared with ${creatorName}, so it can't go on ${creatorName}'s note.`;
  const last = before.find((id) => withCreator.has(id) && !after.includes(id));
  if (!change.byCreator && last !== undefined && !after.some((id) => withCreator.has(id))) {
    return `Only ${creatorName} can remove "${tagName(last)}", as it's ${creatorName}'s note.`;
  }
  return undefined;
}

/** The ids of every tag in the user's "Shared with me" category (none if they have none). */
export function sharedTagIdsOf(categories: readonly Category[]): Set<number> {
  return new Set(categories.filter((category) => category.shared).flatMap((category) => category.tags.map((tag) => tag.id)));
}

/**
 * Why a multi-select tag change can't be made, or undefined if it can: `add` and `remove` must be tags of the
 * user's own `categories` (not Lifetime, not "Shared with me"), none in both, and at most one added from each
 * single-select category.
 */
export function bulkTagsProblem(add: readonly number[], remove: readonly number[], categories: readonly Category[]): string | undefined {
  const own = categories.filter((category) => !category.system && !category.shared);
  const unknown = [...add, ...remove].find((id) => !own.some((category) => category.tags.some((tag) => tag.id === id)));
  if (unknown !== undefined) return `Tag ${unknown} doesn't exist or can't be changed this way.`;
  if (add.some((id) => remove.includes(id))) return "A tag can't be both added and removed.";
  const single = own.find((category) => !category.multiSelect && add.filter((id) => category.tags.some((tag) => tag.id === id)).length > 1);
  return single ? `Only one tag can be chosen from "${single.name}".` : undefined;
}

/**
 * A note's tags after a multi-select change (already checked by `bulkTagsProblem`): `remove` taken off, then
 * each of `add` put on, an added tag of a single-select category replacing that category's other tags. A
 * Lifetime tag, if there is one, stays last.
 */
export function withBulkTags(tagIds: readonly number[], add: readonly number[], remove: readonly number[], categories: readonly Category[]): number[] {
  let result = tagIds.filter((id) => !remove.includes(id));
  for (const tagId of add) {
    const category = categories.find((c) => c.tags.some((t) => t.id === tagId));
    if (category && !category.multiSelect) result = result.filter((id) => id === tagId || !category.tags.some((t) => t.id === id));
    if (!result.includes(tagId)) result.push(tagId);
  }
  const lifetime = result.find(isLifetimeTag);
  return lifetime === undefined ? result : [...result.filter((id) => id !== lifetime), lifetime];
}

/** Body of POST /api/categories and PUT /api/categories/:id. Tags without an id are new. */
export interface CategoryRequest {
  name: string;
  multiSelect: boolean;
  tags: { id?: number; name: string; hue?: number }[];
}

/** Body of POST /api/login. */
export interface LoginRequest {
  /** The login name (an email address), compared ignoring case. */
  loginName: string;
  password: string;
}

/** GET /api/me: who is logged in. */
export interface Me {
  id: number;
  loginName: string;
  displayName: string;
  /** 1 to INITIALS_MAX_LENGTH characters, in capitals, shown on the account button. Missing in a copy saved offline by an older version (see initialsOf). */
  initials?: string;
  admin: boolean;
  /** How many days their notes stay in the Bin before they're deleted (BIN_DAYS_MIN to BIN_DAYS_MAX). Missing in a copy saved offline by an older version. */
  binDays?: number;
  /** How many days their new notes stay New before they become Active (NEW_DAYS_MIN to NEW_DAYS_MAX). Missing in a copy saved offline by an older version. */
  newDays?: number;
  /** How many hours back the "Created recently" and "Modified recently" filters look (RECENT_HOURS_MIN to RECENT_HOURS_MAX). Missing in a copy saved offline by an older version. */
  recentHours?: number;
  /** Admins only: how many account requests are waiting to be confirmed (from GET /api/me; missing elsewhere). */
  accountsWaiting?: number;
  /** The teams they're in, by name (from GET /api/me; missing elsewhere, and in a copy saved offline by an older version). See Specs/teams.md. */
  teams?: MyTeam[];
}

/** A team member's role: a team admin, who can change the team's settings and members, or a member. */
export type TeamRole = "admin" | "member";

/** A team someone is in, as GET /api/me lists them. */
export interface MyTeam {
  id: number;
  displayName: string;
  initials: string;
  role: TeamRole;
  /** The team's own Lifetime settings, used in place of the person's while its notes are shown. */
  binDays: number;
  newDays: number;
  recentHours: number;
}

/** Someone in a team. */
export interface TeamMember {
  userId: number;
  displayName: string;
  loginName: string;
  role: TeamRole;
}

/** A team, as GET /api/teams lists them (see Specs/teams.md). */
export interface TeamSummary {
  id: number;
  displayName: string;
  initials: string;
  /** The asker's role; missing when the site admin sees a team they're not in ("Show all teams"). */
  role?: TeamRole;
  /** Team admins first, then members, each by name. */
  members: TeamMember[];
  noteLimit: number;
  /** The team's own Lifetime settings, as `Me` has a person's. */
  binDays: number;
  newDays: number;
  recentHours: number;
}

/** The most teams one person can create (the site admin can create any number). Teams can't be deleted, so every team they've created counts. */
export const TEAMS_CREATED_MAX = 5;

/** How serious a server log entry is: from console.error or console.warn. */
export type ServerLogLevel = "error" | "warning";

/**
 * Something that went wrong on the server, as GET /api/server-log lists them (admins only). The same error
 * seen again within an hour adds to `count` instead of making a new entry.
 */
export interface ServerLogEntry {
  id: number;
  level: ServerLogLevel;
  /** Its first line. */
  message: string;
  /** All of it (e.g. with the stack trace), when there's more than the message. */
  details?: string;
  /** The request it happened in, e.g. "PUT /api/notes/12", and who made it (the most recent time). */
  request?: string;
  userId?: number;
  /** ISO 8601, UTC: when it was first and last seen. */
  firstDateTime: string;
  lastDateTime: string;
  count: number;
}

/** Body of POST /api/account-requests: someone asking for an account, on the public sign-up page. */
export interface AccountRequestBody {
  /** Their email address, which they'll log in with. */
  loginName: string;
  displayName: string;
  password: string;
}

/** An account request waiting for an admin to confirm it, as the users page lists them. */
export interface AccountRequest {
  id: number;
  loginName: string;
  displayName: string;
  /** ISO 8601, UTC. */
  requestedDateTime: string;
}

/** At most this many account requests can be waiting at once, so the sign-up page can't fill the database. */
export const ACCOUNT_REQUESTS_MAX = 20;

/** Body of PUT /api/me/password. */
export interface PasswordChangeRequest {
  currentPassword: string;
  newPassword: string;
}

/** Body of PUT /api/me/bin-days: how many days your notes stay in the Bin before they're deleted. */
export interface BinDaysRequest {
  binDays: number;
}

/** Body of PUT /api/me/new-days: how many days your new notes stay New before they become Active. */
export interface NewDaysRequest {
  newDays: number;
}

/** Body of PUT /api/me/recent-hours: how many hours back the "Created recently" and "Modified recently" filters look. */
export interface RecentHoursRequest {
  recentHours: number;
}

/** Body of PUT /api/me/account: changing your own display name and initials (only the parts given change). */
export interface AccountChangeRequest {
  displayName?: string;
  initials?: string;
}

/** Body of POST /api/me/email: asking to change your own login email, which is done once a link emailed to the new address is opened. */
export interface EmailChangeRequest {
  loginName: string;
  currentPassword: string;
}

/** The public page an email-change link opens, to confirm the new login email. */
export const CONFIRM_EMAIL_PATH = "/confirm-email";

/** What a working email-change link is for (POST /api/email-change/check). */
export interface EmailChangeLink {
  /** The login email now. */
  loginName: string;
  /** The one it changes to. */
  newLoginName: string;
}

/** An email-change link that has expired, been used, or been overtaken by another change to the account. */
export const EMAIL_LINK_NOT_WORKING = "This link has expired or has already been used. Ask for a new one in Settings.";

/** The public page a sharing request's emailed link opens, to accept or turn down notes shared by someone new. */
export const SHARE_INVITE_PATH = "/share-invite";

/** What a working sharing-request link is for (POST /api/share-invite/check). */
export interface ShareInviteLink {
  /** Who is sharing, and the email they log in with. */
  ownerName: string;
  ownerLoginName: string;
  /** The names of their tags waiting to be shared with the person the link is for. */
  tagNames: string[];
}

/** A sharing-request link that has already been answered, or whose sharing the owner has since stopped. */
export const SHARE_INVITE_NOT_WORKING = "This sharing request has already been answered, or is no longer waiting.";

/** Forgotten passwords: the public page that emails a link, and the one the link opens. */
export const FORGOT_PASSWORD_PATH = "/forgot-password";
export const RESET_PASSWORD_PATH = "/reset-password";

/** Asking for the emailed link (POST /api/password-reset). */
export interface PasswordResetRequest {
  loginName: string;
}

/** Choosing the new password with the link's token (POST /api/password-reset/confirm). */
export interface PasswordResetConfirmRequest {
  token: string;
  newPassword: string;
}

/** What an emailed link that doesn't work (expired, used, changed, or its account gone or turned off) says. */
export const PASSWORD_LINK_NOT_WORKING = "This link has expired or has already been used.";

/** A user, as the users page (admin only) lists them. */
export interface UserSummary extends Me {
  disabled: boolean;
  createdDateTime: string;
  /** Missing if they've never logged in. */
  lastLoginDateTime?: string;
  /** How many notes their notebook has. */
  noteCount: number;
  /** The space their notes take in the database, in bytes. */
  noteBytes: number;
  /** The space their History's earlier copies take, in bytes. */
  historyBytes: number;
  /** The most notes they can have. */
  noteLimit: number;
  /** How many of their notes are stylus (handwritten) notes, and the most they can have (see stylusNoteLimitOf). */
  stylusNoteCount: number;
  stylusNoteLimit: number;
  /** Whether they've linked a phone for adding notes by text message. */
  smsLinked: boolean;
  /** Whether each text they send that works gets a text back confirming it (set by the admin). */
  smsConfirmations: boolean;
  /** Whether they've linked an Alexa account for adding notes by Alexa. */
  alexaLinked: boolean;
  /**
   * How many changes they've made today and in the 6 days before (as their History lists them), counted from
   * the `changesSince` GET /api/users is given. `more` when their History has already dropped some of those
   * days' changes (it keeps only the newest 500), so there were at least `count`. Only in GET /api/users.
   */
  recentChanges?: { count: number; more: boolean };
}

/** GET /api/me/sms: adding notes by text message. */
export type SmsStatus =
  | { smsNumber: string; linked: false }
  | { smsNumber: string; linked: true; phoneNumber: string; linkedDateTime: string };

/** POST /api/me/sms/link-code: the code to text to the nwsnotes number, from the phone being linked. */
/** GET /api/google: whether the user's Google Calendar is connected, and any problem that has stopped the sync. */
export interface GoogleStatus {
  connected: boolean;
  problem?: string;
}

export interface SmsLinkCode {
  code: string;
  smsNumber: string;
  /** ISO 8601, UTC. */
  expiresDateTime: string;
}

/** Everyone's maximum number of notes until the admin changes it, and the highest it can be set to. */
export const NOTE_LIMIT_DEFAULT = 1000;
export const NOTE_LIMIT_MAX = 100_000;

/** At least this share of their limit used, a user is told their limit. */
export const NOTE_LIMIT_SHOWN_FROM = 0.8;

/** A user's stylus notes are limited to this share of their note limit. */
export const STYLUS_NOTE_SHARE = 0.05;

/** The most stylus notes a user can have: 5% of their note limit (rounded down), and at least 1. */
export function stylusNoteLimitOf(noteLimit: number): number {
  return Math.max(1, Math.floor(noteLimit * STYLUS_NOTE_SHARE));
}

/** A stylus note: a handwritten title, or a long note with handwritten details (even while they're still empty). */
export function isStylusNote(note: Pick<Note, "titleImage" | "detailsImage">): boolean {
  return note.titleImage !== undefined || note.detailsImage !== undefined;
}

/** Handwritten details' pages, in order (each a PNG data URL, or "" for a blank page); empty for other notes. */
export function detailsPagesOf(note: Pick<Note, "detailsImage" | "detailsMorePages">): string[] {
  return note.detailsImage === undefined ? [] : [note.detailsImage, ...(note.detailsMorePages ?? [])];
}

/**
 * How long a long note is, for its "Long" pill: handwritten details' pages (blank ones included), or
 * typed details' lines as typed (split at each line break, ignoring blank lines at the end; 0 when
 * empty). Undefined for a regular note.
 */
export function longNoteSize(note: Pick<Note, "detailsText" | "detailsImage" | "detailsMorePages">): { count: number; unit: "pages" | "lines" } | undefined {
  if (note.detailsImage !== undefined) return { count: detailsPagesOf(note).length, unit: "pages" };
  if (note.detailsText === undefined) return undefined;
  const lines = note.detailsText.split("\n");
  while (lines.length > 0 && (lines[lines.length - 1] ?? "").trim() === "") lines.pop();
  return { count: lines.length, unit: "lines" };
}

/** GET /api/me/stats: the logged-in user's number of notes, and the space they take in the database (bytes). */
export interface NoteStats {
  noteCount: number;
  noteBytes: number;
  /** The space their History's earlier copies take (bytes). */
  historyBytes: number;
  /** The most notes they can have (shown to them only once they're near it). */
  noteLimit: number;
  /** How many of them are stylus notes, and the most they can have (likewise shown only once they're near it). */
  stylusNoteCount: number;
  stylusNoteLimit: number;
}

/** Body of POST /api/users (adding a user). */
export interface NewUserRequest {
  loginName: string;
  displayName: string;
}

/** Body of PUT /api/users/:id: only the parts given change. */
export interface UserUpdateRequest {
  loginName?: string;
  displayName?: string;
  disabled?: boolean;
  /** The most notes they can have: a whole number from 1 to NOTE_LIMIT_MAX. */
  noteLimit?: number;
  /** Text back a confirmation for each text of theirs that works. */
  smsConfirmations?: boolean;
}

/**
 * Login names are email addresses: something before an "@", and a domain with a dot after it, with no
 * spaces, at most 254 characters. (Accounts made before this rule may still have other names until the
 * admin changes them; those still log in.)
 */
export const LOGIN_NAME_MAX_LENGTH = 254;
export const LOGIN_NAME_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
export const LOGIN_NAME_RULE = "A login name must be an email address, e.g. pat@example.com.";

/** Whether a login name follows the rule (it's an email address). */
export function isValidLoginName(name: string): boolean {
  return name.length <= LOGIN_NAME_MAX_LENGTH && LOGIN_NAME_PATTERN.test(name);
}
export const DISPLAY_NAME_MAX_LENGTH = 60;

/** The most characters a person's initials can have (as seen: an emoji with a skin tone is one). */
export const INITIALS_MAX_LENGTH = 3;
export const INITIALS_RULE = `Your initials must be 1 to ${INITIALS_MAX_LENGTH} letters, numbers or symbols, with no spaces.`;
/** The same rule, for a team's initials. */
export const TEAM_INITIALS_RULE = `A team's initials must be 1 to ${INITIALS_MAX_LENGTH} letters, numbers or symbols, with no spaces.`;

/** How many characters `text` shows as: grapheme clusters, so "é" written as e plus an accent is one. */
function shownLength(text: string): number {
  return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].length;
}

/** Spaces, and invisible or control characters, apart from the joiner inside emoji such as a family. */
const NOT_IN_INITIALS = /(?!\u200d)[\s\p{C}]/u;

/**
 * Initials as typed, made tidy (spaces either side dropped, in capitals), or undefined if they break the
 * rule: 1 to INITIALS_MAX_LENGTH letters, numbers or symbols, with no spaces.
 */
export function validInitials(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const initials = raw.trim().toLocaleUpperCase("en-GB");
  const length = shownLength(initials);
  if (length < 1 || length > INITIALS_MAX_LENGTH || NOT_IN_INITIALS.test(initials)) return undefined;
  return initials;
}

/** A new account's initials: the first character of its login email, in capitals ("P" for pat@example.com). */
export function defaultInitials(loginName: string): string {
  const first = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(loginName.trim())][0]?.segment ?? "";
  // An email can't start with a space, but a name from before the email rule might start with anything.
  return validInitials(first) ?? "?";
}

/** A person's initials: their own, or for a copy saved offline by an older version, the default from their email. */
export function initialsOf(me: { initials?: string; loginName: string }): string {
  return me.initials ?? defaultInitials(me.loginName);
}
/** Passwords people choose. */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 200;

/** Shape of every error response from the API. */
export interface ApiErrorBody {
  error: string;
}

/** Address of the live-updates WebSocket. The website adds `?id=<connection id>`. */
export const LIVE_UPDATES_PATH = "/ws";

/** The close code the server ends a live-updates connection with when its user's logins stop working. */
export const LIVE_LOGGED_OUT_CLOSE_CODE = 4001;

/** The close code for a page showing a team when its person is taken out of the team: the page then finds that out and switches to Personal. */
export const LIVE_LEFT_TEAM_CLOSE_CODE = 4002;

/** Header the website sends with every change, so the server doesn't notify the page that made it. */
export const CONNECTION_ID_HEADER = "X-Connection-Id";

/**
 * Header the Conversation page sends with the changes its voice commands make (value "voice"), so their
 * History entries end "by voice" (see Specs/conversation.md).
 */
export const CHANGE_SOURCE_HEADER = "X-Change-Source";

/**
 * Header the website sends with every request once it knows who is logged in: that user's id. Tabs in one
 * browser share the session cookie, so logging in as someone else in one tab changes who the others are
 * logged in as. A request whose header doesn't match the cookie's user is refused (401), so such a tab
 * can't show or change the other person's notes as if they were its own.
 */
export const USER_ID_HEADER = "X-User-Id";

/**
 * Header naming the account whose notebook a request is for: a team's id (see Specs/teams.md). Without it,
 * or with the logged-in person's own id, it's their own notebook. Someone not in the team is answered 404.
 */
export const ACCOUNT_HEADER = "X-Account";

/**
 * Header on the reply to a change: the History changes it made (usually one; a change touching notes in
 * two notebooks, such as Reset New with notes shared with you, makes one in each), as URI-encoded JSON
 * (`MadeChange[]`). The notes page keeps them so its Undo button can undo them (see Specs/undo.md).
 */
export const CHANGES_HEADER = "X-Changes";

/** A change in the History made by a request (see CHANGES_HEADER), with its summary (without "by <name>"). */
export interface MadeChange {
  id: number;
  summary: string;
}

/** POST /api/history/undo: undoes these changes, made together by this user (Undo, and Redo, on the notes page). */
export interface UndoRequest {
  changeIds: number[];
}

/** The reply: the changes the undo made, which undo it in turn (Redo). */
export interface UndoReply {
  changes: MadeChange[];
}
export const OTHER_USER_LOGGED_IN = "Someone else has logged in in another tab of this browser.";

/**
 * The status of a note edit refused because the note changed since the edit started (in another tab, on
 * another device, or by someone it's shared with): PUT /api/notes/:id with a baseModifiedDateTime that
 * isn't the note's lastModifiedDateTime any more.
 */
export const NOTE_CHANGED_STATUS = 412;
export const NOTE_CHANGED_ELSEWHERE = "This note was changed somewhere else (in another tab, or on another device) since you started editing it.";

/**
 * What a page says about the long note editors it has open, sent up the live-updates WebSocket and
 * relayed by the server to all of that user's pages, the sender too (see Specs/long-form.md, "One editor
 * per note across windows"). `claim` is the page id of the page that made the claim being answered.
 */
export type EditorMessage =
  /** Sent each time a connection opens; every other page answers with `open` for each note it has open. */
  | { type: "hello" }
  /** This page has the note open, and is (or isn't) the one that may change it. */
  | { type: "open"; noteId: number; holding: boolean }
  /** This page wants to edit the note. */
  | { type: "claim"; noteId: number }
  /** The holder's first answer to a claim: it's alive, and is saving. */
  | { type: "saving"; noteId: number; claim: string }
  /** The holder's save reached the server (`lastModifiedDateTime` is the saved version): the claimant may edit. */
  | { type: "released"; noteId: number; claim: string; lastModifiedDateTime: string }
  /** The holder can't hand over. */
  | { type: "not-released"; noteId: number; claim: string; reason: "question" | "not-saved" }
  /** This page closed its editor for the note. */
  | { type: "closed"; noteId: number };

/** Messages the server sends over the live-updates WebSocket. */
export type LiveMessage =
  /** Notes or categories were changed by another page; reload them. */
  | { type: "data-changed" }
  /** The page with this connection id disconnected. */
  | { type: "page-gone"; page: string }
  /**
   * An editor message from the page `from` (possibly this one), with the person whose page it is (their id and
   * display name), so a team's padlock can say who holds the note (see Specs/teams.md).
   */
  | (EditorMessage & { from: string; fromUser?: number; fromName?: string });

/** The most a page's message can be, in bytes: the server drops longer ones. */
export const EDITOR_MESSAGE_MAX_BYTES = 1024;

const EDITOR_REASONS: readonly string[] = ["question", "not-saved"];

function isNoteId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isShortString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 64;
}

/**
 * Checks a message a page sent: returns it with only its known fields, or undefined if it isn't one of
 * the editor messages or has anything wrong with it.
 */
export function parseEditorMessage(raw: unknown): EditorMessage | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const m = raw as Record<string, unknown>;
  switch (m.type) {
    case "hello":
      return { type: "hello" };
    case "open":
      return isNoteId(m.noteId) && typeof m.holding === "boolean" ? { type: "open", noteId: m.noteId, holding: m.holding } : undefined;
    case "claim":
      return isNoteId(m.noteId) ? { type: "claim", noteId: m.noteId } : undefined;
    case "closed":
      return isNoteId(m.noteId) ? { type: "closed", noteId: m.noteId } : undefined;
    case "saving":
      return isNoteId(m.noteId) && isShortString(m.claim) ? { type: "saving", noteId: m.noteId, claim: m.claim } : undefined;
    case "released":
      return isNoteId(m.noteId) && isShortString(m.claim) && isShortString(m.lastModifiedDateTime)
        ? { type: "released", noteId: m.noteId, claim: m.claim, lastModifiedDateTime: m.lastModifiedDateTime }
        : undefined;
    case "not-released":
      return isNoteId(m.noteId) && isShortString(m.claim) && typeof m.reason === "string" && EDITOR_REASONS.includes(m.reason)
        ? { type: "not-released", noteId: m.noteId, claim: m.claim, reason: m.reason as "question" | "not-saved" }
        : undefined;
    default:
      return undefined;
  }
}

type Check<T> = { ok: true; value: T } | { ok: false; error: string };

export const TITLE_MAX_LENGTH = 500;

/**
 * The title a new long note starts with in stylus mode (see Specs/long-form.md): the tab's name, then the
 * local date and time, as "<tab> YYYYMMDD HH:mm".
 */
export function suggestedLongNoteTitle(tabName: string, at: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const date = `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}`;
  return `${tabName} ${date} ${two(at.getHours())}:${two(at.getMinutes())}`;
}

/**
 * Trims and checks a note title.
 * Returns the cleaned title, or an error message if it isn't allowed.
 */
export function validateTitle(raw: unknown): { ok: true; title: string } | { ok: false; error: string } {
  if (typeof raw !== "string") {
    return { ok: false, error: "The note title must be text." };
  }
  const title = raw.trim();
  if (title.length === 0) {
    return { ok: false, error: "The note title can't be empty." };
  }
  if (title.length > TITLE_MAX_LENGTH) {
    return {
      ok: false,
      error: `The note title is ${title.length} characters long; the maximum is ${TITLE_MAX_LENGTH}.`,
    };
  }
  return { ok: true, title };
}

const PNG_DATA_URL_PREFIX = "data:image/png;base64,";
/** Every PNG starts with the same 8 bytes, which are "iVBORw0KGgo" in base64. */
const PNG_BASE64_START = "iVBORw0KGgo";
/** Maximum length of a handwritten title's data URL, in characters. */
export const TITLE_IMAGE_MAX_LENGTH = 200 * 1024;

/** Maximum length of a long note's details drawing (data URL), in characters. */
export const DETAILS_IMAGE_MAX_LENGTH = 2 * 1024 * 1024;
/** The most pages handwritten details can have. Each page is one image, of up to DETAILS_IMAGE_MAX_LENGTH. */
export const MAX_DETAILS_PAGES = 10;
export const DETAILS_TEXT_MAX_LENGTH = 10_000;

/** Checks a handwritten image: a PNG data URL within the size limit. `what` is e.g. "The handwritten note". */
export function validateTitleImage(raw: unknown, maxLength = TITLE_IMAGE_MAX_LENGTH, what = "The handwritten note"): Check<string> {
  if (typeof raw !== "string" || !raw.startsWith(PNG_DATA_URL_PREFIX)) {
    return { ok: false, error: `${what} must be a PNG image.` };
  }
  const base64 = raw.slice(PNG_DATA_URL_PREFIX.length);
  if (!base64.startsWith(PNG_BASE64_START) || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    return { ok: false, error: `${what} must be a PNG image.` };
  }
  if (raw.length > maxLength) {
    const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);
    return { ok: false, error: `${what} is too large (${kb(raw.length)}); the maximum is ${kb(maxLength)}.` };
  }
  return { ok: true, value: raw };
}

/**
 * Checks a long note's details, if any: exactly one of detailsText or detailsImage, either of
 * which may be empty. Handwritten details may also have detailsMorePages (more pages, each an image or
 * empty). Returns undefined details for a regular note.
 */
export function validateNoteDetails(body: unknown): { ok: true; details?: NoteDetails } | { ok: false; error: string } {
  const { detailsText, detailsImage, detailsMorePages } = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  if (detailsText !== undefined && detailsImage !== undefined) {
    return { ok: false, error: "A long note has typed or handwritten details, not both." };
  }
  if (detailsMorePages !== undefined && detailsImage === undefined) {
    return { ok: false, error: "Only handwritten details can have more than one page." };
  }
  if (detailsText !== undefined) {
    if (typeof detailsText !== "string") return { ok: false, error: "The details must be text." };
    if (detailsText.length > DETAILS_TEXT_MAX_LENGTH) {
      return {
        ok: false,
        error: `The details are ${detailsText.length} characters long; the maximum is ${DETAILS_TEXT_MAX_LENGTH}.`,
      };
    }
    const images = imageIdsOf(detailsText).length;
    if (images > MAX_IMAGES_PER_NOTE) {
      return { ok: false, error: `The details have ${images} images; the most a note can have is ${MAX_IMAGES_PER_NOTE}.` };
    }
    return { ok: true, details: { detailsText } };
  }
  if (detailsImage !== undefined) {
    const first = checkDetailsPage(detailsImage, "The handwritten details");
    if (!first.ok) return first;
    if (detailsMorePages === undefined) return { ok: true, details: { detailsImage: first.value } };
    if (!Array.isArray(detailsMorePages)) return { ok: false, error: "The handwritten details' pages must be a list." };
    if (detailsMorePages.length > MAX_DETAILS_PAGES - 1) {
      return { ok: false, error: `The handwritten details have ${detailsMorePages.length + 1} pages; the most is ${MAX_DETAILS_PAGES}.` };
    }
    const more: string[] = [];
    for (const [index, page] of detailsMorePages.entries()) {
      const check = checkDetailsPage(page, `Page ${index + 2} of the handwritten details`);
      if (!check.ok) return check;
      more.push(check.value);
    }
    return { ok: true, details: more.length > 0 ? { detailsImage: first.value, detailsMorePages: more } : { detailsImage: first.value } };
  }
  return { ok: true };
}

/** One page of handwritten details: empty, or a PNG data URL within the size limit. */
function checkDetailsPage(raw: unknown, what: string): Check<string> {
  return raw === "" ? { ok: true, value: "" } : validateTitleImage(raw, DETAILS_IMAGE_MAX_LENGTH, what);
}

/**
 * Checks a note's due date, if any: a valid date-time, returned as ISO 8601 UTC, whether it has no
 * reminder (`noReminder: true`) and whether a Waiting note goes back to Active when it's due
 * (`returnWhenDue: true`). Both only with a due date.
 */
export function validateDueDate(
  body: unknown,
): { ok: true; dueDateTime?: string; noReminder?: true; returnWhenDue?: true; waitNow?: true } | { ok: false; error: string } {
  const { dueDateTime, noReminder, returnWhenDue, waitNow } = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  for (const [name, value] of [["noReminder", noReminder], ["returnWhenDue", returnWhenDue], ["waitNow", waitNow]] as const) {
    if (value !== undefined && value !== null && typeof value !== "boolean") return { ok: false, error: `"${name}" must be true or false.` };
  }
  if (dueDateTime === undefined || dueDateTime === null) return { ok: true };
  const ms = typeof dueDateTime === "string" ? Date.parse(dueDateTime) : NaN;
  if (Number.isNaN(ms)) return { ok: false, error: "The due date must be a valid date and time." };
  return {
    ok: true,
    dueDateTime: new Date(ms).toISOString(),
    ...(noReminder === true && { noReminder: true as const }),
    ...(returnWhenDue === true && { returnWhenDue: true as const }),
    // "Wait now" only comes with a due date that returns the note from Waiting.
    ...(waitNow === true && returnWhenDue === true && { waitNow: true as const }),
  };
}

/** Checks a new note's title: exactly one of typed text or a handwritten image. */
export function validateNoteTitle(body: unknown): { ok: true; title: NoteTitle } | { ok: false; error: string } {
  const { titleText, titleImage } = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  if (titleText !== undefined && titleImage !== undefined) {
    return { ok: false, error: "A note can have typed text or a handwritten image, not both." };
  }
  if (titleImage !== undefined) {
    const image = validateTitleImage(titleImage);
    return image.ok ? { ok: true, title: { titleImage: image.value } } : image;
  }
  if (titleText === undefined) {
    return { ok: false, error: "A note needs typed text or a handwritten image." };
  }
  const text = validateTitle(titleText);
  return text.ok ? { ok: true, title: { titleText: text.title } } : text;
}

export const NAME_MAX_LENGTH = 40;

/** The most categories (not counting the built-in one), tags in a category, and tabs (not counting "All") a user can have. */
export const CATEGORIES_MAX = 20;
export const TAGS_PER_CATEGORY_MAX = 40;
export const TABS_MAX = 40;

/** Category and tag names count as the same if they differ only in upper/lower case. */
export function sameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** Trims and checks a category, tag or tab name. `what` is e.g. "The category name". */
function validateName(raw: unknown, what: string, maxLength = NAME_MAX_LENGTH): Check<string> {
  if (typeof raw !== "string") {
    return { ok: false, error: `${what} must be text.` };
  }
  const name = raw.trim();
  if (name.length === 0) {
    return { ok: false, error: `${what} can't be empty.` };
  }
  if (name.length > maxLength) {
    return { ok: false, error: `${what} "${name}" is ${name.length} characters long; the maximum is ${maxLength}.` };
  }
  return { ok: true, value: name };
}

/**
 * Checks a category being added (`existing` undefined) or edited, against all current categories.
 * Returns the cleaned request: names trimmed and empty new tag rows dropped.
 */
export function validateCategory(
  raw: unknown,
  categories: Category[],
  existing?: Category,
): { ok: true; category: CategoryRequest } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null) {
    return { ok: false, error: "The category is missing." };
  }
  if (!existing && categories.filter((category) => !category.system).length >= CATEGORIES_MAX) {
    return { ok: false, error: `You can have at most ${CATEGORIES_MAX} categories.` };
  }
  const input = raw as Partial<Record<keyof CategoryRequest, unknown>>;

  const name = validateName(input.name, "The category name");
  if (!name.ok) return name;
  for (const builtIn of [LIFETIME_NAME, SHARED_CATEGORY_NAME]) {
    if (sameName(name.value, builtIn)) return { ok: false, error: `The name "${builtIn}" is used by a built-in category.` };
  }
  const clash = categories.find((other) => other.id !== existing?.id && sameName(other.name, name.value));
  if (clash) {
    return { ok: false, error: `There is already a category called "${clash.name}".` };
  }

  if (typeof input.multiSelect !== "boolean") {
    return { ok: false, error: "Multi-select must be true or false." };
  }

  if (!Array.isArray(input.tags)) {
    return { ok: false, error: "The category's tags are missing." };
  }
  const tags: CategoryRequest["tags"] = [];
  for (const rawTag of input.tags as unknown[]) {
    const tag = (typeof rawTag === "object" && rawTag !== null ? rawTag : {}) as { id?: unknown; name?: unknown; hue?: unknown };
    if (tag.hue !== undefined && tag.hue !== null && !(Number.isInteger(tag.hue) && (tag.hue as number) >= 0 && (tag.hue as number) < 360)) {
      return { ok: false, error: "A tag's colour must be a hue from 0 to 359." };
    }
    const hue = typeof tag.hue === "number" ? { hue: tag.hue } : {};
    if (tag.id === undefined) {
      // A new tag row left empty is ignored.
      if (typeof tag.name === "string" && tag.name.trim() === "") continue;
      const tagName = validateName(tag.name, "A tag name");
      if (!tagName.ok) return tagName;
      tags.push({ name: tagName.value, ...hue });
    } else {
      const current = existing?.tags.find((t) => t.id === tag.id);
      if (!current) {
        return { ok: false, error: `Tag ${String(tag.id)} isn't in this category.` };
      }
      if (tags.some((t) => t.id === current.id)) {
        return { ok: false, error: `The tag "${current.name}" appears twice.` };
      }
      const tagName = validateName(tag.name, `The new name for "${current.name}"`);
      if (!tagName.ok) {
        return typeof tag.name === "string" && tag.name.trim() === ""
          ? { ok: false, error: `The tag "${current.name}" can't be given an empty name; use its bin button to delete it.` }
          : tagName;
      }
      tags.push({ id: current.id, name: tagName.value, ...hue });
    }
  }
  // Existing tags left out are deleted (the server removes them from notes and tabs).
  for (const [index, tag] of tags.entries()) {
    if (tags.slice(0, index).some((earlier) => sameName(earlier.name, tag.name))) {
      return { ok: false, error: `There is more than one tag called "${tag.name}".` };
    }
    // An unset dropdown shows the category name, so a tag with that name would look the same.
    if (sameName(tag.name, name.value)) {
      return {
        ok: false,
        error: `The tag "${tag.name}" has the same name as the category. Rename the tag or the category.`,
      };
    }
  }
  if (tags.length === 0) {
    return { ok: false, error: "A category needs at least one tag." };
  }
  if (tags.length > TAGS_PER_CATEGORY_MAX) {
    return { ok: false, error: `A category can have at most ${TAGS_PER_CATEGORY_MAX} tags; this one has ${tags.length}.` };
  }

  return { ok: true, category: { name: name.value, multiSelect: input.multiSelect, tags } };
}

/** Checks a new note's tag ids: each must exist, with at most one from each single-select category. */
export function validateTagIds(raw: unknown, categories: Category[]): Check<number[]> {
  if (raw === undefined) return { ok: true, value: [] };
  if (!Array.isArray(raw) || !raw.every((id) => Number.isInteger(id))) {
    return { ok: false, error: "The note's tags must be a list of tag ids." };
  }
  const tagIds = raw as number[];
  for (const [index, id] of tagIds.entries()) {
    if (tagIds.indexOf(id) !== index) {
      return { ok: false, error: `Tag ${id} appears twice.` };
    }
    if (!categories.some((category) => category.tags.some((tag) => tag.id === id))) {
      return { ok: false, error: `Tag ${id} doesn't exist.` };
    }
  }
  for (const category of categories) {
    const chosen = category.tags.filter((tag) => tagIds.includes(tag.id));
    if (!category.multiSelect && chosen.length > 1) {
      return { ok: false, error: `Only one tag can be chosen from "${category.name}".` };
    }
  }
  return { ok: true, value: tagIds };
}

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

// ---- Text formatting -------------------------------------------------------

/**
 * A style the markers turn on: *bold*, _underline_, /italic/, -strikethrough- and #highlight#, and in
 * long details only @highlight-red@ and $highlight-green$.
 */
export type TextStyle = "bold" | "underline" | "italic" | "strikethrough" | "highlight" | "highlight-red" | "highlight-green";

const STYLE_MARKERS: Record<string, TextStyle> = { "*": "bold", _: "underline", "/": "italic", "-": "strikethrough", "#": "highlight" };
/** The markers long details have as well as the others: a red (pink) and a green highlight. */
const DETAILS_STYLE_MARKERS: Record<string, TextStyle> = { ...STYLE_MARKERS, "@": "highlight-red", $: "highlight-green" };
/** What may come just before an opening marker, besides the start of the line or a space. */
const BEFORE_OPENING = "([{\"'";
/** What may come just after a closing marker, besides the end of the line or a space. */
const AFTER_CLOSING = ".,;:!?)]}\"'";

/** A run of a line's text: its styles, and whether it's one of the markers themselves. */
export interface FormattedRun {
  text: string;
  styles: TextStyle[];
  marker: boolean;
}

const isSpace = (char: string | undefined) => char !== undefined && /\s/.test(char);

/** `insideFrom`: where the enclosing span's text starts, so its own opening marker can come just before. */
function canOpen(line: string, at: number, insideFrom: number): boolean {
  const before = line[at - 1];
  const after = line[at + 1];
  const startsWord = before === undefined || isSpace(before) || BEFORE_OPENING.includes(before) || (at === insideFrom && at > 0);
  return startsWord && after !== undefined && !isSpace(after);
}

/** `insideTo`: where the enclosing span's closing marker is, so it can come just after. */
function canClose(line: string, at: number, insideTo: number): boolean {
  const before = line[at - 1];
  const after = line[at + 1];
  const endsWord = after === undefined || isSpace(after) || AFTER_CLOSING.includes(after) || at + 1 === insideTo;
  return before !== undefined && !isSpace(before) && endsWord;
}

/**
 * One line's runs (formatting never carries over a line break). A marker counts where it starts or
 * ends a word, as in Org-mode, so "and/or" or "12/11/2026" stay as typed; one without a partner on
 * the line is just text. Markers can be nested, e.g. "*_both_*". The runs' text adds up to the line.
 * With `details` (long notes' details), "@" and "$" are markers too, for a red and a green highlight.
 */
export function formatLine(line: string, details = false): FormattedRun[] {
  const markers = details ? DETAILS_STYLE_MARKERS : STYLE_MARKERS;
  const runs: FormattedRun[] = [];
  const add = (text: string, styles: TextStyle[], marker = false) => {
    if (text === "") return;
    const last = runs.at(-1);
    if (last && !marker && !last.marker && last.styles.join() === styles.join()) last.text += text;
    else runs.push({ text, styles, marker });
  };
  const parse = (from: number, to: number, styles: TextStyle[]) => {
    let plainFrom = from;
    for (let at = from; at < to; at++) {
      const style = markers[line[at]!];
      if (!style || styles.includes(style) || !canOpen(line, at, from)) continue;
      let close = -1;
      for (let end = at + 2; end < to; end++) {
        if (line[end] === line[at] && canClose(line, end, styles.length > 0 ? to : -1)) {
          close = end;
          break;
        }
      }
      if (close < 0) continue;
      add(line.slice(plainFrom, at), styles);
      const inner = [...styles, style];
      add(line[at]!, inner, true);
      parse(at + 1, close, inner);
      add(line[close]!, inner, true);
      at = close;
      plainFrom = close + 1;
    }
    add(line.slice(plainFrom, to), styles);
  };
  parse(0, line.length, []);
  return runs;
}

/** A piece of text, with the web address it links to when it's a link. */
export interface LinkPart {
  text: string;
  href?: string;
}

/** Where a web address starts: "http://", "https://" or "www.", at the start of a word. */
const LINK_START = /(?<![\w@.\/-])(?:https?:\/\/|www\.)[^\s<>"]+/gi;
/** Punctuation that usually ends the sentence rather than the address, e.g. "see https://a.com." */
const LINK_TRAILING = /[.,;:!?'"*_#-]+$/;

/**
 * Text split into plain parts and web addresses ("https://...", "http://..." or "www..."), whose parts
 * carry the address to open ("www." ones get "https://"). Punctuation ending the sentence is left out
 * of the link, and so is a closing bracket without its opening one, as in "(see https://a.com)".
 * The parts' text adds up to the text.
 */
export function linkParts(text: string): LinkPart[] {
  const parts: LinkPart[] = [];
  let plainFrom = 0;
  for (const match of text.matchAll(LINK_START)) {
    let link = match[0];
    for (;;) {
      const trimmed = link.replace(LINK_TRAILING, "");
      const last = trimmed.at(-1);
      const open = { ")": "(", "]": "[", "}": "{" }[last ?? ""];
      if (open && trimmed.split(open).length <= trimmed.split(last!).length - 1) link = trimmed.slice(0, -1);
      else if (trimmed !== link) link = trimmed;
      else break;
    }
    if (!/^(?:https?:\/\/|www\.)[^/?#]*\w/i.test(link)) continue;
    const at = match.index;
    if (at > plainFrom) parts.push({ text: text.slice(plainFrom, at) });
    parts.push({ text: link, href: /^www\./i.test(link) ? `https://${link}` : link });
    plainFrom = at + link.length;
  }
  if (plainFrom < text.length) parts.push({ text: text.slice(plainFrom) });
  return parts;
}

/**
 * Text with the formatting markers taken out, for places that show it plain (notifications, pills).
 * With `details`, long details' own markers ("@" and "$") are taken out too.
 */
export function withoutMarkers(text: string, details = false): string {
  return text
    .split("\n")
    .map((line) =>
      formatLine(line, details)
        .filter((run) => !run.marker)
        .map((run) => run.text)
        .join(""),
    )
    .join("\n");
}

/** One change in the history (GET /api/history). */
export interface HistoryChange {
  id: number;
  /** ISO 8601, UTC. */
  time: string;
  /** E.g. "Archived \"Buy milk\"". */
  summary: string;
  /** How many notes, categories and tabs it changed. */
  itemCount: number;
  /** For going back: the time of the change gone back to, and how many changes were undone. */
  revertedTo?: string;
  undone?: number;
}

/** A page of the history, newest first; `more` says whether there are older changes. */
export interface HistoryPage {
  changes: HistoryChange[];
  more: boolean;
}

// ---- Tickboxes (long details only) ------------------------------------

/** A tickbox at the start of a line of long details: "[ ]", "[]", "[x]" or "[X]", after any indent. */
export interface Tickbox {
  /** The spaces or tabs before it. */
  indent: string;
  /** The tickbox as typed, e.g. "[ ]". */
  box: string;
  ticked: boolean;
}

/**
 * How the long text box holds a ticked box: "[x]" with a no-break space for the "x". It's exactly
 * as wide as the space in "[ ]", so ticking and unticking there don't move the text after the box. It's
 * only ever in the text box: the details are saved (and shown everywhere else) with "[x]".
 */
export const TICKED_IN_TEXT_BOX = "\u00a0";

const TICKBOX = /^([ \t]*)(\[[ xX\u00a0]?\])/;

/** The tickbox a line starts with, if any. */
/**
 * A separator line in long details: a line of just three or more "-" (a single line) or "=" (a
 * double line), with any spaces or tabs around them. Mixed characters, or anything else on the line,
 * don't count.
 */
export function separatorOf(line: string): "single" | "double" | undefined {
  const match = /^[ \t]*(-{3,}|={3,})[ \t]*$/.exec(line);
  if (!match) return undefined;
  return match[1]!.startsWith("-") ? "single" : "double";
}

export function tickboxOf(line: string): Tickbox | undefined {
  const match = TICKBOX.exec(line);
  if (!match) return undefined;
  const box = match[2]!;
  return { indent: match[1]!, box, ticked: box === "[x]" || box === "[X]" || box === `[${TICKED_IN_TEXT_BOX}]` };
}

/** Changes each line's tickbox "[?]" whose inside is `from` (one character) to have `to` inside. */
function swapTickboxInsides(text: string, from: RegExp, to: string): string {
  return text
    .split("\n")
    .map((line) => {
      const tickbox = tickboxOf(line);
      if (!tickbox || tickbox.box.length !== 3 || !from.test(tickbox.box[1]!)) return line;
      const inside = tickbox.indent.length + 1;
      return line.slice(0, inside) + to + line.slice(inside + 1);
    })
    .join("\n");
}

/**
 * Long details as the text box holds them: ticked boxes with TICKED_IN_TEXT_BOX inside (the same length), and
 * after each image's line a filler line for each further line it's high (see withImageFillers), so with
 * images it's longer: savedOffsetOf finds where a place in it is in the saved text.
 */
export function detailsForTextBox(text: string): string {
  return withImageFillers(swapTickboxInsides(text, /^[xX]$/, TICKED_IN_TEXT_BOX));
}

/** The text box's text as it's saved: ticked boxes back to "[x]", and images' filler lines taken out. */
export function detailsFromTextBox(text: string): string {
  return withoutImageFillers(swapTickboxInsides(text, new RegExp(`^${TICKED_IN_TEXT_BOX}$`), "x"));
}

/**
 * Long text details with `addition` put at the end, starting on a line of its own: after a line break
 * if the details don't already end with one (nothing is added before it when the details are empty).
 */
export function appendOnNewLine(details: string, addition: string): string {
  if (details === "" || details.endsWith("\n")) return details + addition;
  return `${details}\n${addition}`;
}

/** A change to make to some text: replace [from, to) with `insert`. */
export interface TextEdit {
  from: number;
  to: number;
  insert: string;
}

const lineStartOf = (text: string, lineIndex: number) => {
  let start = 0;
  for (let index = 0; index < lineIndex; index++) start = text.indexOf("\n", start) + 1;
  return start;
};

/**
 * Ticking or unticking line `lineIndex`'s tickbox: "[ ]" and "[]" become "[x]", "[x]" and "[X]" become
 * "[ ]". `ticked` is what goes in a box being ticked: TICKED_IN_TEXT_BOX for the text box's text.
 */
export function tickboxToggle(text: string, lineIndex: number, ticked = "x"): TextEdit | undefined {
  const lineStart = lineStartOf(text, lineIndex);
  const end = text.indexOf("\n", lineStart);
  const tickbox = tickboxOf(text.slice(lineStart, end < 0 ? undefined : end));
  if (!tickbox) return undefined;
  const inside = lineStart + tickbox.indent.length + 1;
  if (tickbox.box === "[]") return { from: inside, to: inside, insert: ticked };
  return { from: inside, to: inside + 1, insert: tickbox.ticked ? " " : ticked };
}

/**
 * The spaces a just-typed tickbox needs once text is typed after it, on the line starting at `lineStart`:
 * "[]Hello" and "[] Hello" become "[ ] Hello", and "[x]Done" becomes "[x] Done". Undefined if it needs none.
 */
export function tickboxSpacing(text: string, lineStart: number): TextEdit | undefined {
  const line = text.slice(lineStart).split("\n", 1)[0]!;
  const empty = /^([ \t]*)\[\] ?(?=\S)/.exec(line);
  if (empty) {
    const inside = lineStart + empty[1]!.length + 1;
    return { from: inside, to: lineStart + empty[0].length, insert: " ] " };
  }
  const filled = /^[ \t]*\[[ xX\u00a0]\](?=\S)/.exec(line);
  if (filled) {
    const after = lineStart + filled[0].length;
    return { from: after, to: after, insert: " " };
  }
  return undefined;
}
