import { describe, expect, it } from "vitest";
import { DETAILS_TEXT_MAX_LENGTH, SHARED_NOTE_FALLBACK_TITLE, sharedNote } from "../src/index";

describe("sharedNote", () => {
  it("is undefined when nothing was shared", () => {
    expect(sharedNote({})).toBeUndefined();
    expect(sharedNote({ title: " ", text: "\n \n", url: "" })).toBeUndefined();
  });

  it("makes the text the details, titled with its first line", () => {
    expect(sharedNote({ text: "\n  Shopping list \r\nmilk\r\nbread\n\n" })).toEqual({
      titleText: "Shopping list",
      detailsText: "  Shopping list \nmilk\nbread",
      cut: false,
    });
  });

  it("uses the shared title when there is one", () => {
    expect(sharedNote({ title: "  An  article ", text: "Some text" })).toEqual({ titleText: "An article", detailsText: "Some text", cut: false });
  });

  it("puts the link after the text, unless the text already has it", () => {
    expect(sharedNote({ title: "Page", text: "Look at this", url: "https://example.com/a" })?.detailsText).toBe("Look at this\nhttps://example.com/a");
    expect(sharedNote({ text: "See https://example.com/a", url: "https://example.com/a" })?.detailsText).toBe("See https://example.com/a");
    expect(sharedNote({ url: "https://example.com/a" })).toEqual({ titleText: "https://example.com/a", detailsText: "https://example.com/a", cut: false });
  });

  it("keeps just a title, with empty details", () => {
    expect(sharedNote({ title: "Only a title" })).toEqual({ titleText: "Only a title", detailsText: "", cut: false });
  });

  it("cuts a long first line at a word for the title", () => {
    const line = "word ".repeat(40).trim();
    const { titleText } = sharedNote({ text: line })!;
    expect(titleText.length).toBeLessThanOrEqual(80);
    expect(titleText).toMatch(/^word( word)*…$/);
  });

  it("cuts details longer than a long note allows", () => {
    const result = sharedNote({ text: "a".repeat(DETAILS_TEXT_MAX_LENGTH + 5) })!;
    expect(result.cut).toBe(true);
    expect(result.detailsText.length).toBe(DETAILS_TEXT_MAX_LENGTH);
  });

  it("has a fallback title", () => {
    expect(SHARED_NOTE_FALLBACK_TITLE).toBe("Shared note");
  });
});
