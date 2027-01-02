import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test as base, expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));

/** The data every test starts from (e2e/fixtures/seed.json): a save-file's contents. */
export const seed = JSON.parse(readFileSync(path.join(here, "..", "fixtures", "seed.json"), "utf8")) as unknown;

/** The admin's login name and the dev password: the test server runs outside production, so they're the same as with `npm run dev`. */
export const ADMIN = "admin@example.com";
export const PASSWORD = "dev";

/** Fills in the login page and logs in (or tries to). */
export async function logIn(page: Page, loginName: string, password: string) {
  await page.getByLabel("Email").fill(loginName);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in with password" }).click();
}

/** The link in the latest sharing request emailed to this address (the tests' server keeps emails rather than sending them). */
export async function sharingRequestLink(request: APIRequestContext, loginName: string): Promise<string> {
  const emails = (await (await request.get(`/api/test/emails?to=${encodeURIComponent(loginName)}`)).json()) as { text: string }[];
  const link = emails
    .map((email) => /https?:\/\/\S+\/share-invite#\S+/.exec(email.text)?.[0])
    .filter((found): found is string => found !== undefined)
    .at(-1);
  expect(link, `a sharing request emailed to ${loginName}`).toBeDefined();
  return link!;
}

/** Answers the latest sharing request emailed to this address, as its link's page would. */
export async function answerSharingRequest(request: APIRequestContext, loginName: string, accept = true) {
  const token = decodeURIComponent(new URL(await sharingRequestLink(request, loginName)).hash.slice(1));
  const response = await request.post(`/api/share-invite/${accept ? "accept" : "decline"}`, { data: { token } });
  expect(response.ok(), await response.text()).toBe(true);
}

/**
 * Shares a tag through the API (replacing its list), and accepts for anyone who was asked first, so the
 * shares are in use, as most tests want.
 */
export async function shareTag(request: APIRequestContext, tagId: number, shares: { loginName: string; permission: string }[]) {
  const response = await request.put(`/api/tags/${tagId}/shares`, { data: { shares } });
  expect(response.ok(), await response.text()).toBe(true);
  const saved = (await response.json()) as { userId: number; displayName: string; loginName: string; permission: string; pending?: boolean }[];
  for (const share of saved) if (share.pending) await answerSharingRequest(request, share.loginName);
  return saved.map(({ pending: _pending, ...share }) => share);
}

/** The account button at the top right of the notes page: the person's initials, opening a menu with Settings. */
export function accountButton(within: Page | Locator): Locator {
  return within.getByRole("button", { name: "Account menu" });
}

/** Opens Settings from the account menu, on the notes page. */
export async function openSettings(page: Page) {
  // What Settings shows (History, the note counts) comes from the server, so a note still being saved is saved first.
  await allSaved(page);
  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
}

/** Puts the test server's data back to the seed. */
export async function resetData(page: Page) {
  const response = await page.request.post("/api/test/reset", { data: seed });
  expect(response.ok(), "the test server's reset endpoint").toBe(true);
}

/** The tests' `test`: every test starts from the seed data, so tests don't depend on each other. */
export const test = base.extend<{ resetBeforeEach: void; addAreaStartsCollapsed: boolean }>({
  /**
   * The add area is expanded by default, but the tests were written starting from the collapsed area
   * (they expand it with "Show all tags"). So a device that hasn't chosen starts collapsed here; a test
   * of the default sets this to false. A choice made during a test is still remembered across reloads.
   */
  addAreaStartsCollapsed: [true, { option: true }],
  resetBeforeEach: [
    async ({ page, context, addAreaStartsCollapsed }, use) => {
      if (addAreaStartsCollapsed) {
        await context.addInitScript(() => {
          try {
            if (localStorage.getItem("nwsnotes.fullTagList") === null) localStorage.setItem("nwsnotes.fullTagList", "off");
          } catch {
            // No storage (e.g. a blank page): nothing to set.
          }
        });
      }
      await resetData(page);
      await use();
    },
    { auto: true },
  ],
});

export { expect };

/**
 * Waits until nothing is waiting in the page's outbox: every change queued on this device (above all a new typed note,
 * which is saved in the background) has reached the server. For a check of the server's data straight after adding a
 * note in the add area.
 */
export async function allSaved(page: Page) {
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            new Promise<number>((resolve) => {
              const open = indexedDB.open("nwsnotes");
              open.onerror = () => resolve(0);
              open.onsuccess = () => {
                try {
                  const request = open.result.transaction("kv").objectStore("kv").getAll();
                  request.onsuccess = () =>
                    resolve(
                      (request.result as unknown[])
                        .map((value) => (value as { outbox?: unknown[] } | undefined)?.outbox?.length ?? 0)
                        .reduce((sum, count) => sum + count, 0),
                    );
                  request.onerror = () => resolve(0);
                } catch {
                  resolve(0);
                }
              };
            }),
        ),
      { message: "changes still waiting to be saved", timeout: 15_000 },
    )
    .toBe(0);
}

/** Opens the notes page and waits for the list. */
export async function openNotes(page: Page, address = "/") {
  await page.goto(address);
  await expect(page.locator(".note-list li[data-note-id]").first()).toBeVisible();
}

/** The note in the list whose title contains `text`. */
export function noteRow(page: Page, text: string | RegExp): Locator {
  return page.locator(".note-list li[data-note-id]").filter({ hasText: text });
}

