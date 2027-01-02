import type { APIRequestContext, Browser, BrowserContext, Page } from "@playwright/test";
import { allSaved, ADMIN, PASSWORD, expect, logIn, noteRow, openNotes, test, openSettings, accountButton } from "./fixtures";

/** Generated passwords: four groups of four, from lowercase letters and digits without 0, o, 1, l and i. */
const GENERATED_PASSWORD = /^[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}$/;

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
    // Not the saved admin session the tests otherwise start with.
    storageState: { cookies: [], origins: [] },
  });
}

/** The admin adds a user through the API, returning their generated password. */
async function addUser(request: APIRequestContext, displayName: string, loginName: string): Promise<{ id: number; password: string }> {
  const response = await request.post("/api/users", { data: { displayName, loginName } });
  expect(response.status()).toBe(201);
  const { user, password } = (await response.json()) as { user: { id: number }; password: string };
  return { id: user.id, password };
}

/** The emails the test server would have sent to this address, oldest first. */
async function emailsTo(request: APIRequestContext, to: string): Promise<{ subject: string; text: string; html: string }[]> {
  return (await (await request.get(`/api/test/emails?to=${encodeURIComponent(to)}`)).json()) as { subject: string; text: string; html: string }[];
}

/** A page on a new device, logged in as this user and showing their notes page. */
async function loggedIn(browser: Browser, loginName: string, password: string): Promise<Page> {
  const page = await (await newDevice(browser)).newPage();
  await page.goto("/");
  await logIn(page, loginName, password);
  await expect(accountButton(page)).toBeVisible();
  return page;
}

/** Waits for a page to be sent back to the login page. */
async function expectLoggedOut(page: Page) {
  await expect(page.getByLabel("Email")).toBeVisible({ timeout: 15_000 });
}

async function addNote(page: Page, title: string) {
  const box = page.getByRole("textbox", { name: "New note" });
  await box.fill(title);
  await box.press("Enter");
  await expect(noteRow(page, title)).toBeVisible();
  // It's saved in the background: these tests go on to look at what the server has.
  await allSaved(page);
}

const tabStrip = (page: Page) => page.getByRole("tablist", { name: "Tabs", exact: true });

/** A user's row on the users page. */
const userRow = (page: Page, loginName: string) =>
  page.getByRole("list", { name: "Users" }).getByRole("listitem").filter({ hasText: loginName });

async function openUsersPage(page: Page) {
  await page.goto("/settings");
  await page.getByRole("link", { name: "Manage users" }).click();
  await expect(page.getByRole("heading", { name: "Users", level: 1 })).toBeVisible();
}

