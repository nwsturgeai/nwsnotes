import type { APIRequestContext, Browser, BrowserContext, Locator, Page } from "@playwright/test";
import { accountButton, expect, expectTitles, openNotes, test } from "./fixtures";

/*
 * Guests in teams (see "Guests" in Specs/teams.md): a team admin inviting someone without an account from
 * the Teams page, the join page the emailed link opens, and the app as a guest sees it.
 */

const NOT_WORKING = "This invite isn't working any more. Ask whoever invited you to send a new one.";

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

/** A team of the admin's, made through the API. */
async function createTeam(request: APIRequestContext, displayName: string, initials: string): Promise<number> {
  const made = await request.post("/api/teams", { data: { displayName, initials } });
  expect(made.status()).toBe(201);
  return ((await made.json()) as { id: number }).id;
}

/** The link in the newest invite emailed to this address. */
async function inviteLink(request: APIRequestContext, loginName: string): Promise<string> {
  const emails = (await (await request.get(`/api/test/emails?to=${encodeURIComponent(loginName)}`)).json()) as { text: string }[];
  const link = /Join here: (\S+)/.exec(emails.at(-1)?.text ?? "")?.[1];
  expect(link, "the link in the invite").toBeDefined();
  return link!;
}

async function openTeams(page: Page) {
  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Teams…" }).click();
  await expect(page.getByRole("heading", { name: "Teams", level: 1 })).toBeVisible();
}

function teamItem(page: Page, name: string): Locator {
  return page.getByRole("list", { name: "Teams" }).getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) }).first();
}

function guests(page: Page, team: string): Locator {
  return page.getByRole("list", { name: `Guests in ${team}` }).getByRole("listitem");
}

/** A guest joining a team with its invite link, on a new device: their page, showing the team's notes. */
async function joinAs(browser: Browser, link: string, displayName: string): Promise<Page> {
  const page = await (await newDevice(browser)).newPage();
  await page.goto(link);
  await page.getByLabel("Your name").fill(displayName);
  await page.getByRole("button", { name: "Join" }).click();
  await expect(accountButton(page)).toBeVisible();
  return page;
}

