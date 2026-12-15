import { describe, expect, it } from "vitest";
import {
  IMAGE_FILLER,
  MAX_IMAGES_PER_NOTE,
  caretOutsideImages,
  detailsForTextBox,
  detailsFromTextBox,
  imageBlocksOf,
  imageDeleteEdit,
  imageIdsOf,
  imageLineOf,
  imageLinesFor,
  imageMaxLinesFor,
  imageBlockText,
  imageRepairEdit,
  imageSafeEdit,
  imageStoredSize,
  isJpeg,
  longNoteSize,
  matchesSearch,
  savedOffsetOf,
  validateNoteDetails,
  withoutImageLines,
} from "../src/index";
import { note } from "./helpers";

const A = "0123456789abcdef";
const B = "fedcba9876543210";
const F = IMAGE_FILLER;

function apply(text: string, edit: { from: number; to: number; insert: string } | null | undefined): string {
  if (!edit) return text;
  return text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
}

describe("image lines", () => {
  it("reads an image's line", () => {
    expect(imageLineOf(`[image:${A} 3]`)).toEqual({ id: A, lines: 3 });
    expect(imageLineOf(`[image:${A} 20]`)).toEqual({ id: A, lines: 20 });
  });

  it("isn't fooled by other lines", () => {
    expect(imageLineOf(`[image:${A} 21]`)).toBeUndefined();
    expect(imageLineOf(`[image:${A} 0]`)).toBeUndefined();
    expect(imageLineOf(`x [image:${A} 3]`)).toBeUndefined();
    expect(imageLineOf(`[image:${A.toUpperCase()} 3]`)).toBeUndefined();
    expect(imageLineOf("[image:abc 3]")).toBeUndefined();
  });

  it("lists each image once, and leaves them out of searches", () => {
    const text = `a\n[image:${A} 2]\nb\n[image:${B} 1]\n[image:${A} 2]`;
    expect(imageIdsOf(text)).toEqual([A, B]);
    expect(withoutImageLines(text)).toBe("a\nb");
    expect(matchesSearch(note({ id: 1, detailsText: text }), ["image"])).toBe(false);
    expect(matchesSearch(note({ id: 1, detailsText: text }), ["b"])).toBe(true);
  });

  it("counts an image as one line of a long note", () => {
    expect(longNoteSize({ detailsText: `a\n[image:${A} 5]\nb` })).toEqual({ count: 3, unit: "lines" });
  });

  it("allows at most 10 images in a note", () => {
    const ids = Array.from({ length: MAX_IMAGES_PER_NOTE + 1 }, (_, n) => n.toString(16).padStart(16, "0"));
    const lines = (count: number) => ids.slice(0, count).map((id) => `[image:${id} 1]`).join("\n");
    expect(validateNoteDetails({ detailsText: lines(MAX_IMAGES_PER_NOTE) }).ok).toBe(true);
    // The same image twice counts once.
    expect(validateNoteDetails({ detailsText: `${lines(MAX_IMAGES_PER_NOTE)}\n[image:${ids[0]} 2]` }).ok).toBe(true);
    expect(validateNoteDetails({ detailsText: lines(MAX_IMAGES_PER_NOTE + 1) })).toMatchObject({ ok: false });
  });
});

