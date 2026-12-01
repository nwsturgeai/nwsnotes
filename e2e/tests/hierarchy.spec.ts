import type { APIRequestContext, Page } from "@playwright/test";
import { expect, filterRow, noteRow, noteTitles, openNotes, selectTab, test } from "./fixtures";

/*
 * Show in hierarchy (a filter-row button, each tab's own, on this device only): each note's child notes are listed straight
 * under it, indented one more level. The seed's "Holiday plans" (7, Home) is long-form, with "Book flights"
 * (8, Home) inside it; "Garden ideas" (Home) comes after them.
 */

const HOLIDAY_PLANS = 7;
const HOME = 2;
const WORK = 1;

async function addNote(request: APIRequestContext, title: string, options: { long?: boolean; parentId?: number; tagIds?: number[] } = {}) {
  const response = await request.post("/api/notes", {
    data: { titleText: title, tagIds: options.tagIds ?? [HOME], ...(options.long && { detailsText: "" }), ...(options.parentId && { parentId: options.parentId }) },
  });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as { id: number };
}

/** How far the note's title starts from its row's left edge (px). */
async function titleLeft(page: Page, title: string): Promise<number> {
  return noteRow(page, title)
    .first()
    .locator(".note-body")
    .evaluate((body) => body.getBoundingClientRect().left + parseFloat(getComputedStyle(body).paddingLeft) - body.closest("li")!.getBoundingClientRect().left);
}

const hierarchyButton = (page: Page) => filterRow(page).getByRole("button", { name: "Show in hierarchy" });

/** Turns on Show in hierarchy for the selected tab. */
async function turnOnHierarchy(page: Page) {
  await hierarchyButton(page).click();
  await expect(hierarchyButton(page)).toHaveAttribute("aria-pressed", "true");
}

test("show in hierarchy lists child notes under their parents, indented one level per generation", async ({ page }) => {
  const hotels = await addNote(page.request, "Hotels", { long: true, parentId: HOLIDAY_PLANS });
  await addNote(page.request, "Pick a hotel", { parentId: hotels.id });
  await addNote(page.request, "Pack bags", { parentId: HOLIDAY_PLANS });
  await openNotes(page);
  await selectTab(page, "Home");

  // Off (the default): the usual order, nothing indented.
  const flat = await noteTitles(page);
  expect(flat.slice(flat.indexOf("Holiday plans"))).toEqual(["Holiday plans", "Book flights", "Garden ideas", "Hotels", "Pick a hotel", "Pack bags"]);
  const left = await titleLeft(page, "Holiday plans");
  expect(await titleLeft(page, "Pick a hotel")).toBe(left);

  await turnOnHierarchy(page);
  const tree = await noteTitles(page);
  expect(tree.slice(tree.indexOf("Holiday plans"))).toEqual(["Holiday plans", "Book flights", "Hotels", "Pick a hotel", "Pack bags", "Garden ideas"]);
  const step = (await titleLeft(page, "Book flights")) - left;
  expect(step).toBeGreaterThan(10);
  expect(await titleLeft(page, "Hotels")).toBe(left + step);
  expect(await titleLeft(page, "Pick a hotel")).toBe(left + 2 * step);
  expect(await titleLeft(page, "Garden ideas")).toBe(left);

  // Only for this tab: "All" and Work stay flat, and turning it on in "All" leaves Home's as it is.
  await selectTab(page, "All");
  await expect(hierarchyButton(page)).toHaveAttribute("aria-pressed", "false");
  expect(await titleLeft(page, "Pick a hotel")).toBe(left);
  await selectTab(page, "Work");
  await expect(hierarchyButton(page)).toHaveAttribute("aria-pressed", "false");
  await selectTab(page, "All");
  await turnOnHierarchy(page);
  expect(await titleLeft(page, "Pick a hotel")).toBe(left + 2 * step);
  await hierarchyButton(page).click();
  expect(await titleLeft(page, "Pick a hotel")).toBe(left);
  await selectTab(page, "Home");
  await expect(hierarchyButton(page)).toHaveAttribute("aria-pressed", "true");

  // Remembered on this device.
  await page.reload();
  await expect(page.getByRole("tab", { name: "Home", exact: true })).toBeVisible();
  await selectTab(page, "Home");
  expect(await titleLeft(page, "Pick a hotel")).toBe(left + 2 * step);

  // Edit-order mode lists them flat, so any note can be dragged anywhere; finishing puts the hierarchy back.
  await filterRow(page).getByRole("button", { name: "Edit order" }).click();
  await expect(filterRow(page).getByRole("button", { name: "Show in hierarchy (not while editing the order)" })).toBeDisabled();
  const ordering = await noteTitles(page);
  expect(ordering.slice(ordering.indexOf("Holiday plans"))).toEqual(flat.slice(flat.indexOf("Holiday plans")));
  expect(await titleLeft(page, "Book flights")).toBe(await titleLeft(page, "Holiday plans"));
  await filterRow(page).getByRole("button", { name: "Finish ordering" }).click();
  expect(await titleLeft(page, "Pick a hotel")).toBe(left + 2 * step);
});

test("show in hierarchy puts a note under its nearest ancestor the tab lists", async ({ page }) => {
  // "Hotels" is only in Work, so Home lists "Pick a hotel" straight under "Holiday plans".
  const hotels = await addNote(page.request, "Hotels", { long: true, parentId: HOLIDAY_PLANS, tagIds: [WORK] });
  await addNote(page.request, "Pick a hotel", { parentId: hotels.id });
  await openNotes(page);
  await selectTab(page, "Home");
  await turnOnHierarchy(page);

  const tree = await noteTitles(page);
  expect(tree.slice(tree.indexOf("Holiday plans"))).toEqual(["Holiday plans", "Book flights", "Pick a hotel", "Garden ideas"]);
  expect(await titleLeft(page, "Pick a hotel")).toBe(await titleLeft(page, "Book flights"));

  // In Work, "Hotels" has no parent listed, so it's at the top level, and its child isn't there.
  await selectTab(page, "Work");
  await turnOnHierarchy(page);
  expect(await titleLeft(page, "Hotels")).toBe(await titleLeft(page, "Plan the team meeting"));
});

test("tabs never switched follow the old one-for-every-tab Show in hierarchy setting", async ({ page }) => {
  await addNote(page.request, "Pack bags", { parentId: HOLIDAY_PLANS });
  await openNotes(page);
  await page.evaluate(() => localStorage.setItem("nwsnotes.showHierarchy", "on"));
  await page.reload();
  await selectTab(page, "Home");
  await expect(hierarchyButton(page)).toHaveAttribute("aria-pressed", "true");
  const tree = await noteTitles(page);
  expect(tree.slice(tree.indexOf("Holiday plans"))).toEqual(["Holiday plans", "Book flights", "Pack bags", "Garden ideas"]);
  // Switching one tab off leaves the others on.
  await hierarchyButton(page).click();
  await expect(hierarchyButton(page)).toHaveAttribute("aria-pressed", "false");
  await selectTab(page, "All");
  await expect(hierarchyButton(page)).toHaveAttribute("aria-pressed", "true");
});
