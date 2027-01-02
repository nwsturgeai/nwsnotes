import type { APIRequestContext, Browser, BrowserContext, Locator, Page } from "@playwright/test";
import { accountButton, expect, expectTitles, logIn, noteRow, noteTitles, openNotes, openSettings, test } from "./fixtures";

/*
 * Teams (see Specs/teams.md): the Teams page, opened from the account menu, creating teams and changing who
 * is in them; and switching to a team's notes and back, by the account menu and by address.
 */

/** Another device: a new browser context, with this project's screen and settings, logged out. */
async function newDevice(browser: Browser): Promise<BrowserContext> {
  const use = test.info().project.use;
  return browser.newContext({
    baseURL: use.baseURL,
    viewport: use.viewport,
    hasTouch: use.hasTouch,
    isMobile: use.isMobile,
    userAgent: use.userAgent,
    timezoneId: use.timezoneId,
    locale: use.locale,
    serviceWorkers: "block",
    storageState: { cookies: [], origins: [] },
  });
}

/** The admin adds a person through the API; returns their id and generated password. */
async function addPerson(request: APIRequestContext, displayName: string, loginName: string): Promise<{ id: number; password: string }> {
  const response = await request.post("/api/users", { data: { displayName, loginName } });
  expect(response.status()).toBe(201);
  const { user, password } = (await response.json()) as { user: { id: number }; password: string };
  return { id: user.id, password };
}

/** A page on a new device, logged in as this person and showing their notes. */
async function loggedIn(browser: Browser, loginName: string, password: string): Promise<Page> {
  const page = await (await newDevice(browser)).newPage();
  await page.goto("/");
  await logIn(page, loginName, password);
  await expect(accountButton(page)).toBeVisible();
  return page;
}

/** Opens the Teams page from the account menu. */
async function openTeams(page: Page) {
  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Teams…" }).click();
  await expect(page.getByRole("heading", { name: "Teams", level: 1 })).toBeVisible();
}

/** A team on the Teams page, by name. */
function teamItem(page: Page, name: string): Locator {
  return page.getByRole("list", { name: "Teams" }).getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) }).first();
}

/** Who is in a team, as listed on the Teams page: "name role" for each. */
function members(page: Page, name: string): Locator {
  return page.getByRole("list", { name: `Who is in ${name}` }).getByRole("listitem");
}

test("the account menu opens the Teams page, where anyone can create a team", async ({ page }) => {
  await openNotes(page);
  await accountButton(page).click();
  await expect(page.getByRole("menu", { name: "Account menu" }).getByRole("menuitem")).toHaveText(["Settings", "Teams…"]);
  await page.getByRole("menuitem", { name: "Teams…" }).click();
  await expect(page).toHaveURL(/\/teams$/);
  await expect(page.getByRole("heading", { name: "Teams", level: 1 })).toBeVisible();
  await expect(page.getByText("You're not in any teams yet.")).toBeVisible();

  // The name and initials are checked first.
  const create = page.getByRole("button", { name: "Create" });
  await create.click();
  await expect(page.getByRole("alert")).toHaveText("Please enter the team's name.");
  await page.getByLabel("Team name").fill("Home");
  await page.getByLabel("Initials").fill("h m");
  await create.click();
  await expect(page.getByRole("alert")).toHaveText("A team's initials must be 1 to 3 letters, numbers or symbols, with no spaces.");

  await page.getByLabel("Initials").fill("hm");
  await create.click();
  const home = teamItem(page, "Home");
  await expect(home).toContainText("HM");
  await expect(home.locator(".user-names .user-label")).toHaveText("Team admin");
  await expect(members(page, "Home")).toHaveCount(1);
  await expect(members(page, "Home").first()).toContainText("Admin");
  await expect(page.getByLabel("Team name")).toHaveValue("");

  // Its name and initials can be changed.
  await home.getByRole("button", { name: "Edit name and initials" }).click();
  await home.getByLabel("Team name").fill("Our home");
  await home.getByLabel("Initials").fill("oh");
  await home.getByRole("button", { name: "Save" }).click();
  await expect(teamItem(page, "Our home")).toContainText("OH");

  // It stays after a reload, and "← Notes" goes back.
  await page.reload();
  await expect(teamItem(page, "Our home")).toBeVisible();
  await page.getByRole("link", { name: "← Notes" }).click();
  await expect(accountButton(page)).toBeVisible();
});

