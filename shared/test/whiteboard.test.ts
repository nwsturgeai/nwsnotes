import { describe, expect, it } from "vitest";
import { boundingBox, sameBox, scrollExtent, startingView } from "../src/index";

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
