/* Teams and their members (see Specs/teams.md). */

/**
 * Someone's role in a team: a team admin, who can change the team's settings and members; a member; or a
 * guest, someone without an account invited by email, who can do what a member can (see "Guests").
 */
export type TeamRole = "admin" | "member" | "guest";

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
  /** Team admins first, then members, each by name. Guests are in `guests`, not here. */
  members: TeamMember[];
  /** The team's guests (joined ones first, by name), then, for its team admins and the site admin only, its invites (newest first). */
  guests: TeamGuest[];
  /** The most guests and invites it can have (GUEST_LIMIT). */
  guestLimit: number;
  noteLimit: number;
  /** The team's own Lifetime settings, as `Me` has a person's. */
  binDays: number;
  newDays: number;
  recentHours: number;
}

/** The most teams one person can create (the site admin can create any number). Teams can't be deleted, so every team they've created counts. */
export const TEAMS_CREATED_MAX = 5;

/** A guest who has joined a team, or an invite to one still waiting or run out (see "Guests" in Specs/teams.md). */
export interface TeamGuest {
  state: "joined" | "invited" | "ranOut";
  /** A joined guest's user id and name. */
  userId?: number;
  displayName?: string;
  /** An invite's id, for Resend and Remove. */
  inviteId?: number;
  loginName: string;
  /** When an invite was last sent (ISO 8601, UTC). */
  sentDateTime?: string;
}

/** The most guests a team can have, counting invites still waiting or run out. */
export const GUEST_LIMIT = 20;
/** How long an invite's link works, in days. */
export const GUEST_INVITE_DAYS = 7;
/** How often an invite can be sent again, in minutes. */
export const GUEST_RESEND_MINUTES = 60;
/** How many invite emails (invites and Resends together) a person can send a day; the site admin any number. */
export const GUEST_INVITES_A_DAY = 20;

/** The public page an invite's emailed link opens. */
export const JOIN_PATH = "/join";

/** What a working invite link is for (POST /api/guest-invite/check). */
export interface GuestInviteLink {
  teamName: string;
  inviterName: string;
  loginName: string;
  /** Their name, if they've been a guest before. */
  displayName?: string;
}

/** What joining answers: logged in as a guest, or (for an email that has had an account made since) made a member, not logged in. */
export type GuestJoinResult = { joined: true; teamId: number } | { member: true; teamId: number };

export const GUEST_INVITE_NOT_WORKING = "This invite isn't working any more. Ask whoever invited you to send a new one.";
/** POST /api/teams/:id/members's answer (409, with `guestInvite: true`) for an email with no account, so the page can ask before inviting. */
export const NO_ACCOUNT_FOR_EMAIL = "There's no nwsnotes account for that address.";
export const GUESTS_NO_OWN_NOTES = "Guests have no notes of their own.";
