import { describe, expect, it } from "vitest";
import {
  DETAILS_TEXT_MAX_LENGTH,
  LIFETIME_CATEGORY_ID,
  SHARED_CATEGORY_ID,
  TITLE_MAX_LENGTH,
  apiTagNames,
  mergeTagIds,
  readApiTokenName,
  readIngestRequest,
  resolveTagNames,
  tagNamesOf,
  type Category,
} from "../src/index";

const categories: Category[] = [
  { id: LIFETIME_CATEGORY_ID, name: "Lifetime", multiSelect: false, system: true, tags: [{ id: -10, name: "New" }] },
  { id: 1, name: "Priority", multiSelect: false, tags: [{ id: 11, name: "High" }, { id: 12, name: "Low" }] },
  { id: 2, name: "Topics", multiSelect: true, tags: [{ id: 21, name: "Work" }, { id: 22, name: "Home" }, { id: 23, name: "High" }] },
  { id: SHARED_CATEGORY_ID, name: "Shared with me", multiSelect: true, shared: true, tags: [{ id: 31, name: "Garden", ownerId: 2 }] },
];

describe("readIngestRequest", () => {
  it("reads a regular note", () => {
    expect(readIngestRequest({ title: "  Buy   milk " })).toEqual({ ok: true, value: { title: "Buy milk", tags: [], notify: false, cut: false } });
  });

  it("reads a long note, with Windows line ends made plain", () => {
    const read = readIngestRequest({ title: "Build failed", details: "\r\nLine one\r\n\tLine two\r\n\r\n", tab: " Work ", tags: ["High"], due: "tomorrow 3pm", clientId: "abc", notify: true });
    expect(read).toEqual({
      ok: true,
      value: { title: "Build failed", details: "Line one\n\tLine two", tab: "Work", tags: ["High"], due: "tomorrow 3pm", clientId: "abc", notify: true, cut: false },
    });
  });

  it("takes the title from the details' first line when there's none", () => {
    const read = readIngestRequest({ details: "\n  First  line \nSecond" });
    expect(read.ok && read.value.title).toBe("First line");
    expect(read.ok && read.value.details).toBe("  First  line \nSecond");
  });

  it("makes a long note with no details only when asked", () => {
    expect(readIngestRequest({ title: "A", details: "  " }).ok && (readIngestRequest({ title: "A", details: "  " }) as { value: { details?: string } }).value.details).toBeUndefined();
    const read = readIngestRequest({ title: "A", long: true });
    expect(read.ok && read.value.details).toBe("");
  });

  it("cuts a title and details that are too long", () => {
    const read = readIngestRequest({ title: "word ".repeat(200), details: "x".repeat(DETAILS_TEXT_MAX_LENGTH + 5) });
    if (!read.ok) throw new Error(read.error);
    expect(read.value.cut).toBe(true);
    expect(read.value.title.length).toBeLessThanOrEqual(TITLE_MAX_LENGTH);
    expect(read.value.title.endsWith("…")).toBe(true);
    expect(read.value.details).toHaveLength(DETAILS_TEXT_MAX_LENGTH);
  });

  it("accepts one tag as text", () => {
    const read = readIngestRequest({ title: "A", tags: "Work" });
    expect(read.ok && read.value.tags).toEqual(["Work"]);
  });

  it("refuses what isn't a note", () => {
    expect(readIngestRequest(undefined).ok).toBe(false);
    expect(readIngestRequest([]).ok).toBe(false);
    expect(readIngestRequest({}).ok).toBe(false);
    expect(readIngestRequest({ title: " " }).ok).toBe(false);
    expect(readIngestRequest({ title: 5 })).toEqual({ ok: false, error: '"title" must be text.' });
    expect(readIngestRequest({ title: "A", notify: "yes" })).toEqual({ ok: false, error: '"notify" must be true or false.' });
    expect(readIngestRequest({ title: "A", tags: [1] })).toEqual({ ok: false, error: '"tags" must be a list of tag names.' });
    expect(readIngestRequest({ title: "A", colour: "red" }).ok).toBe(false);
    expect(readIngestRequest({ title: "A", clientId: "x".repeat(501) }).ok).toBe(false);
  });
});

describe("readApiTokenName", () => {
  it("tidies the name and checks its length", () => {
    expect(readApiTokenName("  Outlook   macro ")).toEqual({ ok: true, name: "Outlook macro" });
    expect(readApiTokenName("").ok).toBe(false);
    expect(readApiTokenName(undefined).ok).toBe(false);
    expect(readApiTokenName("x".repeat(61)).ok).toBe(false);
  });
});

describe("tag names", () => {
  it("lists only the person's own tags", () => {
    expect(apiTagNames(categories)).toEqual(["Priority: High", "Priority: Low", "Topics: Work", "Topics: Home", "Topics: High"]);
  });

  it("finds tags by name, ignoring case, or by category and name", () => {
    expect(resolveTagNames(["work", " HOME "], categories)).toEqual({ ok: true, tagIds: [21, 22] });
    expect(resolveTagNames(["Priority: High", "topics:high"], categories)).toEqual({ ok: true, tagIds: [11, 23] });
  });

  it("says which name is unknown or could be more than one tag", () => {
    expect(resolveTagNames(["Nope"], categories)).toEqual({ ok: false, error: 'No tag called "Nope".' });
    expect(resolveTagNames(["High"], categories)).toEqual({ ok: false, error: 'Several categories have a tag called "High": say which, e.g. "Category: High".' });
    expect(resolveTagNames(["New"], categories).ok).toBe(false);
    expect(resolveTagNames(["Garden"], categories).ok).toBe(false);
  });

  it("lets a named tag replace the tab's in a category that allows only one", () => {
    expect(mergeTagIds([11, 21], [12], categories)).toEqual([21, 12]);
    expect(mergeTagIds([11, 21], [22], categories)).toEqual([11, 21, 22]);
  });

  it("names a note's tags", () => {
    expect(tagNamesOf([-10, 12, 21, 31], categories)).toEqual(["Priority: Low", "Topics: Work"]);
  });
});
