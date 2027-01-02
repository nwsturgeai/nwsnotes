import type { APIRequestContext, Page } from "@playwright/test";
import { allSaved, addArea, expect, expectTitles, noteRow, openNotes, selectTab, test } from "./fixtures";

/*
 * Tabs limited to parent notes (Specs/tabs.md, "Parent notes on tabs"): a tab shows only its parent
 * notes and the notes under them, at any depth. The seed's "Holiday plans" (note 7, Home) is long, with
 * "Book flights" (8, Home) inside it.
 */

const HOLIDAY_PLANS = 7;
const HOME = 2;
const WORK = 1;

interface ApiNote {
  id: number;
  titleText?: string;
  tagIds: number[];
  parentId?: number;
}

interface ApiTab {
  id: number;
  name: string;
  parents?: number[];
}

async function data(request: APIRequestContext): Promise<{ notes: ApiNote[]; tabs: ApiTab[] }> {
  return (await (await request.get("/api/notes")).json()) as { notes: ApiNote[]; tabs: ApiTab[] };
}

/** Adds a note through the API: long with `long`, inside `parentId` if given. */
async function addNote(request: APIRequestContext, title: string, options: { long?: boolean; parentId?: number; tagIds?: number[] } = {}) {
  const response = await request.post("/api/notes", {
    data: { titleText: title, tagIds: options.tagIds ?? [HOME], ...(options.long && { detailsText: "" }), ...(options.parentId && { parentId: options.parentId }) },
  });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as ApiNote;
}

async function addTab(request: APIRequestContext, tab: Record<string, unknown>): Promise<ApiTab> {
  const response = await request.post("/api/tabs", { data: { categories: [], ...tab } });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as ApiTab;
}

const parentDialog = (page: Page, name: string) => page.getByRole("dialog", { name });

test("a tab limited to a parent note shows it and everything under it, and the editor adds and removes parent notes", async ({ page }) => {
  const hotels = await addNote(page.request, "Hotels", { long: true, parentId: HOLIDAY_PLANS });
  // Under a parent note at any depth, whatever its tags.
  await addNote(page.request, "Seaside hotel", { parentId: hotels.id, tagIds: [WORK] });
  await addNote(page.request, "Recipes", { long: true });

  await page.goto("/settings/tabs/new");
  await page.getByLabel("Name", { exact: true }).fill("Trip");
  await page.getByRole("button", { name: "Add parent note" }).click();
  const dialog = parentDialog(page, "Add a parent note");
  await expect(dialog.getByRole("button", { name: "Add" })).toBeDisabled();
  await dialog.getByRole("checkbox", { name: "Recipes", exact: true }).check();
  await dialog.getByRole("button", { name: "Add" }).click();
  await page.getByRole("button", { name: "Add parent note" }).click();
  // One already added can't be added again.
  await expect(dialog.getByRole("checkbox", { name: "Recipes", exact: true })).toBeDisabled();
  await dialog.getByRole("checkbox", { name: "Holiday plans", exact: true }).check();
  await dialog.getByRole("button", { name: "Add" }).click();
  const parents = page.getByRole("group", { name: "Parent notes" });
  await expect(parents.locator(".tab-parent-pill")).toHaveText(["Recipes", "Holiday plans"]);
  // Removing one: Holiday plans is then the first, so new notes go inside it.
  await parents.getByRole("button", { name: "Remove the parent note Recipes" }).click();
  await expect(parents.locator(".tab-parent-pill")).toHaveText(["Holiday plans"]);
  await page.getByRole("button", { name: "Save" }).click();

  const tabs = page.locator("section").filter({ has: page.getByRole("heading", { name: "Tabs", exact: true }) });
  await expect(tabs.getByRole("link", { name: /^Trip/ }).locator(".pills li")).toHaveText(["Holiday plans"]);
  expect((await data(page.request)).tabs.find((tab) => tab.name === "Trip")?.parents).toEqual([HOLIDAY_PLANS]);

  await page.getByRole("link", { name: "← Notes" }).click();
  await selectTab(page, "Trip");
  await expectTitles(page, ["Holiday plans", "Book flights", "Hotels", "Seaside hotel"]);
});

