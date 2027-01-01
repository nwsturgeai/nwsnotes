import type { Page } from "@playwright/test";
import { expect, openNotes, openSettings, test } from "./fixtures";

/** Settings → Templates: the Manage Templates page. */
async function openTemplates(page: Page) {
  await openSettings(page);
  await page.getByRole("link", { name: "Templates", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Manage Templates", level: 1 })).toBeVisible();
}

/** Makes a template through the API. */
async function addTemplate(page: Page, name: string, body: string) {
  const response = await page.request.post("/api/templates", { data: { name, body } });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as { id: number; name: string; body: string };
}

const templateRows = (page: Page) => page.locator(".templates-list > li");

test.beforeEach(async ({ page }) => {
  await openNotes(page);
});

test("Settings has a Templates section just above App version, leading to Manage Templates", async ({ page }) => {
  await openSettings(page);
  const headings = await page.locator(".settings-page h2").allTextContents();
  expect(headings[headings.indexOf("App version") - 1]).toBe("Templates");
  await page.getByRole("link", { name: "Templates", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/templates$/);
  await expect(page.getByRole("heading", { name: "Manage Templates", level: 1 })).toBeVisible();
  await expect(page.getByText("No templates yet.")).toBeVisible();
  await page.getByRole("link", { name: "← Settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
});

test("a template can be created, changed and deleted", async ({ page }) => {
  await openTemplates(page);
  await page.getByRole("link", { name: "New template" }).click();
  await expect(page.getByRole("heading", { name: "New template", level: 1 })).toBeVisible();
  await page.getByLabel("Name").fill("Weekly review");
  await page.getByLabel("Text").fill("Wins\n\nWorries\n\n");
  // Blank lines at the end don't count.
  await expect(page.locator(".template-counts")).toHaveText("3 of 50 lines · 13 of 10,000 characters");
  await page.getByRole("button", { name: "Save" }).click();

  await expect(page.getByRole("heading", { name: "Manage Templates", level: 1 })).toBeVisible();
  await expect(templateRows(page)).toHaveText([/Weekly review\s*3 lines/]);

  // Changing it: the name is shown, but can't be changed.
  await templateRows(page).getByRole("link").click();
  await expect(page.getByRole("heading", { name: "Edit template", level: 1 })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveCount(0);
  await expect(page.locator(".template-name")).toHaveText("Weekly review");
  await expect(page.getByLabel("Text")).toHaveValue("Wins\n\nWorries");
  await page.getByLabel("Text").fill("Wins\nWorries\nNext week");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(templateRows(page)).toHaveText([/Weekly review\s*3 lines/]);
  const saved = (await (await page.request.get("/api/notes")).json()) as { templates: { name: string; body: string }[] };
  expect(saved.templates).toEqual([{ id: 1, name: "Weekly review", body: "Wins\nWorries\nNext week" }]);

  // Deleting it asks first.
  await templateRows(page).getByRole("link").click();
  await page.getByRole("button", { name: "Delete" }).click();
  const dialog = page.locator("dialog.confirm-dialog");
  await expect(dialog).toContainText('Delete the template "Weekly review"? Notes that already have it keep their copy.');
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("heading", { name: "Edit template", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Delete" }).click();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("heading", { name: "Manage Templates", level: 1 })).toBeVisible();
  await expect(page.getByText("No templates yet.")).toBeVisible();
});

test("the list is in alphabetical order, ignoring capitals", async ({ page }) => {
  await addTemplate(page, "meeting", "Agenda");
  await addTemplate(page, "Car check", "Oil\nTyres");
  await addTemplate(page, "Bills", "Gas");
  await openTemplates(page);
  await expect(templateRows(page).locator(".category-name")).toHaveText(["Bills", "Car check", "meeting"]);
  await expect(templateRows(page).locator(".category-tags")).toHaveText(["1 line", "2 lines", "1 line"]);
});

test("the page says what's wrong with a name or text, and saves nothing", async ({ page }) => {
  await addTemplate(page, "Weekly review", "Wins");
  await openTemplates(page);
  await page.getByRole("link", { name: "New template" }).click();
  const name = page.getByLabel("Name");
  const text = page.getByLabel("Text");
  const error = page.locator(".save-error");
  const save = page.getByRole("button", { name: "Save" });

  await text.fill("Something");
  await save.click();
  await expect(error).toHaveText("The template needs a name.");
  await name.fill("PICK");
  await save.click();
  await expect(error).toHaveText('A template can\'t be called "pick".');
  await name.fill("weekly Review");
  await save.click();
  await expect(error).toHaveText('There\'s already a template called "weekly Review".');
  await name.fill("Plan-B");
  await save.click();
  await expect(error).toHaveText("The template name can only have letters, numbers and spaces.");
  // At most 20 characters can be typed.
  await name.fill("A name that is far too long");
  await expect(name).toHaveValue("A name that is far t");

  await name.fill("Plan B");
  await text.fill("Takes ~5 minutes");
  await save.click();
  await expect(error).toHaveText('The template\'s text can\'t have a "~" in it.');
  await text.fill("<Template Other>");
  await save.click();
  await expect(error).toHaveText('The template\'s text can\'t have "<Template" in it.');
  await text.fill("   ");
  await save.click();
  await expect(error).toHaveText("The template needs some text.");
  await text.fill(Array.from({ length: 51 }, (_, i) => `Line ${i + 1}`).join("\n"));
  await expect(page.locator(".template-counts")).toContainText("51 of 50 lines");
  await save.click();
  await expect(error).toHaveText("The template's text can have at most 50 lines (it has 51).");

  const saved = (await (await page.request.get("/api/notes")).json()) as { templates: { name: string }[] };
  expect(saved.templates.map((template) => template.name)).toEqual(["Weekly review"]);
});

test("the server checks the rules too: at most 20 templates, and no renaming", async ({ page }) => {
  for (let i = 1; i <= 20; i++) await addTemplate(page, `Template ${i}`, `Text ${i}`);
  const refused = await page.request.post("/api/templates", { data: { name: "One more", body: "x" } });
  expect(refused.status()).toBe(400);
  expect(((await refused.json()) as { error: string }).error).toBe("You can have up to 20 templates.");

  const renamed = await page.request.put("/api/templates/1", { data: { name: "New name", body: "x" } });
  expect(renamed.status()).toBe(400);
  expect(((await renamed.json()) as { error: string }).error).toBe("A template can't be renamed. Create a new template, then delete this one.");
  expect((await page.request.put("/api/templates/99", { data: { body: "x" } })).status()).toBe(404);
  expect((await page.request.delete("/api/templates/99")).status()).toBe(404);

  // At 20, the page doesn't offer another.
  await openTemplates(page);
  await expect(page.getByRole("button", { name: "New template" })).toBeDisabled();
  await expect(page.getByText("You can have up to 20 templates.")).toBeVisible();
});

test("leaving a template with unsaved changes asks first", async ({ page }) => {
  await addTemplate(page, "Weekly review", "Wins");
  await openTemplates(page);
  await templateRows(page).getByRole("link").click();
  await page.getByLabel("Text").fill("Wins\nWorries");

  // Staying keeps the changes.
  page.once("dialog", (dialog) => {
    expect(dialog.message()).toBe("Leave without saving your changes to this template?");
    void dialog.dismiss();
  });
  await page.getByRole("link", { name: "← Templates" }).click();
  await expect(page.getByLabel("Text")).toHaveValue("Wins\nWorries");

  // Leaving drops them.
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("link", { name: "← Templates" }).click();
  await expect(page.getByRole("heading", { name: "Manage Templates", level: 1 })).toBeVisible();
  const saved = (await (await page.request.get("/api/notes")).json()) as { templates: { body: string }[] };
  expect(saved.templates[0]!.body).toBe("Wins");

  // Without changes, it doesn't ask.
  await templateRows(page).getByRole("link").click();
  await page.getByRole("link", { name: "← Templates" }).click();
  await expect(page.getByRole("heading", { name: "Manage Templates", level: 1 })).toBeVisible();
});

test("template changes are in the History, and going back undoes them", async ({ page }) => {
  await addTemplate(page, "Weekly review", "Wins");
  expect((await page.request.put("/api/templates/1", { data: { body: "Wins\nWorries" } })).ok()).toBe(true);
  await addTemplate(page, "Car check", "Oil");
  expect((await page.request.delete("/api/templates/2")).ok()).toBe(true);

  await openSettings(page);
  await page.getByRole("link", { name: "History", exact: true }).click();
  await expect(page.locator(".history-list > li .history-summary")).toHaveText([
    'Deleted template "Car check"',
    'Added template "Car check"',
    'Changed template "Weekly review"',
    'Added template "Weekly review"',
    "Imported the test data",
  ]);

  // Back to just after the first template was added: the change and the other template are undone.
  await page.locator(".history-list > li").filter({ hasText: 'Added template "Weekly review"' }).getByRole("button", { name: "Go back to here" }).click();
  await page.locator("dialog.confirm-dialog").getByRole("button", { name: "Go back" }).click();
  await expect(page.getByRole("status")).toContainText("3 changes undone.");
  const data = (await (await page.request.get("/api/notes")).json()) as { templates: unknown[] };
  expect(data.templates).toEqual([{ id: 1, name: "Weekly review", body: "Wins" }]);
});

test("templates are kept in the database, in backups, and sent to other pages as changes", async ({ page }) => {
  const notes = await page.request.get("/api/notes");
  const cursor = notes.headers()["x-notes-cursor"]!;
  await addTemplate(page, "Weekly review", "Wins\nWorries");

  // Another page asking for what changed is sent the templates.
  const changes = (await (await page.request.get(`/api/notes/changes?since=${encodeURIComponent(cursor)}`)).json()) as { templates?: unknown };
  expect(changes.templates).toEqual([{ id: 1, name: "Weekly review", body: "Wins\nWorries" }]);

  // A restart loads them from the database.
  expect((await page.request.post("/api/test/reload")).ok()).toBe(true);
  const data = (await (await page.request.get("/api/notes")).json()) as { templates: unknown };
  expect(data.templates).toEqual([{ id: 1, name: "Weekly review", body: "Wins\nWorries" }]);

  // The backup file has them.
  const file = (await (await page.request.get("/api/notes/download")).json()) as { version: number; templates: unknown };
  expect(file.version).toBe(9);
  expect(file.templates).toEqual([{ id: 1, name: "Weekly review", body: "Wins\nWorries" }]);
});
