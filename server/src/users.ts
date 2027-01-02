import { createHash, randomBytes } from "node:crypto";
import {
  ACCOUNT_REQUESTS_MAX,
  API_TOKEN_PREFIX,
  API_TOKENS_MAX,
  readApiTokenName,
  type ApiTokenSummary,
  type CreatedApiToken,
  BIN_DAYS_DEFAULT,
  BIN_DAYS_RULE,
  validBinDays,
  NEW_DAYS_DEFAULT,
  NEW_DAYS_RULE,
  validNewDays,
  RECENT_HOURS_DEFAULT,
  RECENT_HOURS_RULE,
  validRecentHours,
  DISPLAY_NAME_MAX_LENGTH,
  defaultInitials,
  initialsOf,
  INITIALS_RULE,
  validInitials,
  EMAIL_LINK_NOT_WORKING,
  LOGIN_NAME_RULE,
  isValidLoginName,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_LINK_NOT_WORKING,
  NOTE_LIMIT_DEFAULT,
  NOTE_LIMIT_MAX,
  stylusNoteLimitOf,
  TEAM_INITIALS_RULE,
  TEAMS_CREATED_MAX,
  type AccountRequest,
  type Me,
  type NoteStats,
  type UserSummary,
} from "@nwsnotes/shared";
import { generatePassword, hashPassword, verifyPassword } from "./auth.js";
import { databaseUnreachable, type Db, type Query } from "./db.js";
import { RequestError } from "./errors.js";
import { ensureSchema, HISTORY_MAX_CHANGES, markSetUp } from "./persist.js";

/** What the `users` table's `data` column holds. */
export interface UserData {
  /**
   * "guest": someone without an account, invited into teams by email (see "Guests" in Specs/teams.md). They
   * have no password (an empty `passwordHash`, which no password matches) and no notebook of their own, and log
   * in only by an emailed link. Missing for a person.
   */
  kind?: "guest";
  displayName: string;
  /**
   * Shown on their account button: 1 to INITIALS_MAX_LENGTH characters, in capitals. Given when the account
   * is made (the first character of its email), and to older accounts the first time the server starts with
   * them, so they don't change when the email does. Missing only until then (initialsOf fills it in).
   */
  initials?: string;
  /** In the scrypt format of hashPassword(). */
  passwordHash: string;
  /** Only user 1, and it can't be changed in the app. */
  admin: boolean;
  /** Turned off: can't log in. */
  disabled: boolean;
  /** Goes up whenever this user's existing logins must stop working. */
  sessionVersion: number;
  createdDateTime: string;
  lastLoginDateTime?: string;
  /** The most notes they can have (NOTE_LIMIT_DEFAULT when missing). */
  noteLimit?: number;
  /** How many days their notes stay in the Bin before they're deleted (BIN_DAYS_DEFAULT when missing). */
  binDays?: number;
  /** How many days their new notes stay New before they become Active (NEW_DAYS_DEFAULT when missing). */
  newDays?: number;
  /** How many hours back the "Created recently" and "Modified recently" filters look (RECENT_HOURS_DEFAULT when missing). */
  recentHours?: number;
  /** The phone linked for adding notes by text message, in E.164 (e.g. "+447700900123"). Unique among users. */
  smsPhoneNumber?: string;
  /** When it was linked. */
  smsLinkedDateTime?: string;
  /** Set by the admin: each text of theirs that works gets a text back confirming it (missing means off). */
  smsConfirmations?: boolean;
  /** The Alexa account linked for adding notes by Alexa (Alexa's `userId` for it). Unique among users. */
  alexaUserId?: string;
  /** When it was linked. */
  alexaLinkedDateTime?: string;
  /** Tokens their own apps add notes with (see Specs/api.md). Only each token's SHA-256 hash is kept. */
  apiTokens?: StoredApiToken[];
}

/** An API token as the `users` table keeps it. */
export interface StoredApiToken {
  id: string;
  name: string;
  /** The token's SHA-256, in hex. The token itself is shown once and never kept. */
  hash: string;
  /** Its last 4 characters, to tell tokens apart in Settings. */
  hint: string;
  createdDateTime: string;
  lastUsedDateTime?: string;
}

