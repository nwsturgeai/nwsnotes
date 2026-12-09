import { describe, expect, it } from "vitest";
import { backZ, boundingBox, frontZ, newNotePlace, sameBox, scrollExtent, startingView, topZ } from "../src/index";

const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });

describe("boundingBox", () => {
  it("is nothing for no boxes", () => {
    expect(boundingBox([])).toBeUndefined();
  });
  it("holds every box, whatever the signs", () => {
    expect(boundingBox([box(10, 20, 30, 40), box(-50, 5, 0, 100)])).toEqual(box(-50, 5, 30, 100));
  });
});

describe("scrollExtent", () => {
  const view = box(0, 0, 400, 300);

  it("is the view plus half a view on each side when there are no notes", () => {
    expect(scrollExtent([], view)).toEqual(box(-200, -150, 600, 450));
  });

  it("reaches half a view beyond the furthest note in any direction", () => {
    const notes = [box(500, 100, 700, 160), box(-300, 900, -100, 950)];
    expect(scrollExtent(notes, view)).toEqual(box(-500, -150, 900, 1100));
  });

  it("doesn't depend on where the view is while it's inside the notes", () => {
    const notes = [box(-1000, -1000, 1000, 1000)];
    const here = scrollExtent(notes, box(0, 0, 400, 300));
    expect(scrollExtent(notes, box(-500, 200, -100, 500))).toEqual(here);
  });

  it("grows to include a view panned past the notes, and keeps the margin beyond it", () => {
    const notes = [box(0, 0, 100, 100)];
    const panned = box(-900, 0, -500, 300);
    const extent = scrollExtent(notes, panned);
    expect(extent.left).toBe(-1100);
    expect(extent.right).toBe(300);
    // The view sits half a view in from the extent's edge, so there's always something to scroll to.
    expect(panned.left - extent.left).toBe(200);
  });

  it("rounds outwards to whole pixels", () => {
    expect(scrollExtent([], box(0, 0, 301, 101))).toEqual(box(-151, -51, 452, 152));
  });
});

describe("startingView", () => {
  it("centres on the origin with no notes", () => {
    expect(startingView([], { width: 800, height: 600 })).toEqual({ x: -400, y: -300 });
  });
  it("centres on the notes", () => {
    expect(startingView([box(1000, 2000, 1200, 2100), box(1400, 2300, 1600, 2400)], { width: 800, height: 600 })).toEqual({ x: 900, y: 1900 });
  });
});

describe("sameBox", () => {
  it("compares every edge, and treats two missing boxes as the same", () => {
    expect(sameBox(box(1, 2, 3, 4), box(1, 2, 3, 4))).toBe(true);
    expect(sameBox(box(1, 2, 3, 4), box(1, 2, 3, 5))).toBe(false);
    expect(sameBox(undefined, undefined)).toBe(true);
    expect(sameBox(undefined, box(0, 0, 0, 0))).toBe(false);
  });
});

describe("newNotePlace", () => {
  const view = box(1000, 500, 1800, 1100);
  const size = { width: 120, height: 40 };

  it("puts the note's centre at the view's centre", () => {
    expect(newNotePlace(view, size, [])).toEqual({ x: 1340, y: 780 });
  });

  it("nudges down and right for each note already at that spot", () => {
    const first = newNotePlace(view, size, []);
    const second = newNotePlace(view, size, [first]);
    expect(second).toEqual({ x: 1356, y: 796 });
    const third = newNotePlace(view, size, [first, second]);
    expect(third).toEqual({ x: 1372, y: 812 });
  });

  it("isn't moved by notes elsewhere, or only near the spot", () => {
    expect(newNotePlace(view, size, [{ x: 1341, y: 780 }, { x: 0, y: 0 }])).toEqual({ x: 1340, y: 780 });
  });

  it("rounds to whole pixels", () => {
    expect(newNotePlace(box(0, 0, 301, 101), { width: 81, height: 31 }, [])).toEqual({ x: 110, y: 35 });
  });
});

describe("topZ", () => {
  it("is above every z, and 1 with none", () => {
    expect(topZ([])).toBe(1);
    expect(topZ([{ z: 3 }, { z: -7 }, { z: 9 }])).toBe(10);
    expect(topZ([{ z: -5 }])).toBe(-4);
  });
});

describe("frontZ and backZ", () => {
  const placed = [
    { noteId: 1, z: 3 },
    { noteId: 2, z: 7 },
    { noteId: 3, z: -2 },
  ];
  it("puts a note one above the highest of the others, or one below the lowest", () => {
    expect(frontZ(placed, 1, 3)).toBe(8);
    expect(backZ(placed, 1, 3)).toBe(-3);
  });
  it("leaves a note already in front (or at the back) where it is", () => {
    expect(frontZ(placed, 2, 7)).toBe(7);
    expect(backZ(placed, 3, -2)).toBe(-2);
  });
  it("brings up a note level with the highest, rather than leaving it level", () => {
    expect(frontZ([...placed, { noteId: 4, z: 7 }], 4, 7)).toBe(8);
    expect(backZ([...placed, { noteId: 4, z: -2 }], 4, -2)).toBe(-3);
  });
  it("works for a note not yet on the board, and for a board with no other notes", () => {
    expect(frontZ(placed, 9)).toBe(8);
    expect(backZ(placed, 9)).toBe(-3);
    expect(frontZ([{ noteId: 1, z: 5 }], 1, 5)).toBe(5);
    expect(frontZ([], 1)).toBe(1);
  });
});
