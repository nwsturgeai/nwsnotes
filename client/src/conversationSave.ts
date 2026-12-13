import { insertedNoteOrder, type ConversationChange, type ConversationData, type Note, type NoteDetails, type NoteTitle, type Tab } from "@nwsnotes/shared";
import { api, byVoice } from "./api";
import { saveExtraFilters } from "./extraFilters";
import { extendUndo, offerUndo } from "./undo";

/**
 * Saving what a voice command changes (see Specs/conversation.md): straight to the server, marked
 * "by voice" for the History, and offered to the notes page's Undo like a change made there.
 */

/** What the app does with what was saved, as for changes made on the notes page. */
export interface SavedHandlers {
  onNoteAdded: (note: Note) => void;
  onNoteUpdated: (note: Note) => void;
  onNoteOrderChanged: (noteOrder: number[]) => void;
  /** Many notes changed at once (Reset New): they're loaded again. */
  onNotesChanged: () => void;
}

/** What came of saving: the note added (if one was), and, if it was added but couldn't be moved to its place, why. */
export interface SavedChange {
  added?: Note;
  notPlaced?: string;
  /** Reset New: how many notes the server made Active. */
  count?: number;
}

/** An update that keeps everything about the note but what's given: its title, details, tags and due date as they are. */
function unchanged(note: Note) {
  const title: NoteTitle = note.titleImage !== undefined ? { titleImage: note.titleImage } : { titleText: note.titleText ?? "" };
  const details: NoteDetails | undefined =
    note.detailsImage !== undefined
      ? { detailsImage: note.detailsImage, ...(note.detailsMorePages && { detailsMorePages: note.detailsMorePages }) }
      : note.detailsText !== undefined
        ? { detailsText: note.detailsText }
        : undefined;
  return {
    ...title,
    ...details,
    tagIds: note.tagIds,
    ...(note.dueDateTime !== undefined && {
      dueDateTime: note.dueDateTime,
      ...(note.noReminder && { noReminder: true }),
      ...(note.returnWhenDue && { returnWhenDue: true }),
    }),
  };
}

/** Saves a voice command's change. Throws (an ApiError) if it couldn't be saved. */
export async function saveConversationChange(change: ConversationChange, data: ConversationData, tab: Tab | undefined, handlers: SavedHandlers): Promise<SavedChange> {
  if (change.kind === "add") {
    const added = await byVoice(() =>
      api.addNote({ titleText: change.title, tagIds: change.tagIds, ...(change.parentId !== undefined && { parentId: change.parentId }), clientId: crypto.randomUUID() }),
    );
    offerUndo(added);
    handlers.onNoteAdded(added);
    if (change.insertAbove === undefined && !change.atTop) return { added };
    // Then its place: one Undo takes back both.
    try {
      const noteOrder = insertedNoteOrder({ ...data, notes: [...data.notes, added] }, tab, added, change.insertAbove);
      const saved = await byVoice(() => api.setNoteOrder({ noteOrder }));
      extendUndo(added, saved);
      handlers.onNoteOrderChanged(saved.noteOrder);
      return { added };
    } catch (error) {
      return { added, notPlaced: error instanceof Error ? error.message : String(error) };
    }
  }

  // The filter row's choices are kept on this device, not on the server: nothing to undo.
  if (change.kind === "reset-new") {
    const result = await byVoice(() => api.bulkLifetime("reset-new"));
    offerUndo(result);
    if (result.count > 0) handlers.onNotesChanged();
    return { count: result.count };
  }
  // The search is the app's, set by the page itself.
  if (change.kind === "search") return {};
  if (change.kind === "filter") {
    saveExtraFilters(change.tabId, change.choices);
    return {};
  }

  const note = data.notes.find((n) => n.id === change.noteId);
  if (!note) throw new Error("The note isn't there any more.");
  let saved: Note;
  if (change.kind === "lifetime") {
    saved = await byVoice(() => api.setLifetime(note.id, change.to));
  } else if (change.kind === "title") {
    // Only typed titles are changed by voice, so the note has no title image to drop.
    const { titleImage: _image, ...rest } = unchanged(note) as ReturnType<typeof unchanged> & { titleImage?: string };
    saved = await byVoice(() => api.updateNote(note.id, { ...rest, titleText: change.titleText }, note.lastModifiedDateTime));
  } else if (change.kind === "details") {
    // Typed details only: a regular note gets them, or a long note's are replaced (with more at the end).
    const { detailsImage: _image, detailsMorePages: _pages, ...rest } = unchanged(note) as ReturnType<typeof unchanged> & { detailsImage?: string; detailsMorePages?: string[] };
    saved = await byVoice(() => api.updateNote(note.id, { ...rest, detailsText: change.detailsText }, note.lastModifiedDateTime));
  } else if (change.kind === "tags") {
    saved = await byVoice(() => api.updateNote(note.id, { ...unchanged(note), tagIds: change.tagIds }, note.lastModifiedDateTime));
  } else {
    const { dueDateTime: _old, noReminder: _reminder, returnWhenDue: _return, ...rest } = unchanged(note) as ReturnType<typeof unchanged> & {
      dueDateTime?: string;
      noReminder?: boolean;
      returnWhenDue?: boolean;
    };
    // A new due date keeps the note's reminder and "return when due" choices; clearing it drops them.
    const due =
      change.dueDateTime === null
        ? {}
        : { dueDateTime: change.dueDateTime, ...(note.noReminder && { noReminder: true }), ...(note.returnWhenDue && { returnWhenDue: true }) };
    saved = await byVoice(() => api.updateNote(note.id, { ...rest, ...due }, note.lastModifiedDateTime));
  }
  offerUndo(saved);
  handlers.onNoteUpdated(saved);
  return {};
}
