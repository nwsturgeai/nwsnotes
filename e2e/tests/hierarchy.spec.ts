import type { APIRequestContext, Page } from "@playwright/test";
import { expect, filterRow, noteRow, noteTitles, openNotes, selectTab, test } from "./fixtures";

/*
 * Show in hierarchy (each tab's own setting, "All" included, on the tab's Settings page and saved with the tab, so
 * every device shows it): each note's child notes are listed straight under it, indented one more level. The
 * seed's "Holiday plans" (7, Home) is long-form, with "Book flights" (8, Home) inside it; "Garden ideas" (Home)
 * comes after them.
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

/** Sets a tab's Show in hierarchy through the API ("All" for the built-in tab), as its settings page saves it. */
async function setHierarchy(request: APIRequestContext, tabName: string, on: boolean) {
  const data = (await (await request.get("/api/notes")).json()) as { tabs: { id: number; name: string }[]; allTabPlacement: string };
  let response;
  if (tabName === "All") {
    response = await request.put("/api/tabs/all", { data: { placement: data.allTabPlacement, hierarchy: on } });
  } else {
    const { id, ...tab } = data.tabs.find((t) => t.name === tabName)!;
    response = await request.put(`/api/tabs/${id}`, { data: { ...tab, hierarchy: on } });
  }
  expect(response.ok(), await response.text()).toBe(true);
}

/** Turns on Show in hierarchy for a tab, then reloads and shows that tab. */
async function turnOnHierarchy(page: Page, tabName: string) {
  await setHierarchy(page.request, tabName, true);
  await page.reload();
  await selectTab(page, tabName);
}

const tabsSection = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "Tabs", exact: true }) });
/** The switch on a tab's settings page (its check box is hidden behind the drawn track, so the label is tapped). */
const hierarchySwitch = (page: Page) => page.locator("label.switch").filter({ hasText: "Show in hierarchy" });
const hierarchyBox = (page: Page) => page.getByRole("switch", { name: "Show in hierarchy" });

/** Opens a tab's settings page ("All" too) from the notes page. */
async function openTabSettings(page: Page, tabName: string) {
  await page.getByRole("link", { name: "Settings" }).click();
  await tabsSection(page).getByRole("link", { name: new RegExp(`^${tabName}\\b`) }).click();
}

test("show in hierarchy lists child notes under their parents, indented one level per generation", async ({ page }) => {
  const hotels = await addNote(page.request, "Hotels", { long: true, parentId: HOLIDAY_PLANS });
  await addNote(page.request, "Pick a hotel", { parentId: hotels.id });
  await addNote(page.request, "Pack bags", { parentId: HOLIDAY_PLANS });
  await openNotes(page);
  await selectTab(page, "Home");

  // There's no button for it in the filter row: it's on the tab's settings page.
  await expect(filterRow(page).getByRole("button", { name: /hierarchy/i })).toHaveCount(0);

  // Off (the default): the usual order, nothing indented.
  const flat = await noteTitles(page);
  expect(flat.slice(flat.indexOf("Holiday plans"))).toEqual(["Holiday plans", "Book flights", "Garden ideas", "Hotels", "Pick a hotel", "Pack bags"]);
  const left = await titleLeft(page, "Holiday plans");
  expect(await titleLeft(page, "Pick a hotel")).toBe(left);

  await turnOnHierarchy(page, "Home");
  const tree = await noteTitles(page);
  expect(tree.slice(tree.indexOf("Holiday plans"))).toEqual(["Holiday plans", "Book flights", "Hotels", "Pick a hotel", "Pack bags", "Garden ideas"]);
  const step = (await titleLeft(page, "Book flights")) - left;
  expect(step).toBeGreaterThan(10);
  expect(await titleLeft(page, "Hotels")).toBe(left + step);
  expect(await titleLeft(page, "Pick a hotel")).toBe(left + 2 * step);
  expect(await titleLeft(page, "Garden ideas")).toBe(left);

  // Only for this tab: "All" stays flat, and turning it on and off for "All" leaves Home's as it is.
  await selectTab(page, "All");
  expect(await titleLeft(page, "Pick a hotel")).toBe(left);
  await turnOnHierarchy(page, "All");
  expect(await titleLeft(page, "Pick a hotel")).toBe(left + 2 * step);
  await setHierarchy(page.request, "All", false);
  await page.reload();
  await selectTab(page, "All");
  expect(await titleLeft(page, "Pick a hotel")).toBe(left);
  await selectTab(page, "Home");
  expect(await titleLeft(page, "Pick a hotel")).toBe(left + 2 * step);

  // Edit-order mode lists them flat, so any note can be dragged anywhere; finishing puts the hierarchy back.
  await filterRow(page).getByRole("button", { name: "Edit order" }).click();
  const ordering = await noteTitles(page);
  expect(ordering.slice(ordering.indexOf("Holiday plans"))).toEqual(flat.slice(flat.indexOf("Holiday plans")));
  expect(await titleLeft(page, "Book flights")).toBe(await titleLeft(page, "Holiday plans"));
  await filterRow(page).getByRole("button", { name: "Finish ordering" }).click();
  expect(await titleLeft(page, "Pick a hotel")).toBe(left + 2 * step);
});

