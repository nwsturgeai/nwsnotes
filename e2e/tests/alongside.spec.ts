import type { Locator, Page } from "@playwright/test";
import { editorMenu, editorMenuItem, expect, noteRow, openNotes, selectTab, test, openSettings } from "./fixtures";

/*
 * "Open tab alongside" (Specs/long-form.md, "Opening a tab alongside"): from a one-tab long editor
 * (opened from a list, or a pseudo-tab's), side by side with the editor on the left and a chosen tab on
 * the right. The seed has "All", "Work" (1), "Home" (2) and "On hold" (3), and the long note 7,
 * "Holiday plans" (Home), with typed details.
 */

const editor = (page: Page) => page.getByRole("dialog", { name: "Long note" });
/** "Open a tab alongside" in the editor's "…" menu, with the menu opened. */
const alongsideItem = (page: Page) => editorMenuItem(editor(page), "Open a tab alongside");
const alongsideDialog = (page: Page) => page.getByRole("dialog", { name: "Open a tab alongside" });

/** The side-by-side column at `index` (from 0). */
function column(page: Page, index: number): Locator {
  return page.getByRole("region", { name: new RegExp(`^Column ${index + 1}: `) });
}
const columnTab = (page: Page, index: number) => column(page, index).getByRole("button", { name: /^Tab: / });

/** Opens "Holiday plans" in the one-tab editor, from the Home tab. */
async function openHoliday(page: Page) {
  await selectTab(page, "Home");
  await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  await expect(editor(page)).toBeVisible();
}

/** Marks the open editor's element, to tell afterwards that it's the same one (not opened afresh). */
async function markEditor(page: Page) {
  await editor(page).evaluate((element) => {
    (element as HTMLElement).dataset.marked = "yes";
  });
}

async function openAlongside(page: Page, tab: string) {
  await (await alongsideItem(page)).click();
  await alongsideDialog(page).getByRole("radio", { name: tab, exact: true }).check();
  await alongsideDialog(page).getByRole("button", { name: "Open tab alongside" }).click();
  await expect(page.locator(".side-column")).toHaveCount(2);
}

/** The typed details of the note with this title, as the server has them. */
async function savedDetails(page: Page, title: string): Promise<string | undefined> {
  const data = (await (await page.request.get("/api/notes")).json()) as { notes: { titleText?: string; detailsText?: string }[] };
  return data.notes.find((note) => note.titleText === title)?.detailsText;
}

const remembered = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("nwsnotes.sideBySide") ?? "null") as unknown);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
});

test("the option is in the one-tab editor's \"…\" menu, after Print, only while side by side would fit", async ({ page }) => {
  await openHoliday(page);
  // Typed details have no Export: it's straight after Print, before the due date.
  await expect((await editorMenu(editor(page))).getByRole("menuitem")).toHaveText(["Print", "Open a tab alongside", "View complete hierarchy", "View complete hierarchy alongside", "Set due date", "Set Waiting and Finish", "Archive and Finish"]);
  // Too narrow for two columns: not there; wide enough again: back.
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 550, height: 800 });
  await expect(await alongsideItem(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(await alongsideItem(page)).toBeVisible();
});

test("the option isn't shown with fewer than two tabs besides All, nor in an editor side by side", async ({ page }) => {
  await openHoliday(page);
  await (await alongsideItem(page)).click();
  await alongsideDialog(page).getByRole("button", { name: "Open tab alongside" }).click();
  await expect(page.locator(".side-column")).toHaveCount(2);
  await expect(await editorMenuItem(editor(page), "Open a tab alongside")).toHaveCount(0);
  await page.goto("/");
  await page.evaluate(() => localStorage.removeItem("nwsnotes.sideBySide"));
  for (const id of [1, 3]) expect((await page.request.delete(`/api/tabs/${id}`)).ok()).toBe(true);
  await openNotes(page);
  await openHoliday(page);
  await expect(await alongsideItem(page)).toHaveCount(0);
});

