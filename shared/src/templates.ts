/**
 * Templates (see Specs/templates.md): named snippets of text that can be inserted into a typed long note's details.
 * The rules for a template's name and body are here, so the Manage Templates page and the server check the same ones.
 */

/** A saved template. Its id is unique within its notebook; its name can't be changed once it's made. */
export interface Template {
  id: number;
  name: string;
  body: string;
}

/** Body of POST /api/templates (and PUT /api/templates/:id, where the name must be the template's own). */
export interface TemplateRequest {
  name: string;
  body: string;
}

export const TEMPLATE_NAME_MAX_LENGTH = 20;
export const TEMPLATES_MAX = 20;
export const TEMPLATE_LINES_MAX = 50;
export const TEMPLATE_CHARACTERS_MAX = 10_000;

/** Letters (any language), numbers and spaces. */
const NAME_PATTERN = /^[\p{L}\p{N} ]+$/u;

/** A body's text as it's saved: Windows and old Mac line breaks become "\n", and spaces and blank lines at the end go. */
export function tidyTemplateBody(body: string): string {
  return body.replace(/\r\n?/g, "\n").trimEnd();
}

/** How many lines a (tidied) body has: 0 for an empty one. */
export function templateLineCount(body: string): number {
  return body === "" ? 0 : body.split("\n").length;
}

/** Two template names are the same if they differ only in capitals. */
export function sameTemplateName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/** Templates in the order the list and the insert menu show them: alphabetical, ignoring capitals. */
export function sortedTemplates<T extends { name: string }>(templates: readonly T[]): T[] {
  return [...templates].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.name.localeCompare(b.name));
}

/**
 * Checks a template to be created (`existing` undefined) or a template's new body (`existing` given), against the
 * notebook's other templates. On success, returns the template as it's saved: the name with spaces at either end
 * taken off, and the body tidied (see tidyTemplateBody).
 */
export function validateTemplate(
  raw: unknown,
  templates: readonly Template[],
  existing?: Template,
): { ok: true; template: TemplateRequest } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null) return { ok: false, error: "A template needs a name and a body." };
  const input = raw as { name?: unknown; body?: unknown };

  let name: string;
  if (existing) {
    if (input.name !== undefined && input.name !== existing.name) {
      return { ok: false, error: "A template can't be renamed. Create a new template, then delete this one." };
    }
    name = existing.name;
  } else {
    const problem = templateNameProblem(input.name, templates);
    if (problem) return { ok: false, error: problem };
    name = (input.name as string).trim();
  }

  if (typeof input.body !== "string") return { ok: false, error: "The template's text must be text." };
  const problem = templateBodyProblem(input.body);
  if (problem) return { ok: false, error: problem };
  return { ok: true, template: { name, body: tidyTemplateBody(input.body) } };
}

/** What's wrong with a new template's name (undefined: nothing), as the page shows it while it's typed. */
export function templateNameProblem(raw: unknown, templates: readonly Template[]): string | undefined {
  if (typeof raw !== "string" || raw.trim() === "") return "The template needs a name.";
  const name = raw.trim();
  if (name.length > TEMPLATE_NAME_MAX_LENGTH) return `The template name can be at most ${TEMPLATE_NAME_MAX_LENGTH} characters.`;
  if (!NAME_PATTERN.test(name)) return "The template name can only have letters, numbers and spaces.";
  if (sameTemplateName(name, "pick")) return 'A template can\'t be called "pick".';
  if (templates.some((template) => sameTemplateName(template.name, name))) return `There's already a template called "${name}".`;
  if (templates.length >= TEMPLATES_MAX) return `You can have up to ${TEMPLATES_MAX} templates.`;
  return undefined;
}

/** What's wrong with a template's body (undefined: nothing). Checked as it will be saved (see tidyTemplateBody). */
export function templateBodyProblem(raw: string): string | undefined {
  const body = tidyTemplateBody(raw);
  if (body.trim() === "") return "The template needs some text.";
  if (body.includes("~")) return 'The template\'s text can\'t have a "~" in it.';
  const lower = body.toLowerCase();
  if (lower.includes("<template")) return 'The template\'s text can\'t have "<Template" in it.';
  if (lower.includes("<end template>")) return 'The template\'s text can\'t have "<End Template>" in it.';
  const lines = templateLineCount(body);
  if (lines > TEMPLATE_LINES_MAX) return `The template's text can have at most ${TEMPLATE_LINES_MAX} lines (it has ${lines}).`;
  if (body.length > TEMPLATE_CHARACTERS_MAX) {
    return `The template's text can have at most ${TEMPLATE_CHARACTERS_MAX.toLocaleString("en-GB")} characters (it has ${body.length.toLocaleString("en-GB")}).`;
  }
  return undefined;
}

/** A template as stored (in the database, the History or a save-file), or undefined if it isn't one. */
export function readTemplate(raw: unknown): Template | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { id, name, body } = raw as Partial<Record<keyof Template, unknown>>;
  if (!Number.isInteger(id) || typeof name !== "string" || typeof body !== "string") return undefined;
  return { id: id as number, name, body };
}

