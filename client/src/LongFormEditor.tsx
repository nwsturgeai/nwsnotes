import { forgetUndoFor } from "./undo";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
  type RefObject,
  type SyntheticEvent,
} from "react";
import {
  lifetimeOf,
  LIFETIME_WAITING,
  NOTE_CHANGED_ELSEWHERE,
  validateTitle,
  type Note,
  type NoteDetails,
  detailsFromTextBox,
} from "@nwsnotes/shared";
import { AlongsideDialog, type AlongsideChoice } from "./AlongsideDialog";
import { openFresh, type ReadOnly } from "./openLongNote";
import { offlineApi, useOfflineState } from "./offline";
import { ConfirmDialog } from "./ConfirmDialog";
import { DueDateDialog, sameDue, type Due } from "./DueDateDialog";
import { ParentDialog } from "./ParentDialog";
import { useMoreMenu } from "./editorMenu";
import { ignoredTap } from "./ignoredTap";
import { HandwritingTools, PageDialogs, PenColourDialogs } from "./HandwritingTools";
import { useNoteFields } from "./useNoteFields";
import { useNoteSaving, useSaveOnHide } from "./useNoteSaving";
import { useWindowLock } from "./useWindowLock";
import { useCloseWhenOffline } from "./useCloseWhenOffline";
import { sharedOwnerOfTags, useNoteTags } from "./useNoteTags";
import { NoteTagDialogs, NoteTagsPanel } from "./NoteTagsPanel";
import { useDetailsText } from "./useDetailsText";
import { TypedDetails } from "./TypedDetails";
import { useExtractedNoteParent } from "./useExtractedNoteParent";
import { useMovingSelection } from "./useMovingSelection";
import { SelectionDialogs, SelectionMenu } from "./SelectionMenu";
import { MoreMenu } from "./MoreMenu";
import { FinishButtons, Padlock } from "./FinishButtons";
import { LongFormTitle } from "./LongFormTitle";
import { NoteColourPane, StatusLine } from "./LongFormStatus";
import { HandwrittenPages } from "./HandwrittenPages";
import { useHandwrittenPages } from "./useHandwrittenPages";
import { usePageExtraction } from "./usePageExtraction";
import { usePenTools } from "./usePenTools";
import { useNoteExport } from "./useNoteExport";
import { PastedImageDialog } from "./PastedImageDialog";
import type { TagSelection } from "./TagPickers";
import { useAppStatus } from "./appStatusContext";
import { useNotebook } from "./notebookContext";
import "./LongFormEditor.css";

