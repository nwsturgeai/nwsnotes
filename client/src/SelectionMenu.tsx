/* The long editor's scissors button and its menu, for moving the selected text to another note, and its pop-ups. */
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faScissors } from "@fortawesome/free-solid-svg-icons";
import { useAppStatus } from "./appStatusContext";
import { NewNoteTitleDialog, TextTargetDialog, textTargets } from "./ExtractPageDialogs";
import { unlessIgnoredTap } from "./ignoredTap";
import { useNotebook } from "./notebookContext";
import type { TagSelection } from "./TagPickers";
import type { MovingSelection } from "./useMovingSelection";

export function SelectionMenu({ moving, busy, editable }: { moving: MovingSelection; busy: boolean; editable: boolean }) {
  const { stylusMode, offline } = useAppStatus();
  const { hasSelection, menu, chooseSelectionAction } = moving;
  const menuAction = (action: () => void) => unlessIgnoredTap(stylusMode, action);
  return (
    <div className="lf-selection-menu" ref={menu.ref}>
      <button
        ref={menu.button}
        type="button"
        className="icon-button lf-scissors"
        aria-label="Copy or cut the selection"
        title={hasSelection ? "Copy or cut the selection into another note" : "Select some text to copy or cut it into another note"}
        aria-haspopup="menu"
        aria-expanded={menu.place !== undefined}
        disabled={busy || !hasSelection}
        onClick={menu.toggle}
      >
        <FontAwesomeIcon icon={faScissors} />
      </button>
      {menu.place && (
        <div className="tag-dropdown-list lf-selection-menu-list" role="menu" aria-label="Selection options" style={menu.place}>
          <button type="button" role="menuitem" className="tag-option" onClick={menuAction(() => chooseSelectionAction(false, "new"))}>
            Copy selection to new note
          </button>
          <button type="button" role="menuitem" className="tag-option" disabled={!editable} onClick={menuAction(() => chooseSelectionAction(true, "new"))}>
            Cut selection into new note
          </button>
          {/* These change another note already on the server, from this device's copy of it: not offline. */}
          <button
            type="button"
            role="menuitem"
            className="tag-option"
            disabled={offline}
            title={offline ? "Not available offline" : undefined}
            onClick={menuAction(() => chooseSelectionAction(false, "existing"))}
          >
            Copy selection and append to existing
          </button>
          <button
            type="button"
            role="menuitem"
            className="tag-option"
            disabled={!editable || offline}
            title={offline ? "Not available offline" : undefined}
            onClick={menuAction(() => chooseSelectionAction(true, "existing"))}
          >
            Cut selection and append to existing
          </button>
        </div>
      )}
    </div>
  );
}

export function SelectionDialogs({
  moving,
  noteId,
  selection,
}: {
  moving: MovingSelection;
  noteId: number | undefined;
  /** The note's tags, which a new note starts with. */
  selection: TagSelection;
}) {
  const { notes, noteOrder, userCategories: categories } = useNotebook();
  const { movingSelection, setMovingSelection, selectionToNewNote, selectionToNote } = moving;
  return (
    <>
      {movingSelection?.where === "new" && (
        <NewNoteTitleDialog
          categories={categories}
          initialSelection={selection}
          onCreate={(titleText, tagIds) => void selectionToNewNote(titleText, tagIds)}
          onCreateAndSetParent={(titleText, tagIds) => void selectionToNewNote(titleText, tagIds, true)}
          onCancel={() => setMovingSelection(undefined)}
        />
      )}
      {movingSelection?.where === "existing" && (
        <TextTargetDialog
          targets={textTargets(notes, noteOrder, noteId, movingSelection.text)}
          onChoose={(target) => void selectionToNote(target)}
          onCancel={() => setMovingSelection(undefined)}
        />
      )}
    </>
  );
}
