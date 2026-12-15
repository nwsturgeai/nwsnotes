import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { imageLinesFor, imageMaxLinesFor } from "@nwsnotes/shared";
import type { ImageCrop } from "./images";

/*
 * The pop-up for an image in typed long details (Specs/long-form.md, "Pasted images"): after Ctrl+V, to crop
 * the image and choose its size before it's put in; or, tapping an image already there, to change its size.
 */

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
  const frameRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box>(WHOLE);
  /** The size chosen with the slider; until it's moved (pasting), the size the kept part would have by itself. */
  const [chosenLines, setChosenLines] = useState<number | undefined>(startLines);
  const drag = useRef<{ grip: Grip; pointerX: number; pointerY: number; start: Box; width: number; height: number }>(undefined);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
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
  // The preview: as it will be in the note, at that many lines high.
  const previewHeight = lines * lineHeight;
  const previewWidth = (previewHeight * crop.width) / crop.height;

  function startDrag(event: ReactPointerEvent, grip: Grip) {
    const frame = frameRef.current;
    if (!frame) return;
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    const rect = frame.getBoundingClientRect();
    drag.current = { grip, pointerX: event.clientX, pointerY: event.clientY, start: box, width: rect.width, height: rect.height };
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
        <>
          <p className="confirm-note">Drag the edges or corners to crop it, or drag inside to move what's kept.</p>
          <div className="image-crop-stage">
            <div className="image-crop-frame" ref={frameRef}>
              <img src={src} alt="The pasted image" draggable={false} />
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
            </div>
          </div>
        </>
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
      <div className="image-preview-holder">
        <div
          className="image-preview"
          data-testid="image-preview"
          style={{ width: `${previewWidth}px`, aspectRatio: `${crop.width} / ${crop.height}` }}
        >
          <img
            src={src}
            alt=""
            draggable={false}
            style={{ width: percent(1 / box.w), height: percent(1 / box.h), left: percent(-box.x / box.w), top: percent(-box.y / box.h) }}
          />
        </div>
      </div>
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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
