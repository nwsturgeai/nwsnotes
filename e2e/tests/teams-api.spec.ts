import { request as newRequest, type APIRequestContext } from "@playwright/test";
import { expect, test } from "./fixtures";

/*
 * Team accounts through the API (see Specs/teams.md): creating teams, who is in them, and who can reach
 * a team's notebook and its Settings. The seed is the admin's own notebook: "Buy milk" is note 2.
 */

const BUY_MILK = 2;

interface ApiTeam {
  id: number;
  displayName: string;
  initials: string;
  role?: "admin" | "member";
  members: { userId: number; displayName: string; loginName: string; role: "admin" | "member" }[];
  noteLimit: number;
  binDays: number;
}
interface ApiNote {
  id: number;
  titleText?: string;
  tagIds: number[];
}
interface ApiData {
  notes: ApiNote[];
  categories: { id: number; name: string }[];
  tabs: { id: number; name: string }[];
}

/** A new person (made by the admin), logged in through the API. */
async function personSession(admin: APIRequestContext, baseURL: string, displayName: string, loginName: string): Promise<{ session: APIRequestContext; id: number }> {
  const made = await admin.post("/api/users", { data: { displayName, loginName } });
  expect(made.status()).toBe(201);
  const { user, password } = (await made.json()) as { user: { id: number }; password: string };
  const session = await newRequest.newContext({ baseURL });
  expect((await session.post("/api/login", { data: { loginName, password } })).ok()).toBe(true);
  return { session, id: user.id };
}

async function createTeam(session: APIRequestContext, displayName: string, initials: string): Promise<ApiTeam> {
  const made = await session.post("/api/teams", { data: { displayName, initials } });
  expect(made.status(), await made.text()).toBe(201);
  return (await made.json()) as ApiTeam;
}

async function addMember(session: APIRequestContext, teamId: number, loginName: string, role: "admin" | "member"): Promise<void> {
  const added = await session.post(`/api/teams/${teamId}/members`, { data: { loginName, role } });
  expect(added.status(), await added.text()).toBe(201);
}

/** The headers naming a team's notebook. */
const inTeam = (teamId: number) => ({ headers: { "X-Account": String(teamId) } });

const errorOf = async (response: { json(): Promise<unknown> }) => ((await response.json()) as { error: string }).error;

async function emailsTo(request: APIRequestContext, loginName: string): Promise<{ subject: string; text: string }[]> {
  return (await (await request.get(`/api/test/emails?to=${encodeURIComponent(loginName)}`)).json()) as { subject: string; text: string }[];
}

test("creating teams: a name and initials, the creator as team admin, and at most 5 each", async ({ page, baseURL }) => {
  const admin = page.request;
  const pat = await personSession(admin, baseURL!, "Pat Smith", "pat@example.com");

  // A name and initials are needed, with the usual rules.
  let refused = await pat.session.post("/api/teams", { data: { displayName: " ", initials: "HM" } });
  expect(refused.status()).toBe(400);
  expect(await errorOf(refused)).toBe("A team's name must be 1 to 60 characters.");
  refused = await pat.session.post("/api/teams", { data: { displayName: "Home", initials: "a b" } });
  expect(refused.status()).toBe(400);
  expect(await errorOf(refused)).toBe("A team's initials must be 1 to 3 letters, numbers or symbols, with no spaces.");

  const home = await createTeam(pat.session, " Home ", "hm");
  expect(home).toMatchObject({ displayName: "Home", initials: "HM", role: "admin", noteLimit: 1000 });
  expect(home.members).toEqual([{ userId: pat.id, displayName: "Pat Smith", loginName: "pat@example.com", role: "admin" }]);

  // Teams share the people's numbering, but aren't people: the users page doesn't list them.
  const sam = await personSession(admin, baseURL!, "Sam Jones", "sam@example.com");
  expect(sam.id).toBeGreaterThan(home.id);
  const listed = (await (await admin.get("/api/users")).json()) as { id: number }[];
  expect(listed.map((user) => user.id)).not.toContain(home.id);

  // At most 5 each, ever.
  for (const name of ["Work", "Allotment", "Choir", "Book club"]) await createTeam(pat.session, name, name[0]!);
  refused = await pat.session.post("/api/teams", { data: { displayName: "Sixth", initials: "S" } });
  expect(refused.status()).toBe(409);
  expect(await errorOf(refused)).toBe("You've already created 5 teams, the most you can.");

  // GET /api/me lists them by name, for the account menu.
  const me = (await (await pat.session.get("/api/me")).json()) as { teams: { displayName: string; role: string }[] };
  expect(me.teams.map((team) => team.displayName)).toEqual(["Allotment", "Book club", "Choir", "Home", "Work"]);
  expect(me.teams.every((team) => team.role === "admin")).toBe(true);

  // The site admin has no cap.
  for (let n = 1; n <= 6; n++) await createTeam(admin, `Admin team ${n}`, `A${n}`);
});

