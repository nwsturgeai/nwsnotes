import type { Page } from "@playwright/test";
import { expect, openNotes, selectTab, test } from "./fixtures";

/*
 * Pinned notes ("pseudo-tabs", Specs/tabs.md): a long-form note pinned to the tab bar. The seed has the
 * long-form note 7, "Holiday plans", and the tabs "Work", "Home" and "On hold".
 */

const topTabs = (page: Page) => page.getByRole("tablist", { name: "Tabs", exact: true }).getByRole("tab");
const editor = (page: Page) => page.getByRole("dialog", { name: "Long-form note" });
const tabsSection = (page: Page) => page.locator("section").filter({ has: page.getByRole("heading", { name: "Tabs", exact: true }) });

/** Pins the note with this title from Settings, with the tab's default name, optionally on the left. */
async function pinFromSettings(page: Page, title: string, left = false) {
  await page.getByRole("link", { name: "Settings" }).click();
  await tabsSection(page).getByRole("link", { name: "Pin a long-form note" }).click();
  await page.getByRole("radio", { name: title }).check();
  if (left) await page.locator("label.switch").filter({ hasText: "Left" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
}

async function pin(page: Page, data: Record<string, unknown>) {
  return page.request.post("/api/tabs", { data: { categories: [], ...data } });
}

test.describe("the API", () => {
  test("pins a long-form note as a tab that has no tags", async ({ page }) => {
    const response = await pin(page, { name: "Holiday", noteId: 7 });
    expect(response.status()).toBe(201);
    expect(await response.json()).toMatchObject({ name: "Holiday", noteId: 7, categories: [] });
    const data = (await (await page.request.get("/api/notes")).json()) as { tabs: { name: string; noteId?: number }[] };
    expect(data.tabs.map((tab) => tab.noteId)).toEqual([undefined, undefined, undefined, 7]);
  });

  test("refuses a regular note, a missing note, and a note that's already pinned", async ({ page }) => {
    expect((await pin(page, { name: "Milk", noteId: 2 })).status()).toBe(400);
    expect((await pin(page, { name: "Nothing", noteId: 999 })).status()).toBe(400);
    expect((await pin(page, { name: "Holiday", noteId: 7 })).status()).toBe(201);
    const again = await pin(page, { name: "Holiday again", noteId: 7 });
    expect(again.status()).toBe(400);
    expect(((await again.json()) as { error: string }).error).toContain("already pinned");
  });

  test("a pinned tab can't be turned into a tag tab or the other way round, and can't take notes", async ({ page }) => {
    const tab = (await (await pin(page, { name: "Holiday", noteId: 7 })).json()) as { id: number };
    const toTags = await page.request.put(`/api/tabs/${tab.id}`, { data: { name: "Holiday", categories: [{ categoryId: 1, tagIds: [1] }] } });
    expect(toTags.status()).toBe(400);
    const toNote = await page.request.put("/api/tabs/1", { data: { name: "Work", categories: [], noteId: 7 } });
    expect(toNote.status()).toBe(400);
    const moved = await page.request.put("/api/notes/2/tab-move", { data: { toTabId: tab.id } });
    expect(moved.status()).toBe(400);
    // Renaming and moving it to the left strip is fine.
    const renamed = await page.request.put(`/api/tabs/${tab.id}`, { data: { name: "Trip", categories: [], noteId: 7, placement: "left" } });
    expect(renamed.status()).toBe(200);
    expect(await renamed.json()).toMatchObject({ name: "Trip", noteId: 7, placement: "left" });
  });

  test("counts towards the limit on tabs", async ({ page }) => {
    // The seed has three tabs; the limit is 40.
    for (let n = 0; n < 37; n++) {
      const made = await page.request.post("/api/tabs", { data: { name: `Tab ${n}`, categories: [{ categoryId: 1, tagIds: [1] }] } });
      expect(made.status()).toBe(201);
    }
    const full = await pin(page, { name: "Holiday", noteId: 7 });
    expect(full.status()).toBe(400);
    expect(((await full.json()) as { error: string }).error).toContain("at most 40 tabs");
  });
});

test.describe("on the notes page", () => {
  test("pinning from Settings adds a tab that opens the note's editor with no Finish button, below the tab bar", async ({ page }) => {
    await openNotes(page);
    await pinFromSettings(page, "Holiday plans");
    await page.getByRole("link", { name: "← Notes" }).click();
    await expect(topTabs(page)).toHaveText(["All", "Work", "Home", "On hold", "Holiday plans"]);

    await selectTab(page, "Holiday plans");
    await expect(editor(page)).toBeVisible();
    await expect(editor(page).getByRole("textbox", { name: "Details" })).toHaveValue("Flights\nHotel");
    await expect(editor(page).getByRole("button", { name: "Finish" })).toHaveCount(0);
    // Ctrl+Enter doesn't close it.
    await editor(page).getByRole("textbox", { name: "Details" }).press("Control+Enter");
    await expect(editor(page)).toBeVisible();

    // The tab bar isn't covered: the editor starts below it, and the tabs still work.
    const tabBar = (await page.getByRole("tablist", { name: "Tabs", exact: true }).boundingBox())!;
    const box = (await editor(page).boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(tabBar.y + tabBar.height - 1);
    await expect(topTabs(page).filter({ hasText: "Holiday plans" })).toHaveAttribute("aria-selected", "true");
    // The add area is still there.
    await expect(page.locator(".new-note")).toBeVisible();
  });

  test("it stays open until another tab is chosen, which saves what was typed", async ({ page }) => {
    expect((await pin(page, { name: "Holiday plans", noteId: 7 })).status()).toBe(201);
    await openNotes(page);
    await selectTab(page, "Holiday plans");
    const details = editor(page).getByRole("textbox", { name: "Details" });
    await details.click();
    await details.press("Control+End");
    await details.pressSequentially("\nPassports");
    await page.waitForTimeout(500);
    await expect(editor(page)).toBeVisible();

    await selectTab(page, "Work");
    await expect(editor(page)).toHaveCount(0);
    await expect(page.locator(".note-list li[data-note-id]").first()).toBeVisible();
    await expect
      .poll(async () => {
        const data = (await (await page.request.get("/api/notes")).json()) as { notes: { id: number; detailsText?: string }[] };
        return data.notes.find((note) => note.id === 7)?.detailsText;
      })
      .toBe("Flights\nHotel\nPassports");
  });

  test("a note pinned to the left strip opens in the same place, and Settings can be reached without finishing", async ({ page }) => {
    expect((await pin(page, { name: "Holiday plans", noteId: 7, placement: "left" })).status()).toBe(201);
    await openNotes(page);
    const strip = page.getByRole("tablist", { name: "Left tabs" });
    await strip.getByRole("tab", { name: "Holiday plans" }).click();
    await expect(editor(page)).toBeVisible();
    // Beside the left strip, not over it.
    const stripBox = (await strip.boundingBox())!;
    expect((await editor(page).boundingBox())!.x).toBeGreaterThanOrEqual(stripBox.x + stripBox.width - 1);

    await page.getByRole("link", { name: "Settings" }).click();
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    // The row says what it pins.
    await expect(tabsSection(page).getByRole("link", { name: /Holiday plans.*Long-form note: Holiday plans/ })).toBeVisible();
  });

  test("a pinned note that has gone says so, and its tab can be removed", async ({ page }) => {
    const tab = (await (await pin(page, { name: "Holiday plans", noteId: 7 })).json()) as { id: number };
    expect((await page.request.delete("/api/notes/7")).status()).toBeLessThan(300);
    await openNotes(page);
    await selectTab(page, "Holiday plans");
    await expect(page.getByText("This note is no longer available.")).toBeVisible();
    await expect(editor(page)).toHaveCount(0);

    await page.getByRole("link", { name: "Settings" }).click();
    await expect(tabsSection(page).getByText("Note no longer available")).toBeVisible();
    expect((await page.request.delete(`/api/tabs/${tab.id}`)).status()).toBe(200);
  });
});

test.describe("side by side", () => {
  test("a column on a pinned note shows its editor under the column's tab dropdown", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    expect((await pin(page, { name: "Holiday plans", noteId: 7 })).status()).toBe(201);
    await openNotes(page);
    await page.getByRole("tablist", { name: "Tabs", exact: true }).locator(".tab-more-button").click();
    await page.getByRole("menuitem", { name: "Side by side" }).click();
    await expect(page.locator(".side-column")).toHaveCount(2);

    const second = page.getByRole("region", { name: /^Column 2: / });
    await second.getByRole("button", { name: /^Tab: / }).click();
    await page.getByRole("menu", { name: "Tabs" }).getByRole("menuitemradio", { name: "Holiday plans", exact: true }).click();
    await expect(second.getByRole("button", { name: /^Tab: Holiday plans/ })).toBeVisible();
    await expect(second.getByRole("dialog", { name: "Long-form note" })).toBeVisible();
    await expect(second.getByRole("button", { name: "Finish" })).toHaveCount(0);
    // The dropdown isn't covered: the editor starts below the column's header.
    const header = (await second.locator(".side-column-header").boundingBox())!;
    const box = (await second.getByRole("dialog", { name: "Long-form note" }).boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
  });
});