test("a team admin adds people, changes their roles and removes them; a member can only leave", async ({ page, browser }) => {
  const pat = await addPerson(page.request, "Pat Smith", "pat@example.com");
  await addPerson(page.request, "Sam Jones", "sam@example.com");
  expect((await page.request.post("/api/teams", { data: { displayName: "Home", initials: "HM" } })).status()).toBe(201);
  await openNotes(page);
  await openTeams(page);
  const home = teamItem(page, "Home");

  // Someone without an account is offered as a guest instead (see guests.spec.ts): not now.
  const email = home.getByLabel("Add someone by their email");
  await email.fill("nobody@example.com");
  await home.getByRole("button", { name: "Add" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Invite nobody@example.com as a guest?");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: /^Guests/ })).toBeHidden();

  await email.fill("pat@example.com");
  await home.getByRole("button", { name: "Add" }).click();
  await expect(members(page, "Home")).toHaveCount(2);
  await expect(email).toHaveValue("");
  await email.fill("sam@example.com");
  await home.getByLabel("As").selectOption("Team admin");
  await home.getByRole("button", { name: "Add" }).click();
  await expect(members(page, "Home")).toHaveCount(3);
  await expect(home.getByLabel("Sam Jones's role")).toHaveValue("admin");
  await expect(home.getByLabel("Pat Smith's role")).toHaveValue("member");

  // Pat, a member, sees who is in it but can't change it, and can leave.
  const patPage = await loggedIn(browser, "pat@example.com", pat.password);
  await openTeams(patPage);
  const patsHome = teamItem(patPage, "Home");
  await expect(patsHome.locator(".user-names .user-label")).toHaveText("Member");
  await expect(members(patPage, "Home")).toHaveText([/Admin.*Team admin/, /Sam Jones.*Team admin/, /Pat Smith.*Member/]);
  await expect(patsHome.getByRole("button", { name: "Edit name and initials" })).toHaveCount(0);
  await expect(patsHome.getByLabel("Add someone by their email")).toHaveCount(0);
  await expect(patsHome.getByRole("button", { name: "Remove" })).toHaveCount(0);

  // The admin makes Sam a member again, then removes them (after asking).
  await home.getByLabel("Sam Jones's role").selectOption("Member");
  await expect(home.getByLabel("Sam Jones's role")).toHaveValue("member");
  await members(page, "Home").filter({ hasText: "Sam Jones" }).getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("dialog")).toContainText("Remove Sam Jones from Home? They'll no longer see its notes.");
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(members(page, "Home")).toHaveCount(2);

  // Pat leaves.
  await patsHome.getByRole("button", { name: "Leave team" }).click();
  await expect(patPage.getByRole("dialog")).toContainText("Leave Home? You'll no longer see its notes.");
  await patPage.getByRole("dialog").getByRole("button", { name: "Leave team" }).click();
  await expect(patPage.getByText("You're not in any teams yet.")).toBeVisible();
  // The admin's page shows it without a reload.
  await expect(members(page, "Home")).toHaveCount(1);

  // The last team admin can't leave.
  await home.getByRole("button", { name: "Leave team" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Leave team" }).click();
  await expect(home.getByRole("alert")).toHaveText("A team must have at least one team admin.");
  await patPage.context().close();
});

test("the site admin can show every team, and manage one they're not in", async ({ page, browser }) => {
  const pat = await addPerson(page.request, "Pat Smith", "pat@example.com");
  const patPage = await loggedIn(browser, "pat@example.com", pat.password);
  await openTeams(patPage);
  // Only the site admin has "Show all teams".
  await expect(patPage.getByRole("button", { name: "Show all teams" })).toHaveCount(0);
  await patPage.getByLabel("Team name").fill("Allotment");
  await patPage.getByLabel("Initials").fill("AL");
  await patPage.getByRole("button", { name: "Create" }).click();
  await expect(teamItem(patPage, "Allotment")).toBeVisible();

  await openNotes(page);
  await openTeams(page);
  await expect(page.getByText("You're not in any teams yet.")).toBeVisible();
  await page.getByRole("button", { name: "Show all teams" }).click();
  const allotment = teamItem(page, "Allotment");
  await expect(allotment.locator(".user-names .user-label")).toHaveText("Not in it");
  await expect(allotment).toContainText("Note limit: 1,000");
  await expect(allotment.getByRole("button", { name: "Leave team" })).toHaveCount(0);

  // Its Settings, though not in it: nothing of its notes (History, Backup, the Lifetime buttons).
  await allotment.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings for Allotment", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Categories", level: 2 })).toBeVisible();
  for (const heading of ["History", "Backup"]) await expect(page.getByRole("heading", { name: heading, level: 2 })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Empty Bin/ })).toHaveCount(0);
  // Nor its notes.
  await page.goto(new URL(page.url()).pathname.replace(/settings$/, ""));
  await expect(page.getByText("You're not a member of this team.", { exact: true })).toBeVisible();
  await page.goto("/teams");
  await page.getByRole("button", { name: "Show all teams" }).click();

  // The note limit, and adding themselves.
  await allotment.getByRole("button", { name: "Edit name and initials" }).click();
  await allotment.getByLabel("Note limit").fill("200");
  await allotment.getByRole("button", { name: "Save" }).click();
  await expect(allotment).toContainText("Note limit: 200");
  await allotment.getByLabel("Add someone by their email").fill("admin@example.com");
  await allotment.getByRole("button", { name: "Add" }).click();
  await expect(members(page, "Allotment")).toHaveCount(2);
  await expect(allotment.locator(".user-names .user-label")).toHaveText("Member");
  await patPage.context().close();
});

