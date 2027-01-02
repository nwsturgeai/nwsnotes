import { mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  imageIdsOf,
  CLIENT_ID_MAX_LENGTH,
  detailsPagesOf,
  isAllDayTime,
  isAncestor,
  isLifetimeTag,
  isLongForm,
  isStylusNote,
  lifetimeOf,
  binExpired,
  newExpired,
  withBinnedTime,
  LIFETIME_ACTIVE,
  LIFETIME_ARCHIVED,
  LIFETIME_BIN,
  lifetimeCategoryWith,
  LIFETIME_CHANGES,
  LIFETIME_NEW,
  LIFETIME_WAITING,
  mergeNoteOrders,
  sameTags,
  filtersWithoutTags,
  parentForTabMove,
  tagsForTabMove,
  tagsForSharedNoteTabMove,
  validateCategory,
  validateNoteTab,
  validateMenuTab,
  isFilterTab,
  isMenuTab,
  validateTab,
  validateTagIds,
  validateTemplate,
  readTemplate,
  isWhiteboardLabelId,
  isWhiteboardRectId,
  validateWhiteboardLabel,
  validateWhiteboardRect,
  validateWhiteboardPlace,
  type BulkTagsRequest,
  type Category,
  type CategoryRequest,
  type LifetimeChange,
  type Note,
  type NotesData,
  type NoteDetails,
  type NoteTitle,
  type AllTabRequest,
  type SharedNoteTags,
  type Tab,
  type TabPlacement,
  type Template,
  type WhiteboardLabel,
  type WhiteboardRect,
  type WhiteboardNote,
  withoutMarkers,
  NOTE_CHANGED_ELSEWHERE,
  NOTE_CHANGED_STATUS,
  isLiveLifetime,
  lifetimeChoiceProblem,
  takesLifetimeChoice,
  validateLifetimeStates,
  withPortableLifetime,
  type Tag,
} from "@nwsnotes/shared";
import { actingUser } from "./context.js";
import { databaseUnreachable, type Db } from "./db.js";
import { RequestError } from "./errors.js";
import { imagesForBackup, restoreImages } from "./images.js";
import {
  emptyNotebook,
  idList,
  changesById,
  idsOfOtherUsers,
  itemsBefore,
  itemsTouchedAfter,
  listChanges,
  NOTE_ORDER_ID,
  readOrder,
  readSharedNoteTags,
  readLifetimeStates,
  loadSnapshot,
  markSetUp,
  nextNoteId,
  nextTagIds,
  oldTabOrders,
  revertedSnapshot,
  syncIdSequences,
  nextCategoryId,
  formerTagIds,
  withoutNoteOrder,
  writeChange,
  changeWriter,
  type ChangeRecord,
  type ChangeSummary,
  type Snapshot,
} from "./persist.js";

export { RequestError };

/** The daily backup files' names. */
export const DAILY_BACKUP_PATTERN = /^notes-\d{4}-\d{2}-\d{2}\.json$/;

/**
 * Contents of each save-file. Version 3 added `whiteboards`, version 4 `whiteboardLabels`, version 5 `images`,
 * version 6 `whiteboardRects`, version 7 `sharedNoteTags`, version 8 `templates`, and version 9 `lifetimeStates`; older
 * files are read the same way, without them.
 */
interface SaveFile {
  version: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  savedDateTime: string;
  notes: Note[];
  /** User categories only; the built-in Lifetime category isn't stored. */
  categories: Category[];
  /** Missing in files saved before tabs existed. */
  tabs?: Tab[];
  /**
   * Files saved before note ids were unique across all users: the highest note id that notebook had given.
   * Ignored now (ids come from the database's sequence), and no longer written.
   */
  lastNoteId?: number;
  /** Where the built-in "All" tab shows. Missing in older files (and then "top"). */
  allTabPlacement?: TabPlacement;
  /** Whether the "All" tab shows child notes under their parents. Missing in older files (and then off). */
  allTabHierarchy?: boolean;
  /** The shared order of the notes. Missing in older files, where each tab had its own (then made from those). */
  noteOrder?: number[];
  /** The notes placed on whiteboard tabs. Missing in version 2 files (then none). */
  whiteboards?: WhiteboardNote[];
  /** The text labels on whiteboard tabs. Missing before version 4 (then none). */
  whiteboardLabels?: WhiteboardLabel[];
  /** The rectangles on whiteboard tabs. Missing before version 6 (then none). */
  whiteboardRects?: WhiteboardRect[];
  /** The images pasted into the notes' typed details, as base64 JPEGs by id. Missing before version 5 (then none). */
  images?: Record<string, string>;
  /** The user's own tags on other users' notes shared with them. Missing before version 7 (then none). */
  sharedNoteTags?: SharedNoteTags[];
  /** The notebook's templates. Missing before version 8 (then none). */
  templates?: Template[];
  /** The notebook's custom Active states. Missing before version 9 (then none). */
  lifetimeStates?: Tag[];
}

/** The data the store keeps and saves. */

/** A note's tags with any Lifetime tag removed (the server decides a note's Lifetime). */
function withoutLifetime(rawTagIds: unknown): unknown {
  return Array.isArray(rawTagIds) ? rawTagIds.filter((id) => typeof id !== "number" || !isLifetimeTag(id)) : rawTagIds;
}

/** A note with its Lifetime tag replaced. */
function withLifetime(note: Note, lifetime: number): Note["tagIds"] {
  return [...note.tagIds.filter((id) => !isLifetimeTag(id)), lifetime];
}

/** Save-files written before tags existed. */
interface SaveFileV1 {
  version: 1;
  savedDateTime: string;
  notes: Omit<Note, "tagIds">[];
}


/** `items` in the order of `raw.ids`, which must list every item's id exactly once. */
function inOrder<T extends { id: number }>(raw: unknown, items: T[], kind: string): T[] {
  const ids = (raw as { ids?: unknown } | undefined)?.ids;
  if (!Array.isArray(ids) || !ids.every((id) => Number.isInteger(id))) {
    throw new RequestError(400, `"ids" must be a list of ${kind} ids.`);
  }
  const ordered = (ids as number[]).map((id) => items.find((item) => item.id === id));
  if (ordered.length !== items.length || new Set(ids).size !== ids.length || ordered.some((item) => !item)) {
    throw new RequestError(400, `"ids" must list every ${kind} exactly once.`);
  }
  return ordered as T[];
}


/** A reminder is sent this late at most (e.g. when the server was down as the note fell due). */
const REMINDER_LATEST_MS = 24 * 60 * 60 * 1000;


/** A due date's options: no reminder, and a Waiting note going back to Active when it's due. */
interface DueOptions {
  noReminder?: boolean;
  returnWhenDue?: boolean;
}

/** A note's due-date options as they are, to keep them. */
const dueOptionsOf = (note: Note): DueOptions => ({ noReminder: note.noReminder === true, returnWhenDue: note.returnWhenDue === true });

/**
 * A note's due date, its options, and their records after an add or edit. An unchanged due date keeps its
 * records; a due date that's already past counts as reminded (and returned), since it didn't just pass. So
 * does one whose reminder (or return) is turned on after it passed: neither happens late.
 */
function dueDateFields(
  dueDateTime: string | undefined,
  existing: Note | undefined,
  now: Date,
  allDay = existing?.allDay === true,
  { noReminder = false, returnWhenDue = false }: DueOptions = {},
): Partial<Note> {
  if (dueDateTime === undefined) return {};
  const past = Date.parse(dueDateTime) <= now.getTime();
  const sameDue = existing?.dueDateTime === dueDateTime;
  const reminderTurnedOn = existing?.noReminder === true && !noReminder;
  const reminderSentFor = sameDue && !reminderTurnedOn ? existing.reminderSentFor : past ? dueDateTime : undefined;
  const returnedFor = !returnWhenDue ? undefined : sameDue && existing.returnWhenDue ? existing.returnedFor : past ? dueDateTime : undefined;
  // An all-day note (from Google Calendar) stays all-day only while it's due at the all-day time.
  return {
    dueDateTime,
    ...(noReminder && { noReminder: true as const }),
    ...(returnWhenDue && { returnWhenDue: true as const }),
    ...(reminderSentFor !== undefined && { reminderSentFor }),
    ...(returnedFor !== undefined && { returnedFor }),
    ...(allDay && isAllDayTime(dueDateTime) && { allDay: true as const }),
  };
}

/**
 * Where a change came from, for the History: texted in, said to Alexa, from Google Calendar, or sent by one
 * of the person's own apps with an API token (`app`: the token's name).
 */
export type ChangeSource = "sms" | "alexa" | "calendar" | { app: string };
const SOURCE_SUFFIX: Record<Exclude<ChangeSource, object>, string> = { sms: " by text message", alexa: " by Alexa", calendar: " from Google Calendar" };
const sourceSuffix = (source: ChangeSource | undefined) =>
  source === undefined ? "" : typeof source === "object" ? ` from "${source.app}"` : SOURCE_SUFFIX[source];

/** What a change from Google Calendar does to a note (see calendarUpdate). */
export interface CalendarChange {
  titleText?: string;
  /** Typed details: a regular note given them becomes a long note. */
  detailsText?: string;
  /** A new due date, or null to clear it. */
  dueDateTime?: string | null;
  allDay?: boolean;
  /** The note's user tags (without Lifetime). */
  tagIds?: number[];
  /** Moved to the Bin (the event was deleted). */
  toBin?: boolean;
}

/** A time the page sent for something done offline, if it's valid and not after `now`; otherwise undefined. */
function offlineTime(raw: unknown, now: Date): string | undefined {
  const ms = typeof raw === "string" ? Date.parse(raw) : NaN;
  // NaN (none sent, or invalid) fails the comparison.
  return ms <= now.getTime() ? new Date(ms).toISOString() : undefined;
}

/** How long the history is kept. */
export const HISTORY_DAYS = 30;

