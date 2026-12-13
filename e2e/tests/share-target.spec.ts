import type { Page } from "@playwright/test";
import { expect, noteRow, test } from "./fixtures";

const editor = (page: Page) => page.getByRole("dialog", { name: "Long note" });

/** The notes with this title, as the server has them. */
async function savedNotes(page: Page, title: string) {
  const response = await page.request.get("/api/notes");
  const data = (await response.json()) as { notes: { id: number; titleText?: string; detailsText?: string; tagIds: number[] }[] };
  return data.notes.filter((note) => note.titleText === title);
}

/** Opens the address Android's share sheet opens for the installed app. */
async function share(page: Page, fields: { title?: string; text?: string; url?: string }) {
  const query = new URLSearchParams(Object.entries(fields).filter((entry): entry is [string, string] => entry[1] !== undefined));
  await page.goto(`/share?${query.toString()}`);
}

test("the manifest makes the app a share target for text", async ({ page }) => {
  const response = await page.request.get("/manifest.webmanifest");
  const manifest = (await response.json()) as { share_target?: unknown };
  expect(manifest.share_target).toEqual({ action: "/share", method: "GET", params: { title: "title", text: "text", url: "url" } });
});

test("shared text becomes a new long note's details, titled with its first line, and opens in the editor", async ({ page }) => {
  await share(page, { text: "Shopping list\nmilk\nbread" });
  await expect(editor(page)).toBeVisible();
  await expect(page).toHaveURL(/\/\?note=\d+$/);
  await expect(editor(page).getByRole("textbox", { name: "Long note title" })).toHaveValue("Shopping list");
  await expect(editor(page).getByRole("textbox", { name: "Details" })).toHaveValue("Shopping list\nmilk\nbread");
  await expect(editor(page).getByRole("textbox", { name: "Details" })).toBeEnabled();
  await expect(page.getByRole("status").filter({ hasText: "The shared text was saved as a new long note." })).toBeVisible();
  await expect.poll(async () => (await savedNotes(page, "Shopping list")).length).toBe(1);
  expect((await savedNotes(page, "Shopping list"))[0]!.detailsText).toBe("Shopping list\nmilk\nbread");

  await editor(page).getByRole("button", { name: "Finish" }).click();
  await expect(editor(page)).toBeHidden();
  await expect(noteRow(page, "Shopping list")).toContainText("Long (3)");
  // Reloading doesn't make it again.
  await page.reload();
  await expect(noteRow(page, "Shopping list")).toBeVisible();
  expect(await savedNotes(page, "Shopping list")).toHaveLength(1);
});

test("a shared title is the title, and a shared link goes after the text", async ({ page }) => {
  await share(page, { title: "A good article", text: "Worth reading", url: "https://example.com/article" });
  await expect(editor(page).getByRole("textbox", { name: "Long note title" })).toHaveValue("A good article");
  await expect(editor(page).getByRole("textbox", { name: "Details" })).toHaveValue("Worth reading\nhttps://example.com/article");
});

test("sharing nothing makes no note", async ({ page }) => {
  await share(page, { text: "  " });
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(".note-list li[data-note-id]").first()).toBeVisible();
  await expect(editor(page)).toBeHidden();
});

test.describe("logged out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("the shared text is kept through logging in", async ({ page }) => {
    await share(page, { text: "Shared before logging in" });
    await page.getByLabel("Email").fill("admin@example.com");
    await page.getByLabel("Password").fill("dev");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(editor(page).getByRole("textbox", { name: "Long note title" })).toHaveValue("Shared before logging in");
    await expect.poll(async () => (await savedNotes(page, "Shared before logging in")).length).toBe(1);
  });
});
