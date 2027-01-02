import type { Locator, Page } from "@playwright/test";
import { addArea, editorMenuItem, expect, filterRow, noteRow, openNotes, pills, selectTab, test, openSettings, accountButton } from "./fixtures";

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

test("the … button is always shown, and its menu ends with Side by side, then Conversation", async ({ page }) => {
  // Every tab fits, so the menu holds only "Side by side" and "Conversation".
  const more = page.getByRole("button", { name: "More tab options" });
  await expect(more).toBeVisible();
  await more.click();
  const menu = page.getByRole("menu", { name: "More tab options" });
  await expect(menu.getByRole("menuitem")).toHaveText(["Side by side", "Conversation"]);
});

test("with fewer than two tabs besides All, Side by side isn't offered, but … still holds Conversation", async ({ page }) => {
  // The seed's tabs are Work (1), Home (2) and On hold (3): leave only Work.
  for (const id of [2, 3]) expect((await page.request.delete(`/api/tabs/${id}`)).ok()).toBe(true);
  await page.reload();
  const strip = page.getByRole("tablist", { name: "Tabs", exact: true });
  await expect(strip.getByRole("tab")).toHaveText(["All", "Work"]);
  await strip.getByRole("button", { name: "More tab options" }).click();
  await expect(page.getByRole("menu", { name: "More tab options" }).getByRole("menuitem")).toHaveText(["Conversation"]);
  await page.keyboard.press("Escape");

  // Too narrow for both tabs: "…" holds the one that doesn't fit, then Conversation.
  await page.setViewportSize({ width: 150, height: 800 });
  await strip.getByRole("button", { name: "1 more tab" }).click();
  await expect(page.getByRole("menu", { name: "1 more tab" }).getByRole("menuitem")).toHaveText(["Work", "Conversation"]);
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
  await expect(moreMenu(page).getByRole("menuitem")).toHaveText(["Expand this tab", "Show a third tab"]);
  await moreMenu(page).getByRole("menuitem", { name: "Show a third tab" }).click();
  // The next tab not shown; the "…" menu moves to the new last column, and column 2 gets an expand button.
  await expectColumn(page, 2, "Home", HOME);
  await expect(column(page, 1).getByRole("button", { name: "Show only this tab" })).toBeVisible();
  await expect(column(page, 1).getByRole("button", { name: "More options" })).toHaveCount(0);
  // Three is the most: there's no "Show a third tab" (nor a fourth), though four would fit.
  await moreButton(page).click();
  await expect(moreMenu(page).getByRole("menuitem")).toHaveText(["Expand this tab"]);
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

test("the last column has a … menu instead of an expand button (expand and reorder notes), then the account button", async ({ page }) => {
  await turnOn(page);
  // The account button, with the initials, is after the "…" button, at the right-hand edge; only the last column has it.
  await expect(accountButton(page)).toHaveCount(1);
  await expect(accountButton(column(page, 1))).toHaveText("A");
  const more = (await moreButton(page).boundingBox())!;
  const account = (await accountButton(page).boundingBox())!;
  const last = (await column(page, 1).boundingBox())!;
  expect(account.x).toBeGreaterThanOrEqual(more.x + more.width);
  expect(Math.round(account.x + account.width)).toBe(Math.round(last.x + last.width));
  // The other column keeps its expand button.
  await expect(column(page, 0).getByRole("button", { name: "Show only this tab" })).toBeVisible();
  await expect(column(page, 1).getByRole("button", { name: "Show only this tab" })).toHaveCount(0);

  await moreButton(page).click();
  await expect(moreMenu(page).getByRole("menuitem")).toHaveText(["Expand this tab", "Show a third tab"]);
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

  // The account menu's Settings goes to the settings page; back from it, the columns are still there.
  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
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

test("side by side, edit-order mode is only for ordering: notes can't be selected", async ({ page }) => {
  await turnOn(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await page.locator(".new-note").getByRole("button", { name: "Reorder notes" }).click();
  await expect(page.locator(".note-grip").first()).toBeVisible();
  await expect(page.locator(".note-select")).toHaveCount(0);
  await column(page, 0).locator("li[data-note-id] .note-body").first().click();
  await expect(page.locator('li[aria-selected="true"]')).toHaveCount(0);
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

// ---- Long notes in columns (Specs/long-form.md, "Long notes side by side") ----

/** A long note "Work plan" on the Work tab, beside the seed's "Holiday plans" (Home). The page is reloaded to show it. */
async function addWorkPlan(page: Page) {
  const response = await page.request.post("/api/notes", { data: { titleText: "Work plan", tagIds: [1], detailsText: "" } });
  expect(response.ok()).toBe(true);
  await openNotes(page);
}

/** The long editor in a column. */
const columnEditor = (page: Page, index: number) => page.locator(`[role="dialog"][aria-label="Long note"][data-column="${index}"]`);

/** An editor's parent button: pressed while new regular notes go inside its note. */
const parentButton = (page: Page, index: number) => columnEditor(page, index).getByRole("button", { name: "New notes go inside this note" });

/** Opens a note's editor with the edit button of its copy in a column. */
async function openEditor(page: Page, index: number, title: string) {
  await column(page, index).locator("li[data-note-id]").filter({ hasText: title }).getByRole("button", { name: "Edit note" }).first().click();
  await expect(columnEditor(page, index)).toBeVisible();
}

/** Adds a regular note from the add area. */
/**
 * Adds a regular note in the add area: with a long note's tags showing (the Active column has a long note
 * open), first "Add a regular note"; once it's added, the area goes back to those tags.
 */
async function addRegularNote(page: Page, title: string) {
  const link = page.locator(".new-note").getByRole("button", { name: "Add a regular note" });
  if ((await link.count()) > 0) await link.click();
  const box = page.getByRole("textbox", { name: "New note", exact: true });
  await box.fill(title);
  await box.press("Enter");
  // Added: back to the long note's tags (if one's open in the Active column), or an empty box.
  await expect
    .poll(async () => (await link.count()) > 0 || (await box.inputValue({ timeout: 100 }).catch(() => "gone")) === "")
    .toBe(true);
}

test("a long note opens in the column of the copy clicked, covering its header, and the other columns stay live", async ({ page }) => {
  await addWorkPlan(page);
  await turnOn(page, true);
  // Holiday plans is in "All" (column 0) and "Home" (column 2): the editor opens where it was clicked.
  await openEditor(page, 2, "Holiday plans");
  await expect(columnEditor(page, 0)).toHaveCount(0);
  await expect(columnEditor(page, 1)).toHaveCount(0);
  await expect(columnEditor(page, 2).getByRole("textbox", { name: "Long note title" })).toHaveValue("Holiday plans");
  // It fills the column from the top of its header to the add area, and the header can't be used meanwhile.
  const header = (await column(page, 2).locator(".side-column-header").boundingBox())!;
  const box = (await columnEditor(page, 2).boundingBox())!;
  const colBox = (await column(page, 2).boundingBox())!;
  expect(box.y).toBeLessThanOrEqual(header.y + 1);
  expect(Math.abs(box.width - colBox.width)).toBeLessThanOrEqual(1);
  await expect(column(page, 2).locator(".side-column-header")).toHaveAttribute("inert", "");
  // The other columns work as usual.
  await chooseColumnTab(page, 0, "Home");
  await expectColumn(page, 0, "Home", HOME);
  // The add area stays across the bottom of the page.
  const add = (await page.locator(".new-note").boundingBox())!;
  expect(add.width).toBeGreaterThan(colBox.width * 2);
  // The header comes back when the editor is finished.
  await columnEditor(page, 2).getByRole("button", { name: "Finish" }).click();
  await expect(columnEditor(page, 2)).toHaveCount(0);
  await expect(column(page, 2).locator(".side-column-header")).not.toHaveAttribute("inert", "");
  await expect(columnTab(page, 2)).toBeEnabled();
});

test("every column can have its own editor open, but a note is open in one column only", async ({ page }) => {
  await addWorkPlan(page);
  await turnOn(page, true);
  await openEditor(page, 2, "Holiday plans");
  await openEditor(page, 1, "Work plan");
  await expect(columnEditor(page, 1)).toBeVisible();
  await expect(columnEditor(page, 2)).toBeVisible();
  // Their copies in "All" can't open them again.
  for (const title of ["Holiday plans", "Work plan"]) {
    const edit = column(page, 0).locator("li[data-note-id]").filter({ hasText: title }).getByRole("button", { name: "Already open in another column" }).first();
    await expect(edit).toBeDisabled();
  }
  // Finishing one lets its copies open it again.
  await columnEditor(page, 2).getByRole("button", { name: "Finish" }).click();
  await expect(column(page, 0).locator("li[data-note-id]").filter({ hasText: "Holiday plans" }).getByRole("button", { name: "Edit note" }).first()).toBeEnabled();
});

test("editors side by side are kept apart by a gutter, and the Active column's editor has the green bar", async ({ page }) => {
  await addWorkPlan(page);
  await turnOn(page, true);
  await openEditor(page, 2, "Holiday plans");
  await openEditor(page, 1, "Work plan");
  const middle = columnEditor(page, 1);
  const last = columnEditor(page, 2);
  // The middle column's editor has a gutter on both sides; the last one only towards the middle.
  await expect(middle).toHaveCSS("border-left-width", "4px");
  await expect(middle).toHaveCSS("border-right-width", "4px");
  await expect(last).toHaveCSS("border-left-width", "4px");
  await expect(last).toHaveCSS("border-right-width", "0px");
  // The gutter between them is the page's colour, 8px wide.
  const gap = (await last.boundingBox())!.x - ((await middle.boundingBox())!.x + (await middle.boundingBox())!.width);
  expect(Math.abs(gap)).toBeLessThan(1);
  await expect(middle).toHaveCSS("border-right-color", "rgb(246, 244, 239)");
  // The bar is on the Active column's editor only, and moves with it.
  await isActive(page, 1);
  await expect(middle).toHaveClass(/\bactive-column\b/);
  await expect(last).not.toHaveClass(/\bactive-column\b/);
  await last.getByRole("textbox").first().click();
  await isActive(page, 2);
  await expect(last).toHaveClass(/\bactive-column\b/);
  await expect(middle).not.toHaveClass(/\bactive-column\b/);
  await expect(last).toHaveCSS("box-shadow", /rgb\(\d+, \d+, \d+\) 0px 3px 0px 0px inset/);
});

test("only one parent button is selected: opening a note selects it, and each button toggles", async ({ page }) => {
  await addWorkPlan(page);
  await turnOn(page, true);
  await openEditor(page, 2, "Holiday plans");
  await expect(parentButton(page, 2)).toHaveAttribute("aria-pressed", "true");
  await isActive(page, 2);
  // Opening another note selects that one, unselecting the first.
  await openEditor(page, 1, "Work plan");
  await expect(parentButton(page, 1)).toHaveAttribute("aria-pressed", "true");
  await expect(parentButton(page, 2)).toHaveAttribute("aria-pressed", "false");
  await isActive(page, 1);
  // The selected one's button unselects it, so none is selected (and the Active column stays).
  await parentButton(page, 1).click();
  await expect(parentButton(page, 1)).toHaveAttribute("aria-pressed", "false");
  await isActive(page, 1);
  // A button selects its editor and makes its column Active.
  await parentButton(page, 2).click();
  await expect(parentButton(page, 2)).toHaveAttribute("aria-pressed", "true");
  await isActive(page, 2);
  await expect(parentButton(page, 1)).toHaveAttribute("aria-pressed", "false");
});

test("new regular notes go inside the selected note; with none selected they have no parent and the Parent pill is back", async ({ page }) => {
  await turnOn(page);
  await chooseColumnTab(page, 0, "Home");
  await openEditor(page, 0, "Holiday plans");
  await expect(parentButton(page, 0)).toHaveAttribute("aria-pressed", "true");
  // Adding a regular note, the Parent pill isn't in the add area while a note is the parent.
  await page.getByRole("button", { name: "Show all tags" }).click();
  await page.locator(".new-note").getByRole("button", { name: "Add a regular note" }).click();
  await expect(page.locator(".new-note").getByRole("group", { name: "Parent" })).toHaveCount(0);
  await addRegularNote(page, "Pack the bags");
  await expect.poll(async () => {
    const data = (await (await page.request.get("/api/notes")).json()) as { notes: { titleText?: string; parentId?: number }[] };
    return data.notes.find((note) => note.titleText === "Pack the bags")?.parentId;
  }).toBe(7);
  // None selected: the pill comes back, and a new note has no parent.
  await parentButton(page, 0).click();
  await expect(parentButton(page, 0)).toHaveAttribute("aria-pressed", "false");
  await page.locator(".new-note").getByRole("button", { name: "Add a regular note" }).click();
  await expect(page.locator(".new-note").getByRole("group", { name: "Parent" })).toBeVisible();
  await addRegularNote(page, "Buy a suitcase");
  await expect.poll(async () => {
    const data = (await (await page.request.get("/api/notes")).json()) as { notes: { titleText?: string; parentId?: number }[] };
    const note = data.notes.find((n) => n.titleText === "Buy a suitcase");
    return note ? (note.parentId ?? null) : "missing";
  }).toBe(null);
});

test("the add area's tags follow the selected editor's column, unlocked; with none selected they're the Active tab's again", async ({ page }) => {
  await turnOn(page);
  // Column 1 is Work and Active; its tab locks the Area tag.
  await column(page, 1).locator(".side-column-header").click();
  await page.getByRole("button", { name: "Show all tags" }).click();
  const area = (name: string) => page.locator(".new-note").getByRole("group", { name: "Area", exact: true }).getByRole("button", { name, exact: true });
  await expect(area("Work")).toHaveAttribute("aria-pressed", "true");
  await expect(area("Home")).toBeDisabled();
  // Opening a note in the "All" column (which has no fixed tags) makes it Active and, adding a regular note,
  // unlocks the dropdowns, starting with the long note's tags.
  await openEditor(page, 0, "Holiday plans");
  await isActive(page, 0);
  await page.locator(".new-note").getByRole("button", { name: "Add a regular note" }).click();
  await expect(area("Home")).toHaveAttribute("aria-pressed", "true");
  await expect(area("Home")).toBeEnabled();
  await expect(area("Work")).toBeEnabled();
  await expect(area("Work")).toHaveAttribute("aria-pressed", "false");
  // With none selected, the Active tab's tags are locked and required again.
  await parentButton(page, 0).click();
  await expect(parentButton(page, 0)).toHaveAttribute("aria-pressed", "false");
});

test("the add area shows the Active column's long note's tags, named, and the usual add area for a column of notes", async ({ page }) => {
  await turnOn(page);
  await chooseColumnTab(page, 0, "Home");
  await openEditor(page, 0, "Holiday plans");
  const tags = page.locator(".new-note").getByRole("group", { name: "Long note tags" });
  const box = page.getByRole("textbox", { name: "New note", exact: true });
  await expect(tags).toContainText("Tags for 'Holiday plans':");
  await expect(box).toHaveCount(0);
  // A column of notes made Active: the usual add area.
  await column(page, 1).locator(".side-column-header").click();
  await isActive(page, 1);
  await expect(tags).toHaveCount(0);
  // A note part-way typed stays, with the area as it is, when the long note's column is made Active again.
  await box.fill("Half typed");
  await columnEditor(page, 0).getByRole("textbox", { name: "Details" }).click();
  await isActive(page, 0);
  await expect(box).toHaveValue("Half typed");
  // Clear goes back to the long note's tags.
  await page.locator(".new-note").getByRole("button", { name: "Clear", exact: true }).click();
  await expect(tags).toBeVisible();
  // With the parent button off, the note added from the link starts with the long note's tags, with the
  // Parent line, and isn't inside it.
  await parentButton(page, 0).click();
  await expect(parentButton(page, 0)).toHaveAttribute("aria-pressed", "false");
  await expect(tags).toBeVisible();
  await tags.getByRole("button", { name: "Add a regular note" }).click();
  await expect(page.locator(".new-note").getByRole("group", { name: "Parent" }).getByRole("button")).toHaveText("(none)");
  await expect(page.locator(".new-note").getByRole("group", { name: "Area", exact: true }).getByRole("button", { pressed: true })).toHaveText(["Home"]);
  await box.fill("Buy a suitcase");
  await box.press("Enter");
  await expect(tags).toBeVisible();
  await expect.poll(async () => {
    const data = (await (await page.request.get("/api/notes")).json()) as { notes: { titleText?: string; parentId?: number }[] };
    const note = data.notes.find((n) => n.titleText === "Buy a suitcase");
    return note ? (note.parentId ?? null) : "missing";
  }).toBe(null);
});

test("another column becoming Active unselects the parent; clicking an editor in a column that isn't Active selects it", async ({ page }) => {
  await addWorkPlan(page);
  await turnOn(page, true);
  await openEditor(page, 1, "Work plan");
  await openEditor(page, 2, "Holiday plans");
  await isActive(page, 2);
  await expect(parentButton(page, 2)).toHaveAttribute("aria-pressed", "true");
  // A click on another column's header makes it Active, and none is selected.
  await column(page, 0).locator(".side-column-header").click();
  await isActive(page, 0);
  await expect(parentButton(page, 2)).toHaveAttribute("aria-pressed", "false");
  await expect(parentButton(page, 1)).toHaveAttribute("aria-pressed", "false");
  // Clicking in an editor in a column that isn't Active makes the column Active and selects that editor.
  await columnEditor(page, 1).getByRole("textbox", { name: "Details" }).click();
  await isActive(page, 1);
  await expect(parentButton(page, 1)).toHaveAttribute("aria-pressed", "true");
  await expect(parentButton(page, 2)).toHaveAttribute("aria-pressed", "false");
  // In the Active column, an unselected editor isn't selected by clicking in it, only by its parent button.
  await parentButton(page, 1).click();
  await expect(parentButton(page, 1)).toHaveAttribute("aria-pressed", "false");
  await columnEditor(page, 1).getByRole("textbox", { name: "Details" }).click();
  await expect(parentButton(page, 1)).toHaveAttribute("aria-pressed", "false");
  // Clicking a column's notes makes it Active too (and selects none).
  await columnNote(page, 2, "Buy milk").count();
  await column(page, 0).locator("li[data-note-id]").first().click();
  await isActive(page, 0);
});

test("Create long note opens in the Active column and becomes the parent once its title is accepted", async ({ page }) => {
  await turnOn(page, true);
  await openEditor(page, 2, "Holiday plans");
  // Making another column Active unselects the parent; the new note opens in that Active column.
  await column(page, 1).locator(".side-column-header").click();
  await isActive(page, 1);
  await expect(parentButton(page, 2)).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Show all tags" }).click();
  await page.locator(".new-note").getByRole("button", { name: "Create long note" }).click();
  await expect(columnEditor(page, 1)).toBeVisible();
  await expect(columnEditor(page, 2)).toBeVisible();
  await expect(parentButton(page, 1)).toBeDisabled();
  // The add area shows the new note's tags; adding a regular note waits for its title.
  const link = page.locator(".new-note").getByRole("button", { name: "Add a regular note" });
  await expect(page.locator(".new-note")).toContainText("Tags for this Long note:");
  await expect(link).toBeDisabled();
  await columnEditor(page, 1).getByRole("textbox", { name: "Long note title" }).fill("Plan B");
  await columnEditor(page, 1).getByRole("textbox", { name: "Long note title" }).press("Enter");
  await expect(columnEditor(page, 1).getByRole("textbox", { name: "Details" })).toBeFocused();
  await expect(parentButton(page, 1)).toHaveAttribute("aria-pressed", "true");
  await expect(parentButton(page, 2)).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".new-note")).toContainText("Tags for 'Plan B':");
  // Creating another finishes the Active column's editor first, and the new note goes inside it.
  await link.click();
  await page.locator(".new-note").getByRole("button", { name: "Create long note" }).click();
  await expect(columnEditor(page, 1).getByRole("textbox", { name: "Long note title" })).toHaveValue("");
  await expect(columnEditor(page, 2)).toBeVisible();
  await columnEditor(page, 1).getByRole("textbox", { name: "Long note title" }).fill("Plan C");
  await columnEditor(page, 1).getByRole("textbox", { name: "Long note title" }).press("Enter");
  await expect(parentButton(page, 1)).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => {
    const data = (await (await page.request.get("/api/notes")).json()) as { notes: { id: number; titleText?: string; parentId?: number }[] };
    const b = data.notes.find((n) => n.titleText === "Plan B");
    return b && data.notes.find((n) => n.titleText === "Plan C")?.parentId === b.id;
  }).toBe(true);
  // When the selected editor finishes, none is selected: no other editor takes over.
  await columnEditor(page, 1).getByRole("button", { name: "Finish" }).click();
  await expect(columnEditor(page, 1)).toHaveCount(0);
  await expect(parentButton(page, 2)).toHaveAttribute("aria-pressed", "false");
});

test("a new note cancelled before its title is accepted leaves the selection as it was (none)", async ({ page }) => {
  await turnOn(page);
  await chooseColumnTab(page, 0, "Home");
  await page.getByRole("button", { name: "Show all tags" }).click();
  await page.locator(".new-note").getByRole("button", { name: "Create long note" }).click();
  await expect(columnEditor(page, 0)).toBeVisible();
  await columnEditor(page, 0).getByRole("button", { name: "Cancel" }).click();
  await expect(columnEditor(page, 0)).toHaveCount(0);
  await expect(page.locator(".new-note").getByRole("group", { name: "Parent" })).toBeVisible();
});

// ---- Finishing editors when the mode or the columns change ----

/** A note's saved details, as the server has them (the app saves in the background, so poll). */
async function savedDetails(page: Page, title: string) {
  const data = (await (await page.request.get("/api/notes")).json()) as { notes: { titleText?: string; detailsText?: string }[] };
  return data.notes.find((note) => note.titleText === title)?.detailsText;
}

/** Types into an open editor's details. */
async function typeDetails(page: Page, index: number, text: string) {
  await columnEditor(page, index).getByRole("textbox", { name: "Details" }).fill(text);
}

/** A computer's window: made narrower, the screen doesn't turn (on the tablet project, a narrow viewport counts as upright). */
async function keepOrientation(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(screen.orientation, "type", { get: () => "landscape-primary", configurable: true });
    window.dispatchEvent(new Event("resize"));
  });
}

/** Changes Holiday plans on the server, so a Finish of an open editor of it is refused (the note changed elsewhere). */
async function changeHolidayPlansElsewhere(page: Page) {
  const response = await page.request.put("/api/notes/7", { data: { titleText: "Holiday plans", tagIds: [2], detailsText: "Theirs", parentId: null } });
  expect(response.ok()).toBe(true);
}

const conflictQuestion = (page: Page) => page.locator("dialog.confirm-dialog").filter({ hasText: "changed" });

test("Expand finishes every open editor first, as Finish does, and a new note whose title wasn't accepted is discarded", async ({ page }) => {
  await turnOn(page, true);
  await openEditor(page, 0, "Holiday plans");
  await typeDetails(page, 0, "Pack the bags");
  await column(page, 1).locator(".side-column-header").click();
  await page.getByRole("button", { name: "Show all tags" }).click();
  await page.locator(".new-note").getByRole("button", { name: "Create long note" }).click();
  await columnEditor(page, 1).getByRole("textbox", { name: "Long note title" }).fill("Never accepted");
  // The expand button of a column without an editor.
  await column(page, 2).getByRole("button", { name: "More options" }).click();
  await moreMenu(page).getByRole("menuitem", { name: "Expand this tab" }).click();
  await expect(page.locator(".side-column")).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Long note" })).toHaveCount(0);
  await expect.poll(() => savedDetails(page, "Holiday plans")).toBe("Pack the bags");
  expect(await savedDetails(page, "Never accepted")).toBeUndefined();
});

test("Settings finishes every open editor first", async ({ page }) => {
  await turnOn(page);
  await openEditor(page, 0, "Holiday plans");
  await typeDetails(page, 0, "Book the hotel");
  await accountButton(page).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings/);
  await expect.poll(() => savedDetails(page, "Holiday plans")).toBe("Book the hotel");
});

test("if a Finish fails, the page stays side by side with every editor open, and the action isn't done later", async ({ page }) => {
  await addWorkPlan(page);
  await turnOn(page, true);
  await openEditor(page, 0, "Holiday plans");
  await typeDetails(page, 0, "Mine");
  await openEditor(page, 1, "Work plan");
  await typeDetails(page, 1, "Work notes");
  await changeHolidayPlansElsewhere(page);
  await accountButton(column(page, 2)).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await expect(conflictQuestion(page)).toBeVisible();
  // Nothing closed, not even the editor that could be finished, and we're still on the notes page.
  await expect(page).not.toHaveURL(/\/settings/);
  await expect(columnEditor(page, 0)).toBeVisible();
  await expect(columnEditor(page, 1)).toBeVisible();
  await conflictQuestion(page).getByRole("button", { name: "Keep mine" }).click();
  await expect.poll(() => savedDetails(page, "Holiday plans")).toBe("Mine");
  // Resolved, but the interrupted action doesn't carry on by itself, and no editor was closed.
  await expect(page).not.toHaveURL(/\/settings/);
  await expect(page.locator(".side-column")).toHaveCount(3);
  await expect(columnEditor(page, 0)).toBeVisible();
  await expect(columnEditor(page, 1)).toBeVisible();
  // Done again, it works.
  await accountButton(column(page, 2)).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings/);
  await expect.poll(() => savedDetails(page, "Work plan")).toBe("Work notes");
});

