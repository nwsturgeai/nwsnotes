import { useEffect, useMemo, useRef, useState } from "react";
import { DETAILS_TEXT_MAX_LENGTH, MAX_DETAILS_PAGES, TITLE_MAX_LENGTH, appendOnNewLine, detailsPagesOf, lifetimeOf, LIFETIME_BIN, longNoteSize, orderNotes, withoutMarkers, allows, type Category, type Note } from "@nwsnotes/shared";
import { shortTitle } from "./parents";
import { selectedTagIds, TagPickers, type TagSelection } from "./TagPickers";
import "./ExtractPageDialogs.css";

/**
 * The app's own pop-up asking for the title and tags of the new note a page is being moved into. The tags
 * start as the note the page comes from has them.
 */
export function NewNoteTitleDialog({
  categories,
  initialSelection,
  onCreate,
  onCreateAndSetParent,
  onCancel,
}: {
  categories: Category[];
  initialSelection: TagSelection;
  onCreate: (title: string, tagIds: number[]) => void;
  /** Like onCreate, then the Parent pop-up is shown for the new note. */
  onCreateAndSetParent: (title: string, tagIds: number[]) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState("");
  const [selection, setSelection] = useState<TagSelection>(initialSelection);
  const trimmed = title.trim();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="confirm-dialog"
      aria-labelledby="extract-title-heading"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (trimmed) onCreate(trimmed, selectedTagIds(categories, selection));
        }}
      >
        <p id="extract-title-heading" className="due-date-title">
          Title of the new note
        </p>
        <input
          type="text"
          aria-label="Title of the new note"
          value={title}
          maxLength={TITLE_MAX_LENGTH}
          onChange={(event) => setTitle(event.target.value)}
          autoFocus
          style={{ width: "100%", boxSizing: "border-box" }}
        />
        {categories.length > 0 && (
          <div className="extract-tags" role="group" aria-label="Tags of the new note">
            <p className="due-date-title">Tags</p>
            <TagPickers categories={categories} selection={selection} onChange={setSelection} disabled={false} showSharing />
          </div>
        )}
        <div className="form-buttons">
          <button type="submit" className="button primary" disabled={!trimmed}>
            Create note
          </button>
          <button
            type="button"
            className="button"
            disabled={!trimmed}
            onClick={() => onCreateAndSetParent(trimmed, selectedTagIds(categories, selection))}
          >
            Save and set parent
          </button>
          <button type="button" className="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}

/**
 * The handwritten long notes a page could be added to: not the note itself, nothing in the Bin,
 * nothing with all the pages it can have, and nothing the user can't edit.
 */
export function pageTargets(notes: Note[], noteOrder: number[], excludeId: number | undefined): Note[] {
  return orderNotes(
    notes.filter(
      (note) =>
        note.id !== excludeId &&
        note.detailsImage !== undefined &&
        lifetimeOf(note) !== LIFETIME_BIN &&
        detailsPagesOf(note).length < MAX_DETAILS_PAGES &&
        (!note.shared || allows(note.shared.permission, "edit")),
    ),
    noteOrder,
  );
}

/** The app's own pop-up listing the notes a page can be added to (at the end), with one chosen. */
export function PageTargetDialog({ targets, onChoose, onCancel }: { targets: Note[]; onChoose: (note: Note) => void; onCancel: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState<number>();
  const target = useMemo(() => targets.find((note) => note.id === chosen), [targets, chosen]);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="confirm-dialog parent-dialog"
      aria-labelledby="extract-target-heading"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <p id="extract-target-heading" className="due-date-title">
        Add this page to
      </p>
      {targets.length === 0 ? (
        <p className="parent-dialog-empty">There are no other handwritten long notes with fewer than {MAX_DETAILS_PAGES} pages.</p>
      ) : (
        <div className="parent-dialog-list" role="radiogroup" aria-label="Notes to add the page to">
          {targets.map((note) => (
            <div key={note.id} className="parent-dialog-row">
              <label title={withoutMarkers(note.titleText ?? "")}>
                <input type="radio" name="extract-target" checked={chosen === note.id} onChange={() => setChosen(note.id)} />
                <span className="parent-dialog-title">
                  {shortTitle(note, 50)}
                  {note.shared && <span className="parent-dialog-owner"> ({note.shared.ownerName})</span>}{" "}
                  <span className="parent-dialog-owner">
                    ({detailsPagesOf(note).length} {detailsPagesOf(note).length === 1 ? "page" : "pages"})
                  </span>
                </span>
              </label>
            </div>
          ))}
        </div>
      )}
      <div className="form-buttons">
        <button type="button" className="button primary" disabled={!target} onClick={() => target && onChoose(target)}>
          Add page
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </dialog>
  );
}

/**
 * The long text notes some selected text could be added to: not the note itself, nothing in the Bin,
 * nothing without room for it (put on a new line at the end), and nothing the user can't edit.
 */
export function textTargets(notes: Note[], noteOrder: number[], excludeId: number | undefined, addition: string): Note[] {
  return orderNotes(
    notes.filter(
      (note) =>
        note.id !== excludeId &&
        note.detailsText !== undefined &&
        lifetimeOf(note) !== LIFETIME_BIN &&
        appendOnNewLine(note.detailsText, addition).length <= DETAILS_TEXT_MAX_LENGTH &&
        (!note.shared || allows(note.shared.permission, "edit")),
    ),
    noteOrder,
  );
}

/** The app's own pop-up listing the long text notes the selected text can be added to (at the end), with one chosen. */
export function TextTargetDialog({ targets, onChoose, onCancel }: { targets: Note[]; onChoose: (note: Note) => void; onCancel: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState<number>();
  const target = useMemo(() => targets.find((note) => note.id === chosen), [targets, chosen]);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="confirm-dialog parent-dialog"
      aria-labelledby="selection-target-heading"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <p id="selection-target-heading" className="due-date-title">
        Add the selection to
      </p>
      {targets.length === 0 ? (
        <p className="parent-dialog-empty">There are no other long text notes with room for the selection.</p>
      ) : (
        <div className="parent-dialog-list" role="radiogroup" aria-label="Notes to add the selection to">
          {targets.map((note) => {
            const lines = longNoteSize(note)?.count ?? 0;
            return (
              <div key={note.id} className="parent-dialog-row">
                <label title={withoutMarkers(note.titleText ?? "")}>
                  <input type="radio" name="selection-target" checked={chosen === note.id} onChange={() => setChosen(note.id)} />
                  <span className="parent-dialog-title">
                    {shortTitle(note, 50)}
                    {note.shared && <span className="parent-dialog-owner"> ({note.shared.ownerName})</span>}{" "}
                    <span className="parent-dialog-owner">
                      ({lines} {lines === 1 ? "line" : "lines"})
                    </span>
                  </span>
                </label>
              </div>
            );
          })}
        </div>
      )}
      <div className="form-buttons">
        <button type="button" className="button primary" disabled={!target} onClick={() => target && onChoose(target)}>
          Add selection
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </dialog>
  );
}
