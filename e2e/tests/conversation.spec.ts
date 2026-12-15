import type { Page } from "@playwright/test";
import { expect, expectTitles, filterRow, noteRow, noteTitles, openNotes, pills, selectTab, test } from "./fixtures";

/**
 * The Conversation page (Specs/conversation.md). Headless Chromium can neither hear nor speak, so the
 * browser's speech recognition and speech synthesis are replaced by fakes: the test sends what's heard,
 * and the fake synthesis records what it was asked to say and finishes when the test says.
 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    type Fake = Record<string, unknown> & { onend?: (() => void) | null };
    const made: Fake[] = [];
    const w = window as unknown as Record<string, unknown>;
    w.__recognitions = made;
    class FakeRecognition {
      lang = "";
      interimResults = false;
      continuous = true;
      maxAlternatives = 0;
      started = false;
      onresult: unknown = null;
      onerror: unknown = null;
      onend: (() => void) | null = null;
      constructor() {
        made.push(this as unknown as Fake);
      }
      start() {
        this.started = true;
      }
      stop() {
        setTimeout(() => this.onend?.(), 0);
      }
      abort() {}
    }
    w.SpeechRecognition = FakeRecognition;
    w.webkitSpeechRecognition = FakeRecognition;

    class FakeUtterance {
      lang = "";
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(public text: string) {}
    }
    const spoken: { text: string; lang: string }[] = [];
    let current: FakeUtterance | undefined;
    const synthesis = {
      speaking: false,
      pending: false,
      speak(utterance: FakeUtterance) {
        spoken.push({ text: utterance.text, lang: utterance.lang });
        current = utterance;
        synthesis.speaking = true;
      },
      cancel() {
        current = undefined;
        synthesis.speaking = false;
      },
    };
    w.__spoken = spoken;
    w.__finishSpeaking = () => {
      const utterance = current;
      current = undefined;
      synthesis.speaking = false;
      utterance?.onend?.();
    };
    w.SpeechSynthesisUtterance = FakeUtterance;

    // Screen wake lock: records whether the page holds one.
    const wake = { held: 0 };
    w.__wake = wake;
    Object.defineProperty(navigator, "wakeLock", {
      value: {
        request: async () => {
          wake.held++;
          const sentinel = {
            released: false,
            release: async () => {
              if (!sentinel.released) wake.held--;
              sentinel.released = true;
            },
          };
          return sentinel;
        },
      },
      configurable: true,
    });
    Object.defineProperty(window, "speechSynthesis", { value: synthesis, configurable: true });
  });
});

/** The fake hears these words, then stops hearing speech and ends, as the browser does after a pause. */
function say(page: Page, words: string) {
  return page.evaluate((words) => {
    const made = (window as unknown as { __recognitions: { onresult?: (event: unknown) => void; onend?: () => void }[] }).__recognitions;
    const last = made[made.length - 1]!;
    last.onresult?.({ results: [[{ transcript: words }]] });
    last.onend?.();
  }, words);
}

/** The fake fails with this error code, then ends. */
function fail(page: Page, error: string) {
  return page.evaluate((error) => {
    const made = (window as unknown as { __recognitions: { onerror?: (event: unknown) => void; onend?: () => void }[] }).__recognitions;
    const last = made[made.length - 1]!;
    last.onerror?.({ error });
    last.onend?.();
  }, error);
}

const spoken = (page: Page) => page.evaluate(() => (window as unknown as { __spoken: { text: string; lang: string }[] }).__spoken);
const finishSpeaking = (page: Page) => page.evaluate(() => (window as unknown as { __finishSpeaking: () => void }).__finishSpeaking());
const lines = (page: Page) => page.getByRole("log", { name: "Conversation" }).locator(".conversation-line");
const mic = (page: Page) => page.locator(".conversation-mic");

async function openConversation(page: Page) {
  await openNotes(page);
  await page.getByRole("tablist", { name: "Tabs", exact: true }).locator(".tab-more-button").click();
  await page.getByRole("menuitem", { name: "Conversation" }).click();
  await expect(page).toHaveURL(/\/conversation$/);
}

