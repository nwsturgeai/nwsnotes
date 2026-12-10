import { describe, expect, it } from "vitest";
import { binExpired, LIFETIME_ACTIVE, LIFETIME_BIN, LIFETIME_NEW, newExpired, validBinDays, validNewDays, withBinnedTime, type Note } from "../src/index";

function note(lifetime: number, binnedDateTime?: string): Note {
  return {
    id: 1,
    titleText: "Note",
    createdDateTime: "2026-01-01T00:00:00.000Z",
    lastModifiedDateTime: "2026-01-01T00:00:00.000Z",
    tagsChangedDateTime: "2026-01-01T00:00:00.000Z",
    tagIds: [lifetime],
    ...(binnedDateTime !== undefined && { binnedDateTime }),
  };
}

const NOW = "2026-03-01T12:00:00.000Z";
const EARLIER = "2026-02-01T12:00:00.000Z";

describe("validBinDays", () => {
  it("takes whole numbers from 1 to 90", () => {
    expect(validBinDays(1)).toBe(1);
    expect(validBinDays(30)).toBe(30);
    expect(validBinDays(90)).toBe(90);
  });

  it("refuses anything else", () => {
    for (const raw of [0, 91, -5, 2.5, "30", null, undefined, Number.NaN]) expect(validBinDays(raw)).toBeUndefined();
  });
});

describe("withBinnedTime", () => {
  it("gives a note that has just gone into the Bin the time now", () => {
    expect(withBinnedTime(note(LIFETIME_BIN), note(LIFETIME_ACTIVE), NOW).binnedDateTime).toBe(NOW);
  });

  it("keeps the time of a note that stays in the Bin", () => {
    expect(withBinnedTime(note(LIFETIME_BIN), note(LIFETIME_BIN, EARLIER), NOW).binnedDateTime).toBe(EARLIER);
  });

  it("ignores a time the note arrives with: only the stored one counts", () => {
    expect(withBinnedTime(note(LIFETIME_BIN, EARLIER), note(LIFETIME_ACTIVE), NOW).binnedDateTime).toBe(NOW);
    expect(withBinnedTime(note(LIFETIME_BIN, "2025-01-01T00:00:00.000Z"), note(LIFETIME_BIN, EARLIER), NOW).binnedDateTime).toBe(EARLIER);
  });

  it("starts the clock again for a note that comes back in the Bin (e.g. from the History)", () => {
    expect(withBinnedTime(note(LIFETIME_BIN, EARLIER), undefined, NOW).binnedDateTime).toBe(NOW);
  });

  it("gives a note already in the Bin without a time the time now", () => {
    expect(withBinnedTime(note(LIFETIME_BIN), note(LIFETIME_BIN), NOW).binnedDateTime).toBe(NOW);
  });

  it("takes the time off a note that leaves the Bin", () => {
    const out = withBinnedTime(note(LIFETIME_ACTIVE, EARLIER), note(LIFETIME_BIN, EARLIER), NOW);
    expect("binnedDateTime" in out).toBe(false);
  });

  it("returns the same note when nothing changes", () => {
    const active = note(LIFETIME_ACTIVE);
    expect(withBinnedTime(active, active, NOW)).toBe(active);
    const binned = note(LIFETIME_BIN, EARLIER);
    expect(withBinnedTime(binned, binned, NOW)).toBe(binned);
  });
});

describe("binExpired", () => {
  it("is due once the note has been in the Bin for the number of days", () => {
    const binned = note(LIFETIME_BIN, "2026-02-01T12:00:00.000Z");
    expect(binExpired(binned, 28, new Date("2026-03-01T11:59:59.999Z"))).toBe(false);
    expect(binExpired(binned, 28, new Date("2026-03-01T12:00:00.000Z"))).toBe(true);
    expect(binExpired(binned, 30, new Date("2026-03-01T12:00:00.000Z"))).toBe(false);
  });

  it("never deletes a note that isn't in the Bin, or has no time", () => {
    expect(binExpired(note(LIFETIME_ACTIVE, EARLIER), 1, new Date(NOW))).toBe(false);
    expect(binExpired(note(LIFETIME_BIN), 1, new Date(NOW))).toBe(false);
  });
});

describe("validNewDays", () => {
  it("takes whole numbers from 1 to 30, and refuses anything else", () => {
    for (const days of [1, 7, 30]) expect(validNewDays(days)).toBe(days);
    for (const raw of [0, 31, 1.5, "7", null, undefined]) expect(validNewDays(raw)).toBeUndefined();
  });
});

describe("newExpired", () => {
  it("is due once a New note was created the number of days ago", () => {
    const fresh = { ...note(LIFETIME_NEW), createdDateTime: "2026-02-22T12:00:00.000Z" };
    expect(newExpired(fresh, 7, new Date("2026-03-01T11:59:59.999Z"))).toBe(false);
    expect(newExpired(fresh, 7, new Date("2026-03-01T12:00:00.000Z"))).toBe(true);
  });

  it("leaves notes that aren't New", () => {
    for (const lifetime of [LIFETIME_ACTIVE, LIFETIME_BIN]) expect(newExpired(note(lifetime), 1, new Date(NOW))).toBe(false);
  });
});
