import type { Locator, Page } from "@playwright/test";
import { expect, expectTitles, filterRow, noteRow, openNotes, selectTab, test } from "./fixtures";

/*
 * Sorting a tab by a category (Specs/tabs.md, "Sorting a tab by a category"). The seed's Work tab shows
 * "Plan the team meeting" (no Topic), "Read the quarterly report" (Reading) and "Old invoice" (no Topic),
 * in that order. Sorted by Topic, the Reading group comes first and the notes with no Topic last.
 */

const WORK_TAB = 1;
const AREA = 1;
const TOPIC = 2;
const WORK = 1;
const SORTED = ["Read the quarterly report", "Plan the team meeting", "Old invoice"];

const savedOrder = (page: Page) => page.waitForResponse((response) => /\/api\/notes\/order$/.test(response.url()) && response.ok());

/** Drags a note by its grip to just above another note. */
async function dragAbove(page: Page, note: Locator, above: Locator) {
  const grip = note.getByTitle("Drag to reorder");
  const from = (await grip.boundingBox())!;
  const to = (await above.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, to.y + 4, { steps: 10 });
  await page.mouse.up();
}

function workTab(sortCategoryId?: number) {
  return { name: "Work", categories: [{ categoryId: AREA, tagIds: [WORK] }], ...(sortCategoryId !== undefined && { sortCategoryId }) };
}

test.beforeEach(async ({ page }) => {
  // One column, so the notes are one above another.
  await page.addInitScript(() => localStorage.setItem("nwsnotes.columns", "single"));
});

test("a tab can be sorted by a category in its editor, including one it's filtered on", async ({ page }) => {
  await page.goto("/settings/tabs/1");
  const sortBy = page.getByLabel("Sort by");
  await expect(sortBy).toHaveValue("");
  // Every category can be chosen, Area too, although Work is filtered on it.
  await expect(sortBy.getByRole("option", { name: "Area" })).toBeEnabled();
  await expect(sortBy.getByRole("option", { name: "Lifetime" })).toBeEnabled();
  await sortBy.selectOption({ label: "Topic" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Tabs", exact: true })).toBeVisible();

  await page.getByRole("link", { name: "← Notes" }).click();
  await selectTab(page, "Work");
  await expectTitles(page, SORTED);
  // Remembered with the tab.
  await page.reload();
  await selectTab(page, "Work");
  await expectTitles(page, SORTED);

  // Back to the usual order.
  await page.goto("/settings/tabs/1");
  await expect(page.getByLabel("Sort by")).toHaveValue(String(TOPIC));
  await page.getByLabel("Sort by").selectOption({ label: "Nothing (the usual order)" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Tabs", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "← Notes" }).click();
  await selectTab(page, "Work");
  await expectTitles(page, ["Plan the team meeting", "Read the quarterly report", "Old invoice"]);

  // "All" can't be sorted.
  await page.goto("/settings/tabs/all");
  await expect(page.getByLabel("Show on the left")).toBeVisible();
  await expect(page.getByLabel("Sort by")).toHaveCount(0);
});

test("notes with no tag in the sort category can come first", async ({ page }) => {
  await page.goto("/settings/tabs/1");
  // Only offered once the tab is sorted.
  await expect(page.getByLabel("Notes with no tag in it")).toHaveCount(0);
  await page.getByLabel("Sort by").selectOption({ label: "Topic" });
  const untagged = page.getByLabel("Notes with no tag in it");
  await expect(untagged).toHaveValue("last");
  await untagged.selectOption({ label: "At the start" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Tabs", exact: true })).toBeVisible();

  await page.getByRole("link", { name: "← Notes" }).click();
  await selectTab(page, "Work");
  await expectTitles(page, ["Plan the team meeting", "Old invoice", "Read the quarterly report"]);
  const tabs = ((await (await page.request.get("/api/notes")).json()) as { tabs: { id: number; untaggedFirst?: boolean }[] }).tabs;
  expect(tabs.find((tab) => tab.id === WORK_TAB)?.untaggedFirst).toBe(true);

  // Back to the end.
  await page.goto("/settings/tabs/1");
  await expect(page.getByLabel("Notes with no tag in it")).toHaveValue("first");
  await page.getByLabel("Notes with no tag in it").selectOption({ label: "At the end" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Tabs", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "← Notes" }).click();
  await selectTab(page, "Work");
  await expectTitles(page, SORTED);
});

test("the server checks the sort category, and deleting the category clears it", async ({ page }) => {
  await openNotes(page);
  // A category the tab is filtered on can be chosen.
  const filtered = await page.request.put(`/api/tabs/${WORK_TAB}`, { data: workTab(AREA) });
  expect(filtered.status()).toBe(200);
  expect(((await filtered.json()) as { sortCategoryId?: number }).sortCategoryId).toBe(AREA);
  expect((await page.request.put(`/api/tabs/${WORK_TAB}`, { data: workTab(99) })).status()).toBe(400);

  // Lifetime can be chosen.
  const lifetime = await page.request.put(`/api/tabs/${WORK_TAB}`, { data: workTab(-1) });
  expect(lifetime.ok(), await lifetime.text()).toBe(true);
  expect(((await lifetime.json()) as { sortCategoryId?: number }).sortCategoryId).toBe(-1);

  expect((await page.request.put(`/api/tabs/${WORK_TAB}`, { data: workTab(TOPIC) })).ok()).toBe(true);
  expect((await page.request.delete(`/api/categories/${TOPIC}`)).ok()).toBe(true);
  const tabs = ((await (await page.request.get("/api/notes")).json()) as { tabs: { id: number; sortCategoryId?: number }[] }).tabs;
  expect(tabs.find((tab) => tab.id === WORK_TAB)?.sortCategoryId).toBeUndefined();
});

test("in edit-order mode on a sorted tab, a note only moves within its own group", async ({ page }) => {
  expect((await page.request.put(`/api/tabs/${WORK_TAB}`, { data: workTab(TOPIC) })).ok()).toBe(true);
  await openNotes(page);
  await selectTab(page, "Work");
  await expectTitles(page, SORTED);
  await filterRow(page).getByRole("button", { name: "Edit order" }).click();

  // "Read the quarterly report" is alone in its group, so it can't move either way.
  const report = noteRow(page, "Read the quarterly report");
  await expect(report.getByRole("button", { name: "Move to top" })).toBeDisabled();
  await expect(report.getByRole("button", { name: "Move to bottom" })).toBeDisabled();
  // "Plan the team meeting" is already at the top of the no-Topic group.
  await expect(noteRow(page, "Plan the team meeting").getByRole("button", { name: "Move to top" })).toBeDisabled();

  // Moving to the top of its group: above "Plan the team meeting", not above the Reading group.
  let save = savedOrder(page);
  await noteRow(page, "Old invoice").getByRole("button", { name: "Move to top" }).click();
  await save;
  await expectTitles(page, ["Read the quarterly report", "Old invoice", "Plan the team meeting"]);

  // Dragged above the Reading group, it stops at the top of its own group.
  save = savedOrder(page);
  await dragAbove(page, noteRow(page, "Plan the team meeting"), report);
  await save;
  await expectTitles(page, ["Read the quarterly report", "Plan the team meeting", "Old invoice"]);

  // Each move put the note straight before the first of its group in the shared order, which unsorted shows.
  expect((await page.request.put(`/api/tabs/${WORK_TAB}`, { data: workTab() })).ok()).toBe(true);
  await page.reload();
  await selectTab(page, "Work");
  await expectTitles(page, ["Plan the team meeting", "Old invoice", "Read the quarterly report"]);
});
