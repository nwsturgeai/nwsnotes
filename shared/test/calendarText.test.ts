import { describe, expect, it } from "vitest";
import {
  descriptionText,
  hashtagOf,
  hashtagText,
  isAllDayTime,
  isTagsLine,
  joinDescription,
  sameHashtag,
  splitDescription,
  tagForHashtag,
  takeTitleHashtags,
} from "../src/calendarText";

describe("hashtags", () => {
  it("writes a tag as a hashtag with underscores for spaces", () => {
    expect(hashtagOf(" Garden  ideas ")).toBe("#Garden_ideas");
  });

  it("reads a hashtag's text, leaving out a comma or full stop at the end", () => {
    expect(hashtagText("#garden")).toBe("garden");
    expect(hashtagText("#garden,")).toBe("garden");
    expect(hashtagText("#urgent#")).toBeUndefined();
    expect(hashtagText("#")).toBeUndefined();
    expect(hashtagText("#.")).toBeUndefined();
    expect(hashtagText("garden")).toBeUndefined();
  });

  it("matches tags in any case, with underscores and spaces the same", () => {
    const tags = [{ name: "Shopping" }, { name: "Garden ideas" }];
    expect(tagForHashtag("garden_IDEAS", tags)).toBe(tags[1]);
    expect(tagForHashtag("garden", tags)).toBeUndefined();
    expect(sameHashtag("Garden_ideas", "garden ideas")).toBe(true);
  });

  it("knows a tags line has only hashtags", () => {
    expect(isTagsLine("#a #b_c")).toBe(true);
    expect(isTagsLine("  #a  ")).toBe(true);
    expect(isTagsLine("#a b")).toBe(false);
    expect(isTagsLine("")).toBe(false);
  });

  it("takes the hashtags that name a tag out of a title", () => {
    expect(takeTitleHashtags("Plant bulbs #garden #later", (text) => text === "garden")).toEqual({
      title: "Plant bulbs #later",
      tagWords: ["#garden"],
    });
  });
});

describe("event descriptions", () => {
  it("splits off the tags line and the blank line after it", () => {
    expect(splitDescription("#a #b\r\n\r\nBody\nmore\n")).toEqual({ tagWords: ["#a", "#b"], body: "Body\nmore" });
    expect(splitDescription("Just a body")).toEqual({ tagWords: [], body: "Just a body" });
    expect(splitDescription("\n#a #b")).toEqual({ tagWords: [], body: "#a #b" });
  });

  it("joins the tags line and body, guarding a body that looks like tags", () => {
    expect(joinDescription(["#a"], "Body")).toBe("#a\n\nBody");
    expect(joinDescription(["#a"], "")).toBe("#a");
    expect(joinDescription([], "Body")).toBe("Body");
    expect(joinDescription([], "#a #b\nmore")).toBe("\n#a #b\nmore");
  });

  it("reads back what it writes", () => {
    for (const [tagWords, body] of [
      [["#a", "#b"], "Body\n\nmore"],
      [[], "#looks #like tags? no"],
      [[], "#looks #like_tags"],
      [["#a"], ""],
      [[], ""],
    ] as const) {
      expect(splitDescription(joinDescription(tagWords, body))).toEqual({ tagWords, body });
    }
  });

  it("turns HTML descriptions into plain text, keeping line breaks", () => {
    expect(descriptionText("<p>One &amp; two</p><p>Three<br>Four&#39;s &#x2014; end</p>")).toBe("One & two\nThree\nFour's — end");
    expect(descriptionText("<div>a</div><div><br></div><div><br></div><div><br></div><div>b</div>")).toBe("a\n\nb");
  });

  it("leaves plain text as it is", () => {
    expect(descriptionText("a < b & c > d\n")).toBe("a < b & c > d\n");
  });
});

describe("isAllDayTime", () => {
  it("is 20:00 UK time, in winter and in summer", () => {
    expect(isAllDayTime("2026-12-25T20:00:00Z")).toBe(true);
    expect(isAllDayTime("2026-07-01T19:00:00Z")).toBe(true);
    expect(isAllDayTime("2026-07-01T20:00:00Z")).toBe(false);
  });
});
