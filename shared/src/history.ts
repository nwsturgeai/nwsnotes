/* The History, and undoing changes (see Specs/undo.md). */

/**
 * Header on the reply to a change: the History changes it made (usually one; a change touching notes in
 * two notebooks, such as Reset New with notes shared with you, makes one in each), as URI-encoded JSON
 * (`MadeChange[]`). The notes page keeps them so its Undo button can undo them (see Specs/undo.md).
 */
export const CHANGES_HEADER = "X-Changes";

/** A change in the History made by a request (see CHANGES_HEADER), with its summary (without "by <name>"). */
export interface MadeChange {
  id: number;
  summary: string;
}

/** POST /api/history/undo: undoes these changes, made together by this user (Undo, and Redo, on the notes page). */
export interface UndoRequest {
  changeIds: number[];
}

/** The reply: the changes the undo made, which undo it in turn (Redo). */
export interface UndoReply {
  changes: MadeChange[];
}

/** One change in the history (GET /api/history). */
export interface HistoryChange {
  id: number;
  /** ISO 8601, UTC. */
  time: string;
  /** E.g. "Archived \"Buy milk\"". */
  summary: string;
  /** How many notes, categories and tabs it changed. */
  itemCount: number;
  /** For going back: the time of the change gone back to, and how many changes were undone. */
  revertedTo?: string;
  undone?: number;
}

/** A page of the history, newest first; `more` says whether there are older changes. */
export interface HistoryPage {
  changes: HistoryChange[];
  more: boolean;
}
