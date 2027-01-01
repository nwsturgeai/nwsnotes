import { useEffect, useState, type FormEvent } from "react";
import { DISPLAY_NAME_MAX_LENGTH, GUEST_INVITE_NOT_WORKING, type GuestInviteLink } from "@nwsnotes/shared";
import { ApiError, api } from "./api";
import { exactPathFor } from "./route";

type LinkState =
  | { state: "checking" }
  | { state: "ready"; link: GuestInviteLink }
  | { state: "not-working" }
  /** The email has had an account made since the invite: that account was added to the team as a member. */
  | { state: "member"; teamName: string }
  /** The check couldn't be made (e.g. the server can't be reached). */
  | { state: "failed"; message: string };

/**
 * The page an emailed guest invite opens (see "Guests" in Specs/teams.md): the guest types their name and
 * presses Join, which makes them a guest of the team and logs them in on this device. Nothing happens until
 * Join is pressed, so an email app or link scanner that opens the link can't use it up. The link's token is
 * after the #, so the browser never sends it when loading the page; it's taken from the address bar as soon
 * as it's read.
 */
export function JoinPage() {
  const [token] = useState(() => decodeURIComponent(window.location.hash.slice(1)));
  const [link, setLink] = useState<LinkState>({ state: "checking" });
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    // Not left in the browser's history.
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
    let current = true;
    const check = token === "" ? Promise.reject(new Error(GUEST_INVITE_NOT_WORKING)) : api.checkGuestInvite(token);
    check.then(
      (found) => {
        if (!current) return;
        setLink({ state: "ready", link: found });
        if (found.displayName) setDisplayName(found.displayName);
      },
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

  async function join(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const name = displayName.trim();
    if (name === "") {
      setError("Please enter your name.");
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const result = await api.joinAsGuest(token, name);
      // A guest opens on the team's notes. Someone who has had an account made since logs in as usual.
      if ("joined" in result) window.location.assign(exactPathFor({ name: "notes", team: result.teamId }));
      else {
        setLink({ state: "member", teamName: link.state === "ready" ? link.link.teamName : "the team" });
        setBusy(false);
      }
    } catch (err) {
      if (err instanceof ApiError && err.message === GUEST_INVITE_NOT_WORKING) setLink({ state: "not-working" });
      else setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      {link.state === "ready" ? (
        <form className="login-card" onSubmit={(event) => void join(event)} noValidate>
          <h1>nwsnotes</h1>
          <h2 className="sign-up-heading">Join {link.link.teamName}</h2>
          <p>
            {link.link.inviterName} invited {link.link.loginName} to see and change the {link.link.teamName} team's notes on nwsnotes.
          </p>
          <label htmlFor="join-name">Your name</label>
          <input
            id="join-name"
            type="text"
            value={displayName}
            maxLength={DISPLAY_NAME_MAX_LENGTH}
            autoComplete="name"
            autoFocus
            disabled={busy}
            onChange={(event) => setDisplayName(event.target.value)}
          />
          <p className="hint">Shown to the team, beside the changes you make.</p>
          {error && (
            <p className="save-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="login-primary" disabled={busy}>
            {busy ? "Joining…" : "Join"}
          </button>
          <p className="hint join-terms">
            By joining, you agree to the <a href="/docs/terms/">Terms</a> and the <a href="/docs/privacy/">Privacy policy</a>.
          </p>
        </form>
      ) : (
        <div className="login-card">
          <h1>nwsnotes</h1>
          {link.state === "checking" && <p role="status">Checking the invite…</p>}
          {link.state === "not-working" && <p role="alert">{GUEST_INVITE_NOT_WORKING}</p>}
          {link.state === "member" && <p role="status">You're now in {link.teamName}. Log in with your nwsnotes account to see its notes.</p>}
          {link.state === "failed" && (
            <p className="save-error" role="alert">
              {link.message}
            </p>
          )}
        </div>
      )}
      <p className="login-help">
        <a href="/">Go to the login page</a>
      </p>
    </main>
  );
}
