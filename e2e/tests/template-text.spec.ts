import type { APIRequestContext, Browser, Page } from "@playwright/test";
import { accountButton, editorMenuItem, expect, logIn, openNotes, shareTag, test } from "./fixtures";

/** Template text in a long note's details (see "Template text in a note" in Specs/templates.md). */

const editor = (page: Page) => page.getByRole("dialog", { name: "Long note" });
const details = (page: Page) => editor(page).getByRole("textbox", { name: "Details" });
const display = (page: Page) => editor(page).locator(".lf-text-display");

const NOTE = ["Intro", "<Template Car check>", "[ ] Oil~", "Tyres~ all fine", "my own line", "<End Template>", "Outro"].join("\n");

/** Makes a long note with these details and opens it in the editor. */
async function openNote(page: Page, detailsText: string, title = "Car") {
  const response = await page.request.post("/api/notes", { data: { titleText: title, tagIds: [], detailsText } });
  expect(response.ok(), await response.text()).toBe(true);
  const { id } = (await response.json()) as { id: number };
  await openNotes(page, `/?note=${id}`);
  await expect(details(page)).toHaveValue(detailsText);
  await expect(details(page)).toBeEditable();
}

/** Puts the cursor (or a selection) in the details at these offsets. */
async function select(page: Page, from: number, to = from) {
  await details(page).evaluate((box: HTMLTextAreaElement, [start, end]) => {
    box.focus();
    box.setSelectionRange(start!, end!);
  }, [from, to]);
}

/** Where `piece` starts in the details now, plus `plus`. */
async function offsetOf(page: Page, piece: string, plus = 0) {
  const value = await details(page).inputValue();
  expect(value).toContain(piece);
  return value.indexOf(piece) + plus;
}

async function savedDetails(page: Page, title = "Car") {
  const data = (await (await page.request.get("/api/notes")).json()) as { notes: { titleText?: string; detailsText?: string }[] };
  return data.notes.find((note) => note.titleText === title)?.detailsText;
}

test.beforeEach(async ({ page }) => {
  await openNotes(page);
});

test("template text is drawn dark blue on light blue, and the person's own text isn't", async ({ page }) => {
  await openNote(page, NOTE);
  const blue = display(page).locator(".fmt-template");
  await expect(blue.first()).toHaveText("<Template Car check>");
  await expect(blue.first()).toHaveCSS("color", "rgb(26, 58, 138)");
  await expect(blue.first()).toHaveCSS("background-color", "rgb(230, 239, 255)");
  const texts = await blue.allTextContents();
  expect(texts.join("|")).toBe("<Template Car check>|[ ]| Oil|~|Tyres|~|<End Template>");
  // The tickbox in template text is still drawn as one.
  await expect(display(page).locator(".fmt-tickbox.fmt-template")).toHaveCount(1);
  for (const own of ["Intro", " all fine", "my own line", "Outro"]) await expect(display(page)).toContainText(own);
  await expect(blue.filter({ hasText: "all fine" })).toHaveCount(0);
  await expect(blue.filter({ hasText: "my own line" })).toHaveCount(0);
});

test("lines that only look like a template aren't blue", async ({ page }) => {
  await openNote(page, "<Template pick>\nx~\n<End Template>\n<Template A>\nunfinished~");
  await expect(display(page).locator(".fmt-template")).toHaveCount(0);
});

test("template text can't be changed by typing", async ({ page }) => {
  await openNote(page, NOTE);
  // Typing inside it, or at its very start.
  await select(page, await offsetOf(page, "Oil", 1));
  await page.keyboard.type("xyz");
  await select(page, await offsetOf(page, "Tyres"));
  await page.keyboard.type("A");
  await select(page, await offsetOf(page, "check>", 2));
  await page.keyboard.type("B");
  // Backspace just after a "~", and Delete before one.
  await select(page, await offsetOf(page, "Oil~", 4));
  await page.keyboard.press("Backspace");
  await select(page, await offsetOf(page, "Oil~", 3));
  await page.keyboard.press("Delete");
  // Backspace at the start of a template line or marker line would join it to the line before.
  await select(page, await offsetOf(page, "Tyres"));
  await page.keyboard.press("Backspace");
  await select(page, await offsetOf(page, "<End"));
  await page.keyboard.press("Backspace");
  await select(page, await offsetOf(page, "Outro"));
  await page.keyboard.press("Backspace");
  // Typing at the end of a marker line.
  await select(page, await offsetOf(page, "<End Template>", 14));
  await page.keyboard.type("C");
  // A selection reaching into template text can't be typed over or deleted.
  await select(page, await offsetOf(page, "Intro", 2), await offsetOf(page, "<Template", 4));
  await page.keyboard.press("Delete");
  await page.keyboard.type("D");
  await expect(details(page)).toHaveValue(NOTE);
});

