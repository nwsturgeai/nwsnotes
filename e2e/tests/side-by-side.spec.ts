import type { Locator, Page } from "@playwright/test";
import { expect, filterRow, openNotes, pills, selectTab, test } from "./fixtures";

/*
 * Side-by-side tabs (Specs/tabs.md, "Side-by-side tabs"): on a wide window, a column per tab.
 * The seed has "All", "Work", "Home" and "On hold".
 */

const ALL = ["Plan the team meeting", "Buy milk", "Read the quarterly report", "Old invoice", "", "Holiday plans", "Book flights", "Garden ideas"];
const WORK = ["Plan the team meeting", "Read the quarterly report", "Old invoice"];
const HOME = ["Buy milk", "", "Holiday plans", "Book flights", "Garden ideas"];
const ON_HOLD = ["Read the quarterly report"];

/** The side-by-side column at `index` (from 0). */
function column(page: Page, index: number): Locator {
  return page.getByRole("region", { name: new RegExp(`^Column ${index + 1}: `) });
}

/** A column's tab dropdown button. */
function columnTab(page: Page, index: number): Locator {
  return column(page, index).getByRole("button", { name: /^Tab: / });
}

/** The titles a column lists, top to bottom (handwritten notes are ""). */
async function columnTitles(page: Page, index: number): Promise<string[]> {
  return column(page, index)
    .locator("li[data-note-id] .note-body")
    .evaluateAll((bodies) =>
      bodies.map((body) => {
        // The title is everything in the note's body apart from its pills.
        const copy = body.cloneNode(true) as Element;
        copy.querySelectorAll("ul").forEach((list) => list.remove());
        return (copy.textContent ?? "").trim();
      }),
    );
}

async function expectColumn(page: Page, index: number, tab: string, titles: string[]) {
  await expect(columnTab(page, index)).toHaveAccessibleName(`Tab: ${tab}`);
  await expect.poll(() => columnTitles(page, index)).toEqual(titles);
}

/** Turns side-by-side mode on from the tabs "…" menu (two columns); with `third`, then shows a third column too. */
async function turnOn(page: Page, third = false) {
  await page.getByRole("tablist", { name: "Tabs", exact: true }).locator(".tab-more-button").click();
  await page.getByRole("menuitem", { name: "Side by side" }).click();
  await expect(page.locator(".side-column")).toHaveCount(2);
  if (third) await showThirdTab(page);
}

/** Chooses "Show a third tab" in the last column's "…" menu. */
async function showThirdTab(page: Page) {
  await moreButton(page).click();
  await moreMenu(page).getByRole("menuitem", { name: "Show a third tab" }).click();
  await expect(page.locator(".side-column")).toHaveCount(3);
}

/** Chooses a tab in a column's dropdown. */
async function chooseColumnTab(page: Page, index: number, tab: string) {
  await columnTab(page, index).click();
  await page.getByRole("menu", { name: "Tabs" }).getByRole("menuitemradio", { name: tab, exact: true }).click();
}

const isActive = (page: Page, index: number) => expect(column(page, index)).toHaveClass(/\bactive\b/);

/** The last column's "…" menu button. */
const moreButton = (page: Page) => page.locator(".side-column").last().getByRole("button", { name: "More options" });
const moreMenu = (page: Page) => page.getByRole("menu", { name: "More options" });

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openNotes(page);
});

test("the … button is always shown, and its menu ends with Side by side", async ({ page }) => {
  // Every tab fits, so the menu holds only "Side by side".
  const more = page.getByRole("button", { name: "More tab options" });
  await expect(more).toBeVisible();
  await more.click();
  const menu = page.getByRole("menu", { name: "More tab options" });
  await expect(menu.getByRole("menuitem")).toHaveText(["Side by side"]);
});

