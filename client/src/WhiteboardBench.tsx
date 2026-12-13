/*
 * A whiteboard tab's floating button bar and its bench (Specs/whiteboard.md): the bar sits in the bottom-left
 * corner of the tab area, over the board, and has the button that shows or hides the bench, with how many
 * notes are on it. The bench floats above the bar and lists the notes the tab shows that aren't on the board,
 * one per row: a drag handle, then the start of the title. A note is dragged from the bench onto the board by its
 * row with a mouse, or by its handle with a finger or pen (so a finger elsewhere on the bench scrolls it). Each row
 * has the note's background colour, as on the board and in the list: its tag's hue shaded by its Lifetime, or
 * the Waiting, Archived or Bin colour.
 */
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faGripVertical, faLayerGroup } from "@fortawesome/free-solid-svg-icons";
import type { PointerEvent as ReactPointerEvent } from "react";
import { lifetimeOf, LIFETIME_ARCHIVED, LIFETIME_BIN, LIFETIME_WAITING, type Category, type Note } from "@nwsnotes/shared";
import { noteBackground, noteHue } from "./colours";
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

/** A bench row's colour class and tinted background, as a board note's (`BoardNote.tsx`). */
function rowColour(note: Note, categories: Category[]): { className?: string; background?: string } {
  const lifetime = lifetimeOf(note);
  const hue = lifetime !== LIFETIME_BIN ? noteHue(note, categories) : undefined;
  if (hue !== undefined) return { className: "tinted", background: noteBackground(note, hue) };
  if (lifetime === LIFETIME_WAITING) return { className: "waiting" };
  if (lifetime === LIFETIME_ARCHIVED) return { className: "archived" };
  if (lifetime === LIFETIME_BIN) return { className: "binned" };
  return {};
}

export function Bench({
  notes,
  categories,
  onPress,
}: {
  notes: readonly Note[];
  categories: Category[];
  onPress: (note: Note, event: ReactPointerEvent<HTMLElement>) => void;
}) {
  return (
    <div className="whiteboard-bench" role="region" aria-label="Bench">
      {notes.length === 0 ? (
        <p className="whiteboard-bench-empty">No notes on the bench.</p>
      ) : (
        <ul>
          {notes.map((note) => {
            const colour = rowColour(note, categories);
            return (
              <li
                key={note.id}
                data-bench-note-id={note.id}
                className={colour.className}
                style={colour.background !== undefined ? { background: colour.background } : undefined}
                title="Drag onto the board"
                onPointerDown={(event) => {
                  if (event.pointerType === "mouse" || (event.target as Element).closest(".whiteboard-bench-grip")) onPress(note, event);
                }}
              >
                <span className="whiteboard-bench-grip" aria-hidden>
                  <FontAwesomeIcon icon={faGripVertical} />
                </span>
                <span className="whiteboard-bench-title">{note.titleImage !== undefined ? "Handwritten note" : shortTitle(note, BENCH_TITLE_CHARS)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