test("the admin adds a user, whose password is shown once, and who starts with an empty notebook", async ({ page, browser }) => {
  await openUsersPage(page);
  await expect(userRow(page, ADMIN)).toContainText("Admin");
  await expect(userRow(page, ADMIN)).toContainText("9 of 1000 notes");

  await page.getByLabel("Display name").fill("Sam Smith");
  await page.getByLabel("Email (to log in with)").fill("sam@example.com");
  await page.getByRole("button", { name: "Add", exact: true }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Send this password to Sam Smith. It won't be shown again.");
  const password = (await dialog.getByTestId("new-password").textContent())!.trim();
  expect(password).toMatch(GENERATED_PASSWORD);
  await expect(dialog.getByRole("button", { name: "Copy" })).toBeVisible();
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Shown once only: it's nowhere on the page now, or after a reload.
  await expect(page.getByText(password)).toHaveCount(0);
  await expect(userRow(page, "sam@example.com")).toContainText("Sam Smith");
  await expect(userRow(page, "sam@example.com")).toContainText("Last logged in Never");
  await expect(userRow(page, "sam@example.com")).toContainText("0 of 1000 notes");
  await page.reload();
  await expect(page.getByText(password)).toHaveCount(0);

  const sam = await loggedIn(browser, "sam@example.com", password);
  // Only the built-in "All" tab, no categories, and no notes.
  await expect(tabStrip(sam).getByRole("tab")).toHaveText(["All"]);
  await expect(sam.locator(".note-list li[data-note-id]")).toHaveCount(0);
  const data = (await (await sam.request.get("/api/notes")).json()) as { notes: unknown[]; categories: { system?: boolean }[]; tabs: unknown[] };
  expect(data.notes).toEqual([]);
  expect(data.tabs).toEqual([]);
  expect(data.categories.filter((category) => !category.system)).toEqual([]);
  // The history is empty too.
  expect(((await (await sam.request.get("/api/history")).json()) as { changes: unknown[] }).changes).toEqual([]);

  await sam.goto("/settings");
  await expect(sam.getByText("Logged in as Sam Smith (sam@example.com)")).toBeVisible();

  await page.reload();
  await expect(userRow(page, "sam@example.com")).not.toContainText("Last logged in Never");
  await sam.context().close();
});

test("each user's row shows how many changes they've made today and in the 6 days before", async ({ page, browser }) => {
  const { password } = await addUser(page.request, "Sam Smith", "sam@example.com");
  await openUsersPage(page);
  await expect(userRow(page, "sam@example.com")).toContainText("0 changes in the last 7 days");

  const sam = await loggedIn(browser, "sam@example.com", password);
  await addNote(sam, "First of Sam's notes");
  await page.reload();
  await expect(userRow(page, "sam@example.com")).toContainText("1 change in the last 7 days");
  await addNote(sam, "Second of Sam's notes");
  await page.reload();
  await expect(userRow(page, "sam@example.com")).toContainText("2 changes in the last 7 days");

  // Editing the user keeps the count.
  await userRow(page, "sam@example.com").getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Display name").first().fill("Sam Jones");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(userRow(page, "sam@example.com")).toContainText("Sam Jones");
  await expect(userRow(page, "sam@example.com")).toContainText("2 changes in the last 7 days");

  // Counted from the time the page sends: from midnight 6 days ago on the admin's device.
  const counted = async (since: Date) => {
    const list = (await (await page.request.get(`/api/users?changesSince=${encodeURIComponent(since.toISOString())}`)).json()) as {
      loginName: string;
      recentChanges: { count: number; more: boolean };
    }[];
    return list.find((user) => user.loginName === "sam@example.com")!.recentChanges;
  };
  expect(await counted(new Date(Date.now() - 60_000))).toEqual({ count: 2, more: false });
  expect(await counted(new Date(Date.now() + 60_000))).toEqual({ count: 0, more: false });
  await sam.context().close();
});

test("two users' notebooks are separate; note, tag and category ids are unique across users, tab ids are each user's own", async ({
  page,
  browser,
}) => {
  const { password } = await addUser(page.request, "Robin", "robin@example.com");
  const robin = await loggedIn(browser, "robin@example.com", password);

  await addNote(robin, "Robin's own note");
  const category = await robin.request.post("/api/categories", { data: { name: "Hobbies", multiSelect: false, tags: [{ name: "Chess" }] } });
  expect(category.ok()).toBe(true);
  const hobbiesId = ((await category.json()) as { id: number }).id;
  const chess = ((await category.json()) as { tags: { id: number }[] }).tags[0]!.id;
  const tab = await robin.request.post("/api/tabs", { data: { name: "Fun", categories: [{ categoryId: hobbiesId, tagIds: [chess] }] } });
  expect(tab.ok(), await tab.text()).toBe(true);

  const robinData = (await (await robin.request.get("/api/notes")).json()) as {
    notes: { id: number; titleText?: string }[];
    categories: { id: number; name: string; system?: boolean; tags: { id: number }[] }[];
    tabs: { id: number; name: string }[];
  };
  // The seed's notes are 1 to 9, its tags 1 to 5 and its categories 1 and 2, so Robin's are the next ones
  // given out (category ids are never reused, so a deleted category's id can't come back). Tab ids are Robin's own.
  expect(robinData.notes.map((note) => [note.id, note.titleText])).toEqual([[10, "Robin's own note"]]);
  const hobbies = robinData.categories.find((c) => !c.system)!;
  expect([hobbies.id, hobbies.name, hobbies.tags[0]!.id]).toEqual([3, "Hobbies", 6]);
  expect(robinData.tabs.map((t) => [t.id, t.name])).toEqual([[1, "Fun"]]);


  // The admin's notebook is unchanged, and Robin's things aren't in it.
  const adminData = (await (await page.request.get("/api/notes")).json()) as typeof robinData;
  expect(adminData.notes).toHaveLength(9);
  expect(adminData.notes.some((note) => note.titleText === "Robin's own note")).toBe(false);
  expect(adminData.categories.some((c) => c.name === "Hobbies")).toBe(false);
  expect(adminData.tabs.map((t) => t.name)).not.toContain("Fun");

  // The same through the pages.
  await openNotes(page);
  await expect(noteRow(page, "Plan the team meeting")).toBeVisible();
  await expect(noteRow(page, "Robin's own note")).toHaveCount(0);
  await expect(tabStrip(page).getByRole("tab", { name: "Fun" })).toHaveCount(0);
  await robin.reload();
  await expect(noteRow(robin, "Robin's own note")).toBeVisible();
  await expect(noteRow(robin, "Plan the team meeting")).toHaveCount(0);
  await expect(tabStrip(robin).getByRole("tab")).toHaveText(["All", "Fun"]);

  // Robin can't reach the admin's notes by their ids either.
  expect((await robin.request.put("/api/notes/2/lifetime", { data: { lifetime: "Archived" } })).status()).toBe(404);
  const robinHistory = (await (await robin.request.get("/api/history")).json()) as { changes: { id: number; summary: string }[] };
  const adminHistory = (await (await page.request.get("/api/history")).json()) as { changes: { id: number; summary: string }[] };
  expect(robinHistory.changes.map((c) => c.summary)).not.toContain("Imported the test data");
  expect(adminHistory.changes.map((c) => c.summary)).toEqual(["Imported the test data"]);
  // Going back to one of the admin's changes isn't possible from Robin's notebook.
  expect((await robin.request.post("/api/history/revert", { data: { toChangeId: adminHistory.changes[0]!.id } })).status()).toBe(404);

  // The admin's next note and tag come after Robin's: no id is used twice.
  const adminNote = await page.request.post("/api/notes", { data: { titleText: "After Robin's", tagIds: [] } });
  expect(((await adminNote.json()) as { id: number }).id).toBe(11);
  const adminCategory = await page.request.post("/api/categories", { data: { name: "Places", multiSelect: false, tags: [{ name: "Paris" }, { name: "Rome" }] } });
  expect(adminCategory.ok(), await adminCategory.text()).toBe(true);
  expect(((await adminCategory.json()) as { id: number; tags: { id: number }[] }).tags.map((tag) => tag.id)).toEqual([7, 8]);
  expect(((await adminCategory.json()) as { id: number }).id).toBe(4);
  // A tag id from someone else's notebook isn't one of Robin's.
  expect((await robin.request.post("/api/notes", { data: { titleText: "Borrowed tag", tagIds: [7] } })).status()).toBe(400);
  await robin.context().close();
});

test("live updates reach only the same user's other windows", async ({ page, context, browser }) => {
  const { password } = await addUser(page.request, "Kim", "kim@example.com");
  const kim = await (await newDevice(browser)).newPage();
  let kimMessages = 0;
  kim.on("websocket", (ws) =>
    ws.on("framereceived", (frame) => {
      if (String(frame.payload).includes("data-changed")) kimMessages++;
    }),
  );
  await kim.goto("/");
  await logIn(kim, "kim@example.com", password);
  await expect(accountButton(kim)).toBeVisible();

  await openNotes(page);
  const other = await context.newPage();
  let otherMessages = 0;
  other.on("websocket", (ws) =>
    ws.on("framereceived", (frame) => {
      if (String(frame.payload).includes("data-changed")) otherMessages++;
    }),
  );
  await openNotes(other);

  await addNote(page, "For the admin's eyes");
  await expect(noteRow(other, "For the admin's eyes")).toBeVisible({ timeout: 10_000 });
  // The other window can show the note before it's told (it shares the note waiting to be saved in the background).
  await expect.poll(() => otherMessages, { timeout: 10_000 }).toBeGreaterThan(0);

  // Kim adds a note: the admin's windows aren't told.
  const before = otherMessages;
  await addNote(kim, "Kim's note");
  await page.waitForTimeout(1500);
  expect(otherMessages).toBe(before);
  expect(kimMessages).toBe(0);
  await expect(noteRow(other, "Kim's note")).toHaveCount(0);
  await expect(noteRow(kim, "For the admin's eyes")).toHaveCount(0);
  await kim.context().close();
});

test("changing your own password: the old one stops working, this window stays logged in, other devices are logged out", async ({
  page,
  browser,
}) => {
  const { password } = await addUser(page.request, "Alex", "alex@example.com");
  const alex = await loggedIn(browser, "alex@example.com", password);
  const alexElsewhere = await loggedIn(browser, "alex@example.com", password);

  await openSettings(alex);
  await alex.getByRole("button", { name: "Change password" }).click();
  await expect(alex).toHaveURL(/\/settings\/password$/);

  const current = alex.getByLabel("Current password");
  const newPassword = alex.getByLabel("New password", { exact: true });
  const again = alex.getByLabel("New password again");
  const change = alex.getByRole("button", { name: "Change password" });

  // Checked in the page.
  await current.fill(password);
  await newPassword.fill("too short");
  await again.fill("too short");
  await change.click();
  await expect(alex.getByRole("alert")).toHaveText("The new password must be at least 10 characters.");
  await newPassword.fill("a long new password");
  await again.fill("a different password");
  await change.click();
  await expect(alex.getByRole("alert")).toHaveText("The new passwords don't match.");
  // Checked by the server.
  await current.fill("not my password");
  await again.fill("a long new password");
  await change.click();
  await expect(alex.getByRole("alert")).toHaveText("The current password isn't right.");

  await current.fill(password);
  await change.click();
  await expect(alex).toHaveURL(/\/settings$/);
  await expect(alex.getByRole("status").filter({ hasText: "Password changed." })).toHaveText(
    "Password changed. Your other devices have been logged out.",
  );
  // They're emailed to say so, once.
  await expect.poll(async () => (await emailsTo(page.request, "alex@example.com")).map((email) => email.subject)).toEqual([
    "Your nwsnotes password was changed",
  ]);
  const [changed] = await emailsTo(page.request, "alex@example.com");
  expect(changed!.text).toContain("The password for your nwsnotes account, alex@example.com, has just been changed, in Settings.");
  expect(changed!.text).toContain("Your other devices have been logged out.");
  expect(changed!.text).toMatch(/If this wasn't you, choose a new password straight away at http:\/\/localhost:\d+\/forgot-password, and tell the admin\./);

  // The other device is logged out; this one stays logged in, even after a reload.
  await expectLoggedOut(alexElsewhere);
  await alex.reload();
  await expect(alex.getByText("Logged in as Alex (alex@example.com)")).toBeVisible();
  await alex.goto("/");
  await addNote(alex, "Still logged in");

  // The old password no longer works; the new one does.
  await alexElsewhere.reload();
  await logIn(alexElsewhere, "alex@example.com", password);
  await expect(alexElsewhere.getByRole("alert")).toHaveText("Incorrect email or password.");
  await logIn(alexElsewhere, "alex@example.com", "a long new password");
  await expect(noteRow(alexElsewhere, "Still logged in")).toBeVisible();
  await alex.context().close();
  await alexElsewhere.context().close();
});

test("resetting a password and turning an account off log that user out; turned off, they can't log in until it's on again", async ({
  page,
  browser,
}) => {
  const { password } = await addUser(page.request, "Jo Bloggs", "jody@example.com");
  const jo = await loggedIn(browser, "jody@example.com", password);
  await openUsersPage(page);
  const row = userRow(page, "jody@example.com");

  // The admin's own row has only Edit.
  await expect(userRow(page, ADMIN).getByRole("button")).toHaveText(["Edit"]);

  // Reset password.
  await row.getByRole("button", { name: "Reset password" }).click();
  await expect(page.getByRole("dialog")).toHaveText(/Reset Jo Bloggs's password\? They'll be logged out everywhere\./);
  await page.getByRole("dialog").getByRole("button", { name: "Reset password" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Send this password to Jo Bloggs. It won't be shown again.");
  const newPassword = (await dialog.getByTestId("new-password").textContent())!.trim();
  expect(newPassword).toMatch(GENERATED_PASSWORD);
  expect(newPassword).not.toBe(password);
  await dialog.getByRole("button", { name: "Done" }).click();

  await expectLoggedOut(jo);
  // The admin passes the new password on themselves, so no "password changed" email is sent.
  expect(await emailsTo(page.request, "jody@example.com")).toEqual([]);
  await logIn(jo, "jody@example.com", password);
  await expect(jo.getByRole("alert")).toHaveText("Incorrect email or password.");
  await logIn(jo, "jody@example.com", newPassword);
  await expect(accountButton(jo)).toBeVisible();

  // Turn off.
  await row.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByRole("dialog")).toHaveText(
    /Turn off Jo Bloggs's account\? They'll be logged out everywhere and can't log in until it's turned on again\./,
  );
  await page.getByRole("dialog").getByRole("button", { name: "Turn off" }).click();
  await expect(row).toContainText("Turned off");
  await expectLoggedOut(jo);
  await logIn(jo, "jody@example.com", newPassword);
  await expect(jo.getByRole("alert")).toHaveText("This account is turned off.");
  // A wrong password doesn't say whether the account exists or is off.
  await logIn(jo, "jody@example.com", "not the password");
  await expect(jo.getByRole("alert")).toHaveText("Incorrect email or password.");

  // Turn on again.
  await row.getByRole("button", { name: "Turn on" }).click();
  await expect(row).not.toContainText("Turned off");
  await logIn(jo, "jody@example.com", newPassword);
  await expect(accountButton(jo)).toBeVisible();

  // Edit: the names change, the notebook doesn't depend on them.
  await addNote(jo, "Jo's note");
  await row.getByRole("button", { name: "Edit" }).click();
  // While editing, the row is a form (its names are in the boxes, not its text).
  const editForm = page.getByRole("list", { name: "Users" }).locator("form");
  await editForm.getByLabel("Display name").fill("Joanna Bloggs");
  await editForm.getByLabel("Email (to log in with)").fill("joanna@example.com");
  await editForm.getByRole("button", { name: "Save" }).click();
  await expect(userRow(page, "joanna@example.com")).toContainText("Joanna Bloggs");
  await expect(userRow(page, "joanna@example.com")).toContainText("1 of 1000 notes");
  // The session still works (it belongs to the user id), and the new login name logs in.
  await jo.reload();
  await expect(noteRow(jo, "Jo's note")).toBeVisible();
  const joAgain = await loggedIn(browser, "joanna@example.com", newPassword);
  await expect(noteRow(joAgain, "Jo's note")).toBeVisible();

  // The admin can't turn off or reset their own account through the API either.
  expect((await page.request.put("/api/users/1", { data: { disabled: true } })).status()).toBe(400);
  expect((await page.request.post("/api/users/1/reset-password")).status()).toBe(400);
  await jo.context().close();
  await joAgain.context().close();
});

test("login names must be email addresses, when adding a user and when editing one", async ({ page }) => {
  await openUsersPage(page);
  await page.getByLabel("Display name").fill("Max");
  await page.getByLabel("Email (to log in with)").fill("max");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("A login name must be an email address, e.g. pat@example.com.");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  for (const loginName of ["max", "max@", "@example.com", "max@example", "max smith@example.com", "max@example.com."]) {
    const response = await page.request.post("/api/users", { data: { displayName: "Max", loginName } });
    expect(response.status(), loginName).toBe(400);
  }
  const { id } = await addUser(page.request, "Max", "max.smith+notes@example.co.uk");
  expect((await page.request.put(`/api/users/${id}`, { data: { loginName: "max" } })).status()).toBe(400);
  // Saving the same name again (e.g. while changing only the note limit) is fine.
  expect((await page.request.put(`/api/users/${id}`, { data: { loginName: "max.smith+notes@example.co.uk", noteLimit: 500 } })).ok()).toBe(true);
  // An email that's already used, in any case, is refused.
  expect((await page.request.post("/api/users", { data: { displayName: "Admin 2", loginName: ADMIN.toUpperCase() } })).status()).toBe(400);
});

test("a user who isn't the admin sees no Users section, and the users API refuses them", async ({ page, browser }) => {
  const { id, password } = await addUser(page.request, "Pat", "pat@example.com");
  const pat = await loggedIn(browser, "pat@example.com", password);
  await openSettings(pat);
  await expect(pat.getByRole("heading", { name: "Account" })).toBeVisible();
  await expect(pat.getByRole("heading", { name: "Users" })).toHaveCount(0);
  await expect(pat.getByRole("link", { name: "Manage users" })).toHaveCount(0);

  expect((await pat.request.get("/api/users")).status()).toBe(403);
  expect((await pat.request.post("/api/users", { data: { displayName: "Sneaky", loginName: "sneaky@example.com" } })).status()).toBe(403);
  expect((await pat.request.put(`/api/users/${id}`, { data: { displayName: "Boss" } })).status()).toBe(403);
  expect((await pat.request.put("/api/users/1", { data: { disabled: true } })).status()).toBe(403);
  expect((await pat.request.post("/api/users/1/reset-password")).status()).toBe(403);
  // Who they are.
  expect(await (await pat.request.get("/api/me")).json()).toEqual({ id, loginName: "pat@example.com", displayName: "Pat", initials: "P", admin: false, binDays: 30, newDays: 7, recentHours: 24, teams: [] });
  expect(await (await page.request.get("/api/me")).json()).toEqual({ id: 1, loginName: ADMIN, displayName: "Admin", initials: "A", admin: true, binDays: 30, newDays: 7, recentHours: 24, accountsWaiting: 0, teams: [] });
  await pat.context().close();
});

test("the login form refuses a wrong name or password", async ({ page, browser }) => {
  const { password } = await addUser(page.request, "Lee", "lee@example.com");
  const device = await (await newDevice(browser)).newPage();
  await device.goto("/");
  // Lee's name with the admin's password, and the admin's name with Lee's.
  await logIn(device, "lee@example.com", PASSWORD);
  await expect(device.getByRole("alert")).toHaveText("Incorrect email or password.");
  await logIn(device, ADMIN, password);
  await expect(device.getByRole("alert")).toHaveText("Incorrect email or password.");
  await logIn(device, "nobody-here", password);
  await expect(device.getByRole("alert")).toHaveText("Incorrect email or password.");
  await logIn(device, "LEE@EXAMPLE.COM", password);
  await expect(accountButton(device)).toBeVisible();
  await device.context().close();
});

test("logging out clears this user's offline copy from the device", async ({ page }) => {
  await openNotes(page);
  // The copy is saved shortly after the notes load.
  const keys = () =>
    page.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const request = indexedDB.open("nwsnotes", 1);
          request.onsuccess = () => {
            const all = request.result.transaction("kv", "readonly").objectStore("kv").getAllKeys();
            all.onsuccess = () => resolve(all.result.map(String));
          };
        }),
    );
  await expect.poll(keys).toContain("data:1");
  await openSettings(page);
  await page.getByRole("button", { name: "Log out" }).click();
  await expectLoggedOut(page);
  await expect.poll(keys).not.toContain("data:1");
});

