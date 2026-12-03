import { describe, expect, it } from "vitest";
import {
  dueNotUnderstoodReply,
  emailedReply,
  emailTabTarget,
  fitsOneSms,
  formatPhoneNumber,
  matchSpokenTab,
  nameClashesWithSpokenName,
  normaliseSpoken,
  notSavedReply,
  readSmsCommand,
  resetNewReply,
  savedReply,
  smsLength,
  SPOKEN_NAME_MAX_LENGTH,
  spokenNameError,
  type SpokenTab,
} from "../src/sms";

const SHOPPING = { id: 1, name: "Shopping" };
const KIDS = { id: 2, name: "Kids' stuff", spokenName: "kids" };
const SHOP = { id: 3, name: "Shop" };
const TABS: SpokenTab[] = [SHOPPING, KIDS, SHOP];

describe("normaliseSpoken", () => {
  it("ignores case and punctuation, and reads & as and", () => {
    expect(normaliseSpoken("Kids' stuff")).toBe("kids stuff");
    expect(normaliseSpoken("kids, stuff.")).toBe("kids stuff");
    expect(normaliseSpoken("Fish & Chips")).toBe("fish and chips");
  });
});

describe("matchSpokenTab", () => {
  it("finds the tab a text starts with, and capitalises the rest as the title", () => {
    expect(matchSpokenTab("Shopping, oat milk", TABS)).toEqual({ tab: SHOPPING, title: "Oat milk" });
    expect(matchSpokenTab("shop eggs", TABS)).toEqual({ tab: SHOP, title: "Eggs" });
  });

  it("matches a spoken name, and prefers the longest exact match", () => {
    expect(matchSpokenTab("kids, lunch", TABS)).toEqual({ tab: KIDS, title: "Lunch" });
    expect(matchSpokenTab("kids stuff lunchboxes", TABS)).toEqual({ tab: KIDS, title: "Lunchboxes" });
  });

  it("allows the word tab before the name", () => {
    expect(matchSpokenTab("Tab shopping bread", TABS)).toEqual({ tab: SHOPPING, title: "Bread" });
  });

  it("allows dictation slips that point to one tab", () => {
    expect(matchSpokenTab("Shoping milk", TABS)).toEqual({ tab: SHOPPING, title: "Milk" });
    expect(matchSpokenTab("shops", TABS)).toEqual({ tab: SHOP, title: "" });
  });

  it("makes the whole text the title when no tab matches", () => {
    expect(matchSpokenTab("  milk and eggs ", TABS)).toEqual({ title: "Milk and eggs" });
  });

  it("matches no tab when two tie exactly", () => {
    expect(matchSpokenTab("home bins", [{ id: 1, name: "Home" }, { id: 2, name: "home" }])).toEqual({ title: "Home bins" });
  });
});

