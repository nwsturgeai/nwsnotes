import type { Response } from "express";
import type { Config } from "./config.js";
import { SESSION_COOKIE, createSessionToken, readSessionToken, sessionMaxMsOf } from "./auth.js";
import type { User } from "./users.js";

/** Sets and clears this browser's session cookie. */
export function makeSessionCookies(config: Config) {
  const cookieOptions = {
    httpOnly: true,
    secure: config.production,
    sameSite: "strict" as const,
    path: "/",
  };

  /** Takes back a session cookie this response was already going to set (a refresh, before it's replaced or cleared). */
  const withoutSessionCookie = (res: Response) => {
    const set = res.getHeader("Set-Cookie");
    if (!Array.isArray(set)) return;
    const others = set.filter((cookie) => !cookie.startsWith(`${SESSION_COOKIE}=`));
    if (others.length) res.setHeader("Set-Cookie", others);
    else res.removeHeader("Set-Cookie");
  };

  /** Sets this browser's session cookie, kept by the browser until the session runs out. */
  const setSessionCookie = (res: Response, token: string) => {
    withoutSessionCookie(res);
    const expires = readSessionToken(token, config.sessionSecret)?.expires ?? Date.now();
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: Math.max(0, expires - Date.now()) });
  };

  const clearSessionCookie = (res: Response) => {
    withoutSessionCookie(res);
    res.clearCookie(SESSION_COOKIE, cookieOptions);
  };

  /**
   * Gives this browser a new session for the user, after logging in (by password, or an emailed link or code) or
   * changing the password: either way they've just shown who they are, so the absolute limit starts again.
   */
  const startSession = (res: Response, user: User) =>
    setSessionCookie(res, createSessionToken(config.sessionSecret, user.id, user.sessionVersion, Date.now(), Date.now(), sessionMaxMsOf(user)));

  return { cookieOptions, withoutSessionCookie, setSessionCookie, clearSessionCookie, startSession };
}

export type SessionCookies = ReturnType<typeof makeSessionCookies>;
