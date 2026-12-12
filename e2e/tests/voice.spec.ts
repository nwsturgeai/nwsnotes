import type { Page } from "@playwright/test";
import { addArea, expect, noteRow, openNotes, selectTab, test } from "./fixtures";

/**
 * Voice input (Specs/voice.md). Headless Chromium can't hear, so the browser's speech recognition is
 * replaced by a fake: it records how it was set up, and the test sends its results, errors and end.
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    type Fake = Record<string, unknown> & { onend?: (() => void) | null };
    const made: Fake[] = [];
    (window as unknown as { __recognitions: Fake[] }).__recognitions = made;
    class FakeRecognition {
      lang = "";
      interimResults = false;
      continuous = true;
      maxAlternatives = 0;
      started = false;
      stopped = false;
      aborted = false;
      onresult: unknown = null;
      onerror: unknown = null;
      onend: (() => void) | null = null;
      constructor() {
        made.push(this as unknown as Fake);
      }
      start() {
        this.started = true;
      }
      // Like the real one, it ends a moment after being stopped.
      stop() {
        this.stopped = true;
        setTimeout(() => this.onend?.(), 0);
      }
      abort() {
        this.aborted = true;
      }
    }
    const w = window as unknown as Record<string, unknown>;
    w.SpeechRecognition = FakeRecognition;
    w.webkitSpeechRecognition = FakeRecognition;
  });
});

/** The latest recognition's settings and state. */
function lastRecognition(page: Page) {
  return page.evaluate(() => {
    const made = (window as unknown as { __recognitions: Record<string, unknown>[] }).__recognitions;
    const last = made[made.length - 1]!;
    return {
      count: made.length,
      lang: last.lang,
      interimResults: last.interimResults,
      continuous: last.continuous,
      maxAlternatives: last.maxAlternatives,
      started: last.started,
      stopped: last.stopped,
      aborted: last.aborted,
    };
  });
}

/** The fake hears these words: one result per part of what was said, as recognised so far. */
function hear(page: Page, ...parts: string[]) {
  return page.evaluate((parts) => {
    const made = (window as unknown as { __recognitions: { onresult?: (event: unknown) => void }[] }).__recognitions;
    made[made.length - 1]!.onresult?.({ results: parts.map((transcript) => [{ transcript }]) });
  }, parts);
}

/** The fake stops hearing speech and ends, as the browser does after a pause. */
function endSpeech(page: Page) {
  return page.evaluate(() => {
    const made = (window as unknown as { __recognitions: { onend?: () => void }[] }).__recognitions;
    made[made.length - 1]!.onend?.();
  });
}

/** The fake fails with this error code, then ends. */
function fail(page: Page, error: string) {
  return page.evaluate((error) => {
    const made = (window as unknown as { __recognitions: { onerror?: (event: unknown) => void; onend?: () => void }[] })
      .__recognitions;
    const last = made[made.length - 1]!;
    last.onerror?.({ error });
    last.onend?.();
  }, error);
}

const titleBox = (page: Page) => page.getByRole("textbox", { name: "New note" });
const mic = (page: Page) => addArea(page).getByRole("button", { name: "Speak the note title" });
const stopButton = (page: Page) => addArea(page).getByRole("button", { name: "Stop listening" });

/** The add area's buttons, top to bottom, by their labels. */
function buttonLabels(page: Page): Promise<string[]> {
  return addArea(page)
    .locator(".new-note-buttons > button")
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label") ?? ""));
}

async function expand(page: Page) {
  await page.getByRole("button", { name: "Show all tags" }).click();
}

/** Makes the add area this much shorter (negative: taller) with the divider's arrow keys, 10px a press. */
async function shrinkArea(page: Page, by: number) {
  const handle = page.getByRole("separator", { name: "Resize the add/edit area" });
  await handle.focus();
  for (let moved = 0; moved !== by; moved += Math.sign(by) * 10) await handle.press(by > 0 ? "ArrowDown" : "ArrowUp");
}

