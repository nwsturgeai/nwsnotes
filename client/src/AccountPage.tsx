import { useState, type FormEvent } from "react";
import { DISPLAY_NAME_MAX_LENGTH, INITIALS_RULE, initialsOf, isValidLoginName, validInitials, type Me } from "@nwsnotes/shared";
import { ApiError, api } from "./api";

interface Props {
  me: Me;
  /** The name or initials were saved (`changed` says which, for the message), or nothing needed saving: back to Settings. */
  onSaved: (me: Me | undefined, changed: { name: boolean; initials: boolean }) => void;
  /** The link was sent to this new email: back to Settings, with a message. */
  onEmailLinkSent: (newLoginName: string) => void;
  onSessionExpired: () => void;
}

/**
 * Your own account (see Specs/users.md): your display name and initials, saved together, and below them
 * asking to change your login email. A link is emailed to the new one, and the email changes only once
 * it's opened (on the confirm-email page), so a mistyped address changes nothing.
 */
export function AccountPage({ me, onSaved, onEmailLinkSent, onSessionExpired }: Props) {
  const [displayName, setDisplayName] = useState(me.displayName);
  const [initials, setInitials] = useState(initialsOf(me));
  const [loginName, setLoginName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  /** Which form is being sent. */
  const [busy, setBusy] = useState<"details" | "email">();
  /** One message at a time, under the form it's about. */
  const [error, setError] = useState<{ form: "details" | "email"; message: string }>();

  function failed(form: "details" | "email", err: unknown) {
    if (err instanceof ApiError && err.isUnauthorized) {
      onSessionExpired();
      return;
    }
    setError({ form, message: err instanceof Error ? err.message : String(err) });
    setBusy(undefined);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const name = displayName.trim();
    const tidyInitials = validInitials(initials);
    if (name === "") {
      setError({ form: "details", message: "Please enter your name." });
      return;
    }
    if (tidyInitials === undefined) {
      setError({ form: "details", message: INITIALS_RULE });
      return;
    }
    const changed = { name: name !== me.displayName, initials: tidyInitials !== initialsOf(me) };
    if (!changed.name && !changed.initials) {
      onSaved(undefined, changed);
      return;
    }
    setBusy("details");
    setError(undefined);
    try {
      onSaved(await api.changeAccount({ ...(changed.name && { displayName: name }), ...(changed.initials && { initials: tidyInitials }) }), changed);
    } catch (err) {
      failed("details", err);
    }
  }

  async function sendEmailLink(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!isValidLoginName(loginName.trim())) {
      setError({ form: "email", message: "Please enter your new email address, e.g. pat@example.com." });
      return;
    }
    setBusy("email");
    setError(undefined);
    try {
      onEmailLinkSent((await api.askToChangeEmail({ loginName: loginName.trim(), currentPassword })).loginName);
    } catch (err) {
      failed("email", err);
    }
  }

  const errorFor = (form: "details" | "email") =>
    error?.form === form && (
      <p className="save-error" role="alert">
        {error.message}
      </p>
    );

  return (
    <main className="settings-page">
      {/* A guest has only a name: no initials (the button shows the team's), and no password to change their email with. */}
      <h1>{me.guest ? "Your name" : "Account"}</h1>
      <form className="category-form" onSubmit={save} noValidate>
        <label htmlFor="display-name">Your name</label>
        <input
          id="display-name"
          type="text"
          value={displayName}
          maxLength={DISPLAY_NAME_MAX_LENGTH}
          autoComplete="name"
          disabled={busy !== undefined}
          onChange={(event) => setDisplayName(event.target.value)}
        />
        <p className="hint">{me.guest ? "Shown to the team, beside the changes you make." : "Shown in Settings, and to anyone you share tags with."}</p>
        {!me.guest && (
          <>
          <label htmlFor="initials">Initials</label>
          <input
            id="initials"
            className="initials-input"
            type="text"
            value={initials}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            disabled={busy !== undefined}
            onChange={(event) => setInitials(event.target.value)}
          />
          <p className="hint">Up to 3 letters, numbers or symbols, with no spaces. Shown on the button at the top right of your notes.</p>
          </>
        )}
        {errorFor("details")}
        <div className="form-buttons">
          <button type="submit" disabled={busy !== undefined}>
            {busy === "details" ? "Saving…" : "Save"}
          </button>
        </div>
      </form>

      {!me.guest && (
        <>
          <h2>Email</h2>
          <p>You log in with {me.loginName}.</p>
          <form className="category-form" onSubmit={sendEmailLink} noValidate>
            {/* For the browser's password manager: whose password this is. */}
            <input type="text" name="username" autoComplete="username" value={me.loginName} hidden readOnly />
            <label htmlFor="new-email">New email</label>
            <input
              id="new-email"
              type="email"
              inputMode="email"
              value={loginName}
              autoComplete="off"
              disabled={busy !== undefined}
              onChange={(event) => setLoginName(event.target.value)}
            />
            <label htmlFor="email-current-password">Current password</label>
            <input
              id="email-current-password"
              type="password"
              value={currentPassword}
              autoComplete="current-password"
              disabled={busy !== undefined}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
            <p className="hint">
              We'll email a link to the new address. Your email changes once you open it; until then, keep logging in with {me.loginName}.
            </p>
            {errorFor("email")}
            <div className="form-buttons">
              <button type="submit" disabled={busy !== undefined}>
                {busy === "email" ? "Sending…" : "Send the link"}
              </button>
            </div>
          </form>
        </>
      )}
    </main>
  );
}