test("the person can type after a ~, on their own lines, and add lines with Enter", async ({ page }) => {
  await openNote(page, NOTE);
  await select(page, await offsetOf(page, "Oil~", 4));
  await page.keyboard.type(" done");
  await select(page, await offsetOf(page, "my own line", 11));
  await page.keyboard.type(" here");
  // Enter at the end of a template line, the start of one, and the end of the first marker line.
  await select(page, await offsetOf(page, "Tyres~ all fine", 15));
  await page.keyboard.press("Enter");
  await page.keyboard.type("Wipers");
  await select(page, await offsetOf(page, "[ ] Oil"));
  await page.keyboard.press("Enter");
  await select(page, await offsetOf(page, "check>", 6));
  await page.keyboard.press("Enter");
  await page.keyboard.type("Checked on Monday");
  const expected = ["Intro", "<Template Car check>", "Checked on Monday", "", "[ ] Oil~ done", "Tyres~ all fine", "Wipers", "my own line here", "<End Template>", "Outro"].join("\n");
  await expect(details(page)).toHaveValue(expected);
  // The new lines are the person's own, so not blue.
  await expect(display(page).locator(".fmt-template").filter({ hasText: /Wipers|Monday|done/ })).toHaveCount(0);
  await editor(page).getByRole("button", { name: "Finish" }).click();
  await expect(editor(page)).toBeHidden();
  await expect.poll(() => savedDetails(page)).toBe(expected);
});

test('"~" can\'t be typed inside a template, and is left out of text put in there', async ({ page }) => {
  await openNote(page, NOTE);
  await select(page, await offsetOf(page, "my own line", 11));
  await page.keyboard.type("~");
  await expect(details(page)).toHaveValue(NOTE);
  await page.keyboard.insertText(" about ~5 minutes");
  await expect(details(page)).toHaveValue(NOTE.replace("my own line", "my own line about 5 minutes"));
  // Outside a template, "~" is ordinary text.
  await select(page, await offsetOf(page, "Outro", 5));
  await page.keyboard.type(" ~ok");
  await expect(details(page)).toHaveValue(NOTE.replace("my own line", "my own line about 5 minutes").replace("Outro", "Outro ~ok"));
});

test("a selection covering a whole template can delete it, and Undo puts it back", async ({ page }) => {
  await openNote(page, NOTE);
  await select(page, await offsetOf(page, "<Template"), await offsetOf(page, "<End Template>", 15));
  await page.keyboard.press("Delete");
  await expect(details(page)).toHaveValue("Intro\nOutro");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(details(page)).toHaveValue(NOTE);
  // Cutting a whole template, with text around it, works too.
  await select(page, await offsetOf(page, "Intro", 2), await offsetOf(page, "Outro", 2));
  await page.keyboard.press("ControlOrMeta+x");
  await expect(details(page)).toHaveValue("Intro");
});

test("tickboxes in template text can be ticked", async ({ page }) => {
  await openNote(page, NOTE);
  await editor(page).locator(".fmt-tickbox-target").click();
  await expect(display(page).locator(".fmt-tickbox.ticked")).toHaveCount(1);
  await expect(details(page)).not.toHaveValue(NOTE);
  // Still template text, and still locked.
  await expect(display(page).locator(".fmt-tickbox.ticked.fmt-template")).toHaveCount(1);
  const value = await details(page).inputValue();
  await select(page, value.indexOf("Oil"));
  await page.keyboard.type("x");
  await expect(details(page)).toHaveValue(value);
  await editor(page).getByRole("button", { name: "Finish" }).click();
  await expect.poll(() => savedDetails(page)).toBe(NOTE.replace("[ ] Oil~", "[x] Oil~"));
});

test("Print shows template text in blue", async ({ page }) => {
  await openNote(page, NOTE);
  await page.evaluate(() => {
    window.print = () => undefined;
  });
  await (await editorMenuItem(editor(page), "Print")).click();
  await page.emulateMedia({ media: "print" });
  const view = page.getByTestId("print-view");
  await expect(view.locator(".fmt-template").first()).toHaveText("<Template Car check>");
  await expect(view.locator(".fmt-template").first()).toHaveCSS("color", "rgb(26, 58, 138)");
  await expect(view.locator(".fmt-template").filter({ hasText: "Tyres" })).toHaveCount(1);
});

test("deleting a word can't take template text", async ({ page }) => {
  await openNote(page, NOTE);
  await select(page, await offsetOf(page, "Oil~", 4));
  await page.keyboard.press("Control+Backspace");
  await select(page, await offsetOf(page, "Tyres"));
  await page.keyboard.press("Control+Backspace");
  await expect(details(page)).toHaveValue(NOTE);
  // The person's own words still can be.
  await select(page, await offsetOf(page, "all fine", 8));
  await page.keyboard.press("Control+Backspace");
  await expect(details(page)).toHaveValue(NOTE.replace("all fine", "all "));
});

