/* People's accounts: logging in, settings, limits, passwords, linked services and the users page. */

import type { MyTeam } from "./teams";

/** Body of POST /api/login. */
export interface LoginRequest {
  /** The login name (an email address), compared ignoring case. */
  loginName: string;
  password: string;
}

/** GET /api/me: who is logged in. */
export interface Me {
  id: number;
  loginName: string;
  displayName: string;
  /** 1 to INITIALS_MAX_LENGTH characters, in capitals, shown on the account button. Missing in a copy saved offline by an older version (see initialsOf). */
  initials?: string;
  admin: boolean;
  /** How many days their notes stay in the Bin before they're deleted (BIN_DAYS_MIN to BIN_DAYS_MAX). Missing in a copy saved offline by an older version. */
  binDays?: number;
  /** How many days their new notes stay New before they become Active (NEW_DAYS_MIN to NEW_DAYS_MAX). Missing in a copy saved offline by an older version. */
  newDays?: number;
  /** How many hours back the "Created recently" and "Modified recently" filters look (RECENT_HOURS_MIN to RECENT_HOURS_MAX). Missing in a copy saved offline by an older version. */
  recentHours?: number;
  /** Admins only: how many account requests are waiting to be confirmed (from GET /api/me; missing elsewhere). */
  accountsWaiting?: number;
  /** The teams they're in, by name (from GET /api/me; missing elsewhere, and in a copy saved offline by an older version). See Specs/teams.md. */
  teams?: MyTeam[];
  /** A guest: no password and no notes of their own, only teams (see "Guests" in Specs/teams.md). Missing for a person. */
  guest?: true;
}

/** Body of POST /api/account-requests: someone asking for an account, on the public sign-up page. */
export interface AccountRequestBody {
  /** Their email address, which they'll log in with. */
  loginName: string;
  displayName: string;
  password: string;
}

/** An account request waiting for an admin to confirm it, as the users page lists them. */
export interface AccountRequest {
  id: number;
  loginName: string;
  displayName: string;
  /** ISO 8601, UTC. */
  requestedDateTime: string;
}

/** At most this many account requests can be waiting at once, so the sign-up page can't fill the database. */
export const ACCOUNT_REQUESTS_MAX = 20;

/** Body of PUT /api/me/password. */
export interface PasswordChangeRequest {
  currentPassword: string;
  newPassword: string;
}

/** Body of PUT /api/me/bin-days: how many days your notes stay in the Bin before they're deleted. */
export interface BinDaysRequest {
  binDays: number;
}

/** Body of PUT /api/me/new-days: how many days your new notes stay New before they become Active. */
export interface NewDaysRequest {
  newDays: number;
}

/** Body of PUT /api/me/recent-hours: how many hours back the "Created recently" and "Modified recently" filters look. */
export interface RecentHoursRequest {
  recentHours: number;
}

/** Body of PUT /api/me/account: changing your own display name and initials (only the parts given change). */
export interface AccountChangeRequest {
  displayName?: string;
  initials?: string;
}

/** Body of POST /api/me/email: asking to change your own login email, which is done once a link emailed to the new address is opened. */
export interface EmailChangeRequest {
  loginName: string;
  currentPassword: string;
}

/** The public page an email-change link opens, to confirm the new login email. */
export const CONFIRM_EMAIL_PATH = "/confirm-email";

/** What a working email-change link is for (POST /api/email-change/check). */
export interface EmailChangeLink {
  /** The login email now. */
  loginName: string;
  /** The one it changes to. */
  newLoginName: string;
}

/** An email-change link that has expired, been used, or been overtaken by another change to the account. */
export const EMAIL_LINK_NOT_WORKING = "This link has expired or has already been used. Ask for a new one in Settings.";

/** Forgotten passwords: the public page that emails a link, and the one the link opens. */
export const FORGOT_PASSWORD_PATH = "/forgot-password";
export const RESET_PASSWORD_PATH = "/reset-password";