test("a window narrowed to fewer columns finishes the editors of the columns that go", async ({ page }) => {
  await turnOn(page, true);
  await keepOrientation(page);
  await openEditor(page, 2, "Holiday plans");
  await typeDetails(page, 2, "Third column");
  await page.setViewportSize({ width: 800, height: 800 });
  await expect(page.locator(".side-column")).toHaveCount(2);
  await expect.poll(() => savedDetails(page, "Holiday plans")).toBe("Third column");
  await expect(page.getByRole("dialog", { name: "Long note" })).toHaveCount(0);
});

test("a window narrowed to one tab finishes every editor", async ({ page }) => {
  await turnOn(page);
  await keepOrientation(page);
  await openEditor(page, 0, "Holiday plans");
  await typeDetails(page, 0, "Both columns");
  await page.setViewportSize({ width: 500, height: 800 });
  await expect(page.locator(".side-column")).toHaveCount(0);
  await expect.poll(() => savedDetails(page, "Holiday plans")).toBe("Both columns");
  await expect(page.getByRole("dialog", { name: "Long note" })).toHaveCount(0);
});

test("a column whose editor can't be finished when the window narrows is held hidden, with a notice and Finish it", async ({ page }) => {
  await turnOn(page, true);
  await keepOrientation(page);
  await openEditor(page, 2, "Holiday plans");
  await typeDetails(page, 2, "Mine");
  await changeHolidayPlansElsewhere(page);
  await page.setViewportSize({ width: 800, height: 800 });
  await expect(page.locator(".side-column")).toHaveCount(2);
  await expect(page.getByRole("status").filter({ hasText: "Column 3 is hidden" })).toContainText("the window is too narrow");
  // The question about the two versions shows, though the editor itself is hidden.
  await expect(conflictQuestion(page)).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Long note" })).toHaveCount(0);
  // Widening shows the column again, as it was.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator(".side-column")).toHaveCount(3);
  await expect(page.getByRole("status").filter({ hasText: "Column 3 is hidden" })).toHaveCount(0);
  await expect(columnEditor(page, 2).getByRole("textbox", { name: "Details" })).toHaveValue("Mine");
  // The question is still waiting; keeping mine finishes the editor.
  await conflictQuestion(page).getByRole("button", { name: "Keep mine" }).click();
  await expect(columnEditor(page, 2)).toHaveCount(0);
  await expect.poll(() => savedDetails(page, "Holiday plans")).toBe("Mine");
});

