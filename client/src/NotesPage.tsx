import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type SyntheticEvent,
} from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faAlarmClock, faBellSlash, faCircle, faEye, faFileLines } from "@fortawesome/free-regular-svg-icons";
import {
  faAnglesDown,
  faAnglesUp,
  faArrowDownWideShort,
  faBoxArchive,
  faChartDiagram,
  faCheck,
  faChevronDown,
  faChevronUp,
  faClock,
  faCircleCheck,
  faCirclePlus,
  faCircleUp,
  faDeleteLeft,
  faCaretDown,
  faCaretRight,
  faGripVertical,
  faHourglass,
  faListCheck,
  faMagnifyingGlass,
  faMaximize,
  faPen,
  faReplyAll,
  faRotateLeft,
  faTrashCan,
  faX,
  type IconDefinition,
} from "@fortawesome/free-solid-svg-icons";
import { faFinishOrdering } from "./icons";
import {
  allows,
  isLifetimeTag,
  isLongForm,
  lifetimeOf,
  LIFETIME_ACTIVE,
  LIFETIME_ARCHIVED,
  LIFETIME_BIN,
  LIFETIME_NEW,
  LIFETIME_WAITING,
  noteMatchesFilters,
  noteMatchesProperties,
  noteMatchesTab,
  parentNoteIds,
  PROPERTIES_CATEGORY,
  PROPERTIES_CATEGORY_ID,
  validProperties,
  orderNotes,
  sortByCategory,
  sortGroupOf,
  tagLabel,
  tagsForTabMove,
  validateTitle,
  validateTitleImage,
  withoutMarkers,
  type Category,
  type LifetimeChange,
  type Note,
  type NoteDetails,
  type NoteTitle,
  type Tab,
  type TabMoveChange,
  NOTE_CHANGED_ELSEWHERE,
} from "@nwsnotes/shared";
import { ApiError, api } from "./api";
import { isWaiting, offlineApi } from "./offline";
import { noteBackground, noteHue } from "./colours";
import { ConfirmDialog } from "./ConfirmDialog";
import { DueDateDialog, dueOf, dueRequest, dueTitle, formatNoteDate, sameDue, type Due } from "./DueDateDialog";
import { autoAcceptingTabMoves, describeTabMoveChange, TabMoveDialog } from "./TabMoveDialog";
import { FormattedText } from "./FormattedText";
import { flashIgnoredTap } from "./ignoredTap";
import { useCollapsedCategories, useExtraFilters } from "./extraFilters";
import {
  childNotes,
  collapseTree,
  LONG_FORM_COLLAPSED_ID,
  LONG_FORM_FILTER_ID,
  longFormCategory,
  hierarchyTree,
  longFormTree,
  possibleParents,
  shortTitle,
  toggleLongFormTick,
  treeNoteIds,
  type TreeEntry,
} from "./parents";
import { ParentDialog, ParentPill } from "./ParentDialog";
import type { ExtraPill } from "./TagPills";
import { LongFormEditor } from "./LongFormEditor";
import type { Page } from "./route";
import { LeftTabStrip, LeftTabsToggle, type TabEntry } from "./Header";
import { useLongPress } from "./longPress";
import { useNoteDrag } from "./noteDrag";
import { SideColumn } from "./SideBySide";
import { columnRows, useColumnDrag } from "./columnDrag";
import { extendUndo, offerUndo } from "./undo";
import {
  columnCount,
  EXPANDED_AREA_HEIGHT,
  SHORT_AREA_HEIGHT,
  TALL_AREA_HEIGHT,
  useCustomAreaHeight,
  useFilterRowCollapsed,
  useFullTagList,
  useLeftTabsHidden,
  type ColumnsChoice,
} from "./stylusMode";

const LONG_FORM_TITLE_FIRST = "Set the long-form note's title first";
/** The add/edit area can't be dragged shorter than this (px). */
const MIN_AREA_HEIGHT = 60;
/** Room (px) always left above the add/edit area for the list when it's dragged taller. */
const MIN_LIST_ROOM = 120;
/** Dragged to within this many px of a standard height, the area snaps to it. */
const AREA_SNAP = 8;
import { INK_SCALE, StylusPad, type StylusPadHandle } from "./StylusPad";
import {
  BulkTagPicker,
  constraintsFor,
  missingRequiredCategory,
  selectedTagIds,
  selectionToFilters,
  TagPickers,
  MixedTagPicker,
  hasNoTagIn,
  noneCategories,
  type BulkTagChanges,
  type TagSelection,
} from "./TagPickers";
import { TagPills } from "./TagPills";

interface Props {
  notes: Note[];
  /** All categories, including the built-in Lifetime one. */
  categories: Category[];
  /** The selected tab, or undefined for "All". Only matching notes are listed. */
  selectedTab: Tab | undefined;
  /** Every tab (not "All"), so a note dragged onto one in edit-order mode can be moved into it. */
  tabs: Tab[];
  /** Whether the built-in "All" tab has Show in hierarchy on (other tabs keep theirs in `hierarchy`). */
  allTabHierarchy: boolean;
  /** The tabs set to "Left" ("All" first if it is), shown in a strip left of the filter row and list. */
  leftTabs: TabEntry[];
  onSelectTab: (id: number | undefined) => void;
  /** While a note is being edited or notes are being selected, the tabs can't be changed. */
  tabsBlocked: boolean;
  /** In stylus mode, new notes are written on a canvas instead of typed. */
  stylusMode: boolean;
  /** The Columns setting: one column, or as many balanced ones as fit at its width. */
  columns: ColumnsChoice;
  /** The dropdowns' selections for new notes, kept by the app so they survive visits to settings and edits. */
  tagSelection: TagSelection;
  onTagSelectionChange: (selection: TagSelection) => void;
  /** The note being edited, if any. The app keeps this so it can block changing tab meanwhile. */
  editingNote: Note | undefined;
  onEditStart: (note: Note) => void;
  onEditEnd: () => void;
  onNoteAdded: (note: Note) => void;
  /** A note was edited, archived, reinstated or binned. */
  onNoteUpdated: (note: Note) => void;
  /** Several notes changed at once (resetting the New tags); reload them. */
  onNotesChanged: () => void;
  /** The shared order of the notes, for every tab ("All" included). */
  noteOrder: number[];
  /** The note order changed (shown straight away, before it's saved). */
  onNoteOrderChanged: (noteOrder: number[]) => void;
  /** Multi-select mode started or ended; the app blocks the tabs and Settings while it's on, as during an edit. */
  onBulkChange: (active: boolean) => void;
  /** Whether there's unsaved work on the page (an edit, a long-form note, a title being written), which hides "Reload". */
  onUnsavedChange: (unsaved: boolean) => void;
  /** Whether the header's Undo button is greyed out: while a note or long-form note is open, or in multi-select. */
  onUndoBlockedChange: (blocked: boolean) => void;
  /** Whether the note being edited can't be saved by using another control (no title, or saving). */
  onEditLockChange: (locked: boolean) => void;
  /** The server can't be reached: bulk tag updates, note ordering and resetting New aren't available. */
  offline: boolean;
  /** Notes with changes still waiting to be sent; they show a clock by their date. */
  pendingIds: ReadonlySet<number>;
  /** A message from syncing offline changes, shown like the page's own notices. */
  syncNotice?: { text: string; error?: boolean; key: number };
  onSessionExpired: () => void;
  /** The long-form note the address says is open ("new" for one with no accepted title yet), or none. */
  openNote: number | "new" | undefined;
  /**
   * Changes the open long-form note in the address: `newEntry` when one is opened (so Back leaves it),
   * `replace` when a new one gets its id; otherwise as a page left (back to where it was opened from).
   */
  onOpenNoteChange: (note: number | "new" | undefined, options?: { replace?: boolean; newEntry?: boolean }) => void;
  /** Set here to say which history entries Back and Forward pass over: long-form notes Cancel deleted. */
  historySkip: RefObject<((page: Page) => boolean) | undefined>;
  /** Side-by-side tabs, when they're showing. */
  sideBySide?: SideBySideView;
}

const OFFLINE_HINT = "Not available offline";

/** The tags a tab filters on alone in their category (left off its notes' pills, as every note there has them). */
function aloneTagIds(filters: Tab["categories"]): number[] {
  return filters.filter((filter) => filter.tagIds.length === 1).map((filter) => filter.tagIds[0]!);
}

/** How far each level of Show in hierarchy indents a child note's title and pills (rem). */
const HIERARCHY_INDENT = 1.5;

/** Each note's indent in a hierarchy list, by id (only those indented at all). */
function treeDepths(tree: TreeEntry[]): Map<number, number> {
  return new Map(tree.filter(({ depth }) => depth > 0).map(({ note, depth }) => [note.id, depth]));
}

/** No filter-row choices (one object, so it stays the same between renders). */
const NO_EXTRA_SELECTION: TagSelection = {};

/** A list of notes as `noteItem` draws them: the one-tab list, or a side-by-side column. */
interface NoteListView {
  /** The notes it lists, in order (for "Move to top" and "Move to bottom"). */
  listed: Note[];
  /** What its tab is sorted by, if it's sorted ("Move to top" and "Move to bottom" stay within the note's group). */
  sortCategory: Category | undefined;
  /** Its tab's own filters and Properties rules (for the child-note counts). */
  tabFilters: Tab["categories"];
  tabProperties: number[];
  /** Tags left off its notes' pills: those its tab filters on alone in their category. */
  hideTagIds: number[];
  /** The note being dragged in this list, following the pointer. */
  drag?: { noteId: number; top: number; left: number; width: number; height: number };
  /** Whether any note is being dragged (the move buttons are greyed out meanwhile). */
  dragActive: boolean;
  /** Side by side: the column, which a long-form note's edit button opens its editor in. */
  column?: number;
  /** With Show in hierarchy: how far each listed note is indented (how many of its ancestors are listed above it). */
  depths?: Map<number, number>;
  /**
   * With Show in hierarchy (one-tab list only): the notes with notes under them in the list, each with a
   * caret that hides those notes (`collapsed`) or shows them again.
   */
  collapse?: { parents: ReadonlySet<number>; collapsed: ReadonlySet<number>; toggle: (noteId: number) => void };
  /** Handlers for a note's grip. */
  grip: (noteId: number) => Record<string, (event: ReactPointerEvent<HTMLElement>) => void>;
}

/** What the notes page shows side by side (see Specs/tabs.md): the columns and what their headers do. */
export interface SideBySideView {
  /** Each column's tab (undefined for "All"), with its entry as the dropdowns show it. */
  columns: { tab: Tab | undefined; entry: TabEntry }[];
  /** The Active column's index: its tab is the selected tab. */
  active: number;
  /** Every tab, for the column dropdowns. */
  tabEntries: TabEntry[];
  onActivate: (index: number) => void;
  onChoose: (index: number, tabId: number | undefined) => void;
  onExpand: (index: number) => void;
  /** With two columns and room for a third: the "…" menu's "Show a third tab". */
  onShowThird?: () => void;
  /** Why Settings (in the last column's "…" menu) can't be opened just now, if it can't. */
  settingsBlocked?: string;
  onSettings: () => void;
  /** The first column's place for the Undo button (there's no header strip side by side). */
  cornerRef: (element: HTMLElement | null) => void;
  /** The last column's place for the header icons, just left of its "…" menu. */
  iconsRef: (element: HTMLElement | null) => void;
}

/** A note's tags as dropdown selections: category id -> tag ids. */
function selectionFor(note: Note, categories: Category[]): TagSelection {
  return Object.fromEntries(
    categories.map((category) => [
      category.id,
      category.tags.filter((tag) => note.tagIds.includes(tag.id)).map((tag) => tag.id),
    ]),
  );
}

const OPEN_ELSEWHERE_HINT = "Already open in another column";

/** A long-form editor that's open: one-tab mode has at most one; side by side, there can be one in each column. */
interface OpenEditor {
  /** A fresh editor for each note opened. */
  key: number;
  /** The note being edited, or undefined when creating one. */
  note: Note | undefined;
  /** The note's id: its own, or once a new note's title has been accepted (undefined before then). */
  id: number | undefined;
  /** Side by side: the column it fills. Otherwise it's the one-tab editor, covering everything above the add area. */
  side: boolean;
  /** Side by side: the column it fills. */
  column: number;
  /** The note has just become long-form (its details get the focus). */
  converted?: boolean;
  /** A new note started from another long-form note: it goes inside that one (undefined: it wasn't saved, so the usual parent). */
  parentId?: number;
}

/** What opens when an editor has been finished for something else. */
interface NextEditor {
  /** A new note, inside this one. */
  parentId?: number;
  /** Or this note (Back or Forward, or Convert). */
  note?: Note;
  converted?: boolean;
}

/** Why an editor's column is hidden: the tablet was turned, or the window made narrower. */
type HeldReason = "turned" | "narrow";

let nextEditorKey = 1;

const NOTICE_MS = 4000;
/** Holding Add this long adds the note at the top of the tab. */