test("show in hierarchy is set on the tab's settings page and saved with the tab, not on the device", async ({ page }) => {
  await addNote(page.request, "Pack bags", { parentId: HOLIDAY_PLANS });
  await openNotes(page);
  const tree = ["Holiday plans", "Book flights", "Pack bags", "Garden ideas"];
  const homeTitles = async () => {
    await selectTab(page, "Home");
    await expect(noteRow(page, "Pack bags")).toBeVisible();
    const titles = await noteTitles(page);
    return titles.slice(titles.indexOf("Holiday plans"));
  };

  // A tab's page: off to start with; switched on and saved.
  await openTabSettings(page, "Home");
  await expect(hierarchyBox(page)).not.toBeChecked();
  await hierarchySwitch(page).click();
  await expect(hierarchyBox(page)).toBeChecked();
  await page.getByRole("button", { name: "Save" }).click();

  // The "All" tab's page has it too.
  await tabsSection(page).getByRole("link", { name: /^All\b/ }).click();
  await expect(hierarchyBox(page)).not.toBeChecked();
  await hierarchySwitch(page).click();
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("link", { name: "← Notes" }).click();
  expect(await homeTitles()).toEqual(tree);

  // Nothing is kept on this device: with its storage cleared (as on another device), both tabs still show it.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  expect(await homeTitles()).toEqual(tree);
  await selectTab(page, "All");
  await expect(page.locator(".note-list").getByRole("button", { name: "Hide the notes inside Holiday plans" })).toBeVisible();

  // Reopening the tab's page shows it on; switching it off and saving lists the tab flat again.
  await openTabSettings(page, "Home");
  await expect(hierarchyBox(page)).toBeChecked();
  await hierarchySwitch(page).click();
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("link", { name: "← Notes" }).click();
  expect(await homeTitles()).toEqual(["Holiday plans", "Book flights", "Garden ideas", "Pack bags"]);
});

test("show in hierarchy puts a note under its nearest ancestor the tab lists", async ({ page }) => {
  // "Hotels" is only in Work, so Home lists "Pick a hotel" straight under "Holiday plans".
  const hotels = await addNote(page.request, "Hotels", { long: true, parentId: HOLIDAY_PLANS, tagIds: [WORK] });
  await addNote(page.request, "Pick a hotel", { parentId: hotels.id });
  await openNotes(page);
  await turnOnHierarchy(page, "Home");

  const tree = await noteTitles(page);
  expect(tree.slice(tree.indexOf("Holiday plans"))).toEqual(["Holiday plans", "Book flights", "Pick a hotel", "Garden ideas"]);
  expect(await titleLeft(page, "Pick a hotel")).toBe(await titleLeft(page, "Book flights"));

  // In Work, "Hotels" has no parent listed, so it's at the top level, and its child isn't there.
  await turnOnHierarchy(page, "Work");
  expect(await titleLeft(page, "Hotels")).toBe(await titleLeft(page, "Plan the team meeting"));
});

const noteList = (page: Page) => page.locator(".note-list");
const longFormFilter = (page: Page) => page.getByRole("group", { name: "Long-form", exact: true });
const longFormButton = (page: Page) => page.getByRole("button", { name: /^Long-form: / });