test("turning the screen holds a column that no longer fits, unfinished; turning back shows it as it was", async ({ page }) => {
  await turnOn(page, true);
  await page.evaluate(() => {
    const orientation = screen.orientation;
    (window as unknown as { __type: string }).__type = "landscape-primary";
    Object.defineProperty(orientation, "type", { get: () => (window as unknown as { __type: string }).__type, configurable: true });
    // The page notes the orientation it's in whenever the window is resized.
    window.dispatchEvent(new Event("resize"));
  });
  await openEditor(page, 2, "Holiday plans");
  await typeDetails(page, 2, "Mid-sentence");
  await page.evaluate(() => ((window as unknown as { __type: string }).__type = "portrait-primary"));
  await page.setViewportSize({ width: 800, height: 1280 });
  await expect(page.locator(".side-column")).toHaveCount(2);
  const notice = page.getByRole("status").filter({ hasText: "Column 3 is hidden" });
  await expect(notice).toHaveText(/Column 3 is hidden while the tablet is upright. Turn it back to see it./);
  await expect(page.getByRole("dialog", { name: "Long note" })).toHaveCount(0);
  // The other columns work normally.
  await chooseColumnTab(page, 0, "Home");
  await expectColumn(page, 0, "Home", HOME);
  // Turned back: the column shows again, exactly as it was.
  await page.evaluate(() => ((window as unknown as { __type: string }).__type = "landscape-primary"));
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator(".side-column")).toHaveCount(3);
  await expect(notice).toHaveCount(0);
  await expect(columnEditor(page, 2).getByRole("textbox", { name: "Details" })).toHaveValue("Mid-sentence");
  // Held again, "Finish it" finishes it.
  await page.evaluate(() => ((window as unknown as { __type: string }).__type = "portrait-primary"));
  await page.setViewportSize({ width: 800, height: 1280 });
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "Finish it" }).click();
  await expect(notice).toHaveCount(0);
  await expect.poll(() => savedDetails(page, "Holiday plans")).toBe("Mid-sentence");
});

