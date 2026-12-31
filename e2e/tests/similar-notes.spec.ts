import type { Locator, Page } from "@playwright/test";
import { addArea, addAreaPills, expect, expectTitles, noteRow, openNotes, seed, selectTab, test } from "./fixtures";

/*
 * Similar notes while typing (Specs/similar-notes.md). The Work tab has it turned on. While a new note is typed
 * there, notes with at least two words in common are shown above the add area: those on other tabs first.
 */

const WORK = 1;
const HOME = 2;
const ARCHIVED = -3;
const ACTIVE = -2;

const base = seed as { categories: unknown; tabs: { id: number; name: string }[] };

function aNote(id: number, titleText: string, day: string, tagIds: number[]) {
  const date = `2026-${day}T09:00:00.000Z`;
  return { id, titleText, createdDateTime: date, lastModifiedDateTime: date, tagsChangedDateTime: date, tagIds };
}

const data = {
  version: 2,
  savedDateTime: "2026-12-20T12:00:00.000Z",
  categories: base.categories,
  noteOrder: [],
  // The seed's tabs, with Similar notes turned on for Work.
  tabs: base.tabs.map((tab) => (tab.id === 1 ? { ...tab, similarNotes: true } : tab)),
  notes: [
    aNote(1, "Fix the dripping kitchen tap", "12-02", [HOME, ACTIVE]),
    aNote(2, "Kitchen tap washer - check size", "12-10", [HOME, ACTIVE]),
    aNote(3, "Replaced kitchen tap cartridge", "10-03", [HOME, ARCHIVED]),
    aNote(4, "Kitchen tap quote from the plumber", "12-01", [WORK, ACTIVE]),
    aNote(5, "Buy milk", "12-05", [HOME, ACTIVE]),
  ],
  lastNoteId: 5,
};

const panel = (page: Page) => page.getByRole("region", { name: "Similar notes" });
const panelTitles = (page: Page) => panel(page).locator("li .similar-note-title");
const titleBox = (page: Page) => page.getByRole("textbox", { name: "New note" });

/** The box has the focus, with the cursor at the end of its text, ready to carry on typing. */
async function expectCursorAtEnd(box: Locator) {
  await expect(box).toBeFocused();
  const { start, end, length } = await box.evaluate((input: HTMLInputElement) => ({ start: input.selectionStart, end: input.selectionEnd, length: input.value.length }));
  expect({ start, end }).toEqual({ start: length, end: length });
}

test.beforeEach(async ({ page }) => {
  expect((await page.request.post("/api/test/reset", { data })).ok()).toBe(true);
  // One column, so the notes are one above another.
  await page.addInitScript(() => localStorage.setItem("nwsnotes.columns", "single"));
  await openNotes(page);
  await selectTab(page, "Work");
});