/** Asking for the emailed link (POST /api/password-reset). */
export interface PasswordResetRequest {
  loginName: string;
}

/** Choosing the new password with the link's token (POST /api/password-reset/confirm). */
export interface PasswordResetConfirmRequest {
  token: string;
  newPassword: string;
}

/** What an emailed link that doesn't work (expired, used, changed, or its account gone or turned off) says. */
export const PASSWORD_LINK_NOT_WORKING = "This link has expired or has already been used.";

/**
 * Logging in with an emailed link (see "Logging in with an emailed link" in Specs/users.md): the page the
 * link opens, asking for one, and what the link, the code and asking can say.
 */
export const LOGIN_LINK_PATH = "/login-link";

/** Asking for a login link (POST /api/login-link). */
export interface LoginLinkRequest {
  loginName: string;
}

/** How long a login link and its code work, in minutes. */
export const LOGIN_LINK_MINUTES = 15;

/** How many digits a login code has. */
export const LOGIN_CODE_LENGTH = 6;

export const LOGIN_LINKS_UNAVAILABLE = "Login links can't be sent just now. If you have a password, log in with it below.";
export const LOGIN_CODE_WRONG = "That code isn't right.";
export const LOGIN_CODE_EXPIRED = "That code has expired. Ask for a new login link.";
export const LOGIN_CODE_TOO_MANY = "Too many wrong codes. Ask for a new login link.";

/** A user, as the users page (admin only) lists them. */
export interface UserSummary extends Me {
  disabled: boolean;
  createdDateTime: string;
  /** Missing if they've never logged in. */
  lastLoginDateTime?: string;
  /** How many notes their notebook has. */
  noteCount: number;
  /** The space their notes take in the database, in bytes. */
  noteBytes: number;
  /** The space their History's earlier copies take, in bytes. */
  historyBytes: number;
  /** The most notes they can have. */
  noteLimit: number;
  /** How many of their notes are stylus (handwritten) notes, and the most they can have (see stylusNoteLimitOf). */
  stylusNoteCount: number;
  stylusNoteLimit: number;
  /** Whether they've linked a phone for adding notes by text message. */
  smsLinked: boolean;
  /** Whether each text they send that works gets a text back confirming it (set by the admin). */
  smsConfirmations: boolean;
  /** Whether they've linked an Alexa account for adding notes by Alexa. */
  alexaLinked: boolean;
  /**
   * How many changes they've made today and in the 6 days before (as their History lists them), counted from
   * the `changesSince` GET /api/users is given. `more` when their History has already dropped some of those
   * days' changes (it keeps only the newest 500), so there were at least `count`. Only in GET /api/users.
   */
  recentChanges?: { count: number; more: boolean };
  /** A guest's teams, by name (only in GET /api/users). */
  guestTeams?: string[];
}

/** GET /api/me/sms: adding notes by text message. */
export type SmsStatus =
  | { smsNumber: string; linked: false }
  | { smsNumber: string; linked: true; phoneNumber: string; linkedDateTime: string };

/** POST /api/me/sms/link-code: the code to text to the nwsnotes number, from the phone being linked. */
/** GET /api/google: whether the user's Google Calendar is connected, and any problem that has stopped the sync. */
export interface GoogleStatus {
  connected: boolean;
  problem?: string;
}

export interface SmsLinkCode {
  code: string;
  smsNumber: string;
  /** ISO 8601, UTC. */
  expiresDateTime: string;
}

/** Everyone's maximum number of notes until the admin changes it, and the highest it can be set to. */
export const NOTE_LIMIT_DEFAULT = 1000;
export const NOTE_LIMIT_MAX = 100_000;

/** At least this share of their limit used, a user is told their limit. */
export const NOTE_LIMIT_SHOWN_FROM = 0.8;

/** A user's stylus notes are limited to this share of their note limit. */
export const STYLUS_NOTE_SHARE = 0.05;

