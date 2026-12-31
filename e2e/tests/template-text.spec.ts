import type { Page } from "@playwright/test";
import { editorMenuItem, expect, openNotes, test } from "./fixtures";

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
