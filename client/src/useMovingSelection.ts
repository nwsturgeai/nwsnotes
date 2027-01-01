/* Copying or cutting the selected text of a long note's typed details into a new note, or onto the end of another one. */
import { useEffect, useState, type RefObject } from "react";
import { appendOnNewLine, DETAILS_TEXT_MAX_LENGTH, imageSafeEdit, type Note } from "@nwsnotes/shared";
import { ApiError } from "./api";
import { dueOf, dueRequest } from "./DueDateDialog";
import { useEditorMenu } from "./editorMenu";
import { useNotebook } from "./notebookContext";
import { isWaiting, offlineApi } from "./offline";
import type { DetailsText } from "./useDetailsText";
import type { NoteFields } from "./useNoteFields";

export interface MovingSelectionInput {
  kind: "text" | "image";
  fields: NoteFields;
  details: DetailsText;
  /** Whether the editor is busy, as soon as that's set. */
  busyNow: RefObject<boolean>;
  setBusy: (busy: boolean) => void;
  setError: (error: string | undefined) => void;
  /** Deals with a refused or failed save, `what` being what didn't happen. */
  failed: (err: unknown, what: string) => void;
  /** Saves this note straight away, without the text that was cut. */
  saveNow: () => void;
  /** "Save and set parent": asks for the parent of the note just made. */
  onSetParent: (note: Note, tagIds: number[]) => void;
}

export type MovingSelection = ReturnType<typeof useMovingSelection>;

export function useMovingSelection({ kind, fields, details, busyNow, setBusy, setError, failed, saveNow, onSetParent }: MovingSelectionInput) {
  const { notes, onNoteAdded, onNoteUpdated } = useNotebook();
  const { detailsText, latest } = fields;
  const { detailsRef } = details;
  /** Whether any of the typed details is selected, for the scissors button. */
  const [hasSelection, setHasSelection] = useState(false);
  /** The selection menu (the scissors). */
  const menu = useEditorMenu();
  /**
   * Copying or cutting the selected text into another note, as chosen from the selection menu: asking for the
   * new note's title, or which note to add it to. Where the text was ([from, to)) and what it was, as saved.
   */
  const [movingSelection, setMovingSelection] = useState<{ from: number; to: number; text: string; cut: boolean; where: "new" | "existing" }>();

  /** Whether any of the typed details is selected now. */
  function updateHasSelection() {
    const box = detailsRef.current;
    details.images.keepCaretOut();
    setHasSelection(box !== null && box.selectionStart !== box.selectionEnd);
  }
  // The text box's selection can change without an event on it (e.g. selected with the mouse, or the text replaced).
  useEffect(() => {
    if (kind !== "text") return;
    document.addEventListener("selectionchange", updateHasSelection);
    return () => document.removeEventListener("selectionchange", updateHasSelection);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Listens once: `kind` doesn't change while the editor is open, and `updateHasSelection` only uses refs.
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Only when the text changes; `updateHasSelection` only uses refs.
  useEffect(updateHasSelection, [detailsText]);

  /** A selection menu item: the selected text (as saved) is to be copied or cut into a new note or another one. */
  function chooseSelectionAction(cut: boolean, where: "new" | "existing") {
    menu.close();
    const box = detailsRef.current;
    if (!box || box.selectionStart === box.selectionEnd) return;
    // A selection reaching into an image takes in all of it.
    const { from, to } = imageSafeEdit(box.value, { from: box.selectionStart, to: box.selectionEnd, insert: "" });
    setMovingSelection({ from, to, text: details.savedSlice(latest.current.detailsText, from, to), cut, where });
  }

  /**
   * Cut: takes the selected text out of this note (after it has been put elsewhere), and saves straight
   * away. If the details have changed since it was chosen, it's left where it is.
   */
  function removeMovedSelection({ from, to, text }: { from: number; to: number; text: string }) {
    if (details.savedSlice(latest.current.detailsText, from, to) !== text) {
      setError("The selection was copied, not cut: the details changed meanwhile");
      return;
    }
    details.editDetails(imageSafeEdit(latest.current.detailsText, { from, to, insert: "" }));
    setHasSelection(false);
    saveNow();
  }

  /** "Copy (or cut) selection into a new note": a new long text note with the given title and tags. */
  async function selectionToNewNote(titleText: string, tagIds: number[], thenSetParent = false) {
    const moving = movingSelection;
    setMovingSelection(undefined);
    if (!moving || busyNow.current) return;
    setBusy(true);
    try {
      const created = await offlineApi.addNote({ titleText, tagIds, detailsText: moving.text });
      onNoteAdded(created);
      setError(undefined);
      if (moving.cut) removeMovedSelection(moving);
      // "Save and set parent": the Parent pop-up for the note just made.
      if (thenSetParent) onSetParent(created, tagIds);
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
      onNoteUpdated(saved);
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

  return { hasSelection, updateHasSelection, menu, chooseSelectionAction, movingSelection, setMovingSelection, selectionToNewNote, selectionToNote };
}