test("the screen is locked to its orientation while any editor is open, and unlocked when the last closes", async ({ page }) => {
  await addWorkPlan(page);
  await turnOn(page);
  await page.evaluate(() => {
    const w = window as unknown as { __locks: string[]; __unlocks: number };
    w.__locks = [];
    w.__unlocks = 0;
    (screen.orientation as unknown as { lock: (type: string) => Promise<void> }).lock = async (type: string) => void w.__locks.push(type);
    screen.orientation.unlock = () => void w.__unlocks++;
  });
  const calls = () => page.evaluate(() => (window as unknown as { __locks: string[]; __unlocks: number }).__locks.length + "/" + (window as unknown as { __unlocks: number }).__unlocks);
  expect(await calls()).toBe("0/0");
  await openEditor(page, 0, "Holiday plans");
  await openEditor(page, 1, "Work plan");
  expect(await calls()).toBe("1/0");
  expect(await page.evaluate(() => (window as unknown as { __locks: string[] }).__locks[0])).toBe("landscape-primary");
  await columnEditor(page, 0).getByRole("button", { name: "Finish" }).click();
  await expect(columnEditor(page, 0)).toHaveCount(0);
  expect(await calls()).toBe("1/0");
  await columnEditor(page, 1).getByRole("button", { name: "Finish" }).click();
  await expect(columnEditor(page, 1)).toHaveCount(0);
  await expect.poll(calls).toBe("1/1");
});

