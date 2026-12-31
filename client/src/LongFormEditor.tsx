import { forgetUndoFor, offerUndo } from "./undo";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type CompositionEvent as ReactCompositionEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
  type RefObject,
  type SyntheticEvent,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { noteColour } from "./colours";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faBullseye,
  faCheck,
  faChevronLeft,
  faChevronRight,
  faCircleCheck,
  faEllipsis,
  faUpRightAndDownLeftFromCenter,
  faDeleteLeft,
  faEraser,
  faHighlighter,
  faPen,
  faPrint,
  faScissors,
  faShareFromSquare,
  faSitemap,
  faBoxArchive,
  faHourglass,
  faLock,
  faLockOpen,
  faSpinner,
  faTableColumns,
  faX,
} from "@fortawesome/free-solid-svg-icons";
import { faAlarmClock, faCopy } from "@fortawesome/free-regular-svg-icons";
import {
  appendOnNewLine,
  DETAILS_TEXT_MAX_LENGTH,
  detailsPagesOf,
  lifetimeOf,
  LIFETIME_WAITING,
  LIFETIME_BIN,
  MAX_DETAILS_PAGES,
  NOTE_CHANGED_ELSEWHERE,
  TITLE_MAX_LENGTH,
  withoutMarkers,
  validateTitle,
  type Category,
  type Note,
  type NoteDetails,
  type Template,
  type TextEdit,
  detailsForTextBox,
  detailsFromTextBox,
  TICKED_IN_TEXT_BOX,
  IMAGE_FILLER,
  MAX_IMAGES_PER_NOTE,
  caretOutsideImages,
  imageDeleteEdit,
  imageIdsOf,
  imageBlockText,
  imageBlocksOf,
  type ImageBlock,
  imageRepairEdit,
  imageSafeEdit,
  sortedTemplates,
  templateInsertText,
  templateMenuLine,
  templateRepairEdit,
  templateSafeEdit,
  templateTriggerAt,
  TEMPLATE_PICK_LINE,
  savedOffsetOf,
  withImageFillers,
  suggestedLongNoteTitle,
  tickboxSpacing,
  tickboxToggle,
} from "@nwsnotes/shared";
import { AlongsideDialog, type AlongsideChoice } from "./AlongsideDialog";
import { ApiError, api } from "./api";
import { isLiveConnected } from "./live";
import { useEditorLock } from "./editorLock";
import { checkServer, flush as sendOutbox, goOffline, isOffline, isWaiting, lastOnlineAt, offlineApi, onOfflineCopied, onWoken, useOfflineState } from "./offline";
import { ConfirmDialog } from "./ConfirmDialog";
import { creatorTagLock, noteMoveOf, noteMoveQuestion } from "./notesPageHelpers";
import { DueDateDialog, dueOf, dueRequest, dueTitle, sameDue, withoutWaitNow, type Due } from "./DueDateDialog";
import { ParentDialog, ParentPill } from "./ParentDialog";
import { NewNoteTitleDialog, PageTargetDialog, pageTargets, TextTargetDialog, textTargets } from "./ExtractPageDialogs";
import { DetailsTargets, FormattedText } from "./FormattedText";
import { flashIgnoredTap } from "./ignoredTap";
import { StylusPad, type StylusPadHandle } from "./StylusPad";
import { BLACK_PEN, HIGHLIGHTER_COLOURS, PEN_WIDTHS, useHighlighterColour, usePenColour, usePenWidth } from "./stylusMode";
import { PenColourDialog } from "./PenColourDialog";
import { usePrintView } from "./PrintView";
import { makeImage, readPastedImage, type ImageCrop } from "./images";
import { ImageDialog } from "./ImageDialog";
import { MixedTagPicker, SHARED_CATEGORY_LOCK, selectedTagIds, type TagSelection } from "./TagPickers";
import { useWarnBeforeLeaving } from "./unsavedWork";
import { useTemplates } from "./templatesContext";

/** Details and tag changes are sent at most this often (and once this long after the first change). */
const SAVE_DELAY_MS = 30_000;

interface Props {
  /** The long note being edited, or undefined when creating a new one. */
  note: Note | undefined;
  /** Every note the user can see, for the Parent pill and pop-up. */
  notes: Note[];
  /** The shared note order, for the Parent pop-up's list. */
  noteOrder: number[];
  /** The note's parent to start with: its own when editing, or the one new notes would get. */
  initialParentId: number | undefined;
  /** User categories (no Lifetime dropdown). */
  categories: Category[];
  stylusMode: boolean;
  /** Height of the add-note area below, which the editor leaves uncovered (one-tab mode). */
  bottom: number;
  /** Side by side: the editor fills its column (covering its header) instead of the whole screen above the add area. */
  inColumn?: boolean;
  /**
   * A pseudo-tab's note (see `Tab.noteId`): the editor fills the space it's put in, where the list of notes
   * would be, leaving the tabs (or the column's tab dropdown) uncovered. It has no Finish button, and
   * Ctrl+Enter does nothing; it's saved when something else is chosen (see PinnedNote). Only for an existing note.
   */
  pinned?: boolean;
  /**
   * While the add area is showing this note's tags ("Tags for this Long note", see Specs/long-form.md):
   * where they're drawn (`host`, in the add area), which categories show as dropdowns there, and `current`,
   * set to read the note's tags as they are now (a regular note added from there starts with them).
   */
  tagsPanel?: TagsPanel;
  /**
   * Side by side: whether a shown column is before and after this editor's (a gutter in the page's colour
   * separates it from that column's editor), and whether its column is the Active one (a bar across its top).
   */
  columnPlace?: { before: boolean; after: boolean; active: boolean };
  /** Side by side: its column is hidden (the window or screen turned), but the editor is kept as it is, unseen. */
  held?: boolean;
  /** Side by side: the column it covers, from 0 (it's placed over the columns). */
  column?: number;
  /**
   * Side by side: the button in the bottom row that makes this note the parent of new regular notes
   * (`selected`), or not. `hint` is why it can't be pressed just now (a new note before its title is accepted).
   */
  parentButton?: { selected: boolean; hint?: string; onToggle: () => void };
  /** Side by side: a click or focus anywhere in the editor (its column becomes Active, and it the parent). */
  onInteract?: (event: SyntheticEvent) => void;
  /** Reloads the notes from the server (resolves once they're in `notes`), for taking over a note from another window. */
  onReload: () => Promise<void>;
  /** Something to tell the user, as a notice on the notes page. */
  onNotice: (text: string) => void;
  /** A version of the note was saved (`created` the first time). */
  onSaved: (note: Note, created: boolean) => void;
  /** Another note was changed by moving a page out of this one: a new note (`created`), or the note the page was added to. */
  onOtherNoteSaved: (note: Note, created: boolean) => void;
  /** The editor closes; `deleted` when Cancel deleted the new note. */
  onFinish: (deleted?: boolean) => void;
  /**
   * The server can't be reached. Cancel then only works for a note created offline (it's simply
   * forgotten); deleting one that's already on the server has to wait for the connection.
   */
  offline: boolean;
  /**
   * The note can only be read here, not changed (see Specs/long-form.md, "Opening a long note"): the app is
   * offline ("offline"), or the note's offline changes haven't been sent yet ("waiting"), or the server's
   * version couldn't be fetched (`error`). Like an editor locked by another window, but it doesn't claim the
   * note, and says why instead of offering to take it over.
   */
  readOnly?: ReadOnly;
  /** Typed details take the focus when the editor opens (a note just converted to a long note). */
  startInDetails?: boolean;
  /**
   * The tags the selected tab (and its additional filters) fix to one value: category id -> tag id.
   * A new note starts with these. Empty under "All", or a tab with no one-tag filters.
   */
  tabTags: ReadonlyMap<number, number>;
  /**
   * The name of the tab the editor was opened from ("All" for the built-in tab). A new note in stylus mode
   * starts with a suggested title from it, "<tab> YYYYMMDD HH:mm", selected so typing replaces it.
   */
  tabName?: string;
  onSessionExpired: () => void;
  /**
   * Set to the editor's Finish, for finishing it from outside (starting another long note). It
   * resolves to whether the editor closed: it stays open after a refused save, for the user to choose.
   */
  finishRef?: RefObject<((close?: boolean) => Promise<boolean>) | undefined>;
  /**
   * One-tab mode, on a window wide enough for side by side: the bottom row's "Open tab alongside" button
   * (`fa-table-columns`), whose dialog lists `choices`, starting on `initial`. `hint` is why it can't be
   * pressed just now (a new note before its title is accepted). See Specs/long-form.md, "Opening a tab alongside".
   */
  alongside?: { choices: AlongsideChoice[]; initial: number | undefined; hint?: string; onOpen: (tabId: number | undefined) => void };
  /**
   * Side by side: the "…" menu's "Expand this note across all columns", which leaves side by side with this
   * editor open in one tab. `hint` is why it can't be chosen just now (a new note before its title is accepted).
   */
  expand?: { hint?: string; onExpand: () => void };
  /**
   * The "…" menu's "View complete hierarchy": the editor is finished (as Finish does; a pinned note's is just
   * left), then a temporary tab lists the note and everything under it, in hierarchy. `hint` is why it can't be
   * chosen just now (a new note before its title is accepted, or a note in the Bin). See Specs/tabs.md, "Temporary tabs".
   * `beside`, where there's room for another column: a second option, `beside.label` ("View complete hierarchy
   * alongside" in one tab, "… in adjacent column" side by side), which leaves this editor open and shows the
   * temporary tab in a column next to it.
   */
  hierarchy?: { hint?: string; onView: () => void; beside?: { label: string; onView: () => void } };
  /**
   * The "…" menu's "Set Waiting and Finish" (`waiting`: a New or Active note) and "Archive and Finish" (`archive`:
   * New, Active or Waiting): the editor is finished (as Finish does), then the note's Lifetime changes. `hint` is
   * why they can't be chosen just now (a new note before its title is accepted). Not on a pinned note's tab, which
   * has no Finish.
   */
  lifetime?: { waiting: boolean; archive: boolean; hint?: string; onChoose: (lifetime: "Waiting" | "Archived") => void };
}

/** The editor proper's props: `LongFormEditor`'s, and what the wrapper gives it. */
interface BodyProps extends Props {
  /**
   * Offline for 5 minutes with typed details locked in stylus mode (see "Offline for 5 minutes"): the editor
   * opens again on `shown`, the version it showed, read only, rather than closing; back online, it's fetched again.
   */
  onOfflineReadOnly?: (shown: Note) => void;
}

/** See the `tagsPanel` prop. */
export interface TagsPanel {
  host: HTMLElement;
  collapsed: number[];
  onCollapsedChange: (categoryIds: number[]) => void;
  current: MutableRefObject<(() => TagSelection) | undefined>;
}

/** Why an editor can only be read: see the `readOnly` prop. */
export type ReadOnly = { reason: "offline" } | { reason: "waiting" } | { reason: "error"; error: string };

/**
 * An editor of a note already on the server closes by itself after this long offline, if nothing has been
 * written in it since the connection went (see Specs/long-form.md, "Offline for 5 minutes").
 */
export const OFFLINE_CLOSE_MS = 5 * 60_000;
/** How often an open editor checks whether it has been offline for that long. */
const OFFLINE_CHECK_MS = 15_000;
/** How often an open editor asks the server whether it's there, while the app thinks it's online. */
const SERVER_CHECK_MS = 60_000;

const PAGE_LIMIT_HINT = `${MAX_DETAILS_PAGES} pages is the most a note can have`;

/** Space between the pages in an exported image, in canvas pixels, with a thin grey line across its middle. */
const EXPORT_PAGE_GAP = 32;

/** In stylus mode, finger and palm taps on the editor's bottom-row buttons are ignored (a stylus or mouse works). */
function ignoredTap(stylusMode: boolean, event: ReactMouseEvent): boolean {
  const ignored = stylusMode && (event.nativeEvent as Partial<PointerEvent>).pointerType === "touch";
  if (ignored) flashIgnoredTap(event.currentTarget);
  return ignored;
}

/** One page of handwritten details: a key for its canvas, and the saved image it starts from (if any). */
interface DetailsPage {
  key: number;
  image?: string;
}

let nextPageKey = 1;

/**
 * The note's tags as dropdown selections. A new note starts with the tags the selected tab fixes
 * (`tabTags`), as if they'd been chosen by hand.
 */
function selectionFor(note: Note | undefined, categories: Category[], tabTags: ReadonlyMap<number, number>): TagSelection {
  if (!note) {
    return Object.fromEntries(
      categories.flatMap((category) => {
        const tagId = tabTags.get(category.id);
        return tagId !== undefined && category.tags.some((tag) => tag.id === tagId) ? [[category.id, [tagId]]] : [];
      }),
    );
  }
  return Object.fromEntries(
    categories.map((category) => [category.id, category.tags.filter((tag) => note.tagIds.includes(tag.id)).map((tag) => tag.id)]),
  );
}

/** The formatting the details can use, shown under the first line of the empty text box's placeholder. */
const FORMATTING_HELP = [
  "",
  "Formatting:",
  "*text* for bold",
  "_text_ for underline",
  "/text/ for italic",
  "-text- for strikethrough",
  "#text# for a yellow highlight",
  "@text@ for a red highlight",
  "$text$ for a green highlight",
  "[ ] or [] at the start of a line for a tickbox",
  "--- or === on a line by itself for a separator",
  "",
  "Also:",
  "Ctrl+V to paste an image",
  "<Template at the start of a line to insert a template",
].join("\n");
const DETAILS_PLACEHOLDER = `Details\n${FORMATTING_HELP}`;
/** While the text box is locked, it says what to do first. */
const LOCKED_DETAILS_PLACEHOLDER = `Accept the title to write the details\n${FORMATTING_HELP}`;

/** What opening an existing long note found: the version to show, and whether it can only be read. */
type Opened = { note: Note; readOnly?: ReadOnly } | "deleted" | "expired";

/**
 * Gets an existing long note ready to open (Specs/long-form.md, "Opening a long note"): the server's latest
 * version, fetched now, never this device's copy, which may be out of date. Offline, or while its offline
 * changes are still waiting to be sent, or if it can't be fetched, it's this device's copy, read only.
 */
async function openFresh(note: Note): Promise<Opened> {
  if (isOffline()) return { note, readOnly: { reason: "offline" } };
  if (isWaiting(note.id)) {
    // Its changes are sent first, so the server's version has them.
    await sendOutbox();
    if (isWaiting(note.id)) return { note, readOnly: { reason: isOffline() ? "offline" : "waiting" } };
  }
  try {
    const fresh = await api.getNote(note.id);
    return lifetimeOf(fresh) === LIFETIME_BIN ? "deleted" : { note: fresh };
  } catch (err) {
    if (err instanceof ApiError && err.isUnauthorized) return "expired";
    if (err instanceof ApiError && err.status === 404) return "deleted";
    if (err instanceof ApiError && err.isNetworkError) {
      goOffline();
      return { note, readOnly: { reason: "offline" } };
    }
    return { note, readOnly: { reason: "error", error: `it couldn't be fetched from the server (${err instanceof Error ? err.message : String(err)})` } };
  }
}

/** Side by side: the classes for the editor's gutters beside other columns, and for the Active column's bar. */
function placeClasses(place: Props["columnPlace"]): (string | false)[] {
  return place ? [place.before && "gutter-before", place.after && "gutter-after", place.active && "active-column"] : [];
}

/**
 * Creating or editing a long note. An existing note is first fetched from the server (see `openFresh`), with
 * "Opening…" shown meanwhile, and the editor opens on that version. One that can only be read (offline, say)
 * is fetched again, and opens for editing, once what stopped it has passed: back online, its changes sent.
 * New notes, and notes created offline (not on the server yet), open straight away as they are.
 */
