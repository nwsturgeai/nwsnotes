import type { Page } from "@playwright/test";
import { expect, openNotes, test } from "./fixtures";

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

  // "← Notes" goes back to the tab it came from.
  await page.getByRole("link", { name: "← Notes" }).click();
  await expect(page).toHaveURL(/\/$/);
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

  await say(page, "add milk to shopping");
  const reply = "I heard: add milk to shopping. Voice commands aren't set up yet.";
  await expect(lines(page)).toHaveText(["You: add milk to shopping", `nwsnotes: ${reply}`]);
  await expect(lines(page).nth(0)).toHaveClass(/\bme\b/);
  await expect(lines(page).nth(1)).toHaveClass(/\bnwsnotes\b/);
  expect(await spoken(page)).toEqual([{ text: reply, lang: "en-GB" }]);
  await expect(mic(page)).toHaveAccessibleName("Speaking… tap to stop");

  await finishSpeaking(page);
  await expect(mic(page)).toHaveAccessibleName("Tap to speak");

  // The newest lines go at the bottom.
  await mic(page).click();
  await say(page, "hello");
  await expect(lines(page)).toHaveCount(4);
  await expect(lines(page).nth(2)).toHaveText("You: hello");

  // Tapping while it speaks stops it.
  await mic(page).click();
  await expect(mic(page)).toHaveAccessibleName("Tap to speak");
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
