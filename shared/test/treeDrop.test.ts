import { describe, expect, it } from "vitest";
import { nearestLevel, treeDropAnchor, treeDropLevels, type TreeDropRow } from "../src/index";

/*
 * Holiday plans (1, long-form)
 *   Hotels (2, long-form)
 *     Pick a hotel (3)
 * Garden ideas (4)
 * Shopping (5, long-form)
 */
const rows: TreeDropRow[] = [
  { id: 1, depth: 0, canHoldChildren: true },
  { id: 2, depth: 1, canHoldChildren: true },
  { id: 3, depth: 2, canHoldChildren: false },
  { id: 4, depth: 0, canHoldChildren: false },
  { id: 5, depth: 0, canHoldChildren: true },
];

describe("treeDropLevels", () => {
  it("offers every level from the row below's to the row above's (one deeper inside a long-form note)", () => {
    // Between "Pick a hotel" and "Garden ideas": the top level, inside Holiday plans, or inside Hotels.
    expect(treeDropLevels(rows, 3)).toEqual([
      { depth: 0, parentId: undefined },
      { depth: 1, parentId: 1 },
      { depth: 2, parentId: 2 },
    ]);
  });

  it("goes no shallower than the row below, which keeps the tree whole", () => {
    // Between "Hotels" and "Pick a hotel": only inside Hotels.
    expect(treeDropLevels(rows, 2)).toEqual([{ depth: 2, parentId: 2 }]);
    // Between "Holiday plans" and "Hotels": only inside Holiday plans.
    expect(treeDropLevels(rows, 1)).toEqual([{ depth: 1, parentId: 1 }]);
  });

  it("offers no level inside a note that can't hold notes", () => {
    expect(treeDropLevels(rows, 4)).toEqual([{ depth: 0, parentId: undefined }]);
  });

  it("at the top and bottom of the list", () => {
    expect(treeDropLevels(rows, 0)).toEqual([{ depth: 0, parentId: undefined }]);
    expect(treeDropLevels(rows, 5)).toEqual([
      { depth: 0, parentId: undefined },
      { depth: 1, parentId: 5 },
    ]);
    expect(treeDropLevels([], 0)).toEqual([{ depth: 0, parentId: undefined }]);
  });
});

describe("nearestLevel", () => {
  it("takes the level closest to the one wanted", () => {
    const levels = treeDropLevels(rows, 3);
    expect(nearestLevel(levels, -2)?.depth).toBe(0);
    expect(nearestLevel(levels, 1)?.depth).toBe(1);
    expect(nearestLevel(levels, 7)?.depth).toBe(2);
    expect(nearestLevel([], 1)).toBeUndefined();
  });
});

describe("treeDropAnchor", () => {
  it("goes straight after the note before it at its level", () => {
    expect(treeDropAnchor(rows, 3, 2)).toEqual({ after: 3 });
    expect(treeDropAnchor(rows, 3, 1)).toEqual({ after: 2 });
    expect(treeDropAnchor(rows, 3, 0)).toEqual({ after: 1 });
  });

  it("with none before it, straight before the note after it at its level", () => {
    expect(treeDropAnchor(rows, 0, 0)).toEqual({ before: 1 });
    expect(treeDropAnchor(rows, 1, 1)).toEqual({ before: 2 });
  });

  it("with neither, after the notes already inside its new parent", () => {
    // Inside Shopping, which shows no notes inside it (it may have hidden ones).
    expect(treeDropAnchor(rows, 5, 1)).toEqual({ lastChildOf: 5 });
    expect(treeDropAnchor(rows, 2, 2)).toEqual({ before: 3 });
    expect(treeDropAnchor([], 0, 0)).toEqual({ start: true });
  });
});
