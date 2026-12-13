import { useEffect, useRef, type RefObject } from "react";
import { applyZoom, steppedZoom, useZoom, ZOOM_MAX, ZOOM_MIN } from "./stylusMode";

/*
 * Pinching the notes page changes the Zoom setting (see Specs/notes.md, "Zoom"), instead of the browser's
 * own pinch-zoom, which magnifies the page so that its edges (the header, the add area) go off the screen.
 *
 * The page's CSS turns the browser's pinch-zoom off there (`touch-action: pan-x pan-y`, on the app while it
 * shows the notes page), and two fingers are followed here. While they move, the whole app is scaled about
 * the point between them, as a preview; when they're lifted, the zoom is rounded to the setting's step and
 * saved, the page is laid out again at that size, and the list is scrolled so that what was between the
 * fingers is still there.
 *
 * Pinches are left alone where touches already do something else: on anything that turns the browser's own
 * touch handling off (`touch-action: none`: drag grips, canvases, the whiteboard), on a whiteboard tab's board
 * (which pinches its own zoom), and in pop-ups.
 */

/** When the last pinch ended (or now, while one is under way), so the touches' other effects can be ignored. */
let pinchedAt = -Infinity;
let pinching = false;

/** How long after a pinch the list is kept in place while the page is laid out again at the new size (ms). */
const SETTLE_MS = 400;

/** How long after a pinch its fingers' clicks and long presses are ignored (ms). */
const AFTER_PINCH_MS = 500;

/** Whether a pinch is under way or has just ended: a press or click from its fingers isn't one. */
export function pinchedRecently(): boolean {
  return pinching || performance.now() - pinchedAt < AFTER_PINCH_MS;
}

interface Pinch {
  /** The distance between the fingers when the pinch started. */
  distance: number;
  /** The point between them then (viewport coordinates). */
  x: number;
  y: number;
  /** That point within the app (its preview is scaled about it). */
  origin: string;
  /** The zoom then (percent). */
  zoom: number;
  /** The zoom the fingers are at now (percent, not yet rounded to a step). */
  current: number;
  /** What was between the fingers: kept at the same place on the screen once the page is laid out again. */
  anchor: Anchor | undefined;
  frame: number;
}

interface Anchor {
  element: Element;
  /** How far down the element the point between the fingers was, as a fraction of its height. */
  fraction: number;
  /** The scrolling area the element is in. */
  scroller: HTMLElement;
}

/** Fingers only: a stylus resting on the screen isn't half of a pinch. */
function fingers(event: TouchEvent): Touch[] {
  // `touchType` is Chrome's (not in TypeScript's types).
  return Array.from(event.touches).filter((touch) => (touch as Touch & { touchType?: string }).touchType !== "stylus");
}

/** Whether a touch here does something else already (a pop-up, or somewhere that handles its own touches). */
function handlesOwnTouches(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return true;
  if (target.closest("dialog")) return true;
  // A whiteboard tab's board pinches its own zoom.
  if (target.closest("[data-own-pinch]")) return true;
  for (let element: Element | null = target; element; element = element.parentElement) {
    if (getComputedStyle(element).touchAction === "none") return true;
  }
  return false;
}

function scrollerOf(element: Element): HTMLElement | undefined {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && parent.scrollHeight > parent.clientHeight) return parent;
  }
  return undefined;
}

function anchorAt(x: number, y: number): Anchor | undefined {
  const hit = document.elementFromPoint(x, y);
  // A whole note (its row in the list) keeps its place better than whichever part of it was touched.
  const element = hit?.closest("li") ?? hit;
  if (!element) return undefined;
  const scroller = scrollerOf(element);
  if (!scroller) return undefined;
  const rect = element.getBoundingClientRect();
  return { element, fraction: rect.height > 0 ? (y - rect.top) / rect.height : 0, scroller };
}

/**
 * Scrolls so that the anchor is back under the point the fingers were at, or as near as it can be while
 * all of it shows in the list (the add area below it may have grown over that point).
 */
function restore(anchor: Anchor | undefined, y: number) {
  if (!anchor || !anchor.element.isConnected) return;
  const rect = anchor.element.getBoundingClientRect();
  const list = anchor.scroller.getBoundingClientRect();
  let top = y - anchor.fraction * rect.height;
  top = Math.max(list.top, Math.min(top, list.bottom - rect.height));
  anchor.scroller.scrollTop += rect.top - top;
}

/**
 * Pinch to zoom on the notes page (`pageRef`: the page, inside the app). Off while `enabled` is false
 * (a long note is open, so its editor isn't laid out again under the pen).
 */
