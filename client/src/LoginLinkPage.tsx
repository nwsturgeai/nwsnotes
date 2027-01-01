import { useEffect, useState } from "react";
import { PASSWORD_LINK_NOT_WORKING } from "@nwsnotes/shared";
import { ApiError, api } from "./api";

type LinkState =
  | { state: "checking" }
  | { state: "ready"; loginName: string }
  | { state: "not-working" }
  /** The check couldn't be made (e.g. the server can't be reached). */
  | { state: "failed"; message: string };

/**
 * The page an emailed login link opens (see "Logging in with an emailed link" in Specs/users.md). It logs
 * in only when "Log in" is pressed, so an email app or link scanner that opens the link can't use it up.
 * The link's token is after the #, so the browser never sends it when loading the page; it's taken from the
 * address bar as soon as it's read.
 */
export function LoginLinkPage() {
  const [token] = useState(() => decodeURIComponent(window.location.hash.slice(1)));
  const [link, setLink] = useState<LinkState>({ state: "checking" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    // Not left in the browser's history.
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
    let current = true;
    const check = token === "" ? Promise.reject(new Error(PASSWORD_LINK_NOT_WORKING)) : api.checkLoginLink(token);
    check.then(
      ({ loginName }) => current && setLink({ state: "ready", loginName }),
      (err: unknown) => {
        if (!current) return;
        if (err instanceof ApiError && err.isNetworkError) setLink({ state: "failed", message: err.message });
        else setLink({ state: "not-working" });
      },
    );
    return () => {
      current = false;
    };
  }, [token]);

  async function logIn() {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await api.useLoginLink(token);
      window.location.assign("/");
    } catch (err) {
      if (err instanceof ApiError && err.message === PASSWORD_LINK_NOT_WORKING) setLink({ state: "not-working" });
      else setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <div className="login-card">
        <h1>nwsnotes</h1>
        {link.state === "checking" && <p role="status">Checking the link…</p>}
        {link.state === "ready" && (
          <>
            <p>Log in to nwsnotes as {link.loginName}?</p>
            <button type="button" className="login-primary" autoFocus disabled={busy} onClick={() => void logIn()}>
              {busy ? "Logging in…" : "Log in"}
            </button>
            {error && (
              <p className="save-error" role="alert">
                {error}
              </p>
            )}
          </>
        )}
        {link.state === "not-working" && <p role="alert">{PASSWORD_LINK_NOT_WORKING}</p>}
        {link.state === "failed" && (
          <p className="save-error" role="alert">
            {link.message}
          </p>
        )}
      </div>
      <p className="login-help">
        <a href="/">Go to the login page</a>
      </p>
    </main>
  );
}