export function NotesPage({
  notes,
  categories,
  selectedTab,
  tabs,
  allTabHierarchy,
  leftTabs,
  onSelectTab,
  tabsBlocked,
  stylusMode,
  columns,
  tagSelection,
  onTagSelectionChange,
  editingNote,
  onEditStart,
  onEditEnd,
  onNoteAdded,
  onNoteUpdated,
  onNotesChanged,
  noteOrder,
  onNoteOrderChanged,
  onBulkChange,
  onUnsavedChange,
  onUndoBlockedChange,
  onEditLockChange,
  offline,
  pendingIds,
  syncNotice,
  onSessionExpired,
  openNote,
  onOpenNoteChange,
  historySkip,
  sideBySide,
}: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  /** The note list's width, for how many columns fit (worked out again whenever it changes). */
  const [listWidth, setListWidth] = useState(0);
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const observer = new ResizeObserver(() => {
      setListWidth(list.clientWidth);
      setListHeight(list.clientHeight);
    });
    observer.observe(list);
    return () => observer.disconnect();
    // Side by side, the one-tab list isn't there; it's a new one when it comes back.
  }, [sideBySide === undefined]);
  /** The note list's visible height: with several columns, each is filled to this before the next one starts. */
  const [listHeight, setListHeight] = useState(0);
  const columnTotal = columnCount(columns, listWidth);
  const columnsRef = useRef<HTMLUListElement>(null);
  /**
   * With several columns, the first is filled down to the bottom of the list before notes go on into the next.
   * Once every column is full, they're balanced instead and the list scrolls up and down as before.
   */
  const fitColumns = useCallback(() => {
    const ul = columnsRef.current;
    const list = listRef.current;
    if (!ul || !list) return;
    // Trying the list's height below briefly leaves nothing to scroll, so the browser would jump the list to the
    // top (e.g. on the once-a-minute re-render for due dates): where it was scrolled to is put back afterwards.
    const scroll = list.scrollTop;
    if (columnTotal <= 1) {
      ul.style.height = "";
      ul.style.columnFill = "";
    } else {
      ul.style.columnFill = "auto";
      ul.style.height = `${list.clientHeight}px`;
      // More notes than the columns hold at that height spill out to the side: balance them instead.
      if (ul.scrollWidth > ul.clientWidth + 1) {
        ul.style.height = "";
        ul.style.columnFill = "balance";
      }
    }
    list.scrollTop = scroll;
    // The browser only draws the line between columns where there are notes on both sides, so when the columns
    // to the right are empty, the notes in the last column with any get a line down their own right-hand edge.
    // (The note being dragged floats above the list, so it isn't in a column.)
    const rows = [...ul.children].filter((li) => !li.classList.contains("dragging"));
    const lefts = rows.map((li) => Math.round(li.getBoundingClientRect().left));
    const lastLeft = Math.max(...lefts);
    const emptyColumns = columnTotal > 1 && new Set(lefts).size < columnTotal;
    for (const li of ul.children) li.toggleAttribute("data-last-column", false);
    rows.forEach((li, i) => li.toggleAttribute("data-last-column", emptyColumns && lefts[i] === lastLeft));
  }, [columnTotal]);
  useLayoutEffect(fitColumns);
  const inputRef = useRef<HTMLInputElement>(null);
  const padRef = useRef<StylusPadHandle>(null);
  const [title, setTitle] = useState("");
  /** The tags chosen while editing a note (the new-note choices are kept separately and come back afterwards). */
  const [editSelection, setEditSelection] = useState<TagSelection>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  /** A short message over the bottom of the list, e.g. when a new note is hidden by the filters. */
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  /** The note whose archive / reinstate / bin button is being handled. */
  const [busyNoteId, setBusyNoteId] = useState<number>();
  /** Side by side (see Specs/long-form.md, "Long-form notes side by side"): a column per tab, each of which can have its own editor open. */
  const sideBySideOn = sideBySide !== undefined;
  /** The open long-form editors: at most one in one-tab mode, side by side one per column. */
  const [editors, setEditors] = useState<OpenEditor[]>([]);
  const editorsRef = useRef(editors);
  editorsRef.current = editors;
  /** The key of the editor whose note new regular notes go inside: side by side, the one whose parent button is selected. */
  const [selectedEditor, setSelectedEditor] = useState<number>();
  /** The one editor of one-tab mode. */
  const oneTabEditor = editors.find((editor) => !editor.side);
  /** The editor whose note new regular notes go inside: the one open in one-tab mode, or the selected one side by side. */
  const parentEditor = sideBySideOn ? editors.find((editor) => editor.key === selectedEditor) : oneTabEditor;
  /** The note new regular notes go inside, once its title has been accepted. */
  const longFormId = parentEditor?.id;
  /** One-tab mode, before a new long-form note's title is first accepted: regular notes can't be added. */
  const addBlocked = oneTabEditor !== undefined && oneTabEditor.id === undefined;

  /** Edit-order mode: notes get grips for dragging. Not remembered; never on "All". */
  const [ordering, setOrdering] = useState(false);

  /**
   * Multi-select (list-check) mode, for bulk tag editing: the selected notes and the pills clicked so
   * far. Undefined when it's off. It never overlaps editing, a long-form note or edit-order mode.
   */
  const [bulk, setBulk] = useState<{ noteIds: number[]; changes: BulkTagChanges }>();
  const bulkActive = bulk !== undefined;
  /** Whether the new-note canvas has writing on it, so list-check can't start over an unsaved note. */
  const [padInked, setPadInked] = useState(false);

  const onBulkChangeRef = useRef(onBulkChange);
  onBulkChangeRef.current = onBulkChange;
  useEffect(() => onBulkChangeRef.current(bulkActive), [bulkActive]);
  // Leaving the page ends it, so the tabs aren't left blocked.
  useEffect(() => () => onBulkChangeRef.current(false), []);

  const unsaved = editingNote !== undefined || editors.length > 0 || bulkActive || title.trim() !== "" || padInked;
  const onUnsavedChangeRef = useRef(onUnsavedChange);
  onUnsavedChangeRef.current = onUnsavedChange;
  useEffect(() => onUnsavedChangeRef.current(unsaved), [unsaved]);
  useEffect(() => () => onUnsavedChangeRef.current(false), []);
  const undoBlocked = editingNote !== undefined || editors.length > 0 || bulkActive;
  const onUndoBlockedChangeRef = useRef(onUndoBlockedChange);
  onUndoBlockedChangeRef.current = onUndoBlockedChange;
  useEffect(() => onUndoBlockedChangeRef.current(undoBlocked), [undoBlocked]);
  useEffect(() => () => onUndoBlockedChangeRef.current(false), []);

  /** The new-note dropdowns as they were when the long-form editor opened (and on which tab), to put back when it closes. */
  const selectionBeforeLongForm = useRef<{ tabId: number | undefined; selection: TagSelection }>(undefined);

  /**
   * Opens the long-form editor for `note` (or a new one): one-tab mode, as a new history entry; side by
   * side, in `column` (the Active one by default), where it fills the column. `converted` when the note
   * has just become long-form (its details get the focus).
   */
  function openLongForm(note: Note | undefined, options: { converted?: boolean; column?: number } = {}) {
    if (sideBySide) {
      openInColumn(options.column ?? sideBySide.active, note, { converted: options.converted });
      return;
    }
    showLongForm(note, { converted: options.converted });
    onOpenNoteChange(note?.id ?? "new", { newEntry: true });
  }

  /** Side by side: opens `note` (or a new one) in `column`, first finishing (as Finish does) any editor already open there. */
  function openInColumn(column: number, note: Note | undefined, options: { converted?: boolean; parentId?: number } = {}) {
    const open = editorsRef.current.find((editor) => editor.column === column);
    if (open) void finishFor(open.key, { note, ...options }, false);
    else showSideEditor(column, note, options);
  }

  /** Side by side: shows the editor in `column`. An existing note becomes the selected parent; a new one waits for its title. */
  function showSideEditor(column: number, note: Note | undefined, options: { converted?: boolean; parentId?: number }) {
    setOrdering(false);
    const editor: OpenEditor = { key: nextEditorKey++, note, id: note?.id, side: true, column, ...options };
    setEditors((was) => [...was.filter((other) => other.column !== column), editor]);
    if (note) selectEditor(editor.key, column);
  }

  /**
   * Shows the one-tab long-form editor for `note` (or a new one, inside `parentId`), from the add area as
   * it is or, when one was already open, as it was before that.
   */
  function showLongForm(note: Note | undefined, options: { converted?: boolean; parentId?: number } = {}) {
    setOrdering(false);
    setEditors((was) => [...was.filter((editor) => editor.side), { key: nextEditorKey++, note, id: note?.id, side: false, column: 0, ...options }]);
    if (!selectionBeforeLongForm.current) selectionBeforeLongForm.current = { tabId: selectedTab?.id, selection: tagSelection };
    const before = selectionBeforeLongForm.current;
    startChildTags(before.tabId === selectedTab?.id ? before.selection : {});
  }

  /**
   * Child notes can have any tags: the dropdowns start on the tab's tags (from `selection`, with the
   * tab's `fixed` tags), then are no longer locked.
   */
  function startChildTags(selection: TagSelection, fixed = constraints) {
    const chosen = selectedTagIds(userCategories, selection, fixed);
    onTagSelectionChange(
      Object.fromEntries(userCategories.map((category) => [category.id, category.tags.filter((tag) => chosen.includes(tag.id)).map((tag) => tag.id)])),
    );
  }

  /** Each open editor's Finish (set by the editor), by key. */
  const finishers = useRef(new Map<number, { current: ((close?: boolean) => Promise<boolean>) | undefined }>());
  function finisherFor(key: number) {
    let finisher = finishers.current.get(key);
    if (!finisher) finishers.current.set(key, (finisher = { current: undefined }));
    return finisher;
  }
  /**
   * Set while an open long-form note is being finished for something else, by the editor's key: then a new
   * one opens inside `parentId` (the finished note, if it was saved), or `note` opens (Back or Forward to
   * it, or Convert).
   */
  const nextEditor = useRef(new Map<number, NextEditor>());
  /** Set while the one-tab long-form note is being finished because Back or Forward left it: the address has already changed. */
  const leftByHistory = useRef(false);
  /** Long-form notes deleted by Cancel: Back and Forward pass over them. */
  const cancelledNotes = useRef(new Set<number>());
  /** What the one-tab editor shows, as the address puts it. */
  const editorNote: number | "new" | undefined = oneTabEditor ? (oneTabEditor.id ?? "new") : undefined;
  const editorNoteRef = useRef(editorNote);
  editorNoteRef.current = editorNote;
  historySkip.current = (page) =>
    page.name === "notes" &&
    ((typeof page.note === "number" && cancelledNotes.current.has(page.note)) || (page.note === "new" && editorNoteRef.current !== "new"));

  /**
   * Finishes the open long-form note `key` (as Finish does) for something else, set up in `nextEditor` and
   * `leftByHistory`. If it can't be finished (a refused save) it stays open, nothing else happens, and the
   * address goes back to it.
   */
  async function finishFor(key: number, next: NextEditor | undefined, byHistory: boolean): Promise<boolean> {
    const finish = finishers.current.get(key)?.current;
    const was = editorNoteRef.current;
    if (!finish) {
      if (byHistory && was !== undefined) onOpenNoteChange(was, { newEntry: true });
      return false;
    }
    if (next) nextEditor.current.set(key, next);
    else nextEditor.current.delete(key);
    leftByHistory.current = byHistory;
    if (await finish()) return true;
    nextEditor.current.delete(key);
    leftByHistory.current = false;
    if (byHistory && was !== undefined) onOpenNoteChange(was, { newEntry: true });
    return false;
  }

  /** Finishes the one-tab editor, if it's open (see `finishFor`). */
  function finishOneTab(next: NextEditor | undefined, byHistory: boolean): Promise<boolean> {
    const key = editorsRef.current.find((editor) => !editor.side)?.key;
    return key === undefined ? Promise.resolve(false) : finishFor(key, next, byHistory);
  }

  /**
   * "Create long-form note": one-tab mode, with one open it's finished (as Finish does), then a new one opens,
   * inside it. Side by side, the new note opens in the Active column, finishing that column's editor first
   * (the others are left alone). If it can't be finished (a refused save), it stays open and nothing new starts.
   */
  function createLongForm() {
    if (!sideBySide) {
      if (oneTabEditor) void finishOneTab({ parentId: longFormId }, false);
      else openLongForm(undefined);
      return;
    }
    const open = editorsRef.current.find((editor) => editor.column === sideBySide.active);
    if (open) void finishFor(open.key, { parentId: open.id }, false);
    else showSideEditor(sideBySide.active, undefined, {});
  }

  /** The long-form editor `key` closed: back to the add area, or straight on to the next long-form note. */
  function longFormFinished(key: number, deleted: boolean | undefined) {
    const editor = editorsRef.current.find((other) => other.key === key);
    if (!editor) return;
    if (deleted && editor.id !== undefined) cancelledNotes.current.add(editor.id);
    const next = nextEditor.current.get(key);
    nextEditor.current.delete(key);
    finishers.current.delete(key);
    const byHistory = leftByHistory.current;
    leftByHistory.current = false;
    if (editor.side) {
      // No other editor takes over as the parent: none is selected.
      setEditors((was) => was.filter((other) => other.key !== key));
      setSelectedEditor((was) => (was === key ? undefined : was));
      if (next && sideBySideOn) showSideEditor(editor.column, next.note, { converted: next.converted, parentId: next.parentId });
      return;
    }
    if (next?.note) {
      showLongForm(next.note);
    } else if (next) {
      showLongForm(undefined, { parentId: next.parentId });
      onOpenNoteChange("new", { newEntry: true });
    } else {
      closeLongForm();
      if (!byHistory) onOpenNoteChange(undefined);
    }
  }

  function closeLongForm() {
    setEditors((was) => was.filter((editor) => editor.side));
    const before = selectionBeforeLongForm.current;
    selectionBeforeLongForm.current = undefined;
    onTagSelectionChange(before && before.tabId === selectedTab?.id ? before.selection : {});
  }

  /** An editor saved a version of its note (`created` the first time, when its title is accepted). */
  function editorSaved(key: number, note: Note, created: boolean) {
    if (created) {
      onNoteAdded(note);
    } else {
      onNoteUpdated(note);
    }
    setEditors((was) => (was.some((editor) => editor.key === key && editor.id !== note.id) ? was.map((editor) => (editor.key === key ? { ...editor, id: note.id } : editor)) : was));
    if (!created) return;
    const editor = editorsRef.current.find((other) => other.key === key);
    // A new note's address gets its id once its title is accepted (one-tab mode); side by side it becomes the selected parent.
    if (editor?.side) selectEditor(key, editor.column);
    else if (!editor?.side) onOpenNoteChange(note.id, { replace: true });
  }

  // ---- Side by side: which editor is the parent of new notes (Specs/long-form.md, "Long-form notes side by side") ----

  /** Makes the editor the parent of new regular notes (unselecting any other), and its column the Active one. */
  function selectEditor(key: number, column: number) {
    setSelectedEditor(key);
    sideBySide?.onActivate(column);
  }

  /** The editor's parent button: selects it, or (when it's the selected one) unselects it, leaving the Active column as it is. */
  function toggleParent(key: number) {
    const editor = editorsRef.current.find((other) => other.key === key);
    if (!editor || editor.id === undefined) return;
    if (selectedEditor === key) setSelectedEditor(undefined);
    else selectEditor(key, editor.column);
  }

  /**
   * A click or typing in an editor whose column isn't Active makes the column Active and (once its title
   * is accepted) the editor the parent. In the Active column it changes nothing: an editor whose parent
   * button is off is only selected again by that button, which does its own work.
   */
  function interactEditor(key: number, event: SyntheticEvent) {
    if (!sideBySide || (event.target as Element).closest?.(".lf-parent-button")) return;
    const editor = editorsRef.current.find((other) => other.key === key);
    if (!editor || editor.column === sideBySide.active) return;
    if (editor.id !== undefined) selectEditor(key, editor.column);
    else sideBySide.onActivate(editor.column);
  }

  /** A press on a column's notes makes it Active (and so unselects the parent). */
  function pressColumn(column: number) {
    if (sideBySide && column !== sideBySide.active) sideBySide.onActivate(column);
  }

  // Another column becoming Active (a click, Back or Forward, the selected tab deleted) unselects the parent,
  // unless it's the parent's own column: so the selected parent is always in the Active column.
  const activeColumn = sideBySide?.active;
  const wasActiveColumn = useRef(activeColumn);
  useEffect(() => {
    const was = wasActiveColumn.current;
    wasActiveColumn.current = activeColumn;
    if (was === undefined || was === activeColumn) return;
    setSelectedEditor((key) => (editorsRef.current.find((editor) => editor.key === key)?.column === activeColumn ? key : undefined));
  }, [activeColumn]);

  // When an editor becomes the parent, the add area's dropdowns are reset to its column's tab's tags and
  // unlocked, as when a long-form note opens in one-tab mode (again each time it moves to another column's
  // editor). With none selected, they're back to normal: the Active tab's tags, locked.
  const parentKey = parentEditor?.key;
  const hadParent = useRef(false);
  useEffect(() => {
    if (!sideBySideOn) {
      if (hadParent.current) {
        hadParent.current = false;
        onTagSelectionChange({});
      }
      return;
    }
    if (parentKey === undefined) {
      if (hadParent.current) {
        hadParent.current = false;
        onTagSelectionChange({});
      }
      return;
    }
    hadParent.current = true;
    const column = editorsRef.current.find((editor) => editor.key === parentKey)?.column;
    const tab = column === undefined ? undefined : sideBySide?.columns[column]?.tab;
    startChildTags({}, constraintsFor(tab?.categories ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parentKey, selectedTab?.id, sideBySideOn]);

  // ---- Side by side: editors whose column goes, and the screen turning (Specs/long-form.md, "Long-form notes side by side") ----

  /** How many columns show (none in one-tab mode). */
  const shownColumns = sideBySide?.columns.length ?? 0;
  /** Editors whose column isn't showing: the window got narrower, or the tablet was turned, and they couldn't be finished. */
  const [held, setHeld] = useState<Record<number, HeldReason>>({});
  const isHeld = (editor: OpenEditor) => editor.side && editor.column >= shownColumns;

  // The screen turning (as `screen.orientation` says, not just the window's size) is told apart from a window
  // made narrower: a turned screen holds a column that no longer fits, a narrower window finishes it.
  const orientationType = useRef(screen.orientation?.type);
  /** When the screen was last turned: a column going just after that is held, not finished. */
  const turnedAt = useRef(-Infinity);
  const justTurned = () => performance.now() - turnedAt.current < 2000;
  useEffect(() => {
    const check = () => {
      const type = screen.orientation?.type;
      if (type !== orientationType.current) turnedAt.current = performance.now();
      orientationType.current = type;
    };
    window.addEventListener("resize", check);
    screen.orientation?.addEventListener?.("change", check);
    return () => {
      window.removeEventListener("resize", check);
      screen.orientation?.removeEventListener?.("change", check);
    };
  }, []);

  // Columns that go: their editors are finished (as Finish does); one that can't be (a refused save), or on a
  // tablet that was turned, is held: hidden but kept as it is, with a notice, until it can be shown or finished.
  useEffect(() => {
    const going = editorsRef.current.filter((editor) => editor.side && editor.column >= shownColumns);
    setHeld((was) => {
      const next: Record<number, HeldReason> = {};
      for (const editor of going) next[editor.key] = was[editor.key] ?? (justTurned() ? "turned" : "narrow");
      return Object.keys(next).length === Object.keys(was).length && Object.keys(next).every((key) => was[Number(key)] === next[Number(key)]) ? was : next;
    });
    if (going.length === 0) return;
    // Hidden, so none of them is the selected parent.
    setSelectedEditor((key) => (going.some((editor) => editor.key === key) ? undefined : key));
    if (justTurned()) return;
    for (const editor of going) if (!held[editor.key]) void finishFor(editor.key, undefined, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownColumns]);

  /**
   * Finishes every open editor (as their Finish buttons do), then does `action`: leaving side by side
   * (Expand, Settings). If any can't be finished, all stay open and `action` isn't done, nor later.
   */
  async function finishAllThen(action: () => void) {
    const open = editorsRef.current.filter((editor) => editor.side);
    if (open.length === 0) {
      action();
      return;
    }
    // First every editor saves (staying open): if any can't, none is closed. Only then do they all close.
    const saved = await Promise.all(open.map((editor) => finishers.current.get(editor.key)?.current?.(false) ?? false));
    if (!saved.every(Boolean)) return;
    const closed = await Promise.all(open.map((editor) => finishFor(editor.key, undefined, false)));
    if (closed.every(Boolean)) action();
  }

  // While any editor is open (either mode) the screen is locked to the orientation it was in when the first
  // one opened, so turning the tablet changes nothing. Only where the browser allows it (an installed app, or fullscreen).
  const anyEditor = editors.length > 0;
  useEffect(() => {
    const orientation = screen.orientation as (ScreenOrientation & { lock?: (type: string) => Promise<void> }) | undefined;
    if (!anyEditor || !orientation?.lock) return;
    orientation.lock(orientation.type).catch(() => undefined);
    return () => {
      try {
        orientation.unlock();
      } catch {
        // Not locked (or not allowed): nothing to undo.
      }
    };
  }, [anyEditor]);

  // A one-tab editor still open when the columns come back (the window widened, and it couldn't be finished) is finished.
  useEffect(() => {
    if (sideBySideOn && editorsRef.current.some((editor) => !editor.side)) void finishOneTab(undefined, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sideBySideOn]);

  // In stylus mode, while any editor is open side by side, finger and palm touches outside the Active column
  // are ignored (they don't make another column Active, open a note or press anything there); a stylus or mouse
  // works everywhere. Ignored taps on buttons flash red, as elsewhere in stylus mode.
  const palmGuard = stylusMode && sideBySideOn && editors.some((editor) => editor.side);
  const activeColumnNow = useRef(sideBySide?.active);
  activeColumnNow.current = sideBySide?.active;
  useEffect(() => {
    if (!palmGuard) return;
    const ignore = (event: Event) => {
      const target = event.target instanceof Element ? event.target : undefined;
      // A question being asked (a dialog) is answered with a finger as usual.
      if ((event as PointerEvent).pointerType !== "touch" || !target || target.closest("dialog")) return;
      const column = target.closest("[data-column]");
      if (!column || Number((column as HTMLElement).dataset.column) === activeColumnNow.current) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type === "click") flashIgnoredTap(target);
    };
    document.addEventListener("pointerdown", ignore, true);
    document.addEventListener("click", ignore, true);
    return () => {
      document.removeEventListener("pointerdown", ignore, true);
      document.removeEventListener("click", ignore, true);
    };
  }, [palmGuard]);

  /**
   * Back, Forward, a reload or a link changed which long-form note the address says is open: the editor
   * follows, finishing the open one first (as Finish does). A note that's gone, or in the Bin, can't open:
   * it's left out of the address, with a notice. Side by side the address doesn't name editors.
   */
  const followOpenNote = useRef<(target: number | "new" | undefined) => void>(undefined);
  followOpenNote.current = (target) => {
    if (sideBySideOn || target === editorNoteRef.current) return;
    if (target === undefined) {
      void finishOneTab(undefined, true);
      return;
    }
    const note = target === "new" ? undefined : notes.find((n) => n.id === target);
    if (!note || !isLongForm(note) || lifetimeOf(note) === LIFETIME_BIN) {
      if (editorNoteRef.current !== undefined) void finishOneTab(undefined, true);
      onOpenNoteChange(undefined, { replace: true });
      if (target !== "new" && (!note || lifetimeOf(note) === LIFETIME_BIN)) setNotice({ text: "That note has been deleted." });
      return;
    }
    if (editorNoteRef.current === undefined) showLongForm(note);
    else void finishOneTab({ note }, true);
  };
  useEffect(() => followOpenNote.current?.(openNote), [openNote]);

  /** The kind of pointer that last touched the new-note controls, for browsers whose clicks don't say. */
  const lastPointerType = useRef("");
  const [savedExtraSelection, setExtraSelection] = useExtraFilters(selectedTab?.id);
  /** Side by side there's no filter row: its choices are kept for one-tab mode, but don't apply. */
  const extraSelection = sideBySide ? NO_EXTRA_SELECTION : savedExtraSelection;
  /** The left strip is hidden by the eye button above it (in the header). */
  const [leftTabsHidden] = useLeftTabsHidden();
  const [fullTagListSetting, setFullTagList] = useFullTagList();
  /**
   * While a long-form note with handwritten details is open, the area is collapsed (more room for the
   * canvas) and can't be expanded; the remembered setting isn't changed, so it comes back afterwards.
   */
  const handwrittenLongForm = editors.some((editor) => (editor.note ? editor.note.detailsImage !== undefined : stylusMode));
  /** A height the add/edit area has been dragged to (remembered on this device), if not a standard one. */
  const [customAreaHeight, setCustomAreaHeight] = useCustomAreaHeight();
  /** The height while the divider is being dragged (saved when it's let go). */
  const [dragAreaHeight, setDragAreaHeight] = useState<number>();
  /** The height chosen for the add/edit area: dragged to, or one of the two standard heights. */
  const chosenAreaHeight = dragAreaHeight ?? customAreaHeight ?? (fullTagListSetting ? TALL_AREA_HEIGHT : SHORT_AREA_HEIGHT);
  /** The add/edit area's height just now (the short height, unless it's already lower, while a handwritten long-form note is open). */
  const areaHeight = handwrittenLongForm ? Math.min(SHORT_AREA_HEIGHT, chosenAreaHeight) : chosenAreaHeight;
  /** Whether the add/edit area is expanded (full-tag-list mode, with its extra buttons) just now: 180px or taller. */
  const fullTagList = !handwrittenLongForm && areaHeight >= EXPANDED_AREA_HEIGHT;
  /** The page, measured to keep the list some room when the add/edit area is dragged taller. */
  const notesPageRef = useRef<HTMLDivElement>(null);
  /** The area's height can't be changed with a handwritten long-form note open, nor in multi-select. */
  const areaResizeDisabled = handwrittenLongForm || bulkActive;

  function clampAreaHeight(height: number) {
    const pageHeight = notesPageRef.current?.clientHeight ?? window.innerHeight;
    const max = Math.max(TALL_AREA_HEIGHT, pageHeight - MIN_LIST_ROOM);
    return Math.round(Math.min(max, Math.max(MIN_AREA_HEIGHT, height)));
  }

  function snapAreaHeight(height: number) {
    for (const standard of [SHORT_AREA_HEIGHT, TALL_AREA_HEIGHT]) {
      if (Math.abs(height - standard) <= AREA_SNAP) return standard;
    }
    return height;
  }

  /** Remembers the area's height: a standard one as the full-tag-list setting, any other as a custom height. */
  function saveAreaHeight(height: number) {
    if (height === SHORT_AREA_HEIGHT || height === TALL_AREA_HEIGHT) {
      setFullTagList(height === TALL_AREA_HEIGHT);
      setCustomAreaHeight(undefined);
    } else {
      setCustomAreaHeight(height);
    }
  }

  /**
   * Dragging the divider with a mouse or stylus (not a finger): up makes the area taller, down shorter.
   * Saved when it's let go.
   */
  function startAreaResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (areaResizeDisabled || event.button !== 0 || event.pointerType === "touch") return;
    event.preventDefault();
    const handle = event.currentTarget;
    const pointerId = event.pointerId;
    const startY = event.clientY;
    const startHeight = areaHeight;
    let latest = startHeight;
    try {
      handle.setPointerCapture(pointerId);
    } catch {
      // Not capturable (e.g. the pointer already went): the drag still follows it over the handle.
    }
    function move(moveEvent: PointerEvent) {
      if (moveEvent.pointerId !== pointerId) return;
      latest = snapAreaHeight(clampAreaHeight(startHeight + startY - moveEvent.clientY));
      setDragAreaHeight(latest);
    }
    function end(endEvent: PointerEvent) {
      if (endEvent.pointerId !== pointerId) return;
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      if (latest !== startHeight) saveAreaHeight(latest);
      setDragAreaHeight(undefined);
    }
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  /**
   * The chevrons over the divider. At a standard height, one toggles to the other; dragged below the
   * short height or above the tall one, one goes back to it; dragged between them, one goes to each.
   */
  const areaToggle = (direction: "up" | "down", label: string, target: number, pressed?: boolean) => (
    <button
      key={direction}
      type="button"
      className="area-toggle"
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      // Not with a handwritten long-form note open (the area stays short for its canvas), nor in
      // multi-select, which needs the pills. With a typed long-form note it can be changed.
      disabled={areaResizeDisabled}
      onClick={() => saveAreaHeight(target)}
    >
      <FontAwesomeIcon icon={direction === "up" ? faChevronUp : faChevronDown} />
    </button>
  );
  const areaToggles =
    areaHeight === SHORT_AREA_HEIGHT
      ? [areaToggle("up", "Show all tags", TALL_AREA_HEIGHT, false)]
      : areaHeight === TALL_AREA_HEIGHT
        ? [areaToggle("down", "Show tag dropdowns", SHORT_AREA_HEIGHT, true)]
        : areaHeight < SHORT_AREA_HEIGHT
          ? [areaToggle("up", "Grow to the short height", SHORT_AREA_HEIGHT)]
          : areaHeight > TALL_AREA_HEIGHT
            ? [areaToggle("down", "Shrink to the tall height", TALL_AREA_HEIGHT)]
            : [
                areaToggle("up", "Grow to the tall height", TALL_AREA_HEIGHT),
                areaToggle("down", "Shrink to the short height", SHORT_AREA_HEIGHT),
              ];
  /** The add/edit area's categories shown as dropdowns rather than pills, for this tab (remembered on this device). */
  const [collapsedCategories, setCollapsedCategories] = useCollapsedCategories(selectedTab?.id);

  /**
   * The canvas is shown in stylus mode, and when editing a handwritten note whatever the mode. Neither
   * it nor the title box shows in multi-select mode.
   */
  const showCanvas = !bulkActive && (editingNote ? editingNote.titleImage !== undefined : stylusMode);
  /** Categories with a dropdown in the new-note area: not the built-in Lifetime one. */
  const userCategories = useMemo(() => categories.filter((category) => !category.system), [categories]);

  /**
   * While the canvas is showing, finger and palm taps on the new-note controls (Add/Update, Cancel,
   * Clear, the tag dropdowns and their lists) do nothing, so a hand resting on the screen while writing
   * can't press anything. Only taps are stopped: fingers can still scroll the area. Keyboard use isn't affected.
   */
  function ignoreTouchWhileWriting(event: ReactMouseEvent) {
    if (!showCanvas) return;
    const click = event.nativeEvent as Partial<PointerEvent>;
    const pointerType = "pointerType" in click ? click.pointerType : lastPointerType.current;
    if (pointerType === "touch") {
      event.preventDefault();
      event.stopPropagation();
      flashIgnoredTap(event.target);
    }
  }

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
  const extraCategories = useMemo(
    () => categories.filter((category) => !tabFilters.some((filter) => filter.categoryId === category.id)),
    [categories, tabFilters],
  );
  const allFilters = useMemo(
    () => [...tabFilters, ...selectionToFilters(extraCategories, extraSelection)],
    [tabFilters, extraCategories, extraSelection],
  );
  /** The filter row's dropdowns with "(None)" ticked: listed notes have none of their tags. */
  const noneFilters = useMemo(() => noneCategories(extraCategories, extraSelection), [extraCategories, extraSelection]);

  // Hidden notes aren't changed, just not listed. Bin notes are hidden unless a filter ticks Bin.
  // Every tab ("All" included) lists the notes in the shared order, then any unordered ones in creation order.
  /** Search: on while the box is shown; its text narrows the list further. Kept across tabs, not remembered. */
  const [searchOn, setSearchOn] = useState(false);
  const [searchText, setSearchText] = useState("");
  const searchWords = useMemo(() => searchText.toLowerCase().split(/\s+/).filter(Boolean), [searchText]);
  // Side by side there's no search: an open one is closed.
  useEffect(() => {
    if (!sideBySideOn) return;
    setSearchOn(false);
    setSearchText("");
  }, [sideBySideOn]);

  /** The time due dates are compared with, updated each minute so they turn bold, then red, by themselves
   * (and the Properties filter's due-date rules follow along). */
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  /** The filter row's ticked "Properties" rules (kept with the row's tag choices, under a made-up category id). */
  const properties = useMemo(() => validProperties(extraSelection[PROPERTIES_CATEGORY_ID]), [extraSelection]);
  /** What the Properties rules are checked against: the time, and which notes have child notes. */
  const propertyContext = useMemo(() => ({ now, parentIds: parentNoteIds(notes) }), [now, notes]);
  /** The tab's own Properties rules (its definition's, not the filter row's): notes must match both. */
  const tabProperties = useMemo(() => validProperties(selectedTab?.properties), [selectedTab]);
  const inTabProperties = useCallback(
    (note: Note) => noteMatchesProperties(note, tabProperties, propertyContext),
    [tabProperties, propertyContext],
  );

  /**
   * The "Long-form" dropdown's options: the long-form notes this tab shows when the filter row is clear,
   * as a tree (each one's long-form child notes indented under it). With none, there's no dropdown.
   */
  const longFormOptions = useMemo(
    () => longFormTree(notes.filter((note) => isLongForm(note) && noteMatchesFilters(note, tabFilters) && inTabProperties(note)), noteOrder),
    [notes, tabFilters, inTabProperties, noteOrder],
  );
  /** The ticked long-form notes (kept with the row's tag choices, under a made-up category id), if they're still options. */
  const longFormTicks = useMemo(() => {
    const options = new Set(longFormOptions.map(({ note }) => note.id));
    return (extraSelection[LONG_FORM_FILTER_ID] ?? []).filter((id) => options.has(id));
  }, [extraSelection, longFormOptions]);
  /** While some are ticked, only the notes in their trees are listed: them, and every note under them. */
  const longFormShown = useMemo(() => (longFormTicks.length > 0 ? treeNoteIds(notes, longFormTicks) : undefined), [notes, longFormTicks]);
  const inLongFormTree = useCallback((note: Note) => longFormShown === undefined || longFormShown.has(note.id), [longFormShown]);
  /** Ticks or unticks a long-form note in the filter (ticking it ticks the notes under it too). */
  function tickLongForm(noteId: number, tick: boolean) {
    setExtraSelection({ ...extraSelection, [LONG_FORM_FILTER_ID]: toggleLongFormTick(notes, longFormTicks, noteId, tick) });
  }
  /** Ticks only this long-form note in the filter, unticking any others (the child-count pill). */
  function tickOnlyLongForm(noteId: number) {
    setExtraSelection({ ...extraSelection, [LONG_FORM_FILTER_ID]: [noteId] });
  }

  /**
   * Show in hierarchy, each tab's own setting ("All" too, set on its settings page): child notes are listed
   * under their parents, indented. Not in edit-order mode, where the list is flat so any note can be dragged anywhere.
   */
  const showHierarchy = useCallback((tab: Tab | undefined) => (tab ? tab.hierarchy === true : allTabHierarchy), [allTabHierarchy]);
  const hierarchyOn = showHierarchy(selectedTab) && !ordering;
  /**
   * With Show in hierarchy (and the filter row, so not side by side): the notes whose caret hides the notes
   * under them (kept with the row's choices, under a made-up id), if they're still Long-form options.
   */
  const collapsedIds = useMemo(() => {
    if (!hierarchyOn) return new Set<number>();
    const options = new Set(longFormOptions.map(({ note }) => note.id));
    return new Set((extraSelection[LONG_FORM_COLLAPSED_ID] ?? []).filter((id) => options.has(id)));
  }, [hierarchyOn, extraSelection, longFormOptions]);
  /** Hides the notes under this one in the list (a caret, or the Long-form filter's grey tick), or shows them again. */
  function toggleCollapsed(noteId: number) {
    // The note stays where it is in the window while the notes under it come and go (see the list's scrolling below).
    const list = listRef.current;
    const row = list?.querySelector(`[data-note-id="${noteId}"]`);
    if (list && row) collapseAnchor.current = { noteId, top: row.getBoundingClientRect().top - list.getBoundingClientRect().top };
    const next = new Set(collapsedIds);
    if (!next.delete(noteId)) next.add(noteId);
    setExtraSelection({ ...extraSelection, [LONG_FORM_COLLAPSED_ID]: [...next] });
  }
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
  /** Collapsed notes that have notes under them in the list: their caret points right, and the Long-form filter shows them with a grey tick. */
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
      column.tab?.sortCategoryId ?? null,
      column.tab?.hierarchy ?? null,
    ]),
  );
  const columnTrees = useMemo(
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
              showHierarchy(column.tab) && !ordering,
            ),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [columnFiltersKey, sideBySide?.active, visibleTree, notes, noteOrder, showHierarchy, ordering, sortCategoryOf, propertyContext],
  );
  const columnNotes = useMemo(() => columnTrees?.map((tree) => tree.map(({ note }) => note)), [columnTrees]);
  const columnDepths = useMemo(() => columnTrees?.map(treeDepths), [columnTrees]);

  /** The filter row's ticked tags, as filters (the reset button only shows while there are some). */
  const extraFilters = useMemo(() => selectionToFilters(extraCategories, extraSelection), [extraCategories, extraSelection]);

  /** Whether the row narrows the list at all: a tag, "(None)", property or long-form note ticked (the reset button shows, and the row is yellow). */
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
    // The Long-form dropdown's: the notes listed if that long-form note were the only one ticked.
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

  /** The extra pills after a note's tags: "Long Form", its parent's title, and a long-form note's child count. */
  function specialPills(note: Note, tabFilters: Tab["categories"], tabProperties: number[]): ExtraPill[] {
    const pills: ExtraPill[] = [];
    if (isLongForm(note)) {
      // Red while it's the parent new notes go inside; tapping it makes it that parent (again to make it none).
      // Not in multi-select, which needs the row's taps, nor side by side, which adds no notes.
      // Side by side it's the selected editor's note, red in every column showing it (set with its parent button).
      const selected = sideBySide ? parentEditor?.id === note.id : newParent === note.id;
      const canChoose = !sideBySide && !bulk && lifetimeOf(note) !== LIFETIME_BIN;
      pills.push({
        kind: "long-form",
        text: "Long Form",
        selected,
        ...(canChoose && {
          title: selected ? "New notes go inside this note: tap to stop" : "Tap to put new notes inside this note",
          onClick: () => setNewParentChoice(selected ? null : note.id),
          disabled: rowBlocked,
        }),
      });
    }
    // A child whose parent has gone (or isn't shared with you) shows no parent pill.
    const parent = note.parentId === undefined ? undefined : notes.find((n) => n.id === note.parentId);
    if (parent?.titleText !== undefined) {
      pills.push({ kind: "parent", text: shortTitle(parent, 20), title: `Inside "${withoutMarkers(parent.titleText)}"` });
    }
    if (isLongForm(note)) {
      // Direct children only (not in the Bin): how many this tab shows (ignoring the filter row), of how many.
      const children = childNotes(notes, note.id);
      if (children.length > 0) {
        const shown = children.filter((child) => noteMatchesTab(child, { categories: tabFilters, properties: tabProperties }, propertyContext)).length;
        const text = shown === children.length ? `${children.length}` : `${shown} of ${children.length}`;
        const label = `${text} child ${children.length === 1 ? "note" : "notes"}`;
        // Tapping it ticks just this note in the Long-form filter (unticking any others), listing it and everything under it.
        // Not side by side, with no filter row.
        const canTick = !sideBySide && longFormOptions.some((option) => option.note.id === note.id) && !bulk && !ordering;
        pills.push({
          kind: "children",
          icon: faChartDiagram,
          text,
          label,
          ...(canTick && {
            title: `${label}: tap to show only this note and the notes inside it`,
            onClick: () => tickOnlyLongForm(note.id),
            // Not mid-edit: the note being edited could leave the list.
            disabled: rowBlocked || editingNote !== undefined,
          }),
        });
      }
    }
    return pills;
  }

  function toggleSearch() {
    setSearchOn(!searchOn);
    setSearchText("");
  }

  /** The list as it was when a drag started: live updates don't change what's shown until the drop. */
  const dragList = useRef<Note[]>(undefined);
  const { drag, gripHandlers } = useNoteDrag(
    listRef,
    (noteId, target) => void dropNote(noteId, target),
    {
      // Any tab but "All" (which has no data-drop-tab) and the one showing.
      selector: '[data-drop-tab]:not([aria-selected="true"])',
      onDrop: (noteId, zone) => dropNoteOnTab(noteId, Number(zone.dataset.dropTab)),
    },
    // On a sorted tab, a note can only be dragged among its own group.
    (noteId, target) => withinGroup(noteId, target, dragList.current ?? visibleNotes, sortCategory),
  );
  const listedNotes = drag && dragList.current ? dragList.current : visibleNotes;
  /** The one-tab list, as `noteItem` draws its notes. */
  const oneTabList: NoteListView = {
    listed: listedNotes,
    sortCategory,
    tabFilters,
    tabProperties,
    hideTagIds: filteredAloneTagIds,
    depths: visibleDepths,
    ...(hierarchyOn && !sideBySide && { collapse: { parents: treeParents, collapsed: hidingChildren, toggle: toggleCollapsed } }),
    drag,
    dragActive: drag !== undefined,
    grip: (noteId) => ({
      ...gripHandlers(noteId),
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
        // What's shown stays as it is until the drop, whatever live updates arrive.
        if (!drag) dragList.current = visibleNotes;
        gripHandlers(noteId).onPointerDown(event);
      },
    }),
  };

  /**
   * On a tab sorted by `category`: the nearest place to `target` (an index among the `listed` notes other
   * than this one) that keeps the note among the notes of its own group. `tagIds`: the tags it will
   * have there, if not its own (dragged into another column). Not sorted: `target` as it is.
   */
  function withinGroup(noteId: number, target: number, listed: Note[], category: Category | undefined, tagIds?: number[]): number {
    const note = notes.find((n) => n.id === noteId) ?? listed.find((n) => n.id === noteId);
    if (!category || !note) return target;
    const group = sortGroupOf(note, category, tagIds);
    const groups = listed.filter((n) => n.id !== noteId).map((n) => sortGroupOf(n, category));
    const first = groups.findIndex((g) => g >= group);
    const after = groups.findIndex((g) => g > group);
    const low = first < 0 ? groups.length : first;
    const high = after < 0 ? groups.length : after;
    return Math.min(Math.max(target, low), high);
  }

  /** Whether a note is already at the top (or bottom) of the list, or of its group in a sorted list. */
  function atEndOfGroup(note: Note, end: "top" | "bottom", list: NoteListView): boolean {
    const index = list.listed.findIndex((n) => n.id === note.id);
    const next = list.listed[end === "top" ? index - 1 : index + 1];
    if (!next) return true;
    return list.sortCategory !== undefined && sortGroupOf(next, list.sortCategory) !== sortGroupOf(note, list.sortCategory);
  }

  /** Every note's id in the shared order (unordered notes after, oldest first), without `leaving`. */
  function fullOrderWithout(leaving: number): number[] {
    return orderNotes(notes, noteOrder)
      .map((note) => note.id)
      .filter((id) => id !== leaving);
  }

  /**
   * The shared order with the note moved to `target` among the other notes `listed`: straight after the
   * listed note above it (or before the first one). Notes not listed keep their places. On a list sorted
   * by `category`, where the note above is in another group (the note is going to the top of its own),
   * it goes straight before the note below instead, so it comes first among its group. `tagIds`: the
   * tags it will have, if not its own.
   */
  function orderWith(noteId: number, target: number, listed: Note[], category?: Category, tagIds?: number[]): number[] {
    const others = listed.filter((note) => note.id !== noteId);
    const order = fullOrderWithout(noteId);
    const above = others[target - 1];
    const below = others[target];
    const note = notes.find((n) => n.id === noteId);
    const sameGroup = (other: Note) => !category || !note || sortGroupOf(other, category) === sortGroupOf(note, category, tagIds);
    const anchor = above && (!below || sameGroup(above)) ? order.indexOf(above.id) + 1 : below ? order.indexOf(below.id) : 0;
    const at = anchor < 0 ? order.length : anchor;
    return [...order.slice(0, at), noteId, ...order.slice(at)];
  }

  /**
   * Saves the shared order with the note moved to `target` among the other listed notes: straight after
   * the listed note above it (or before the first one). Notes this tab or its filters don't show keep
   * their places, and every note is in the saved order. Shown at once; reverted if it fails.
   */
  async function dropNote(noteId: number, target: number, listed: Note[] = dragList.current ?? visibleNotes, category = sortCategory) {
    const next = orderWith(noteId, target, listed, category);
    onNoteOrderChanged(next);
    try {
      offerUndo(await api.setNoteOrder({ noteOrder: next }));
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `The new order wasn't saved: ${error instanceof Error ? error.message : String(error)}`, error: true });
      onNotesChanged();
    }
  }
  /** A note dragged onto another tab, waiting for OK in the dialog: the tag changes it would get. */
  const [tabMove, setTabMove] = useState<{ note: Note; to: Tab; changes: TabMoveChange[] }>();

  /**
   * Edit-order mode: a note let go over another tab gets the tags that put it in that tab (and take it
   * out of this one), after the dialog's OK, or straight away while auto-accepting.
   */
  function dropNoteOnTab(noteId: number, tabId: number) {
    const note = notes.find((n) => n.id === noteId);
    const to = tabs.find((tab) => tab.id === tabId);
    if (!note || !to) return;
    if (note.shared) {
      setNotice({ text: `You can't change the tags of ${note.shared.ownerName}'s notes.`, error: true });
      return;
    }
    const move = tagsForTabMove(note, categories, to, selectedTab);
    if (!move.ok) {
      setNotice({ text: move.error, error: true });
      return;
    }
    if (move.changes.length === 0) {
      setNotice({ text: "Already in that tab." });
      return;
    }
    if (autoAcceptingTabMoves()) void moveNoteToTab(note, to, move.changes, true);
    else setTabMove({ note, to, changes: move.changes });
  }

  async function moveNoteToTab(note: Note, to: Tab, changes: TabMoveChange[], auto: boolean) {
    setBusyNoteId(note.id);
    try {
      const moved = await api.moveNoteToTab(note.id, { toTabId: to.id, fromTabId: selectedTab?.id, baseModifiedDateTime: note.lastModifiedDateTime });
      offerUndo(moved);
      onNoteUpdated(moved);
      // Without the dialog, a notice says what changed.
      if (auto) setNotice({ text: `Moved to "${to.name}": ${changes.map((change) => describeTabMoveChange(change, categories)).join("; ")}` });
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      const reason = error instanceof ApiError && error.isNoteChanged ? NOTE_CHANGED_ELSEWHERE : error instanceof Error ? error.message : String(error);
      setNotice({ text: `The note wasn't moved: ${reason}`, error: true });
    } finally {
      setBusyNoteId(undefined);
    }
  }

  /**
   * Edit-order mode's buttons: moves a note to the top or the bottom of the listed notes (of its group, on
   * a sorted tab), and saves the order. `category`: what the list is sorted by, if it is.
   */
  function moveToEnd(noteId: number, end: "top" | "bottom", listed: Note[], category: Category | undefined) {
    // Not a drag, so the order is worked out from the list as it is now.
    dragList.current = undefined;
    void dropNote(noteId, withinGroup(noteId, end === "top" ? 0 : listed.length - 1, listed, category), listed, category);
  }

  // ---- Side by side: dragging notes within a column or into another (Specs/notes.md) ----

  /** Each side-by-side column's scrolling list, by index. */
  const columnLists = useRef<(HTMLElement | null)[]>([]);
  /** Each column's notes as they were when a drag started: live updates don't change what's shown until the drop. */
  const columnsAtDrag = useRef<Note[][]>(undefined);
  /** Set while a dropped note arrives in its new column (see SideColumn's `holdScroll`); cleared once the columns have drawn it. */
  const holdColumnScroll = useRef(false);
  useLayoutEffect(() => {
    holdColumnScroll.current = false;
  });
  /** The tab in side-by-side column `index` (undefined for "All"). */
  const columnTab = (index: number) => sideBySide?.columns[index]?.tab;

  /**
   * Why column `to` can't take a note dragged from column `from`, if it can't: the same rules as dropping
   * it onto a tab. Into "All", or a tab already showing it, only its place changes, so anything can go.
   */
  function columnRefusal(noteId: number, from: number, to: number): string | undefined {
    const note = notes.find((n) => n.id === noteId);
    const toTab = columnTab(to);
    if (!note || !toTab) return undefined;
    const move = tagsForTabMove(note, categories, toTab, columnTab(from));
    if (!move.ok) return move.error;
    if (move.changes.length === 0) return undefined;
    if (note.shared) return `You can't change the tags of ${note.shared.ownerName}'s notes.`;
    return undefined;
  }

  /**
   * A note let go in column `to` at `target` (among its notes, the dragged one left out): within its own
   * column it's just a new place. Into another, it also gets the tags that put it in that column's tab
   * (and take it out of the one it came from), with no dialog, in one save with its new place.
   */
  async function dropIntoColumn(noteId: number, from: number, to: number, target: number) {
    const listed = columnsAtDrag.current?.[to] ?? columnNotes?.[to] ?? [];
    columnsAtDrag.current = undefined;
    const note = notes.find((n) => n.id === noteId);
    const toTab = columnTab(to);
    const move = note && toTab && from !== to ? tagsForTabMove(note, categories, toTab, columnTab(from)) : undefined;
    if (!note || !toTab || !move?.ok || move.changes.length === 0) {
      dragList.current = undefined;
      void dropNote(noteId, target, listed, sortCategoryOf(columnTab(to)));
      return;
    }
    const noteOrder = orderWith(noteId, target, listed, sortCategoryOf(columnTab(to)), move.tagIds);
    // Shown at once: the new place, and the new tags (it isn't a note added, so the column doesn't jump to its bottom).
    holdColumnScroll.current = true;
    onNoteOrderChanged(noteOrder);
    onNoteUpdated({ ...note, tagIds: move.tagIds });
    setBusyNoteId(note.id);
    try {
      const moved = await api.moveNoteToTab(note.id, {
        toTabId: toTab.id,
        fromTabId: columnTab(from)?.id,
        baseModifiedDateTime: note.lastModifiedDateTime,
        noteOrder,
      });
      offerUndo(moved);
      onNoteUpdated(moved);
      setNotice({ text: `Moved to "${toTab.name}": ${move.changes.map((change) => describeTabMoveChange(change, categories)).join("; ")}` });
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      const reason = error instanceof ApiError && error.isNoteChanged ? NOTE_CHANGED_ELSEWHERE : error instanceof Error ? error.message : String(error);
      setNotice({ text: `The note wasn't moved: ${reason}`, error: true });
      // Back to the saved tags and order.
      onNotesChanged();
    } finally {
      setBusyNoteId(undefined);
    }
  }

  const { drag: columnDrag, gripHandlers: columnGripHandlers } = useColumnDrag(
    columnLists,
    columnRefusal,
    (noteId, from, to, target) => void dropIntoColumn(noteId, from, to, target),
    (reason) => {
      columnsAtDrag.current = undefined;
      setNotice({ text: reason, error: true });
    },
    // A sorted column takes the note only among its group (by the tags it would have there).
    (noteId, from, to, target) => {
      const listed = columnsAtDrag.current?.[to] ?? columnNotes?.[to] ?? [];
      const category = sortCategoryOf(columnTab(to));
      const note = notes.find((n) => n.id === noteId);
      const toTab = columnTab(to);
      const move = note && toTab && from !== to ? tagsForTabMove(note, categories, toTab, columnTab(from)) : undefined;
      return withinGroup(noteId, target, listed, category, move?.ok ? move.tagIds : undefined);
    },
  );
  // A drag that ends without a drop (Escape, let go outside the columns) leaves the columns showing what's current.
  useEffect(() => {
    if (!columnDrag) columnsAtDrag.current = undefined;
  }, [columnDrag]);

  /** What the filters require of new notes, so they always match and stay visible. */
  const constraints = useMemo(() => constraintsFor(allFilters), [allFilters]);
  /** While a long-form note is open, its child notes can have any tags, so nothing is locked. */
  const newNoteConstraints = useMemo(() => (parentEditor ? new Map<number, number[]>() : constraints), [parentEditor, constraints]);
  /** The tags the filters fix to one value (category id -> tag id), which a new long-form note starts with. */
  const tabTags = useMemo(
    () =>
      new Map(
        [...constraints].flatMap(([categoryId, tagIds]) => (tagIds.length === 1 && tagIds[0] !== undefined ? [[categoryId, tagIds[0]] as const] : [])),
      ),
    [constraints],
  );

  /** The next note added goes at the top of the tab: set by Ctrl+Enter or a long press on Add. */
  const addAtTop = useRef(false);
  /** A note was just added at the top, so the list scrolls to the top instead of the bottom. */
  const scrollToTop = useRef(false);

  /** A note whose caret (or grey tick) was just used, and how far below the list's top it was then. */
  const collapseAnchor = useRef<{ noteId: number; top: number }>(undefined);

  /** What the list last showed (the tab, its filter row and the search) and how many notes. */
  const listShown = useRef<{ key: string; length: number }>(undefined);

  // Newest notes are at the bottom, so the list jumps to the bottom when the page opens, when a note
  // is added (here or elsewhere), and when the tab, the filter row or the search changes. When a note
  // just leaves the list (archived, moved to the bin, or changed elsewhere), it stays where it is: the
  // browser keeps the notes in view from moving (scroll anchoring).
  useLayoutEffect(() => {
    const key = JSON.stringify([selectedTab?.id ?? null, allFilters, noneFilters.map((none) => none.id), properties, longFormTicks, searchWords, sideBySideOn]);
    const before = listShown.current;
    listShown.current = { key, length: visibleNotes.length };
    const jump = !before || before.key !== key || visibleNotes.length > before.length;
    const list = listRef.current;
    const anchor = collapseAnchor.current;
    collapseAnchor.current = undefined;
    const anchorRow = anchor && list?.querySelector(`[data-note-id="${anchor.noteId}"]`);
    if (list && anchor && anchorRow) {
      // Expanding or collapsing a note's children: it's put back where it was in the window, not jumped to the bottom.
      list.scrollTop += anchorRow.getBoundingClientRect().top - list.getBoundingClientRect().top - anchor.top;
    } else if (list && jump) list.scrollTop = scrollToTop.current ? 0 : list.scrollHeight;
    scrollToTop.current = false;
  }, [visibleNotes.length, selectedTab?.id, allFilters, noneFilters, properties, longFormTicks, searchWords, sideBySideOn]);

  /**
   * Puts a just-added note at the top of the tab: straight before the first note the tab lists (or at the
   * very front if it lists none), shown at once, then the shared order is saved in the background.
   */
  function addToTopOfTab(note: Note) {
    const order = fullOrderWithout(note.id);
    const listed = visibleNotes.filter((other) => other.id !== note.id);
    const first = listed[0];
    // On a sorted tab, before the earliest listed note in the shared order, so it's first in its group.
    const at = sortCategory && listed.length > 0
      ? Math.min(order.length, ...listed.map((other) => order.indexOf(other.id)).filter((index) => index >= 0))
      : first
        ? Math.max(0, order.indexOf(first.id))
        : 0;
    const next = [...order.slice(0, at), note.id, ...order.slice(at)];
    scrollToTop.current = true;
    onNoteOrderChanged(next);
    api.setNoteOrder({ noteOrder: next }).then((saved) => extendUndo(note, saved), (error: unknown) => {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `The note was added at the bottom: ${error instanceof Error ? error.message : String(error)}`, error: true });
      onNotesChanged();
    });
  }

  /** A long press on Add puts the note at the top: only for new notes, online (on any tab, "All" included). */
  const canAddAtTop = !editingNote && !offline;
  const addButtonRef = useRef<HTMLButtonElement>(null);
  /** Add's long press: letting go after holding it for a second adds the note at the top. */
  const addHold = useLongPress(
    canAddAtTop,
    () => {
      const button = addButtonRef.current;
      if (!button?.form) return;
      addAtTop.current = true;
      button.form.requestSubmit(button);
    },
    showCanvas,
  );

  // Notices disappear by themselves.
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(undefined), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /** The due date of the note being added or edited, saved with it when Add or Update is tapped. */
  const [dueDate, setDueDate] = useState<Due>();
  /**
   * Whether the due-date pop-up for the note being added or edited is open: from the add area's button,
   * or from tapping the date of the note being edited in the list (which has no "Set & Save").
   */
  const [choosingDueDate, setChoosingDueDate] = useState<false | "button" | "list">(false);
  /** The add area's form, which "Set & Save" in the due-date pop-up submits (as Add or Update). */
  const noteFormRef = useRef<HTMLFormElement>(null);
  /** Set by "Set & Save": once the new due date is in place, the note is saved. */
  const [saveAfterDue, setSaveAfterDue] = useState(false);
  useEffect(() => {
    if (!saveAfterDue) return;
    setSaveAfterDue(false);
    noteFormRef.current?.requestSubmit();
  }, [saveAfterDue]);

  /**
   * The parent chosen for new notes in the Parent pop-up: a long-form note's id, null for none, or undefined
   * when none has been chosen on this tab. Then, while exactly one long-form note is ticked in the
   * Long-form filter, new notes go inside it, so they stay in the list. Kept for the next note, like the tags.
   */
  const [newParentChoice, setNewParentChoice] = useState<number | null>();
  const newParent =
    newParentChoice === null ? undefined : (newParentChoice ?? (longFormTicks.length === 1 ? longFormTicks[0] : undefined));
  // Changing tab goes back to following the filter, as the tags go back to the tab's.
  useEffect(() => setNewParentChoice(undefined), [selectedTab?.id]);
  /** The parent of the note being edited, as chosen in the Parent pop-up (saved with the edit). */
  const [editParent, setEditParent] = useState<number>();
  /** The Parent pop-up is open (for the note being added or edited). */
  const [choosingParent, setChoosingParent] = useState(false);
  /** Whether there are long-form notes a note could go inside: the Parent line is only shown then. */
  const hasPossibleParents = useMemo(() => possibleParents(notes).length > 0, [notes]);

  /**
   * The note being edited as the server last had it when the edit started (its lastModifiedDateTime):
   * saving is refused if it has changed since, e.g. in another tab. Undefined: saving replaces whatever is
   * there (the note has offline changes waiting, or "save again" after a refusal).
   */
  const editBase = useRef<string>(undefined);
  useEffect(() => {
    editBase.current = editingNote && !isWaiting(editingNote.id) ? editingNote.lastModifiedDateTime : undefined;
  }, [editingNote]);

  /** A save of the note being edited failed: says why. Saving again after it changed elsewhere replaces that change. */
  function editFailed(error: unknown, what: string) {
    if (error instanceof ApiError && error.isNoteChanged) {
      editBase.current = undefined;
      setSaveError(`${NOTE_CHANGED_ELSEWHERE} Save again to replace that change with yours, or cancel to keep it.`);
    } else {
      setSaveError(`${what}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  function startEdit(note: Note) {
    setOrdering(false);
    // Any new note that was being typed or written is discarded.
    setTitle(note.titleText ?? "");
    setDueDate(dueOf(note));
    setEditParent(note.parentId);
    setEditSelection(selectionFor(note, userCategories));
    setSaveError(undefined);
    // A handwritten note's writing is loaded into the canvas, so it starts with ink.
    setPadInked(note.titleImage !== undefined);
    onEditStart(note);
    focusTitleAtEnd.current = note.titleText !== undefined;
  }

  /**
   * Starting to edit a typed note puts the cursor at the end of its title. It's done as soon as the title
   * is in the box, in the same update, not a frame later: then it can't land in the middle of something
   * already being typed or pasted there (e.g. undoing a select-all just before the new text goes in).
   */
  const focusTitleAtEnd = useRef(false);
  useLayoutEffect(() => {
    if (!focusTitleAtEnd.current) return;
    focusTitleAtEnd.current = false;
    const input = inputRef.current;
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  });

  /** Back to adding notes, with an empty title box or canvas. */
  function finishEdit() {
    setTitle("");
    setDueDate(undefined);
    setEditParent(undefined);
    setEditSelection({});
    setSaveError(undefined);
    setPadInked(false);
    onEditEnd();
  }

  // Escape cancels an edit (unless it's closing an open tag list or the due-date pop-up).
  useEffect(() => {
    if (!editingNote) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving && !document.querySelector(".tag-dropdown-list, dialog[open]")) finishEdit();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  // Leaving the page (e.g. with the back button) cancels an edit, so the tabs aren't left blocked.
  const onEditEndRef = useRef(onEditEnd);
  onEditEndRef.current = onEditEnd;
  useEffect(() => () => onEditEndRef.current(), []);

  /** Tapping a "New" pill asks whether to change every New note to Active. */
  const [confirmResetNew, setConfirmResetNew] = useState(false);
  const [resettingNew, setResettingNew] = useState(false);

  async function resetNew() {
    setConfirmResetNew(false);
    setResettingNew(true);
    try {
      const result = await api.bulkLifetime("reset-new");
      offerUndo(result);
      if (result.count > 0) onNotesChanged();
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `Nothing was changed: ${error instanceof Error ? error.message : String(error)}`, error: true });
    } finally {
      setResettingNew(false);
    }
  }

  /**
   * Edit-order mode's lifetime buttons: the listed notes that are Waiting and may be archived, and those that
   * are Archived and may be binned. Notes shared with you count only if their owner lets you do that (as on
   * the server); `anyListedArchived` says whether there are Archived notes at all, binnable or not.
   */
  const mayChange = (note: Note, needed: "edit" | "delete") => !note.shared || allows(note.shared.permission, needed);
  const listedWaiting = visibleNotes
    .filter((note) => lifetimeOf(note) === LIFETIME_WAITING && mayChange(note, "edit"))
    .map((note) => note.id);
  const anyListedArchived = visibleNotes.some((note) => lifetimeOf(note) === LIFETIME_ARCHIVED);
  const listedArchived = visibleNotes
    .filter((note) => lifetimeOf(note) === LIFETIME_ARCHIVED && mayChange(note, "delete"))
    .map((note) => note.id);
  const [listLifetimeBusy, setListLifetimeBusy] = useState(false);

  /** Moves the listed Waiting notes to Archived, or the listed Archived ones to the Bin, in one save. */
  async function changeListedLifetimes(action: "waiting-to-archived" | "archived-to-bin", noteIds: number[]) {
    if (listLifetimeBusy || noteIds.length === 0) return;
    setListLifetimeBusy(true);
    try {
      const result = await api.bulkLifetime(action, noteIds);
      offerUndo(result);
      if (result.count > 0) onNotesChanged();
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `Nothing was changed: ${error instanceof Error ? error.message : String(error)}`, error: true });
    } finally {
      setListLifetimeBusy(false);
    }
  }

  /** Archive, reinstate or bin a note. If it no longer matches the filters, it leaves the list. */
  async function changeLifetime(note: Note, lifetime: LifetimeChange) {
    if (busyNoteId !== undefined) return;
    setBusyNoteId(note.id);
    try {
      const updated = await offlineApi.setLifetime(note.id, lifetime);
      offerUndo(updated);
      onNoteUpdated(updated);
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `The note wasn't changed: ${error instanceof Error ? error.message : String(error)}`, error: true });
    } finally {
      setBusyNoteId(undefined);
    }
  }

  /** The note whose date was tapped in the list: the due-date pop-up is open for it. */
  const [listDueNote, setListDueNote] = useState<Note>();

  /** Saves a due date (or clears it: undefined) chosen by tapping a note's date in the list. */
  async function setListDueDate(note: Note, due: Due | undefined) {
    setListDueNote(undefined);
    if (busyNoteId !== undefined || sameDue(due, dueOf(note))) return;
    setBusyNoteId(note.id);
    try {
      const noteTitle: NoteTitle = note.titleImage !== undefined ? { titleImage: note.titleImage } : { titleText: note.titleText ?? "" };
      const base = isWaiting(note.id) ? undefined : note.lastModifiedDateTime;
      // A long-form note is updated with its details, as they are.
      const details: NoteDetails | undefined =
        note.detailsImage !== undefined
          ? { detailsImage: note.detailsImage, ...(note.detailsMorePages && { detailsMorePages: note.detailsMorePages }) }
          : note.detailsText !== undefined
            ? { detailsText: note.detailsText }
            : undefined;
      const updated = await offlineApi.updateNote(note.id, { ...noteTitle, ...details, tagIds: note.tagIds, ...dueRequest(due) }, base);
      offerUndo(updated);
      onNoteUpdated(updated);
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({
        text:
          error instanceof ApiError && error.isNoteChanged
            ? `The due date wasn't changed: ${NOTE_CHANGED_ELSEWHERE}`
            : `The due date wasn't changed: ${error instanceof Error ? error.message : String(error)}`,
        error: true,
      });
    } finally {
      setBusyNoteId(undefined);
    }
  }

  /** The title to save, or undefined (with the error shown) if there isn't a valid one. */
  function newTitle(): NoteTitle | undefined {
    if (showCanvas) {
      const pad = padRef.current;
      if (!pad?.hasInk()) {
        setSaveError("Nothing has been written yet.");
        return undefined;
      }
      const check = validateTitleImage(pad.toImage());
      if (!check.ok) setSaveError(check.error);
      return check.ok ? { titleImage: check.value } : undefined;
    }
    const check = validateTitle(title);
    if (!check.ok) {
      setSaveError(check.error);
      inputRef.current?.focus();
    }
    return check.ok ? { titleText: check.title } : undefined;
  }

  /** Why the note being edited can't become a long-form note, if it can't (as one couldn't be created that way). */
  const convertHint = editingNote?.titleImage !== undefined ? "Only typed notes can become long-form notes" : undefined;
  const convertTitle = convertHint ?? "Convert to long-form note";

  /**
   * Turns the note being edited into a long-form note: saved with its title and tags as they are now,
   * and empty details (handwritten in stylus mode, typed otherwise), then opened in the long-form
   * editor with its title accepted, ready for the details.
   */
  async function convertToLongForm() {
    if (!editingNote || saving || convertHint) return;
    const check = validateTitle(title);
    if (!check.ok) {
      setSaveError(check.error);
      return;
    }
    setSaving(true);
    setSaveError(undefined);
    try {
      const tagIds = selectedTagIds(userCategories, editSelection);
      const details = stylusMode ? { detailsImage: "" } : { detailsText: "" };
      const note = await offlineApi.updateNote(
        editingNote.id,
        // It keeps its due date.
        { titleText: check.title, tagIds, ...details, ...dueRequest(dueDate), parentId: editParent ?? null },
        editBase.current,
      );
      offerUndo(note);
      onNoteUpdated(note);
      finishEdit();
      openLongForm(note, { converted: true });
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      editFailed(error, "The note wasn't converted");
    } finally {
      setSaving(false);
    }
  }

  /**
   * Saves the note being edited, as Update does, and goes back to adding notes. Returns whether it was
   * saved: if not, the edit stays open with the error shown.
   */
  async function saveEdit(selection: TagSelection = editSelection): Promise<boolean> {
    if (!editingNote || saving) return false;
    const noteTitle = newTitle();
    if (!noteTitle) return false;
    setSaving(true);
    setSaveError(undefined);
    try {
      const tagIds = selectedTagIds(userCategories, selection);
      const updated = await offlineApi.updateNote(
        editingNote.id,
        { ...noteTitle, tagIds, ...dueRequest(dueDate), parentId: editParent ?? null },
        editBase.current,
      );
      offerUndo(updated);
      onNoteUpdated(updated);
      finishEdit();
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return false;
      }
      // The typed title or the writing is kept, so it can be saved again.
      editFailed(error, "The note wasn't saved");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const atTop = addAtTop.current;
    addAtTop.current = false;
    if (saving) return;
    if (editingNote) {
      await saveEdit();
      // Focus after the input is re-enabled (to type the next note, or to fix this one).
      if (!showCanvas) requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }

    const noteTitle = newTitle();
    if (!noteTitle) return;
    // The filters' rules only apply to new notes; an edited note can be given any tags.
    {
      const missing = missingRequiredCategory(userCategories, tagSelection, newNoteConstraints);
      if (missing) {
        setSaveError(`Choose a ${missing.name} tag: this tab only shows notes with one.`);
        return;
      }
      const sharedProblem = sharedNoteProblem(selectedTagIds(userCategories, tagSelection, newNoteConstraints), userCategories, dueDate);
      if (sharedProblem) {
        setSaveError(sharedProblem);
        return;
      }
    }

    setSaving(true);
    setSaveError(undefined);
    try {
      {
        // The dropdowns keep their selections, so the next note gets the same tags unless they're changed.
        const tagIds = selectedTagIds(userCategories, tagSelection, newNoteConstraints);
        // While a long-form note is open, new notes are its children; otherwise they go in the chosen parent, if any.
        const parentId = longFormId ?? newParent;
        const note = await offlineApi.addNote({
          ...noteTitle,
          tagIds,
          ...(parentId !== undefined && { parentId }),
          ...dueRequest(dueDate),
        });
        offerUndo(note);
        // The due date doesn't carry over to the next note (unlike the tags).
        setDueDate(undefined);
        // A note added offline (a temporary id) can't be ordered yet.
        if (atTop && note.id > 0) addToTopOfTab(note);
        onNoteAdded(note);
        if (showCanvas) {
          padRef.current?.clear();
          setPadInked(false);
        } else setTitle("");
        // A child note can have any tags; other new notes match the tab, but are always New.
        if (!noteMatchesFilters(note, allFilters)) {
          setNotice({
            text: parentEditor
              ? "Note added, but it doesn't match this tab, so it isn't shown here."
              : "Note added, but this tab doesn't show New notes.",
          });
        } else if (!noteMatchesProperties(note, tabProperties, { ...propertyContext, now: Date.now() })) {
          setNotice({ text: "Note added, but it doesn't match this tab's properties, so it isn't shown here." });
        } else if (!hasNoTagIn(note, noneFilters)) {
          setNotice({ text: "Note added, but it has a tag that a \"(None)\" filter hides." });
        } else if (!noteMatchesProperties(note, properties, { ...propertyContext, now: Date.now() })) {
          setNotice({ text: "Note added, but it doesn't match the Properties filter." });
        } else if (longFormTicks.length > 0 && !(note.parentId !== undefined && treeNoteIds(notes, longFormTicks).has(note.parentId))) {
          setNotice({ text: "Note added, but it doesn't match the Long-form filter." });
        } else if (!matchesSearch(note, searchWords)) {
          setNotice({ text: "Note added, but it doesn't match the search." });
        } else if (insideCollapsed(note)) {
          setNotice({ text: "Note added, but it's inside a note whose notes are hidden." });
        } else if (atTop && note.id < 0) {
          setNotice({ text: "Added at the bottom: adding at the top isn't available offline." });
        }
      }
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      // The typed title or the writing is kept, so it can be saved again.
      setSaveError(`The note wasn't saved: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setSaving(false);
      // Focus after the input is re-enabled.
      if (!showCanvas) requestAnimationFrame(() => inputRef.current?.focus());
    }
  }

  /** Why list-check can't be turned on now, if it can't. */
  const titleEmpty = showCanvas ? !padInked : title.trim() === "";
  /**
   * While a note is being edited, the tabs, cog, filter row, edit-order button and other notes' buttons
   * save it first (as Update does) and then do what they do. Only when it has no title (typed, or written
   * on the canvas), or while it's being saved, are they blocked instead.
   */
  const blocked = editingNote !== undefined && (titleEmpty || saving);
  const onEditLockChangeRef = useRef(onEditLockChange);
  onEditLockChangeRef.current = onEditLockChange;
  useEffect(() => onEditLockChangeRef.current(blocked), [blocked]);
  useEffect(() => () => onEditLockChangeRef.current(false), []);

  // Using one of those controls (marked `data-saves-edit`, here and in the header) during an edit: the
  // click is held back, the note saved, and then the click is made again, once the page has caught up.
  const saveEditRef = useRef(saveEdit);
  saveEditRef.current = saveEdit;
  /** Set while the held-back click is made again, so it isn't held back a second time. */
  const replayingClick = useRef(false);
  const editOpen = editingNote !== undefined;
  useEffect(() => {
    if (!editOpen) return;
    const onClick = (event: MouseEvent) => {
      if (replayingClick.current || !(event.target instanceof Element)) return;
      const control = event.target.closest<HTMLElement>("button, a, input, label, [role='tab']");
      if (!control || !control.closest("[data-saves-edit]")) return;
      event.preventDefault();
      event.stopPropagation();
      void saveEditRef.current().then((saved) => {
        if (!saved) return;
        // The control is greyed out (aria-disabled) while the edit is being saved, and its click does
        // nothing until the page has redrawn with the edit finished, which can take a few frames (e.g.
        // while the header's Undo button appears): wait for that, then click it.
        const replay = (framesLeft: number) =>
          requestAnimationFrame(() => {
            if (!control.isConnected) return;
            if (control.getAttribute("aria-disabled") === "true" && framesLeft > 0) {
              replay(framesLeft - 1);
              return;
            }
            replayingClick.current = true;
            try {
              control.click();
            } finally {
              replayingClick.current = false;
            }
          });
        replay(30);
      });
    };
    // On the document, before the page's own handlers.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [editOpen]);

  const listCheckHint = offline
    ? OFFLINE_HINT
    : sideBySide
      ? "Not available side by side"
      : editingNote || oneTabEditor
      ? "Finish or cancel the edit first"
      : ordering
        ? "Finish ordering first"
        : !titleEmpty
          ? "Add or clear the new note first"
          : undefined;

  // Note ordering needs the server: edit-order mode ends if the connection drops.
  useEffect(() => {
    if (offline) setOrdering(false);
  }, [offline]);

  // Messages from syncing offline changes show like the page's own.
  useEffect(() => {
    if (syncNotice) setNotice({ text: syncNotice.text, error: syncNotice.error });
  }, [syncNotice]);

  /** The list-check button: on starts with nothing selected; off discards any selections and pill clicks. */
  /** Turns multi-select on (a long press starts with every listed note selected) or off. */
  function toggleBulk(selectAll = false) {
    if (bulk) {
      setBulk(undefined);
      setSaveError(undefined);
    } else if (!listCheckHint) {
      // Notes shared with you can't have their tags changed, so they're never selected.
      setBulk({ noteIds: selectAll ? visibleNotes.filter((note) => !note.shared).map((note) => note.id) : [], changes: new Map() });
      setSaveError(undefined);
      setPadInked(false);
    }
  }

  /** Multi-select's long press: holding the button for a second turns it on with every listed note selected. */
  const bulkHold = useLongPress(!bulk && listCheckHint === undefined && !saving, () => toggleBulk(true), showCanvas);

  /** Selects or unselects a note, until a pill has been clicked. */
  function toggleBulkNote(noteId: number) {
    if (!bulk || bulk.changes.size > 0 || notes.find((note) => note.id === noteId)?.shared) return;
    const noteIds = bulk.noteIds.includes(noteId) ? bulk.noteIds.filter((id) => id !== noteId) : [...bulk.noteIds, noteId];
    setBulk({ ...bulk, noteIds });
  }

  /** The filter row's "All" and "None": selects exactly these notes, until a pill has been clicked. */
  function selectBulkNotes(noteIds: number[]) {
    if (!bulk || bulk.changes.size > 0) return;
    const shared = new Set(notes.filter((note) => note.shared).map((note) => note.id));
    setBulk({ ...bulk, noteIds: noteIds.filter((id) => !shared.has(id)) });
  }

  /** Accept: clicked pills that ended chosen are added to every selected note, the others removed. */
  async function acceptBulk() {
    if (!bulk || saving) return;
    const changes = [...bulk.changes];
    setSaving(true);
    setSaveError(undefined);
    try {
      const updated = await api.bulkTags({
        noteIds: bulk.noteIds,
        addTagIds: changes.filter(([, chosen]) => chosen).map(([id]) => id),
        removeTagIds: changes.filter(([, chosen]) => !chosen).map(([id]) => id),
      });
      offerUndo(updated);
      for (const note of updated) onNoteUpdated(note);
      setBulk(undefined);
      setNotice({ text: `Tags updated on ${updated.length} ${updated.length === 1 ? "note" : "notes"}.` });
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      // The selections and clicks are kept, to try again.
      setSaveError(`The tags weren't updated: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setSaving(false);
    }
  }

  // Escape turns list-check off, like its button.
  useEffect(() => {
    if (!bulk) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) {
        setBulk(undefined);
        setSaveError(undefined);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  /**
   * In the expanded area, the last line after the categories: the note's parent. Not while a long-form note
   * is open (whose new notes go inside it), nor in multi-select, and only when there's a long-form note to choose.
   */
  const parentRow =
    fullTagList && !parentEditor && hasPossibleParents ? (
      <div className="tag-pill-row" role="group" aria-label="Parent">
        <span className="tag-pill-category">Parent</span>
        <ParentPill notes={notes} parentId={editingNote ? editParent : newParent} disabled={saving} onClick={() => setChoosingParent(true)} />
      </div>
    ) : undefined;

  /** Messages, then the dropdowns (or every tag as a pill in full-tag-list mode). Both share the same choices. */
  const belowTitle = (
    <>
      {addBlocked && <p className="lf-add-hint">{LONG_FORM_TITLE_FIRST}</p>}
      {saveError && (
        <p className="save-error" role="alert">
          {saveError}
        </p>
      )}
      {bulk ? (
        <BulkTagPicker
          // Tags shared with you can't be added to your own notes.
          categories={userCategories.filter((category) => !category.shared)}
          notes={notes.filter((note) => bulk.noteIds.includes(note.id))}
          changes={bulk.changes}
          onChange={(changes) => setBulk({ ...bulk, changes })}
          disabled={saving}
          showSharing
        />
      ) : editingNote ? (
        // A note shared with you keeps its tags: only its owner changes them.
        <MixedTagPicker
          collapsed={collapsedCategories}
          onCollapsedChange={setCollapsedCategories}
          categories={userCategories}
          selection={editSelection}
          onChange={setEditSelection}
          // Double-clicking a pill sets that tag and saves the note, as Update does.
          onPillDoubleClick={(selection) => {
            void saveEdit(selection).then(() => {
              if (!showCanvas) requestAnimationFrame(() => inputRef.current?.focus());
            });
          }}
          disabled={saving || editingNote.shared !== undefined}
          showSharing
          lastRow={parentRow}
        />
      ) : (
        <MixedTagPicker
          collapsed={collapsedCategories}
          onCollapsedChange={setCollapsedCategories}
          categories={userCategories}
          selection={tagSelection}
          onChange={onTagSelectionChange}
          disabled={saving}
          constraints={newNoteConstraints}
          showSharing
          lastRow={parentRow}
        />
      )}
    </>
  );

  /**
   * The list's items: the notes, and while dragging a gap where the dragged note would go. The dragged
   * note itself stays among its original neighbours (so it isn't re-created mid-drag), drawn following
   * the pointer and taking no room.
   */
  const rows: ({ note: Note } | { gap: number })[] = listedNotes.map((note) => ({ note }));
  if (drag) {
    const start = listedNotes.findIndex((note) => note.id === drag.noteId);
    const dragged = rows[start];
    if (dragged) {
      rows.splice(start, 1);
      rows.splice(drag.target, 0, { gap: drag.height });
      rows.splice(drag.target <= start ? start + 1 : start, 0, dragged);
    }
  }
  const editBlocked = blocked || oneTabEditor !== undefined || bulkActive;
  /** The tabs-like controls (filter row, expand/collapse) are held still during an edit or multi-select. */
  const rowBlocked = blocked || bulkActive;
  const rowHint = bulkActive ? "Finish selecting notes first" : "Finish or cancel the edit first";

  // Collapsing the filter row: when its dropdowns and buttons wrap onto more than one line, a chevron
  // shrinks it to the first line, and back. The choice is one for every tab, remembered on this device.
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

  /** The edit-order button, in the filter row (side by side, it's "Reorder notes" in the last column's "…" menu instead). */
  const orderButton = (
    <IconButton
      icon={ordering ? faFinishOrdering : faArrowDownWideShort}
      wide={ordering}
      primary={ordering}
      label={ordering ? "Finish ordering" : offline ? OFFLINE_HINT : editBlocked ? rowHint : "Edit order"}
      savesEdit
      disabled={!ordering && (editBlocked || offline)}
      onClick={() => setOrdering(!ordering)}
    />
  );

  /**
   * One note in a list: the one-tab list, or a side-by-side column (`list` says which: its notes, its
   * tab's filters, and the drag).
   */
  function noteItem(note: Note, list: NoteListView) {
    const dragging = note.id === list.drag?.noteId;
    const depth = list.depths?.get(note.id) ?? 0;
    const collapse = list.collapse;
    /** Carets only while some listed note has notes under it. */
    const carets = collapse !== undefined && collapse.parents.size > 0;
    const collapsed = collapse?.collapsed.has(note.id) === true;
    const selected = bulk?.noteIds.includes(note.id) ?? false;
    const lifetime = lifetimeOf(note);
    // A tag's colour tints the row, shaded by its Lifetime (never Bin notes). While a coloured note is
    // being edited it shows the edit highlight instead, whatever its Lifetime.
    const editing = note.id === editingNote?.id;
    const coloured = lifetime !== LIFETIME_BIN && noteHue(note, categories) !== undefined;
    const hue = coloured && !editing ? noteHue(note, categories) : undefined;
    const classes = [
      dragging && "dragging",
      editing && "editing",
      hue !== undefined && "tinted",
      !coloured && lifetime === LIFETIME_WAITING && "waiting",
      !coloured && lifetime === LIFETIME_ARCHIVED && "archived",
      lifetime === LIFETIME_BIN && "binned",
      selected && "selected",
      bulk && (bulk.changes.size > 0 || note.shared ? "selection-locked" : "selectable"),
    ].filter(Boolean);
    /** A note can only be open in one column at a time: its copies in the others have every button greyed out. */
    const openElsewhere = editors.some((editor) => editor.id === note.id);
    const busy = blocked || busyNoteId !== undefined || bulkActive || openElsewhere;
    // A note shared with you: its buttons follow what its owner lets you do.
    const canEdit = !note.shared || allows(note.shared.permission, "edit");
    const canBin = !note.shared || allows(note.shared.permission, "delete");
    const hint = bulkActive
      ? "Not while selecting notes"
      : blocked
        ? "Finish or cancel the current edit first"
        : openElsewhere
          ? OPEN_ELSEWHERE_HINT
          : undefined;
    return (
      <li
        key={note.id}
        data-note-id={note.id}
        className={classes.join(" ") || undefined}
        style={{
          ...(hue !== undefined && { background: noteBackground(note, hue) }),
          ...(dragging && list.drag && { top: list.drag.top, left: list.drag.left, width: list.drag.width, height: list.drag.height }),
        }}
        // Multi-select: tapping anywhere on the row toggles it (the greyed buttons do nothing).
        onClick={bulk ? () => toggleBulkNote(note.id) : undefined}
        aria-selected={bulk ? selected : undefined}
      >
        {bulk && (
          <span className="note-select" aria-hidden>
            <FontAwesomeIcon icon={selected ? faCircleCheck : faCircle} />
          </span>
        )}
        {ordering && (
          <span
            className="note-grip"
            title="Drag to reorder"
            {...list.grip(note.id)}
          >
            <FontAwesomeIcon icon={faGripVertical} />
          </span>
        )}
        <div
          className={carets ? "note-body note-tree" : "note-body"}
          style={depth ? { paddingLeft: `${depth * HIERARCHY_INDENT}rem` } : undefined}
        >
          {/* Show in hierarchy: a note with notes under it has a caret that hides them (and shows them again).
              The others keep its space, so titles at the same level line up. */}
          {carets &&
            (collapse.parents.has(note.id) ? (
              <button
                type="button"
                className="note-caret"
                aria-expanded={!collapsed}
                aria-label={`${collapsed ? "Show" : "Hide"} the notes inside ${note.titleText !== undefined ? shortTitle(note, 40) : "this note"}`}
                title={editingNote ? "Finish or cancel the edit first" : collapsed ? "Show the notes inside it" : "Hide the notes inside it"}
                disabled={rowBlocked || editingNote !== undefined}
                onClick={(event) => {
                  event.stopPropagation();
                  collapse.toggle(note.id);
                }}
              >
                <FontAwesomeIcon icon={collapsed ? faCaretRight : faCaretDown} />
              </button>
            ) : (
              <span className="note-caret" aria-hidden />
            ))}
          <div className="note-tree-content">
          {note.titleImage !== undefined ? <HandwrittenTitle image={note.titleImage} /> : <FormattedText text={note.titleText ?? ""} />}
          <TagPills
            tagIds={note.tagIds}
            categories={categories}
            extra={specialPills(note, list.tabFilters, list.tabProperties)}
            hideTagIds={list.hideTagIds}
            showSharing
            // In multi-select the New pill is plain, so tapping it selects the note like the rest of the row.
            // Offline it's plain too: resetting the New tags needs the server.
            onNewClick={bulk || offline || !canEdit || openElsewhere ? undefined : () => setConfirmResetNew(true)}
            newClickDisabled={resettingNew}
          />
          </div>
        </div>
        {/* Right-aligned; they don't need to line up between notes. The creation date sits below. */}
        <div className="note-side">
        <div className="note-actions" data-saves-edit>
          {ordering ? (
            // Edit-order mode: instead of the usual buttons, move the note to the top or bottom of the tab.
            <>
              <IconButton
                icon={faAnglesUp}
                label="Move to top"
                disabled={list.dragActive || atEndOfGroup(note, "top", list)}
                onClick={() => moveToEnd(note.id, "top", list.listed, list.sortCategory)}
              />
              <IconButton
                icon={faAnglesDown}
                label="Move to bottom"
                disabled={list.dragActive || atEndOfGroup(note, "bottom", list)}
                onClick={() => moveToEnd(note.id, "bottom", list.listed, list.sortCategory)}
              />
            </>
          ) : canEdit ? (
            <>
          <IconButton
            icon={faPen}
            label={note.id === editingNote?.id ? "Editing this note" : (hint ?? "Edit note")}
            disabled={busy || saving || note.id === editingNote?.id || openElsewhere}
            onClick={() => (isLongForm(note) ? openLongForm(note, { column: list.column }) : startEdit(note))}
          />
          {/* New and Active notes can be put on hold; anything else can be reinstated to Active. */}
          {lifetime === LIFETIME_NEW || lifetime === LIFETIME_ACTIVE ? (
            <IconButton
              icon={faHourglass}
              label={hint ?? "Waiting"}
              disabled={busy}
              onClick={() => void changeLifetime(note, "Waiting")}
            />
          ) : (
            <IconButton
              icon={faRotateLeft}
              label={hint ?? "Reinstate"}
              disabled={busy}
              onClick={() => void changeLifetime(note, "Active")}
            />
          )}
          {/* Anything not yet Archived or in the Bin can be archived; Archived notes can be binned. */}
          {lifetime === LIFETIME_ARCHIVED ? (
            canBin && (
              <IconButton
                icon={faTrashCan}
                label={hint ?? "Move to bin"}
                disabled={busy}
                onClick={() => void changeLifetime(note, "Bin")}
              />
            )
          ) : (
            lifetime !== LIFETIME_BIN && (
              <IconButton
                icon={faBoxArchive}
                label={hint ?? "Archive"}
                disabled={busy}
                onClick={() => void changeLifetime(note, "Archived")}
              />
            )
          )}
            </>
          ) : (
            // Read-only: no buttons, just a reminder whose note it is.
            <span className="read-only-mark" title={`Shared by ${note.shared!.ownerName}, to read only`}>
              <FontAwesomeIcon icon={faEye} />
            </span>
          )}
        </div>
        {/* The due date if the note has one, otherwise when it was created. */}
        {(() => {
          // A Waiting note that goes back to Active when its due date (still to come) is reached.
          const returnsWhenDue =
            note.dueDateTime !== undefined && note.returnWhenDue === true && lifetimeOf(note) === LIFETIME_WAITING && Date.parse(note.dueDateTime) > now;
          const date = (
            <time
              className={["note-date", note.dueDateTime && dueClass(note.dueDateTime, now)].filter(Boolean).join(" ")}
              dateTime={note.dueDateTime ?? note.createdDateTime}
              title={`${note.dueDateTime ? "Due" : "Created"} ${new Date(note.dueDateTime ?? note.createdDateTime).toLocaleString()}${note.dueDateTime && note.noReminder ? " (no reminder)" : ""}${returnsWhenDue ? " (returns from Waiting)" : ""}`}
            >
              {pendingIds.has(note.id) && (
                <FontAwesomeIcon icon={faClock} className="note-pending" title="Waiting to be saved (offline)" />
              )}
              {/* A due date with no reminder: a crossed-out bell before it. */}
              {note.dueDateTime && note.noReminder && (
                <FontAwesomeIcon icon={faBellSlash} className="note-no-reminder" title="No reminder" />
              )}
              {/* A Waiting note that goes back to Active when it's due. */}
              {returnsWhenDue && (
                <FontAwesomeIcon icon={faRotateLeft} className="note-returns" title="Returns from Waiting when due" />
              )}
              {note.dueDateTime ? "Due " : "Cr. "}
              {formatNoteDate(note.dueDateTime ?? note.createdDateTime, note.dueDateTime !== undefined && note.allDay === true)}
            </time>
          );
          // Tapping it sets, changes or clears the due date. Only a note's owner can; not while
          // selecting notes or ordering them.
          if (note.shared || bulk || ordering) return date;
          return (
            <button
              type="button"
              className="note-date-button"
              aria-label={
                note.dueDateTime
                  ? `${dueTitle(dueOf(note)!, note.allDay === true)}${returnsWhenDue ? " (returns from Waiting)" : ""}: change due date`
                  : "Set due date"
              }
              // Another note being edited is saved first, as with the note's other buttons.
              data-saves-edit={editing ? undefined : true}
              title={openElsewhere ? OPEN_ELSEWHERE_HINT : undefined}
              disabled={editing ? saving : busy}
              onClick={() => (editing ? setChoosingDueDate("list") : setListDueNote(note))}
            >
              {date}
            </button>
          );
        })()}
        </div>
      </li>
    );
  }

  /** A long-form editor: covering everything above the add area (one-tab mode), or filling its column. */
  function longFormEditor(editor: OpenEditor, inColumn: boolean) {
    return (
      <LongFormEditor
        // A fresh editor for each note opened.
        key={editor.key}
        note={editor.note}
        notes={notes}
        noteOrder={noteOrder}
        // A new long-form note starts in the parent new notes would get, or in the long-form note it was started from.
        initialParentId={editor.note ? editor.note.parentId : (editor.parentId ?? newParent)}
        startInDetails={editor.converted}
        tabTags={tabTags}
        categories={userCategories}
        stylusMode={stylusMode}
        bottom={areaHeight}
        inColumn={inColumn}
        width={inColumn ? columnLists.current[editor.column]?.clientWidth : undefined}
        held={isHeld(editor)}
        column={isHeld(editor) ? undefined : editor.column}
        parentButton={
          inColumn
            ? {
                selected: selectedEditor === editor.key,
                hint: editor.id === undefined ? "Accept the title first" : undefined,
                onToggle: () => toggleParent(editor.key),
              }
            : undefined
        }
        onInteract={inColumn ? (event) => interactEditor(editor.key, event) : undefined}
        onSaved={(note, created) => editorSaved(editor.key, note, created)}
        onFinish={(deleted) => {
          longFormFinished(editor.key, deleted);
          if (deleted) onNotesChanged();
        }}
        finishRef={finisherFor(editor.key)}
        offline={offline}
        onSessionExpired={onSessionExpired}
      />
    );
  }

  return (
    <div
      className={fullTagList ? "notes-page full-tag-list" : "notes-page"}
      ref={notesPageRef}
      style={{ "--add-area-height": `${areaHeight}px` } as CSSProperties}
    >
      {/* Columns whose editor is kept, hidden (the window or the tablet turned), until it can be shown or finished. */}
      {editors
        .filter((editor) => isHeld(editor))
        .map((editor) => (
          <div className="held-notice" role="status" key={editor.key}>
            <span>
              {(held[editor.key] ?? "narrow") === "turned"
                ? `Column ${editor.column + 1} is hidden while the tablet is ${screen.orientation?.type?.startsWith("portrait") ? "upright" : "turned sideways"}. Turn it back to see it.`
                : `Column ${editor.column + 1} is hidden because the window is too narrow. Make it wider to see it.`}
            </span>
            <button type="button" className="button" onClick={() => void finishFor(editor.key, undefined, false)}>
              Finish it
            </button>
          </div>
        ))}
      {/* Always shown: even a tab that filters on every category has the search and edit-order buttons. */}
      {/* The left tab strip (if any tabs are set to "Left") beside the filter row and the list. */}
      {sideBySide ? (
        // Side by side: a column per tab, each with its tab dropdown, and no filter row (or left strip).
        <div className="side-columns" style={{ gridTemplateColumns: `repeat(${sideBySide.columns.length}, minmax(0, 1fr))` }}>
          {sideBySide.columns.map((column, index) => {
            const listed = (columnDrag && columnsAtDrag.current?.[index]) || (columnNotes?.[index] ?? []);
            const filters = column.tab?.categories ?? [];
            const list: NoteListView = {
              listed,
              sortCategory: sortCategoryOf(column.tab),
              tabFilters: filters,
              tabProperties: column.tab?.properties ?? [],
              hideTagIds: aloneTagIds(filters),
              depths: columnDepths?.[index],
              drag: columnDrag?.from === index ? columnDrag : undefined,
              dragActive: columnDrag !== undefined,
              column: index,
              grip: (noteId) => ({
                ...columnGripHandlers(noteId, index),
                onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
                  // What's shown stays as it is until the drop, whatever live updates arrive.
                  if (!columnDrag) columnsAtDrag.current = columnNotes;
                  columnGripHandlers(noteId, index).onPointerDown(event);
                },
              }),
            };
            const dropHere = columnDrag !== undefined && columnDrag.over === index && columnDrag.from !== index;
            const rows = columnRows(listed, index, columnDrag);
            return (
              <SideColumn
                // By place, so a column keeps its list when its tab changes.
                key={index}
                index={index}
                entry={column.entry}
                tabEntries={sideBySide.tabEntries}
                active={index === sideBySide.active}
                blocked={tabsBlocked}
                onActivate={() => sideBySide.onActivate(index)}
                onChoose={(id) => sideBySide.onChoose(index, id)}
                onExpand={() => void finishAllThen(() => sideBySide.onExpand(index))}
                tabKey={String(column.entry.id ?? "all")}
                length={listed.length}
                scrollToTop={index === sideBySide.active ? scrollToTop : undefined}
                holdScroll={holdColumnScroll}
                empty={rows.length === 0}
                listRef={(element) => {
                  columnLists.current[index] = element;
                }}
                dropClass={dropHere ? (columnDrag.refused ? "drop-refused" : "drop-target") : undefined}
                dropHint={dropHere ? columnDrag.refused : undefined}
                cornerRef={index === 0 ? sideBySide.cornerRef : undefined}
                covered={editors.some((open) => open.side && open.column === index)}
                onPressList={editingNote === undefined ? () => pressColumn(index) : undefined}
                menu={
                  index === sideBySide.columns.length - 1
                    ? {
                        ordering,
                        orderBlocked: offline ? OFFLINE_HINT : editBlocked ? rowHint : editors.length > 0 ? "Finish the long-form notes first" : undefined,
                        onToggleOrder: () => setOrdering(!ordering),
                        onShowThird: sideBySide.onShowThird,
                        settingsBlocked: sideBySide.settingsBlocked,
                        onSettings: () => void finishAllThen(sideBySide.onSettings),
                        iconsRef: sideBySide.iconsRef,
                      }
                    : undefined
                }
                emptyText={column.tab ? "No notes in this tab yet." : "No notes yet. Add your first one below."}
              >
                {rows.map((row) =>
                  "gap" in row ? <li key="drag-gap" className="drag-gap" style={{ height: row.gap }} aria-hidden /> : noteItem(row.note, list),
                )}
              </SideColumn>
            );
          })}
        </div>
      ) : (
      <div className={leftTabs.length > 0 && leftTabsHidden ? "notes-body left-tabs-hidden" : "notes-body"}>
        {leftTabs.length > 0 && !leftTabsHidden && (
          <LeftTabStrip tabs={leftTabs} selectedTabId={selectedTab?.id} onSelectTab={onSelectTab} editing={tabsBlocked} />
        )}
        {/* While the strip is hidden, the button that shows it again stays, over the list's bottom-left corner. */}
        {leftTabs.length > 0 && leftTabsHidden && <LeftTabsToggle />}
        <div className="notes-main">
          {/* Yellow while any of its dropdowns has something ticked, or a search is typed, so it's clear the tab's list is narrowed. */}
          <div
            className={rowFiltering || searchWords.length > 0 ? "filter-row filtered" : "filter-row"}
            aria-label="More filters for this tab"
          >
            {/* The dropdowns, reset and search wrap together like words; edit-order stays top-right. */}
            <div
              className={rowCollapsed ? "filter-row-main collapsed" : "filter-row-main"}
              data-saves-edit
              ref={rowMainRef}
              style={rowCollapsed ? { maxHeight: firstLineHeight } : undefined}
            >
            {bulk ? (
              // Multi-select: the filters stay as they are (hidden), and these select every listed note, or none.
              <div className="bulk-select-all" role="group" aria-label="Select notes">
                <button
                  type="button"
                  className="small-button"
                  title={bulk.changes.size > 0 ? "Selection is fixed once a tag has been clicked" : "Select every note in the list"}
                  disabled={bulk.changes.size > 0}
                  onClick={() => selectBulkNotes(visibleNotes.map((note) => note.id))}
                >
                  All
                </button>
                <button
                  type="button"
                  className="small-button"
                  title={bulk.changes.size > 0 ? "Selection is fixed once a tag has been clicked" : "Unselect every note"}
                  disabled={bulk.changes.size > 0}
                  onClick={() => selectBulkNotes([])}
                >
                  None
                </button>
              </div>
            ) : ordering ? (
              // Edit-order mode: in place of the dropdowns and search, buttons that change the listed notes' Lifetime.
              <div className="list-lifetime" role="group" aria-label="Lifetime of the listed notes">
                {listedWaiting.length > 0 && (
                  <button
                    type="button"
                    className="small-button"
                    title="Archive every Waiting note in this list"
                    disabled={listLifetimeBusy || drag !== undefined}
                    onClick={() => void changeListedLifetimes("waiting-to-archived", listedWaiting)}
                  >
                    Waiting → Archive ({listedWaiting.length})
                  </button>
                )}
                {listedArchived.length > 0 ? (
                  <button
                    type="button"
                    className="small-button"
                    title="Move every Archived note in this list to the bin"
                    disabled={listLifetimeBusy || drag !== undefined}
                    onClick={() => void changeListedLifetimes("archived-to-bin", listedArchived)}
                  >
                    Archived → Bin ({listedArchived.length})
                  </button>
                ) : (
                  anyListedArchived && <span className="list-lifetime-note">No permission to move to bin</span>
                )}
              </div>
            ) : (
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
                {/* The tab's long-form notes, each with the notes inside it; only when the tab has some. */}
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
                {/* Rules about the notes themselves (long-form, due dates), after the category dropdowns: each box ticks, then crosses (notes without it), then clears. */}
                <TagPickers
                  categories={[PROPERTIES_CATEGORY]}
                  selection={{ [PROPERTIES_CATEGORY_ID]: properties }}
                  onChange={(selection) => setExtraSelection({ ...extraSelection, [PROPERTIES_CATEGORY_ID]: selection[PROPERTIES_CATEGORY_ID] ?? [] })}
                  disabled={rowBlocked}
                  checkLists
                  triState
                  counts={{ byTag: filterCounts.byProperty, total: filterCounts.total }}
                />
                {/* Only while a tag or property is ticked; otherwise it takes no space. */}
                {rowFiltering && (
                  <IconButton
                    icon={faReplyAll}
                    label={rowBlocked ? rowHint : "Reset filters"}
                    disabled={rowBlocked}
                    onClick={() => setExtraSelection({})}
                  />
                )}
                <IconButton
                  icon={faMagnifyingGlass}
                  label={rowBlocked ? rowHint : searchOn ? "Close search" : "Search"}
                  disabled={rowBlocked}
                  pressed={searchOn}
                  onClick={toggleSearch}
                />
                {searchOn && (
                  <input
                    className="filter-search"
                    type="search"
                    aria-label="Search notes"
                    placeholder="Search titles and long-form text"
                    autoComplete="off"
                    autoFocus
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
            )}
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
              {orderButton}
            </div>
          </div>

          <div className="note-list" ref={listRef}>
            {visibleNotes.length === 0 ? (
              <p className="empty">
                {searchWords.length > 0
                  ? "No notes match the search."
                  : properties.length > 0
                    ? "No notes match the Properties filter."
                    : longFormTicks.length > 0
                      ? "No notes match the Long-form filter."
                      : allFilters.length > 0 || noneFilters.length > 0
                      ? "No notes in this tab yet."
                      : "No notes yet. Add your first one below."}
              </p>
            ) : (
              // Notes run top to bottom down each column, then on to the next column to the right.
              // A handwritten note's picture loading can change how much fits, so the columns are worked out again.
              <ul ref={columnsRef} style={{ columnCount: columnTotal }} onLoadCapture={fitColumns}>
                {rows.map((row) => {
                  if ("gap" in row) return <li key="drag-gap" className="drag-gap" style={{ height: row.gap }} aria-hidden />;
                  return noteItem(row.note, oneTabList);
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
      )}

      {tabMove && (
        <TabMoveDialog
          tabName={tabMove.to.name}
          changes={tabMove.changes}
          categories={categories}
          onConfirm={() => {
            setTabMove(undefined);
            void moveNoteToTab(tabMove.note, tabMove.to, tabMove.changes, false);
          }}
          onCancel={() => setTabMove(undefined)}
        />
      )}
      {confirmResetNew && (
        <ConfirmDialog
          message="Do you want to reset the New tags?"
          confirmLabel="Yes"
          cancelLabel="No"
          danger={false}
          onConfirm={() => void resetNew()}
          onCancel={() => setConfirmResetNew(false)}
        />
      )}

      {notice && (
        <div className={notice.error ? "toast error" : "toast"} role="status">
          {notice.text}
        </div>
      )}

      {choosingDueDate && (
        <DueDateDialog
          due={dueDate}
          newNote={!editingNote}
          onSet={(value) => {
            setDueDate(value);
            setChoosingDueDate(false);
          }}
          // Set & Save (only from the add area's button): sets it, then saves the note as Add or Update would (once it has a title).
          onSetAndSave={
            choosingDueDate === "button"
              ? (value) => {
                  setDueDate(value);
                  setChoosingDueDate(false);
                  setSaveAfterDue(true);
                }
              : undefined
          }
          canSave={!titleEmpty}
          onCancel={() => setChoosingDueDate(false)}
        />
      )}

      {choosingParent && (
        <ParentDialog
          notes={notes}
          categories={userCategories}
          noteOrder={noteOrder}
          parentId={editingNote ? editParent : newParent}
          childId={editingNote?.id}
          owner={editingNote ? noteOwner(editingNote) : tagsOwner(selectedTagIds(userCategories, tagSelection, newNoteConstraints), userCategories)}
          onSet={(parentId) => {
            if (editingNote) setEditParent(parentId);
            else setNewParentChoice(parentId ?? null);
            setChoosingParent(false);
          }}
          onCancel={() => setChoosingParent(false)}
        />
      )}

      {listDueNote && (
        <DueDateDialog
          due={dueOf(listDueNote)}
          onSet={(value) => void setListDueDate(listDueNote, value)}
          onCancel={() => setListDueNote(undefined)}
        />
      )}

      {/* One-tab mode: the editor covers everything above the add area. */}
      {oneTabEditor && longFormEditor(oneTabEditor, false)}
      {/*
        Side by side: each editor is over its own column. They're all in this one place, whether or not their
        column is showing, so a hidden column's editor keeps its state and comes back as it was.
      */}
      {editors.some((editor) => editor.side) && (
        <div
          className="side-editors"
          style={{ bottom: areaHeight, gridTemplateColumns: `repeat(${Math.max(shownColumns, 1)}, minmax(0, 1fr))` }}
        >
          {editors.filter((editor) => editor.side).map((editor) => longFormEditor(editor, true))}
        </div>
      )}

      {/*
        The divider between the list and the add/edit area: dragged up or down to change the area's height,
        with chevron buttons over it to go back to the standard heights.
      */}
      <div className={oneTabEditor ? "area-divider over-editor" : "area-divider"}>
        <div
          className="area-resize"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize the add/edit area"
          aria-valuenow={areaHeight}
          aria-valuemin={MIN_AREA_HEIGHT}
          aria-disabled={areaResizeDisabled || undefined}
          tabIndex={areaResizeDisabled ? -1 : 0}
          onPointerDown={startAreaResize}
          onKeyDown={(event) => {
            if (areaResizeDisabled) return;
            const step = event.key === "ArrowUp" ? 10 : event.key === "ArrowDown" ? -10 : 0;
            if (step === 0) return;
            event.preventDefault();
            saveAreaHeight(snapAreaHeight(clampAreaHeight(areaHeight + step)));
          }}
        />
        <div className="area-toggles">{areaToggles}</div>
      </div>

      <div className={["new-note", editingNote && "editing", fullTagList && "full"].filter(Boolean).join(" ")} style={{ height: areaHeight }}>
        <form
          ref={noteFormRef}
          onSubmit={submit}
          onPointerDownCapture={(event) => {
            lastPointerType.current = event.pointerType;
          }}
          onClickCapture={ignoreTouchWhileWriting}
          onDoubleClickCapture={ignoreTouchWhileWriting}
        >
          {/* No "New note" heading; the text box is labelled for screen readers instead. */}
          <div className="new-note-row">
            {/* The dropdowns or pills sit under the title, using the space beside the buttons. */}
            <div className="new-note-main">
            {bulk ? null : showCanvas ? (
              <StylusPad
                // A fresh pad for each note edited (loaded with its image), and an empty one for new notes.
                key={editingNote ? `edit-${editingNote.id}` : "new"}
                ref={padRef}
                disabled={saving || addBlocked}
                initialImage={editingNote?.titleImage}
                onInk={() => {
                  setSaveError(undefined);
                  setPadInked(true);
                }}
              />
            ) : (
              <input
                id="new-note-title"
                ref={inputRef}
                type="text"
                aria-label={editingNote ? "Note title" : "New note"}
                value={title}
                placeholder="Type a note title and press Enter"
                autoComplete="off"
                autoFocus
                // Read-only (not disabled) while saving: disabling it would take the focus away, and it
                // should keep the focus so the next note can be typed straight away.
                readOnly={saving}
                disabled={addBlocked}
                onChange={(event) => setTitle(event.target.value)}
                onKeyDown={(event) => {
                  // Ctrl+Enter (Cmd+Enter on a Mac) adds the note at the top of the tab.
                  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault();
                    addAtTop.current = !editingNote;
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
              />
            )}
            {belowTitle}
            </div>
            {/* Icon-only buttons; Clear sits under Add, leaving more width for handwriting. */}
            <div className="new-note-buttons">
              {/* Multi-select: Accept appears (above list-check) once a pill has been clicked. */}
              {bulk && bulk.changes.size > 0 && (
                <button
                  type="button"
                  className="icon-button primary"
                  aria-label="Accept bulk tag updates"
                  title={offline ? OFFLINE_HINT : "Accept bulk tag updates"}
                  // Bulk updates need the server; the selections wait for the connection.
                  disabled={saving || offline}
                  onClick={() => void acceptBulk()}
                >
                  <FontAwesomeIcon icon={faCheck} />
                </button>
              )}
              {!bulk && (
                <button
                  type="submit"
                  className={addHold.held ? "icon-button primary add-button held" : "icon-button primary add-button"}
                  aria-label={editingNote ? "Update" : "Add"}
                  title={
                    editingNote
                      ? "Update"
                      : addBlocked
                        ? LONG_FORM_TITLE_FIRST
                        : canAddAtTop
                          ? "Add (hold to add at the top)"
                          : "Add"
                  }
                  disabled={saving || addBlocked}
                  ref={addButtonRef}
                  {...addHold.handlers}
                  // A long press has already added the note when it was let go; its click (if any) is ignored.
                  onClick={(event) => {
                    if (addHold.isLongPressClick(event)) event.preventDefault();
                    else addAtTop.current = false;
                  }}
                >
                  <FontAwesomeIcon icon={editingNote ? faCircleCheck : addHold.held ? faCircleUp : faCirclePlus} />
                </button>
              )}
              {/* Drawn on the screen rather than in the add area, so they aren't cut off at its edges. */}
              {addHold.rings}
              {bulkHold.rings}
              {editingNote && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Cancel"
                  title="Cancel"
                  disabled={saving}
                  onClick={finishEdit}
                >
                  <FontAwesomeIcon icon={faX} />
                </button>
              )}
              {showCanvas && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Clear"
                  title="Clear"
                  disabled={saving}
                  onClick={() => {
                    padRef.current?.clear();
                    setPadInked(false);
                    setSaveError(undefined);
                  }}
                >
                  <FontAwesomeIcon icon={faDeleteLeft} />
                </button>
              )}
              {/* In the expanded area: start a long-form note. With one open, it's finished first and the new one goes inside it. */}
              {fullTagList && !editingNote && !bulk && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Create long-form note"
                  title={
                    sideBySide
                      ? "Create long-form note (in the Active column)"
                      : oneTabEditor
                        ? "Create long-form note (finishes this one, and the new one goes inside it)"
                        : "Create long-form note"
                  }
                  disabled={saving}
                  onClick={createLongForm}
                >
                  <FontAwesomeIcon icon={faFileLines} />
                </button>
              )}
              {/* In the expanded area while editing: turn the note into a long-form note. */}
              {fullTagList && editingNote && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Convert to long-form note"
                  title={convertTitle}
                  disabled={saving || convertHint !== undefined}
                  onClick={() => void convertToLongForm()}
                >
                  <FontAwesomeIcon icon={faMaximize} />
                </button>
              )}
              {/* In the expanded area: multi-select notes to change their tags together. Inverted while on. Not while editing. */}
              {fullTagList && !editingNote && (
                <button
                  type="button"
                  className={bulk ? "icon-button primary" : bulkHold.held ? "icon-button held" : "icon-button"}
                  aria-label={bulk ? "Stop selecting notes" : "Select notes to change their tags"}
                  aria-pressed={bulkActive}
                  title={
                    bulk
                      ? "Stop selecting notes (no changes)"
                      : (listCheckHint ?? "Select notes to change their tags (hold to select them all)")
                  }
                  disabled={saving || (!bulk && listCheckHint !== undefined)}
                  {...bulkHold.handlers}
                  onClick={(event) => {
                    if (!bulkHold.isLongPressClick(event)) toggleBulk();
                  }}
                >
                  <FontAwesomeIcon icon={faListCheck} />
                </button>
              )}
              {/* In the expanded area: the due date of the note being added or edited. Filled in while it has one. */}
              {/* Only a note's owner sets its due date. */}
              {fullTagList && !bulk && !editingNote?.shared && (
                <button
                  type="button"
                  className={dueDate ? "icon-button primary" : "icon-button"}
                  aria-label={dueDate ? "Change due date" : "Set due date"}
                  title={dueDate ? dueTitle(dueDate) : "Set due date"}
                  disabled={saving}
                  onClick={() => setChoosingDueDate("button")}
                >
                  <FontAwesomeIcon icon={faAlarmClock} />
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

/** A small icon-only button (16px icon in a 24px tap area) for the note list and the filter row. */
function IconButton({
  icon,
  label,
  disabled,
  onClick,
  pressed,
  wide,
  primary,
  savesEdit,
}: {
  icon: IconDefinition;
  label: string;
  disabled: boolean;
  onClick: () => void;
  /** For a toggle: filled in while it's on. */
  pressed?: boolean;
  /** For an icon wider than it is tall: the button grows to fit it. */
  wide?: boolean;
  /** Styled like the app's main buttons: white on the accent green. */
  primary?: boolean;
  /** Using it during an edit saves the note first (see `data-saves-edit`). */
  savesEdit?: boolean;
}) {
  return (
    <button
      type="button"
      className={["note-button", pressed && "pressed", wide && "wide", primary && "primary"].filter(Boolean).join(" ")}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      disabled={disabled}
      onClick={onClick}
      data-saves-edit={savesEdit || undefined}
    >
      <FontAwesomeIcon icon={icon} />
    </button>
  );
}

/** A handwritten note's image, shown at the size it was written. */
function HandwrittenTitle({ image }: { image: string }) {
  const size = pngSize(image);
  return (
    <img
      className="note-image"
      src={image}
      alt="Handwritten note"
      // Sizing it before it loads keeps the list from jumping (and scrolled to the bottom).
      width={size ? size.width / INK_SCALE : undefined}
      height={size ? size.height / INK_SCALE : undefined}
    />
  );
}

/** Reads a PNG data URL's pixel size from its header (bytes 16-23), or undefined if it can't. */
function pngSize(dataUrl: string): { width: number; height: number } | undefined {
  try {
    const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1, dataUrl.indexOf(",") + 1 + 32);
    const bytes = atob(base64);
    const read = (at: number) =>
      ((bytes.charCodeAt(at) << 24) | (bytes.charCodeAt(at + 1) << 16) | (bytes.charCodeAt(at + 2) << 8) | bytes.charCodeAt(at + 3)) >>> 0;
    return { width: read(16), height: read(20) };
  } catch {
    return undefined;
  }
}

/**
 * Search: whether every word appears (ignoring case) in the note's typed title or typed long-form
 * details. With words to find, a handwritten title never matches. No words: every note matches.
 */
function matchesSearch(note: Note, words: string[]): boolean {
  if (words.length === 0) return true;
  if (note.titleText === undefined) return false;
  const text = `${note.titleText}\n${note.detailsText ?? ""}`.toLowerCase();
  return words.every((word) => text.includes(word));
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** How a due date stands out: red and bold once past; still to come, black (not grey), and bold within the next week. */
function dueClass(iso: string, now: number): string {
  const due = Date.parse(iso);
  return due < now ? "overdue" : due - now < WEEK_MS ? "due-soon" : "due-later";
}

/** Whose notebook a note is in, for choosing its parent: its owner's if it's shared with you, otherwise yours (undefined). */
function noteOwner(note: Note): { id: number; name: string } | undefined {
  return note.shared ? { id: note.shared.ownerId, name: note.shared.ownerName } : undefined;
}

/** Whose notebook a new note with these tags goes in: the owner of a tag shared with you, if it has one, otherwise yours. */
function tagsOwner(tagIds: number[], categories: Category[]): { id: number; name: string } | undefined {
  const shared = categories.find((category) => category.shared)?.tags.find((tag) => tagIds.includes(tag.id));
  return shared?.ownerId !== undefined ? { id: shared.ownerId, name: shared.ownerName ?? "its owner" } : undefined;
}

/**
 * Why a new note with these tags can't be added, if it has tags shared with you: it goes in their
 * owner's notebook, so it can only have tags shared by that one person, all ones you may edit, and no
 * due date (only the owner sets those). The server checks the same.
 */
function sharedNoteProblem(tagIds: number[], categories: Category[], dueDate: Due | undefined): string | undefined {
  const shared = categories.find((category) => category.shared)?.tags.filter((tag) => tagIds.includes(tag.id)) ?? [];
  if (shared.length === 0) return undefined;
  if (shared.length !== tagIds.filter((id) => !isLifetimeTag(id)).length) {
    return "A note with a tag shared with you can't also have your own tags.";
  }
  if (new Set(shared.map((tag) => tag.ownerId)).size > 1) return "A note can only have tags shared with you by one person.";
  const readOnly = shared.find((tag) => tag.permission === undefined || !allows(tag.permission, "edit"));
  if (readOnly) return `"${tagLabel(readOnly)}" is shared with you to read only, so you can't add notes to it.`;
  if (dueDate) return `Only ${shared[0]!.ownerName ?? "its owner"} can set due dates on their notes.`;
  return undefined;
}
