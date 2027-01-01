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
  faChevronLeft,
  faChevronRight,
  faCircleCheck,
  faCirclePlus,
  faCircleUp,
  faDeleteLeft,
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
  parentForTabMove,
  propertyContextOf,
  tagsForTabMove,
  validateTitle,
  validateTitleImage,
  withoutMarkers,
  type LifetimeChange,
  type Note,
  type NoteDetails,
  type NoteTitle,
  type Tab,
  NOTE_CHANGED_ELSEWHERE,
  searchWordsOf,
} from "@nwsnotes/shared";
import { ApiError, api } from "./api";
import { useAppStatus } from "./appStatusContext";
import { useNotebook } from "./notebookContext";
import { isWaiting, offlineApi } from "./offline";
import { ConfirmDialog } from "./ConfirmDialog";
import { DueDateDialog, dueOf, dueRequest, dueTitle, sameDue, type Due } from "./DueDateDialog";
import { useWarnBeforeLeaving } from "./unsavedWork";
import { flashIgnoredTap } from "./ignoredTap";
import { useCollapsedCategories, useExtraFilters, useSideCollapsed } from "./extraFilters";
import {
  childNotes,
  LONG_FORM_COLLAPSED_ID,
  LONG_FORM_FILTER_ID,
  shortTitle,
  toggleLongFormTick,
  treeNoteIds,
} from "./parents";
import { ParentDialog } from "./ParentDialog";
import { isTemporaryTabId } from "./temporaryTabs";
import { SimilarNotesPanel, useSimilarNotesChoices, type SimilarNoteRow } from "./SimilarNotesPanel";
import type { ExtraPill } from "./TagPills";
import { LongFormEditor, type TagsPanel } from "./LongFormEditor";
import { PinnedNote } from "./PinnedNote";
import { initialAlongside, type AlongsideChoice } from "./AlongsideDialog";
import { pathFor, type Page } from "./route";
import type { AccountMenuProps } from "./AccountMenu";
import { useColumnReorder } from "./useColumnReorder";
import { useListReorder } from "./useListReorder";
import { useNoteOrder } from "./useNoteOrder";
import { TabMoveQuestion, useTabMoves } from "./useTabMoves";
import { useWhiteboardTab } from "./useWhiteboardTab";
import { WhiteboardArea } from "./WhiteboardArea";
import { LeftTabStrip, LeftTabsToggle, type TabEntry } from "./Header";
import { useLongPress } from "./longPress";
import { SideColumn } from "./SideBySide";
import { columnRows } from "./columnDrag";
import { TreeGap } from "./treeDrop";
import { offerUndo } from "./undo";
import { useLeftTabsHidden } from "./stylusMode";
import { usePinchZoom } from "./pinchZoom";
import { MicButton, useVoiceInput } from "./voiceInput";

