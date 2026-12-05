import { describe, expect, it } from "vitest";
import { parseEditorMessage } from "../src/index";

describe("parseEditorMessage", () => {
  it("accepts each editor message, keeping only its known fields", () => {
    expect(parseEditorMessage({ type: "hello", extra: 1 })).toEqual({ type: "hello" });
    expect(parseEditorMessage({ type: "open", noteId: 5, holding: true, from: "someone else" })).toEqual({ type: "open", noteId: 5, holding: true });
    expect(parseEditorMessage({ type: "claim", noteId: 5 })).toEqual({ type: "claim", noteId: 5 });
    expect(parseEditorMessage({ type: "closed", noteId: 5 })).toEqual({ type: "closed", noteId: 5 });
    expect(parseEditorMessage({ type: "saving", noteId: 5, claim: "abc" })).toEqual({ type: "saving", noteId: 5, claim: "abc" });
    expect(parseEditorMessage({ type: "released", noteId: 5, claim: "abc", lastModifiedDateTime: "2026-01-01T00:00:00.000Z" })).toEqual({
      type: "released",
      noteId: 5,
      claim: "abc",
      lastModifiedDateTime: "2026-01-01T00:00:00.000Z",
    });
    expect(parseEditorMessage({ type: "not-released", noteId: 5, claim: "abc", reason: "question" })).toEqual({
      type: "not-released",
      noteId: 5,
      claim: "abc",
      reason: "question",
    });
  });

  it("refuses other types, including the server's own", () => {
    expect(parseEditorMessage({ type: "data-changed" })).toBeUndefined();
    expect(parseEditorMessage({ type: "page-gone", page: "x" })).toBeUndefined();
    expect(parseEditorMessage({ type: "nope" })).toBeUndefined();
    expect(parseEditorMessage({})).toBeUndefined();
  });

  it("refuses things that aren't objects", () => {
    expect(parseEditorMessage(null)).toBeUndefined();
    expect(parseEditorMessage("claim")).toBeUndefined();
    expect(parseEditorMessage(7)).toBeUndefined();
    expect(parseEditorMessage([])).toBeUndefined();
  });

  it("needs a positive whole note id", () => {
    for (const noteId of [0, -1001, 1.5, "5", null, undefined, Number.NaN, Infinity]) {
      expect(parseEditorMessage({ type: "claim", noteId })).toBeUndefined();
    }
  });

  it("needs the other fields to be the right kind", () => {
    expect(parseEditorMessage({ type: "open", noteId: 5, holding: "yes" })).toBeUndefined();
    expect(parseEditorMessage({ type: "open", noteId: 5 })).toBeUndefined();
    expect(parseEditorMessage({ type: "saving", noteId: 5 })).toBeUndefined();
    expect(parseEditorMessage({ type: "saving", noteId: 5, claim: "" })).toBeUndefined();
    expect(parseEditorMessage({ type: "saving", noteId: 5, claim: "x".repeat(65) })).toBeUndefined();
    expect(parseEditorMessage({ type: "released", noteId: 5, claim: "abc" })).toBeUndefined();
    expect(parseEditorMessage({ type: "not-released", noteId: 5, claim: "abc", reason: "because" })).toBeUndefined();
  });
});
