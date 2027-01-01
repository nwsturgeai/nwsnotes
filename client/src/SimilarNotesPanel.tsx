import { useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faFileImport, faMagnifyingGlass, faPen, faXmark } from "@fortawesome/free-solid-svg-icons";
import {
  LIFETIME_ARCHIVED,
  LIFETIME_BIN,
  LIFETIME_WAITING,
  lifetimeOf,
  similarTitleParts,
  type Category,
  type Note,
  type SimilarNote,
} from "@nwsnotes/shared";
import { IconButton } from "./NoteParts";
import { noteColour } from "./colours";
import "./SimilarNotesPanel.css";

/**
 * Similar notes while typing (see Specs/similar-notes.md): the panel above the add area listing notes like the one
 * being typed, each with a button to edit it instead and one to edit it into the current tab.
 */

/** One similar note as the panel shows it. */
export interface SimilarNoteRow extends SimilarNote {
  /** The other tabs it's on (by name), for showing where it is. */
  otherTabs: string[];
  /** "Edit into this tab": the note as editing it would make it, or why that can't be done (or isn't needed). */
  intoTab: { ok: true; note: Note } | { ok: false; reason: string };
}

/** The panel's two choices, remembered on this device. Both start ticked. */
export interface SimilarNotesChoices {
  /** Look in the whole notebook, not just the current tab. */
  allTabs: boolean;
  /** Include Waiting, Archived and Bin notes, as well as New and Active. */
  archived: boolean;
}

const CHOICES_KEY = "nwsnotes.similarNotes";

function readChoices(): SimilarNotesChoices {
  try {
    const stored = JSON.parse(window.localStorage.getItem(CHOICES_KEY) ?? "{}") as Partial<Record<keyof SimilarNotesChoices, unknown>>;
    return { allTabs: stored.allTabs !== false, archived: stored.archived !== false };
  } catch {
    return { allTabs: true, archived: true };
  }
}

/** The panel's choices, read from this device and saved there when they change. */
export function useSimilarNotesChoices(): [SimilarNotesChoices, (choices: SimilarNotesChoices) => void] {
  const [choices, setChoices] = useState(readChoices);
  return [
    choices,
    (next) => {
      setChoices(next);
      try {
        window.localStorage.setItem(CHOICES_KEY, JSON.stringify(next));
      } catch {
        // Not remembered (e.g. storage full or turned off): it still applies until the page is reloaded.
      }
    },
  ];
}

const LIFETIME_NAMES: Record<number, string> = { [LIFETIME_WAITING]: "Waiting", [LIFETIME_ARCHIVED]: "Archived", [LIFETIME_BIN]: "Bin" };

/** "dd/MM", in the device's time zone, as the list's dates. */
function shortDate(iso: string): string {
  const date = new Date(iso);
  return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/** Where a note is: the other tabs it's on, or that it's on this one. */
function whereLabel(row: SimilarNoteRow): string | undefined {
  const parts = [...(row.inCurrentTab ? ["this tab"] : []), ...row.otherTabs];
  if (parts.length === 0) return undefined;
  const shown = parts.slice(0, 2).join(", ");
  return `On ${shown}${parts.length > 2 ? ` +${parts.length - 2}` : ""}`;
}

export function SimilarNotesPanel({
  rows,
  categories,
  tabName,
  choices,
  onChoicesChange,
  onEdit,
  onEditIntoTab,
  onHide,
  disabled,
}: {
  rows: SimilarNoteRow[];
  categories: Category[];
  /** The current tab's name, for the "Edit into" button. */
  tabName: string;
  choices: SimilarNotesChoices;
  onChoicesChange: (choices: SimilarNotesChoices) => void;
  /** Drops what's typed and edits the note. */
  onEdit: (note: Note) => void;
  /** Drops what's typed and edits the note with the tags (and parent) that put it in the current tab. */
  onEditIntoTab: (row: SimilarNoteRow & { intoTab: { ok: true } }) => void;
  /** Hides the panel until the next note. */
  onHide: () => void;
  disabled: boolean;
}) {
  const count = rows.length === 1 ? "1 similar note" : `${rows.length} similar notes`;
  return (
    <section className="similar-notes" aria-label="Similar notes">
      <div className="similar-notes-head">
        <span className="similar-notes-count" aria-live="polite">
          <FontAwesomeIcon icon={faMagnifyingGlass} />
          {count}
        </span>
        <label>
          <input type="checkbox" checked={choices.allTabs} onChange={(event) => onChoicesChange({ ...choices, allTabs: event.target.checked })} />
          All tabs
        </label>
        <label>
          <input type="checkbox" checked={choices.archived} onChange={(event) => onChoicesChange({ ...choices, archived: event.target.checked })} />
          Include archived
        </label>
        <IconButton icon={faXmark} label="Hide similar notes until the next note" disabled={false} onClick={onHide} />
      </div>
      <ul>
        {rows.map((row) => {
          const { note } = row;
          const colour = noteColour(note, categories);
          const lifetime = LIFETIME_NAMES[lifetimeOf(note)];
          const where = whereLabel(row);
          // Archived and Bin rows are dark, so their text is white here, to be read.
          const dark = lifetimeOf(note) === LIFETIME_ARCHIVED || lifetimeOf(note) === LIFETIME_BIN;
          const { intoTab } = row;
          return (
            <li
              key={note.id}
              data-note-id={note.id}
              className={[colour?.lifetime, dark && "dark"].filter(Boolean).join(" ") || undefined}
              style={colour?.background ? { background: colour.background } : undefined}
            >
              <div className="similar-note-text">
                <span className="similar-note-title">
                  {similarTitleParts(note.titleText ?? "", row.words).map((part, index) =>
                    part.match ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>,
                  )}
                </span>
                {lifetime && <span className="similar-note-lifetime">{lifetime}</span>}
                <span className="similar-note-meta">
                  {where && <span>{where}</span>}
                  <span>Cr. {shortDate(note.createdDateTime)}</span>
                </span>
              </div>
              <IconButton icon={faPen} label="Edit this note instead" disabled={disabled} onClick={() => onEdit(note)} />
              <IconButton
                icon={faFileImport}
                label={intoTab.ok ? `Edit this note instead, moving it into ${tabName}` : intoTab.reason}
                disabled={disabled || !intoTab.ok}
                onClick={() => {
                  if (intoTab.ok) onEditIntoTab({ ...row, intoTab });
                }}
              />
            </li>
          );
        })}
      </ul>
      <p className="similar-notes-foot">Press Enter to add yours as a new note anyway.</p>
    </section>
  );
}