// ---- Related notes, the rest of the page, and the row ----

const parentDialog = (page: Page) => page.getByRole("dialog", { name: "Parent note" });

/** Makes an editor's column Active (clicking its details), so the add area shows its note's tags and Parent pill. */
async function showTags(page: Page, index: number) {
  await columnEditor(page, index).getByRole("textbox", { name: "Details" }).click();
  await isActive(page, index);
  await expect(page.locator(".new-note").getByRole("group", { name: "Long note tags" })).toBeVisible();
}

/** The add area's Parent pill, for the long note whose tags it shows. */
const longNoteParent = (page: Page) => page.locator(".new-note").getByRole("group", { name: "Long note tags" }).getByRole("button", { name: /^Parent: / });

/** A note as the server has it. */
async function serverNote(page: Page, title: string) {
  const data = (await (await page.request.get("/api/notes")).json()) as { notes: { id: number; titleText?: string; parentId?: number }[] };
  return data.notes.find((note) => note.titleText === title);
}

test("a parent chosen in one editor is saved at once, so another editor's Parent pill won't make a loop", async ({ page }) => {
  await addWorkPlan(page);
  await turnOn(page, true);
  await openEditor(page, 1, "Work plan");
  await openEditor(page, 2, "Holiday plans");
  await showTags(page, 1);
  await longNoteParent(page).click();
  await parentDialog(page).getByRole("checkbox", { name: "Holiday plans", exact: true }).check();
  await parentDialog(page).getByRole("button", { name: "Set Parent" }).click();
  // Saved straight away, not with the 30-second autosave.
  await expect.poll(async () => (await serverNote(page, "Work plan"))?.parentId).toBe(7);
  // Holiday plans' pill can't now put it inside Work plan.
  await showTags(page, 2);
  await longNoteParent(page).click();
  await expect(parentDialog(page).getByRole("checkbox", { name: "Work plan", exact: true })).toBeDisabled();
  await parentDialog(page).getByRole("button", { name: "Cancel" }).click();
});

test("a new note deleted by Cancel clears another editor's Parent pill that named it, and the selected parent", async ({ page }) => {
  await addWorkPlan(page);
  await turnOn(page, true);
  await openEditor(page, 1, "Work plan");
  await page.getByRole("button", { name: "Show all tags" }).click();
  await column(page, 2).locator(".side-column-header").click();
  await page.locator(".new-note").getByRole("button", { name: "Create long note" }).click();
  await columnEditor(page, 2).getByRole("textbox", { name: "Long note title" }).fill("Temporary");
  await columnEditor(page, 2).getByRole("textbox", { name: "Long note title" }).press("Enter");
  await expect(parentButton(page, 2)).toHaveAttribute("aria-pressed", "true");
  // Work plan goes inside it (which unselects Temporary, as its column is no longer Active).
  await showTags(page, 1);
  await longNoteParent(page).click();
  await parentDialog(page).getByRole("checkbox", { name: "Temporary", exact: true }).check();
  await parentDialog(page).getByRole("button", { name: "Set Parent" }).click();
  await expect(longNoteParent(page)).toHaveText("Temporary");
  await parentButton(page, 2).click();
  await expect(parentButton(page, 2)).toHaveAttribute("aria-pressed", "true");
  // Cancelling Temporary (it has no details, so no question) deletes it: none is selected, so its column (now
  // with no editor) has the usual Parent pill.
  await columnEditor(page, 2).getByRole("button", { name: "Cancel" }).click();
  await expect(columnEditor(page, 2)).toHaveCount(0);
  await expect(page.locator(".new-note").getByRole("group", { name: "Parent" })).toBeVisible();
  await expect(page.locator(".new-note").getByRole("group", { name: "Long note tags" })).toHaveCount(0);
  await showTags(page, 1);
  await expect(longNoteParent(page)).toHaveText("(none)");
});

test("a note open in one column has every button greyed out on its copies in the others", async ({ page }) => {
  await turnOn(page, true);
  await openEditor(page, 2, "Holiday plans");
  const copy = column(page, 0).locator("li[data-note-id]").filter({ hasText: /^Holiday plans/ });
  for (const name of ["Already open in another column"]) {
    for (const button of await copy.getByRole("button", { name }).all()) await expect(button).toBeDisabled();
  }
  await expect(copy.getByRole("button", { name: "Already open in another column" })).toHaveCount(3);
  await expect(copy.locator(".note-date-button")).toBeDisabled();
});

test("the selected parent's Long pill is red in every column showing it", async ({ page }) => {
  await turnOn(page, true);
  const pill = (index: number) => column(page, index).locator("li[data-note-id]").filter({ hasText: /^Holiday plans/ }).locator("li.special.long-form");
  await expect(pill(0)).not.toHaveClass(/selected/);
  await openEditor(page, 2, "Holiday plans");
  await expect(pill(0)).toHaveClass(/selected/);
  await expect(pill(2)).toHaveClass(/selected/);
  await parentButton(page, 2).click();
  await expect(pill(0)).not.toHaveClass(/selected/);
});

