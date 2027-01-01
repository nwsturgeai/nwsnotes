/*
 * The notes page's long editors (Specs/long-form.md): at most one in one-tab mode, covering the list
 * and following the address (Back and Forward); side by side, one in each column, the selected one being the
 * parent of new notes. Opening, finishing (as Finish does) and going straight on to the next note, columns
 * that go (held or finished), and the add area's dropdowns while an editor is open.
 */
import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction, type SyntheticEvent } from "react";
import { isLongForm, lifetimeOf, LIFETIME_BIN, type Category, type Note, type Tab } from "@nwsnotes/shared";
import { useAppStatus } from "./appStatusContext";
import { useNotebook } from "./notebookContext";
import type { SideBySideView } from "./NotesPage";
import type { Page } from "./route";
import { useOrientationLock, usePalmGuard, useScreenTurned } from "./screenGuards";
import { constraintsFor, selectedTagIds, type TagSelection } from "./TagPickers";

/** A long editor that's open: one-tab mode has at most one; side by side, there can be one in each column. */
export interface OpenEditor {
  /** A fresh editor for each note opened. */
  key: number;
  /** The note being edited, or undefined when creating one. */
  note: Note | undefined;
  /** The note's id: its own, or once a new note's title has been accepted (undefined before then). */
  id: number | undefined;
  /** Side by side: the column it fills. Otherwise it's the one-tab editor, covering everything above the add area. */
  side: boolean;
  /** Side by side: the column it fills. */
  column: number;
  /** The note has just become long (its details get the focus). */
  converted?: boolean;
  /** A new note started from another long note: it goes inside that one (undefined: it wasn't saved, so the usual parent). */
  parentId?: number;
}

/** What opens when an editor has been finished for something else. */
interface NextEditor {
  /** A new note, inside this one. */
  parentId?: number;
  /** Or this note (Back or Forward, or Convert). */
  note?: Note;
  converted?: boolean;
  /**
   * Or nothing opens, and this is done ("View complete hierarchy"). In one tab the address is left naming
   * the note, so `then` can go on from it as a new history entry and Back comes back to the note.
   */
  then?: () => void;
  /** Or the editor closes just as Finish closes it, and then this is done ("Set Waiting and Finish", "Archive and Finish"). */
  afterwards?: () => void;
}

/** Why an editor's column is hidden: the tablet was turned, or the window made narrower. */
type HeldReason = "turned" | "narrow";

let nextEditorKey = 1;

/** The add area's tag rules, from further down the page: read when an editor acts, not while drawing. */
export interface EditorTagRules {
  /** What the filters require of new notes (category id -> tag ids). */
  constraints: Map<number, number[]>;
  /** Categories with a dropdown in the add area: not the built-in Lifetime one. */
  userCategories: Category[];
}

export interface LongFormEditorsInput {
  selectedTab: Tab | undefined;
  /** Side-by-side tabs, when they're showing. */
  sideBySide: SideBySideView | undefined;
  /** The add area's dropdowns, which follow the open editor. */
  tagSelection: TagSelection;
  onTagSelectionChange: (selection: TagSelection) => void;
  /** The long note the address says is open, and changing it (see NotesPage's props). */
  openNote: number | "new" | undefined;
  onOpenNoteChange: (note: number | "new" | undefined, options?: { replace?: boolean; newEntry?: boolean }) => void;
  historySkip: RefObject<((page: Page) => boolean) | undefined>;
  tagRules: RefObject<EditorTagRules>;
  /** Opening an editor ends edit-order mode. */
  setOrdering: Dispatch<SetStateAction<boolean>>;
  setNotice: (notice: { text: string; error?: boolean }) => void;
}

export type LongFormEditors = ReturnType<typeof useLongFormEditors>;