test("who is in a team: adding, roles, removing and leaving, with emails", async ({ page, baseURL }) => {
  const admin = page.request;
  const pat = await personSession(admin, baseURL!, "Pat Smith", "pat@example.com");
  const sam = await personSession(admin, baseURL!, "Sam Jones", "sam@example.com");
  const lee = await personSession(admin, baseURL!, "Lee Brown", "lee@example.com");
  const home = await createTeam(pat.session, "Home", "HM");

  // Only existing accounts, by email, and only once. An email with no account can be invited as a guest instead (see guests-api.spec.ts).
  let refused = await pat.session.post(`/api/teams/${home.id}/members`, { data: { loginName: "nobody@example.com", role: "member" } });
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toEqual({ guestInvite: true, error: "There's no nwsnotes account for that address." });
  await addMember(pat.session, home.id, "Sam@Example.com", "member");
  refused = await pat.session.post(`/api/teams/${home.id}/members`, { data: { loginName: "sam@example.com", role: "admin" } });
  expect(await errorOf(refused)).toBe("Sam Jones is already in this team.");

  // Sam is emailed, with a link to the team's notes.
  const [added] = await emailsTo(admin, "sam@example.com");
  expect(added!.subject).toBe("You've been added to the Home team on nwsnotes");
  expect(added!.text).toContain("Pat Smith has added you to the team Home on nwsnotes, as a member.");
  expect(added!.text).toContain(`${baseURL}/team/${home.id}/`);
  expect(added!.text).not.toContain("As a team admin");

  // Sam sees the team and who is in it, but as a member can't change it.
  const samsTeams = (await (await sam.session.get("/api/teams")).json()) as ApiTeam[];
  expect(samsTeams.map((team) => [team.displayName, team.role, team.members.map((m) => [m.displayName, m.role])])).toEqual([
    ["Home", "member", [["Pat Smith", "admin"], ["Sam Jones", "member"]]],
  ]);
  refused = await sam.session.post(`/api/teams/${home.id}/members`, { data: { loginName: "lee@example.com", role: "member" } });
  expect(refused.status()).toBe(403);
  expect((await sam.session.put(`/api/teams/${home.id}`, { data: { displayName: "Ours" } })).status()).toBe(403);

  // Someone not in it can't see it or change it: it's as if it weren't there.
  expect((await (await lee.session.get("/api/teams")).json()) as ApiTeam[]).toEqual([]);
  expect((await lee.session.put(`/api/teams/${home.id}`, { data: { displayName: "Mine" } })).status()).toBe(404);
  expect((await lee.session.post(`/api/teams/${home.id}/members`, { data: { loginName: "lee@example.com", role: "admin" } })).status()).toBe(404);
  expect((await lee.session.delete(`/api/teams/${home.id}/members/${lee.id}`)).status()).toBe(404);

  // A team always keeps a team admin.
  refused = await pat.session.put(`/api/teams/${home.id}/members/${pat.id}`, { data: { role: "member" } });
  expect(refused.status()).toBe(400);
  expect(await errorOf(refused)).toBe("A team must have at least one team admin.");
  expect((await pat.session.delete(`/api/teams/${home.id}/members/${pat.id}`)).status()).toBe(400);

  // Pat changes the name, makes Sam a team admin, adds Lee, then leaves.
  const renamed = await pat.session.put(`/api/teams/${home.id}`, { data: { displayName: "Our home", initials: "oh" } });
  expect(((await renamed.json()) as ApiTeam)).toMatchObject({ displayName: "Our home", initials: "OH" });
  expect((await pat.session.put(`/api/teams/${home.id}/members/${sam.id}`, { data: { role: "admin" } })).ok()).toBe(true);
  await addMember(pat.session, home.id, "lee@example.com", "admin");
  const [leeAdded] = await emailsTo(admin, "lee@example.com");
  expect(leeAdded!.text).toContain("as a team admin.");
  expect(leeAdded!.text).toContain("As a team admin, you can also change the team's name, initials, settings and members, on the Teams page.");
  expect((await pat.session.delete(`/api/teams/${home.id}/members/${pat.id}`)).ok()).toBe(true);
  expect((await (await pat.session.get("/api/teams")).json()) as ApiTeam[]).toEqual([]);

  // Each team admin is emailed that Pat left; no other emails are sent for these changes.
  for (const loginName of ["sam@example.com", "lee@example.com"]) {
    const left = (await emailsTo(admin, loginName)).filter((email) => email.subject === "Pat Smith has left the Our home team");
    expect(left).toHaveLength(1);
    expect(left[0]!.text).toContain("Pat Smith (pat@example.com) has left the team Our home on nwsnotes, and can no longer see its notes.");
    expect(left[0]!.text).toContain(`${baseURL}/teams`);
  }
  expect(await emailsTo(admin, "pat@example.com")).toEqual([]);

  // A team admin removes Lee; nobody is emailed.
  const before = (await emailsTo(admin, "lee@example.com")).length;
  expect((await sam.session.delete(`/api/teams/${home.id}/members/${lee.id}`)).ok()).toBe(true);
  expect(await emailsTo(admin, "lee@example.com")).toHaveLength(before);
  expect(await emailsTo(admin, "sam@example.com")).toHaveLength(2);
  const after = (await (await sam.session.get("/api/teams")).json()) as ApiTeam[];
  expect(after[0]!.members.map((m) => m.displayName)).toEqual(["Sam Jones"]);
});