test("the collapsed area shows as many extra buttons as fit in one column, in order of priority", async ({ page }) => {
  // Narrow enough that the add area's form fills it, so buttons that don't fit are dropped.
  await page.setViewportSize({ width: 768, height: 800 });
  await openNotes(page);
  const height = async () => Math.round((await addArea(page).boundingBox())!.height);
  const buttonLefts = () =>
    addArea(page)
      .locator(".new-note-buttons > button")
      .evaluateAll((all) => new Set(all.map((button) => button.getBoundingClientRect().left)).size);

  // The standard short height: three, so after Add come the microphone and Create long note.
  await expect.poll(height).toBe(150);
  await expect.poll(() => buttonLabels(page)).toEqual(["Add", "Speak the note title", "Create long note"]);
  expect(await buttonLefts()).toBe(1);
  // Shorter: the lowest priority goes first, down to Add on its own.
  await shrinkArea(page, 10);
  await expect.poll(height).toBe(140);
  await expect.poll(() => buttonLabels(page)).toEqual(["Add", "Speak the note title"]);
  await shrinkArea(page, 40);
  await expect.poll(height).toBe(100);
  await expect.poll(() => buttonLabels(page)).toEqual(["Add"]);

  // Editing a typed note at 150px: Update and Cancel come first, leaving room for the microphone.
  await shrinkArea(page, -50);
  await expect.poll(height).toBe(150);
  await noteRow(page, "Garden ideas").getByRole("button", { name: "Edit note" }).click();
  await expect.poll(() => buttonLabels(page)).toEqual(["Update", "Speak the note title", "Cancel"]);
  expect(await buttonLefts()).toBe(1);
});

test("the microphone is under Add or Update in the expanded area, only for typed notes", async ({ page }) => {
  // Narrow enough that the add area's form fills it, so buttons that don't fit are dropped.
  await page.setViewportSize({ width: 768, height: 800 });
  await openNotes(page);
  // In the collapsed area it's the first extra button under Add, as there's room.
  expect(await buttonLabels(page)).toEqual(["Add", "Speak the note title", "Create long note"]);

  await expand(page);
  expect(await buttonLabels(page)).toEqual([
    "Add",
    "Speak the note title",
    "Create long note",
    "Clear",
    "Select notes to change their tags",
    "Set due date",
  ]);

  // Editing a typed note: under Update, before Cancel.
  await noteRow(page, "Garden ideas").getByRole("button", { name: "Edit note" }).click();
  expect(await buttonLabels(page)).toEqual(["Update", "Speak the note title", "Cancel", "Convert to long note", "Set due date"]);
  await addArea(page).getByRole("button", { name: "Cancel" }).click();

  // Not in multi-select.
  await addArea(page).getByRole("button", { name: "Select notes to change their tags" }).click();
  await expect(addArea(page).getByRole("button", { name: "Stop selecting notes" })).toBeVisible();
  await expect(mic(page)).toHaveCount(0);
});

test("typed notes have a Clear button that empties the title box, but not while editing", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 800 });
  await openNotes(page);
  await expand(page);
  const clear = addArea(page).getByRole("button", { name: "Clear", exact: true });
  // Greyed out while the box is empty; typing enables it, and it empties the box and keeps the focus there.
  await expect(clear).toBeDisabled();
  await titleBox(page).fill("Something half typed");
  await expect(clear).toBeEnabled();
  await clear.click();
  await expect(titleBox(page)).toHaveValue("");
  await expect(titleBox(page)).toBeFocused();
  await expect(clear).toBeDisabled();
  // While a note is edited, Cancel is there instead.
  await noteRow(page, "Garden ideas").getByRole("button", { name: "Edit note" }).click();
  await expect(addArea(page).getByRole("button", { name: "Cancel" })).toBeVisible();
  await expect(clear).toHaveCount(0);
  await addArea(page).getByRole("button", { name: "Cancel" }).click();
  // In the short area it ranks after the microphone and Create long note, so it isn't there at 150px.
  await page.getByRole("button", { name: "Show tag dropdowns" }).click();
  expect(await buttonLabels(page)).toEqual(["Add", "Speak the note title", "Create long note"]);
});

