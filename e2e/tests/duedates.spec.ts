import type { Locator, Page } from "@playwright/test";
import { addArea, expect, noteRow, openNotes, test } from "./fixtures";

const DAY_MS = 24 * 60 * 60 * 1000;

/** A day `daysAhead` from now in the tests' time zone: as the date box wants it, and as the app shows it. */
function dayFromNow(daysAhead: number) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date(Date.now() + daysAhead * DAY_MS))
    .reduce<Record<string, string>>((all, part) => ({ ...all, [part.type]: part.value }), {});
  const thisYear = new Date().getFullYear().toString();
  return {
    input: `${parts.year}-${parts.month}-${parts.day}`,
    shown: `${parts.day}/${parts.month}${parts.year === thisYear ? "" : `/${parts.year!.slice(2)}`}`,
  };
}

/** Shows the due-date pop-up's Picker tab, with the date and time boxes (it opens on the Planner tab). */
async function pickerTab(dialog: Locator) {
  await dialog.getByRole("tab", { name: "Picker" }).click();
}

/** Sets the due date of the note being added or edited (the button is in the expanded add area). */
async function setDueDate(page: Page, day: string, time: string) {
  await addArea(page).getByRole("button", { name: /^(Set|Change) due date$/ }).click();
  const dialog = page.getByRole("dialog", { name: "Due date" });
  await pickerTab(dialog);
  await dialog.getByLabel("Due date").fill(day);
  await dialog.getByLabel("Due time").fill(time);
  await dialog.getByRole("button", { name: "Set Date" }).click();
  await expect(dialog).toHaveCount(0);
}

async function addNote(page: Page, title: string) {
  const box = page.getByRole("textbox", { name: "New note" });
  await box.fill(title);
  await box.press("Enter");
  await expect(noteRow(page, title)).toBeVisible();
}