test("Conversation in the tabs' … menu opens its own page, with no tabs or add area", async ({ page }) => {
  await openConversation(page);
  await expect(page).toHaveTitle("Conversation - nwsnotes");
  await expect(page.getByRole("tablist", { name: "Tabs", exact: true })).toHaveCount(0);
  await expect(page.locator(".new-note")).toHaveCount(0);
  await expect(page.getByText("Tap the microphone and speak to nwsnotes.")).toBeVisible();
  await expect(mic(page)).toHaveAccessibleName("Tap to speak");
  // It keeps the screen on, until it's left.
  const wakeLocks = () => page.evaluate(() => (window as unknown as { __wake: { held: number } }).__wake.held);
  await expect.poll(wakeLocks).toBe(1);

  // "← Notes" goes back to the tab it came from.
  await page.getByRole("link", { name: "← Notes" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(wakeLocks).toBe(0);
  await expect(page.getByRole("tablist", { name: "Tabs", exact: true })).toBeVisible();

  // Its address opens it directly.
  await page.goto("/conversation");
  await expect(mic(page)).toBeVisible();
});

test("on a Pixel Fold's outer screen the microphone button takes about a third of the page's height", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 800 });
  await openConversation(page);
  const box = (await page.locator(".conversation-controls").boundingBox())!;
  expect(box.height).toBeCloseTo(800 / 3, 0);
  expect(box.y + box.height).toBeCloseTo(800, 0);
  const button = (await mic(page).boundingBox())!;
  expect(button.width).toBeGreaterThan(380);
  expect(button.height).toBeGreaterThan(240);
});

test("in landscape the microphone button takes the right-hand third of the page", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 600 });
  await openConversation(page);
  const box = (await page.locator(".conversation-controls").boundingBox())!;
  expect(box.width).toBeCloseTo(1200 / 3, 0);
  expect(box.x + box.width).toBeCloseTo(1200, 0);
  expect(box.y + box.height).toBeCloseTo(600, 0);
  const lines = (await page.locator(".conversation-lines").boundingBox())!;
  expect(lines.x + lines.width).toBeLessThanOrEqual(box.x + 1);
  const button = (await mic(page).boundingBox())!;
  expect(button.width).toBeGreaterThan(370);
  expect(button.height).toBeGreaterThan(400);
});

test("what I say goes in the conversation, and nwsnotes speaks its reply", async ({ page }) => {
  await openConversation(page);
  await mic(page).click();
  await expect(mic(page)).toHaveAccessibleName("Listening… tap to stop");
  await expect(mic(page)).toHaveClass(/\blistening\b/);
  const settings = await page.evaluate(() => {
    const made = (window as unknown as { __recognitions: Record<string, unknown>[] }).__recognitions;
    const last = made[made.length - 1]!;
    return { lang: last.lang, interimResults: last.interimResults, continuous: last.continuous, started: last.started };
  });
  expect(settings).toEqual({ lang: "en-GB", interimResults: true, continuous: false, started: true });

  await say(page, "what's the weather");
  const reply = "Sorry, I didn't understand 'what's the weather'. Say help to hear the commands.";
  await expect(lines(page)).toHaveText(["You: what's the weather", `nwsnotes: ${reply}`]);
  await expect(lines(page).nth(0)).toHaveClass(/\bme\b/);
  await expect(lines(page).nth(1)).toHaveClass(/\bnwsnotes\b/);
  expect(await spoken(page)).toEqual([{ text: reply, lang: "en-GB" }]);
  await expect(mic(page)).toHaveAccessibleName("Speaking… tap to stop");

  // After speaking, it listens again by itself.
  await finishSpeaking(page);
  await expect(mic(page)).toHaveAccessibleName("Listening… tap to stop");

  // The newest lines go at the bottom.
  await say(page, "hello");
  await expect(lines(page)).toHaveCount(4);
  await expect(lines(page).nth(2)).toHaveText("You: hello");

  // Tapping while it speaks stops it.
  await mic(page).click();
  await expect(mic(page)).toHaveAccessibleName("Tap to speak");
});

test('help with "on screen" is shown but not spoken, then it listens again', async ({ page }) => {
  await openConversation(page);
  await mic(page).click();
  await say(page, "help on screen");
  await expect(lines(page)).toHaveText(["You: help on screen", /^nwsnotes: You can say: tab and a tab name/]);
  expect(await spoken(page)).toEqual([]);
  // Nothing to wait for, so it listens again straight away.
  await expect(mic(page)).toHaveAccessibleName("Listening… tap to stop");

  // Without it, help is spoken as usual.
  await say(page, "help filters");
  await expect(lines(page)).toHaveCount(4);
  await expect.poll(async () => (await spoken(page)).map(({ text }) => text)).toEqual([expect.stringMatching(/^Say "filter down to"/)]);
});

