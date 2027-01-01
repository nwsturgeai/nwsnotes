import { useEffect, useImperativeHandle, useRef, useState, type PointerEvent as ReactPointerEvent, type Ref } from "react";
import { usePenWidth } from "./stylusMode";
import "./StylusPad.css";

/** The canvas works at this many pixels per CSS pixel; saved images are shown at 1/INK_SCALE of their pixel size. */
export const INK_SCALE = 2;
/** Canvas height in CSS pixels. */
const HEIGHT = 80;
/** The eraser's diameter, in CSS pixels. */
const ERASER_SIZE = 20;
/** `PointerEvent.buttons` bit for a stylus's eraser end (or eraser button). */
const PEN_ERASER_BUTTONS = 32;
/** `PointerEvent.button` when a stylus's eraser end touches down. */
const PEN_ERASER_BUTTON = 5;
/** The highlighter's width, in CSS pixels. */
export const HIGHLIGHTER_WIDTH = 16;
/** Space kept around the writing when cropping, in CSS pixels. */
const CROP_MARGIN = 4;

export interface StylusPadHandle {
  /** True once anything has been written. */
  hasInk(): boolean;
  /**
   * The writing as a PNG data URL, cropped to what was written plus a small margin: on a transparent
   * background, or on `background` (e.g. white, for exporting).
   */
  toImage(background?: string): string;
  /** The same cropped writing as a canvas (for joining several pads' writing into one image). */
  toCanvas(background?: string): HTMLCanvasElement;
  clear(): void;
  /**
   * True once anything has been drawn, erased or cleared since `initialImage` was loaded. While it's false,
   * the saved image is still what this pad holds: save that rather than `toImage()`, which could be from
   * before the image had loaded.
   */
  changed(): boolean;
  /** True once anything has been erased, or the pad cleared, since it was loaded: the only ways writing should go. */
  erased(): boolean;
  /** A stroke (drawing or erasing) is under way. */
  drawing(): boolean;
}

interface Props {
  ref: Ref<StylusPadHandle>;
  disabled: boolean;
  /** Called when a new stroke (drawing or erasing) starts. */
  onInk?: () => void;
  /** Called when the canvas gains its first ink or loses the last of it (loading, strokes, erasing, clearing). */
  onInkChange?: (hasInk: boolean) => void;
  /** The eraser is selected: a stylus or mouse erases instead of drawing. A stylus's eraser end always erases. */
  erasing?: boolean;
  /**
   * A handwritten note's image (PNG data URL) to start from, when editing it. Nothing can be written until
   * it has loaded, so the saved writing can never be replaced by what was written before it showed.
   */
  initialImage?: string;
  /** `initialImage` couldn't be loaded (e.g. it's damaged): the pad shows nothing of it, and can't be written on. */
  onLoadError?: () => void;
  /**
   * Fill the height of its box (a long note's details) instead of the usual 80px. The writing is
   * then kept on a page behind the canvas that never shrinks, so a size change (rotating the device, a
   * narrower window) never cuts any of it off: when the box is too small for it all, the canvas shows
   * the page scaled down to fit (see `fit`).
   */
  fill?: boolean;
  /**
   * With `fill`: false while the pad is out of sight (another page of the details is shown). Its canvas
   * then gives up its pixels, keeping only the page, and is drawn again from the page when shown.
   */
  shown?: boolean;
  /** The colour new strokes are drawn in (default black). */
  colour?: string;
  /**
   * A highlighter colour, when the highlighter is in use: strokes are thick, and drawn only into the
   * blank parts of the canvas, so they sit behind what's already written.
   */
  highlighter?: string;
  label?: string;
}

interface Point {
  x: number;
  y: number;
}

/** A copy of a canvas's current pixels. */
function copyOf(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  copy.getContext("2d")!.drawImage(canvas, 0, 0);
  return copy;
}

/**
 * A canvas to write a note on. Only a stylus (or a mouse, for testing on a computer) draws;
 * fingers and palms are ignored.
 */
