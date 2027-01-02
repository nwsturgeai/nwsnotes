/*
 * Multi-select (list-check) mode on the notes page: the selected notes, the tags and parent chosen for them all, and
 * saving those in one go. Whether it can be turned on now is the page's to say.
 */
import { useEffect, useRef, useState } from "react";
import { isLifetimeTag, LIFETIME_ACTIVE } from "@nwsnotes/shared";
import { ApiError, api } from "./api";
import { afterSaved } from "./offline";
import { useAppStatus } from "./appStatusContext";
import { useNotebook } from "./notebookContext";
import type { BulkTagChanges } from "./TagPickers";
import { offerUndo } from "./undo";
import type { SetNotice } from "./useNotice";

/** What's selected, and the pills clicked so far. */
export interface BulkSelection {
  noteIds: number[];
  changes: BulkTagChanges;
  /** The parent chosen for every selected note: undefined if none was chosen (each keeps its own), null for no parent. */
  parent?: number | null;
}

export interface MultiSelectInput {
  /** The Parent pop-up is open. */
  choosingParent: boolean;
  saving: boolean;
  setSaving: (saving: boolean) => void;
  setSaveError: (error: string | undefined) => void;
  setNotice: SetNotice;
  /** Multi-select mode started or ended (see NotesPage's props). */
  onBulkChange: (active: boolean) => void;
}

export type MultiSelect = ReturnType<typeof useMultiSelect>;

export function useMultiSelect({ choosingParent, saving, setSaving, setSaveError, setNotice, onBulkChange }: MultiSelectInput) {
  const { notes, onNoteUpdated } = useNotebook();
  const { onSessionExpired } = useAppStatus();
  /** Undefined when it's off. It never overlaps editing, a long note or edit-order mode. */
  const [bulk, setBulk] = useState<BulkSelection>();
  const bulkActive = bulk !== undefined;
  /** Something has been changed, so the selection is locked and Accept shows. */
  const bulkChanged = bulk !== undefined && (bulk.changes.size > 0 || bulk.parent !== undefined);

  const onBulkChangeRef = useRef(onBulkChange);
  onBulkChangeRef.current = onBulkChange;
  useEffect(() => onBulkChangeRef.current(bulkActive), [bulkActive]);
  // Leaving the page ends it, so the tabs aren't left blocked.
  useEffect(() => () => onBulkChangeRef.current(false), []);

  /** Turns it on with these notes selected. Notes shared with you can be too: they get your own tags (never their owner's). */
  function startBulk(noteIds: number[]) {
    setBulk({ noteIds, changes: new Map() });
    setSaveError(undefined);
  }

  /** Turns it off, discarding any selections and pill clicks. */
  function stopBulk() {
    setBulk(undefined);
    setSaveError(undefined);
  }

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

  /** The pills clicked so far. */
  function changeBulkTags(changes: BulkTagChanges) {
    if (bulk) setBulk({ ...bulk, changes });
  }

  /** The parent chosen for every selected note (undefined: none). */
  function changeBulkParent(parentId: number | undefined) {
    if (bulk) setBulk({ ...bulk, parent: parentId ?? null });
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
      // Notes just added and still being saved are changed once they're saved.
      const { ids: noteIds } = await afterSaved(bulk.noteIds);
      const updated = await api.bulkTags({
        noteIds,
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
      if (event.key === "Escape" && !saving && !choosingParent) stopBulk();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  /** The selected notes' parent: theirs if they share one, "(mixed)" if not, until one is chosen for them all. */
  const bulkParent = (() => {
    if (!bulk) return undefined;
    if (bulk.parent !== undefined) return { parentId: bulk.parent ?? undefined, mixed: false };
    const parents = new Set(notes.filter((note) => bulk.noteIds.includes(note.id)).map((note) => note.parentId));
    return parents.size > 1 ? { parentId: undefined, mixed: true } : { parentId: [...parents][0], mixed: false };
  })();

  return {
    bulk,
    bulkActive,
    bulkChanged,
    bulkParent,
    startBulk,
    stopBulk,
    toggleBulkNote,
    selectBulkNotes,
    changeBulkTags,
    changeBulkParent,
    acceptBulk,
  };
}
