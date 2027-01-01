/* The long note's tags and parent, shown in the add area below its editor, and the pop-ups for choosing them. */
import { createPortal } from "react-dom";
import type { Note } from "@nwsnotes/shared";
import { useAppStatus } from "./appStatusContext";
import { ConfirmDialog } from "./ConfirmDialog";
import type { TagsPanel } from "./LongFormEditor";
import { useNotebook } from "./notebookContext";
import { creatorTagLock } from "./notesPageHelpers";
import { ParentDialog, ParentPill } from "./ParentDialog";
import { MixedTagPicker, SHARED_CATEGORY_LOCK } from "./TagPickers";
import type { NoteFields } from "./useNoteFields";
import { sharedTagsOwner, type NoteTags } from "./useNoteTags";

/** Drawn in the add area from here, so the tags and parent stay this editor's. */
export function NoteTagsPanel({
  tagsPanel,
  fields,
  tags,
  liveNote,
  disabled,
}: {
  tagsPanel: TagsPanel;
  fields: NoteFields;
  tags: NoteTags;
  /** The note as the app has it now. */
  liveNote: Note | undefined;
  disabled: boolean;
}) {
  const { userCategories: categories } = useNotebook();
  const { offline } = useAppStatus();
  return createPortal(
    <MixedTagPicker
      collapsed={tagsPanel.collapsed}
      onCollapsedChange={tagsPanel.onCollapsedChange}
      categories={categories}
      selection={fields.selection}
      onChange={tags.changeTags}
      // A note shared with you keeps its owner's tags ("Shared with me"): only your own can change. Unless it's
      // your own note in their notebook; and your own note can move into a tag shared with you; both only online.
      disabled={disabled}
      lockedCategoryIds={(liveNote?.shared && !liveNote.shared.yours) || offline ? SHARED_CATEGORY_LOCK : undefined}
      lockedTags={creatorTagLock(liveNote)}
      showSharing
      lastRow={
        <div className="tag-pill-row" role="group" aria-label="Parent">
          <span className="tag-pill-category">Parent</span>
          <ParentPill parentId={fields.parentId} disabled={disabled} onClick={() => tags.setChoosingParent(true)} />
        </div>
      }
    />,
    tagsPanel.host,
  );
}

/** The Parent pop-up, and the question before tags move the note to another notebook. */
export function NoteTagDialogs({
  fields,
  tags,
  noteId,
  note,
}: {
  fields: NoteFields;
  tags: NoteTags;
  noteId: number | undefined;
  /** The note as the editor opened on it. */
  note: Note | undefined;
}) {
  const { userCategories: categories } = useNotebook();
  return (
    <>
      {tags.choosingParent && (
        <ParentDialog
          parentId={fields.parentId}
          childId={noteId}
          owner={note?.shared ? { id: note.shared.ownerId, name: note.shared.ownerName } : sharedTagsOwner(categories, fields.selection)}
          onSet={tags.changeParent}
          onCancel={() => tags.setChoosingParent(false)}
        />
      )}
      {tags.confirmingMove && (
        <ConfirmDialog
          message={tags.confirmingMove.message}
          details={tags.confirmingMove.details}
          confirmLabel="Yes"
          cancelLabel="No"
          danger={false}
          onConfirm={tags.confirmMove}
          onCancel={tags.cancelMove}
        />
      )}
    </>
  );
}