export function StylusPad({
  ref,
  disabled,
  onInk,
  onInkChange,
  erasing,
  initialImage,
  onLoadError,
  fill,
  shown = true,
  colour = "#000",
  highlighter,
  label = "Writing area for a new note",
}: Props) {
  const inkChanged = useRef(onInkChange);
  inkChanged.current = onInkChange;
  /** Tells `onInkChange` whether there's ink now. */
  function reportInk() {
    inkChanged.current?.(bounds.current !== undefined);
  }
  /** The Pen thickness setting, for new strokes (changed in Settings, or by the long editor's pen buttons). */
  const [settingWidth] = usePenWidth();
  /** How wide new strokes are: the highlighter's width, or the Pen thickness setting. */
  const penWidth = highlighter ? HIGHLIGHTER_WIDTH : settingWidth;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** The eraser's outline, following the pointer while erasing. */
  const ringRef = useRef<HTMLDivElement>(null);
  /** The stroke being drawn or erased: which pointer, and where it last was. */
  const stroke = useRef<{ pointerId: number; last: Point; erase: boolean }>(undefined);
  /** The area written on so far, in CSS pixels. */
  const bounds = useRef<{ minX: number; minY: number; maxX: number; maxY: number }>(undefined);
  /** True once anything has been drawn or cleared since `initialImage` was loaded. */
  const changedSinceLoad = useRef(false);
  /** True once anything has been erased or cleared since `initialImage` was loaded. */
  const erasedSinceLoad = useRef(false);
  /** `initialImage` is still loading (nothing can be written yet), or couldn't be loaded (nothing ever can). */
  const notReady = useRef<"loading" | "failed" | undefined>(undefined);
  const loadFailed = useRef(onLoadError);
  loadFailed.current = onLoadError;
  /**
   * With `fill`, the page the writing is kept on (off screen, at INK_SCALE pixels per CSS pixel, from
   * the top-left). It grows to cover whatever the canvas shows, and never shrinks.
   */
  const pageRef = useRef<HTMLCanvasElement>(undefined);
  /** With `fill`, how much the canvas shrinks the page to show it (1: full size; under 1: scaled down). */
  const scale = useRef(1);
  /** `scale`, for showing it while it's under 1. */
  const [shownScale, setShownScale] = useState(1);
  const isShown = useRef(shown);
  isShown.current = shown;
  /** The resize handler, to run again when the pad is shown or hidden. */
  const resizeRef = useRef<() => void>(undefined);

  /** What the ink is drawn on and saved from: the page with `fill`, otherwise the canvas itself. */
  function surface(): HTMLCanvasElement {
    if (!fill) return canvasRef.current!;
    if (!pageRef.current) pageRef.current = document.createElement("canvas");
    return pageRef.current;
  }

  /** Makes the page at least this many pixels wide and high, keeping what's on it. */
  function growPage(width: number, height: number) {
    const page = surface();
    if (page.width >= width && page.height >= height) return;
    const keep = page.width > 0 && page.height > 0 ? copyOf(page) : undefined;
    // Setting the size wipes the canvas, so what was on it is put back.
    page.width = Math.max(page.width, width);
    page.height = Math.max(page.height, height);
    if (keep) page.getContext("2d")!.drawImage(keep, 0, 0);
  }

  /** With `fill`, draws the canvas from the page: its top-left corner, at the current scale. */
  function render() {
    const canvas = canvasRef.current;
    if (!fill || !canvas || canvas.width === 0 || canvas.height === 0) return;
    const page = surface();
    const context = canvas.getContext("2d")!;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalCompositeOperation = "source-over";
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (page.width === 0 || page.height === 0) return;
    const s = scale.current;
    // The page always covers what the canvas shows (see fit), but this keeps rounding in bounds.
    const width = Math.min(page.width, canvas.width / s);
    const height = Math.min(page.height, canvas.height / s);
    context.imageSmoothingQuality = "high";
    context.drawImage(page, 0, 0, width, height, 0, 0, width * s, height * s);
  }

  /**
   * With `fill`, works out the scale for the canvas's size: full size if all the writing fits in it,
   * otherwise scaled down just enough to show all of it. The page then grows to cover everything the
   * canvas shows, so it can be written on anywhere. Only done when the size changes or a note is
   * loaded, so the writing never changes size while it's being written or erased.
   */
  function fit() {
    const canvas = canvasRef.current!;
    // A hidden pad's canvas has no pixels: its size is its box's.
    const boxWidth = canvas.clientWidth * INK_SCALE;
    const boxHeight = canvas.clientHeight * INK_SCALE;
    if (boxWidth <= 0 || boxHeight <= 0) return;
    const b = bounds.current;
    const s = b
      ? Math.min(1, boxWidth / ((b.maxX + CROP_MARGIN) * INK_SCALE), boxHeight / ((b.maxY + CROP_MARGIN) * INK_SCALE))
      : 1;
    scale.current = s;
    setShownScale(s);
    growPage(Math.ceil(boxWidth / s), Math.ceil(boxHeight / s));
    render();
  }

  function clear() {
    const canvas = surface();
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    bounds.current = undefined;
    stroke.current = undefined;
    changedSinceLoad.current = true;
    erasedSinceLoad.current = true;
    render();
    reportInk();
  }

  /**
   * Draws a saved image at the top-left of the canvas, at the size it was written. Without `fill`,
   * it's shrunk to fit if it's wider than the canvas (so nothing is lost on Update); with `fill`, it
   * goes on the page at full size, and the canvas shows it scaled down if it doesn't fit.
   */
  function loadImage(dataUrl: string) {
    const image = new Image();
    if (notReady.current !== "failed") notReady.current = "loading";
    image.onerror = () => {
      if (!canvasRef.current || notReady.current === "failed") return;
      notReady.current = "failed";
      loadFailed.current?.();
    };
    image.onload = () => {
      if (!canvasRef.current || changedSinceLoad.current || notReady.current === "failed") return;
      notReady.current = undefined;
      if (fill) growPage(image.naturalWidth, image.naturalHeight);
      const canvas = surface();
      const shrink = fill ? 1 : Math.min(1, canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
      const width = image.naturalWidth * shrink;
      const height = image.naturalHeight * shrink;
      const context = canvas.getContext("2d")!;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, width, height);
      // The saved image already includes the crop margin, so the writing sits inside it;
      // this keeps the image the same size if it's updated without changes.
      const margin = CROP_MARGIN * shrink;
      const right = width / INK_SCALE;
      const bottom = height / INK_SCALE;
      bounds.current = {
        minX: Math.min(margin, right / 2),
        minY: Math.min(margin, bottom / 2),
        maxX: Math.max(right - margin, right / 2),
        maxY: Math.max(bottom - margin, bottom / 2),
      };
      if (fill) fit();
      reportInk();
    };
    image.src = dataUrl;
  }

  /** The writing, cropped to what was written plus a margin, on `background` if given. */
  function croppedCanvas(background?: string): HTMLCanvasElement {
    const canvas = surface();
    const b = bounds.current!;
    const left = Math.max(0, Math.floor((b.minX - CROP_MARGIN) * INK_SCALE));
    const top = Math.max(0, Math.floor((b.minY - CROP_MARGIN) * INK_SCALE));
    const right = Math.min(canvas.width, Math.ceil((b.maxX + CROP_MARGIN) * INK_SCALE));
    const bottom = Math.min(canvas.height, Math.ceil((b.maxY + CROP_MARGIN) * INK_SCALE));
    const cropped = document.createElement("canvas");
    cropped.width = right - left;
    cropped.height = bottom - top;
    const context = cropped.getContext("2d")!;
    if (background) {
      context.fillStyle = background;
      context.fillRect(0, 0, cropped.width, cropped.height);
    }
    context.drawImage(canvas, left, top, cropped.width, cropped.height, 0, 0, cropped.width, cropped.height);
    return cropped;
  }

  useImperativeHandle(ref, () => ({
    hasInk: () => bounds.current !== undefined,
    toImage: (background?: string) => croppedCanvas(background).toDataURL("image/png"),
    toCanvas: croppedCanvas,
    clear,
    changed: () => changedSinceLoad.current,
    erased: () => erasedSinceLoad.current,
    drawing: () => stroke.current !== undefined,
  }));

  // Keep the canvas's pixel size matched to its box. Without `fill`, a size change (e.g. rotating the
  // device) clears any new writing, and a note being edited is reloaded if it hasn't been changed yet.
  // With `fill`, the writing is on the page, so nothing is lost: the canvas is just drawn again.
  useEffect(() => {
    const canvas = canvasRef.current!;
    const resize = () => {
      const hidden = fill && !isShown.current;
      const width = hidden ? 0 : Math.round(canvas.clientWidth * INK_SCALE);
      const height = hidden ? 0 : Math.round((fill ? canvas.clientHeight : HEIGHT) * INK_SCALE);
      if (fill) {
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
          stroke.current = undefined;
        }
        fit();
        return;
      }
      if (canvas.width === width && canvas.height === height) return;
      // Setting the size also wipes the canvas.
      canvas.width = width;
      canvas.height = height;
      stroke.current = undefined;
      bounds.current = undefined;
      reportInk();
      if (initialImage && !changedSinceLoad.current) loadImage(initialImage);
    };
    resize();
    if (fill && initialImage) loadImage(initialImage);
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resizeRef.current = resize;
    return () => observer.disconnect();
    // The pad is remounted (keyed) for each note it edits, so this runs once per image.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Runs once per image (see above); the functions are fresh ones each render.
  }, []);

  useEffect(() => {
    if (fill) resizeRef.current?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only as the pad is shown or hidden; `fill` doesn't change for a pad.
  }, [shown]);

  /** The drawing context, set up to draw ink, or to erase (clear whatever is under the eraser). */
  function pen(erase = false): CanvasRenderingContext2D {
    const context = surface().getContext("2d")!;
    context.setTransform(INK_SCALE, 0, 0, INK_SCALE, 0, 0);
    // The highlighter draws behind the ink ("destination-over"), so it only fills what's still blank.
    context.globalCompositeOperation = erase ? "destination-out" : highlighter ? "destination-over" : "source-over";
    context.strokeStyle = highlighter ?? colour;
    context.fillStyle = highlighter ?? colour;
    context.lineWidth = erase ? eraserSize() : penWidth;
    context.lineCap = "round";
    context.lineJoin = "round";
    return context;
  }

  /**
   * The eraser's diameter on the page: always ERASER_SIZE on the screen (its outline), so it covers
   * more of the page while the page is scaled down.
   */
  function eraserSize() {
    return ERASER_SIZE / scale.current;
  }

  /** After erasing, finds the ink that's left (none means empty), so the saved image is cropped tightly. */
  function measureInk() {
    const canvas = surface();
    const { data, width, height } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
      const row = y * width * 4;
      for (let x = 0; x < width; x++) {
        if (data[row + x * 4 + 3] === 0) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        maxY = y;
      }
    }
    bounds.current =
      maxX < 0
        ? undefined
        : { minX: minX / INK_SCALE, minY: minY / INK_SCALE, maxX: (maxX + 1) / INK_SCALE, maxY: (maxY + 1) / INK_SCALE };
  }

  /** Shows the eraser's outline centred on the pointer, or hides it. */
  function showRing(event: { clientX: number; clientY: number } | undefined) {
    const ring = ringRef.current;
    if (!ring) return;
    ring.style.display = event ? "block" : "none";
    if (event) ring.style.transform = `translate(${event.clientX - ERASER_SIZE / 2}px, ${event.clientY - ERASER_SIZE / 2}px)`;
  }

  /** Whether this pointer erases: the eraser is selected, or it's a stylus's eraser end. */
  function erases(event: ReactPointerEvent) {
    return erasing || (event.pointerType === "pen" && (event.buttons & PEN_ERASER_BUTTONS) !== 0);
  }

  function include(point: Point) {
    const r = penWidth / 2;
    const b = bounds.current;
    bounds.current = {
      minX: Math.min(b?.minX ?? Infinity, point.x - r),
      minY: Math.min(b?.minY ?? Infinity, point.y - r),
      maxX: Math.max(b?.maxX ?? -Infinity, point.x + r),
      maxY: Math.max(b?.maxY ?? -Infinity, point.y + r),
    };
  }

  /** A pointer position on the page (inside the canvas's border), in CSS pixels at full size. */
  function pointOf(event: { clientX: number; clientY: number }): Point {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const s = scale.current;
    return { x: (event.clientX - rect.left - canvas.clientLeft) / s, y: (event.clientY - rect.top - canvas.clientTop) / s };
  }

  function onPointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    // Fingers and palms don't draw; nor do other mouse buttons (a stylus's eraser end does, to erase).
    const eraserEnd = event.pointerType === "pen" && event.button === PEN_ERASER_BUTTON;
    if (disabled || notReady.current || event.pointerType === "touch" || (event.button !== 0 && !eraserEnd) || stroke.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const erase = eraserEnd || erases(event);
    const point = pointOf(event);
    // A dot, so a tap without moving still leaves a mark (or erases a spot).
    const context = pen(erase);
    context.beginPath();
    context.arc(point.x, point.y, (erase ? eraserSize() : penWidth) / 2, 0, Math.PI * 2);
    context.fill();
    render();
    if (erase) showRing(event);
    else include(point);
    stroke.current = { pointerId: event.pointerId, last: point, erase };
    changedSinceLoad.current = true;
    if (erase) erasedSinceLoad.current = true;
    onInk?.();
  }

  function onPointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const current = stroke.current;
    if (!current || event.pointerId !== current.pointerId) {
      // Hovering (a mouse, or a stylus that reports hover) shows where the eraser would rub out.
      if (!current && !disabled && !notReady.current && event.pointerType !== "touch" && erases(event)) showRing(event);
      return;
    }
    // Coalesced events give every point the stylus passed over since the last event, for smoother lines.
    const events = event.nativeEvent.getCoalescedEvents?.() ?? [];
    const points = (events.length > 0 ? events : [event]).map(pointOf);
    const context = pen(current.erase);
    context.beginPath();
    context.moveTo(current.last.x, current.last.y);
    for (const point of points) {
      context.lineTo(point.x, point.y);
      if (!current.erase) include(point);
    }
    context.stroke();
    render();
    current.last = points.at(-1)!;
    if (current.erase) showRing(event);
  }

  function endStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    const current = stroke.current;
    if (current?.pointerId !== event.pointerId) return;
    stroke.current = undefined;
    if (current.erase) measureInk();
    reportInk();
    // The outline stays while hovering with the eraser selected; otherwise it goes.
    if (!erasing || event.type !== "pointerup") showRing(undefined);
  }

  // Unselecting the eraser hides its outline.
  useEffect(() => {
    if (!erasing && !stroke.current?.erase) showRing(undefined);
  }, [erasing]);

  return (
    <>
      <canvas
        ref={canvasRef}
        className={fill ? "stylus-pad fill" : "stylus-pad"}
        role="img"
        aria-label={label}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endStroke}
        onPointerCancel={endStroke}
        onLostPointerCapture={endStroke}
        onPointerLeave={() => {
          if (!stroke.current) showRing(undefined);
        }}
        onContextMenu={(event) => event.preventDefault()}
      />
      {fill && shownScale < 1 && (
        <span className="stylus-pad-scale" title="Shown smaller, so all the writing fits">
          {Math.floor(shownScale * 100)}%
        </span>
      )}
      {/* Fixed to the viewport, so it takes no room in the layout. */}
      <div ref={ringRef} className="eraser-ring" style={{ width: ERASER_SIZE, height: ERASER_SIZE }} aria-hidden />
    </>
  );
}