test("with fewer than two tabs besides All, Side by side isn't offered, and … only shows for tabs that don't fit", async ({ page }) => {
  // The seed's tabs are Work (1), Home (2) and On hold (3): leave only Work.
  for (const id of [2, 3]) expect((await page.request.delete(`/api/tabs/${id}`)).ok()).toBe(true);
  await page.reload();
  const strip = page.getByRole("tablist", { name: "Tabs", exact: true });
  await expect(strip.getByRole("tab")).toHaveText(["All", "Work"]);
  await expect(strip.locator(".tab-more-button")).toHaveCount(0);

  // Too narrow for both tabs: "…" holds the one that doesn't fit, and nothing else.
  await page.setViewportSize({ width: 150, height: 800 });
  await strip.getByRole("button", { name: "1 more tab" }).click();
  await expect(page.getByRole("menu", { name: "1 more tab" }).getByRole("menuitem")).toHaveText(["Work"]);
});

test("deleting tabs while side by side, down to one besides All, goes back to one tab", async ({ page }) => {
  await turnOn(page);
  await column(page, 1).locator(".side-column-header").click();
  for (const id of [2, 3]) expect((await page.request.delete(`/api/tabs/${id}`)).ok()).toBe(true);
  // Another page's change reaches this one by live update.
  await expect(page.locator(".side-column")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Work", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("Side by side shows a column per tab, with no header strip, tab strip or filter row", async ({ page }) => {
  await turnOn(page);
  await expect(page.getByRole("banner")).toHaveCount(0);
  await expect(page.getByRole("tablist", { name: "Tabs", exact: true })).toHaveCount(0);
  await expect(filterRow(page)).toHaveCount(0);
  // The column headers are at the very top of the page.
  expect((await column(page, 0).locator(".side-column-header").boundingBox())!.y).toBe(0);
  // It always starts with two columns, the first tabs in order ("All" first), though 1280px would hold four.
  await expect(page.locator(".side-column")).toHaveCount(2);
  await expectColumn(page, 0, "All", ALL);
  await expectColumn(page, 1, "Work", WORK);
  // The tab that was selected ("All") is the Active column; the others' pills are as on their tabs.
  await isActive(page, 0);
  await expect(pills(column(page, 1).locator("li[data-note-id]").filter({ hasText: "Read the quarterly report" }))).toHaveText(["Reading"]);
});

test("the last column's … menu can show a third tab where it fits, and side by side starts with two again", async ({ page }) => {
  await turnOn(page);
  await moreButton(page).click();
  await expect(moreMenu(page).getByRole("menuitem")).toHaveText(["Expand this tab", "Show a third tab", "Settings"]);
  await moreMenu(page).getByRole("menuitem", { name: "Show a third tab" }).click();
  // The next tab not shown; the "…" menu moves to the new last column, and column 2 gets an expand button.
  await expectColumn(page, 2, "Home", HOME);
  await expect(column(page, 1).getByRole("button", { name: "Show only this tab" })).toBeVisible();
  await expect(column(page, 1).getByRole("button", { name: "More options" })).toHaveCount(0);
  // Three is the most: there's no "Show a third tab" (nor a fourth), though four would fit.
  await moreButton(page).click();
  await expect(moreMenu(page).getByRole("menuitem")).toHaveText(["Expand this tab", "Settings"]);
  await page.keyboard.press("Escape");

  // Too narrow for three: two again, and the option is back only once three fit.
  await page.setViewportSize({ width: 800, height: 800 });
  await expect(page.locator(".side-column")).toHaveCount(2);
  await moreButton(page).click();
  await expect(moreMenu(page).getByRole("menuitem", { name: "Show a third tab" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator(".side-column")).toHaveCount(3);

  // Reloading (or turning the mode on again) starts with two.
  await page.reload();
  await expect(page.locator(".side-column")).toHaveCount(2);
  await column(page, 0).getByRole("button", { name: "Show only this tab" }).click();
  await turnOn(page);
  await expect(page.locator(".side-column")).toHaveCount(2);
});

test("the selected tab stays selected, in the Active column, and the filter row's choices come back afterwards", async ({ page }) => {
  await selectTab(page, "Home");
  await filterRow(page).getByRole("button", { name: /^Topic: / }).click();
  await filterRow(page).getByRole("group", { name: "Topic", exact: true }).getByRole("checkbox", { name: /^Ideas\b/ }).check();
  await page.keyboard.press("Escape");
  await turnOn(page);
  // The first time, the columns show the first tabs in order, with "Home" put in the Active (first) column, unfiltered.
  await expectColumn(page, 0, "Home", HOME);
  await expectColumn(page, 1, "Work", WORK);
  await isActive(page, 0);

  await column(page, 0).getByRole("button", { name: "Show only this tab" }).click();
  await expect(page.getByRole("tab", { name: "Home", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(filterRow(page)).toHaveClass(/\bfiltered\b/);
});

test("clicking a column's header makes it Active, and new notes go to its tab", async ({ page }) => {
  await turnOn(page, true);
  await column(page, 2).locator(".side-column-header").click();
  await isActive(page, 2);
  await expect(column(page, 0)).not.toHaveClass(/\bactive\b/);
  // The address has the Active column's tab, in place (Back doesn't go to the column before).
  await expect(page).toHaveURL(/\/\?tab=\d+$/);

  await page.getByRole("textbox", { name: "New note" }).fill("Paint the fence");
  await page.keyboard.press("Enter");
  await expectColumn(page, 2, "Home", [...HOME, "Paint the fence"]);
  await expectColumn(page, 0, "All", [...ALL, "Paint the fence"]);
  await expectColumn(page, 1, "Work", WORK);
});

test("a column's dropdown changes its tab, and a tab shown in another column is shown in both", async ({ page }) => {
  await turnOn(page);
  await chooseColumnTab(page, 1, "On hold");
  await expectColumn(page, 1, "On hold", ON_HOLD);
  await chooseColumnTab(page, 0, "On hold");
  // "On hold" stays in column 2 too (no swap); the column it was chosen in becomes Active.
  await expectColumn(page, 0, "On hold", ON_HOLD);
  await expectColumn(page, 1, "On hold", ON_HOLD);
  await isActive(page, 0);
  await expect(column(page, 1)).not.toHaveClass(/\bactive\b/);
});

test("with the same tab in two columns, either can be made Active, and both are remembered", async ({ page }) => {
  await turnOn(page);
  await chooseColumnTab(page, 1, "All");
  await expectColumn(page, 0, "All", ALL);
  await expectColumn(page, 1, "All", ALL);
  await isActive(page, 1);
  const address = page.url();

  // Clicking the other copy's header makes it Active: the selected tab (and the address) doesn't change.
  await column(page, 0).locator(".side-column-header").click();
  await isActive(page, 0);
  await expect(column(page, 1)).not.toHaveClass(/\bactive\b/);
  expect(page.url()).toBe(address);
  await column(page, 1).locator(".side-column-header").click();
  await isActive(page, 1);

  await page.reload();
  await expectColumn(page, 0, "All", ALL);
  await expectColumn(page, 1, "All", ALL);
  await isActive(page, 1);
});

test("a note added doesn't move the other columns, so a second copy of a tab can stay on older notes", async ({ page }) => {
  // Short enough for the columns to scroll.
  await page.setViewportSize({ width: 1280, height: 360 });
  await turnOn(page);
  await chooseColumnTab(page, 1, "All");
  await isActive(page, 1);
  const list = (index: number) => column(page, index).locator(".side-column-list");
  const scrollTop = (index: number) => list(index).evaluate((element) => element.scrollTop);
  const atBottom = (index: number) => list(index).evaluate((element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 1);
  await expect.poll(() => list(0).evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await list(0).evaluate((element) => {
    element.scrollTop = 0;
  });

  await page.getByRole("textbox", { name: "New note" }).fill("Paint the fence");
  await page.keyboard.press("Enter");
  await expectColumn(page, 1, "All", [...ALL, "Paint the fence"]);
  await expectColumn(page, 0, "All", [...ALL, "Paint the fence"]);
  // The Active column jumps to its bottom, to the new note; the other stays at the top.
  await expect.poll(() => atBottom(1)).toBe(true);
  expect(await scrollTop(0)).toBe(0);
});

test("the columns and the Active column are remembered on this device", async ({ page }) => {
  await turnOn(page);
  await chooseColumnTab(page, 0, "Home");
  await column(page, 1).locator(".side-column-header").click();
  await openNotes(page, "/");
  // Opening the page selects the remembered Active column's tab.
  await expectColumn(page, 0, "Home", HOME);
  await expectColumn(page, 1, "Work", WORK);
  await isActive(page, 1);
  await expect(page).toHaveURL(/\/\?tab=\d+$/);
});

test("Show only this tab goes back to one tab, with that column's tab selected", async ({ page }) => {
  await turnOn(page, true);
  await column(page, 1).getByRole("button", { name: "Show only this tab" }).click();
  await expect(page.locator(".side-column")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Work", exact: true })).toHaveAttribute("aria-selected", "true");
  // It stays off after a reload.
  await page.reload();
  await expect(page.getByRole("tab", { name: "Work", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".side-column")).toHaveCount(0);
});

test("the last column has a … menu instead of an expand button: expand, reorder notes and Settings", async ({ page }) => {
  await turnOn(page);
  // The other column keeps its expand button.
  await expect(column(page, 0).getByRole("button", { name: "Show only this tab" })).toBeVisible();
  await expect(column(page, 1).getByRole("button", { name: "Show only this tab" })).toHaveCount(0);

  await moreButton(page).click();
  await expect(moreMenu(page).getByRole("menuitem")).toHaveText(["Expand this tab", "Show a third tab", "Settings"]);
  const reorder = moreMenu(page).getByRole("menuitemcheckbox", { name: "Reorder notes" });
  await expect(reorder).toHaveAttribute("aria-checked", "false");
  // Escape closes it.
  await page.keyboard.press("Escape");
  await expect(moreMenu(page)).toHaveCount(0);

  // Reorder notes turns on every column's grips, and is ticked; choosing it again turns them off.
  await moreButton(page).click();
  await reorder.click();
  await expect(moreMenu(page)).toHaveCount(0);
  for (const index of [0, 1]) await expect(column(page, index).getByTitle("Drag to reorder").first()).toBeVisible();
  await moreButton(page).click();
  await expect(reorder).toHaveAttribute("aria-checked", "true");
  await reorder.click();
  await expect(page.getByTitle("Drag to reorder")).toHaveCount(0);

  // Settings goes to the settings page; back from it, the columns are still there.
  await moreButton(page).click();
  await moreMenu(page).getByRole("menuitem", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "← Notes" }).click();
  await expectColumn(page, 1, "Work", WORK);

  // Expand this tab goes back to one tab, with the last column's tab selected.
  await moreButton(page).click();
  await moreMenu(page).getByRole("menuitem", { name: "Expand this tab" }).click();
  await expect(page.locator(".side-column")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Work", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("on a window too narrow for two columns, one tab shows, and the columns come back when it widens", async ({ page }) => {
  await turnOn(page);
  await column(page, 1).locator(".side-column-header").click();
  await page.setViewportSize({ width: 500, height: 800 });
  await expect(page.locator(".side-column")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Work", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tablist", { name: "Tabs", exact: true }).locator(".tab-more-button").click();
  const item = page.getByRole("menuitem", { name: "Side by side" });
  await expect(item).toBeDisabled();
  await expect(item).toHaveAttribute("title", "Needs a wider window");
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 1280, height: 800 });
  await expectColumn(page, 1, "Work", WORK);
  await isActive(page, 1);
});

test("multi-select isn't available side by side", async ({ page }) => {
  await turnOn(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  const listCheck = page.getByRole("button", { name: "Select notes to change their tags" });
  await expect(listCheck).toBeDisabled();
  await expect(listCheck).toHaveAttribute("title", "Not available side by side");
});

test("the column headers can't be used while a note being edited has no title", async ({ page }) => {
  await turnOn(page);
  await column(page, 0).locator("li[data-note-id]").filter({ hasText: "Buy milk" }).getByRole("button", { name: "Edit note" }).first().click();
  await page.getByRole("textbox", { name: "Note title" }).fill("");
  await expect(columnTab(page, 1)).toBeDisabled();
  await expect(moreButton(page)).toBeDisabled();
  await expect(moreButton(page)).toHaveAttribute("title", "Finish or cancel the edit first");
  await column(page, 1).locator(".side-column-header").dispatchEvent("click");
  await isActive(page, 0);
});

// ---- Ordering and dragging between columns (Specs/notes.md) ----

/** A note in a column. */
const columnNote = (page: Page, index: number, title: string) => column(page, index).locator("li[data-note-id]").filter({ hasText: title });

/** Picks a note up by its grip and moves the pointer to (x, y), still held. */
async function pickUpAndMove(page: Page, note: Locator, x: number, y: number) {
  const grip = note.getByTitle("Drag to reorder");
  const from = (await grip.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 10 });
}

/** Drags a note to just below `below` (another note, in any column) and lets go. */
async function dragBelow(page: Page, note: Locator, below: Locator) {
  const box = (await below.boundingBox())!;
  await pickUpAndMove(page, note, box.x + box.width / 2, box.y + box.height - 4);
  await page.mouse.up();
}

/** Side by side, the Undo button is at the left of the first column's header (there's no header strip). */
const undoButton = (page: Page) => column(page, 0).locator(".side-column-header .undo-button");

async function turnOnOrdering(page: Page) {
  await turnOn(page, true);
  // Side by side, edit order is "Reorder notes" in the last column's "…" menu, and turns on every column's grips.
  await moreButton(page).click();
  await moreMenu(page).getByRole("menuitemcheckbox", { name: "Reorder notes" }).click();
  for (const index of [0, 1, 2]) await expect(column(page, index).getByTitle("Drag to reorder").first()).toBeVisible();
}

test("Reorder notes turns on every column's grips; a note dragged within its column moves there", async ({ page }) => {
  await turnOnOrdering(page);
  await dragBelow(page, columnNote(page, 2, "Garden ideas"), columnNote(page, 2, "Buy milk"));
  await expectColumn(page, 2, "Home", ["Buy milk", "Garden ideas", "", "Holiday plans", "Book flights"]);
  // One shared order: "All" follows.
  await expectColumn(page, 0, "All", ["Plan the team meeting", "Buy milk", "Garden ideas", "Read the quarterly report", "Old invoice", "", "Holiday plans", "Book flights"]);
});

test("a note dragged into another column gets its tags and its place in one save, with no dialog, and one Undo", async ({ page }) => {
  await turnOnOrdering(page);
  const saved = page.waitForResponse((response) => /\/api\/notes\/\d+\/tab-move$/.test(response.url()));
  const note = columnNote(page, 1, "Old invoice");
  const below = (await columnNote(page, 2, "Buy milk").boundingBox())!;
  await pickUpAndMove(page, note, below.x + below.width / 2, below.y + below.height - 4);
  // The column under the pointer is highlighted, with a gap.
  await expect(column(page, 2)).toHaveClass(/\bdrop-target\b/);
  await expect(column(page, 2).locator(".drag-gap")).toHaveCount(1);
  await page.mouse.up();
  expect((await saved).ok()).toBe(true);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: 'Moved to "Home"' })).toHaveText('Moved to "Home": Area: Work → Home');

  await expectColumn(page, 1, "Work", ["Plan the team meeting", "Read the quarterly report"]);
  await expectColumn(page, 2, "Home", ["Buy milk", "Old invoice", "", "Holiday plans", "Book flights", "Garden ideas"]);
  await expectColumn(page, 0, "All", ["Plan the team meeting", "Buy milk", "Old invoice", "Read the quarterly report", "", "Holiday plans", "Book flights", "Garden ideas"]);
  // Saved: the same after a reload.
  await page.reload();
  // Side by side starts with two columns again, so the third is shown once more.
  await showThirdTab(page);
  await expectColumn(page, 2, "Home", ["Buy milk", "Old invoice", "", "Holiday plans", "Book flights", "Garden ideas"]);

  // One Undo takes back both the tags and the place.
  await expect(undoButton(page)).toHaveAccessibleName('Undo: Moved "Old invoice" to tab "Home"');
  await undoButton(page).click();
  await expectColumn(page, 1, "Work", WORK);
  await expectColumn(page, 0, "All", ALL);
});

test("into All, or a tab already showing the note, only its place changes", async ({ page }) => {
  await turnOnOrdering(page);
  const tabMoves: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/tab-move")) tabMoves.push(request.url());
  });
  const order = page.waitForResponse((response) => response.url().endsWith("/api/notes/order") && response.ok());
  await dragBelow(page, columnNote(page, 1, "Plan the team meeting"), columnNote(page, 0, "Garden ideas"));
  await order;
  await expectColumn(page, 0, "All", [...ALL.filter((title) => title !== "Plan the team meeting"), "Plan the team meeting"]);
  await expectColumn(page, 1, "Work", ["Read the quarterly report", "Old invoice", "Plan the team meeting"]);
  expect(tabMoves).toEqual([]);
});

test("a column that can't take the note is outlined in grey, and letting go there changes nothing", async ({ page }) => {
  // A tab of New notes only: notes can't be made New.
  expect((await page.request.post("/api/tabs", { data: { name: "Fresh", categories: [{ categoryId: -1, tagIds: [-1] }] } })).ok()).toBe(true);
  await page.reload();
  await turnOnOrdering(page);
  await chooseColumnTab(page, 2, "Fresh");
  await expectColumn(page, 2, "Fresh", ["Buy milk"]);

  const below = (await columnNote(page, 2, "Buy milk").boundingBox())!;
  await pickUpAndMove(page, columnNote(page, 1, "Old invoice"), below.x + below.width / 2, below.y + below.height + 20);
  await expect(column(page, 2)).toHaveClass(/\bdrop-refused\b/);
  await expect(column(page, 2)).toHaveAttribute("title", 'Notes can\'t be made New, so they can\'t be moved to "Fresh".');
  await expect(column(page, 2).locator(".drag-gap")).toHaveCount(0);
  await page.mouse.up();
  await expect(page.getByRole("status").filter({ hasText: "can't be made New" })).toBeVisible();
  await expectColumn(page, 1, "Work", WORK);
  await expectColumn(page, 2, "Fresh", ["Buy milk"]);
});

test("Escape, or letting go on a column header, cancels the drag", async ({ page }) => {
  await turnOnOrdering(page);
  const header = (await column(page, 2).locator(".side-column-header").boundingBox())!;
  await pickUpAndMove(page, columnNote(page, 1, "Old invoice"), header.x + header.width / 2, header.y + header.height / 2);
  await page.mouse.up();
  await expectColumn(page, 1, "Work", WORK);
  await expectColumn(page, 2, "Home", HOME);

  const below = (await columnNote(page, 2, "Buy milk").boundingBox())!;
  await pickUpAndMove(page, columnNote(page, 1, "Old invoice"), below.x + below.width / 2, below.y + below.height - 4);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expectColumn(page, 1, "Work", WORK);
  await expectColumn(page, 2, "Home", HOME);
});

test("a note dragged between two columns showing the same tab only changes its place", async ({ page }) => {
  await turnOnOrdering(page);
  await chooseColumnTab(page, 1, "Home");
  await expectColumn(page, 1, "Home", HOME);
  const tabMoves: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/tab-move")) tabMoves.push(request.url());
  });
  const order = page.waitForResponse((response) => response.url().endsWith("/api/notes/order") && response.ok());
  await dragBelow(page, columnNote(page, 2, "Garden ideas"), columnNote(page, 1, "Buy milk"));
  await order;
  const moved = ["Buy milk", "Garden ideas", "", "Holiday plans", "Book flights"];
  await expectColumn(page, 1, "Home", moved);
  await expectColumn(page, 2, "Home", moved);
  expect(tabMoves).toEqual([]);
});