test("a recognition error shows in the conversation but isn't spoken", async ({ page }) => {
  await openConversation(page);
  await mic(page).click();
  await fail(page, "no-speech");
  await expect(lines(page)).toHaveText(["nwsnotes: Didn't catch anything. Try again."]);
  await expect(lines(page).first()).toHaveClass(/\berror\b/);
  expect(await spoken(page)).toEqual([]);
  await expect(mic(page)).toHaveAccessibleName("Tap to speak");
});

test("the conversation is kept after going to the notes and back", async ({ page }) => {
  await openConversation(page);
  await mic(page).click();
  await say(page, "hello");
  await expect(lines(page)).toHaveCount(2);
  await page.getByRole("link", { name: "← Notes" }).click();
  await page.getByRole("tablist", { name: "Tabs", exact: true }).locator(".tab-more-button").click();
  await page.getByRole("menuitem", { name: "Conversation" }).click();
  await expect(lines(page)).toHaveCount(2);
});

test("the Conversation setting puts it in the … menu, or a tab of its own in the top or left tab strip", async ({ page }) => {
  await openNotes(page);
  const strip = page.getByRole("tablist", { name: "Tabs", exact: true });
  const setting = async (choice: string) => {
    await page.getByRole("link", { name: "Settings" }).click();
    const group = page.getByRole("radiogroup", { name: "Conversation" });
    await group.getByRole("radio", { name: choice }).click();
    await expect(group.getByRole("radio", { name: choice })).toHaveAttribute("aria-checked", "true");
    await page.getByRole("link", { name: "← Notes" }).click();
  };
  // By default it's only in the "…" menu: no Conversation tab.
  await expect(page.locator(".conversation-tab")).toHaveCount(0);

  // Top: a tab at the end of the top strip, and no longer in the menu.
  await setting("Top");
  const top = strip.getByRole("link", { name: "Conversation" });
  await expect(top).toBeVisible();
  await strip.locator(".tab-more-button").click();
  await expect(page.getByRole("menu", { name: "More tab options" }).getByRole("menuitem")).toHaveText(["Side by side"]);
  await page.keyboard.press("Escape");
  await top.click();
  await expect(page).toHaveURL(/\/conversation$/);
  await page.getByRole("link", { name: "← Notes" }).click();

  // Left: a left strip with only the Conversation tab (no tab is set to Left), and it's gone from the top.
  await setting("Left");
  await expect(strip.getByRole("link", { name: "Conversation" })).toHaveCount(0);
  const left = page.getByRole("tablist", { name: "Left tabs" }).getByRole("link", { name: "Conversation" });
  await expect(left).toBeVisible();
  await left.click();
  await expect(page).toHaveURL(/\/conversation$/);
  await page.getByRole("link", { name: "← Notes" }).click();

  // Kept after a reload; Menu puts it back in the menu.
  await page.reload();
  await expect(left).toBeVisible();
  await setting("Menu");
  await expect(page.locator(".conversation-tab")).toHaveCount(0);
  await expect(page.getByRole("tablist", { name: "Left tabs" })).toHaveCount(0);
  await strip.locator(".tab-more-button").click();
  await expect(page.getByRole("menu", { name: "More tab options" }).getByRole("menuitem")).toHaveText(["Side by side", "Conversation"]);
});

/** Says each of these in turn, waiting for each reply, and returns the replies. Taps only when it isn't already listening. */
async function converse(page: Page, ...said: string[]): Promise<string[]> {
  const replies: string[] = [];
  for (const words of said) {
    await expect(mic(page)).toHaveAccessibleName(/^(Tap to speak|Listening… tap to stop)$/);
    if ((await mic(page).getAttribute("aria-label")) === "Tap to speak") await mic(page).click();
    await expect(mic(page)).toHaveAccessibleName("Listening… tap to stop");
    const before = await lines(page).count();
    await say(page, words);
    await expect(lines(page)).toHaveCount(before + 2);
    replies.push(((await lines(page).nth(before + 1).textContent()) ?? "").replace(/^nwsnotes: /, ""));
    await finishSpeaking(page);
  }
  return replies;
}

