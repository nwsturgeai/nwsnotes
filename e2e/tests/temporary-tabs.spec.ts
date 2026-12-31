import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { addArea, editorMenu, editorMenuItem, expect, noteRow, noteTitles, openNotes, selectTab, setFilter, test } from "./fixtures";

/*
 * Temporary tabs (Specs/tabs.md, "Temporary tabs"): a long note's "View complete hierarchy" opens a tab
 * listing what "All" lists, in hierarchy, with just that note ticked in its Long filter. The seed's
 * "Holiday plans" (note 7, Home) is long, with "Book flights" inside it.
 */

const HOLIDAY_PLANS = 7;
const HOME = 2;

const editor = (page: Page) => page.getByRole("dialog", { name: "Long note" });
const tabStrip = (page: Page) => page.getByRole("tablist", { name: "Tabs", exact: true });
const temporaryTabs = (page: Page) => tabStrip(page).locator(".tab.temporary");

/** Adds a note through the API: long with `long`, inside `parentId` if given. */
async function addNote(request: APIRequestContext, title: string, options: { long?: boolean; parentId?: number } = {}) {
  const response = await request.post("/api/notes", {
    data: { titleText: title, tagIds: [HOME], ...(options.long && { detailsText: "" }), ...(options.parentId && { parentId: options.parentId }) },
  });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as { id: number };
}

/** Opens a long note's editor with its Edit button in the list. */
async function openEditor(page: Page, title: string | RegExp) {
  await noteRow(page, title).getByRole("button", { name: "Edit note" }).first().click();
  await expect(editor(page)).toBeVisible();
}

/** The "…" menu's "View complete hierarchy" in `inEditor` (the one-tab editor by default). */
async function viewHierarchy(page: Page, inEditor: Locator = editor(page)) {
  await (await editorMenuItem(inEditor, /^View complete hierarchy$/)).click();
}

/** The left edge of a listed note's title, which is further right the deeper it is in the hierarchy. */
async function titleX(page: Page, title: string): Promise<number> {
  return (await noteRow(page, title).first().locator(".note-tree-content").boundingBox())!.x;
}

/** Adds "Flight options" (long) inside Holiday plans, with "Compare prices" inside it, and a long "Garden plans" elsewhere. */
async function addTree(page: Page) {
  const flights = await addNote(page.request, "Flight options", { long: true, parentId: HOLIDAY_PLANS });
  await addNote(page.request, "Compare prices", { parentId: flights.id });
  await addNote(page.request, "Garden plans", { long: true });
}