test("a team's notebook: its members' notes, its admins' Settings, and nobody else", async ({ page, baseURL }) => {
  const admin = page.request;
  const pat = await personSession(admin, baseURL!, "Pat Smith", "pat@example.com");
  const sam = await personSession(admin, baseURL!, "Sam Jones", "sam@example.com");
  const lee = await personSession(admin, baseURL!, "Lee Brown", "lee@example.com");
  const home = await createTeam(pat.session, "Home", "HM");
  await addMember(pat.session, home.id, "sam@example.com", "member");
  const team = inTeam(home.id);

  // A note added in the team is in the team's notebook, not Pat's own.
  const added = await pat.session.post("/api/notes", { data: { titleText: "Fix the gate", tagIds: [] }, ...team });
  expect(added.status(), await added.text()).toBe(201);
  const gate = (await added.json()) as ApiNote;
  const teamData = (await (await pat.session.get("/api/notes", team)).json()) as ApiData;
  expect(teamData.notes.map((note) => note.titleText)).toEqual(["Fix the gate"]);
  expect(((await (await pat.session.get("/api/notes")).json()) as ApiData).notes).toEqual([]);

  // Sam, a member, works on the team's notes, and the History says who made each change.
  expect(((await (await sam.session.get("/api/notes", team)).json()) as ApiData).notes.map((note) => note.id)).toEqual([gate.id]);
  const edited = await sam.session.put(`/api/notes/${gate.id}`, { data: { titleText: "Fix the gate latch", tagIds: gate.tagIds }, ...team });
  expect(edited.ok(), await edited.text()).toBe(true);
  expect((await sam.session.put(`/api/notes/${gate.id}/lifetime`, { data: { lifetime: "Waiting" }, ...team })).ok()).toBe(true);
  const history = (await (await pat.session.get("/api/history", team)).json()) as { changes: { summary: string }[] };
  expect(history.changes.map((change) => change.summary)).toEqual([
    'Set "Fix the gate latch" to Waiting (by Sam Jones)',
    'Edited "Fix the gate latch" (by Sam Jones)',
    'Added "Fix the gate" (by Pat Smith)',
  ]);
  // Not in Sam's own notebook: without the header, the note can't be reached.
  expect((await sam.session.put(`/api/notes/${gate.id}/lifetime`, { data: { lifetime: "Active" } })).status()).toBe(404);

  // But a member can't change the team's Settings.
  const adminsOnly = "Only the team's admins can change this.";
  for (const response of [
    await sam.session.post("/api/categories", { data: { name: "Rooms", multiSelect: false, tags: [{ name: "Kitchen" }] }, ...team }),
    await sam.session.post("/api/tabs", { data: { name: "Jobs", categories: [] }, ...team }),
    await sam.session.get("/api/history", team),
    await sam.session.get("/api/notes/download", team),
    await sam.session.post("/api/notes/empty-bin", { data: {}, ...team }),
    await sam.session.put("/api/me/bin-days", { data: { binDays: 10 }, ...team }),
  ]) {
    expect(response.status()).toBe(403);
    expect(await errorOf(response)).toBe(adminsOnly);
  }

  // Pat, its team admin, can; the team's settings are its own, not Pat's.
  const madeRooms = await pat.session.post("/api/categories", { data: { name: "Rooms", multiSelect: false, tags: [{ name: "Kitchen" }] }, ...team });
  expect(madeRooms.status()).toBe(201);
  const kitchen = (await madeRooms.json()) as { id: number; tags: { id: number }[] };
  const jobs = { name: "Jobs", categories: [{ categoryId: kitchen.id, tagIds: [kitchen.tags[0]!.id] }] };
  expect((await pat.session.post("/api/tabs", { data: jobs, ...team })).status()).toBe(201);
  const binDays = await pat.session.put("/api/me/bin-days", { data: { binDays: 10 }, ...team });
  expect(((await binDays.json()) as ApiTeam)).toMatchObject({ id: home.id, binDays: 10 });
  expect(((await (await pat.session.get("/api/me")).json()) as { binDays: number }).binDays).not.toBe(10);
  expect((await pat.session.get("/api/notes/download", team)).ok()).toBe(true);
  const teamNow = (await (await pat.session.get("/api/notes", team)).json()) as ApiData;
  expect(teamNow.categories.map((category) => category.name)).toEqual(["Rooms", "Lifetime"]);
  expect(teamNow.tabs.map((tab) => tab.name)).toEqual(["Jobs"]);
  expect(((await (await pat.session.get("/api/notes")).json()) as ApiData).categories.map((category) => category.name)).toEqual(["Lifetime"]);

  // Teams can't share tags.
  const rooms = teamNow.categories[0]!;
  const share = await pat.session.get(`/api/tags/${rooms.id}/shares`, team);
  expect(share.status()).toBe(400);
  expect(await errorOf(share)).toBe("Teams can't share tags yet.");

  // Lee, not in the team, can't reach it at all, by its header or by a note's id.
  for (const response of [
    await lee.session.get("/api/notes", team),
    await lee.session.put(`/api/notes/${gate.id}/lifetime`, { data: { lifetime: "Active" }, ...team }),
    await lee.session.put(`/api/notes/${gate.id}/lifetime`, { data: { lifetime: "Active" } }),
    await lee.session.post("/api/categories", { data: { name: "Mine", multiSelect: false, tags: [] }, ...team }),
    await lee.session.get("/api/history", team),
  ]) {
    expect(response.status()).toBe(404);
  }
  // Nor by naming another person's notebook, or something that isn't an id.
  expect((await lee.session.get("/api/notes", inTeam(pat.id))).status()).toBe(404);
  expect((await lee.session.get("/api/notes", { headers: { "X-Account": "home" } })).status()).toBe(404);
  // A person's own id is their own notebook, as without the header.
  expect((await lee.session.get("/api/notes", inTeam(lee.id))).ok()).toBe(true);

  // Taken out of the team, Sam can no longer reach it.
  expect((await pat.session.delete(`/api/teams/${home.id}/members/${sam.id}`)).ok()).toBe(true);
  expect((await sam.session.get("/api/notes", team)).status()).toBe(404);
  // The admin's own notes were never part of it.
  expect(((await (await admin.get("/api/notes")).json()) as ApiData).notes.map((note) => note.id)).toContain(BUY_MILK);
});