test("new notes on the tab go inside its first parent note, and the Parent pop-up only offers notes inside its parent notes", async ({ page }) => {
  const hotels = await addNote(page.request, "Hotels", { long: true, parentId: HOLIDAY_PLANS });
  await addNote(page.request, "Recipes", { long: true });
  await addTab(page.request, { name: "Trip", parents: [HOLIDAY_PLANS] });
  await openNotes(page);
  await selectTab(page, "Trip");

  const box = page.getByRole("textbox", { name: "New note" });
  await box.fill("Pack bags");
  await box.press("Enter");
  await expect(noteRow(page, "Pack bags")).toBeVisible();
  await allSaved(page);
  expect((await data(page.request)).notes.find((note) => note.titleText === "Pack bags")?.parentId).toBe(HOLIDAY_PLANS);

  // Another parent can be chosen, but only inside the tab's parent notes, and not none.
  await page.getByRole("button", { name: "Show all tags" }).click();
  const parentPill = addArea(page).getByRole("button", { name: /^Parent: / });
  await expect(parentPill).toHaveText("Holiday plans");
  await parentPill.click();
  const dialog = parentDialog(page, "Parent note");
  await expect(dialog.getByRole("checkbox", { name: "Recipes", exact: true })).toBeDisabled();
  await dialog.getByRole("checkbox", { name: "Holiday plans", exact: true }).uncheck();
  await expect(dialog.getByRole("button", { name: "Set Parent" })).toBeDisabled();
  await dialog.getByRole("checkbox", { name: "Hotels", exact: true }).check();
  await dialog.getByRole("button", { name: "Set Parent" }).click();
  await expect(parentPill).toHaveText("Hotels");
  await box.fill("Book the hotel");
  await box.press("Enter");
  await expect(noteRow(page, "Book the hotel")).toBeVisible();
  await allSaved(page);
  expect((await data(page.request)).notes.find((note) => note.titleText === "Book the hotel")?.parentId).toBe(hotels.id);
});

test("a note dragged onto a tab with parent notes goes inside the first, and deleting a parent note takes it off its tabs", async ({ page }) => {
  const trip = await addTab(page.request, { name: "Trip", categories: [{ categoryId: 1, tagIds: [HOME] }], parents: [HOLIDAY_PLANS] });

  // From "All", Garden ideas (Home) already has the tags: only its parent changes.
  const garden = (await data(page.request)).notes.find((note) => note.titleText === "Garden ideas")!;
  const moved = await page.request.put(`/api/notes/${garden.id}/tab-move`, { data: { toTabId: trip.id } });
  expect(moved.status(), await moved.text()).toBe(200);
  expect(((await moved.json()) as ApiNote).parentId).toBe(HOLIDAY_PLANS);
  // Already inside it: nothing to change.
  const again = await page.request.put(`/api/notes/${garden.id}/tab-move`, { data: { toTabId: trip.id } });
  expect(again.status()).toBe(400);

  // Parent notes are checked by the server.
  const bad = await page.request.post("/api/tabs", { data: { name: "Bad", categories: [], parents: [garden.id] } });
  expect(bad.status()).toBe(400);
  expect(await bad.text()).toContain("isn't a long note you can see");

  // Deleting the parent note: the tab loses that rule, keeping its tags.
  const recipes = await addNote(page.request, "Recipes", { long: true });
  const both = await addTab(page.request, { name: "Food", parents: [recipes.id, HOLIDAY_PLANS] });
  expect((await page.request.delete(`/api/notes/${recipes.id}`)).ok()).toBe(true);
  const tabs = (await data(page.request)).tabs;
  expect(tabs.find((tab) => tab.id === both.id)?.parents).toEqual([HOLIDAY_PLANS]);
  expect(tabs.find((tab) => tab.id === trip.id)?.parents).toEqual([HOLIDAY_PLANS]);
});