test("a new note's option is greyed out until its title is accepted", async ({ page }) => {
  await page.getByRole("button", { name: "Show all tags" }).click();
  await page.getByRole("button", { name: "Create long note" }).click();
  await expect(await alongsideItem(page)).toBeDisabled();
  await expect(await alongsideItem(page)).toHaveAttribute("title", "Accept the title first");
  await page.keyboard.press("Escape");
  await editor(page).getByRole("textbox", { name: "Long note title" }).fill("Trip to Rome");
  await editor(page).getByRole("textbox", { name: "Long note title" }).press("Enter");
  await expect(await alongsideItem(page)).toBeEnabled();
});

test("the dialog lists every tab, starting on the current one; Cancel and Escape leave everything as it was", async ({ page }) => {
  await openHoliday(page);
  await (await alongsideItem(page)).click();
  const radios = alongsideDialog(page).getByRole("radio");
  await expect(radios).toHaveCount(4);
  await expect(alongsideDialog(page).locator("label")).toHaveText(["All", "Work", "Home", "On hold"]);
  await expect(alongsideDialog(page).getByRole("radio", { name: "Home", exact: true })).toBeChecked();
  await alongsideDialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(alongsideDialog(page)).toHaveCount(0);
  await (await alongsideItem(page)).click();
  await page.keyboard.press("Escape");
  await expect(alongsideDialog(page)).toHaveCount(0);
  await expect(page.locator(".side-column")).toHaveCount(0);
  await expect(editor(page)).toBeVisible();
  await expect(page).toHaveURL(/note=7/);
});

test("Open tab alongside moves the editor as it is into the first column, with the chosen tab beside it", async ({ page }) => {
  await openHoliday(page);
  const details = editor(page).getByRole("textbox", { name: "Details" });
  // Not yet saved (the autosave waits 30 seconds): it goes across as it is.
  await details.fill("Flights\nHotel\nVisa");
  await markEditor(page);
  await openAlongside(page, "Work");
  await expect(columnTab(page, 1)).toHaveAccessibleName("Tab: Work");
  const moved = page.locator('[role="dialog"][aria-label="Long note"][data-column="0"]');
  await expect(moved).toHaveAttribute("data-marked", "yes");
  await expect(moved.getByRole("textbox", { name: "Details" })).toHaveValue("Flights\nHotel\nVisa");
  // The first column is the tab it was opened on (Home), Active, with the editor selected as the parent.
  await expect(column(page, 0)).toHaveAccessibleName("Column 1: Home");
  await expect(column(page, 0)).toHaveClass(/\bactive\b/);
  await expect(moved.getByRole("button", { name: "New notes go inside this note" })).toHaveAttribute("aria-pressed", "true");
  await expect(column(page, 1).locator("li[data-note-id]").first()).toBeVisible();
  // Side by side, the address doesn't name the note; the two columns are remembered.
  await expect(page).not.toHaveURL(/note=/);
  expect(await remembered(page)).toMatchObject({ on: true, tabs: [2, 1], active: 0 });
});

test("Back goes back to one tab with the editor as it is, and Forward side by side again", async ({ page }) => {
  await openHoliday(page);
  await editor(page).getByRole("textbox", { name: "Details" }).fill("Flights\nHotel\nVisa");
  await markEditor(page);
  await openAlongside(page, "Work");

  await page.goBack();
  await expect(page.locator(".side-column")).toHaveCount(0);
  await expect(page).toHaveURL(/\?tab=2&note=7$/);
  await expect(editor(page)).toHaveAttribute("data-marked", "yes");
  await expect(editor(page)).not.toHaveClass(/in-column/);
  await expect(editor(page).getByRole("textbox", { name: "Details" })).toHaveValue("Flights\nHotel\nVisa");
  await expect(await alongsideItem(page)).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goForward();
  await expect(page.locator(".side-column")).toHaveCount(2);
  await expect(columnTab(page, 1)).toHaveAccessibleName("Tab: Work");
  await expect(page.locator('[role="dialog"][aria-label="Long note"][data-column="0"]')).toHaveAttribute("data-marked", "yes");

  // Finishing it there, Back opens the note again in one tab.
  await page.locator('[role="dialog"][aria-label="Long note"][data-column="0"]').getByRole("button", { name: "Finish" }).click();
  await expect(editor(page)).toHaveCount(0);
  await expect.poll(() => savedDetails(page, "Holiday plans")).toBe("Flights\nHotel\nVisa");
  await page.goBack();
  await expect(page.locator(".side-column")).toHaveCount(0);
  await expect(editor(page).getByRole("textbox", { name: "Long note title" })).toHaveValue("Holiday plans");
});