test("a phone keyboard's word typed into template text is taken back once it's finished", async ({ page }) => {
  // A keyboard composing a word, driven through Chromium's DevTools protocol.
  await openNote(page, NOTE);
  const cdp = await page.context().newCDPSession(page);
  // Into template text: put back when the keyboard finishes the word.
  await select(page, await offsetOf(page, "Oil", 1));
  await cdp.send("Input.imeSetComposition", { text: "ab", selectionStart: 2, selectionEnd: 2 });
  await cdp.send("Input.insertText", { text: "ab" });
  await expect(details(page)).toHaveValue(NOTE);
  // After a "~": kept.
  await select(page, await offsetOf(page, "Oil~", 4));
  await cdp.send("Input.imeSetComposition", { text: "ok", selectionStart: 2, selectionEnd: 2 });
  await cdp.send("Input.insertText", { text: "ok" });
  await expect(details(page)).toHaveValue(NOTE.replace("Oil~", "Oil~ok"));
});

// ---- Inserting a template ----

const menu = (page: Page) => editor(page).getByRole("listbox", { name: "Templates" });

async function addTemplate(request: APIRequestContext, name: string, body: string) {
  const response = await request.post("/api/templates", { data: { name, body } });
  expect(response.status(), await response.text()).toBe(201);
}

/** Puts the cursor at the end of the details. */
async function toEnd(page: Page) {
  const length = (await details(page).inputValue()).length;
  await select(page, length);
}

