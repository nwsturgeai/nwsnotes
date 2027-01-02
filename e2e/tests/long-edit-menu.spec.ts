import type { Locator, Page } from "@playwright/test";
import { expect, fingerHoldWithoutClick, noteRow, openNotes, selectTab, test } from "./fixtures";

/*
 * A long note's Edit button held down (Specs/long-form.md, "Choosing where a long note opens"): a menu of
 * "Edit here", "Edit in new column" and "Edit in other column". The seed has "All", "Work" (1), "Home" (2) and
 * "On hold" (3), and the long note 7, "Holiday plans" (Home).
 */

const editor = (page: Page) => page.getByRole("dialog", { name: "Long note" });
const menu = (page: Page) => page.getByRole("menu", { name: "Where to edit" });
const item = (page: Page, name: string) => menu(page).getByRole("menuitem", { name, exact: true });

/** The side-by-side column at `index` (from 0). */
function column(page: Page, index: number): Locator {
  return page.getByRole("region", { name: new RegExp(`^Column ${index + 1}: `) });
}
const columnTab = (page: Page, index: number) => column(page, index).getByRole("button", { name: /^Tab: / });

/** "Holiday plans"'s Edit button: in the one-tab list, or in a column. */
function holidayEdit(page: Page, inColumn?: number): Locator {
  const scope = inColumn === undefined ? page : column(page, inColumn);
  return scope.locator("li[data-note-id]").filter({ hasText: /^Holiday plans/ }).getByRole("button", { name: "Edit note" }).first();
}

/** Holds a button down with the mouse until it's held (a second), then lets go: the menu opens. */
async function hold(page: Page, button: Locator) {
  await button.hover();
  await page.mouse.down();
  await expect(button).toHaveClass(/(^| )held( |$)/, { timeout: 2_000 });
  await page.mouse.up();
  await expect(menu(page)).toBeVisible();
}

async function turnOnSideBySide(page: Page) {
  await page.getByRole("tablist", { name: "Tabs", exact: true }).locator(".tab-more-button").click();
  await page.getByRole("menuitem", { name: "Side by side" }).click();
  await expect(page.locator(".side-column")).toHaveCount(2);
}

async function chooseColumnTab(page: Page, index: number, tab: string) {
  await columnTab(page, index).click();
  await page.getByRole("menu", { name: "Tabs" }).getByRole("menuitemradio", { name: tab, exact: true }).click();
  await expect(columnTab(page, index)).toHaveAccessibleName(`Tab: ${tab}`);
}

const editorIn = (page: Page, index: number) => page.locator(`[role="dialog"][aria-label="Long note"][data-column="${index}"]`);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
});

test("in one tab, holding a long note's Edit button offers Edit here and Edit in new column; Edit here opens it as a click does", async ({ page }) => {
  await selectTab(page, "Home");
  await hold(page, holidayEdit(page));
  await expect(menu(page).getByRole("menuitem")).toHaveText(["Edit here", "Edit in new column", "Edit in other column"]);
  await expect(item(page, "Edit in new column")).toBeEnabled();
  await expect(item(page, "Edit in other column")).toBeDisabled();
  await expect(item(page, "Edit in other column")).toHaveAttribute("title", "Only side by side");
  // Letting go didn't open the note: only the menu.
  await expect(editor(page)).toHaveCount(0);

  await item(page, "Edit here").click();
  await expect(menu(page)).toHaveCount(0);
  await expect(editor(page)).toBeVisible();
  await expect(page).toHaveURL(/note=7/);
  await expect(page.locator(".side-column")).toHaveCount(0);
});

test("Escape or a press elsewhere closes the menu without opening anything; a plain click still opens the note", async ({ page }) => {
  await selectTab(page, "Home");
  await hold(page, holidayEdit(page));
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  await hold(page, holidayEdit(page));
  await page.locator(".filter-row").click({ position: { x: 5, y: 5 } });
  await expect(menu(page)).toHaveCount(0);
  await expect(editor(page)).toHaveCount(0);

  await holidayEdit(page).click();
  await expect(editor(page)).toBeVisible();
});

test("a finger held on the button opens the menu too", async ({ page }) => {
  await selectTab(page, "Home");
  await fingerHoldWithoutClick(page, holidayEdit(page));
  await expect(menu(page)).toBeVisible();
  await expect(editor(page)).toHaveCount(0);
});

