/*
 * A whiteboard tab shown on its own (Specs/whiteboard.md): which notes are on its board or its bench, its text labels
 * and rectangles, and placing, dragging, adding and deleting them. Drawn by WhiteboardArea.tsx.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  backZ,
  frontZ,
  labelText,
  newNotePlace,
  newWhiteboardItemId,
  topZ,
  WHITEBOARD_RECT_MIN_HEIGHT,
  WHITEBOARD_RECT_MIN_WIDTH,
  type Note,
  type Tab,
  type WhiteboardLabel,
  type WhiteboardLabelSize,
  type WhiteboardNote,
  type WhiteboardRect,
} from "@nwsnotes/shared";
import { ApiError } from "./api";
import { useAppStatus } from "./appStatusContext";
import type { BoardLabelActions } from "./BoardLabel";
import type { BoardNoteActions } from "./BoardNote";
import type { BoardRectActions, RectBox } from "./BoardRect";
import { useNotebook } from "./notebookContext";
import { offlineApi } from "./offline";
import type { SetNotice } from "./useNotice";
import { estimateNoteSize, type WhiteboardHandle } from "./Whiteboard";
import type { DragSource, WhiteboardDragHandle } from "./WhiteboardDrag";

/** About how big a new, empty text label is, for putting its centre in the middle of the view. */
const NEW_LABEL_SIZE = { width: 160, height: 24 };

export interface WhiteboardTabInput {
  /** The tab, when it's a whiteboard shown as one. */
  whiteboardTab: Tab | undefined;
  /** The notes the tab lists, in its order. */
  visibleNotes: Note[];
  setNotice: SetNotice;
}

export type WhiteboardTab = ReturnType<typeof useWhiteboardTab>;