describe("the text box's filler lines", () => {
  const saved = `top\n[image:${A} 3]\n[x] done\n[image:${B} 1]`;
  const inBox = `top\n[image:${A} 3]\n${F}\n${F}\n[ ] done\n[image:${B} 1]`;

  it("are added after each image's line, and taken out when saved", () => {
    expect(detailsForTextBox(saved)).toBe(inBox);
    expect(detailsFromTextBox(inBox)).toBe(saved);
  });

  it("make each image a block of its height", () => {
    const blocks = imageBlocksOf(inBox);
    expect(blocks).toEqual([
      { id: A, lines: 3, from: 4, to: 4 + `[image:${A} 3]\n${F}\n${F}`.length },
      { id: B, lines: 1, from: inBox.length - `[image:${B} 1]`.length, to: inBox.length },
    ]);
    // An image's line just typed, without its filler lines, isn't an image.
    expect(imageBlocksOf(`[image:${A} 3]\nmore`)).toEqual([]);
  });

  it("map places in the text box to places in the saved text", () => {
    const block = imageBlocksOf(inBox)[0]!;
    expect(savedOffsetOf(inBox, 2)).toBe(2);
    expect(savedOffsetOf(inBox, block.from + 3)).toBe(block.from + 3);
    // Inside the filler lines: the end of the image's line.
    expect(savedOffsetOf(inBox, block.to - 1)).toBe(saved.indexOf("\n[x]"));
    expect(savedOffsetOf(inBox, block.to + 1)).toBe(saved.indexOf("[x]"));
    expect(detailsFromTextBox(inBox).slice(savedOffsetOf(inBox, block.to + 1))).toBe(saved.slice(saved.indexOf("[x]")));
  });
});

describe("editing next to an image", () => {
  const text = `ab\n[image:${A} 3]\n${F}\n${F}\ncd`;
  const block = imageBlocksOf(text)[0]!;

  it("types on a line of its own against an image", () => {
    expect(apply(text, imageSafeEdit(text, { from: block.from, to: block.from, insert: "x" }))).toBe(`ab\nx\n[image:${A} 3]\n${F}\n${F}\ncd`);
    expect(apply(text, imageSafeEdit(text, { from: block.to, to: block.to, insert: "x" }))).toBe(`ab\n[image:${A} 3]\n${F}\n${F}\nx\ncd`);
    // Inside it: just after it.
    expect(apply(text, imageSafeEdit(text, { from: block.from + 4, to: block.from + 4, insert: "x" }))).toBe(`ab\n[image:${A} 3]\n${F}\n${F}\nx\ncd`);
  });

  it("deletes an image whole when a change reaches into it", () => {
    expect(apply(text, imageSafeEdit(text, { from: 1, to: block.from + 2, insert: "" }))).toBe("a\ncd");
    expect(apply(text, imageSafeEdit(text, { from: block.to - 1, to: text.length, insert: "" }))).toBe("ab\n");
  });

  it("never joins a line onto an image", () => {
    // Deleting the line break before it, from the line above.
    expect(apply(text, imageSafeEdit(text, { from: 2, to: 3, insert: "" }))).toBe(text);
    // Deleting the line break after it, from the line below.
    expect(apply(text, imageSafeEdit(text, { from: block.to, to: block.to + 1, insert: "" }))).toBe(text);
  });

  it("leaves changes away from images as they are", () => {
    const edit = { from: 0, to: 1, insert: "z" };
    expect(imageSafeEdit(text, edit)).toBe(edit);
  });

  it("deletes the image with Backspace at the start of the line after it, or Delete at the end of the line before", () => {
    expect(apply(text, imageDeleteEdit(text, block.to + 1, true))).toBe("ab\ncd");
    expect(apply(text, imageDeleteEdit(text, block.from - 1, false))).toBe("ab\ncd");
  });

  it("takes out an empty line next to an image as usual", () => {
    const spaced = `ab\n\n[image:${A} 2]\n${F}\n\ncd`;
    const spacedBlock = imageBlocksOf(spaced)[0]!;
    expect(imageDeleteEdit(spaced, spacedBlock.to + 1, true)).toBeUndefined();
    expect(imageDeleteEdit(spaced, spacedBlock.from - 1, false)).toBeUndefined();
  });

  it("keeps the empty last line after an image", () => {
    const last = `[image:${A} 2]\n${F}\n`;
    expect(imageDeleteEdit(last, last.length, true)).toBeNull();
  });
});

