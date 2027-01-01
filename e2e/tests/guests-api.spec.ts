import { request as newRequest, type APIRequestContext } from "@playwright/test";
import { expect, test } from "./fixtures";

/*
 * Guests in teams through the API (see "Guests" in Specs/teams.md): inviting someone without an account by
 * email, joining with the emailed link, what a guest can and can't reach, and how long they stay logged in.
 */

interface ApiGuest {
  state: "joined" | "invited" | "ranOut";
  userId?: number;
  displayName?: string;
  inviteId?: number;
  loginName: string;
  sentDateTime?: string;
}
interface ApiTeam {
  id: number;
  displayName: string;
  role?: "admin" | "member" | "guest";
  members: { userId: number; displayName: string; role: string }[];
  guests: ApiGuest[];
  guestLimit: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const NOT_WORKING = "This invite isn't working any more. Ask whoever invited you to send a new one.";
const GUESTS_CANT = "Guests can't do this.";

/** A new API session, logged out (not the admin's saved login, which new contexts otherwise start with). */
const loggedOut = (baseURL: string) => newRequest.newContext({ baseURL, storageState: { cookies: [], origins: [] } });

/** A new person (made by the admin), logged in through the API. */
async function personSession(admin: APIRequestContext, baseURL: string, displayName: string, loginName: string): Promise<{ session: APIRequestContext; id: number }> {
  const made = await admin.post("/api/users", { data: { displayName, loginName } });
  expect(made.status()).toBe(201);
  const { user, password } = (await made.json()) as { user: { id: number }; password: string };
  const session = await loggedOut(baseURL);
  expect((await session.post("/api/login", { data: { loginName, password } })).ok()).toBe(true);
  return { session, id: user.id };
}

async function createTeam(session: APIRequestContext, displayName: string, initials: string): Promise<ApiTeam> {
  const made = await session.post("/api/teams", { data: { displayName, initials } });
  expect(made.status(), await made.text()).toBe(201);
  return (await made.json()) as ApiTeam;
}

async function invite(session: APIRequestContext, teamId: number, loginName: string): Promise<ApiTeam> {
  const sent = await session.post(`/api/teams/${teamId}/guest-invites`, { data: { loginName } });
  expect(sent.status(), await sent.text()).toBe(201);
  return (await sent.json()) as ApiTeam;
}

const errorOf = async (response: { json(): Promise<unknown> }) => ((await response.json()) as { error: string }).error;

async function emailsTo(request: APIRequestContext, loginName: string): Promise<{ subject: string; text: string }[]> {
  return (await (await request.get(`/api/test/emails?to=${encodeURIComponent(loginName)}`)).json()) as { subject: string; text: string }[];
}

/** The token in the newest invite emailed to this address. */
async function invitedToken(request: APIRequestContext, loginName: string): Promise<string> {
  const emails = await emailsTo(request, loginName);
  const link = /Join here: (\S+)/.exec(emails.at(-1)?.text ?? "")?.[1];
  expect(link, "the link in the invite").toBeDefined();
  return decodeURIComponent(new URL(link!).hash.slice(1));
}

/** Joins with an invite's token, in a new browser-less session: the guest's. */
async function joined(baseURL: string, token: string, displayName: string): Promise<APIRequestContext> {
  const session = await loggedOut(baseURL);
  const answer = await session.post("/api/guest-invite/join", { data: { token, displayName } });
  expect(answer.status(), await answer.text()).toBe(200);
  return session;
}

const inTeam = (teamId: number) => ({ headers: { "X-Account": String(teamId) } });

test("inviting a guest: the offer, the email, the join page's check, and joining once", async ({ page, baseURL }) => {
  const admin = page.request;
  const pat = await personSession(admin, baseURL!, "Pat Smith", "pat@example.com");
  const home = await createTeam(pat.session, "Home", "HM");

  // An email with no account isn't added: the answer says it can be invited as a guest.
  const offered = await pat.session.post(`/api/teams/${home.id}/members`, { data: { loginName: "kim@example.com", role: "member" } });
  expect(offered.status()).toBe(409);
  expect(await offered.json()).toEqual({ guestInvite: true, error: "There's no nwsnotes account for that address." });
  // Not as a team admin, though.
  const asAdmin = await pat.session.post(`/api/teams/${home.id}/members`, { data: { loginName: "kim@example.com", role: "admin" } });
  expect(asAdmin.status()).toBe(400);
  expect(await errorOf(asAdmin)).toBe("Only people with an nwsnotes account can be team admins.");

  const invited = await invite(pat.session, home.id, "Kim@Example.com");
  expect(invited.guests).toEqual([expect.objectContaining({ state: "invited", loginName: "Kim@Example.com" })]);
  expect(invited.guestLimit).toBe(20);
  // Only once, and not for someone with an account.
  let refused = await pat.session.post(`/api/teams/${home.id}/guest-invites`, { data: { loginName: "kim@example.com" } });
  expect(await errorOf(refused)).toBe("kim@example.com has already been invited. You can send the invite again from the list of guests.");
  refused = await pat.session.post(`/api/teams/${home.id}/guest-invites`, { data: { loginName: "pat@example.com" } });
  expect(await errorOf(refused)).toBe("There's already an nwsnotes account for that email: add them as a member instead.");

  const [email] = await emailsTo(admin, "kim@example.com");
  expect(email!.subject).toBe("Pat Smith has invited you to the Home team on nwsnotes");
  expect(email!.text).toContain("Pat Smith (pat@example.com) has invited you to join the team Home on nwsnotes.");
  expect(email!.text).toMatch(new RegExp(`Join here: ${baseURL}/join#\\d+\\.[\\w-]+\\.[\\w-]+`));
  expect(email!.text).toContain("You don't need an nwsnotes account. The link works once, for 7 days.");
  const token = await invitedToken(admin, "kim@example.com");

  // The join page's check says what the link is for, and changes nothing.
  const guestSide = await loggedOut(baseURL!);
  const checked = await guestSide.post("/api/guest-invite/check", { data: { token } });
  expect(await checked.json()).toEqual({ teamName: "Home", inviterName: "Pat Smith", loginName: "Kim@Example.com" });
  expect((await guestSide.post("/api/guest-invite/check", { data: { token: `${token}x` } })).status()).toBe(400);

  // A name is needed to join.
  refused = await guestSide.post("/api/guest-invite/join", { data: { token, displayName: " " } });
  expect(refused.status()).toBe(400);

  const kim = await joined(baseURL!, token, " Kim Lee ");
  const me = (await (await kim.get("/api/me")).json()) as { displayName: string; guest?: boolean; teams: { id: number; role: string }[] };
  expect(me).toMatchObject({ displayName: "Kim Lee", guest: true, teams: [{ id: home.id, role: "guest" }] });

  // The link works once.
  expect(await errorOf(await guestSide.post("/api/guest-invite/join", { data: { token, displayName: "Kim" } }))).toBe(NOT_WORKING);
  expect(await errorOf(await guestSide.post("/api/guest-invite/check", { data: { token } }))).toBe(NOT_WORKING);

  // The team admin sees Kim as a joined guest, not among the members; the invite has gone.
  const [team] = (await (await pat.session.get("/api/teams")).json()) as ApiTeam[];
  expect(team!.members.map((member) => member.displayName)).toEqual(["Pat Smith"]);
  expect(team!.guests).toEqual([{ state: "joined", userId: expect.any(Number), displayName: "Kim Lee", loginName: "Kim@Example.com" }]);

  // The admin's users page lists Kim as a guest, with their team.
  const users = (await (await admin.get("/api/users")).json()) as { displayName: string; guest?: boolean; guestTeams?: string[] }[];
  expect(users.find((user) => user.displayName === "Kim Lee")).toMatchObject({ guest: true, guestTeams: ["Home"] });
});

test("a guest can change the team's notes, but nothing of their own, its Settings or anything only people with accounts have", async ({ page, baseURL }) => {
  const admin = page.request;
  const pat = await personSession(admin, baseURL!, "Pat Smith", "pat@example.com");
  const home = await createTeam(pat.session, "Home", "HM");
  await invite(pat.session, home.id, "kim@example.com");
  const kim = await joined(baseURL!, await invitedToken(admin, "kim@example.com"), "Kim Lee");

  // The team's notes: adding, reading and changing.
  const added = await kim.post("/api/notes", { ...inTeam(home.id), data: { titleText: "Fix the gate", tagIds: [] } });
  expect(added.status(), await added.text()).toBe(201);
  const patsView = (await (await pat.session.get("/api/notes", inTeam(home.id))).json()) as { notes: { titleText?: string }[] };
  expect(patsView.notes.map((note) => note.titleText)).toContain("Fix the gate");
  // The History says who made it.
  const history = (await (await pat.session.get("/api/history", inTeam(home.id))).json()) as { changes: { summary: string }[] };
  expect(history.changes.map((change) => change.summary)).toContain('Added "Fix the gate" (by Kim Lee)');

  // No notes of their own.
  let refused = await kim.get("/api/notes");
  expect(refused.status()).toBe(403);
  expect(await errorOf(refused)).toBe("Guests have no notes of their own.");
  // Not the team's Settings (as for members).
  refused = await kim.post("/api/categories", { ...inTeam(home.id), data: { name: "Garden" } });
  expect(refused.status()).toBe(403);
  // Nothing only people with accounts have.
  for (const [method, url] of [
    ["PUT", "/api/me/password"],
    ["POST", "/api/me/email"],
    ["GET", "/api/me/stats"],
    ["GET", "/api/push/key"],
    ["GET", "/api/shares/people"],
    ["GET", "/api/users"],
    ["POST", "/api/teams"],
  ] as const) {
    const answer = await kim.fetch(url, { method, data: {} });
    expect(answer.status(), `${method} ${url}`).toBe(403);
    expect(await errorOf(answer), `${method} ${url}`).toBe(GUESTS_CANT);
  }
  // Their name, yes; their initials, no.
  const renamed = await kim.put("/api/me/account", { data: { displayName: "Kim L" } });
  expect(renamed.status(), await renamed.text()).toBe(200);
  refused = await kim.put("/api/me/account", { data: { initials: "KL" } });
  expect(refused.status()).toBe(403);
  expect(await errorOf(refused)).toBe(GUESTS_CANT);
  // No password: a password login is refused as any wrong one is.
  const login = await (await loggedOut(baseURL!)).post("/api/login", { data: { loginName: "kim@example.com", password: "" } });
  expect(login.status()).toBe(401);

  // A guest can't change who is in the team, or their own role.
  const kimId = ((await (await kim.get("/api/me")).json()) as { id: number }).id;
  expect((await kim.post(`/api/teams/${home.id}/guest-invites`, { data: { loginName: "lee@example.com" } })).status()).toBe(403);
  refused = await pat.session.put(`/api/teams/${home.id}/members/${kimId}`, { data: { role: "member" } });
  expect(await errorOf(refused)).toBe("A guest can't be given a role. They need an nwsnotes account first.");
});

test("a guest in another team is added straight away; leaving their last team logs them out everywhere", async ({ page, baseURL }) => {
  const admin = page.request;
  const pat = await personSession(admin, baseURL!, "Pat Smith", "pat@example.com");
  const home = await createTeam(pat.session, "Home", "HM");
  const club = await createTeam(pat.session, "Book club", "BC");
  await invite(pat.session, home.id, "kim@example.com");
  const kim = await joined(baseURL!, await invitedToken(admin, "kim@example.com"), "Kim Lee");

  // Already a guest: Add puts them in as a guest (not as a member), and emails them.
  const added = await pat.session.post(`/api/teams/${club.id}/members`, { data: { loginName: "kim@example.com", role: "member" } });
  expect(added.status(), await added.text()).toBe(201);
  expect(((await added.json()) as ApiTeam).guests).toEqual([expect.objectContaining({ state: "joined", displayName: "Kim Lee" })]);
  const emails = await emailsTo(admin, "kim@example.com");
  expect(emails.at(-1)!.text).toContain("Pat Smith has added you to the team Book club on nwsnotes, as a guest.");

  // Leaving one team: still logged in. Being removed from the last: logged out, on every device.
  const kimId = ((await (await kim.get("/api/me")).json()) as { id: number }).id;
  let left = await kim.delete(`/api/teams/${club.id}/members/${kimId}`);
  expect(await left.json()).toEqual({ ok: true, loggedOut: false });
  expect((await kim.get("/api/me")).status()).toBe(200);
  left = await pat.session.delete(`/api/teams/${home.id}/members/${kimId}`);
  expect(await left.json()).toEqual({ ok: true, loggedOut: true });
  expect((await kim.get("/api/me")).status()).toBe(401);

  // A guest in no team isn't sent a login link (the page says the same as for anyone).
  const asker = await loggedOut(baseURL!);
  expect((await asker.post("/api/login-link", { data: { loginName: "kim@example.com" } })).ok()).toBe(true);
  expect((await emailsTo(admin, "kim@example.com")).filter((email) => email.subject === "Your nwsnotes login link")).toEqual([]);
});

test("a guest in a team is sent login links; a guest's login lasts at most 30 days", async ({ page, baseURL }) => {
  const admin = page.request;
  const pat = await personSession(admin, baseURL!, "Pat Smith", "pat@example.com");
  const home = await createTeam(pat.session, "Home", "HM");
  await invite(pat.session, home.id, "kim@example.com");
  const kim = await joined(baseURL!, await invitedToken(admin, "kim@example.com"), "Kim Lee");

  const asker = await loggedOut(baseURL!);
  expect((await asker.post("/api/login-link", { data: { loginName: "kim@example.com" } })).ok()).toBe(true);
  await expect.poll(async () => (await emailsTo(admin, "kim@example.com")).filter((email) => email.subject === "Your nwsnotes login link").length).toBe(1);

  // Logged in 29 days ago, used today: still logged in. 31 days ago: logged out, however recently it was used.
  const now = Date.now();
  expect((await kim.post("/api/test/session-cookie", { data: { issuedAt: now, loginAt: now - 29 * DAY_MS } })).ok()).toBe(true);
  expect((await kim.get("/api/me")).status()).toBe(200);
  expect((await kim.post("/api/test/session-cookie", { data: { issuedAt: now, loginAt: now - 31 * DAY_MS } })).ok()).toBe(true);
  expect((await kim.get("/api/me")).status()).toBe(401);
});

test("invites: sent again at most once an hour with a new link, removed, running out after 7 days, and at most 20 guests", async ({ page, baseURL }) => {
  const admin = page.request;
  const pat = await personSession(admin, baseURL!, "Pat Smith", "pat@example.com");
  const home = await createTeam(pat.session, "Home", "HM");
  const sent = await invite(pat.session, home.id, "kim@example.com");
  const inviteId = sent.guests[0]!.inviteId!;
  const first = await invitedToken(admin, "kim@example.com");

  // Not again within the hour.
  let refused = await pat.session.post(`/api/teams/${home.id}/guest-invites/${inviteId}/resend`);
  expect(refused.status()).toBe(429);
  expect(await errorOf(refused)).toMatch(/^You can send this invite again in \d+ minutes?\.$/);
  // After it, a new link: the first stops working.
  await admin.post("/api/test/guest-invite-age", { data: { inviteId, byMs: 61 * 60 * 1000 } });
  expect((await pat.session.post(`/api/teams/${home.id}/guest-invites/${inviteId}/resend`)).ok()).toBe(true);
  const second = await invitedToken(admin, "kim@example.com");
  expect(second).not.toBe(first);
  const guestSide = await loggedOut(baseURL!);
  expect(await errorOf(await guestSide.post("/api/guest-invite/check", { data: { token: first } }))).toBe(NOT_WORKING);
  expect((await guestSide.post("/api/guest-invite/check", { data: { token: second } })).ok()).toBe(true);

  // After 7 days it has run out: the team admin sees that, and can send it again.
  await admin.post("/api/test/guest-invite-age", { data: { inviteId, byMs: 7 * DAY_MS } });
  expect(await errorOf(await guestSide.post("/api/guest-invite/check", { data: { token: second } }))).toBe(NOT_WORKING);
  let [team] = (await (await pat.session.get("/api/teams")).json()) as ApiTeam[];
  expect(team!.guests).toEqual([expect.objectContaining({ state: "ranOut", loginName: "kim@example.com" })]);

  // Removing it: the link stops working, and it no longer counts.
  const removed = await pat.session.delete(`/api/teams/${home.id}/guest-invites/${inviteId}`);
  expect(((await removed.json()) as ApiTeam).guests).toEqual([]);

  // At most 20 guests and invites in a team (the site admin has no daily limit on invites, so it sends them).
  const adminHome = await admin.post(`/api/teams/${home.id}/guest-invites`, { data: { loginName: "guest1@example.com" } });
  expect(adminHome.status(), await adminHome.text()).toBe(201);
  for (let n = 2; n <= 20; n++) await invite(admin, home.id, `guest${n}@example.com`);
  refused = await admin.post(`/api/teams/${home.id}/guest-invites`, { data: { loginName: "guest21@example.com" } });
  expect(refused.status()).toBe(409);
  expect(await errorOf(refused)).toBe("A team can have at most 20 guests.");
  [team] = (await (await pat.session.get("/api/teams")).json()) as ApiTeam[];
  expect(team!.guests).toHaveLength(20);
});

test("a team member sees the team's guests, but not its invites", async ({ page, baseURL }) => {
  const admin = page.request;
  const pat = await personSession(admin, baseURL!, "Pat Smith", "pat@example.com");
  const sam = await personSession(admin, baseURL!, "Sam Jones", "sam@example.com");
  const home = await createTeam(pat.session, "Home", "HM");
  expect((await pat.session.post(`/api/teams/${home.id}/members`, { data: { loginName: "sam@example.com", role: "member" } })).status()).toBe(201);
  await invite(pat.session, home.id, "kim@example.com");
  await invite(pat.session, home.id, "lee@example.com");
  await joined(baseURL!, await invitedToken(admin, "kim@example.com"), "Kim Lee");

  const [team] = (await (await sam.session.get("/api/teams")).json()) as ApiTeam[];
  expect(team!.guests.map((guest) => [guest.state, guest.loginName])).toEqual([["joined", "kim@example.com"]]);
  // And a member can't invite.
  expect((await sam.session.post(`/api/teams/${home.id}/guest-invites`, { data: { loginName: "lou@example.com" } })).status()).toBe(403);
});

test("joining accepts other teams' waiting invites to the same email, and a guest can't reach other teams", async ({ page, baseURL }) => {
  const admin = page.request;
  const pat = await personSession(admin, baseURL!, "Pat Smith", "pat@example.com");
  const home = await createTeam(pat.session, "Home", "HM");
  const club = await createTeam(pat.session, "Book club", "BC");
  const other = await createTeam(pat.session, "Work", "WK");
  await invite(pat.session, home.id, "kim@example.com");
  await invite(pat.session, club.id, "kim@example.com");
  const kim = await joined(baseURL!, await invitedToken(admin, "kim@example.com"), "Kim Lee");

  const me = (await (await kim.get("/api/me")).json()) as { teams: { displayName: string; role: string }[] };
  expect(me.teams.map((team) => [team.displayName, team.role])).toEqual([
    ["Book club", "guest"],
    ["Home", "guest"],
  ]);
  const teams = (await (await pat.session.get("/api/teams")).json()) as ApiTeam[];
  expect(teams.map((team) => [team.displayName, team.guests.map((guest) => guest.state)])).toEqual([
    ["Book club", ["joined"]],
    ["Home", ["joined"]],
    ["Work", []],
  ]);
  // A team they're not in is as if it weren't there.
  expect((await kim.get("/api/notes", inTeam(other.id))).status()).toBe(404);
});

test("an email that has had an account made since the invite joins as a member, and isn't logged in", async ({ page, baseURL }) => {
  const admin = page.request;
  const pat = await personSession(admin, baseURL!, "Pat Smith", "pat@example.com");
  const home = await createTeam(pat.session, "Home", "HM");
  await invite(pat.session, home.id, "kim@example.com");
  const token = await invitedToken(admin, "kim@example.com");
  const made = await admin.post("/api/users", { data: { displayName: "Kim Lee", loginName: "kim@example.com" } });
  expect(made.status()).toBe(201);

  const guestSide = await loggedOut(baseURL!);
  const answer = await guestSide.post("/api/guest-invite/join", { data: { token, displayName: "Kim" } });
  expect(await answer.json()).toEqual({ member: true, teamId: home.id });
  expect((await guestSide.get("/api/me")).status()).toBe(401);
  const [team] = (await (await pat.session.get("/api/teams")).json()) as ApiTeam[];
  expect(team!.members.map((member) => [member.displayName, member.role])).toEqual([
    ["Pat Smith", "admin"],
    ["Kim Lee", "member"],
  ]);
  expect(team!.guests).toEqual([]);
});

test("each person sends at most 20 invite emails a day", async ({ page, baseURL }) => {
  const admin = page.request;
  const pat = await personSession(admin, baseURL!, "Pat Smith", "pat@example.com");
  const home = await createTeam(pat.session, "Home", "HM");
  const club = await createTeam(pat.session, "Book club", "BC");
  for (let n = 1; n <= 20; n++) await invite(pat.session, n <= 10 ? home.id : club.id, `guest${n}@example.com`);
  const refused = await pat.session.post(`/api/teams/${club.id}/guest-invites`, { data: { loginName: "guest21@example.com" } });
  expect(refused.status()).toBe(429);
  expect(await errorOf(refused)).toBe("You've sent a lot of invites today. Please try again tomorrow.");
});

test("the site admin edits a guest's name and turns them off; a turned-off guest can't join", async ({ page, baseURL }) => {
  const admin = page.request;
  const pat = await personSession(admin, baseURL!, "Pat Smith", "pat@example.com");
  const home = await createTeam(pat.session, "Home", "HM");
  const club = await createTeam(pat.session, "Book club", "BC");
  await invite(pat.session, home.id, "kim@example.com");
  const kim = await joined(baseURL!, await invitedToken(admin, "kim@example.com"), "Kim Lee");
  const kimId = ((await (await kim.get("/api/me")).json()) as { id: number }).id;

  // Only the name.
  expect((await admin.put(`/api/users/${kimId}`, { data: { displayName: "Kim L" } })).ok()).toBe(true);
  const refused = await admin.put(`/api/users/${kimId}`, { data: { noteLimit: 5 } });
  expect(refused.status()).toBe(400);
  expect(await errorOf(refused)).toBe("Only a guest's name can be changed.");

  // Turned off: logged out, and a new invite's link can't be used to join.
  expect((await admin.put(`/api/users/${kimId}`, { data: { disabled: true } })).ok()).toBe(true);
  expect((await kim.get("/api/me")).status()).toBe(401);
  expect((await pat.session.delete(`/api/teams/${home.id}/members/${kimId}`)).ok()).toBe(true);
  await invite(pat.session, club.id, "kim@example.com");
  const guestSide = await loggedOut(baseURL!);
  const answer = await guestSide.post("/api/guest-invite/join", { data: { token: await invitedToken(admin, "kim@example.com"), displayName: "Kim" } });
  expect(answer.status()).toBe(403);
});

/** Asks for an account on the sign-up page's route, and the admin confirms it: the new user's id. */
async function askAndConfirm(admin: APIRequestContext, baseURL: string, loginName: string, displayName: string, password: string): Promise<number> {
  const asked = await (await loggedOut(baseURL)).post("/api/account-requests", { data: { loginName, displayName, password } });
  expect(asked.status(), await asked.text()).toBe(201);
  const requests = (await (await admin.get("/api/users/requests")).json()) as { id: number; loginName: string }[];
  const request = requests.find((waiting) => waiting.loginName === loginName)!;
  const confirmed = await admin.post(`/api/users/requests/${request.id}/confirm`);
  expect(confirmed.status(), await confirmed.text()).toBe(201);
  return ((await confirmed.json()) as { user: { id: number } }).user.id;
}

test("a guest asks for an account: once confirmed, they're the same user, a member of their teams, and still logged in", async ({ page, baseURL }) => {
  const admin = page.request;
  const pat = await personSession(admin, baseURL!, "Pat Smith", "pat@example.com");
  const home = await createTeam(pat.session, "Home", "HM");
  const club = await createTeam(pat.session, "Book club", "BC");
  await invite(pat.session, home.id, "kim@example.com");
  const kim = await joined(baseURL!, await invitedToken(admin, "kim@example.com"), "Kim Lee");
  expect((await pat.session.post(`/api/teams/${club.id}/members`, { data: { loginName: "kim@example.com", role: "member" } })).status()).toBe(201);
  expect((await kim.post("/api/notes", { ...inTeam(home.id), data: { titleText: "Fix the gate", tagIds: [] } })).status()).toBe(201);
  const guestId = ((await (await kim.get("/api/me")).json()) as { id: number }).id;

  // A person's email is still refused on the sign-up page; a guest's isn't.
  const refused = await (await loggedOut(baseURL!)).post("/api/account-requests", { data: { loginName: "pat@example.com", displayName: "Pat", password: "a long password" } });
  expect(refused.status()).toBe(400);
  const userId = await askAndConfirm(admin, baseURL!, "kim@example.com", "Kim Lee-Smith", "a long password");
  expect(userId).toBe(guestId);

  // Still logged in, now as a person: their own (empty) notes, and a member of both teams.
  const me = (await (await kim.get("/api/me")).json()) as { displayName: string; guest?: boolean; teams: { displayName: string; role: string }[] };
  expect(me.guest).toBeUndefined();
  expect(me.displayName).toBe("Kim Lee-Smith");
  expect(me.teams.map((team) => [team.displayName, team.role])).toEqual([
    ["Book club", "member"],
    ["Home", "member"],
  ]);
  const own = await kim.get("/api/notes");
  expect(own.status(), await own.text()).toBe(200);
  expect(((await own.json()) as { notes: unknown[] }).notes).toEqual([]);
  expect((await kim.get("/api/me/stats")).status()).toBe(200);

  // The team admin sees them among the members, not the guests. The History keeps their change, under the name
  // they had when they made it (as after anyone changes their name).
  const [, homeTeam] = (await (await pat.session.get("/api/teams")).json()) as ApiTeam[];
  expect(homeTeam!.members.map((member) => [member.displayName, member.role])).toEqual([
    ["Pat Smith", "admin"],
    ["Kim Lee-Smith", "member"],
  ]);
  expect(homeTeam!.guests).toEqual([]);
  const history = (await (await pat.session.get("/api/history", inTeam(home.id))).json()) as { changes: { summary: string }[] };
  expect(history.changes.map((change) => change.summary)).toContain('Added "Fix the gate" (by Kim Lee)');

  // And they can log in with the password they chose.
  const login = await (await loggedOut(baseURL!)).post("/api/login", { data: { loginName: "kim@example.com", password: "a long password" } });
  expect(login.ok()).toBe(true);
});

test("confirming a request for an email with invites waiting makes the new account a member of those teams", async ({ page, baseURL }) => {
  const admin = page.request;
  const pat = await personSession(admin, baseURL!, "Pat Smith", "pat@example.com");
  const home = await createTeam(pat.session, "Home", "HM");
  const club = await createTeam(pat.session, "Book club", "BC");
  await invite(pat.session, home.id, "kim@example.com");
  await invite(pat.session, club.id, "kim@example.com");
  const token = await invitedToken(admin, "kim@example.com");
  // The Book club invite has run out: that team doesn't get them, but the invite goes.
  const clubInvite = ((await (await pat.session.get("/api/teams")).json()) as ApiTeam[]).find((team) => team.id === club.id)!.guests[0]!.inviteId!;
  await admin.post("/api/test/guest-invite-age", { data: { inviteId: clubInvite, byMs: 8 * DAY_MS } });

  await askAndConfirm(admin, baseURL!, "kim@example.com", "Kim Lee", "a long password");
  const teams = (await (await pat.session.get("/api/teams")).json()) as ApiTeam[];
  expect(teams.map((team) => [team.displayName, team.members.map((member) => member.displayName), team.guests.length])).toEqual([
    ["Book club", ["Pat Smith"], 0],
    ["Home", ["Pat Smith", "Kim Lee"], 0],
  ]);
  // The invite's link no longer works.
  expect(await errorOf(await (await loggedOut(baseURL!)).post("/api/guest-invite/check", { data: { token } }))).toBe(NOT_WORKING);
});