test("Back finishes the other columns' editors first", async ({ page }) => {
  const response = await page.request.post("/api/notes", { data: { titleText: "Work plan", tagIds: [1], detailsText: "" } });
  expect(response.ok()).toBe(true);
  await openNotes(page);
  await openHoliday(page);
  await openAlongside(page, "Work");
  await column(page, 1).locator("li[data-note-id]").filter({ hasText: "Work plan" }).getByRole("button", { name: "Edit note" }).click();
  const other = page.locator('[role="dialog"][aria-label="Long note"][data-column="1"]');
  await other.getByRole("textbox", { name: "Details" }).fill("Agenda");
  await page.goBack();
  await expect(page.locator(".side-column")).toHaveCount(0);
  await expect(editor(page)).toHaveCount(1);
  await expect(editor(page).getByRole("textbox", { name: "Long note title" })).toHaveValue("Holiday plans");
  await expect.poll(() => savedDetails(page, "Work plan")).toBe("Agenda");
});

test("from a pseudo-tab, its own tab is greyed out and the one before it chosen; its editor moves as it is", async ({ page }) => {
  expect((await page.request.post("/api/tabs", { data: { name: "Holiday", categories: [], noteId: 7 } })).ok()).toBe(true);
  await openNotes(page);
  await selectTab(page, "Holiday");
  await expect(editor(page)).toBeVisible();
  await markEditor(page);
  await (await alongsideItem(page)).click();
  await expect(alongsideDialog(page).getByRole("radio", { name: "Holiday", exact: true })).toBeDisabled();
  await expect(alongsideDialog(page).getByRole("radio", { name: "On hold", exact: true })).toBeChecked();
  await alongsideDialog(page).getByRole("button", { name: "Open tab alongside" }).click();
  await expect(page.locator(".side-column")).toHaveCount(2);
  await expect(columnTab(page, 0)).toHaveAccessibleName("Tab: Holiday");
  await expect(columnTab(page, 1)).toHaveAccessibleName("Tab: On hold");
  await expect(column(page, 0).getByRole("dialog", { name: "Long note" })).toHaveAttribute("data-marked", "yes");
  // Back: one tab, on the pseudo-tab, the same editor.
  await page.goBack();
  await expect(page.locator(".side-column")).toHaveCount(0);
  await expect(editor(page)).toHaveAttribute("data-marked", "yes");
  await expect(page.getByRole("tab", { name: "Holiday", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("opened from a list, the note's own pseudo-tab is greyed out too", async ({ page }) => {
  expect((await page.request.post("/api/tabs", { data: { name: "Holiday", categories: [], noteId: 7 } })).ok()).toBe(true);
  await openNotes(page);
  await openHoliday(page);
  await (await alongsideItem(page)).click();
  await expect(alongsideDialog(page).getByRole("radio", { name: "Holiday", exact: true })).toBeDisabled();
  await expect(alongsideDialog(page).getByRole("radio", { name: "Home", exact: true })).toBeChecked();
});

test("in stylus mode, finger taps on the \"…\" button and the option are ignored (they flash red); a stylus or mouse works", async ({ page, isMobile }) => {
  test.skip(!isMobile, "needs a touch screen");
  await openSettings(page);
  await page.locator("label.switch").filter({ hasText: "Stylus mode" }).click();
  await page.getByRole("link", { name: "← Notes" }).click();
  await openHoliday(page);
  const tap = async (target: Locator) => {
    const box = (await target.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  };
  const more = editor(page).getByRole("button", { name: "More options" });
  await tap(more);
  await expect(more).toHaveClass(/ignored-tap/);
  await expect(editor(page).getByRole("menu", { name: "More options" })).toHaveCount(0);
  const item = await alongsideItem(page);
  await tap(item);
  await expect(item).toHaveClass(/ignored-tap/);
  await expect(alongsideDialog(page)).toHaveCount(0);
  await item.click();
  await expect(alongsideDialog(page)).toBeVisible();
});
