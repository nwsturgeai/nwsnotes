import { createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { NextFunction, Request, Response } from "express";
import { OTHER_USER_LOGGED_IN, USER_ID_HEADER } from "@nwsnotes/shared";
import { databaseUnreachable } from "./db.js";
import type { User, Users } from "./users.js";

/*
 * Password hashes use scrypt and are stored as:  scrypt$<N>$<salt base64>$<hash base64>
 * deploy/setup-vm.sh produces the same format when it generates the password.
 */
const SCRYPT_N = 16384;
const KEY_LENGTH = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, KEY_LENGTH, { N: SCRYPT_N });
  return `scrypt$${SCRYPT_N}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, n, saltB64, hashB64] = stored.split("$");
  if (scheme !== "scrypt" || !n || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = scryptSync(password, Buffer.from(saltB64, "base64"), expected.length, {
    N: Number(n),
  });
  return timingSafeEqual(actual, expected);
}

/**
 * Generated passwords (a new account, or a reset): 16 characters from lowercase letters and digits,
 * leaving out ones easily confused (0, o, 1, l, i), in four groups of four with dashes, which are part of
 * the password. E.g. "kq7m-x4tp-9wfd-hr3c".
 */
const PASSWORD_CHARACTERS = "abcdefghjkmnpqrstuvwxyz23456789";

export function generatePassword(): string {
  const groups = Array.from({ length: 4 }, () =>
    Array.from({ length: 4 }, () => PASSWORD_CHARACTERS[randomInt(PASSWORD_CHARACTERS.length)]).join(""),
  );
  return groups.join("-");
}

/*
 * Sessions: the cookie holds "<user id>.<session version>.<login ms>.<expiry ms>.<signature>", signed with
 * the session secret. A session only counts while its version is the user's current one, so raising a
 * user's version logs them out everywhere.
 *
 * A session runs out after 15 days without being used (the idle limit), and in any case 180 days after
 * logging in (the absolute limit), when the password must be typed again. Using the app extends it: once a
 * cookie is a day old, the next request gets a fresh one (see `refreshedSessionToken`), with the same login
 * time and a new expiry, 15 days on but never past the absolute limit.
 */
export const SESSION_COOKIE = "nwsnotes_session";
const DAY_MS = 24 * 60 * 60 * 1000;
export const SESSION_IDLE_MS = 15 * DAY_MS;
export const SESSION_MAX_MS = 180 * DAY_MS;
/** A guest's absolute limit (see "Guests" in Specs/teams.md): they log in again, by an emailed link, after 30 days. */
export const GUEST_SESSION_MAX_MS = 30 * DAY_MS;
export const SESSION_REFRESH_MS = DAY_MS;
/** How long cookies lasted before the idle and absolute limits: their login time is worked out from it. */
const OLD_SESSION_LENGTH_MS = 30 * DAY_MS;

function sign(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

/** What a valid session cookie says. */
export interface Session {
  userId: number;
  sessionVersion: number;
  /** When they last logged in, or changed their password (ms since 1970): the absolute limit counts from it. */
  loginAt: number;
  /** When the cookie runs out (ms since 1970). */
  expires: number;
}

/** How long after logging in this user's sessions run out, however much they're used: 30 days for a guest, else 180. */
export function sessionMaxMsOf(user: Pick<User, "kind">): number {
  return user.kind === "guest" ? GUEST_SESSION_MAX_MS : SESSION_MAX_MS;
}

/** When a session made at `now` runs out: after the idle limit, but never past the absolute limit (`maxMs` after logging in). */
function expiryOf(loginAt: number, now: number, maxMs = SESSION_MAX_MS): number {
  return Math.min(now + SESSION_IDLE_MS, loginAt + maxMs);
}

/** A session cookie's value, made at `now`, for a login at `loginAt` (by default, a new login now). */
export function createSessionToken(
  secret: string,
  userId: number,
  sessionVersion: number,
  now = Date.now(),
  loginAt = now,
  maxMs = SESSION_MAX_MS,
): string {
  const value = `${userId}.${sessionVersion}.${loginAt}.${expiryOf(loginAt, now, maxMs)}`;
  return `${value}.${sign(value, secret)}`;
}

/**
 * Who a session cookie says is logged in, if its signature is right and it hasn't expired. (Whether that
 * user can still use it, by their session version, is checked by the caller.) Cookies from before the idle
 * and absolute limits have no login time: they're taken as logged in 30 days before they run out, as they
 * were made then, and their next refresh moves them to the new form. Cookies from before there were users
 * have no user id, so they're refused.
 */
export function readSessionToken(token: string | undefined, secret: string, now = Date.now()): Session | undefined {
  if (!token) return undefined;
  const parts = token.split(".");
  if (parts.length !== 4 && parts.length !== 5) return undefined;
  const signature = parts.pop()!;
  const expected = Buffer.from(sign(parts.join("."), secret));
  const actual = Buffer.from(signature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return undefined;
  if (!parts.every((part) => /^\d+$/.test(part))) return undefined;
  const [userId, sessionVersion, ...times] = parts.map(Number) as [number, number, ...number[]];
  const expires = times.at(-1)!;
  const loginAt = times.length === 2 ? times[0]! : expires - OLD_SESSION_LENGTH_MS;
  if (!(expires > now) || !(loginAt + SESSION_MAX_MS > now)) return undefined;
  if (!Number.isSafeInteger(userId) || !Number.isSafeInteger(sessionVersion)) return undefined;
  return { userId, sessionVersion, loginAt, expires };
}

/**
 * A fresh cookie for a session that's being used, if it's due one: once the cookie is a day old (it runs
 * out less than 14 days from now), and only if a fresh one would run out later, which it can't once the
 * absolute limit is less than 15 days away.
 */
export function refreshedSessionToken(session: Session, secret: string, now = Date.now(), maxMs = SESSION_MAX_MS): string | undefined {
  if (session.expires - now > SESSION_IDLE_MS - SESSION_REFRESH_MS) return undefined;
  if (expiryOf(session.loginAt, now, maxMs) <= session.expires) return undefined;
  return createSessionToken(secret, session.userId, session.sessionVersion, now, session.loginAt, maxMs);
}

/**
 * What stays the same for a session as its cookie is refreshed, so the live connections it opened can
 * still be found by it (see Live.sessionEnded) once the browser has a fresher cookie.
 */
export function sessionKey(token: string | undefined, secret: string): string | undefined {
  // Read as at time 0, so a cookie that has since run out still finds the connections it opened.
  const session = readSessionToken(token, secret, 0);
  return session && `${session.userId}.${session.sessionVersion}.${session.loginAt}`;
}

/** Reads one cookie from the request's Cookie header (an API request or a WebSocket connection). */
export function readCookie(req: IncomingMessage, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) {
      return decodeURIComponent(part.slice(index + 1).trim());
    }
  }
  return undefined;
}

/** The user a request's (or WebSocket connection's) session cookie belongs to, if it's still valid. */
export function sessionUser(req: IncomingMessage, users: Users, secret: string): User | undefined {
  return validSession(req, users, secret)?.user;
}

/** The request's session, and its user, if the cookie is still valid. */
export function validSession(req: IncomingMessage, users: Users, secret: string): { session: Session; user: User } | undefined {
  const session = readSessionToken(readCookie(req, SESSION_COOKIE), secret);
  if (!session) return undefined;
  const user = users.byId(session.userId);
  if (!user || user.disabled || user.sessionVersion !== session.sessionVersion) return undefined;
  // A guest's sessions run out sooner (the cookie itself only knows the longest limit).
  if (session.loginAt + sessionMaxMsOf(user) <= Date.now()) return undefined;
  return { session, user };
}

/**
 * Express middleware: rejects the request with 401 unless the session cookie is valid (503 while the
 * users can't be loaded from the database). The user is then in `res.locals.user`. A page that says
 * which user it's showing (the X-User-Id header) is also refused if the cookie is now someone else's,
 * because another tab in the same browser logged in as them.
 */
export function requireSession(users: Users, secret: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!users.isReady()) throw databaseUnreachable();
    const user = sessionUser(req, users, secret);
    const expected = req.get(USER_ID_HEADER);
    if (user && expected !== undefined && expected !== String(user.id)) {
      res.status(401).json({ error: OTHER_USER_LOGGED_IN });
    } else if (user) {
      res.locals.user = user;
      next();
    } else {
      res.status(401).json({ error: "Not logged in." });
    }
  };
}

/** The logged-in user (after requireSession). */
export function userOf(res: Response): User {
  return res.locals.user as User;
}

/*
 * Emailed links to choose a new password (a forgotten one): "<user id>.<expiry ms>.<signature>", signed
 * with the session secret over "password-reset.<user id>.<expiry ms>.<the user's current login name>.<the
 * user's current password hash>". Nothing is stored: changing the password in any way changes the hash, so a
 * link works only once, and older links stop working; so does changing the login email, so a link sent to
 * the old address can't be used afterwards. The "password-reset." start keeps a session's signature from
 * ever passing as a link's, or a link's as a session's.
 */
export const PASSWORD_RESET_LENGTH_MS = 60 * 60 * 1000;

function signPasswordReset(userId: number | string, expires: number | string, user: Pick<User, "loginName" | "passwordHash">, secret: string): string {
  return sign(`password-reset.${userId}.${expires}.${user.loginName}.${user.passwordHash}`, secret);
}

export function createPasswordResetToken(
  secret: string,
  user: Pick<User, "id" | "loginName" | "passwordHash">,
  expires = Date.now() + PASSWORD_RESET_LENGTH_MS,
): string {
  return `${user.id}.${expires}.${signPasswordReset(user.id, expires, user, secret)}`;
}

/**
 * The user an emailed link is for, if it's signed right, hasn't expired, their password hasn't changed
 * since, and their account is still there and turned on.
 */
export function readPasswordResetToken(token: unknown, secret: string, users: Users, now = Date.now()): User | undefined {
  if (typeof token !== "string") return undefined;
  const parts = token.split(".");
  if (parts.length !== 3) return undefined;
  const [userId, expires, signature] = parts as [string, string, string];
  if (!/^\d+$/.test(userId) || !/^\d+$/.test(expires) || !(Number(expires) > now)) return undefined;
  const user = users.byId(Number(userId));
  if (!user || user.disabled) return undefined;
  const expected = Buffer.from(signPasswordReset(userId, expires, user, secret));
  const actual = Buffer.from(signature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return undefined;
  return user;
}

/*
 * Emailed links to confirm a new login email: "<user id>.<expiry ms>.<new email, base64url>.<signature>",
 * signed with the session secret over "email-change.<user id>.<expiry ms>.<new email>.<the user's current
 * login name>.<the user's current password hash>". Nothing is stored: once the email changes the login name
 * is different, so a link works only once, and any other change of email or password stops older links
 * working. The "email-change." start keeps it from passing as a session or a password-reset link, or them
 * as it.
 */
export const EMAIL_CHANGE_LENGTH_MS = 24 * 60 * 60 * 1000;

function signEmailChange(userId: number | string, expires: number | string, newLoginName: string, user: Pick<User, "loginName" | "passwordHash">, secret: string): string {
  return sign(`email-change.${userId}.${expires}.${newLoginName}.${user.loginName}.${user.passwordHash}`, secret);
}

export function createEmailChangeToken(
  secret: string,
  user: Pick<User, "id" | "loginName" | "passwordHash">,
  newLoginName: string,
  expires = Date.now() + EMAIL_CHANGE_LENGTH_MS,
): string {
  const encoded = Buffer.from(newLoginName, "utf8").toString("base64url");
  return `${user.id}.${expires}.${encoded}.${signEmailChange(user.id, expires, newLoginName, user, secret)}`;
}

/**
 * The user an email-change link is for and the email it changes to, if it's signed right, hasn't expired,
 * their login name and password haven't changed since, and their account is still there and turned on.
 */
export function readEmailChangeToken(token: unknown, secret: string, users: Users, now = Date.now()): { user: User; newLoginName: string } | undefined {
  if (typeof token !== "string") return undefined;
  const parts = token.split(".");
  if (parts.length !== 4) return undefined;
  const [userId, expires, encoded, signature] = parts as [string, string, string, string];
  if (!/^\d+$/.test(userId) || !/^\d+$/.test(expires) || !(Number(expires) > now) || !/^[A-Za-z0-9_-]+$/.test(encoded)) return undefined;
  const user = users.byId(Number(userId));
  if (!user || user.disabled) return undefined;
  const newLoginName = Buffer.from(encoded, "base64url").toString("utf8");
  const expected = Buffer.from(signEmailChange(userId, expires, newLoginName, user, secret));
  const actual = Buffer.from(signature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return undefined;
  return { user, newLoginName };
}

/*
 * Emailed links asking someone to accept notes shared by someone new: "<owner id>.<recipient id>.<signature>",
 * signed with the session secret over "share-invite.<owner id>.<recipient id>.<the recipient's login name>".
 * Nothing is stored: the link only does anything while one of the owner's shares waits for the recipient,
 * so once it's answered it stops working. The "share-invite." start keeps it from passing as any other
 * signed value, or them as it.
 */
function signShareInvite(ownerId: number | string, recipientId: number | string, recipient: Pick<User, "loginName">, secret: string): string {
  return sign(`share-invite.${ownerId}.${recipientId}.${recipient.loginName}`, secret);
}

export function createShareInviteToken(secret: string, ownerId: number, recipient: Pick<User, "id" | "loginName">): string {
  return `${ownerId}.${recipient.id}.${signShareInvite(ownerId, recipient.id, recipient, secret)}`;
}

/** The owner and recipient a sharing-request link is for, if it's signed right and both accounts are still there and turned on. */
export function readShareInviteToken(token: unknown, secret: string, users: Users): { owner: User; recipient: User } | undefined {
  if (typeof token !== "string") return undefined;
  const parts = token.split(".");
  if (parts.length !== 3) return undefined;
  const [ownerId, recipientId, signature] = parts as [string, string, string];
  if (!/^\d+$/.test(ownerId) || !/^\d+$/.test(recipientId)) return undefined;
  const owner = users.byId(Number(ownerId));
  const recipient = users.byId(Number(recipientId));
  if (!owner || owner.disabled || !recipient || recipient.disabled) return undefined;
  const expected = Buffer.from(signShareInvite(ownerId, recipientId, recipient, secret));
  const actual = Buffer.from(signature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return undefined;
  return { owner, recipient };
}
