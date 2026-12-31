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