test("show in hierarchy: a note's caret hides the notes inside it, shown with a grey tick in the Long-form filter", async ({ page }) => {
  const hotels = await addNote(page.request, "Hotels", { long: true, parentId: HOLIDAY_PLANS });
  await addNote(page.request, "Pick a hotel", { parentId: hotels.id });
  await openNotes(page);
  await selectTab(page, "Home");

  // Off: no carets.
  await expect(noteList(page).getByRole("button", { name: /the notes inside/ })).toHaveCount(0);

  // On: a caret (pointing down) on each note with notes under it; the others keep the space, so titles line up.
  await turnOnHierarchy(page, "Home");
  await expect(noteList(page).getByRole("button", { name: /^Hide the notes inside/ })).toHaveCount(2);
  const caret = noteList(page).getByRole("button", { name: "Hide the notes inside Holiday plans" });
  await expect(caret).toHaveAttribute("aria-expanded", "true");
  await expect(caret.locator("svg")).toHaveClass(/fa-caret-down/);
  const titleX = async (title: string) => (await noteRow(page, title).first().locator(".note-tree-content").boundingBox())!.x;
  expect(await titleX("Garden ideas")).toBe(await titleX("Holiday plans"));

  // Collapsing hides everything inside it, all the way down; the caret points right.
  await caret.click();
  const collapsed = await noteTitles(page);
  expect(collapsed.slice(collapsed.indexOf("Holiday plans"))).toEqual(["Holiday plans", "Garden ideas"]);
  const showCaret = noteList(page).getByRole("button", { name: "Show the notes inside Holiday plans" });
  await expect(showCaret).toHaveAttribute("aria-expanded", "false");
  await expect(showCaret.locator("svg")).toHaveClass(/fa-caret-right/);
  await expect(page.getByRole("button", { name: "Reset filters" })).toBeVisible();

  // The Long-form filter shows it with a grey tick, folded there too.
  await longFormButton(page).click();
  const list = longFormFilter(page);
  const holidayBox = list.getByRole("checkbox", { name: /^Holiday plans/ });
  await expect(holidayBox).toBeChecked();
  await expect(holidayBox).toHaveClass(/grey-tick/);
  await expect(list.locator("label")).toHaveText([/^Holiday plans/]);

  // Clicking the grey tick shows the notes again, and leaves it unticked.
  await holidayBox.click();
  await expect(holidayBox).not.toBeChecked();
  await expect(holidayBox).not.toHaveClass(/grey-tick/);
  await expect(list.locator("label")).toHaveText([/^Holiday plans/, /^Hotels/]);
  const shown = await noteTitles(page);
  expect(shown.slice(shown.indexOf("Holiday plans"))).toEqual(["Holiday plans", "Book flights", "Hotels", "Pick a hotel", "Garden ideas"]);
  await expect(noteList(page).getByRole("button", { name: "Hide the notes inside Holiday plans" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Collapsing an inner note hides only what's inside it; expanding from the caret leaves it unticked in the filter.
  await noteList(page).getByRole("button", { name: "Hide the notes inside Hotels" }).click();
  await expect(noteRow(page, "Pick a hotel")).toHaveCount(0);
  await expect(noteRow(page, "Book flights")).toBeVisible();

  // Remembered for this tab on this device: switching tabs and back, and reloading, keep it.
  await selectTab(page, "All");
  await expect(noteRow(page, "Pick a hotel")).toBeVisible();
  await selectTab(page, "Home");
  await expect(noteRow(page, "Pick a hotel")).toHaveCount(0);
  await page.reload();
  await selectTab(page, "Home");
  await expect(noteRow(page, "Book flights")).toBeVisible();
  await expect(noteRow(page, "Pick a hotel")).toHaveCount(0);
  await longFormButton(page).click();
  await expect(longFormFilter(page).getByRole("checkbox", { name: /^Hotels/ })).toHaveClass(/grey-tick/);
  await page.keyboard.press("Escape");

  await noteList(page).getByRole("button", { name: "Show the notes inside Hotels" }).click();
  await expect(noteRow(page, "Pick a hotel")).toBeVisible();
  await longFormButton(page).click();
  await expect(longFormFilter(page).getByRole("checkbox", { name: /^Hotels/ })).not.toBeChecked();
  await expect(longFormFilter(page).getByRole("checkbox", { name: /^Holiday plans/ })).not.toBeChecked();
});

test("show in hierarchy: expanding or collapsing a note keeps it where it was in the list's view", async ({ page }) => {
  const parent = await addNote(page.request, "Big project", { long: true });
  for (let i = 1; i <= 8; i++) await addNote(page.request, `Step ${i}`, { parentId: parent.id });
  // Enough notes after it that the list scrolls well past it either way.
  for (let i = 1; i <= 25; i++) await addNote(page.request, `Filler ${i}`);
  await openNotes(page);
  await selectTab(page, "Home");
  await turnOnHierarchy(page, "Home");
  await noteList(page).getByRole("button", { name: "Hide the notes inside Big project" }).click();
  await expect(noteRow(page, "Step 1")).toHaveCount(0);

  // Scrolled so the note is in the middle of the list's view.
  const rowTop = async () =>
    noteRow(page, "Big project").first().evaluate((row) => row.getBoundingClientRect().top - row.closest(".note-list")!.getBoundingClientRect().top);
  await noteRow(page, "Big project").first().evaluate((row) => {
    const el = row.closest<HTMLElement>(".note-list")!;
    el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top - el.clientHeight / 3;
  });
  const before = await rowTop();
  expect(before).toBeGreaterThan(50);

  await noteList(page).getByRole("button", { name: "Show the notes inside Big project" }).click();
  await expect(noteRow(page, "Step 8")).toBeVisible();
  expect(Math.abs((await rowTop()) - before)).toBeLessThan(3);

  await noteList(page).getByRole("button", { name: "Hide the notes inside Big project" }).click();
  await expect(noteRow(page, "Step 8")).toHaveCount(0);
  expect(Math.abs((await rowTop()) - before)).toBeLessThan(3);

  // The same from the Long-form filter's grey tick.
  await page.getByRole("button", { name: /^Long-form: / }).click();
  await longFormFilter(page).getByRole("checkbox", { name: /^Big project/ }).click();
  await expect(noteRow(page, "Step 8")).toBeAttached();
  expect(Math.abs((await rowTop()) - before)).toBeLessThan(3);
});