test("without speech recognition in the browser, there's no microphone", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.SpeechRecognition;
    delete w.webkitSpeechRecognition;
  });
  await openNotes(page);
  await expand(page);
  await expect(addArea(page).getByRole("button", { name: "Add", exact: true })).toBeVisible();
  await expect(mic(page)).toHaveCount(0);
});

test("spoken words go into the title box, and Enter adds the note", async ({ page }) => {
  await openNotes(page);
  await expand(page);
  await titleBox(page).focus();
  await mic(page).click();

  expect(await lastRecognition(page)).toMatchObject({
    lang: "en-GB",
    interimResults: true,
    continuous: false,
    maxAlternatives: 1,
    started: true,
  });
  // While listening: a red stop button, "Listening…", and a read-only box that keeps the focus.
  await expect(stopButton(page)).toHaveAttribute("aria-pressed", "true");
  await expect(stopButton(page)).toHaveClass(/listening/);
  await expect(titleBox(page)).toHaveAttribute("placeholder", "Listening…");
  await expect(titleBox(page)).toHaveAttribute("readonly", "");
  await expect(titleBox(page)).toBeFocused();

  // Interim words show grey, then settle.
  await hear(page, "buy");
  await expect(titleBox(page)).toHaveValue("Buy");
  await expect(titleBox(page)).toHaveClass(/listening/);
  await hear(page, "buy milk", " and eggs");
  await expect(titleBox(page)).toHaveValue("Buy milk and eggs");
  await endSpeech(page);
  await expect(mic(page)).toHaveAttribute("aria-pressed", "false");
  await expect(titleBox(page)).not.toHaveAttribute("readonly", "");
  await expect(titleBox(page)).not.toHaveClass(/listening/);
  await expect(titleBox(page)).toHaveValue("Buy milk and eggs");

  // Not saved until added.
  await expect(noteRow(page, "Buy milk and eggs")).toHaveCount(0);
  await titleBox(page).press("Enter");
  await expect(noteRow(page, "Buy milk and eggs")).toBeVisible();
  await expect(titleBox(page)).toHaveValue("");
});

test("spoken words are added after text already typed", async ({ page }) => {
  await openNotes(page);
  await expand(page);
  await titleBox(page).fill("Shopping:");
  await mic(page).click();
  await hear(page, "eggs");
  await endSpeech(page);
  await expect(titleBox(page)).toHaveValue("Shopping: eggs");
});

test("tapping the button again stops listening and keeps the words", async ({ page }) => {
  await openNotes(page);
  await expand(page);
  await mic(page).click();
  await hear(page, "water the plants");
  await stopButton(page).click();
  expect((await lastRecognition(page)).stopped).toBe(true);
  await expect(mic(page)).toBeVisible();
  await expect(titleBox(page)).toHaveValue("Water the plants");
});

