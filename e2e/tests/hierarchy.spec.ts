import type { APIRequestContext, Page } from "@playwright/test";
import { expect, filterRow, noteRow, noteTitles, openNotes, selectTab, test } from "./fixtures";

/*
 * Show in hierarchy (each tab's own setting, "All" included, on the tab's Settings page and saved with the tab, so
 * every device shows it): each note's child notes are listed straight under it, indented one more level. The
 * seed's "Holiday plans" (7, Home) is long, with "Book flights" (8, Home) inside it; "Garden ideas" (Home)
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

  // Edit-order mode keeps the hierarchy (dragging sideways changes a note's parent).
  await filterRow(page).getByRole("button", { name: "Edit order" }).click();
  expect(await noteTitles(page)).toEqual(tree);
  expect(await titleLeft(page, "Book flights")).toBeGreaterThan(await titleLeft(page, "Holiday plans"));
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
const longFormFilter = (page: Page) => page.getByRole("group", { name: "Long", exact: true });
const longFormButton = (page: Page) => page.getByRole("button", { name: /^Long: / });

test("show in hierarchy: a note's caret hides the notes inside it, shown with a grey tick in the Long filter", async ({ page }) => {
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

  // The Long filter shows it with a grey tick, folded there too, and has the thick border of a dropdown with a choice.
  await expect(longFormButton(page)).not.toHaveClass(/\bunset\b/);
  await expect(longFormButton(page)).toHaveCSS("border-top-width", "2px");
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
  // Nothing ticked or grey: no thick border.
  await expect(longFormButton(page)).toHaveClass(/\bunset\b/);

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

  // The same from the Long filter's grey tick.
  await page.getByRole("button", { name: /^Long: / }).click();
  await longFormFilter(page).getByRole("checkbox", { name: /^Big project/ }).click();
  await expect(noteRow(page, "Step 8")).toBeAttached();
  expect(Math.abs((await rowTop()) - before)).toBeLessThan(3);
});

// ---- Reordering a tree: dragging sets the parent as well as the place ----

/** A note's parent, as saved. */
async function parentOf(request: APIRequestContext, title: string): Promise<number | undefined> {
  const { notes } = (await (await request.get("/api/notes")).json()) as { notes: { titleText?: string; parentId?: number }[] };
  return notes.find((note) => note.titleText === title)?.parentId;
}

/** Picks a note up by its grip and moves the pointer by (dx, dy), still held. Returns where it was pressed. */
async function pickUp(page: Page, title: string, dx: number, dy: number): Promise<{ x: number; y: number }> {
  const grip = noteRow(page, title).first().getByTitle("Drag to reorder");
  const box = (await grip.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 5 });
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
  return { x, y };
}

const gapBox = (page: Page) => page.locator(".tree-gap .tree-gap-label");
const gapLevels = (page: Page) => page.locator(".tree-gap .tree-gap-level");
const savedOrder = (page: Page) => page.waitForResponse((response) => /\/api\/notes\/order$/.test(response.url()) && response.ok());