test("a note's due date is shown instead of its created date, and can be changed or cleared", async ({ page }) => {
  await openNotes(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  const due = dayFromNow(20);
  await setDueDate(page, due.input, "14:30");
  await expect(addArea(page).getByRole("button", { name: "Change due date" })).toBeVisible();
  await addNote(page, "Renew passport");
  const date = noteRow(page, "Renew passport").locator("time");
  await expect(date).toHaveText(`Due ${due.shown} 14:30`);
  // The due date doesn't carry over to the next note.
  await expect(addArea(page).getByRole("button", { name: "Set due date" })).toBeVisible();

  // Editing changes it.
  await noteRow(page, "Renew passport").getByRole("button", { name: "Edit note" }).click();
  await setDueDate(page, due.input, "09:15");
  await addArea(page).getByRole("button", { name: "Update" }).click();
  await expect(date).toHaveText(`Due ${due.shown} 09:15`);

  // Clearing it shows the created date again.
  await noteRow(page, "Renew passport").getByRole("button", { name: "Edit note" }).click();
  await addArea(page).getByRole("button", { name: "Change due date" }).click();
  await page.getByRole("dialog", { name: "Due date" }).getByRole("button", { name: "Clear Date" }).click();
  await addArea(page).getByRole("button", { name: "Update" }).click();
  await expect(date).toHaveText(/^Cr\. /);
  await page.reload();
  await expect(noteRow(page, "Renew passport").locator("time")).toHaveText(/^Cr\. /);
});

test("\"Set & Save\" sets a regular note's due date and saves it straight away, once it has a title", async ({ page }) => {
  await openNotes(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  const dialog = page.getByRole("dialog", { name: "Due date" });
  const setAndSave = dialog.getByRole("button", { name: "Set & Save" });
  const due = dayFromNow(9);

  // With no title yet, it can't be used.
  await addArea(page).getByRole("button", { name: "Set due date" }).click();
  await expect(setAndSave).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // A new note: added with its due date.
  await page.getByRole("textbox", { name: "New note" }).fill("Pay the gas bill");
  await addArea(page).getByRole("button", { name: "Set due date" }).click();
  await pickerTab(dialog);
  await dialog.getByLabel("Due date").fill(due.input);
  await dialog.getByLabel("Due time").fill("12:15");
  await setAndSave.click();
  await expect(dialog).toHaveCount(0);
  const date = noteRow(page, "Pay the gas bill").locator("time");
  await expect(date).toHaveText(`Due ${due.shown} 12:15`);
  await expect(page.getByRole("textbox", { name: "New note" })).toHaveValue("");
  await expect(addArea(page).getByRole("button", { name: "Set due date" })).toBeVisible();

  // A note being edited: updated with the new due date, and the edit finished.
  await noteRow(page, "Pay the gas bill").getByRole("button", { name: "Edit note" }).click();
  await addArea(page).getByRole("button", { name: "Change due date" }).click();
  await pickerTab(dialog);
  await dialog.getByLabel("Due time").fill("17:45");
  await setAndSave.click();
  await expect(date).toHaveText(`Due ${due.shown} 17:45`);
  await expect(addArea(page).getByRole("button", { name: "Update" })).toHaveCount(0);
  await page.reload();
  await expect(noteRow(page, "Pay the gas bill").locator("time")).toHaveText(`Due ${due.shown} 17:45`);

  // Tapping a date in the list has no "Set & Save": a note's own date saves straight away anyway...
  await noteRow(page, "Pay the gas bill").locator("time").click();
  await expect(dialog.getByRole("button", { name: "Set Date" })).toBeVisible();
  await expect(setAndSave).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  // ...and nor does the date of the note being edited.
  await noteRow(page, "Pay the gas bill").getByRole("button", { name: "Edit note" }).click();
  await noteRow(page, "Pay the gas bill").locator("time").click();
  await expect(dialog.getByRole("button", { name: "Set Date" })).toBeVisible();
  await expect(setAndSave).toHaveCount(0);
});

test("the due-date pop-up needs a date and a time", async ({ page }) => {
  await openNotes(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Set due date" }).click();
  const dialog = page.getByRole("dialog", { name: "Due date" });
  await pickerTab(dialog);
  await dialog.getByLabel("Due date").fill("");
  await expect(dialog.getByRole("button", { name: "Set Date" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(addArea(page).getByRole("button", { name: "Set due date" })).toBeVisible();
});

test("a due date still to come is in the text colour, bold in its last week, and red once it has passed", async ({ page }) => {
  await page.clock.install();
  await openNotes(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await setDueDate(page, dayFromNow(10).input, "12:00");
  await addNote(page, "Pay the tax bill");
  const date = noteRow(page, "Pay the tax bill").locator("time");
  // In the text colour (the note's title's), not the grey of a creation date.
  const textColour = await noteRow(page, "Pay the tax bill").getByText("Pay the tax bill").evaluate((e) => getComputedStyle(e).color);
  const greyColour = await noteRow(page, "Buy milk").locator("time").evaluate((e) => getComputedStyle(e).color);
  expect(textColour).not.toBe(greyColour);
  await expect(date).not.toHaveClass(/due-soon|overdue/);
  await expect(date).toHaveCSS("font-weight", "400");
  await expect(date).toHaveCSS("color", textColour);

  // Five days on, it's due within the week: bold, and still in the text colour.
  await page.clock.fastForward(5 * DAY_MS);
  await expect(date).toHaveClass(/\bdue-soon\b/);
  await expect(date).toHaveCSS("font-weight", "700");
  await expect(date).toHaveCSS("color", textColour);

  // Past the due date, it's overdue.
  await page.clock.fastForward(6 * DAY_MS);
  await expect(date).toHaveClass(/\boverdue\b/);
  await expect(date).not.toHaveCSS("color", (await noteRow(page, "Buy milk").locator("time").evaluate((e) => getComputedStyle(e).color)));
});

test("the Planner tab picks a day and the nearest quarter hour, and shows the chosen one", async ({ page }) => {
  await openNotes(page);
  const row = noteRow(page, "Buy milk");
  await row.getByText("Cr.").click();
  const dialog = page.getByRole("dialog", { name: "Due date" });
  // Today, tomorrow and the day after, by their weekdays' first three letters.
  const weekday = (ahead: number) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short" }).format(new Date(Date.now() + ahead * DAY_MS)).slice(0, 3);
  const header = (ahead: number) => `${weekday(ahead)} ${dayFromNow(ahead).input.slice(8)}/${dayFromNow(ahead).input.slice(5, 7)}`;
  const headers = dialog.locator(".due-planner-day-name");
  await expect(headers).toHaveText([header(0), header(1), header(2)]);
  // The arrows move the days one forward or one back, but not before today.
  const earlier = dialog.getByRole("button", { name: "Earlier days" });
  await expect(earlier).toBeDisabled();
  await dialog.getByRole("button", { name: "Later days" }).click();
  await expect(headers).toHaveText([header(1), header(2), header(3)]);
  await earlier.click();
  await expect(headers).toHaveText([header(0), header(1), header(2)]);
  await expect(earlier).toBeDisabled();

  // Tomorrow's column, a little below 15:30 (6:00 at the top, 21:00 at the bottom): rounds to 15:30.
  const tomorrow = dialog.getByRole("group", { name: new RegExp(`^${weekday(1)}:`) });
  const box = (await tomorrow.boundingBox())!;
  await tomorrow.click({ position: { x: box.width / 2, y: box.height * (38.3 / 60) } });
  await expect(dialog.locator(".due-planner-marker.chosen")).toHaveText(`${weekday(1)} 15:30`);
  // The Picker tab shows the same date and time.
  const due = dayFromNow(1);
  await pickerTab(dialog);
  await expect(dialog.getByLabel("Due date")).toHaveValue(due.input);
  await expect(dialog.getByLabel("Due time")).toHaveValue("15:30");
  await dialog.getByRole("button", { name: "Set Date" }).click();
  await expect(row.locator("time")).toHaveText(`Due ${due.shown} 15:30`);

  // Opening it again shows the due date on the planner.
  await row.locator("time").click();
  await expect(dialog.locator(".due-planner-marker.chosen")).toHaveText(`${weekday(1)} 15:30`);
});

test("tapping a note's date in the list sets, changes or clears its due date", async ({ page }) => {
  await openNotes(page);
  const row = noteRow(page, "Buy milk");
  const date = row.locator("time");
  await expect(date).toHaveText(/^Cr\. /);

  // A created date: tapping it (the "Cr." too) sets a due date.
  await row.getByText("Cr.").click();
  const dialog = page.getByRole("dialog", { name: "Due date" });
  // No due date yet, so nothing to clear.
  await expect(dialog.getByRole("button", { name: "Clear Date" })).toHaveCount(0);
  const due = dayFromNow(12);
  await pickerTab(dialog);
  await dialog.getByLabel("Due date").fill(due.input);
  await dialog.getByLabel("Due time").fill("10:45");
  await dialog.getByRole("button", { name: "Set Date" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(date).toHaveText(`Due ${due.shown} 10:45`);
  await page.reload();
  await expect(date).toHaveText(`Due ${due.shown} 10:45`);

  // A due date: the pop-up starts from it, and changes it.
  await date.click();
  await pickerTab(dialog);
  await expect(dialog.getByLabel("Due time")).toHaveValue("10:45");
  await dialog.getByLabel("Due time").fill("16:00");
  await dialog.getByRole("button", { name: "Set Date" }).click();
  await expect(date).toHaveText(`Due ${due.shown} 16:00`);

  // Cancel leaves it as it is.
  await date.click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(date).toHaveText(`Due ${due.shown} 16:00`);

  // Clearing it shows the created date again, and the note keeps its title and tags.
  const pillsBefore = await row.locator(".pills li").allTextContents();
  await date.click();
  await dialog.getByRole("button", { name: "Clear Date" }).click();
  await expect(date).toHaveText(/^Cr\. /);
  await page.reload();
  await expect(date).toHaveText(/^Cr\. /);
  expect(await row.locator(".pills li").allTextContents()).toEqual(pillsBefore);
});

test("\"Remind me?\" unticked gives a due date with no reminder, shown by a crossed-out bell", async ({ page }) => {
  await openNotes(page);
  const row = noteRow(page, "Buy milk");
  const date = row.locator("time");
  const dialog = page.getByRole("dialog", { name: "Due date" });
  const remind = dialog.getByRole("checkbox", { name: "Remind me?" });
  const noReminder = async () => {
    const { notes } = (await (await page.request.get("/api/notes")).json()) as { notes: { titleText?: string; noReminder?: boolean }[] };
    return notes.find((note) => note.titleText === "Buy milk")!.noReminder;
  };

  // A new due date starts with a reminder.
  await row.getByText("Cr.").click();
  await expect(remind).toBeChecked();
  const due = dayFromNow(5);
  await pickerTab(dialog);
  await dialog.getByLabel("Due date").fill(due.input);
  await dialog.getByLabel("Due time").fill("11:00");
  await remind.uncheck();
  await dialog.getByRole("button", { name: "Set Date" }).click();
  await expect(date).toHaveText(`Due ${due.shown} 11:00`);
  await expect(date.locator(".note-no-reminder")).toBeVisible();
  await expect(date).toHaveAttribute("title", / \(no reminder\)$/);
  await expect(row.getByRole("button", { name: `Due ${due.shown} 11:00 (no reminder): change due date` })).toBeVisible();
  expect(await noReminder()).toBe(true);

  // The pop-up starts as the note has it; editing the note keeps it.
  await page.reload();
  await date.click();
  await expect(remind).not.toBeChecked();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await row.getByRole("button", { name: "Edit note" }).click();
  await page.getByRole("button", { name: "Show all tags" }).click();
  await expect(addArea(page).getByRole("button", { name: "Change due date" })).toHaveAttribute("title", `Due ${due.shown} 11:00 (no reminder)`);
  await page.getByRole("textbox", { name: "Note title" }).fill("Buy oat milk");
  await addArea(page).getByRole("button", { name: "Update" }).click();
  await expect(noteRow(page, "Buy oat milk").locator(".note-no-reminder")).toBeVisible();

  // Ticked again: the reminder is back, and the bell goes.
  await noteRow(page, "Buy oat milk").locator("time").click();
  await remind.check();
  await dialog.getByRole("button", { name: "Set Date" }).click();
  await expect(noteRow(page, "Buy oat milk").locator(".note-no-reminder")).toHaveCount(0);
  await expect(noteRow(page, "Buy oat milk").locator("time")).toHaveText(`Due ${due.shown} 11:00`);

  // Turning the reminder off or on is a change of its own in the History.
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "History", exact: true }).click();
  await expect(page.locator(".history-list > li .history-summary").first()).toHaveText('Turned on the reminder for "Buy oat milk"');
});

test("\"Remind me?\" for a new note's due date starts as it was last set for a new note on this device", async ({ page }) => {
  await openNotes(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  const dialog = page.getByRole("dialog", { name: "Due date" });
  const remind = dialog.getByRole("checkbox", { name: "Remind me?" });
  const due = dayFromNow(6);
  const openForNewNote = () => addArea(page).getByRole("button", { name: /^(Set|Change) due date$/ }).click();

  // Unticked for one new note...
  await openForNewNote();
  await expect(remind).toBeChecked();
  await pickerTab(dialog);
  await dialog.getByLabel("Due date").fill(due.input);
  await remind.uncheck();
  await dialog.getByRole("button", { name: "Set Date" }).click();
  await addNote(page, "Call the garage");
  await expect(noteRow(page, "Call the garage").locator(".note-no-reminder")).toBeVisible();

  // ...it starts unticked for the next, even after a reload.
  await page.reload();
  await openForNewNote();
  await expect(remind).not.toBeChecked();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Not for a note already added: its own due date starts ticked.
  await noteRow(page, "Buy milk").getByText("Cr.").click();
  await expect(remind).toBeChecked();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Ticked again for a new note: the next one starts ticked.
  await openForNewNote();
  await remind.check();
  await dialog.getByRole("button", { name: "Set Date" }).click();
  await addNote(page, "Book the MOT");
  await expect(noteRow(page, "Book the MOT").locator(".note-no-reminder")).toHaveCount(0);
  await openForNewNote();
  await expect(remind).toBeChecked();
});

test("a Waiting note set to return when due goes back to Active when its due date is reached", async ({ page }) => {
  await openNotes(page);
  const row = noteRow(page, "Buy milk");
  const dialog = page.getByRole("dialog", { name: "Due date" });
  const returns = dialog.getByRole("checkbox", { name: "Note returns from 'Waiting' when due?" });

  // Ticked for a new due date; the icon shows only once the note is Waiting.
  await row.getByText("Cr.").click();
  await expect(returns).toBeChecked();
  const due = dayFromNow(3);
  await pickerTab(dialog);
  await dialog.getByLabel("Due date").fill(due.input);
  await dialog.getByLabel("Due time").fill("09:00");
  await dialog.getByRole("button", { name: "Set Date" }).click();
  await expect(row.locator("time")).toHaveText(`Due ${due.shown} 09:00`);
  await expect(row.locator(".note-returns")).toHaveCount(0);
  await row.getByRole("button", { name: "Waiting" }).click();
  await expect(row.locator(".note-returns")).toBeVisible();
  await expect(row.locator("time")).toHaveAttribute("title", / \(returns from Waiting\)$/);
  await expect(row.getByRole("button", { name: `Due ${due.shown} 09:00 (returns from Waiting): change due date` })).toBeVisible();

  // Unticked: no icon. The pop-up starts as the note has it.
  await row.locator("time").click();
  await returns.uncheck();
  await dialog.getByRole("button", { name: "Set Date" }).click();
  await expect(row.locator(".note-returns")).toHaveCount(0);
  await row.locator("time").click();
  await expect(returns).not.toBeChecked();
  await returns.check();
  await dialog.getByRole("button", { name: "Set Date" }).click();
  await expect(row.locator(".note-returns")).toBeVisible();

  // Due in a moment: once it's reached, the note is Active again, live, and the History says so.
  const { notes } = (await (await page.request.get("/api/notes")).json()) as { notes: { id: number; titleText?: string; tagIds: number[] }[] };
  const milk = notes.find((note) => note.titleText === "Buy milk")!;
  const soon = new Date(Date.now() + 1500).toISOString();
  expect((await page.request.put(`/api/notes/${milk.id}`, { data: { titleText: "Buy milk", tagIds: milk.tagIds, dueDateTime: soon, returnWhenDue: true } })).ok()).toBe(true);
  await page.waitForTimeout(2000);
  await page.request.post("/api/test/check-reminders");
  await expect(row.getByRole("button", { name: "Waiting", exact: true })).toBeVisible();
  await expect(row.locator(".note-returns")).toHaveCount(0);
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "History", exact: true }).click();
  await expect(page.locator(".history-list > li .history-summary").first()).toHaveText('"Buy milk" returned from Waiting, as it was due');
});

test("a note returns from Waiting only once per due date, and only if it's Waiting when that's reached", async ({ page }) => {
  const request = page.request;
  type ApiNote = { id: number; titleText?: string; tagIds: number[]; dueDateTime?: string; returnWhenDue?: boolean };
  const note = async (id: number) => ((await (await request.get("/api/notes")).json()) as { notes: ApiNote[] }).notes.find((n) => n.id === id)!;
  const lifetime = async (id: number) => (await note(id)).tagIds.find((tagId) => tagId < 0);
  const ACTIVE = -2;
  const WAITING = -5;
  const setLifetime = async (id: number, value: string) => expect((await request.put(`/api/notes/${id}/lifetime`, { data: { lifetime: value } })).ok()).toBe(true);
  const edit = async (id: number, change: Partial<ApiNote>) => {
    const { titleText, tagIds } = await note(id);
    expect((await request.put(`/api/notes/${id}`, { data: { titleText, tagIds, ...change } })).ok()).toBe(true);
  };
  const reachDue = async () => {
    await page.waitForTimeout(2000);
    await request.post("/api/test/check-reminders");
  };
  const soon = () => new Date(Date.now() + 1500).toISOString();

  // Not ticked: stays Waiting.
  await setLifetime(2, "Waiting");
  await edit(2, { dueDateTime: soon() });
  await reachDue();
  expect(await lifetime(2)).toBe(WAITING);

  // Ticked: returns, once. Made Waiting again, it stays Waiting.
  await edit(2, { dueDateTime: soon(), returnWhenDue: true });
  await reachDue();
  expect(await lifetime(2)).toBe(ACTIVE);
  await setLifetime(2, "Waiting");
  await request.post("/api/test/check-reminders");
  expect(await lifetime(2)).toBe(WAITING);

  // A new due date re-arms it.
  await edit(2, { dueDateTime: soon(), returnWhenDue: true });
  await reachDue();
  expect(await lifetime(2)).toBe(ACTIVE);

  // Active when its due date is reached, then made Waiting: it stays Waiting.
  await edit(1, { dueDateTime: soon(), returnWhenDue: true });
  await reachDue();
  await setLifetime(1, "Waiting");
  await request.post("/api/test/check-reminders");
  expect(await lifetime(1)).toBe(WAITING);

  // Ticked once the due date has passed: nothing happens.
  const past = new Date(Date.now() - 60_000).toISOString();
  await edit(3, { dueDateTime: past });
  await setLifetime(3, "Waiting");
  await edit(3, { dueDateTime: past, returnWhenDue: true });
  await request.post("/api/test/check-reminders");
  expect(await lifetime(3)).toBe(WAITING);
});

test("tapping the date of the note being edited changes the due date saved with the edit", async ({ page }) => {
  await openNotes(page);
  const row = noteRow(page, "Buy milk");
  await row.getByRole("button", { name: "Edit note" }).click();
  await row.locator("time").click();
  const dialog = page.getByRole("dialog", { name: "Due date" });
  const due = dayFromNow(3);
  await pickerTab(dialog);
  await dialog.getByLabel("Due date").fill(due.input);
  await dialog.getByLabel("Due time").fill("08:30");
  await dialog.getByRole("button", { name: "Set Date" }).click();
  // Not saved until Update.
  await expect(row.locator("time")).toHaveText(/^Cr\. /);
  await addArea(page).getByRole("button", { name: "Update" }).click();
  await expect(row.locator("time")).toHaveText(`Due ${due.shown} 08:30`);
});

const longFormEditor = (page: Page) => page.getByRole("dialog", { name: "Long note" });

/** The note with this title, as the server has it. */
async function savedNote(page: Page, title: string) {
  const data = (await (await page.request.get("/api/notes")).json()) as {
    notes: { titleText?: string; detailsText?: string; dueDateTime?: string }[];
  };
  return data.notes.find((note) => note.titleText === title);
}

/** Fills in and sets the due-date pop-up. */
async function chooseDue(page: Page, day: string, time: string) {
  const dialog = page.getByRole("dialog", { name: "Due date" });
  await pickerTab(dialog);
  await dialog.getByLabel("Due date").fill(day);
  await dialog.getByLabel("Due time").fill(time);
  await dialog.getByRole("button", { name: "Set Date" }).click();
  await expect(dialog).toHaveCount(0);
}

test("a long note's due date is set in its editor, saved straight away, and kept by later saves", async ({ page }) => {
  await openNotes(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await addArea(page).getByRole("button", { name: "Create long note" }).click();
  const editor = longFormEditor(page);
  const setDue = editor.getByRole("button", { name: "Set the long note's due date" });
  const changeDue = editor.getByRole("button", { name: "Change the long note's due date" });
  // Greyed out until the title is accepted (the note doesn't exist yet).
  await expect(setDue).toBeDisabled();
  await expect(setDue).toHaveAttribute("title", "Accept the title first");
  await editor.getByRole("textbox", { name: "Long note title" }).fill("Garden plan");
  await editor.getByRole("textbox", { name: "Long note title" }).press("Enter");
  await expect(setDue).toBeEnabled();
  await expect(setDue).toHaveAttribute("title", "Set due date");

  // With typed details there's no Export: it's just before Cancel and Finish, 24px from Cancel.
  const dueBox = (await setDue.boundingBox())!;
  const cancelBox = (await editor.getByRole("button", { name: "Cancel" }).boundingBox())!;
  expect(Math.round(cancelBox.x - (dueBox.x + dueBox.width))).toBe(24);

  // Saved as soon as it's set, without waiting for the 30-second window or Finish.
  const due = dayFromNow(9);
  await setDue.click();
  // Long notes save their due date anyway, so there's no "Set & Save".
  await expect(page.getByRole("dialog", { name: "Due date" }).getByRole("button", { name: "Set & Save" })).toHaveCount(0);
  await chooseDue(page, due.input, "19:15");
  await expect(changeDue).toHaveAttribute("title", `Due ${due.shown} 19:15`);
  await expect(changeDue).toHaveClass(/primary/);
  await expect.poll(async () => (await savedNote(page, "Garden plan"))?.dueDateTime).toBeTruthy();

  // Writing the details and finishing keeps it.
  await editor.getByRole("textbox", { name: "Details" }).fill("Dig the beds");
  await editor.getByRole("button", { name: "Finish" }).click();
  await expect(editor).toHaveCount(0);
  const row = noteRow(page, "Garden plan");
  await expect(row.locator("time")).toHaveText(`Due ${due.shown} 19:15`);
  expect(await savedNote(page, "Garden plan")).toMatchObject({ detailsText: "Dig the beds" });
  expect((await savedNote(page, "Garden plan"))?.dueDateTime).toBeTruthy();

  // Opening it again starts from it; clearing it is saved too.
  await row.getByRole("button", { name: "Edit note" }).click();
  await changeDue.click();
  await pickerTab(page.getByRole("dialog", { name: "Due date" }));
  await expect(page.getByRole("dialog", { name: "Due date" }).getByLabel("Due time")).toHaveValue("19:15");
  await page.getByRole("dialog", { name: "Due date" }).getByRole("button", { name: "Clear Date" }).click();
  await expect(setDue).toBeVisible();
  await expect.poll(async () => (await savedNote(page, "Garden plan"))?.dueDateTime).toBeUndefined();
  await editor.getByRole("button", { name: "Finish" }).click();
  await expect(row.locator("time")).toHaveText(/^Cr\. /);
});

test("tapping a long note's date in the list sets its due date, keeping its details", async ({ page }) => {
  await openNotes(page);
  const row = noteRow(page, /^Holiday plans/);
  await row.getByText("Cr.").click();
  const due = dayFromNow(5);
  await chooseDue(page, due.input, "07:30");
  await expect(row.locator("time")).toHaveText(`Due ${due.shown} 07:30`);
  await page.reload();
  await expect(noteRow(page, /^Holiday plans/).locator("time")).toHaveText(`Due ${due.shown} 07:30`);
  expect((await savedNote(page, "Holiday plans"))?.detailsText).toBe("Flights\nHotel");
});

test("converting a note with a due date to long keeps the due date", async ({ page }) => {
  await openNotes(page);
  await page.getByRole("button", { name: "Show all tags" }).click();
  await noteRow(page, "Buy milk").getByRole("button", { name: "Edit note" }).click();
  const due = dayFromNow(4);
  await setDueDate(page, due.input, "12:00");
  const convert = addArea(page).getByRole("button", { name: "Convert to long note" });
  await expect(convert).toHaveAttribute("title", "Convert to long note");
  await convert.click();
  const editor = longFormEditor(page);
  await expect(editor.getByRole("button", { name: "Change the long note's due date" })).toHaveAttribute("title", `Due ${due.shown} 12:00`);
  await editor.getByRole("textbox", { name: "Details" }).fill("Semi-skimmed");
  await editor.getByRole("button", { name: "Finish" }).click();
  await expect(noteRow(page, "Buy milk").locator("time")).toHaveText(`Due ${due.shown} 12:00`);
});

test.describe("\"Wait now\"", () => {
  const WAITING = -5;

  /** The note with this title's tags, as the server has it. */
  async function tagIdsOf(page: Page, title: string): Promise<number[] | undefined> {
    const data = (await (await page.request.get("/api/notes")).json()) as { notes: { titleText?: string; tagIds: number[] }[] };
    return data.notes.find((note) => note.titleText === title)?.tagIds;
  }

  async function latestHistory(page: Page): Promise<string> {
    const data = (await (await page.request.get("/api/history")).json()) as { changes: { summary: string }[] };
    return data.changes[0]!.summary;
  }

  test("shows only while the note returns from Waiting, and makes a note in the list Waiting straight away", async ({ page }) => {
    await openNotes(page);
    const row = noteRow(page, "Buy milk");
    const dialog = page.getByRole("dialog", { name: "Due date" });
    const returns = dialog.getByRole("checkbox", { name: "Note returns from 'Waiting' when due?" });
    const waitNow = dialog.getByRole("checkbox", { name: "Wait now" });

    await row.getByText("Cr.").click();
    // Unticked to start with, and only there while "Note returns from 'Waiting' when due?" is ticked.
    await expect(returns).toBeChecked();
    await expect(waitNow).not.toBeChecked();
    await returns.uncheck();
    await expect(waitNow).toHaveCount(0);
    await returns.check();
    await waitNow.check();
    const due = dayFromNow(3);
    await pickerTab(dialog);
    await dialog.getByLabel("Due date").fill(due.input);
    await dialog.getByLabel("Due time").fill("09:00");
    await dialog.getByRole("button", { name: "Set Date" }).click();

    // Waiting, with its due date, in one change.
    await expect(row.getByRole("button", { name: "Reinstate" })).toBeVisible();
    await expect(row.locator(".note-returns")).toBeVisible();
    await expect(row.locator("time")).toHaveText(`Due ${due.shown} 09:00`);
    expect(await tagIdsOf(page, "Buy milk")).toContain(WAITING);
    expect(await latestHistory(page)).toBe('Edited "Buy milk", and made it Waiting');

    // A note that's Waiting already has no "Wait now".
    await row.locator("time").click();
    await expect(returns).toBeChecked();
    await expect(waitNow).toHaveCount(0);
  });

  test("a note being added with it is added as Waiting", async ({ page }) => {
    await openNotes(page);
    await page.getByRole("button", { name: "Show all tags" }).click();
    await page.getByRole("textbox", { name: "New note" }).fill("Chase the plumber");
    await addArea(page).getByRole("button", { name: "Set due date" }).click();
    const dialog = page.getByRole("dialog", { name: "Due date" });
    await dialog.getByRole("checkbox", { name: "Wait now" }).check();
    await pickerTab(dialog);
    await dialog.getByLabel("Due date").fill(dayFromNow(2).input);
    await dialog.getByLabel("Due time").fill("10:00");
    await dialog.getByRole("button", { name: "Set Date" }).click();
    // Set Date keeps the choice until the note is added.
    await addArea(page).getByRole("button", { name: "Change due date" }).click();
    await expect(dialog.getByRole("checkbox", { name: "Wait now" })).toBeChecked();
    await dialog.getByRole("button", { name: "Set Date" }).click();
    await page.getByRole("textbox", { name: "New note" }).press("Enter");

    const row = noteRow(page, "Chase the plumber");
    await expect(row.getByRole("button", { name: "Reinstate" })).toBeVisible();
    expect(await tagIdsOf(page, "Chase the plumber")).toContain(WAITING);
    expect(await latestHistory(page)).toBe('Added "Chase the plumber" as Waiting');
  });

  test("in the long editor, it's saved straight away, and later saves don't send it again", async ({ page }) => {
    const sentWaitNow: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "PUT" && /\/api\/notes\/\d+$/.test(request.url()) && request.postData()?.includes('"waitNow"')) {
        sentWaitNow.push(request.url());
      }
    });
    await openNotes(page);
    await page.getByRole("button", { name: "Show all tags" }).click();
    await addArea(page).getByRole("button", { name: "Create long note" }).click();
    const editor = longFormEditor(page);
    await editor.getByRole("textbox", { name: "Long note title" }).fill("Boiler service");
    await editor.getByRole("textbox", { name: "Long note title" }).press("Enter");
    await editor.getByRole("button", { name: "Set the long note's due date" }).click();
    const dialog = page.getByRole("dialog", { name: "Due date" });
    await dialog.getByRole("checkbox", { name: "Wait now" }).check();
    await chooseDue(page, dayFromNow(5).input, "08:30");
    await expect.poll(() => tagIdsOf(page, "Boiler service")).toContain(WAITING);

    // Now Waiting: the pop-up has no "Wait now", and the later saves don't send it.
    await editor.getByRole("button", { name: "Change the long note's due date" }).click();
    await expect(dialog.getByRole("checkbox", { name: "Wait now" })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await editor.getByRole("textbox", { name: "Details" }).fill("Book for the spring");
    await editor.getByRole("button", { name: "Finish" }).click();
    await expect(editor).toHaveCount(0);
    expect(await savedNote(page, "Boiler service")).toMatchObject({ detailsText: "Book for the spring" });
    expect(sentWaitNow).toHaveLength(1);
  });
});