/** A note as history summaries name it: its title in quotes (shortened), or "a handwritten note". */
export function label(note: Note): string {
  if (note.titleText === undefined) return "a handwritten note";
  const title = withoutMarkers(note.titleText);
  return `"${title.length > 40 ? `${title.slice(0, 39)}…` : title}"`;
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** How each Lifetime change is described in the history. */
const LIFETIME_SUMMARIES: Record<LifetimeChange, (note: string) => string> = {
  Active: (note) => `Reinstated ${note}`,
  Waiting: (note) => `Set ${note} to Waiting`,
  Archived: (note) => `Archived ${note}`,
  Bin: (note) => `Moved ${note} to the bin`,
};

/** "2026-10-24T09:40:12.345Z" -> "notes-2026-10-24T09-40-12-345Z.json" */
function fileNameFor(date: Date): string {
  return `notes-${date.toISOString().replace(/[:.]/g, "-")}.json`;
}

/** A save-file's contents, as the store reads them. */
type ParsedSaveFile = Required<Omit<SaveFile, "lastNoteId">>;

/** A save-file's whiteboard rows, keeping only well-formed ones (once each). */
function readWhiteboards(raw: unknown): WhiteboardNote[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const rows: WhiteboardNote[] = [];
  for (const entry of raw as unknown[]) {
    const row = (typeof entry === "object" && entry !== null ? entry : {}) as Partial<Record<keyof WhiteboardNote, unknown>>;
    const { tabId, noteId } = row;
    const place = validateWhiteboardPlace(row);
    if (!Number.isInteger(tabId) || !Number.isInteger(noteId) || !place.ok || seen.has(`${String(tabId)}:${String(noteId)}`)) continue;
    seen.add(`${String(tabId)}:${String(noteId)}`);
    rows.push({ tabId: tabId as number, noteId: noteId as number, ...place.place });
  }
  return rows;
}

/** A save-file's whiteboard labels, keeping only well-formed ones (once each). */
function readWhiteboardLabels(raw: unknown): WhiteboardLabel[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const labels: WhiteboardLabel[] = [];
  for (const entry of raw as unknown[]) {
    const row = (typeof entry === "object" && entry !== null ? entry : {}) as Partial<Record<keyof WhiteboardLabel, unknown>>;
    const { tabId, id } = row;
    const check = validateWhiteboardLabel(row);
    if (!Number.isInteger(tabId) || !isWhiteboardLabelId(id) || !check.ok || seen.has(id)) continue;
    seen.add(id);
    labels.push({ tabId: tabId as number, id, ...check.label });
  }
  return labels;
}

/** A save-file's own tags on shared notes, keeping only well-formed ones (once each note). */
function readSharedNoteTagsList(raw: unknown): SharedNoteTags[] {
  if (!Array.isArray(raw)) return [];
  const rows = new Map<number, SharedNoteTags>();
  for (const entry of raw as unknown[]) {
    const row = readSharedNoteTags(entry);
    if (row && !rows.has(row.noteId)) rows.set(row.noteId, row);
  }
  return [...rows.values()].sort((a, b) => a.noteId - b.noteId);
}

/** A save-file's whiteboard rectangles, keeping only well-formed ones (once each). */
function readWhiteboardRects(raw: unknown): WhiteboardRect[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const rects: WhiteboardRect[] = [];
  for (const entry of raw as unknown[]) {
    const row = (typeof entry === "object" && entry !== null ? entry : {}) as Partial<Record<keyof WhiteboardRect, unknown>>;
    const { tabId, id } = row;
    const check = validateWhiteboardRect(row);
    if (!Number.isInteger(tabId) || !isWhiteboardRectId(id) || !check.ok || seen.has(id.toLowerCase())) continue;
    seen.add(id.toLowerCase());
    rects.push({ tabId: tabId as number, id: id.toLowerCase(), ...check.rect });
  }
  return rects;
}

/** Reads a save-file of any version as the current version. */
function parseSaveFile(name: string, text: string): ParsedSaveFile {
  const content = JSON.parse(text) as SaveFile | SaveFileV1;
  if (!Array.isArray(content.notes)) {
    throw new Error(`Save-file ${name} has no "notes" list.`);
  }
  if (content.version === 1) {
    return {
      version: 9,
      savedDateTime: content.savedDateTime,
      notes: content.notes.map((note) => ({ ...note, tagIds: [] })),
      categories: [],
      tabs: [],
      allTabPlacement: "top",
      allTabHierarchy: false,
      noteOrder: [],
      whiteboards: [],
      whiteboardLabels: [],
      whiteboardRects: [],
      images: {},
      sharedNoteTags: [],
      templates: [],
      lifetimeStates: [],
    };
  }
  if (![2, 3, 4, 5, 6, 7, 8, 9].includes(content.version) || !Array.isArray(content.categories)) {
    throw new Error(`Save-file ${name} has an unknown format (version ${String((content as { version?: unknown }).version)}).`);
  }
  // Files saved before tabs existed have no "tabs" list.
  const tabs = Array.isArray(content.tabs) ? content.tabs : [];
  const ids = new Set(content.notes.map((n) => n.id));
  const { lastNoteId: _ignored, ...rest } = content;
  return {
    ...rest,
    tabs: tabs.map(withoutNoteOrder),
    // Files from before the order was shared have the tabs' own orders instead: one is made from them.
    noteOrder: (Array.isArray(content.noteOrder)
      ? [...new Set(content.noteOrder.filter((id) => Number.isInteger(id)))]
      : mergeNoteOrders(oldTabOrders(tabs))
    ).filter((id) => ids.has(id)),
    allTabPlacement: content.allTabPlacement === "left" ? "left" : "top",
    allTabHierarchy: content.allTabHierarchy === true,
    whiteboards: readWhiteboards(content.whiteboards),
    whiteboardLabels: readWhiteboardLabels(content.whiteboardLabels),
    whiteboardRects: readWhiteboardRects(content.whiteboardRects),
    sharedNoteTags: readSharedNoteTagsList(content.sharedNoteTags),
    templates: Array.isArray(content.templates) ? content.templates.flatMap((template) => readTemplate(template) ?? []) : [],
    lifetimeStates: readLifetimeStates(content.lifetimeStates),
    // Checked as they're restored (see restoreImages).
    images: typeof content.images === "object" && content.images !== null ? content.images : {},
  };
}

/** A save-file's contents as the store's data, with notes from before Lifetime and tag-change times brought up to date. */
function snapshotOf(content: ParsedSaveFile): Snapshot {
  return {
    // Notes saved before Lifetime existed become Active, and notes saved before tag-change times
    // existed get their created time.
    notes: content.notes.map((note) => ({
      ...note,
      tagIds: note.tagIds.some(isLifetimeTag) ? note.tagIds : [...note.tagIds, LIFETIME_ACTIVE],
      tagsChangedDateTime: note.tagsChangedDateTime ?? note.createdDateTime,
    })),
    categories: content.categories,
    tabs: content.tabs,
    allTabPlacement: content.allTabPlacement,
    allTabHierarchy: content.allTabHierarchy === true,
    noteOrder: content.noteOrder,
    whiteboards: content.whiteboards,
    whiteboardLabels: content.whiteboardLabels,
    whiteboardRects: content.whiteboardRects,
    sharedNoteTags: content.sharedNoteTags,
    templates: content.templates,
    lifetimeStates: content.lifetimeStates,
  };
}


/** An empty notebook. */
const EMPTY: Snapshot = {
  notes: [],
  categories: [],
  tabs: [],
  allTabPlacement: "top",
  allTabHierarchy: false,
  noteOrder: [],
  whiteboards: [],
  whiteboardLabels: [],
  whiteboardRects: [],
  sharedNoteTags: [],
  templates: [],
  lifetimeStates: [],
};

/** Every tag id in the categories. */
function tagIdsOf(categories: Category[]): number[] {
  return categories.flatMap((category) => category.tags.map((tag) => tag.id));
}

/** Options for saving a change. */
interface SaveOptions {
  /** How the change is described in the history; without it, the change isn't in the history. */
  record?: ChangeRecord;
  /** Set when this is an update of that long note: repeated autosaves join one change (see save()). */
  longFormUpdateId?: number;
  /** Not checked against the rules for notes away from their creator's notebook (going back in the History, or moving a note). */
  skipAwayCheck?: boolean;
  /** A note moving out of this notebook: its whiteboard rows are kept (it's still seen there, as a shared note). */
  movedOut?: number;
}

/** A change about to be saved, worked out by planSave and written by writeChange (or, for a move, changeWriter). */
interface SavePlan {
  before: Snapshot;
  after: Snapshot;
  options: SaveOptions;
  join: number | undefined;
  baseSummary: string | undefined;
  actingId: number;
  onlyWhiteboards: boolean;
  onlyOwnTags: boolean;
}

/** How a note moves between notebooks (see NoteStore.transferNote), worked out from the note as it is when the move is made. */
export interface TransferPlan {
  /** The note as it goes into the other notebook. */
  note: Note;
  /** Each notebook's own tags on shared notes afterwards. */
  fromSharedNoteTags: SharedNoteTags[];
  toSharedNoteTags: SharedNoteTags[];
  /** The History summaries, in the notebook it leaves and the one it goes to. */
  fromSummary: string;
  toSummary: string;
  /** The limits of the notebook it goes to, if they apply, and what to say when it's full. */
  noteLimit?: number;
  stylusNoteLimit?: number;
  fullMessage?: string;
}

/**
 * One user's notebook: keeps all their notes, categories and tabs in memory, and saves each change to the
 * database (Supabase's Postgres, or PGlite in development and the tests) with its history, so earlier
 * states can be gone back to. Every user has their own, with its own queue of changes (see notebooks.ts).
 */
export class NoteStore {
  private notes: Note[] = [];
  private categories: Category[] = [];
  private tabs: Tab[] = [];
  /** Where the built-in "All" tab shows. */
  private allTabPlacement: TabPlacement = "top";
  /** Whether the built-in "All" tab shows child notes under their parents. */
  private allTabHierarchy = false;
  /** The shared order of the notes, for every tab. */
  private noteOrder: number[] = [];
  /** The notes placed on whiteboard tabs (not in the History). */
  private whiteboards: WhiteboardNote[] = [];
  /** The text labels on whiteboard tabs (not in the History). */
  private whiteboardLabels: WhiteboardLabel[] = [];
  /** The rectangles on whiteboard tabs (not in the History). */
  private whiteboardRects: WhiteboardRect[] = [];
  /** The user's own tags on other users' notes shared with them. */
  private sharedNoteTags: SharedNoteTags[] = [];
  /** The notebook's templates, in the order they were made (see Specs/templates.md). */
  private templates: Template[] = [];
  /** The notebook's custom Active states (see Specs/lifetime.md, "Custom Active states"). */
  private lifetimeStates: Tag[] = [];
  private lastSaveMs = 0;
  /** False until the data has been loaded from the database; until then the API answers 503. */
  private ready = false;
  /**
   * Set when the latest change was an update of this long note: the next autosave of the same note
   * joins that change. Anything else (creating it, other changes, a restart) clears it.
   */
  private lastLongFormUpdate: { noteId: number; changeId: number; userId: number } | undefined;
  /** Changes run one at a time, in order. */
  private queue: Promise<unknown> = Promise.resolve();
  /** Called after each change is saved (Notebooks uses it to tell the pages of users this notebook shares tags with). */
  onSaved?: () => void;
  /**
   * Checks a change to the tags of a note that's away from its creator's notebook, throwing if it breaks the rules (see
   * Specs/sharing.md, "Which shared tags a moved note can have"). Set by Sharing.
   */
  awayCheck?: (before: Note, after: Note, categories: readonly Category[]) => Promise<void>;
  /** The creator whose notebook a note is away from (undefined if it's in its creator's). Set by Sharing. */
  homeOf?: (note: Note) => number | undefined;
  /** Called with how the notebook was and is, as each change is saved (the change log: see changeFeed.ts). */
  onCommitted?: (before: Snapshot, after: Snapshot) => void;
  /** Called when the notebook, already in use, is loaded again or replaced wholesale (the tests' reload and reset). */
  onReset?: () => void;

  constructor(
    private readonly db: Db,
    readonly userId: number,
  ) {}

  /** Loads the notebook from the database (setting it up the first time). */
  async load(): Promise<void> {
    // Loaded again while in use: what pages were sent may differ from what's loaded now.
    if (this.ready) this.onReset?.();
    const loaded = await loadSnapshot(this.db, this.userId);
    if (loaded) {
      // Data from before the order was shared: the order made from the tabs' own is saved (not in the history).
      if (loaded.stored) {
        await writeChange(this.db, this.userId, loaded.stored, loaded.snapshot, this.nextSaveTime(), undefined);
        console.log(`Made user ${this.userId}'s shared note order from the tabs' own orders.`);
      }
      this.apply(loaded.snapshot);
      console.log(
        `Loaded user ${this.userId}'s ${this.notes.length} notes, ${this.categories.length} categories and ${this.tabs.length} tabs from the database.`,
      );
    } else {
      // A new notebook: marks it as set up, so later starts load it.
      await this.db.transaction((query) => markSetUp(query, this.userId));
      this.apply(EMPTY);
      console.log(`User ${this.userId} has no notes yet.`);
    }
    this.ready = true;
  }

  private snapshot(): Snapshot {
    return {
      notes: this.notes,
      categories: this.categories,
      tabs: this.tabs,
      allTabPlacement: this.allTabPlacement,
      allTabHierarchy: this.allTabHierarchy,
      noteOrder: this.noteOrder,
      whiteboards: this.whiteboards,
      whiteboardLabels: this.whiteboardLabels,
      whiteboardRects: this.whiteboardRects,
      sharedNoteTags: this.sharedNoteTags,
      templates: this.templates,
      lifetimeStates: this.lifetimeStates,
    };
  }

  private apply(snapshot: Snapshot) {
    this.notes = snapshot.notes;
    this.categories = snapshot.categories;
    this.tabs = snapshot.tabs;
    this.allTabPlacement = snapshot.allTabPlacement;
    this.allTabHierarchy = snapshot.allTabHierarchy;
    this.noteOrder = snapshot.noteOrder;
    this.whiteboards = snapshot.whiteboards;
    this.whiteboardLabels = snapshot.whiteboardLabels;
    this.whiteboardRects = snapshot.whiteboardRects;
    this.sharedNoteTags = snapshot.sharedNoteTags;
    this.templates = snapshot.templates;
    this.lifetimeStates = snapshot.lifetimeStates;
  }

  getAll(): NotesData {
    if (!this.ready) throw databaseUnreachable();
    return {
      notes: this.notes,
      categories: this.allCategories(),
      tabs: this.tabs,
      allTabPlacement: this.allTabPlacement,
      allTabHierarchy: this.allTabHierarchy,
      noteOrder: this.noteOrder,
      whiteboards: this.whiteboards,
      whiteboardLabels: this.whiteboardLabels,
      whiteboardRects: this.whiteboardRects,
      templates: this.templates,
    };
  }

  /** User categories plus the built-in Lifetime category with the notebook's custom Active states (which tabs can filter on). */
  private allCategories(): Category[] {
    return [...this.categories, this.lifetimeCategory()];
  }

  /** The Lifetime category as this notebook has it: with its custom Active states. */
  lifetimeCategory(): Category {
    return lifetimeCategoryWith(this.lifetimeStates);
  }

  /** Everything, in the save-file format (version 9), images included: for "Download backup" and the daily backup files. */
  async backup(now = new Date()): Promise<{ name: string; content: string }> {
    if (!this.ready) throw databaseUnreachable();
    const notes = this.notes;
    const images = await imagesForBackup(this.db, this.userId, [...new Set(notes.flatMap((note) => imageIdsOf(note.detailsText)))]);
    const content: SaveFile = {
      version: 9,
      savedDateTime: now.toISOString(),
      notes: this.notes,
      categories: this.categories,
      tabs: this.tabs,
      allTabPlacement: this.allTabPlacement,
      allTabHierarchy: this.allTabHierarchy,
      noteOrder: this.noteOrder,
      whiteboards: this.whiteboards,
      whiteboardLabels: this.whiteboardLabels,
      whiteboardRects: this.whiteboardRects,
      images,
      sharedNoteTags: this.sharedNoteTags,
      templates: this.templates,
      lifetimeStates: this.lifetimeStates,
    };
    return { name: fileNameFor(now), content: JSON.stringify(content, null, 2) };
  }

  /** The history: the newest changes (older than `before`, a change id, if given), newest first. */
  history(rawBefore: unknown, rawLimit: unknown): Promise<{ changes: ChangeSummary[]; more: boolean }> {
    if (!this.ready) throw databaseUnreachable();
    const before = rawBefore === undefined ? undefined : Number(rawBefore);
    if (before !== undefined && !Number.isInteger(before)) throw new RequestError(400, '"before" must be a change id.');
    const limit = rawLimit === undefined ? 50 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new RequestError(400, '"limit" must be from 1 to 200.');
    return listChanges(this.db, this.userId, before, limit);
  }

  /** Goes back to how everything was just after change `toChangeId`. Returns how many changes were undone. */
  revert(raw: unknown): Promise<{ undone: number }> {
    return this.enqueue(async () => {
      const toChangeId = (raw as { toChangeId?: unknown } | undefined)?.toChangeId;
      if (!Number.isInteger(toChangeId)) throw new RequestError(400, '"toChangeId" must be a change id.');
      const result = await revertedSnapshot(this.db, this.userId, toChangeId as number, this.snapshot());
      if (!result) throw new RequestError(404, `There is no change ${String(toChangeId)} in the history (it may be over ${HISTORY_DAYS} days old).`);
      if (result.undone === 0) throw new RequestError(400, "That's the latest change, so there's nothing to undo.");
      // A reminder already sent for a note's due date isn't sent again because the note came back, nor does a
      // note already returned from Waiting for it return again.
      const current = new Map(this.notes.map((note) => [note.id, note]));
      const notes = result.snapshot.notes.map((before) => {
        let note = before;
        const sent = current.get(note.id)?.reminderSentFor;
        if (sent !== undefined && note.dueDateTime === sent && note.reminderSentFor !== sent) note = { ...note, reminderSentFor: sent };
        const returned = current.get(note.id)?.returnedFor;
        if (returned !== undefined && note.dueDateTime === returned && note.returnedFor !== returned) note = { ...note, returnedFor: returned };
        return note;
      });
      const left = result.leftMoved > 0 ? `; ${plural(result.leftMoved, "note")} moved to or from another notebook since left as ${result.leftMoved === 1 ? "it is" : "they are"}` : "";
      await this.save(this.nextSaveTime(), { ...result.snapshot, notes }, {
        record: {
          summary: `Went back to an earlier change (${plural(result.undone, "change")} undone${left})`,
          revertedTo: result.time,
          undone: result.undone,
        },
        skipAwayCheck: true,
      });
      return { undone: result.undone };
    });
  }

  /**
   * Undo (and Redo) on the notes page: puts back how the notes (and their order) were before these
   * changes, which `actingUserId` made together, as a new change. Refused if a change since has touched
   * the same notes (or, for a change only to the order, the order), or if they changed anything else.
   * `check` (for someone a tag is shared with) is given each note as it is now and as it would be, and
   * throws if they may not make that change. Returns the new change's summary.
   */
  undoChanges(
    changeIds: number[],
    actingUserId: number,
    check?: (notes: { now?: Note; after?: Note }[]) => Promise<void>,
  ): Promise<string> {
    return this.enqueue(async () => {
      const changes = await changesById(this.db, this.userId, changeIds);
      if (changes.length !== changeIds.length) {
        throw new RequestError(404, `That change is no longer in the History (it may be over ${HISTORY_DAYS} days old).`);
      }
      if (changes.some((change) => (change.madeBy ?? this.userId) !== actingUserId)) {
        throw new RequestError(403, "Only the person who made a change can undo it here. Use History instead.");
      }
      const items = await itemsBefore(this.db, changeIds);
      const isOrder = (item: { kind: string; id: number }) => item.kind === "setting" && item.id === NOTE_ORDER_ID;
      if (items.some((item) => item.kind !== "note" && item.kind !== "sharedNoteTags" && !isOrder(item))) {
        throw new RequestError(400, "Only changes to notes can be undone here. Use History instead.");
      }
      const onlyOrder = items.every(isOrder);
      const touched = await itemsTouchedAfter(this.db, this.userId, Math.min(...changeIds), changeIds);
      const orderTouched = touched.has(`setting:${NOTE_ORDER_ID}`);
      const changedNotes = items.filter((item) => (item.kind === "note" || item.kind === "sharedNoteTags") && touched.has(`${item.kind}:${item.id}`));
      if (changedNotes.length > 0 || (onlyOrder && orderTouched)) {
        const what = onlyOrder ? "The order of the notes has" : changedNotes.length === 1 && items.length === 1 ? "That note has" : "A note it changed has";
        throw new RequestError(409, `${what} changed since, so it can't be undone here. Use History to go back further.`);
      }

      const current = new Map(this.notes.map((note) => [note.id, note]));
      const notes = new Map(current);
      for (const item of items) {
        if (item.kind !== "note") continue;
        if (item.before === null) notes.delete(item.id);
        else notes.set(item.id, item.before as Note);
      }
      // A reminder already sent for a note's due date isn't sent again because of the undo.
      for (const [id, note] of notes) {
        const sent = current.get(id)?.reminderSentFor;
        if (sent !== undefined && note.dueDateTime === sent && note.reminderSentFor !== sent) notes.set(id, { ...note, reminderSentFor: sent });
      }
      // The user's own tags on notes shared with them, as they were.
      const ownTags = new Map(this.sharedNoteTags.map((row) => [row.noteId, row]));
      for (const item of items) {
        if (item.kind !== "sharedNoteTags") continue;
        const row = readSharedNoteTags(item.before);
        if (row) ownTags.set(item.id, row);
        else ownTags.delete(item.id);
      }
      if (check) {
        const ids = items.filter((item) => item.kind === "note").map((item) => item.id);
        await check(ids.map((id) => ({ now: current.get(id), after: notes.get(id) })));
      }

      // The order: as it was, unless it has changed since; then the current one, with notes that come
      // back put where they were among the others. Notes that go are taken out of it either way.
      const orderItem = items.find(isOrder);
      const beforeOrder = orderItem ? readOrder((orderItem.before as { value: unknown } | null)?.value) : undefined;
      const gone = new Set([...current.keys()].filter((id) => !notes.has(id)));
      const back = new Set([...notes.keys()].filter((id) => !current.has(id)));
      let noteOrder = (beforeOrder && !orderTouched ? beforeOrder : this.noteOrder).filter((id) => !gone.has(id));
      if (beforeOrder && back.size > 0) {
        const placed = new Set(noteOrder);
        noteOrder = mergeNoteOrders([noteOrder, beforeOrder.filter((id) => placed.has(id) || back.has(id))]);
      }

      const summary = changes[0]!.summary;
      const what = summary.replace(/ \(by [^)]*\)$/, "").replace(/^(Undid|Redid): /, "");
      const undid = /^Undid: /.test(summary) ? "Redid" : "Undid";
      const record = `${undid}: ${what}`;
      await this.save(
        this.nextSaveTime(),
        {
          notes: [...notes.values()].sort((a, b) => a.id - b.id),
          noteOrder,
          ...(items.some((item) => item.kind === "sharedNoteTags") && { sharedNoteTags: [...ownTags.values()].sort((a, b) => a.noteId - b.noteId) }),
        },
        { record: { summary: record } },
      );
      return record;
    });
  }

  /**
   * `--restore <file>`: replaces all the notes, categories and tabs with a backup file's, as one change
   * in the history (so it can be undone too).
   */
  restore(name: string, text: string): Promise<number> {
    return this.enqueue(async () => {
      const parsed = parseSaveFile(name, text);
      const content = snapshotOf(parsed);
      // Ids are unique across all users, so a file holding someone else's ids is from another notebook.
      const others = await idsOfOtherUsers(this.db, this.userId, content.notes.map((note) => note.id), tagIdsOf(content.categories));
      if (others.notes.length > 0 || others.tags.length > 0) {
        const which = [
          others.notes.length > 0 && idList("note", others.notes.slice(0, 10)),
          others.tags.length > 0 && idList("tag", others.tags.slice(0, 10)),
        ].filter(Boolean).join(" and ");
        throw new Error(`${name} has ${which}, which belong${others.notes.length + others.tags.length === 1 ? "s" : ""} to another user, so it isn't this user's backup. Nothing was restored.`);
      }
      // The images first, so the notes naming them have them.
      await this.db.transaction((query) => restoreImages(query, this.userId, parsed.images));
      await this.save(this.nextSaveTime(), content, { record: { summary: `Restored from ${name}` } });
      // New ids must come after the restored ones.
      await this.db.transaction((query) => syncIdSequences(query));
      return this.notes.length;
    });
  }

  /** The daily backup: a file in `dir` (the user's own backup folder), keeping the last `kept`. */
  async writeDailyBackup(dir: string, kept: number): Promise<void> {
    await mkdir(dir, { recursive: true });
    const now = new Date();
    await writeFile(path.join(dir, `notes-${now.toISOString().slice(0, 10)}.json`), (await this.backup(now)).content, "utf8");
    const old = (await readdir(dir)).filter((name) => DAILY_BACKUP_PATTERN.test(name)).sort().slice(0, -kept);
    for (const name of old) await unlink(path.join(dir, name));
  }

  /** End-to-end tests only: forgets what's in memory and loads it again from the database, as a restart would. */
  reloadForTests(): Promise<void> {
    return this.enqueue(async () => {
      this.lastLongFormUpdate = undefined;
      await this.load();
    });
  }

  /**
   * Adds a note (title and details already validated) and saves. Resolves once it is on disk.
   * With details it's a long note; with a parent id it's a child of that long note (one in this
   * notebook; long notes can be children too).
   * `created` says whether it was new: an add with a `clientId` the store already has returns that
   * note unchanged (a retried add whose reply was lost). A valid `createdDateTime` that isn't in the
   * future (a note written offline) is kept as its created time, and likewise `tagsChangedDateTime`
   * (its tags changed offline before it was sent); without one, its tags were set when it was created.
   * `dueDateTime` (already validated) is optional, for any kind of note.
   */
  add(
    title: NoteTitle,
    rawTagIds: unknown,
    details: NoteDetails | undefined,
    rawParentId: unknown,
    options: {
      dueDateTime?: string;
      noReminder?: boolean;
      returnWhenDue?: boolean;
      /** "Wait now": the note starts Waiting rather than New. */
      waitNow?: boolean;
      clientId?: unknown;
      createdDateTime?: unknown;
      tagsChangedDateTime?: unknown;
      noteLimit?: number;
      stylusNoteLimit?: number;
      /** "sms": texted in; "calendar": from Google Calendar. The History says so. */
      source?: ChangeSource;
      /** From an all-day event in Google Calendar (kept only while it's due at 20:00). */
      allDay?: boolean;
      /** Set when someone a tag is shared with adds the note: this notebook's owner, for the limits' messages. */
      ownerName?: string;
      /** Who is adding it (the owner, or someone a tag is shared with). */
      createdByUserId?: number;
    } = {},
  ): Promise<{ note: Note; created: boolean }> {
    return this.enqueue(async () => {
      let clientId: string | undefined;
      if (options.clientId !== undefined && options.clientId !== null) {
        if (typeof options.clientId !== "string" || options.clientId === "" || options.clientId.length > CLIENT_ID_MAX_LENGTH) {
          throw new RequestError(400, `"clientId" must be a string of at most ${CLIENT_ID_MAX_LENGTH} characters.`);
        }
        clientId = options.clientId;
        const existing = this.notes.find((n) => n.clientId === clientId);
        if (existing) return { note: existing, created: false };
      }
      // Checked here, in the queue of changes, so two adds at once can't both slip under the limit.
      if (options.noteLimit !== undefined && this.notes.length >= options.noteLimit) {
        throw new RequestError(
          409,
          options.ownerName !== undefined
            ? `${options.ownerName}'s notebook is full, so this note can't be added.`
            : `You've reached your limit of ${options.noteLimit} notes. Empty the Bin to make room, or ask the admin for a higher limit.`,
        );
      }
      if (isStylusNote({ ...title, ...details })) this.checkStylusNoteLimit(options.stylusNoteLimit, options.ownerName);
      const tagIds = validateTagIds(await this.withoutDeletedTags(withoutLifetime(rawTagIds)), this.categories);
      if (!tagIds.ok) throw new RequestError(400, tagIds.error);
      if (details && title.titleText === undefined) {
        throw new RequestError(400, "A long note's title must be typed text.");
      }
      const parentId = rawParentId === undefined || rawParentId === null ? undefined : this.parentFor(rawParentId, undefined, true);

      const now = this.nextSaveTime();
      const timestamp = now.toISOString();
      const createdDateTime = offlineTime(options.createdDateTime, now) ?? timestamp;
      const note: Note = {
        id: await nextNoteId(this.db),
        ...title,
        ...details,
        ...(parentId !== undefined && { parentId }),
        ...dueDateFields(options.dueDateTime, undefined, now, options.allDay === true, options),
        ...(options.createdByUserId !== undefined && { createdByUserId: options.createdByUserId }),
        createdDateTime,
        lastModifiedDateTime: timestamp,
        tagsChangedDateTime: offlineTime(options.tagsChangedDateTime, now) ?? createdDateTime,
        // New notes are always New, unless added with "Wait now".
        tagIds: [...tagIds.value, options.waitNow ? LIFETIME_WAITING : LIFETIME_NEW],
        ...(clientId !== undefined && { clientId }),
      };
      await this.save(now, { notes: [...this.notes, note] }, {
        record: { summary: `Added ${details ? "long note " : ""}${label(note)}${options.waitNow ? " as Waiting" : ""}${sourceSuffix(options.source)}` },
      });
      return { note, created: true };
    });
  }

  /**
   * Refuses a new stylus note when the notebook already has `limit` of them (archived and Bin included).
   * Called in the queue of changes, so two at once can't both slip under it.
   */
  private checkStylusNoteLimit(limit: number | undefined, ownerName?: string): void {
    if (limit === undefined || this.notes.filter(isStylusNote).length < limit) return;
    throw new RequestError(
      409,
      ownerName !== undefined
        ? `${ownerName}'s notebook has no room for more stylus notes, so this one can't be saved.`
        : `You've reached your limit of ${limit} stylus notes. Empty the Bin to make room, or ask the admin for a higher limit.`,
    );
  }

  /**
   * Replaces a note's title (already validated) and tags, then saves. The note keeps its id, its
   * created time (so its place in the list) and its type: typed notes stay typed, handwritten stay handwritten.
   * Sending details for a regular note converts it to a long note ("Convert to long note").
   * If the tags really change, `tagsChangedDateTime` (an offline change's time) or now becomes their
   * changed time. `dueDateTime` (already validated) replaces the note's, so
   * leaving it out clears it; likewise `noReminder` and `returnWhenDue`, so leaving them out turns the reminder
   * on and the return off.
   */
  updateNote(
    id: number,
    title: NoteTitle,
    rawTagIds: unknown,
    details: NoteDetails | undefined,
    options: {
      dueDateTime?: string;
      noReminder?: boolean;
      returnWhenDue?: boolean;
      /** "Wait now": the note is made Waiting in the same change. */
      waitNow?: boolean;
      tagsChangedDateTime?: unknown;
      /** The note's lastModifiedDateTime when the edit started: refused (412) if it has changed since. */
      baseModifiedDateTime?: unknown;
      stylusNoteLimit?: number;
      ownerName?: string;
      /** A long note to make it a child of, or null to take it out of its parent. Left out, it keeps its parent. */
      parentId?: unknown;
      /** Active or one of the notebook's custom Active states (see NewNoteRequest). Left out, the note keeps its Lifetime. */
      lifetime?: unknown;
    } = {},
  ): Promise<Note> {
    return this.enqueue(async () => {
      const existing = this.notes.find((n) => n.id === id);
      if (!existing) throw new RequestError(404, `There is no note with id ${id}.`);
      const base = options.baseModifiedDateTime;
      if (base !== undefined && base !== null) {
        if (typeof base !== "string") throw new RequestError(400, `"baseModifiedDateTime" must be a date and time.`);
        // Checked here, in the queue of changes, so two edits from the same starting point can't both be saved.
        if (base !== existing.lastModifiedDateTime) throw new RequestError(NOTE_CHANGED_STATUS, NOTE_CHANGED_ELSEWHERE);
      }
      const wasHandwritten = existing.titleImage !== undefined;
      if (wasHandwritten !== (title.titleImage !== undefined)) {
        throw new RequestError(
          400,
          wasHandwritten
            ? "This note is handwritten, so it must be updated with a new image, not text."
            : "This note is typed, so it must be updated with new text, not an image.",
        );
      }
      // A long note stays long, with the same kind of details. A regular note sent with
      // details becomes long, if it could have been created as one: a typed title. A child note
      // keeps its parent when it does.
      const longForm = isLongForm(existing);
      if (longForm && details === undefined) {
        throw new RequestError(400, "This is a long note, so it must be updated with its details.");
      }
      if (!longForm && details !== undefined && title.titleText === undefined) {
        throw new RequestError(400, "A long note's title must be typed text.");
      }
      // Left out, the parent stays (even one that's gone); otherwise it's checked if it changes.
      const rawParent = options.parentId;
      const parentId =
        rawParent === undefined
          ? existing.parentId
          : rawParent === null
            ? undefined
            : rawParent === existing.parentId
              ? existing.parentId
              : this.parentFor(rawParent, id);
      if (longForm && details && (existing.detailsImage !== undefined) !== (details.detailsImage !== undefined)) {
        throw new RequestError(
          400,
          existing.detailsImage !== undefined
            ? "This note's details are handwritten, so they must be updated with a new image, not text."
            : "This note's details are typed, so they must be updated with new text, not an image.",
        );
      }
      const tagIds = validateTagIds(await this.withoutDeletedTags(withoutLifetime(rawTagIds)), this.categories);
      if (!tagIds.ok) throw new RequestError(400, tagIds.error);
      // A typed note converted to a long note with handwritten details becomes a stylus note.
      if (!isStylusNote(existing) && isStylusNote({ ...title, ...details })) this.checkStylusNoteLimit(options.stylusNoteLimit, options.ownerName);

      const now = this.nextSaveTime();
      // Editing keeps the note's Lifetime, unless it's made Waiting with "Wait now", or given Active or a custom Active
      // state with the Lifetime dropdown. Only a New, Active or custom note takes that: one that has become Waiting,
      // Archived or Bin since (on another page, or while this edit was offline) keeps its Lifetime.
      if (options.lifetime !== undefined) {
        const problem = lifetimeChoiceProblem(options.lifetime, this.lifetimeStates);
        if (problem) throw new RequestError(400, problem);
      }
      const madeWaiting = options.waitNow === true && lifetimeOf(existing) !== LIFETIME_WAITING;
      const chosen =
        options.lifetime !== undefined && takesLifetimeChoice(lifetimeOf(existing)) ? (options.lifetime as number) : lifetimeOf(existing);
      const newTagIds = [...tagIds.value, madeWaiting ? LIFETIME_WAITING : chosen];
      const note: Note = {
        id,
        ...title,
        ...details,
        ...(parentId !== undefined && { parentId }),
        ...dueDateFields(options.dueDateTime, existing, now, undefined, options),
        ...(existing.createdByUserId !== undefined && { createdByUserId: existing.createdByUserId }),
        createdDateTime: existing.createdDateTime,
        lastModifiedDateTime: now.toISOString(),
        tagsChangedDateTime: this.tagsChangedTime(existing, newTagIds, now, options.tagsChangedDateTime),
        tagIds: newTagIds,
      };
      // Repeated saves of a long note being edited replace each other (see save()).
      const edited = longForm
        ? `Edited long note ${label(note)}`
        : details
          ? `Made ${label(note)} a long note`
          : `Edited ${label(note)}`;
      const sameContent =
        note.titleText === existing.titleText &&
        note.titleImage === existing.titleImage &&
        note.detailsText === existing.detailsText &&
        note.detailsImage === existing.detailsImage &&
        detailsPagesOf(note).join() === detailsPagesOf(existing).join() &&
        note.dueDateTime === existing.dueDateTime &&
        sameTags(note.tagIds, existing.tagIds);
      const reminderChanged = note.dueDateTime !== undefined && (note.noReminder === true) !== (existing.noReminder === true);
      const returnChanged = note.dueDateTime !== undefined && (note.returnWhenDue === true) !== (existing.returnWhenDue === true);
      // Only the parent changed (the Parent pop-up, say): just the move.
      const onlyMoved = sameContent && !reminderChanged && !returnChanged;
      const optionsSummary =
        reminderChanged && returnChanged
          ? `Changed the due date options of ${label(note)}`
          : reminderChanged
            ? `Turned ${note.noReminder ? "off" : "on"} the reminder for ${label(note)}`
            : `Turned ${note.returnWhenDue ? "on" : "off"} returning from Waiting when due for ${label(note)}`;
      const baseSummary =
        parentId === existing.parentId
          ? sameContent && (reminderChanged || returnChanged)
            ? optionsSummary
            : edited
          : onlyMoved
            ? this.moveSummary(label(note), existing.parentId, parentId)
            : `${edited}, and ${this.moveSummary("it", existing.parentId, parentId).replace(/^M|^T/, (first) => first.toLowerCase())}`;
      const summary = madeWaiting ? `${baseSummary}, and made it Waiting` : baseSummary;
      await this.save(now, { notes: this.notes.map((n) => (n.id === id ? note : n)) }, {
        record: { summary },
        // Made Waiting: a change of its own, not joined to the long note's earlier autosaves.
        longFormUpdateId: longForm && !madeWaiting ? id : undefined,
      });
      return note;
    });
  }

  /**
   * Sets a note's due date (already validated), keeping everything else about it, and saves.
   * Used by "Due" texts; the page sets due dates with the rest of the note (updateNote).
   */
  setDueDate(id: number, dueDateTime: string, options: { source?: ChangeSource } = {}): Promise<Note> {
    return this.enqueue(async () => {
      const existing = this.notes.find((n) => n.id === id);
      if (!existing) throw new RequestError(404, `There is no note with id ${id}.`);
      const now = this.nextSaveTime();
      // Always with a reminder, and not returning from Waiting (a text can't set either).
      const { reminderSentFor: _sent, allDay: _allDay, noReminder: _noReminder, returnWhenDue: _return, returnedFor: _returned, ...rest } = existing;
      const note: Note = { ...rest, ...dueDateFields(dueDateTime, existing, now), lastModifiedDateTime: now.toISOString() };
      await this.save(now, { notes: this.notes.map((n) => (n.id === id ? note : n)) }, {
        record: { summary: `Set the due date of ${label(note)}${sourceSuffix(options.source)}` },
      });
      return note;
    });
  }

  /** One note, if the notebook has it (for Google Calendar's sync). */
  noteById(id: number): Note | undefined {
    return this.notes.find((n) => n.id === id);
  }

  /** Every note, and the user categories in their order (for Google Calendar's sync). */
  notesAndCategories(): { notes: readonly Note[]; categories: readonly Category[] } {
    return { notes: this.notes, categories: this.categories };
  }

  /**
   * A change made to a note's event in Google Calendar: any of its title, typed details (a regular
   * typed note becomes long), due date, tags, or moving it to the Bin. In the History, as from
   * Google Calendar. Returns the note, or undefined if it's gone or nothing changed.
   */
  calendarUpdate(id: number, change: CalendarChange): Promise<Note | undefined> {
    return this.enqueue(async () => {
      const existing = this.notes.find((n) => n.id === id);
      if (!existing) return undefined;
      const now = this.nextSaveTime();
      const { reminderSentFor: _sent, allDay: _allDay, dueDateTime: _due, noReminder: _noReminder, returnWhenDue: _return, returnedFor: _returned, ...rest } = existing;
      let note: Note = { ...rest };
      if (change.titleText !== undefined && existing.titleText !== undefined) note.titleText = change.titleText;
      // Only typed notes take typed details: handwritten details stay as they are.
      if (change.detailsText !== undefined && existing.titleText !== undefined && existing.detailsImage === undefined) {
        note.detailsText = change.detailsText;
      }
      const due = change.dueDateTime === undefined ? existing.dueDateTime : (change.dueDateTime ?? undefined);
      // A change in Google never changes the due date's options: they're only changed in nwsnotes.
      note = { ...note, ...dueDateFields(due, existing, now, change.allDay ?? existing.allDay === true, dueOptionsOf(existing)) };
      if (change.tagIds !== undefined) {
        const valid = validateTagIds(change.tagIds.filter((tagId) => !isLifetimeTag(tagId)), this.categories);
        if (valid.ok) note.tagIds = [...valid.value, lifetimeOf(existing)];
      }
      if (change.toBin) note.tagIds = withLifetime(note, LIFETIME_BIN);
      const same = JSON.stringify(note) === JSON.stringify(existing);
      if (same) return undefined;
      note = {
        ...note,
        lastModifiedDateTime: now.toISOString(),
        tagsChangedDateTime: this.tagsChangedTime(existing, note.tagIds, now),
      };
      const what = change.toBin
        ? `Moved ${label(note)} to the Bin`
        : !isLongForm(existing) && isLongForm(note)
          ? `Made ${label(note)} a long note`
          : change.titleText !== undefined && change.titleText !== existing.titleText
            ? `Renamed ${label(existing)} to ${label(note)}`
            : `Changed ${label(note)}`;
      await this.save(now, { notes: this.notes.map((n) => (n.id === id ? note : n)) }, { record: { summary: `${what}${SOURCE_SUFFIX.calendar}` } });
      return note;
    });
  }

  /**
   * Multi-select: adds and removes tags on several notes in one save. Adding a single-select tag
   * removes that category's other tags from the note. Lifetime tags can't be added or removed this way, but with
   * `lifetime` (Active or a custom Active state) every note that's New, Active or custom is given it; the others keep theirs.
   * With `parentId`, every note is also put inside that long note (null: taken out of its parent).
   * Returns the updated notes.
   */
  bulkTags(raw: unknown): Promise<Note[]> {
    return this.enqueue(async () => {
      const body = (raw ?? {}) as Partial<Record<keyof BulkTagsRequest, unknown>>;
      const ids = (value: unknown, name: string): number[] => {
        if (!Array.isArray(value) || !value.every((id) => Number.isInteger(id))) {
          throw new RequestError(400, `"${name}" must be a list of ids.`);
        }
        return [...new Set(value as number[])];
      };
      const noteIds = ids(body.noteIds, "noteIds");
      const add = ids(body.addTagIds ?? [], "addTagIds");
      const remove = ids(body.removeTagIds ?? [], "removeTagIds");
      if (noteIds.length === 0) throw new RequestError(400, "Choose at least one note.");
      const lifetimeChange = body.lifetime !== undefined;
      if (lifetimeChange) {
        const problem = lifetimeChoiceProblem(body.lifetime, this.lifetimeStates);
        if (problem) throw new RequestError(400, problem);
      }
      const missing = noteIds.find((id) => !this.notes.some((n) => n.id === id));
      if (missing !== undefined) throw new RequestError(404, `There is no note with id ${missing}.`);
      // A new parent for them all: checked against each note, so none goes inside itself or a note inside it.
      const parentChange = body.parentId !== undefined;
      const parentId =
        body.parentId === undefined || body.parentId === null ? undefined : noteIds.reduce((id, noteId) => this.parentFor(id, noteId), body.parentId as number);
      // Only user categories' tags: Lifetime isn't among this.categories.
      const categoryOf = (tagId: number) => this.categories.find((c) => c.tags.some((t) => t.id === tagId));
      const unknown = [...add, ...remove].find((id) => !categoryOf(id));
      if (unknown !== undefined) throw new RequestError(400, `Tag ${unknown} doesn't exist or can't be changed this way.`);
      if (add.some((id) => remove.includes(id))) throw new RequestError(400, "A tag can't be both added and removed.");
      for (const category of this.categories) {
        if (!category.multiSelect && add.filter((id) => category.tags.some((t) => t.id === id)).length > 1) {
          throw new RequestError(400, `Only one tag can be chosen from "${category.name}".`);
        }
      }

      const now = this.nextSaveTime();
      const updated: Note[] = [];
      const notes = this.notes.map((note) => {
        if (!noteIds.includes(note.id)) return note;
        let tagIds = note.tagIds.filter((id) => !remove.includes(id));
        for (const tagId of add) {
          const category = categoryOf(tagId)!;
          // A single-select category keeps only the added tag.
          if (!category.multiSelect) tagIds = tagIds.filter((id) => id === tagId || !category.tags.some((t) => t.id === id));
          if (!tagIds.includes(tagId)) tagIds.push(tagId);
        }
        // The Lifetime tag stays last, as everywhere else.
        const lifetime = lifetimeOf(note);
        const newLifetime = lifetimeChange && takesLifetimeChoice(lifetime) ? (body.lifetime as number) : lifetime;
        const newTagIds = [...tagIds.filter((id) => id !== lifetime), newLifetime];
        const kept = parentChange ? withoutParent(note) : note;
        const next: Note = {
          ...kept,
          ...(parentChange && parentId !== undefined && { parentId }),
          lastModifiedDateTime: now.toISOString(),
          tagsChangedDateTime: this.tagsChangedTime(note, newTagIds, now),
          tagIds: newTagIds,
        };
        updated.push(next);
        return next;
      });
      const which = updated.length === 1 ? label(updated[0]!) : plural(updated.length, "note");
      const tagsChanged = add.length > 0 || remove.length > 0 || lifetimeChange;
      const moved = !parentChange
        ? undefined
        : parentId !== undefined
          ? `moved ${tagsChanged ? (updated.length === 1 ? "it" : "them") : which} under ${label(this.notes.find((n) => n.id === parentId)!)}`
          : `took ${tagsChanged ? (updated.length === 1 ? "it" : "them") : which} out of ${updated.length === 1 ? "its parent note" : "their parent notes"}`;
      const summary = !moved
        ? `Changed the tags on ${which}`
        : tagsChanged
          ? `Changed the tags on ${which}, and ${moved}`
          : moved.charAt(0).toUpperCase() + moved.slice(1);
      await this.save(now, { notes }, { record: { summary } });
      return updated;
    });
  }

  /** Archives, reinstates (Active) or bins a note, then saves. `rawTagsChanged`: when it was done offline. */
  setLifetime(id: number, raw: unknown, rawTagsChanged?: unknown): Promise<Note> {
    return this.enqueue(async () => {
      const existing = this.notes.find((n) => n.id === id);
      if (!existing) throw new RequestError(404, `There is no note with id ${id}.`);
      if (typeof raw !== "string" || !(raw in LIFETIME_CHANGES)) {
        throw new RequestError(400, `"lifetime" must be one of ${Object.keys(LIFETIME_CHANGES).join(", ")}.`);
      }
      const now = this.nextSaveTime();
      const tagIds = withLifetime(existing, LIFETIME_CHANGES[raw as LifetimeChange]);
      const note: Note = {
        ...existing,
        lastModifiedDateTime: now.toISOString(),
        tagsChangedDateTime: this.tagsChangedTime(existing, tagIds, now, rawTagsChanged),
        tagIds,
      };
      await this.save(now, { notes: this.notes.map((n) => (n.id === id ? note : n)) }, {
        record: { summary: LIFETIME_SUMMARIES[raw as LifetimeChange](label(note)) },
      });
      // As saved (with the time it went into the Bin, if it did).
      return this.notes.find((n) => n.id === id) ?? note;
    });
  }

  /**
   * Edit-order mode: a note dragged onto tab `toTabId` from `fromTabId` (undefined: "All") gets the tags
   * that put it in that tab and take it out of the one it came from (see `tagsForTabMove`), Lifetime
   * included, in one save. `baseModifiedDateTime`: refused (412) if the note has changed since. With
   * `noteOrder` (dragged between side-by-side columns), the shared order is saved in the same change
   * (`sharedIds` as for `setNoteOrder`).
   */
  moveToTab(id: number, raw: unknown, sharedIds: ReadonlySet<number> = new Set()): Promise<Note> {
    return this.enqueue(async () => {
      const body = (raw ?? {}) as Partial<Record<"toTabId" | "fromTabId" | "baseModifiedDateTime" | "noteOrder" | "parentId", unknown>>;
      const existing = this.notes.find((n) => n.id === id);
      if (!existing) throw new RequestError(404, `There is no note with id ${id}.`);
      const { to, from } = this.tabMoveTabs(body);
      const base = body.baseModifiedDateTime;
      if (base !== undefined && base !== null) {
        if (typeof base !== "string") throw new RequestError(400, `"baseModifiedDateTime" must be a date and time.`);
        if (base !== existing.lastModifiedDateTime) throw new RequestError(NOTE_CHANGED_STATUS, NOTE_CHANGED_ELSEWHERE);
      }
      const move = tagsForTabMove(existing, [...this.categories, this.lifetimeCategory()], to, from);
      if (!move.ok) throw new RequestError(400, move.error);
      const noteOrder = body.noteOrder === undefined || body.noteOrder === null ? undefined : this.validNoteOrder(body.noteOrder, sharedIds);
      // With Show in hierarchy, a new parent too (left out, it keeps its parent).
      const dropParentId =
        body.parentId === undefined || body.parentId === existing.parentId
          ? existing.parentId
          : body.parentId === null
            ? undefined
            : this.parentFor(body.parentId, id);
      // A tab limited to parent notes puts the note inside the first of them, unless it's already under one.
      const parentId = parentForTabMove({ ...existing, parentId: dropParentId }, to, this.notes) ?? dropParentId;
      if (move.changes.length === 0 && parentId === existing.parentId) throw new RequestError(400, `That note is already in "${to.name}".`);
      const now = this.nextSaveTime();
      const note: Note = {
        ...withoutParent(existing),
        ...(parentId !== undefined && { parentId }),
        lastModifiedDateTime: now.toISOString(),
        tagsChangedDateTime: this.tagsChangedTime(existing, move.tagIds, now),
        tagIds: move.tagIds,
      };
      const moved = `Moved ${label(note)} to tab "${to.name}"`;
      await this.save(now, { notes: this.notes.map((n) => (n.id === id ? note : n)), ...(noteOrder && { noteOrder }) }, {
        record: {
          summary:
            parentId === existing.parentId
              ? moved
              : `${moved}, and ${this.moveSummary("it", existing.parentId, parentId).replace(/^M|^T/, (first) => first.toLowerCase())}`,
        },
      });
      return note;
    });
  }

  /** The tabs of a tab move (see `moveToTab`), checked: tabs of this notebook, `to` neither a menu nor a pinned note, nor `from` a pinned note. */
  private tabMoveTabs(body: { toTabId?: unknown; fromTabId?: unknown }): { to: Tab; from: Tab | undefined } {
    const tabOf = (tabId: unknown, name: string) => {
      if (!Number.isInteger(tabId)) throw new RequestError(400, `"${name}" must be a tab id.`);
      const tab = this.tabs.find((t) => t.id === tabId);
      if (!tab) throw new RequestError(404, `There is no tab with id ${String(tabId)}.`);
      return tab;
    };
    const to = tabOf(body.toTabId, "toTabId");
    const from = body.fromTabId === undefined || body.fromTabId === null ? undefined : tabOf(body.fromTabId, "fromTabId");
    if (isMenuTab(to)) throw new RequestError(400, `"${to.name}" is a menu, so notes can't be moved into it.`);
    if (to.noteId !== undefined || from?.noteId !== undefined) {
      throw new RequestError(400, `"${(to.noteId !== undefined ? to : from)!.name}" pins a note and has no tags, so notes can't be moved into or out of it.`);
    }
    return { to, from };
  }

  /**
   * Edit-order mode, for a note shared with the user (`view`, as they see it: its shared tags, their own, then
   * its Lifetime): dragged onto tab `toTabId`, it gets the user's own tags that put it in that tab, as for
   * their own notes (see `moveToTab`), saved in this notebook. Its shared tags and Lifetime can't change: a
   * tab needing other ones is refused (see `tagsForSharedNoteTabMove`), and the shared tags of the tab it came
   * from stay on it. It keeps its parent: a new one is refused with `refusal`. `sharedCategory`: the user's
   * "Shared with me"; `sharedIds`: the notes shared with them.
   * Returns the note's own tags after it.
   */
  moveSharedNoteToTab(
    view: Note,
    raw: unknown,
    sharedCategory: Category | undefined,
    sharedIds: ReadonlySet<number>,
    refusal: string,
    summary: (tabName: string) => string,
  ): Promise<number[]> {
    return this.enqueue(async () => {
      const body = (raw ?? {}) as Partial<Record<"toTabId" | "fromTabId" | "noteOrder" | "parentId", unknown>>;
      const { to, from } = this.tabMoveTabs(body);
      if (body.parentId !== undefined && body.parentId !== (view.parentId ?? null)) throw new RequestError(400, refusal);
      const shared = new Set(sharedCategory?.tags.map((tag) => tag.id) ?? []);
      const move = tagsForSharedNoteTabMove(view, [...this.categories, ...(sharedCategory ? [sharedCategory] : []), this.lifetimeCategory()], to, from);
      if (!move.ok) throw new RequestError(400, move.error);
      const own = move.tagIds.filter((id) => !shared.has(id) && !isLifetimeTag(id));
      const current = this.sharedNoteTags.find((row) => row.noteId === view.id);
      if (sameTags(own, current?.tagIds ?? [])) throw new RequestError(400, `That note is already in "${to.name}".`);
      const valid = validateTagIds(own, this.categories);
      if (!valid.ok) throw new RequestError(400, valid.error);
      const noteOrder = body.noteOrder === undefined || body.noteOrder === null ? undefined : this.validNoteOrder(body.noteOrder, sharedIds);
      const now = this.nextSaveTime();
      const others = this.sharedNoteTags.filter((row) => row.noteId !== view.id);
      const sharedNoteTags = (own.length === 0 ? others : [...others, { noteId: view.id, tagIds: own, tagsChangedDateTime: now.toISOString() }]).sort(
        (a, b) => a.noteId - b.noteId,
      );
      await this.save(now, { sharedNoteTags, ...(noteOrder && { noteOrder }) }, { record: { summary: summary(to.name) } });
      return own;
    });
  }

  /** The Settings "Reset New" button: every New note becomes Active (with `rawNoteIds`, only those). Returns how many changed. */
  resetNew(rawNoteIds?: unknown): Promise<number> {
    return this.changeLifetimes(LIFETIME_NEW, LIFETIME_ACTIVE, rawNoteIds);
  }

  /**
   * The Settings "Archived to Bin" button: every Archived note is moved to the Bin. With `rawNoteIds`
   * (edit-order mode's button), only those notes. Returns how many.
   */
  archivedToBin(rawNoteIds?: unknown): Promise<number> {
    return this.changeLifetimes(LIFETIME_ARCHIVED, LIFETIME_BIN, rawNoteIds);
  }

  /** Edit-order mode's "Waiting → Archive" button: the given notes that are Waiting become Archived. */
  waitingToArchived(rawNoteIds?: unknown): Promise<number> {
    return this.changeLifetimes(LIFETIME_WAITING, LIFETIME_ARCHIVED, rawNoteIds);
  }

  /**
   * Takes tags off notes (`off`: the tags to take off each, by note id), as one change in the History: tags no longer
   * shared with a note's creator, though still with others (see Sharing.reconcileAway).
   */
  takeTagsOff(off: ReadonlyMap<number, readonly number[]>, summary: string): Promise<void> {
    return this.enqueue(async () => {
      const timestamp = this.nextSaveTime();
      let changed = false;
      const notes = this.notes.map((note) => {
        const tags = off.get(note.id);
        if (!tags || !note.tagIds.some((tagId) => tags.includes(tagId))) return note;
        changed = true;
        return { ...note, tagIds: note.tagIds.filter((tagId) => !tags.includes(tagId)), tagsChangedDateTime: timestamp.toISOString() };
      });
      if (changed) await this.save(timestamp, { notes }, { record: { summary } });
    });
  }

  /** Bin notes away from their creator's notebook that Empty Bin (or, with `days`, the daily clearing of the Bin) would reach. */
  awayBinNotes(days?: number, now = new Date()): Note[] {
    return this.notes.filter(
      (n) => lifetimeOf(n) === LIFETIME_BIN && this.homeOf?.(n) !== undefined && (days === undefined || binExpired(n, days, now)),
    );
  }

  /** The Settings "Empty Bin" button: every Bin note is deleted. Returns how many. */
  emptyBin(): Promise<number> {
    return this.enqueue(async () => {
      // A note away from its creator's notebook is never deleted here: it goes back to its creator's Bin (Sharing does that first).
      const kept = this.withoutParents(this.notes.filter((n) => lifetimeOf(n) !== LIFETIME_BIN || this.homeOf?.(n) !== undefined));
      const count = this.notes.length - kept.length;
      if (count > 0) {
        await this.save(this.nextSaveTime(), { notes: kept, noteOrder: this.orderKeepingNotes(kept), ...this.tabsKeepingParents(kept) }, {
          record: { summary: `Emptied the bin (${plural(count, "note")} deleted)` },
        });
      }
      return count;
    });
  }

  /**
   * The daily check of New notes: those created `days` days ago or more become Active, as one change in the
   * History. Returns how many changed.
   */
  newToActive(days: number, now = new Date()): Promise<number> {
    return this.enqueue(async () => {
      const due = new Set(this.notes.filter((n) => newExpired(n, days, now)).map((n) => n.id));
      if (due.size === 0) return 0;
      const saveTime = this.nextSaveTime();
      const timestamp = saveTime.toISOString();
      const notes = this.notes.map((n) =>
        due.has(n.id) ? { ...n, lastModifiedDateTime: timestamp, tagsChangedDateTime: timestamp, tagIds: withLifetime(n, LIFETIME_ACTIVE) } : n,
      );
      await this.save(saveTime, { notes }, {
        record: { summary: `Made ${plural(due.size, "note")} Active after ${plural(days, "day")} as New` },
      });
      return due.size;
    });
  }

  /**
   * The daily clear-out of the Bin: deletes the notes that have been in it for `days` days or more, as one
   * change in the History (so they can be brought back from there). First, any Bin note without the time it
   * went in (binned before the time was kept) is given the time now, so its days start then. Returns how
   * many notes were deleted.
   */
  emptyExpiredBin(days: number, now = new Date()): Promise<number> {
    return this.enqueue(async () => {
      if (this.notes.some((n) => lifetimeOf(n) === LIFETIME_BIN && n.binnedDateTime === undefined)) {
        // save() gives them the time; not a change anyone made, so not in the History.
        await this.save(this.nextSaveTime(), { notes: [...this.notes] });
      }
      const expired = new Set(this.notes.filter((n) => binExpired(n, days, now) && this.homeOf?.(n) === undefined).map((n) => n.id));
      if (expired.size === 0) return 0;
      const kept = this.withoutParents(this.notes.filter((n) => !expired.has(n.id)));
      await this.save(this.nextSaveTime(), { notes: kept, noteOrder: this.orderKeepingNotes(kept), ...this.tabsKeepingParents(kept) }, {
        record: { summary: `Deleted ${plural(expired.size, "note")} from the bin after ${plural(days, "day")}` },
      });
      return expired.size;
    });
  }

  /**
   * After notes are deleted (`kept` are left): `{ tabs }` with the deleted notes taken out of the tabs'
   * parent notes (a tab left with none just loses that rule), or nothing if no tab had them.
   */
  private tabsKeepingParents(kept: readonly Note[]): { tabs?: Tab[] } {
    const ids = new Set(kept.map((n) => n.id));
    const gone = new Set(this.notes.filter((n) => !ids.has(n.id)).map((n) => n.id));
    if (!this.tabs.some((tab) => tab.parents?.some((id) => gone.has(id)))) return {};
    return {
      tabs: this.tabs.map((tab) => {
        if (!tab.parents?.some((id) => gone.has(id))) return tab;
        const { parents, ...rest } = tab;
        const left = parents.filter((id) => !gone.has(id));
        return left.length > 0 ? { ...rest, parents: left } : rest;
      }),
    };
  }

  /** Deletes one note (cancelling a new long note), then saves. Its child notes lose their parent. Tabs lose it as a parent note. */
  deleteNote(id: number): Promise<void> {
    return this.enqueue(async () => {
      const existing = this.notes.find((n) => n.id === id);
      if (!existing) throw new RequestError(404, `There is no note with id ${id}.`);
      const notes = this.withoutParents(this.notes.filter((n) => n.id !== id));
      await this.save(this.nextSaveTime(), { notes, noteOrder: this.orderKeepingNotes(notes), ...this.tabsKeepingParents(notes) }, {
        record: { summary: `Deleted ${label(existing)}` },
      });
    });
  }

  /**
   * A note's tags-changed time after a change to `tagIds`: kept if the tags are the same (in any
   * order), otherwise the offline change's time if one was sent and is valid, or now.
   */
  private tagsChangedTime(existing: Note, tagIds: number[], now: Date, rawTagsChanged?: unknown): string {
    if (sameTags(existing.tagIds, tagIds)) return existing.tagsChangedDateTime;
    return offlineTime(rawTagsChanged, now) ?? now.toISOString();
  }

  /**
   * Notes needing a reminder now: New, Active or Waiting, due at or before `now` (but less than a day
   * ago), not yet reminded for this due date, and not set to have no reminder.
   */
  dueForReminder(now: Date): Note[] {
    return this.notes.filter((note) => {
      if (note.dueDateTime === undefined || note.reminderSentFor === note.dueDateTime || note.noReminder) return false;
      if (!isLiveLifetime(lifetimeOf(note))) return false;
      const late = now.getTime() - Date.parse(note.dueDateTime);
      return late >= 0 && late < REMINDER_LATEST_MS;
    });
  }

  /** Notes whose due date has been reached that go back to Active if Waiting, and haven't been dealt with for it yet. */
  dueToReturn(now: Date): Note[] {
    return this.notes.filter(
      (note) => note.returnWhenDue && note.dueDateTime !== undefined && note.returnedFor !== note.dueDateTime && Date.parse(note.dueDateTime) <= now.getTime(),
    );
  }

  /**
   * Puts these notes back to Active if they're still Waiting, and records that their due date has been
   * dealt with, Waiting or not (so making one Waiting later doesn't send it back). Skips any whose due date
   * or option changed meanwhile. Saves; a note that went back to Active is in the History.
   */
  returnDue(due: Note[]): Promise<Note[]> {
    return this.enqueue(async () => {
      const dueById = new Map(due.map((note) => [note.id, note.dueDateTime]));
      const now = this.nextSaveTime();
      const returned: Note[] = [];
      let changed = false;
      const notes = this.notes.map((note) => {
        if (!note.returnWhenDue || note.dueDateTime === undefined || dueById.get(note.id) !== note.dueDateTime || note.returnedFor === note.dueDateTime) {
          return note;
        }
        changed = true;
        if (lifetimeOf(note) !== LIFETIME_WAITING) return { ...note, returnedFor: note.dueDateTime };
        const tagIds = withLifetime(note, LIFETIME_ACTIVE);
        const back: Note = {
          ...note,
          returnedFor: note.dueDateTime,
          lastModifiedDateTime: now.toISOString(),
          tagsChangedDateTime: this.tagsChangedTime(note, tagIds, now),
          tagIds,
        };
        returned.push(back);
        return back;
      });
      if (!changed) return [];
      const summary =
        returned.length === 1
          ? `${label(returned[0]!)} returned from Waiting, as it was due`
          : returned.length > 1
            ? `${plural(returned.length, "note")} returned from Waiting, as they were due`
            : undefined;
      // Only bookkeeping (no note was Waiting) isn't in the History.
      await this.save(now, { notes }, summary ? { record: { summary } } : undefined);
      return returned;
    });
  }

  /** Records that these notes' reminders were sent, unless their due date has changed meanwhile. Saves. */
  markReminded(sent: Note[]): Promise<void> {
    return this.enqueue(async () => {
      const dueById = new Map(sent.map((note) => [note.id, note.dueDateTime]));
      let changed = false;
      const notes = this.notes.map((note) => {
        if (note.dueDateTime === undefined || dueById.get(note.id) !== note.dueDateTime) return note;
        changed = true;
        return { ...note, reminderSentFor: note.dueDateTime };
      });
      // Bookkeeping rather than a change of yours, so it isn't in the history.
      if (changed) await this.save(this.nextSaveTime(), { notes });
    });
  }

  /**
   * `notes` (what's left after deleting some) with the deleted notes' children taken out of them: they
   * lose their parent. Tidying up, so their modified times stay as they are. Undoing the delete in the
   * History puts the parents back, as it brings back the whole notebook as it was.
   */
  private withoutParents(notes: Note[]): Note[] {
    const ids = new Set(notes.map((n) => n.id));
    return notes.map((note) => {
      if (note.parentId === undefined || ids.has(note.parentId)) return note;
      const { parentId: _gone, ...rest } = note;
      return rest;
    });
  }

  /**
   * The parent a note is being given, checked: a long note in this notebook, and (for an existing
   * note, `childId`) not the note itself or one of its own descendants, which would make a loop.
   */
  private parentFor(rawParentId: unknown, childId?: number, adding = false): number {
    const parent = Number.isInteger(rawParentId) ? this.notes.find((n) => n.id === rawParentId) : undefined;
    if (!parent || !isLongForm(parent)) {
      throw new RequestError(400, `Note ${String(rawParentId)} isn't a long note in this notebook, so it can't be a parent.`);
    }
    if (childId !== undefined && (parent.id === childId || isAncestor(this.notes, childId, parent.id))) {
      throw new RequestError(400, "A note can't be put inside itself or one of its own child notes.");
    }
    // A note away from its creator's notebook must be able to go back whole: nothing goes into it, and (unless it's
    // being added straight into a long note, as someone a tag is shared with can) it goes into no long note.
    if (this.homeOf?.(parent) !== undefined) {
      throw new RequestError(400, `${label(parent)} belongs to someone else, so notes can't be put inside it.`);
    }
    const child = childId === undefined ? undefined : this.notes.find((n) => n.id === childId);
    if (!adding && child && this.homeOf?.(child) !== undefined) {
      throw new RequestError(400, `${label(child)} belongs to someone else, so it can't be put inside a long note.`);
    }
    return parent.id;
  }

  /** How a change of parent is described in the history, e.g. `Moved "Book flights" under "Holiday plans"`. */
  private moveSummary(what: string, from: number | undefined, to: number | undefined): string {
    const name = (id: number | undefined) => {
      const note = id === undefined ? undefined : this.notes.find((n) => n.id === id);
      return note ? label(note) : "its parent note";
    };
    return to !== undefined ? `Moved ${what} under ${name(to)}` : `Took ${what} out of ${name(from)}`;
  }

  /** The note order with deleted notes' ids taken out. */
  private orderKeepingNotes(notes: Note[]): number[] {
    const ids = new Set(notes.map((n) => n.id));
    return this.noteOrder.filter((id) => ids.has(id));
  }

  /**
   * Moves every note with one Lifetime to another in a single save. With `rawNoteIds`, only those notes
   * (any that are missing or no longer have the `from` Lifetime are skipped). Returns how many changed.
   */
  private changeLifetimes(from: number, to: number, rawNoteIds?: unknown): Promise<number> {
    return this.enqueue(async () => {
      let only: Set<number> | undefined;
      if (rawNoteIds !== undefined) {
        if (!Array.isArray(rawNoteIds) || !rawNoteIds.every((id) => Number.isInteger(id))) {
          throw new RequestError(400, '"noteIds" must be a list of ids.');
        }
        only = new Set(rawNoteIds as number[]);
      }
      const changing = (n: Note) => lifetimeOf(n) === from && (only === undefined || only.has(n.id));
      const count = this.notes.filter(changing).length;
      if (count === 0) return 0;
      const now = this.nextSaveTime();
      const timestamp = now.toISOString();
      const notes = this.notes.map((n) =>
        changing(n)
          ? { ...n, lastModifiedDateTime: timestamp, tagsChangedDateTime: timestamp, tagIds: withLifetime(n, to) }
          : n,
      );
      const summary =
        from === LIFETIME_NEW
          ? `Reset New (${plural(count, "note")} made Active)`
          : from === LIFETIME_WAITING
            ? `Waiting to Archived (${plural(count, "note")} archived)`
            : `Archived to Bin (${plural(count, "note")} moved to the bin)`;
      await this.save(now, { notes }, { record: { summary } });
      return count;
    });
  }

  /**
   * Replaces the notebook's custom Active states (see Specs/lifetime.md, "Custom Active states"), then saves, in one change.
   * A deleted state's notes become Active, and it's taken out of every tab's filter (a filter left with no tags is
   * dropped). Like deleting a tag, that's tidying up, so the notes' times stay as they are. Returns the Lifetime category.
   */
  setLifetimeStates(raw: unknown): Promise<Category> {
    return this.enqueue(async () => {
      const check = validateLifetimeStates(raw, this.lifetimeStates);
      if (!check.ok) throw new RequestError(400, check.error);
      const states = check.value;
      if (JSON.stringify(states) === JSON.stringify(this.lifetimeStates)) return this.lifetimeCategory();
      const deleted = this.lifetimeStates.filter((state) => !states.some((kept) => kept.id === state.id));
      const gone = (id: number) => deleted.some((state) => state.id === id);
      let count = 0;
      const notes = this.notes.map((note) => {
        if (!gone(lifetimeOf(note))) return note;
        count++;
        return { ...note, tagIds: withLifetime(note, LIFETIME_ACTIVE) };
      });
      const tabs = this.tabs.map((tab) =>
        tab.categories.some((filter) => [...filter.tagIds, ...(filter.notTagIds ?? [])].some(gone))
          ? { ...tab, categories: filtersWithoutTags(tab.categories, gone) }
          : tab,
      );
      const names = deleted.map((state) => `"${state.name}"`).join(", ");
      const summary =
        deleted.length === 0
          ? "Changed the custom Active states"
          : `Deleted the custom Active ${deleted.length === 1 ? "state" : "states"} ${names}${count > 0 ? ` (${plural(count, "note")} made Active)` : ""}`;
      await this.save(this.nextSaveTime(), { lifetimeStates: states, notes, tabs }, { record: { summary } });
      return this.lifetimeCategory();
    });
  }

  /** Checks and adds a new category, then saves. */
  addCategory(raw: unknown): Promise<Category> {
    return this.enqueue(async () => {
      const check = validateCategory(raw, this.categories);
      if (!check.ok) throw new RequestError(400, check.error);

      const category: Category = {
        // Never a deleted category's id, so nothing kept for that one (on a device, or in the History) applies to this.
        id: await nextCategoryId(this.db),
        name: check.category.name,
        multiSelect: check.category.multiSelect,
        tags: await this.withTagIds(check.category.tags),
      };
      await this.save(this.nextSaveTime(), { categories: [...this.categories, category] }, {
        record: { summary: `Added category "${category.name}"` },
      });
      return category;
    });
  }

  /** Checks and applies changes to a category (renamed tags keep their ids), then saves. */
  updateCategory(id: number, raw: unknown): Promise<Category> {
    return this.enqueue(async () => {
      const existing = this.categories.find((c) => c.id === id);
      if (!existing) throw new RequestError(404, `There is no category with id ${id}. It may have been deleted on another page.`);
      const check = validateCategory(raw, this.categories, existing);
      if (!check.ok) throw new RequestError(400, check.error);

      const category: Category = {
        id,
        name: check.category.name,
        multiSelect: check.category.multiSelect,
        // The tags keep the order they were sent in: that is the category's tag order.
        tags: await this.withTagIds(check.category.tags),
      };
      const categories = this.categories.map((c) => (c.id === id ? category : c));
      const record = { summary: `Changed category "${category.name}"` };

      // Tags left out were deleted: take them off every note, and out of every tab's filter
      // (a filter left with no tags is dropped; a tab left with no filters shows every note).
      const deleted = existing.tags.filter((tag) => !category.tags.some((t) => t.id === tag.id)).map((tag) => tag.id);
      // Changed to single-select: a note with several of its tags keeps only the first, in the category's order.
      const nowSingle = existing.multiSelect && !category.multiSelect;
      if (deleted.length === 0 && !nowSingle) {
        await this.save(this.nextSaveTime(), { categories }, { record });
        return category;
      }
      // Like deleting a tag, this is tidying up, so the notes' modified and tags-changed times stay as they are.
      const notes = this.notes.map((note) => {
        let tagIds = note.tagIds.filter((tagId) => !deleted.includes(tagId));
        if (nowSingle) {
          const kept = category.tags.find((tag) => tagIds.includes(tag.id))?.id;
          tagIds = tagIds.filter((tagId) => tagId === kept || !category.tags.some((tag) => tag.id === tagId));
        }
        return tagIds.length === note.tagIds.length ? note : { ...note, tagIds };
      });
      const sharedNoteTags = this.tidiedSharedNoteTags((tagIds) => {
        let kept = tagIds.filter((tagId) => !deleted.includes(tagId));
        if (nowSingle) {
          const first = category.tags.find((tag) => kept.includes(tag.id))?.id;
          kept = kept.filter((tagId) => tagId === first || !category.tags.some((tag) => tag.id === tagId));
        }
        return kept;
      });
      if (deleted.length === 0) {
        await this.save(this.nextSaveTime(), { categories, notes, sharedNoteTags }, { record });
        return category;
      }
      const tabs = this.tabs.map((tab) => ({
        ...tab,
        categories: filtersWithoutTags(tab.categories, (tagId) => deleted.includes(tagId)),
      }));
      await this.save(this.nextSaveTime(), { categories, notes, tabs, sharedNoteTags }, { record });
      return category;
    });
  }

  /**
   * Deletes a category: its tags come off every note (the notes stay, with their times unchanged, as for
   * deleting a tag), and it's dropped from every tab's filter (a tab left with no filters shows every note)
   * and sort.
   */
  deleteCategory(id: number): Promise<void> {
    return this.enqueue(async () => {
      // Lifetime and "Shared with me" have negative ids.
      if (id < 0) throw new RequestError(400, "The built-in categories can't be deleted.");
      const existing = this.categories.find((c) => c.id === id);
      if (!existing) throw new RequestError(404, `There is no category with id ${id}. It may have been deleted on another page.`);
      const deleted = new Set(existing.tags.map((tag) => tag.id));
      const notes = this.notes.map((note) => {
        const tagIds = note.tagIds.filter((tagId) => !deleted.has(tagId));
        return tagIds.length === note.tagIds.length ? note : { ...note, tagIds };
      });
      // A tab sorted by it goes back to the usual order.
      const tabs = this.tabs.map((tab) => {
        if (!tab.categories.some((filter) => filter.categoryId === id) && tab.sortCategoryId !== id) return tab;
        const { sortCategoryId, ...rest } = tab;
        delete rest.untaggedFirst;
        return {
          ...(sortCategoryId === id ? rest : tab),
          categories: tab.categories.filter((filter) => filter.categoryId !== id),
        };
      });
      const sharedNoteTags = this.tidiedSharedNoteTags((tagIds) => tagIds.filter((tagId) => !deleted.has(tagId)));
      await this.save(
        this.nextSaveTime(),
        { categories: this.categories.filter((c) => c.id !== id), notes, tabs, sharedNoteTags },
        { record: { summary: `Deleted category "${existing.name}"` } },
      );
    });
  }

  /**
   * The user's own tags on shared notes after deleting some of their tags (`keep` gives what's left of each
   * row's): rows left with none are dropped. Tidying up, so their changed times stay as they are.
   */
  private tidiedSharedNoteTags(keep: (tagIds: number[]) => number[]): SharedNoteTags[] {
    return this.sharedNoteTags.flatMap((row) => {
      const tagIds = keep(row.tagIds);
      return tagIds.length === 0 ? [] : [tagIds.length === row.tagIds.length ? row : { ...row, tagIds }];
    });
  }

  // --- The user's own tags on other users' notes shared with them -------------------------

  /** The user's own tags on each note shared with them that they've tagged, by note id. */
  sharedNoteTagsByNote(): ReadonlyMap<number, SharedNoteTags> {
    return new Map(this.sharedNoteTags.map((row) => [row.noteId, row]));
  }

  /**
   * Checks tags sent for a note shared with the user (their own tags only, Lifetime and shared tags already
   * taken out) without saving anything: refused (400) as for the user's own notes. Returns them, without any
   * since deleted.
   */
  async checkSharedNoteTags(rawTagIds: unknown): Promise<number[]> {
    if (!this.ready) throw databaseUnreachable();
    const tagIds = validateTagIds(await this.withoutDeletedTags(rawTagIds), this.categories);
    if (!tagIds.ok) throw new RequestError(400, tagIds.error);
    return tagIds.value;
  }

  /**
   * Changes the user's own tags on notes shared with them (other users' notes, which never change), as one
   * change in this notebook's History. `next` gives each note's new tags (only the user's own: no Lifetime or
   * shared tags) from its current ones and the user's categories; they're checked as for the user's own notes.
   * A note whose tags really change gets `rawTagsChanged` (an offline change's time) or now as their changed time.
   * Nothing is saved if none change. Returns each note's tags after it.
   */
  changeSharedNoteTags(
    noteIds: readonly number[],
    next: (current: number[], categories: readonly Category[]) => unknown,
    summary: string,
    rawTagsChanged?: unknown,
  ): Promise<Map<number, number[]>> {
    return this.enqueue(async () => {
      const rows = new Map(this.sharedNoteTags.map((row) => [row.noteId, row]));
      const now = this.nextSaveTime();
      const result = new Map<number, number[]>();
      let changed = false;
      for (const noteId of new Set(noteIds)) {
        const current = rows.get(noteId);
        const tagIds = validateTagIds(await this.withoutDeletedTags(next(current?.tagIds ?? [], this.categories)), this.categories);
        if (!tagIds.ok) throw new RequestError(400, tagIds.error);
        result.set(noteId, tagIds.value);
        if (sameTags(current?.tagIds ?? [], tagIds.value)) continue;
        changed = true;
        if (tagIds.value.length === 0) rows.delete(noteId);
        else rows.set(noteId, { noteId, tagIds: tagIds.value, tagsChangedDateTime: offlineTime(rawTagsChanged, now) ?? now.toISOString() });
      }
      if (changed) {
        await this.save(now, { sharedNoteTags: [...rows.values()].sort((a, b) => a.noteId - b.noteId) }, { record: { summary } });
      }
      return result;
    });
  }

  /**
   * The daily tidy-up: drops the user's own tags on notes that no longer exist anywhere (`exists` says whether a
   * note id is in any notebook), without a History entry. Returns how many rows went.
   */
  pruneSharedNoteTags(exists: (noteId: number) => boolean): Promise<number> {
    return this.enqueue(async () => {
      const kept = this.sharedNoteTags.filter((row) => exists(row.noteId));
      const gone = this.sharedNoteTags.length - kept.length;
      if (gone > 0) await this.save(this.nextSaveTime(), { sharedNoteTags: kept });
      return gone;
    });
  }

  /** The built-in "All" tab's settings (PUT /api/tabs/all): where it shows and Show in hierarchy, then saves. */
  setAllTab(raw: unknown): Promise<AllTabRequest> {
    return this.enqueue(async () => {
      const body = (raw ?? {}) as { placement?: unknown; hierarchy?: unknown };
      const placement = body.placement;
      if (placement !== "top" && placement !== "left") throw new RequestError(400, '"placement" must be "top" or "left".');
      if (body.hierarchy !== undefined && typeof body.hierarchy !== "boolean") throw new RequestError(400, '"hierarchy" must be true or false.');
      const hierarchy = body.hierarchy ?? false;
      const changes = [
        ...(placement !== this.allTabPlacement ? [`Moved the All tab to the ${placement}`] : []),
        ...(hierarchy !== this.allTabHierarchy ? [`Turned Show in hierarchy ${hierarchy ? "on" : "off"} for the All tab`] : []),
      ];
      await this.save(this.nextSaveTime(), { allTabPlacement: placement, allTabHierarchy: hierarchy }, {
        record: { summary: changes.join("; ") || "Saved the All tab" },
      });
      return { placement, hierarchy };
    });
  }

  /**
   * The ids of the long notes (not in the Bin) a tab can pin: this notebook's, and `shared` (the ones
   * other users have shared with this user, which `Sharing` finds).
   */
  private pinnableNoteIds(shared: ReadonlySet<number>): Set<number> {
    const ids = new Set(shared);
    for (const note of this.notes) if (isLongForm(note) && lifetimeOf(note) !== LIFETIME_BIN) ids.add(note.id);
    return ids;
  }

  /**
   * The ids of the long notes a tab can be limited to (its parent notes): this notebook's, Bin included
   * (a parent note in the Bin still limits its tabs), and `shared` (the long notes shared with this user).
   */
  private longNoteIds(shared: ReadonlySet<number>): Set<number> {
    const ids = new Set(shared);
    for (const note of this.notes) if (isLongForm(note)) ids.add(note.id);
    return ids;
  }

  /** True if the request pins a note to the tab bar (a pseudo-tab) rather than filtering by tags. */
  private static pinsNote(raw: unknown): boolean {
    const noteId = (raw as { noteId?: unknown } | null | undefined)?.noteId;
    return noteId !== undefined && noteId !== null;
  }

  /** True if the request is for a menu tab, which holds other tabs. */
  private static makesMenu(raw: unknown): boolean {
    const menu = (raw as { menu?: unknown } | null | undefined)?.menu;
    return menu !== undefined && menu !== null && menu !== false;
  }

  /** The kind of tab a request or a tab is: a menu, a pinned note or a tab of filters. */
  private static kindOf(raw: unknown): "menu" | "note" | "filters" {
    return NoteStore.makesMenu(raw) ? "menu" : NoteStore.pinsNote(raw) ? "note" : "filters";
  }

  /**
   * Checks and adds a new tab, then saves. `shared`: the user's "Shared with me" category, if they have one.
   * `sharedLongForm`: the ids of the long notes shared with them, which a pseudo-tab can pin.
   */
  addTab(raw: unknown, shared: Category[] = [], sharedLongForm: ReadonlySet<number> = new Set()): Promise<Tab> {
    return this.enqueue(async () => {
      const kind = NoteStore.kindOf(raw);
      const check = kind === "menu"
        ? validateMenuTab(raw, this.tabs)
        : kind === "note"
          ? validateNoteTab(raw, this.tabs, this.pinnableNoteIds(sharedLongForm))
          : validateTab(raw, this.tabs, [...this.categories, ...shared, this.lifetimeCategory()], undefined, this.longNoteIds(sharedLongForm));
      if (!check.ok) throw new RequestError(400, check.error);

      const tab: Tab = { id: this.tabs.reduce((max, t) => Math.max(max, t.id), 0) + 1, ...check.tab };
      const summary = kind === "menu" ? `Added menu "${tab.name}"` : kind === "note" ? `Pinned a note as tab "${tab.name}"` : `Added tab "${tab.name}"`;
      await this.save(this.nextSaveTime(), { tabs: [...this.tabs, tab] }, { record: { summary } });
      return tab;
    });
  }

  /** Checks and replaces a tab's name and filters (a pseudo-tab's name and place), then saves. */
  updateTab(id: number, raw: unknown, shared: Category[] = [], sharedLongForm: ReadonlySet<number> = new Set()): Promise<Tab> {
    return this.enqueue(async () => {
      const existing = this.tabs.find((t) => t.id === id);
      if (!existing) throw new RequestError(404, `There is no tab with id ${id}.`);
      const kind = NoteStore.kindOf(existing);
      if (NoteStore.kindOf(raw) !== kind) {
        throw new RequestError(400, kind === "menu"
          ? "That tab is a menu, so it can't be changed into another kind of tab. Delete it and add a new tab."
          : kind === "note"
            ? "That tab pins a note, so it can't be given tag filters or made a menu. Remove it and add a new tab."
            : "That tab filters by tags, so it can't pin a note or be made a menu. Add a new tab instead.");
      }
      const check = kind === "menu"
        ? validateMenuTab(raw, this.tabs, existing)
        : kind === "note"
          ? validateNoteTab(raw, this.tabs, this.pinnableNoteIds(sharedLongForm), existing)
          : validateTab(raw, this.tabs, [...this.categories, ...shared, this.lifetimeCategory()], existing, this.longNoteIds(sharedLongForm));
      if (!check.ok) throw new RequestError(400, check.error);

      const tab: Tab = { id, ...check.tab };
      await this.save(this.nextSaveTime(), { tabs: this.tabs.map((t) => (t.id === id ? tab : t)) }, {
        record: { summary: `Changed tab "${tab.name}"` },
      });
      return tab;
    });
  }

  /**
   * Replaces the shared note order (moving notes in any tab), keeping only existing notes' ids, once each:
   * this notebook's, and `sharedIds` (other users' notes this user can see, which they order too).
   */
  setNoteOrder(raw: unknown, sharedIds: ReadonlySet<number> = new Set()): Promise<{ noteOrder: number[]; note?: Note }> {
    return this.enqueue(async () => {
      const body = raw as { noteOrder?: unknown; parent?: unknown } | undefined;
      const noteOrder = this.validNoteOrder(body?.noteOrder, sharedIds);
      const move = this.parentMove(body?.parent);
      if (!move) {
        await this.save(this.nextSaveTime(), { noteOrder }, { record: { summary: "Changed the order of the notes" } });
        return { noteOrder };
      }
      const { existing, parentId } = move;
      const now = this.nextSaveTime();
      const note: Note = { ...withoutParent(existing), ...(parentId !== undefined && { parentId }), lastModifiedDateTime: now.toISOString() };
      await this.save(now, { notes: this.notes.map((n) => (n.id === note.id ? note : n)), noteOrder }, {
        record: { summary: this.moveSummary(label(note), existing.parentId, parentId) },
      });
      return { noteOrder, note };
    });
  }

  /**
   * Edit-order mode with Show in hierarchy: `{ noteId, parentId }` as sent with a new order, checked (see
   * `parentFor`; null is the top level). Undefined when there's none, or the parent doesn't change.
   */
  private parentMove(raw: unknown): { existing: Note; parentId: number | undefined } | undefined {
    if (raw === undefined || raw === null) return undefined;
    const { noteId, parentId: rawParentId } = raw as { noteId?: unknown; parentId?: unknown };
    const existing = Number.isInteger(noteId) ? this.notes.find((n) => n.id === noteId) : undefined;
    if (!existing) throw new RequestError(404, `There is no note with id ${String(noteId)}.`);
    if (rawParentId === undefined) throw new RequestError(400, '"parentId" must be a note id or null.');
    const parentId = rawParentId === null ? undefined : this.parentFor(rawParentId, existing.id);
    return parentId === existing.parentId ? undefined : { existing, parentId };
  }

  /** A note order as sent (note ids), keeping only existing notes' ids, once each (see `setNoteOrder`). */
  private validNoteOrder(order: unknown, sharedIds: ReadonlySet<number>): number[] {
    if (!Array.isArray(order) || !order.every((n) => Number.isInteger(n))) {
      throw new RequestError(400, '"noteOrder" must be an array of note ids.');
    }
    const ids = new Set(this.notes.map((n) => n.id));
    return [...new Set(order as number[])].filter((noteId) => ids.has(noteId) || sharedIds.has(noteId));
  }

  /**
   * Places a note on a whiteboard tab, or moves it there (PUT /api/tabs/:id/whiteboard/:noteId), then
   * saves, without a History entry. The note is this notebook's or one of `sharedIds` (other users' notes
   * this user can see, read-only ones included: placing a note doesn't change it). The tab needn't be a
   * whiteboard at the moment (a placement sent from offline after it was switched back to a list is kept).
   */
  placeOnWhiteboard(tabId: number, noteId: number, raw: unknown, sharedIds: ReadonlySet<number> = new Set()): Promise<WhiteboardNote> {
    return this.enqueue(async () => {
      this.whiteboardTab(tabId);
      if (!this.notes.some((n) => n.id === noteId) && !sharedIds.has(noteId)) throw new RequestError(404, `There is no note with id ${noteId}.`);
      const check = validateWhiteboardPlace(raw);
      if (!check.ok) throw new RequestError(400, check.error);
      const row: WhiteboardNote = { tabId, noteId, ...check.place };
      const others = this.whiteboards.filter((r) => r.tabId !== tabId || r.noteId !== noteId);
      await this.save(this.nextSaveTime(), { whiteboards: [...others, row] });
      return row;
    });
  }

  /**
   * Takes a note off a whiteboard tab's board, back onto its bench (DELETE /api/tabs/:id/whiteboard/:noteId),
   * then saves, without a History entry. A note that isn't on the board (already benched, or gone) is fine.
   */
  benchFromWhiteboard(tabId: number, noteId: number): Promise<void> {
    return this.enqueue(async () => {
      this.whiteboardTab(tabId);
      const whiteboards = this.whiteboards.filter((r) => r.tabId !== tabId || r.noteId !== noteId);
      if (whiteboards.length !== this.whiteboards.length) await this.save(this.nextSaveTime(), { whiteboards });
    });
  }

  /**
   * Adds a text label to a whiteboard tab, or changes one (PUT /api/tabs/:id/whiteboard-labels/:labelId: the whole
   * label), then saves, without a History entry. As with places, the tab needn't be a whiteboard at the moment.
   */
  saveWhiteboardLabel(tabId: number, labelId: string, raw: unknown): Promise<WhiteboardLabel> {
    return this.enqueue(async () => {
      this.whiteboardTab(tabId);
      if (!isWhiteboardLabelId(labelId)) throw new RequestError(400, "A label's id must be a UUID.");
      const check = validateWhiteboardLabel(raw);
      if (!check.ok) throw new RequestError(400, check.error);
      // Ids are compared as the app makes them, in lower case.
      const label: WhiteboardLabel = { tabId, id: labelId.toLowerCase(), ...check.label };
      const others = this.whiteboardLabels.filter((l) => l.id !== label.id);
      await this.save(this.nextSaveTime(), { whiteboardLabels: [...others, label] });
      return label;
    });
  }

  /**
   * Deletes a text label from a whiteboard tab (DELETE /api/tabs/:id/whiteboard-labels/:labelId), then saves,
   * without a History entry. A label that isn't there (already deleted, or never saved) is fine.
   */
  deleteWhiteboardLabel(tabId: number, labelId: string): Promise<void> {
    return this.enqueue(async () => {
      this.whiteboardTab(tabId);
      const id = labelId.toLowerCase();
      const whiteboardLabels = this.whiteboardLabels.filter((l) => l.id !== id || l.tabId !== tabId);
      if (whiteboardLabels.length !== this.whiteboardLabels.length) await this.save(this.nextSaveTime(), { whiteboardLabels });
    });
  }

  /**
   * Adds a rectangle to a whiteboard tab, or changes one (PUT /api/tabs/:id/whiteboard-rects/:rectId: the whole
   * rectangle), then saves, without a History entry. As with labels, the tab needn't be a whiteboard at the moment.
   */
  saveWhiteboardRect(tabId: number, rectId: string, raw: unknown): Promise<WhiteboardRect> {
    return this.enqueue(async () => {
      this.whiteboardTab(tabId);
      if (!isWhiteboardRectId(rectId)) throw new RequestError(400, "A rectangle's id must be a UUID.");
      const check = validateWhiteboardRect(raw);
      if (!check.ok) throw new RequestError(400, check.error);
      // Ids are compared as the app makes them, in lower case.
      const rect: WhiteboardRect = { tabId, id: rectId.toLowerCase(), ...check.rect };
      const others = this.whiteboardRects.filter((r) => r.id !== rect.id);
      await this.save(this.nextSaveTime(), { whiteboardRects: [...others, rect] });
      return rect;
    });
  }

  /**
   * Deletes a rectangle from a whiteboard tab (DELETE /api/tabs/:id/whiteboard-rects/:rectId), then saves, without a
   * History entry. A rectangle that isn't there (already deleted, or never saved) is fine.
   */
  deleteWhiteboardRect(tabId: number, rectId: string): Promise<void> {
    return this.enqueue(async () => {
      this.whiteboardTab(tabId);
      const id = rectId.toLowerCase();
      const whiteboardRects = this.whiteboardRects.filter((r) => r.id !== id || r.tabId !== tabId);
      if (whiteboardRects.length !== this.whiteboardRects.length) await this.save(this.nextSaveTime(), { whiteboardRects });
    });
  }

  /** A tab notes can be placed on: any tab but a pinned note's. */
  private whiteboardTab(tabId: number): Tab {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) throw new RequestError(404, `There is no tab with id ${tabId}.`);
    if (tab.noteId !== undefined) throw new RequestError(400, `"${tab.name}" is a pinned note, so it has no whiteboard.`);
    if (isMenuTab(tab)) throw new RequestError(400, `"${tab.name}" is a menu, so it has no whiteboard.`);
    return tab;
  }

  /** Deletes a tab, then saves. Notes aren't changed. Deleting a menu puts its tabs back in the tab bars. */
  deleteTab(id: number): Promise<void> {
    return this.enqueue(async () => {
      const existing = this.tabs.find((t) => t.id === id);
      if (!existing) throw new RequestError(404, `There is no tab with id ${id}.`);
      const tabs = this.tabs
        .filter((t) => t.id !== id)
        .map((t) => {
          if (t.menuId !== id) return t;
          const { menuId: _menuId, ...rest } = t;
          return rest;
        });
      await this.save(this.nextSaveTime(), { tabs }, {
        record: { summary: isMenuTab(existing) ? `Deleted menu "${existing.name}"` : `Deleted tab "${existing.name}"` },
      });
    });
  }

  /** Checks and adds a new template (see Specs/templates.md), then saves. */
  addTemplate(raw: unknown): Promise<Template> {
    return this.enqueue(async () => {
      const check = validateTemplate(raw, this.templates);
      if (!check.ok) throw new RequestError(400, check.error);
      const template: Template = { id: this.templates.reduce((max, t) => Math.max(max, t.id), 0) + 1, ...check.template };
      await this.save(this.nextSaveTime(), { templates: [...this.templates, template] }, { record: { summary: `Added template "${template.name}"` } });
      return template;
    });
  }

  /** Checks and replaces a template's body (its name can't change), then saves. */
  updateTemplate(id: number, raw: unknown): Promise<Template> {
    return this.enqueue(async () => {
      const existing = this.templates.find((t) => t.id === id);
      if (!existing) throw new RequestError(404, `There is no template with id ${id}.`);
      const check = validateTemplate(raw, this.templates, existing);
      if (!check.ok) throw new RequestError(400, check.error);
      const template: Template = { id, ...check.template };
      if (template.body === existing.body) return existing;
      await this.save(this.nextSaveTime(), { templates: this.templates.map((t) => (t.id === id ? template : t)) }, {
        record: { summary: `Changed template "${template.name}"` },
      });
      return template;
    });
  }

  /** Deletes a template, then saves. Notes that have its text keep it (it was a copy). */
  deleteTemplate(id: number): Promise<void> {
    return this.enqueue(async () => {
      const existing = this.templates.find((t) => t.id === id);
      if (!existing) throw new RequestError(404, `There is no template with id ${id}.`);
      await this.save(this.nextSaveTime(), { templates: this.templates.filter((t) => t.id !== id) }, {
        record: { summary: `Deleted template "${existing.name}"` },
      });
    });
  }

  /**
   * Puts the user categories in the order given (every user category's id, once each), then saves.
   * The built-in Lifetime category isn't stored, and always comes last.
   */
  reorderCategories(raw: unknown): Promise<Category[]> {
    return this.enqueue(async () => {
      const categories = inOrder(raw, this.categories, "category");
      await this.save(this.nextSaveTime(), { categories }, { record: { summary: "Changed the order of the categories" } });
      return this.allCategories();
    });
  }

  /** Puts the tabs in the order given (every tab's id, once each), then saves. "All" always comes first. */
  reorderTabs(raw: unknown): Promise<Tab[]> {
    return this.enqueue(async () => {
      const tabs = inOrder(raw, this.tabs, "tab");
      await this.save(this.nextSaveTime(), { tabs }, { record: { summary: "Changed the order of the tabs" } });
      return tabs;
    });
  }

  /**
   * A note's tags without any this notebook used to have but has since deleted (with their category, say):
   * a change made before the deletion, e.g. waiting offline, is saved without them rather than refused.
   */
  private async withoutDeletedTags(rawTagIds: unknown): Promise<unknown> {
    if (!Array.isArray(rawTagIds)) return rawTagIds;
    const exists = (id: unknown) => this.categories.some((category) => category.tags.some((tag) => tag.id === id));
    const missing = rawTagIds.filter((id): id is number => Number.isInteger(id) && !exists(id));
    if (missing.length === 0) return rawTagIds;
    const deleted = await formerTagIds(this.db, this.userId, missing);
    return rawTagIds.filter((id) => !deleted.has(id as number));
  }

  /** Gives new tags new ids, which are unique across all users' categories and never reused. */
  private async withTagIds(tags: CategoryRequest["tags"]): Promise<Category["tags"]> {
    const ids = await nextTagIds(this.db, tags.filter((tag) => tag.id === undefined).length);
    return tags.map((tag) => ({ id: tag.id ?? ids.shift()!, name: tag.name, ...(tag.hue !== undefined && { hue: tag.hue }) }));
  }

  private enqueue<T>(change: () => Promise<T>): Promise<T> {
    if (!this.ready) return Promise.reject(databaseUnreachable());
    const result = this.queue.then(change);
    // Keep the queue going even if this change fails.
    this.queue = result.catch(() => undefined);
    return result;
  }

  /**
   * End-to-end tests only: deletes everything, history included, and starts again from `seedText` (a
   * save-file's contents), imported as the history's first change, so every test starts the same way.
   */
  resetTo(seedText: string): Promise<void> {
    return this.enqueue(async () => {
      const parsed = parseSaveFile("seed", seedText);
      const seed = snapshotOf(parsed);
      await this.db.transaction(async (query) => {
        await emptyNotebook(query, this.userId);
        await markSetUp(query, this.userId);
        await restoreImages(query, this.userId, parsed.images);
      });
      this.apply(EMPTY);
      this.onReset?.();
      this.lastLongFormUpdate = undefined;
      await this.save(this.nextSaveTime(), seed, { record: { summary: "Imported the test data" } });
      // Every other notebook has just been removed, so new ids start again straight after the seed's.
      await this.db.transaction((query) => syncIdSequences(query, true));
    });
  }

  /** Change times must be in order, so never reuse a time or go back in time. */
  private nextSaveTime(): Date {
    return new Date(Math.max(Date.now(), this.lastSaveMs + 1));
  }

  /**
   * Saves the current data with `change` applied (only the parts given are replaced): the rows that
   * differ, and the history entry (`options.record`), in one transaction. Memory is only updated once
   * that succeeded. Repeated autosaves of a long note being edited (`longFormUpdateId`) join the
   * previous change if it was an update of the same note, so a long editing session is one change.
   */
  private async save(now: Date, change: Partial<Snapshot>, options: SaveOptions = {}): Promise<void> {
    const plan = await this.planSave(now, change, options);
    const changeId = await writeChange(this.db, this.userId, plan.before, plan.after, now, plan.options.record, plan.join);
    this.commitSave(plan, now, changeId);
  }

  /**
   * Works out a change (only the parts given are replaced) without saving it: what the notebook becomes, and the History
   * entry (`options.record`), checked against the rules for notes away from their creator's notebook.
   */
  private async planSave(now: Date, change: Partial<Snapshot>, options: SaveOptions = {}): Promise<SavePlan> {
    // A change made by someone a tag is shared with says who, in this notebook's History.
    const acting = actingUser.getStore();
    // A voice command's change says so (see Specs/conversation.md), before any "(by <name>)".
    if (options.record && acting?.source === "voice") options = { ...options, record: { ...options.record, summary: `${options.record.summary} by voice` } };
    const baseSummary = options.record?.summary;
    if (options.record && acting && acting.userId !== this.userId) {
      options = { ...options, record: { ...options.record, summary: `${options.record.summary} (by ${acting.displayName})` } };
    }
    const before = this.snapshot();
    // Every Bin note has the time it went in (see withBinnedTime), whichever change put it there.
    if (change.notes) change = { ...change, notes: withBinnedTimes(change.notes, before.notes, now) };
    const merged: Snapshot = { ...before, ...change };
    const after: Snapshot = {
      ...merged,
      whiteboards: keptWhiteboards(before, merged, options.movedOut),
      whiteboardLabels: keptLabels(before, merged),
      whiteboardRects: keptRects(before, merged),
    };
    if (change.notes && this.awayCheck && !options.skipAwayCheck) {
      const previous = new Map(before.notes.map((note) => [note.id, note]));
      for (const note of after.notes) {
        const old = previous.get(note.id);
        if (old && old !== note && !sameTags(old.tagIds, note.tagIds)) await this.awayCheck(old, note, after.categories);
      }
    }
    // Moving notes on a whiteboard, and its labels and rectangles, aren't in the History, and aren't seen by anyone the notebook is shared with.
    const onlyWhiteboards = Object.keys(change).every((key) => key === "whiteboards" || key === "whiteboardLabels" || key === "whiteboardRects");
    // Nor is the user's own tagging of notes shared with them (it's in the History, though).
    const onlyOwnTags = Object.keys(change).every((key) => key === "sharedNoteTags");
    // Only the same person's autosaves join: someone else's start a change of their own.
    const actingId = acting?.userId ?? this.userId;
    if (options.record) options = { ...options, record: { ...options.record, madeBy: actingId } };
    const join =
      options.longFormUpdateId !== undefined &&
      this.lastLongFormUpdate?.noteId === options.longFormUpdateId &&
      this.lastLongFormUpdate.userId === actingId
        ? this.lastLongFormUpdate.changeId
        : undefined;
    return { before, after, options, join, baseSummary, actingId, onlyWhiteboards, onlyOwnTags };
  }

  /** Once a planned change is saved (as change `changeId`, if it's in the History): the notebook in memory becomes it. */
  private commitSave(plan: SavePlan, now: Date, changeId: number | undefined): void {
    const { options, baseSummary, actingId } = plan;
    this.apply(plan.after);
    this.onCommitted?.(plan.before, plan.after);
    // The request learns which change it made, for the notes page's Undo (with its summary, without "by <name>").
    const acting = actingUser.getStore();
    if (changeId !== undefined && baseSummary !== undefined && acting?.madeChanges && !acting.madeChanges.some((made) => made.id === changeId)) {
      acting.madeChanges.push({ id: changeId, summary: baseSummary });
    }
    this.lastSaveMs = now.getTime();
    // A long note's next autosave still joins its change after a note is moved on a whiteboard meanwhile.
    if (plan.onlyWhiteboards) return;
    this.lastLongFormUpdate =
      options.longFormUpdateId !== undefined && changeId !== undefined ? { noteId: options.longFormUpdateId, changeId, userId: actingId } : undefined;
    if (!plan.onlyOwnTags) this.onSaved?.();
  }

  /**
   * Moves a note from one notebook to another (see Specs/sharing.md, "Moving your own notes into a shared tag"): out of
   * `from` and into `to`, with each notebook's own tags on shared notes changed too, as one change in each notebook's
   * History, written in one transaction. If anything fails, neither notebook changes. `make` works out the move from
   * the note and both notebooks' own tags on shared notes as they are once both notebooks' queues have reached it,
   * and may refuse it. Each notebook's whiteboard rows of the note stay, and the History marks the change as a move,
   * so going back never moves it. Returns the note as it now is.
   */
  static transferNote(
    from: NoteStore,
    to: NoteStore,
    noteId: number,
    make: (note: Note, fromTags: ReadonlyMap<number, SharedNoteTags>, toTags: ReadonlyMap<number, SharedNoteTags>) => Promise<TransferPlan>,
  ): Promise<Note> {
    // Both queues, always the lower user id's first, so two moves the opposite ways can't wait for each other.
    const [first, second] = from.userId < to.userId ? [from, to] : [to, from];
    return first.enqueue(() =>
      second.enqueue(async () => {
        const current = from.notes.find((n) => n.id === noteId);
        if (!current) throw new RequestError(404, `There is no note with id ${noteId}.`);
        if (to.notes.some((n) => n.id === noteId)) throw new RequestError(409, "That note has already moved.");
        const made = await make(current, from.sharedNoteTagsByNote(), to.sharedNoteTagsByNote());
        // A custom Active state is its notebook's own: the note arrives Active.
        const plan = { ...made, note: { ...made.note, tagIds: withPortableLifetime(made.note.tagIds) } };
        if (plan.noteLimit !== undefined && to.notes.length >= plan.noteLimit) throw new RequestError(409, plan.fullMessage ?? "That notebook is full.");
        if (isStylusNote(plan.note) && plan.stylusNoteLimit !== undefined && to.notes.filter(isStylusNote).length >= plan.stylusNoteLimit) {
          throw new RequestError(409, plan.fullMessage ?? "That notebook has no room for more stylus notes.");
        }
        const fromNow = from.nextSaveTime();
        const toNow = to.nextSaveTime();
        const fromPlan = await from.planSave(
          fromNow,
          { notes: from.notes.filter((n) => n.id !== noteId), sharedNoteTags: plan.fromSharedNoteTags },
          { record: { summary: plan.fromSummary, moved: [noteId] }, skipAwayCheck: true, movedOut: noteId },
        );
        const toPlan = await to.planSave(
          toNow,
          { notes: [...to.notes, plan.note], sharedNoteTags: plan.toSharedNoteTags },
          { record: { summary: plan.toSummary, moved: [noteId] }, skipAwayCheck: true },
        );
        const writeFrom = changeWriter(from.userId, fromPlan.before, fromPlan.after, fromNow, fromPlan.options.record);
        const writeTo = changeWriter(to.userId, toPlan.before, toPlan.after, toNow, toPlan.options.record);
        const [fromChange, toChange] = await from.db.transaction(async (query) => [await writeFrom?.(query), await writeTo?.(query)] as const);
        // The acting user's notebook's change first: the notes page's Undo is named after the first.
        const commits = [() => from.commitSave(fromPlan, fromNow, fromChange), () => to.commitSave(toPlan, toNow, toChange)];
        if (actingUser.getStore()?.userId === to.userId) commits.reverse();
        for (const commit of commits) commit();
        return to.notes.find((n) => n.id === noteId)!;
      }),
    );
  }
}