test("Escape stops listening while editing, keeping the words and the edit", async ({ page }) => {
  await openNotes(page);
  await expand(page);
  await noteRow(page, "Garden ideas").getByRole("button", { name: "Edit note" }).click();
  await mic(page).click();
  await hear(page, "for spring");
  await page.keyboard.press("Escape");
  await expect(mic(page)).toBeVisible();
  await expect(addArea(page).getByRole("button", { name: "Update" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("Garden ideas for spring");

  await addArea(page).getByRole("button", { name: "Update" }).click();
  await expect(noteRow(page, "Garden ideas for spring")).toBeVisible();
});

test("adding while listening saves the words heard so far", async ({ page }) => {
  await openNotes(page);
  await expand(page);
  await mic(page).click();
  await hear(page, "call the dentist");
  await addArea(page).getByRole("button", { name: "Add", exact: true }).click();
  await expect(noteRow(page, "Call the dentist")).toBeVisible();
  expect((await lastRecognition(page)).aborted).toBe(true);
  await expect(mic(page)).toBeVisible();
});

test("collapsing the area, changing tab or cancelling an edit takes this time's words out", async ({ page }) => {
  // Narrow enough that the add area's form fills it, so buttons that don't fit are dropped.
  await page.setViewportSize({ width: 768, height: 800 });
  await openNotes(page);
  await expand(page);
  await titleBox(page).fill("Keep");

  await mic(page).click();
  await hear(page, "this goes");
  await expect(titleBox(page)).toHaveValue("Keep this goes");
  // Collapsed to the short height, there's still room for the microphone, so listening goes on...
  await page.getByRole("button", { name: "Show tag dropdowns" }).click();
  await expect(stopButton(page)).toBeVisible();
  // ...but made too short for it, listening is cancelled.
  await shrinkArea(page, 50);
  await expect(mic(page)).toHaveCount(0);
  await expect(titleBox(page)).toHaveValue("Keep");
  expect((await lastRecognition(page)).aborted).toBe(true);

  await shrinkArea(page, -50);
  await expand(page);
  await mic(page).click();
  await hear(page, "this goes too");
  await selectTab(page, "Home");
  await expect(titleBox(page)).not.toHaveValue(/goes/);
  expect((await lastRecognition(page)).aborted).toBe(true);

  await noteRow(page, "Garden ideas").getByRole("button", { name: "Edit note" }).click();
  await mic(page).click();
  await hear(page, "changed");
  await addArea(page).getByRole("button", { name: "Cancel" }).click();
  await expect(titleBox(page)).toHaveValue("");
  await expect(noteRow(page, "Garden ideas")).toBeVisible();
  await expect(noteRow(page, "changed")).toHaveCount(0);
});

test("recognition errors show under the title until the next try or typing", async ({ page }) => {
  await openNotes(page);
  await expand(page);
  const messages: [string, string][] = [
    ["not-allowed", "Microphone access is blocked. Allow it in the browser's site settings."],
    ["service-not-allowed", "Microphone access is blocked. Allow it in the browser's site settings."],
    ["no-speech", "Didn't catch anything. Try again."],
    ["audio-capture", "No microphone was found."],
    ["network", "Voice input needs an internet connection."],
    ["bad-grammar", "Voice input didn't work (bad-grammar)."],
  ];
  for (const [code, message] of messages) {
    await mic(page).click();
    await fail(page, code);
    await expect(addArea(page).getByRole("alert")).toHaveText(message);
  }
  // The next try clears it.
  await mic(page).click();
  await expect(addArea(page).getByRole("alert")).toHaveCount(0);
  await fail(page, "no-speech");
  await expect(addArea(page).getByRole("alert")).toHaveText("Didn't catch anything. Try again.");
  // So does typing.
  await titleBox(page).pressSequentially("x");
  await expect(addArea(page).getByRole("alert")).toHaveCount(0);

  // The app cancelling recognition itself shows nothing.
  await mic(page).click();
  await fail(page, "aborted");
  await expect(addArea(page).getByRole("alert")).toHaveCount(0);
});

test("offline, the microphone is greyed out", async ({ page, context }) => {
  await openNotes(page);
  await expand(page);
  await context.setOffline(true);
  // The app notices it's offline when a request fails.
  await titleBox(page).fill("Written offline");
  await titleBox(page).press("Enter");
  await expect(page.getByRole("banner").getByRole("img", { name: /^Offline/ })).toBeVisible();
  await expect(mic(page)).toBeDisabled();
  await expect(mic(page)).toHaveAttribute("title", "Voice input needs an internet connection");
});
