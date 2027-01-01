import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import express, { type Request, type RequestHandler, type Response } from "express";
import {
  GUEST_INVITE_DAYS,
  GUEST_INVITE_NOT_WORKING,
  GUEST_INVITES_A_DAY,
  GUEST_LIMIT,
  GUEST_RESEND_MINUTES,
  JOIN_PATH,
  NO_ACCOUNT_FOR_EMAIL,
  isValidLoginName,
  type GuestInviteLink,
  type GuestJoinResult,
  type MyTeam,
  type TeamGuest,
  type TeamMember,
  type TeamRole,
  type TeamSummary,
} from "@nwsnotes/shared";
import { guestInviteEmail, teamAddedEmail, teamLeftEmail } from "./accountEmail.js";
import { userOf } from "./auth.js";
import { databaseUnreachable, type Db, type Query } from "./db.js";
import type { Mailer } from "./email.js";
import { RequestError } from "./errors.js";
import type { LiveUpdates } from "./live.js";
import type { LogIn } from "./loginLinks.js";
import { GUESTS_CANT, binDaysOf, isGuest, newDaysOf, noteLimitOf, recentHoursOf, type Team, type User, type Users } from "./users.js";

/**
 * What someone may do in a team's notebook (see Specs/teams.md): a team admin everything; a member, or a
 * guest, the notes, but not the team's Settings; the site admin, when not in the team, its Settings and
 * members but not its notes.
 */
export type TeamAccess = "teamAdmin" | "member" | "guest" | "siteAdmin";

interface MemberRow {
  teamId: number;
  userId: number;
  role: TeamRole;
  addedDateTime: string;
}

/** An invite to join a team as a guest, until it's used, removed or sent again (see "Guests" in Specs/teams.md). */
interface InviteRow {
  id: number;
  teamId: number;
  loginName: string;
  /** Who sent it (a person's id). */
  invitedBy: number;
  invitedDateTime: string;
  /** When it was last sent: its link works for GUEST_INVITE_DAYS from then. */
  sentDateTime: string;
  /** Replaced each time it's sent, so only the newest link works. */
  nonce: string;
}

/** The site's own address, ending in "/", for links in emails. */
type SiteAddress = (req: Pick<Request, "protocol" | "get">) => string;

const NOT_A_TEAM = "There's no such team.";
export const TEAM_ADMINS_ONLY = "Only the team's admins can change this.";
const LAST_TEAM_ADMIN = "A team must have at least one team admin.";
const GUESTS_CANT_BE_TEAM_ADMINS = "Only people with an nwsnotes account can be team admins.";
const TOO_MANY_GUESTS = `A team can have at most ${GUEST_LIMIT} guests.`;
const DAY_MS = 24 * 60 * 60 * 1000;
const INVITE_MS = GUEST_INVITE_DAYS * DAY_MS;
const RESEND_MS = GUEST_RESEND_MINUTES * 60 * 1000;

function validRole(raw: unknown): "admin" | "member" {
  if (raw !== "admin" && raw !== "member") throw new RequestError(400, 'The role must be "admin" or "member".');
  return raw;
}

