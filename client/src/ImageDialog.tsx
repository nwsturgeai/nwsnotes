import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { imageLinesFor, imageMaxLinesFor } from "@nwsnotes/shared";
import type { ImageCrop } from "./images";
import "./ImageDialog.css";

/*
 * The pop-up for an image in typed long details (Specs/long-form.md, "Pasted images"): after Ctrl+V, to crop
 * the image and choose its size before it's put in; or, tapping an image already there, to change its size.
 *
 * One view does both: the whole image is drawn at the scale where the kept part is the size it will be in the
 * note (made smaller only when it doesn't fit the pop-up), with what's cut off dimmed round it.
 */

/** Room round the image in the view (px), so the handles at its edges can be grabbed. */
const VIEW_PAD = 12;

/** The smallest a crop can be, on the screen (px), so it can still be grabbed. */
const MIN_CROP_PX = 24;

/** Which part of the crop box is being dragged: an edge, a corner, or the whole box. */
type Grip = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw" | "move";
const GRIPS: Exclude<Grip, "move">[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const GRIP_NAMES: Record<Exclude<Grip, "move">, string> = {
  n: "top edge",
  s: "bottom edge",
  e: "right edge",
  w: "left edge",
  ne: "top right corner",
  nw: "top left corner",
  se: "bottom right corner",
  sw: "bottom left corner",
};

/** The kept part of the image, as fractions of its width and height. */
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const WHOLE: Box = { x: 0, y: 0, w: 1, h: 1 };

/** Where the whole image is drawn in the view (px), and the view's height. */
interface Layout {
  left: number;
  top: number;
  width: number;
  height: number;
  viewHeight: number;
  /** The kept part's size here, against its size in the note (1, unless made smaller to fit). */
  shown: number;
}

interface Props {
  /** "paste": crop and size, then Paste. "resize": just the size of an image already there. */
  mode: "paste" | "resize";
  /** The image to show. */
  src: string;
  /** Its size in its own pixels. */
  size: { width: number; height: number };
  /** Its pixels for each CSS pixel, for its own size on the screen (a pasted screenshot's screen's). */
  pixelRatio: number;
  /** The text box's line height and width for text (CSS px). */
  lineHeight: number;
  roomWidth: number;
  /** Resizing: the lines it has now. */
  lines?: number;
  onDone: (crop: ImageCrop, lines: number) => void;
  onCancel: () => void;
}

export function ImageDialog({ mode, src, size, pixelRatio, lineHeight, roomWidth, lines: startLines, onDone, onCancel }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const [viewWidth, setViewWidth] = useState(0);
  /** While a handle is dragged, the view keeps the layout it had when the drag began, so the image doesn't move under the pointer. */
  const [frozen, setFrozen] = useState<Layout>();
  const [box, setBox] = useState<Box>(WHOLE);
  /** The size chosen with the slider; until it's moved (pasting), the size the kept part would have by itself. */
  const [chosenLines, setChosenLines] = useState<number | undefined>(startLines);
  const drag = useRef<{ grip: Grip; pointerX: number; pointerY: number; start: Box; width: number; height: number }>(undefined);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  // The view is as wide as the pop-up lets it be.
  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const measure = () => setViewWidth(view.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(view);
    return () => observer.disconnect();
  }, []);

  const crop: ImageCrop = {
    x: Math.round(box.x * size.width),
    y: Math.round(box.y * size.height),
    width: Math.max(1, Math.round(box.w * size.width)),
    height: Math.max(1, Math.round(box.h * size.height)),
  };
  const maxLines = imageMaxLinesFor(crop, lineHeight, roomWidth);
  const ownLines = imageLinesFor({ width: crop.width / pixelRatio, height: crop.height / pixelRatio }, lineHeight, roomWidth);
  const lines = Math.min(chosenLines ?? ownLines, maxLines);
  const layout = frozen ?? layoutFor(box, crop, lines * lineHeight, size, viewWidth, viewMaxHeight(lineHeight));

  function startDrag(event: ReactPointerEvent, grip: Grip) {
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    drag.current = { grip, pointerX: event.clientX, pointerY: event.clientY, start: box, width: layout.width, height: layout.height };
    setFrozen(layout);
  }

  function moveDrag(event: ReactPointerEvent) {
    const current = drag.current;
    if (!current) return;
    const dx = (event.clientX - current.pointerX) / current.width;
    const dy = (event.clientY - current.pointerY) / current.height;
    const minW = Math.min(1, MIN_CROP_PX / current.width);
    const minH = Math.min(1, MIN_CROP_PX / current.height);
    const { start, grip } = current;
    if (grip === "move") {
      setBox({ ...start, x: clamp(start.x + dx, 0, 1 - start.w), y: clamp(start.y + dy, 0, 1 - start.h) });
      return;
    }
    let left = start.x;
    let top = start.y;
    let right = start.x + start.w;
    let bottom = start.y + start.h;
    if (grip.includes("w")) left = clamp(left + dx, 0, right - minW);
    if (grip.includes("e")) right = clamp(right + dx, left + minW, 1);
    if (grip.includes("n")) top = clamp(top + dy, 0, bottom - minH);
    if (grip.includes("s")) bottom = clamp(bottom + dy, top + minH, 1);
    setBox({ x: left, y: top, w: right - left, h: bottom - top });
  }

  function endDrag() {
    drag.current = undefined;
    setFrozen(undefined);
  }

  const percent = (fraction: number) => `${fraction * 100}%`;

  return (
    <dialog
      ref={ref}
      className="confirm-dialog image-dialog"
      aria-label={mode === "paste" ? "Paste image" : "Image size"}
      // Escape (or the browser's own close) counts as Cancel.
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <h2 className="image-dialog-title">{mode === "paste" ? "Paste image" : "Image size"}</h2>
      {mode === "paste" && (
        <p className="confirm-note">Drag the edges or corners to crop it, or drag inside to move what's kept.</p>
      )}
      <label className="image-size">
        <span>
          Size: {lines} line{lines === 1 ? "" : "s"} high
        </span>
        <input
          type="range"
          aria-label="Size in lines"
          min={1}
          max={maxLines}
          step={1}
          value={lines}
          disabled={maxLines <= 1}
          onChange={(event) => setChosenLines(Number(event.currentTarget.value))}
        />
      </label>
      <div className="image-view" ref={viewRef} data-testid="image-view" style={{ height: `${layout.viewHeight}px` }}>
        {viewWidth > 0 && (
          <div
            className="image-whole"
            style={{ left: `${layout.left}px`, top: `${layout.top}px`, width: `${layout.width}px`, height: `${layout.height}px` }}
          >
            <img src={src} alt={mode === "paste" ? "The pasted image" : "The image"} draggable={false} />
            {mode === "paste" && (
              <div
                className="image-crop-box"
                data-testid="crop-box"
                style={{ left: percent(box.x), top: percent(box.y), width: percent(box.w), height: percent(box.h) }}
                onPointerDown={(event) => startDrag(event, "move")}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              >
                {GRIPS.map((grip) => (
                  <span
                    key={grip}
                    className={`image-crop-grip ${grip}`}
                    role="presentation"
                    data-grip={grip}
                    title={`Drag the ${GRIP_NAMES[grip]}`}
                    onPointerDown={(event) => startDrag(event, grip)}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      <p className="confirm-note image-shown" aria-live="polite">
        {layout.shown < 0.995
          ? `Shown at ${Math.round(layout.shown * 100)}% of its size, to fit here.`
          : "Shown at the size it will be in the note."}
      </p>
      <div className="form-buttons">
        <button type="button" className="button primary" onClick={() => onDone(crop, lines)} autoFocus>
          {mode === "paste" ? "Paste" : "Done"}
        </button>
        {mode === "paste" && (
          <button type="button" className="button" disabled={box === WHOLE} onClick={() => setBox(WHOLE)}>
            Reset crop
          </button>
        )}
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </dialog>
  );
}

/** The most the view can be high (px): room for 20 lines, but no more than half the window. */
function viewMaxHeight(lineHeight: number): number {
  return Math.min(20 * lineHeight, window.innerHeight * 0.5) + 2 * VIEW_PAD;
}

/**
 * Where to draw the whole image so the kept part (`box`, `crop` in the image's pixels) is `keptHeight` px high,
 * as in the note, or smaller if it doesn't fit the view. The kept part is kept in the middle, unless that would
 * leave empty space in the view where there's more image.
 */
function layoutFor(
  box: Box,
  crop: ImageCrop,
  keptHeight: number,
  size: { width: number; height: number },
  viewWidth: number,
  maxHeight: number,
): Layout {
  const roomWidth = Math.max(1, viewWidth - 2 * VIEW_PAD);
  const roomHeight = Math.max(1, maxHeight - 2 * VIEW_PAD);
  const keptWidth = (keptHeight * crop.width) / crop.height;
  const shown = Math.min(1, roomWidth / keptWidth, roomHeight / keptHeight);
  const scale = (keptHeight * shown) / crop.height;
  const width = size.width * scale;
  const height = size.height * scale;
  const viewHeight = Math.min(maxHeight, height + 2 * VIEW_PAD);
  const place = (room: number, whole: number, keptFrom: number, kept: number) => {
    if (whole <= room) return (room - whole) / 2;
    return clamp(room / 2 - (keptFrom + kept / 2), room - whole, 0);
  };
  return {
    left: VIEW_PAD + place(roomWidth, width, box.x * width, box.w * width),
    top: VIEW_PAD + place(viewHeight - 2 * VIEW_PAD, height, box.y * height, box.h * height),
    width,
    height,
    viewHeight,
    shown,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