test("is off by default, and turned on for a tab in its settings", async ({ page }) => {
  await page.goto("/settings/tabs/2");
  const similar = page.getByRole("switch", { name: "Similar notes while typing" });
  await expect(similar).not.toBeChecked();
  await page.locator("label.switch").filter({ has: similar }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
  await page.goto("/settings/tabs/2");
  await expect(page.getByRole("switch", { name: "Similar notes while typing" })).toBeChecked();

  // A tab without it shows nothing; Home has it now.
  await openNotes(page);
  await selectTab(page, "On hold");
  await titleBox(page).fill("Kitchen tap still ");
  await expect(addArea(page)).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await titleBox(page).fill("");
  await selectTab(page, "Home");
  await titleBox(page).fill("Kitchen tap still ");
  await expect(panel(page)).toBeVisible();
});

test("starts after the second whole word, and shows up to three, other tabs first", async ({ page }) => {
  const box = titleBox(page);
  await box.pressSequentially("Kitchen tap");
  await expect(panel(page)).toHaveCount(0);
  await box.pressSequentially(" still dripping ");
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toContainText("3 similar notes");
  // The one on Work itself has two words in common, but the three on other tabs come first.
  await expect(panelTitles(page)).toHaveText(["Fix the dripping kitchen tap", "Kitchen tap washer - check size", "Replaced kitchen tap cartridge"]);
  const first = panel(page).getByRole("listitem").first();
  await expect(first.locator("mark")).toHaveText(["dripping", "kitchen", "tap"]);
  await expect(first).toContainText("On Home");
  await expect(panel(page).getByRole("listitem").nth(2)).toContainText("Archived");

  // A single word in common isn't enough.
  await box.fill("Kitchen floor needs ");
  await expect(panel(page)).toHaveCount(0);
});

test("All tabs and Include archived start ticked, and are remembered on the device", async ({ page }) => {
  await titleBox(page).fill("Kitchen tap still dripping ");
  const allTabs = panel(page).getByRole("checkbox", { name: "All tabs" });
  const archived = panel(page).getByRole("checkbox", { name: "Include archived" });
  await expect(allTabs).toBeChecked();
  await expect(archived).toBeChecked();

  await archived.uncheck();
  await expect(panelTitles(page)).toHaveText(["Fix the dripping kitchen tap", "Kitchen tap washer - check size", "Kitchen tap quote from the plumber"]);
  await allTabs.uncheck();
  await expect(panelTitles(page)).toHaveText(["Kitchen tap quote from the plumber"]);
  await expect(panel(page).getByRole("listitem")).toContainText("On this tab");

  await page.reload();
  await selectTab(page, "Work");
  await titleBox(page).fill("Kitchen tap still dripping ");
  await expect(panel(page).getByRole("checkbox", { name: "All tabs" })).not.toBeChecked();
  await expect(panel(page).getByRole("checkbox", { name: "Include archived" })).not.toBeChecked();
});

test("Edit this note instead drops what was typed and edits the note as it is", async ({ page }) => {
  await titleBox(page).fill("Kitchen tap still dripping ");
  await panel(page).getByRole("listitem").first().getByRole("button", { name: "Edit this note instead", exact: true }).click();
  await expect(panel(page)).toHaveCount(0);
  const editBox = page.getByRole("textbox", { name: "Note title" });
  await expect(editBox).toHaveValue("Fix the dripping kitchen tap");
  await expectCursorAtEnd(editBox);
  await expect(addAreaPills(page, "Area").getByRole("button", { pressed: true })).toHaveText(["Home"]);
  await editBox.fill("Fix the dripping kitchen tap - washer bought");
  await page.getByRole("button", { name: "Update" }).click();
  // Still on Home, so not shown on Work.
  await expectTitles(page, ["Kitchen tap quote from the plumber"]);
  await selectTab(page, "Home");
  await expect(noteRow(page, "Fix the dripping kitchen tap - washer bought")).toBeVisible();
});

test("Edit into this tab sets the tags that move the note here when it's updated", async ({ page }) => {
  await titleBox(page).fill("Kitchen tap still dripping ");
  const into = panel(page).getByRole("listitem").first().getByRole("button", { name: "Edit this note instead, moving it into Work" });
  await into.click();
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("Fix the dripping kitchen tap");
  await expectCursorAtEnd(page.getByRole("textbox", { name: "Note title" }));
  await expect(addAreaPills(page, "Area").getByRole("button", { pressed: true })).toHaveText(["Work"]);
  await page.getByRole("button", { name: "Update" }).click();
  await expect(noteRow(page, "Fix the dripping kitchen tap")).toBeVisible();
  await selectTab(page, "Home");
  await expect(noteRow(page, "Fix the dripping kitchen tap")).toHaveCount(0);
});

test("Edit into this tab can't be used for a note on this tab already", async ({ page }) => {
  await titleBox(page).fill("Kitchen tap still dripping ");
  await panel(page).getByRole("checkbox", { name: "All tabs" }).uncheck();
  const row = panel(page).getByRole("listitem").first();
  await expect(row.getByRole("button", { name: "It's on Work already" })).toBeDisabled();
  await expect(row.getByRole("button", { name: "Edit this note instead", exact: true })).toBeEnabled();
});

test("Hide keeps it hidden until the next note, and Enter still adds the note", async ({ page }) => {
  const box = titleBox(page);
  await box.fill("Kitchen tap still dripping ");
  await panel(page).getByRole("button", { name: "Hide similar notes until the next note" }).click();
  await expect(panel(page)).toHaveCount(0);
  await box.pressSequentially("again ");
  await expect(panel(page)).toHaveCount(0);
  await box.press("Enter");
  await expect(noteRow(page, "Kitchen tap still dripping again")).toBeVisible();
  await expect(box).toHaveValue("");
  // The next note shows them again.
  await box.fill("Kitchen tap washer ");
  await expect(panel(page)).toBeVisible();
});
