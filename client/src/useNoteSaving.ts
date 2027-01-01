/*
 * Saving the long note being edited: changes are sent at most every 30 seconds, one save at a time, and straight away
 * on Finish. A save refused because the note changed elsewhere waits for the user to choose which version to keep.
 */
import { useEffect, useRef, useState } from "react";
import { validateTitle, type Note, type NoteDetails } from "@nwsnotes/shared";
import { ApiError } from "./api";
import { useAppStatus } from "./appStatusContext";
import { dueRequest, withoutWaitNow } from "./DueDateDialog";
import { useNotebook } from "./notebookContext";
import { isOffline, isWaiting, offlineApi, onOfflineCopied } from "./offline";
import { selectedTagIds } from "./TagPickers";
import { offerUndo } from "./undo";
import { useWarnBeforeLeaving } from "./unsavedWork";
import type { NoteFields } from "./useNoteFields";

/** Details and tag changes are sent at most this often (and once this long after the first change). */
const SAVE_DELAY_MS = 30_000;

export interface NoteSavingInput {
  /** The note as the editor opened on it. */
  note: Note | undefined;
  /** The note's id, once it has been created. */
  noteId: number | undefined;
  fields: NoteFields;
  titleLocked: boolean;
  /** The details to save, typed or handwritten, as they are now. */
  currentDetails: () => NoteDetails;
  setBusy: (busy: boolean) => void;
  setError: (error: string | undefined) => void;
  /** A version of the note was saved (`created` the first time). */
  onSaved: (note: Note, created: boolean) => void;
  /** The editor closes. */
  onFinish: () => void;
}

export type NoteSaving = ReturnType<typeof useNoteSaving>;

