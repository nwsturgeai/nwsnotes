import { describe, expect, it } from "vitest";
import { suggestedLongNoteTitle } from "../src/index";

describe("suggestedLongNoteTitle", () => {
  it("is the tab name, the date as YYYYMMDD and the time as HH:mm", () => {
    expect(suggestedLongNoteTitle("Work", new Date(2026, 11, 8, 14, 37))).toBe("Work 20261208 14:37");
  });

  it("pads single-digit months, days, hours and minutes", () => {
    expect(suggestedLongNoteTitle("All", new Date(2027, 0, 3, 7, 5))).toBe("All 20270103 07:05");
  });

  it("uses a 24-hour clock, with midnight as 00", () => {
    expect(suggestedLongNoteTitle("Home", new Date(2026, 5, 30, 0, 0))).toBe("Home 20260630 00:00");
    expect(suggestedLongNoteTitle("Home", new Date(2026, 5, 30, 23, 59))).toBe("Home 20260630 23:59");
  });
});
