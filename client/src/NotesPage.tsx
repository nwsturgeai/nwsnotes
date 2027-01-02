import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faAlarmClock, faFileLines } from "@fortawesome/free-regular-svg-icons";
import {
  faArrowDownWideShort,
  faCircleCheck,
  faCirclePlus,
  faCircleUp,
  faDeleteLeft,
  faMaximize,
  faX,
} from "@fortawesome/free-solid-svg-icons";
import { faFinishOrdering } from "./icons";
import {
  lifetimeOf,
  LIFETIME_WAITING,
  noteMatchesFilters,
  noteMatchesProperties,
  noteUnderParents,
  propertyContextOf,
  validateTitle,
  validateTitleImage,
  type Note,
  type NoteTitle,
  type Tab,
  NOTE_CHANGED_ELSEWHERE,
} from "@nwsnotes/shared";
import { ApiError } from "./api";
import { useAppStatus } from "./appStatusContext";
import { useNotebook } from "./notebookContext";
import { isOffline, isWaiting, offlineApi, whenSaved } from "./offline";
import { ConfirmDialog } from "./ConfirmDialog";
import { DueDateDialog, dueOf, dueRequest, dueTitle, sameDue, type Due } from "./DueDateDialog";
import { useWarnBeforeLeaving } from "./unsavedWork";
import { flashIgnoredTap } from "./ignoredTap";
import { useCollapsedCategories } from "./extraFilters";
import {
  treeNoteIds,
} from "./parents";
import { ParentDialog } from "./ParentDialog";
import { isTemporaryTabId } from "./temporaryTabs";
import { SimilarNotesPanel, type SimilarNoteRow } from "./SimilarNotesPanel";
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
import { offerLateUndo, offerUndo } from "./undo";
import { useLeftTabsHidden } from "./stylusMode";
import { usePinchZoom } from "./pinchZoom";
import { MicButton, useVoiceInput } from "./voiceInput";

import { StylusPad, type StylusPadHandle } from "./StylusPad";
import {
  missingRequiredCategory,
  selectedTagIds,
  passesNoneChoices,
  type TagSelection,
} from "./TagPickers";
import { useListColumns } from "./useListColumns";
import { AreaDivider, collapsedButtonSlots, useAreaHeight } from "./AreaDivider";
import { AddAreaTags } from "./AddAreaTags";
import { AcceptBulkButton, CancelBulkButton } from "./MultiSelectButtons";
import { useLifetimeLine } from "./useLifetimeLine";
import { useMultiSelect } from "./useMultiSelect";
import { useNewNoteRules } from "./useNewNoteRules";
import { editorMenus } from "./editorMenus";
import { HeldEditors, LongEditors } from "./LongEditors";
import { LongNoteTagsArea, useLongNoteTags } from "./useLongNoteTags";
import { NoteList } from "./NoteList";
import { PinnedNotes, PinnedSlot, usePinnedPlaces } from "./PinnedNotes";
import { SideColumns } from "./SideColumns";
import { useSimilarNotes } from "./useSimilarNotes";
import { specialPills } from "./specialPills";
import { useListChanges } from "./useListChanges";
import { useNotesList } from "./useNotesList";
import { NoticeToasts, useNotice } from "./useNotice";
import { type NoteItemContext, type NoteListView } from "./NoteItem";
import { BulkSelectButtons, FilterControls, FilterRow, ListLifetimeButtons } from "./FilterRow";
import { useLongFormEditors, type EditorTagRules } from "./useLongFormEditors";
import { IconButton } from "./NoteParts";
import {
  LONG_FORM_TITLE_FIRST,
  OFFLINE_HINT,
  matchesSearch,
  noteOwner,
  selectionFor,
  sharedNoteProblem,
  noteMoveOf,
  noteMoveQuestion,
} from "./notesPageHelpers";
import "./NotesPage.css";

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
  /** Tag changes for the notes selected in edit-order mode started or stopped waiting to be accepted; the app blocks the tabs and Settings meanwhile, as during an edit. */
  onBulkChange: (pending: boolean) => void;
  /** Whether there's unsaved work on the page (an edit, a long note, a title being written), which hides "Reload". */
  onUnsavedChange: (unsaved: boolean) => void;
  /** Whether the header's Undo button is greyed out: while a note or long note is open, or notes are selected. */
  onUndoBlockedChange: (blocked: boolean) => void;
  /** Whether the note being edited can't be saved by using another control (no title, or saving). */
  onEditLockChange: (locked: boolean) => void;
  /** A message from syncing offline changes, shown like the page's own notices. */
  syncNotice?: { text: string; error?: boolean; sticky?: boolean; key: number };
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
  alongside?: AlongsideTabs;
  /** Set here, for Back and Forward over "Open tab alongside": what the editors do as side by side goes off or comes on. */
  layoutControl?: RefObject<LayoutControl | undefined>;
  /**
   * A long note's "View complete hierarchy", once its editor has been finished: a temporary tab with the note and
   * everything under it, in hierarchy (see temporaryTabs.ts). Side by side, in `column` (the editor's).
   */
  onViewHierarchy: (note: Note, column: number | undefined) => void;
  /**
   * A long note's "View complete hierarchy alongside" (one tab, `column` undefined: side by side comes on, the
   * editor in the first column and the temporary tab in the second) or "… in adjacent column" (side by side: the
   * temporary tab goes in `column`, next to the editor's). The editor stays open.
   */
  onViewHierarchyBeside: (note: Note, column: number | undefined) => void;
}

