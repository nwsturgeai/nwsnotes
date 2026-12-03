import { describe, expect, it } from "vitest";
import { addDays, formatSpokenDue, fromUkClock, readSpokenDue, spokenDueWords, ukClock } from "../src/spokenDue";

/** Wednesday 2 December 2026, 10:00 in the UK (GMT, so also 10:00 UTC). */
const NOW = new Date("2026-12-02T10:00:00Z");

/** The due date read from `text`, as an ISO string, failing the test if it wasn't read. */
function due(text: string, now = NOW): string {
  const result = readSpokenDue(text, now);
  if (!result.ok) throw new Error(`"${text}" wasn't read: ${result.reason}`);
  return result.dueDateTime;
}

describe("ukClock and fromUkClock", () => {
  it("reads GMT in winter and BST in summer", () => {
    expect(ukClock(new Date("2026-12-02T10:00:00Z"))).toEqual({ year: 2026, month: 12, day: 2, hour: 10, minute: 0, weekday: 3 });
    expect(ukClock(new Date("2026-07-01T10:00:00Z"))).toMatchObject({ hour: 11, weekday: 3 });
  });

  it("turns a UK clock time back into the moment, either side of the clocks changing", () => {
    // British Summer Time starts on 29 March 2026 and ends on 25 October 2026.
    expect(fromUkClock(2026, 3, 28, 12, 0).toISOString()).toBe("2026-03-28T12:00:00.000Z");
    expect(fromUkClock(2026, 3, 30, 12, 0).toISOString()).toBe("2026-03-30T11:00:00.000Z");
    expect(fromUkClock(2026, 10, 24, 12, 0).toISOString()).toBe("2026-10-24T11:00:00.000Z");
    expect(fromUkClock(2026, 10, 26, 12, 0).toISOString()).toBe("2026-10-26T12:00:00.000Z");
  });

  it("adds days across month and year ends", () => {
    expect(addDays({ year: 2026, month: 12, day: 31 }, 1)).toEqual({ year: 2027, month: 1, day: 1 });
    expect(addDays({ year: 2028, month: 2, day: 28 }, 1)).toEqual({ year: 2028, month: 2, day: 29 });
  });
});

describe("formatSpokenDue", () => {
  it("shows the weekday, date and time, with the year only when it isn't this year", () => {
    expect(formatSpokenDue("2026-12-25T15:00:00Z", NOW)).toBe("Fri 25/12 15:00");
    expect(formatSpokenDue("2027-01-05T09:00:00Z", NOW)).toBe("Tue 05/01/27 09:00");
  });

  it("shows UK time in summer", () => {
    expect(formatSpokenDue("2026-07-01T14:30:00Z", new Date("2026-06-01T00:00:00Z"))).toBe("Wed 01/07 15:30");
  });
});

describe("spokenDueWords", () => {
  it("turns numbers in words into digits", () => {
    expect(spokenDueWords("twenty five December")).toEqual(["25", "december"]);
    expect(spokenDueWords("fifteen hundred")).toEqual(["1500"]);
    expect(spokenDueWords("nine oh five")).toEqual(["9", "05"]);
    expect(spokenDueWords("the twenty first")).toEqual(["the", "21"]);
  });

  it("tidies am/pm, o'clock, ordinals and punctuation", () => {
    expect(spokenDueWords("3 p.m.")).toEqual(["3", "pm"]);
    expect(spokenDueWords("3p.m.")).toEqual(["3", "pm"]);
    expect(spokenDueWords("spam, camp")).toEqual(["spam", "camp"]);
    expect(spokenDueWords("3PM")).toEqual(["3", "pm"]);
    expect(spokenDueWords("Three O'Clock")).toEqual(["3", "oclock"]);
    expect(spokenDueWords("25th, December!")).toEqual(["25", "december"]);
    expect(spokenDueWords("at 3:30.")).toEqual(["at", "3:30"]);
    expect(spokenDueWords("on 25/12")).toEqual(["on", "25/12"]);
  });
});

