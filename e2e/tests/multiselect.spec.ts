import type { Page } from "@playwright/test";
import { addArea, expect, filterRow, noteRow, openNotes, pills, selectTab, startSelecting, tapNote, test } from "./fixtures";

/** A tag pill in the selected notes' tag picker. */
function bulkPill(page: Page, category: string, tag: string) {
  return addArea(page).getByRole("group", { name: category }).getByRole("button", { name: tag, exact: true });
}

const selectedRows = (page: Page) => page.locator('.note-list li[aria-selected="true"]');
const accept = (page: Page) => addArea(page).getByRole("button", { name: "Accept bulk tag updates" });
const unselect = (page: Page) => addArea(page).getByRole("button", { name: "Unselect the notes" });

test.beforeEach(async ({ page }) => {
  await openNotes(page);
});

test("selected notes all get a tag", async ({ page }) => {
  await startSelecting(page);
  // Nothing selected yet: the add area still adds notes.
  await expect(page.getByRole("textbox", { name: "New note" })).toBeVisible();
  await tapNote(page, "Plan the team meeting");
  // A note selected: the add area shows the pills for the selected notes instead.
  await expect(page.getByRole("textbox", { name: "New note" })).toHaveCount(0);
  await tapNote(page, "Garden ideas");
  await tapNote(page, "Buy milk");
  await tapNote(page, "Buy milk");
  await expect(selectedRows(page)).toHaveCount(2);
  await expect(noteRow(page, "Plan the team meeting")).toHaveAttribute("aria-selected", "true");

  await bulkPill(page, "Topic", "Reading").click();
  await accept(page).click();
  await expect(page.getByRole("status")).toHaveText("2 notes updated.");
  // Still in edit-order mode, with nothing selected.
  await expect(filterRow(page).getByRole("button", { name: "Finish ordering" })).toBeVisible();
  await expect(selectedRows(page)).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "New note" })).toBeVisible();

  await page.reload();
  await expect(pills(noteRow(page, "Plan the team meeting"))).toHaveText(["Work", "Reading"]);
  await expect(pills(noteRow(page, "Garden ideas"))).toHaveText(["Home", "Ideas", "Reading"]);
  await expect(pills(noteRow(page, "Buy milk"))).toHaveText(["Home", "Shopping", "New"]);
});

test("the grip and the move buttons don't select a note", async ({ page }) => {
  await selectTab(page, "Work");
  await startSelecting(page);
  await noteRow(page, "Old invoice").getByRole("button", { name: "Move to top" }).click();
  await expect(selectedRows(page)).toHaveCount(0);
  await noteRow(page, "Old invoice").locator(".note-grip").click();
  await expect(selectedRows(page)).toHaveCount(0);
});

test("All and None select every listed note or none, until a pill is clicked", async ({ page }) => {
  await selectTab(page, "Work");
  await startSelecting(page);
  const all = page.getByRole("group", { name: "Select notes" }).getByRole("button", { name: "All" });
  const none = page.getByRole("group", { name: "Select notes" }).getByRole("button", { name: "None" });

  await all.click();
  await expect(selectedRows(page)).toHaveCount(3);
  await none.click();
  await expect(selectedRows(page)).toHaveCount(0);

  await all.click();
  await bulkPill(page, "Topic", "Ideas").click();
  // Once a pill has been clicked, the selection is fixed, and ordering can't be finished until it's accepted or cancelled.
  await expect(all).toBeDisabled();
  await expect(none).toBeDisabled();
  await expect(filterRow(page).getByRole("button", { name: "Accept or cancel the tag changes first" })).toBeDisabled();
  await tapNote(page, "Old invoice");
  await expect(selectedRows(page)).toHaveCount(3);
});

