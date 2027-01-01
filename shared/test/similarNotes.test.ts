import { describe, expect, it } from "vitest";
import { findSimilarNotes, similarTitleParts, similarWordsOf, wholeWordsTyped, type Note } from "../src";
import { note } from "./helpers";

const notes: Note[] = [
  note({ id: 1, titleText: "Fix the dripping kitchen tap", createdDateTime: "2026-12-02T09:00:00.000Z" }),
  note({ id: 2, titleText: "Kitchen tap washer - check size", createdDateTime: "2026-12-10T09:00:00.000Z" }),
  note({ id: 3, titleText: "Replaced kitchen taps' cartridge", createdDateTime: "2026-10-03T09:00:00.000Z" }),
  note({ id: 4, titleText: "Paint the kitchen", createdDateTime: "2026-12-04T09:00:00.000Z" }),
  note({ id: 5, titleText: "Buy milk", createdDateTime: "2026-12-05T09:00:00.000Z" }),
];
const nowhere = () => false;
const ids = (found: { note: Note }[]) => found.map((match) => match.note.id);

describe("wholeWordsTyped", () => {
  it("waits for two whole words, each followed by a space", () => {
    expect(wholeWordsTyped("Kitchen")).toBeUndefined();
    expect(wholeWordsTyped("Kitchen ")).toBeUndefined();
    expect(wholeWordsTyped("Kitchen tap")).toBeUndefined();
    expect(wholeWordsTyped("Kitchen tap ")).toBe("Kitchen tap ");
  });

  it("leaves out a word still being typed", () => {
    expect(wholeWordsTyped("Kitchen tap dri")).toBe("Kitchen tap ");
  });

  it("counts common words towards the two, and punctuation as a gap", () => {
    expect(wholeWordsTyped("Fix the ")).toBe("Fix the ");
    expect(wholeWordsTyped("Kitchen-tap,")).toBe("Kitchen-tap,");
  });
});

describe("similarWordsOf", () => {
  it("leaves out common words and single letters, in lower case, plurals as singular", () => {
    expect([...similarWordsOf("Fix the Taps in a *kitchen*")]).toEqual(["fix", "tap", "kitchen"]);
  });

  it("keeps words ending in ss, and short words ending in s", () => {
    expect([...similarWordsOf("glass bus gas")]).toEqual(["glass", "bus", "gas"]);
  });
});

describe("findSimilarNotes", () => {
  it("finds notes with at least two words in common", () => {
    expect(ids(findSimilarNotes("Kitchen tap still dripping ", notes, nowhere))).toEqual([1, 2, 3]);
  });

  it("doesn't count a single word in common", () => {
    expect(ids(findSimilarNotes("Kitchen floor needs mopping ", notes, nowhere))).toEqual([]);
  });

  it("finds nothing until two whole words are typed", () => {
    expect(findSimilarNotes("Kitchen tap", notes, nowhere)).toEqual([]);
  });

  it("puts notes not on the current tab first, then more words in common, then newest", () => {
    const onTab = (found: Note) => found.id === 1;
    // Note 1 has three words in common, but it's on the tab already.
    expect(ids(findSimilarNotes("Dripping kitchen tap again ", notes, onTab))).toEqual([2, 3, 1]);
    // Off the tab: note 1 first, with three words in common; then newest first.
    expect(ids(findSimilarNotes("Dripping kitchen tap again ", notes, nowhere))).toEqual([1, 2, 3]);
  });

  it("shows at most three", () => {
    const many = [1, 2, 3, 4, 5].map((id) => note({ id, titleText: `Kitchen tap ${id}` }));
    expect(findSimilarNotes("Kitchen tap ", many, nowhere)).toHaveLength(3);
  });

  it("leaves out handwritten notes", () => {
    const written = note({ id: 9, titleText: undefined, titleImage: "data:image/png;base64,AAAA" });
    expect(findSimilarNotes("Kitchen tap ", [written], nowhere)).toEqual([]);
  });

  it("says which words are in common and whether it's on the current tab", () => {
    const found = findSimilarNotes("Kitchen tap ", [notes[0]!], () => true);
    expect(found).toHaveLength(1);
    expect([...found[0]!.words]).toEqual(["kitchen", "tap"]);
    expect(found[0]!.inCurrentTab).toBe(true);
  });
});

describe("similarTitleParts", () => {
  it("marks the words in common, keeping the title as it was", () => {
    const parts = similarTitleParts("Replaced kitchen Taps' cartridge", new Set(["kitchen", "tap"]));
    expect(parts).toEqual([
      { text: "Replaced ", match: false },
      { text: "kitchen", match: true },
      { text: " ", match: false },
      { text: "Taps", match: true },
      { text: "' cartridge", match: false },
    ]);
    expect(parts.map((part) => part.text).join("")).toBe("Replaced kitchen Taps' cartridge");
  });
});
