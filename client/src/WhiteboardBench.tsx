/*
 * A whiteboard tab's floating button bar and its bench (Specs/whiteboard.md): the bar sits in the bottom-left
 * corner of the tab area, over the board, and has the button that shows or hides the bench, with how many
 * notes are on it, then Add text (a new text label), then Add rectangle (drawing one), then the zoom buttons (the board draws the bar, as the zoom is its own). The bench floats above the bar and lists the notes the tab shows that aren't on the board,
 * one per row: a drag handle, then the start of the title. A note is dragged from the bench onto the board by its
 * row with a mouse, or by its handle with a finger or pen (so a finger elsewhere on the bench scrolls it). Each row
 * has the note's background colour, as on the board and in the list: its tag's hue shaded by its Lifetime, or
 * the Waiting, Archived or Bin colour.
 */
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faSquare } from "@fortawesome/free-regular-svg-icons";
import { faExpand, faFont, faGripVertical, faLayerGroup, faMagnifyingGlassMinus, faMagnifyingGlassPlus } from "@fortawesome/free-solid-svg-icons";
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import {
  lifetimeOf,
  LIFETIME_ARCHIVED,
  LIFETIME_BIN,
  LIFETIME_WAITING,
  WHITEBOARD_ZOOM_MAX,
  WHITEBOARD_ZOOM_MIN,
  type Category,
  type Note,
} from "@nwsnotes/shared";
import { noteBackground, noteHue } from "./colours";
import { shortTitle } from "./parents";
import "./WhiteboardBench.css";
import { noteKey } from "./noteKey";

/** How many characters of a title a bench row shows. */
const BENCH_TITLE_CHARS = 20;

export function WhiteboardBar({ children }: { children: ReactNode }) {
  return (
    <div className="whiteboard-bar" role="toolbar" aria-label="Whiteboard">
      {children}
    </div>
  );
}

/** The button that shows or hides the bench, with a badge counting the notes on it. */
export function BenchToggle({ shown, onToggle, count }: { shown: boolean; onToggle: () => void; count: number }) {
  return (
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
  );
}

/** Add text: a new text label in the middle of the view, open for typing. */
export function AddTextButton({ onAdd, disabled }: { onAdd: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="whiteboard-bar-button" aria-label="Add text" title="Add text" disabled={disabled} onClick={onAdd}>
      <FontAwesomeIcon icon={faFont} />
    </button>
  );
}

/** Add rectangle: turns drawing on (shown pressed meanwhile), or off again. */
export function AddRectButton({ drawing, onToggle }: { drawing: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={drawing ? "whiteboard-bar-button pressed" : "whiteboard-bar-button"}
      aria-pressed={drawing}
      aria-label="Add rectangle"
      title={drawing ? "Drag on the board to draw a rectangle (Escape to stop)" : "Add rectangle"}
      onClick={onToggle}
    >
      <FontAwesomeIcon icon={faSquare} />
    </button>
  );
}

/** How near a level counts as being at it (a smooth zoom rarely lands exactly on one). */
const NEAR = 0.005;

/** Zoom out, the zoom as a percentage (back to 100%), Zoom in, and Zoom to fit all. */
export function ZoomControls({
  zoom,
  onZoomOut,
  onZoomIn,
  onReset,
  onFit,
  canFit,
}: {
  zoom: number;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onReset: () => void;
  onFit: () => void;
  /** There are notes on the board to fit. */
  canFit: boolean;
}) {
  const percent = `${Math.round(zoom * 100)}%`;
  return (
    <>
      <button type="button" className="whiteboard-bar-button" aria-label="Zoom out" title="Zoom out" disabled={zoom <= WHITEBOARD_ZOOM_MIN + NEAR} onClick={onZoomOut}>
        <FontAwesomeIcon icon={faMagnifyingGlassMinus} />
      </button>
      <button
        type="button"
        className="whiteboard-bar-button whiteboard-zoom-level"
        aria-label={`Zoom ${percent}: back to 100%`}
        title="Back to 100%"
        disabled={Math.abs(zoom - 1) < NEAR}
        onClick={onReset}
      >
        {percent}
      </button>
      <button type="button" className="whiteboard-bar-button" aria-label="Zoom in" title="Zoom in" disabled={zoom >= WHITEBOARD_ZOOM_MAX - NEAR} onClick={onZoomIn}>
        <FontAwesomeIcon icon={faMagnifyingGlassPlus} />
      </button>
      <button type="button" className="whiteboard-bar-button" aria-label="Zoom to fit all" title="Zoom to fit all" disabled={!canFit} onClick={onFit}>
        <FontAwesomeIcon icon={faExpand} />
      </button>
    </>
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
                key={noteKey(note)}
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
