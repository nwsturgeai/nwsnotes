/*
 * One note on a whiteboard (Specs/whiteboard.md): a bordered rectangle with its title and tags, in the
 * list's colours and text size. Its ellipsis button, in the top-right corner, has the title's first line
 * wrapping around it (it floats); the later lines can run underneath. The menu behind the button comes in a
 * later stage, so for now it's drawn but greyed out.
 */
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faEllipsis } from "@fortawesome/free-solid-svg-icons";
import { allows, lifetimeOf, LIFETIME_ARCHIVED, LIFETIME_BIN, LIFETIME_WAITING, type Note } from "@nwsnotes/shared";
import { noteBackground, noteHue } from "./colours";
import { FormattedText } from "./FormattedText";
import { HandwrittenTitle } from "./NoteParts";
import type { NoteItemContext, NoteListView } from "./NoteItem";
import { TagPills } from "./TagPills";

export function BoardNote({ note, list, ctx }: { note: Note; list: NoteListView; ctx: NoteItemContext }) {
  const lifetime = lifetimeOf(note);
  const editing = note.id === ctx.editingNote?.id;
  const coloured = lifetime !== LIFETIME_BIN && noteHue(note, ctx.categories) !== undefined;
  const hue = coloured && !editing ? noteHue(note, ctx.categories) : undefined;
  const classes = [
    "board-note",
    editing && "editing",
    hue !== undefined && "tinted",
    !coloured && lifetime === LIFETIME_WAITING && "waiting",
    !coloured && lifetime === LIFETIME_ARCHIVED && "archived",
    lifetime === LIFETIME_BIN && "binned",
  ].filter(Boolean);
  const canEdit = !note.shared || allows(note.shared.permission, "edit");
  return (
    <div className={classes.join(" ")} style={hue !== undefined ? { background: noteBackground(note, hue) } : undefined}>
      <button type="button" className="note-button board-note-menu" aria-label="Note actions" title="Note actions" disabled>
        <FontAwesomeIcon icon={faEllipsis} />
      </button>
      {note.titleImage !== undefined ? <HandwrittenTitle image={note.titleImage} /> : <FormattedText text={note.titleText ?? ""} links />}
      <TagPills
        tagIds={note.tagIds}
        categories={ctx.categories}
        extra={ctx.pillsFor(note, list)}
        hideTagIds={list.hideTagIds}
        showSharing
        onNewClick={ctx.offline || !canEdit ? undefined : ctx.confirmResetNew}
        newClickDisabled={ctx.resettingNew}
      />
    </div>
  );
}
