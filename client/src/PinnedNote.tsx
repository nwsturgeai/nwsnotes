import { useState } from "react";
import { isLongForm, lifetimeOf, LIFETIME_BIN } from "@nwsnotes/shared";
import { LongFormEditor, type TagsPanel } from "./LongFormEditor";
import { useNotebook } from "./notebookContext";
import type { AlongsideChoice } from "./AlongsideDialog";
import "./PinnedNote.css";

const NO_TAGS: ReadonlyMap<number, number> = new Map();

interface Props {
  /** The pinned note (a pseudo-tab's `noteId`). */
  noteId: number;
  /** While the add area shows this note's tags (see LongFormEditor). */
  tagsPanel?: TagsPanel;
  onNotice: (text: string) => void;
  /** One-tab mode, wide enough for side by side: "Open tab alongside" (see LongFormEditor). */
  alongside?: { choices: AlongsideChoice[]; initial: number | undefined; onOpen: (tabId: number | undefined) => void };
  /** Side by side: "Expand this note across all columns" (see LongFormEditor). */
  expand?: { hint?: string; onExpand: () => void };
  /** "View complete hierarchy" (see LongFormEditor). */
  hierarchy?: { hint?: string; onView: () => void; beside?: { label: string; onView: () => void } };
}

/**
 * A pseudo-tab's content: its long note's editor, in the place of the list of notes (see Specs/tabs.md,
 * "Pinned notes"). It has no Finish button: it stays until another tab is chosen or Settings opened, which
 * unmounts it, and the editor saves what's unsaved as it goes.
 */
export function PinnedNote({ noteId, tagsPanel, onNotice, alongside, expand, hierarchy }: Props) {
  const { notes, onNoteUpdated } = useNotebook();
  const note = notes.find((other) => other.id === noteId);
  /** Bumped when the editor closes itself (the other version was kept after a conflict), to open it afresh on the saved note. */
  const [reopened, setReopened] = useState(0);
  if (!note || !isLongForm(note) || lifetimeOf(note) === LIFETIME_BIN) {
    return (
      <p className="pinned-note-missing" role="status">
        This note is no longer available. Remove its tab in Settings.
      </p>
    );
  }
  return (
    <LongFormEditor
      // A fresh editor for each note, and after a conflict is settled.
      key={`${note.id}-${reopened}`}
      pinned
      note={note}
      initialParentId={note.parentId}
      tabTags={NO_TAGS}
      bottom={0}
      tagsPanel={tagsPanel}
      onSaved={(saved) => onNoteUpdated(saved)}
      onFinish={() => setReopened((n) => n + 1)}
      onNotice={onNotice}
      alongside={alongside}
      expand={expand}
      hierarchy={hierarchy}
    />
  );
}