test("the reading commands move through the current tab's notes, and choosing a tab changes the notes page's", async ({ page }) => {
  // Opened from Work: its notes are Plan the team meeting, Read the quarterly report (Waiting) and Old invoice (Archived).
  await openNotes(page, "/?tab=1");
  await page.getByRole("tablist", { name: "Tabs", exact: true }).locator(".tab-more-button").click();
  await page.getByRole("menuitem", { name: "Conversation" }).click();
  expect(
    await converse(page, "current tab", "read", "next note please", "next", "next", "previous", "first", "last", "position", "list tabs", "categories", "tags in topic"),
  ).toEqual([
    "You are currently on tab Work, which has 3 notes.",
    "Plan the team meeting.",
    "Read the quarterly report. Tagged with Reading. This note is Waiting.",
    "Old invoice. This note is Archived.",
    "There are no further notes.",
    "Read the quarterly report. Tagged with Reading. This note is Waiting.",
    "Moved to the start of 3 notes in this tab.",
    "Moved to the end of 3 notes in this tab.",
    "You are on 3 of 3 notes in tab Work.",
    "4 tabs: All, Work, Home, On hold.",
    "3 categories: Area, Topic, Lifetime.",
    "Category Topic contains tags Ideas, Shopping, Reading.",
  ]);

  // "Tap" is heard for "tab": Home becomes the tab, its first note current, and the notes page follows.
  expect(await converse(page, "tap home", "read", "position")).toEqual([
    "Current tab is now Home, which has 5 notes.",
    "Buy milk. Tagged with Shopping, New.",
    "You are on 1 of 5 notes in tab Home.",
  ]);
  await page.getByRole("link", { name: "← Notes" }).click();
  await expect(page).toHaveURL(/\/\?tab=2$/);
  await expect(page.getByRole("tab", { name: "Home" })).toHaveAttribute("aria-selected", "true");

  // Back on the page, the current note is where it was.
  await page.getByRole("tablist", { name: "Tabs", exact: true }).locator(".tab-more-button").click();
  await page.getByRole("menuitem", { name: "Conversation" }).click();
  expect(await converse(page, "next")).toEqual(["A handwritten note."]);
});

test("the change commands save their changes, by voice in the History, and the notes page shows them", async ({ page }) => {
  // Work's notes: Plan the team meeting, Read the quarterly report and Old invoice.
  await openNotes(page, "/?tab=1");
  await page.getByRole("tablist", { name: "Tabs", exact: true }).locator(".tab-more-button").click();
  await page.getByRole("menuitem", { name: "Conversation" }).click();

  expect(await converse(page, "add note buy stamps", "read", "insert note call the bank", "position")).toEqual([
    "Added a note to the end of this tab with title Buy stamps. This is now the current note.",
    "Buy stamps. Tagged with New.",
    "Inserted a note with title Call the bank. This is now the current note.",
    "You are on 4 of 5 notes in tab Work.",
  ]);
  const [due] = await converse(page, "set due date tomorrow at 3pm");
  expect(due).toMatch(/^Due date for this note set to \w+day \d+(st|nd|rd|th) \w+( \d{4})? at 3pm\.$/);
  expect(await converse(page, "read", "clear due date", "set tag ideas", "set waiting", "set tag home")).toEqual([
    expect.stringMatching(/^Call the bank\. Tagged with New\. Due \w+day .* at 3pm\.$/),
    "Due date for this note cleared.",
    "The current note is now tagged with Ideas.",
    "The current note is now Waiting.",
    // Area is single-select, so Home replaces Work, and Work no longer shows it.
    "The current note is now tagged with Home. Tag Work was removed. The current note moved out of this tab. The new current note has title Buy stamps.",
  ]);

  // Every change is in the History, by voice.
  const history = (await (await page.request.get("/api/history")).json()) as { changes: { summary: string }[] };
  const summaries = history.changes.map((change) => change.summary);
  expect(summaries.filter((summary) => summary.endsWith(" by voice"))).toHaveLength(8);
  expect(summaries).toContain('Added "Buy stamps" by voice');
  expect(summaries).toContain('Set "Call the bank" to Waiting by voice');

  // The notes page shows them: Call the bank is now on Home, inserted above where Buy stamps is.
  await page.getByRole("link", { name: "← Notes" }).click();
  await expect(noteRow(page, "Buy stamps")).toBeVisible();
  // The notes page's Undo offers the last of them.
  await expect(page.locator(".header-corner button")).toHaveAccessibleName(/^Undo: Edited "Call the bank" by voice/);
  await expect(noteRow(page, "Call the bank")).toHaveCount(0);
  await selectTab(page, "Home");
  await expect(noteRow(page, "Call the bank")).toBeVisible();
});

