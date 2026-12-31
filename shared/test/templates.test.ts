import { describe, expect, it } from "vitest";
import {
  TEMPLATE_CHARACTERS_MAX,
  TEMPLATE_LINES_MAX,
  TEMPLATES_MAX,
  readTemplate,
  sortedTemplates,
  isTemplatePickLine,
  lineRangeAt,
  templateBlocks,
  templateInsertText,
  templateLineCount,
  templateMenuLine,
  templateRepairEdit,
  templateSafeEdit,
  templateTextLengths,
  templateTriggerAt,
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

const NOTE = ["Intro", "<Template Car check>", "[ ] Oil~", "Tyres~ all fine", "my own line", "<End Template>", "Outro"].join("\n");
/** Where `piece` starts in NOTE (its first occurrence), plus `plus`. */
const at = (piece: string, plus = 0) => NOTE.indexOf(piece) + plus;
const edit = (from: number, to: number, insert = "") => ({ from, to, insert });
const allowed = (from: number, to: number, insert = "") => {
  const change = edit(from, to, insert);
  return templateSafeEdit(NOTE, change) === change;
};

describe("templateBlocks and templateTextLengths", () => {
  it("finds a block from its marker lines, in any capitals", () => {
    expect(templateBlocks(NOTE)).toEqual([{ name: "Car check", from: at("<Template"), to: at("<End Template>", 14), startLine: 1, endLine: 5 }]);
    expect(templateBlocks("<template a>\nx~\n<END TEMPLATE>")).toHaveLength(1);
  });

  it("counts template text: marker lines whole, other lines up to their first ~", () => {
    expect(templateTextLengths(NOTE)).toEqual([0, 20, 8, 6, 0, 14, 0]);
  });

  it("ignores unfinished blocks, a <Template pick> line, and lines that aren't exactly a marker", () => {
    expect(templateBlocks("<Template A>\nx~\n<Template B>\ny~\n<End Template>").map((block) => block.name)).toEqual(["B"]);
    expect(templateBlocks("<Template A>\nx~")).toEqual([]);
    expect(templateBlocks("<Template pick>\nx~\n<End Template>")).toEqual([]);
    expect(templateBlocks(" <Template A>\nx~\n<End Template>")).toEqual([]);
    expect(templateBlocks("<Template A-B>\nx~\n<End Template>")).toEqual([]);
    expect(templateBlocks("<Template A>\nx~\n<End Template> ")).toEqual([]);
    expect(templateTextLengths("No templates here")).toBeUndefined();
  });

  it("finds several blocks", () => {
    const text = "<Template A>\na~\n<End Template>\n<Template B>\nb~\n<End Template>";
    expect(templateBlocks(text).map((block) => [block.name, block.startLine, block.endLine])).toEqual([["A", 0, 2], ["B", 3, 5]]);
  });
});

describe("templateSafeEdit", () => {
  it("leaves details without blocks alone", () => {
    const change = edit(0, 3, "x~");
    expect(templateSafeEdit("abc", change)).toBe(change);
  });

  it("refuses typing or deleting inside template text", () => {
    expect(allowed(at("Oil"), at("Oil"), "x")).toBe(false);
    expect(allowed(at("Oil", 1), at("Oil", 2))).toBe(false);
    expect(allowed(at("Car"), at("Car"), "x")).toBe(false);
    // Backspace just after a "~".
    expect(allowed(at("Oil~"), at("Oil~", 4))).toBe(false);
    // A selection reaching into template text.
    expect(allowed(at("fine"), at("my own", 2))).toBe(true);
    expect(allowed(at("Intro", 2), at("<Template", 3))).toBe(false);
  });

  it("refuses typing at the start of template text, but allows Enter there", () => {
    expect(allowed(at("[ ] Oil"), at("[ ] Oil"), "x")).toBe(false);
    expect(allowed(at("[ ] Oil"), at("[ ] Oil"), "\n")).toBe(true);
    expect(allowed(at("<Template"), at("<Template"), "\n")).toBe(true);
    expect(allowed(at("<End"), at("<End"), "\n")).toBe(true);
    expect(allowed(at("<End"), at("<End"), "x")).toBe(false);
  });

  it("allows typing after a ~ and on the person's own lines, and Enter at the end of a marker line only", () => {
    expect(allowed(at("Oil~", 4), at("Oil~", 4), " done")).toBe(true);
    expect(allowed(at("all fine", 3), at("all fine", 4))).toBe(true);
    expect(allowed(at("my own"), at("my own"), "really ")).toBe(true);
    expect(allowed(at("check>", 6), at("check>", 6), "\n")).toBe(true);
    expect(allowed(at("check>", 6), at("check>", 6), "x")).toBe(false);
    expect(allowed(at("<End Template>", 14), at("<End Template>", 14), "\n")).toBe(true);
    expect(allowed(at("<End Template>", 14), at("<End Template>", 14), "x")).toBe(false);
  });

  it("refuses joining a template line or marker line onto the line before, or a line onto a marker line", () => {
    // Backspace at the start of a template line, and Delete at the end of the line before.
    expect(allowed(at("Tyres") - 1, at("Tyres"))).toBe(false);
    expect(allowed(at("<Template") - 1, at("<Template"))).toBe(false);
    expect(allowed(at("<End") - 1, at("<End"))).toBe(false);
    // Backspace at the start of the line after a marker line.
    expect(allowed(at("Outro") - 1, at("Outro"))).toBe(false);
    expect(allowed(at("[ ] Oil") - 1, at("[ ] Oil"))).toBe(false);
    // Joining the person's own line onto a template line is fine.
    expect(allowed(at("my own") - 1, at("my own"))).toBe(true);
    // An empty line before a template line can go: nothing is joined.
    const text = "<Template A>\nx\n\ny~\n<End Template>";
    const change = edit(text.indexOf("y") - 1, text.indexOf("y"));
    expect(templateSafeEdit(text, change)).toBe(change);
  });

  it("takes ~ out of what's put in inside a block, and refuses a typed ~ there", () => {
    expect(templateSafeEdit(NOTE, edit(at("my own"), at("my own"), "~"))).toBeNull();
    expect(templateSafeEdit(NOTE, edit(at("my own"), at("my own"), "a~b"))).toEqual(edit(at("my own"), at("my own"), "ab"));
    expect(allowed(at("Intro"), at("Intro"), "~")).toBe(true);
    expect(allowed(at("Outro", 5), at("Outro", 5), "~")).toBe(true);
  });

  it("allows deleting whole blocks, with anything else selected that isn't template text", () => {
    expect(allowed(at("<Template"), at("<End Template>", 14))).toBe(true);
    expect(allowed(at("Intro", 2), at("Outro", 2))).toBe(true);
    expect(allowed(at("<Template"), at("<End Template>", 15))).toBe(true);
    // Not part of one, and not by typing over it.
    expect(allowed(at("<Template"), at("<End Template>", 13))).toBe(false);
    expect(allowed(at("<Template"), at("<End Template>", 14), "x")).toBe(false);
  });

  it("allows deleting a block and the line break after it when another block follows", () => {
    const text = "<Template A>\na~\n<End Template>\n<Template B>\nb~\n<End Template>";
    const change = edit(0, text.indexOf("<Template B>"));
    expect(templateSafeEdit(text, change)).toBe(change);
  });
});

describe("templateRepairEdit", () => {
  it("does nothing after an allowed change", () => {
    const after = NOTE.replace("all fine", "all fine!");
    expect(templateRepairEdit(NOTE, after, after.indexOf("!") + 1)).toBeUndefined();
  });

  it("puts template text back after a change that altered it", () => {
    const after = NOTE.replace("Oil~", "Oily~");
    const repair = templateRepairEdit(NOTE, after, after.indexOf("y") + 1)!;
    expect(after.slice(0, repair.from) + repair.insert + after.slice(repair.to)).toBe(NOTE);
  });

  it("puts back a word deleted across a line start", () => {
    const after = NOTE.replace("\nTyres~", "Tyres~");
    const caret = after.indexOf("Tyres");
    const repair = templateRepairEdit(NOTE, after, caret)!;
    expect(after.slice(0, repair.from) + repair.insert + after.slice(repair.to)).toBe(NOTE);
  });
});

describe("inserting a template", () => {
  it("opens the menu only for a line that is exactly <Template , with the cursor at its end", () => {
    expect(templateTriggerAt("<Template ", 10)).toBe(0);
    expect(templateTriggerAt("Intro\n<TEMPLATE \nOutro", 16)).toBe(6);
    expect(templateTriggerAt("Intro\n<template ", 16)).toBe(6);
    expect(templateTriggerAt("x<Template ", 11)).toBeUndefined();
    expect(templateTriggerAt(" <Template ", 11)).toBeUndefined();
    expect(templateTriggerAt("<Template x", 11)).toBeUndefined();
    expect(templateTriggerAt("<Template \nmore", 10)).toBe(0);
    expect(templateTriggerAt("<Template more", 10)).toBeUndefined();
    expect(templateTriggerAt("Template ", 9)).toBeUndefined();
  });

  it("doesn't open the menu inside a template", () => {
    const text = "<Template A>\na~\n<Template \n<End Template>";
    expect(templateTriggerAt(text, text.indexOf("<Template \n") + 10)).toBeUndefined();
  });

  it("checks the menu's line is still one it can fill in", () => {
    expect(templateMenuLine("Intro\n<Template \nOutro", 6)).toEqual({ from: 6, to: 16 });
    expect(templateMenuLine("Intro\n<template PICK>", 6)).toEqual({ from: 6, to: 21 });
    expect(templateMenuLine("Intro\n<Template x", 6)).toBeUndefined();
    expect(templateMenuLine("Intro\n<Template ", 3)).toBeUndefined();
    expect(isTemplatePickLine("<TEMPLATE Pick>")).toBe(true);
    expect(isTemplatePickLine("<Template pick> ")).toBe(false);
  });

  it("builds the inserted text, with ~ at the end of each body line", () => {
    expect(templateInsertText({ name: "Car check", body: "[ ] Oil\n\nTyres\n" })).toBe("<Template Car check>\n[ ] Oil~\n~\nTyres~\n<End Template>\n");
    // What's inserted is one whole block.
    const inserted = templateInsertText({ name: "A", body: "x\ny" });
    expect(templateBlocks(inserted)).toHaveLength(1);
    expect(lineRangeAt("ab\ncd\nef", 4)).toEqual({ from: 3, to: 5 });
  });
});