test.describe("edit-order mode with show in hierarchy", () => {
  test.beforeEach(async ({ page }) => {
    // One column, so the notes are one above another.
    await page.addInitScript(() => localStorage.setItem("nwsnotes.columns", "single"));
  });

  test("moving a note sideways chooses its level, which the gap shows; letting go sets its parent", async ({ page }) => {
    const hotels = await addNote(page.request, "Hotels", { long: true, parentId: HOLIDAY_PLANS });
    await addNote(page.request, "Pick a hotel", { parentId: hotels.id });
    await addNote(page.request, "Tidy the shed");
    await openNotes(page);
    await turnOnHierarchy(page, "Home");
    const tree = await noteTitles(page);
    expect(tree.slice(tree.indexOf("Holiday plans"))).toEqual(["Holiday plans", "Book flights", "Hotels", "Pick a hotel", "Garden ideas", "Tidy the shed"]);
    await filterRow(page).getByRole("button", { name: "Edit order" }).click();

    // Garden ideas, held where it is (below Pick a hotel, inside Hotels inside Holiday plans): three levels.
    const at = await pickUp(page, "Garden ideas", 0, 0);
    const sideways = (dx: number) => page.mouse.move(at.x + dx, at.y, { steps: 3 });
    await expect(gapBox(page)).toHaveText("Top level");
    await expect(gapLevels(page)).toHaveCount(2);
    await sideways(45);
    await expect(gapBox(page)).toHaveText('Inside "Holiday plans"');
    await sideways(85);
    await expect(gapBox(page)).toHaveText('Inside "Hotels"');
    // No deeper: Pick a hotel isn't a long note.
    await sideways(200);
    await expect(gapBox(page)).toHaveText('Inside "Hotels"');
    await expect(page.locator(".tree-gap")).toHaveAttribute("data-level", "2");
    await sideways(85);
    const saved = savedOrder(page);
    await page.mouse.up();
    await saved;
    expect(await parentOf(page.request, "Garden ideas")).toBe(hotels.id);
    const left = await titleLeft(page, "Holiday plans");
    expect(await titleLeft(page, "Garden ideas")).toBe(await titleLeft(page, "Pick a hotel"));

    // Back out to the top level, at the bottom of the list (below Tidy the shed).
    await pickUp(page, "Garden ideas", -85, (await rowCentre(page, "Tidy the shed")) - (await rowCentre(page, "Garden ideas")) + 12);
    await expect(gapBox(page)).toHaveText("Top level");
    const back = savedOrder(page);
    await page.mouse.up();
    await back;
    expect(await parentOf(page.request, "Garden ideas")).toBeUndefined();
    expect(await titleLeft(page, "Garden ideas")).toBe(left);
    const after = await noteTitles(page);
    expect(after.slice(after.indexOf("Holiday plans"))).toEqual(["Holiday plans", "Book flights", "Hotels", "Pick a hotel", "Tidy the shed", "Garden ideas"]);

    // One Undo takes back both the place and the parent.
    await page.getByRole("button", { name: /^Undo/ }).click();
    await expect.poll(() => parentOf(page.request, "Garden ideas")).toBe(hotels.id);
  });

  test("a note's notes go with it, and a note dropped inside a collapsed note goes after the notes inside it", async ({ page }) => {
    const hotels = await addNote(page.request, "Hotels", { long: true, parentId: HOLIDAY_PLANS });
    await addNote(page.request, "Pick a hotel", { parentId: hotels.id });
    await openNotes(page);
    await turnOnHierarchy(page, "Home");
    await filterRow(page).getByRole("button", { name: "Edit order" }).click();

    // Hotels (with Pick a hotel) to the top level, below Garden ideas: Pick a hotel isn't listed while it's held.
    await pickUp(page, "Hotels", -45, (await rowCentre(page, "Garden ideas")) - (await rowCentre(page, "Hotels")) + 12);
    await expect(noteRow(page, "Pick a hotel")).toHaveCount(0);
    await expect(gapBox(page)).toHaveText("Top level");
    const saved = savedOrder(page);
    await page.mouse.up();
    await saved;
    expect(await parentOf(page.request, "Hotels")).toBeUndefined();
    expect(await parentOf(page.request, "Pick a hotel")).toBe(hotels.id);
    let titles = await noteTitles(page);
    expect(titles.slice(titles.indexOf("Holiday plans"))).toEqual(["Holiday plans", "Book flights", "Garden ideas", "Hotels", "Pick a hotel"]);

    // Holiday plans collapsed (still shown collapsed while ordering): Garden ideas dropped one level inside it goes after Book flights.
    await page.locator(".note-list").getByRole("button", { name: "Hide the notes inside Holiday plans" }).click();
    await expect(noteRow(page, "Book flights")).toHaveCount(0);
    await pickUp(page, "Garden ideas", 45, 0);
    await expect(gapBox(page)).toHaveText('Inside "Holiday plans"');
    const inside = savedOrder(page);
    await page.mouse.up();
    await inside;
    expect(await parentOf(page.request, "Garden ideas")).toBe(HOLIDAY_PLANS);
    await page.locator(".note-list").getByRole("button", { name: "Show the notes inside Holiday plans" }).click();
    titles = await noteTitles(page);
    expect(titles.slice(titles.indexOf("Holiday plans"))).toEqual(["Holiday plans", "Book flights", "Garden ideas", "Hotels", "Pick a hotel"]);
  });
});

/** The middle of a note's row, top to bottom. */
async function rowCentre(page: Page, title: string): Promise<number> {
  const box = (await noteRow(page, title).first().boundingBox())!;
  return box.y + box.height / 2;
}