export function LongFormEditor(props: Props) {
  const { note, offline, pinned, inColumn, held, column, bottom, onFinish, onNotice, onSessionExpired, finishRef } = props;
  /** Nothing to fetch: a new note, or one created offline. */
  const local = note === undefined || note.id < 0;
  const [opened, setOpened] = useState<{ note: Note | undefined; readOnly?: ReadOnly; key: number } | "deleted" | undefined>(() =>
    local ? { note, key: 0 } : undefined,
  );
  const { pendingIds } = useOfflineState();
  const readOnly = opened !== undefined && opened !== "deleted" ? opened.readOnly : undefined;
  /** It's being fetched: when the editor opens, and again once a read-only one could be edited. */
  const fetching =
    !local &&
    (opened === undefined ||
      (readOnly !== undefined && readOnly.reason !== "error" && !offline && !pendingIds.has(note.id)));
  const latestNote = useRef(note);
  latestNote.current = note;
  const callbacks = useRef({ onFinish, onNotice, onSessionExpired });
  callbacks.current = { onFinish, onNotice, onSessionExpired };

  useEffect(() => {
    const current = latestNote.current;
    if (!fetching || !current) return;
    let gone = false;
    void openFresh(current).then((result) => {
      if (gone) return;
      if (result === "expired") {
        callbacks.current.onSessionExpired();
      } else if (result === "deleted") {
        callbacks.current.onNotice("That note has been deleted.");
        // A pinned note's editor opens again when it closes, so it says the note is gone instead.
        if (pinned) setOpened("deleted");
        else callbacks.current.onFinish();
      } else {
        setOpened((was) => ({ ...result, key: (was !== undefined && was !== "deleted" ? was.key : 0) + 1 }));
      }
    });
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetching]);

  if (opened === "deleted") {
    return (
      <p className="pinned-note-missing" role="status">
        This note is no longer available. Remove its tab in Settings.
      </p>
    );
  }
  if (opened === undefined) {
    // Nothing to save yet: finishing it (Back, another note, Expand...) just closes it.
    if (finishRef) finishRef.current = async (close = true) => {
      if (close) onFinish();
      return true;
    };
    return (
      <div
        className={["long-form-editor", "lf-opening", inColumn && "in-column", ...placeClasses(props.columnPlace), pinned && "pinned", held && "held"].filter(Boolean).join(" ")}
        aria-hidden={held || undefined}
        data-column={column}
        style={pinned ? undefined : inColumn ? (column === undefined ? undefined : { gridColumn: column + 1 }) : { bottom }}
        role="status"
      >
        Opening the note…
      </div>
    );
  }
  return (
    <LongFormEditorBody
      key={opened.key}
      {...props}
      note={opened.note}
      // An existing note starts in its own parent, as the server has it.
      initialParentId={opened.note ? opened.note.parentId : props.initialParentId}
      readOnly={opened.readOnly}
      // Left offline with typed details locked in stylus mode: it stays open, read only, instead of closing.
      onOfflineReadOnly={(shown) => setOpened((was) => ({ note: shown, readOnly: { reason: "offline" }, key: (was !== undefined && was !== "deleted" ? was.key : 0) + 1 }))}
    />
  );
}

/**
 * Creating or editing a long note: a title, tags, and details (typed, or handwritten in stylus
 * mode). The title and the details are never editable at the same time: accepting the title (which
 * creates the note the first time) unlocks the details; "edit title" locks them again. Details and tag
 * changes are saved at most every 30 seconds, and straight away on Finish or when the app is hidden.
 */