/** A size as the app shows it (1024-based, one decimal place). */
function shownSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

test("Settings shows how many notes you have and the space they take; the users page shows each user's and the total", async ({ page, browser }) => {
  type Stats = { noteCount: number; noteBytes: number; historyBytes: number };
  // An edit, so the History holds an earlier copy of a note.
  const notes = (await (await page.request.get("/api/notes")).json()) as { notes: { id: number; titleText?: string; tagIds: number[] }[] };
  const typed = notes.notes.find((note) => note.titleText !== undefined)!;
  const edited = await page.request.put(`/api/notes/${typed.id}`, {
    data: { titleText: `${typed.titleText} (edited)`, tagIds: typed.tagIds.filter((id) => id > 0) },
  });
  expect(edited.ok(), await edited.text()).toBe(true);
  const stats = (await (await page.request.get("/api/me/stats")).json()) as Stats;
  expect(stats.noteCount).toBe(9);
  expect(stats.noteBytes).toBeGreaterThan(0);
  expect(stats.historyBytes).toBeGreaterThan(0);

  await page.goto("/settings");
  await expect(page.locator(".note-stats")).toHaveText(
    `You have 9 notes, taking up ${shownSize(stats.noteBytes)}, plus ${shownSize(stats.historyBytes)} for their History.`,
  );

  // Another user, with one note: their own figures, and both on the users page with the total.
  const { password } = await addUser(page.request, "Sam Smith", "sam@example.com");
  const sam = await loggedIn(browser, "sam@example.com", password);
  await addNote(sam, "Sam's note");
  await openSettings(sam);
  const samStats = (await (await sam.request.get("/api/me/stats")).json()) as Stats;
  expect(samStats.noteCount).toBe(1);
  await expect(sam.locator(".note-stats")).toHaveText(
    `You have 1 note, taking up ${shownSize(samStats.noteBytes)}, plus ${shownSize(samStats.historyBytes)} for their History.`,
  );

  await openUsersPage(page);
  await expect(userRow(page, ADMIN)).toContainText(
    `9 of 1000 notes · 1 of 50 stylus notes · ${shownSize(stats.noteBytes)} · ${shownSize(stats.historyBytes)} History`,
  );
  await expect(userRow(page, "sam@example.com")).toContainText(`1 of 1000 notes · 0 of 50 stylus notes · ${shownSize(samStats.noteBytes)} · ${shownSize(samStats.historyBytes)} History`);
  const all = stats.noteBytes + stats.historyBytes + samStats.noteBytes + samStats.historyBytes;
  await expect(page.locator(".note-stats").first()).toHaveText(`All users: 10 notes, ${shownSize(all)} with their History.`);
  // The whole database, from pg_database_size: more than the notes and History alone.
  const database = (await (await page.request.get("/api/users/database-size")).json()) as { bytes: number };
  expect(database.bytes).toBeGreaterThan(all);
  await expect(page.locator(".database-size")).toHaveText(
    /^The whole database takes up \d+(\.\d)? (KB|MB) of its 500 MB, including indexes and its own overhead\.$/,
  );
  // Only the admin can see it.
  expect((await sam.request.get("/api/users/database-size")).status()).toBe(403);
});