test("tapping the Long pill of a note open in an editor works that editor's parent button", async ({ page }) => {
  await turnOn(page, true);
  const pill = column(page, 0).locator("li[data-note-id]").filter({ hasText: /^Holiday plans/ }).getByRole("button", { name: /^Long/ });
  await openEditor(page, 2, "Holiday plans");
  await expect(parentButton(page, 2)).toHaveAttribute("aria-pressed", "true");

  // Tapping it in another column unselects the editor, leaving its column Active.
  await pill.click();
  await expect(parentButton(page, 2)).toHaveAttribute("aria-pressed", "false");
  await expect(pill).toHaveAttribute("aria-pressed", "false");
  await isActive(page, 2);

  // Again: selected once more.
  await pill.click();
  await expect(parentButton(page, 2)).toHaveAttribute("aria-pressed", "true");
  await expect(pill).toHaveAttribute("aria-pressed", "true");
  await isActive(page, 2);

  // From a column that isn't Active, with the editor unselected: its column becomes Active, with it selected.
  await parentButton(page, 2).click();
  await column(page, 0).locator(".side-column-header").click();
  await isActive(page, 0);
  await pill.click();
  await expect(parentButton(page, 2)).toHaveAttribute("aria-pressed", "true");
  await isActive(page, 2);
});

test("tapping the Long pill of a note that isn't open unselects any editor and makes it the Parent pill choice", async ({ page }) => {
  const response = await page.request.post("/api/notes", { data: { titleText: "Garden plans", tagIds: [2], detailsText: "" } });
  expect(response.ok()).toBe(true);
  await openNotes(page);
  await turnOn(page, true);
  const pill = (title: RegExp) => column(page, 0).locator("li[data-note-id]").filter({ hasText: title }).getByRole("button", { name: /^Long/ });
  await openEditor(page, 2, "Holiday plans");
  await expect(parentButton(page, 2)).toHaveAttribute("aria-pressed", "true");

  // Its column becomes Active, the editor is unselected, and new notes go inside it.
  await pill(/^Garden plans/).click();
  await isActive(page, 0);
  await expect(parentButton(page, 2)).toHaveAttribute("aria-pressed", "false");
  await expect(pill(/^Garden plans/)).toHaveAttribute("aria-pressed", "true");
  await expect(pill(/^Holiday plans/)).toHaveAttribute("aria-pressed", "false");
  await expect(addArea(page).getByRole("button", { name: /^Parent: / })).toHaveText("Garden plans");
  await addRegularNote(page, "Plant tulips");
  await expect.poll(async () => (await serverNote(page, "Plant tulips"))?.parentId).toBe((await serverNote(page, "Garden plans"))?.id);

  // Tapping it again: no parent.
  await pill(/^Garden plans/).click();
  await expect(pill(/^Garden plans/)).toHaveAttribute("aria-pressed", "false");
  await expect(addArea(page).getByRole("button", { name: /^Parent: / })).toHaveText("(none)");
});

test("Convert to long note opens the note in the Active column, as the selected parent", async ({ page }) => {
  await turnOn(page);
  await chooseColumnTab(page, 0, "Home");
  await column(page, 0).locator(".side-column-header").click();
  await column(page, 0).locator("li[data-note-id]").filter({ hasText: "Buy milk" }).getByRole("button", { name: "Edit note" }).click();
  await page.getByRole("button", { name: "Show all tags" }).click();
  await page.getByRole("button", { name: "Convert to long note" }).click();
  await expect(columnEditor(page, 0).getByRole("textbox", { name: "Long note title" })).toHaveValue("Buy milk");
  await expect(parentButton(page, 0)).toHaveAttribute("aria-pressed", "true");
  await expect(columnEditor(page, 1)).toHaveCount(0);
});

test("Reorder notes is greyed out while any editor is open, and turned off when one opens", async ({ page }) => {
  await turnOn(page, true);
  await moreButton(page).click();
  await moreMenu(page).getByRole("menuitemcheckbox", { name: "Reorder notes" }).click();
  await expect(column(page, 0).getByTitle("Drag to reorder").first()).toBeVisible();
  // A new long note turns it off as it opens (in the Active column: the first, so the "…" menu stays free).
  await column(page, 0).locator(".side-column-header").click();
  await page.getByRole("button", { name: "Show all tags" }).click();
  await page.locator(".new-note").getByRole("button", { name: "Create long note" }).click();
  await expect(columnEditor(page, 0)).toBeVisible();
  await expect(column(page, 1).getByTitle("Drag to reorder")).toHaveCount(0);
  await moreButton(page).click();
  await expect(moreMenu(page).getByRole("menuitemcheckbox", { name: "Reorder notes" })).toBeDisabled();
});

test("the new-note area has a Reorder notes button, which toggles edit-order mode", async ({ page }) => {
  await turnOn(page);
  const button = page.locator(".new-note").getByRole("button", { name: "Reorder notes" });
  await expect(button).toBeVisible();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTitle("Drag to reorder")).toHaveCount(0);
  await button.click();
  // On: every column has its grips, the button is filled in and says to finish, and the "…" menu item is ticked.
  for (const index of [0, 1]) await expect(column(page, index).getByTitle("Drag to reorder").first()).toBeVisible();
  const finish = page.locator(".new-note").getByRole("button", { name: "Finish reordering notes" });
  await expect(finish).toHaveAttribute("aria-pressed", "true");
  await expect(finish).toHaveClass(/\bprimary\b/);
  await moreButton(page).click();
  await expect(moreMenu(page).getByRole("menuitemcheckbox", { name: "Reorder notes" })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await finish.click();
  await expect(page.getByTitle("Drag to reorder")).toHaveCount(0);
  // The expanded area has it too.
  await page.getByRole("button", { name: "Show all tags" }).click();
  await expect(button).toBeVisible();
  // On a narrower window too, as the buttons always have two columns; the "…" menu has it as well.
  await page.getByRole("button", { name: "Show tag dropdowns" }).click();
  await page.setViewportSize({ width: 700, height: 800 });
  await expect(button).toBeVisible();
  await moreButton(page).click();
  await expect(moreMenu(page).getByRole("menuitemcheckbox", { name: "Reorder notes" })).toBeVisible();
});

test("opening, finishing and moving between editors leave the address and History alone, and a note= in the address is ignored", async ({ page }) => {
  await turnOn(page);
  const before = { url: page.url(), length: await page.evaluate(() => history.length) };
  await openEditor(page, 0, "Holiday plans");
  await columnEditor(page, 0).getByRole("button", { name: "Finish" }).click();
  await expect(columnEditor(page, 0)).toHaveCount(0);
  expect(page.url()).toBe(before.url);
  expect(await page.evaluate(() => history.length)).toBe(before.length);
  // A link naming a note opens no editor, and the part is dropped from the address.
  await page.goto("/?tab=1&note=7");
  await expect(page.locator(".side-column")).toHaveCount(2);
  await expect(page).not.toHaveURL(/note=/);
  await expect(page.getByRole("dialog", { name: "Long note" })).toHaveCount(0);
  // A reload doesn't bring back an open editor.
  await openEditor(page, 0, "Holiday plans");
  await page.reload();
  await expect(page.locator(".side-column")).toHaveCount(2);
  await expect(page.getByRole("dialog", { name: "Long note" })).toHaveCount(0);
});