export function useWhiteboardTab({ whiteboardTab, visibleNotes, setNotice }: WhiteboardTabInput) {
  const {
    whiteboards,
    whiteboardLabels,
    whiteboardRects,
    onWhiteboardPlaced,
    onWhiteboardBenched,
    onWhiteboardLabelSaved,
    onWhiteboardLabelDeleted,
    onWhiteboardRectSaved,
    onWhiteboardRectDeleted,
  } = useNotebook();
  const { onSessionExpired } = useAppStatus();
  /** The board, for where its view is (a new note goes in the middle of it). */
  const boardHandle = useRef<WhiteboardHandle>(null);
  /** Dragging notes on the board, and from the bench onto it. */
  const boardDrag = useRef<WhiteboardDragHandle>(null);
  /** The bench is showing (it's a new one for each whiteboard tab). */
  const [benchShown, setBenchShown] = useState(true);
  /** A whiteboard's placed notes, and its bench: the notes it shows that have no place, in the tab's order. */
  const tabPlaces = useMemo(
    () => (whiteboardTab ? whiteboards.filter((place) => place.tabId === whiteboardTab.id) : []),
    [whiteboards, whiteboardTab],
  );
  const benched = useMemo(() => {
    const placedIds = new Set(tabPlaces.map((place) => place.noteId));
    return whiteboardTab ? visibleNotes.filter((note) => !placedIds.has(note.id)) : [];
  }, [tabPlaces, visibleNotes, whiteboardTab]);
  /** A new text label that hasn't been saved yet (it is once its text has been typed), and the label being edited. */
  const [draftLabel, setDraftLabel] = useState<WhiteboardLabel>();
  const [editingLabelId, setEditingLabelId] = useState<string>();
  /** Drawing a rectangle is on (Add rectangle was pressed). */
  const [drawingRect, setDrawingRect] = useState(false);
  // Another tab's board starts with neither, and without drawing.
  useEffect(() => {
    setDraftLabel(undefined);
    setEditingLabelId(undefined);
    setDrawingRect(false);
  }, [whiteboardTab?.id]);
  /** A whiteboard's labels, the one being added included; not filtered (they describe the board, not the notes). */
  const tabLabels = useMemo(() => {
    const saved = whiteboardTab ? whiteboardLabels.filter((label) => label.tabId === whiteboardTab.id) : [];
    return draftLabel && draftLabel.tabId === whiteboardTab?.id ? [...saved, draftLabel] : saved;
  }, [whiteboardLabels, whiteboardTab, draftLabel]);
  /** A whiteboard's rectangles; likewise not filtered. */
  const tabRects = useMemo(() => (whiteboardTab ? whiteboardRects.filter((rect) => rect.tabId === whiteboardTab.id) : []), [whiteboardRects, whiteboardTab]);

  /**
   * Puts a note just added on a whiteboard tab in the middle of the view, on top; undefined (so it's on the bench) if
   * that fails. Offline (a note with a temporary id) the place waits in the outbox, behind the note's add.
   */
  async function placeNewNote(tab: Tab, note: Note): Promise<WhiteboardNote | undefined> {
    const view = boardHandle.current?.view();
    if (!view) return undefined;
    const onBoard = whiteboards.filter((row) => row.tabId === tab.id);
    const { x, y } = newNotePlace(view, estimateNoteSize(note), onBoard);
    try {
      return await offlineApi.placeOnWhiteboard(tab.id, note.id, { x, y, z: topZ(onBoard) });
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) throw error;
      setNotice({ text: "Note added, but it couldn't be placed on the board, so it's on the bench.", error: true });
      return undefined;
    }
  }

  /**
   * Places a note on the whiteboard tab's board (or moves it there), shown straight away; if saving fails, it goes
   * back to where it was (or to the bench) with a notice. Offline, the change waits in the outbox.
   */
  async function placeOnBoard(tab: Tab, note: Note, place: { x: number; y: number; z: number }) {
    const before = whiteboards.find((row) => row.tabId === tab.id && row.noteId === note.id);
    onWhiteboardPlaced({ tabId: tab.id, noteId: note.id, ...place });
    try {
      onWhiteboardPlaced(await offlineApi.placeOnWhiteboard(tab.id, note.id, place));
    } catch (error) {
      if (before) onWhiteboardPlaced(before);
      else onWhiteboardBenched(tab.id, note.id);
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `The note wasn't moved: ${error instanceof Error ? error.message : String(error)}`, error: true });
    }
  }

  /** Hide: puts a note on a whiteboard back on its bench, straight away; if saving fails, it comes back with a notice. */
  async function benchNote(tab: Tab, note: Note) {
    const before = whiteboards.find((row) => row.tabId === tab.id && row.noteId === note.id);
    if (!before) return;
    onWhiteboardBenched(tab.id, note.id);
    try {
      await offlineApi.benchFromWhiteboard(tab.id, note.id);
    } catch (error) {
      onWhiteboardPlaced(before);
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `The note wasn't hidden: ${error instanceof Error ? error.message : String(error)}`, error: true });
    }
  }

  /** A note let go over the board: placed where it was let go, in front of the others. */
  function dropOnBoard(note: Note, _source: DragSource, at: { x: number; y: number }) {
    if (!whiteboardTab) return;
    const current = tabPlaces.find((row) => row.noteId === note.id);
    void placeOnBoard(whiteboardTab, note, { ...at, z: frontZ(tabPlaces, note.id, current?.z) });
  }

  /** What a note on the board can do there: be picked up by its title, and its menu's Hide and z-order options. */
  const boardActions: BoardNoteActions | undefined = whiteboardTab && {
    pressTitle: (note, event) => boardDrag.current?.press(note, "board", event),
    hide: (note) => void benchNote(whiteboardTab, note),
    sendToBack: (note) => {
      const current = tabPlaces.find((row) => row.noteId === note.id);
      if (current) void placeOnBoard(whiteboardTab, note, { x: current.x, y: current.y, z: backZ(tabPlaces, note.id, current.z) });
    },
    bringToFront: (note) => {
      const current = tabPlaces.find((row) => row.noteId === note.id);
      if (current) void placeOnBoard(whiteboardTab, note, { x: current.x, y: current.y, z: frontZ(tabPlaces, note.id, current.z) });
    },
    atBack: (note) => {
      const current = tabPlaces.find((row) => row.noteId === note.id);
      return !current || backZ(tabPlaces, note.id, current.z) === current.z;
    },
    atFront: (note) => {
      const current = tabPlaces.find((row) => row.noteId === note.id);
      return !current || frontZ(tabPlaces, note.id, current.z) === current.z;
    },
  };

  /**
   * Saves a text label (new or changed), shown straight away; if saving fails it goes back to how it was (or away,
   * if new) with a notice. Offline, the change waits in the outbox.
   */
  async function saveLabel(label: WhiteboardLabel, failed = "The label wasn't saved") {
    const before = whiteboardLabels.find((other) => other.id === label.id);
    onWhiteboardLabelSaved(label);
    try {
      onWhiteboardLabelSaved(await offlineApi.saveWhiteboardLabel(label.tabId, label.id, { x: label.x, y: label.y, text: label.text, size: label.size }));
    } catch (error) {
      if (before) onWhiteboardLabelSaved(before);
      else onWhiteboardLabelDeleted(label.id);
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `${failed}: ${error instanceof Error ? error.message : String(error)}`, error: true });
    }
  }

  /** Deletes a text label, straight away, with a notice whose Undo puts it back as it was. */
  async function deleteLabel(label: WhiteboardLabel) {
    onWhiteboardLabelDeleted(label.id);
    try {
      await offlineApi.deleteWhiteboardLabel(label.tabId, label.id);
    } catch (error) {
      onWhiteboardLabelSaved(label);
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `The label wasn't deleted: ${error instanceof Error ? error.message : String(error)}`, error: true });
      return;
    }
    setNotice({ text: "Label deleted", action: { label: "Undo", run: () => void saveLabel(label, "The label wasn't put back") } });
  }

  /** Add text: a new label in the middle of the view, open for typing. It's saved once it has some text. */
  function addLabel() {
    const view = boardHandle.current?.view();
    if (!whiteboardTab || !view) return;
    const { x, y } = newNotePlace(view, NEW_LABEL_SIZE, tabLabels);
    const label: WhiteboardLabel = { tabId: whiteboardTab.id, id: crypto.randomUUID(), x, y, text: "", size: "normal" };
    setDraftLabel(label);
    setEditingLabelId(label.id);
  }

  /** What a label on the board can do: be picked up by its text, edited, resized and deleted. */
  const labelActions: BoardLabelActions | undefined = whiteboardTab && {
    press: (label, event) => boardDrag.current?.pressLabel(label, event),
    startEdit: (label) => setEditingLabelId(label.id),
    finishEdit: (label, typed) => {
      setEditingLabelId(undefined);
      const isNew = draftLabel?.id === label.id;
      if (isNew) setDraftLabel(undefined);
      // Cancelled: a new label goes, and a changed one stays as it was.
      if (typed === undefined) return;
      const text = labelText(typed);
      if (text.length === 0) {
        if (!isNew) void deleteLabel(label);
      } else if (isNew || text !== label.text) {
        void saveLabel({ ...label, text });
      }
    },
    setSize: (label, size: WhiteboardLabelSize) => {
      if (label.size !== size) void saveLabel({ ...label, size });
    },
    remove: (label) => void deleteLabel(label),
  };

  /** A label let go over the board: moved to where it was let go. */
  function dropLabel(label: WhiteboardLabel, at: { x: number; y: number }) {
    if (label.x !== at.x || label.y !== at.y) void saveLabel({ ...label, ...at }, "The label wasn't moved");
  }

  /**
   * Saves a rectangle (new, moved or resized), shown straight away; if saving fails it goes back to how it was (or
   * away, if new) with a notice. Offline, the change waits in the outbox.
   */
  async function saveRect(rect: WhiteboardRect, failed = "The rectangle wasn't saved") {
    const before = whiteboardRects.find((other) => other.id === rect.id);
    onWhiteboardRectSaved(rect);
    try {
      onWhiteboardRectSaved(await offlineApi.saveWhiteboardRect(rect.tabId, rect.id, { x: rect.x, y: rect.y, width: rect.width, height: rect.height, ...(rect.fill && { fill: rect.fill }) }));
    } catch (error) {
      if (before) onWhiteboardRectSaved(before);
      else onWhiteboardRectDeleted(rect.id);
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `${failed}: ${error instanceof Error ? error.message : String(error)}`, error: true });
    }
  }

  /** Deletes a rectangle, straight away, with a notice whose Undo puts it back as it was (with its id, so in its place among the others). */
  async function deleteRect(rect: WhiteboardRect) {
    onWhiteboardRectDeleted(rect.id);
    try {
      await offlineApi.deleteWhiteboardRect(rect.tabId, rect.id);
    } catch (error) {
      onWhiteboardRectSaved(rect);
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setNotice({ text: `The rectangle wasn't deleted: ${error instanceof Error ? error.message : String(error)}`, error: true });
      return;
    }
    setNotice({ text: "Rectangle deleted", action: { label: "Undo", run: () => void saveRect(rect, "The rectangle wasn't put back") } });
  }

  /** A rectangle drawn on the board (drawing then turns off): added, if it's at least the smallest size. */
  function rectDrawn(box: RectBox | undefined) {
    setDrawingRect(false);
    if (!whiteboardTab || !box || box.width < WHITEBOARD_RECT_MIN_WIDTH || box.height < WHITEBOARD_RECT_MIN_HEIGHT) return;
    void saveRect({ tabId: whiteboardTab.id, id: newWhiteboardItemId((bytes) => crypto.getRandomValues(bytes)), ...box });
  }

  /** What a rectangle on the board can do: be picked up by its outline, resized by a corner, filled, and deleted. */
  const rectActions: BoardRectActions | undefined = whiteboardTab && {
    press: (rect, event) => boardDrag.current?.pressRect(rect, event),
    resize: (rect, box) => void saveRect({ ...rect, ...box }, "The rectangle wasn't resized"),
    setFill: (rect, fill) => {
      const { fill: _old, ...rest } = rect;
      void saveRect(fill ? { ...rest, fill } : rest, "The rectangle's fill wasn't changed");
    },
    remove: (rect) => void deleteRect(rect),
    zoom: () => boardHandle.current?.zoom() ?? 1,
  };

  /** A rectangle let go over the board: moved to where it was let go. */
  function dropRect(rect: WhiteboardRect, at: { x: number; y: number }) {
    if (rect.x !== at.x || rect.y !== at.y) void saveRect({ ...rect, ...at }, "The rectangle wasn't moved");
  }

  return {
    boardHandle,
    boardDrag,
    benchShown,
    setBenchShown,
    tabPlaces,
    benched,
    tabLabels,
    tabRects,
    draftLabel,
    editingLabelId,
    drawingRect,
    setDrawingRect,
    placeNewNote,
    addLabel,
    rectDrawn,
    dropOnBoard,
    dropLabel,
    dropRect,
    boardActions,
    labelActions,
    rectActions,
  };
}