/** The most stylus notes a user can have: 5% of their note limit (rounded down), and at least 1. */
export function stylusNoteLimitOf(noteLimit: number): number {
  return Math.max(1, Math.floor(noteLimit * STYLUS_NOTE_SHARE));
}

/** GET /api/me/stats: the logged-in user's number of notes, and the space they take in the database (bytes). */
export interface NoteStats {
  noteCount: number;
  noteBytes: number;
  /** The space their History's earlier copies take (bytes). */
  historyBytes: number;
  /** The most notes they can have (shown to them only once they're near it). */
  noteLimit: number;
  /** How many of them are stylus notes, and the most they can have (likewise shown only once they're near it). */
  stylusNoteCount: number;
  stylusNoteLimit: number;
}

/** Body of POST /api/users (adding a user). */
export interface NewUserRequest {
  loginName: string;
  displayName: string;
}

/** Body of PUT /api/users/:id: only the parts given change. */
export interface UserUpdateRequest {
  loginName?: string;
  displayName?: string;
  disabled?: boolean;
  /** The most notes they can have: a whole number from 1 to NOTE_LIMIT_MAX. */
  noteLimit?: number;
  /** Text back a confirmation for each text of theirs that works. */
  smsConfirmations?: boolean;
}

/**
 * Login names are email addresses: something before an "@", and a domain with a dot after it, with no
 * spaces, at most 254 characters. (Accounts made before this rule may still have other names until the
 * admin changes them; those still log in.)
 */
export const LOGIN_NAME_MAX_LENGTH = 254;
export const LOGIN_NAME_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
export const LOGIN_NAME_RULE = "A login name must be an email address, e.g. pat@example.com.";

/** Whether a login name follows the rule (it's an email address). */
export function isValidLoginName(name: string): boolean {
  return name.length <= LOGIN_NAME_MAX_LENGTH && LOGIN_NAME_PATTERN.test(name);
}
export const DISPLAY_NAME_MAX_LENGTH = 60;

/** The most characters a person's initials can have (as seen: an emoji with a skin tone is one). */
export const INITIALS_MAX_LENGTH = 3;
export const INITIALS_RULE = `Your initials must be 1 to ${INITIALS_MAX_LENGTH} letters, numbers or symbols, with no spaces.`;
/** The same rule, for a team's initials. */
export const TEAM_INITIALS_RULE = `A team's initials must be 1 to ${INITIALS_MAX_LENGTH} letters, numbers or symbols, with no spaces.`;

/** How many characters `text` shows as: grapheme clusters, so "é" written as e plus an accent is one. */
function shownLength(text: string): number {
  return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].length;
}

/** Spaces, and invisible or control characters, apart from the joiner inside emoji such as a family. */
const NOT_IN_INITIALS = /(?!\u200d)[\s\p{C}]/u;

/**
 * Initials as typed, made tidy (spaces either side dropped, in capitals), or undefined if they break the
 * rule: 1 to INITIALS_MAX_LENGTH letters, numbers or symbols, with no spaces.
 */
export function validInitials(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const initials = raw.trim().toLocaleUpperCase("en-GB");
  const length = shownLength(initials);
  if (length < 1 || length > INITIALS_MAX_LENGTH || NOT_IN_INITIALS.test(initials)) return undefined;
  return initials;
}

/** A new account's initials: the first character of its login email, in capitals ("P" for pat@example.com). */
export function defaultInitials(loginName: string): string {
  const first = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(loginName.trim())][0]?.segment ?? "";
  // An email can't start with a space, but a name from before the email rule might start with anything.
  return validInitials(first) ?? "?";
}

/** A person's initials: their own, or for a copy saved offline by an older version, the default from their email. */
export function initialsOf(me: { initials?: string; loginName: string }): string {
  return me.initials ?? defaultInitials(me.loginName);
}
/** Passwords people choose. */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 200;
