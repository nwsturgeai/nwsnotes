/* What the notes list's own buttons change, without opening a note: Lifetimes (one note's, or every listed one's) and due dates. */
import { useState } from "react";
import {
  lifetimeOf,
  LIFETIME_ARCHIVED,
  LIFETIME_WAITING,
  NOTE_CHANGED_ELSEWHERE,
  type LifetimeChange,
  type Note,
  type NoteDetails,
  type NoteTitle,
} from "@nwsnotes/shared";
import { ApiError, api } from "./api";
import { useAppStatus } from "./appStatusContext";
import { dueOf, dueRequest, sameDue, type Due } from "./DueDateDialog";
import { useNotebook } from "./notebookContext";
import { mayChange } from "./notesPageHelpers";
import { afterSaved, isWaiting, offlineApi } from "./offline";
import { offerUndo } from "./undo";
import type { SetNotice } from "./useNotice";

export interface ListChangesInput {
  /** The notes the list shows. */
  visibleNotes: Note[];
  /** The note whose button is being handled, if any. */
  busyNoteId: number | undefined;
  setBusyNoteId: (noteId: number | undefined) => void;
  setNotice: SetNotice;
}

export function useListChanges({ visibleNotes, busyNoteId, setBusyNoteId, setNotice }: ListChangesInput) {
  const { onNoteUpdated, onNotesChanged } = useNotebook();
  const { onSessionExpired } = useAppStatus();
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
      // Notes just added and still being saved are changed once they're saved.
      const result = await api.bulkLifetime(action, (await afterSaved(noteIds)).ids);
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

  return {
    confirmResetNew,
    setConfirmResetNew,
    resettingNew,
    resetNew,
    listedWaiting,
    anyListedArchived,
    listedArchived,
    listLifetimeBusy,
    changeListedLifetimes,
    changeLifetime,
    listDueNote,
    setListDueNote,
    setListDueDate,
  };
}