// ---- Template text in a note's details (see "Template text in a note" in Specs/templates.md) ----

/** A change to some text: replace [from, to) with `insert` (the same shape as TextEdit). */
interface Edit {
  from: number;
  to: number;
  insert: string;
}

/** An inserted template in some details: from the start of its "<Template Name>" line to the end of its "<End Template>" line. */
export interface TemplateBlock {
  name: string;
  /** Character offsets: the start of the "<Template Name>" line, and the end of the "<End Template>" line. */
  from: number;
  to: number;
  /** Line indexes of the two marker lines. */
  startLine: number;
  endLine: number;
}

/** A "<Template Name>" line ("pick" isn't a template: it's the line left when the menu closed without a choice). */
const HEADER_LINE = /^<template ([\p{L}\p{N} ]{1,20})>$/iu;
const END_LINE = /^<end template>$/i;

/** The template name a line names as a block's first line, if it is one. */
function headerName(line: string): string | undefined {
  const name = HEADER_LINE.exec(line)?.[1];
  return name !== undefined && !sameTemplateName(name, "pick") ? name : undefined;
}

/**
 * The template blocks in some details, in order. A block is a "<Template Name>" line, then the lines up to the next
 * "<End Template>" line (both in any capitals). A "<Template Name>" line with no "<End Template>" after it, before the
 * next "<Template Name>" line, isn't a block. Details without "<template" in any capitals have none, found at once.
 */
export function templateBlocks(text: string): TemplateBlock[] {
  if (!/<template/i.test(text)) return [];
  const blocks: TemplateBlock[] = [];
  let open: { name: string; from: number; line: number } | undefined;
  let lineStart = 0;
  const lines = text.split("\n");
  lines.forEach((line, index) => {
    const name = headerName(line);
    if (name !== undefined) open = { name, from: lineStart, line: index };
    else if (open && END_LINE.test(line)) {
      blocks.push({ name: open.name, from: open.from, to: lineStart + line.length, startLine: open.line, endLine: index });
      open = undefined;
    }
    lineStart += line.length + 1;
  });
  return blocks;
}

/**
 * For each line of the details, how many characters at its start are template text: all of a block's marker lines,
 * and on each line between them, up to and including its first "~" (0 for a line without one, which is all the
 * person's own). Undefined when the details have no blocks.
 */
export function templateTextLengths(text: string): number[] | undefined {
  const blocks = templateBlocks(text);
  if (blocks.length === 0) return undefined;
  const lines = text.split("\n");
  const lengths = lines.map(() => 0);
  for (const block of blocks) {
    lengths[block.startLine] = lines[block.startLine]!.length;
    lengths[block.endLine] = lines[block.endLine]!.length;
    for (let index = block.startLine + 1; index < block.endLine; index++) lengths[index] = lines[index]!.indexOf("~") + 1;
  }
  return lengths;
}

/** One stretch of locked template text: [from, to) on one line, which starts at `lineStart`. */
interface Lock {
  from: number;
  to: number;
  /** A "<Template Name>" or "<End Template>" line, where nothing but Enter can be typed at either end. */
  marker: boolean;
  block: TemplateBlock;
}

function locksOf(text: string, blocks: readonly TemplateBlock[]): Lock[] {
  const lengths = templateTextLengths(text) ?? [];
  const locks: Lock[] = [];
  let lineStart = 0;
  let blockIndex = 0;
  text.split("\n").forEach((line, index) => {
    while (blockIndex < blocks.length && blocks[blockIndex]!.endLine < index) blockIndex++;
    const block = blocks[blockIndex];
    const length = lengths[index] ?? 0;
    if (block && index >= block.startLine && length > 0) {
      locks.push({ from: lineStart, to: lineStart + length, marker: index === block.startLine || index === block.endLine, block });
    }
    lineStart += line.length + 1;
  });
  return locks;
}

/**
 * Whether a change typed, pasted or deleted in the long editor's text box may be made (see "Keeping template text
 * locked" in Specs/templates.md). Returns the change itself when it can be made as it is; the change with its "~"
 * characters taken out, when it puts some inside a block; or null when it would alter template text (or break a block
 * by joining its lines, or typing at either end of a marker line), so nothing should happen. A deletion (nothing put
 * in) that covers whole blocks takes them away, along with anything else it covers that isn't template text.
 */
