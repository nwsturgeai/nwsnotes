import { useEffect, useRef } from "react";

/**
 * Warns before the browser tab is closed or reloaded (or the app is left) while something hasn't reached
 * the server yet: the browser shows its own "Leave site? Changes you made may not be saved" question.
 *
 * Each part of the page with work that could be lost registers a check, read at the moment the page is
 * being left, so it can look at refs rather than state.
 *
 * Changes queued while offline don't count: they're kept in IndexedDB and sent the next time the app opens.
 */
const checks = new Set<() => boolean>();

function onBeforeUnload(event: BeforeUnloadEvent) {
  for (const check of checks) {
    if (check()) {
      event.preventDefault();
      // Older browsers need returnValue set as well.
      event.returnValue = "";
      return;
    }
  }
}

/** Whether any registered part of the page has work that would be lost if it were left now. */
export function hasUnsavedWork(): boolean {
  for (const check of checks) if (check()) return true;
  return false;
}

/** While mounted, `unsaved()` is asked whether leaving the page now would lose something. */
export function useWarnBeforeLeaving(unsaved: () => boolean) {
  const latest = useRef(unsaved);
  latest.current = unsaved;
  useEffect(() => {
    const check = () => latest.current();
    if (checks.size === 0) window.addEventListener("beforeunload", onBeforeUnload);
    checks.add(check);
    return () => {
      checks.delete(check);
      if (checks.size === 0) window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);
}

/** In-app checks: work on the page that moving to another page of the app would lose (see useAskBeforeNavigating). */
const navigationChecks = new Set<() => string | undefined>();

/**
 * While mounted, moving to another page of the app (the header's links) first asks with the message `unsaved()`
 * returns, if any. Closing or reloading the browser tab warns too (see useWarnBeforeLeaving).
 */
export function useAskBeforeNavigating(unsaved: () => string | undefined) {
  const latest = useRef(unsaved);
  latest.current = unsaved;
  useWarnBeforeLeaving(() => latest.current() !== undefined);
  useEffect(() => {
    const check = () => latest.current();
    navigationChecks.add(check);
    return () => {
      navigationChecks.delete(check);
    };
  }, []);
}

/** Whether the app may move to another page: true unless a page has unsaved work and the person chooses to stay. */
export function mayNavigate(): boolean {
  for (const check of navigationChecks) {
    const message = check();
    if (message !== undefined && !window.confirm(message)) return false;
  }
  return true;
}