test("a team admin invites a guest from the Teams page, sends it again and removes it", async ({ page }) => {
  await createTeam(page.request, "Home", "HM");
  await openNotes(page);
  await openTeams(page);
  const home = teamItem(page, "Home");

  // No account for that email: asked first, then invited.
  await home.getByLabel("Add someone by their email").fill("kim@example.com");
  await home.getByRole("button", { name: "Add" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Invite kim@example.com as a guest?");
  await expect(dialog).toContainText("They don't have an nwsnotes account. We'll email them a link to join Home.");
  await dialog.getByRole("button", { name: "Invite as guest" }).click();
  await expect(home.getByRole("status")).toHaveText("We've emailed kim@example.com an invite to join Home. It works for 7 days.");
  await expect(home.getByLabel("Add someone by their email")).toHaveValue("");
  await expect(page.getByRole("heading", { name: "Guests (1 of 20)" })).toBeVisible();
  await expect(guests(page, "Home")).toHaveText([/kim@example\.com\s*Invited today/]);

  // Not again within the hour.
  await home.getByRole("button", { name: "Resend the invite to kim@example.com" }).click();
  await expect(home.getByRole("alert")).toHaveText(/^You can send this invite again in \d+ minutes?\.$/);

  // Removing it, after asking.
  await home.getByRole("button", { name: "Remove the invite to kim@example.com" }).click();
  await expect(dialog).toContainText("Remove the invite to kim@example.com? Its link will stop working.");
  await dialog.getByRole("button", { name: "Remove invite" }).click();
  await expect(page.getByRole("heading", { name: /^Guests/ })).toBeHidden();
});

test("a guest joins with the emailed link, and sees only the team's notes, the Teams page and their name", async ({ page, browser }) => {
  const home = await createTeam(page.request, "Home", "HM");
  expect((await page.request.post(`/api/teams/${home}/guest-invites`, { data: { loginName: "kim@example.com" } })).status()).toBe(201);
  const link = await inviteLink(page.request, "kim@example.com");

  // The join page: what it's for, and a name to type.
  const guest = await (await newDevice(browser)).newPage();
  await guest.goto(link);
  await expect(guest.getByRole("heading", { name: "Join Home" })).toBeVisible();
  await expect(guest.getByText("Admin invited kim@example.com to see and change the Home team's notes on nwsnotes.")).toBeVisible();
  // The token isn't left in the address.
  await expect(guest).toHaveURL(/\/join$/);
  await guest.getByRole("button", { name: "Join" }).click();
  await expect(guest.getByRole("alert")).toHaveText("Please enter your name.");
  await guest.getByLabel("Your name").fill("Kim Lee");
  await guest.getByRole("button", { name: "Join" }).click();

  // The team's notes, with the team's initials on the button.
  await expect(guest).toHaveURL(new RegExp(`/team/${home}/`));
  await expect(accountButton(guest)).toHaveText("HM");
  const box = guest.getByRole("textbox", { name: "New note" });
  await box.fill("Fix the gate");
  await box.press("Enter");
  await expectTitles(guest, ["Fix the gate"]);

  // The menu: no Personal or Settings.
  await accountButton(guest).click();
  await expect(guest.getByRole("menu", { name: "Account menu" }).getByRole("menuitem")).toHaveText(["Teams…", "Your name…", "Log out"]);
  await expect(guest.getByRole("menuitemradio", { name: "Home" })).toHaveAttribute("aria-checked", "true");

  // Their name.
  await guest.getByRole("menuitem", { name: "Your name…" }).click();
  await expect(guest.getByRole("heading", { name: "Your name", level: 1 })).toBeVisible();
  await expect(guest.getByLabel("Initials")).toHaveCount(0);
  await expect(guest.getByRole("heading", { name: "Email" })).toHaveCount(0);

  // A Personal address, or Settings, goes back to the team's notes.
  await guest.goto("/");
  await expect(guest).toHaveURL(new RegExp(`/team/${home}/`));
  await expectTitles(guest, ["Fix the gate"]);
  await guest.goto(`/team/${home}/settings`);
  await expect(guest).toHaveURL(new RegExp(`/team/${home}/$`));

  // The link has been used.
  const again = await (await newDevice(browser)).newPage();
  await again.goto(link);
  await expect(again.getByRole("alert")).toHaveText(NOT_WORKING);
});

test("a guest's Teams page: no Create team, and leaving their last team logs them out", async ({ page, browser }) => {
  const home = await createTeam(page.request, "Home", "HM");
  expect((await page.request.post(`/api/teams/${home}/guest-invites`, { data: { loginName: "kim@example.com" } })).status()).toBe(201);
  const guest = await joinAs(browser, await inviteLink(page.request, "kim@example.com"), "Kim Lee");

  await openTeams(guest);
  await expect(guest.getByRole("heading", { name: "Create team" })).toHaveCount(0);
  const item = teamItem(guest, "Home");
  await expect(item.getByText("Guest", { exact: true }).first()).toBeVisible();
  await expect(item.getByRole("button", { name: "Settings" })).toHaveCount(0);
  await expect(guests(guest, "Home")).toHaveText([/Kim Lee\s*kim@example\.com\s*Guest/]);

  await item.getByRole("button", { name: "Leave team" }).click();
  await guest.getByRole("dialog").getByRole("button", { name: "Leave team" }).click();
  await expect(guest.getByRole("status")).toHaveText("You've left Home. You're not in any teams now, so you've been logged out.");
  await expect(guest.getByRole("button", { name: "Email me a login link" })).toBeVisible();

  // The team admin sees them gone.
  await openNotes(page);
  await openTeams(page);
  await expect(page.getByRole("heading", { name: /^Guests/ })).toBeHidden();
});

test("a guest logs in again with an emailed link, like anyone", async ({ page, browser }) => {
  const home = await createTeam(page.request, "Home", "HM");
  expect((await page.request.post(`/api/teams/${home}/guest-invites`, { data: { loginName: "kim@example.com" } })).status()).toBe(201);
  await joinAs(browser, await inviteLink(page.request, "kim@example.com"), "Kim Lee");

  const other = await (await newDevice(browser)).newPage();
  await other.goto("/");
  await other.getByLabel("Email").fill("kim@example.com");
  await other.getByRole("button", { name: "Email me a login link" }).click();
  const emails = async () =>
    ((await (await page.request.get("/api/test/emails?to=kim%40example.com")).json()) as { subject: string; text: string }[]).filter(
      (email) => email.subject === "Your nwsnotes login link",
    );
  await expect.poll(async () => (await emails()).length).toBe(1);
  const code = /\b(\d{6})\b/.exec((await emails())[0]!.text)![1]!;
  await other.getByLabel("Code").fill(code);
  await other.getByLabel("Code").press("Enter");
  await expect(other).toHaveURL(new RegExp(`/team/${home}/`));
  await expect(accountButton(other)).toHaveText("HM");
});

test("the users page lists guests after everyone else, with their teams, and only their name to edit", async ({ page, browser }) => {
  const home = await createTeam(page.request, "Home", "HM");
  expect((await page.request.post(`/api/teams/${home}/guest-invites`, { data: { loginName: "kim@example.com" } })).status()).toBe(201);
  await joinAs(browser, await inviteLink(page.request, "kim@example.com"), "Kim Lee");
  expect((await page.request.post("/api/users", { data: { displayName: "Zed Young", loginName: "zed@example.com" } })).status()).toBe(201);

  await page.goto("/settings/users");
  await expect(page.getByRole("heading", { name: "Users", level: 1 })).toBeVisible();
  const rows = page.getByRole("list", { name: "Users" }).getByRole("listitem");
  await expect(rows.last()).toContainText("Kim Lee");
  await expect(page.getByText("1 guest, listed after everyone else.")).toBeVisible();
  const kim = rows.filter({ hasText: "kim@example.com" });
  await expect(kim).toContainText("Guest");
  await expect(kim).toContainText("Guest in Home");
  await expect(kim.getByRole("button", { name: "Reset password" })).toHaveCount(0);

  await kim.getByRole("button", { name: "Edit" }).click();
  const form = page.getByRole("form", { name: "Edit Kim Lee" });
  await expect(form.getByLabel("Note limit")).toHaveCount(0);
  await form.getByLabel("Display name").fill("Kim L");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(rows.filter({ hasText: "kim@example.com" })).toContainText("Kim L");
});

test("a guest whose account request is confirmed gets a person's menu on the page they have open", async ({ page, browser }) => {
  const home = await createTeam(page.request, "Home", "HM");
  expect((await page.request.post(`/api/teams/${home}/guest-invites`, { data: { loginName: "kim@example.com" } })).status()).toBe(201);
  const guest = await joinAs(browser, await inviteLink(page.request, "kim@example.com"), "Kim Lee");

  expect(
    (await page.request.post("/api/account-requests", { data: { loginName: "kim@example.com", displayName: "Kim Lee", password: "a long password" } })).status(),
  ).toBe(201);
  const requests = (await (await page.request.get("/api/users/requests")).json()) as { id: number }[];
  expect((await page.request.post(`/api/users/requests/${requests[0]!.id}/confirm`)).status()).toBe(201);

  // The live update reloads who they are: Personal and Settings appear, still on the team's notes.
  await expect
    .poll(async () => {
      await accountButton(guest).click();
      const items = await guest.getByRole("menu", { name: "Account menu" }).getByRole("menuitem").allTextContents();
      await guest.keyboard.press("Escape");
      return items;
    })
    .toEqual(["Personal", "Settings", "Teams…"]);
  await expect(accountButton(guest)).toHaveText("HM");
});
