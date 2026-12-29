import type { APIRequestContext, Browser, BrowserContext, Locator, Page } from "@playwright/test";
import { accountButton, expect, logIn, openNotes, test } from "./fixtures";

/*
 * The Teams page (see Specs/teams.md): opening it from the account menu, creating teams, and changing who
 * is in them. Switching to a team's notes comes later.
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

  // Only people with accounts.
  const email = home.getByLabel("Add someone by their email");
  await email.fill("nobody@example.com");
  await home.getByRole("button", { name: "Add" }).click();
  await expect(home.getByRole("alert")).toHaveText("There's no nwsnotes account for that address.");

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