function LongFormEditorBody({
  note,
  notes,
  noteOrder,
  initialParentId,
  categories,
  stylusMode,
  bottom,
  inColumn,
  columnPlace,
  pinned,
  tagsPanel,
  held,
  column,
  parentButton,
  onInteract,
  onReload,
  onNotice,
  onSaved,
  onOtherNoteSaved,
  onFinish,
  offline,
  readOnly,
  startInDetails,
  tabTags,
  tabName,
  onSessionExpired,
  finishRef,
  alongside,
  expand,
  hierarchy,
  lifetime,
  onOfflineReadOnly,
}: BodyProps) {
  const [noteId, setNoteId] = useState(note?.id);
  /** The note as the app has it now (it may have moved to someone else's notebook, or back, since it was opened). */
  const liveNote = (noteId === undefined ? undefined : notes.find((other) => other.id === noteId)) ?? note;
  /** A new note in stylus mode starts with a suggested title (selected once shown, so typing replaces it). */
  const [suggestTitle] = useState(note === undefined && stylusMode && tabName !== undefined);
  const [title, setTitle] = useState(() =>
    note ? (note.titleText ?? "") : suggestTitle ? suggestedLongNoteTitle(tabName ?? "", new Date()) : "",
  );
  /** The title as last saved; updates of the details are sent with it. */
  const savedTitle = useRef(note?.titleText ?? "");
  const [titleLocked, setTitleLocked] = useState(note !== undefined);
  const [selection, setSelection] = useState<TagSelection>(() => selectionFor(note, categories, tabTags));
  /** Tags chosen that would move the note to someone else's notebook, or take it back, waiting for the user to confirm. */
  const [confirmingMove, setConfirmingMove] = useState<{ next: TagSelection; message: string; details: string }>();
  /**
   * Typed details in stylus mode: the padlock left of Finish, closed to start with. While it's closed the
   * details can't be typed in (tapping them doesn't bring up the on-screen keyboard); opening it allows typing.
   */
  const [detailsLocked, setDetailsLocked] = useState(true);
  /** The note's parent, saved with the tags (a new note is created with it). */
  const [parentId, setParentId] = useState(initialParentId);
  const [choosingParent, setChoosingParent] = useState(false);
  /** The note's due date, sent with every save (leaving it out would clear it). Only the owner can change it. */
  const [dueDate, setDueDate] = useState<Due | undefined>(() => dueOf(note));
  const [choosingDueDate, setChoosingDueDate] = useState(false);
  /** The "Open tab alongside" dialog is open. */
  const [choosingAlongside, setChoosingAlongside] = useState(false);
  /** Typed or handwritten details: fixed for an existing note; for a new one, from stylus mode now. */
  const [kind] = useState<"text" | "image">(() =>
    note ? (note.detailsImage !== undefined ? "image" : "text") : stylusMode ? "image" : "text",
  );
  /**
   * The typed details as the text box holds them: a ticked box has a no-break space for its "x", the
   * width of the space in "[ ]", so ticking doesn't move the text after it (see detailsForTextBox).
   * Saved with "[x]". Every position is the same in both.
   */
  const [detailsText, setDetailsText] = useState(() => detailsForTextBox(note?.detailsText ?? ""));
  /**
   * The note as it was when the editor opened, so Finish can show whether anything has changed since: it's
   * an outline button until something has, then solid (see `changed`).
   */
  const [opened] = useState(() => ({
    title,
    tagIds: selectedTagIds(categories, selection).sort().join(),
    parentId,
    dueDate,
    detailsText,
  }));
  /** Handwriting written or rubbed out, or a page added, moved or deleted: images aren't compared, so it stays changed. */
  const [inkChanged, setInkChanged] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const detailsRef = useRef<HTMLTextAreaElement>(null);
  /** The formatted copy of the typed details, under the text box; it scrolls with it. */
  const displayRef = useRef<HTMLDivElement>(null);
  const targetsRef = useRef<HTMLDivElement>(null);
  /** Set when the title is accepted (or on opening a converted note), so the typed details take the focus once enabled. */
  const focusDetails = useRef(startInDetails === true && kind === "text");
  const [busy, setBusyState] = useState(false);
  /** Whether it's busy, as soon as that's set (the state only changes at the next render). */
  const busyNow = useRef(false);
  function setBusy(value: boolean) {
    busyNow.current = value;
    setBusyState(value);
  }
  const [error, setError] = useState<string>();
  /** Only a note created in this editor can be cancelled (deleted); editing an existing one can't. */
  const [isNew] = useState(note === undefined);
  /** Cancel with details written asks before deleting. */
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  /** The eraser button (handwritten details only): selected, a stylus or mouse erases. */
  const [erasing, setErasing] = useState(false);
  /** The device's pen thickness, also chosen with the buttons beside the eraser. */
  const [penWidth, setPenWidth] = usePenWidth();
  /** The device's pen colour for long notes, chosen from the pen menu. */
  const [penColour, setPenColour] = usePenColour();
  const [choosingPenColour, setChoosingPenColour] = useState(false);
  /** The highlighter's colour (remembered on this device), and whether it's in use instead of the pen. */
  const [highlighterColour, setHighlighterColour] = useHighlighterColour();
  const [highlighting, setHighlighting] = useState(false);
  const [choosingHighlighter, setChoosingHighlighter] = useState(false);
  /**
   * Handwritten details' pages. Each has its own canvas; they're all kept (stacked, only the current
   * one shown), so turning the page never redraws or moves what's written.
   */
  const [pages, setPages] = useState<DetailsPage[]>(() => {
    const images = note ? detailsPagesOf(note) : [];
    return (images.length > 0 ? images : [""]).map((image) => ({ key: nextPageKey++, ...(image && { image }) }));
  });
  const [pageIndex, setPageIndex] = useState(0);
  /** Each page's canvas, by its key. */
  const pads = useRef(new Map<number, StylusPadHandle>());
  /** Which pages' canvases have any ink (by key), for the export button. */
  const [inkedPages, setInkedPages] = useState<ReadonlySet<number>>(new Set());
  const padHasInk = pages.some((page) => inkedPages.has(page.key));
  /** Where the open page menu sits on the window (above its button), if it's open. */
  const [pageMenu, setPageMenu] = useState<{ bottom: number; left: number }>();
  const pageMenuRef = useRef<HTMLDivElement>(null);
  const pageMenuButton = useRef<HTMLButtonElement>(null);
  /** Where the open "…" menu sits on the window (above its button, lined up with its right edge), if it's open. */
  /** The "…" menu's place on the window, and `--menu-room`: the width from the editor's left edge to the button's right (px). */
  const [moreMenu, setMoreMenu] = useState<{ bottom: number; right: number; "--menu-room": string }>();
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuButton = useRef<HTMLButtonElement>(null);
  /** Where the open pen-thickness menu sits on the window (above its button), if it's open. */
  const [penMenu, setPenMenu] = useState<{ bottom: number; left: number }>();
  const penMenuRef = useRef<HTMLDivElement>(null);
  const penMenuButton = useRef<HTMLButtonElement>(null);
  const [confirmingDeletePage, setConfirmingDeletePage] = useState(false);
  /** The note a page was just extracted into with "Save and set parent", while its Parent pop-up is open. */
  const [parentForExtracted, setParentForExtracted] = useState<{ note: Note; tagIds: number[] }>();
  /** Moving the current page out of the note: asking for the new note's title, or which note to add it to. */
  const [extracting, setExtracting] = useState<"new" | "existing">();
  /** Whether any of the typed details is selected, for the scissors button. */
  const [hasSelection, setHasSelection] = useState(false);
  /** Where the open selection menu (the scissors) sits on the window (above its button), if it's open. */
  const [selectionMenu, setSelectionMenu] = useState<{ bottom: number; left: number }>();
  const selectionMenuRef = useRef<HTMLDivElement>(null);
  const selectionMenuButton = useRef<HTMLButtonElement>(null);
  /**
   * Copying or cutting the selected text into another note, as chosen from the selection menu: asking for the
   * new note's title, or which note to add it to. Where the text was ([from, to)) and what it was, as saved.
   */
  const [movingSelection, setMovingSelection] = useState<{ from: number; to: number; text: string; cut: boolean; where: "new" | "existing" }>();

  /** The pages as they are now, for saves that run from a timer. */
  const pagesRef = useRef(pages);
  pagesRef.current = pages;

  // The latest values, for saves that run from a timer.
  const latest = useRef({ selection, detailsText, parentId, dueDate });
  latest.current = { selection, detailsText, parentId, dueDate };
  /** While the add area shows this note's tags, it can read them as they are now (for a regular note added from there). */
  const tagsReader = tagsPanel?.current;
  useLayoutEffect(() => {
    if (!tagsReader) return;
    const read = () => latest.current.selection;
    tagsReader.current = read;
    return () => {
      if (tagsReader.current === read) tagsReader.current = undefined;
    };
  }, [tagsReader]);
  const dirty = useRef(false);
  /** When something was last changed here (or the editor opened): see "Offline for 5 minutes" below. */
  const lastEdit = useRef(Date.now());
  /** Something was changed here while the app knew it was offline: the editor then stays open (see "Offline for 5 minutes"). */
  const editedOffline = useRef(false);
  /** When this editor last asked the server whether it's there (see "Offline for 5 minutes"). */
  const lastServerCheck = useRef(Date.now());
  const timer = useRef<number>(undefined);
  const saving = useRef<Promise<void>>(Promise.resolve());
  /** A save of the details is on its way to the server (or the offline outbox). */
  const sending = useRef(false);
  /**
   * The note as the server last had it (its lastModifiedDateTime), when this editor opened or last saved:
   * a save is refused if it has changed since, e.g. in another tab. Undefined: saves replace whatever is
   * there (the note has offline changes waiting, or "keep mine" after a refusal).
   */
  const base = useRef(note && !isWaiting(note.id) ? note.lastModifiedDateTime : undefined);
  /** A save was refused because the note changed elsewhere: nothing more is saved until the user chooses. */
  const [conflict, setConflict] = useState(false);
  const conflictRef = useRef(false);
  conflictRef.current = conflict;
  /** The refusal came on Finish, so choosing "keep mine" finishes too. */
  const finishAfterConflict = useRef(false);

  /** Saves the note as it is now; the server's reply is the version later saves start from. */
  async function sendUpdate(id: number, titleText: string): Promise<void> {
    const sent = request(titleText);
    const saved = await offlineApi.updateNote(id, sent, base.current);
    // "Wait now" goes with this save only: later saves mustn't make the note Waiting again.
    if (sent.waitNow && latest.current.dueDate?.waitNow) {
      const due = withoutWaitNow(latest.current.dueDate);
      setDueDate(due);
      latest.current.dueDate = due;
    }
    offerUndo(saved, { longFormNoteId: id });
    base.current = isWaiting(saved.id) ? undefined : saved.lastModifiedDateTime;
    shownVersion.current = saved.lastModifiedDateTime;
    shownNote.current = saved;
    savedOffline.current = isWaiting(saved.id);
    onSaved(saved, false);
  }

  // ---- The lock between windows (Specs/long-form.md, "One editor per note across windows") ----

  /** The version of the note this editor shows: its own last save, or the newest saved elsewhere that it has taken in. */
  const shownVersion = useRef(note?.lastModifiedDateTime);
  /** The saved note this editor shows (when nothing is waiting to be saved): as opened, or its last save, or the version it last took in. */
  const shownNote = useRef(note);
  /** The last save only went to the offline outbox. */
  const savedOffline = useRef(false);
  /** Set while this editor saves for another window that's taking the note over. */
  const handingOver = useRef(false);
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const noteIdRef = useRef(noteId);
  noteIdRef.current = noteId;
  /** When the editor last showed a new version from the window editing, and how many it has, for the "updated" line. */
  const [updatedAt, setUpdatedAt] = useState(() => Date.now());
  const [updateCount, setUpdateCount] = useState(0);
  /** The padlock was tapped to take the note: once it's ours, typed details in stylus mode are unlocked too. */
  const tappedPadlock = useRef(false);
  /** Where the text box was scrolled before another version replaced its text. */
  const restoreScroll = useRef<number>(undefined);

  /** Shows a newer saved version of the note in place of what's shown: the title, details, tags, parent and due date. The view stays where it is. */
  function applyVersion(saved: Note) {
    if (shownVersion.current !== undefined && Date.parse(saved.lastModifiedDateTime) <= Date.parse(shownVersion.current)) return;
    shownVersion.current = saved.lastModifiedDateTime;
    shownNote.current = saved;
    base.current = isWaiting(saved.id) ? undefined : saved.lastModifiedDateTime;
    window.clearTimeout(timer.current);
    timer.current = undefined;
    dirty.current = false;
    savedTitle.current = saved.titleText ?? "";
    setTitle(saved.titleText ?? "");
    const nextSelection = selectionFor(saved, categories, tabTags);
    setSelection(nextSelection);
    latest.current.selection = nextSelection;
    setParentId(saved.parentId);
    latest.current.parentId = saved.parentId;
    const due = dueOf(saved);
    setDueDate(due);
    latest.current.dueDate = due;
    if (kind === "text") {
      const text = detailsForTextBox(saved.detailsText ?? "");
      restoreScroll.current = detailsRef.current?.scrollTop;
      setDetailsText(text);
      latest.current.detailsText = text;
    } else {
      const images = detailsPagesOf(saved);
      const next = (images.length > 0 ? images : [""]).map((image) => ({ key: nextPageKey++, ...(image && { image }) }));
      setPages(next);
      pagesRef.current = next;
      setInkedPages(new Set());
      setPageIndex((index) => Math.min(index, next.length - 1));
    }
    setUpdatedAt(Date.now());
    setUpdateCount((count) => count + 1);
  }

  /** Taking the note over: reloads the notes until the note is at `version` or newer (a few tries), and shows it. */
  async function catchUp(version: string | undefined): Promise<void> {
    const current = () => notesRef.current.find((other) => other.id === noteIdRef.current);
    for (let attempt = 0; attempt < 4; attempt++) {
      await onReload();
      // Let the notes reach this editor's props.
      await new Promise((resolve) => window.setTimeout(resolve, 50));
      const found = current();
      if (found && (version === undefined || Date.parse(found.lastModifiedDateTime) >= Date.parse(version))) break;
      if (version === undefined) break;
      await new Promise((resolve) => window.setTimeout(resolve, 1000));
    }
    const found = current();
    if (found) applyVersion(found);
  }

  /** Another window is taking the note: saves what's unsaved (the editor is already locked), without closing. */
  async function handOver() {
    handingOver.current = true;
    try {
      savedOffline.current = false;
      if (!(await finish(false))) return { ok: false as const, reason: conflictRef.current ? ("question" as const) : ("not-saved" as const) };
      // A save that only reached the outbox hasn't reached the server, so the other window can't have it.
      if (savedOffline.current) return { ok: false as const, reason: "not-saved" as const };
      return { ok: true as const, lastModifiedDateTime: shownVersion.current };
    } finally {
      handingOver.current = false;
    }
  }

  // A read-only editor doesn't claim the note: it isn't editing it.
  const lock = useEditorLock(readOnly ? undefined : noteId, { handOver, catchUp, version: () => shownVersion.current, notice: onNotice });
  /** A page of handwriting couldn't be loaded: the note can't be changed here, so nothing of it is lost. */
  const [loadFailed, setLoadFailed] = useState(false);
  /** Why the note can only be read here (not another window: that's `lock`). */
  const readOnlyNow: ReadOnly | undefined = readOnly ?? (loadFailed ? { reason: "error", error: "Part of this note's handwriting couldn't be loaded" } : undefined);
  /** Another window has the note (or this one is waiting to take it), or it can only be read here: nothing can be changed. */
  const locked = readOnlyNow !== undefined || lock.status !== "holding";
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  /** The title has been accepted, so there are details to show. */
  const titleDone = titleLocked && noteId !== undefined;
  const detailsEditable = titleDone && !locked;
  /** As many pages as handwritten details can have: no more can be added. */
  const atPageLimit = pages.length >= MAX_DETAILS_PAGES;

  /** Each page's canvas, in page order. */
  function pagePads(): (StylusPadHandle | undefined)[] {
    return pagesRef.current.map((page) => pads.current.get(page.key));
  }

  /** Pages (by key) already reported as having been kept rather than saved blank, so it's said only once. */
  const keptPages = useRef(new Set<number>());

  /**
   * A page's image to save. While its canvas is unchanged, the image it was saved with (even if it hasn't
   * finished loading); otherwise what's on the canvas. A page that had writing is never saved blank unless
   * it was erased or cleared: if that ever seems to happen, its writing is kept, and the user told.
   */
  function pageImage(page: DetailsPage, index: number): string {
    const pad = pads.current.get(page.key);
    if (!pad || !pad.changed()) return page.image ?? "";
    if (pad.hasInk()) return pad.toImage();
    if (page.image && !pad.erased()) {
      if (!keptPages.current.has(page.key)) {
        keptPages.current.add(page.key);
        onNotice(`Page ${index + 1} looked blank although it had writing, so its writing was kept.`);
      }
      return page.image;
    }
    return "";
  }

  function currentDetails(): NoteDetails {
    if (kind === "text") return { detailsText: detailsFromTextBox(latest.current.detailsText) };
    const [first = "", ...more] = pagesRef.current.map(pageImage);
    return { detailsImage: first, detailsMorePages: more };
  }

  /** The note as it is now. An update says the parent either way (null for none); a new note only has one if chosen. */
  function request(titleText: string, update = true) {
    const { parentId: parent, dueDate: due } = latest.current;
    return {
      titleText,
      tagIds: selectedTagIds(categories, latest.current.selection),
      ...currentDetails(),
      ...dueRequest(due),
      ...(update ? { parentId: parent ?? null } : parent !== undefined && { parentId: parent }),
    };
  }

  function failed(err: unknown, what: string) {
    if (err instanceof ApiError && err.isUnauthorized) {
      onSessionExpired();
      return;
    }
    if (err instanceof ApiError && err.isNoteChanged) {
      // What's here is kept (unsaved) until the user decides.
      dirty.current = true;
      window.clearTimeout(timer.current);
      timer.current = undefined;
      conflictRef.current = true;
      setConflict(true);
      return;
    }
    setError(`${what}: ${err instanceof Error ? err.message : String(err)}`);
  }

  /** Sends any pending details or tag change now. Saves run one at a time. */
  function flush(): Promise<void> {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    saving.current = saving.current.then(async () => {
      // Locked by another window, nothing is saved (apart from what's handed over to it).
      if (!dirty.current || noteId === undefined || conflictRef.current || (lockedRef.current && !handingOver.current)) return;
      dirty.current = false;
      sending.current = true;
      try {
        await sendUpdate(noteId, savedTitle.current);
        setError(undefined);
      } catch (err) {
        // Try again at the next window (unless the note changed elsewhere: then the user decides).
        dirty.current = true;
        if (!(err instanceof ApiError && err.isNoteChanged)) schedule();
        failed(err, "The note wasn't saved; trying again shortly");
      } finally {
        sending.current = false;
      }
    });
    return saving.current;
  }

  // Closing the browser tab (or reloading) asks first while changes haven't reached the server: ones
  // waiting for the end of the 30-second window, a save on its way, or a title not yet accepted.
  useWarnBeforeLeaving(
    () =>
      sending.current ||
      (dirty.current && !(lockedRef.current && !handingOver.current)) ||
      (!titleLocked && title.trim() !== savedTitle.current.trim()),
  );

  /** A due date chosen (or cleared, undefined) in the pop-up: saved straight away, not at the end of the window. */
  function changeDueDate(value: Due | undefined) {
    setChoosingDueDate(false);
    if (sameDue(value, latest.current.dueDate)) return;
    setDueDate(value);
    latest.current.dueDate = value;
    lastEdit.current = Date.now();
    if (isOffline()) editedOffline.current = true;
    dirty.current = true;
    void flush();
  }

  /** A details or tag change: save it once the 30-second window ends. */
  function schedule() {
    if (lockedRef.current && !handingOver.current) return;
    if (!handingOver.current) {
      lastEdit.current = Date.now();
      if (isOffline()) editedOffline.current = true;
    }
    dirty.current = true;
    if (conflictRef.current) return;
    if (timer.current === undefined) timer.current = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
  }

  /** The typed details changed (by typing, or by a tickbox or its spacing). */
  function changeDetails(text: string) {
    setDetailsText(text);
    latest.current.detailsText = text;
    schedule();
  }

  /**
   * A tickbox just typed at the start of a line: where it ends (after "[]" a space may follow), so the
   * first thing typed after it can space it out ("[]Hello" becomes "[ ] Hello"). Anything else typed,
   * deleted or undone clears it, so a space taken out on purpose doesn't come back.
   */
  const freshTickbox = useRef<{ lineStart: number; end: number }>(undefined);
  /** The line whose tickbox needs spacing once the phone's keyboard has finished the word being typed. */
  const spaceAfterComposing = useRef<number>(undefined);
  /** Lines (where each starts) whose tickboxes are waiting to be spaced out. */
  const tickboxesToSpace = useRef<number[]>([]);
  /** Set while this editor changes the text box's text itself, so that change isn't taken as typing. */
  const editing = useRef(false);
  /**
   * The text and cursor from before this editor's last change to the text box. Undo would put the cursor
   * where the change was (in a tickbox), so when Undo brings this text back, the cursor goes back too.
   */
  const beforeEdit = useRef<{ text: string; start: number; end: number }>(undefined);
  /**
   * Makes a change to the typed details. While the text box has the focus, it's made as an edit of the
   * text box, so Undo takes it back and the cursor stays where it was. Otherwise (a tickbox tapped on a
   * phone, say) the text is just replaced, without focusing the box and bringing up the keyboard.
   */
  function editDetails({ from, to, insert }: TextEdit) {
    const text = latest.current.detailsText;
    // The limit is on the details as saved, without images' filler lines.
    if (detailsFromTextBox(text.slice(0, from) + insert + text.slice(to)).length > DETAILS_TEXT_MAX_LENGTH) return;
    const shift = (at: number) => (at >= to ? at + insert.length - (to - from) : at);
    // A tickbox being typed further on, while this one is spaced out, has moved along.
    const fresh = freshTickbox.current;
    if (fresh) freshTickbox.current = { lineStart: shift(fresh.lineStart), end: shift(fresh.end) };
    if (spaceAfterComposing.current !== undefined) spaceAfterComposing.current = shift(spaceAfterComposing.current);
    tickboxesToSpace.current = tickboxesToSpace.current.map(shift);
    const box = detailsRef.current;
    if (box && document.activeElement === box) {
      const { selectionStart, selectionEnd } = box;
      box.setSelectionRange(from, to);
      editing.current = true;
      const done = document.execCommand("insertText", false, insert);
      editing.current = false;
      if (done) {
        box.setSelectionRange(shift(selectionStart), shift(selectionEnd));
        beforeEdit.current = { text, start: selectionStart, end: selectionEnd };
        return;
      }
    }
    changeDetails(text.slice(0, from) + insert + text.slice(to));
  }

  function toggleTickbox(lineIndex: number) {
    if (!detailsEditable) return;
    const edit = tickboxToggle(latest.current.detailsText, lineIndex, TICKED_IN_TEXT_BOX);
    if (edit) editDetails(edit);
  }

  /** Queues the spacing of a line's tickbox, made once the typing that called for it is in the text box. */
  function spaceTickbox(lineStart: number) {
    tickboxesToSpace.current.push(lineStart);
  }

  function spaceTickboxes() {
    for (let lineStart; (lineStart = tickboxesToSpace.current.shift()) !== undefined; ) {
      const edit = tickboxSpacing(latest.current.detailsText, lineStart);
      if (edit) editDetails(edit);
    }
  }
  // Straight after the keystroke that called for it has been shown, before the next one (but not while
  // React is still updating the page, which would put the text box's old text back).
  useLayoutEffect(() => {
    if (tickboxesToSpace.current.length > 0) queueMicrotask(spaceTickboxes);
  }, [detailsText]);

  // A newer version replaced the typed details: the text box stays scrolled where it was.
  useLayoutEffect(() => {
    if (restoreScroll.current === undefined || !detailsRef.current) return;
    detailsRef.current.scrollTop = restoreScroll.current;
    restoreScroll.current = undefined;
  }, [detailsText]);

  function onDetailsInput(box: HTMLTextAreaElement, input: InputEvent | undefined) {
    changeDetails(box.value);
    if (editing.current) {
      templateChecked.current = false;
      return;
    }
    checkTemplatesAfterInput(box, input);
    // A typed space can open the template menu (on a phone, once the keyboard has finished the word).
    if (input?.inputType === "insertText" && input.data === " " && !input.isComposing && !composing.current) openTemplateMenuIfTyped(box);
    // A change that broke an image (one made in a way onDetailsBeforeInput couldn't foresee): put right straight after.
    if (!input?.isComposing && box.value.includes(IMAGE_FILLER) && input?.inputType !== "historyUndo" && input?.inputType !== "historyRedo") {
      queueMicrotask(repairImages);
    }
    const undone = beforeEdit.current;
    beforeEdit.current = undefined;
    if (input?.inputType === "historyUndo" && undone?.text === box.value) box.setSelectionRange(undone.start, undone.end);
    const fresh = freshTickbox.current;
    freshTickbox.current = undefined;
    const type = input?.inputType ?? "";
    const typed = type.startsWith("insert") && type !== "insertFromPaste" && type !== "insertFromDrop" && box.selectionStart === box.selectionEnd;
    if (!typed) return;
    const text = box.value;
    const caret = box.selectionStart;
    const lineStart = text.lastIndexOf("\n", caret - 1) + 1;
    const before = text.slice(lineStart, caret);
    if (/^[ \t]*(\[[ xX]?\]|\[\] )$/.test(before)) {
      freshTickbox.current = { lineStart, end: caret };
      return;
    }
    // The first thing typed after a fresh tickbox, if it isn't a space or a new line.
    if (!fresh || fresh.lineStart !== lineStart || caret <= fresh.end || !/\S/.test(text[fresh.end] ?? "")) return;
    if (caret - (input?.data?.length ?? 1) !== fresh.end) return;
    if (input?.isComposing) {
      // A phone's keyboard is still working on this word: changing the text before it now can upset
      // its suggestions and autocorrect, so wait until it's finished.
      freshTickbox.current = fresh;
      spaceAfterComposing.current = lineStart;
      return;
    }
    spaceTickbox(lineStart);
  }

  /**
   * Copied or cut text is as saved: "[x]" for a ticked box, not the text box's no-break space, and an image's
   * line without its filler lines. A selection reaching into an image takes in all of it.
   */
  function onDetailsCopy(event: ClipboardEvent<HTMLTextAreaElement>, cut: boolean) {
    const box = event.currentTarget;
    const { selectionStart, selectionEnd, value } = box;
    if (selectionStart === selectionEnd) return;
    const whole = imageSafeEdit(value, { from: selectionStart, to: selectionEnd, insert: "" });
    const piece = value.slice(whole.from, whole.to);
    if (whole.from === selectionStart && whole.to === selectionEnd && !piece.includes(TICKED_IN_TEXT_BOX) && !piece.includes(IMAGE_FILLER)) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", savedSlice(value, whole.from, whole.to));
    // Deleted as an edit of the text box, so Undo puts it back; template text stays (it's only copied).
    if (cut && !box.disabled && !box.readOnly && templateSafeEdit(value, whole) === whole) replaceInBox(whole);
  }

  /** Part of the text box's text ([from, to)) as it's saved. */
  function savedSlice(boxText: string, from: number, to: number): string {
    return detailsFromTextBox(boxText).slice(savedOffsetOf(boxText, from), savedOffsetOf(boxText, to));
  }

  /**
   * Makes a change in the text box as an edit of it (so Undo takes it back), leaving the cursor after what's
   * put in; or, if the text box doesn't have the focus, just changes the text. Within the length limit only.
   */
  function replaceInBox({ from, to, insert }: TextEdit) {
    const box = detailsRef.current;
    const text = latest.current.detailsText;
    const next = text.slice(0, from) + insert + text.slice(to);
    if (detailsFromTextBox(next).length > DETAILS_TEXT_MAX_LENGTH) {
      setError(`The details can be at most ${DETAILS_TEXT_MAX_LENGTH} characters long.`);
      return;
    }
    freshTickbox.current = undefined;
    if (box && document.activeElement === box) {
      box.setSelectionRange(from, to);
      editing.current = true;
      const done = insert === "" ? document.execCommand("delete") : document.execCommand("insertText", false, insert);
      editing.current = false;
      if (done) {
        lastCaret.current = box.selectionStart;
        return;
      }
    }
    changeDetails(next);
    if (box) window.requestAnimationFrame(() => box.setSelectionRange(from + insert.length, from + insert.length));
  }

  // ---- Pasted images (see "Pasted images" in Specs/long-form.md) ----

  /**
   * The image pop-up, while it's open: after Ctrl+V, to crop the pasted image and choose its size; or, after a tap
   * on an image, to change its size.
   */
  const [imageDialog, setImageDialog] = useState<
    (
      | { mode: "paste"; bitmap: ImageBitmap }
      | { mode: "resize"; block: ImageBlock }
    ) & { src: string; size: { width: number; height: number }; pixelRatio: number; lineHeight: number; roomWidth: number }
  >();
  /** Where the cursor last was in the text box, to tell which way it was going when it's moved out of an image. */
  const lastCaret = useRef<number>(undefined);
  /** A phone's keyboard is working on a word: the text box's text and cursor are left alone meanwhile. */
  const composing = useRef(false);

  /** The cursor never rests inside an image: it's moved to the line before or after it. */
  function keepCaretOutOfImages() {
    const box = detailsRef.current;
    if (!box || document.activeElement !== box || composing.current || editing.current) return;
    const { selectionStart, selectionEnd, value } = box;
    if (selectionStart !== selectionEnd) return;
    const caret = caretOutsideImages(value, selectionStart, lastCaret.current);
    if (caret !== selectionStart) box.setSelectionRange(caret, caret);
    lastCaret.current = caret;
  }

  /**
   * Before typing, Enter, Backspace or Delete changes the text box: a change that would harm an image is made
   * instead so it doesn't (see imageSafeEdit and imageDeleteEdit). Others go ahead as usual.
   */
  function onDetailsBeforeInput(event: InputEvent) {
    if (templateBeforeInput(event)) return;
    const box = detailsRef.current;
    if (!box || event.isComposing || editing.current || !box.value.includes(IMAGE_FILLER) && !box.value.includes("[image:")) return;
    const text = box.value;
    const { selectionStart: start, selectionEnd: end } = box;
    const type = event.inputType;
    let edit: TextEdit | null | undefined;
    if (start === end && type.startsWith("delete")) {
      const backward = type.endsWith("Backward");
      edit = imageDeleteEdit(text, start, backward);
      if (edit === undefined) {
        // Only a single character's deletion is known here; others are put right afterwards if need be.
        const usual =
          type === "deleteContentBackward" && start > 0
            ? { from: start - 1, to: start, insert: "" }
            : type === "deleteContentForward" && start < text.length
              ? { from: start, to: start + 1, insert: "" }
              : undefined;
        if (!usual) return;
        edit = imageSafeEdit(text, usual);
        if (edit === usual) return;
      }
    } else if (type.startsWith("delete") || type === "insertText" || type === "insertReplacementText" || type === "insertLineBreak" || type === "insertParagraph") {
      const insert = type === "insertLineBreak" || type === "insertParagraph" ? "\n" : type.startsWith("delete") ? "" : (event.data ?? "");
      const usual = { from: start, to: end, insert };
      edit = imageSafeEdit(text, usual);
      if (edit === usual) return;
    } else {
      return;
    }
    event.preventDefault();
    if (edit) replaceInBox(edit);
  }

  // ---- Template text (see "Keeping template text locked" in Specs/templates.md) ----

  /** The text box's text as it was after the last change that kept template text as it was, for putting it back. */
  const templateGood = useRef(detailsText);
  /** Set when onDetailsBeforeInput has checked the coming change exactly, so it needn't be checked again afterwards. */
  const templateChecked = useRef(false);
  /** Set while a change that altered template text is waiting to be put right. */
  const templateRepairPending = useRef(false);
  useLayoutEffect(() => {
    if (!composing.current && !templateRepairPending.current) templateGood.current = detailsText;
  }, [detailsText]);

  /**
   * Before typing, Enter, Backspace or Delete changes the text box: a change to template text is refused, and "~" typed
   * or pasted inside a template is left out (see templateSafeEdit). Returns whether it dealt with the change.
   */
  function templateBeforeInput(event: InputEvent): boolean {
    const box = detailsRef.current;
    if (!box || event.isComposing || editing.current) return false;
    const text = box.value;
    if (!/<template/i.test(text)) return false;
    const { selectionStart: start, selectionEnd: end } = box;
    const type = event.inputType;
    let change: TextEdit | undefined;
    let exact = true;
    if (type === "insertText" || type === "insertReplacementText") {
      const insert = event.data ?? event.dataTransfer?.getData("text/plain");
      exact = event.data !== null;
      change = { from: start, to: end, insert: insert ?? "" };
    } else if (type === "insertLineBreak" || type === "insertParagraph") {
      change = { from: start, to: end, insert: "\n" };
    } else if (type.startsWith("delete")) {
      if (start !== end) change = { from: start, to: end, insert: "" };
      else if (type === "deleteContentBackward") change = start > 0 ? { from: start - 1, to: start, insert: "" } : undefined;
      else if (type === "deleteContentForward") change = start < text.length ? { from: start, to: start + 1, insert: "" } : undefined;
      else {
        // A word or line deleted: about how much it will be, checked again afterwards (see checkTemplatesAfterInput).
        exact = false;
        change = roughDeletion(text, start, type);
      }
    }
    if (!change) return false;
    const safe = templateSafeEdit(text, change);
    if (safe === change) {
      templateChecked.current = exact;
      return false;
    }
    templateChecked.current = false;
    event.preventDefault();
    if (safe) replaceInBox(safe);
    return true;
  }

  /** After a change the text box made: if it altered template text in a way that couldn't be foreseen, it's put back. */
  function checkTemplatesAfterInput(box: HTMLTextAreaElement, input: InputEvent | undefined) {
    const checked = templateChecked.current;
    templateChecked.current = false;
    // A phone's keyboard working on a word is checked once it has finished (see onDetailsCompositionEnd).
    if (input?.isComposing || composing.current || checked) return;
    if (input?.inputType === "historyUndo" || input?.inputType === "historyRedo") return;
    if (!templateRepairEdit(templateGood.current, box.value, box.selectionStart)) return;
    templateRepairPending.current = true;
    queueMicrotask(repairTemplates);
  }

  /** Puts back template text altered by a change that couldn't be stopped (a phone keyboard's, say). */
  function repairTemplates() {
    templateRepairPending.current = false;
    const box = detailsRef.current;
    if (!box || composing.current) return;
    const repair = templateRepairEdit(templateGood.current, box.value, box.selectionStart);
    if (repair) {
      const restored = box.value.slice(0, repair.from) + repair.insert + box.value.slice(repair.to);
      replaceInBox(repair);
      templateGood.current = restored;
    } else {
      templateGood.current = box.value;
    }
  }

  // ---- The template menu (see "Inserting a template" in Specs/templates.md) ----

  const templates = useTemplates();
  const sortedTemplateList = useMemo(() => sortedTemplates([...templates]), [templates]);
  /** The insert menu, while it's open: the start of the line it fills in, and the name picked out with Up and Down. */
  const [templateMenu, setTemplateMenu] = useState<{ lineStart: number; active: number }>();
  const templateMenuRef = useRef<HTMLDivElement>(null);
  /** Where the menu goes, in the text area: under its line, or above it when there's no room below. */
  const [templateMenuPlace, setTemplateMenuPlace] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number }>();
  /** Templates can be put in: not in a note shared with this person, nor while the details can't be changed. */
  const canInsertTemplate = kind === "text" && detailsEditable && !(stylusMode && detailsLocked) && !note?.shared && sortedTemplateList.length > 0;

  /** After typing: the menu opens if the cursor's line is now just "<Template ". */
  function openTemplateMenuIfTyped(box: HTMLTextAreaElement) {
    if (!canInsertTemplate || box.readOnly || box.selectionStart !== box.selectionEnd) return;
    const lineStart = templateTriggerAt(box.value, box.selectionStart);
    if (lineStart !== undefined) setTemplateMenu({ lineStart, active: 0 });
  }

  /** "pick" on a "<Template pick>" line: the menu opens again for that line. */
  function openTemplateMenuAtLine(lineIndex: number) {
    const box = detailsRef.current;
    if (!box || !canInsertTemplate || box.readOnly) return;
    const text = box.value;
    const lineStart = text.split("\n").slice(0, lineIndex).reduce((at, line) => at + line.length + 1, 0);
    const line = templateMenuLine(text, lineStart);
    if (!line) return;
    box.focus({ preventScroll: true });
    box.setSelectionRange(line.to, line.to);
    setTemplateMenu({ lineStart, active: 0 });
  }

  /** A name chosen: its template goes in place of the line, as one change of the text box (one Undo takes it back). */
  function chooseTemplate(template: Template) {
    const menu = templateMenu;
    setTemplateMenu(undefined);
    const box = detailsRef.current;
    if (!menu || !box) return;
    const line = templateMenuLine(box.value, menu.lineStart);
    if (!line) return;
    if (document.activeElement !== box) box.focus({ preventScroll: true });
    replaceInBox({ from: line.from, to: line.to, insert: templateInsertText(template) });
  }

  /** The menu closed without a choice (Escape, clicking away, Back): the line becomes "<Template pick>". */
  function closeTemplateMenu() {
    const menu = templateMenu;
    setTemplateMenu(undefined);
    const box = detailsRef.current;
    if (!menu || !box) return;
    const line = templateMenuLine(box.value, menu.lineStart);
    if (!line || box.value.slice(line.from, line.to) === TEMPLATE_PICK_LINE) return;
    replaceInBox({ from: line.from, to: line.to, insert: TEMPLATE_PICK_LINE });
  }
  const closeTemplateMenuRef = useRef(closeTemplateMenu);
  closeTemplateMenuRef.current = closeTemplateMenu;

  /** Up, Down, Enter and Escape work the menu; other typing closes it (see Specs/templates.md). Returns whether it took the key. */
  function templateMenuKey(event: ReactKeyboardEvent<HTMLTextAreaElement>): boolean {
    if (!templateMenu || event.nativeEvent.isComposing) return false;
    const count = sortedTemplateList.length;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : count - 1;
        setTemplateMenu({ ...templateMenu, active: (templateMenu.active + step) % count });
        return true;
      }
      case "Enter": {
        event.preventDefault();
        const template = sortedTemplateList[templateMenu.active];
        if (template) chooseTemplate(template);
        return true;
      }
      case "Escape":
        event.preventDefault();
        event.stopPropagation();
        closeTemplateMenu();
        return true;
      case "Shift":
      case "Control":
      case "Alt":
      case "Meta":
        return true;
      case "Backspace":
        // Taking back the space: the line is left as typed.
        setTemplateMenu(undefined);
        return false;
      default:
        if (event.ctrlKey || event.metaKey) {
          setTemplateMenu(undefined);
          return false;
        }
        // Anything else typed closes the menu, leaving "<Template pick>"; what was typed doesn't go in.
        if (event.key.length === 1 || event.key === "Tab" || event.key === "Delete") event.preventDefault();
        closeTemplateMenu();
        return event.key.length === 1 || event.key === "Tab" || event.key === "Delete";
    }
  }

  // While the menu is open: a click or tap anywhere else, or Back, closes it.
  useEffect(() => {
    if (!templateMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!templateMenuRef.current?.contains(event.target as Node)) closeTemplateMenuRef.current();
    };
    const onBack = () => closeTemplateMenuRef.current();
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("popstate", onBack);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("popstate", onBack);
    };
  }, [templateMenu !== undefined]); // eslint-disable-line react-hooks/exhaustive-deps

  // It closes, as it is, once templates can't be put in (the details locked, say).
  useEffect(() => {
    if (templateMenu && !canInsertTemplate) setTemplateMenu(undefined);
  }, [templateMenu, canInsertTemplate]);

  /** Places the menu under its line (found from the marker DetailsTargets puts there), inside the text area. */
  function placeTemplateMenu() {
    const anchor = targetsRef.current?.querySelector("[data-template-anchor]");
    const area = targetsRef.current?.parentElement;
    if (!anchor || !area) return setTemplateMenuPlace(undefined);
    const lineRect = anchor.getBoundingClientRect();
    const areaRect = area.getBoundingClientRect();
    const lineHeight = Number.parseFloat(getComputedStyle(area).lineHeight) || lineRect.height || 20;
    const lineTop = lineRect.top - areaRect.top;
    const below = areaRect.height - (lineTop + lineHeight);
    const left = Math.max(0, lineRect.left - areaRect.left);
    // Below the line if a few names fit there, otherwise above it.
    if (below >= Math.min(160, lineTop)) setTemplateMenuPlace({ left, top: lineTop + lineHeight, maxHeight: Math.max(below - 4, 60) });
    else setTemplateMenuPlace({ left, bottom: areaRect.height - lineTop, maxHeight: Math.max(lineTop - 4, 60) });
  }
  useLayoutEffect(() => {
    if (templateMenu) placeTemplateMenu();
    else setTemplateMenuPlace(undefined);
  }, [templateMenu, detailsText]); // eslint-disable-line react-hooks/exhaustive-deps

  // The picked-out name stays in view as Up and Down move through a long list.
  useEffect(() => {
    templateMenuRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [templateMenu?.active]);

  // React has no "beforeinput" with its inputType, so the text box's own event is listened to.
  const beforeInputRef = useRef(onDetailsBeforeInput);
  beforeInputRef.current = onDetailsBeforeInput;
  useEffect(() => {
    const box = detailsRef.current;
    if (!box) return;
    const listener = (event: Event) => beforeInputRef.current(event as InputEvent);
    box.addEventListener("beforeinput", listener);
    return () => box.removeEventListener("beforeinput", listener);
  }, [kind]);

  /** After a change made some other way (e.g. a word deleted, or text dragged): what's left of a broken image goes. */
  function repairImages() {
    const box = detailsRef.current;
    if (!box || composing.current) return;
    const edit = imageRepairEdit(box.value);
    if (edit) replaceInBox(edit);
  }

  /**
   * Pasting: an image (with no text to paste instead) is made into a JPEG and put in on lines of its own;
   * text naming images (copied from long details) gets their filler lines. Other text is pasted as usual.
   */
  function onDetailsPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const box = event.currentTarget;
    if (box.readOnly || box.disabled) return;
    const plain = event.clipboardData.getData("text/plain");
    if (plain !== "") {
      const insert = withImageFillers(plain.replace(/\r\n?/g, "\n"));
      const text = box.value;
      const usual = { from: box.selectionStart, to: box.selectionEnd, insert };
      // Not into template text, and without "~" inside a template (see templateSafeEdit).
      const edit = templateSafeEdit(text, imageSafeEdit(text, usual));
      if (edit === usual && insert === plain) {
        templateChecked.current = true;
        return;
      }
      event.preventDefault();
      if (!edit) return;
      const next = detailsFromTextBox(text.slice(0, edit.from) + edit.insert + text.slice(edit.to));
      if (imageIdsOf(next).length > MAX_IMAGES_PER_NOTE) {
        setError(`A note can have at most ${MAX_IMAGES_PER_NOTE} images, so that wasn't pasted.`);
        return;
      }
      replaceInBox(edit);
      return;
    }
    const file = [...event.clipboardData.items].find((item) => item.kind === "file" && item.type.startsWith("image/"))?.getAsFile();
    if (!file) return;
    event.preventDefault();
    void pasteImage(file);
  }

  /** The text box's line height and width for text (CSS px), for sizing images. */
  function textBoxRoom(box: HTMLTextAreaElement): { lineHeight: number; roomWidth: number } {
    const style = window.getComputedStyle(box);
    const lineHeight = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5;
    const roomWidth = box.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
    return { lineHeight, roomWidth };
  }

  /** Ctrl+V with an image: it's read, then the pop-up opens to crop it and choose its size. */
  async function pasteImage(file: File) {
    const box = detailsRef.current;
    if (!box) return;
    if (imageIdsOf(detailsFromTextBox(latest.current.detailsText)).length >= MAX_IMAGES_PER_NOTE) {
      setError(`This note already has ${MAX_IMAGES_PER_NOTE} images, the most allowed.`);
      return;
    }
    let bitmap: ImageBitmap;
    try {
      bitmap = await readPastedImage(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return;
    }
    setError(undefined);
    setImageDialog({
      mode: "paste",
      bitmap,
      src: URL.createObjectURL(file),
      size: { width: bitmap.width, height: bitmap.height },
      // Its own size on the screen: a screenshot from a 2× screen is shown at the size it had there.
      pixelRatio: window.devicePixelRatio || 1,
      ...textBoxRoom(box),
    });
  }

  /** The image pop-up is closed: what it showed is let go, and the text box has the focus again. */
  function closeImageDialog() {
    if (imageDialog?.mode === "paste") {
      imageDialog.bitmap.close();
      URL.revokeObjectURL(imageDialog.src);
    }
    // Closed first: while the pop-up is open, nothing else on the page can take the focus.
    flushSync(() => setImageDialog(undefined));
    detailsRef.current?.focus();
  }

  /** "Paste" in the pop-up: the kept part, at the chosen size, made into a JPEG and put in on lines of its own. */
  async function pasteChosenImage(bitmap: ImageBitmap, crop: ImageCrop, lines: number) {
    let image;
    try {
      image = await makeImage(bitmap, crop, lines);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return;
    } finally {
      closeImageDialog();
    }
    const box = detailsRef.current;
    if (!box || lockedRef.current || box.readOnly) return;
    const text = latest.current.detailsText;
    const ids = imageIdsOf(detailsFromTextBox(text));
    if (!ids.includes(image.id) && ids.length >= MAX_IMAGES_PER_NOTE) {
      setError(`This note already has ${MAX_IMAGES_PER_NOTE} images, the most allowed.`);
      return;
    }
    // On lines of its own: a line break before it unless it's at the start of a line, and always one after it,
    // so there's a line below it to type on.
    const { selectionStart: from, selectionEnd: to } = box;
    const insert = `${from > 0 && text[from - 1] !== "\n" ? "\n" : ""}${imageBlockText(image)}${to < text.length && text[to] === "\n" ? "" : "\n"}`;
    replaceInBox(imageSafeEdit(text, { from, to, insert }));
    keepCaretOutOfImages();
  }

  /**
   * A tap or click on an image in the text box (where it's drawn, not the empty part of its lines beside it):
   * the pop-up opens to change its size. Not while text is selected, nor while the details can't be changed.
   */
  function onDetailsClick(event: ReactMouseEvent<HTMLTextAreaElement>) {
    const box = event.currentTarget;
    if (!detailsEditable || box.readOnly || box.selectionStart !== box.selectionEnd || !displayRef.current) return;
    for (const img of displayRef.current.querySelectorAll<HTMLImageElement>("img.fmt-image[data-line]")) {
      if (!img.complete || img.naturalWidth === 0) continue;
      const rect = img.getBoundingClientRect();
      // Drawn against the left, as big as fits (object-fit: contain).
      const scale = Math.min(rect.width / img.naturalWidth, rect.height / img.naturalHeight);
      const inside =
        event.clientX >= rect.left &&
        event.clientX <= rect.left + img.naturalWidth * scale &&
        event.clientY >= rect.top &&
        event.clientY <= rect.top + img.naturalHeight * scale;
      if (!inside) continue;
      const lineIndex = Number(img.dataset.line);
      const text = latest.current.detailsText;
      const lineStart = text.split("\n").slice(0, lineIndex).reduce((at, line) => at + line.length + 1, 0);
      const block = imageBlocksOf(text).find((b) => b.from === lineStart);
      if (!block) return;
      setImageDialog({
        mode: "resize",
        block,
        src: img.currentSrc,
        size: { width: img.naturalWidth, height: img.naturalHeight },
        pixelRatio: 1,
        ...textBoxRoom(box),
      });
      return;
    }
  }

  /** "Done" in the size pop-up: the image's line says its new height, with filler lines to match (Undo takes it back). */
  function resizeImage(block: ImageBlock, lines: number) {
    closeImageDialog();
    if (lines === block.lines) return;
    const current = imageBlocksOf(latest.current.detailsText).find((b) => b.from === block.from && b.id === block.id);
    if (!current) return;
    replaceInBox({ from: current.from, to: current.to, insert: imageBlockText({ id: current.id, lines }) });
    keepCaretOutOfImages();
  }

  function onDetailsCompositionEnd(event: ReactCompositionEvent<HTMLTextAreaElement>) {
    if (event.data.endsWith(" ")) {
      const box = event.currentTarget;
      queueMicrotask(() => openTemplateMenuIfTyped(box));
    }
    // What the keyboard did to template text while it was working on a word is put back now.
    templateRepairPending.current = true;
    composing.current = false;
    queueMicrotask(repairTemplates);
    queueMicrotask(repairImages);
    const lineStart = spaceAfterComposing.current;
    spaceAfterComposing.current = undefined;
    freshTickbox.current = undefined;
    if (lineStart === undefined) return;
    spaceTickbox(lineStart);
    // The keyboard may have finished without changing the text, so nothing else would make the change.
    window.setTimeout(spaceTickboxes);
  }

  // Save straight away if the app goes into the background, and when the editor closes.
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void flushRef.current();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      void flushRef.current();
    };
  }, []);

  async function acceptTitle() {
    const check = validateTitle(title);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      // Tag changes made while editing the title are saved with it.
      if (noteId === undefined) {
        const created = await offlineApi.addNote(request(check.title, false));
        offerUndo(created, { longFormNoteId: created.id });
        base.current = isWaiting(created.id) ? undefined : created.lastModifiedDateTime;
        setNoteId(created.id);
        shownNote.current = created;
        onSaved(created, true);
      } else {
        await saving.current;
        dirty.current = false;
        await sendUpdate(noteId, check.title);
      }
      savedTitle.current = check.title;
      setTitle(check.title);
      setTitleLocked(true);
      // Typed details get the focus, ready to write (once they're enabled).
      focusDetails.current = kind === "text";
    } catch (err) {
      failed(err, "The title wasn't saved");
    } finally {
      setBusy(false);
    }
  }

  function changeTags(next: TagSelection) {
    // Tags that would move the note to someone else's notebook (or take it back) are asked about first, then saved straight away.
    const current = liveNote;
    if (current) {
      const move = noteMoveOf(current, selectedTagIds(categories, next), categories);
      if (move && !noteMoveOf(current, selectedTagIds(categories, selection), categories)) {
        setConfirmingMove({ next, ...noteMoveQuestion(current, move) });
        return;
      }
    }
    applyTags(next);
  }

  function applyTags(next: TagSelection, saveNow = false) {
    setSelection(next);
    latest.current.selection = next;
    if (!detailsEditable) return;
    schedule();
    if (saveNow) void flush();
  }

  /**
   * A parent chosen in the Parent pop-up (undefined for none): saved like a tag change (with the 30-second
   * autosave), or straight away side by side, where other open editors' Parent pills need to know it at once
   * (so one can't be put inside a note that's inside it).
   */
  function changeParent(next: number | undefined) {
    setChoosingParent(false);
    setParentId(next);
    latest.current.parentId = next;
    if (!detailsEditable) return;
    schedule();
    if (inColumn) void flush();
  }

  // A parent that's gone (a new note deleted by Cancel in another editor, or deleted on another device) is
  // cleared with no notice, as the server clears its saved note's parent.
  useEffect(() => {
    if (parentId === undefined || notes.some((other) => other.id === parentId)) return;
    setParentId(undefined);
    latest.current.parentId = undefined;
  }, [notes, parentId]);

  /** In stylus mode, Finish ignores finger and palm taps (a stylus or mouse works). */
  function onFinishClick(event: ReactMouseEvent) {
    if (ignoredTap(stylusMode, event)) return;
    void finish();
  }

  /** Outside stylus mode, Ctrl+Enter, Alt+Enter or Cmd+Enter (Mac) anywhere in the editor does the same as Finish. */
  function onEditorKeyDown(event: ReactKeyboardEvent) {
    // Ctrl+P (Cmd+P) prints this note on its own, rather than the whole page.
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "p") {
      event.preventDefault();
      event.stopPropagation();
      printNote();
      return;
    }
    if (pinned || stylusMode || event.key !== "Enter" || !(event.ctrlKey || event.altKey || event.metaKey)) return;
    // Not a new line in the details, and not "accept title".
    event.preventDefault();
    event.stopPropagation();
    if (!busy) void finish();
  }

  /**
   * Saves everything and closes the editor; resolves to false if it stays open (a refused save). With
   * `close` false it only saves, and stays open (to check that it can be finished before closing several).
   */
  async function finish(close = true): Promise<boolean> {
    setBusy(true);
    await flush();
    // The note changed elsewhere: the editor stays open until the user chooses which version to keep.
    if (conflictRef.current) {
      finishAfterConflict.current = close;
      setBusy(false);
      return false;
    }
    // A changed title that hasn't been accepted yet is saved too, rather than lost.
    const check = validateTitle(title);
    if (!titleLocked && noteId !== undefined && check.ok && check.title !== savedTitle.current) {
      try {
        await sendUpdate(noteId, check.title);
      } catch (err) {
        failed(err, "The title wasn't saved");
        if (conflictRef.current) finishAfterConflict.current = close;
        setBusy(false);
        return false;
      }
    }
    if (!close) {
      setBusy(false);
      return true;
    }
    onFinish();
    return true;
  }
  if (finishRef) finishRef.current = (close) => (busyNow.current ? Promise.resolve(false) : finish(close));

  /** After a refused save: this editor's version replaces the one saved elsewhere. */
  function keepMine() {
    base.current = undefined;
    conflictRef.current = false;
    setConflict(false);
    if (finishAfterConflict.current) void finish();
    else void flush();
  }

  /** After a refused save: this editor's unsaved changes are dropped, and it closes (showing the other version). */
  function discardMine() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    dirty.current = false;
    setConflict(false);
    onFinish();
  }

  /** In stylus mode, finger and palm taps on the eraser button are ignored, like Finish. */
  function onEraserClick(event: ReactMouseEvent) {
    if (ignoredTap(stylusMode, event)) return;
    setErasing(!erasing);
  }

  function togglePenMenu(event: ReactMouseEvent) {
    if (ignoredTap(stylusMode, event)) return;
    const rect = penMenuButton.current?.getBoundingClientRect();
    if (penMenu || !rect) setPenMenu(undefined);
    else setPenMenu({ bottom: window.innerHeight - rect.top + 4, left: rect.left });
  }

  useCloseOnOutside(penMenu !== undefined, penMenuRef, () => setPenMenu(undefined));

  /**
   * A pen-thickness menu item: chooses it (for every canvas on this device), goes back to the pen from
   * the eraser or highlighter, and closes the menu.
   */
  function onPenWidthClick(event: ReactMouseEvent, width: number) {
    if (ignoredTap(stylusMode, event)) return;
    setPenWidth(width);
    setErasing(false);
    setHighlighting(false);
    setPenMenu(undefined);
  }

  /** A pen colour (from the dialog, or black from the menu): drawn with from now on, back to the pen. */
  function choosePenColour(colour: string) {
    setPenColour(colour);
    setErasing(false);
    setHighlighting(false);
    setChoosingPenColour(false);
    setPenMenu(undefined);
  }

  /** A highlighter colour (from its dialog): the highlighter is used from now on, instead of the pen or eraser. */
  function chooseHighlighter(colour: string) {
    setHighlighterColour(colour);
    setHighlighting(true);
    setErasing(false);
    setChoosingHighlighter(false);
    setPenMenu(undefined);
  }

  /** Turns to another page (the menu closes). */
  function goToPage(index: number) {
    setPageMenu(undefined);
    setPageIndex(Math.max(0, Math.min(pagesRef.current.length - 1, index)));
  }

  function onPreviousPage(event: ReactMouseEvent) {
    if (ignoredTap(stylusMode, event)) return;
    goToPage(pageIndex - 1);
  }

  /** Next page; on the last page, adds one (unless there are already as many as there can be). */
  function onNextPage(event: ReactMouseEvent) {
    if (ignoredTap(stylusMode, event)) return;
    if (pageIndex < pages.length - 1) goToPage(pageIndex + 1);
    else if (pages.length < MAX_DETAILS_PAGES) addPage();
  }

  /** Adds a blank page after the current one, and turns to it. Saved like any other change. */
  function addPage() {
    setPageMenu(undefined);
    if (pagesRef.current.length >= MAX_DETAILS_PAGES) return;
    const next = [...pagesRef.current];
    next.splice(pageIndex + 1, 0, { key: nextPageKey++ });
    pagesRef.current = next;
    setPages(next);
    setPageIndex(pageIndex + 1);
    setInkChanged(true);
    schedule();
  }

  /** Adds a blank page before the current one, and turns to it. Saved like any other change. */
  function addPageBefore() {
    setPageMenu(undefined);
    if (pagesRef.current.length >= MAX_DETAILS_PAGES) return;
    const next = [...pagesRef.current];
    next.splice(pageIndex, 0, { key: nextPageKey++ });
    pagesRef.current = next;
    setPages(next);
    // The new page is at this position now.
    setPageIndex(pageIndex);
    setInkChanged(true);
    schedule();
  }

  /** Swaps the current page with the next (`1`) or previous (`-1`) one; the view follows the page. */
  function movePage(step: 1 | -1) {
    setPageMenu(undefined);
    const other = pageIndex + step;
    if (other < 0 || other >= pagesRef.current.length) return;
    const next = [...pagesRef.current];
    [next[pageIndex], next[other]] = [next[other]!, next[pageIndex]!];
    pagesRef.current = next;
    setPages(next);
    setPageIndex(other);
    setInkChanged(true);
    schedule();
  }

  /** The current page's image, or "" when it's blank. */
  function currentPageImage(): string {
    return pageImage(pagesRef.current[pageIndex]!, pageIndex);
  }

  /**
   * Takes the current page out of this note (after it has been put elsewhere), and saves straight away.
   * The only page is replaced by a blank one, as a note always has at least one page.
   */
  function removeExtractedPage() {
    const next =
      pagesRef.current.length <= 1 ? [{ key: nextPageKey++ }] : pagesRef.current.filter((_, index) => index !== pageIndex);
    pagesRef.current = next;
    setPages(next);
    setPageIndex(Math.min(pageIndex, next.length - 1));
    dirty.current = true;
    void flush();
  }

  /**
   * Moves the current page into a new note with the given title and tags. The page only leaves
   * this note once the new note is saved.
   */
  async function extractToNewNote(titleText: string, tagIds: number[], thenSetParent = false) {
    setExtracting(undefined);
    if (busyNow.current) return;
    setBusy(true);
    try {
      const created = await offlineApi.addNote({
        titleText,
        tagIds,
        detailsImage: currentPageImage(),
      });
      onOtherNoteSaved(created, true);
      removeExtractedPage();
      setError(undefined);
      // "Save and set parent": the Parent pop-up for the note just made.
      if (thenSetParent) setParentForExtracted({ note: created, tagIds });
    } catch (err) {
      failed(err, "The page wasn't moved");
    } finally {
      setBusy(false);
    }
  }

  /** The parent chosen for the note a page (or selected text) was extracted into: saved to that note, which is not this one. */
  async function setExtractedNoteParent(parent: number | undefined) {
    const target = parentForExtracted;
    setParentForExtracted(undefined);
    if (!target || parent === undefined) return;
    // The note as the app has it now, in case it was changed since it was made.
    const current = notes.find((other) => other.id === target.note.id) ?? target.note;
    try {
      const [first = "", ...more] = detailsPagesOf(current);
      const saved = await offlineApi.updateNote(
        current.id,
        {
          titleText: current.titleText ?? "",
          tagIds: current.tagIds,
          // A note made from selected text has typed details; one made from a page, handwritten.
          ...(current.detailsText !== undefined ? { detailsText: current.detailsText } : { detailsImage: first, detailsMorePages: more }),
          parentId: parent,
          ...dueRequest(dueOf(current)),
        },
        isWaiting(current.id) ? undefined : current.lastModifiedDateTime,
      );
      onOtherNoteSaved(saved, false);
    } catch (err) {
      if (err instanceof ApiError && err.isUnauthorized) onSessionExpired();
      else setError(`The parent wasn't set: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * Moves the current page to the end of another handwritten note. The page only leaves this note once the
   * other note is saved; if that note has changed since this editor got it, nothing is moved.
   */
  async function extractToNote(target: Note) {
    setExtracting(undefined);
    if (busyNow.current) return;
    const targetPages = detailsPagesOf(target);
    if (targetPages.length >= MAX_DETAILS_PAGES) {
      setError(`The page wasn't moved: that note already has ${MAX_DETAILS_PAGES} pages`);
      return;
    }
    setBusy(true);
    try {
      const [first = "", ...more] = [...targetPages, currentPageImage()];
      const saved = await offlineApi.updateNote(
        target.id,
        {
          titleText: target.titleText ?? "",
          tagIds: target.tagIds,
          detailsImage: first,
          detailsMorePages: more,
          ...dueRequest(dueOf(target)),
        },
        isWaiting(target.id) ? undefined : target.lastModifiedDateTime,
      );
      onOtherNoteSaved(saved, false);
      removeExtractedPage();
      setError(undefined);
    } catch (err) {
      failed(err, "The page wasn't moved");
    } finally {
      setBusy(false);
    }
  }

  /** Whether any of the typed details is selected now. */
  function updateHasSelection() {
    const box = detailsRef.current;
    keepCaretOutOfImages();
    setHasSelection(box !== null && box.selectionStart !== box.selectionEnd);
  }
  // The text box's selection can change without an event on it (e.g. selected with the mouse, or the text replaced).
  useEffect(() => {
    if (kind !== "text") return;
    document.addEventListener("selectionchange", updateHasSelection);
    return () => document.removeEventListener("selectionchange", updateHasSelection);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(updateHasSelection, [detailsText]);

  function toggleSelectionMenu(event: ReactMouseEvent) {
    if (ignoredTap(stylusMode, event)) return;
    const rect = selectionMenuButton.current?.getBoundingClientRect();
    if (selectionMenu || !rect) setSelectionMenu(undefined);
    else setSelectionMenu({ bottom: window.innerHeight - rect.top + 4, left: rect.left });
  }

  useCloseOnOutside(selectionMenu !== undefined, selectionMenuRef, () => setSelectionMenu(undefined));

  /** A selection menu item: the selected text (as saved) is to be copied or cut into a new note or another one. */
  function chooseSelectionAction(cut: boolean, where: "new" | "existing") {
    setSelectionMenu(undefined);
    const box = detailsRef.current;
    if (!box || box.selectionStart === box.selectionEnd) return;
    // A selection reaching into an image takes in all of it.
    const { from, to } = imageSafeEdit(box.value, { from: box.selectionStart, to: box.selectionEnd, insert: "" });
    setMovingSelection({ from, to, text: savedSlice(latest.current.detailsText, from, to), cut, where });
  }

  /**
   * Cut: takes the selected text out of this note (after it has been put elsewhere), and saves straight
   * away. If the details have changed since it was chosen, it's left where it is.
   */
  function removeMovedSelection({ from, to, text }: { from: number; to: number; text: string }) {
    if (savedSlice(latest.current.detailsText, from, to) !== text) {
      setError("The selection was copied, not cut: the details changed meanwhile");
      return;
    }
    editDetails(imageSafeEdit(latest.current.detailsText, { from, to, insert: "" }));
    setHasSelection(false);
    dirty.current = true;
    void flush();
  }

  /** "Copy (or cut) selection into a new note": a new long text note with the given title and tags. */
  async function selectionToNewNote(titleText: string, tagIds: number[], thenSetParent = false) {
    const moving = movingSelection;
    setMovingSelection(undefined);
    if (!moving || busyNow.current) return;
    setBusy(true);
    try {
      const created = await offlineApi.addNote({ titleText, tagIds, detailsText: moving.text });
      onOtherNoteSaved(created, true);
      setError(undefined);
      if (moving.cut) removeMovedSelection(moving);
      // "Save and set parent": the Parent pop-up for the note just made.
      if (thenSetParent) setParentForExtracted({ note: created, tagIds });
    } catch (err) {
      failed(err, moving.cut ? "The selection wasn't moved" : "The selection wasn't copied");
    } finally {
      setBusy(false);
    }
  }

  /**
   * "Copy (or cut) selection and append to existing": adds the selected text at the end of another long
   * text note, starting on a new line. Cut takes it out of this note only once the other note is saved;
   * if that note has changed since this window got it, nothing is added.
   */
  async function selectionToNote(target: Note) {
    const moving = movingSelection;
    setMovingSelection(undefined);
    if (!moving || busyNow.current) return;
    const what = moving.cut ? "The selection wasn't moved" : "The selection wasn't copied";
    // The note as the app has it now.
    const current = notes.find((other) => other.id === target.id) ?? target;
    const detailsText = appendOnNewLine(current.detailsText ?? "", moving.text);
    if (detailsText.length > DETAILS_TEXT_MAX_LENGTH) {
      setError(`${what}: that note doesn't have room for it`);
      return;
    }
    setBusy(true);
    try {
      const saved = await offlineApi.updateNote(
        current.id,
        { titleText: current.titleText ?? "", tagIds: current.tagIds, detailsText, ...dueRequest(dueOf(current)) },
        isWaiting(current.id) ? undefined : current.lastModifiedDateTime,
      );
      onOtherNoteSaved(saved, false);
      setError(undefined);
      if (moving.cut) removeMovedSelection(moving);
    } catch (err) {
      // It's the other note that changed, not this one.
      if (err instanceof ApiError && err.isNoteChanged) setError(`${what}: that note has just been changed elsewhere; try again`);
      else failed(err, what);
    } finally {
      setBusy(false);
    }
  }

  /**
   * Deletes the current page, and shows the one before it (or the new first page).
   * Deleting the only page replaces it with a blank one, as a note always has at least one page.
   */
  function deletePage() {
    setConfirmingDeletePage(false);
    const next =
      pagesRef.current.length <= 1 ? [{ key: nextPageKey++ }] : pagesRef.current.filter((_, index) => index !== pageIndex);
    pagesRef.current = next;
    setPages(next);
    setPageIndex(Math.max(0, pageIndex - 1));
    setInkChanged(true);
    schedule();
  }

  function togglePageMenu(event: ReactMouseEvent) {
    if (ignoredTap(stylusMode, event)) return;
    const rect = pageMenuButton.current?.getBoundingClientRect();
    if (pageMenu || !rect) setPageMenu(undefined);
    else setPageMenu({ bottom: window.innerHeight - rect.top + 4, left: rect.left });
  }

  useCloseOnOutside(pageMenu !== undefined, pageMenuRef, () => setPageMenu(undefined));

  function toggleMoreMenu(event: ReactMouseEvent) {
    if (ignoredTap(stylusMode, event)) return;
    const rect = moreMenuButton.current?.getBoundingClientRect();
    if (moreMenu || !rect) setMoreMenu(undefined);
    else {
      // In a narrow column the menu is no wider than the editor (and never past the window's left edge), so its text wraps.
      const editorLeft = Math.max(0, moreMenuButton.current?.closest(".lf-finish")?.getBoundingClientRect().left ?? 0);
      setMoreMenu({ bottom: window.innerHeight - rect.top + 4, right: window.innerWidth - rect.right, "--menu-room": `${rect.right - editorLeft}px` });
    }
  }

  useCloseOnOutside(moreMenu !== undefined, moreMenuRef, () => setMoreMenu(undefined));

  /** A page menu item: ignores finger taps in stylus mode, like the buttons. */
  function menuAction(action: () => void) {
    return (event: ReactMouseEvent) => {
      if (!ignoredTap(stylusMode, event)) action();
    };
  }

  /**
   * The handwritten details as one PNG (the ink on white): each page with writing, cropped to its ink,
   * one under another (lined up on the left), with a thin grey line between pages. Blank pages are left out.
   */
  function exportImage(): string | undefined {
    const parts = pagePads()
      .filter((pad) => pad?.hasInk())
      .map((pad) => pad!.toCanvas("#fff"));
    if (parts.length === 0) return undefined;
    const joined = document.createElement("canvas");
    joined.width = Math.max(...parts.map((part) => part.width));
    joined.height = parts.reduce((total, part) => total + part.height, 0) + EXPORT_PAGE_GAP * (parts.length - 1);
    const context = joined.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, joined.width, joined.height);
    let top = 0;
    parts.forEach((part, index) => {
      if (index > 0) {
        context.fillStyle = "#ccc";
        context.fillRect(0, top - EXPORT_PAGE_GAP / 2 - 1, joined.width, 2);
      }
      context.drawImage(part, 0, top);
      top += part.height + EXPORT_PAGE_GAP;
    });
    return joined.toDataURL("image/png");
  }

  const printView = usePrintView();

  /** Prints the note's title and details (every handwritten page with writing, packed together). */
  function printNote() {
    if (kind === "text") printView.print({ title, text: detailsFromTextBox(detailsText), noteId });
    else
      printView.print({
        title,
        pages: pagePads()
          .filter((pad) => pad?.hasInk())
          .map((pad) => pad!.toCanvas("#fff")),
      });
  }

  /**
   * Exports the handwritten details (every page) as a PNG: through the device's share sheet where the
   * browser can share files (Android), otherwise as a download.
   */
  function onExportClick(event: ReactMouseEvent) {
    if (ignoredTap(stylusMode, event)) return;
    const dataUrl = exportImage();
    if (!dataUrl) return;
    const file = new File([dataUrlToBlob(dataUrl)], exportFileName(title), { type: "image/png" });
    // Shared straight away (no waiting first), as sharing needs the tap that asked for it.
    if (navigator.canShare?.({ files: [file] })) {
      navigator.share({ files: [file] }).catch((err: unknown) => {
        // Closing the share sheet without choosing anything isn't an error.
        if (!(err instanceof DOMException && err.name === "AbortError")) setError(`The image couldn't be shared: ${err instanceof Error ? err.message : String(err)}`);
      });
      return;
    }
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = file.name;
    link.click();
  }

  /** Cancel (new notes only): straight away if there are no details, otherwise after asking. */
  function onCancelClick(event: ReactMouseEvent) {
    if (ignoredTap(stylusMode, event)) return;
    const empty = kind === "text" ? latest.current.detailsText.trim() === "" : !pagePads().some((pad) => pad?.hasInk());
    if (empty) void cancel();
    else setConfirmingCancel(true);
  }

  /** Closes the editor, deleting the note if its title was already saved. Pending details are dropped. */
  async function cancel() {
    setConfirmingCancel(false);
    setBusy(true);
    const dropPending = () => {
      window.clearTimeout(timer.current);
      timer.current = undefined;
      dirty.current = false;
    };
    dropPending();
    await saving.current;
    // A save that failed meanwhile may have rescheduled itself.
    dropPending();
    if (noteId !== undefined) {
      try {
        await offlineApi.deleteNote(noteId);
        // Cancelled: there's nothing of it left to undo.
        forgetUndoFor(noteId);
      } catch (err) {
        failed(err, "The note wasn't deleted");
        setBusy(false);
        return;
      }
    }
    onFinish(noteId !== undefined);
  }

  // ---- Offline for 5 minutes (Specs/long-form.md, "Offline for 5 minutes") ----

  /** A question, menu or pop-up is open: the editor isn't closed by itself under it. */
  const askingSomething =
    confirmingCancel ||
    confirmingDeletePage ||
    choosingParent ||
    choosingDueDate ||
    choosingAlongside ||
    choosingPenColour ||
    choosingHighlighter ||
    parentForExtracted !== undefined ||
    extracting !== undefined ||
    movingSelection !== undefined ||
    pageMenu !== undefined ||
    moreMenu !== undefined ||
    penMenu !== undefined ||
    selectionMenu !== undefined;

  /**
   * An editor of a note that's on the server closes by itself once the app has been offline for 5 minutes,
   * counted from when it was last known to be online (before the device slept, if it did) or from the last
   * change here, whichever is later, and only if nothing was changed here since the connection went and
   * everything is on the server. Anything else keeps it open: what's written offline waits in the outbox.
   * Not in the middle of a stroke, the title, a question or a menu: it's checked again shortly. With typed details
   * locked in stylus mode it doesn't close: it opens again read only, as if it had been opened offline.
   */
  function closeIfOfflineTooLong() {
    if (readOnly || noteId === undefined || noteId <= 0) return;
    if (!isOffline()) {
      // Online again with everything sent: earlier offline changes no longer keep it open next time.
      if (!isWaiting(noteId)) editedOffline.current = false;
      // The app only notices it's offline when something fails to reach the server, and an editor left alone
      // sends nothing; a dropped connection can also look open for minutes. So it asks: at once with the
      // live-updates connection gone, otherwise every minute.
      if (!isLiveConnected() || Date.now() - lastServerCheck.current >= SERVER_CHECK_MS) {
        lastServerCheck.current = Date.now();
        void checkServer().then(() => {
          if (isOffline()) closeCheck.current();
        });
      }
      return;
    }
    const online = lastOnlineAt();
    if (editedOffline.current || dirty.current || timer.current !== undefined || isWaiting(noteId)) return;
    if (Date.now() - Math.max(lastEdit.current, online) < OFFLINE_CLOSE_MS) return;
    if (busyNow.current || conflictRef.current || !titleLocked || askingSomething || pagePads().some((pad) => pad?.drawing())) return;
    // Typed details locked in stylus mode: it stays open, but read only, until it's back online and fetched again.
    if (kind === "text" && stylusMode && detailsLocked && onOfflineReadOnly && shownNote.current) {
      onOfflineReadOnly(shownNote.current);
      return;
    }
    onNotice(`"${withoutMarkers(savedTitle.current)}" was closed after 5 minutes offline. It can be read while offline, and edited once you're back online.`);
    void finish();
  }
  const closeCheck = useRef(closeIfOfflineTooLong);
  closeCheck.current = closeIfOfflineTooLong;
  useEffect(() => {
    const id = window.setInterval(() => closeCheck.current(), OFFLINE_CHECK_MS);
    // Woken up: checked as soon as the app knows whether it's online.
    const stop = onWoken(() => closeCheck.current());
    return () => {
      window.clearInterval(id);
      stop();
    };
  }, []);

  // Locked by another window: it keeps up with that window's saves (each one reloads the notes), and closes if the note is gone.
  useEffect(() => {
    if (!locked || handingOver.current || noteId === undefined) return;
    const found = notes.find((other) => other.id === noteId);
    if (!found || lifetimeOf(found) === LIFETIME_BIN) {
      onNotice("That note has been deleted.");
      onFinish();
      return;
    }
    applyVersion(found);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes, locked]);

  // Its offline changes clashed with others and were saved as a new note: this editor closes, as after "Discard mine".
  const discardRef = useRef(discardMine);
  discardRef.current = discardMine;
  useEffect(() => onOfflineCopied((copied) => copied === noteIdRef.current && discardRef.current()), []);

  // Locked just now: the "updated" line counts from here. And once the padlock's tap has taken the note, typed details in stylus mode are unlocked too.
  const wasLocked = useRef(locked);
  useEffect(() => {
    if (locked && !wasLocked.current) setUpdatedAt(Date.now());
    if (!locked && wasLocked.current && tappedPadlock.current) {
      tappedPadlock.current = false;
      if (kind === "text" && stylusMode) setDetailsLocked(false);
    }
    wasLocked.current = locked;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked]);

  // The suggested title starts selected, so typing replaces it (Accept title keeps it).
  useEffect(() => {
    if (!suggestTitle) return;
    titleRef.current?.focus();
    titleRef.current?.select();
  }, [suggestTitle]);

  // After accepting the title, move into the typed details.
  useEffect(() => {
    if (detailsEditable && !busy && focusDetails.current) {
      focusDetails.current = false;
      detailsRef.current?.focus();
    }
  }, [detailsEditable, busy]);

  /** Back to editing the title (the details lock); pending details are saved first. */
  async function editTitle() {
    if (busy) return;
    await flush();
    setTitleLocked(false);
    requestAnimationFrame(() => titleRef.current?.focus());
  }

  /** Why nothing can be changed, in the bottom row: read only here, or another window editing the note. */
  /**
   * Why the note isn't white in the notes list, in that colour ("Waiting", "Archived", "Bin", or the tag that
   * tints it): after the pages (or the scissors), in a slot taking the row's free space. Only shown whole: if it
   * doesn't fit, it wraps onto the slot's hidden second line.
   */
  const colour = (() => {
    const current = notes.find((each) => each.id === noteId) ?? note;
    return current && noteColour(current, categories);
  })();
  const colourPane = colour && (
    <div className="lf-colour-slot">
      <span className="lf-colour-spacer" aria-hidden />
      <span
        className={["lf-colour", colour.lifetime].filter(Boolean).join(" ")}
        style={colour.background ? { background: colour.background } : undefined}
        title={`Its colour in the notes list: ${colour.reason}`}
        data-testid="long-note-colour"
      >
        {colour.reason}
      </span>
    </div>
  );

  /**
   * Whether anything differs from when the editor opened: the title as typed (accepted or not), the details,
   * tags, parent and due date; and a new note once it's been created.
   */
  const changed =
    (isNew && noteId !== undefined) ||
    inkChanged ||
    title !== opened.title ||
    detailsText !== opened.detailsText ||
    selectedTagIds(categories, selection).sort().join() !== opened.tagIds ||
    parentId !== opened.parentId ||
    !sameDue(dueDate, opened.dueDate);

  const statusLine = readOnlyNow ? (
    <ReadOnlyLine readOnly={readOnlyNow} />
  ) : (
    locked && (
      <UpdatedLine taking={lock.status === "taking"} connected={lock.connected} since={updatedAt} updates={updateCount} holderName={lock.holderName} />
    )
  );


  return (
    <div
      className={["long-form-editor", inColumn && "in-column", ...placeClasses(columnPlace), pinned && "pinned", held && "held", locked && "locked-elsewhere"].filter(Boolean).join(" ")}
      aria-hidden={held || undefined}
      data-column={column}
      style={pinned ? undefined : inColumn ? (column === undefined ? undefined : { gridColumn: column + 1 }) : { bottom }}
      role="dialog"
      aria-label="Long note"
      // Capture, so it's handled before the title box's own Enter (accept title).
      onKeyDownCapture={onEditorKeyDown}
      onPointerDownCapture={onInteract}
      onFocusCapture={onInteract}
    >
      <div className="lf-title-row">
        <input
          ref={titleRef}
          type="text"
          aria-label="Long note title"
          placeholder="Title"
          value={title}
          maxLength={TITLE_MAX_LENGTH}
          autoComplete="off"
          autoFocus={!titleLocked}
          // Read-only rather than disabled while locked, so a click on it can start editing the title.
          readOnly={titleLocked}
          title={titleLocked ? "Click to edit the title" : undefined}
          disabled={busy || locked}
          onClick={() => {
            if (titleLocked) void editTitle();
          }}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !titleLocked) void acceptTitle();
          }}
        />
        {titleLocked ? (
          <button
            type="button"
            className="icon-button"
            aria-label="Edit title"
            title="Edit title"
            disabled={busy || locked}
            onClick={() => void editTitle()}
          >
            <FontAwesomeIcon icon={faPen} />
          </button>
        ) : (
          <>
            {/* Empties the title box (nothing is saved until the title is accepted). */}
            <button
              type="button"
              className="icon-button"
              aria-label="Clear title"
              title="Clear title"
              disabled={busy || locked || title === ""}
              onClick={() => {
                setTitle("");
                titleRef.current?.focus();
              }}
            >
              <FontAwesomeIcon icon={faDeleteLeft} />
            </button>
            <button
              type="button"
              className="icon-button primary"
              aria-label="Accept title"
              title="Accept title"
              disabled={busy || locked}
              onClick={() => void acceptTitle()}
            >
              <FontAwesomeIcon icon={faCheck} />
            </button>
          </>
        )}
        {/* Print is in the "…" menu, by Finish. */}
        {printView.view}
      </div>

      {/*
        The note's tags and parent are shown in the add area, below the editor, while it's in "Tags for this
        Long note" mode (see Specs/long-form.md): drawn there from here, so they stay this editor's.
      */}
      {tagsPanel &&
        createPortal(
          <MixedTagPicker
            collapsed={tagsPanel.collapsed}
            onCollapsedChange={tagsPanel.onCollapsedChange}
            categories={categories}
            selection={selection}
            onChange={changeTags}
            // A note shared with you keeps its owner's tags ("Shared with me"): only your own can change. Unless it's
            // your own note in their notebook; and your own note can move into a tag shared with you; both only online.
            disabled={busy || locked}
            lockedCategoryIds={(liveNote?.shared && !liveNote.shared.yours) || offline ? SHARED_CATEGORY_LOCK : undefined}
            lockedTags={creatorTagLock(liveNote)}
            showSharing
            lastRow={
              <div className="tag-pill-row" role="group" aria-label="Parent">
                <span className="tag-pill-category">Parent</span>
                <ParentPill notes={notes} parentId={parentId} disabled={busy || locked} onClick={() => setChoosingParent(true)} />
              </div>
            }
          />,
          tagsPanel.host,
        )}

      <div
        className={!titleDone ? "lf-details locked" : locked ? "lf-details elsewhere" : "lf-details"}
        // Clicking the locked details while the title is being edited accepts the title (as its button does).
        onClick={() => {
          if (!titleLocked && !busy && !locked) void acceptTitle();
        }}
      >
        {kind === "text" ? (
          // Exactly overlapping layers: the formatted text underneath, the real text box on top with
          // invisible text, so typing, the cursor and selection work as usual, and above that only the
          // tickboxes and links, to click on. Every letter is the same width in all three (see .lf-text in
          // styles.css), so the cursor lines up with what's shown.
          <div className="lf-text">
            <div className="lf-text-display" ref={displayRef} aria-hidden>
              <FormattedText text={detailsText} showMarkers details links noteId={noteId} />
              {/* A last empty line still takes its height, as it does in the text box. */}
              {detailsText.endsWith("\n") && " "}
            </div>
            <textarea
              ref={detailsRef}
              aria-label="Details"
              placeholder={titleDone ? DETAILS_PLACEHOLDER : LOCKED_DETAILS_PLACEHOLDER}
              value={detailsText}
              // The limit is on the details as saved: images' filler lines don't count.
              maxLength={DETAILS_TEXT_MAX_LENGTH + detailsText.length - detailsFromTextBox(detailsText).length}
              disabled={!titleDone}
              // Locked by another window, or by the padlock (stylus mode): it can't be typed in, so tapping it doesn't bring up the keyboard.
              readOnly={locked || (stylusMode && detailsLocked)}
              onChange={(event) => onDetailsInput(event.currentTarget, event.nativeEvent as InputEvent)}
              onCompositionStart={() => (composing.current = true)}
              onCompositionEnd={onDetailsCompositionEnd}
              onPaste={onDetailsPaste}
              onClick={onDetailsClick}
              onKeyDown={(event) => {
                if (templateMenuKey(event)) return;
                // Tab types a tab character (replacing any selection) instead of moving the focus; Shift+Tab still moves it.
                if (event.key !== "Tab" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                const { selectionStart, selectionEnd, value } = event.currentTarget;
                const tab = { from: selectionStart, to: selectionEnd, insert: "\t" };
                // Not inside template text.
                if (templateSafeEdit(value, tab) === tab) editDetails(tab);
              }}
              onSelect={updateHasSelection}
              onCopy={(event) => onDetailsCopy(event, false)}
              onCut={(event) => onDetailsCopy(event, true)}
              onScroll={(event) => {
                if (displayRef.current) displayRef.current.scrollTop = event.currentTarget.scrollTop;
                if (targetsRef.current) targetsRef.current.scrollTop = event.currentTarget.scrollTop;
                if (templateMenu) placeTemplateMenu();
              }}
            />
            {/* Above the text box: the tickboxes (while the details can be changed) and links, to click on. */}
            {titleDone && (
              <div
                className="lf-text-targets"
                ref={(layer) => {
                  targetsRef.current = layer;
                  if (layer && detailsRef.current) layer.scrollTop = detailsRef.current.scrollTop;
                }}
                aria-hidden
              >
                <DetailsTargets
                  text={detailsText}
                  onToggle={detailsEditable ? toggleTickbox : undefined}
                  onPick={canInsertTemplate ? openTemplateMenuAtLine : undefined}
                  anchorLine={templateMenu ? detailsText.slice(0, templateMenu.lineStart).split("\n").length - 1 : undefined}
                />
                {detailsText.endsWith("\n") && " "}
              </div>
            )}
            {templateMenu && (
              <div
                ref={templateMenuRef}
                className="template-menu"
                role="listbox"
                aria-label="Templates"
                style={templateMenuPlace ?? { visibility: "hidden" }}
                // The text box keeps the focus (and a phone its keyboard), so choosing is an edit of it.
                onMouseDown={(event) => event.preventDefault()}
              >
                {sortedTemplateList.map((template, index) => (
                  <div
                    key={template.id}
                    role="option"
                    aria-selected={index === templateMenu.active}
                    className={index === templateMenu.active ? "template-menu-item active" : "template-menu-item"}
                    onMouseEnter={() => setTemplateMenu({ ...templateMenu, active: index })}
                    onClick={() => chooseTemplate(template)}
                  >
                    {template.name}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          pages.map((page, index) => (
            // Every page's canvas stays, stacked; only the current one is shown (and can be written on).
            <div key={page.key} className={index === pageIndex ? "lf-page" : "lf-page hidden"}>
              <StylusPad
                ref={(handle) => {
                  if (handle) pads.current.set(page.key, handle);
                  else pads.current.delete(page.key);
                }}
                fill
                shown={index === pageIndex}
                label="Details of the long note"
                disabled={!detailsEditable || index !== pageIndex}
                colour={penColour}
                highlighter={highlighting ? highlighterColour : undefined}
                erasing={erasing}
                initialImage={page.image}
                onLoadError={() => {
                  setLoadFailed(true);
                  setError(`Page ${index + 1}'s handwriting couldn't be loaded, so this note can't be changed here. Close it and open it again.`);
                }}
                onInk={() => {
                  setInkChanged(true);
                  schedule();
                }}
                onInkChange={(inked) =>
                  setInkedPages((was) => {
                    if (was.has(page.key) === inked) return was;
                    const next = new Set(was);
                    if (inked) next.add(page.key);
                    else next.delete(page.key);
                    return next;
                  })
                }
              />
            </div>
          ))
        )}
        {kind === "image" && (
          <>
            {/* Floating above the handwriting, at its left and right edges; the page menu has them too. */}
            <button
              type="button"
              className="lf-page-edge left"
              aria-label="Previous page"
              title="Previous page"
              disabled={busy || !titleDone || pageIndex === 0}
              onClick={onPreviousPage}
            >
              <FontAwesomeIcon icon={faChevronLeft} />
            </button>
            <button
              type="button"
              className="lf-page-edge right"
              aria-label="Next page"
              title={atPageLimit && pageIndex === pages.length - 1 ? PAGE_LIMIT_HINT : "Next page"}
              disabled={busy || !titleDone || ((atPageLimit || locked) && pageIndex === pages.length - 1)}
              onClick={onNextPage}
            >
              <FontAwesomeIcon icon={faChevronRight} />
            </button>
          </>
        )}
        {!titleDone && kind === "image" && (
          <p className="lf-locked-hint">{noteId === undefined ? "Accept the title to write the details" : "Accept the title to keep writing"}</p>
        )}
      </div>

      {error && (
        <p className="save-error" role="alert">
          {error}
        </p>
      )}

      <div className="lf-finish">
        {/* At the far left, then the pen thicknesses and the pages; Export, the due date, Cancel, the padlock and Finish are at the far right. */}
        {kind === "image" && (
          <>
          <button
            type="button"
            className={erasing ? "icon-button primary lf-eraser" : "icon-button lf-eraser"}
            aria-label="Eraser"
            aria-pressed={erasing}
            title={erasing ? "Eraser on: tap to draw again" : "Eraser"}
            disabled={busy || !detailsEditable}
            onClick={onEraserClick}
          >
            <FontAwesomeIcon icon={faEraser} />
          </button>
          {/*
           * One button (a scribble, or a highlighter while that's in use) that opens the pen menu above it:
           * the pen thicknesses, then the pen colour, black, and the highlighter.
           */}
          <div className="lf-pen-menu" ref={penMenuRef}>
            <button
              ref={penMenuButton}
              type="button"
              className={highlighting ? "icon-button lf-highlighting" : "icon-button"}
              style={highlighting ? { background: highlighterColour } : undefined}
              aria-label="Pen thickness"
              title={highlighting ? "Highlighter" : `Pen thickness: ${penWidth}px`}
              aria-haspopup="menu"
              aria-expanded={penMenu !== undefined}
              disabled={busy || !detailsEditable}
              onClick={togglePenMenu}
            >
              {highlighting ? (
                <FontAwesomeIcon icon={faHighlighter} />
              ) : (
                <ScribbleIcon colour={penColour === BLACK_PEN ? undefined : penColour} />
              )}
            </button>
            {penMenu && (
              <div className="tag-dropdown-list lf-pen-menu-list" role="menu" aria-label="Pen thickness" style={penMenu}>
                {PEN_WIDTHS.map((width) => (
                  <button
                    key={width}
                    type="button"
                    role="menuitemradio"
                    aria-checked={!highlighting && penWidth === width}
                    aria-label={`Pen thickness ${width}px`}
                    className={penWidth === width ? "tag-option chosen" : "tag-option"}
                    onClick={(event) => onPenWidthClick(event, width)}
                  >
                    <span className="lf-pen-check" aria-hidden>
                      {!highlighting && penWidth === width && <FontAwesomeIcon icon={faCheck} />}
                    </span>
                    <span className="lf-pen-sample" style={{ height: width }} />
                    <span className="lf-pen-size">{width}px</span>
                  </button>
                ))}
                <div className="lf-pen-menu-divider" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="tag-option"
                  onClick={menuAction(() => {
                    setPenMenu(undefined);
                    setChoosingPenColour(true);
                  })}
                >
                  <span className="lf-pen-check" aria-hidden />
                  <span className="lf-pen-swatch" style={{ background: penColour }} aria-hidden />
                  Pen colour…
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="tag-option"
                  disabled={!highlighting && penColour === BLACK_PEN}
                  onClick={menuAction(() => choosePenColour(BLACK_PEN))}
                >
                  <span className="lf-pen-check" aria-hidden />
                  <span className="lf-pen-swatch" style={{ background: BLACK_PEN }} aria-hidden />
                  Black pen
                </button>
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={highlighting}
                  className="tag-option"
                  onClick={menuAction(() => {
                    setPenMenu(undefined);
                    setChoosingHighlighter(true);
                  })}
                >
                  <span className="lf-pen-check" aria-hidden>
                    {highlighting && <FontAwesomeIcon icon={faCheck} />}
                  </span>
                  <span className="lf-pen-swatch light" style={{ background: highlighterColour }} aria-hidden />
                  Highlighter…
                </button>
              </div>
            )}
          </div>
          <div className="lf-pages" role="group" aria-label="Pages">
            <span className="lf-page-count" title={`Page ${pageIndex + 1} of ${pages.length}`}>
              {pageIndex + 1}/{pages.length}
            </span>
            <div className="lf-page-menu" ref={pageMenuRef}>
              <button
                ref={pageMenuButton}
                type="button"
                className="icon-button"
                aria-label="Page options"
                title="Page options"
                aria-haspopup="menu"
                aria-expanded={pageMenu !== undefined}
                disabled={busy || !titleDone}
                onClick={togglePageMenu}
              >
                <FontAwesomeIcon icon={faCopy} />
              </button>
              {pageMenu && (
                <div className="tag-dropdown-list lf-page-menu-list" role="menu" aria-label="Page options" style={pageMenu}>
                  {/* Where the page counter goes when the row is too narrow for it. */}
                  <div className="lf-page-menu-line" role="presentation">
                    Page {pageIndex + 1} of {pages.length}
                  </div>
                  <button type="button" role="menuitem" className="tag-option" disabled={pageIndex === 0} onClick={menuAction(() => goToPage(pageIndex - 1))}>
                    Previous page
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="tag-option"
                    disabled={(atPageLimit || locked) && pageIndex === pages.length - 1}
                    title={atPageLimit && pageIndex === pages.length - 1 ? PAGE_LIMIT_HINT : undefined}
                    onClick={onNextPage}
                  >
                    Next page
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="tag-option"
                    disabled={atPageLimit || locked}
                    title={atPageLimit ? PAGE_LIMIT_HINT : undefined}
                    onClick={menuAction(addPage)}
                  >
                    Add page after this one
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="tag-option"
                    disabled={atPageLimit || locked}
                    title={atPageLimit ? PAGE_LIMIT_HINT : undefined}
                    onClick={menuAction(addPageBefore)}
                  >
                    Add page before this one
                  </button>
                  {pages.length > 1 && pageIndex < pages.length - 1 && (
                    <button type="button" role="menuitem" className="tag-option" disabled={locked} onClick={menuAction(() => movePage(1))}>
                      Switch with next page
                    </button>
                  )}
                  {pages.length > 1 && pageIndex > 0 && (
                    <button type="button" role="menuitem" className="tag-option" disabled={locked} onClick={menuAction(() => movePage(-1))}>
                      Switch with previous page
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    className="tag-option"
                    disabled={locked}
                    onClick={menuAction(() => {
                      setPageMenu(undefined);
                      setExtracting("new");
                    })}
                  >
                    Extract this page to a new note
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="tag-option"
                    // It changes another note already on the server, from this device's copy of it: not offline.
                    disabled={locked || offline}
                    title={offline ? "Not available offline" : undefined}
                    onClick={menuAction(() => {
                      setPageMenu(undefined);
                      setExtracting("existing");
                    })}
                  >
                    Extract this page to another note
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="tag-option"
                    disabled={locked}
                    onClick={menuAction(() => {
                      setPageMenu(undefined);
                      setConfirmingDeletePage(true);
                    })}
                  >
                    Delete this page
                  </button>
                </div>
              )}
            </div>
          </div>
          {colourPane}
          {statusLine}
          </>
        )}
        {/* Typed details: the scissors, at the far left, for copying or cutting the selected text into another note. */}
        {kind === "text" && (
          <div className="lf-selection-menu" ref={selectionMenuRef}>
            <button
              ref={selectionMenuButton}
              type="button"
              className="icon-button lf-scissors"
              aria-label="Copy or cut the selection"
              title={hasSelection ? "Copy or cut the selection into another note" : "Select some text to copy or cut it into another note"}
              aria-haspopup="menu"
              aria-expanded={selectionMenu !== undefined}
              disabled={busy || !hasSelection}
              onClick={toggleSelectionMenu}
            >
              <FontAwesomeIcon icon={faScissors} />
            </button>
            {selectionMenu && (
              <div className="tag-dropdown-list lf-selection-menu-list" role="menu" aria-label="Selection options" style={selectionMenu}>
                <button type="button" role="menuitem" className="tag-option" onClick={menuAction(() => chooseSelectionAction(false, "new"))}>
                  Copy selection to new note
                </button>
                <button type="button" role="menuitem" className="tag-option" disabled={!detailsEditable} onClick={menuAction(() => chooseSelectionAction(true, "new"))}>
                  Cut selection into new note
                </button>
                {/* These change another note already on the server, from this device's copy of it: not offline. */}
                <button
                  type="button"
                  role="menuitem"
                  className="tag-option"
                  disabled={offline}
                  title={offline ? "Not available offline" : undefined}
                  onClick={menuAction(() => chooseSelectionAction(false, "existing"))}
                >
                  Copy selection and append to existing
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="tag-option"
                  disabled={!detailsEditable || offline}
                  title={offline ? "Not available offline" : undefined}
                  onClick={menuAction(() => chooseSelectionAction(true, "existing"))}
                >
                  Cut selection and append to existing
                </button>
              </div>
            )}
          </div>
        )}
        {kind === "text" && colourPane}
        {/* Typed details: the "updated" line, just before Cancel, the padlock, "…" and Finish. */}
        {kind === "text" && statusLine}
        <div className="lf-finish-end">
        {/* Side by side: whether new regular notes go inside this note. */}
        {parentButton && (
          <button
            type="button"
            className={parentButton.selected ? "icon-button lf-parent-button selected" : "icon-button lf-parent-button"}
            aria-label="New notes go inside this note"
            aria-pressed={parentButton.selected}
            title={parentButton.hint ?? (parentButton.selected ? "New notes go inside this note: tap to stop" : "Put new notes inside this note")}
            disabled={busy || parentButton.hint !== undefined}
            onClick={(event) => {
              if (!ignoredTap(stylusMode, event)) parentButton.onToggle();
            }}
          >
            {parentButton.selected ? <BullseyeArrowIcon /> : <FontAwesomeIcon icon={faBullseye} />}
          </button>
        )}
        {isNew && (
          <button
            type="button"
            className="icon-button"
            aria-label="Cancel"
            // A note already on the server (positive id) can't be deleted offline.
            disabled={busy || locked || (offline && noteId !== undefined && noteId > 0)}
            title={locked ? (lock.holderName ? `${lock.holderName} is editing this note` : "Being edited in another window") : offline && noteId !== undefined && noteId > 0 ? "Not available offline" : "Cancel"}
            onClick={onCancelClick}
          >
            <FontAwesomeIcon icon={faX} />
          </button>
        )}
        {/*
          The padlock: for typed details in stylus mode, closed until it's tapped, so a stray tap doesn't bring up
          the keyboard. It's also the lock between windows: closed when another window is editing the note (tap to
          edit here; a spinner while this window waits for that one), and open as a sign when this window is
          editing a note that another window has open too.
        */}
        {readOnlyNow ? (
          <button
            type="button"
            className="icon-button lf-padlock lf-padlock-sign"
            aria-label="Read only"
            aria-disabled
            title={readOnlyText(readOnlyNow)}
            tabIndex={-1}
          >
            <FontAwesomeIcon icon={faLock} />
          </button>
        ) : locked ? (
          <button
            type="button"
            className="icon-button lf-padlock"
            aria-label="Edit the note here"
            title={
              !lock.connected
                ? "Can't reach the server, so this window can't take over"
                : lock.status === "taking"
                  ? `Waiting for ${lock.holderName ?? "the other window"} to save… tap to take over now`
                  : `${lock.holderName ? `${lock.holderName} is editing this note` : "Being edited in another window"}: tap to edit here`
            }
            disabled={!lock.connected}
            onClick={() => {
              tappedPadlock.current = true;
              lock.claim();
            }}
          >
            <FontAwesomeIcon icon={lock.status === "taking" ? faSpinner : faLock} spin={lock.status === "taking"} />
          </button>
        ) : kind === "text" && stylusMode ? (
          <button
            type="button"
            className="icon-button lf-padlock"
            aria-label="Unlock the details for typing"
            aria-pressed={!detailsLocked}
            title={`${detailsLocked ? "Locked: tap to type in the details" : "Unlocked: tap to lock the details"}${lock.othersOpen ? " (also open in another window)" : ""}`}
            onClick={() => setDetailsLocked(!detailsLocked)}
          >
            <FontAwesomeIcon icon={detailsLocked ? faLock : faLockOpen} />
          </button>
        ) : (
          lock.othersOpen && (
            <button
              type="button"
              className="icon-button lf-padlock lf-padlock-sign"
              aria-label="Also open in another window"
              aria-disabled
              title="Also open in another window: you're editing it here"
              tabIndex={-1}
            >
              <FontAwesomeIcon icon={faLockOpen} />
            </button>
          )
        )}
        {/* The "…" menu: Print, Export, Open a tab alongside and the due date. */}
        <div className="lf-more-menu" ref={moreMenuRef}>
          <button
            ref={moreMenuButton}
            type="button"
            className="icon-button"
            aria-label="More options"
            title="More options"
            aria-haspopup="menu"
            aria-expanded={moreMenu !== undefined}
            onClick={toggleMoreMenu}
          >
            <FontAwesomeIcon icon={faEllipsis} />
          </button>
          {moreMenu && (
            <div className="tag-dropdown-list lf-more-menu-list" role="menu" aria-label="More options" style={moreMenu}>
              {/* Prints the title and details on their own. */}
              <button type="button" role="menuitem" className="tag-option" onClick={menuAction(() => {
                setMoreMenu(undefined);
                printNote();
              })}>
                <span className="lf-more-icon" aria-hidden>
                  <FontAwesomeIcon icon={faPrint} />
                </span>
                Print
              </button>
              {kind === "image" && (
                <button
                  type="button"
                  role="menuitem"
                  className="tag-option"
                  disabled={busy || !titleDone || !padHasInk}
                  title={!titleDone ? "Accept the title first" : !padHasInk ? "Nothing has been written yet" : undefined}
                  onClick={(event) => {
                    if (ignoredTap(stylusMode, event)) return;
                    setMoreMenu(undefined);
                    onExportClick(event);
                  }}
                >
                  <span className="lf-more-icon" aria-hidden>
                    <FontAwesomeIcon icon={faShareFromSquare} />
                  </span>
                  Export as image
                </button>
              )}
              {/* One-tab mode, wide enough for side by side. */}
              {alongside && (
                <button
                  type="button"
                  role="menuitem"
                  className="tag-option"
                  disabled={busy || alongside.hint !== undefined}
                  title={alongside.hint}
                  onClick={menuAction(() => {
                    setMoreMenu(undefined);
                    setChoosingAlongside(true);
                  })}
                >
                  <span className="lf-more-icon" aria-hidden>
                    <FontAwesomeIcon icon={faTableColumns} />
                  </span>
                  Open a tab alongside
                </button>
              )}
              {/* Side by side: leave it, with this note open in one tab. */}
              {expand && (
                <button
                  type="button"
                  role="menuitem"
                  className="tag-option"
                  disabled={busy || expand.hint !== undefined}
                  title={expand.hint}
                  onClick={menuAction(() => {
                    setMoreMenu(undefined);
                    expand.onExpand();
                  })}
                >
                  <span className="lf-more-icon" aria-hidden>
                    <FontAwesomeIcon icon={faUpRightAndDownLeftFromCenter} />
                  </span>
                  Expand this note across all columns
                </button>
              )}
              {/* A temporary tab with the note and everything under it, in hierarchy. */}
              {hierarchy && (
                <button
                  type="button"
                  role="menuitem"
                  className="tag-option"
                  disabled={busy || hierarchy.hint !== undefined}
                  title={hierarchy.hint}
                  onClick={menuAction(() => {
                    setMoreMenu(undefined);
                    hierarchy.onView();
                  })}
                >
                  <span className="lf-more-icon" aria-hidden>
                    <FontAwesomeIcon icon={faSitemap} />
                  </span>
                  View complete hierarchy
                </button>
              )}
              {/* The same, in a column next to this editor, which stays open. */}
              {hierarchy?.beside && (
                <button
                  type="button"
                  role="menuitem"
                  className="tag-option"
                  disabled={busy || hierarchy.hint !== undefined}
                  title={hierarchy.hint}
                  onClick={menuAction(() => {
                    setMoreMenu(undefined);
                    hierarchy.beside?.onView();
                  })}
                >
                  <span className="lf-more-icon" aria-hidden>
                    <FontAwesomeIcon icon={faSitemap} />
                  </span>
                  {hierarchy.beside.label}
                </button>
              )}
              {/* Only its owner sets the note's due date. With one set, it's shown under the option. */}
              {!note?.shared && (
                <button
                  type="button"
                  role="menuitem"
                  className="tag-option"
                  disabled={busy || locked || noteId === undefined}
                  title={noteId === undefined ? "Accept the title first" : undefined}
                  onClick={menuAction(() => {
                    setMoreMenu(undefined);
                    setChoosingDueDate(true);
                  })}
                >
                  <span className="lf-more-icon" aria-hidden>
                    <FontAwesomeIcon icon={faAlarmClock} />
                  </span>
                  <span className="lf-more-label">
                    {dueDate ? "Change due date" : "Set due date"}
                    {dueDate && <span className="lf-more-detail">{dueTitle(dueDate)}</span>}
                  </span>
                </button>
              )}
              {/* Finished (as Finish does), then the note's Lifetime changes. */}
              {!pinned &&
                lifetime &&
                [
                  lifetime.waiting && { change: "Waiting" as const, label: "Set Waiting and Finish", icon: faHourglass },
                  lifetime.archive && { change: "Archived" as const, label: "Archive and Finish", icon: faBoxArchive },
                ].map(
                  (option) =>
                    option && (
                      <button
                        key={option.change}
                        type="button"
                        role="menuitem"
                        className="tag-option"
                        disabled={busy || locked || lifetime.hint !== undefined}
                        title={lifetime.hint}
                        onClick={menuAction(() => {
                          setMoreMenu(undefined);
                          lifetime.onChoose(option.change);
                        })}
                      >
                        <span className="lf-more-icon" aria-hidden>
                          <FontAwesomeIcon icon={option.icon} />
                        </span>
                        {option.label}
                      </button>
                    ),
                )}
            </div>
          )}
        </div>
        {!pinned && (
          <button
            type="button"
            // An outline button until something has changed since the editor opened, then solid green.
            className={changed ? "icon-button primary" : "icon-button"}
            aria-label="Finish"
            disabled={busy}
            title={stylusMode ? "Finish" : "Finish (Ctrl+Enter)"}
            onClick={onFinishClick}
          >
            <FontAwesomeIcon icon={faCircleCheck} />
          </button>
        )}
        </div>
      </div>

      {choosingAlongside && alongside && (
        <AlongsideDialog
          choices={alongside.choices}
          initial={alongside.initial}
          onOpen={(tabId) => {
            setChoosingAlongside(false);
            alongside.onOpen(tabId);
          }}
          onCancel={() => setChoosingAlongside(false)}
        />
      )}
      {choosingDueDate && (
        <DueDateDialog
          due={dueDate}
          waiting={(() => {
            const current = notes.find((each) => each.id === noteId) ?? note;
            return current !== undefined && lifetimeOf(current) === LIFETIME_WAITING;
          })()}
          onSet={changeDueDate}
          onCancel={() => setChoosingDueDate(false)}
        />
      )}
      {choosingParent && (
        <ParentDialog
          notes={notes}
          categories={categories}
          noteOrder={noteOrder}
          parentId={parentId}
          childId={noteId}
          owner={note?.shared ? { id: note.shared.ownerId, name: note.shared.ownerName } : sharedTagsOwner(categories, selection)}
          onSet={changeParent}
          onCancel={() => setChoosingParent(false)}
        />
      )}
      {choosingPenColour && (
        <PenColourDialog
          colour={penColour}
          onChoose={(colour, event) => {
            if (!ignoredTap(stylusMode, event)) choosePenColour(colour);
          }}
          onCancel={() => setChoosingPenColour(false)}
        />
      )}
      {choosingHighlighter && (
        <PenColourDialog
          title="Highlighter colour"
          colours={HIGHLIGHTER_COLOURS}
          light
          colour={highlighting ? highlighterColour : undefined}
          onChoose={(colour, event) => {
            if (!ignoredTap(stylusMode, event)) chooseHighlighter(colour);
          }}
          onCancel={() => setChoosingHighlighter(false)}
        />
      )}
      {extracting === "new" && <NewNoteTitleDialog categories={categories} initialSelection={selection} onCreate={(titleText, tagIds) => void extractToNewNote(titleText, tagIds)} onCreateAndSetParent={(titleText, tagIds) => void extractToNewNote(titleText, tagIds, true)} onCancel={() => setExtracting(undefined)} />}
      {parentForExtracted && (
        <ParentDialog
          notes={notes}
          categories={categories}
          noteOrder={noteOrder}
          parentId={undefined}
          childId={parentForExtracted.note.id}
          owner={sharedOwnerOfTags(categories, parentForExtracted.tagIds)}
          onSet={(parent) => void setExtractedNoteParent(parent)}
          onCancel={() => setParentForExtracted(undefined)}
        />
      )}
      {movingSelection?.where === "new" && (
        <NewNoteTitleDialog
          categories={categories}
          initialSelection={selection}
          onCreate={(titleText, tagIds) => void selectionToNewNote(titleText, tagIds)}
          onCreateAndSetParent={(titleText, tagIds) => void selectionToNewNote(titleText, tagIds, true)}
          onCancel={() => setMovingSelection(undefined)}
        />
      )}
      {movingSelection?.where === "existing" && (
        <TextTargetDialog
          targets={textTargets(notes, noteOrder, noteId, movingSelection.text)}
          onChoose={(target) => void selectionToNote(target)}
          onCancel={() => setMovingSelection(undefined)}
        />
      )}
      {extracting === "existing" && (
        <PageTargetDialog
          targets={pageTargets(notes, noteOrder, noteId)}
          onChoose={(target) => void extractToNote(target)}
          onCancel={() => setExtracting(undefined)}
        />
      )}
      {confirmingDeletePage && (
        <ConfirmDialog
          message="Delete this page?"
          confirmLabel="Yes"
          cancelLabel="No"
          onConfirm={deletePage}
          onCancel={() => setConfirmingDeletePage(false)}
        />
      )}
      {imageDialog && (
        <ImageDialog
          mode={imageDialog.mode}
          src={imageDialog.src}
          size={imageDialog.size}
          pixelRatio={imageDialog.pixelRatio}
          lineHeight={imageDialog.lineHeight}
          roomWidth={imageDialog.roomWidth}
          lines={imageDialog.mode === "resize" ? imageDialog.block.lines : undefined}
          onDone={(crop, lines) => {
            if (imageDialog.mode === "paste") void pasteChosenImage(imageDialog.bitmap, crop, lines);
            else resizeImage(imageDialog.block, lines);
          }}
          onCancel={closeImageDialog}
        />
      )}
      {confirmingMove && (
        <ConfirmDialog
          message={confirmingMove.message}
          details={confirmingMove.details}
          confirmLabel="Yes"
          cancelLabel="No"
          danger={false}
          onConfirm={() => {
            const { next } = confirmingMove;
            setConfirmingMove(undefined);
            applyTags(next, true);
          }}
          onCancel={() => setConfirmingMove(undefined)}
        />
      )}
      {confirmingCancel && (
        <ConfirmDialog
          message="Are you sure you want to delete this note?"
          confirmLabel="Yes"
          cancelLabel="No"
          onConfirm={() => void cancel()}
          onCancel={() => setConfirmingCancel(false)}
        />
      )}
      {conflict && (
        <ConfirmDialog
          message={`${NOTE_CHANGED_ELSEWHERE} Keep your version (replacing that change), or discard your changes and see that version?`}
          confirmLabel="Discard mine"
          cancelLabel="Keep mine"
          onConfirm={discardMine}
          onCancel={keepMine}
        />
      )}
    </div>
  );
}

/** Whose notebook a note with these tags is in: the owner of a tag shared with you, if it has one; otherwise yours (undefined). */
function sharedTagsOwner(categories: Category[], selection: TagSelection): { id: number; name: string } | undefined {
  return sharedOwnerOfTags(categories, selectedTagIds(categories, selection));
}

/** Whose notebook a note with these tag ids is in (see sharedTagsOwner). */
function sharedOwnerOfTags(categories: Category[], tagIds: number[]): { id: number; name: string } | undefined {
  const tag = categories.find((category) => category.shared)?.tags.find((t) => tagIds.includes(t.id));
  return tag?.ownerId !== undefined ? { id: tag.ownerId, name: tag.ownerName ?? "its owner" } : undefined;
}

/** A data URL's contents, as a Blob. */
function dataUrlToBlob(dataUrl: string): Blob {
  const [header, data] = dataUrl.split(",", 2) as [string, string];
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  return new Blob([bytes], { type: header.slice(5).split(";")[0] });
}

/** An exported image's file name: the note's title and today's date, e.g. "Garden plan 2026-11-19.png". */
/** How long ago, as the "updated" line says it: "just now", then steps of 5 seconds, then minutes. */
export function agoText(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${Math.floor(seconds / 5) * 5} seconds ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes === 1 ? "1 minute ago" : `${minutes} minutes ago`;
  return "over an hour ago";
}

/**
 * A sign of life in an editor locked by another window: that it's following that window's saves, and how long
 * ago the last one came. Shorter, then just a dot, as the row gets narrower (see .lf-live in styles.css).
 * `holderName`: the window is someone else's (a team's note), who is named.
 */
function UpdatedLine({
  taking,
  connected,
  since,
  updates,
  holderName,
}: {
  taking: boolean;
  connected: boolean;
  since: number;
  updates: number;
  holderName?: string;
}) {
  const [, redraw] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => redraw((n) => n + 1), 5000);
    return () => window.clearInterval(id);
  }, []);
  const ago = agoText(Date.now() - since);
  const full = taking
    ? `Waiting for ${holderName ?? "the other window"} to save…`
    : connected
      ? `${holderName ? `${holderName} is editing this note` : "Editing in another window"} · updated ${ago}`
      : `Not connected · updated ${ago}`;
  const medium = taking ? full : connected ? `Updated ${ago}` : "Not connected";
  return (
    <span className={connected || taking ? "lf-live" : "lf-live offline"} title={full}>
      {!taking && <span key={updates} className={updates > 0 ? "lf-live-dot ring" : "lf-live-dot"} aria-hidden />}
      <span className="lf-live-long">{full}</span>
      <span className="lf-live-medium">{medium}</span>
    </span>
  );
}

/** What a read-only editor says about why it is, in full (its tooltip, and the line when there's room). */
function readOnlyText(readOnly: ReadOnly): string {
  switch (readOnly.reason) {
    case "offline":
      return "Offline: read only. It can be edited once you're back online.";
    case "waiting":
      return "Read only until its offline changes have been sent.";
    case "error":
      return `Read only: ${readOnly.error}.`;
  }
}

/** A read-only editor's line in the bottom row, in place of the "updated" line of one locked by another window. */
function ReadOnlyLine({ readOnly }: { readOnly: ReadOnly }) {
  const full = readOnlyText(readOnly);
  return (
    <span className="lf-live offline lf-read-only" role="status" title={full}>
      <span className="lf-live-dot" aria-hidden />
      <span className="lf-live-long">{full}</span>
      <span className="lf-live-medium">Read only</span>
    </span>
  );
}

function exportFileName(title: string, now = new Date()): string {
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  // Characters that file names can't have (on Windows, the strictest), and control characters.
  const safe = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim().slice(0, 80).trim();
  return `${safe ? `${safe} ` : ""}${date}.png`;
}

/** While a menu is open, it closes on a click outside `ref`, on Escape, or when the window is resized. */
function useCloseOnOutside(open: boolean, ref: RefObject<HTMLElement | null>, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const onClose = () => closeRef.current();
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onClose);
    };
  }, [open, ref]);
}