const LONG_FORM_TITLE_FIRST = "Set the long note's title first";
import { StylusPad, type StylusPadHandle } from "./StylusPad";
import {
  missingRequiredCategory,
  selectedTagIds,
  passesNoneChoices,
  type TagSelection,
} from "./TagPickers";
import { isPaged, useListColumns } from "./useListColumns";
import { AreaDivider, collapsedButtonSlots, useAreaHeight } from "./AreaDivider";
import { AddAreaTags } from "./AddAreaTags";
import { AcceptBulkButton, MultiSelectButton } from "./MultiSelectButtons";
import { useLifetimeLine } from "./useLifetimeLine";
import { useMultiSelect } from "./useMultiSelect";
import { useNewNoteRules } from "./useNewNoteRules";
import { useNoteListing } from "./useNoteListing";
import { NoticeToast, useNotice } from "./useNotice";
import { NoteItem, type NoteItemContext, type NoteListView } from "./NoteItem";
import { BulkSelectButtons, FilterControls, FilterRow, ListLifetimeButtons } from "./FilterRow";
import { useLongFormEditors, type EditorTagRules, type OpenEditor } from "./useLongFormEditors";
import { IconButton } from "./NoteParts";
import {
  OFFLINE_HINT,
  aloneTagIds,
  matchesSearch,
  noteOwner,
  selectionFor,
  sharedNoteProblem,
  noteMoveOf,
  noteMoveQuestion,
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
  /** The selected tab, or undefined for "All". Only matching notes are listed. */
  selectedTab: Tab | undefined;
  /** The tabs set to "Left" ("All" first if it is), shown in a strip left of the filter row and list. */
  leftTabs: TabEntry[];
  /** With the Conversation setting on Left: opens the Conversation page from its tab at the end of the left strip (shown even with no left tabs). */
  onConversation?: () => void;
  onSelectTab: (id: number | undefined) => void;
  /** While a note is being edited or notes are being selected, the tabs can't be changed. */
  tabsBlocked: boolean;
  /** The dropdowns' selections for new notes, kept by the app so they survive visits to settings and edits. */
  tagSelection: TagSelection;
  onTagSelectionChange: (selection: TagSelection) => void;
  /** The note being edited, if any. The app keeps this so it can block changing tab meanwhile. */
  editingNote: Note | undefined;
  onEditStart: (note: Note) => void;
  onEditEnd: () => void;
  /** Multi-select mode started or ended; the app blocks the tabs and Settings while it's on, as during an edit. */
  onBulkChange: (active: boolean) => void;
  /** Whether there's unsaved work on the page (an edit, a long note, a title being written), which hides "Reload". */
  onUnsavedChange: (unsaved: boolean) => void;
  /** Whether the header's Undo button is greyed out: while a note or long note is open, or in multi-select. */
  onUndoBlockedChange: (blocked: boolean) => void;
  /** Whether the note being edited can't be saved by using another control (no title, or saving). */
  onEditLockChange: (locked: boolean) => void;
  /** A message from syncing offline changes, shown like the page's own notices. */
  syncNotice?: { text: string; error?: boolean; key: number };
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

export function NotesPage({
  search,
  onSearchChange,
  selectedTab,
  leftTabs,
  onConversation,
  onSelectTab,
  tabsBlocked,
  tagSelection,
  onTagSelectionChange,
  editingNote,
  onEditStart,
  onEditEnd,
  onBulkChange,
  onUnsavedChange,
  onUndoBlockedChange,
  onEditLockChange,
  syncNotice,
  openNote,
  onOpenNoteChange,
  historySkip,
  sideBySide,
  alongside,
  layoutControl,
  onViewHierarchy,
}: Props) {
  const {
    notes,
    categories,
    userCategories,
    tabs,
    onNoteAdded,
    onNoteUpdated,
    onNotesChanged,
    onWhiteboardPlaced,
  } = useNotebook();
  const { stylusMode, columns, offline, pendingIds, onSessionExpired } = useAppStatus();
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
  const { columnTotal, columnsRef, fitColumns, pages, goToPage, showPageOf, jumpTo } = useListColumns(listRef, columns, sideBySide === undefined && !whiteboardTab);
  const inputRef = useRef<HTMLInputElement>(null);
  const padRef = useRef<StylusPadHandle>(null);
  const [title, setTitle] = useState("");
  /** The tags chosen while editing a note (the new-note choices are kept separately and come back afterwards). */
  const [editSelection, setEditSelection] = useState<TagSelection>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  /** A short message over the bottom of the list, e.g. when a new note is hidden by the filters. */
  const { notice, setNotice } = useNotice();
  /** The note whose archive / reinstate / bin button is being handled. */
  const [busyNoteId, setBusyNoteId] = useState<number>();
  /** Side by side (see Specs/long-form.md, "Long notes side by side"): a column per tab, each of which can have its own editor open. */
  const sideBySideOn = sideBySide !== undefined;
  /** Edit-order mode: notes get grips for dragging. Not remembered; never on "All". */
  const [ordering, setOrdering] = useState(false);

  /** The Parent pop-up is open (for the note being added or edited, or the selected notes). */
  const [choosingParent, setChoosingParent] = useState(false);
  /** Multi-select (list-check) mode, for bulk tag editing. */
  const multiSelect = useMultiSelect({ choosingParent, saving, setSaving, setSaveError, setNotice, onBulkChange });
  const { bulk, bulkActive, bulkChanged, startBulk, stopBulk, toggleBulkNote, selectBulkNotes } = multiSelect;
  /** Whether the new-note canvas has writing on it, so list-check can't start over an unsaved note. */
  const [padInked, setPadInked] = useState(false);
  /** While a handwritten note is being edited: its writing has been changed (written on, rubbed out or cleared). */
  const editInkChanged = useRef(false);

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
    selectedTab,
    sideBySide,
    tagSelection,
    onTagSelectionChange,
    openNote,
    onOpenNoteChange,
    historySkip,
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
  /** The Lifetime line that editing a note and multi-select offer, when the notebook has custom Active states. */
  const { editCategoriesFor, bulkLifetimeCategory, chosenLifetime } = useLifetimeLine();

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
    selectedTab: listingTab,
    extraSelection,
    sideBySide,
    sideCollapsed,
    searchWords,
    now,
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

  /** The whiteboard's notes, text labels and rectangles, when the tab is one. */
  const board = useWhiteboardTab({ whiteboardTab, visibleNotes, setNotice });
  /** Saving notes' new places, and moving them to other tabs. */
  const order = useNoteOrder({ visibleNotes, sortCategory, setNotice });
  const tabMoves = useTabMoves({ moveFromTab, setBusyNoteId, setNotice });
  /** Dragging notes in the one-tab list, whose notes and rows follow the drag. */
  const { drag, grip, listedNotes, rows, oneTabChoice } = useListReorder({ listRef, order, tabMoves, visibleNotes, visibleDepths, sortCategory, hierarchyOn });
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
    grip,
  };

  /** Side by side: dragging notes within a column or into another. */
  const columnReorder = useColumnReorder({
    order,
    tabMoves,
    sideBySide,
    columnNotes,
    columnDepths,
    columnCollapse,
    sortCategoryOf,
    sideCollapsed,
    toggleSideCollapsed,
    setBusyNoteId,
    setNotice,
  });
  const { columnLists, columnsAtDrag, columnDragDepth, holdColumnScroll, columnDrag, columnGripHandlers, columnMoving, columnTab, toggleColumnCollapsed } = columnReorder;

  /** What new notes start with and must have: their tags (from the tab and its filters) and their parent. */
  const { constraints, newNoteConstraints, newNoteExcluded, tabTags, tabParentTree, newParent, setNewParentChoice, hasPossibleParents, newNoteOwner } =
    useNewNoteRules({ selectedTabId: selectedTab?.id, tagSelection, allFilters, excludedTagIds, longFormTicks, tabParents, parentEditor });
  editorTagRules.current = { constraints, userCategories };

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

  /** The parent of the note being edited, as chosen in the Parent pop-up (saved with the edit). */
  const [editParent, setEditParent] = useState<number>();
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
        if (atTop && note.id > 0) {
          scrollToTop.current = true;
          order.addToTopOfTab(note);
        }
        // A whiteboard puts the note in the middle of its view straight away (offline too).
        const place = whiteboardTab ? await board.placeNewNote(whiteboardTab, note) : undefined;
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
  }, [syncNotice, setNotice]);

  /** The list-check button: turns multi-select on (a long press starts with every listed note selected) or off. */
  function toggleBulk(selectAll = false) {
    if (bulk) {
      stopBulk();
    } else if (!listCheckHint) {
      startBulk(selectAll ? visibleNotes.map((note) => note.id) : []);
      setPadInked(false);
    }
  }

  /** Multi-select's long press: holding the button for a second turns it on with every listed note selected. */
  const bulkHold = useLongPress(!bulk && listCheckHint === undefined && !saving, () => toggleBulk(true), showCanvas);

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
    atEndOfGroup: order.atEndOfGroup,
    moveToEnd: order.moveToEnd,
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
        // A new long note starts in the parent new notes would get, or in the long note it was started from.
        initialParentId={editor.note ? editor.note.parentId : (editor.parentId ?? newParent)}
        startInDetails={editor.converted}
        tabTags={tabTags}
        tabName={(inColumn ? columnTab(editor.column) : selectedTab)?.name ?? "All"}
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
        onNotice={(text) => setNotice({ text })}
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
                ? order.treeChoiceAt(columnDrag.noteId, listed, columnDepths?.[index], columnDrag.target, columnDragDepth.current + columnDrag.shift)?.choice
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
                      tagsPanel={tagsPinned === column.tab.noteId && index === sideBySide.active ? tagsPanel : undefined}
                      onNotice={(text) => setNotice({ text })}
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
            <WhiteboardArea board={board} tab={whiteboardTab} notes={visibleNotes} list={oneTabList} ctx={noteItemContext} />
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

      <TabMoveQuestion tabMoves={tabMoves} />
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

      {notice && <NoticeToast notice={notice} setNotice={setNotice} />}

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
          parentId={bulk ? multiSelect.bulkParent?.parentId : editingNote ? editParent : newParent}
          childId={editingNote?.id}
          childIds={bulk?.noteIds}
          owner={bulk ? undefined : editingNote ? noteOwner(editingNote) : newNoteOwner}
          // A new note on a tab with parent notes must go inside one of them, so it shows in the tab.
          within={editingNote || parentEditor ? undefined : tabParentTree}
          onSet={(parentId) => {
            if (bulk) multiSelect.changeBulkParent(parentId);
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
            tagsPanel={tagsPinned === noteId && (place === "one-tab" ? !sideBySide : place === sideBySide?.active) ? tagsPanel : undefined}
            onNotice={(text) => setNotice({ text })}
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
            {/* Messages, then the tags. */}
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
            <AddAreaTags
              multiSelect={multiSelect}
              bulkLifetimeCategory={bulkLifetimeCategory}
              editing={
                editingNote && {
                  note: editingNote,
                  categories: editCategoriesFor(editingNote),
                  selection: editSelection,
                  onChange: setEditSelection,
                  // Double-clicking a pill sets that tag and saves the note, as Update does.
                  onPillDoubleClick: (selection) => {
                    void saveEdit(selection).then(() => {
                      if (!showCanvas) requestAnimationFrame(() => inputRef.current?.focus());
                    });
                  },
                }
              }
              selection={tagSelection}
              onChange={onTagSelectionChange}
              constraints={newNoteConstraints}
              excluded={newNoteExcluded}
              collapsed={collapsedCategories}
              onCollapsedChange={setCollapsedCategories}
              disabled={saving}
              // Not while a long note is open, whose new notes go inside it.
              showParent={!parentEditor || bulkActive}
              hasPossibleParents={hasPossibleParents}
              parentId={editingNote ? editParent : newParent}
              onChooseParent={() => setChoosingParent(true)}
            />
            </div>
            {/* Icon-only buttons; Clear sits under Add, leaving more width for handwriting. */}
            <div
              className="new-note-buttons"
              // Collapsed: one column as high as the area has room for; more core buttons than that start another.
              style={buttonSlots === undefined ? undefined : { gridTemplateRows: `repeat(${buttonSlots}, auto)` }}
            >
              {/* Multi-select: Accept appears (above list-check) once a pill has been clicked. */}
              {bulk && bulkChanged && <AcceptBulkButton saving={saving} onAccept={() => void multiSelect.acceptBulk()} />}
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
                <MultiSelectButton active={bulkActive} saving={saving} hint={listCheckHint} hold={bulkHold} onToggle={() => toggleBulk()} />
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