test("View complete hierarchy finishes the note and opens a temporary tab with the note and everything under it", async ({ page }) => {
  await addTree(page);
  await openNotes(page);
  // All's own filter row, which the temporary tab mustn't change: two long notes ticked.
  await setFilter(page, "Long", "Garden plans", true);
  await setFilter(page, "Long", "Holiday plans", true);
  await page.keyboard.press("Escape");
  await expect(noteRow(page, "Buy milk")).toHaveCount(0);

  await openEditor(page, /^Holiday plans/);
  await editor(page).getByRole("textbox", { name: "Details" }).fill("Somewhere warm");
  await viewHierarchy(page);

  // The editor was finished (saving the details), and the temporary tab is selected, after the others.
  await expect(editor(page)).toHaveCount(0);
  await expect.poll(async () => ((await (await page.request.get(`/api/notes`)).json()) as { notes: { id: number; detailsText?: string }[] }).notes.find((note) => note.id === HOLIDAY_PLANS)?.detailsText).toBe("Somewhere warm");
  const temporary = tabStrip(page).getByRole("tab", { name: "Hierarchy: Holiday plans" });
  await expect(temporary).toHaveAttribute("aria-selected", "true");
  await expect(temporary).toHaveClass(/\btemporary\b/);
  await expect(tabStrip(page).getByRole("tab").last()).toHaveAccessibleName("Hierarchy: Holiday plans");
  expect(new URL(page.url()).searchParams.get("tab")).toMatch(/^-\d+$/);

  // Just the note ticked in the Long filter, so the note and everything under it, in hierarchy.
  await expect(page.getByRole("button", { name: /^Long: Holiday plans/ })).toBeVisible();
  await expect.poll(async () => (await noteTitles(page)).sort()).toEqual(["Book flights", "Compare prices", "Flight options", "Holiday plans"]);
  expect((await noteTitles(page))[0]).toBe("Holiday plans");
  expect(await titleX(page, "Flight options")).toBeGreaterThan(await titleX(page, "Holiday plans"));
  expect(await titleX(page, "Compare prices")).toBeGreaterThan(await titleX(page, "Flight options"));

  // New notes go inside the ticked note.
  await page.getByRole("textbox", { name: "New note" }).fill("Pack bags");
  await page.getByRole("textbox", { name: "New note" }).press("Enter");
  await expect(noteRow(page, "Pack bags")).toBeVisible();

  // Back: the note's editor again, and the temporary tab has gone.
  await page.goBack();
  await expect(editor(page).getByRole("textbox", { name: "Long note title" })).toHaveValue("Holiday plans");
  await expect(temporaryTabs(page)).toHaveCount(0);

  // Forward to it once it's gone: "All", with its own filters as they were.
  await page.goForward();
  await expect(editor(page)).toHaveCount(0);
  await expect(tabStrip(page).getByRole("tab", { name: "All", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(temporaryTabs(page)).toHaveCount(0);
  await expect(noteRow(page, "Garden plans")).toBeVisible();
  await expect(noteRow(page, /^Holiday plans/)).toBeVisible();
  await expect(noteRow(page, "Buy milk")).toHaveCount(0);
});

test("a temporary tab goes when another tab is chosen, and View complete hierarchy from it opens another", async ({ page }) => {
  await addTree(page);
  await openNotes(page);
  await openEditor(page, /^Holiday plans/);
  await viewHierarchy(page);
  await expect(tabStrip(page).getByRole("tab", { name: "Hierarchy: Holiday plans" })).toHaveAttribute("aria-selected", "true");

  // From a long note opened on it: a new temporary tab for that note, in place of the first.
  await openEditor(page, /^Flight options/);
  await viewHierarchy(page);
  await expect(tabStrip(page).getByRole("tab", { name: "Hierarchy: Flight options" })).toHaveAttribute("aria-selected", "true");
  await expect(temporaryTabs(page)).toHaveCount(1);
  await expect.poll(async () => (await noteTitles(page)).sort()).toEqual(["Compare prices", "Flight options"]);

  // Choosing another tab closes it.
  await selectTab(page, "Home");
  await expect(temporaryTabs(page)).toHaveCount(0);

  // A new long note has no child notes, so no option.
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Create long note" }).click();
  await expect((await editorMenu(editor(page))).getByRole("menuitem", { name: "View complete hierarchy", exact: true })).toHaveCount(0);
});

test("View complete hierarchy is only in the menu of a long note with child notes, not counting any in the Bin", async ({ page }) => {
  const garden = await addNote(page.request, "Garden plans", { long: true });
  await openNotes(page);
  const hierarchyItem = async () => (await editorMenu(editor(page))).getByRole("menuitem", { name: "View complete hierarchy", exact: true });
  const finish = async () => {
    await page.keyboard.press("Escape");
    await editor(page).getByRole("button", { name: "Finish" }).click();
    await expect(editor(page)).toBeHidden();
  };

  // No child notes: no option.
  await openEditor(page, /^Garden plans/);
  await expect(await hierarchyItem()).toHaveCount(0);
  await finish();

  // A child in the Bin doesn't count.
  const binned = await addNote(page.request, "Old seed list", { parentId: garden.id });
  const toBin = await page.request.put(`/api/notes/${binned.id}/lifetime`, { data: { lifetime: "Bin" } });
  expect(toBin.ok(), await toBin.text()).toBe(true);
  await page.reload();
  await openEditor(page, /^Garden plans/);
  await expect(await hierarchyItem()).toHaveCount(0);
  await finish();

  // One that isn't does.
  await addNote(page.request, "Plant tomatoes", { parentId: garden.id });
  await page.reload();
  await openEditor(page, /^Garden plans/);
  await expect(await hierarchyItem()).toBeEnabled();
});

test("a pinned note's View complete hierarchy opens a temporary tab, and Back goes back to the pinned note", async ({ page }) => {
  await addTree(page);
  const pinned = await page.request.post("/api/tabs", { data: { name: "Holiday", categories: [], noteId: HOLIDAY_PLANS } });
  expect(pinned.status()).toBe(201);
  await openNotes(page);
  await selectTab(page, "Holiday");
  await expect(editor(page)).toBeVisible();
  await viewHierarchy(page);
  await expect(tabStrip(page).getByRole("tab", { name: "Hierarchy: Holiday plans" })).toHaveAttribute("aria-selected", "true");
  await expect.poll(async () => (await noteTitles(page)).sort()).toEqual(["Book flights", "Compare prices", "Flight options", "Holiday plans"]);

  await page.goBack();
  await expect(tabStrip(page).getByRole("tab", { name: "Holiday", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(editor(page).getByRole("textbox", { name: "Long note title" })).toHaveValue("Holiday plans");
  await expect(temporaryTabs(page)).toHaveCount(0);
});

test("side by side, View complete hierarchy opens the temporary tab in the editor's column", async ({ page }) => {
  await addTree(page);
  await openNotes(page);
  await tabStrip(page).locator(".tab-more-button").click();
  await page.getByRole("menuitem", { name: "Side by side" }).click();
  const columns = page.locator(".side-column");
  await expect(columns).toHaveCount(2);
  const column = (index: number) => page.getByRole("region", { name: new RegExp(`^Column ${index + 1}: `) });
  const columnTab = (index: number) => column(index).getByRole("button", { name: /^Tab: / });
  await expect(columnTab(0)).toHaveAccessibleName(/^Tab: All\b/);
  const otherTab = await columnTab(1).getAttribute("aria-label");

  await column(0).locator("li[data-note-id]").filter({ hasText: /^Holiday plans/ }).getByRole("button", { name: "Edit note" }).click();
  const columnEditor = page.locator('[role="dialog"][aria-label="Long note"][data-column="0"]');
  await expect(columnEditor).toBeVisible();
  await viewHierarchy(page, columnEditor);

  await expect(columnEditor).toHaveCount(0);
  await expect(columnTab(0)).toHaveAccessibleName(/^Tab: Hierarchy: Holiday plans\b/);
  await expect(columnTab(1)).toHaveAttribute("aria-label", otherTab!);
  await expect(column(0).locator("li[data-note-id]")).toHaveCount(4);

  // Choosing another tab in its column closes it.
  await columnTab(0).click();
  await page.getByRole("menu", { name: "Tabs" }).getByRole("menuitemradio", { name: /^All\b/ }).click();
  await expect(columnTab(0)).toHaveAccessibleName(/^Tab: All\b/);
  await columnTab(1).click();
  await expect(page.getByRole("menu", { name: "Tabs" }).getByRole("menuitemradio", { name: /^Hierarchy: / })).toHaveCount(0);
});

/** The side-by-side column at `index` (from 0), its tab button, and the long editor over it. */
const column = (page: Page, index: number) => page.getByRole("region", { name: new RegExp(`^Column ${index + 1}: `) });
const columnTab = (page: Page, index: number) => column(page, index).getByRole("button", { name: /^Tab: / });
const columnEditor = (page: Page, index: number) => page.locator(`[role="dialog"][aria-label="Long note"][data-column="${index}"]`);

test("View complete hierarchy alongside: side by side comes on, the editor open in the first column and the temporary tab in the second", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await addTree(page);
  await openNotes(page);
  await openEditor(page, /^Holiday plans/);
  await editor(page).getByRole("textbox", { name: "Details" }).fill("Somewhere warm");
  // Not side by side, so not "in adjacent column".
  await expect(await editorMenuItem(editor(page), "View complete hierarchy in adjacent column")).toHaveCount(0);
  await (await editorMenuItem(editor(page), "View complete hierarchy alongside")).click();

  await expect(page.locator(".side-column")).toHaveCount(2);
  // The editor is still open, as it was, in the first column.
  await expect(columnEditor(page, 0).getByRole("textbox", { name: "Long note title" })).toHaveValue("Holiday plans");
  await expect(columnEditor(page, 0).getByRole("textbox", { name: "Details" })).toHaveValue("Somewhere warm");
  await expect(columnTab(page, 0)).toHaveAccessibleName(/^Tab: All\b/);
  await expect(columnTab(page, 1)).toHaveAccessibleName(/^Tab: Hierarchy: Holiday plans\b/);
  await expect(column(page, 1).locator("li[data-note-id]")).toHaveCount(4);

  // Back: one tab again, the editor with it, and the temporary tab has gone.
  await page.goBack();
  await expect(page.locator(".side-column")).toHaveCount(0);
  await expect(editor(page).getByRole("textbox", { name: "Long note title" })).toHaveValue("Holiday plans");
  await expect(temporaryTabs(page)).toHaveCount(0);

  // Forward: side by side again, with "All" where the temporary tab was.
  await page.goForward();
  await expect(page.locator(".side-column")).toHaveCount(2);
  await expect(columnEditor(page, 0)).toBeVisible();
  await expect(columnTab(page, 1)).toHaveAccessibleName(/^Tab: All\b/);
});

test("side by side, View complete hierarchy in adjacent column opens the temporary tab next to the editor, which stays open", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await addTree(page);
  await openNotes(page);
  await tabStrip(page).locator(".tab-more-button").click();
  await page.getByRole("menuitem", { name: "Side by side" }).click();
  await expect(page.locator(".side-column")).toHaveCount(2);
  await expect(columnTab(page, 0)).toHaveAccessibleName(/^Tab: All\b/);
  const otherTab = await columnTab(page, 1).getAttribute("aria-label");

  // In the first column: the temporary tab goes in the second.
  await column(page, 0).locator("li[data-note-id]").filter({ hasText: /^Holiday plans/ }).getByRole("button", { name: "Edit note" }).click();
  await expect(columnEditor(page, 0)).toBeVisible();
  await expect(await editorMenuItem(columnEditor(page, 0), "View complete hierarchy alongside")).toHaveCount(0);
  await (await editorMenuItem(columnEditor(page, 0), "View complete hierarchy in adjacent column")).click();
  await expect(columnTab(page, 1)).toHaveAccessibleName(/^Tab: Hierarchy: Holiday plans\b/);
  await expect(column(page, 1).locator("li[data-note-id]")).toHaveCount(4);
  await expect(columnEditor(page, 0).getByRole("textbox", { name: "Long note title" })).toHaveValue("Holiday plans");
  await expect(columnTab(page, 0)).toHaveAccessibleName(/^Tab: All\b/);
  expect(otherTab).not.toMatch(/Hierarchy/);

  // From a long note in the last column (opened on the temporary tab): the column to its left, in place of "All".
  await column(page, 1).locator("li[data-note-id]").filter({ hasText: /^Flight options/ }).getByRole("button", { name: "Edit note" }).click();
  await expect(columnEditor(page, 1)).toBeVisible();
  await (await editorMenuItem(columnEditor(page, 1), "View complete hierarchy in adjacent column")).click();
  // The first column's editor was finished first, and the column now lists Flight options and what's under it.
  await expect(columnEditor(page, 0)).toHaveCount(0);
  await expect(columnTab(page, 0)).toHaveAccessibleName(/^Tab: Hierarchy: Flight options\b/);
  await expect(column(page, 0).locator("li[data-note-id]")).toHaveCount(2);
  await expect(columnEditor(page, 1).getByRole("textbox", { name: "Long note title" })).toHaveValue("Flight options");
  await expect(columnTab(page, 1)).toHaveAccessibleName(/^Tab: Hierarchy: Holiday plans\b/);
});