/** A token's SHA-256, in hex: tokens are long and random, so a plain hash is enough (unlike passwords). */
export function apiTokenHash(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** How a token is listed in Settings. */
export function apiTokenSummary(token: StoredApiToken): ApiTokenSummary {
  return {
    id: token.id,
    name: token.name,
    hint: token.hint,
    createdDateTime: token.createdDateTime,
    ...(token.lastUsedDateTime !== undefined && { lastUsedDateTime: token.lastUsedDateTime }),
  };
}

/** A token's last use is saved at most this often, so each note doesn't write to the database twice. */
const TOKEN_USE_SAVED_EVERY_MS = 60 * 60 * 1000;

/** The settings every account has, a person's or a team's. */
export type AccountLimits = Pick<UserData, "noteLimit" | "binDays" | "newDays" | "recentHours">;

/** A user's maximum number of notes. */
export function noteLimitOf(user: AccountLimits): number {
  return user.noteLimit ?? NOTE_LIMIT_DEFAULT;
}

/** How many days a user's notes stay in the Bin before they're deleted. */
export function binDaysOf(user: AccountLimits): number {
  return user.binDays ?? BIN_DAYS_DEFAULT;
}

/** How many days a user's new notes stay New before they become Active. */
export function newDaysOf(user: AccountLimits): number {
  return user.newDays ?? NEW_DAYS_DEFAULT;
}

/** How many hours back a user's "Created recently" and "Modified recently" filters look. */
export function recentHoursOf(user: AccountLimits): number {
  return user.recentHours ?? RECENT_HOURS_DEFAULT;
}

/** A user's note counts and size, without their limits. */
export type NoteCounts = Omit<NoteStats, "noteLimit" | "stylusNoteLimit">;
const NO_NOTES: NoteCounts = { noteCount: 0, noteBytes: 0, stylusNoteCount: 0, historyBytes: 0 };

/** A user's note counts and size with their limits, as GET /api/me/stats returns them. */
export function noteStatsOf(user: AccountLimits, counts: NoteCounts = NO_NOTES): NoteStats {
  return { ...counts, noteLimit: noteLimitOf(user), stylusNoteLimit: stylusNoteLimitOf(noteLimitOf(user)) };
}

export interface User extends UserData {
  id: number;
  loginName: string;
}

/**
 * A team (see Specs/teams.md): a row in the `users` table with no login name, which nobody logs in to.
 * Its `data` has `kind: "team"`. Who is in it is in the `team_members` table (teams.ts).
 */
export interface Team extends AccountLimits {
  id: number;
  kind: "team";
  displayName: string;
  initials: string;
  /** The person who created it (for the cap on how many each person creates). */
  createdBy: number;
  createdDateTime: string;
}

/** Whose notebook something is: a person's or a team's. */
export type Account = User | Team;

export function isTeam(account: Account): account is Team {
  return (account as Partial<Team>).kind === "team";
}

/** Whether this user is a guest: no password, no notebook, only teams (see "Guests" in Specs/teams.md). */
export function isGuest(user: Pick<UserData, "kind">): boolean {
  return user.kind === "guest";
}

/** What a guest is told when they try something only people with accounts can do. */
export const GUESTS_CANT = "Guests can't do this.";

/** The admin: user 1, made on the first start with a new database. */
export const ADMIN_ID = 1;
const FIRST_SESSION_VERSION = 1;

/** What GET /api/me answers. */
export function meOf(user: User): Me {
  return {
    id: user.id,
    loginName: user.loginName,
    displayName: user.displayName,
    initials: initialsOf(user),
    admin: user.admin,
    binDays: binDaysOf(user),
    newDays: newDaysOf(user),
    recentHours: recentHoursOf(user),
    ...(isGuest(user) && { guest: true as const }),
  };
}

function validLoginName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!isValidLoginName(name)) throw new RequestError(400, LOGIN_NAME_RULE);
  return name;
}

/** A password someone chooses: at least PASSWORD_MIN_LENGTH characters, at most PASSWORD_MAX_LENGTH. */
function validNewPassword(raw: unknown, what: string): string {
  if (typeof raw !== "string" || raw.length < PASSWORD_MIN_LENGTH) throw new RequestError(400, `${what} must be at least ${PASSWORD_MIN_LENGTH} characters.`);
  if (raw.length > PASSWORD_MAX_LENGTH) throw new RequestError(400, `${what} must be at most ${PASSWORD_MAX_LENGTH} characters.`);
  return raw;
}

/** An account request as kept: what the users page shows, and the password they chose (only its hash). */
interface StoredRequest extends AccountRequest {
  passwordHash: string;
}

function checkedInitials(raw: unknown, rule = INITIALS_RULE): string {
  const initials = validInitials(raw);
  if (initials === undefined) throw new RequestError(400, rule);
  return initials;
}

function validDisplayName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (name.length < 1 || name.length > DISPLAY_NAME_MAX_LENGTH) {
    throw new RequestError(400, `A display name must be 1 to ${DISPLAY_NAME_MAX_LENGTH} characters.`);
  }
  return name;
}

/**
 * The users, kept in memory (every request's session is checked against them) and saved to the
 * `users` table. Users aren't in the History, the save-files or the backups.
 */
