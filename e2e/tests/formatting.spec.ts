import type { Page } from "@playwright/test";
import { addArea, expect, noteRow, noteTitles, openNotes, test } from "./fixtures";

async function addNote(page: Page, title: string) {
  const box = page.getByRole("textbox", { name: "New note" });
  await box.fill(title);
  await box.press("Enter");
  await expect(box).toHaveValue("");
}

test.beforeEach(async ({ page }) => {
  await openNotes(page);
});

test("*bold*, _underline_ and /italic/ are shown formatted, without their markers", async ({ page }) => {
  await addNote(page, "Make *this* _that_ and /other/ *_both_*");
  const row = noteRow(page, "Make this that and other both");
  await expect(row).toBeVisible();
  await expect.poll(async () => (await noteTitles(page)).at(-1)).toBe("Make this that and other both");
  await expect(row.locator(".fmt-bold").first()).toHaveText("this");
  await expect(row.locator(".fmt-underline").first()).toHaveText("that");
  await expect(row.locator(".fmt-italic")).toHaveText("other");
  await expect(row.locator(".fmt-bold.fmt-underline")).toHaveText("both");
  // In the list, bold is the font's real bold, and italic is slanted.
  await expect(row.locator(".fmt-bold").first()).toHaveCSS("font-weight", "700");
  await expect(row.locator(".fmt-italic")).toHaveCSS("font-style", /italic|oblique/);

  // Editing shows the note as it was typed, markers included.
  await row.getByRole("button", { name: "Edit note" }).click();
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("Make *this* _that_ and /other/ *_both_*");
});

test("-strikethrough- and #highlight# are shown formatted, without their markers", async ({ page }) => {
  await addNote(page, "Buy -milk- and #eggs# then #-both-#");
  const row = noteRow(page, "Buy milk and eggs then both");
  await expect(row).toBeVisible();
  await expect.poll(async () => (await noteTitles(page)).at(-1)).toBe("Buy milk and eggs then both");
  await expect(row.locator(".fmt-strikethrough").first()).toHaveText("milk");
  await expect(row.locator(".fmt-strikethrough").first()).toHaveCSS("text-decoration-line", "line-through");
  await expect(row.locator(".fmt-highlight").first()).toHaveText("eggs");
  await expect(row.locator(".fmt-highlight").first()).toHaveCSS("background-color", "rgb(255, 255, 0)");
  await expect(row.locator(".fmt-highlight.fmt-strikethrough")).toHaveText("both");
});

test("markers inside words, or without a partner, are left as typed", async ({ page }) => {
  const title = "Cats and/or dogs on 12/11/2026, snake_case_name, 2*3*4, well-known, 10 - 5, C# and *unfinished";
  await addNote(page, title);
  const row = noteRow(page, "Cats and/or dogs");
  await expect(row).toBeVisible();
  await expect.poll(async () => (await noteTitles(page)).at(-1)).toBe(title);
  await expect(row.locator(".fmt-bold, .fmt-underline, .fmt-italic, .fmt-strikethrough, .fmt-highlight")).toHaveCount(0);
});

test("tickboxes are only for long details: a title starting [ ] or [x] shows as typed", async ({ page }) => {
  await addNote(page, "[x] Not a tickbox");
  const row = noteRow(page, "[x] Not a tickbox");
  await expect(row).toBeVisible();
  await expect(row.locator(".fmt-tickbox, .fmt-ticked")).toHaveCount(0);
});

test("web addresses in a title are links that open in a new tab", async ({ page, context }) => {
  // Opened pages don't go out to the internet.
  await context.route("https://example.com/**", (route) => route.fulfill({ body: "<title>Example</title>" }));
  await addNote(page, "Read *https://example.com/a?b=1* and www.example.com/c.");
  const row = noteRow(page, "Read https://example.com/a?b=1");
  await expect(row).toBeVisible();
  const links = row.getByRole("link");
  await expect(links).toHaveCount(2);
  const first = row.getByRole("link", { name: "https://example.com/a?b=1" });
  await expect(first).toHaveAttribute("href", "https://example.com/a?b=1");
  await expect(first).toHaveAttribute("target", "_blank");
  await expect(first).toHaveAttribute("rel", "noopener noreferrer");
  // Formatting still applies to a link.
  await expect(row.locator(".fmt-bold .title-link")).toHaveCount(1);
  // "www." gets https://, and the full stop ending the sentence isn't part of the link.
  await expect(row.getByRole("link", { name: "www.example.com/c" })).toHaveAttribute("href", "https://www.example.com/c");

  const opened = context.waitForEvent("page");
  await first.click();
  const tab = await opened;
  await expect(tab).toHaveURL("https://example.com/a?b=1");
  // The app stays where it was.
  await expect(page.getByRole("textbox", { name: "New note" })).toBeVisible();
});

test("in multi-select a title's links don't open: tapping selects the note", async ({ page }) => {
  await addNote(page, "Selectable https://example.com/x");
  const row = noteRow(page, "Selectable https://example.com/x");
  await expect(row.getByRole("link")).toHaveCount(1);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Select notes to change their tags" }).click();
  await expect(row.getByRole("link")).toHaveCount(0);
  await row.getByText("https://example.com/x").click();
  await expect(row).toHaveAttribute("aria-selected", "true");
});
