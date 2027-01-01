/* Text in notes: formatting markers, links, separators and tickboxes. */

import { withImageFillers, withoutImageFillers } from "./images";

// ---- Text formatting -------------------------------------------------------

/**
 * A style the markers turn on: *bold*, _underline_, /italic/, -strikethrough- and #highlight#, and in
 * long details only @highlight-red@ and $highlight-green$.
 */
export type TextStyle = "bold" | "underline" | "italic" | "strikethrough" | "highlight" | "highlight-red" | "highlight-green";

const STYLE_MARKERS: Record<string, TextStyle> = { "*": "bold", _: "underline", "/": "italic", "-": "strikethrough", "#": "highlight" };
/** The markers long details have as well as the others: a red (pink) and a green highlight. */
const DETAILS_STYLE_MARKERS: Record<string, TextStyle> = { ...STYLE_MARKERS, "@": "highlight-red", $: "highlight-green" };
/** What may come just before an opening marker, besides the start of the line or a space. */
const BEFORE_OPENING = "([{\"'";
/** What may come just after a closing marker, besides the end of the line or a space. */
const AFTER_CLOSING = ".,;:!?)]}\"'";

/** A run of a line's text: its styles, and whether it's one of the markers themselves. */
export interface FormattedRun {
  text: string;
  styles: TextStyle[];
  marker: boolean;
}

const isSpace = (char: string | undefined) => char !== undefined && /\s/.test(char);

/** `insideFrom`: where the enclosing span's text starts, so its own opening marker can come just before. */
function canOpen(line: string, at: number, insideFrom: number): boolean {
  const before = line[at - 1];
  const after = line[at + 1];
  const startsWord = before === undefined || isSpace(before) || BEFORE_OPENING.includes(before) || (at === insideFrom && at > 0);
  return startsWord && after !== undefined && !isSpace(after);
}

/** `insideTo`: where the enclosing span's closing marker is, so it can come just after. */
function canClose(line: string, at: number, insideTo: number): boolean {
  const before = line[at - 1];
  const after = line[at + 1];
  const endsWord = after === undefined || isSpace(after) || AFTER_CLOSING.includes(after) || at + 1 === insideTo;
  return before !== undefined && !isSpace(before) && endsWord;
}

/**
 * One line's runs (formatting never carries over a line break). A marker counts where it starts or
 * ends a word, as in Org-mode, so "and/or" or "12/11/2026" stay as typed; one without a partner on
 * the line is just text. Markers can be nested, e.g. "*_both_*". The runs' text adds up to the line.
 * With `details` (long notes' details), "@" and "$" are markers too, for a red and a green highlight.
 */
export function formatLine(line: string, details = false): FormattedRun[] {
  const markers = details ? DETAILS_STYLE_MARKERS : STYLE_MARKERS;
  const runs: FormattedRun[] = [];
  const add = (text: string, styles: TextStyle[], marker = false) => {
    if (text === "") return;
    const last = runs.at(-1);
    if (last && !marker && !last.marker && last.styles.join() === styles.join()) last.text += text;
    else runs.push({ text, styles, marker });
  };
  const parse = (from: number, to: number, styles: TextStyle[]) => {
    let plainFrom = from;
    for (let at = from; at < to; at++) {
      const style = markers[line[at]!];
      if (!style || styles.includes(style) || !canOpen(line, at, from)) continue;
      let close = -1;
      for (let end = at + 2; end < to; end++) {
        if (line[end] === line[at] && canClose(line, end, styles.length > 0 ? to : -1)) {
          close = end;
          break;
        }
      }
      if (close < 0) continue;
      add(line.slice(plainFrom, at), styles);
      const inner = [...styles, style];
      add(line[at]!, inner, true);
      parse(at + 1, close, inner);
      add(line[close]!, inner, true);
      at = close;
      plainFrom = close + 1;
    }
    add(line.slice(plainFrom, to), styles);
  };
  parse(0, line.length, []);
  return runs;
}

/** A piece of text, with the web address it links to when it's a link. */
export interface LinkPart {
  text: string;
  href?: string;
}