export function templateSafeEdit<T extends Edit>(text: string, edit: T): T | null {
  const blocks = templateBlocks(text);
  if (blocks.length === 0) return edit;
  const { from, to } = edit;
  let insert = edit.insert;

  // Whole blocks a deletion covers go, so their template text doesn't hold it back.
  const gone = new Set(insert === "" ? blocks.filter((block) => from <= block.from && block.to <= to) : []);
  const kept = blocks.filter((block) => !gone.has(block));
  const locks = locksOf(text, blocks).filter((lock) => !gone.has(lock.block));

  // Nothing typed inside a block becomes template text: its "~" characters are left out.
  if (insert.includes("~") && kept.some((block) => block.from < from && from < block.to)) {
    insert = insert.replaceAll("~", "");
    if (insert === "" && from === to) return null;
  }

  if (from < to) {
    if (locks.some((lock) => from < lock.to && lock.from < to)) return null;
    // Taking out the line break before a line with template text mustn't join it onto the line before, nor taking out
    // the one after a marker line join the next line onto it.
    const startsLine = insert.endsWith("\n") || (insert === "" && (from === 0 || text[from - 1] === "\n"));
    const endsLine = insert.startsWith("\n") || (insert === "" && (to === text.length || text[to] === "\n"));
    if (locks.some((lock) => (lock.from === to && !startsLine) || (lock.marker && lock.to === from && !endsLine))) return null;
  }

  if (insert !== "") {
    for (const lock of locks) {
      if (lock.from < from && from < lock.to) return null;
      // At the very start of template text, or at the end of a marker line, only a new line can go in.
      if ((from === lock.from || (lock.marker && from === lock.to)) && insert !== "\n") return null;
    }
  }
  return insert === edit.insert ? edit : { ...edit, insert };
}

/**
 * After a change the editor couldn't check before it was made (a phone keyboard's, a word deleted, text dragged):
 * whether going from `before` to `after` was a change templateSafeEdit allows as it is. `caret` is where the cursor is
 * afterwards (at the end of what was put in), which settles where the change was when the text around it repeats.
 * Returns the change to make to `after` to put `before` back when it wasn't allowed, or undefined when it was.
 */
export function templateRepairEdit(before: string, after: string, caret: number): Edit | undefined {
  if (before === after || templateBlocks(before).length === 0) return undefined;
  let suffix = 0;
  const maxSuffix = Math.min(before.length, after.length, Math.max(0, after.length - caret));
  while (suffix < maxSuffix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
  let prefix = 0;
  const maxPrefix = Math.min(before.length, after.length) - suffix;
  while (prefix < maxPrefix && before[prefix] === after[prefix]) prefix++;
  const change = { from: prefix, to: before.length - suffix, insert: after.slice(prefix, after.length - suffix) };
  if (templateSafeEdit(before, change) === change) return undefined;
  return { from: prefix, to: prefix + change.insert.length, insert: before.slice(change.from, change.to) };
}

// ---- Inserting a template (see "Inserting a template" in Specs/templates.md) ----

/** The line left when the insert menu closes without a choice: "pick" in it opens the menu again. */
export const TEMPLATE_PICK_LINE = "<Template pick>";
const TRIGGER_LINE = /^<template $/i;
const PICK_LINE = /^<template pick>$/i;

/** Whether a line is a "<Template pick>" line (in any capitals). */
export function isTemplatePickLine(line: string): boolean {
  return PICK_LINE.test(line);
}

/** The range of the line `at` is on: from its start to its end (before its line break). */
export function lineRangeAt(text: string, at: number): { from: number; to: number } {
  const from = text.lastIndexOf("\n", at - 1) + 1;
  const end = text.indexOf("\n", at);
  return { from, to: end === -1 ? text.length : end };
}

/** Whether `at` is inside a template block (after the start of its first line, up to the end of its last). */
function insideBlock(text: string, at: number): boolean {
  return templateBlocks(text).some((block) => block.from < at && at <= block.to);
}

/**
 * Where the insert menu should open after typing, with the cursor at `caret`: the start of the cursor's line, when
 * that line is exactly "<Template " (in any capitals) with the cursor at its end, and it isn't inside a template.
 */
export function templateTriggerAt(text: string, caret: number): number | undefined {
  const line = lineRangeAt(text, caret);
  if (caret !== line.to || !TRIGGER_LINE.test(text.slice(line.from, line.to))) return undefined;
  return insideBlock(text, line.from) ? undefined : line.from;
}

/**
 * Whether a line the insert menu was opened for (starting at `from`) is still one it can fill in: "<Template " as
 * typed, or a "<Template pick>" line, outside any template. Returns the line's range, or undefined.
 */
export function templateMenuLine(text: string, from: number): { from: number; to: number } | undefined {
  if (from > text.length || (from > 0 && text[from - 1] !== "\n")) return undefined;
  const line = lineRangeAt(text, from);
  const shown = text.slice(line.from, line.to);
  if (!TRIGGER_LINE.test(shown) && !PICK_LINE.test(shown)) return undefined;
  return insideBlock(text, line.from) ? undefined : line;
}

/**
 * The text a chosen template puts in place of its line: "<Template Name>", the body's lines each with "~" at its end,
 * "<End Template>", and a line break so the cursor goes on the line below.
 */
export function templateInsertText(template: Pick<Template, "name" | "body">): string {
  const lines = tidyTemplateBody(template.body).split("\n").map((line) => `${line}~`);
  return `<Template ${template.name}>\n${lines.join("\n")}\n<End Template>\n`;
}
