import { describe, expect, it } from "vitest";
import { alexaCertUrlIsAmazons, alexaCommandText, spokenDueForSpeech } from "../src/alexa";

describe("alexaCommandText", () => {
  it("puts the intent's command word before what was heard", () => {
    expect(alexaCommandText("AddIntent", " shopping   oat milk ")).toBe("add shopping oat milk");
    expect(alexaCommandText("NewIntent", "buy bread")).toBe("new buy bread");
    expect(alexaCommandText("DueIntent", "tomorrow")).toBe("due tomorrow");
    expect(alexaCommandText("EmailTabIntent", "")).toBe("email tab");
    expect(alexaCommandText("ResetNewIntent", undefined)).toBe("reset new");
  });

  it("knows no other intents", () => {
    expect(alexaCommandText("AMAZON.HelpIntent", "x")).toBeUndefined();
  });
});

describe("alexaCertUrlIsAmazons", () => {
  it("allows Amazon's certificate addresses", () => {
    for (const url of [
      "https://s3.amazonaws.com/echo.api/echo-api-cert.pem",
      "https://S3.AMAZONAWS.COM/echo.api/echo-api-cert.pem",
      "https://s3.amazonaws.com:443/echo.api/echo-api-cert.pem",
      "https://s3.amazonaws.com/echo.api/../echo.api/echo-api-cert.pem",
    ]) {
      expect(alexaCertUrlIsAmazons(url), url).toBe(true);
    }
  });

  it("refuses anything else", () => {
    for (const url of [
      "http://s3.amazonaws.com/echo.api/echo-api-cert.pem",
      "https://notamazon.com/echo.api/echo-api-cert.pem",
      "https://s3.amazonaws.com.evil.com/echo.api/echo-api-cert.pem",
      "https://s3.amazonaws.com:563/echo.api/echo-api-cert.pem",
      "https://s3.amazonaws.com/EcHo.aPi/echo-api-cert.pem",
      "https://s3.amazonaws.com/invalid.path/echo-api-cert.pem",
      "https://s3.amazonaws.com/echo.api/../evil/cert.pem",
      "https://user:pass@s3.amazonaws.com/echo.api/echo-api-cert.pem",
      "not a url",
    ]) {
      expect(alexaCertUrlIsAmazons(url), url).toBe(false);
    }
  });
});

describe("spokenDueForSpeech", () => {
  const now = new Date("2026-12-02T10:00:00Z");

  it("says the date with an ordinal and the time in the 12-hour clock", () => {
    expect(spokenDueForSpeech("2026-12-25T15:00:00Z", now)).toBe("Friday 25th December at 3pm");
    expect(spokenDueForSpeech("2026-12-22T15:30:00Z", now)).toBe("Tuesday 22nd December at 3:30pm");
    expect(spokenDueForSpeech("2026-12-13T09:05:00Z", now)).toBe("Sunday 13th December at 9:05am");
    expect(spokenDueForSpeech("2026-12-11T12:00:00Z", now)).toBe("Friday 11th December at midday");
    expect(spokenDueForSpeech("2026-12-26T00:00:00Z", now)).toBe("Saturday 26th December at midnight");
    expect(spokenDueForSpeech("2026-12-03T12:15:00Z", now)).toBe("Thursday 3rd December at 12:15pm");
  });

  it("adds the year when it isn't this year", () => {
    expect(spokenDueForSpeech("2027-01-05T09:00:00Z", now)).toBe("Tuesday 5th January 2027 at 9am");
  });
});
