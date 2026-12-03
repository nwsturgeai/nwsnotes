/*
 * The notes page's long-form editors and the screen (Specs/long-form.md, "Long-form notes side by side"):
 * telling a turned tablet from a narrower window, locking the orientation while an editor is open, and
 * ignoring palm touches outside the Active column.
 */
import { useEffect, useRef } from "react";
import { flashIgnoredTap } from "./ignoredTap";

/**
 * The screen turning (as `screen.orientation` says, not just the window's size), told apart from a window
 * made narrower. Returns a function saying whether the screen was turned in the last 2 seconds: a column
 * going just after that is held, not finished.
 */
export function useScreenTurned(): () => boolean {
  const orientationType = useRef(screen.orientation?.type);
  /** When the screen was last turned. */
  const turnedAt = useRef(-Infinity);
  useEffect(() => {
    const check = () => {
      const type = screen.orientation?.type;
      if (type !== orientationType.current) turnedAt.current = performance.now();
      orientationType.current = type;
    };
    window.addEventListener("resize", check);
    screen.orientation?.addEventListener?.("change", check);
    return () => {
      window.removeEventListener("resize", check);
      screen.orientation?.removeEventListener?.("change", check);
    };
  }, []);
  return () => performance.now() - turnedAt.current < 2000;
}

/**
 * While `locked` (any editor is open, either mode), the screen is locked to the orientation it was in when
 * it started, so turning the tablet changes nothing. Only where the browser allows it (an installed app,
 * or fullscreen).
 */
export function useOrientationLock(locked: boolean) {
  useEffect(() => {
    const orientation = screen.orientation as (ScreenOrientation & { lock?: (type: string) => Promise<void> }) | undefined;
    if (!locked || !orientation?.lock) return;
    orientation.lock(orientation.type).catch(() => undefined);
    return () => {
      try {
        orientation.unlock();
      } catch {
        // Not locked (or not allowed): nothing to undo.
      }
    };
  }, [locked]);
}

/**
 * While `on` (stylus mode, with any editor open side by side), finger and palm touches outside the Active
 * column (`activeColumn`) are ignored: they don't make another column Active, open a note or press anything
 * there. A stylus or mouse works everywhere. Ignored taps on buttons flash red, as elsewhere in stylus mode.
 */
export function usePalmGuard(on: boolean, activeColumn: number | undefined) {
  const activeColumnNow = useRef(activeColumn);
  activeColumnNow.current = activeColumn;
  useEffect(() => {
    if (!on) return;
    const ignore = (event: Event) => {
      const target = event.target instanceof Element ? event.target : undefined;
      // A question being asked (a dialog) is answered with a finger as usual.
      if ((event as PointerEvent).pointerType !== "touch" || !target || target.closest("dialog")) return;
      const column = target.closest("[data-column]");
      if (!column || Number((column as HTMLElement).dataset.column) === activeColumnNow.current) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type === "click") flashIgnoredTap(target);
    };
    document.addEventListener("pointerdown", ignore, true);
    document.addEventListener("click", ignore, true);
    return () => {
      document.removeEventListener("pointerdown", ignore, true);
      document.removeEventListener("click", ignore, true);
    };
  }, [on]);
}
