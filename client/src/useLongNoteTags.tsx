/* The add area's "Tags for this Long note" mode (Specs/long-form.md, "The long note's tags in the add area"). */
import { useEffect, useRef, useState } from "react";
import { isLongForm, lifetimeOf, LIFETIME_BIN } from "@nwsnotes/shared";
import { useAppStatus } from "./appStatusContext";
import { flashIgnoredTap } from "./ignoredTap";
import type { TagsPanel } from "./LongFormEditor";
import { useNotebook } from "./notebookContext";
import type { SideBySideView } from "./NotesPage";
import { LONG_FORM_TITLE_FIRST } from "./notesPageHelpers";
import type { TagSelection } from "./TagPickers";
import type { LongFormEditors } from "./useLongFormEditors";
import "./useLongNoteTags.css";

export interface LongNoteTagsInput extends Pick<LongFormEditors, "editors" | "oneTabEditor" | "isHeld"> {
  sideBySide: SideBySideView | undefined;
  /** The long note pinned as the selected tab, in one-tab mode. */
  pinnedNoteId: number | undefined;
  /** A regular note is part-way written in the add area. */
  draft: boolean;
  /** The add area is being used for something else: a note is being edited, or multi-select is on. */
  blocked: boolean;
  /** The categories shown as dropdowns rather than pills. */
  collapsed: number[];
  onCollapsedChange: (collapsed: number[]) => void;
}

export type LongNoteTags = ReturnType<typeof useLongNoteTags>;

export function useLongNoteTags({ sideBySide, editors, oneTabEditor, isHeld, pinnedNoteId, draft, blocked, collapsed, onCollapsedChange }: LongNoteTagsInput) {
  const { notes } = useNotebook();
  const { stylusMode } = useAppStatus();
  /**
   * The long note whose tags the add area shows ("Tags for this Long note" mode, see Specs/long-form.md,
   * "The long note's tags in the add area"): one-tab mode, the open editor's note or else the pinned note's;
   * side by side, the Active column's (its editor's, or its pseudo-tab's).
   */
  const tagsEditor = sideBySide
    ? editors.find((editor) => editor.side && editor.column === sideBySide.active && !isHeld(editor))
    : oneTabEditor;
  const tagsPinnedCandidate = tagsEditor ? undefined : sideBySide ? sideBySide.columns[sideBySide.active]?.tab?.noteId : pinnedNoteId;
  const tagsPinned =
    tagsPinnedCandidate !== undefined &&
    notes.some((note) => note.id === tagsPinnedCandidate && isLongForm(note) && lifetimeOf(note) !== LIFETIME_BIN)
      ? tagsPinnedCandidate
      : undefined;
  /** Which long note that is (by editor, or pinned note), so the area can tell when it changes. */
  const tagsTargetKey = tagsEditor ? `editor-${tagsEditor.key}` : tagsPinned !== undefined ? `pinned-${tagsPinned}` : undefined;
  /**
   * "Add a regular note" was clicked: the add area is back to adding regular notes (with the long note's tags
   * kept in its editor) until a note is added or Clear is pressed.
   */
  const [addingRegular, setAddingRegular] = useState(false);
  // Another long note's tags to show (one opened, or another column made Active): its tags show, unless a
  // regular note is part-way written (typed or handwritten), which is kept, with the area as it is.
  const draftRef = useRef(false);
  draftRef.current = draft;
  useEffect(() => {
    setAddingRegular(draftRef.current);
  }, [tagsTargetKey]);
  /** The add area shows the long note's tags instead of the new-note controls (not while a note is being edited, or in multi-select). */
  const tagsMode = tagsTargetKey !== undefined && !addingRegular && !blocked;
  /** The add area's tags-mode label: side by side it names the note (as saved, cut to 20 characters). */
  const tagsLabel = (() => {
    const id = tagsEditor ? tagsEditor.id : tagsPinned;
    const saved = id === undefined ? undefined : (notes.find((note) => note.id === id)?.titleText ?? tagsEditor?.note?.titleText);
    if (!sideBySide || !saved) return "Tags for this Long note:";
    return `Tags for '${saved.length > 20 ? `${saved.slice(0, 19)}…` : saved}':`;
  })();
  /** "Add a regular note" waits for a new long note's title to be accepted. */
  const regularBlocked = tagsEditor !== undefined && tagsEditor.id === undefined;
  /** Set by the editor whose tags show, to read them as they are now. */
  const tagsSource = useRef<(() => TagSelection) | undefined>(undefined);
  /** The element in the add area the long note's tags are drawn into (by its editor). */
  const [tagsHost, setTagsHost] = useState<HTMLDivElement | null>(null);
  /** The add area's tags-mode part, where finger taps are ignored in stylus mode. */
  const [tagsArea, setTagsArea] = useState<HTMLDivElement | null>(null);
  // In stylus mode, finger and palm taps on the long note's tags in the add area are ignored (a stylus or
  // mouse works), so a hand resting there while writing can't change them. Fingers can still scroll.
  useEffect(() => {
    if (!tagsArea || !stylusMode) return;
    let lastPointerType = "";
    const onPointerDown = (event: PointerEvent) => {
      lastPointerType = event.pointerType;
    };
    const onClick = (event: MouseEvent) => {
      const pointerType = typeof PointerEvent !== "undefined" && event instanceof PointerEvent ? event.pointerType || (event.detail > 0 ? lastPointerType : "") : lastPointerType;
      if (pointerType !== "touch") return;
      event.preventDefault();
      event.stopPropagation();
      flashIgnoredTap(event.target);
    };
    tagsArea.addEventListener("pointerdown", onPointerDown, true);
    tagsArea.addEventListener("click", onClick, true);
    tagsArea.addEventListener("dblclick", onClick, true);
    return () => {
      tagsArea.removeEventListener("pointerdown", onPointerDown, true);
      tagsArea.removeEventListener("click", onClick, true);
      tagsArea.removeEventListener("dblclick", onClick, true);
    };
  }, [tagsArea, stylusMode]);

  /** Where the editor whose tags show draws them, in the add area (while it's in tags mode). */
  const tagsPanel: TagsPanel | undefined =
    tagsMode && tagsHost ? { host: tagsHost, collapsed, onCollapsedChange, current: tagsSource } : undefined;

  return {
    tagsEditor,
    tagsPinned,
    tagsTargetKey,
    tagsMode,
    tagsLabel,
    tagsPanel,
    /** The long note's tags as they are now in its editor. */
    currentTags: () => tagsSource.current?.(),
    regularBlocked,
    setAddingRegular,
    setTagsHost,
    setTagsArea,
  };
}

/** The add area in that mode: the long note's tags and parent (drawn here by its editor), and a link to add a regular note instead. */
export function LongNoteTagsArea({ longTags, onAddRegular }: { longTags: LongNoteTags; onAddRegular: () => void }) {
  const { tagsLabel, regularBlocked, setTagsHost, setTagsArea } = longTags;
  return (
    <div className="new-note-row">
      <div className="new-note-main" ref={setTagsArea} role="group" aria-label="Long note tags">
        <div className="long-tags-label">
          <span>{tagsLabel}</span>
          <button
            type="button"
            className="text-link"
            disabled={regularBlocked}
            title={regularBlocked ? LONG_FORM_TITLE_FIRST : undefined}
            onClick={onAddRegular}
          >
            Add a regular note
          </button>
        </div>
        <div className="long-tags-host" ref={setTagsHost} />
      </div>
      {/* The button columns keep their room, so nothing moves when the mode changes. */}
      <div className="new-note-buttons" aria-hidden />
    </div>
  );
}