export interface LongFormEditorProps {
  /** The long note being edited, or undefined when creating a new one. */
  note: Note | undefined;
  /** The note's parent to start with: its own when editing, or the one new notes would get. */
  initialParentId: number | undefined;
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
  /** Something to tell the user, as a notice on the notes page. */
  onNotice: (text: string) => void;
  /** A version of the note was saved (`created` the first time). */
  onSaved: (note: Note, created: boolean) => void;
  /** The editor closes; `deleted` when Cancel deleted the new note. */
  onFinish: (deleted?: boolean) => void;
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
interface BodyProps extends LongFormEditorProps {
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

/** Side by side: the classes for the editor's gutters beside other columns, and for the Active column's bar. */
function placeClasses(place: LongFormEditorProps["columnPlace"]): (string | false)[] {
  return place ? [place.before && "gutter-before", place.after && "gutter-after", place.active && "active-column"] : [];
}

/**
 * Creating or editing a long note. An existing note is first fetched from the server (see `openFresh`), with
 * "Opening…" shown meanwhile, and the editor opens on that version. One that can only be read (offline, say)
 * is fetched again, and opens for editing, once what stopped it has passed: back online, its changes sent.
 * New notes, and notes created offline (not on the server yet), open straight away as they are.
 */
export function LongFormEditor(props: LongFormEditorProps) {
  const { note, pinned, inColumn, held, column, bottom, onFinish, onNotice, finishRef } = props;
  const { offline, onSessionExpired } = useAppStatus();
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only when a fetch is called for: the note and the callbacks are read from refs, and `pinned` doesn't change while it's open.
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
  initialParentId,
  bottom,
  inColumn,
  columnPlace,
  pinned,
  tagsPanel,
  held,
  column,
  parentButton,
  onInteract,
  onNotice,
  onSaved,
  onFinish,
  readOnly,
  startInDetails,
  tabTags,
  tabName,
  finishRef,
  alongside,
  expand,
  hierarchy,
  lifetime,
  onOfflineReadOnly,
}: BodyProps) {
  // The editor's categories are the user's own (no Lifetime dropdown).
  const { notes, userCategories: categories } = useNotebook();
  const { stylusMode } = useAppStatus();
  const [noteId, setNoteId] = useState(note?.id);
  /** The note as the app has it now (it may have moved to someone else's notebook, or back, since it was opened). */
  const liveNote = (noteId === undefined ? undefined : notes.find((other) => other.id === noteId)) ?? note;
  const fields = useNoteFields({ note, initialParentId, tabTags, tabName });
  const { title, setTitle, selection, dueDate, detailsText, latest } = fields;
  const [titleLocked, setTitleLocked] = useState(note !== undefined);
  /**
   * Typed details in stylus mode: the padlock left of Finish, closed to start with. While it's closed the
   * details can't be typed in (tapping them doesn't bring up the on-screen keyboard); opening it allows typing.
   */
  const [detailsLocked, setDetailsLocked] = useState(true);
  const [choosingDueDate, setChoosingDueDate] = useState(false);
  /** The "Open tab alongside" dialog is open. */
  const [choosingAlongside, setChoosingAlongside] = useState(false);
  /** Typed or handwritten details: fixed for an existing note; for a new one, from stylus mode now. */
  const [kind] = useState<"text" | "image">(() =>
    note ? (note.detailsImage !== undefined ? "image" : "text") : stylusMode ? "image" : "text",
  );
  const titleRef = useRef<HTMLInputElement>(null);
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
  const moreMenu = useMoreMenu();

  const saving = useNoteSaving({ note, noteId, fields, titleLocked, currentDetails, setBusy, setError, onSaved, onFinish });
  const { finish } = saving;
  if (finishRef) finishRef.current = (close) => (busyNow.current ? Promise.resolve(false) : finish(close));
  const tags = useNoteTags({ fields, saving, liveNote, tagsPanel, inColumn, editable: () => detailsEditable });
  /** Handwritten details' pages, and what they're written with. */
  const pages = useHandwrittenPages({ note, onEdited: saving.schedule, onNotice, setError });
  const pen = usePenTools();
  const lock = useWindowLock({
    noteId,
    readOnly,
    loadFailed: pages.loadFailed,
    saving,
    showVersion: (saved) => {
      fields.showVersion(saved);
      if (kind === "text") details.showVersion(saved);
      else pages.showVersion(saved);
    },
    // Typed details in stylus mode are unlocked too.
    onTaken: () => {
      if (kind === "text" && stylusMode) setDetailsLocked(false);
    },
    onNotice,
    onFinish,
  });
  const { locked } = lock;
  /** The title has been accepted, so there are details to show. */
  const titleDone = titleLocked && noteId !== undefined;
  const detailsEditable = titleDone && !locked;

  const details = useDetailsText({
    kind,
    fields,
    editable: detailsEditable,
    canInsertTemplate: kind === "text" && detailsEditable && !(stylusMode && detailsLocked) && !note?.shared,
    lockedRef: saving.lockedRef,
    schedule: saving.schedule,
    setError,
  });
  const { detailsRef } = details;
  useSaveOnHide(saving.flush);

  // Moving a page, or selected text, to another note.
  const extractedParent = useExtractedNoteParent(setError);
  const toAnotherNote = { busyNow, setBusy, setError, failed: saving.failed, saveNow: saving.saveNow, onSetParent: extractedParent.ask };
  const extraction = usePageExtraction({ pages, ...toAnotherNote });
  const moving = useMovingSelection({ kind, fields, details, ...toAnotherNote });

  const { printNote, exportAsImage, printView } = useNoteExport({ kind, noteId, title, detailsText, pages, setError });

  /** A question, menu or pop-up is open: the editor isn't closed by itself under it. */
  const askingSomething =
    confirmingCancel ||
    pages.confirmingDeletePage ||
    tags.choosingParent ||
    choosingDueDate ||
    choosingAlongside ||
    pen.choosingPenColour ||
    pen.choosingHighlighter ||
    extractedParent.target !== undefined ||
    extraction.extracting !== undefined ||
    moving.movingSelection !== undefined ||
    pages.menu.place !== undefined ||
    moreMenu.place !== undefined ||
    pen.menu.place !== undefined ||
    moving.menu.place !== undefined;

  useCloseWhenOffline({
    noteId,
    readOnly: readOnly !== undefined,
    saving,
    inUse: () => busyNow.current || saving.conflictRef.current || !titleLocked || askingSomething || pages.pagePads().some((pad) => pad?.drawing()),
    // Typed details locked in stylus mode: it stays open, but read only, until it's back online and fetched again.
    openReadOnly: kind === "text" && stylusMode && detailsLocked ? onOfflineReadOnly : undefined,
    onNotice,
  });

  // The suggested title starts selected, so typing replaces it (Accept title keeps it).
  useEffect(() => {
    if (!fields.suggestTitle) return;
    titleRef.current?.focus();
    titleRef.current?.select();
  }, [fields.suggestTitle]);

  // After accepting the title, move into the typed details.
  useEffect(() => {
    if (detailsEditable && !busy && focusDetails.current) {
      focusDetails.current = false;
      detailsRef.current?.focus();
    }
  }, [detailsEditable, busy, detailsRef]);

  function currentDetails(): NoteDetails {
    if (kind === "text") return { detailsText: detailsFromTextBox(latest.current.detailsText) };
    const [first = "", ...more] = pages.pageImages();
    return { detailsImage: first, detailsMorePages: more };
  }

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
        const created = await saving.create(check.title);
        setNoteId(created.id);
        onSaved(created, true);
      } else {
        await saving.saveWithTitle(noteId, check.title);
      }
      saving.savedTitle.current = check.title;
      setTitle(check.title);
      setTitleLocked(true);
      // Typed details get the focus, ready to write (once they're enabled).
      focusDetails.current = kind === "text";
    } catch (err) {
      saving.failed(err, "The title wasn't saved");
    } finally {
      setBusy(false);
    }
  }

  /** Back to editing the title (the details lock); pending details are saved first. */
  async function editTitle() {
    if (busy) return;
    await saving.flush();
    setTitleLocked(false);
    requestAnimationFrame(() => titleRef.current?.focus());
  }

  /** A due date chosen (or cleared, undefined) in the pop-up: saved straight away, not at the end of the window. */
  function changeDueDate(value: Due | undefined) {
    setChoosingDueDate(false);
    if (sameDue(value, latest.current.dueDate)) return;
    fields.setDueDate(value);
    saving.saveEditNow();
  }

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

  /** Cancel (new notes only): straight away if there are no details, otherwise after asking. */
  function onCancelClick(event: ReactMouseEvent) {
    if (ignoredTap(stylusMode, event)) return;
    const empty = kind === "text" ? latest.current.detailsText.trim() === "" : !pages.pagePads().some((pad) => pad?.hasInk());
    if (empty) void cancel();
    else setConfirmingCancel(true);
  }

  /** Closes the editor, deleting the note if its title was already saved. Pending details are dropped. */
  async function cancel() {
    setConfirmingCancel(false);
    setBusy(true);
    saving.dropPending();
    await saving.settled();
    // A save that failed meanwhile may have rescheduled itself.
    saving.dropPending();
    if (noteId !== undefined) {
      try {
        await offlineApi.deleteNote(noteId);
        // Cancelled: there's nothing of it left to undo.
        forgetUndoFor(noteId);
      } catch (err) {
        saving.failed(err, "The note wasn't deleted");
        setBusy(false);
        return;
      }
    }
    onFinish(noteId !== undefined);
  }

  /** Whether anything has changed since the editor opened: what's in the note; and a new note once it's been created. */
  const changed = (isNew && noteId !== undefined) || pages.inkChanged || fields.differs();
  const colourPane = <NoteColourPane noteId={noteId} note={note} />;
  const statusLine = <StatusLine lock={lock} />;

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
      <LongFormTitle
        titleRef={titleRef}
        title={title}
        setTitle={setTitle}
        titleLocked={titleLocked}
        disabled={busy || locked}
        onAccept={() => void acceptTitle()}
        onEdit={() => void editTitle()}
      >
        {printView}
      </LongFormTitle>

      {/*
        The note's tags and parent are shown in the add area, below the editor, while it's in "Tags for this
        Long note" mode (see Specs/long-form.md).
      */}
      {tagsPanel && <NoteTagsPanel tagsPanel={tagsPanel} fields={fields} tags={tags} liveNote={liveNote} disabled={busy || locked} />}

      <div
        className={!titleDone ? "lf-details locked" : locked ? "lf-details elsewhere" : "lf-details"}
        // Clicking the locked details while the title is being edited accepts the title (as its button does).
        onClick={() => {
          if (!titleLocked && !busy && !locked) void acceptTitle();
        }}
      >
        {kind === "text" ? (
          <TypedDetails
            details={details}
            detailsText={detailsText}
            noteId={noteId}
            titleDone={titleDone}
            editable={detailsEditable}
            readOnly={locked || (stylusMode && detailsLocked)}
            onSelect={moving.updateHasSelection}
          />
        ) : (
          <HandwrittenPages pages={pages} pen={pen} busy={busy} locked={locked} titleDone={titleDone} created={noteId !== undefined} />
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
            <HandwritingTools pages={pages} pen={pen} extraction={extraction} busy={busy} locked={locked} titleDone={titleDone} />
            {colourPane}
            {statusLine}
          </>
        )}
        {/* Typed details: the scissors, at the far left, for copying or cutting the selected text into another note. */}
        {kind === "text" && <SelectionMenu moving={moving} busy={busy} editable={detailsEditable} />}
        {kind === "text" && colourPane}
        {/* Typed details: the "updated" line, just before Cancel, the padlock, "…" and Finish. */}
        {kind === "text" && statusLine}
        <FinishButtons
          parentButton={parentButton}
          pinned={pinned}
          noteId={noteId}
          isNew={isNew}
          busy={busy}
          changed={changed}
          lock={lock}
          padlock={<Padlock lock={lock} typing={kind === "text" && stylusMode} detailsLocked={detailsLocked} setDetailsLocked={setDetailsLocked} />}
          moreMenu={
            <MoreMenu
              menu={moreMenu}
              kind={kind}
              busy={busy}
              locked={locked}
              titleDone={titleDone}
              created={noteId !== undefined}
              shared={note?.shared !== undefined}
              hasInk={pages.padHasInk}
              dueDate={dueDate}
              pinned={pinned}
              alongside={alongside}
              expand={expand}
              hierarchy={hierarchy}
              lifetime={lifetime}
              onPrint={printNote}
              onExport={exportAsImage}
              onOpenAlongside={() => setChoosingAlongside(true)}
              onSetDueDate={() => setChoosingDueDate(true)}
            />
          }
          onCancel={onCancelClick}
          onFinish={onFinishClick}
        />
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
      <NoteTagDialogs fields={fields} tags={tags} noteId={noteId} note={note} />
      <PenColourDialogs pen={pen} />
      <PageDialogs pages={pages} extraction={extraction} noteId={noteId} selection={selection} />
      {extractedParent.target && (
        <ParentDialog
          parentId={undefined}
          childId={extractedParent.target.note.id}
          owner={sharedOwnerOfTags(categories, extractedParent.target.tagIds)}
          onSet={(parent) => void extractedParent.set(parent)}
          onCancel={extractedParent.cancel}
        />
      )}
      <SelectionDialogs moving={moving} noteId={noteId} selection={selection} />
      <PastedImageDialog images={details.images} />
      {confirmingCancel && (
        <ConfirmDialog
          message="Are you sure you want to delete this note?"
          confirmLabel="Yes"
          cancelLabel="No"
          onConfirm={() => void cancel()}
          onCancel={() => setConfirmingCancel(false)}
        />
      )}
      {saving.conflict && (
        <ConfirmDialog
          message={`${NOTE_CHANGED_ELSEWHERE} Keep your version (replacing that change), or discard your changes and see that version?`}
          confirmLabel="Discard mine"
          cancelLabel="Keep mine"
          onConfirm={saving.discardMine}
          onCancel={saving.keepMine}
        />
      )}
    </div>
  );
}