/** Creates a team as whoever `request` is logged in as; returns its id. */
async function createTeam(request: APIRequestContext, displayName: string, initials: string): Promise<number> {
  const response = await request.post("/api/teams", { data: { displayName, initials } });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { id: number }).id;
}

/** Adds a note to a team's notebook through the API. */
async function addTeamNote(request: APIRequestContext, teamId: number, titleText: string) {
  const response = await request.post("/api/notes", { data: { titleText, tagIds: [] }, headers: { "X-Account": String(teamId) } });
  expect(response.ok()).toBe(true);
}

/** The account menu's items, opened from the account button. */
async function menuItems(page: Page): Promise<Locator> {
  await accountButton(page).click();
  return page.getByRole("menu", { name: "Account menu" }).locator("[role^=menuitem]");
}

test("the account menu switches to a team's notes and back to Personal", async ({ page }) => {
  const home = await createTeam(page.request, "Home", "HM");
  await createTeam(page.request, "Allotment", "AL");
  await addTeamNote(page.request, home, "Fix the gate");
  await openNotes(page);
  const personalInitials = await accountButton(page).textContent();
  const personalTitles = await noteTitles(page);

  // The teams, alphabetically, after a divider.
  await expect(await menuItems(page)).toHaveText(["Settings", "Teams…", "Allotment", "Home"]);
  await expect(page.getByRole("menu", { name: "Account menu" }).getByRole("separator")).toHaveCount(1);
  await page.getByRole("menuitemradio", { name: "Home" }).click();
  await expect(page).toHaveURL(new RegExp(`/team/${home}/$`));
  await expect(accountButton(page)).toHaveText("HM");
  await expectTitles(page, ["Fix the gate"]);

  // In a team: Personal first, and the team ticked.
  await expect(await menuItems(page)).toHaveText(["Personal", "Settings", "Teams…", /Allotment/, /Home/]);
  await expect(page.getByRole("menuitemradio", { name: "Home" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("menuitemradio", { name: "Allotment" })).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Escape");

  // A reload stays in the team, and opening the app in a new browser tab with no team in the address (as
  // the home screen icon does) opens the last account viewed.
  await page.reload();
  await expect(accountButton(page)).toHaveText("HM");
  const newTab = await page.context().newPage();
  await newTab.goto("/");
  await expect(newTab).toHaveURL(new RegExp(`/team/${home}/$`));
  await expectTitles(newTab, ["Fix the gate"]);
  await newTab.close();

  // Personal switches back.
  await (await menuItems(page)).filter({ hasText: "Personal" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page).not.toHaveURL(/team/);
  await expect(accountButton(page)).toHaveText(personalInitials!);
  await expectTitles(page, personalTitles);

  // Back goes to the team's notes again.
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/team/${home}/$`));
  await expect(accountButton(page)).toHaveText("HM");
  await expectTitles(page, ["Fix the gate"]);

  // The menu's Settings is always the person's own, even in a team.
  await openSettings(page);
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Reminders" })).toBeVisible();
});

test("a team admin opens the team's Settings from the Teams page", async ({ page }) => {
  const home = await createTeam(page.request, "Home", "HM");
  await openNotes(page);
  await openTeams(page);
  await teamItem(page, "Home").getByRole("button", { name: "Settings" }).click();
  await expect(page).toHaveURL(new RegExp(`/team/${home}/settings$`));
  await expect(page.getByRole("heading", { name: "Settings for Home", level: 1 })).toBeVisible();
  // Only the notebook's own settings: nothing of the person's own, nor kept on this device.
  for (const heading of ["Lifetime", "Filters", "Categories", "Tabs", "History", "Backup"]) {
    await expect(page.getByRole("heading", { name: heading, level: 2 })).toBeVisible();
  }
  for (const heading of ["Reminders", "Text messages", "Alexa", "Google Calendar", "Connected apps", "Account", "App version"]) {
    await expect(page.getByRole("heading", { name: heading, level: 2 })).toHaveCount(0);
  }
  await expect(page.getByRole("switch", { name: "Stylus mode" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Download backup" })).toHaveAttribute("href", `/api/notes/download?account=${home}`);

  // Its Lifetime settings are the team's, not the person's.
  await page.getByLabel("Notes in the Bin are deleted after").fill("12");
  await page.getByLabel("Notes in the Bin are deleted after").press("Enter");
  await expect(page.getByText("Notes will be deleted after 12 days in the bin.")).toBeVisible();
  const teams = (await (await page.request.get("/api/teams")).json()) as { id: number; binDays: number }[];
  expect(teams.find((team) => team.id === home)?.binDays).toBe(12);
  expect(((await (await page.request.get("/api/me")).json()) as { binDays?: number }).binDays).not.toBe(12);

  // "← Notes" goes to the team's notes; Open on the Teams page does too.
  await page.getByRole("link", { name: "← Notes" }).click();
  await expect(page).toHaveURL(new RegExp(`/team/${home}/$`));
  await expect(accountButton(page)).toHaveText("HM");
  await openTeams(page);
  await teamItem(page, "Home").getByRole("button", { name: "Open" }).click();
  await expect(page).toHaveURL(new RegExp(`/team/${home}/$`));
});

test("a member sees the team's changes live, can't open its Settings, and is switched to Personal when removed", async ({ page, browser }) => {
  const pat = await addPerson(page.request, "Pat Smith", "pat@example.com");
  const home = await createTeam(page.request, "Home", "HM");
  expect((await page.request.post(`/api/teams/${home}/members`, { data: { loginName: "pat@example.com", role: "member" } })).ok()).toBe(true);
  await addTeamNote(page.request, home, "Fix the gate");

  const patPage = await loggedIn(browser, "pat@example.com", pat.password);
  await (await menuItems(patPage)).filter({ hasText: "Home" }).click();
  await expect(accountButton(patPage)).toHaveText("HM");
  await expectTitles(patPage, ["Fix the gate"]);

  // A change someone else makes shows straight away.
  await addTeamNote(page.request, home, "Paint the shed");
  await expect.poll(async () => (await noteTitles(patPage)).sort()).toEqual(["Fix the gate", "Paint the shed"]);

  // A member can't open the team's Settings; the Teams page gives them no Settings button either.
  await patPage.goto(`/team/${home}/settings`);
  await expect(patPage.getByRole("heading", { name: "Team admins only" })).toBeVisible();
  await openTeamsFromAddress(patPage);
  await expect(teamItem(patPage, "Home").getByRole("button", { name: "Settings" })).toHaveCount(0);
  await teamItem(patPage, "Home").getByRole("button", { name: "Open" }).click();
  await expectTitles(patPage, ["Fix the gate", "Paint the shed"]);

  // Taken out of the team while viewing it: back to Personal, saying why.
  expect((await page.request.delete(`/api/teams/${home}/members/${pat.id}`)).ok()).toBe(true);
  await expect(patPage).not.toHaveURL(/team/);
  await expect(patPage.getByText("You're no longer in Home, so you're back in your Personal notes.")).toBeVisible();
  await expect(accountButton(patPage)).not.toHaveText("HM");
  await expect(await menuItems(patPage)).toHaveText(["Settings", "Teams…"]);

  // Its address now says they're not in it, and plain "/" opens their Personal notes.
  await patPage.goto(`/team/${home}/`);
  await expect(patPage.getByText("You're not a member of this team.")).toBeVisible();
  await patPage.getByRole("link", { name: "Go to your Personal notes" }).click();
  await expect(accountButton(patPage)).toBeVisible();
  await expect(patPage).not.toHaveURL(/team/);
  await patPage.context().close();
});

/** Opens the Teams page by its address (from a page with no account menu). */
test("a change made in a team while offline is sent to the team's notes", async ({ page, context }) => {
  // Syncing waits for the app's next check on the server (every 15 seconds), so allow time on a slow machine.
  test.setTimeout(90_000);
  const home = await createTeam(page.request, "Home", "HM");
  await addTeamNote(page.request, home, "Fix the gate");
  await page.goto(`/team/${home}/`);
  await expectTitles(page, ["Fix the gate"]);

  await context.setOffline(true);
  const box = page.getByRole("textbox", { name: "New note" });
  await box.fill("Written in the team offline");
  await box.press("Enter");
  await expect(page.getByRole("banner").getByRole("img", { name: /^Offline/ })).toBeVisible();
  // The account can't be switched offline.
  await expect(accountButton(page)).toHaveAttribute("aria-disabled", "true");

  await context.setOffline(false);
  const titles = async (headers: Record<string, string>) =>
    ((await (await page.request.get("/api/notes", { headers })).json()) as { notes: { titleText?: string }[] }).notes.map((note) => note.titleText);
  await expect.poll(() => titles({ "X-Account": String(home) }), { timeout: 45_000 }).toContain("Written in the team offline");
  expect(await titles({})).not.toContain("Written in the team offline");
});

test("a team's changes waiting from offline are counted by logging out, and sent from a page showing another account", async ({ page, context }) => {
  test.setTimeout(90_000);
  const home = await createTeam(page.request, "Home", "HM");
  await addTeamNote(page.request, home, "Fix the gate");
  await page.goto(`/team/${home}/`);
  await expectTitles(page, ["Fix the gate"]);

  // A change in the team, made offline.
  await context.setOffline(true);
  const box = page.getByRole("textbox", { name: "New note" });
  await box.fill("Written in the team offline");
  await box.press("Enter");
  await expect(page.getByRole("banner").getByRole("img", { name: /^Offline/ })).toBeVisible();

  // Back online, but the server won't take new notes for now, so it stays waiting.
  await context.route("**/api/notes", (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"Not now."}' }) : route.continue(),
  );
  await context.setOffline(false);
  await page.close();

  // Logging out, from the Personal Settings, counts the team's waiting change too.
  const personal = await context.newPage();
  await personal.goto("/settings");
  await expect(personal.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
  await personal.getByRole("button", { name: "Log out" }).click();
  await expect(personal.getByRole("dialog")).toContainText("1 change hasn't been saved to the server yet. Log out anyway and lose them?");
  await personal.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

  // Once the server takes it, the page showing Personal sends the team's change, to the team.
  await context.unroute("**/api/notes");
  await personal.goto("/");
  await expect(personal).not.toHaveURL(/team/);
  await expect(personal.getByText("1 offline change saved.")).toBeVisible({ timeout: 30_000 });
  const titles = async (headers: Record<string, string>) =>
    ((await (await personal.request.get("/api/notes", { headers })).json()) as { notes: { titleText?: string }[] }).notes.map((note) => note.titleText);
  expect(await titles({ "X-Account": String(home) })).toContain("Written in the team offline");
  expect(await titles({})).not.toContain("Written in the team offline");

  // Nothing waits now, so logging out doesn't ask.
  await openSettings(personal);
  await personal.getByRole("button", { name: "Log out" }).click();
  await expect(personal.getByRole("button", { name: "Log in" })).toBeVisible();
});

test("two people editing a team's long note: the padlock says who has it, and the History who changed it", async ({ page, browser }) => {
  const pat = await addPerson(page.request, "Pat Smith", "pat@example.com");
  const home = await createTeam(page.request, "Home", "HM");
  expect((await page.request.post(`/api/teams/${home}/members`, { data: { loginName: "pat@example.com", role: "member" } })).ok()).toBe(true);
  const added = await page.request.post("/api/notes", {
    data: { titleText: "Gate plans", detailsText: "Measure the posts", tagIds: [] },
    headers: { "X-Account": String(home) },
  });
  expect(added.ok()).toBe(true);
  const editor = (on: Page) => on.getByRole("dialog", { name: "Long note" });
  const openGatePlans = async (on: Page) => {
    await on.goto(`/team/${home}/`);
    await noteRow(on, /^Gate plans/).getByRole("button", { name: "Edit note" }).click();
    await expect(editor(on)).toBeVisible();
  };

  // The admin has it open; then Pat opens it, and takes it over.
  await openGatePlans(page);
  const patPage = await loggedIn(browser, "pat@example.com", pat.password);
  await openGatePlans(patPage);
  const padlock = editor(page).getByRole("button", { name: "Edit the note here" });
  await expect(padlock).toHaveAttribute("title", "Pat Smith is editing this note: tap to edit here");
  await expect(editor(page)).toContainText("Pat Smith is editing this note · updated");

  // Pat's change shows in the team's History, with who made it.
  await editor(patPage).getByRole("textbox", { name: "Details" }).fill("Measure the posts\nBuy hinges");
  await editor(patPage).getByRole("button", { name: "Finish" }).click();
  await expect(editor(patPage)).toHaveCount(0);
  await page.goto(`/team/${home}/history`);
  await expect(page.getByRole("heading", { name: "History", level: 1 })).toBeVisible();
  await expect(page.getByText('Edited long note "Gate plans" (by Pat Smith)')).toBeVisible();
  await patPage.context().close();
});

async function openTeamsFromAddress(page: Page) {
  await page.goto("/teams");
  await expect(page.getByRole("heading", { name: "Teams", level: 1 })).toBeVisible();
}
