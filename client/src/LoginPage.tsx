import { useState, type FormEvent, type KeyboardEvent } from "react";
import { LOGIN_CODE_LENGTH, LOGIN_LINK_MINUTES, isValidLoginName } from "@nwsnotes/shared";
import { api } from "./api";
import { remindAfterLogin } from "./reminders";
import { forgotPasswordAddress } from "./ForgotPasswordPage";
import { takePasswordChangedEmail } from "./ResetPasswordPage";
import { SIGN_UP_PATH } from "./SignUpPage";
import "./LoginPage.css";

interface Props {
  /** Why the app is back on the login page, to say above it (e.g. a guest who has left their last team). */
  notice?: string;
  onLoggedIn: () => void;
}

const ENTER_EMAIL = "Please enter your email address, e.g. pat@example.com.";

/** Which part of the page is busy, or has an error to show under it. */
type Part = "link" | "code" | "password";

/**
 * The login page (see "Logging in with an emailed link" in Specs/users.md): an emailed login link first,
 * which works for everyone, and the password below it for those who have one.
 */
export function LoginPage({ onLoggedIn, notice }: Props) {
  // Just after choosing a new password with an emailed link: their email, filled in, and a message saying so.
  const [passwordChangedFor] = useState(takePasswordChangedEmail);
  const [loginName, setLoginName] = useState(passwordChangedFor ?? "");
  const [password, setPassword] = useState("");
  /** The email a login link was last asked for, once one has been: the page then offers the code box. */
  const [sentTo, setSentTo] = useState<string>();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<Part>();
  const [error, setError] = useState<{ part: Part; message: string }>();

  async function attempt(part: Part, action: () => Promise<void>) {
    if (busy) return;
    setBusy(part);
    setError(undefined);
    try {
      await action();
    } catch (err) {
      setError({ part, message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(undefined);
    }
  }

  function sendLink() {
    const email = loginName.trim();
    if (!isValidLoginName(email)) {
      setError({ part: "link", message: ENTER_EMAIL });
      return;
    }
    void attempt("link", async () => {
      await api.askForLoginLink({ loginName: email });
      setSentTo(email);
      setCode("");
    });
  }

  function loggedIn() {
    // Asked now, while the tap on "Log in" still lets the page ask for permission.
    remindAfterLogin();
    onLoggedIn();
  }

  function logInWithCode() {
    if (code.trim() === "") {
      setError({ part: "code", message: "Please enter the code from the email." });
      return;
    }
    void attempt("code", async () => {
      await api.useLoginCode(code.trim());
      loggedIn();
    });
  }

  function logInWithPassword(event: FormEvent) {
    event.preventDefault();
    if (loginName.trim() === "") {
      setError({ part: "password", message: ENTER_EMAIL });
      return;
    }
    if (password === "") {
      setError({ part: "password", message: "Please enter your password." });
      return;
    }
    void attempt("password", async () => {
      await api.login({ loginName: loginName.trim(), password });
      loggedIn();
    });
  }

  /** Enter in the Email box sends a login link while there's no password; otherwise the form logs in with the password. */
  function emailKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter" && password === "") {
      event.preventDefault();
      sendLink();
    }
  }

  function codeKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      logInWithCode();
    }
  }

  const errorFor = (part: Part) =>
    error?.part === part && (
      <p className="save-error" role="alert">
        {error.message}
      </p>
    );

  return (
    <main className="login-page">
      <form onSubmit={logInWithPassword} className="login-card" noValidate>
        <h1>nwsnotes</h1>
        {notice !== undefined && passwordChangedFor === undefined && !error && (
          <p className="lifetime-result" role="status">
            {notice}
          </p>
        )}
        {passwordChangedFor !== undefined && !error && (
          <p className="lifetime-result" role="status">
            Password changed. Log in with your new password.
          </p>
        )}
        <label htmlFor="login-name">Email</label>
        {/* Not type="email": accounts made before login names had to be emails still log in with their old names. */}
        <input
          id="login-name"
          name="username"
          type="text"
          inputMode="email"
          value={loginName}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={passwordChangedFor === undefined}
          disabled={busy !== undefined || sentTo !== undefined}
          onChange={(event) => setLoginName(event.target.value)}
          onKeyDown={emailKeyDown}
        />
        {sentTo === undefined ? (
          <button type="button" className="login-primary" disabled={busy !== undefined} onClick={sendLink}>
            {busy === "link" ? "Sending…" : "Email me a login link"}
          </button>
        ) : (
          <div className="login-link-sent">
            <p role="status">
              If there's an account for {sentTo}, we've sent it a login link. It works once, for {LOGIN_LINK_MINUTES} minutes.
            </p>
            <p>Open the link on this device, or type the code from the email here.</p>
            <label htmlFor="login-code">Code</label>
            <input
              id="login-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={LOGIN_CODE_LENGTH + 2}
              value={code}
              autoFocus
              disabled={busy !== undefined}
              onChange={(event) => setCode(event.target.value)}
              onKeyDown={codeKeyDown}
            />
            <button type="button" className="login-primary" disabled={busy !== undefined} onClick={logInWithCode}>
              {busy === "code" ? "Logging in…" : "Log in"}
            </button>
            {errorFor("code")}
            <p className="login-link-actions">
              <button type="button" className="link-button" disabled={busy !== undefined} onClick={sendLink}>
                Send another link
              </button>
              <button
                type="button"
                className="link-button"
                disabled={busy !== undefined}
                onClick={() => {
                  setSentTo(undefined);
                  setError(undefined);
                }}
              >
                Use a different email
              </button>
            </p>
            <p className="hint">It can take a few minutes to arrive. If it doesn't, check your junk folder.</p>
          </div>
        )}
        {errorFor("link")}
        <p className="login-or">Or, if you have a password, enter it below.</p>
        <label htmlFor="password">Password</label>
        <input
          id="password"
          name="password"
          type="password"
          value={password}
          autoComplete="current-password"
          autoFocus={passwordChangedFor !== undefined}
          disabled={busy !== undefined}
          onChange={(event) => setPassword(event.target.value)}
        />
        <button type="submit" disabled={busy !== undefined}>
          {busy === "password" ? "Logging in…" : "Log in with password"}
        </button>
        {errorFor("password")}
        <a href={forgotPasswordAddress(loginName.trim())} className="forgot-password">
          Forgot your password?
        </a>
      </form>
      {/* The help pages are public, so they can be read before logging in. */}
      <p className="login-help">
        <a href={SIGN_UP_PATH}>No account yet? Ask for one</a>
      </p>
      <p className="login-help">
        <a href="/docs/">New here? Read the introduction</a>
      </p>
    </main>
  );
}
