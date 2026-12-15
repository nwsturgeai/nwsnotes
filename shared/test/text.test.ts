import { describe, expect, it } from "vitest";
import {
  detailsForTextBox,
  detailsFromTextBox,
  formatLine,
  linkParts,
  TICKED_IN_TEXT_BOX,
  separatorOf,
  tickboxOf,
  tickboxSpacing,
  tickboxToggle,
  withoutMarkers,
  type TextEdit,
} from "../src/index";

/** Each run as "text" with its styles, markers shown as [*]. */
function runs(line: string, details = false): string[] {
  return formatLine(line, details).map((run) => (run.marker ? `[${run.text}]` : run.styles.length > 0 ? `${run.text}:${run.styles.join("+")}` : run.text));
}

function apply(text: string, edit: TextEdit | undefined): string {
  if (!edit) return text;
  return text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
}

describe("formatLine", () => {
  it("styles text between markers", () => {
    expect(runs("a *bold* word")).toEqual(["a ", "[*]", "bold:bold", "[*]", " word"]);
    expect(runs("_u_ /i/ -s- #h#")).toEqual(["[_]", "u:underline", "[_]", " ", "[/]", "i:italic", "[/]", " ", "[-]", "s:strikethrough", "[-]", " ", "[#]", "h:highlight", "[#]"]);
  });

  it("nests markers", () => {
    expect(runs("*_both_*")).toEqual(["[*]", "[_]", "both:bold+underline", "[_]", "[*]"]);
  });

  it("only counts markers at the start or end of a word", () => {
    expect(runs("and/or 12/11/2026")).toEqual(["and/or 12/11/2026"]);
    expect(runs("a * b * c")).toEqual(["a * b * c"]);
    expect(runs("2*3*4")).toEqual(["2*3*4"]);
  });

  it("allows brackets and quotes before and punctuation after", () => {
    expect(runs("(*bold*), ok")).toEqual(["(", "[*]", "bold:bold", "[*]", "), ok"]);
  });

  it("leaves a marker with no partner as text", () => {
    expect(runs("*not closed")).toEqual(["*not closed"]);
    expect(runs("**")).toEqual(["**"]);
  });

  it("always adds up to the line", () => {
    for (const line of ["", "plain", "*a* _b_ /c/", "x *y _z_* w", "#urgent# -done-!", "*a", "*_x*_"]) {
      expect(formatLine(line).map((run) => run.text).join(""), line).toBe(line);
    }
  });

  it("has red and green highlights in long details only", () => {
    expect(runs("@red@ $green$")).toEqual(["@red@ $green$"]);
    expect(runs("@red@ and $green$", true)).toEqual([
      "[@]",
      "red:highlight-red",
      "[@]",
      " and ",
      "[$]",
      "green:highlight-green",
      "[$]",
    ]);
    for (const line of ["mail a@b.com", "$5 to $10", "$5-$10", "@home and @work"]) {
      expect(formatLine(line, true), line).toEqual([{ text: line, styles: [], marker: false }]);
    }
    expect(withoutMarkers("@Call@ *Bob* $done$", true)).toBe("Call Bob done");
    expect(withoutMarkers("@Call@ $done$")).toBe("@Call@ $done$");
  });

  it("takes the markers out for plain text, line by line", () => {
    expect(withoutMarkers("*Buy* milk\n_and_ /eggs/")).toBe("Buy milk\nand eggs");
  });
});