test("each user has a note limit, set by the admin, shown to them only when they're near it", async ({ page, browser }) => {
  const { id, password } = await addUser(page.request, "Sam Smith", "sam@example.com");

  // The admin sets Sam's limit to 2 on the users page.
  await openUsersPage(page);
  await userRow(page, "sam@example.com").getByRole("button", { name: "Edit" }).click();
  await expect(page.getByLabel("Note limit")).toHaveValue("1000");
  await page.getByLabel("Note limit").fill("2");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(userRow(page, "sam@example.com")).toContainText("0 of 2 notes");
  // Out of range is refused.
  expect((await page.request.put(`/api/users/${id}`, { data: { noteLimit: 0 } })).status()).toBe(400);

  const sam = await loggedIn(browser, "sam@example.com", password);
  await addNote(sam, "First");
  // 1 of 2 isn't within 20% of the limit, so it isn't mentioned.
  await openSettings(sam);
  await expect(sam.locator(".note-stats")).toHaveText(/^You have 1 note, taking up /);
  await sam.getByRole("link", { name: "← Notes" }).click();
  await addNote(sam, "Second");
  await openSettings(sam);
  await expect(sam.locator(".note-stats")).toHaveText(/^You have 2 of your 2 notes, taking up /);
  await sam.getByRole("link", { name: "← Notes" }).click();

  // At the limit, adding is refused. The note is saved in the background, so it goes from the list again, and a
  // notice that stays until it's closed gives its title in full and the reason.
  const box = sam.getByRole("textbox", { name: "New note" });
  await box.fill("Third");
  await box.press("Enter");
  const refused = sam.getByRole("alert");
  await expect(refused).toContainText(
    `Your new note "Third" couldn't be saved: You've reached your limit of 2 notes. Empty the Bin to make room, or ask the admin for a higher limit.`,
  );
  await expect(noteRow(sam, "Third")).toHaveCount(0);
  await expect(box).toHaveValue("");
});