describe("readSpokenDue", () => {
  it("reads a.m. and p.m. with any spacing and full stops", () => {
    for (const text of ["3pm", "3 pm", "3PM", "3 p.m.", "3p.m.", "3 p. m.", "3p.m"]) {
      expect(due(text), text).toBe("2026-12-02T15:00:00.000Z");
    }
    expect(due("10a.m. tomorrow")).toBe("2026-12-03T10:00:00.000Z");
  });

  it("reads days with no time as 20:00", () => {
    expect(due("tomorrow")).toBe("2026-12-03T20:00:00.000Z");
    expect(due("day after tomorrow")).toBe("2026-12-04T20:00:00.000Z");
    expect(due("25th December")).toBe("2026-12-25T20:00:00.000Z");
    expect(due("December the 25th")).toBe("2026-12-25T20:00:00.000Z");
  });

  it("reads parts of the day", () => {
    expect(due("tonight")).toBe("2026-12-02T20:00:00.000Z");
    expect(due("tomorrow morning")).toBe("2026-12-03T09:00:00.000Z");
    expect(due("tomorrow afternoon")).toBe("2026-12-03T15:00:00.000Z");
    expect(due("3 in the afternoon")).toBe("2026-12-02T15:00:00.000Z");
  });

  it("reads times in many forms", () => {
    expect(due("tomorrow at 3pm")).toBe("2026-12-03T15:00:00.000Z");
    expect(due("15:00")).toBe("2026-12-02T15:00:00.000Z");
    expect(due("1500")).toBe("2026-12-02T15:00:00.000Z");
    expect(due("3:30pm")).toBe("2026-12-02T15:30:00.000Z");
    expect(due("half past 3")).toBe("2026-12-02T15:30:00.000Z");
    expect(due("quarter to 4")).toBe("2026-12-02T15:45:00.000Z");
    expect(due("20 past 11")).toBe("2026-12-02T11:20:00.000Z");
    expect(due("noon tomorrow")).toBe("2026-12-03T12:00:00.000Z");
    expect(due("twenty five december at fifteen hundred")).toBe("2026-12-25T15:00:00.000Z");
  });

  it("takes an hour with no am or pm to be between 7am and 6pm", () => {
    expect(due("tomorrow at 7")).toBe("2026-12-03T07:00:00.000Z");
    expect(due("tomorrow at 11")).toBe("2026-12-03T11:00:00.000Z");
    expect(due("tomorrow at 12")).toBe("2026-12-03T12:00:00.000Z");
    expect(due("tomorrow at 6")).toBe("2026-12-03T18:00:00.000Z");
    expect(due("tomorrow at 6am")).toBe("2026-12-03T06:00:00.000Z");
  });

  it("treats a leading 0 or four digits as the 24-hour clock", () => {
    expect(due("tomorrow 06:30")).toBe("2026-12-03T06:30:00.000Z");
    expect(due("tomorrow 0630")).toBe("2026-12-03T06:30:00.000Z");
  });

  it("moves a time that has passed today to tomorrow", () => {
    expect(due("9am")).toBe("2026-12-03T09:00:00.000Z");
    expect(due("nine oh five")).toBe("2026-12-03T09:05:00.000Z");
    expect(due("09:30")).toBe("2026-12-03T09:30:00.000Z");
  });

  it("reads days of the week as the next one, a week today if it's today", () => {
    expect(due("Friday")).toBe("2026-12-04T20:00:00.000Z");
    expect(due("Friday at 3pm")).toBe("2026-12-04T15:00:00.000Z");
    expect(due("Wednesday")).toBe("2026-12-09T20:00:00.000Z");
  });

  it("checks a day of the week given with a date", () => {
    expect(due("Saturday 5 December")).toBe("2026-12-05T20:00:00.000Z");
    expect(readSpokenDue("Friday 5 December", NOW)).toEqual({ ok: false, reason: "unclear" });
  });

  it("reads dates with no year as the next one", () => {
    expect(due("1 November")).toBe("2027-11-01T20:00:00.000Z");
    expect(due("25/12 at 9am")).toBe("2026-12-25T09:00:00.000Z");
    expect(due("5/1/27")).toBe("2027-01-05T20:00:00.000Z");
    expect(due("25 December 2027")).toBe("2027-12-25T20:00:00.000Z");
  });

  it("uses British Summer Time in summer", () => {
    expect(due("1 July at 3pm")).toBe("2027-07-01T14:00:00.000Z");
  });

  it("reads midnight as the end of the day it names", () => {
    expect(due("midnight")).toBe("2026-12-03T00:00:00.000Z");
    expect(due("tomorrow midnight")).toBe("2026-12-04T00:00:00.000Z");
  });

  it("refuses times that have passed", () => {
    expect(readSpokenDue("today at 9am", NOW)).toEqual({ ok: false, reason: "past", dueDateTime: "2026-12-02T09:00:00.000Z" });
    expect(readSpokenDue("2/12/2026 9am", NOW)).toMatchObject({ ok: false, reason: "past" });
  });

  it("refuses what it can't read", () => {
    for (const text of ["", "banana", "31 April", "today tomorrow", "13am", "3pm 4pm", "half to 4", "tomorrow morning evening", "25:00"]) {
      expect(readSpokenDue(text, NOW), text).toEqual({ ok: false, reason: "unclear" });
    }
  });
});
