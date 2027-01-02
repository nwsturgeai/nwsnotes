/*
 * The tags and parent in the notes page's add area, as dropdowns or pills: the new note's, the edited note's or, in
 * edit-order mode with notes selected, the selected notes'.
 */
import type { Category, Note } from "@nwsnotes/shared";
import { useAppStatus } from "./appStatusContext";
import { useNotebook } from "./notebookContext";
import { creatorTagLock } from "./notesPageHelpers";
import { ParentPill } from "./ParentDialog";
import { BulkTagPicker, MixedTagPicker, SHARED_CATEGORY_LOCK, type TagSelection } from "./TagPickers";
import type { MultiSelect } from "./useMultiSelect";

interface Props {
  multiSelect: MultiSelect;
  /** The selected notes' Lifetime line, if it's offered. */
  bulkLifetimeCategory: Category | undefined;
  /** The note being edited, if any, with its choices. */
  editing:
    | {
        note: Note;
        categories: Category[];
        selection: TagSelection;
        onChange: (selection: TagSelection) => void;
        onPillDoubleClick: (selection: TagSelection) => void;
      }
    | undefined;
  /** The new note's choices, and the tab's rules for them. */
  selection: TagSelection;
  onChange: (selection: TagSelection) => void;
  constraints: Map<number, number[]>;
  excluded: Set<number> | undefined;
  /** The categories shown as dropdowns rather than pills. */
  collapsed: number[];
  onCollapsedChange: (collapsed: number[]) => void;
  disabled: boolean;
  /** Whether the Parent line can show: only if there's a long note to choose, too. */
  showParent: boolean;
  hasPossibleParents: boolean;
  /** The parent of the note being added or edited. */
  parentId: number | undefined;
  onChooseParent: () => void;
}

export function AddAreaTags({
  multiSelect,
  bulkLifetimeCategory,
  editing,
  selection,
  onChange,
  constraints,
  excluded,
  collapsed,
  onCollapsedChange,
  disabled,
  showParent,
  hasPossibleParents,
  parentId,
  onChooseParent,
}: Props) {
  const { notes, userCategories } = useNotebook();
  const { offline } = useAppStatus();
  // The pills for the selected notes show only once some are selected (in edit-order mode).
  const { bulkTagging: bulk, bulkParent } = multiSelect;
  /**
   * The last line after the categories, at any height: the note's parent (with notes selected, theirs).
   * In the collapsed area it scrolls with the dropdowns if they don't all fit.
   */
  const parentRow =
    showParent && hasPossibleParents ? (
      <div className="tag-pill-row" role="group" aria-label="Parent">
        <span className="tag-pill-category">Parent</span>
        {bulk && bulkParent ? (
          // Only their owner moves notes shared with you into or out of long notes.
          <ParentPill
            parentId={bulkParent.parentId}
            mixed={bulkParent.mixed}
            disabled={disabled || notes.some((note) => note.shared && bulk.noteIds.includes(note.id))}
            onClick={onChooseParent}
          />
        ) : (
          <ParentPill parentId={parentId} disabled={disabled} onClick={onChooseParent} />
        )}
      </div>
    ) : undefined;

  return bulk ? (
    <BulkTagPicker
      // Tags shared with you can't be added to your own notes.
      categories={[...userCategories.filter((category) => !category.shared), ...(bulkLifetimeCategory ? [bulkLifetimeCategory] : [])]}
      notes={notes.filter((note) => bulk.noteIds.includes(note.id))}
      changes={bulk.changes}
      onChange={multiSelect.changeBulkTags}
      disabled={disabled}
      showSharing
      lastRow={parentRow}
    />
  ) : editing ? (
    // A note shared with you keeps its owner's tags ("Shared with me"): only your own can change.
    <MixedTagPicker
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
      categories={editing.categories}
      selection={editing.selection}
      onChange={editing.onChange}
      onPillDoubleClick={editing.onPillDoubleClick}
      disabled={disabled}
      // Your own note can move into a tag shared with you, and one of yours shared with you can come back, but only online.
      lockedCategoryIds={(editing.note.shared && !editing.note.shared.yours) || offline ? SHARED_CATEGORY_LOCK : undefined}
      lockedTags={creatorTagLock(editing.note)}
      showSharing
      lastRow={parentRow}
    />
  ) : (
    <MixedTagPicker
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
      categories={userCategories}
      selection={selection}
      onChange={onChange}
      disabled={disabled}
      constraints={constraints}
      excluded={excluded}
      showSharing
      lastRow={parentRow}
    />
  );
}