test("the site admin manages any team, without seeing its notes", async ({ page, baseURL }) => {
  const admin = page.request;
  const pat = await personSession(admin, baseURL!, "Pat Smith", "pat@example.com");
  await personSession(admin, baseURL!, "Sam Jones", "sam@example.com");
  const home = await createTeam(pat.session, "Home", "HM");
  const team = inTeam(home.id);
  const note = (await (await pat.session.post("/api/notes", { data: { titleText: "Fix the gate", tagIds: [] }, ...team })).json()) as ApiNote;
  const madeRooms = await pat.session.post("/api/categories", { data: { name: "Rooms", multiSelect: false, tags: [{ name: "Kitchen" }] }, ...team });
  const kitchen = (await madeRooms.json()) as { id: number; tags: { id: number }[] };

  // At first, only the teams they're in; with "Show all teams", every one (only for the site admin).
  expect((await (await admin.get("/api/teams")).json()) as ApiTeam[]).toEqual([]);
  const all = (await (await admin.get("/api/teams?all=1")).json()) as ApiTeam[];
  expect(all.map((t) => [t.displayName, t.role, t.members.map((m) => m.displayName)])).toEqual([["Home", undefined, ["Pat Smith"]]]);
  expect((await pat.session.get("/api/teams?all=1")).status()).toBe(403);

  // The team's Settings: its categories and tabs, but no notes, nor its History or backup.
  const view = (await (await admin.get("/api/notes", team)).json()) as ApiData & { noteOrder: number[] };
  expect(view.notes).toEqual([]);
  expect(view.noteOrder).toEqual([]);
  expect(view.categories.map((category) => category.name)).toEqual(["Rooms", "Lifetime"]);
  const tab = await admin.post("/api/tabs", { data: { name: "Jobs", categories: [{ categoryId: kitchen.id, tagIds: [kitchen.tags[0]!.id] }] }, ...team });
  expect(tab.status(), await tab.text()).toBe(201);
  for (const response of [
    await admin.put(`/api/notes/${note.id}/lifetime`, { data: { lifetime: "Waiting" }, ...team }),
    await admin.post("/api/notes", { data: { titleText: "Spy", tagIds: [] }, ...team }),
    await admin.get("/api/history", team),
    await admin.get("/api/notes/download", team),
  ]) {
    expect(response.status()).toBe(404);
  }

  // Its name, members and note limit. Only the site admin sets the note limit.
  const changed = await admin.put(`/api/teams/${home.id}`, { data: { displayName: "Our home", noteLimit: 50 } });
  expect(((await changed.json()) as ApiTeam)).toMatchObject({ displayName: "Our home", noteLimit: 50 });
  const refused = await pat.session.put(`/api/teams/${home.id}`, { data: { noteLimit: 5000 } });
  expect(refused.status()).toBe(403);
  await addMember(admin, home.id, "sam@example.com", "admin");
  expect((await admin.put(`/api/teams/${home.id}/members/${pat.id}`, { data: { role: "member" } })).ok()).toBe(true);

  // Added as a member, they can read its notes like anyone in it.
  await addMember(admin, home.id, "admin@example.com", "member");
  expect(((await (await admin.get("/api/notes", team)).json()) as ApiData).notes.map((n) => n.titleText)).toEqual(["Fix the gate"]);
});