/** "Open tab alongside": the tabs it lists, and opening one beside the editor. */
export interface AlongsideTabs {
  tabEntries: TabEntry[];
  onOpen: (tabId: number | undefined) => void;
}

/** What the long editors do when Back or Forward goes over "Open tab alongside" (see useLongFormEditors). */
export interface LayoutControl {
  /** Back to one tab: every editor but note `noteId`'s is finished, that one goes back to one tab, then `leave` turns side by side off. */
  toOneTab: (noteId: number | undefined, leave: () => void) => Promise<void>;
  /** Forward to side by side: the one-tab editor goes into the Active column. */
  toSide: () => void;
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
  onViewHierarchyBeside,
}: Props) {
  const {
    notes,
    categories,
    userCategories,
    tabs,
    onNoteAdded,
    onNoteUpdated,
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
  /** The list's columns, and its pages when they don't hold every note. */
  const listColumns = useListColumns(listRef, columns, sideBySide === undefined && !whiteboardTab);
  const inputRef = useRef<HTMLInputElement>(null);
  const padRef = useRef<StylusPadHandle>(null);
  const [title, setTitle] = useState("");
  /** The tags chosen while editing a note (the new-note choices are kept separately and come back afterwards). */
  const [editSelection, setEditSelection] = useState<TagSelection>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  /** A short message over the bottom of the list, e.g. when a new note is hidden by the filters. */
  const notices = useNotice();
  const { setNotice } = notices;
  /** The note whose archive / reinstate / bin button is being handled. */
  const [busyNoteId, setBusyNoteId] = useState<number>();
  /** Edit-order mode: notes get grips for dragging. Not remembered; never on "All". */
  const [ordering, setOrdering] = useState(false);

  /** The Parent pop-up is open (for the note being added or edited, or the selected notes). */
  const [choosingParent, setChoosingParent] = useState(false);
  /** Selecting notes in edit-order mode (one tab), to change their tags together. */
  const multiSelect = useMultiSelect({ choosingParent, saving, setSaving, setSaveError, setNotice, onBulkChange });
  const { bulk, bulkSelecting, bulkTagging, bulkChanged, startBulk, stopBulk, clearBulk, toggleBulkNote, selectBulkNotes } = multiSelect;
  /** Whether the new-note canvas has writing on it, so notes can't be selected over an unsaved note. */
  const [padInked, setPadInked] = useState(false);
  /** While a handwritten note is being edited: its writing has been changed (written on, rubbed out or cleared). */
  const editInkChanged = useRef(false);

  /** What the long editors need from further down the page, read when they act (not while drawing). */
  const editorTagRules = useRef<EditorTagRules>({ constraints: new Map(), userCategories: [] });
  const longForm = useLongFormEditors({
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
  const {
    editors,
    oneTabEditor,
    parentEditor,
    longFormId,
    addBlocked,
    isHeld,
    openLongForm,
    createLongForm,
    finishThenAfterwards,
    finishAllThen,
    carryAlongside,
    openInNewColumn,
    backToOneTab,
    toggleParent,
  } = longForm;

  if (layoutControl) layoutControl.current = { toOneTab: backToOneTab, toSide: carryAlongside };

  /** The pinned notes showing, and where. */
  const pinned = usePinnedPlaces({ sideBySide, selectedTab });
  const { pinnedNoteId, pinnedOpen } = pinned;

  /** The add/edit area's categories shown as dropdowns rather than pills, for this tab (remembered on this device). */
  // A temporary tab shows the categories as "All" does.
  const [collapsedCategories, setCollapsedCategories] = useCollapsedCategories(isTemporaryTabId(selectedTab?.id) ? undefined : selectedTab?.id);

  /** "Tags for this Long note" mode, in the add area. */
  const longTags = useLongNoteTags({
    sideBySide,
    editors,
    oneTabEditor,
    isHeld,
    pinnedNoteId,
    draft: title.trim() !== "" || padInked,
    blocked: editingNote !== undefined || bulkSelecting,
    collapsed: collapsedCategories,
    onCollapsedChange: setCollapsedCategories,
  });
  const { tagsMode, tagsTargetKey, setAddingRegular } = longTags;

  const unsaved = editingNote !== undefined || editors.length > 0 || pinnedOpen || bulkSelecting || title.trim() !== "" || padInked;
  const onUnsavedChangeRef = useRef(onUnsavedChange);
  onUnsavedChangeRef.current = onUnsavedChange;
  useEffect(() => onUnsavedChangeRef.current(unsaved), [unsaved]);
  useEffect(() => () => onUnsavedChangeRef.current(false), []);
  const undoBlocked = editingNote !== undefined || editors.length > 0 || pinnedOpen || bulkSelecting;
  const onUndoBlockedChangeRef = useRef(onUndoBlockedChange);
  onUndoBlockedChangeRef.current = onUndoBlockedChange;
  useEffect(() => onUndoBlockedChangeRef.current(undoBlocked), [undoBlocked]);
  useEffect(() => () => onUndoBlockedChangeRef.current(false), []);

  /** The kind of pointer that last touched the new-note controls, for browsers whose clicks don't say. */
  const lastPointerType = useRef("");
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
    // Not with a handwritten long note open, nor with notes selected.
    resizeDisabled: handwrittenLongForm || bulkSelecting,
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

  /**
   * The canvas is shown in stylus mode, and when editing a handwritten note whatever the mode. Neither
   * it nor the title box shows while notes are selected (edit-order mode).
   */
  const showCanvas = !bulkSelecting && (editingNote ? editingNote.titleImage !== undefined : stylusMode);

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
   * fit under the core buttons, dropping the lowest priority first as it gets shorter. With notes selected (edit-order
   * mode), Accept and Cancel are the core buttons, and there are no extras.
   */
  const extraButtons = (
    // While a long note is open, Clear (back to its tags) comes first, so it's always there.
    tagsTargetKey !== undefined ? (["clear", "mic", "long", "due", "order"] as const) : (["mic", "long", "clear", "due", "order"] as const)
  ).filter((button) => {
    // Showing a long note's tags, the button columns are left empty.
    if (tagsMode) return false;
    switch (button) {
      case "mic":
        return voice.supported && !bulkSelecting && !showCanvas;
      case "long":
        return !bulkSelecting;
      case "due":
        return !bulkSelecting && editingNote?.shared === undefined;
      case "clear":
        // Empties the title box. With the canvas, Clear is a core button instead (and while editing, Cancel is).
        return !bulkSelecting && !showCanvas && !editingNote;
      case "order":
        // Side by side only (one tab has the filter row's button).
        return sideBySide !== undefined && !bulkSelecting;
    }
  });
  const coreButtonCount = bulkTagging ? (bulkChanged ? 2 : 1) : 1 + (editingNote ? 1 : 0) + (showCanvas ? 1 : 0);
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
  // Losing the button (the area made too short for it), selecting notes or changing tab cancels listening, taking its words out of the box.
  useEffect(() => {
    if (!micShown) cancelVoice();
  }, [micShown, cancelVoice]);
  useEffect(() => cancelVoice(), [selectedTab?.id, cancelVoice]);
  // An edit starting or ending sets the box itself; going offline keeps the words heard so far.
  useEffect(() => finishVoice(), [editingNote?.id, finishVoice]);
  useEffect(() => {
    if (offline) finishVoice();
  }, [offline, finishVoice]);
  /** The Lifetime line that editing a note and the selected notes' pills offer, when the notebook has custom Active states. */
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

  /** What the page lists: the tab's notes, narrowed by the filter row and the search. */
  const list = useNotesList({ selectedTab, whiteboardTab, sideBySide, search, onSearchChange, listRef, listColumns });
  const {
    searchOn,
    searchText,
    setSearchText,
    toggleSearch,
    searchWords,
    now,
    extraSelection,
    setExtraSelection,
    sideCollapsed,
    toggleSideCollapsed,
    tickLongForm,
    tickOnlyLongForm,
    toggleCollapsed,
    scrollToTop,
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
  } = list;

  /** Similar notes while typing, on a tab that has it turned on. */
  const similar = useSimilarNotes({
    selectedTab,
    title,
    blocked: editingNote !== undefined || bulkSelecting || showCanvas || tagsMode,
    propertyContext,
  });

  /** What the list's buttons change: notes' Lifetimes and due dates. */
  const listChanges = useListChanges({ visibleNotes, busyNoteId, setBusyNoteId, setNotice });
  const { changeLifetime, confirmResetNew, setConfirmResetNew, resettingNew, resetNew, listDueNote, setListDueNote, setListDueDate } = listChanges;

  /** The whiteboard's notes, text labels and rectangles, when the tab is one. */
  const board = useWhiteboardTab({ whiteboardTab, visibleNotes, setNotice });
  /** Saving notes' new places, and moving them to other tabs. */
  const order = useNoteOrder({ visibleNotes, sortCategory, setNotice });
  /** The latest, for when a note saved in the background has been saved (see `afterBackgroundSave`). */
  const orderRef = useRef(order);
  orderRef.current = order;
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

  /** What new notes start with and must have: their tags (from the tab and its filters) and their parent. */
  const { constraints, newNoteConstraints, newNoteExcluded, tabTags, tabParentTree, newParent, setNewParentChoice, hasPossibleParents, newNoteOwner } =
    useNewNoteRules({ selectedTabId: selectedTab?.id, tagSelection, allFilters, excludedTagIds, longFormTicks, tabParents, parentEditor });
  editorTagRules.current = { constraints, userCategories };

  /** The next note added goes at the top of the tab: set by Ctrl+Enter or a long press on Add. */
  const addAtTop = useRef(false);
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

  /** An edit that would move the note to someone else's notebook, or take it back, waiting for the user to confirm. */
  const [confirmMove, setConfirmMove] = useState<{ selection: TagSelection; message: string; details: string }>();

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
        // A typed note is saved in the background: it shows straight away, and the next one can be written while
        // it's sent. (Handwriting waits for the server, so a refused note's writing isn't lost.)
        const note = await offlineApi.addNote(
          {
            ...noteTitle,
            tagIds,
            ...(parentId !== undefined && { parentId }),
            ...dueRequest(dueDate),
          },
          { background: !showCanvas },
        );
        // Still being sent (a temporary id), online: it's offered for Undo, and one added at the top keeps its place, once saved.
        const inBackground = note.id < 0 && !isOffline();
        if (inBackground) void afterBackgroundSave(note.id, atTop);
        else offerUndo(note);
        // The due date doesn't carry over to the next note (unlike the tags).
        setDueDate(undefined);
        // A note added offline (a temporary id) can't be ordered yet.
        if (atTop && (note.id > 0 || inBackground)) {
          scrollToTop.current = true;
          order.addToTopOfTab(note, !inBackground);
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
        } else if (atTop && note.id < 0 && !inBackground) {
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

  /**
   * A note just added, still being saved in the background (`tempId`): once saved, adding it can be undone (unless
   * something newer is offered by then), and one added at the top has the order saved with its real id. If the server
   * refuses it, the sync's notice says so.
   */
  async function afterBackgroundSave(tempId: number, atTop: boolean) {
    const addedAt = Date.now();
    const saved = await whenSaved(tempId);
    if (!saved) return;
    offerLateUndo(saved, addedAt);
    if (atTop) orderRef.current.saveAddedAtTop(tempId, saved);
  }

  /** No new note is being written, so notes can be selected. */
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
      // A long note's Edit button is a link that becomes a plain button while it's greyed out, then a new link:
      // the one to click is then found again, in the same note's row.
      const row = control.closest("[data-note-id]");
      const label = control.getAttribute("aria-label");
      const controlNow = () =>
        control.isConnected || !row || !label
          ? control
          : [...row.querySelectorAll<HTMLElement>("[data-saves-edit] button, [data-saves-edit] a")].find((other) => other.getAttribute("aria-label") === label);
      void saveEditRef.current().then((saved) => {
        if (!saved) return;
        // The control is greyed out (disabled or aria-disabled) while the edit is being saved, and its click does
        // nothing until the page has redrawn with the edit finished, which can take a few frames (e.g.
        // while the header's Undo button appears): wait for that, then click it.
        const replay = (framesLeft: number) =>
          requestAnimationFrame(() => {
            const target = controlNow();
            if (!target || target.matches(":disabled, [aria-disabled='true']")) {
              if (framesLeft > 0) replay(framesLeft - 1);
              return;
            }
            if (!target.isConnected) return;
            replayingClick.current = true;
            try {
              target.click();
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

  // A whiteboard has no edit-order mode.
  useEffect(() => {
    if (whiteboardTab) setOrdering(false);
  }, [whiteboardTab]);

  // Note ordering needs the server: edit-order mode ends if the connection drops (once tag changes waiting to be
  // accepted have been accepted or cancelled: Accept waits for the connection).
  useEffect(() => {
    if (offline && !bulkChanged) setOrdering(false);
  }, [offline, bulkChanged]);

  // Messages from syncing offline changes show like the page's own.
  useEffect(() => {
    if (syncNotice) setNotice({ text: syncNotice.text, error: syncNotice.error, sticky: syncNotice.sticky });
  }, [syncNotice, setNotice]);

  /** Notes can be selected in edit-order mode on one tab (side by side, edit-order mode is only for ordering). */
  const selectable = ordering && !sideBySide && !whiteboardTab;
  useEffect(() => {
    if (selectable) startBulk();
    else stopBulk();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only when notes become selectable or stop being.
  }, [selectable]);

  // Switching tab unselects the notes (the tabs are blocked once a pill has been clicked).
  useEffect(() => {
    clearBulk();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only on switching tab.
  }, [selectedTab?.id]);

  /**
   * Selects or unselects a note, or (`noteIds`) selects exactly these. Not while a new note is being written: the add
   * area would swap it for the selected notes' pills.
   */
  function selectNotes(change: { noteId: number } | { noteIds: number[] }) {
    const selecting = "noteId" in change || change.noteIds.length > 0;
    if (!bulkSelecting && selecting && !titleEmpty) {
      setNotice({ text: "Add or clear the new note first.", error: true });
      return;
    }
    if ("noteId" in change) toggleBulkNote(change.noteId);
    else selectBulkNotes(change.noteIds);
  }

  /**
   * "Add a regular note": the add area goes back to adding regular notes, starting with the long note's own
   * tags (its tags stay as they are in its editor, for when the area goes back to them).
   */
  function startRegularNote() {
    const current = longTags.currentTags();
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

  const editBlocked = blocked || oneTabEditor !== undefined || bulkSelecting;
  /** The tabs-like controls (filter row, expand/collapse) are held still during an edit or while notes are selected. */
  const rowBlocked = blocked || bulkSelecting;
  const rowHint = bulkSelecting ? "Finish selecting notes first" : "Finish or cancel the edit first";
  /** Side by side: why edit-order mode can't be turned on now (it can always be turned off). Shared by the "…" menu's item and the new-note area's button. */
  const sideOrderBlocked = offline ? OFFLINE_HINT : editBlocked ? rowHint : editors.length > 0 ? "Finish the long notes first" : undefined;

  /** The edit-order button, in the filter row (side by side, it's "Reorder notes" in the last column's "…" menu and, where there's room, the new-note area instead). */
  const orderButton = whiteboardTab ? undefined : (
    <IconButton
      icon={ordering ? faFinishOrdering : faArrowDownWideShort}
      wide={ordering}
      primary={ordering}
      label={
        ordering
          ? bulkChanged
            ? "Accept or cancel the tag changes first"
            : "Finish ordering"
          : offline
            ? OFFLINE_HINT
            : editBlocked
              ? rowHint
              : "Edit order and select notes"
      }
      savesEdit
      disabled={ordering ? bulkChanged || saving : editBlocked || offline}
      onClick={() => setOrdering(!ordering)}
    />
  );

  const pillsFor = specialPills({
    notes,
    sideBySide: sideBySide !== undefined,
    editors,
    parentEditor,
    isHeld,
    toggleParent,
    openLongForm,
    newParent,
    setNewParentChoice,
    tabParentTree,
    longFormOptions,
    tickOnlyLongForm,
    propertyContext,
    // While notes can be selected, a tap on a row selects it.
    selecting: bulk !== undefined,
    ordering,
    editing: editingNote !== undefined,
    blocked,
    rowBlocked,
    busy: saving || busyNoteId !== undefined,
  });

  /** What the long editors' "…" menus offer. */
  const menus = editorMenus({
    notes,
    tabs,
    selectedTabId: selectedTab?.id,
    alongside,
    carryAlongside,
    finishThenAfterwards,
    finishThen: longForm.finishThen,
    editors,
    changeLifetime,
    sideBySide,
    onViewHierarchyBeside,
  });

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
    pillsFor,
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
    toggleBulkNote: (noteId) => selectNotes({ noteId }),
  };

  return (
    <div
      className={fullTagList ? "notes-page full-tag-list" : "notes-page"}
      ref={notesPageRef}
      style={{ "--add-area-height": `${areaHeight}px` } as CSSProperties}
    >
      <HeldEditors longForm={longForm} />
      {/* Always shown: even a tab that filters on every category has the search and edit-order buttons. */}
      {/* The left tab strip (if any tabs are set to "Left") beside the filter row and the list. */}
      {sideBySide ? (
        <SideColumns
          sideBySide={sideBySide}
          listing={list}
          order={order}
          reorder={columnReorder}
          ctx={noteItemContext}
          longForm={longForm}
          pinned={pinned}
          longTags={longTags}
          tabsBlocked={tabsBlocked}
          scrollToTop={scrollToTop}
          ordering={ordering}
          orderBlocked={sideOrderBlocked}
          onToggleOrder={() => setOrdering(!ordering)}
          setNotice={setNotice}
        />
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
            <PinnedSlot host={pinned.pinnedHost(pinnedNoteId)} />
          ) : (
            <>
          {/* Yellow while any of its dropdowns has something ticked, or a search is typed, so it's clear the tab's list is narrowed. */}
          <FilterRow filtering={rowFiltering || searchWords.length > 0} end={orderButton} tabKey={selectedTab?.id ?? "all"}>
            {ordering ? (
              // Edit-order mode: the filters stay as they are (hidden). In their place, "All" and "None", which select
              // every listed note or none, and buttons that change the Lifetime of the listed notes (or the selected ones).
              <>
                {bulk && (
                  <BulkSelectButtons
                    fixed={bulkChanged}
                    onSelectAll={() => selectNotes({ noteIds: visibleNotes.map((note) => note.id) })}
                    onSelectNone={() => selectNotes({ noteIds: [] })}
                  />
                )}
                <ListLifetimeButtons
                  waiting={bulkTagging ? listChanges.listedWaiting.filter((id) => bulkTagging.noteIds.includes(id)) : listChanges.listedWaiting}
                  archived={bulkTagging ? listChanges.listedArchived.filter((id) => bulkTagging.noteIds.includes(id)) : listChanges.listedArchived}
                  anyArchived={listChanges.anyListedArchived}
                  selected={bulkTagging !== undefined}
                  // Not while tag changes wait to be accepted, as the list would change under them.
                  disabled={listChanges.listLifetimeBusy || drag !== undefined || bulkChanged || saving}
                  onChange={(action, noteIds) => {
                    void listChanges.changeListedLifetimes(action, noteIds);
                    clearBulk();
                  }}
                />
              </>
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
            <NoteList
              listRef={listRef}
              columns={listColumns}
              rows={rows}
              dropChoice={oneTabChoice}
              list={oneTabList}
              ctx={noteItemContext}
              empty={visibleNotes.length === 0}
              emptyText={
                searchWords.length > 0
                  ? "No notes match the search."
                  : properties.length > 0
                    ? "No notes match the Properties filter."
                    : longFormTicks.length > 0
                      ? "No notes match the Long filter."
                      : allFilters.length > 0 || noneFilters.length > 0
                        ? "No notes in this tab yet."
                        : "No notes yet. Add your first one below."
              }
            />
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

      <NoticeToasts notices={notices} />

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
          parentId={bulkTagging ? multiSelect.bulkParent?.parentId : editingNote ? editParent : newParent}
          childId={editingNote?.id}
          childIds={bulkTagging?.noteIds}
          owner={bulkTagging ? undefined : editingNote ? noteOwner(editingNote) : newNoteOwner}
          // A new note on a tab with parent notes must go inside one of them, so it shows in the tab.
          within={editingNote || parentEditor ? undefined : tabParentTree}
          onSet={(parentId) => {
            if (bulkTagging) multiSelect.changeBulkParent(parentId);
            else if (editingNote) setEditParent(parentId);
            else setNewParentChoice(parentId ?? null);
            setChoosingParent(false);
          }}
          // Set & Save (adding or editing a regular note, not for selected notes): sets it, then saves the note as Add or Update would (once it has a title).
          onSetAndSave={
            bulkTagging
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

      <LongEditors
        longForm={longForm}
        sideBySide={sideBySide}
        menus={menus}
        tabTags={tabTags}
        newParent={newParent}
        tabName={selectedTab?.name}
        bottom={areaHeight}
        longTags={longTags}
        onViewHierarchy={onViewHierarchy}
        setNotice={setNotice}
      />

      <PinnedNotes
        pinned={pinned}
        sideBySide={sideBySide}
        menus={menus}
        longTags={longTags}
        finishAllThen={finishAllThen}
        onViewHierarchy={onViewHierarchy}
        setNotice={setNotice}
      />

      <AreaDivider area={area} overEditor={oneTabEditor !== undefined} />

      {similar.rows.length > 0 && similar.tab && (
        // Just above the add area, over the bottom of the list.
        <div className="similar-notes-anchor">
          <SimilarNotesPanel
            rows={similar.rows}
            categories={categories}
            tabName={similar.tab.name}
            choices={similar.choices}
            onChoicesChange={(choices) => {
              similar.setChoices(choices);
              backToTyping();
            }}
            onEdit={startEdit}
            onEditIntoTab={startEditIntoTab}
            onHide={() => {
              similar.hide();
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
            <LongNoteTagsArea longTags={longTags} onAddRegular={startRegularNote} />
          ) : (
          <div className="new-note-row">
            {/* The dropdowns or pills sit under the title, using the space beside the buttons. */}
            <div className="new-note-main">
            {bulkTagging ? null : showCanvas ? (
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
              showParent={!parentEditor || bulkSelecting}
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
              {/* With notes selected (edit-order mode): Accept appears (above Cancel) once a pill has been clicked. */}
              {bulkTagging && bulkChanged && <AcceptBulkButton saving={saving} onAccept={() => void multiSelect.acceptBulk()} />}
              {bulkTagging && <CancelBulkButton saving={saving} onCancel={clearBulk} />}
              {!bulkTagging && (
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
