import { useEffect } from "react";

/**
 * Asks the browser to keep the screen on (so the phone doesn't lock) while the calling component is
 * shown, using the Screen Wake Lock API. The browser lets go of the lock when the page is hidden
 * (another app, or the screen turned off by hand), so it's asked for again when the page is shown.
 * Where the API is missing or the request is refused (battery saver, for example), nothing happens.
 */
export function useKeepScreenOn() {
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | undefined;
    let active = true;
    const request = () => {
      if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
      navigator.wakeLock.request("screen").then(
        (sentinel) => {
          if (active) lock = sentinel;
          else void sentinel.release();
        },
        () => {},
      );
    };
    request();
    document.addEventListener("visibilitychange", request);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", request);
      if (lock && !lock.released) void lock.release();
    };
  }, []);
}
