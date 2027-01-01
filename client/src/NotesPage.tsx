import { createPortal } from "react-dom";
import {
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
} from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faAlarmClock, faFile, faFileLines } from "@fortawesome/free-regular-svg-icons";
import {
  faAnglesLeft,
  faAnglesRight,
  faArrowDownWideShort,
  faChartDiagram,
  faCheck,
  faChevronLeft,
  faChevronRight,
  faCircleCheck,
  faCirclePlus,
  faCircleUp,
  faDeleteLeft,
  faListCheck,
  faMaximize,
  faX,
} from "@fortawesome/free-solid-svg-icons";
import { faFinishOrdering } from "./icons";
import {
  allows,
  isLongForm,
  longNoteSize,
  lifetimeOf,
  LIFETIME_ACTIVE,
  isActiveLifetime,
  isLifetimeTag,
  lifetimeStatesOf,
  takesLifetimeChoice,
  LIFETIME_ARCHIVED,
  LIFETIME_BIN,
  LIFETIME_CATEGORY_ID,
  LIFETIME_NEW,
  LIFETIME_WAITING,
  findSimilarNotes,
  isFilterTab,
  wholeWordsTyped,
  noteMatchesFilters,
  noteMatchesProperties,
  noteMatchesTab,
  noteUnderParents,
  orderNotes,
  parentForTabMove,
  propertyContextOf,
  sortGroupOf,
  tagsForTabMove,
  tagsForSharedNoteTabMove,
  validateTitle,
  validateTitleImage,
  withoutMarkers,
  type Category,
  type LifetimeChange,
  type Note,
  type NoteDetails,
  type NoteTitle,
  type Tab,
  type TabMove,
  type TabMoveChange,
  type WhiteboardLabel,
  type WhiteboardLabelSize,
  type WhiteboardNote,
  type WhiteboardRect,
  labelText,
  newWhiteboardItemId,
  WHITEBOARD_RECT_MIN_HEIGHT,
  WHITEBOARD_RECT_MIN_WIDTH,
  newNotePlace,
  topZ,
  frontZ,
  backZ,
  NOTE_CHANGED_ELSEWHERE,
  searchWordsOf,
} from "@nwsnotes/shared";
import { ApiError, api } from "./api";
import { BoardNote, type BoardNoteActions } from "./BoardNote";
import { estimateNoteSize, Whiteboard, type WhiteboardHandle } from "./Whiteboard";
import { AddRectButton, AddTextButton, Bench, BenchToggle } from "./WhiteboardBench";
import { BoardLabel, type BoardLabelActions } from "./BoardLabel";
import { BoardRect, type BoardRectActions, type RectBox } from "./BoardRect";
import { WhiteboardDrag, type DragSource, type WhiteboardDragHandle } from "./WhiteboardDrag";
import { isWaiting, offlineApi } from "./offline";
import { ConfirmDialog } from "./ConfirmDialog";
import { DueDateDialog, dueOf, dueRequest, dueTitle, sameDue, type Due } from "./DueDateDialog";
import { useWarnBeforeLeaving } from "./unsavedWork";
import { autoAcceptingTabMoves, describeTabMoveChange, TabMoveDialog } from "./TabMoveDialog";
import {  } from "./FormattedText";
import { flashIgnoredTap } from "./ignoredTap";
import { useCollapsedCategories, useExtraFilters, useSideCollapsed } from "./extraFilters";
import {
  childNotes,
  LONG_FORM_COLLAPSED_ID,
  LONG_FORM_FILTER_ID,
  possibleParents,
  shortTitle,
  toggleLongFormTick,
  treeNoteIds,
} from "./parents";
import { ParentDialog, ParentPill } from "./ParentDialog";
import { isTemporaryTabId } from "./temporaryTabs";
import { SimilarNotesPanel, useSimilarNotesChoices, type SimilarNoteRow } from "./SimilarNotesPanel";
import type { ExtraPill } from "./TagPills";
import { LongFormEditor, type TagsPanel } from "./LongFormEditor";
import { PinnedNote } from "./PinnedNote";
import { initialAlongside, type AlongsideChoice } from "./AlongsideDialog";
import { pathFor, type Page } from "./route";
import type { AccountMenuProps } from "./AccountMenu";
import { LeftTabStrip, LeftTabsToggle, type TabEntry } from "./Header";
import { useLongPress } from "./longPress";
import { useNoteDrag } from "./noteDrag";
import { SideColumn } from "./SideBySide";
import { columnRows, useColumnDrag } from "./columnDrag";
import { movingWith, treeDropChoice, treeDropOrder, TreeGap, withParent, type TreeDropChoice } from "./treeDrop";
import { extendUndo, offerUndo } from "./undo";
import { useLeftTabsHidden, type ColumnsChoice } from "./stylusMode";
import { usePinchZoom } from "./pinchZoom";
import { MicButton, useVoiceInput } from "./voiceInput";

const LONG_FORM_TITLE_FIRST = "Set the long note's title first";
import { StylusPad, type StylusPadHandle } from "./StylusPad";
import {
  BulkTagPicker,
  constraintsFor,
  missingRequiredCategory,
  selectedTagIds,
  MixedTagPicker,
  SHARED_CATEGORY_LOCK,
  passesNoneChoices,
  type BulkTagChanges,
  type TagSelection,
} from "./TagPickers";
import {  } from "./TagPills";
import { isPaged, useListColumns } from "./useListColumns";
import { AreaDivider, collapsedButtonSlots, useAreaHeight } from "./AreaDivider";
import { useNoteListing } from "./useNoteListing";
import { NoteItem, type NoteItemContext, type NoteListView } from "./NoteItem";
import { BulkSelectButtons, FilterControls, FilterRow, ListLifetimeButtons } from "./FilterRow";
import { useLongFormEditors, type EditorTagRules, type OpenEditor } from "./useLongFormEditors";
import { IconButton } from "./NoteParts";
import {
  aloneTagIds,
  matchesSearch,
  noteOwner,
  selectionFor,
  sharedNoteProblem,
  creatorTagLock,
  noteMoveOf,
  noteMoveQuestion,
  tagsOwner,
} from "./notesPageHelpers";

/** The search: on while its box is shown; its text narrows the list further. Kept across tabs, not remembered. */
export interface NotesSearch {
  on: boolean;
  text: string;
}

interface Props {
  /** The search, kept by the app (a voice command can set it too). */
  search: NotesSearch;
  onSearchChange: (search: NotesSearch) => void;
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
  /** With the Conversation setting on Left: opens the Conversation page from its tab at the end of the left strip (shown even with no left tabs). */
  onConversation?: () => void;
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
  /** A note was placed on a whiteboard tab, or moved there: its row. */
  onWhiteboardPlaced: (place: WhiteboardNote) => void;
  /** A note was taken off a whiteboard tab's board, back onto its bench. */
  onWhiteboardBenched: (tabId: number, noteId: number) => void;
  /** A text label was added to a whiteboard tab, or changed: the label. */
  onWhiteboardLabelSaved: (label: WhiteboardLabel) => void;
  /** A text label was deleted from a whiteboard tab. */
  onWhiteboardLabelDeleted: (labelId: string) => void;
  /** A rectangle was added to a whiteboard tab, or changed: the rectangle. */
  onWhiteboardRectSaved: (rect: WhiteboardRect) => void;
  /** A rectangle was deleted from a whiteboard tab. */
  onWhiteboardRectDeleted: (rectId: string) => void;
  /** How many hours back the "Created recently" and "Modified recently" filters look (the user's setting). */
  recentHours: number | undefined;
  /** Several notes changed at once (resetting the New tags); reload them. */
  onNotesChanged: () => void;
  /** Reloads the notes, resolving when that's done: for taking a long note over from another window. */
  reloadNotes: () => Promise<void>;
  /** The shared order of the notes, for every tab ("All" included). */
  noteOrder: number[];
  /** The notes placed on whiteboard tabs (see Specs/whiteboard.md). */
  whiteboards: WhiteboardNote[];
  /** The text labels on whiteboard tabs. */
  whiteboardLabels: WhiteboardLabel[];
  /** The rectangles on whiteboard tabs. */
  whiteboardRects: WhiteboardRect[];
  /** The note order changed (shown straight away, before it's saved). */
  onNoteOrderChanged: (noteOrder: number[]) => void;
  /** Multi-select mode started or ended; the app blocks the tabs and Settings while it's on, as during an edit. */
  onBulkChange: (active: boolean) => void;
  /** Whether there's unsaved work on the page (an edit, a long note, a title being written), which hides "Reload". */
  onUnsavedChange: (unsaved: boolean) => void;
  /** Whether the header's Undo button is greyed out: while a note or long note is open, or in multi-select. */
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
  /** The long note the address says is open ("new" for one with no accepted title yet), or none. */
  openNote: number | "new" | undefined;
  /**
   * Changes the open long note in the address: `newEntry` when one is opened (so Back leaves it),
   * `replace` when a new one gets its id; otherwise as a page left (back to where it was opened from).
   */
  onOpenNoteChange: (note: number | "new" | undefined, options?: { replace?: boolean; newEntry?: boolean }) => void;
  /** Set here to say which history entries Back and Forward pass over: long notes Cancel deleted. */
  historySkip: RefObject<((page: Page) => boolean) | undefined>;
  /** Side-by-side tabs, when they're showing. */
  sideBySide?: SideBySideView;
  /**
   * One-tab mode, when side by side would fit: the long editor's "Open tab alongside" (see
   * Specs/long-form.md), listing `tabEntries` ("All" first) and opening the chosen one alongside the editor.
   */
  alongside?: { tabEntries: TabEntry[]; onOpen: (tabId: number | undefined) => void };
  /** Set here, for Back and Forward over "Open tab alongside": what the editors do as side by side goes off or comes on. */
  layoutControl?: RefObject<LayoutControl | undefined>;
  /**
   * A long note's "View complete hierarchy", once its editor has been finished: a temporary tab with the note and
   * everything under it, in hierarchy (see temporaryTabs.ts). Side by side, in `column` (the editor's).
   */
  onViewHierarchy: (note: Note, column: number | undefined) => void;
}

/** What the long editors do when Back or Forward goes over "Open tab alongside" (see useLongFormEditors). */
export interface LayoutControl {
  /** Back to one tab: every editor but note `noteId`'s is finished, that one goes back to one tab, then `leave` turns side by side off. */
  toOneTab: (noteId: number | undefined, leave: () => void) => Promise<void>;
  /** Forward to side by side: the one-tab editor goes into the Active column. */
  toSide: () => void;
}

/** Where a pinned note's editor (drawn in one place, see NotesPage) is shown: `host` is moved into this slot. */
function PinnedSlot({ host }: { host: HTMLDivElement }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const slot = ref.current;
    if (!slot) return;
    slot.appendChild(host);
    return () => {
      if (host.parentNode === slot) slot.removeChild(host);
    };
  }, [host]);
  return <div className="pinned-slot" ref={ref} />;
}

const OFFLINE_HINT = "Not available offline";

/** No filter-row choices (one object, so it stays the same between renders). */
const NO_EXTRA_SELECTION: TagSelection = {};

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
  /** Side by side goes off, showing column `index`'s tab; with `noteId`, that long note's editor stays open in one tab. */
  onExpand: (index: number, noteId?: number) => void;
  /** With two columns and room for a third: the "…" menu's "Show a third tab". */
  onShowThird?: () => void;
  /** The account button, at the right of the last column's header (there's no header strip side by side). */
  account: AccountMenuProps;
  /** The first column's place for the Undo button (there's no header strip side by side). */
  cornerRef: (element: HTMLElement | null) => void;
  /** The last column's place for the header icons, just left of its "…" menu. */
  iconsRef: (element: HTMLElement | null) => void;
}

const NOTICE_MS = 4000;
/** How long a notice with a button (such as Undo) stays. */
const ACTION_NOTICE_MS = 8000;
/** About how big a new, empty text label is, for putting its centre in the middle of the view. */
const NEW_LABEL_SIZE = { width: 160, height: 24 };
/** Holding Add this long adds the note at the top of the tab. */