export function useNoteSaving({ note, noteId, fields, titleLocked, currentDetails, setBusy, setError, onSaved, onFinish }: NoteSavingInput) {
  const { userCategories: categories } = useNotebook();
  const { onSessionExpired } = useAppStatus();
  /** The title as last saved; updates of the details are sent with it. */
  const savedTitle = useRef(note?.titleText ?? "");
  const dirty = useRef(false);
  /** When something was last changed here (or the editor opened): see useCloseWhenOffline. */
  const lastEdit = useRef(Date.now());
  /** Something was changed here while the app knew it was offline: the editor then stays open (see useCloseWhenOffline). */
  const editedOffline = useRef(false);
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
  /** The version of the note this editor shows: its own last save, or the newest saved elsewhere that it has taken in. */
  const shownVersion = useRef(note?.lastModifiedDateTime);
  /** The saved note this editor shows (when nothing is waiting to be saved): as opened, or its last save, or the version it last took in. */
  const shownNote = useRef(note);
  /** The last save only went to the offline outbox. */
  const savedOffline = useRef(false);
  /** Set while this editor saves for another window that's taking the note over. */
  const handingOver = useRef(false);
  /** Nothing can be changed here now: another window has the note, or it can only be read (see useWindowLock). */
  const lockedRef = useRef(false);

  /** The note as it is now. An update says the parent either way (null for none); a new note only has one if chosen. */
  function request(titleText: string, update = true) {
    const { parentId: parent, dueDate: due } = fields.latest.current;
    return {
      titleText,
      tagIds: selectedTagIds(categories, fields.latest.current.selection),
      ...currentDetails(),
      ...dueRequest(due),
      ...(update ? { parentId: parent ?? null } : parent !== undefined && { parentId: parent }),
    };
  }

  /** Saves the note as it is now; the server's reply is the version later saves start from. */
  async function sendUpdate(id: number, titleText: string): Promise<void> {
    const sent = request(titleText);
    const saved = await offlineApi.updateNote(id, sent, base.current);
    // "Wait now" goes with this save only: later saves mustn't make the note Waiting again.
    if (sent.waitNow && fields.latest.current.dueDate?.waitNow) {
      fields.setDueDate(withoutWaitNow(fields.latest.current.dueDate));
    }
    offerUndo(saved, { longFormNoteId: id });
    base.current = isWaiting(saved.id) ? undefined : saved.lastModifiedDateTime;
    shownVersion.current = saved.lastModifiedDateTime;
    shownNote.current = saved;
    savedOffline.current = isWaiting(saved.id);
    onSaved(saved, false);
  }

  /** Creates the note, once its title has been accepted. */
  async function create(titleText: string): Promise<Note> {
    const created = await offlineApi.addNote(request(titleText, false));
    offerUndo(created, { longFormNoteId: created.id });
    base.current = isWaiting(created.id) ? undefined : created.lastModifiedDateTime;
    shownNote.current = created;
    return created;
  }

  /** Saves the note with a newly accepted title, and any other changes with it. */
  async function saveWithTitle(id: number, titleText: string): Promise<void> {
    await saving.current;
    dirty.current = false;
    await sendUpdate(id, titleText);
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

  /** Forgets any changes waiting to be saved. */
  function dropPending() {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    dirty.current = false;
  }

  // Closing the browser tab (or reloading) asks first while changes haven't reached the server: ones
  // waiting for the end of the 30-second window, a save on its way, or a title not yet accepted.
  useWarnBeforeLeaving(
    () =>
      sending.current ||
      (dirty.current && !(lockedRef.current && !handingOver.current)) ||
      (!titleLocked && fields.title.trim() !== savedTitle.current.trim()),
  );

  /** Something was taken out of this note, having been put in another: saved straight away, not at the end of the window. */
  function saveNow() {
    dirty.current = true;
    void flush();
  }

  /** Something was changed here just now. */
  function noteEdit() {
    lastEdit.current = Date.now();
    if (isOffline()) editedOffline.current = true;
  }

  /** A change saved straight away, not at the end of the window. */
  function saveEditNow() {
    noteEdit();
    saveNow();
  }

  /** A details or tag change: save it once the 30-second window ends. */
  function schedule() {
    if (lockedRef.current && !handingOver.current) return;
    if (!handingOver.current) noteEdit();
    dirty.current = true;
    if (conflictRef.current) return;
    if (timer.current === undefined) timer.current = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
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
    const check = validateTitle(fields.title);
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
    dropPending();
    setConflict(false);
    onFinish();
  }

  // Its offline changes clashed with others and were saved as a new note: this editor closes, as after "Discard mine".
  const noteIdRef = useRef(noteId);
  noteIdRef.current = noteId;
  const discardRef = useRef(discardMine);
  discardRef.current = discardMine;
  useEffect(() => onOfflineCopied((copied) => copied === noteIdRef.current && discardRef.current()), []);

  /**
   * Takes a newer saved version as the one this editor shows, dropping changes waiting to be saved. Returns whether
   * it's newer, and so to be shown.
   */
  function takeIn(saved: Note): boolean {
    if (shownVersion.current !== undefined && Date.parse(saved.lastModifiedDateTime) <= Date.parse(shownVersion.current)) return false;
    shownVersion.current = saved.lastModifiedDateTime;
    shownNote.current = saved;
    base.current = isWaiting(saved.id) ? undefined : saved.lastModifiedDateTime;
    dropPending();
    savedTitle.current = saved.titleText ?? "";
    return true;
  }

  /** Nothing is waiting to be saved. */
  const allSaved = () => !dirty.current && timer.current === undefined;
  /** Done once the saves already on their way are. */
  const settled = () => saving.current;

  return {
    savedTitle,
    lastEdit,
    editedOffline,
    shownVersion,
    shownNote,
    savedOffline,
    handingOver,
    lockedRef,
    conflict,
    conflictRef,
    create,
    saveWithTitle,
    failed,
    flush,
    schedule,
    saveNow,
    saveEditNow,
    dropPending,
    allSaved,
    settled,
    takeIn,
    finish,
    keepMine,
    discardMine,
  };
}

/** Saves straight away if the app goes into the background, and when the editor closes. */
export function useSaveOnHide(flush: () => Promise<void>) {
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
}
