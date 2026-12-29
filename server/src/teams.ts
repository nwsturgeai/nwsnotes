import express, { type Request, type Response } from "express";
import { isValidLoginName, type MyTeam, type TeamMember, type TeamRole, type TeamSummary } from "@nwsnotes/shared";
import { teamAddedEmail, teamLeftEmail } from "./accountEmail.js";
import { userOf } from "./auth.js";
import { databaseUnreachable, type Db, type Query } from "./db.js";
import type { Mailer } from "./email.js";
import { RequestError } from "./errors.js";
import type { LiveUpdates } from "./live.js";
import { binDaysOf, newDaysOf, noteLimitOf, recentHoursOf, type Team, type User, type Users } from "./users.js";

/**
 * What someone may do in a team's notebook (see Specs/teams.md): a team admin everything; a member the
 * notes, but not the team's Settings; the site admin, when not in the team, its Settings and members but
 * not its notes.
 */
export type TeamAccess = "teamAdmin" | "member" | "siteAdmin";

interface MemberRow {
  teamId: number;
  userId: number;
  role: TeamRole;
  addedDateTime: string;
}

/** The site's own address, ending in "/", for links in emails. */
type SiteAddress = (req: Pick<Request, "protocol" | "get">) => string;

const NOT_A_TEAM = "There's no such team.";
export const TEAM_ADMINS_ONLY = "Only the team's admins can change this.";
const LAST_TEAM_ADMIN = "A team must have at least one team admin.";

function validRole(raw: unknown): TeamRole {
  if (raw !== "admin" && raw !== "member") throw new RequestError(400, 'The role must be "admin" or "member".');
  return raw;
}

/**
 * Who is in each team, and as what, kept in memory and saved to the `team_members` table. The teams
 * themselves are rows in `users` (see Users). Changes run one at a time, so the rule that a team always
 * has a team admin can't be broken by two at once.
 */