export class Users {
  private users = new Map<number, User>();
  /** The teams, by id (their ids are from the same numbering as people's). */
  private teams = new Map<number, Team>();
  /** Account requests waiting for an admin, by id. */
  private requests = new Map<number, StoredRequest>();
  private ready = false;
  /** Called when a person's or team's name changes, or people are removed (their names show on what they share). */
  onNamesChanged?: () => void;
  /** Changes run one at a time, so two can't both take the same id or login name. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly db: Db,
    /** Used only when there are no users yet, to make user 1. */
    private readonly firstAdmin: { loginName?: string; passwordHash?: string },
    /** The end-to-end tests' server: an id used by two users (left by an earlier run) is only reported. */
    private readonly testMode = false,
  ) {}

  /** Sets up the tables (making the admin if there are no users yet), then loads the users. */
  async init(): Promise<void> {
    await ensureSchema(this.db, (query) => this.insertFirstAdmin(query), this.testMode);
    await this.load();
    this.ready = true;
  }

  private async insertFirstAdmin(query: Query): Promise<void> {
    const { loginName, passwordHash } = this.firstAdmin;
    if (!passwordHash) throw new Error('There are no users yet, so the config needs "passwordHash" for the admin\'s first password.');
    if (!loginName || !isValidLoginName(loginName)) {
      throw new Error('There are no users yet, so the config needs "adminLoginName": the admin\'s email address, to log in with.');
    }
    const data: UserData = {
      displayName: "Admin",
      initials: defaultInitials(loginName),
      passwordHash,
      admin: true,
      disabled: false,
      sessionVersion: FIRST_SESSION_VERSION,
      createdDateTime: new Date().toISOString(),
    };
    await query("INSERT INTO nwsnotes.users (id, login_name, data) VALUES ($1, $2, $3)", [ADMIN_ID, loginName.trim(), JSON.stringify(data)]);
    console.log(`Made user ${ADMIN_ID}, the admin, with the login name "${loginName}".`);
  }

  private async load(): Promise<void> {
    const rows = await this.db.query<{ id: number; login_name: string | null; data: UserData | Omit<Team, "id"> }>(
      "SELECT id, login_name, data FROM nwsnotes.users ORDER BY id",
    );
    const isTeamRow = (data: UserData | Omit<Team, "id">): data is Omit<Team, "id"> => (data as Partial<Team>).kind === "team";
    this.teams = new Map(rows.flatMap((row) => (isTeamRow(row.data) ? [[Number(row.id), { ...row.data, id: Number(row.id) }] as const] : [])));
    this.users = new Map(
      rows.flatMap((row) => (isTeamRow(row.data) || row.login_name === null ? [] : [[Number(row.id), { ...row.data, id: Number(row.id), loginName: row.login_name }] as const])),
    );
    // Accounts from before initials get the default now, kept from then on (so changing the email doesn't change them).
    for (const user of this.users.values()) {
      if (user.initials === undefined) await this.save({ ...user, initials: defaultInitials(user.loginName) });
    }
    const requests = await this.db.query<{ id: number; login_name: string; data: Omit<StoredRequest, "id" | "loginName"> }>(
      "SELECT id, login_name, data FROM nwsnotes.account_requests ORDER BY id",
    );
    this.requests = new Map(requests.map((row) => [Number(row.id), { ...row.data, id: Number(row.id), loginName: row.login_name }]));
  }

  /** What GET /api/me answers: admins are also told how many account requests are waiting. */
  me(user: User): Me {
    return { ...meOf(user), ...(user.admin && { accountsWaiting: this.requests.size }) };
  }

  /** Account requests waiting for an admin, oldest first. */
  accountRequests(): AccountRequest[] {
    return [...this.requests.values()]
      .sort((a, b) => a.id - b.id)
      .map(({ passwordHash: _hash, ...request }) => request);
  }

  /** The admins' ids, who are told about account requests. */
  adminIds(): number[] {
    return this.list().filter((user) => user.admin).map((user) => user.id);
  }

  /**
   * Someone asking for an account on the public sign-up page, with the password they chose. It waits,
   * and can't log in, until an admin confirms it.
   */
  requestAccount(raw: unknown): Promise<AccountRequest> {
    return this.enqueue(async () => {
      const body = (raw ?? {}) as { loginName?: unknown; displayName?: unknown; password?: unknown };
      const loginName = validLoginName(body.loginName);
      const displayName = validDisplayName(body.displayName);
      const password = validNewPassword(body.password, "The password");
      // A guest can ask for an account with their guest email (see "A guest becoming a full account" in Specs/teams.md).
      const existing = this.byLoginName(loginName);
      if ((existing && !isGuest(existing)) || this.requestByLoginName(loginName)) {
        throw new RequestError(400, "There's already an account, or a request for one, with that email. Try logging in instead.");
      }
      if (this.requests.size >= ACCOUNT_REQUESTS_MAX) {
        throw new RequestError(503, "Too many accounts are waiting to be confirmed just now. Please try again in a few days.");
      }
      const id = Math.max(0, ...this.requests.keys()) + 1;
      const request: StoredRequest = { id, loginName, displayName, requestedDateTime: new Date().toISOString(), passwordHash: hashPassword(password) };
      const { id: _id, loginName: _name, ...data } = request;
      await this.db.query("INSERT INTO nwsnotes.account_requests (id, login_name, data) VALUES ($1, $2, $3)", [id, loginName, JSON.stringify(data)]);
      this.requests.set(id, request);
      const { passwordHash: _hash, ...shown } = request;
      return shown;
    });
  }

  /**
   * An admin confirming a request: it becomes a user, with the password they chose and an empty notebook.
   * For a guest's email, the guest becomes that user: the same id (so their History and logins stay theirs),
   * their name and password from the request. `alsoDo` runs in the same transaction, with the user and
   * whether they were a guest (Teams makes them a member of their teams).
   */
  confirmRequest(id: number, alsoDo?: (query: Query, user: User, wasGuest: boolean) => Promise<void>): Promise<{ user: User; wasGuest: boolean }> {
    return this.enqueue(async () => {
      const request = this.requiredRequest(id);
      const existing = this.byLoginName(request.loginName);
      if (existing && isGuest(existing)) {
        const upgraded: User = { ...existing, displayName: request.displayName, passwordHash: request.passwordHash };
        delete upgraded.kind;
        await this.db.transaction(async (query) => {
          await query("UPDATE nwsnotes.users SET data = $2 WHERE id = $1", [upgraded.id, JSON.stringify(dataOf(upgraded))]);
          await markSetUp(query, upgraded.id);
          await query("DELETE FROM nwsnotes.account_requests WHERE id = $1", [id]);
          await alsoDo?.(query, upgraded, true);
        });
        this.requests.delete(id);
        this.users.set(upgraded.id, upgraded);
        if (existing.displayName !== upgraded.displayName) this.onNamesChanged?.();
        return { user: upgraded, wasGuest: true };
      }
      // Made since? (An admin may have added them by hand.)
      if (existing) throw new RequestError(400, `There's already a user with the login name "${request.loginName}".`);
      const userId = this.nextId();
      const user: User = {
        id: userId,
        loginName: request.loginName,
        displayName: request.displayName,
        initials: defaultInitials(request.loginName),
        passwordHash: request.passwordHash,
        admin: false,
        disabled: false,
        sessionVersion: FIRST_SESSION_VERSION,
        createdDateTime: new Date().toISOString(),
      };
      await this.db.transaction(async (query) => {
        await query("INSERT INTO nwsnotes.users (id, login_name, data) VALUES ($1, $2, $3)", [userId, user.loginName, JSON.stringify(dataOf(user))]);
        await markSetUp(query, userId);
        await query("DELETE FROM nwsnotes.account_requests WHERE id = $1", [id]);
        await alsoDo?.(query, user, false);
      });
      this.requests.delete(id);
      this.users.set(userId, user);
      return { user, wasGuest: false };
    });
  }

  /** An admin declining a request: it's removed, and nothing is kept. */
  declineRequest(id: number): Promise<void> {
    return this.enqueue(async () => {
      this.requiredRequest(id);
      await this.db.query("DELETE FROM nwsnotes.account_requests WHERE id = $1", [id]);
      this.requests.delete(id);
    });
  }

  private requestByLoginName(name: string): StoredRequest | undefined {
    const lower = name.trim().toLowerCase();
    return [...this.requests.values()].find((request) => request.loginName.toLowerCase() === lower);
  }

  private requiredRequest(id: number): StoredRequest {
    if (!this.ready) throw databaseUnreachable();
    const request = this.requests.get(id);
    if (!request) throw new RequestError(404, "That account request isn't waiting any more.");
    return request;
  }

  isReady(): boolean {
    return this.ready;
  }

  /** A new account's id: people and teams share the numbering. */
  private nextId(): number {
    return Math.max(0, ...this.users.keys(), ...this.teams.keys()) + 1;
  }

  /** The team with this id, if there is one. */
  teamById(id: number): Team | undefined {
    return this.teams.get(id);
  }

  /** Every team, in id order. */
  teamList(): Team[] {
    return [...this.teams.values()].sort((a, b) => a.id - b.id);
  }

  /** The person or team with this id. */
  accountById(id: number): Account | undefined {
    return this.users.get(id) ?? this.teams.get(id);
  }

  /** Every account with a notebook, people and teams, in id order (for the daily jobs). Guests have none. */
  accounts(): Account[] {
    return [...this.list().filter((user) => !isGuest(user)), ...this.teamList()].sort((a, b) => a.id - b.id);
  }

  /**
   * A guest for this email (see "Guests" in Specs/teams.md), joining with this name: a new one, or the guest
   * who had it before (their name updated). `alsoDo` runs in the same transaction (adding them to teams).
   * Refused if the email is now a person's.
   */
  joinAsGuest(loginName: string, rawName: unknown, alsoDo: (query: Query, guest: User) => Promise<void>): Promise<User> {
    return this.enqueue(async () => {
      const displayName = validDisplayName(rawName);
      const existing = this.byLoginName(loginName);
      if (existing && !isGuest(existing)) throw new RequestError(409, "There's already an nwsnotes account for that email.");
      if (existing?.disabled) throw new RequestError(403, "This account is turned off.");
      const guest: User = existing
        ? { ...existing, displayName }
        : {
            id: this.nextId(),
            kind: "guest",
            loginName: loginName.trim(),
            displayName,
            initials: defaultInitials(loginName),
            passwordHash: "",
            admin: false,
            disabled: false,
            sessionVersion: FIRST_SESSION_VERSION,
            createdDateTime: new Date().toISOString(),
          };
      await this.db.transaction(async (query) => {
        if (existing) await query("UPDATE nwsnotes.users SET data = $2 WHERE id = $1", [guest.id, JSON.stringify(dataOf(guest))]);
        // No notebook is set up: a guest has none.
        else await query("INSERT INTO nwsnotes.users (id, login_name, data) VALUES ($1, $2, $3)", [guest.id, guest.loginName, JSON.stringify(dataOf(guest))]);
        await alsoDo(query, guest);
      });
      const before = this.users.get(guest.id);
      this.users.set(guest.id, guest);
      if (before?.displayName !== guest.displayName) this.onNamesChanged?.();
      return guest;
    });
  }

  /** Logs someone out of every device (a guest leaving, or being removed from, their last team). Returns them as they now are. */
  logOutEverywhere(id: number): Promise<User> {
    return this.enqueue(async () => {
      const existing = this.required(id);
      const next = { ...existing, sessionVersion: existing.sessionVersion + 1 };
      await this.save(next);
      return next;
    });
  }

  /**
   * A new team, made by `creator`, with an empty notebook. `alsoDo` runs in the same transaction (adding
   * its first team admin). Each person can create TEAMS_CREATED_MAX teams; the site admin any number.
   */
  createTeam(creator: User, raw: unknown, alsoDo: (query: Query, team: Team) => Promise<void>): Promise<Team> {
    return this.enqueue(async () => {
      const body = (raw ?? {}) as { displayName?: unknown; initials?: unknown };
      const displayName = validTeamName(body.displayName);
      const initials = checkedInitials(body.initials, TEAM_INITIALS_RULE);
      if (!creator.admin && this.teamList().filter((team) => team.createdBy === creator.id).length >= TEAMS_CREATED_MAX) {
        throw new RequestError(409, `You've already created ${TEAMS_CREATED_MAX} teams, the most you can.`);
      }
      const id = this.nextId();
      const team: Team = { id, kind: "team", displayName, initials, createdBy: creator.id, createdDateTime: new Date().toISOString() };
      await this.db.transaction(async (query) => {
        await query("INSERT INTO nwsnotes.users (id, login_name, data) VALUES ($1, NULL, $2)", [id, JSON.stringify(teamDataOf(team))]);
        // The notebook is set up, and empty.
        await markSetUp(query, id);
        await alsoDo(query, team);
      });
      this.teams.set(id, team);
      return team;
    });
  }

  /** A team admin changing a team's name or initials, or the site admin its note limit (`limitAllowed`). */
  updateTeam(id: number, raw: unknown, limitAllowed: boolean): Promise<Team> {
    return this.enqueue(async () => {
      const existing = this.requiredTeam(id);
      const body = (raw ?? {}) as { displayName?: unknown; initials?: unknown; noteLimit?: unknown };
      if (body.noteLimit !== undefined && !limitAllowed) throw new RequestError(403, "Only the admin can change a team's note limit.");
      const next: Team = {
        ...existing,
        ...(body.displayName !== undefined && { displayName: validTeamName(body.displayName) }),
        ...(body.initials !== undefined && { initials: checkedInitials(body.initials, TEAM_INITIALS_RULE) }),
        ...(body.noteLimit !== undefined && { noteLimit: validNoteLimit(body.noteLimit) }),
      };
      await this.saveAccount(next);
      return next;
    });
  }

  /** Every user, in id order. */
  list(): User[] {
    return [...this.users.values()].sort((a, b) => a.id - b.id);
  }

  byId(id: number): User | undefined {
    return this.users.get(id);
  }

  /** The user with this login name, ignoring case. */
  byLoginName(name: string): User | undefined {
    const lower = name.trim().toLowerCase();
    return this.list().find((user) => user.loginName.toLowerCase() === lower);
  }

  /** The user whose linked phone this is (E.164). */
  byPhoneNumber(phoneNumber: string): User | undefined {
    return this.list().find((user) => user.smsPhoneNumber === phoneNumber);
  }

  /** Links a phone (E.164) to a user, taking it from anyone else it was linked to, and replacing the user's earlier one. */
  linkPhone(id: number, phoneNumber: string): Promise<User> {
    return this.enqueue(async () => {
      const user = this.required(id);
      const previous = this.byPhoneNumber(phoneNumber);
      if (previous && previous.id !== id) await this.save(withoutPhone(previous));
      const next = { ...user, smsPhoneNumber: phoneNumber, smsLinkedDateTime: new Date().toISOString() };
      await this.save(next);
      return next;
    });
  }

  /** Unlinks the user's phone, if they have one. */
  unlinkPhone(id: number): Promise<void> {
    return this.enqueue(async () => {
      const user = this.required(id);
      if (user.smsPhoneNumber !== undefined) await this.save(withoutPhone(user));
    });
  }

  /** The user this Alexa account (Alexa's `userId`) is linked to. */
  byAlexaUserId(alexaUserId: string): User | undefined {
    return this.list().find((user) => user.alexaUserId === alexaUserId);
  }

  /** Links an Alexa account to a user, taking it from anyone else it was linked to, and replacing the user's earlier one. */
  linkAlexa(id: number, alexaUserId: string): Promise<User> {
    return this.enqueue(async () => {
      const user = this.required(id);
      const previous = this.byAlexaUserId(alexaUserId);
      if (previous && previous.id !== id) await this.save(withoutAlexa(previous));
      const next = { ...user, alexaUserId, alexaLinkedDateTime: new Date().toISOString() };
      await this.save(next);
      return next;
    });
  }

  /** Unlinks the user's Alexa, if they have one. */
  unlinkAlexa(id: number): Promise<void> {
    return this.enqueue(async () => {
      const user = this.required(id);
      if (user.alexaUserId !== undefined) await this.save(withoutAlexa(user));
    });
  }

  /** Makes a new API token for the user: the token itself (shown once) and how it's listed. */
  addApiToken(id: number, rawName: unknown): Promise<CreatedApiToken> {
    return this.enqueue(async () => {
      const user = this.required(id);
      if (isGuest(user)) throw new RequestError(403, GUESTS_CANT);
      const name = readApiTokenName(rawName);
      if (!name.ok) throw new RequestError(400, name.error);
      const tokens = user.apiTokens ?? [];
      if (tokens.length >= API_TOKENS_MAX) throw new RequestError(409, `You can have at most ${API_TOKENS_MAX} tokens. Delete one you no longer use first.`);
      const token = `${API_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
      const stored: StoredApiToken = {
        id: randomBytes(6).toString("hex"),
        name: name.name,
        hash: apiTokenHash(token),
        hint: token.slice(-4),
        createdDateTime: new Date().toISOString(),
      };
      await this.save({ ...user, apiTokens: [...tokens, stored] });
      return { token, summary: apiTokenSummary(stored) };
    });
  }

  /** Deletes one of the user's API tokens: apps using it can no longer add notes. */
  deleteApiToken(id: number, tokenId: string): Promise<void> {
    return this.enqueue(async () => {
      const user = this.required(id);
      const tokens = user.apiTokens ?? [];
      if (!tokens.some((token) => token.id === tokenId)) throw new RequestError(404, "That token has already been deleted.");
      const rest = tokens.filter((token) => token.id !== tokenId);
      if (rest.length > 0) await this.save({ ...user, apiTokens: rest });
      else {
        const { apiTokens: _tokens, ...without } = user;
        await this.save(without);
      }
    });
  }

  /** The user an API token belongs to, and which of theirs it is. Undefined for a token that isn't (or is no longer) one. */
  byApiToken(token: string): { user: User; token: StoredApiToken } | undefined {
    if (!token.startsWith(API_TOKEN_PREFIX)) return undefined;
    const hash = apiTokenHash(token);
    for (const user of this.users.values()) {
      const found = user.apiTokens?.find((stored) => stored.hash === hash);
      if (found) return { user, token: found };
    }
    return undefined;
  }

  /** Notes that a token has just been used (saved at most once an hour). */
  async touchApiToken(id: number, tokenId: string): Promise<void> {
    const now = Date.now();
    const current = this.users.get(id)?.apiTokens?.find((token) => token.id === tokenId);
    if (!current || (current.lastUsedDateTime !== undefined && now - Date.parse(current.lastUsedDateTime) < TOKEN_USE_SAVED_EVERY_MS)) return;
    await this.enqueue(async () => {
      const user = this.users.get(id);
      if (!user?.apiTokens?.some((token) => token.id === tokenId)) return;
      const lastUsedDateTime = new Date(now).toISOString();
      await this.save({ ...user, apiTokens: user.apiTokens.map((token) => (token.id === tokenId ? { ...token, lastUsedDateTime } : token)) });
    });
  }

  /** Checks a login: the user, or why not. */
  checkLogin(rawName: unknown, rawPassword: unknown): User | "incorrect" | "disabled" | "waiting" {
    if (!this.ready) throw databaseUnreachable();
    if (typeof rawName !== "string" || typeof rawPassword !== "string") return "incorrect";
    const user = this.byLoginName(rawName);
    if (!user) {
      // Asked for on the sign-up page, and not confirmed yet: said only to someone who knows its password.
      const request = this.requestByLoginName(rawName);
      return request && verifyPassword(rawPassword, request.passwordHash) ? "waiting" : "incorrect";
    }
    if (!verifyPassword(rawPassword, user.passwordHash)) return "incorrect";
    return user.disabled ? "disabled" : user;
  }

  /**
   * Each user's number of notes and the space they and their History's earlier copies take in the
   * database (after its compression, which is what counts towards the free plan's limit), or just one
   * user's with `userId`.
   */
  /** The whole database's size in bytes: every table, index and the database's own overhead. */
  async databaseBytes(): Promise<number> {
    const [row] = await this.db.query<{ bytes: number }>("SELECT pg_database_size(current_database())::float8 AS bytes");
    return Number(row!.bytes);
  }

  async noteStats(userId?: number): Promise<Map<number, NoteCounts>> {
    const user = [userId ?? null];
    const [notes, history] = await Promise.all([
      // Stylus notes as isStylusNote() has them: a handwritten title or handwritten details.
      this.db.query<{ user_id: number; count: number; bytes: number; stylus: number }>(
        `SELECT user_id, count(*)::int AS count, coalesce(sum(pg_column_size(data)), 0)::float8 AS bytes,
                count(*) FILTER (WHERE data ? 'titleImage' OR data ? 'detailsImage')::int AS stylus
         FROM nwsnotes.notes WHERE $1::int IS NULL OR user_id = $1::int GROUP BY user_id`,
        user,
      ),
      // The History's "before" copies (empty for a change that created an item).
      this.db.query<{ user_id: number; bytes: number }>(
        `SELECT c.user_id, coalesce(sum(pg_column_size(i."before")), 0)::float8 AS bytes
         FROM nwsnotes.changes c JOIN nwsnotes.change_items i ON i.change_id = c.id
         WHERE $1::int IS NULL OR c.user_id = $1::int GROUP BY c.user_id`,
        user,
      ),
    ]);
    const stats = new Map<number, NoteCounts>();
    for (const row of notes) {
      stats.set(Number(row.user_id), { ...NO_NOTES, noteCount: Number(row.count), noteBytes: Number(row.bytes), stylusNoteCount: Number(row.stylus) });
    }
    // A user may have History but no notes left (after emptying the Bin, say).
    for (const row of history) {
      const id = Number(row.user_id);
      stats.set(id, { ...(stats.get(id) ?? NO_NOTES), historyBytes: Number(row.bytes) });
    }
    return stats;
  }

  /**
   * Each user's number of changes since `since`, from their History. Its oldest changes are dropped once it
   * has HISTORY_MAX_CHANGES, so when it's full and the oldest kept is since then, some may be gone: `more`.
   */
  async recentChanges(since: Date): Promise<Map<number, { count: number; more: boolean }>> {
    const rows = await this.db.query<{ user_id: number; recent: number; total: number; oldest: Date | string }>(
      `SELECT user_id, count(*) FILTER (WHERE time >= $1)::int AS recent, count(*)::int AS total, min(time) AS oldest
       FROM nwsnotes.changes GROUP BY user_id`,
      [since.toISOString()],
    );
    return new Map(
      rows.map((row) => [
        Number(row.user_id),
        { count: Number(row.recent), more: Number(row.total) >= HISTORY_MAX_CHANGES && new Date(row.oldest) >= since },
      ]),
    );
  }

  /** The users page's list, with each user's number of notes and their size, and their changes since `changesSince`. */
  async summaries(changesSince: Date): Promise<UserSummary[]> {
    const [stats, changes] = await Promise.all([this.noteStats(), this.recentChanges(changesSince)]);
    return this.list().map((user) => ({
      ...this.summary(user, stats.get(user.id)),
      recentChanges: changes.get(user.id) ?? { count: 0, more: false },
    }));
  }

  summary(user: User, counts: NoteCounts = NO_NOTES): UserSummary {
    return {
      ...meOf(user),
      disabled: user.disabled,
      createdDateTime: user.createdDateTime,
      ...(user.lastLoginDateTime !== undefined && { lastLoginDateTime: user.lastLoginDateTime }),
      ...noteStatsOf(user, counts),
      smsLinked: user.smsPhoneNumber !== undefined,
      smsConfirmations: user.smsConfirmations === true,
      alexaLinked: user.alexaUserId !== undefined,
    };
  }

  /** Adds a user with a generated password. Their notebook starts empty. */
  create(raw: unknown): Promise<{ user: User; password: string }> {
    return this.enqueue(async () => {
      const body = (raw ?? {}) as { loginName?: unknown; displayName?: unknown };
      const loginName = this.unusedLoginName(body.loginName);
      const displayName = validDisplayName(body.displayName);
      const password = generatePassword();
      const id = this.nextId();
      const user: User = {
        id,
        loginName,
        displayName,
        initials: defaultInitials(loginName),
        passwordHash: hashPassword(password),
        admin: false,
        disabled: false,
        sessionVersion: FIRST_SESSION_VERSION,
        createdDateTime: new Date().toISOString(),
      };
      await this.db.transaction(async (query) => {
        await query("INSERT INTO nwsnotes.users (id, login_name, data) VALUES ($1, $2, $3)", [id, loginName, JSON.stringify(dataOf(user))]);
        // The notebook is set up, and empty.
        await markSetUp(query, id);
      });
      this.users.set(id, user);
      return { user, password };
    });
  }

  /**
   * The users page's Edit, Turn off and Turn on. Turning off raises the session version, so the user is
   * logged out everywhere. Returns the user, and whether their logins stopped working.
   */
  update(id: number, raw: unknown): Promise<{ user: User; loggedOut: boolean }> {
    return this.enqueue(async () => {
      const existing = this.required(id);
      const body = (raw ?? {}) as { loginName?: unknown; displayName?: unknown; disabled?: unknown; noteLimit?: unknown; smsConfirmations?: unknown };
      const next: User = { ...existing };
      // A name made before login names had to be email addresses can be kept as it is, so the rest can still be edited.
      const unchanged = typeof body.loginName === "string" && body.loginName.trim() === existing.loginName;
      // A guest has only a name to edit (and can be turned off or on): see "Guests" in Specs/teams.md.
      if (isGuest(existing) && ((body.loginName !== undefined && !unchanged) || body.noteLimit !== undefined || body.smsConfirmations !== undefined)) {
        throw new RequestError(400, "Only a guest's name can be changed.");
      }
      if (body.loginName !== undefined && !unchanged) next.loginName = this.unusedLoginName(body.loginName, id);
      if (body.displayName !== undefined) next.displayName = validDisplayName(body.displayName);
      if (body.noteLimit !== undefined) next.noteLimit = validNoteLimit(body.noteLimit);
      if (body.smsConfirmations !== undefined) {
        if (typeof body.smsConfirmations !== "boolean") throw new RequestError(400, '"smsConfirmations" must be true or false.');
        if (body.smsConfirmations) next.smsConfirmations = true;
        else delete next.smsConfirmations;
      }
      let loggedOut = false;
      if (body.disabled !== undefined) {
        if (typeof body.disabled !== "boolean") throw new RequestError(400, '"disabled" must be true or false.');
        if (body.disabled && existing.admin) throw new RequestError(400, "The admin's account can't be turned off.");
        if (body.disabled && !existing.disabled) {
          next.sessionVersion = existing.sessionVersion + 1;
          loggedOut = true;
        }
        next.disabled = body.disabled;
      }
      await this.save(next);
      return { user: next, loggedOut };
    });
  }

  /** Gives a user a new generated password and logs them out everywhere. */
  resetPassword(id: number): Promise<string> {
    return this.enqueue(async () => {
      const existing = this.required(id);
      if (isGuest(existing)) throw new RequestError(400, "Guests have no password: they log in with an emailed link.");
      const password = generatePassword();
      await this.save({ ...existing, passwordHash: hashPassword(password), sessionVersion: existing.sessionVersion + 1 });
      return password;
    });
  }

  /** A person changing their own password: their other logins stop working. Returns the user as it now is. */
  changeOwnPassword(id: number, raw: unknown): Promise<User> {
    return this.enqueue(async () => {
      const existing = this.required(id);
      const { currentPassword, newPassword } = (raw ?? {}) as { currentPassword?: unknown; newPassword?: unknown };
      if (typeof currentPassword !== "string" || !verifyPassword(currentPassword, existing.passwordHash)) {
        throw new RequestError(400, "The current password isn't right.");
      }
      const next = { ...existing, passwordHash: hashPassword(validNewPassword(newPassword, "The new password")), sessionVersion: existing.sessionVersion + 1 };
      await this.save(next);
      return next;
    });
  }

  /** A person changing their own display name or initials (only the parts given). Returns the user as it now is. */
  changeOwnAccount(id: number, raw: unknown): Promise<User> {
    return this.enqueue(async () => {
      const existing = this.required(id);
      const body = (raw ?? {}) as { displayName?: unknown; initials?: unknown };
      if (body.displayName === undefined && body.initials === undefined) throw new RequestError(400, 'Give "displayName", "initials" or both.');
      if (isGuest(existing) && body.initials !== undefined) throw new RequestError(403, GUESTS_CANT);
      const next = { ...existing };
      if (body.displayName !== undefined) next.displayName = validDisplayName(body.displayName);
      if (body.initials !== undefined) next.initials = checkedInitials(body.initials);
      await this.save(next);
      return next;
    });
  }

  /** Settings: how many days the person's own notes stay in the Bin before they're deleted. */
  changeOwnBinDays(id: number, raw: unknown): Promise<Account> {
    return this.enqueue(async () => {
      const existing = this.requiredAccount(id);
      const binDays = validBinDays((raw as { binDays?: unknown } | undefined)?.binDays);
      if (binDays === undefined) throw new RequestError(400, BIN_DAYS_RULE);
      const next = { ...existing, binDays };
      await this.saveAccount(next);
      return next;
    });
  }

  /** Settings: how many days the person's own new notes stay New before they become Active. */
  changeOwnNewDays(id: number, raw: unknown): Promise<Account> {
    return this.enqueue(async () => {
      const existing = this.requiredAccount(id);
      const newDays = validNewDays((raw as { newDays?: unknown } | undefined)?.newDays);
      if (newDays === undefined) throw new RequestError(400, NEW_DAYS_RULE);
      const next = { ...existing, newDays };
      await this.saveAccount(next);
      return next;
    });
  }

  /** Settings: how many hours back the person's "Created recently" and "Modified recently" filters look. */
  changeOwnRecentHours(id: number, raw: unknown): Promise<Account> {
    return this.enqueue(async () => {
      const existing = this.requiredAccount(id);
      const recentHours = validRecentHours((raw as { recentHours?: unknown } | undefined)?.recentHours);
      if (recentHours === undefined) throw new RequestError(400, RECENT_HOURS_RULE);
      const next = { ...existing, recentHours };
      await this.saveAccount(next);
      return next;
    });
  }

  /**
   * A person asking to change their own login email: checks their current password and the new email
   * (an email address, not their current one, and not anyone else's or a waiting request's), and returns
   * it. Nothing changes until the link emailed to it is opened (changeLoginNameByLink).
   */
  checkOwnEmailChange(id: number, raw: unknown): string {
    const existing = this.required(id);
    const { loginName, currentPassword } = (raw ?? {}) as { loginName?: unknown; currentPassword?: unknown };
    if (typeof currentPassword !== "string" || !verifyPassword(currentPassword, existing.passwordHash)) {
      throw new RequestError(400, "The current password isn't right.");
    }
    const name = validLoginName(loginName);
    if (name === existing.loginName) throw new RequestError(400, "That's already your email.");
    this.checkEmailFree(name, id);
    return name;
  }

  /**
   * Changing the login email with an emailed link (already checked with readEmailChangeToken, whose user
   * this is). The login name and password hash are checked again here, in the queue, so the same link can't
   * be used twice even by two at once, and the new email is checked again in case someone has taken it
   * since. Logins keep working: sessions don't depend on the login name. Returns the user before and after.
   */
  changeLoginNameByLink(checked: User, newLoginName: string): Promise<{ before: User; after: User }> {
    return this.enqueue(async () => {
      const existing = this.users.get(checked.id);
      if (!existing || existing.disabled || existing.loginName !== checked.loginName || existing.passwordHash !== checked.passwordHash) {
        throw new RequestError(400, EMAIL_LINK_NOT_WORKING);
      }
      this.checkEmailFree(newLoginName, existing.id);
      const after = { ...existing, loginName: newLoginName };
      await this.save(after);
      return { before: existing, after };
    });
  }

  /** Refuses an email that's another user's, or a waiting account request's, ignoring case. */
  private checkEmailFree(name: string, ownId: number): void {
    const other = this.byLoginName(name);
    if ((other && other.id !== ownId) || this.requestByLoginName(name)) {
      throw new RequestError(400, "There's already an account, or a request for one, with that email.");
    }
  }

  /**
   * Choosing a new password with an emailed link (already checked with readPasswordResetToken, whose user
   * this is): logs them out everywhere. The password hash is checked again here, in the queue, so the same
   * link can't be used twice even by two saves at once. Returns the user as it now is.
   */
  resetPasswordByLink(checked: User, raw: unknown): Promise<User> {
    return this.enqueue(async () => {
      const existing = this.users.get(checked.id);
      if (!existing || existing.disabled || existing.passwordHash !== checked.passwordHash) {
        throw new RequestError(400, PASSWORD_LINK_NOT_WORKING);
      }
      const next = { ...existing, passwordHash: hashPassword(validNewPassword(raw, "The new password")), sessionVersion: existing.sessionVersion + 1 };
      await this.save(next);
      return next;
    });
  }

  /** Notes when a user last logged in (shown on the users page). */
  recordLogin(id: number): Promise<void> {
    return this.enqueue(async () => {
      const existing = this.required(id);
      await this.save({ ...existing, lastLoginDateTime: new Date().toISOString() });
    });
  }

  /**
   * End-to-end tests only: removes every user but user 1 (returning their ids, whose notebooks the caller
   * deletes) and puts user 1 back as it started, with the given password.
   */
  resetForTests(adminLoginName: string, passwordHash: string): Promise<number[]> {
    return this.enqueue(async () => {
      const others = this.list().filter((user) => user.id !== ADMIN_ID).map((user) => user.id);
      await this.db.query("DELETE FROM nwsnotes.users WHERE id <> $1", [ADMIN_ID]);
      await this.db.query("DELETE FROM nwsnotes.account_requests");
      this.requests.clear();
      for (const id of others) this.users.delete(id);
      this.onNamesChanged?.();
      others.push(...this.teams.keys());
      this.teams.clear();
      await this.db.query("DELETE FROM nwsnotes.team_members");
      await this.db.query("DELETE FROM nwsnotes.guest_invites");
      const admin = this.required(ADMIN_ID);
      const { noteLimit: _limit, binDays: _binDays, newDays: _newDays, recentHours: _recentHours, smsConfirmations: _confirmations, apiTokens: _tokens, ...asStarted } = withoutAlexa(withoutPhone(admin));
      await this.save({
        ...asStarted,
        loginName: adminLoginName,
        displayName: "Admin",
        initials: defaultInitials(adminLoginName),
        passwordHash,
        disabled: false,
        sessionVersion: FIRST_SESSION_VERSION,
      });
      return others;
    });
  }

  /** End-to-end tests only: the old single password, which the next start (with no users yet) gives user 1. */
  private required(id: number): User {
    if (!this.ready) throw databaseUnreachable();
    const user = this.users.get(id);
    if (!user) throw new RequestError(404, `There is no user with id ${id}.`);
    return user;
  }

  private unusedLoginName(raw: unknown, ownId?: number): string {
    const name = validLoginName(raw);
    const other = this.byLoginName(name);
    if (other && other.id !== ownId) throw new RequestError(400, `The login name "${name}" is already used.`);
    if (this.requestByLoginName(name)) {
      throw new RequestError(400, `"${name}" has asked for an account, which is waiting to be confirmed: confirm or decline it above instead.`);
    }
    return name;
  }

  private requiredTeam(id: number): Team {
    if (!this.ready) throw databaseUnreachable();
    const team = this.teams.get(id);
    if (!team) throw new RequestError(404, "There's no such team.");
    return team;
  }

  private requiredAccount(id: number): Account {
    if (!this.ready) throw databaseUnreachable();
    const account = this.accountById(id);
    if (!account) throw new RequestError(404, `There is no user with id ${id}.`);
    return account;
  }

  private async saveAccount(account: Account): Promise<void> {
    if (!isTeam(account)) return this.save(account);
    await this.db.query("UPDATE nwsnotes.users SET data = $2 WHERE id = $1", [account.id, JSON.stringify(teamDataOf(account))]);
    const before = this.teams.get(account.id);
    this.teams.set(account.id, account);
    if (before?.displayName !== account.displayName) this.onNamesChanged?.();
  }

  private async save(user: User): Promise<void> {
    await this.db.query("UPDATE nwsnotes.users SET login_name = $2, data = $3 WHERE id = $1", [user.id, user.loginName, JSON.stringify(dataOf(user))]);
    const before = this.users.get(user.id);
    this.users.set(user.id, user);
    if (before?.displayName !== user.displayName) this.onNamesChanged?.();
  }

  private enqueue<T>(change: () => Promise<T>): Promise<T> {
    if (!this.ready) return Promise.reject(databaseUnreachable());
    const result = this.queue.then(change);
    this.queue = result.catch(() => undefined);
    return result;
  }
}

function withoutPhone(user: User): User {
  const { smsPhoneNumber: _phone, smsLinkedDateTime: _linked, ...rest } = user;
  return rest;
}

function withoutAlexa(user: User): User {
  const { alexaUserId: _alexa, alexaLinkedDateTime: _linked, ...rest } = user;
  return rest;
}

function teamDataOf(team: Team): Omit<Team, "id"> {
  const { id: _id, ...data } = team;
  return data;
}

function validNoteLimit(limit: unknown): number {
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > NOTE_LIMIT_MAX) {
    throw new RequestError(400, `The note limit must be a whole number from 1 to ${NOTE_LIMIT_MAX.toLocaleString("en-GB")}.`);
  }
  return limit;
}

function validTeamName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (name.length < 1 || name.length > DISPLAY_NAME_MAX_LENGTH) throw new RequestError(400, `A team's name must be 1 to ${DISPLAY_NAME_MAX_LENGTH} characters.`);
  return name;
}

function dataOf(user: User): UserData {
  const { id: _id, loginName: _loginName, ...data } = user;
  return data;
}