export function NotesPage({
  search,
  onSearchChange,
  notes,
  categories,
  selectedTab,
  tabs,
  allTabHierarchy,
  leftTabs,
  onConversation,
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
  onWhiteboardPlaced,
  onWhiteboardBenched,
  onWhiteboardLabelSaved,
  onWhiteboardLabelDeleted,
  onWhiteboardRectSaved,
  onWhiteboardRectDeleted,
  recentHours,
  onNotesChanged,
  reloadNotes,
  noteOrder,
  whiteboards,
  whiteboardLabels,
  whiteboardRects,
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
  alongside,
  layoutControl,
  onViewHierarchy,
}: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  /**
   * A whiteboard tab shown on its own shows its notes on a board instead of in a list (side by side, it's a list in its
   * column). The board ignores Show in hierarchy and Sort by, whose values the tab keeps for if it goes back to a list.
   */
  const whiteboardTab = sideBySide === undefined && selectedTab?.noteId === undefined && selectedTab?.layout === "whiteboard" ? selectedTab : undefined;
  /** The tab a note is moved out of when it's dragged onto another: a temporary tab is "All" (undefined), with no tags to take away. */
  const moveFromTab = isTemporaryTabId(selectedTab?.id) ? undefined : selectedTab;
  const listingTab = useMemo(
    () => (whiteboardTab ? { ...whiteboardTab, hierarchy: undefined, sortCategoryId: undefined } : selectedTab),
    [whiteboardTab, selectedTab],
  );
  /** The board, for where its view is (a new note goes in the middle of it). */
  const boardHandle = useRef<WhiteboardHandle>(null);
  /** Dragging notes on the board, and from the bench onto it. */
  const boardDrag = useRef<WhiteboardDragHandle>(null);
  /** The bench is showing (it's a new one for each whiteboard tab). */
  const [benchShown, setBenchShown] = useState(true);
  const { columnTotal, columnsRef, fitColumns, pages, goToPage, showPageOf, jumpTo } = useListColumns(listRef, columns, sideBySide === undefined && !whiteboardTab);
  const inputRef = useRef<HTMLInputElement>(null);
  const padRef = useRef<StylusPadHandle>(null);
  const [title, setTitle] = useState("");
  /** The tags chosen while editing a note (the new-note choices are kept separately and come back afterwards). */
  const [editSelection, setEditSelection] = useState<TagSelection>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  /** A short message over the bottom of the list, e.g. when a new note is hidden by the filters. */
  const [notice, setNotice] = useState<{ text: string; error?: boolean; action?: { label: string; run: () => void } }>();
  /** The note whose archive / reinstate / bin button is being handled. */
  const [busyNoteId, setBusyNoteId] = useState<number>();
  /** Side by side (see Specs/long-form.md, "Long notes side by side"): a column per tab, each of which can have its own editor open. */
  const sideBySideOn = sideBySide !== undefined;
  /** Edit-order mode: notes get grips for dragging. Not remembered; never on "All". */
  const [ordering, setOrdering] = useState(false);

  /**
   * Multi-select (list-check) mode, for bulk tag editing: the selected notes and the pills clicked so
   * far. Undefined when it's off. It never overlaps editing, a long note or edit-order mode.
   */
  const [bulk, setBulk] = useState<{
    noteIds: number[];
    changes: BulkTagChanges;
    /** The parent chosen for every selected note: undefined if none was chosen (each keeps its own), null for no parent. */
    parent?: number | null;
  }>();
  const bulkActive = bulk !== undefined;
  /** In multi-select, something has been changed, so the selection is locked and Accept shows. */
  const bulkChanged = bulk !== undefined && (bulk.changes.size > 0 || bulk.parent !== undefined);
  /** Whether the new-note canvas has writing on it, so list-check can't start over an unsaved note. */
  const [padInked, setPadInked] = useState(false);
  /** While a handwritten note is being edited: its writing has been changed (written on, rubbed out or cleared). */
  const editInkChanged = useRef(false);

  const onBulkChangeRef = useRef(onBulkChange);
  onBulkChangeRef.current = onBulkChange;
  useEffect(() => onBulkChangeRef.current(bulkActive), [bulkActive]);
  // Leaving the page ends it, so the tabs aren't left blocked.
  useEffect(() => () => onBulkChangeRef.current(false), []);

  /** What the long editors need from further down the page, read when they act (not while drawing). */
  const editorTagRules = useRef<EditorTagRules>({ constraints: new Map(), userCategories: [] });
  const {
    editors,
    oneTabEditor,
    parentEditor,
    longFormId,
    addBlocked,
    selectedEditor,
    held,
    isHeld,
    shownColumns,
    openLongForm,
    createLongForm,
    finishFor,
    finishThen,
    finishThenAfterwards,
    finisherFor,
    finishAllThen,
    carryAlongside,
    openInNewColumn,
    backToOneTab,
    longFormFinished,
    editorSaved,
    toggleParent,
    interactEditor,
    pressColumn,
  } = useLongFormEditors({
    notes,
    selectedTab,
    sideBySide,
    stylusMode,
    tagSelection,
    onTagSelectionChange,
    openNote,
    onOpenNoteChange,
    historySkip,
    onNoteAdded,
    onNoteUpdated,
    tagRules: editorTagRules,
    setOrdering,
    setNotice,
  });

  if (layoutControl) layoutControl.current = { toOneTab: backToOneTab, toSide: carryAlongside };

  /**
   * The "…" menu's "View complete hierarchy" for long note `noteId` (undefined: a new note before its title is
   * accepted), with `view` doing it. Only for a note with child notes (not counting those in the Bin), so not
   * for a new note; greyed out with a hint for one in the Bin.
   */
  function hierarchyFor(noteId: number | undefined, view: (note: Note) => void) {
    const note = noteId === undefined ? undefined : notes.find((other) => other.id === noteId);
    if (!note || childNotes(notes, note.id).length === 0) return undefined;
    const hint = lifetimeOf(note) === LIFETIME_BIN ? "Not for a note in the Bin" : undefined;
    return { hint, onView: () => hint === undefined && view(note) };
  }

  /**
   * The "…" menu's "Set Waiting and Finish" (a New or Active note) and "Archive and Finish" (New, Active or
   * Waiting) for long note `noteId` (undefined: a new note before its title is accepted, which is New) in
   * editor `key`: it's finished, as Finish does, then its Lifetime is changed as the list's buttons change it.
   * Not for a note shared with me that I can't edit.
   */
  function lifetimeFor(noteId: number | undefined, key: number) {
    const note = noteId === undefined ? undefined : notes.find((other) => other.id === noteId);
    if (noteId !== undefined && !note) return undefined;
    if (note?.shared && !allows(note.shared.permission, "edit")) return undefined;
    const lifetime = note ? lifetimeOf(note) : LIFETIME_NEW;
    const waiting = lifetime === LIFETIME_NEW || isActiveLifetime(lifetime);
    const archive = waiting || lifetime === LIFETIME_WAITING;
    if (!archive) return undefined;
    return {
      waiting,
      archive,
      hint: note ? undefined : "Accept the title first",
      onChoose: (change: "Waiting" | "Archived") => note && finishThenAfterwards(key, () => void changeLifetime(note, change)),
    };
  }

  /**
   * "Open tab alongside" for the one-tab editor of note `noteId` (undefined: a new note before its title is
   * accepted): every tab, the note's own pseudo-tab greyed out, starting on the selected tab.
   */
  function alongsideFor(noteId: number | undefined) {
    if (!alongside) return undefined;
    const choices: AlongsideChoice[] = alongside.tabEntries.map((entry) => ({
      entry,
      disabled: noteId !== undefined && entry.id !== undefined && tabs.find((tab) => tab.id === entry.id)?.noteId === noteId ? "This note is already open" : undefined,
    }));
    return {
      choices,
      initial: initialAlongside(choices, selectedTab?.id),
      hint: noteId === undefined ? "Accept the title first" : undefined,
      onOpen: (tabId: number | undefined) => {
        carryAlongside();
        alongside.onOpen(tabId);
      },
    };
  }

  /** The long note pinned as the selected tab (a pseudo-tab), one-tab mode; its editor is open while the tab is selected. */
  const pinnedNoteId = sideBySide ? undefined : selectedTab?.noteId;
  /** Where each pinned note's editor shows: one-tab mode's place, or the first column showing its tab (another column showing it has its own). */
  const pinnedPlaces = new Map<number, number | "one-tab">();
  if (sideBySide) {
    sideBySide.columns.forEach((column, index) => {
      const noteId = column.tab?.noteId;
      if (noteId !== undefined && !pinnedPlaces.has(noteId)) pinnedPlaces.set(noteId, index);
    });
  } else if (pinnedNoteId !== undefined) {
    pinnedPlaces.set(pinnedNoteId, "one-tab");
  }
  /** Each pinned note's editor's own element, moved into wherever it shows (see PinnedSlot). */
  const pinnedHosts = useRef(new Map<number, HTMLDivElement>());
  function pinnedHost(noteId: number): HTMLDivElement {
    let host = pinnedHosts.current.get(noteId);
    if (!host) {
      host = document.createElement("div");
      host.className = "pinned-host";
      pinnedHosts.current.set(noteId, host);
    }
    return host;
  }
  /**
   * The long note whose tags the add area shows ("Tags for this Long note" mode, see Specs/long-form.md,
   * "The long note's tags in the add area"): one-tab mode, the open editor's note or else the pinned note's;
   * side by side, the Active column's (its editor's, or its pseudo-tab's).
   */
  const tagsEditor = sideBySide
    ? editors.find((editor) => editor.side && editor.column === sideBySide.active && !isHeld(editor))
    : oneTabEditor;
  const tagsPinnedCandidate = tagsEditor ? undefined : sideBySide ? sideBySide.columns[sideBySide.active]?.tab?.noteId : pinnedNoteId;
  const tagsPinned =
    tagsPinnedCandidate !== undefined &&
    notes.some((note) => note.id === tagsPinnedCandidate && isLongForm(note) && lifetimeOf(note) !== LIFETIME_BIN)
      ? tagsPinnedCandidate
      : undefined;
  /** Which long note that is (by editor, or pinned note), so the area can tell when it changes. */
  const tagsTargetKey = tagsEditor ? `editor-${tagsEditor.key}` : tagsPinned !== undefined ? `pinned-${tagsPinned}` : undefined;
  /**
   * "Add a regular note" was clicked: the add area is back to adding regular notes (with the long note's tags
   * kept in its editor) until a note is added or Clear is pressed.
   */
  const [addingRegular, setAddingRegular] = useState(false);
  // Another long note's tags to show (one opened, or another column made Active): its tags show, unless a
  // regular note is part-way written (typed or handwritten), which is kept, with the area as it is.
  const draftRef = useRef(false);
  draftRef.current = title.trim() !== "" || padInked;
  useEffect(() => {
    setAddingRegular(draftRef.current);
  }, [tagsTargetKey]);
  /** The add area shows the long note's tags instead of the new-note controls (not while a note is being edited, or in multi-select). */
  const tagsMode = tagsTargetKey !== undefined && !addingRegular && !editingNote && !bulk;
  /** The add area's tags-mode label: side by side it names the note (as saved, cut to 20 characters). */
  const tagsLabel = (() => {
    const id = tagsEditor ? tagsEditor.id : tagsPinned;
    const saved = id === undefined ? undefined : (notes.find((note) => note.id === id)?.titleText ?? tagsEditor?.note?.titleText);
    if (!sideBySide || !saved) return "Tags for this Long note:";
    return `Tags for '${saved.length > 20 ? `${saved.slice(0, 19)}…` : saved}':`;
  })();
  /** "Add a regular note" waits for a new long note's title to be accepted. */
  const regularBlocked = tagsEditor !== undefined && tagsEditor.id === undefined;
  /** Set by the editor whose tags show, to read them as they are now. */
  const tagsSource = useRef<(() => TagSelection) | undefined>(undefined);
  /** The element in the add area the long note's tags are drawn into (by its editor). */
  const [tagsHost, setTagsHost] = useState<HTMLDivElement | null>(null);
  /** The add area's tags-mode part, where finger taps are ignored in stylus mode. */
  const [tagsArea, setTagsArea] = useState<HTMLDivElement | null>(null);
  // In stylus mode, finger and palm taps on the long note's tags in the add area are ignored (a stylus or
  // mouse works), so a hand resting there while writing can't change them. Fingers can still scroll.
  useEffect(() => {
    if (!tagsArea || !stylusMode) return;
    let lastPointerType = "";
    const onPointerDown = (event: PointerEvent) => {
      lastPointerType = event.pointerType;
    };
    const onClick = (event: MouseEvent) => {
      const pointerType = typeof PointerEvent !== "undefined" && event instanceof PointerEvent ? event.pointerType || (event.detail > 0 ? lastPointerType : "") : lastPointerType;
      if (pointerType !== "touch") return;
      event.preventDefault();
      event.stopPropagation();
      flashIgnoredTap(event.target);
    };
    tagsArea.addEventListener("pointerdown", onPointerDown, true);
    tagsArea.addEventListener("click", onClick, true);
    tagsArea.addEventListener("dblclick", onClick, true);
    return () => {
      tagsArea.removeEventListener("pointerdown", onPointerDown, true);
      tagsArea.removeEventListener("click", onClick, true);
      tagsArea.removeEventListener("dblclick", onClick, true);
    };
  }, [tagsArea, stylusMode]);

  /** A pinned note's editor is open: one-tab mode's, or in any side-by-side column. */
  const pinnedOpen = sideBySide ? sideBySide.columns.some((column) => column.tab?.noteId !== undefined) : pinnedNoteId !== undefined;
  const unsaved = editingNote !== undefined || editors.length > 0 || pinnedOpen || bulkActive || title.trim() !== "" || padInked;
  const onUnsavedChangeRef = useRef(onUnsavedChange);
  onUnsavedChangeRef.current = onUnsavedChange;
  useEffect(() => onUnsavedChangeRef.current(unsaved), [unsaved]);
  useEffect(() => () => onUnsavedChangeRef.current(false), []);
  const undoBlocked = editingNote !== undefined || editors.length > 0 || pinnedOpen || bulkActive;
  const onUndoBlockedChangeRef = useRef(onUndoBlockedChange);
  onUndoBlockedChangeRef.current = onUndoBlockedChange;
  useEffect(() => onUndoBlockedChangeRef.current(undoBlocked), [undoBlocked]);
  useEffect(() => () => onUndoBlockedChangeRef.current(false), []);


  /** The kind of pointer that last touched the new-note controls, for browsers whose clicks don't say. */
  const lastPointerType = useRef("");
  const [savedExtraSelection, setExtraSelection] = useExtraFilters(selectedTab?.id);
  /** Side by side there's no filter row: its choices are kept for one-tab mode, but don't apply. */
  const extraSelection = sideBySide ? NO_EXTRA_SELECTION : savedExtraSelection;
  /** Side by side: each column's tab's collapsed notes (the same as its one-tab list's). */
  const [sideCollapsed, toggleSideCollapsed] = useSideCollapsed(sideBySide?.columns.map((column) => column.tab?.id) ?? []);
  /** The left strip is hidden by the eye button above it (in the header). */
  const [leftTabsHidden] = useLeftTabsHidden();
  /** Whether there's a left strip: some tab is set to Left, or the Conversation tab is. */
  const leftStrip = leftTabs.length > 0 || onConversation !== undefined;
  /**
   * While a long note with handwritten details is open, the area is collapsed (more room for the
   * canvas) and can't be expanded; the remembered setting isn't changed, so it comes back afterwards.
   */
  const handwrittenLongForm = editors.some((editor) => (editor.note ? editor.note.detailsImage !== undefined : stylusMode));
  /** The page, measured to keep the list some room when the add/edit area is dragged taller. */
  const notesPageRef = useRef<HTMLDivElement>(null);
  // Pinching changes the Zoom setting; not while a long note is open (its editor would be laid out again under the pen).
  usePinchZoom(notesPageRef, editors.length === 0 && !pinnedOpen);
  /** The add/edit area's height: dragged with the divider, or one of the standard heights. */
  const area = useAreaHeight({
    handwrittenLongForm,
    // Not with a handwritten long note open, nor in multi-select.
    resizeDisabled: handwrittenLongForm || bulkActive,
    pageRef: notesPageRef,
  });
  const { areaHeight, fullTagList } = area;
  /** Whether the add/edit area is wider than its form's 48rem, so the form doesn't fill it (worked out as it resizes). */
  const [areaElement, setAreaElement] = useState<HTMLDivElement | null>(null);
  const [areaWide, setAreaWide] = useState(false);
  useEffect(() => {
    if (!areaElement) return;
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const style = getComputedStyle(areaElement);
      const inner = areaElement.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      setAreaWide(inner > 48 * rem);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(areaElement);
    return () => observer.disconnect();
  }, [areaElement]);

  /** The add/edit area's categories shown as dropdowns rather than pills, for this tab (remembered on this device). */
  // A temporary tab shows the categories as "All" does.
  const [collapsedCategories, setCollapsedCategories] = useCollapsedCategories(isTemporaryTabId(selectedTab?.id) ? undefined : selectedTab?.id);

  /**
   * The canvas is shown in stylus mode, and when editing a handwritten note whatever the mode. Neither
   * it nor the title box shows in multi-select mode.
   */
  const showCanvas = !bulkActive && (editingNote ? editingNote.titleImage !== undefined : stylusMode);

  /**
   * Voice input (see Specs/voice.md): a microphone button under Add or Update, where there's room for it,
   * while the title box shows (adding or editing a typed note), and only where the browser has speech
   * recognition. Words heard go into the title box; the note is only saved by Add or Update.
   */
  const voice = useVoiceInput(title, setTitle);
  const { cancel: cancelVoice, finish: finishVoice } = voice;

  /**
   * The extra buttons under the core ones (Accept or Add/Update, Cancel, Clear with the canvas), in order of priority. The
   * expanded area shows every one that applies. The collapsed area shows them in one column, only as many as
   * fit under the core buttons, dropping the lowest priority first as it gets shorter. In multi-select the
   * list-check button (to stop) is a core button.
   */
  const extraButtons = (
    // While a long note is open, Clear (back to its tags) comes first, so it's always there.
    tagsTargetKey !== undefined ? (["clear", "mic", "long", "due", "multi", "order"] as const) : (["mic", "long", "clear", "due", "multi", "order"] as const)
  ).filter((button) => {
    // Showing a long note's tags, the button columns are left empty.
    if (tagsMode) return false;
    switch (button) {
      case "mic":
        return voice.supported && !bulkActive && !showCanvas;
      case "long":
        return !bulkActive;
      case "due":
        return !bulkActive && editingNote?.shared === undefined;
      case "clear":
        // Empties the title box. With the canvas, Clear is a core button instead (and while editing, Cancel is).
        return !bulkActive && !showCanvas && !editingNote;
      case "multi":
        // Not available side by side, so no (greyed-out) button there.
        return !editingNote && !bulkActive && sideBySide === undefined;
      case "order":
        // Side by side only (one tab has the filter row's button).
        return sideBySide !== undefined && !bulkActive;
    }
  });
  const coreButtonCount = bulk ? (bulkChanged ? 2 : 1) : 1 + (editingNote ? 1 : 0) + (showCanvas ? 1 : 0);
  const buttonSlots = fullTagList ? undefined : collapsedButtonSlots(areaHeight);
  /**
   * On a window wide enough that the area's 48rem form doesn't fill it, the collapsed area keeps every extra
   * button too: they go on into more columns, which widen the form into the spare room at the sides rather
   * than narrowing the title box or canvas.
   */
  /** The collapsed area always has (at least) two columns of buttons, so Clear is always there. */
  const fittedExtras = buttonSlots === undefined ? extraButtons.length : Math.min(extraButtons.length, Math.max(0, 2 * buttonSlots - coreButtonCount));
  const shownExtraCount = buttonSlots !== undefined && areaWide ? extraButtons.length : fittedExtras;
  const shownExtras = new Set(extraButtons.slice(0, shownExtraCount));
  const addedButtonColumns =
    buttonSlots === undefined
      ? 0
      : Math.max(2, Math.ceil((coreButtonCount + shownExtraCount) / buttonSlots)) - Math.max(2, Math.ceil((coreButtonCount + fittedExtras) / buttonSlots));
  const micShown = shownExtras.has("mic");
  // Losing the button (the area made too short for it), multi-select or changing tab cancels listening, taking its words out of the box.
  useEffect(() => {
    if (!micShown) cancelVoice();
  }, [micShown, cancelVoice]);
  useEffect(() => cancelVoice(), [selectedTab?.id, cancelVoice]);
  // An edit starting or ending sets the box itself; going offline keeps the words heard so far.
  useEffect(() => finishVoice(), [editingNote?.id, finishVoice]);
  useEffect(() => {
    if (offline) finishVoice();
  }, [offline, finishVoice]);
  /** Categories with a dropdown in the new-note area: not the built-in Lifetime one. */
  const userCategories = useMemo(() => categories.filter((category) => !category.system), [categories]);
  /**
   * The notebook's custom Active states (see Specs/lifetime.md, "Custom Active states"): with any, editing a note and
   * multi-select offer a Lifetime line. A team's notebook has none.
   */
  const lifetimeStates = useMemo(() => lifetimeStatesOf(categories), [categories]);
  const lifetimeCategory = categories.find((category) => category.id === LIFETIME_CATEGORY_ID);
  /**
   * The Lifetime line when editing `note`: Active and the custom states (and New, for a New note), only for the
   * notebook's own saved notes that are New, Active or in a custom state. Undefined when it isn't offered.
   */
  const editLifetimeCategory = (note: Note): Category | undefined => {
    if (lifetimeStates.length === 0 || !lifetimeCategory || note.shared || note.id < 0 || !takesLifetimeChoice(lifetimeOf(note))) return undefined;
    const isNew = lifetimeOf(note) === LIFETIME_NEW;
    return { ...lifetimeCategory, tags: lifetimeCategory.tags.filter((tag) => isActiveLifetime(tag.id) || (isNew && tag.id === LIFETIME_NEW)) };
  };
  /** The categories the editor shows for `note`: the user's own, then the Lifetime line if it's offered. */
  const editCategoriesFor = (note: Note): Category[] => {
    const lifetime = editLifetimeCategory(note);
    return lifetime ? [...userCategories, lifetime] : userCategories;
  };
  /** Multi-select's Lifetime line: Active and the custom states (none without custom states). */
  const bulkLifetimeCategory: Category | undefined =
    lifetimeStates.length > 0 && lifetimeCategory
      ? { ...lifetimeCategory, tags: lifetimeCategory.tags.filter((tag) => isActiveLifetime(tag.id)) }
      : undefined;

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

  // Hidden notes aren't changed, just not listed. Bin notes are hidden unless a filter ticks Bin.
  // Every tab ("All" included) lists the notes in the shared order, then any unordered ones in creation order.
  /** Search: on while the box is shown; its text narrows the list further. Kept across tabs, not remembered. */
  // Kept by the app, so a search by voice (on the Conversation page) shows here too.
  const { on: searchOn, text: searchText } = search;
  const setSearchText = (text: string) => onSearchChange({ on: true, text });
  const searchWords = useMemo(() => searchWordsOf(searchText), [searchText]);
  // Side by side there's no search: an open one is closed.
  useEffect(() => {
    if (!sideBySideOn) return;
    onSearchChange({ on: false, text: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only as side by side goes on or off; `onSearchChange` can be a fresh function each render.
  }, [sideBySideOn]);

  /** The time due dates are compared with, updated each minute so they turn bold, then red, by themselves
   * (and the Properties filter's due-date rules follow along). */
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const {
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
  } = useNoteListing({
    notes,
    categories,
    selectedTab: listingTab,
    extraSelection,
    noteOrder,
    allTabHierarchy,
    sideBySide,
    sideCollapsed,
    searchWords,
    now,
    recentHours,
  });

  // Similar notes while typing (see Specs/similar-notes.md), on a tab that has it turned on.
  const similarTab = selectedTab && !isTemporaryTabId(selectedTab.id) && selectedTab.similarNotes ? selectedTab : undefined;
  const [similarChoices, setSimilarChoices] = useSimilarNotesChoices();
  /** Hidden with its X: until the next note (the title box is emptied, by adding the note or clearing it). */
  const [similarHidden, setSimilarHidden] = useState(false);
  const noTitleTyped = title.trim() === "";
  useEffect(() => {
    if (noTitleTyped) setSimilarHidden(false);
  }, [noTitleTyped]);
  const similarOn = similarTab !== undefined && !similarHidden && !editingNote && !bulkActive && !showCanvas && !tagsMode;
  // Only the whole words typed are checked, so nothing changes while a word is still being typed.
  const similarTyped = similarOn ? wholeWordsTyped(title) : undefined;
  const similarRows = useMemo((): SimilarNoteRow[] => {
    if (!similarTab || similarTyped === undefined) return [];
    /** Whether the tab shows the note (going by the tab itself, not the filter row). Bin notes only if it ticks Bin. */
    const shownOn = (note: Note, tab: Tab) =>
      noteMatchesTab(note, tab, propertyContext) &&
      (lifetimeOf(note) !== LIFETIME_BIN || tab.categories.some((filter) => filter.categoryId === LIFETIME_CATEGORY_ID && filter.tagIds.includes(LIFETIME_BIN)));
    // The user's own typed regular notes: not handwritten, long or shared with them.
    const ownNotes = notes.filter((note) => !note.shared);
    const candidates = ownNotes.filter(
      (note) =>
        note.titleText !== undefined &&
        !isLongForm(note) &&
        (similarChoices.archived || lifetimeOf(note) === LIFETIME_NEW || lifetimeOf(note) === LIFETIME_ACTIVE) &&
        (similarChoices.allTabs || shownOn(note, similarTab)),
    );
    return findSimilarNotes(similarTyped, candidates, (note) => shownOn(note, similarTab)).map((found) => {
      const { note } = found;
      const otherTabs = tabs.filter((tab) => isFilterTab(tab) && tab.id !== similarTab.id && shownOn(note, tab)).map((tab) => tab.name);
      return { ...found, otherTabs, intoTab: intoTabOf(note, found.inCurrentTab) };
    });

    /** "Edit into this tab": the tags a drag onto the tab would give the note, and the tab's parent note if it needs one. */
    function intoTabOf(note: Note, inCurrentTab: boolean): SimilarNoteRow["intoTab"] {
      const tab = similarTab!;
      if (inCurrentTab) return { ok: false, reason: `It's on ${tab.name} already` };
      if (lifetimeOf(note) === LIFETIME_BIN) return { ok: false, reason: "It's in the Bin, which tabs don't show" };
      const move = tagsForTabMove(note, categories, tab, undefined);
      if (!move.ok) return { ok: false, reason: move.error };
      const moved = { ...note, tagIds: move.tagIds };
      const edited = { ...moved, parentId: parentForTabMove(moved, tab, ownNotes) ?? moved.parentId };
      // Editing a note keeps its Lifetime.
      if (lifetimeOf(edited) !== lifetimeOf(note)) return { ok: false, reason: `${tab.name} needs a different Lifetime, which editing can't change` };
      if (!shownOn(edited, tab)) return { ok: false, reason: `Editing its tags can't put it in ${tab.name}` };
      return { ok: true, note: edited };
    }
  }, [similarTab, similarTyped, similarChoices, notes, tabs, categories, propertyContext]);

  /** Ticks or unticks a long note in the filter (ticking it ticks the notes under it too). */
  function tickLongForm(noteId: number, tick: boolean) {
    setExtraSelection({ ...extraSelection, [LONG_FORM_FILTER_ID]: toggleLongFormTick(notes, longFormTicks, noteId, tick) });
  }
  /** Ticks only this long note in the filter, unticking any others (the child-count pill). */
  function tickOnlyLongForm(noteId: number) {
    setExtraSelection({ ...extraSelection, [LONG_FORM_FILTER_ID]: [noteId] });
  }
  /** Hides the notes under this one in the list (a caret, or the Long filter's grey tick), or shows them again. */
  function toggleCollapsed(noteId: number) {
    // The note stays where it is in the window while the notes under it come and go (see the list's scrolling below).
    const list = listRef.current;
    const row = list?.querySelector(`[data-note-id="${noteId}"]`);
    if (list && row) collapseAnchor.current = { noteId, top: row.getBoundingClientRect().top - list.getBoundingClientRect().top };
    const next = new Set(collapsedIds);
    if (!next.delete(noteId)) next.add(noteId);
    setExtraSelection({ ...extraSelection, [LONG_FORM_COLLAPSED_ID]: [...next] });
  }

  /** The extra pills after a note's tags: "Long (12)", its parent's title, and a long note's child count. */
  function specialPills(note: Note, tabFilters: Tab["categories"], tabProperties: number[], tabParents: number[], column: number | undefined): ExtraPill[] {
    const pills: ExtraPill[] = [];
    const size = longNoteSize(note);
    if (size) {
      // Red while it's the parent new notes go inside; tapping it makes it that parent (again to make it none).
      // Not in multi-select, which needs the row's taps.
      // Side by side the selected editor's note is red in every column showing it, or with none selected the
      // add area's Parent pill choice. Tapping the pill of a note open in an editor works its parent button;
      // tapping another's unselects any selected editor and makes it the Parent pill choice.
      const openEditor = sideBySide ? editors.find((editor) => editor.side && editor.id === note.id) : undefined;
      const selected = sideBySide && parentEditor ? parentEditor.id === note.id : newParent === note.id;
      const canChoose = !bulk && lifetimeOf(note) !== LIFETIME_BIN;
      const heldOpen = openEditor !== undefined && isHeld(openEditor);
      pills.push({
        kind: "long-form",
        // How long it is: typed lines, or handwritten pages with a page icon.
        ...(size.unit === "pages"
          ? { text: `Long (${size.count}`, endIcon: faFile, endText: ")" }
          : { text: `Long (${size.count})` }),
        label: `Long (${size.count} ${size.count === 1 ? size.unit.slice(0, -1) : size.unit})`,
        selected,
        ...(canChoose &&
          (openEditor
            ? {
                title: heldOpen
                  ? "Its editor's column is hidden"
                  : selected
                    ? "New notes go inside this note (its editor's parent button is on): tap to stop"
                    : "Tap to put new notes inside this note (as its editor's parent button does)",
                onClick: () => toggleParent(openEditor.key),
                disabled: rowBlocked || heldOpen,
              }
            : {
                title: selected ? "New notes go inside this note: tap to stop" : "Tap to put new notes inside this note",
                onClick: () => {
                  // Side by side, a selected editor would win over the Parent pill choice: unselect it.
                  if (parentEditor && sideBySide) toggleParent(parentEditor.key);
                  // On a tab with parent notes, a new note needs one, so tapping again goes back to the tab's.
                  setNewParentChoice(selected ? (tabParentTree ? undefined : null) : note.id);
                },
                disabled: rowBlocked,
              })),
      });
    }
    // A child whose parent has gone (or isn't shared with you) shows no parent pill.
    const parent = note.parentId === undefined ? undefined : notes.find((n) => n.id === note.parentId);
    if (parent?.titleText !== undefined) {
      const inside = `Inside "${withoutMarkers(parent.titleText)}"`;
      // Tapping it opens the parent in the long editor, as its Edit button does (in this list's column, side by side).
      // Not in multi-select, which needs the row's taps, nor while ordering; greyed out when its Edit button would be.
      const canOpen = isLongForm(parent) && mayChange(parent, "edit") && !bulk && !ordering;
      const alreadyOpen = editors.some((editor) => editor.id === parent.id);
      pills.push({
        kind: "parent",
        text: shortTitle(parent, 20),
        title: inside,
        ...(canOpen && {
          title: blocked ? `${inside}: finish or cancel the current edit first` : alreadyOpen ? `${inside}: it's already open` : `${inside}: tap to open it`,
          onClick: () => openLongForm(parent, { column }),
          disabled: blocked || saving || busyNoteId !== undefined || alreadyOpen,
        }),
      });
    }
    if (isLongForm(note)) {
      // Direct children only (not in the Bin): how many this tab shows (ignoring the filter row), of how many.
      const children = childNotes(notes, note.id);
      if (children.length > 0) {
        const shown = children.filter((child) => noteMatchesTab(child, { categories: tabFilters, properties: tabProperties, parents: tabParents }, propertyContext)).length;
        const text = shown === children.length ? `${children.length}` : `${shown} of ${children.length}`;
        const label = `${text} child ${children.length === 1 ? "note" : "notes"}`;
        // Tapping it ticks just this note in the Long filter (unticking any others), listing it and everything under it.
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
    onSearchChange({ on: !searchOn, text: "" });
  }

  /** The list as it was when a drag started: live updates don't change what's shown until the drop. */
  const dragList = useRef<Note[]>(undefined);
  /** The dragged note's level when it was picked up (with Show in hierarchy, moving it sideways changes that). */
  const dragDepth = useRef(0);
  const { drag, gripHandlers } = useNoteDrag(
    listRef,
    (noteId, target, shift) => void (hierarchyOn ? dropInOneTabTree(noteId, target, shift) : dropNote(noteId, target)),
    {
      // Any tab but "All" (which has no data-drop-tab) and the one showing.
      selector: '[data-drop-tab]:not([aria-selected="true"])',
      onDrop: (noteId, zone) => dropNoteOnTab(noteId, Number(zone.dataset.dropTab)),
    },
    // On a sorted tab, a note can only be dragged among its own group (drawn as a tree, each parent's notes are anyway).
    (noteId, target) => (hierarchyOn ? target : withinGroup(noteId, target, dragList.current ?? visibleNotes, sortCategory)),
    hierarchyOn,
  );
  /** Drawn as a tree, the notes inside the dragged one go with it: they're left out of the list meanwhile. */
  const draggedId = drag?.noteId;
  const oneTabMoving = useMemo(() => (draggedId !== undefined && hierarchyOn ? movingWith(notes, draggedId) : undefined), [draggedId, hierarchyOn, notes]);
  /** A whiteboard's placed notes, and its bench: the notes it shows that have no place, in the tab's order. */
  const tabPlaces = useMemo(
    () => (whiteboardTab ? whiteboards.filter((place) => place.tabId === whiteboardTab.id) : []),
    [whiteboards, whiteboardTab],
  );
  const benched = useMemo(() => {
    const placedIds = new Set(tabPlaces.map((place) => place.noteId));
    return whiteboardTab ? visibleNotes.filter((note) => !placedIds.has(note.id)) : [];
  }, [tabPlaces, visibleNotes, whiteboardTab]);
  /** A new text label that hasn't been saved yet (it is once its text has been typed), and the label being edited. */
  const [draftLabel, setDraftLabel] = useState<WhiteboardLabel>();
  const [editingLabelId, setEditingLabelId] = useState<string>();
  /** Drawing a rectangle is on (Add rectangle was pressed). */
  const [drawingRect, setDrawingRect] = useState(false);
  // Another tab's board starts with neither, and without drawing.
  useEffect(() => {
    setDraftLabel(undefined);
    setEditingLabelId(undefined);
    setDrawingRect(false);
  }, [whiteboardTab?.id]);
  /** A whiteboard's labels, the one being added included; not filtered (they describe the board, not the notes). */
  const tabLabels = useMemo(() => {
    const saved = whiteboardTab ? whiteboardLabels.filter((label) => label.tabId === whiteboardTab.id) : [];
    return draftLabel && draftLabel.tabId === whiteboardTab?.id ? [...saved, draftLabel] : saved;
  }, [whiteboardLabels, whiteboardTab, draftLabel]);
  /** A whiteboard's rectangles; likewise not filtered. */
  const tabRects = useMemo(() => (whiteboardTab ? whiteboardRects.filter((rect) => rect.tabId === whiteboardTab.id) : []), [whiteboardRects, whiteboardTab]);
  const listedAtDrag = drag && dragList.current ? dragList.current : visibleNotes;
  const listedNotes = drag && oneTabMoving ? listedAtDrag.filter((note) => note.id === drag.noteId || !oneTabMoving.has(note.id)) : listedAtDrag;
  /** Drawn as a tree: where the dragged note would land (shown in the gap). */
  const oneTabChoice = drag && hierarchyOn ? treeChoiceAt(drag.noteId, listedNotes, visibleDepths, drag.target, dragDepth.current + drag.shift)?.choice : undefined;
  /** The one-tab list, as `noteItem` draws its notes. */
  const oneTabList: NoteListView = {
    listed: listedNotes,
    sortCategory,
    tabFilters,
    tabProperties,
    tabParents,
    hideTagIds: filteredAloneTagIds,
    depths: visibleDepths,
    ...(hierarchyOn && !sideBySide && { collapse: { parents: treeParents, collapsed: hidingChildren, toggle: toggleCollapsed } }),
    drag,
    dragActive: drag !== undefined,
    grip: (noteId) => ({
      ...gripHandlers(noteId),
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
        // What's shown stays as it is until the drop, whatever live updates arrive.
        if (!drag) {
          dragList.current = visibleNotes;
          dragDepth.current = visibleDepths.get(noteId) ?? 0;
        }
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

  /**
   * Whether a note is already at the top (or bottom) of the list, or of its group in a sorted list. Drawn as
   * a tree, of the notes inside the same note (its siblings), which is where the move buttons take it.
   */
  function atEndOfGroup(note: Note, end: "top" | "bottom", list: NoteListView): boolean {
    const index = list.listed.findIndex((n) => n.id === note.id);
    const depth = list.depths?.get(note.id) ?? 0;
    const step = end === "top" ? -1 : 1;
    let next: Note | undefined;
    for (let i = index + step; i >= 0 && i < list.listed.length; i += step) {
      const other = list.listed[i]!;
      const otherDepth = list.depths?.get(other.id) ?? 0;
      if (otherDepth < depth) break;
      if (otherDepth === depth) {
        next = other;
        break;
      }
    }
    if (!next) return true;
    return list.sortCategory !== undefined && sortGroupOf(next, list.sortCategory) !== sortGroupOf(note, list.sortCategory);
  }

  /**
   * In a list drawn as a tree: where note `noteId`, dragged to `target` among `listed` (the notes as listed
   * when the drag started, without the notes inside it), would land at the level nearest `wanted`.
   */
  function treeChoiceAt(noteId: number, listed: Note[], depths: ReadonlyMap<number, number> | undefined, target: number, wanted: number) {
    const note = notes.find((n) => n.id === noteId);
    if (!note) return undefined;
    const moving = movingWith(notes, noteId);
    const others = listed.filter((other) => !moving.has(other.id));
    return { note, others, depths, target, choice: treeDropChoice(note, others, depths, target, wanted, notes) };
  }

  /** The one-tab list drawn as a tree: a note let go at `target`, moved `shift` levels sideways. */
  async function dropInOneTabTree(noteId: number, target: number, shift: number) {
    const found = treeChoiceAt(noteId, dragList.current ?? visibleNotes, visibleDepths, target, dragDepth.current + shift);
    if (found) await saveTreeDrop(found);
  }

  /**
   * Saves a note dropped in a list drawn as a tree: its new place in the shared order and, if it changes,
   * its new parent, in one change. Shown at once; reverted if it fails. Nothing if neither changes.
   */
  async function saveTreeDrop({ note, others, depths, target, choice }: { note: Note; others: Note[]; depths: ReadonlyMap<number, number> | undefined; target: number; choice: TreeDropChoice }) {
    if (!choice.chosen) {
      setNotice({ text: choice.refused ?? "The note can't go there.", error: true });
      return;
    }
    const next = treeDropOrder(note, others, depths, target, choice.chosen.depth, notes, noteOrder);
    const parentChanged = choice.parentId !== note.parentId;
    if (!parentChanged && next.join() === orderNotes(notes, noteOrder).map((n) => n.id).join()) return;
    onNoteOrderChanged(next);
    if (parentChanged) onNoteUpdated(withParent(note, choice.parentId));
    try {
      const saved = await api.setNoteOrder({
        noteOrder: next,
        ...(parentChanged && { parent: { noteId: note.id, parentId: choice.parentId ?? null } }),
      });
      if (saved.note) onNoteUpdated(saved.note);
      offerUndo(saved);
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `The note wasn't moved: ${error instanceof Error ? error.message : String(error)}`, error: true });
      onNotesChanged();
    }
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
  const [tabMove, setTabMove] = useState<{ note: Note; to: Tab; changes: TabMoveChange[]; parentId: number | undefined }>();

  /**
   * The parent a note of your own moved to tab `to` must get, to show there (see `parentForTabMove`):
   * the tab's first parent note in your notebook, unless it's already under one. `parentId`: the parent
   * the drop itself gives it (with Show in hierarchy), if not its own.
   */
  function tabMoveParent(note: Note, to: Tab, parentId = note.parentId): number | undefined {
    return parentForTabMove({ ...note, parentId }, to, notes.filter((other) => !other.shared));
  }

  /**
   * The tags a note dragged onto tab `to` from `from` gets (see `tagsForTabMove`). A note shared with me gets my
   * own tags only: its owner's tags and its Lifetime can't change (see `tagsForSharedNoteTabMove`).
   */
  function tabMoveFor(note: Note, to: Tab, from: Tab | undefined): TabMove {
    return note.shared ? tagsForSharedNoteTabMove(note, categories, to, from) : tagsForTabMove(note, categories, to, from);
  }

  /** A line saying a moved note's parent changes, e.g. 'Parent: (none) → Holiday plans'. */
  function describeParentChange(from: number | undefined, to: number): string {
    const title = (id: number | undefined) => {
      const parent = id === undefined ? undefined : notes.find((other) => other.id === id);
      return parent ? shortTitle(parent, 40) : "(none)";
    };
    return `Parent: ${title(from)} → ${title(to)}`;
  }

  /**
   * Edit-order mode: a note let go over another tab gets the tags that put it in that tab (and take it
   * out of this one), after the dialog's OK, or straight away while auto-accepting.
   */
  function dropNoteOnTab(noteId: number, tabId: number) {
    const note = notes.find((n) => n.id === noteId);
    const to = tabs.find((tab) => tab.id === tabId);
    if (!note || !to) return;
    if (to.noteId !== undefined) {
      setNotice({ text: `"${to.name}" is a pinned note, not a set of tags, so notes can't be moved into it.`, error: true });
      return;
    }
    const move = tabMoveFor(note, to, moveFromTab);
    if (!move.ok) {
      setNotice({ text: move.error, error: true });
      return;
    }
    // A note shared with me keeps its parent: only its owner moves it into or out of long notes.
    const parentId = note.shared ? undefined : tabMoveParent(note, to);
    if (move.changes.length === 0 && parentId === undefined) {
      setNotice({ text: "Already in that tab." });
      return;
    }
    if (autoAcceptingTabMoves()) void moveNoteToTab(note, to, move.changes, parentId, true);
    else setTabMove({ note, to, changes: move.changes, parentId });
  }

  /** `parentId`: the tab's parent note it goes inside, if it needs one (the server works it out again). */
  async function moveNoteToTab(note: Note, to: Tab, changes: TabMoveChange[], parentId: number | undefined, auto: boolean) {
    setBusyNoteId(note.id);
    try {
      const moved = await api.moveNoteToTab(note.id, { toTabId: to.id, fromTabId: moveFromTab?.id, baseModifiedDateTime: note.lastModifiedDateTime });
      offerUndo(moved);
      onNoteUpdated(moved);
      // Without the dialog, a notice says what changed.
      if (auto) {
        const lines = [
          ...changes.map((change) => describeTabMoveChange(change, categories)),
          ...(parentId === undefined ? [] : [describeParentChange(note.parentId, parentId)]),
        ];
        setNotice({ text: `Moved to "${to.name}": ${lines.join("; ")}` });
      }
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
  /** Column `index`'s tab as moving a note into or out of it sees it: a temporary tab is "All" (undefined), with no tags to give or take. */
  const columnMoveTab = (index: number) => {
    const tab = columnTab(index);
    return isTemporaryTabId(tab?.id) ? undefined : tab;
  };
  /** The dragged note's level in its column when it was picked up (in a tree column, moving it sideways changes that). */
  const columnDragDepth = useRef(0);

  /** A side-by-side note whose caret was just used: its column, and how far below the column's top it was then. */
  const columnCollapseAnchor = useRef<{ column: number; noteId: number; top: number }>(undefined);
  /**
   * Side by side: hides the notes under this one in column `index` (and every column showing its tab), or
   * shows them again. The note stays where it is in its column, which doesn't jump to the bottom.
   */
  function toggleColumnCollapsed(index: number, noteId: number) {
    const list = columnLists.current[index];
    const row = list?.querySelector(`[data-note-id="${noteId}"]`);
    if (list && row) columnCollapseAnchor.current = { column: index, noteId, top: row.getBoundingClientRect().top - list.getBoundingClientRect().top };
    // Showing notes again isn't notes added: the Active column stays where it is.
    holdColumnScroll.current = true;
    toggleSideCollapsed(columnTab(index)?.id, noteId);
  }
  useLayoutEffect(() => {
    const anchor = columnCollapseAnchor.current;
    columnCollapseAnchor.current = undefined;
    const list = anchor && columnLists.current[anchor.column];
    const row = anchor && list?.querySelector(`[data-note-id="${anchor.noteId}"]`);
    if (anchor && list && row) list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - anchor.top;
  }, [sideCollapsed]);

  /**
   * Why column `to` can't take a note dragged from column `from`, if it can't: the same rules as dropping
   * it onto a tab. Into "All", or a tab already showing it, only its place changes, so anything can go.
   */
  function columnRefusal(noteId: number, from: number, to: number): string | undefined {
    const note = notes.find((n) => n.id === noteId);
    const toTab = columnMoveTab(to);
    if (!note || !toTab) return undefined;
    const move = tabMoveFor(note, toTab, columnMoveTab(from));
    return move.ok ? undefined : move.error;
  }

  /**
   * A note let go in column `to` at `target` (among its notes, the dragged one left out): within its own
   * column it's just a new place. Into another, it also gets the tags that put it in that column's tab
   * (and take it out of the one it came from), with no dialog, in one save with its new place. In a column
   * drawn as a tree, moved `shift` levels sideways, it can get a new parent too, in the same save.
   */
  async function dropIntoColumn(noteId: number, from: number, to: number, target: number, shift: number) {
    const listed = columnsAtDrag.current?.[to] ?? columnNotes?.[to] ?? [];
    columnsAtDrag.current = undefined;
    const note = notes.find((n) => n.id === noteId);
    const toTab = columnMoveTab(to);
    const move = note && toTab && from !== to ? tabMoveFor(note, toTab, columnMoveTab(from)) : undefined;
    const tree = columnCollapse?.[to]?.on === true ? treeChoiceAt(noteId, listed, columnDepths?.[to], target, columnDragDepth.current + shift) : undefined;
    // Not a note added: the notes inside it, left out while dragging, coming back don't jump the column to its bottom.
    holdColumnScroll.current = true;
    // A tab limited to parent notes puts the note inside the first of them, unless the drop puts it under one.
    const tabParent =
      note && toTab && from !== to && !note.shared
        ? tabMoveParent(note, toTab, tree?.choice.chosen ? tree.choice.parentId : note.parentId)
        : undefined;
    if (!note || !toTab || !move?.ok || (move.changes.length === 0 && tabParent === undefined)) {
      dragList.current = undefined;
      if (tree) void saveTreeDrop(tree);
      else void dropNote(noteId, target, listed, sortCategoryOf(columnTab(to)));
      return;
    }
    if (tree && !tree.choice.chosen) {
      setNotice({ text: tree.choice.refused ?? "The note can't go there.", error: true });
      return;
    }
    const newOrder = tree?.choice.chosen
      ? treeDropOrder(note, tree.others, tree.depths, target, tree.choice.chosen.depth, notes, noteOrder)
      : orderWith(noteId, target, listed, sortCategoryOf(columnTab(to)), move.tagIds);
    const newParentId = tabParent ?? (tree ? tree.choice.parentId : note.parentId);
    const parentChanged = newParentId !== note.parentId;
    // Shown at once: the new place, and the new tags (it isn't a note added, so the column doesn't jump to its bottom).
    holdColumnScroll.current = true;
    onNoteOrderChanged(newOrder);
    onNoteUpdated({ ...(parentChanged ? withParent(note, newParentId) : note), tagIds: move.tagIds });
    setBusyNoteId(note.id);
    try {
      const moved = await api.moveNoteToTab(note.id, {
        toTabId: toTab.id,
        fromTabId: columnMoveTab(from)?.id,
        baseModifiedDateTime: note.lastModifiedDateTime,
        noteOrder: newOrder,
        ...(parentChanged && { parentId: newParentId ?? null }),
      });
      offerUndo(moved);
      onNoteUpdated(moved);
      const lines = [
        ...move.changes.map((change) => describeTabMoveChange(change, categories)),
        ...(tabParent === undefined ? [] : [describeParentChange(note.parentId, tabParent)]),
      ];
      setNotice({ text: `Moved to "${toTab.name}": ${lines.join("; ")}` });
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
    (noteId, from, to, target, shift) => void dropIntoColumn(noteId, from, to, target, shift),
    (reason) => {
      columnsAtDrag.current = undefined;
      setNotice({ text: reason, error: true });
    },
    // A sorted column takes the note only among its group (by the tags it would have there); drawn as a tree, each parent's notes are anyway.
    (noteId, from, to, target) => {
      if (columnCollapse?.[to]?.on) return target;
      const listed = columnsAtDrag.current?.[to] ?? columnNotes?.[to] ?? [];
      const category = sortCategoryOf(columnTab(to));
      const note = notes.find((n) => n.id === noteId);
      const toTab = columnMoveTab(to);
      const move = note && toTab && from !== to ? tabMoveFor(note, toTab, columnMoveTab(from)) : undefined;
      return withinGroup(noteId, target, listed, category, move?.ok ? move.tagIds : undefined);
    },
    (index) => columnCollapse?.[index]?.on === true,
  );
  /** Drawn as a tree, the notes inside the dragged one go with it: they're left out of every tree column meanwhile. */
  const columnDraggedId = columnDrag?.noteId;
  const columnMoving = useMemo(() => (columnDraggedId !== undefined ? movingWith(notes, columnDraggedId) : undefined), [columnDraggedId, notes]);
  // A drag that ends without a drop (Escape, let go outside the columns) leaves the columns showing what's current.
  useEffect(() => {
    if (!columnDrag) columnsAtDrag.current = undefined;
  }, [columnDrag]);

  /** What the filters require of new notes, so they always match and stay visible. */
  const constraints = useMemo(() => constraintsFor(allFilters), [allFilters]);
  editorTagRules.current = { constraints, userCategories };
  /** While a long note is open, its child notes can have any tags, so nothing is locked. */
  const newNoteConstraints = useMemo(() => (parentEditor ? new Map<number, number[]>() : constraints), [parentEditor, constraints]);
  /** The tab's crossed tags: new notes can't have them (except, like the tab's other rules, a long note's child notes). */
  const newNoteExcluded = parentEditor ? undefined : excludedTagIds;
  /** The tags the filters fix to one value (category id -> tag id), which a new long note starts with. */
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
      // Paging sideways, its page shows.
      if (isPaged(list)) showPageOf(anchorRow);
      else list.scrollTop += anchorRow.getBoundingClientRect().top - list.getBoundingClientRect().top - anchor.top;
    } else if (list && jump) {
      // Paging sideways, the newest notes are on the last page (or, added at the top, the first).
      jumpTo(scrollToTop.current ? "start" : "end");
    }
    scrollToTop.current = false;
  }, [visibleNotes.length, selectedTab?.id, allFilters, noneFilters, properties, longFormTicks, searchWords, sideBySideOn, jumpTo, showPageOf]);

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
    const timer = window.setTimeout(() => setNotice(undefined), notice.action ? ACTION_NOTICE_MS : NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /** The due date of the note being added or edited, saved with it when Add or Update is tapped. */
  const [dueDate, setDueDate] = useState<Due>();
  /**
   * Whether the due-date pop-up for the note being added or edited is open: from the add area's button,
   * or from tapping the date of the note being edited in the list (which has no "Set & Save").
   */
  const [choosingDueDate, setChoosingDueDate] = useState<false | "button" | "list">(false);
  /** The add area's form, which "Set & Save" in the due-date and parent pop-ups submits (as Add or Update). */
  const noteFormRef = useRef<HTMLFormElement>(null);
  /** Set by "Set & Save": once the new due date (or parent) is in place, the note is saved. */
  const [saveAfterDue, setSaveAfterDue] = useState(false);
  useEffect(() => {
    if (!saveAfterDue) return;
    setSaveAfterDue(false);
    noteFormRef.current?.requestSubmit();
  }, [saveAfterDue]);

  /**
   * The parent chosen for new notes in the Parent pop-up: a long note's id, null for none, or undefined
   * when none has been chosen on this tab. Then, while exactly one long note is ticked in the
   * Long filter, new notes go inside it, so they stay in the list. Kept for the next note, like the tags.
   */
  const [newParentChoice, setNewParentChoice] = useState<number | null>();
  /**
   * The tab's parent notes that new notes can go inside (long notes that still exist), and the long notes
   * a new note's parent must be among: them and those under them. Undefined when the tab has none.
   */
  const tabParentNotes = useMemo(() => tabParents.filter((id) => notes.some((note) => note.id === id && isLongForm(note))), [tabParents, notes]);
  const tabParentTree = useMemo(() => (tabParentNotes.length > 0 ? treeNoteIds(notes, tabParentNotes) : undefined), [notes, tabParentNotes]);
  /**
   * The parent new notes start with: the one long note ticked in the Long filter, or else the tab's first
   * parent note (the first in the notebook the new note's tags put it in, if any is: a parent must be in
   * the same notebook).
   */
  const tagOwnerId = tagsOwner(selectedTagIds(userCategories, tagSelection, newNoteConstraints, newNoteExcluded), userCategories)?.id;
  const defaultNewParent =
    longFormTicks.length === 1
      ? longFormTicks[0]
      : (tabParentNotes.find((id) => notes.find((note) => note.id === id)?.shared?.ownerId === tagOwnerId) ?? tabParentNotes[0]);
  /** On a tab with parent notes, a choice outside them (or none) isn't kept: new notes must show in the tab. */
  const newParentAllowed =
    newParentChoice === undefined || tabParentTree === undefined || (newParentChoice !== null && tabParentTree.has(newParentChoice));
  const newParent = !newParentAllowed ? defaultNewParent : newParentChoice === null ? undefined : (newParentChoice ?? defaultNewParent);
  // Changing tab goes back to following the filter, as the tags go back to the tab's.
  useEffect(() => setNewParentChoice(undefined), [selectedTab?.id]);
  /** The parent of the note being edited, as chosen in the Parent pop-up (saved with the edit). */
  const [editParent, setEditParent] = useState<number>();
  /** The Parent pop-up is open (for the note being added or edited). */
  const [choosingParent, setChoosingParent] = useState(false);
  /** Whether there are long notes a note could go inside: the Parent line is only shown then. */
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
    voice.finish();
    voice.clearError();
    // Any new note that was being typed or written is discarded.
    setTitle(note.titleText ?? "");
    setDueDate(dueOf(note));
    setEditParent(note.parentId);
    setEditSelection(selectionFor(note, editCategoriesFor(note)));
    setSaveError(undefined);
    // A handwritten note's writing is loaded into the canvas, so it starts with ink.
    setPadInked(note.titleImage !== undefined);
    editInkChanged.current = false;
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

  /**
   * Similar notes' "Edit into this tab": edits the note (dropping what was typed) with the tags, and the parent, that
   * put it in the current tab already chosen, so updating it without changing them moves it here.
   */
  function startEditIntoTab(row: SimilarNoteRow & { intoTab: { ok: true } }) {
    startEdit(row.note);
    setEditSelection(selectionFor(row.intoTab.note, userCategories));
    setEditParent(row.intoTab.note.parentId);
  }

  /** After using the similar notes' X or ticks: the cursor goes back to the end of what's being typed. */
  function backToTyping() {
    const input = inputRef.current;
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  }

  /** Back to adding notes, with an empty title box or canvas. */
  function finishEdit() {
    voice.finish();
    voice.clearError();
    setTitle("");
    setDueDate(undefined);
    setEditParent(undefined);
    setEditSelection({});
    setSaveError(undefined);
    setPadInked(false);
    editInkChanged.current = false;
    onEditEnd();
  }

  // Closing the browser tab (or reloading) asks first while the note being edited has changes that
  // haven't been saved, or its save is on its way. Just having the edit open, unchanged, doesn't count.
  useWarnBeforeLeaving(() => {
    if (!editingNote) return false;
    if (saving) return true;
    // The same tags, however they're listed (a category with none ticked may be missing or empty).
    const sortedSelection = (selection: TagSelection) =>
      JSON.stringify(
        Object.entries(selection)
          .filter(([, ids]) => ids !== undefined && ids.length > 0)
          .map(([id, ids]) => [Number(id), [...ids!].sort((a, b) => a - b)])
          .sort(([a], [b]) => (a as number) - (b as number)),
      );
    return (
      (editingNote.titleImage !== undefined ? editInkChanged.current : title !== (editingNote.titleText ?? "")) ||
      !sameDue(dueDate, dueOf(editingNote)) ||
      editParent !== editingNote.parentId ||
      sortedSelection(editSelection) !== sortedSelection(selectionFor(editingNote, editCategoriesFor(editingNote)))
    );
  });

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
  /** An edit that would move the note to someone else's notebook, or take it back, waiting for the user to confirm. */
  const [confirmMove, setConfirmMove] = useState<{ selection: TagSelection; message: string; details: string }>();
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
      // A long note is updated with its details, as they are.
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

  /** Why the note being edited can't become a long note, if it can't (as one couldn't be created that way). */
  // Converting changes a note already on the server, and opens it in the long editor: not offline (see Specs/long-form.md, "Opening a long note").
  const convertHint =
    editingNote?.titleImage !== undefined ? "Only typed notes can become long notes" : offline && editingNote && editingNote.id > 0 ? OFFLINE_HINT : undefined;
  const convertTitle = convertHint ?? "Convert to long note";

  /**
   * Turns the note being edited into a long note: saved with its title and tags as they are now,
   * and empty details (handwritten in stylus mode, typed otherwise), then opened in the long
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
   * The Lifetime the editor's Lifetime line gives `note`, if it changes it: the custom state or Active chosen, or Active
   * when its choice is cleared. Undefined when the line isn't offered, or the note keeps its Lifetime.
   */
  function chosenLifetime(note: Note, selection: TagSelection): number | undefined {
    if (!editLifetimeCategory(note)) return undefined;
    const chosen = selection[LIFETIME_CATEGORY_ID] ?? [];
    const current = lifetimeOf(note);
    if (chosen.includes(current)) return undefined;
    const target = chosen.find((id) => id !== LIFETIME_NEW) ?? LIFETIME_ACTIVE;
    return target === current ? undefined : target;
  }

  /**
   * Saves the note being edited, as Update does, and goes back to adding notes. Returns whether it was
   * saved: if not, the edit stays open with the error shown.
   */
  async function saveEdit(selection: TagSelection = editSelection, moveConfirmed = false): Promise<boolean> {
    if (!editingNote || saving) return false;
    const noteTitle = newTitle();
    if (!noteTitle) return false;
    // Moving the note to someone else's notebook, or taking it back, is asked about first.
    const move = noteMoveOf(editingNote, selectedTagIds(userCategories, selection), userCategories);
    if (move && !moveConfirmed) {
      setConfirmMove({ selection, ...noteMoveQuestion(editingNote, move) });
      return false;
    }
    setSaving(true);
    setSaveError(undefined);
    try {
      const tagIds = selectedTagIds(userCategories, selection);
      const lifetime = chosenLifetime(editingNote, selection);
      const updated = await offlineApi.updateNote(
        editingNote.id,
        { ...noteTitle, tagIds, ...dueRequest(dueDate), parentId: editParent ?? null, ...(lifetime !== undefined && { lifetime }) },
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

  /**
   * Puts a note just added on a whiteboard tab in the middle of the view, on top; undefined (so it's on the bench) if
   * that fails. Offline (a note with a temporary id) the place waits in the outbox, behind the note's add.
   */
  async function placeNewNote(tab: Tab, note: Note): Promise<WhiteboardNote | undefined> {
    const view = boardHandle.current?.view();
    if (!view) return undefined;
    const onBoard = whiteboards.filter((row) => row.tabId === tab.id);
    const { x, y } = newNotePlace(view, estimateNoteSize(note), onBoard);
    try {
      return await offlineApi.placeOnWhiteboard(tab.id, note.id, { x, y, z: topZ(onBoard) });
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) throw error;
      setNotice({ text: "Note added, but it couldn't be placed on the board, so it's on the bench.", error: true });
      return undefined;
    }
  }

  /**
   * Places a note on the whiteboard tab's board (or moves it there), shown straight away; if saving fails, it goes
   * back to where it was (or to the bench) with a notice. Offline, the change waits in the outbox.
   */
  async function placeOnBoard(tab: Tab, note: Note, place: { x: number; y: number; z: number }) {
    const before = whiteboards.find((row) => row.tabId === tab.id && row.noteId === note.id);
    onWhiteboardPlaced({ tabId: tab.id, noteId: note.id, ...place });
    try {
      onWhiteboardPlaced(await offlineApi.placeOnWhiteboard(tab.id, note.id, place));
    } catch (error) {
      if (before) onWhiteboardPlaced(before);
      else onWhiteboardBenched(tab.id, note.id);
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `The note wasn't moved: ${error instanceof Error ? error.message : String(error)}`, error: true });
    }
  }

  /** Hide: puts a note on a whiteboard back on its bench, straight away; if saving fails, it comes back with a notice. */
  async function benchNote(tab: Tab, note: Note) {
    const before = whiteboards.find((row) => row.tabId === tab.id && row.noteId === note.id);
    if (!before) return;
    onWhiteboardBenched(tab.id, note.id);
    try {
      await offlineApi.benchFromWhiteboard(tab.id, note.id);
    } catch (error) {
      onWhiteboardPlaced(before);
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `The note wasn't hidden: ${error instanceof Error ? error.message : String(error)}`, error: true });
    }
  }

  /** A note let go over the board: placed where it was let go, in front of the others. */
  function dropOnBoard(note: Note, _source: DragSource, at: { x: number; y: number }) {
    if (!whiteboardTab) return;
    const current = tabPlaces.find((row) => row.noteId === note.id);
    void placeOnBoard(whiteboardTab, note, { ...at, z: frontZ(tabPlaces, note.id, current?.z) });
  }

  /** What a note on the board can do there: be picked up by its title, and its menu's Hide and z-order options. */
  const boardActions: BoardNoteActions | undefined = whiteboardTab && {
    pressTitle: (note, event) => boardDrag.current?.press(note, "board", event),
    hide: (note) => void benchNote(whiteboardTab, note),
    sendToBack: (note) => {
      const current = tabPlaces.find((row) => row.noteId === note.id);
      if (current) void placeOnBoard(whiteboardTab, note, { x: current.x, y: current.y, z: backZ(tabPlaces, note.id, current.z) });
    },
    bringToFront: (note) => {
      const current = tabPlaces.find((row) => row.noteId === note.id);
      if (current) void placeOnBoard(whiteboardTab, note, { x: current.x, y: current.y, z: frontZ(tabPlaces, note.id, current.z) });
    },
    atBack: (note) => {
      const current = tabPlaces.find((row) => row.noteId === note.id);
      return !current || backZ(tabPlaces, note.id, current.z) === current.z;
    },
    atFront: (note) => {
      const current = tabPlaces.find((row) => row.noteId === note.id);
      return !current || frontZ(tabPlaces, note.id, current.z) === current.z;
    },
  };

  /**
   * Saves a text label (new or changed), shown straight away; if saving fails it goes back to how it was (or away,
   * if new) with a notice. Offline, the change waits in the outbox.
   */
  async function saveLabel(label: WhiteboardLabel, failed = "The label wasn't saved") {
    const before = whiteboardLabels.find((other) => other.id === label.id);
    onWhiteboardLabelSaved(label);
    try {
      onWhiteboardLabelSaved(await offlineApi.saveWhiteboardLabel(label.tabId, label.id, { x: label.x, y: label.y, text: label.text, size: label.size }));
    } catch (error) {
      if (before) onWhiteboardLabelSaved(before);
      else onWhiteboardLabelDeleted(label.id);
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `${failed}: ${error instanceof Error ? error.message : String(error)}`, error: true });
    }
  }

  /** Deletes a text label, straight away, with a notice whose Undo puts it back as it was. */
  async function deleteLabel(label: WhiteboardLabel) {
    onWhiteboardLabelDeleted(label.id);
    try {
      await offlineApi.deleteWhiteboardLabel(label.tabId, label.id);
    } catch (error) {
      onWhiteboardLabelSaved(label);
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `The label wasn't deleted: ${error instanceof Error ? error.message : String(error)}`, error: true });
      return;
    }
    setNotice({ text: "Label deleted", action: { label: "Undo", run: () => void saveLabel(label, "The label wasn't put back") } });
  }

  /** Add text: a new label in the middle of the view, open for typing. It's saved once it has some text. */
  function addLabel() {
    const view = boardHandle.current?.view();
    if (!whiteboardTab || !view) return;
    const { x, y } = newNotePlace(view, NEW_LABEL_SIZE, tabLabels);
    const label: WhiteboardLabel = { tabId: whiteboardTab.id, id: crypto.randomUUID(), x, y, text: "", size: "normal" };
    setDraftLabel(label);
    setEditingLabelId(label.id);
  }

  /** What a label on the board can do: be picked up by its text, edited, resized and deleted. */
  const labelActions: BoardLabelActions | undefined = whiteboardTab && {
    press: (label, event) => boardDrag.current?.pressLabel(label, event),
    startEdit: (label) => setEditingLabelId(label.id),
    finishEdit: (label, typed) => {
      setEditingLabelId(undefined);
      const isNew = draftLabel?.id === label.id;
      if (isNew) setDraftLabel(undefined);
      // Cancelled: a new label goes, and a changed one stays as it was.
      if (typed === undefined) return;
      const text = labelText(typed);
      if (text.length === 0) {
        if (!isNew) void deleteLabel(label);
      } else if (isNew || text !== label.text) {
        void saveLabel({ ...label, text });
      }
    },
    setSize: (label, size: WhiteboardLabelSize) => {
      if (label.size !== size) void saveLabel({ ...label, size });
    },
    remove: (label) => void deleteLabel(label),
  };

  /** A label let go over the board: moved to where it was let go. */
  function dropLabel(label: WhiteboardLabel, at: { x: number; y: number }) {
    if (label.x !== at.x || label.y !== at.y) void saveLabel({ ...label, ...at }, "The label wasn't moved");
  }

  /**
   * Saves a rectangle (new, moved or resized), shown straight away; if saving fails it goes back to how it was (or
   * away, if new) with a notice. Offline, the change waits in the outbox.
   */
  async function saveRect(rect: WhiteboardRect, failed = "The rectangle wasn't saved") {
    const before = whiteboardRects.find((other) => other.id === rect.id);
    onWhiteboardRectSaved(rect);
    try {
      onWhiteboardRectSaved(await offlineApi.saveWhiteboardRect(rect.tabId, rect.id, { x: rect.x, y: rect.y, width: rect.width, height: rect.height, ...(rect.fill && { fill: rect.fill }) }));
    } catch (error) {
      if (before) onWhiteboardRectSaved(before);
      else onWhiteboardRectDeleted(rect.id);
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `${failed}: ${error instanceof Error ? error.message : String(error)}`, error: true });
    }
  }

  /** Deletes a rectangle, straight away, with a notice whose Undo puts it back as it was (with its id, so in its place among the others). */
  async function deleteRect(rect: WhiteboardRect) {
    onWhiteboardRectDeleted(rect.id);
    try {
      await offlineApi.deleteWhiteboardRect(rect.tabId, rect.id);
    } catch (error) {
      onWhiteboardRectSaved(rect);
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `The rectangle wasn't deleted: ${error instanceof Error ? error.message : String(error)}`, error: true });
      return;
    }
    setNotice({ text: "Rectangle deleted", action: { label: "Undo", run: () => void saveRect(rect, "The rectangle wasn't put back") } });
  }

  /** A rectangle drawn on the board (drawing then turns off): added, if it's at least the smallest size. */
  function rectDrawn(box: RectBox | undefined) {
    setDrawingRect(false);
    if (!whiteboardTab || !box || box.width < WHITEBOARD_RECT_MIN_WIDTH || box.height < WHITEBOARD_RECT_MIN_HEIGHT) return;
    void saveRect({ tabId: whiteboardTab.id, id: newWhiteboardItemId((bytes) => crypto.getRandomValues(bytes)), ...box });
  }

  /** What a rectangle on the board can do: be picked up by its outline, resized by a corner, filled, and deleted. */
  const rectActions: BoardRectActions | undefined = whiteboardTab && {
    press: (rect, event) => boardDrag.current?.pressRect(rect, event),
    resize: (rect, box) => void saveRect({ ...rect, ...box }, "The rectangle wasn't resized"),
    setFill: (rect, fill) => {
      const { fill: _old, ...rest } = rect;
      void saveRect(fill ? { ...rest, fill } : rest, "The rectangle's fill wasn't changed");
    },
    remove: (rect) => void deleteRect(rect),
    zoom: () => boardHandle.current?.zoom() ?? 1,
  };

  /** A rectangle let go over the board: moved to where it was let go. */
  function dropRect(rect: WhiteboardRect, at: { x: number; y: number }) {
    if (rect.x !== at.x || rect.y !== at.y) void saveRect({ ...rect, ...at }, "The rectangle wasn't moved");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    // On a whiteboard there's no top: a note added at the top is added as usual, in the middle of the view.
    const atTop = addAtTop.current && !whiteboardTab;
    addAtTop.current = false;
    if (saving) return;
    // Saving while listening keeps the words heard so far.
    voice.finish();
    voice.clearError();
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
      const sharedProblem = sharedNoteProblem(selectedTagIds(userCategories, tagSelection, newNoteConstraints, newNoteExcluded), userCategories, dueDate);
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
        const tagIds = selectedTagIds(userCategories, tagSelection, newNoteConstraints, newNoteExcluded);
        // While a long note is open, new notes are its children; otherwise they go in the chosen parent, if any.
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
        // A whiteboard puts the note in the middle of its view straight away (offline too).
        const place = whiteboardTab ? await placeNewNote(whiteboardTab, note) : undefined;
        onNoteAdded(note);
        if (place) onWhiteboardPlaced(place);
        // Added from a long note's "Add a regular note": back to its tags.
        setAddingRegular(false);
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
        } else if (!noteUnderParents(note, tabParents, propertyContextOf([...notes, note]))) {
          setNotice({ text: "Note added, but it isn't inside this tab's parent notes, so it isn't shown here." });
        } else if (!passesNoneChoices(note, noneFilters, extraSelection)) {
          setNotice({ text: "Note added, but it has a tag that a \"(None)\" filter hides." });
        } else if (!noteMatchesProperties(note, properties, { ...propertyContext, now: Date.now() })) {
          setNotice({ text: "Note added, but it doesn't match the Properties filter." });
        } else if (longFormTicks.length > 0 && !(note.parentId !== undefined && treeNoteIds(notes, longFormTicks).has(note.parentId))) {
          setNotice({ text: "Note added, but it doesn't match the Long filter." });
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
   * While a note is being edited, the tabs, Settings, filter row, edit-order button and other notes' buttons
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
      : whiteboardTab
        ? "Not available on a whiteboard"
        : editingNote || oneTabEditor
      ? "Finish or cancel the edit first"
      : ordering
        ? "Finish ordering first"
        : !titleEmpty
          ? "Add or clear the new note first"
          : undefined;

  // A whiteboard has no edit-order mode.
  useEffect(() => {
    if (whiteboardTab) setOrdering(false);
  }, [whiteboardTab]);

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
      // Notes shared with you can be selected too: they get your own tags (never their owner's).
      setBulk({ noteIds: selectAll ? visibleNotes.map((note) => note.id) : [], changes: new Map() });
      setSaveError(undefined);
      setPadInked(false);
    }
  }

  /** Multi-select's long press: holding the button for a second turns it on with every listed note selected. */
  const bulkHold = useLongPress(!bulk && listCheckHint === undefined && !saving, () => toggleBulk(true), showCanvas);

  /** Selects or unselects a note, until a pill has been clicked. */
  function toggleBulkNote(noteId: number) {
    if (!bulk || bulkChanged) return;
    const noteIds = bulk.noteIds.includes(noteId) ? bulk.noteIds.filter((id) => id !== noteId) : [...bulk.noteIds, noteId];
    setBulk({ ...bulk, noteIds });
  }

  /** The filter row's "All" and "None": selects exactly these notes, until a pill has been clicked. */
  function selectBulkNotes(noteIds: number[]) {
    if (!bulk || bulkChanged) return;
    setBulk({ ...bulk, noteIds });
  }

  /** Accept: clicked pills that ended chosen are added to every selected note, the others removed. */
  async function acceptBulk() {
    if (!bulk || saving) return;
    const changes = [...bulk.changes].filter(([id]) => !isLifetimeTag(id));
    // The Lifetime line: the state chosen, or Active once its choice is cleared.
    const lifetimeChanges = [...bulk.changes].filter(([id]) => isLifetimeTag(id));
    const lifetime = lifetimeChanges.length === 0 ? undefined : (lifetimeChanges.find(([, chosen]) => chosen)?.[0] ?? LIFETIME_ACTIVE);
    setSaving(true);
    setSaveError(undefined);
    try {
      const updated = await api.bulkTags({
        noteIds: bulk.noteIds,
        addTagIds: changes.filter(([, chosen]) => chosen).map(([id]) => id),
        removeTagIds: changes.filter(([, chosen]) => !chosen).map(([id]) => id),
        ...(bulk.parent !== undefined && { parentId: bulk.parent }),
        ...(lifetime !== undefined && { lifetime }),
      });
      offerUndo(updated);
      for (const note of updated) onNoteUpdated(note);
      setBulk(undefined);
      setNotice({ text: `${updated.length} ${updated.length === 1 ? "note" : "notes"} updated.` });
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      // The selections and clicks are kept, to try again.
      setSaveError(`The notes weren't updated: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setSaving(false);
    }
  }

  // Escape turns list-check off, like its button.
  useEffect(() => {
    if (!bulk) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // Escape in the parent pop-up only closes the pop-up.
      if (event.key === "Escape" && !saving && !choosingParent) {
        setBulk(undefined);
        setSaveError(undefined);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  /**
   * The last line after the categories, at any height: the note's parent. In the collapsed area it scrolls
   * with the dropdowns if they don't all fit. Not while a long note is open (whose new notes go inside it),
   * and only when there's a long note to choose. In multi-select it's the selected notes' parent: theirs if
   * they share one, "(mixed)" if not, until one is chosen for them all.
   */
  const bulkParent = (() => {
    if (!bulk) return undefined;
    if (bulk.parent !== undefined) return { parentId: bulk.parent ?? undefined, mixed: false };
    const parents = new Set(notes.filter((note) => bulk.noteIds.includes(note.id)).map((note) => note.parentId));
    return parents.size > 1 ? { parentId: undefined, mixed: true } : { parentId: [...parents][0], mixed: false };
  })();
  const bulkParentRow =
    bulkParent && hasPossibleParents ? (
      <div className="tag-pill-row" role="group" aria-label="Parent">
        <span className="tag-pill-category">Parent</span>
        {/* Only their owner moves notes shared with you into or out of long notes. */}
        <ParentPill
          notes={notes}
          parentId={bulkParent.parentId}
          mixed={bulkParent.mixed}
          disabled={saving || notes.some((note) => note.shared && bulk?.noteIds.includes(note.id))}
          onClick={() => setChoosingParent(true)}
        />
      </div>
    ) : undefined;
  const parentRow =
    !parentEditor && hasPossibleParents ? (
      <div className="tag-pill-row" role="group" aria-label="Parent">
        <span className="tag-pill-category">Parent</span>
        <ParentPill notes={notes} parentId={editingNote ? editParent : newParent} disabled={saving} onClick={() => setChoosingParent(true)} />
      </div>
    ) : undefined;

  /** Where the editor whose tags show draws them, in the add area (while it's in tags mode). */
  const tagsPanel: TagsPanel | undefined =
    tagsMode && tagsHost ? { host: tagsHost, collapsed: collapsedCategories, onCollapsedChange: setCollapsedCategories, current: tagsSource } : undefined;

  /**
   * "Add a regular note": the add area goes back to adding regular notes, starting with the long note's own
   * tags (its tags stay as they are in its editor, for when the area goes back to them).
   */
  function startRegularNote() {
    const current = tagsSource.current?.();
    if (current) {
      onTagSelectionChange(
        Object.fromEntries(
          userCategories.map((category) => [category.id, (current[category.id] ?? []).filter((tagId) => category.tags.some((tag) => tag.id === tagId))]),
        ),
      );
    }
    setSaveError(undefined);
    setAddingRegular(true);
    // As when the box first appears: focused only where the main pointer is a mouse or trackpad.
    if (window.matchMedia("(pointer: fine)").matches) requestAnimationFrame(() => inputRef.current?.focus());
  }

  /** Messages, then the dropdowns (or every tag as a pill in full-tag-list mode). Both share the same choices. */
  const belowTitle = (
    <>
      {addBlocked && <p className="lf-add-hint">{LONG_FORM_TITLE_FIRST}</p>}
      {saveError && (
        <p className="save-error" role="alert">
          {saveError}
        </p>
      )}
      {voice.error && micShown && (
        <p className="save-error" role="alert">
          {voice.error}
        </p>
      )}
      {bulk ? (
        <BulkTagPicker
          // Tags shared with you can't be added to your own notes.
          categories={[...userCategories.filter((category) => !category.shared), ...(bulkLifetimeCategory ? [bulkLifetimeCategory] : [])]}
          notes={notes.filter((note) => bulk.noteIds.includes(note.id))}
          changes={bulk.changes}
          onChange={(changes) => setBulk({ ...bulk, changes })}
          disabled={saving}
          showSharing  lastRow={bulkParentRow}
        />
      ) : editingNote ? (
        // A note shared with you keeps its owner's tags ("Shared with me"): only your own can change.
        <MixedTagPicker
          collapsed={collapsedCategories}
          onCollapsedChange={setCollapsedCategories}
          categories={editCategoriesFor(editingNote)}
          selection={editSelection}
          onChange={setEditSelection}
          // Double-clicking a pill sets that tag and saves the note, as Update does.
          onPillDoubleClick={(selection) => {
            void saveEdit(selection).then(() => {
              if (!showCanvas) requestAnimationFrame(() => inputRef.current?.focus());
            });
          }}
          disabled={saving}
          // Your own note can move into a tag shared with you, and one of yours shared with you can come back, but only online.
          lockedCategoryIds={(editingNote.shared && !editingNote.shared.yours) || offline ? SHARED_CATEGORY_LOCK : undefined}
          lockedTags={creatorTagLock(editingNote)}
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
          excluded={newNoteExcluded}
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
  /** Side by side: why edit-order mode can't be turned on now (it can always be turned off). Shared by the "…" menu's item and the new-note area's button. */
  const sideOrderBlocked = offline ? OFFLINE_HINT : editBlocked ? rowHint : editors.length > 0 ? "Finish the long notes first" : undefined;

  /** The edit-order button, in the filter row (side by side, it's "Reorder notes" in the last column's "…" menu and, where there's room, the new-note area instead). */
  const orderButton = whiteboardTab ? undefined : (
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

  /** What every note in the lists needs from the page (see NoteItem). */
  const noteItemContext: NoteItemContext = {
    categories,
    bulk,
    editingNote,
    openNoteIds: new Set(editors.flatMap((editor) => (editor.id === undefined ? [] : [editor.id]))),
    blocked,
    busyNoteId,
    ordering,
    rowBlocked,
    saving,
    offline,
    resettingNew,
    now,
    pendingIds,
    pillsFor: (note, list) => specialPills(note, list.tabFilters, list.tabProperties, list.tabParents, list.column),
    atEndOfGroup,
    moveToEnd,
    openLongForm,
    // A long note's Edit button held down: "Edit in new column" only in one tab, with room for side by side.
    openInNewColumn: alongside && !sideBySide ? (note) => openInNewColumn(note, () => alongside.onOpen(selectedTab?.id)) : undefined,
    newColumnHint: sideBySide ? "Already side by side" : "There isn't room for another column",
    sideColumnCount: sideBySide?.columns.length ?? 0,
    longFormHref: (note) => pathFor({ name: "notes", tab: selectedTab?.id, note: note.id }),
    startEdit,
    changeLifetime,
    chooseEditingDueDate: () => setChoosingDueDate("list"),
    chooseDueDate: setListDueNote,
    confirmResetNew: () => setConfirmResetNew(true),
    toggleBulkNote,
  };

  /** A long editor: covering everything above the add area (one-tab mode), or filling its column. */
  function longFormEditor(editor: OpenEditor, inColumn: boolean) {
    return (
      <LongFormEditor
        // A fresh editor for each note opened.
        key={editor.key}
        note={editor.note}
        notes={notes}
        noteOrder={noteOrder}
        // A new long note starts in the parent new notes would get, or in the long note it was started from.
        initialParentId={editor.note ? editor.note.parentId : (editor.parentId ?? newParent)}
        startInDetails={editor.converted}
        tabTags={tabTags}
        tabName={(inColumn ? columnTab(editor.column) : selectedTab)?.name ?? "All"}
        categories={userCategories}
        stylusMode={stylusMode}
        bottom={areaHeight}
        inColumn={inColumn}
        tagsPanel={tagsEditor?.key === editor.key ? tagsPanel : undefined}
        held={isHeld(editor)}
        column={isHeld(editor) ? undefined : editor.column}
        columnPlace={
          inColumn && sideBySide && !isHeld(editor)
            ? { before: editor.column > 0, after: editor.column < shownColumns - 1, active: editor.column === sideBySide.active }
            : undefined
        }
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
        onOtherNoteSaved={(other, created) => (created ? onNoteAdded(other) : onNoteUpdated(other))}
        onFinish={(deleted) => {
          longFormFinished(editor.key, deleted);
          if (deleted) onNotesChanged();
        }}
        finishRef={finisherFor(editor.key)}
        alongside={inColumn ? undefined : alongsideFor(editor.id)}
        // Side by side: the "…" menu's "Expand this note across all columns". The other editors are finished (as
        // Expand does), then side by side goes off and this editor goes to one tab as it is.
        // Finished first (as Finish does): if it can't be (a refused save), it stays open.
        hierarchy={hierarchyFor(editor.id, (note) => finishThen(editor.key, () => onViewHierarchy(note, inColumn ? editor.column : undefined)))}
        lifetime={lifetimeFor(editor.id, editor.key)}
        expand={
          inColumn && sideBySide
            ? {
                hint: editor.id === undefined ? "Accept the title first" : undefined,
                onExpand: () => void backToOneTab(editor.id, () => sideBySide.onExpand(editor.column, editor.id)),
              }
            : undefined
        }
        offline={offline}
        onReload={reloadNotes}
        onNotice={(text) => setNotice({ text })}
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
            const listedAtDrag = (columnDrag && columnsAtDrag.current?.[index]) || (columnNotes?.[index] ?? []);
            const tree = columnCollapse?.[index]?.on === true;
            const listed =
              columnDrag && tree && columnMoving
                ? listedAtDrag.filter((note) => note.id === columnDrag.noteId || !columnMoving.has(note.id))
                : listedAtDrag;
            const filters = column.tab?.categories ?? [];
            const list: NoteListView = {
              listed,
              sortCategory: sortCategoryOf(column.tab),
              tabFilters: filters,
              tabProperties: column.tab?.properties ?? [],
              tabParents: column.tab?.parents ?? [],
              hideTagIds: aloneTagIds(filters),
              depths: columnDepths?.[index],
              ...(columnCollapse?.[index] && {
                collapse: {
                  parents: columnCollapse[index].parents,
                  collapsed: columnCollapse[index].collapsed,
                  toggle: (noteId: number) => toggleColumnCollapsed(index, noteId),
                },
              }),
              drag: columnDrag?.from === index ? columnDrag : undefined,
              dragActive: columnDrag !== undefined,
              column: index,
              grip: (noteId) => ({
                ...columnGripHandlers(noteId, index),
                onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
                  // What's shown stays as it is until the drop, whatever live updates arrive.
                  if (!columnDrag) {
                    columnsAtDrag.current = columnNotes;
                    columnDragDepth.current = columnDepths?.[index]?.get(noteId) ?? 0;
                  }
                  columnGripHandlers(noteId, index).onPointerDown(event);
                },
              }),
            };
            const dropHere = columnDrag !== undefined && columnDrag.over === index && columnDrag.from !== index;
            const rows = columnRows(listed, index, columnDrag);
            /** Drawn as a tree: where the dragged note would land here (shown in the gap). */
            const choice =
              columnDrag && tree && columnDrag.over === index
                ? treeChoiceAt(columnDrag.noteId, listed, columnDepths?.[index], columnDrag.target, columnDragDepth.current + columnDrag.shift)?.choice
                : undefined;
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
                // As listed without a drag (which leaves out the notes inside the dragged one): their coming back isn't notes added.
                length={listedAtDrag.length}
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
                onPressList={
                  editingNote === undefined
                    ? (event) => {
                        // The Long pill of a note open in an editor works that editor's parent button, which
                        // makes the editor's column Active itself (unselecting it leaves the Active column as it is).
                        const target = event.target as Element;
                        const row = target.closest?.("li.special.long-form") ? target.closest("[data-note-id]") : null;
                        if (row && editors.some((editor) => editor.side && editor.id === Number(row.getAttribute("data-note-id")))) return;
                        pressColumn(index);
                      }
                    : undefined
                }
                menu={
                  index === sideBySide.columns.length - 1
                    ? {
                        ordering,
                        orderBlocked: sideOrderBlocked,
                        onToggleOrder: () => setOrdering(!ordering),
                        onShowThird: sideBySide.onShowThird,
                        // Settings finishes every open editor first.
                        account: {
                          ...sideBySide.account,
                          onSettings: () => void finishAllThen(sideBySide.account.onSettings),
                          onTeams: () => void finishAllThen(sideBySide.account.onTeams),
                        },
                        iconsRef: sideBySide.iconsRef,
                      }
                    : undefined
                }
                emptyText={column.tab ? "No notes in this tab yet." : "No notes yet. Add your first one below."}
                pinned={
                  column.tab?.noteId === undefined ? undefined : pinnedPlaces.get(column.tab.noteId) === index ? (
                    <PinnedSlot host={pinnedHost(column.tab.noteId)} />
                  ) : (
                    <PinnedNote
                      noteId={column.tab.noteId}
                      notes={notes}
                      noteOrder={noteOrder}
                      categories={userCategories}
                      stylusMode={stylusMode}
                      offline={offline}
                      tagsPanel={tagsPinned === column.tab.noteId && index === sideBySide.active ? tagsPanel : undefined}
                      onReload={reloadNotes}
                      onNotice={(text) => setNotice({ text })}
                      onNoteUpdated={onNoteUpdated}
                      onNoteAdded={onNoteAdded}
                      onSessionExpired={onSessionExpired}
                    />
                  )
                }
              >
                {rows.map((row) =>
                  "gap" in row ? (
                    choice ? (
                      <TreeGap key="drag-gap" height={row.gap} choice={choice} />
                    ) : (
                      <li key="drag-gap" className="drag-gap" style={{ height: row.gap }} aria-hidden />
                    )
                  ) : (
                    <NoteItem key={row.note.id} note={row.note} list={list} ctx={noteItemContext} />
                  ),
                )}
              </SideColumn>
            );
          })}
        </div>
      ) : (
      <div className={leftStrip && leftTabsHidden ? "notes-body left-tabs-hidden" : "notes-body"}>
        {leftStrip && !leftTabsHidden && (
          <LeftTabStrip tabs={leftTabs} selectedTabId={selectedTab?.id} onSelectTab={onSelectTab} editing={tabsBlocked} onConversation={onConversation} />
        )}
        {/* While the strip is hidden, the button that shows it again stays, over the list's bottom-left corner. */}
        {leftStrip && leftTabsHidden && <LeftTabsToggle />}
        <div className="notes-main">
          {pinnedNoteId !== undefined ? (
            // A pseudo-tab: its note's editor, where the filter row and the list would be.
            <PinnedSlot host={pinnedHost(pinnedNoteId)} />
          ) : (
            <>
          {/* Yellow while any of its dropdowns has something ticked, or a search is typed, so it's clear the tab's list is narrowed. */}
          <FilterRow filtering={rowFiltering || searchWords.length > 0} end={orderButton}>
            {bulk ? (
              // Multi-select: the filters stay as they are (hidden), and these select every listed note, or none.
              <BulkSelectButtons
                fixed={bulkChanged}
                onSelectAll={() => selectBulkNotes(visibleNotes.map((note) => note.id))}
                onSelectNone={() => selectBulkNotes([])}
              />
            ) : ordering ? (
              // Edit-order mode: in place of the dropdowns and search, buttons that change the listed notes' Lifetime.
              <ListLifetimeButtons
                waiting={listedWaiting}
                archived={listedArchived}
                anyArchived={anyListedArchived}
                disabled={listLifetimeBusy || drag !== undefined}
                onChange={(action, noteIds) => void changeListedLifetimes(action, noteIds)}
              />
            ) : (
              <FilterControls
                extraCategories={extraCategories}
                extraSelection={extraSelection}
                setExtraSelection={setExtraSelection}
                rowBlocked={rowBlocked}
                rowHint={rowHint}
                filterCounts={filterCounts}
                longFormOptions={longFormOptions}
                longFormTicks={longFormTicks}
                longFormShown={longFormShown}
                tickLongForm={tickLongForm}
                hierarchyOn={hierarchyOn}
                hidingChildren={hidingChildren}
                toggleCollapsed={toggleCollapsed}
                properties={properties}
                rowFiltering={rowFiltering}
                searchOn={searchOn}
                searchText={searchText}
                setSearchText={setSearchText}
                toggleSearch={toggleSearch}
              />
            )}
          </FilterRow>

          {whiteboardTab ? (
            <div className="whiteboard-area">
              <Whiteboard
                key={whiteboardTab.id}
                tabId={whiteboardTab.id}
                notes={visibleNotes}
                placed={tabPlaces}
                renderNote={(note) => <BoardNote note={note} list={oneTabList} ctx={noteItemContext} board={boardActions} />}
                labels={tabLabels}
                renderLabel={(label) => <BoardLabel label={label} editing={label.id === editingLabelId} actions={labelActions} />}
                rects={tabRects}
                renderRect={(rect) => <BoardRect rect={rect} actions={rectActions} />}
                drawingRect={drawingRect}
                onDrawEnd={rectDrawn}
                handle={boardHandle}
                // The board draws the button bar over its bottom-left corner, with its zoom buttons after these.
                barStart={
                  <>
                    <BenchToggle shown={benchShown} onToggle={() => setBenchShown(!benchShown)} count={benched.length} />
                    <AddTextButton onAdd={addLabel} disabled={draftLabel !== undefined} />
                    <AddRectButton drawing={drawingRect} onToggle={() => setDrawingRect(!drawingRect)} />
                  </>
                }
                pinchAllowed={() => boardDrag.current?.pinchAllowed() ?? true}
              />
              {/* Over the board's bottom-left corner: the bench (the shown notes with no place yet) above the button bar. */}
              {benchShown && <Bench notes={benched} categories={noteItemContext.categories} onPress={(note, event) => boardDrag.current?.press(note, "bench", event)} />}
              {/* The copy of a note being dragged, following the pointer. */}
              <WhiteboardDrag
                ref={boardDrag}
                board={boardHandle}
                renderNote={(note) => <BoardNote note={note} list={oneTabList} ctx={noteItemContext} />}
                renderLabel={(label) => <BoardLabel label={label} />}
                renderRect={(rect) => <BoardRect rect={rect} />}
                onDrop={dropOnBoard}
                onDropLabel={dropLabel}
                onDropRect={dropRect}
              />
            </div>
          ) : (
          <div className="note-list-area">
          <div className="note-list" ref={listRef}>
            {visibleNotes.length === 0 ? (
              <p className="empty">
                {searchWords.length > 0
                  ? "No notes match the search."
                  : properties.length > 0
                    ? "No notes match the Properties filter."
                    : longFormTicks.length > 0
                      ? "No notes match the Long filter."
                      : allFilters.length > 0 || noneFilters.length > 0
                      ? "No notes in this tab yet."
                      : "No notes yet. Add your first one below."}
              </p>
            ) : (
              // Notes run top to bottom down each column, then on to the next column to the right.
              // A handwritten note's picture loading can change how much fits, so the columns are worked out again.
              <ul ref={columnsRef} style={{ columnCount: columnTotal }} onLoadCapture={fitColumns}>
                {rows.map((row) => {
                  if ("gap" in row) {
                    return oneTabChoice ? (
                      <TreeGap key="drag-gap" height={row.gap} choice={oneTabChoice} />
                    ) : (
                      <li key="drag-gap" className="drag-gap" style={{ height: row.gap }} aria-hidden />
                    );
                  }
                  return <NoteItem key={row.note.id} note={row.note} list={oneTabList} ctx={noteItemContext} />;
                })}
              </ul>
            )}
          </div>
          {/* Paging sideways (more notes than the columns hold): which page shows, and buttons to the others. */}
          {pages.count > 1 && (
            <div className="list-pager" role="group" aria-label="Pages of notes">
              <button type="button" className="icon-button" aria-label="First page" title="First page" disabled={pages.current === 0} onClick={() => goToPage(0)}>
                <FontAwesomeIcon icon={faAnglesLeft} />
              </button>
              <button type="button" className="icon-button" aria-label="Previous page" title="Previous page" disabled={pages.current === 0} onClick={() => goToPage(pages.current - 1)}>
                <FontAwesomeIcon icon={faChevronLeft} />
              </button>
              <span className="list-pager-count" aria-live="polite">
                {pages.current + 1} / {pages.count}
              </span>
              <button type="button" className="icon-button" aria-label="Next page" title="Next page" disabled={pages.current === pages.count - 1} onClick={() => goToPage(pages.current + 1)}>
                <FontAwesomeIcon icon={faChevronRight} />
              </button>
              <button type="button" className="icon-button" aria-label="Last page" title="Last page" disabled={pages.current === pages.count - 1} onClick={() => goToPage(pages.count - 1)}>
                <FontAwesomeIcon icon={faAnglesRight} />
              </button>
            </div>
          )}
          </div>
          )}
            </>
          )}
        </div>
      </div>
      )}

      {tabMove && (
        <TabMoveDialog
          tabName={tabMove.to.name}
          changes={tabMove.changes}
          {...(tabMove.parentId !== undefined && { parentChange: describeParentChange(tabMove.note.parentId, tabMove.parentId) })}
          categories={categories}
          onConfirm={() => {
            setTabMove(undefined);
            void moveNoteToTab(tabMove.note, tabMove.to, tabMove.changes, tabMove.parentId, false);
          }}
          onCancel={() => setTabMove(undefined)}
        />
      )}
      {confirmMove && (
        <ConfirmDialog
          message={confirmMove.message}
          details={confirmMove.details}
          confirmLabel="Yes"
          cancelLabel="No"
          danger={false}
          onConfirm={() => {
            const { selection } = confirmMove;
            setConfirmMove(undefined);
            void saveEdit(selection, true);
          }}
          onCancel={() => setConfirmMove(undefined)}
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
          {notice.action && (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                const { run } = notice.action!;
                setNotice(undefined);
                run();
              }}
            >
              {notice.action.label}
            </button>
          )}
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
          waiting={editingNote !== undefined && lifetimeOf(editingNote) === LIFETIME_WAITING}
          onCancel={() => setChoosingDueDate(false)}
        />
      )}

      {choosingParent && (
        <ParentDialog
          notes={notes}
          categories={userCategories}
          noteOrder={noteOrder}
          parentId={bulk ? bulkParent?.parentId : editingNote ? editParent : newParent}
          childId={editingNote?.id}
          childIds={bulk?.noteIds}
          owner={bulk ? undefined : editingNote ? noteOwner(editingNote) : tagsOwner(selectedTagIds(userCategories, tagSelection, newNoteConstraints, newNoteExcluded), userCategories)}
          // A new note on a tab with parent notes must go inside one of them, so it shows in the tab.
          within={editingNote || parentEditor ? undefined : tabParentTree}
          onSet={(parentId) => {
            if (bulk) setBulk({ ...bulk, parent: parentId ?? null });
            else if (editingNote) setEditParent(parentId);
            else setNewParentChoice(parentId ?? null);
            setChoosingParent(false);
          }}
          // Set & Save (adding or editing a regular note, not in list-check): sets it, then saves the note as Add or Update would (once it has a title).
          onSetAndSave={
            bulk
              ? undefined
              : (parentId) => {
                  if (editingNote) setEditParent(parentId);
                  else setNewParentChoice(parentId ?? null);
                  setChoosingParent(false);
                  setSaveAfterDue(true);
                }
          }
          canSave={!titleEmpty}
          onCancel={() => setChoosingParent(false)}
        />
      )}

      {listDueNote && (
        <DueDateDialog
          due={dueOf(listDueNote)}
          waiting={lifetimeOf(listDueNote) === LIFETIME_WAITING}
          onSet={(value) => void setListDueDate(listDueNote, value)}
          onCancel={() => setListDueNote(undefined)}
        />
      )}

      {/*
        One-tab mode: the editor covers everything above the add area. Side by side: each editor is over its own
        column. They're all in this one place, whether or not their column is showing, so a hidden column's editor
        keeps its state and comes back as it was, and "Open tab alongside" (or Back) moves an editor between one
        tab and a column as it is.
      */}
      {editors.length > 0 && (
        <div
          className={editors.some((editor) => editor.side) ? "side-editors" : "one-tab-editors"}
          style={
            editors.some((editor) => editor.side)
              ? { bottom: areaHeight, gridTemplateColumns: `repeat(${Math.max(shownColumns, 1)}, minmax(0, 1fr))` }
              : undefined
          }
        >
          {editors.map((editor) => longFormEditor(editor, editor.side))}
        </div>
      )}

      {/*
        Pinned notes' editors, drawn here and moved into their slots (one-tab mode's, or a column's), so one
        keeps its state when "Open tab alongside" (or Back) moves it between one tab and a column. After the
        slots, so a slot holds its editor before the editor measures itself.
      */}
      {[...pinnedPlaces].map(([noteId, place]) =>
        createPortal(
          <PinnedNote
            noteId={noteId}
            notes={notes}
            noteOrder={noteOrder}
            categories={userCategories}
            stylusMode={stylusMode}
            offline={offline}
            tagsPanel={tagsPinned === noteId && (place === "one-tab" ? !sideBySide : place === sideBySide?.active) ? tagsPanel : undefined}
            onReload={reloadNotes}
            onNotice={(text) => setNotice({ text })}
            onNoteUpdated={onNoteUpdated}
            onNoteAdded={onNoteAdded}
            onSessionExpired={onSessionExpired}
            alongside={place === "one-tab" ? alongsideFor(noteId) : undefined}
            // In a column: Expand that column (its tab is this pinned note's, so the editor goes to one tab as it is).
            expand={place === "one-tab" || !sideBySide ? undefined : { onExpand: () => void finishAllThen(() => sideBySide.onExpand(place)) }}
            // Its editor saves as it goes, and leaving its tab closes it: the temporary tab just takes its place.
            hierarchy={hierarchyFor(noteId, (note) => onViewHierarchy(note, place === "one-tab" ? undefined : place))}
          />,
          pinnedHost(noteId),
          String(noteId),
        ),
      )}

      <AreaDivider area={area} overEditor={oneTabEditor !== undefined} />

      {similarRows.length > 0 && similarTab && (
        // Just above the add area, over the bottom of the list.
        <div className="similar-notes-anchor">
          <SimilarNotesPanel
            rows={similarRows}
            categories={categories}
            tabName={similarTab.name}
            choices={similarChoices}
            onChoicesChange={(choices) => {
              setSimilarChoices(choices);
              backToTyping();
            }}
            onEdit={startEdit}
            onEditIntoTab={startEditIntoTab}
            onHide={() => {
              setSimilarHidden(true);
              backToTyping();
            }}
            disabled={saving}
          />
        </div>
      )}

      <div
        ref={setAreaElement}
        // Only the tags scroll, except in the collapsed area with the canvas, which may be too short for it.
        className={["new-note", editingNote && "editing", fullTagList && "full", (fullTagList || !showCanvas) && "tags-scroll", tagsMode && "long-tags"].filter(Boolean).join(" ")}
        style={{ height: areaHeight }}
      >
        <form
          ref={noteFormRef}
          // The extra columns of buttons a wide window has room for widen the form, not the title box's share.
          style={addedButtonColumns > 0 ? { maxWidth: `calc(48rem + ${addedButtonColumns * 42}px)` } : undefined}
          onSubmit={submit}
          onPointerDownCapture={(event) => {
            lastPointerType.current = event.pointerType;
          }}
          onClickCapture={ignoreTouchWhileWriting}
          onDoubleClickCapture={ignoreTouchWhileWriting}
        >
          {/* No "New note" heading; the text box is labelled for screen readers instead. */}
          {tagsMode ? (
            // The long note's tags and parent (drawn here by its editor), and a link to add a regular note instead.
            <div className="new-note-row">
              <div className="new-note-main" ref={setTagsArea} role="group" aria-label="Long note tags">
                <div className="long-tags-label">
                  <span>{tagsLabel}</span>
                  <button
                    type="button"
                    className="text-link"
                    disabled={regularBlocked}
                    title={regularBlocked ? LONG_FORM_TITLE_FIRST : undefined}
                    onClick={startRegularNote}
                  >
                    Add a regular note
                  </button>
                </div>
                <div className="long-tags-host" ref={setTagsHost} />
              </div>
              {/* The button columns keep their room, so nothing moves when the mode changes. */}
              <div className="new-note-buttons" aria-hidden />
            </div>
          ) : (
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
                  editInkChanged.current = true;
                }}
              />
            ) : (
              <input
                id="new-note-title"
                ref={inputRef}
                type="text"
                aria-label={editingNote ? "Note title" : "New note"}
                value={title}
                className={voice.listening ? "listening" : undefined}
                placeholder={voice.listening ? "Listening…" : "Type a note title and press Enter"}
                autoComplete="off"
                // Focused when it appears (page opened, bulk tagging or a handwritten note's edit ended) only
                // where the main pointer is a mouse or trackpad: on a phone or tablet the focus would pop up
                // the on-screen keyboard over the list. A browser can't tell if a keyboard is attached.
                autoFocus={window.matchMedia("(pointer: fine)").matches}
                // Read-only (not disabled) while saving: disabling it would take the focus away, and it
                // should keep the focus so the next note can be typed straight away.
                // Read-only while listening too, so typing can't get mixed up with the words heard.
                readOnly={saving || voice.listening}
                disabled={addBlocked}
                onChange={(event) => {
                  setTitle(event.target.value);
                  voice.clearError();
                }}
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
            <div
              className="new-note-buttons"
              // Collapsed: one column as high as the area has room for; more core buttons than that start another.
              style={buttonSlots === undefined ? undefined : { gridTemplateRows: `repeat(${buttonSlots}, auto)` }}
            >
              {/* Multi-select: Accept appears (above list-check) once a pill has been clicked. */}
              {bulk && bulkChanged && (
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
              {/* Where there's room, while typing (adding or editing): speak the title. */}
              {micShown && <MicButton voice={voice} disabled={saving || addBlocked} offline={offline} />}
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
                    editInkChanged.current = true;
                    setSaveError(undefined);
                    // With a long note open, back to its tags (not while editing a note).
                    if (!editingNote) setAddingRegular(false);
                  }}
                >
                  <FontAwesomeIcon icon={faDeleteLeft} />
                </button>
              )}
              {/* Where there's room (see shownExtras): start a long note. With one open, it's finished first and the new one goes inside it. */}
              {shownExtras.has("long") && !editingNote && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Create long note"
                  title={
                    sideBySide
                      ? "Create long note (in the Active column)"
                      : oneTabEditor
                        ? "Create long note (finishes this one, and the new one goes inside it)"
                        : "Create long note"
                  }
                  disabled={saving}
                  onClick={createLongForm}
                >
                  <FontAwesomeIcon icon={faFileLines} />
                </button>
              )}
              {/* Where there's room, while editing: turn the note into a long note. */}
              {shownExtras.has("long") && editingNote && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Convert to long note"
                  title={convertTitle}
                  disabled={saving || convertHint !== undefined}
                  onClick={() => void convertToLongForm()}
                >
                  <FontAwesomeIcon icon={faMaximize} />
                </button>
              )}
              {/* Where there's room, adding a typed note: empty the title box (with the canvas, Clear is the core button above). */}
              {shownExtras.has("clear") && (
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Clear"
                  title="Clear"
                  // Always clickable (also with the box empty): with a long note open, it goes back to its tags.
                  disabled={saving}
                  onClick={() => {
                    // Words being heard are dropped with the rest, and the box keeps the focus for the next note.
                    voice.finish();
                    voice.clearError();
                    setTitle("");
                    setSaveError(undefined);
                    if (tagsTargetKey !== undefined) setAddingRegular(false);
                    else inputRef.current?.focus();
                  }}
                >
                  <FontAwesomeIcon icon={faDeleteLeft} />
                </button>
              )}
              {/* Where there's room (always while on, to stop): multi-select notes to change their tags together. Inverted while on. Not while editing. */}
              {(bulk || shownExtras.has("multi")) && (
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
              {/* Where there's room: the due date of the note being added or edited. Filled in while it has one. */}
              {/* Only a note's owner sets its due date. */}
              {shownExtras.has("due") && (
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
              {/* Side by side, where the buttons have two columns: edit-order mode for every column, as the "…" menu's "Reorder notes". Filled in while on. */}
              {shownExtras.has("order") && (
                <button
                  type="button"
                  className={ordering ? "icon-button primary" : "icon-button"}
                  aria-label={ordering ? "Finish reordering notes" : "Reorder notes"}
                  aria-pressed={ordering}
                  title={ordering ? "Finish reordering notes" : (sideOrderBlocked ?? "Reorder notes")}
                  data-saves-edit
                  disabled={saving || (!ordering && sideOrderBlocked !== undefined)}
                  onClick={() => setOrdering(!ordering)}
                >
                  <FontAwesomeIcon icon={ordering ? faFinishOrdering : faArrowDownWideShort} />
                </button>
              )}
            </div>
          </div>
          )}
        </form>
      </div>
    </div>
  );
}
