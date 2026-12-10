import type { Page } from "@playwright/test";
import { expect, noteRow, openNotes, pills, selectTab, test } from "./fixtures";

/** Opens the settings page from the notes page. */
async function openSettings(page: Page) {
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
}

test.describe("on a note", () => {
  test.beforeEach(async ({ page }) => {
    await openNotes(page);
  });

  test("Waiting puts a note on hold, and Reinstate makes it Active again", async ({ page }) => {
    const row = noteRow(page, "Plan the team meeting");
    await row.getByRole("button", { name: "Waiting" }).click();
    await expect(row.getByRole("button", { name: "Reinstate" })).toBeVisible();
    await expect(row.getByRole("button", { name: "Waiting" })).toHaveCount(0);

    await selectTab(page, "On hold");
    await expect(noteRow(page, "Plan the team meeting")).toBeVisible();
    await noteRow(page, "Plan the team meeting").getByRole("button", { name: "Reinstate" }).click();
    // It leaves the On hold tab.
    await expect(noteRow(page, "Plan the team meeting")).toHaveCount(0);
    await selectTab(page, "All");
    await expect(noteRow(page, "Plan the team meeting").getByRole("button", { name: "Waiting" })).toBeVisible();
  });

  test("Archive archives a note, which can then be reinstated", async ({ page }) => {
    const row = noteRow(page, "Garden ideas");
    await row.getByRole("button", { name: "Archive" }).click();
    // Archived notes can be reinstated or moved to the bin, but not archived again.
    await expect(row.getByRole("button", { name: "Move to bin" })).toBeVisible();
    await expect(row.getByRole("button", { name: "Reinstate" })).toBeVisible();
    await expect(row.getByRole("button", { name: "Archive" })).toHaveCount(0);
    await page.reload();
    await expect(noteRow(page, "Garden ideas").getByRole("button", { name: "Move to bin" })).toBeVisible();

    await noteRow(page, "Garden ideas").getByRole("button", { name: "Reinstate" }).click();
    await expect(noteRow(page, "Garden ideas").getByRole("button", { name: "Archive" })).toBeVisible();
    await expect(noteRow(page, "Garden ideas").getByRole("button", { name: "Waiting" })).toBeVisible();
  });

  test("Move to bin hides an archived note", async ({ page }) => {
    await noteRow(page, "Old invoice").getByRole("button", { name: "Move to bin" }).click();
    await expect(noteRow(page, "Old invoice")).toHaveCount(0);
    await page.reload();
    await expect(noteRow(page, "Plan the team meeting")).toBeVisible();
    await expect(noteRow(page, "Old invoice")).toHaveCount(0);
  });

  test("tapping a New pill resets the New tags, after asking", async ({ page }) => {
    const row = noteRow(page, "Buy milk");
    await row.getByRole("button", { name: "New" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Do you want to reset the New tags?");
    await dialog.getByRole("button", { name: "No" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(pills(row).filter({ hasText: /^New$/ })).toHaveCount(1);

    await row.getByRole("button", { name: "New" }).click();
    await dialog.getByRole("button", { name: "Yes" }).click();
    await expect(row.getByRole("button", { name: "New" })).toHaveCount(0);
    await expect(pills(row).filter({ hasText: /^New$/ })).toHaveCount(0);
  });
});

test.describe("the Settings page's buttons", () => {
  test.beforeEach(async ({ page }) => {
    await openNotes(page);
    await openSettings(page);
  });

  test("Reset New makes every New note Active", async ({ page }) => {
    await page.getByRole("button", { name: "Reset New (1)" }).click();
    await expect(page.getByRole("status")).toHaveText("1 note changed to Active.");
    await expect(page.getByRole("button", { name: "Reset New (0)" })).toBeVisible();
    await page.getByRole("button", { name: "Reset New (0)" }).click();
    await expect(page.getByRole("status")).toHaveText("There are no New notes.");
  });

  test("Archived to Bin asks first, then moves every archived note to the bin", async ({ page }) => {
    await page.getByRole("button", { name: "Archived to Bin (1)" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Move 1 archived note to the bin?");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("button", { name: "Archived to Bin (1)" })).toBeVisible();

    await page.getByRole("button", { name: "Archived to Bin (1)" }).click();
    await dialog.getByRole("button", { name: "Move to bin" }).click();
    await expect(page.getByRole("status")).toHaveText("1 note moved to the bin.");
    await expect(page.getByRole("button", { name: "Archived to Bin (0)" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Empty Bin (2)" })).toBeVisible();
    await page.getByRole("button", { name: "Archived to Bin (0)" }).click();
    await expect(page.getByRole("status")).toHaveText("There are no archived notes.");
  });

  test("Empty Bin asks first, then deletes every note in the bin", async ({ page }) => {
    await page.getByRole("button", { name: "Empty Bin (1)" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Permanently delete 1 note in the bin?");
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("status")).toHaveText("1 note permanently deleted.");
    await expect(page.getByRole("button", { name: "Empty Bin (0)" })).toBeVisible();
    await page.getByRole("button", { name: "Empty Bin (0)" }).click();
    await expect(page.getByRole("status")).toHaveText("The bin is empty.");

    // Gone for good: not even a Bin tab or filter would show it.
    const response = await page.request.get("/api/notes");
    const data = (await response.json()) as { notes: { titleText?: string }[] };
    expect(data.notes.map((note) => note.titleText)).not.toContain("Broken lamp");
  });
});

test.describe("clearing out the Bin", () => {
  const DAY_MS = 24 * 60 * 60 * 1000;

  interface ApiNote {
    id: number;
    titleText?: string;
    binnedDateTime?: string;
  }

  async function apiNotes(page: Page): Promise<ApiNote[]> {
    const response = await page.request.get("/api/notes");
    return ((await response.json()) as { notes: ApiNote[] }).notes;
  }

  /** The daily clear-out, as if it ran `ms` from now. Returns how many notes it deleted. */
  async function clearOut(page: Page, ms: number): Promise<number> {
    const response = await page.request.post("/api/test/empty-expired-bin", { data: { now: new Date(Date.now() + ms).toISOString() } });
    expect(response.ok()).toBe(true);
    return ((await response.json()) as { count: number }).count;
  }

  test.beforeEach(async ({ page }) => {
    await openNotes(page);
  });

  test("the number of days is set in Settings, from 1 to 90", async ({ page }) => {
    await openSettings(page);
    const days = page.getByLabel("Notes in the Bin are deleted after");
    await expect(days).toHaveValue("30");
    // Save only shows once the number is changed.
    await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
    await days.fill("7");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("Notes will be deleted after 7 days in the bin.");
    await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
    await page.reload();
    await expect(page.getByLabel("Notes in the Bin are deleted after")).toHaveValue("7");

    // The server refuses numbers out of range.
    for (const binDays of [0, 91, 2.5]) {
      const response = await page.request.put("/api/me/bin-days", { data: { binDays } });
      expect(response.status()).toBe(400);
      expect(((await response.json()) as { error: string }).error).toBe("The number of days must be a whole number from 1 to 90.");
    }
  });

  test("notes are deleted once they've been in the Bin for the number of days, and can be brought back from the History", async ({ page }) => {
    await page.request.put("/api/me/bin-days", { data: { binDays: 7 } });
    await noteRow(page, "Old invoice").getByRole("button", { name: "Move to bin" }).click();
    await expect(noteRow(page, "Old invoice")).toHaveCount(0);
    // A note put in the Bin and taken out again isn't deleted.
    const garden = (await apiNotes(page)).find((note) => note.titleText === "Garden ideas")!;
    await page.request.put(`/api/notes/${garden.id}/lifetime`, { data: { lifetime: "Bin" } });
    await page.request.put(`/api/notes/${garden.id}/lifetime`, { data: { lifetime: "Active" } });

    // Each Bin note knows when it went in; others don't.
    const notes = await apiNotes(page);
    const invoice = notes.find((note) => note.titleText === "Old invoice")!;
    expect(Date.now() - Date.parse(invoice.binnedDateTime!)).toBeLessThan(60_000);
    expect(notes.find((note) => note.id === garden.id)!.binnedDateTime).toBeUndefined();

    // Not yet after 6 days.
    expect(await clearOut(page, 6 * DAY_MS)).toBe(0);
    // After 7, both Bin notes ("Broken lamp" was in it already) go, and nothing else.
    expect(await clearOut(page, 7 * DAY_MS + 60_000)).toBe(2);
    const titles = (await apiNotes(page)).map((note) => note.titleText);
    expect(titles).not.toContain("Old invoice");
    expect(titles).not.toContain("Broken lamp");
    expect(titles).toContain("Garden ideas");
    expect(titles).toContain("Plan the team meeting");

    // In the History, as one change that can be undone.
    const history = (await (await page.request.get("/api/history")).json()) as { changes: { id: number; summary: string }[] };
    expect(history.changes[0]!.summary).toBe("Deleted 2 notes from the bin after 7 days");
    await page.request.post("/api/history/revert", { data: { toChangeId: history.changes[1]!.id } });
    // Back in the Bin, with their days starting again (so the next clear-out doesn't take them straight away).
    const back = (await apiNotes(page)).filter((note) => note.titleText === "Old invoice" || note.titleText === "Broken lamp");
    expect(back).toHaveLength(2);
    for (const note of back) expect(Date.now() - Date.parse(note.binnedDateTime!)).toBeLessThan(60_000);
    expect(await clearOut(page, 6 * DAY_MS)).toBe(0);
  });
});

test.describe("New notes becoming Active", () => {
  const DAY_MS = 24 * 60 * 60 * 1000;

  /** The daily check of New notes, as if it ran `ms` from now. Returns how many notes it made Active. */
  async function check(page: Page, ms: number): Promise<number> {
    const response = await page.request.post("/api/test/new-to-active", { data: { now: new Date(Date.now() + ms).toISOString() } });
    expect(response.ok()).toBe(true);
    return ((await response.json()) as { count: number }).count;
  }

  test.beforeEach(async ({ page }) => {
    await openNotes(page);
  });

  test("the number of days is set in Settings, from 1 to 30", async ({ page }) => {
    await openSettings(page);
    const days = page.getByLabel("New notes become Active after");
    await expect(days).toHaveValue("7");
    await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
    await days.fill("3");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("status")).toHaveText("New notes will become Active after 3 days.");
    await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);
    await page.reload();
    await expect(page.getByLabel("New notes become Active after")).toHaveValue("3");
    // The Bin's number is its own.
    await expect(page.getByLabel("Notes in the Bin are deleted after")).toHaveValue("30");

    for (const newDays of [0, 31, 1.5]) {
      const response = await page.request.put("/api/me/new-days", { data: { newDays } });
      expect(response.status()).toBe(400);
      expect(((await response.json()) as { error: string }).error).toBe("The number of days must be a whole number from 1 to 30.");
    }
  });

  test("a New note becomes Active once it was added the number of days ago", async ({ page }) => {
    const box = page.getByRole("textbox", { name: "New note" });
    await box.fill("Call the bank");
    await box.press("Enter");
    const added = noteRow(page, "Call the bank");
    await expect(added.getByRole("button", { name: "New" })).toBeVisible();

    // "Buy milk" was added weeks ago; "Call the bank" only now.
    expect(await check(page, 6 * DAY_MS)).toBe(1);
    await expect(noteRow(page, "Buy milk").getByRole("button", { name: "New" })).toHaveCount(0);
    await expect(added.getByRole("button", { name: "New" })).toBeVisible();
    expect(await check(page, 7 * DAY_MS + 60_000)).toBe(1);
    await expect(added.getByRole("button", { name: "New" })).toHaveCount(0);
    await expect(added.getByRole("button", { name: "Waiting" })).toBeVisible();

    const history = (await (await page.request.get("/api/history")).json()) as { changes: { summary: string }[] };
    expect(history.changes[0]!.summary).toBe("Made 1 note Active after 7 days as New");
    // Nothing left to change.
    expect(await check(page, 7 * DAY_MS + 60_000)).toBe(0);
  });
});