test("after a reply it listens again by itself, until a stop word, a silence or a tap", async ({ page }) => {
  await openConversation(page);
  const [current] = await converse(page, "current tab", "bye");
  expect(current).toMatch(/^You are currently on tab All/);
  expect(await lines(page).last().textContent()).toBe("nwsnotes: Bye.");
  // "Bye" ends the hands-free listening.
  await expect(mic(page)).toHaveAccessibleName("Tap to speak");
  const made = () => page.evaluate(() => (window as unknown as { __recognitions: unknown[] }).__recognitions.length);
  const listens = await made();

  // A silent automatic listen goes back to ready, without an error line.
  await converse(page, "current tab");
  await expect(mic(page)).toHaveAccessibleName("Listening… tap to stop");
  const count = await lines(page).count();
  await fail(page, "no-speech");
  await expect(mic(page)).toHaveAccessibleName("Tap to speak");
  await expect(lines(page)).toHaveCount(count);
  expect(await made()).toBe(listens + 2);

  // A tap while listening ends it, but what was heard is still answered, and it doesn't listen again.
  await mic(page).click();
  await page.evaluate(() => {
    const made = (window as unknown as { __recognitions: { onresult?: (event: unknown) => void }[] }).__recognitions;
    made[made.length - 1]!.onresult?.({ results: [[{ transcript: "current tab" }]] });
  });
  await mic(page).click();
  await expect(lines(page)).toHaveCount(count + 2);
  await finishSpeaking(page);
  await expect(mic(page)).toHaveAccessibleName("Tap to speak");
  expect(await made()).toBe(listens + 3);
});

test("the filter commands set the tab's filter row, as the notes page shows it", async ({ page }) => {
  await openConversation(page);
  expect(
    await converse(
      page,
      "filter out work",
      "clear filters",
      "tab work",
      "filter out archived",
      "filter down to reading",
      "filter out shopping",
      "tab home",
      "tab work",
    ),
  ).toEqual([
    // Area is single-select: every other tag and "(None)" are ticked.
    "Tab All now filtered to 5 from a total of 8 notes. The current note was filtered out. The new current note has title Buy milk.",
    "Filters cleared. Tab All has 8 notes.",
    "Current tab is now Work, which has 3 notes.",
    "Tab Work now filtered to 2 from a total of 3 notes.",
    "Tab Work now filtered to 1 from a total of 3 notes. The current note was filtered out. The new current note has title Read the quarterly report.",
    "Filter out is not supported for category Topic.",
    "Current tab is now Home, which has 5 notes.",
    "Current tab is now Work, filtered to 1 from a total of 3 notes.",
  ]);

  // The notes page shows the same filters.
  await page.getByRole("link", { name: "← Notes" }).click();
  await expectTitles(page, ["Read the quarterly report"]);
  await expect(filterRow(page)).toHaveClass(/\bfiltered\b/);

  await page.getByRole("tablist", { name: "Tabs", exact: true }).locator(".tab-more-button").click();
  await page.getByRole("menuitem", { name: "Conversation" }).click();
  expect(await converse(page, "clear filters")).toEqual(["Filters cleared. Tab Work has 3 notes."]);
  await page.getByRole("link", { name: "← Notes" }).click();
  await expectTitles(page, ["Plan the team meeting", "Read the quarterly report", "Old invoice"]);
});

test("changing the title saves it, by voice in the History", async ({ page }) => {
  await openConversation(page);
  expect(await converse(page, "tab work", "change title to plan the away day")).toEqual([
    "Current tab is now Work, which has 3 notes.",
    "The current note's title is now Plan the away day.",
  ]);
  const history = (await (await page.request.get("/api/history")).json()) as { changes: { summary: string }[] };
  expect(history.changes.map((change) => change.summary).filter((summary) => summary.endsWith(" by voice"))).toHaveLength(1);
  await page.getByRole("link", { name: "← Notes" }).click();
  await expectTitles(page, ["Plan the away day", "Read the quarterly report", "Old invoice"]);
});