describe("the cursor", () => {
  const text = `ab\n[image:${A} 3]\n${F}\n${F}\ncd`;
  const block = imageBlocksOf(text)[0]!;

  it("stays out of an image", () => {
    expect(caretOutsideImages(text, block.from + 5, 0)).toBe(block.to + 1);
    expect(caretOutsideImages(text, block.from + 5, text.length)).toBe(block.from - 1);
    expect(caretOutsideImages(text, block.to, block.to + 1)).toBe(block.from - 1);
    expect(caretOutsideImages(text, block.from, block.from - 1)).toBe(block.to + 1);
    expect(caretOutsideImages(text, 1, 0)).toBe(1);
  });

  it("can be at the very start or end of the text, before or after an image there", () => {
    const only = `[image:${A} 2]\n${F}`;
    expect(caretOutsideImages(only, 0, undefined)).toBe(0);
    expect(caretOutsideImages(only, only.length, undefined)).toBe(only.length);
  });

  it("passes images one straight after another", () => {
    const two = `a\n[image:${A} 1]\n[image:${B} 2]\n${F}\nz`;
    const [first, second] = imageBlocksOf(two);
    expect(caretOutsideImages(two, first!.to, 0)).toBe(second!.to + 1);
    expect(caretOutsideImages(two, second!.from + 2, two.length)).toBe(first!.from - 1);
  });
});

describe("repairing broken images", () => {
  it("takes out what's left of an image", () => {
    expect(apply(`a\n[image:${A} 3]\n${F}\nb`, imageRepairEdit(`a\n[image:${A} 3]\n${F}\nb`))).toBe("a\nb");
    expect(apply(`a\n${F}\nb`, imageRepairEdit(`a\n${F}\nb`))).toBe("a\nb");
  });

  it("leaves whole images, and typed image lines, alone", () => {
    expect(imageRepairEdit(`a\n[image:${A} 3]\n${F}\n${F}\nb`)).toBeUndefined();
    expect(imageRepairEdit(`a\n[image:${A} 3]\nb`)).toBeUndefined();
  });
});

describe("pasted image sizes", () => {
  it("keep their own height, to the nearest line", () => {
    expect(imageLinesFor({ width: 200, height: 100 }, 24, 1000)).toBe(4);
  });

  it("are at most 20 lines high and 30 lines wide", () => {
    expect(imageLinesFor({ width: 300, height: 2000 }, 24, 1000)).toBe(20);
    // 16:9 at 30 lines wide (720px) is 16 whole lines.
    expect(imageLinesFor({ width: 1920, height: 1080 }, 24, 1000)).toBe(16);
  });

  it("fit the text box", () => {
    expect(imageLinesFor({ width: 1920, height: 1080 }, 24, 340)).toBe(7);
    expect(imageLinesFor({ width: 10000, height: 10 }, 24, 340)).toBe(1);
  });

  it("are stored at twice their normal size, or the image's own if smaller", () => {
    expect(imageStoredSize({ width: 1920, height: 1080 }, 16)).toEqual({ width: 1365, height: 768 });
    expect(imageStoredSize({ width: 400, height: 200 }, 4)).toEqual({ width: 384, height: 192 });
    expect(imageStoredSize({ width: 100, height: 50 }, 4)).toEqual({ width: 100, height: 50 });
    // Very wide: no wider than 30 lines.
    expect(imageStoredSize({ width: 10000, height: 100 }, 1)).toEqual({ width: 1440, height: 14 });
  });

  it("recognise a JPEG", () => {
    expect(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(isJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
  });
});

describe("imageMaxLinesFor and imageBlockText", () => {
  it("gives the most lines an image's shape allows", () => {
    expect(imageMaxLinesFor({ width: 10, height: 10 }, 24, 1000)).toBe(20);
    expect(imageMaxLinesFor({ width: 1920, height: 1080 }, 24, 1000)).toBe(16);
    expect(imageMaxLinesFor({ width: 1920, height: 1080 }, 24, 340)).toBe(7);
    expect(imageMaxLinesFor({ width: 10000, height: 1 }, 24, 1000)).toBe(1);
  });
  it("writes an image as the text box holds it", () => {
    expect(imageBlockText({ id: "0123456789abcdef", lines: 1 })).toBe("[image:0123456789abcdef 1]");
    expect(imageBlockText({ id: "0123456789abcdef", lines: 3 })).toBe("[image:0123456789abcdef 3]\n\u2060\n\u2060");
  });
});
