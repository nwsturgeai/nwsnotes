/*
 * A whiteboard tab's floating button bar and its bench (Specs/whiteboard.md): the bar sits in the bottom-left
 * corner of the tab area, over the board, and has the button that shows or hides the bench, with how many
 * notes are on it. The bench floats above the bar and lists the notes the tab shows that aren't on the board,
 * one per row: a drag handle, then the start of the title. (Dragging from the bench comes in a later stage.)
 */
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faGripVertical, faLayerGroup } from "@fortawesome/free-solid-svg-icons";
import type { Note } from "@nwsnotes/shared";
import { shortTitle } from "./parents";

/** How many characters of a title a bench row shows. */
const BENCH_TITLE_CHARS = 20;

export function WhiteboardBar({ shown, onToggle, count }: { shown: boolean; onToggle: () => void; count: number }) {
  return (
    <div className="whiteboard-bar" role="toolbar" aria-label="Whiteboard">
      <button
        type="button"
        className={shown ? "whiteboard-bar-button pressed" : "whiteboard-bar-button"}
        aria-pressed={shown}
        aria-label={shown ? "Hide the bench" : "Show the bench"}
        title={shown ? "Hide the bench" : "Show the bench"}
        onClick={onToggle}
      >
        <FontAwesomeIcon icon={faLayerGroup} />
        {count > 0 && (
          <span className="whiteboard-bar-badge" aria-label={`${count} on the bench`}>
            {count}
          </span>
        )}
      </button>
    </div>
  );
}

export function Bench({ notes }: { notes: readonly Note[] }) {
  return (
    <div className="whiteboard-bench" role="region" aria-label="Bench">
      {notes.length === 0 ? (
        <p className="whiteboard-bench-empty">No notes on the bench.</p>
      ) : (
        <ul>
          {notes.map((note) => (
            <li key={note.id} data-bench-note-id={note.id}>
              <span className="whiteboard-bench-grip" aria-hidden>
                <FontAwesomeIcon icon={faGripVertical} />
              </span>
              <span className="whiteboard-bench-title">{note.titleImage !== undefined ? "Handwritten note" : shortTitle(note, BENCH_TITLE_CHARS)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