test("in stylus mode, finger touches outside the Active column are ignored while an editor is open", async ({ page, isMobile }) => {
  test.skip(!isMobile, "needs a touch screen");
  await addWorkPlan(page);
  await openSettings(page);
  await page.locator("label.switch").filter({ hasText: "Stylus mode" }).click();
  await page.getByRole("link", { name: "← Notes" }).click();
  await turnOn(page, true);
  await openEditor(page, 0, "Holiday plans");
  await openEditor(page, 1, "Work plan");
  await isActive(page, 1);
  // A finger on a button in another column is ignored (it flashes red); a mouse click works.
  const edit = column(page, 2).locator("li[data-note-id]").filter({ hasText: "Buy milk" }).getByRole("button", { name: "Edit note" });
  const box = (await edit.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await expect(edit).toHaveClass(/ignored-tap/);
  await expect(page.getByRole("button", { name: "Update" })).toHaveCount(0);
  await isActive(page, 1);
  // Nor does a finger in another column's editor make it Active.
  const details = columnEditor(page, 0).getByRole("textbox", { name: "Details" });
  const detailsBox = (await details.boundingBox())!;
  await page.touchscreen.tap(detailsBox.x + 50, detailsBox.y + 50);
  await isActive(page, 1);
  await edit.click();
  await expect(page.getByRole("button", { name: "Update" })).toBeVisible();
});

test("the bottom row has room for the parent button: the page counter moves into the page menu in a narrow column", async ({ page }) => {
  const sketch = await page.request.post("/api/notes", { data: { titleText: "Sketchbook", tagIds: [2], detailsImage: "" } });
  expect(sketch.ok()).toBe(true);
  await page.setViewportSize({ width: 900, height: 800 });
  await openNotes(page);
  await turnOn(page, true);
  await openEditor(page, 0, "Sketchbook");
  const editor = columnEditor(page, 0);
  // About 292px wide: no counter in the row and no pen button; the "…" menu stays.
  await expect(editor.locator(".lf-page-count")).toBeHidden();
  await expect(editor.getByRole("button", { name: "More options" })).toBeVisible();
  await expect(parentButton(page, 0)).toBeVisible();
  await expect(editor.getByRole("button", { name: "Finish" })).toBeVisible();
  await editor.getByRole("button", { name: "Page options" }).click();
  await expect(page.getByRole("menu", { name: "Page options" })).toContainText("Page 1 of 1");
  await page.keyboard.press("Escape");
  // Wider (426px columns), the counter and the pen button stay.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(editor.locator(".lf-page-count")).toBeVisible();
  await expect(editor.getByRole("button", { name: "Pen thickness" })).toBeVisible();
});

test("with Show in hierarchy, a column's carets hide and show the notes inside a note, shared with the one-tab list", async ({ page }) => {
  // Home shows in hierarchy ("Book flights", 8, is inside "Holiday plans", 7); All doesn't.
  const { tabs } = (await (await page.request.get("/api/notes")).json()) as { tabs: { id: number; name: string }[] };
  const { id, ...home } = tabs.find((tab) => tab.name === "Home")!;
  expect((await page.request.put(`/api/tabs/${id}`, { data: { ...home, hierarchy: true } })).ok()).toBe(true);
  // Enough notes after it that the column scrolls well past it.
  for (let i = 1; i <= 25; i++) {
    const response = await page.request.post("/api/notes", { data: { titleText: `Filler ${i}`, tagIds: [2] } });
    expect(response.status()).toBe(201);
  }
  await page.reload();
  await turnOn(page, true);
  await expect(columnTab(page, 2)).toHaveAccessibleName("Tab: Home");
  await expect(column(page, 0).getByRole("button", { name: /the notes inside/ })).toHaveCount(0);
  const hide = column(page, 2).getByRole("button", { name: "Hide the notes inside Holiday plans" });
  await expect(hide).toHaveAttribute("aria-expanded", "true");
  await expect(hide.locator("svg")).toHaveClass(/fa-caret-down/);

  // The Active column, scrolled so the note is in the middle of its view.
  await column(page, 2).locator(".side-column-header").click();
  await isActive(page, 2);
  const row = column(page, 2).locator('li[data-note-id="7"]');
  const rowTop = () => row.evaluate((li) => li.getBoundingClientRect().top - li.closest(".note-list")!.getBoundingClientRect().top);
  await row.evaluate((li) => {
    const list = li.closest<HTMLElement>(".note-list")!;
    list.scrollTop += li.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientHeight / 3;
  });
  const before = await rowTop();
  expect(before).toBeGreaterThan(50);

  // Collapsing hides what's inside it in that column only, and the note stays where it was.
  await hide.click();
  const show = column(page, 2).getByRole("button", { name: "Show the notes inside Holiday plans" });
  await expect(show).toHaveAttribute("aria-expanded", "false");
  await expect(show.locator("svg")).toHaveClass(/fa-caret-right/);
  await expect(column(page, 2).locator('li[data-note-id="8"]')).toHaveCount(0);
  await expect(column(page, 0).locator('li[data-note-id="8"]')).toHaveCount(1);
  expect(Math.abs((await rowTop()) - before)).toBeLessThan(3);

  // Showing them again doesn't jump the Active column to its bottom.
  await show.click();
  await expect(column(page, 2).locator('li[data-note-id="8"]')).toHaveCount(1);
  expect(Math.abs((await rowTop()) - before)).toBeLessThan(3);

  // Remembered for the tab on this device.
  await hide.click();
  await page.reload();
  // It starts with two columns again.
  await showThirdTab(page);
  await expect(columnTab(page, 2)).toHaveAccessibleName("Tab: Home");
  await expect(column(page, 2).getByRole("button", { name: "Show the notes inside Holiday plans" })).toBeVisible();
  await expect(column(page, 2).locator('li[data-note-id="8"]')).toHaveCount(0);

  // The one-tab list shares it: collapsed there too (the filter row filtering), and showing them there shows them side by side.
  await moreButton(page).click();
  await moreMenu(page).getByRole("menuitem", { name: "Expand this tab" }).click();
  await expect(page.locator(".side-column")).toHaveCount(0);
  const list = page.locator(".note-list");
  await expect(list.locator('li[data-note-id="8"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reset filters" })).toBeVisible();
  await list.getByRole("button", { name: "Show the notes inside Holiday plans" }).click();
  await expect(list.locator('li[data-note-id="8"]')).toHaveCount(1);
  await turnOn(page);
  await chooseColumnTab(page, 1, "Home");
  await expect(column(page, 1).getByRole("button", { name: "Hide the notes inside Holiday plans" })).toBeVisible();
  await expect(column(page, 1).locator('li[data-note-id="8"]')).toHaveCount(1);
});

test("in a column with Show in hierarchy, dragging sideways sets the note's parent, also into another column in the same save", async ({ page }) => {
  const { tabs } = (await (await page.request.get("/api/notes")).json()) as { tabs: { id: number; name: string }[] };
  const { id, ...home } = tabs.find((tab) => tab.name === "Home")!;
  expect((await page.request.put(`/api/tabs/${id}`, { data: { ...home, hierarchy: true } })).ok()).toBe(true);
  const parentOf = async (title: string) => {
    const { notes } = (await (await page.request.get("/api/notes")).json()) as { notes: { titleText?: string; parentId?: number }[] };
    return notes.find((note) => note.titleText === title)?.parentId;
  };
  await page.reload();
  await turnOnOrdering(page);
  await expectColumn(page, 2, "Home", ["Buy milk", "", "Holiday plans", "Book flights", "Garden ideas"]);
  const label = column(page, 2).locator(".tree-gap-label");

  // From Work (flat) into Home, below Book flights, one level in: inside Holiday plans, with Home's tags, in one save.
  const invoice = columnNote(page, 1, "Old invoice");
  const grip = (await invoice.getByTitle("Drag to reorder").boundingBox())!;
  const grabX = grip.x + grip.width / 2 - (await invoice.boundingBox())!.x;
  const flights = (await columnNote(page, 2, "Book flights").boundingBox())!;
  await pickUpAndMove(page, invoice, flights.x + grabX, flights.y + flights.height - 4);
  await expect(label).toHaveText("Top level");
  await page.mouse.move(flights.x + grabX + 45, flights.y + flights.height - 4, { steps: 3 });
  await expect(label).toHaveText('Inside "Holiday plans"');
  const saved = page.waitForResponse((response) => /\/api\/notes\/\d+\/tab-move$/.test(response.url()));
  await page.mouse.up();
  expect((await saved).ok()).toBe(true);
  await expectColumn(page, 2, "Home", ["Buy milk", "", "Holiday plans", "Book flights", "Old invoice", "Garden ideas"]);
  await expect.poll(() => parentOf("Old invoice")).toBe(7);
  // One Undo takes back the tags, the place and the parent.
  await undoButton(page).click();
  await expectColumn(page, 1, "Work", WORK);
  await expect.poll(() => parentOf("Old invoice")).toBeUndefined();

  // Within Home: Garden ideas, held where it is and moved one level in, goes inside Holiday plans.
  const garden = columnNote(page, 2, "Garden ideas");
  const box = (await garden.getByTitle("Drag to reorder").boundingBox())!;
  await pickUpAndMove(page, garden, box.x + box.width / 2 + 45, box.y + box.height / 2);
  await expect(label).toHaveText('Inside "Holiday plans"');
  const order = page.waitForResponse((response) => /\/api\/notes\/order$/.test(response.url()) && response.ok());
  await page.mouse.up();
  await order;
  await expect.poll(() => parentOf("Garden ideas")).toBe(7);
  await expectColumn(page, 2, "Home", ["Buy milk", "", "Holiday plans", "Book flights", "Garden ideas"]);
  // A flat column draws no levels.
  await pickUpAndMove(page, columnNote(page, 1, "Old invoice"), grip.x + 60, grip.y);
  await expect(column(page, 1).locator(".drag-gap")).toHaveCount(1);
  await expect(column(page, 1).locator(".tree-gap")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.mouse.up();
});

test("\"Expand this note across all columns\" finishes the other editors and leaves side by side, keeping this one open as it is", async ({ page }) => {
  const agenda = await page.request.post("/api/notes", { data: { titleText: "Agenda", tagIds: [1], detailsText: "Items" } });
  expect(agenda.ok()).toBe(true);
  await openNotes(page);
  // Not offered in one tab.
  await noteRow(page, /^Holiday plans/).getByRole("button", { name: "Edit note" }).click();
  const oneTab = page.getByRole("dialog", { name: "Long note" });
  await expect(await editorMenuItem(oneTab, "Expand this note across all columns")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await oneTab.getByRole("button", { name: "Finish" }).click();
  await expect(oneTab).toHaveCount(0);

  await turnOn(page);
  await chooseColumnTab(page, 0, "Work");
  await chooseColumnTab(page, 1, "Home");
  await openEditor(page, 0, "Agenda");
  await openEditor(page, 1, "Holiday plans");
  const holiday = columnEditor(page, 1);
  await holiday.getByRole("textbox", { name: "Details" }).fill("Flights\nHotel\nVisa");
  await holiday.evaluate((element) => {
    (element as HTMLElement).dataset.marked = "yes";
  });
  await (await editorMenuItem(holiday, "Expand this note across all columns")).click();

  // One tab, on the column's tab, with the same editor (what was typed still there) and the note in the address.
  await expect(page.locator(".side-column")).toHaveCount(0);
  const editor = page.getByRole("dialog", { name: "Long note" });
  await expect(editor).toHaveCount(1);
  await expect(editor).toHaveAttribute("data-marked", "yes");
  await expect(editor).not.toHaveClass(/in-column/);
  await expect(editor.getByRole("textbox", { name: "Details" })).toHaveValue("Flights\nHotel\nVisa");
  await expect(page.getByRole("tab", { name: "Home", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/\?tab=2&note=7$/);
  // The other editor was finished, saving it.
  await expect.poll(async () => {
    const data = (await (await page.request.get("/api/notes")).json()) as { notes: { titleText?: string; detailsText?: string }[] };
    return data.notes.find((note) => note.titleText === "Agenda")?.detailsText;
  }).toBe("Items");
  await editor.getByRole("button", { name: "Finish" }).click();
  await expect(editor).toHaveCount(0);
});

test("a new note's \"Expand this note across all columns\" is greyed out until its title is accepted", async ({ page }) => {
  await openNotes(page);
  await turnOn(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: /^Create long note/ }).click();
  const editor = page.getByRole("dialog", { name: "Long note" });
  const expand = () => editorMenuItem(editor, "Expand this note across all columns");
  await expect(await expand()).toBeDisabled();
  await expect(await expand()).toHaveAttribute("title", "Accept the title first");
  await page.keyboard.press("Escape");
  await editor.getByRole("textbox", { name: "Long note title" }).fill("Packing");
  await editor.getByRole("textbox", { name: "Long note title" }).press("Enter");
  await expect(await expand()).toBeEnabled();
});

test("a pinned note's \"Expand this note across all columns\" shows its tab on its own", async ({ page }) => {
  expect((await page.request.post("/api/tabs", { data: { name: "Holiday", categories: [], noteId: 7 } })).ok()).toBe(true);
  await openNotes(page);
  await turnOn(page);
  await chooseColumnTab(page, 1, "Holiday");
  const pinned = column(page, 1).getByRole("dialog", { name: "Long note" });
  await expect(pinned).toBeVisible();
  await (await editorMenuItem(pinned, "Expand this note across all columns")).click();
  await expect(page.locator(".side-column")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Holiday", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("dialog", { name: "Long note" })).toBeVisible();
});

test("in a narrow column the long editor's \"…\" menu stays inside the column, its items' text wrapping", async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 800 });
  await turnOn(page);
  await chooseColumnTab(page, 1, "Home");
  await openEditor(page, 1, "Holiday plans");
  const holiday = columnEditor(page, 1);
  await holiday.getByRole("button", { name: "More options" }).click();
  const menu = holiday.getByRole("menu", { name: "More options" });
  await expect(menu).toBeVisible();
  const box = (await menu.boundingBox())!;
  const columnBox = (await column(page, 1).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(columnBox.x);
  expect(box.x + box.width).toBeLessThanOrEqual(columnBox.x + columnBox.width);
  // The longest item wraps onto a second line rather than running past the menu's edge.
  const expand = menu.getByRole("menuitem", { name: "Expand this note across all columns" });
  expect((await expand.boundingBox())!.height).toBeGreaterThan((await menu.getByRole("menuitem", { name: "Print" }).boundingBox())!.height * 1.4);
  expect(await expand.evaluate((item) => item.scrollWidth <= item.clientWidth)).toBe(true);
});

test("side by side, Set Waiting and Finish closes the column's editor, then makes the note Waiting", async ({ page }) => {
  await turnOn(page, true);
  await openEditor(page, 2, "Holiday plans");
  await (await editorMenuItem(columnEditor(page, 2), "Set Waiting and Finish")).click();
  await expect(columnEditor(page, 2)).toHaveCount(0);
  await expect(page.locator(".side-column")).toHaveCount(3);
  await expect
    .poll(async () => ((await (await page.request.get("/api/notes/7")).json()) as { tagIds: number[] }).tagIds)
    .toContain(-5);
});