/**
 * Font Awesome Pro's fa-bullseye-arrow (the free icons don't have it): the free bullseye with an arrow
 * stuck in its middle, flying off to the top right. Sized like a Font Awesome icon. The arrow has a halo
 * in the button's colour, so it shows against the rings.
 */
function BullseyeArrowIcon() {
  return (
    <svg className="svg-inline--fa" viewBox="0 0 512 512" aria-hidden focusable="false">
      <path fill="currentColor" d={faBullseye.icon[4] as string} />
      <g strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path className="lf-arrow-halo" d="M256 256L452 60M452 60H370M452 60V142" strokeWidth={92} />
        <path stroke="currentColor" d="M256 256L452 60M452 60H370M452 60V142" strokeWidth={40} />
      </g>
    </svg>
  );
}

/**
 * A scribble (like Font Awesome Pro's fa-scribble, which the free icons don't have): one rounded line
 * with two loops, rising from the bottom left and ending at the right. Sized like a Font Awesome icon;
 * drawn in the pen colour when it isn't black (black follows the text colour, for dark mode).
 */
function ScribbleIcon({ colour = "currentColor" }: { colour?: string }) {
  return (
    <svg className="svg-inline--fa" viewBox="0 0 512 512" aria-hidden focusable="false">
      <path
        fill="none"
        stroke={colour}
        strokeWidth={44}
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M40 400C110 360 190 250 190 150C190 70 110 90 120 190C130 300 230 380 300 300C350 240 340 150 290 170C240 190 280 330 360 360C420 380 450 330 472 300"
      />
    </svg>
  );
}