/** Where a web address starts: "http://", "https://" or "www.", at the start of a word. */
const LINK_START = /(?<![\w@.\/-])(?:https?:\/\/|www\.)[^\s<>"]+/gi;
/** Punctuation that usually ends the sentence rather than the address, e.g. "see https://a.com." */
const LINK_TRAILING = /[.,;:!?'"*_#-]+$/;

/**
 * Text split into plain parts and web addresses ("https://...", "http://..." or "www..."), whose parts
 * carry the address to open ("www." ones get "https://"). Punctuation ending the sentence is left out
 * of the link, and so is a closing bracket without its opening one, as in "(see https://a.com)".
 * The parts' text adds up to the text.
 */
export function linkParts(text: string): LinkPart[] {
  const parts: LinkPart[] = [];
  let plainFrom = 0;
  for (const match of text.matchAll(LINK_START)) {
    let link = match[0];
    for (;;) {
      const trimmed = link.replace(LINK_TRAILING, "");
      const last = trimmed.at(-1);
      const open = { ")": "(", "]": "[", "}": "{" }[last ?? ""];
      if (open && trimmed.split(open).length <= trimmed.split(last!).length - 1) link = trimmed.slice(0, -1);
      else if (trimmed !== link) link = trimmed;
      else break;
    }
    if (!/^(?:https?:\/\/|www\.)[^/?#]*\w/i.test(link)) continue;
    const at = match.index;
    if (at > plainFrom) parts.push({ text: text.slice(plainFrom, at) });
    parts.push({ text: link, href: /^www\./i.test(link) ? `https://${link}` : link });
    plainFrom = at + link.length;
  }
  if (plainFrom < text.length) parts.push({ text: text.slice(plainFrom) });
  return parts;
}

/**
 * Text with the formatting markers taken out, for places that show it plain (notifications, pills).
 * With `details`, long details' own markers ("@" and "$") are taken out too.
 */
export function withoutMarkers(text: string, details = false): string {
  return text
    .split("\n")
    .map((line) =>
      formatLine(line, details)
        .filter((run) => !run.marker)
        .map((run) => run.text)
        .join(""),
    )
    .join("\n");
}

// ---- Tickboxes (long details only) ------------------------------------

/** A tickbox at the start of a line of long details: "[ ]", "[]", "[x]" or "[X]", after any indent. */
export interface Tickbox {
  /** The spaces or tabs before it. */
  indent: string;
  /** The tickbox as typed, e.g. "[ ]". */
  box: string;
  ticked: boolean;
}

/**
 * How the long text box holds a ticked box: "[x]" with a no-break space for the "x". It's exactly
 * as wide as the space in "[ ]", so ticking and unticking there don't move the text after the box. It's
 * only ever in the text box: the details are saved (and shown everywhere else) with "[x]".
 */
export const TICKED_IN_TEXT_BOX = "\u00a0";

const TICKBOX = /^([ \t]*)(\[[ xX\u00a0]?\])/;

/** The tickbox a line starts with, if any. */
/**
 * A separator line in long details: a line of just three or more "-" (a single line) or "=" (a
 * double line), with any spaces or tabs around them. Mixed characters, or anything else on the line,
 * don't count.
 */
export function separatorOf(line: string): "single" | "double" | undefined {
  const match = /^[ \t]*(-{3,}|={3,})[ \t]*$/.exec(line);
  if (!match) return undefined;
  return match[1]!.startsWith("-") ? "single" : "double";
}

export function tickboxOf(line: string): Tickbox | undefined {
  const match = TICKBOX.exec(line);
  if (!match) return undefined;
  const box = match[2]!;
  return { indent: match[1]!, box, ticked: box === "[x]" || box === "[X]" || box === `[${TICKED_IN_TEXT_BOX}]` };
}

/** Changes each line's tickbox "[?]" whose inside is `from` (one character) to have `to` inside. */
function swapTickboxInsides(text: string, from: RegExp, to: string): string {
  return text
    .split("\n")
    .map((line) => {
      const tickbox = tickboxOf(line);
      if (!tickbox || tickbox.box.length !== 3 || !from.test(tickbox.box[1]!)) return line;
      const inside = tickbox.indent.length + 1;
      return line.slice(0, inside) + to + line.slice(inside + 1);
    })
    .join("\n");
}

/**
 * Long details as the text box holds them: ticked boxes with TICKED_IN_TEXT_BOX inside (the same length), and
 * after each image's line a filler line for each further line it's high (see withImageFillers), so with
 * images it's longer: savedOffsetOf finds where a place in it is in the saved text.
 */
export function detailsForTextBox(text: string): string {
  return withImageFillers(swapTickboxInsides(text, /^[xX]$/, TICKED_IN_TEXT_BOX));
}

/** The text box's text as it's saved: ticked boxes back to "[x]", and images' filler lines taken out. */
export function detailsFromTextBox(text: string): string {
  return withoutImageFillers(swapTickboxInsides(text, new RegExp(`^${TICKED_IN_TEXT_BOX}$`), "x"));
}

/**
 * Long text details with `addition` put at the end, starting on a line of its own: after a line break
 * if the details don't already end with one (nothing is added before it when the details are empty).
 */
export function appendOnNewLine(details: string, addition: string): string {
  if (details === "" || details.endsWith("\n")) return details + addition;
  return `${details}\n${addition}`;
}

/** A change to make to some text: replace [from, to) with `insert`. */
export interface TextEdit {
  from: number;
  to: number;
  insert: string;
}

const lineStartOf = (text: string, lineIndex: number) => {
  let start = 0;
  for (let index = 0; index < lineIndex; index++) start = text.indexOf("\n", start) + 1;
  return start;
};

/**
 * Ticking or unticking line `lineIndex`'s tickbox: "[ ]" and "[]" become "[x]", "[x]" and "[X]" become
 * "[ ]". `ticked` is what goes in a box being ticked: TICKED_IN_TEXT_BOX for the text box's text.
 */
export function tickboxToggle(text: string, lineIndex: number, ticked = "x"): TextEdit | undefined {
  const lineStart = lineStartOf(text, lineIndex);
  const end = text.indexOf("\n", lineStart);
  const tickbox = tickboxOf(text.slice(lineStart, end < 0 ? undefined : end));
  if (!tickbox) return undefined;
  const inside = lineStart + tickbox.indent.length + 1;
  if (tickbox.box === "[]") return { from: inside, to: inside, insert: ticked };
  return { from: inside, to: inside + 1, insert: tickbox.ticked ? " " : ticked };
}

/**
 * The spaces a just-typed tickbox needs once text is typed after it, on the line starting at `lineStart`:
 * "[]Hello" and "[] Hello" become "[ ] Hello", and "[x]Done" becomes "[x] Done". Undefined if it needs none.
 */
export function tickboxSpacing(text: string, lineStart: number): TextEdit | undefined {
  const line = text.slice(lineStart).split("\n", 1)[0]!;
  const empty = /^([ \t]*)\[\] ?(?=\S)/.exec(line);
  if (empty) {
    const inside = lineStart + empty[1]!.length + 1;
    return { from: inside, to: lineStart + empty[0].length, insert: " ] " };
  }
  const filled = /^[ \t]*\[[ xX\u00a0]\](?=\S)/.exec(line);
  if (filled) {
    const after = lineStart + filled[0].length;
    return { from: after, to: after, insert: " " };
  }
  return undefined;
}
