import { describe, expect, it } from "vitest";
import {
  TEMPLATE_CHARACTERS_MAX,
  TEMPLATE_LINES_MAX,
  TEMPLATES_MAX,
  readTemplate,
  sortedTemplates,
  templateLineCount,
  tidyTemplateBody,
  validateTemplate,
  type Template,
} from "../src";

const existing: Template[] = [
  { id: 1, name: "Weekly review", body: "Wins\nWorries" },
  { id: 2, name: "Car check", body: "[ ] Oil\n[ ] Tyres" },
];

function error(raw: unknown, templates: Template[] = existing, template?: Template): string | undefined {
  const check = validateTemplate(raw, templates, template);
  return check.ok ? undefined : check.error;
}

describe("validateTemplate: names", () => {
  it("accepts letters, numbers and spaces, taking spaces off the ends", () => {
    expect(validateTemplate({ name: "  Meeting notes 2 ", body: "Agenda" }, existing)).toEqual({
      ok: true,
      template: { name: "Meeting notes 2", body: "Agenda" },
    });
    expect(error({ name: "Café menu", body: "x" })).toBeUndefined();
  });

  it("needs a name", () => {
    expect(error({ name: "", body: "x" })).toBe("The template needs a name.");
    expect(error({ name: "   ", body: "x" })).toBe("The template needs a name.");
    expect(error({ body: "x" })).toBe("The template needs a name.");
  });

  it("allows at most 20 characters", () => {
    expect(error({ name: "a".repeat(20), body: "x" })).toBeUndefined();
    expect(error({ name: "a".repeat(21), body: "x" })).toBe("The template name can be at most 20 characters.");
  });

  it("refuses anything but letters, numbers and spaces", () => {
    for (const name of ["Weekly-review", "a>b", "a~b", "<Template", "tab\tname", "a_b"]) {
      expect(error({ name, body: "x" }), name).toBe("The template name can only have letters, numbers and spaces.");
    }
  });

  it('refuses "pick", in any capitals', () => {
    expect(error({ name: "pick", body: "x" })).toBe('A template can\'t be called "pick".');
    expect(error({ name: "PiCk", body: "x" })).toBe('A template can\'t be called "pick".');
    expect(error({ name: "picks", body: "x" })).toBeUndefined();
  });

  it("needs a name no other template has, ignoring capitals", () => {
    expect(error({ name: "weekly REVIEW", body: "x" })).toBe('There\'s already a template called "weekly REVIEW".');
  });

  it("allows at most 20 templates", () => {
    const full = Array.from({ length: TEMPLATES_MAX }, (_, i) => ({ id: i + 1, name: `T${i}`, body: "x" }));
    expect(error({ name: "One more", body: "x" }, full)).toBe("You can have up to 20 templates.");
    expect(error({ name: "One more", body: "x" }, full.slice(1))).toBeUndefined();
  });

  it("can't rename a template", () => {
    const template = existing[0]!;
    expect(validateTemplate({ name: "Weekly review", body: "New" }, existing, template)).toEqual({
      ok: true,
      template: { name: "Weekly review", body: "New" },
    });
    expect(validateTemplate({ body: "New" }, existing, template)).toEqual({ ok: true, template: { name: "Weekly review", body: "New" } });
    expect(error({ name: "Monthly review", body: "New" }, existing, template)).toBe(
      "A template can't be renamed. Create a new template, then delete this one.",
    );
  });

  it("still lets a template be edited when there are 20", () => {
    const full = Array.from({ length: TEMPLATES_MAX }, (_, i) => ({ id: i + 1, name: `T${i}`, body: "x" }));
    expect(error({ name: "T0", body: "y" }, full, full[0])).toBeUndefined();
  });
});

describe("validateTemplate: bodies", () => {
  it("can't be empty", () => {
    expect(error({ name: "A", body: "" })).toBe("The template needs some text.");
    expect(error({ name: "A", body: " \n\n  " })).toBe("The template needs some text.");
    expect(error({ name: "A" })).toBe("The template's text must be text.");
  });

  it("keeps blank lines, but not those at the end, and turns Windows line breaks into plain ones", () => {
    expect(validateTemplate({ name: "A", body: "\nOne\r\n\r\nTwo  \n\n \n" }, existing)).toEqual({
      ok: true,
      template: { name: "A", body: "\nOne\n\nTwo" },
    });
  });

  it('refuses "~", "<Template" and "<End Template>", in any capitals', () => {
    expect(error({ name: "A", body: "about ~5 minutes" })).toBe('The template\'s text can\'t have a "~" in it.');
    expect(error({ name: "A", body: "x\n<template Other>" })).toBe('The template\'s text can\'t have "<Template" in it.');
    expect(error({ name: "A", body: "see <TEMPLATE" })).toBe('The template\'s text can\'t have "<Template" in it.');
    expect(error({ name: "A", body: "x\n<end template>" })).toBe('The template\'s text can\'t have "<End Template>" in it.');
    expect(error({ name: "A", body: "a < b > c, Template, End" })).toBeUndefined();
  });

  it("allows at most 50 lines, counted without those at the end", () => {
    const lines = (count: number) => Array.from({ length: count }, (_, i) => `Line ${i + 1}`).join("\n");
    expect(error({ name: "A", body: lines(TEMPLATE_LINES_MAX) })).toBeUndefined();
    expect(error({ name: "A", body: `${lines(TEMPLATE_LINES_MAX)}\n\n\n` })).toBeUndefined();
    expect(error({ name: "A", body: lines(TEMPLATE_LINES_MAX + 1) })).toBe("The template's text can have at most 50 lines (it has 51).");
  });

  it("allows at most 10,000 characters", () => {
    expect(error({ name: "A", body: "x".repeat(TEMPLATE_CHARACTERS_MAX) })).toBeUndefined();
    expect(error({ name: "A", body: "x".repeat(TEMPLATE_CHARACTERS_MAX + 1) })).toBe(
      "The template's text can have at most 10,000 characters (it has 10,001).",
    );
  });

  it("refuses something that isn't a template at all", () => {
    expect(error(undefined)).toBe("A template needs a name and a body.");
    expect(error("Weekly")).toBe("A template needs a name and a body.");
  });
});

describe("template helpers", () => {
  it("tidies and counts lines", () => {
    expect(tidyTemplateBody("a\r\nb\rc\n\n")).toBe("a\nb\nc");
    expect(templateLineCount("")).toBe(0);
    expect(templateLineCount("one")).toBe(1);
    expect(templateLineCount("one\n\nthree")).toBe(3);
  });

  it("sorts by name, ignoring capitals", () => {
    const names = sortedTemplates([
      { id: 1, name: "banana" },
      { id: 2, name: "Apple" },
      { id: 3, name: "cherry" },
      { id: 4, name: "apple pie" },
    ]).map((template) => template.name);
    expect(names).toEqual(["Apple", "apple pie", "banana", "cherry"]);
  });

  it("reads a stored template, or nothing", () => {
    expect(readTemplate({ id: 3, name: "A", body: "x", extra: 1 })).toEqual({ id: 3, name: "A", body: "x" });
    expect(readTemplate({ id: "3", name: "A", body: "x" })).toBeUndefined();
    expect(readTemplate({ id: 3, name: "A" })).toBeUndefined();
    expect(readTemplate(null)).toBeUndefined();
  });
});