function same(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Who is in each team, and as what, and the invites waiting for guests, kept in memory and saved to the
 * `team_members` and `guest_invites` tables. The teams themselves are rows in `users` (see Users). Changes
 * run one at a time, so the rules that a team always has a team admin, and at most GUEST_LIMIT guests,
 * can't be broken by two at once.
 */
export class Teams {
  private rows: MemberRow[] = [];
  private invites: InviteRow[] = [];
  private loading?: Promise<void>;
  private queue: Promise<unknown> = Promise.resolve();
  /** When each person sent invite emails in the last day, by user id. In memory only, so a restart forgets them. */
  private invitesSent = new Map<number, number[]>();

  constructor(
    private readonly db: Db,
    private readonly users: Users,
    private readonly live: LiveUpdates,
    private readonly mailer: Mailer | undefined,
    private readonly siteAddress: SiteAddress,
    /** Signs invite links. */
    private readonly secret: string,
  ) {}

  /** Loads the members and invites the first time they're needed (and again after a failure). */
  private ensureLoaded(): Promise<void> {
    if (!this.users.isReady()) return Promise.reject(databaseUnreachable());
    this.loading ??= Promise.all([
      this.db.query<{ team_id: number; user_id: number; role: TeamRole; added_date_time: string }>(
        "SELECT team_id, user_id, role, added_date_time FROM nwsnotes.team_members ORDER BY team_id, user_id",
      ),
      this.db.query<{ id: number; team_id: number; login_name: string; data: Omit<InviteRow, "id" | "teamId" | "loginName"> }>(
        "SELECT id, team_id, login_name, data FROM nwsnotes.guest_invites ORDER BY id",
      ),
    ]).then(([rows, invites]) => {
      this.rows = rows.map((row) => ({ teamId: Number(row.team_id), userId: Number(row.user_id), role: row.role, addedDateTime: row.added_date_time }));
      this.invites = invites.map((row) => ({ ...row.data, id: Number(row.id), teamId: Number(row.team_id), loginName: row.login_name }));
    });
    this.loading.catch(() => (this.loading = undefined));
    return this.loading;
  }

  private enqueue<T>(change: () => Promise<T>): Promise<T> {
    const result = this.queue.then(async () => {
      await this.ensureLoaded();
      return change();
    });
    this.queue = result.catch(() => undefined);
    return result;
  }

  private roleOf(teamId: number, userId: number): TeamRole | undefined {
    return this.rows.find((row) => row.teamId === teamId && row.userId === userId)?.role;
  }

  /** What this person may do in this team, or undefined if nothing (not a team, or they're not in it and aren't the site admin). */
  async access(person: User, teamId: number): Promise<TeamAccess | undefined> {
    if (!this.users.teamById(teamId)) return undefined;
    await this.ensureLoaded();
    const role = this.roleOf(teamId, person.id);
    if (role) return role === "admin" ? "teamAdmin" : role;
    return person.admin ? "siteAdmin" : undefined;
  }

  /** The ids of everyone in a team. */
  async memberIds(teamId: number): Promise<number[]> {
    await this.ensureLoaded();
    return this.rows.filter((row) => row.teamId === teamId).map((row) => row.userId);
  }

  /** Whether someone is in any team (a guest in none can't log in). */
  async isInAnyTeam(userId: number): Promise<boolean> {
    await this.ensureLoaded();
    return this.rows.some((row) => row.userId === userId);
  }

  /** The teams someone is in, by name (for GET /api/me). */
  async teamsOf(userId: number): Promise<MyTeam[]> {
    await this.ensureLoaded();
    return this.rows
      .filter((row) => row.userId === userId)
      .flatMap((row) => {
        const team = this.users.teamById(row.teamId);
        return team
          ? [{ id: team.id, displayName: team.displayName, initials: team.initials, role: row.role, binDays: binDaysOf(team), newDays: newDaysOf(team), recentHours: recentHoursOf(team) }]
          : [];
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName) || a.id - b.id);
  }

  /** The guests and invites counted towards a team's GUEST_LIMIT. */
  private guestCount(teamId: number): number {
    return this.rows.filter((row) => row.teamId === teamId && row.role === "guest").length + this.invites.filter((invite) => invite.teamId === teamId).length;
  }

  private ranOut(invite: InviteRow, now = Date.now()): boolean {
    return Date.parse(invite.sentDateTime) + INVITE_MS <= now;
  }

  private summary(team: Team, asker: User): TeamSummary {
    const role = this.roleOf(team.id, asker.id);
    const inTeam = this.rows.filter((row) => row.teamId === team.id);
    const members: TeamMember[] = inTeam
      .filter((row) => row.role !== "guest")
      .flatMap((row) => {
        const user = this.users.byId(row.userId);
        return user ? [{ userId: user.id, displayName: user.displayName, loginName: user.loginName, role: row.role }] : [];
      })
      .sort((a, b) => (a.role === b.role ? a.displayName.localeCompare(b.displayName) || a.userId - b.userId : a.role === "admin" ? -1 : 1));
    const joined: TeamGuest[] = inTeam
      .filter((row) => row.role === "guest")
      .flatMap((row) => {
        const user = this.users.byId(row.userId);
        return user ? [{ state: "joined" as const, userId: user.id, displayName: user.displayName, loginName: user.loginName }] : [];
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName) || a.userId - b.userId);
    // Invites are for the people who can change who is in the team.
    const manages = role === "admin" || (!role && asker.admin);
    const invites: TeamGuest[] = manages
      ? this.invites
          .filter((invite) => invite.teamId === team.id)
          .sort((a, b) => b.sentDateTime.localeCompare(a.sentDateTime) || b.id - a.id)
          .map((invite) => ({ state: this.ranOut(invite) ? "ranOut" : "invited", inviteId: invite.id, loginName: invite.loginName, sentDateTime: invite.sentDateTime }))
      : [];
    return {
      id: team.id,
      displayName: team.displayName,
      initials: team.initials,
      ...(role && { role }),
      members,
      guests: [...joined, ...invites],
      guestLimit: GUEST_LIMIT,
      noteLimit: noteLimitOf(team),
      binDays: binDaysOf(team),
      newDays: newDaysOf(team),
      recentHours: recentHoursOf(team),
    };
  }

  /** The teams someone is in, or with `all` every team (the site admin only), by name. */
  async list(asker: User, all: boolean): Promise<TeamSummary[]> {
    if (all && !asker.admin) throw new RequestError(403, "Only the admin can see every team.");
    await this.ensureLoaded();
    return this.users
      .teamList()
      .filter((team) => all || this.roleOf(team.id, asker.id) !== undefined)
      .map((team) => this.summary(team, asker))
      .sort((a, b) => a.displayName.localeCompare(b.displayName) || a.id - b.id);
  }

  /** The team, if the asker can change it: one of its team admins, or the site admin. Otherwise 404 (not theirs to know about) or 403 (a member or guest). */
  private manageable(asker: User, teamId: number): Team {
    const team = this.users.teamById(teamId);
    const role = team && this.roleOf(teamId, asker.id);
    if (!team || (!role && !asker.admin)) throw new RequestError(404, NOT_A_TEAM);
    if (role && role !== "admin") throw new RequestError(403, TEAM_ADMINS_ONLY);
    return team;
  }

  private teamAdminCount(teamId: number): number {
    return this.rows.filter((row) => row.teamId === teamId && row.role === "admin").length;
  }

  /** A new team, with its creator as its team admin. */
  async create(creator: User, raw: unknown): Promise<TeamSummary> {
    if (isGuest(creator)) throw new RequestError(403, GUESTS_CANT);
    return this.enqueue(async () => {
      const addedDateTime = new Date().toISOString();
      const team = await this.users.createTeam(creator, raw, async (query: Query, made) => {
        await query("INSERT INTO nwsnotes.team_members (team_id, user_id, role, added_date_time) VALUES ($1, $2, 'admin', $3)", [made.id, creator.id, addedDateTime]);
      });
      this.rows.push({ teamId: team.id, userId: creator.id, role: "admin", addedDateTime });
      return this.summary(team, creator);
    });
  }

  /** Changes a team's name or initials (its team admins, or the site admin), or its note limit (the site admin). */
  async update(asker: User, teamId: number, raw: unknown): Promise<TeamSummary> {
    return this.enqueue(async () => {
      this.manageable(asker, teamId);
      const team = await this.users.updateTeam(teamId, raw, asker.admin);
      return this.summary(team, asker);
    });
  }

  /**
   * Adds someone by their login email: a person with an account, as the role asked for; or a guest who is
   * already in another team, as a guest. An email with no account (or a guest's in no team) is answered 409,
   * with `guestInvite: true`, so the page can ask before inviting them as a guest. Returns the team, who was
   * added, and as what.
   */
  async add(asker: User, teamId: number, raw: unknown): Promise<{ team: Team; added: User; role: TeamRole; summary: TeamSummary }> {
    return this.enqueue(async () => {
      const team = this.manageable(asker, teamId);
      const body = (raw ?? {}) as { loginName?: unknown; role?: unknown };
      const asked = validRole(body.role);
      const loginName = typeof body.loginName === "string" ? body.loginName.trim() : "";
      if (!isValidLoginName(loginName)) throw new RequestError(400, "Please enter their email address, e.g. pat@example.com.");
      const added = this.users.byLoginName(loginName);
      if (added && this.roleOf(teamId, added.id)) throw new RequestError(400, `${added.displayName} is already in this team.`);
      const guestElsewhere = added && isGuest(added) && this.rows.some((row) => row.userId === added.id);
      if (!added || (isGuest(added) && !guestElsewhere)) {
        if (asked === "admin") throw new RequestError(400, GUESTS_CANT_BE_TEAM_ADMINS);
        throw new RequestError(409, NO_ACCOUNT_FOR_EMAIL, { guestInvite: true });
      }
      if (isGuest(added) && asked === "admin") throw new RequestError(400, GUESTS_CANT_BE_TEAM_ADMINS);
      const role: TeamRole = isGuest(added) ? "guest" : asked;
      if (role === "guest" && this.guestCount(teamId) >= GUEST_LIMIT) throw new RequestError(409, TOO_MANY_GUESTS);
      const addedDateTime = new Date().toISOString();
      await this.db.query("INSERT INTO nwsnotes.team_members (team_id, user_id, role, added_date_time) VALUES ($1, $2, $3, $4)", [teamId, added.id, role, addedDateTime]);
      this.rows.push({ teamId, userId: added.id, role, addedDateTime });
      return { team, added, role, summary: this.summary(team, asker) };
    });
  }

  /** Makes someone in a team a team admin or a member. A team's last team admin can't become a member, and a guest can't be given a role. */
  async setRole(asker: User, teamId: number, userId: number, raw: unknown): Promise<TeamSummary> {
    return this.enqueue(async () => {
      const team = this.manageable(asker, teamId);
      const role = validRole((raw as { role?: unknown } | undefined)?.role);
      const row = this.rows.find((r) => r.teamId === teamId && r.userId === userId);
      if (!row) throw new RequestError(404, "That person isn't in this team.");
      if (row.role === "guest") throw new RequestError(400, "A guest can't be given a role. They need an nwsnotes account first.");
      if (row.role === "admin" && role === "member" && this.teamAdminCount(teamId) === 1) throw new RequestError(400, LAST_TEAM_ADMIN);
      if (row.role !== role) {
        await this.db.query("UPDATE nwsnotes.team_members SET role = $3 WHERE team_id = $1 AND user_id = $2", [teamId, userId, role]);
        row.role = role;
      }
      return this.summary(team, asker);
    });
  }

  /**
   * Takes someone out of a team: a team admin (or the site admin) removing anyone, or anyone leaving.
   * A team's last team admin can't go. A guest taken out of their last team is logged out everywhere.
   * Returns whether they left (rather than being removed), the team, and whether they were logged out.
   */
  async remove(asker: User, teamId: number, userId: number): Promise<{ team: Team; left: boolean; loggedOut: boolean }> {
    return this.enqueue(async () => {
      const leaving = asker.id === userId;
      const team = leaving ? this.users.teamById(teamId) : this.manageable(asker, teamId);
      const row = team && this.rows.find((r) => r.teamId === teamId && r.userId === userId);
      if (!team || (leaving && !row)) throw new RequestError(404, NOT_A_TEAM);
      if (!row) throw new RequestError(404, "That person isn't in this team.");
      if (row.role === "admin" && this.teamAdminCount(teamId) === 1) throw new RequestError(400, LAST_TEAM_ADMIN);
      await this.db.query("DELETE FROM nwsnotes.team_members WHERE team_id = $1 AND user_id = $2", [teamId, userId]);
      this.rows = this.rows.filter((r) => r !== row);
      const lastTeam = row.role === "guest" && !this.rows.some((r) => r.userId === userId);
      if (lastTeam) await this.users.logOutEverywhere(userId);
      return { team, left: leaving, loggedOut: lastTeam };
    });
  }

  // --- Guests' invites (see "Guests" in Specs/teams.md) ----------------------

  /** Refuses another invite email from this person if they've sent GUEST_INVITES_A_DAY today (the site admin has no limit). */
  private checkDailyLimit(asker: User): number[] {
    const now = Date.now();
    const sent = (this.invitesSent.get(asker.id) ?? []).filter((time) => now - time < DAY_MS);
    this.invitesSent.set(asker.id, sent);
    if (!asker.admin && sent.length >= GUEST_INVITES_A_DAY) throw new RequestError(429, "You've sent a lot of invites today. Please try again tomorrow.");
    return sent;
  }

  private inviteToken(invite: Pick<InviteRow, "id" | "nonce" | "teamId" | "loginName">): string {
    const signature = createHmac("sha256", this.secret).update(`guest-invite.${invite.id}.${invite.nonce}.${invite.teamId}.${invite.loginName}`).digest("base64url");
    return `${invite.id}.${invite.nonce}.${signature}`;
  }

  /** Emails an invite's link. Throws if it couldn't be sent (503 without email, 502 if Brevo refuses), so nothing is saved. */
  private async emailInvite(req: Request, inviter: User, team: Team, invite: Pick<InviteRow, "id" | "nonce" | "teamId" | "loginName">): Promise<void> {
    if (!this.mailer?.enabled) throw new RequestError(503, "Guests can't be invited just now, because email isn't working.");
    const link = `${this.siteAddress(req)}${JOIN_PATH.slice(1)}#${this.inviteToken(invite)}`;
    try {
      await this.mailer.send(guestInviteEmail(invite.loginName, { name: inviter.displayName, email: inviter.loginName }, team.displayName, link, GUEST_INVITE_DAYS));
    } catch (error) {
      console.error(`Couldn't email an invite to team ${team.id}:`, error);
      throw new RequestError(502, "The invite couldn't be emailed just now. Please try again later.");
    }
    console.log(`Emailed invite ${invite.id} to join team ${team.id} as a guest.`);
  }

  private async saveInvite(invite: InviteRow, isNew: boolean): Promise<void> {
    const { id, teamId, loginName, ...data } = invite;
    if (isNew) await this.db.query("INSERT INTO nwsnotes.guest_invites (id, team_id, login_name, data) VALUES ($1, $2, $3, $4)", [id, teamId, loginName, JSON.stringify(data)]);
    else await this.db.query("UPDATE nwsnotes.guest_invites SET data = $2 WHERE id = $1", [id, JSON.stringify(data)]);
  }

  /** A team admin (or the site admin) inviting someone without an account to join as a guest. The email is sent before it's saved. */
  async invite(req: Request, asker: User, teamId: number, raw: unknown): Promise<TeamSummary> {
    return this.enqueue(async () => {
      const team = this.manageable(asker, teamId);
      const rawName = (raw as { loginName?: unknown } | undefined)?.loginName;
      const loginName = typeof rawName === "string" ? rawName.trim() : "";
      if (!isValidLoginName(loginName)) throw new RequestError(400, "Please enter their email address, e.g. pat@example.com.");
      const existing = this.users.byLoginName(loginName);
      if (existing && !isGuest(existing)) throw new RequestError(400, "There's already an nwsnotes account for that email: add them as a member instead.");
      if (existing && this.roleOf(teamId, existing.id)) throw new RequestError(400, `${existing.displayName} is already in this team.`);
      if (existing && this.rows.some((row) => row.userId === existing.id)) throw new RequestError(400, "They're already a guest in another team: add them with Add instead.");
      const lower = loginName.toLowerCase();
      if (this.invites.some((invite) => invite.teamId === teamId && invite.loginName.toLowerCase() === lower)) {
        throw new RequestError(400, `${loginName} has already been invited. You can send the invite again from the list of guests.`);
      }
      if (this.guestCount(teamId) >= GUEST_LIMIT) throw new RequestError(409, TOO_MANY_GUESTS);
      const sent = this.checkDailyLimit(asker);
      const now = new Date().toISOString();
      const invite: InviteRow = {
        // A removed invite's number can come back, but its old link can't work again: the new invite's nonce differs.
        id: Math.max(0, ...this.invites.map((row) => row.id)) + 1,
        teamId,
        loginName,
        invitedBy: asker.id,
        invitedDateTime: now,
        sentDateTime: now,
        nonce: randomBytes(12).toString("base64url"),
      };
      await this.emailInvite(req, asker, team, invite);
      sent.push(Date.now());
      await this.saveInvite(invite, true);
      this.invites.push(invite);
      return this.summary(team, asker);
    });
  }

  private requiredInvite(teamId: number, inviteId: number): InviteRow {
    const invite = this.invites.find((row) => row.id === inviteId && row.teamId === teamId);
    if (!invite) throw new RequestError(404, "That invite isn't waiting any more.");
    return invite;
  }

  /** Sends an invite again, with a new link (the old one stops working), at most once an hour. */
  async resend(req: Request, asker: User, teamId: number, inviteId: number): Promise<TeamSummary> {
    return this.enqueue(async () => {
      const team = this.manageable(asker, teamId);
      const invite = this.requiredInvite(teamId, inviteId);
      const wait = Date.parse(invite.sentDateTime) + RESEND_MS - Date.now();
      if (wait > 0) throw new RequestError(429, `You can send this invite again in ${Math.ceil(wait / 60000)} minute${Math.ceil(wait / 60000) === 1 ? "" : "s"}.`);
      const sent = this.checkDailyLimit(asker);
      const next: InviteRow = { ...invite, sentDateTime: new Date().toISOString(), nonce: randomBytes(12).toString("base64url") };
      await this.emailInvite(req, asker, team, next);
      sent.push(Date.now());
      await this.saveInvite(next, false);
      Object.assign(invite, next);
      return this.summary(team, asker);
    });
  }

  /** Removes an invite: its link stops working. */
  async cancelInvite(asker: User, teamId: number, inviteId: number): Promise<TeamSummary> {
    return this.enqueue(async () => {
      const team = this.manageable(asker, teamId);
      const invite = this.requiredInvite(teamId, inviteId);
      await this.db.query("DELETE FROM nwsnotes.guest_invites WHERE id = $1", [invite.id]);
      this.invites = this.invites.filter((row) => row !== invite);
      return this.summary(team, asker);
    });
  }

  /** The invite a link is for, its team and who sent it, or 400 if it doesn't work. */
  private linked(token: unknown): { invite: InviteRow; team: Team; inviter?: User } {
    const parts = typeof token === "string" ? token.split(".") : [];
    const invite = parts.length === 3 && /^\d+$/.test(parts[0]!) ? this.invites.find((row) => row.id === Number(parts[0])) : undefined;
    const team = invite && this.users.teamById(invite.teamId);
    if (!invite || !team || this.ranOut(invite) || !same(this.inviteToken(invite), token as string)) throw new RequestError(400, GUEST_INVITE_NOT_WORKING);
    return { invite, team, inviter: this.users.byId(invite.invitedBy) };
  }

  /** What a working invite link is for (the join page). */
  async checkInvite(token: unknown): Promise<GuestInviteLink> {
    await this.ensureLoaded();
    const { invite, team, inviter } = this.linked(token);
    const existing = this.users.byLoginName(invite.loginName);
    return {
      teamName: team.displayName,
      inviterName: inviter?.displayName ?? "A team admin",
      loginName: invite.loginName,
      ...(existing && isGuest(existing) && { displayName: existing.displayName }),
    };
  }

  /**
   * Joining with an invite link: makes them a guest of its team (a new guest, or the one they were before),
   * and of every other team whose invite to the same email is still working, removing those invites. For an
   * email that has had an account made since, adds that account as a member instead, and logs nobody in.
   */
  async join(token: unknown, rawName: unknown): Promise<{ result: GuestJoinResult; guest?: User; teamIds: number[] }> {
    return this.enqueue(async () => {
      const { invite, team } = this.linked(token);
      const lower = invite.loginName.toLowerCase();
      const existing = this.users.byLoginName(invite.loginName);
      const addedDateTime = new Date().toISOString();
      if (existing && !isGuest(existing)) {
        await this.db.transaction(async (query) => {
          if (!this.roleOf(team.id, existing.id)) {
            await query("INSERT INTO nwsnotes.team_members (team_id, user_id, role, added_date_time) VALUES ($1, $2, 'member', $3)", [team.id, existing.id, addedDateTime]);
          }
          await query("DELETE FROM nwsnotes.guest_invites WHERE id = $1", [invite.id]);
        });
        if (!this.roleOf(team.id, existing.id)) this.rows.push({ teamId: team.id, userId: existing.id, role: "member", addedDateTime });
        this.invites = this.invites.filter((row) => row !== invite);
        return { result: { member: true, teamId: team.id }, teamIds: [team.id] };
      }
      // This invite, and every other one to the same email that still works.
      const accepted = this.invites.filter((row) => row === invite || (row.loginName.toLowerCase() === lower && !this.ranOut(row) && this.users.teamById(row.teamId)));
      let joinedTeams: number[] = [];
      const guest = await this.users.joinAsGuest(invite.loginName, rawName, async (query, made) => {
        joinedTeams = [...new Set(accepted.map((row) => row.teamId))].filter((teamId) => !this.roleOf(teamId, made.id));
        for (const teamId of joinedTeams) {
          await query("INSERT INTO nwsnotes.team_members (team_id, user_id, role, added_date_time) VALUES ($1, $2, 'guest', $3)", [teamId, made.id, addedDateTime]);
        }
        await query("DELETE FROM nwsnotes.guest_invites WHERE id = ANY($1::int[])", [accepted.map((row) => row.id)]);
      });
      for (const teamId of joinedTeams) this.rows.push({ teamId, userId: guest.id, role: "guest", addedDateTime });
      this.invites = this.invites.filter((row) => !accepted.includes(row));
      return { result: { joined: true, teamId: team.id }, guest, teamIds: joinedTeams };
    });
  }

  /**
   * The site admin confirming an account request (see "A guest becoming a full account" in Specs/teams.md).
   * A guest asking becomes a full account and a member of every team they were a guest in; and anyone whose
   * email has working invites waiting becomes a member of those teams. Every invite to the email is removed
   * (an account can't be invited as a guest). Returns the user, whether they were a guest, and the teams
   * whose membership changed.
   */
  async confirmAccountRequest(requestId: number): Promise<{ user: User; wasGuest: boolean; teamIds: number[] }> {
    return this.enqueue(async () => {
      const addedDateTime = new Date().toISOString();
      let upgraded: number[] = [];
      let joined: number[] = [];
      let removed: InviteRow[] = [];
      const result = await this.users.confirmRequest(requestId, async (query, user, wasGuest) => {
        upgraded = wasGuest ? this.rows.filter((row) => row.userId === user.id && row.role === "guest").map((row) => row.teamId) : [];
        if (upgraded.length > 0) await query("UPDATE nwsnotes.team_members SET role = 'member' WHERE user_id = $1 AND role = 'guest'", [user.id]);
        const lower = user.loginName.toLowerCase();
        removed = this.invites.filter((invite) => invite.loginName.toLowerCase() === lower);
        const working = removed.filter((invite) => !this.ranOut(invite) && this.users.teamById(invite.teamId));
        joined = [...new Set(working.map((invite) => invite.teamId))].filter((teamId) => !this.roleOf(teamId, user.id));
        for (const teamId of joined) {
          await query("INSERT INTO nwsnotes.team_members (team_id, user_id, role, added_date_time) VALUES ($1, $2, 'member', $3)", [teamId, user.id, addedDateTime]);
        }
        if (removed.length > 0) await query("DELETE FROM nwsnotes.guest_invites WHERE id = ANY($1::int[])", [removed.map((invite) => invite.id)]);
      });
      for (const row of this.rows) if (row.userId === result.user.id && row.role === "guest") row.role = "member";
      for (const teamId of joined) this.rows.push({ teamId, userId: result.user.id, role: "member", addedDateTime });
      this.invites = this.invites.filter((invite) => !removed.includes(invite));
      return { ...result, teamIds: [...new Set([...upgraded, ...joined, ...removed.map((invite) => invite.teamId)])] };
    });
  }

  /** End-to-end tests only: forgets every member and invite (the tables are emptied with the teams, by Users). */
  resetForTests(): void {
    this.rows = [];
    this.invites = [];
    this.invitesSent.clear();
    this.loading = undefined;
  }

  /** End-to-end tests only: makes an invite, and the times its team admin sent invites, `byMs` older (e.g. past its 7 days, or its hour before Resend). */
  async ageInviteForTests(inviteId: unknown, byMs: unknown): Promise<void> {
    await this.ensureLoaded();
    const invite = this.invites.find((row) => row.id === inviteId);
    if (!invite || typeof byMs !== "number") throw new RequestError(404, "There's no such invite.");
    invite.sentDateTime = new Date(Date.parse(invite.sentDateTime) - byMs).toISOString();
    await this.saveInvite(invite, false);
  }

  /** Tells the pages of everyone in a team (and of anyone just taken out) that it changed, so menus and lists update. */
  private async notifyTeam(teamId: number, req: Pick<Request, "get">, also: number[] = []): Promise<void> {
    const sender = req.get("X-Connection-Id");
    for (const id of new Set([...(await this.memberIds(teamId)), ...also])) this.live.notifyChanged(id, sender);
  }

  private sendAddedEmail(req: Request, adder: User, team: Team, added: User, role: TeamRole): void {
    if (!this.mailer?.enabled || !isValidLoginName(added.loginName)) return;
    const link = `${this.siteAddress(req)}team/${team.id}/`;
    this.mailer.send(teamAddedEmail({ email: added.loginName, name: added.displayName }, adder.displayName, team.displayName, role, link)).then(
      () => console.log(`Emailed user ${added.id} that they were added to team ${team.id}.`),
      (error: unknown) => console.error(`Couldn't email user ${added.id} that they were added to team ${team.id}:`, error),
    );
  }

  private async sendLeftEmails(req: Request, team: Team, leaver: User): Promise<void> {
    if (!this.mailer?.enabled) return;
    const link = `${this.siteAddress(req)}teams`;
    for (const row of this.rows.filter((r) => r.teamId === team.id && r.role === "admin")) {
      const admin = this.users.byId(row.userId);
      if (!admin || !isValidLoginName(admin.loginName)) continue;
      this.mailer.send(teamLeftEmail({ email: admin.loginName, name: admin.displayName }, { name: leaver.displayName, email: leaver.loginName }, team.displayName, link)).catch(
        (error: unknown) => console.error(`Couldn't email user ${admin.id} that user ${leaver.id} left team ${team.id}:`, error),
      );
    }
  }

  /** The routes, under /api/teams (after requireSession). */
  router(): express.Router {
    const router = express.Router();
    const idOf = (raw: string): number => {
      if (!/^\d+$/.test(raw)) throw new RequestError(404, NOT_A_TEAM);
      return Number(raw);
    };

    router.get("/", async (req: Request<object, object, object, { all?: string }>, res: Response) => {
      res.json(await this.list(userOf(res), req.query.all === "1"));
    });

    router.post("/", async (req, res) => {
      const summary = await this.create(userOf(res), req.body);
      // The creator's other pages show the new team in their menus.
      this.live.notifyChanged(userOf(res).id, req.get("X-Connection-Id"));
      res.status(201).json(summary);
    });

    router.put("/:id", async (req: Request<{ id: string }>, res) => {
      const summary = await this.update(userOf(res), idOf(req.params.id), req.body);
      await this.notifyTeam(summary.id, req);
      res.json(summary);
    });

    router.post("/:id/members", async (req: Request<{ id: string }>, res) => {
      const { team, added, role, summary } = await this.add(userOf(res), idOf(req.params.id), req.body);
      await this.notifyTeam(team.id, req);
      this.sendAddedEmail(req, userOf(res), team, added, role);
      res.status(201).json(summary);
    });

    router.put("/:id/members/:userId", async (req: Request<{ id: string; userId: string }>, res) => {
      const summary = await this.setRole(userOf(res), idOf(req.params.id), idOf(req.params.userId), req.body);
      await this.notifyTeam(summary.id, req);
      res.json(summary);
    });

    router.delete("/:id/members/:userId", async (req: Request<{ id: string; userId: string }>, res) => {
      const userId = idOf(req.params.userId);
      const { team, left, loggedOut } = await this.remove(userOf(res), idOf(req.params.id), userId);
      this.live.leftTeam(userId, team.id);
      // A guest out of their last team can't use the app: every device they're on is logged out.
      if (loggedOut) this.live.logOut(userId);
      await this.notifyTeam(team.id, req, [userId]);
      if (left) await this.sendLeftEmails(req, team, userOf(res));
      res.json({ ok: true, loggedOut });
    });

    router.post("/:id/guest-invites", async (req: Request<{ id: string }>, res) => {
      const summary = await this.invite(req, userOf(res), idOf(req.params.id), req.body);
      await this.notifyTeam(summary.id, req);
      res.status(201).json(summary);
    });

    router.post("/:id/guest-invites/:inviteId/resend", async (req: Request<{ id: string; inviteId: string }>, res) => {
      const summary = await this.resend(req, userOf(res), idOf(req.params.id), idOf(req.params.inviteId));
      await this.notifyTeam(summary.id, req);
      res.json(summary);
    });

    router.delete("/:id/guest-invites/:inviteId", async (req: Request<{ id: string; inviteId: string }>, res) => {
      const summary = await this.cancelInvite(userOf(res), idOf(req.params.id), idOf(req.params.inviteId));
      await this.notifyTeam(summary.id, req);
      res.json(summary);
    });

    return router;
  }

  /** The public routes the join page uses, under /api/guest-invite. `loginLimiter` is the login page's, whose count these share. */
  joinRouter(loginLimiter: RequestHandler, logInAs: LogIn): express.Router {
    const router = express.Router();

    router.post("/check", loginLimiter, async (req: Request<object, object, { token?: unknown } | undefined>, res) => {
      res.set("Cache-Control", "no-store");
      res.json(await this.checkInvite(req.body?.token));
    });

    router.post("/join", loginLimiter, async (req: Request<object, object, { token?: unknown; displayName?: unknown } | undefined>, res) => {
      const { result, guest, teamIds } = await this.join(req.body?.token, req.body?.displayName);
      if (guest) {
        await logInAs(req, res, guest);
        console.log(`User ${guest.id} joined team(s) ${teamIds.join(", ")} as a guest.`);
      }
      for (const teamId of teamIds) await this.notifyTeam(teamId, req);
      res.json(result);
    });

    return router;
  }
}