describe("tickboxes", () => {
  it("finds a tickbox at the start of a line, after any indent", () => {
    expect(tickboxOf("[ ] milk")).toEqual({ indent: "", box: "[ ]", ticked: false });
    expect(tickboxOf("  [x] eggs")).toEqual({ indent: "  ", box: "[x]", ticked: true });
    expect(tickboxOf("\t[X]")).toEqual({ indent: "\t", box: "[X]", ticked: true });
    expect(tickboxOf("[]")).toEqual({ indent: "", box: "[]", ticked: false });
    expect(tickboxOf(`[${TICKED_IN_TEXT_BOX}]`)).toMatchObject({ ticked: true });
    expect(tickboxOf("milk [ ]")).toBeUndefined();
    expect(tickboxOf("[y]")).toBeUndefined();
  });

  it("swaps ticked boxes to and from the text box's form, keeping the length", () => {
    const saved = "[x] a\n  [X] b\n[ ] c\nnot [x]";
    const inBox = detailsForTextBox(saved);
    expect(inBox).toBe(`[${TICKED_IN_TEXT_BOX}] a\n  [${TICKED_IN_TEXT_BOX}] b\n[ ] c\nnot [x]`);
    expect(inBox).toHaveLength(saved.length);
    expect(detailsFromTextBox(inBox)).toBe("[x] a\n  [x] b\n[ ] c\nnot [x]");
  });

  it("ticks and unticks a line's box", () => {
    const text = "[ ] a\n  [x] b\n[] c\nd";
    expect(apply(text, tickboxToggle(text, 0))).toBe("[x] a\n  [x] b\n[] c\nd");
    expect(apply(text, tickboxToggle(text, 1))).toBe("[ ] a\n  [ ] b\n[] c\nd");
    expect(apply(text, tickboxToggle(text, 2))).toBe("[ ] a\n  [x] b\n[x] c\nd");
    expect(apply(text, tickboxToggle(text, 0, TICKED_IN_TEXT_BOX))).toBe(`[${TICKED_IN_TEXT_BOX}] a\n  [x] b\n[] c\nd`);
    expect(tickboxToggle(text, 3)).toBeUndefined();
  });

  it("spaces out a just-typed tickbox once text follows it", () => {
    expect(apply("[]Hello", tickboxSpacing("[]Hello", 0))).toBe("[ ] Hello");
    expect(apply("[] Hello", tickboxSpacing("[] Hello", 0))).toBe("[ ] Hello");
    expect(apply("x\n  [x]Done", tickboxSpacing("x\n  [x]Done", 2))).toBe("x\n  [x] Done");
    expect(tickboxSpacing("[ ] Fine", 0)).toBeUndefined();
    expect(tickboxSpacing("[]", 0)).toBeUndefined();
  });
});

describe("linkParts", () => {
  /** Each part as "text" or "text->href". */
  const parts = (text: string) => linkParts(text).map((part) => (part.href ? `${part.text}->${part.href}` : part.text));

  it("finds web addresses", () => {
    expect(parts("Read https://example.com/a?b=1#c now")).toEqual(["Read ", "https://example.com/a?b=1#c->https://example.com/a?b=1#c", " now"]);
    expect(parts("http://a.org")).toEqual(["http://a.org->http://a.org"]);
    expect(parts("see www.example.com and HTTPS://B.COM")).toEqual(["see ", "www.example.com->https://www.example.com", " and ", "HTTPS://B.COM->HTTPS://B.COM"]);
  });

  it("leaves out punctuation ending the sentence", () => {
    expect(parts("Go to https://a.com/x.")).toEqual(["Go to ", "https://a.com/x->https://a.com/x", "."]);
    expect(parts("https://a.com, then")).toEqual(["https://a.com->https://a.com", ", then"]);
    expect(parts('"https://a.com"')).toEqual(['"', "https://a.com->https://a.com", '"']);
  });

  it("keeps a closing bracket only with its opening one", () => {
    expect(parts("(see https://a.com/x)")).toEqual(["(see ", "https://a.com/x->https://a.com/x", ")"]);
    expect(parts("https://en.wikipedia.org/wiki/Foo_(bar)")).toEqual(["https://en.wikipedia.org/wiki/Foo_(bar)->https://en.wikipedia.org/wiki/Foo_(bar)"]);
    expect(parts("(https://a.com/x).")).toEqual(["(", "https://a.com/x->https://a.com/x", ")."]);
  });

  it("ignores what isn't an address", () => {
    expect(parts("no links here")).toEqual(["no links here"]);
    expect(parts("https:// alone, and https://.")).toEqual(["https:// alone, and https://."]);
    expect(parts("me@www.example.com")).toEqual(["me@www.example.com"]);
    expect(parts("")).toEqual([]);
  });
});

describe("separatorOf", () => {
  it("finds single and double separator lines", () => {
    expect(separatorOf("---")).toBe("single");
    expect(separatorOf("  ------\t")).toBe("single");
    expect(separatorOf("===")).toBe("double");
    expect(separatorOf(" ======== ")).toBe("double");
  });

  it("ignores anything else", () => {
    for (const line of ["--", "==", "-=-", "---=", "--- x", "a ---", "- - -", "", "-text-"]) {
      expect(separatorOf(line)).toBeUndefined();
    }
  });
});