export function usePinchZoom(pageRef: RefObject<HTMLElement | null>, enabled: boolean) {
  const [zoom, setZoom] = useZoom();
  const now = useRef({ zoom, setZoom, enabled });
  now.current = { zoom, setZoom, enabled };
  /** Ends a pinch under way without changing the zoom (set while the page is shown). */
  const drop = useRef<() => void>(undefined);

  useEffect(() => {
    const app = pageRef.current?.closest<HTMLElement>(".app");
    if (!app) return;
    let pinch: Pinch | undefined;
    /** The frame keeping the list in place after a pinch, while the page settles at its new size. */
    let settling = 0;

    // The size the zoom will be when the fingers are lifted, shown above the page while pinching.
    const label = document.createElement("div");
    label.className = "pinch-zoom-label";
    label.setAttribute("aria-hidden", "true");
    document.body.append(label);
    let labelTimer: number | undefined;

    function showLabel(percent: number) {
      window.clearTimeout(labelTimer);
      label.textContent = `${steppedZoom(percent)}%`;
      label.classList.add("shown");
    }

    function hideLabel() {
      window.clearTimeout(labelTimer);
      labelTimer = window.setTimeout(() => label.classList.remove("shown"), 800);
    }

    function clearPreview() {
      app!.style.transform = "";
      app!.style.transformOrigin = "";
      document.documentElement.classList.remove("pinch-zooming");
    }

    function end(commit: boolean) {
      if (!pinch) return;
      const { zoom: from, current, anchor, y } = pinch;
      cancelAnimationFrame(pinch.frame);
      pinch = undefined;
      pinching = false;
      pinchedAt = performance.now();
      clearPreview();
      hideLabel();
      const to = steppedZoom(current);
      if (!commit || to === from) return;
      // Straight away (rather than when React next draws), so the list can be scrolled back into place now.
      applyZoom(to);
      now.current.setZoom(to);
      restore(anchor, y);
      // And again on each frame for a moment, as React draws the new size (a different number of columns, a
      // taller add area), until the next touch.
      const until = performance.now() + SETTLE_MS;
      const settle = () => {
        restore(anchor, y);
        settling = performance.now() < until ? requestAnimationFrame(settle) : 0;
      };
      settling = requestAnimationFrame(settle);
    }

    function onTouchStart(event: TouchEvent) {
      cancelAnimationFrame(settling);
      const touches = fingers(event);
      if (touches.length > 2) {
        // A third finger: not a pinch after all.
        end(false);
        return;
      }
      if (pinch || touches.length !== 2 || !now.current.enabled) return;
      if (touches.some((touch) => handlesOwnTouches(touch.target))) return;
      const [a, b] = touches as [Touch, Touch];
      const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (distance < 1) return;
      const x = (a.clientX + b.clientX) / 2;
      const y = (a.clientY + b.clientY) / 2;
      const zoom = now.current.zoom;
      const rect = app!.getBoundingClientRect();
      const origin = `${x - rect.left}px ${y - rect.top}px`;
      pinch = { distance, x, y, origin, zoom, current: zoom, anchor: anchorAt(x, y), frame: 0 };
      pinching = true;
    }

    function onTouchMove(event: TouchEvent) {
      if (!pinch) return;
      const touches = fingers(event);
      if (touches.length !== 2) return;
      // No scrolling while pinching (where the browser hasn't already started scrolling for the first finger).
      if (event.cancelable) event.preventDefault();
      const [a, b] = touches as [Touch, Touch];
      const scale = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.distance;
      pinch.current = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, pinch.zoom * scale));
      showLabel(pinch.current);
      cancelAnimationFrame(pinch.frame);
      const { origin, zoom, current } = pinch;
      pinch.frame = requestAnimationFrame(() => {
        document.documentElement.classList.add("pinch-zooming");
        app!.style.transformOrigin = origin;
        app!.style.transform = `scale(${current / zoom})`;
      });
    }

    function onTouchEnd(event: TouchEvent) {
      if (pinch && fingers(event).length < 2) end(true);
    }

    function onTouchCancel() {
      end(false);
    }

    // The click the browser may send when the fingers are lifted isn't a tap on whatever they were over.
    function onClick(event: MouseEvent) {
      if (pinchedRecently() && (event as PointerEvent).pointerType === "touch") {
        event.preventDefault();
        event.stopPropagation();
      }
    }

    drop.current = () => end(false);
    app.addEventListener("touchstart", onTouchStart, { passive: true });
    app.addEventListener("touchmove", onTouchMove, { passive: false });
    app.addEventListener("touchend", onTouchEnd);
    app.addEventListener("touchcancel", onTouchCancel);
    app.addEventListener("click", onClick, true);
    return () => {
      end(false);
      cancelAnimationFrame(settling);
      drop.current = undefined;
      window.clearTimeout(labelTimer);
      label.remove();
      app.removeEventListener("touchstart", onTouchStart);
      app.removeEventListener("touchmove", onTouchMove);
      app.removeEventListener("touchend", onTouchEnd);
      app.removeEventListener("touchcancel", onTouchCancel);
      app.removeEventListener("click", onClick, true);
    };
  }, [pageRef]);

  // A long note opened mid-pinch: the pinch is dropped.
  useEffect(() => {
    if (!enabled) drop.current?.();
  }, [enabled]);
}
