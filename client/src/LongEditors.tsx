/* The notes page's open long editors, and a line for each one whose column is hidden (see useLongFormEditors.ts). */
import type { Note } from "@nwsnotes/shared";
import type { EditorMenus } from "./editorMenus";
import { LongFormEditor } from "./LongFormEditor";
import { useNotebook } from "./notebookContext";
import type { SideBySideView } from "./NotesPage";
import type { LongFormEditors, OpenEditor } from "./useLongFormEditors";
import type { LongNoteTags } from "./useLongNoteTags";
import type { SetNotice } from "./useNotice";
import "./LongEditors.css";

/** Columns whose editor is kept, hidden (the window or the tablet turned), until it can be shown or finished. */
export function HeldEditors({ longForm }: { longForm: LongFormEditors }) {
  const { editors, held, isHeld, finishFor } = longForm;
  return editors
    .filter((editor) => isHeld(editor))
    .map((editor) => (
      <div className="held-notice" role="status" key={editor.key}>
        <span>
          {(held[editor.key] ?? "narrow") === "turned"
            ? `Column ${editor.column + 1} is hidden while the tablet is ${screen.orientation?.type?.startsWith("portrait") ? "upright" : "turned sideways"}. Turn it back to see it.`
            : `Column ${editor.column + 1} is hidden because the window is too narrow. Make it wider to see it.`}
        </span>
        <button type="button" className="button" onClick={() => void finishFor(editor.key, undefined, false)}>
          Finish it
        </button>
      </div>
    ));
}

interface Props {
  longForm: LongFormEditors;
  sideBySide: SideBySideView | undefined;
  menus: EditorMenus;
  /** The tags and parent a new long note starts with. */
  tabTags: Map<number, number>;
  newParent: number | undefined;
  /** The selected tab's name (undefined for "All"). */
  tabName: string | undefined;
  /** The add area's height, which the editors stay above. */
  bottom: number;
  longTags: LongNoteTags;
  onViewHierarchy: (note: Note, column: number | undefined) => void;
  setNotice: SetNotice;
}

/**
 * One-tab mode: the editor covers everything above the add area. Side by side: each editor is over its own
 * column. They're all in this one place, whether or not their column is showing, so a hidden column's editor
 * keeps its state and comes back as it was, and "Open tab alongside" (or Back) moves an editor between one
 * tab and a column as it is.
 */
export function LongEditors({ longForm, sideBySide, menus, tabTags, newParent, tabName, bottom, longTags, onViewHierarchy, setNotice }: Props) {
  const { onNotesChanged } = useNotebook();
  const { editors, selectedEditor, isHeld, shownColumns, finishThen, finisherFor, backToOneTab, longFormFinished, editorSaved, toggleParent, interactEditor } = longForm;
  const { hierarchyFor, lifetimeFor, alongsideFor } = menus;
  const { tagsEditor, tagsPanel } = longTags;

  /** A long editor: covering everything above the add area (one-tab mode), or filling its column. */
  function longFormEditor(editor: OpenEditor, inColumn: boolean) {
    return (
      <LongFormEditor
        // A fresh editor for each note opened.
        key={editor.key}
        note={editor.note}
        // A new long note starts in the parent new notes would get, or in the long note it was started from.
        initialParentId={editor.note ? editor.note.parentId : (editor.parentId ?? newParent)}
        startInDetails={editor.converted}
        tabTags={tabTags}
        tabName={(inColumn ? sideBySide?.columns[editor.column]?.tab?.name : tabName) ?? "All"}
        bottom={bottom}
        inColumn={inColumn}
        tagsPanel={tagsEditor?.key === editor.key ? tagsPanel : undefined}
        held={isHeld(editor)}
        column={isHeld(editor) ? undefined : editor.column}
        columnPlace={
          inColumn && sideBySide && !isHeld(editor)
            ? { before: editor.column > 0, after: editor.column < shownColumns - 1, active: editor.column === sideBySide.active }
            : undefined
        }
        parentButton={
          inColumn
            ? {
                selected: selectedEditor === editor.key,
                hint: editor.id === undefined ? "Accept the title first" : undefined,
                onToggle: () => toggleParent(editor.key),
              }
            : undefined
        }
        onInteract={inColumn ? (event) => interactEditor(editor.key, event) : undefined}
        onSaved={(note, created) => editorSaved(editor.key, note, created)}
        onFinish={(deleted) => {
          longFormFinished(editor.key, deleted);
          if (deleted) onNotesChanged();
        }}
        finishRef={finisherFor(editor.key)}
        alongside={inColumn ? undefined : alongsideFor(editor.id)}
        // Side by side: the "…" menu's "Expand this note across all columns". The other editors are finished (as
        // Expand does), then side by side goes off and this editor goes to one tab as it is.
        // Finished first (as Finish does): if it can't be (a refused save), it stays open.
        hierarchy={hierarchyFor(
          editor.id,
          (note) => finishThen(editor.key, () => onViewHierarchy(note, inColumn ? editor.column : undefined)),
          inColumn ? editor.column : "one-tab",
        )}
        lifetime={lifetimeFor(editor.id, editor.key)}
        expand={
          inColumn && sideBySide
            ? {
                hint: editor.id === undefined ? "Accept the title first" : undefined,
                onExpand: () => void backToOneTab(editor.id, () => sideBySide.onExpand(editor.column, editor.id)),
              }
            : undefined
        }
        onNotice={(text) => setNotice({ text })}
      />
    );
  }

  if (editors.length === 0) return null;
  return (
    <div
      className={editors.some((editor) => editor.side) ? "side-editors" : "one-tab-editors"}
      style={
        editors.some((editor) => editor.side)
          ? { bottom, gridTemplateColumns: `repeat(${Math.max(shownColumns, 1)}, minmax(0, 1fr))` }
          : undefined
      }
    >
      {editors.map((editor) => longFormEditor(editor, editor.side))}
    </div>
  );
}