export function useLongFormEditors({
  selectedTab,
  sideBySide,
  tagSelection,
  onTagSelectionChange,
  openNote,
  onOpenNoteChange,
  historySkip,
  tagRules,
  setOrdering,
  setNotice,
}: LongFormEditorsInput) {
  const { notes, onNoteAdded, onNoteUpdated } = useNotebook();
  const { stylusMode } = useAppStatus();
  /** Side by side (see Specs/long-form.md, "Long notes side by side"): a column per tab, each of which can have its own editor open. */
  const sideBySideOn = sideBySide !== undefined;
  /** The open long editors: at most one in one-tab mode, side by side one per column. */
  const [editors, setEditors] = useState<OpenEditor[]>([]);
  const editorsRef = useRef(editors);
  editorsRef.current = editors;
  /** The key of the editor whose note new regular notes go inside: side by side, the one whose parent button is selected. */
  const [selectedEditor, setSelectedEditor] = useState<number>();
  /** The one editor of one-tab mode. */
  const oneTabEditor = editors.find((editor) => !editor.side);
  /** The editor whose note new regular notes go inside: the one open in one-tab mode, or the selected one side by side. */
  const parentEditor = sideBySideOn ? editors.find((editor) => editor.key === selectedEditor) : oneTabEditor;
  /** The note new regular notes go inside, once its title has been accepted. */
  const longFormId = parentEditor?.id;
  /** One-tab mode, before a new long note's title is first accepted: regular notes can't be added. */
  const addBlocked = oneTabEditor !== undefined && oneTabEditor.id === undefined;

  /** The new-note dropdowns as they were when the long editor opened (and on which tab), to put back when it closes. */
  const selectionBeforeLongForm = useRef<{ tabId: number | undefined; selection: TagSelection }>(undefined);

  /**
   * Opens the long editor for `note` (or a new one): one-tab mode, as a new history entry; side by
   * side, in `column` (the Active one by default), where it fills the column. `converted` when the note
   * has just become long (its details get the focus).
   */
  function openLongForm(note: Note | undefined, options: { converted?: boolean; column?: number } = {}) {
    if (sideBySide) {
      openInColumn(options.column ?? sideBySide.active, note, { converted: options.converted });
      return;
    }
    showLongForm(note, { converted: options.converted });
    onOpenNoteChange(note?.id ?? "new", { newEntry: true });
  }

  /** Side by side: opens `note` (or a new one) in `column`, first finishing (as Finish does) any editor already open there. */
  function openInColumn(column: number, note: Note | undefined, options: { converted?: boolean; parentId?: number } = {}) {
    const open = editorsRef.current.find((editor) => editor.column === column);
    if (open) void finishFor(open.key, { note, ...options }, false);
    else showSideEditor(column, note, options);
  }

  /** Side by side: shows the editor in `column`. An existing note becomes the selected parent; a new one waits for its title. */
  function showSideEditor(column: number, note: Note | undefined, options: { converted?: boolean; parentId?: number }) {
    setOrdering(false);
    const editor: OpenEditor = { key: nextEditorKey++, note, id: note?.id, side: true, column, ...options };
    setEditors((was) => [...was.filter((other) => other.column !== column), editor]);
    if (note) selectEditor(editor.key, column);
  }

  /**
   * Shows the one-tab long editor for `note` (or a new one, inside `parentId`), from the add area as
   * it is or, when one was already open, as it was before that.
   */
  function showLongForm(note: Note | undefined, options: { converted?: boolean; parentId?: number } = {}) {
    setOrdering(false);
    setEditors((was) => [...was.filter((editor) => editor.side), { key: nextEditorKey++, note, id: note?.id, side: false, column: 0, ...options }]);
    if (!selectionBeforeLongForm.current) selectionBeforeLongForm.current = { tabId: selectedTab?.id, selection: tagSelection };
    const before = selectionBeforeLongForm.current;
    startChildTags(before.tabId === selectedTab?.id ? before.selection : {});
  }

  /**
   * Child notes can have any tags: the dropdowns start on the tab's tags (from `selection`, with the
   * tab's `fixed` tags), then are no longer locked.
   */
  function startChildTags(selection: TagSelection, fixed = tagRules.current.constraints) {
    const { userCategories } = tagRules.current;
    const chosen = selectedTagIds(userCategories, selection, fixed);
    onTagSelectionChange(
      Object.fromEntries(userCategories.map((category) => [category.id, category.tags.filter((tag) => chosen.includes(tag.id)).map((tag) => tag.id)])),
    );
  }

  /** Each open editor's Finish (set by the editor), by key. */
  const finishers = useRef(new Map<number, { current: ((close?: boolean) => Promise<boolean>) | undefined }>());
  function finisherFor(key: number) {
    let finisher = finishers.current.get(key);
    if (!finisher) finishers.current.set(key, (finisher = { current: undefined }));
    return finisher;
  }
  /**
   * Set while an open long note is being finished for something else, by the editor's key: then a new
   * one opens inside `parentId` (the finished note, if it was saved), or `note` opens (Back or Forward to
   * it, or Convert).
   */
  const nextEditor = useRef(new Map<number, NextEditor>());
  /** Set while the one-tab long note is being finished because Back or Forward left it: the address has already changed. */
  const leftByHistory = useRef(false);
  /**
   * A long note's "View complete hierarchy": its editor `key` is finished (as Finish does), then `then` is
   * done. If it can't be finished (a refused save), it stays open and nothing else happens.
   */
  function finishThen(key: number, then: () => void) {
    void finishFor(key, { then }, false);
  }

  /**
   * "Set Waiting and Finish" and "Archive and Finish": long note `key` is finished just as Finish does it,
   * then `afterwards` is done. If it can't be finished (a refused save), it stays open and nothing else happens.
   */
  function finishThenAfterwards(key: number, afterwards: () => void) {
    void finishFor(key, { afterwards }, false);
  }

  /** Long notes deleted by Cancel: Back and Forward pass over them. */
  const cancelledNotes = useRef(new Set<number>());
  /** What the one-tab editor shows, as the address puts it. */
  const editorNote: number | "new" | undefined = oneTabEditor ? (oneTabEditor.id ?? "new") : undefined;
  const editorNoteRef = useRef(editorNote);
  editorNoteRef.current = editorNote;
  historySkip.current = (page) =>
    page.name === "notes" &&
    ((typeof page.note === "number" && cancelledNotes.current.has(page.note)) || (page.note === "new" && editorNoteRef.current !== "new"));

  /**
   * Finishes the open long note `key` (as Finish does) for something else, set up in `nextEditor` and
   * `leftByHistory`. If it can't be finished (a refused save) it stays open, nothing else happens, and the
   * address goes back to it.
   */
  async function finishFor(key: number, next: NextEditor | undefined, byHistory: boolean): Promise<boolean> {
    const finish = finishers.current.get(key)?.current;
    const was = editorNoteRef.current;
    if (!finish) {
      if (byHistory && was !== undefined) onOpenNoteChange(was, { newEntry: true });
      return false;
    }
    if (next) nextEditor.current.set(key, next);
    else nextEditor.current.delete(key);
    leftByHistory.current = byHistory;
    if (await finish()) return true;
    nextEditor.current.delete(key);
    leftByHistory.current = false;
    if (byHistory && was !== undefined) onOpenNoteChange(was, { newEntry: true });
    return false;
  }

  /** Finishes the one-tab editor, if it's open (see `finishFor`). */
  function finishOneTab(next: NextEditor | undefined, byHistory: boolean): Promise<boolean> {
    const key = editorsRef.current.find((editor) => !editor.side)?.key;
    return key === undefined ? Promise.resolve(false) : finishFor(key, next, byHistory);
  }

  /**
   * "Create long note": one-tab mode, with one open it's finished (as Finish does), then a new one opens,
   * inside it. Side by side, the new note opens in the Active column, finishing that column's editor first
   * (the others are left alone). If it can't be finished (a refused save), it stays open and nothing new starts.
   */
  function createLongForm() {
    if (!sideBySide) {
      if (oneTabEditor) void finishOneTab({ parentId: longFormId }, false);
      else openLongForm(undefined);
      return;
    }
    const open = editorsRef.current.find((editor) => editor.column === sideBySide.active);
    if (open) void finishFor(open.key, { parentId: open.id }, false);
    else showSideEditor(sideBySide.active, undefined, {});
  }

  /** The long editor `key` closed: back to the add area, or straight on to the next long note. */
  function longFormFinished(key: number, deleted: boolean | undefined) {
    const editor = editorsRef.current.find((other) => other.key === key);
    if (!editor) return;
    if (deleted && editor.id !== undefined) cancelledNotes.current.add(editor.id);
    const next = nextEditor.current.get(key);
    nextEditor.current.delete(key);
    finishers.current.delete(key);
    const byHistory = leftByHistory.current;
    leftByHistory.current = false;
    if (editor.side) {
      // No other editor takes over as the parent: none is selected.
      setEditors((was) => was.filter((other) => other.key !== key));
      setSelectedEditor((was) => (was === key ? undefined : was));
      if (next?.then) {
        next.then();
        return;
      }
      if (next?.afterwards) {
        next.afterwards();
        return;
      }
      if (next && sideBySideOn) showSideEditor(editor.column, next.note, { converted: next.converted, parentId: next.parentId });
      return;
    }
    if (next?.then) {
      closeLongForm();
      next.then();
    } else if (next?.afterwards) {
      closeLongForm();
      if (!byHistory) onOpenNoteChange(undefined);
      next.afterwards();
    } else if (next?.note) {
      showLongForm(next.note);
    } else if (next) {
      showLongForm(undefined, { parentId: next.parentId });
      onOpenNoteChange("new", { newEntry: true });
    } else {
      closeLongForm();
      if (!byHistory) onOpenNoteChange(undefined);
    }
  }

  function closeLongForm() {
    setEditors((was) => was.filter((editor) => editor.side));
    const before = selectionBeforeLongForm.current;
    selectionBeforeLongForm.current = undefined;
    onTagSelectionChange(before && before.tabId === selectedTab?.id ? before.selection : {});
  }

  /** An editor saved a version of its note (`created` the first time, when its title is accepted). */
  function editorSaved(key: number, note: Note, created: boolean) {
    if (created) {
      onNoteAdded(note);
    } else {
      onNoteUpdated(note);
    }
    setEditors((was) => (was.some((editor) => editor.key === key && editor.id !== note.id) ? was.map((editor) => (editor.key === key ? { ...editor, id: note.id } : editor)) : was));
    if (!created) return;
    const editor = editorsRef.current.find((other) => other.key === key);
    // A new note's address gets its id once its title is accepted (one-tab mode); side by side it becomes the selected parent.
    if (editor?.side) selectEditor(key, editor.column);
    else if (!editor?.side) onOpenNoteChange(note.id, { replace: true });
  }

  // ---- Side by side: which editor is the parent of new notes (Specs/long-form.md, "Long notes side by side") ----

  /** Makes the editor the parent of new regular notes (unselecting any other), and its column the Active one. */
  function selectEditor(key: number, column: number) {
    setSelectedEditor(key);
    sideBySide?.onActivate(column);
  }

  /** The editor's parent button: selects it, or (when it's the selected one) unselects it, leaving the Active column as it is. */
  function toggleParent(key: number) {
    const editor = editorsRef.current.find((other) => other.key === key);
    if (!editor || editor.id === undefined) return;
    if (selectedEditor === key) setSelectedEditor(undefined);
    else selectEditor(key, editor.column);
  }

  /**
   * A click or typing in an editor whose column isn't Active makes the column Active and (once its title
   * is accepted) the editor the parent. In the Active column it changes nothing: an editor whose parent
   * button is off is only selected again by that button, which does its own work.
   */
  function interactEditor(key: number, event: SyntheticEvent) {
    if (!sideBySide || (event.target as Element).closest?.(".lf-parent-button")) return;
    const editor = editorsRef.current.find((other) => other.key === key);
    if (!editor || editor.column === sideBySide.active) return;
    if (editor.id !== undefined) selectEditor(key, editor.column);
    else sideBySide.onActivate(editor.column);
  }

  /** A press on a column's notes makes it Active (and so unselects the parent). */
  function pressColumn(column: number) {
    if (sideBySide && column !== sideBySide.active) sideBySide.onActivate(column);
  }

  // Another column becoming Active (a click, Back or Forward, the selected tab deleted) unselects the parent,
  // unless it's the parent's own column: so the selected parent is always in the Active column.
  const activeColumn = sideBySide?.active;
  const wasActiveColumn = useRef(activeColumn);
  useEffect(() => {
    const was = wasActiveColumn.current;
    wasActiveColumn.current = activeColumn;
    if (was === undefined || was === activeColumn) return;
    setSelectedEditor((key) => (editorsRef.current.find((editor) => editor.key === key)?.column === activeColumn ? key : undefined));
  }, [activeColumn]);

  // When an editor becomes the parent, the add area's dropdowns are reset to its column's tab's tags and
  // unlocked, as when a long note opens in one-tab mode (again each time it moves to another column's
  // editor). With none selected, they're back to normal: the Active tab's tags, locked.
  const parentKey = parentEditor?.key;
  const hadParent = useRef(false);
  useEffect(() => {
    if (!sideBySideOn) {
      if (hadParent.current) {
        hadParent.current = false;
        onTagSelectionChange({});
      }
      return;
    }
    if (parentKey === undefined) {
      if (hadParent.current) {
        hadParent.current = false;
        onTagSelectionChange({});
      }
      return;
    }
    hadParent.current = true;
    const column = editorsRef.current.find((editor) => editor.key === parentKey)?.column;
    const tab = column === undefined ? undefined : sideBySide?.columns[column]?.tab;
    startChildTags({}, constraintsFor(tab?.categories ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only as the parent or the tab changes: the columns are fresh objects each render, and would reset the tags picked.
  }, [parentKey, selectedTab?.id, sideBySideOn]);

  // ---- Side by side: editors whose column goes, and the screen turning (Specs/long-form.md, "Long notes side by side") ----

  /** How many columns show (none in one-tab mode). */
  const shownColumns = sideBySide?.columns.length ?? 0;
  /** Editors whose column isn't showing: the window got narrower, or the tablet was turned, and they couldn't be finished. */
  const [held, setHeld] = useState<Record<number, HeldReason>>({});
  const isHeld = (editor: OpenEditor) => editor.side && editor.column >= shownColumns;

  // The screen turning (as `screen.orientation` says, not just the window's size) is told apart from a window
  // made narrower: a turned screen holds a column that no longer fits, a narrower window finishes it.
  const justTurned = useScreenTurned();

  // Columns that go: their editors are finished (as Finish does); one that can't be (a refused save), or on a
  // tablet that was turned, is held: hidden but kept as it is, with a notice, until it can be shown or finished.
  useEffect(() => {
    const going = editorsRef.current.filter((editor) => editor.side && editor.column >= shownColumns);
    setHeld((was) => {
      const next: Record<number, HeldReason> = {};
      for (const editor of going) next[editor.key] = was[editor.key] ?? (justTurned() ? "turned" : "narrow");
      return Object.keys(next).length === Object.keys(was).length && Object.keys(next).every((key) => was[Number(key)] === next[Number(key)]) ? was : next;
    });
    if (going.length === 0) return;
    // Hidden, so none of them is the selected parent.
    setSelectedEditor((key) => (going.some((editor) => editor.key === key) ? undefined : key));
    if (justTurned()) return;
    for (const editor of going) if (!held[editor.key]) void finishFor(editor.key, undefined, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only as the number of columns changes, not as editors are held or finished.
  }, [shownColumns]);

  /**
   * Finishes every open editor (as their Finish buttons do), then does `action`: leaving side by side
   * (Expand, Settings). If any can't be finished, all stay open and `action` isn't done, nor later.
   * The editor `keep` (by key) is left open.
   */
  async function finishAllThen(action: () => void, keep?: number) {
    const open = editorsRef.current.filter((editor) => editor.side && editor.key !== keep);
    if (open.length === 0) {
      action();
      return;
    }
    // First every editor saves (staying open): if any can't, none is closed. Only then do they all close.
    const saved = await Promise.all(open.map((editor) => finishers.current.get(editor.key)?.current?.(false) ?? false));
    if (!saved.every(Boolean)) return;
    const closed = await Promise.all(open.map((editor) => finishFor(editor.key, undefined, false)));
    if (closed.every(Boolean)) action();
  }

  // While any editor is open (either mode) the screen is locked to the orientation it was in when the first one opened.
  useOrientationLock(editors.length > 0);

  // ---- "Open tab alongside" (Specs/long-form.md, "Opening a tab alongside"): the one-tab editor moves into a column, as it is ----

  /** Set just before side by side is turned on by "Open tab alongside" (or Forward to it): the one-tab editor goes into the Active column. */
  const carrying = useRef(false);

  /** "Open tab alongside", or Forward back to it: side by side is about to come on, and the one-tab editor goes with it. */
  function carryAlongside() {
    carrying.current = true;
  }

  /** Set just before side by side is turned on by a long note's "Edit in new column": the note to open in the second column. */
  const openingInNewColumn = useRef<Note>(undefined);

  /**
   * A long note's "Edit in new column" (one-tab mode, its Edit button held down): `start` turns side by side
   * on, the selected tab in both columns, and the note then opens in the second column.
   */
  function openInNewColumn(note: Note, start: () => void) {
    openingInNewColumn.current = note;
    start();
  }

  /**
   * Back to the page before "Open tab alongside": every editor but note `noteId`'s is finished (as Expand
   * does), then that one goes back to one tab as it is, and `leave` turns side by side off. If any can't be
   * finished, everything stays as it is.
   */
  async function backToOneTab(noteId: number | undefined, leave: () => void): Promise<void> {
    const kept = noteId === undefined ? undefined : editorsRef.current.find((editor) => editor.side && editor.id === noteId);
    await finishAllThen(() => {
      if (kept) {
        setEditors((was) => was.map((editor) => (editor.key === kept.key ? { ...editor, side: false, column: 0 } : editor)));
        setSelectedEditor(undefined);
      }
      leave();
    }, kept?.key);
  }

  // Side by side coming on: the one-tab editor is carried into the Active column (by "Open tab alongside"),
  // or else (the window widened, and it couldn't be finished) it's finished. Before the page is drawn, so the
  // carried editor isn't seen covering the columns.
  const wasSideBySide = useRef(sideBySideOn);
  useLayoutEffect(() => {
    const was = wasSideBySide.current;
    wasSideBySide.current = sideBySideOn;
    const carry = carrying.current;
    carrying.current = false;
    const newColumnNote = openingInNewColumn.current;
    openingInNewColumn.current = undefined;
    if (was || !sideBySideOn || !sideBySide) return;
    if (newColumnNote && sideBySide.columns.length > 1) showSideEditor(1, newColumnNote, {});
    const oneTab = editorsRef.current.find((editor) => !editor.side);
    if (!oneTab) return;
    if (!carry) {
      void finishOneTab(undefined, true);
      return;
    }
    const column = sideBySide.active;
    selectionBeforeLongForm.current = undefined;
    setEditors((all) => all.map((editor) => (editor.key === oneTab.key ? { ...editor, side: true, column } : editor)));
    if (oneTab.id !== undefined) selectEditor(oneTab.key, column);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only as side by side goes on or off; the rest is read as it is at that moment.
  }, [sideBySideOn]);

  // Side by side going off: an editor carried back (Back from "Open tab alongside") gets the add area's dropdowns
  // as a one-tab editor does (after the parent's dropdowns above are put back), and the address's note is followed.
  const wasSideBySideAfter = useRef(sideBySideOn);
  useEffect(() => {
    const was = wasSideBySideAfter.current;
    wasSideBySideAfter.current = sideBySideOn;
    if (!was || sideBySideOn) return;
    if (editorsRef.current.some((editor) => !editor.side)) {
      selectionBeforeLongForm.current = { tabId: selectedTab?.id, selection: {} };
      startChildTags({});
    }
    followOpenNote.current?.(openNote);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only as side by side goes on or off; the rest is read as it is at that moment.
  }, [sideBySideOn]);

  // In stylus mode, while any editor is open side by side, finger and palm touches outside the Active column are ignored.
  usePalmGuard(stylusMode && sideBySideOn && editors.some((editor) => editor.side), sideBySide?.active);

  /**
   * Back, Forward, a reload or a link changed which long note the address says is open: the editor
   * follows, finishing the open one first (as Finish does). A note that's gone, or in the Bin, can't open:
   * it's left out of the address, with a notice. Side by side the address doesn't name editors.
   */
  const followOpenNote = useRef<(target: number | "new" | undefined) => void>(undefined);
  followOpenNote.current = (target) => {
    if (sideBySideOn || target === editorNoteRef.current) return;
    if (target === undefined) {
      void finishOneTab(undefined, true);
      return;
    }
    const note = target === "new" ? undefined : notes.find((n) => n.id === target);
    if (!note || !isLongForm(note) || lifetimeOf(note) === LIFETIME_BIN) {
      if (editorNoteRef.current !== undefined) void finishOneTab(undefined, true);
      onOpenNoteChange(undefined, { replace: true });
      if (target !== "new" && (!note || lifetimeOf(note) === LIFETIME_BIN)) setNotice({ text: "That note has been deleted." });
      return;
    }
    if (editorNoteRef.current === undefined) showLongForm(note);
    else void finishOneTab({ note }, true);
  };
  useEffect(() => followOpenNote.current?.(openNote), [openNote]);

  return {
    editors,
    oneTabEditor,
    parentEditor,
    longFormId,
    addBlocked,
    selectedEditor,
    held,
    isHeld,
    shownColumns,
    openLongForm,
    createLongForm,
    finishFor,
    finishThen,
    finishThenAfterwards,
    finisherFor,
    finishAllThen,
    carryAlongside,
    openInNewColumn,
    backToOneTab,
    longFormFinished,
    editorSaved,
    toggleParent,
    interactEditor,
    pressColumn,
  };
}