describe("spokenNameError and nameClashesWithSpokenName", () => {
  it("allows a new, distinct name", () => {
    expect(spokenNameError("groceries", "Shopping", [KIDS, SHOP])).toBeUndefined();
  });

  it("refuses names that are too long, empty, reserved or already used", () => {
    expect(spokenNameError("x".repeat(SPOKEN_NAME_MAX_LENGTH + 1), "Shopping", [])).toMatch(/maximum is 40/);
    expect(spokenNameError("!!!", "Shopping", [])).toMatch(/at least one letter/);
    expect(spokenNameError("All", "Shopping", [])).toMatch(/can't be "All"/);
    expect(spokenNameError("Tab", "Shopping", [])).toMatch(/can't be "tab"/);
    expect(spokenNameError("shopping!", "Shopping", [])).toMatch(/same as the tab's name/);
    expect(spokenNameError("shop", "Shopping", [KIDS, SHOP])).toMatch(/Another tab already uses that name \("Shop"\)/);
    expect(spokenNameError("Kids", "Shopping", [KIDS, SHOP])).toMatch(/\("Kids' stuff"\)/);
  });

  it("finds a tab whose spoken name a new tab name would clash with", () => {
    expect(nameClashesWithSpokenName("KIDS", TABS)).toBe(KIDS);
    expect(nameClashesWithSpokenName("Shop", TABS)).toBeUndefined();
  });
});

describe("SMS lengths", () => {
  it("counts the standard alphabet as one, its extension as two, and anything else as a 70-character text", () => {
    expect(smsLength("hello")).toEqual({ used: 5, max: 160 });
    expect(smsLength("€5")).toEqual({ used: 3, max: 160 });
    expect(smsLength("hi 😀")).toEqual({ used: 5, max: 70 });
  });

  it("knows whether a text fits in one SMS", () => {
    expect(fitsOneSms("a".repeat(160))).toBe(true);
    expect(fitsOneSms("a".repeat(161))).toBe(false);
    expect(fitsOneSms("😀".repeat(35))).toBe(true);
    expect(fitsOneSms("😀".repeat(36))).toBe(false);
  });
});

describe("replies", () => {
  it("quotes the note in full when it fits", () => {
    expect(notSavedReply("  Buy   milk ", "too many notes")).toBe('Not saved: "Buy milk" - too many notes');
    expect(savedReply("Shopping", "Milk", false)).toBe('Saved to Shopping: "Milk"');
    expect(savedReply("Shopping", "Milk", true)).toBe('Saved to Shopping, cut short: "Milk"');
    expect(dueNotUnderstoodReply("banana")).toBe('Not set: couldn\'t understand "banana" as a date and time.');
  });

  it("cuts the quote short so the reply fits one SMS", () => {
    const reply = notSavedReply("word ".repeat(100), "too many notes");
    expect(fitsOneSms(reply)).toBe(true);
    expect(reply).toMatch(/^Not saved: "word word .*\.\.\." - too many notes$/);
    expect(fitsOneSms(notSavedReply("word ".repeat(100), "x"))).toBe(true);
  });

  it("falls back when not even the heading fits", () => {
    expect(notSavedReply("note", "r".repeat(200))).toBe(`Not saved: ${"r".repeat(200)}`);
    expect(savedReply("T".repeat(200), "Milk", false)).toBe("Saved.");
  });

  it("counts notes in words", () => {
    expect(resetNewReply(0)).toBe("Reset New: there were no New notes.");
    expect(resetNewReply(1)).toBe("Reset New: 1 note made Active.");
    expect(resetNewReply(3)).toBe("Reset New: 3 notes made Active.");
  });

  it("leaves the email address out of a tab-email reply when it doesn't fit", () => {
    expect(emailedReply("Shopping", 1, "pat@example.com")).toBe("Emailed Shopping (1 note) to pat@example.com.");
    expect(emailedReply("Shopping", 2, `${"p".repeat(160)}@example.com`)).toBe("Emailed Shopping (2 notes).");
    expect(emailedReply("S".repeat(160), 2, "pat@example.com")).toBe("Emailed (2 notes).");
  });

  it("formats UK mobile numbers, and leaves others as they are", () => {
    expect(formatPhoneNumber("+447700900123")).toBe("07700 900123");
    expect(formatPhoneNumber("+15551234567")).toBe("+15551234567");
  });
});

describe("readSmsCommand", () => {
  it("reads each command word, in any case and with any punctuation", () => {
    expect(readSmsCommand("Add shopping, milk")).toEqual({ command: "add", rest: "shopping, milk" });
    expect(readSmsCommand("new, buy bread")).toEqual({ command: "new", title: "Buy bread" });
    expect(readSmsCommand("Due tomorrow 3pm")).toEqual({ command: "due", when: "tomorrow 3pm" });
    expect(readSmsCommand("Due date: Friday")).toEqual({ command: "due", when: "Friday" });
    expect(readSmsCommand("Due")).toEqual({ command: "due", when: "" });
    expect(readSmsCommand("RESET NEW.")).toEqual({ command: "reset-new" });
    expect(readSmsCommand("Email tab shopping")).toEqual({ command: "email-tab", named: "shopping" });
  });

  it("accepts the ways dictation may write the command", () => {
    expect(readSmsCommand("Do you tomorrow")).toEqual({ command: "due", when: "tomorrow" });
    expect(readSmsCommand("Do you date Friday")).toEqual({ command: "due", when: "Friday" });
    expect(readSmsCommand("E-mail tab all")).toEqual({ command: "email-tab", named: "all" });
  });

  it("treats anything else as a plain note", () => {
    expect(readSmsCommand("Buy milk")).toEqual({ command: "none" });
    expect(readSmsCommand("Reset the boiler timer")).toEqual({ command: "none" });
    expect(readSmsCommand("Do the washing")).toEqual({ command: "none" });
    expect(readSmsCommand("Email Pat")).toEqual({ command: "none" });
    expect(readSmsCommand("")).toEqual({ command: "none" });
  });
});

describe("emailTabTarget", () => {
  it("finds the tab named, or All", () => {
    expect(emailTabTarget("shopping", TABS)).toBe(SHOPPING);
    expect(emailTabTarget("kids", TABS)).toBe(KIDS);
    expect(emailTabTarget("All", TABS)).toBe("all");
    expect(emailTabTarget("tab all", TABS)).toBe("all");
  });

  it("names no tab when there are extra words or nothing", () => {
    expect(emailTabTarget("shopping please", TABS)).toBeUndefined();
    expect(emailTabTarget("", TABS)).toBeUndefined();
    expect(emailTabTarget("garden", TABS)).toBeUndefined();
  });
});
