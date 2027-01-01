/* "Save and set parent", for a note just made from a page or selected text of a long note: choosing that note's parent. */
import { useState } from "react";
import { detailsPagesOf, type Note } from "@nwsnotes/shared";
import { ApiError } from "./api";
import { useAppStatus } from "./appStatusContext";
import { dueOf, dueRequest } from "./DueDateDialog";
import { useNotebook } from "./notebookContext";
import { isWaiting, offlineApi } from "./offline";

export function useExtractedNoteParent(setError: (error: string) => void) {
  const { notes, onNoteUpdated } = useNotebook();
  const { onSessionExpired } = useAppStatus();
  /** The note just made, while its Parent pop-up is open. */
  const [parentForExtracted, setParentForExtracted] = useState<{ note: Note; tagIds: number[] }>();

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
      onNoteUpdated(saved);
    } catch (err) {
      if (err instanceof ApiError && err.isUnauthorized) onSessionExpired();
      else setError(`The parent wasn't set: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {
    target: parentForExtracted,
    ask: (note: Note, tagIds: number[]) => setParentForExtracted({ note, tagIds }),
    set: setExtractedNoteParent,
    cancel: () => setParentForExtracted(undefined),
  };
}