test("Edit in new column turns side by side on, this tab in both columns, the note open in the second", async ({ page }) => {
  await selectTab(page, "Home");
  await hold(page, holidayEdit(page));
  await item(page, "Edit in new column").click();
  await expect(page.locator(".side-column")).toHaveCount(2);
  await expect(columnTab(page, 0)).toHaveAccessibleName("Tab: Home");
  await expect(columnTab(page, 1)).toHaveAccessibleName("Tab: Home");
  await expect(editorIn(page, 1)).toBeVisible();
  await expect(editorIn(page, 0)).toHaveCount(0);
  // The note's column is Active, its editor the parent of new notes; the address doesn't name it.
  await expect(column(page, 1)).toHaveClass(/\bactive\b/);
  await expect(editorIn(page, 1).getByRole("button", { name: "New notes go inside this note" })).toHaveAttribute("aria-pressed", "true");
  await expect(page).not.toHaveURL(/note=/);

  // Back: one tab again, the editor finished.
  await page.goBack();
  await expect(page.locator(".side-column")).toHaveCount(0);
  await expect(editor(page)).toHaveCount(0);
});

test("Edit in new column is greyed out where two columns don't fit", async ({ page }) => {
  await selectTab(page, "Home");
  await page.setViewportSize({ width: 550, height: 800 });
  await hold(page, holidayEdit(page));
  await expect(item(page, "Edit in new column")).toBeDisabled();
  await expect(item(page, "Edit in new column")).toHaveAttribute("title", "There isn't room for another column");
});

test("side by side, Edit in other column opens the note in the other of two columns", async ({ page }) => {
  await turnOnSideBySide(page);
  await chooseColumnTab(page, 0, "Home");
  await chooseColumnTab(page, 1, "All");
  await hold(page, holidayEdit(page, 0));
  await expect(item(page, "Edit in new column")).toBeDisabled();
  await expect(item(page, "Edit in new column")).toHaveAttribute("title", "Already side by side");
  await item(page, "Edit in other column").click();
  await expect(editorIn(page, 1)).toBeVisible();
  await expect(editorIn(page, 0)).toHaveCount(0);
  await expect(column(page, 1)).toHaveClass(/\bactive\b/);
});

test("side by side with three columns, Edit in other column opens the note in the rightmost column that isn't this one", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 800 });
  await turnOnSideBySide(page);
  const more = page.locator(".side-column").last().getByRole("button", { name: "More options" });
  await more.click();
  await page.getByRole("menu", { name: "More options" }).getByRole("menuitem", { name: "Show a third tab" }).click();
  await expect(page.locator(".side-column")).toHaveCount(3);
  for (const index of [0, 1, 2]) await chooseColumnTab(page, index, "Home");

  // From the first column: the third.
  await hold(page, holidayEdit(page, 0));
  await item(page, "Edit in other column").click();
  await expect(editorIn(page, 2)).toBeVisible();
  await editorIn(page, 2).getByRole("button", { name: "Finish" }).click();
  await expect(editor(page)).toHaveCount(0);

  // From the third column itself: the second.
  await hold(page, holidayEdit(page, 2));
  await item(page, "Edit in other column").click();
  await expect(editorIn(page, 1)).toBeVisible();
  await expect(editorIn(page, 2)).toHaveCount(0);
});

test("in one tab, Ctrl-click on a long note's Edit button does Edit in new column, without the menu", async ({ page }) => {
  await selectTab(page, "Home");
  await expect(holidayEdit(page)).toHaveAttribute("title", "Edit note (Ctrl+click: edit in new column)");
  await holidayEdit(page).click({ modifiers: ["Control"] });
  await expect(menu(page)).toHaveCount(0);
  await expect(page.locator(".side-column")).toHaveCount(2);
  await expect(columnTab(page, 1)).toHaveAccessibleName("Tab: Home");
  await expect(editorIn(page, 1)).toBeVisible();
  await expect(editorIn(page, 0)).toHaveCount(0);
  // No new browser tab opened.
  expect(page.context().pages()).toHaveLength(1);
});

test("side by side, Ctrl-click on a long note's Edit button does Edit in other column", async ({ page }) => {
  await turnOnSideBySide(page);
  await chooseColumnTab(page, 0, "Home");
  await chooseColumnTab(page, 1, "All");
  await expect(holidayEdit(page, 0)).toHaveAttribute("title", "Edit note (Ctrl+click: edit in other column)");
  await holidayEdit(page, 0).click({ modifiers: ["Control"] });
  await expect(editorIn(page, 1)).toBeVisible();
  await expect(editorIn(page, 0)).toHaveCount(0);
  expect(page.context().pages()).toHaveLength(1);
});

test("where two columns don't fit, Ctrl-click on a long note's Edit button is left to the browser (a new tab)", async ({ page }) => {
  await selectTab(page, "Home");
  await page.setViewportSize({ width: 550, height: 800 });
  await expect(holidayEdit(page)).toHaveAttribute("title", "Edit note");
  const newTab = page.context().waitForEvent("page");
  await holidayEdit(page).click({ modifiers: ["Control"] });
  await newTab;
  await expect(page.locator(".side-column")).toHaveCount(0);
  await expect(editor(page)).toHaveCount(0);
});