/**
 * `after`'s whiteboard rows (sorted by tab, then z), without those of tabs that have gone (or are pinned notes), and of this
 * notebook's notes that have gone (deleted, the Bin emptied, or gone back to before they were added). A
 * tab id can be given again to a new tab, so its old rows mustn't be left behind. Rows of notes shared
 * with the user are kept: their owner's notebook decides whether they still exist (GET /api/notes only
 * sends those of notes the user can see).
 */
function keptWhiteboards(before: Snapshot, after: Snapshot, movedOut?: number): WhiteboardNote[] {
  if (after.whiteboards === before.whiteboards && after.tabs === before.tabs && after.notes === before.notes) return after.whiteboards;
  const tabIds = new Set(after.tabs.filter(isFilterTab).map((tab) => tab.id));
  const noteIds = new Set([...after.notes.map((note) => note.id), ...(movedOut === undefined ? [] : [movedOut])]);
  const gone = new Set(before.notes.filter((note) => !noteIds.has(note.id)).map((note) => note.id));
  // In the order the database loads them (see loadSnapshot), so the API's order doesn't change after a restart.
  return after.whiteboards
    .filter((row) => tabIds.has(row.tabId) && !gone.has(row.noteId))
    .sort((a, b) => a.tabId - b.tabId || a.z - b.z || a.noteId - b.noteId);
}