export class Teams {
  private rows: MemberRow[] = [];
  private loading?: Promise<void>;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly db: Db,
    private readonly users: Users,
    private readonly live: LiveUpdates,
    private readonly mailer: Mailer | undefined,
    private readonly siteAddress: SiteAddress,
  ) {}

  /** Loads the members the first time they're needed (and again after a failure). */
  private ensureLoaded(): Promise<void> {
    if (!this.users.isReady()) return Promise.reject(databaseUnreachable());
    this.loading ??= this.db
      .query<{ team_id: number; user_id: number; role: TeamRole; added_date_time: string }>(
        "SELECT team_id, user_id, role, added_date_time FROM nwsnotes.team_members ORDER BY team_id, user_id",
      )
      .then((rows) => {
        this.rows = rows.map((row) => ({ teamId: Number(row.team_id), userId: Number(row.user_id), role: row.role, addedDateTime: row.added_date_time }));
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
    if (role) return role === "admin" ? "teamAdmin" : "member";
    return person.admin ? "siteAdmin" : undefined;
  }

  /** The ids of everyone in a team. */
  async memberIds(teamId: number): Promise<number[]> {
    await this.ensureLoaded();
    return this.rows.filter((row) => row.teamId === teamId).map((row) => row.userId);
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

  private summary(team: Team, asker: User): TeamSummary {
    const role = this.roleOf(team.id, asker.id);
    const members: TeamMember[] = this.rows
      .filter((row) => row.teamId === team.id)
      .flatMap((row) => {
        const user = this.users.byId(row.userId);
        return user ? [{ userId: user.id, displayName: user.displayName, loginName: user.loginName, role: row.role }] : [];
      })
      .sort((a, b) => (a.role === b.role ? a.displayName.localeCompare(b.displayName) || a.userId - b.userId : a.role === "admin" ? -1 : 1));
    return {
      id: team.id,
      displayName: team.displayName,
      initials: team.initials,
      ...(role && { role }),
      members,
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

  /** The team, if the asker can change it: one of its team admins, or the site admin. Otherwise 404 (not theirs to know about) or 403 (a member). */
  private manageable(asker: User, teamId: number): Team {
    const team = this.users.teamById(teamId);
    const role = team && this.roleOf(teamId, asker.id);
    if (!team || (!role && !asker.admin)) throw new RequestError(404, NOT_A_TEAM);
    if (role === "member") throw new RequestError(403, TEAM_ADMINS_ONLY);
    return team;
  }

  private teamAdminCount(teamId: number): number {
    return this.rows.filter((row) => row.teamId === teamId && row.role === "admin").length;
  }

  /** A new team, with its creator as its team admin. */
  async create(creator: User, raw: unknown): Promise<TeamSummary> {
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

  /** Adds someone with an account, by their login email. Returns the team, and who was added. */
  async add(asker: User, teamId: number, raw: unknown): Promise<{ team: Team; added: User; role: TeamRole; summary: TeamSummary }> {
    return this.enqueue(async () => {
      const team = this.manageable(asker, teamId);
      const body = (raw ?? {}) as { loginName?: unknown; role?: unknown };
      const role = validRole(body.role);
      const loginName = typeof body.loginName === "string" ? body.loginName.trim() : "";
      if (!isValidLoginName(loginName)) throw new RequestError(400, "Please enter their email address, e.g. pat@example.com.");
      const added = this.users.byLoginName(loginName);
      if (!added) throw new RequestError(400, "There's no nwsnotes account for that address.");
      if (this.roleOf(teamId, added.id)) throw new RequestError(400, `${added.displayName} is already in this team.`);
      const addedDateTime = new Date().toISOString();
      await this.db.query("INSERT INTO nwsnotes.team_members (team_id, user_id, role, added_date_time) VALUES ($1, $2, $3, $4)", [teamId, added.id, role, addedDateTime]);
      this.rows.push({ teamId, userId: added.id, role, addedDateTime });
      return { team, added, role, summary: this.summary(team, asker) };
    });
  }

  /** Makes someone in a team a team admin or a member. A team's last team admin can't become a member. */
  async setRole(asker: User, teamId: number, userId: number, raw: unknown): Promise<TeamSummary> {
    return this.enqueue(async () => {
      const team = this.manageable(asker, teamId);
      const role = validRole((raw as { role?: unknown } | undefined)?.role);
      const row = this.rows.find((r) => r.teamId === teamId && r.userId === userId);
      if (!row) throw new RequestError(404, "That person isn't in this team.");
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
   * A team's last team admin can't go. Returns whether they left (rather than being removed), and the team.
   */
  async remove(asker: User, teamId: number, userId: number): Promise<{ team: Team; left: boolean }> {
    return this.enqueue(async () => {
      const leaving = asker.id === userId;
      const team = leaving ? this.users.teamById(teamId) : this.manageable(asker, teamId);
      const row = team && this.rows.find((r) => r.teamId === teamId && r.userId === userId);
      if (!team || (leaving && !row)) throw new RequestError(404, NOT_A_TEAM);
      if (!row) throw new RequestError(404, "That person isn't in this team.");
      if (row.role === "admin" && this.teamAdminCount(teamId) === 1) throw new RequestError(400, LAST_TEAM_ADMIN);
      await this.db.query("DELETE FROM nwsnotes.team_members WHERE team_id = $1 AND user_id = $2", [teamId, userId]);
      this.rows = this.rows.filter((r) => r !== row);
      return { team, left: leaving };
    });
  }

  /** End-to-end tests only: forgets every member (the table is emptied with the teams, by Users). */
  resetForTests(): void {
    this.rows = [];
    this.loading = undefined;
  }

  /** Tells the pages of everyone in a team (and of anyone just taken out) that it changed, so menus and lists update. */
  private async notifyTeam(teamId: number, req: Request, also: number[] = []): Promise<void> {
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
      const { team, left } = await this.remove(userOf(res), idOf(req.params.id), userId);
      this.live.leftTeam(userId, team.id);
      await this.notifyTeam(team.id, req, [userId]);
      if (left) await this.sendLeftEmails(req, team, userOf(res));
      res.json({ ok: true });
    });

    return router;
  }
}