/** A tiny handwritten image (a 1×1 PNG). */
const INK = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

test("stylus notes are limited to 5% of the note limit", async ({ page, browser }) => {
  const { password } = await addUser(page.request, "Sam Smith", "sam@example.com");
  await openUsersPage(page);
  await userRow(page, "sam@example.com").getByRole("button", { name: "Edit" }).click();
  await expect(page.getByText("5% of them can be stylus notes: 50 stylus notes.")).toBeVisible();
  // 5% of 40 is 2.
  await page.getByLabel("Note limit").fill("40");
  await expect(page.getByText("5% of them can be stylus notes: 2 stylus notes.")).toBeVisible();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(userRow(page, "sam@example.com")).toContainText("0 of 40 notes · 0 of 2 stylus notes");

  const sam = await loggedIn(browser, "sam@example.com", password);
  const add = (data: object) => sam.request.post("/api/notes", { data: { tagIds: [], ...data } });
  // A handwritten note, and a long note with handwritten details (still empty): the 2 allowed.
  expect((await add({ titleImage: INK })).status()).toBe(201);
  const longForm = await add({ titleText: "Long", detailsImage: "" });
  expect(longForm.status()).toBe(201);
  // A third is refused, either kind, but typed notes can still be added.
  const third = await add({ titleImage: INK });
  expect(third.status()).toBe(409);
  expect(((await third.json()) as { error: string }).error).toBe(
    "You've reached your limit of 2 stylus notes. Empty the Bin to make room, or ask the admin for a higher limit.",
  );
  expect((await add({ titleText: "Long 2", detailsImage: "" })).status()).toBe(409);
  const typed = await add({ titleText: "Typed" });
  expect(typed.status()).toBe(201);
  expect((await add({ titleText: "Typed long", detailsText: "" })).status()).toBe(201);
  // Converting a typed note to handwritten long is refused too; to typed long it isn't.
  const typedId = ((await typed.json()) as { id: number }).id;
  expect((await sam.request.put(`/api/notes/${typedId}`, { data: { titleText: "Typed", tagIds: [], detailsImage: "" } })).status()).toBe(409);
  expect((await sam.request.put(`/api/notes/${typedId}`, { data: { titleText: "Typed", tagIds: [], detailsText: "" } })).status()).toBe(200);
  // Stylus notes already there can still be edited.
  const longFormId = ((await longForm.json()) as { id: number }).id;
  expect((await sam.request.put(`/api/notes/${longFormId}`, { data: { titleText: "Long", tagIds: [], detailsImage: INK } })).status()).toBe(200);

  // Sam is at the stylus limit, so Settings mentions it (but not the note limit: 4 of 40).
  await sam.goto("/settings");
  await expect(sam.locator(".note-stats")).toHaveText(/^You have 4 notes, taking up .+\. You have 2 of your 2 stylus notes\.$/);
  await openUsersPage(page);
  await expect(userRow(page, "sam@example.com")).toContainText("4 of 40 notes · 2 of 2 stylus notes");
});
