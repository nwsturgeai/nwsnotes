import { createContext, useContext } from "react";
import type { Category, Note, Tab, WhiteboardLabel, WhiteboardNote, WhiteboardRect } from "@nwsnotes/shared";

/** The notebook shown (the person's own, or a team's): what's in it, and what changes the app's copy of it. */
export interface Notebook {
  /** Every note the user can see. */
  notes: Note[];
  /** The shared order of the notes, for every tab ("All" included). */
  noteOrder: number[];
  /** All categories, including the built-in Lifetime one. */
  categories: Category[];
  /** The categories with a dropdown in the add area and the long editor: not the built-in Lifetime one. */
  userCategories: Category[];
  /** The tabs that can be selected (not "All", nor the menu tabs, which only hold other tabs). */
  tabs: Tab[];
  /** Whether the built-in "All" tab has Show in hierarchy on (other tabs keep theirs in `hierarchy`). */
  allTabHierarchy: boolean;
  /** How many hours back the "Created recently" and "Modified recently" filters look (the user's setting, or the team's). */
  recentHours: number | undefined;
  /** The notes placed on whiteboard tabs (see Specs/whiteboard.md). */
  whiteboards: WhiteboardNote[];
  /** The text labels on whiteboard tabs. */
  whiteboardLabels: WhiteboardLabel[];
  /** The rectangles on whiteboard tabs. */
  whiteboardRects: WhiteboardRect[];
  onNoteAdded: (note: Note) => void;
  /** A note was edited, archived, reinstated or binned. */
  onNoteUpdated: (note: Note) => void;
  /** The note order changed (shown straight away, before it's saved). */
  onNoteOrderChanged: (noteOrder: number[]) => void;
  /** Several notes changed at once (resetting the New tags); reload them. */
  onNotesChanged: () => void;
  /** Reloads the notes, resolving when that's done: for taking a long note over from another window. */
  reloadNotes: () => Promise<void>;
  /** A note was placed on a whiteboard tab, or moved there: its row. */
  onWhiteboardPlaced: (place: WhiteboardNote) => void;
  /** A note was taken off a whiteboard tab's board, back onto its bench. */
  onWhiteboardBenched: (tabId: number, noteId: number) => void;
  /** A text label was added to a whiteboard tab, or changed: the label. */
  onWhiteboardLabelSaved: (label: WhiteboardLabel) => void;
  /** A text label was deleted from a whiteboard tab. */
  onWhiteboardLabelDeleted: (labelId: string) => void;
  /** A rectangle was added to a whiteboard tab, or changed: the rectangle. */
  onWhiteboardRectSaved: (rect: WhiteboardRect) => void;
  /** A rectangle was deleted from a whiteboard tab. */
  onWhiteboardRectDeleted: (rectId: string) => void;
}

/** Undefined until the notes have loaded: only what's drawn after that can use it. */
export const NotebookContext = createContext<Notebook | undefined>(undefined);

export function useNotebook(): Notebook {
  const notebook = useContext(NotebookContext);
  if (!notebook) throw new Error("useNotebook is only for what's inside NotebookContext");
  return notebook;
}