/**
 * `after`'s whiteboard labels (sorted by tab, then id, as the database loads them), without those of tabs that have
 * gone (or are pinned notes): a tab id can be given again to a new tab, so its old labels mustn't be left behind.
 */
function keptLabels(before: Snapshot, after: Snapshot): WhiteboardLabel[] {
  if (after.whiteboardLabels === before.whiteboardLabels && after.tabs === before.tabs) return after.whiteboardLabels;
  const tabIds = new Set(after.tabs.filter(isFilterTab).map((tab) => tab.id));
  return after.whiteboardLabels
    .filter((label) => tabIds.has(label.tabId))
    .sort((a, b) => a.tabId - b.tabId || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * `after`'s whiteboard rectangles (sorted by tab, then id, as the database loads them), without those of tabs that
 * have gone (or are pinned notes), as for labels.
 */
function keptRects(before: Snapshot, after: Snapshot): WhiteboardRect[] {
  if (after.whiteboardRects === before.whiteboardRects && after.tabs === before.tabs) return after.whiteboardRects;
  const tabIds = new Set(after.tabs.filter(isFilterTab).map((tab) => tab.id));
  return after.whiteboardRects
    .filter((rect) => tabIds.has(rect.tabId))
    .sort((a, b) => a.tabId - b.tabId || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** `notes` (about to be saved) with their Bin times brought up to date from `before` (see withBinnedTime). */
function withBinnedTimes(notes: Note[], before: readonly Note[], now: Date): Note[] {
  const previous = new Map(before.map((note) => [note.id, note]));
  const time = now.toISOString();
  let changed = false;
  const result = notes.map((note) => {
    const next = withBinnedTime(note, previous.get(note.id), time);
    if (next !== note) changed = true;
    return next;
  });
  return changed ? result : notes;
}

/** A note without its parent (taken out, or about to be given a new one). */
function withoutParent(note: Note): Note {
  const { parentId: _parentId, ...rest } = note;
  return rest;
}