test("searching by voice is the notes page's search", async ({ page }) => {
  await openConversation(page);
  expect(await converse(page, "tab work", "search for report")).toEqual([
    "Current tab is now Work, which has 3 notes.",
    "Searching for report. Tab Work now filtered to 1 from a total of 3 notes. The current note isn't found by the search. The new current note has title Read the quarterly report.",
  ]);
  await page.getByRole("link", { name: "← Notes" }).click();
  await expect(page.getByRole("searchbox", { name: "Search notes" })).toHaveValue("report");
  // Opened by voice, it doesn't take the focus (on a phone, that would bring up the keyboard).
  await expect(page.getByRole("searchbox", { name: "Search notes" })).not.toBeFocused();
  await expectTitles(page, ["Read the quarterly report"]);

  // Changed on the notes page, Conversation follows it.
  await page.getByRole("searchbox", { name: "Search notes" }).fill("invoice");
  await page.getByRole("tablist", { name: "Tabs", exact: true }).locator(".tab-more-button").click();
  await page.getByRole("menuitem", { name: "Conversation" }).click();
  expect(await converse(page, "current", "find notes containing plan", "clear search", "search for plan", "reset filters")).toEqual([
    "Old invoice. This note is Archived.",
    "Searching for plan. Tab Work now filtered to 1 from a total of 3 notes. The current note isn't found by the search. The new current note has title Plan the team meeting.",
    "Search cleared. Tab Work now has 3 notes.",
    "Searching for plan. Tab Work now filtered to 1 from a total of 3 notes.",
    // "Reset filters" clears the search too.
    "Filters and search cleared. Tab Work has 3 notes.",
  ]);
  await page.getByRole("link", { name: "← Notes" }).click();
  await expect(page.getByRole("searchbox", { name: "Search notes" })).toHaveCount(0);
  await expectTitles(page, ["Plan the team meeting", "Read the quarterly report", "Old invoice"]);
});

test('"reset new" makes every New note Active, by voice in the History', async ({ page }) => {
  await openConversation(page);
  expect(await converse(page, "how many notes are new?", "reset new", "reset new tags", "how many new notes")).toEqual([
    "1 note is New.",
    "1 note made Active.",
    "There were no New notes.",
    "No notes are New.",
  ]);
  const history = (await (await page.request.get("/api/history")).json()) as { changes: { summary: string }[] };
  expect(history.changes.map((change) => change.summary)).toContain("Reset New (1 note made Active) by voice");
  await page.getByRole("link", { name: "← Notes" }).click();
  await expect(noteRow(page, "Buy milk").getByRole("button", { name: "New" })).toHaveCount(0);
});

test('"read details" reads a long note\'s details', async ({ page }) => {
  await openConversation(page);
  expect(await converse(page, "find holiday", "read details", "repeat", "continue", "clear search", "read details")).toEqual([
    "Searching for holiday. Tab All now filtered to 1 from a total of 8 notes. The current note isn't found by the search. The new current note has title Long note: Holiday plans.",
    "Flights.\nHotel.",
    // "Repeat" reads the page just read again.
    "Flights.\nHotel.",
    "There's nothing more to read.",
    "Search cleared. Tab All now has 8 notes.",
    "Flights.\nHotel.",
  ]);
});

test("help and something not understood keep the place while reading details", async ({ page }) => {
  await openConversation(page);
  const replies = await converse(page, "find holiday", "read details", "banana split", "help", "repeat");
  expect(replies[2]).toBe("Sorry, I didn't understand 'banana split'. Say help to hear the commands.");
  expect(replies[3]).toMatch(/^You can say:/);
  expect(replies[4]).toBe("Flights.\nHotel.");
  // A tap while help is spoken just stops it: it isn't a page of the details being paused.
  await expect(mic(page)).toHaveAccessibleName("Listening… tap to stop");
  await say(page, "help");
  await expect(mic(page)).toHaveAccessibleName("Speaking… tap to stop");
  await mic(page).click();
  await expect(mic(page)).toHaveAccessibleName("Tap to speak");
  await expect(lines(page).last()).toHaveText(/^nwsnotes: You can say:/);
  // The place is still kept.
  await mic(page).click();
  await say(page, "go back");
  await expect(lines(page).last()).toHaveText("nwsnotes: Now at the start of the note.");
});