/**
 * About what a word or line deletion (Ctrl+Backspace, say) at `caret` will take out, for checking it against template
 * text before it's made. It's checked again once made, so this needn't be exact.
 */
function roughDeletion(text: string, caret: number, type: string): TextEdit | undefined {
  const backward = type.endsWith("Backward");
  if (type.includes("Line")) {
    if (backward) {
      const lineStart = text.lastIndexOf("\n", caret - 1) + 1;
      return caret > lineStart ? { from: lineStart, to: caret, insert: "" } : caret > 0 ? { from: caret - 1, to: caret, insert: "" } : undefined;
    }
    const lineEnd = text.indexOf("\n", caret) === -1 ? text.length : text.indexOf("\n", caret);
    return lineEnd > caret ? { from: caret, to: lineEnd, insert: "" } : caret < text.length ? { from: caret, to: caret + 1, insert: "" } : undefined;
  }
  if (!type.includes("Word")) return undefined;
  let at = caret;
  if (backward) {
    while (at > 0 && /\s/.test(text[at - 1]!)) at--;
    while (at > 0 && /\S/.test(text[at - 1]!)) at--;
    return at < caret ? { from: at, to: caret, insert: "" } : undefined;
  }
  while (at < text.length && /\s/.test(text[at]!)) at++;
  while (at < text.length && /\S/.test(text[at]!)) at++;
  return at > caret ? { from: caret, to: at, insert: "" } : undefined;
}