test.describe("inserting", () => {
  test.beforeEach(async ({ page }) => {
    await addTemplate(page.request, "Weekly review", "Wins\n[ ] Plan next week");
    await addTemplate(page.request, "Car check", "Oil\nTyres");
  });

  test('typing "<Template " lists the templates; choosing one puts it in, and one Undo takes it out', async ({ page }) => {
    await openNote(page, "Intro\n");
    await toEnd(page);
    await page.keyboard.type("<template ");
    await expect(menu(page)).toBeVisible();
    await expect(menu(page).getByRole("option")).toHaveText(["Car check", "Weekly review"]);
    await menu(page).getByRole("option", { name: "Weekly review" }).click();
    await expect(menu(page)).toBeHidden();
    const inserted = "Intro\n<Template Weekly review>\nWins~\n[ ] Plan next week~\n<End Template>\n";
    await expect(details(page)).toHaveValue(inserted);
    // The cursor is on the line below "<End Template>", and the template text is blue and locked.
    await expect(details(page)).toBeFocused();
    expect(await details(page).evaluate((box: HTMLTextAreaElement) => box.selectionStart)).toBe(inserted.length);
    await expect(display(page).locator(".fmt-template").first()).toHaveText("<Template Weekly review>");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(details(page)).toHaveValue("Intro\n<template ");
    await expect(menu(page)).toBeHidden();
  });

  test("Up, Down and Enter choose from the list", async ({ page }) => {
    await openNote(page, "");
    await select(page, 0);
    await page.keyboard.type("<Template ");
    await expect(menu(page).getByRole("option", { name: "Car check" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await expect(menu(page).getByRole("option", { name: "Weekly review" })).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expect(details(page)).toHaveValue("<Template Car check>\nOil~\nTyres~\n<End Template>\n");
  });

  test('Escape or clicking away leaves "<Template pick>", and "pick" opens the list again', async ({ page }) => {
    await openNote(page, "Intro\n");
    await toEnd(page);
    await page.keyboard.type("<Template ");
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu(page)).toBeHidden();
    await expect(details(page)).toHaveValue("Intro\n<Template pick>");
    // The editor is still open: Escape only closed the list.
    await expect(editor(page)).toBeVisible();
    await expect(display(page).locator(".fmt-pick")).toHaveText("pick");

    await editor(page).locator(".fmt-pick-target").click();
    await expect(menu(page)).toBeVisible();
    // Clicking away closes it again, leaving the line as it was.
    await page.mouse.click(1, 1);
    await expect(menu(page)).toBeHidden();
    await expect(details(page)).toHaveValue("Intro\n<Template pick>");

    await editor(page).locator(".fmt-pick-target").click();
    await menu(page).getByRole("option", { name: "Car check" }).click();
    await expect(details(page)).toHaveValue("Intro\n<Template Car check>\nOil~\nTyres~\n<End Template>\n");
    await expect(editor(page).locator(".fmt-pick-target")).toHaveCount(0);
  });

  test("clicking in the text box closes the list as pick, and other typing does too", async ({ page }) => {
    await openNote(page, "Intro\n");
    await toEnd(page);
    await page.keyboard.type("<Template ");
    await details(page).click({ position: { x: 5, y: 5 } });
    await expect(menu(page)).toBeHidden();
    await expect(details(page)).toHaveValue("Intro\n<Template pick>");
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("<Template x");
    await expect(menu(page)).toBeHidden();
    await expect(details(page)).toHaveValue("Intro\n<Template pick>\n<Template pick>");
  });

  test("Backspace takes back the space without leaving pick", async ({ page }) => {
    await openNote(page, "");
    await select(page, 0);
    await page.keyboard.type("<Template ");
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press("Backspace");
    await expect(menu(page)).toBeHidden();
    await expect(details(page)).toHaveValue("<Template");
  });

  test("the list opens only for a line that is just \"<Template \", typed", async ({ page }) => {
    await openNote(page, "Intro\n");
    await toEnd(page);
    // Something before it on the line, or spaces.
    await page.keyboard.type("Note <Template ");
    await page.keyboard.press("Enter");
    await page.keyboard.type("  <Template ");
    await page.keyboard.press("Enter");
    // Text after it on the line.
    await page.keyboard.type("Later");
    await page.keyboard.press("Home");
    await page.keyboard.type("<Template ");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    // Pasted rather than typed.
    await page.keyboard.insertText("<Template ");
    await expect(menu(page)).toHaveCount(0);
    await expect(details(page)).toHaveValue("Intro\nNote <Template \n  <Template \n<Template Later\n<Template ");
  });

  test("on a phone, the list opens once the keyboard has finished the word", async ({ page }) => {
    await openNote(page, "");
    await select(page, 0);
    await page.keyboard.type("<");
    // A keyboard composing "Template " and finishing it, driven through Chromium's DevTools protocol.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.imeSetComposition", { text: "Template", selectionStart: 8, selectionEnd: 8 });
    await expect(menu(page)).toHaveCount(0);
    await cdp.send("Input.imeSetComposition", { text: "Template ", selectionStart: 9, selectionEnd: 9 });
    await cdp.send("Input.insertText", { text: "Template " });
    await expect(details(page)).toHaveValue("<Template ");
    await expect(menu(page)).toBeVisible();
  });

  test("not inside a template", async ({ page }) => {
    await openNote(page, NOTE);
    await select(page, await offsetOf(page, "my own line", 11));
    await page.keyboard.press("Enter");
    await page.keyboard.type("<Template ");
    await expect(menu(page)).toHaveCount(0);
  });
});

test("with no templates, typing \"<Template \" does nothing", async ({ page }) => {
  await openNote(page, "");
  await select(page, 0);
  await page.keyboard.type("<Template ");
  await expect(menu(page)).toHaveCount(0);
  await expect(details(page)).toHaveValue("<Template ");
});

/** The admin adds a user, who logs in on a new device: their notes page. */
async function newUserPage(admin: APIRequestContext, browser: Browser, displayName: string, loginName: string): Promise<Page> {
  const made = await admin.post("/api/users", { data: { displayName, loginName } });
  expect(made.status()).toBe(201);
  const { password } = (await made.json()) as { password: string };
  const use = test.info().project.use;
  const context = await browser.newContext({
    baseURL: use.baseURL,
    viewport: use.viewport,
    hasTouch: use.hasTouch,
    isMobile: use.isMobile,
    userAgent: use.userAgent,
    timezoneId: use.timezoneId,
    locale: use.locale,
    serviceWorkers: "block",
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await page.goto("/");
  await logIn(page, loginName, password);
  await expect(accountButton(page)).toBeVisible();
  return page;
}

test("templates can't be put into a note shared with you, but the owner's blocks show blue and locked", async ({ page, browser }) => {
  const sam = await newUserPage(page.request, browser, "Sam Smith", "sam@example.com");
  await addTemplate(sam.request, "Sams template", "Hello");
  // "Buy milk" (note 2) has Shopping (tag 4): it becomes a long note with a template in it, shared with Sam to edit.
  const all = (await (await page.request.get("/api/notes")).json()) as { notes: { id: number; tagIds: number[] }[] };
  const tagIds = all.notes.find((note) => note.id === 2)!.tagIds;
  const saved = await page.request.put("/api/notes/2", { data: { titleText: "Buy milk", tagIds, detailsText: NOTE } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await shareTag(page.request, 4, [{ loginName: "sam@example.com", permission: "edit" }]);

  await openNotes(sam, "/?note=2");
  await expect(details(sam)).toHaveValue(NOTE);
  await expect(details(sam)).toBeEditable();
  await expect(display(sam).locator(".fmt-template").first()).toHaveText("<Template Car check>");
  await select(sam, NOTE.length);
  await sam.keyboard.press("Enter");
  await sam.keyboard.type("<Template ");
  await expect(menu(sam)).toHaveCount(0);
  await expect(details(sam)).toHaveValue(`${NOTE}\n<Template `);
  await sam.context().close();
});