test("a pill some notes have can be removed from all of them", async ({ page }) => {
  await startSelecting(page);
  await tapNote(page, "Buy milk");
  await tapNote(page, "Garden ideas");
  const shopping = bulkPill(page, "Topic", "Shopping");
  // Only one of the two has Shopping.
  await expect(shopping).toHaveAttribute("aria-pressed", "mixed");
  await shopping.click();
  await expect(shopping).toHaveAttribute("aria-pressed", "true");
  await shopping.click();
  await expect(shopping).toHaveAttribute("aria-pressed", "false");
  await accept(page).click();
  await expect(page.getByRole("status")).toHaveText("2 notes updated.");
  await expect(pills(noteRow(page, "Buy milk"))).toHaveText(["Home", "New"]);
  await expect(pills(noteRow(page, "Garden ideas"))).toHaveText(["Home", "Ideas"]);
});

test("a single-select tag replaces the category's other tag, and Cancel changes nothing", async ({ page }) => {
  await startSelecting(page);
  await tapNote(page, "Plan the team meeting");
  await bulkPill(page, "Area", "Home").click();
  await expect(bulkPill(page, "Area", "Work")).toHaveAttribute("aria-pressed", "false");

  // Cancel throws the changes away and unselects the notes.
  await unselect(page).click();
  await expect(selectedRows(page)).toHaveCount(0);
  await expect(pills(noteRow(page, "Plan the team meeting"))).toHaveText(["Work"]);

  await tapNote(page, "Plan the team meeting");
  await bulkPill(page, "Area", "Home").click();
  await accept(page).click();
  await expect(page.getByRole("status")).toHaveText("1 note updated.");
  await expect(pills(noteRow(page, "Plan the team meeting"))).toHaveText(["Home"]);
});

test("Escape unselects the notes, and finishing ordering stops selecting", async ({ page }) => {
  await startSelecting(page);
  await tapNote(page, "Buy milk");
  await page.keyboard.press("Escape");
  await expect(selectedRows(page)).toHaveCount(0);

  await tapNote(page, "Buy milk");
  await filterRow(page).getByRole("button", { name: "Finish ordering" }).click();
  await expect(page.locator(".note-select")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "New note" })).toBeVisible();
});

test("notes can't be selected while a new note is being written", async ({ page }) => {
  await startSelecting(page);
  await page.getByRole("textbox", { name: "New note" }).fill("Half written");
  await tapNote(page, "Buy milk");
  await expect(page.getByRole("status")).toHaveText("Add or clear the new note first.");
  await expect(selectedRows(page)).toHaveCount(0);
});

test("the tabs work until a pill is clicked, and switching tab unselects the notes", async ({ page }) => {
  await startSelecting(page);
  await tapNote(page, "Buy milk");
  await selectTab(page, "Work");
  await expect(filterRow(page).getByRole("button", { name: "Finish ordering" })).toBeVisible();
  await expect(selectedRows(page)).toHaveCount(0);

  await tapNote(page, "Old invoice");
  await bulkPill(page, "Topic", "Ideas").click();
  await expect(page.getByRole("tablist", { name: "Tabs", exact: true }).getByRole("tab", { name: "Home", exact: true })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
});

test("with notes selected, the Lifetime buttons change only the selected notes", async ({ page }) => {
  // Two Waiting notes on Work: "Plan the team meeting" (made Waiting here) and the quarterly report.
  expect((await page.request.put("/api/notes/1/lifetime", { data: { lifetime: "Waiting" } })).ok()).toBe(true);
  const lifetimeOf = async (id: number) => {
    const { notes } = (await (await page.request.get("/api/notes")).json()) as { notes: { id: number; tagIds: number[] }[] };
    return notes.find((note) => note.id === id)!.tagIds.find((tagId) => tagId < 0);
  };
  await page.reload();
  await selectTab(page, "Work");
  await startSelecting(page);
  const toArchive = filterRow(page).getByRole("button", { name: /^Waiting → Archive/ });
  await expect(toArchive).toHaveText("Waiting → Archive (2)");

  await tapNote(page, /quarterly/);
  await expect(toArchive).toHaveText("Waiting → Archive (1)");
  await toArchive.click();
  // The selection is cleared once they've changed, and the other Waiting note is left as it was.
  await expect(selectedRows(page)).toHaveCount(0);
  await expect(toArchive).toHaveText("Waiting → Archive (1)");
  expect(await lifetimeOf(3)).toBe(-3);
  expect(await lifetimeOf(1)).toBe(-5);
});
