import { describe, expect, it } from "vitest";
import { appendOnNewLine } from "../src/index";

describe("appendOnNewLine", () => {
  it("starts the addition on a new line after details that don't end with one", () => {
    expect(appendOnNewLine("First line", "Added")).toBe("First line\nAdded");
  });

  it("doesn't add another line break when the details already end with one", () => {
    expect(appendOnNewLine("First line\n", "Added")).toBe("First line\nAdded");
    expect(appendOnNewLine("First line\n\n", "Added")).toBe("First line\n\nAdded");
  });

  it("adds nothing before the addition when the details are empty", () => {
    expect(appendOnNewLine("", "Added")).toBe("Added");
  });

  it("keeps the addition as it is, line breaks and all", () => {
    expect(appendOnNewLine("One", "Two\nThree\n")).toBe("One\nTwo\nThree\n");
  });
});