test("a tap part-way through reading details stops it and says it's paused; Repeat reads the page again", async ({ page }) => {
  await openConversation(page);
  await converse(page, "find holiday");
  // Listening again by itself after the reply.
  await expect(mic(page)).toHaveAccessibleName("Listening… tap to stop");
  await say(page, "read details");
  await expect(lines(page).last()).toHaveText("nwsnotes: Flights.\nHotel.");
  await expect(mic(page)).toHaveAccessibleName("Speaking… tap to stop");
  await mic(page).click();
  await expect(lines(page).last()).toHaveText("nwsnotes: Paused. For more, say Continue or Repeat.");
  expect((await spoken(page)).at(-1)?.text).toBe("Paused. For more, say Continue or Repeat.");
  await expect(mic(page)).toHaveAccessibleName("Speaking… tap to stop");
  // Then it listens straight away, so "repeat" needs no tap.
  await finishSpeaking(page);
  await expect(mic(page)).toHaveAccessibleName("Listening… tap to stop");
  const heard = await lines(page).count();
  await say(page, "repeat");
  await expect(lines(page)).toHaveCount(heard + 2);
  await expect(lines(page).last()).toHaveText("nwsnotes: Flights.\nHotel.");
  await finishSpeaking(page);
  // Tapping to stop listening, back to ready.
  await expect(mic(page)).toHaveAccessibleName("Listening… tap to stop");
  await mic(page).click();
  await expect(mic(page)).toHaveAccessibleName("Tap to speak");

  // A tap while saying anything else just stops it.
  await mic(page).click();
  await expect(mic(page)).toHaveAccessibleName("Listening… tap to stop");
  const count = await lines(page).count();
  await say(page, "current tab");
  await expect(lines(page)).toHaveCount(count + 2);
  await mic(page).click();
  await expect(mic(page)).toHaveAccessibleName("Tap to speak");
  await expect(lines(page)).toHaveCount(count + 2);
});

test('"add details" dictates details for the current note, making it a long note', async ({ page }) => {
  await openConversation(page);
  expect(await converse(page, "tab work")).toEqual(["Current tab is now Work, which has 3 notes."]);
  const before = (await lines(page).count()) + 2;
  await say(page, "add details");
  // The conversation makes way for the details, and comes back when they're finished.
  await expect.poll(async () => (await spoken(page)).at(-1)?.text).toBe("Say the details. Tap Finish when you're done.");
  await finishSpeaking(page);
  // It listens for the details: each piece is added to the line, until New line.
  const draft = page.getByRole("region", { name: "Details being dictated" });
  await expect(draft.getByRole("heading")).toHaveText("Details for Plan the team meeting");
  await expect(mic(page)).toHaveAccessibleName("Listening… tap to stop");
  await say(page, "book the");
  await say(page, "room");
  await expect(draft.locator(".conversation-dictated")).toHaveText("Book the room");
  // New line, tapped while listening, ends that listen (adding what it heard), then listens again.
  const listens = () => page.evaluate(() => (window as unknown as { __recognitions: unknown[] }).__recognitions.length);
  const made = await listens();
  await page.getByRole("button", { name: "New line" }).click();
  await expect.poll(listens).toBe(made + 1);
  await say(page, "order lunch");
  await say(page, "undo that");
  await say(page, "stop");
  await expect(draft.locator(".conversation-dictated")).toHaveText("Book the room\nStop");
  await page.getByRole("button", { name: "Undo last" }).click();
  await say(page, "order sandwiches");
  await say(page, "separator");
  await expect(draft.locator(".conversation-dictated")).toHaveText("Book the room\nOrder sandwiches\n---\n");
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(lines(page)).toHaveCount(before + 2);
  expect(await lines(page).nth(before).textContent()).toBe("You: Book the room\nOrder sandwiches\n---");
  expect(await lines(page).last().textContent()).toBe("nwsnotes: Details added: 3 lines.");
  await expect(draft).toHaveCount(0);
  await finishSpeaking(page);

  expect(await converse(page, "add details")).toEqual(['The current note is already a long note. Say "append to details" to add to its details.']);
  const history = (await (await page.request.get("/api/history")).json()) as { changes: { summary: string }[] };
  expect(history.changes.map((change) => change.summary).filter((summary) => summary.endsWith(" by voice"))).toHaveLength(1);
  await page.getByRole("link", { name: "← Notes" }).click();
  await expect(pills(noteRow(page, "Plan the team meeting")).last()).toHaveText("Long (3)");
});