/** The titles of the typed notes in the list, top to bottom (handwritten ones are ""). */
export async function noteTitles(page: Page): Promise<string[]> {
  return page.locator(".note-list li[data-note-id] .note-body").evaluateAll((bodies) =>
    bodies.map((body) => {
      // The title is everything in the note's body apart from its pills.
      const copy = body.cloneNode(true) as Element;
      copy.querySelectorAll("ul").forEach((list) => list.remove());
      return (copy.textContent ?? "").trim();
    }),
  );
}

/** Opens a tab by name. */
export async function selectTab(page: Page, name: string) {
  await page.getByRole("tablist", { name: "Tabs", exact: true }).getByRole("tab", { name, exact: true }).click();
}

/** The add area at the bottom of the notes page. */
export function addArea(page: Page): Locator {
  return page.locator(".new-note");
}

/** One of the add area's categories shown as a line of pills (every category starts that way). */
export function addAreaPills(page: Page, category: string): Locator {
  return addArea(page).getByRole("group", { name: category, exact: true });
}

/** Chooses a tag in one of the add area's categories, shown as pills (e.g. Area: Work); already chosen, it stays chosen. */
export async function chooseTag(page: Page, category: string, tag: string) {
  const pill = addAreaPills(page, category).getByRole("button", { name: tag, exact: true });
  if ((await pill.getAttribute("aria-pressed")) !== "true") await pill.click();
  await expect(pill).toHaveAttribute("aria-pressed", "true");
}

/** Ticks a tag in one of the add area's multi-select categories (the same as choosing one, with pills). */
export async function tickTag(page: Page, category: string, tag: string) {
  await chooseTag(page, category, tag);
}

/** Shows one of the add area's categories as a dropdown rather than pills (remembered for the tab on this device). */
export async function collapseCategory(page: Page, category: string) {
  await addArea(page).getByRole("button", { name: `Show ${category} as a dropdown` }).click();
}

/** The filter row above the note list. */
export function filterRow(page: Page): Locator {
  return page.locator(".filter-row");
}

/** Turns on edit-order mode, where tapping a note's row selects it (to change the selected notes' tags together). */
export async function startSelecting(page: Page) {
  await filterRow(page).getByRole("button", { name: "Edit order" }).click();
  await expect(filterRow(page).getByRole("button", { name: "Finish ordering" })).toBeVisible();
}

/** Taps a note's row: in edit-order mode, it selects or unselects the note. */
export async function tapNote(page: Page, title: string | RegExp) {
  await noteRow(page, title).locator(".note-body").click();
}

/** Opens one of the filter row's dropdowns, returning its list of tags (check boxes). */
export async function openFilter(page: Page, category: string): Promise<Locator> {
  const list = filterRow(page).getByRole("group", { name: category, exact: true });
  if (!(await list.isVisible())) await filterRow(page).getByRole("button", { name: new RegExp(`^${category}: `) }).click();
  await expect(list).toBeVisible();
  return list;
}

/** Ticks or unticks a tag in one of the filter row's dropdowns. */
export async function setFilter(page: Page, category: string, tag: string, ticked: boolean) {
  const list = await openFilter(page, category);
  await list.getByRole("checkbox", { name: new RegExp(`^${tag}\\b`) }).setChecked(ticked);
}

/** The notes page's titles of the listed notes, as a retrying check: `await expectTitles(page, [...])`. */
export async function expectTitles(page: Page, titles: string[]) {
  await expect.poll(() => noteTitles(page)).toEqual(titles);
}

/** A note's pills (its tags' names), for example `expect(pills(row)).toHaveText(["Work", "New"])`. */
export function pills(row: Locator): Locator {
  return row.locator(".note-body li");
}

/**
 * Holds a button with a finger for over a second and lifts it, as Chrome on Android does: the pointer
 * events arrive, but no click follows them.
 */
export async function fingerHoldWithoutClick(page: Page, button: Locator) {
  const box = (await button.boundingBox())!;
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, pointerType: "touch", isPrimary: true, pointerId: 7 };
  await button.dispatchEvent("pointerdown", { ...at, button: 0, buttons: 1 });
  await expect(button).toHaveClass(/(^| )held( |$)/, { timeout: 2_000 });
  await button.dispatchEvent("pointerup", { ...at, button: 0, buttons: 0 });
}

/**
 * The add area while it shows the open long note's tags and parent ("Tags for this Long note" mode, the
 * default while a long note is open).
 */
export function longNoteTags(page: Page): Locator {
  return addArea(page).getByRole("group", { name: "Long note tags" });
}

/** Switches the add area from the long note's tags to adding a regular note ("Add a regular note"). */
export async function addRegularNote(page: Page) {
  await longNoteTags(page).getByRole("button", { name: "Add a regular note" }).click();
  await expect(longNoteTags(page)).toHaveCount(0);
}

/**
 * A long editor's "…" menu (by Finish: Print, Export, Open a tab alongside, Expand, the due date), opened if
 * it isn't already. Its items are `menuitem`s.
 */
export async function editorMenu(editor: Locator): Promise<Locator> {
  const menu = editor.getByRole("menu", { name: "More options" });
  if (!(await menu.isVisible())) await editor.getByRole("button", { name: "More options" }).click();
  await expect(menu).toBeVisible();
  return menu;
}

/** An item in a long editor's "…" menu (see `editorMenu`), with the menu opened. */
export async function editorMenuItem(editor: Locator, name: string | RegExp): Promise<Locator> {
  return (await editorMenu(editor)).getByRole("menuitem", { name });
}
