/* Teams and their members (see Specs/teams.md). */

/** A team member's role: a team admin, who can change the team's settings and members, or a member. */
export type TeamRole = "admin" | "member";

/** A team someone is in, as GET /api/me lists them. */
export interface MyTeam {
  id: number;
  displayName: string;
  initials: string;
  role: TeamRole;
  /** The team's own Lifetime settings, used in place of the person's while its notes are shown. */
  binDays: number;
  newDays: number;
  recentHours: number;
}

/** Someone in a team. */
export interface TeamMember {
  userId: number;
  displayName: string;
  loginName: string;
  role: TeamRole;
}

/** A team, as GET /api/teams lists them (see Specs/teams.md). */
export interface TeamSummary {
  id: number;
  displayName: string;
  initials: string;
  /** The asker's role; missing when the site admin sees a team they're not in ("Show all teams"). */
  role?: TeamRole;
  /** Team admins first, then members, each by name. */
  members: TeamMember[];
  noteLimit: number;
  /** The team's own Lifetime settings, as `Me` has a person's. */
  binDays: number;
  newDays: number;
  recentHours: number;
}

/** The most teams one person can create (the site admin can create any number). Teams can't be deleted, so every team they've created counts. */
export const TEAMS_CREATED_MAX = 5;