test("a blank line in the details read out is a longer pause: the parts are spoken in turn", async ({ page }) => {
  const created = await page.request.post("/api/notes", { data: { titleText: "Packing list", tagIds: [], detailsText: "Passport\nTickets\n\nCamera" } });
  expect(created.ok()).toBe(true);
  await openConversation(page);
  await converse(page, "find packing");
  await say(page, "read details");
  // Shown with the blank line, and spoken in two parts with a gap between.
  await expect(lines(page).last()).toHaveText("nwsnotes: Passport.\nTickets.\n\nCamera.");
  await expect.poll(async () => (await spoken(page)).at(-1)?.text).toBe("Passport.\nTickets.");
  await finishSpeaking(page);
  await expect(mic(page)).toHaveAccessibleName("Speaking… tap to stop");
  await expect.poll(async () => (await spoken(page)).at(-1)?.text).toBe("Camera.");
  await finishSpeaking(page);
  await expect(mic(page)).toHaveAccessibleName("Listening… tap to stop");
});

test('"append to details" adds dictated text to the end of a long note\'s details', async ({ page }) => {
  await openConversation(page);
  await converse(page, "find holiday");
  await say(page, "append to details");
  await expect.poll(async () => (await spoken(page)).at(-1)?.text).toBe("Say what to add to the end of the details. Tap Finish when you're done.");
  await finishSpeaking(page);
  const draft = page.getByRole("region", { name: "Details being dictated" });
  await expect(draft.getByRole("heading")).toHaveText("Adding to the details of Holiday plans");
  await say(page, "book a taxi");
  await page.getByRole("button", { name: "Finish" }).click();
  await expect(lines(page).last()).toHaveText("nwsnotes: Added 1 line to the details.");
  await finishSpeaking(page);
  expect(await converse(page, "read details")).toEqual(["Flights.\nHotel.\nBook a taxi."]);
});

test("in a tab shown in hierarchy, the commands move through the tree, and add child adds a note inside the current one", async ({ page }) => {
  // Home with Show in hierarchy: Buy milk, a handwritten note, Holiday plans (long, with Book flights inside
  // it) and Garden ideas.
  const data = (await (await page.request.get("/api/notes")).json()) as { tabs: { id: number; name: string }[] };
  const { id, ...home } = data.tabs.find((tab) => tab.name === "Home")!;
  const saved = await page.request.put(`/api/tabs/${id}`, { data: { ...home, hierarchy: true } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await openNotes(page, `/?tab=${id}`);
  await page.getByRole("tablist", { name: "Tabs", exact: true }).locator(".tab-more-button").click();
  await page.getByRole("menuitem", { name: "Conversation" }).click();

  expect(await converse(page, "end", "back", "down", "next", "up", "add child pack bags", "position", "back", "up and next", "top")).toEqual([
    "Moved to the end of 4 notes at the top level.",
    "Long note: Holiday plans. 1 child.",
    "Book flights. Only child, 1 parent in the tree.",
    "There are no more notes at this level. Say up to go to Holiday plans.",
    "Long note: Holiday plans. 1 child.",
    "Added a child note to Holiday plans with title Pack bags. This is now the current note.",
    "You are on 2 of 2 children inside Holiday plans, in tab Home.",
    "Book flights. First child, 1 parent in the tree.",
    "Garden ideas. Tagged with Ideas.",
    "Moved to the start of 4 notes at the top level.",
  ]);

  // Pack bags was saved inside Holiday plans, and the notes page lists it there.
  await page.getByRole("link", { name: "← Notes" }).click();
  await expect(noteRow(page, "Pack bags")).toBeVisible();
  const titles = await noteTitles(page);
  expect(titles.slice(titles.indexOf("Holiday plans"), titles.indexOf("Holiday plans") + 3)).toEqual(["Holiday plans", "Book flights", "Pack bags"]);
});
