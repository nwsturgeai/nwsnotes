import { describe, expect, it } from "vitest";
import {
  allows,
  bulkTagsProblem,
  descendantIds,
  detailsPagesOf,
  higherPermission,
  isAncestor,
  isLongForm,
  isStylusNote,
  LIFETIME_ACTIVE,
  LIFETIME_ARCHIVED,
  LIFETIME_BIN,
  LIFETIME_CATEGORY,
  LIFETIME_CATEGORY_ID,
  LIFETIME_NEW,
  LIFETIME_WAITING,
  lifetimeOf,
  longNoteSize,
  mergeNoteOrders,
  orderNotes,
  parentForTabMove,
  sameTags,
  sharedTagIdsOf,
  shortOwnerName,
  sortByCategory,
  splitSharedNoteTags,
  stylusNoteLimitOf,
  tagLabel,
  tagsForTabMove,
  withBulkTags,
  type Category,
  type Tab,
} from "../src/index";
import { note, PNG } from "./helpers";

describe("share permissions", () => {
  it("orders read, edit and delete", () => {
    expect(allows("delete", "edit")).toBe(true);
    expect(allows("edit", "edit")).toBe(true);
    expect(allows("read", "edit")).toBe(false);
    expect(higherPermission("read", "edit")).toBe("edit");
    expect(higherPermission("delete", "read")).toBe("delete");
  });

  it("shortens owners' names beside shared tags", () => {
    expect(shortOwnerName("Christopher")).toBe("Christophe…");
    expect(shortOwnerName("Pat")).toBe("Pat");
    expect(tagLabel({ id: 1, name: "Shopping", ownerName: "Pat" })).toBe("Shopping (Pat)");
    expect(tagLabel({ id: 1, name: "Shopping" })).toBe("Shopping");
  });
});

describe("note kinds", () => {
  it("measures long notes in lines as typed, or pages", () => {
    expect(longNoteSize(note({ id: 1 }))).toBeUndefined();
    expect(longNoteSize(note({ id: 1, detailsText: "" }))).toEqual({ count: 0, unit: "lines" });
    expect(longNoteSize(note({ id: 1, detailsText: "\n \n" }))).toEqual({ count: 0, unit: "lines" });
    expect(longNoteSize(note({ id: 1, detailsText: "One" }))).toEqual({ count: 1, unit: "lines" });
    expect(longNoteSize(note({ id: 1, detailsText: "One\n\nThree\n\n" }))).toEqual({ count: 3, unit: "lines" });
    expect(longNoteSize(note({ id: 1, detailsImage: "" }))).toEqual({ count: 1, unit: "pages" });
    expect(longNoteSize(note({ id: 1, detailsImage: PNG, detailsMorePages: ["", PNG] }))).toEqual({ count: 3, unit: "pages" });
  });

  it("knows long and stylus notes", () => {
    expect(isLongForm(note({ id: 1 }))).toBe(false);
    expect(isLongForm(note({ id: 1, detailsText: "" }))).toBe(true);
    expect(isLongForm(note({ id: 1, detailsImage: "" }))).toBe(true);
    expect(isStylusNote({ titleImage: PNG })).toBe(true);
    expect(isStylusNote({ detailsImage: "" })).toBe(true);
    expect(isStylusNote({})).toBe(false);
  });

  it("lists handwritten pages in order", () => {
    expect(detailsPagesOf({})).toEqual([]);
    expect(detailsPagesOf({ detailsImage: PNG })).toEqual([PNG]);
    expect(detailsPagesOf({ detailsImage: "", detailsMorePages: [PNG, ""] })).toEqual(["", PNG, ""]);
  });

  it("limits stylus notes to 5% of the note limit, and at least 1", () => {
    expect(stylusNoteLimitOf(1000)).toBe(50);
    expect(stylusNoteLimitOf(119)).toBe(5);
    expect(stylusNoteLimitOf(10)).toBe(1);
  });

  it("assumes Active when a note has no Lifetime tag", () => {
    expect(lifetimeOf(note({ id: 1, tagIds: [5, LIFETIME_BIN] }))).toBe(LIFETIME_BIN);
    expect(lifetimeOf(note({ id: 1, tagIds: [5] }))).toBe(LIFETIME_ACTIVE);
  });

  it("compares tag lists in any order", () => {
    expect(sameTags([1, 2], [2, 1])).toBe(true);
    expect(sameTags([1, 2], [1])).toBe(false);
  });
});

describe("parents and children", () => {
  // 1 ← 2 ← 3, and 4 on its own.
  const notes = [note({ id: 1 }), note({ id: 2, parentId: 1 }), note({ id: 3, parentId: 2 }), note({ id: 4 })];

  it("finds ancestors up the chain", () => {
    expect(isAncestor(notes, 1, 3)).toBe(true);
    expect(isAncestor(notes, 2, 3)).toBe(true);
    expect(isAncestor(notes, 3, 1)).toBe(false);
    expect(isAncestor(notes, 4, 3)).toBe(false);
  });

  it("finds every descendant", () => {
    expect(descendantIds(notes, 1)).toEqual(new Set([2, 3]));
    expect(descendantIds(notes, 3)).toEqual(new Set());
  });

  it("doesn't loop forever on a loop in the data", () => {
    const looped = [note({ id: 1, parentId: 2 }), note({ id: 2, parentId: 1 })];
    expect(isAncestor(looped, 3, 1)).toBe(false);
    expect(descendantIds(looped, 1)).toEqual(new Set([2]));
  });
});

describe("note order", () => {
  it("puts ordered notes first, then the rest as given", () => {
    const notes = [1, 2, 3, 4].map((id) => ({ id }));
    expect(orderNotes(notes, [3, 1, 99]).map((n) => n.id)).toEqual([3, 1, 2, 4]);
  });

  it("merges tabs' orders, keeping earlier tabs' order where they conflict", () => {
    expect(mergeNoteOrders([[1, 2, 3], [4, 2, 5]])).toEqual([1, 4, 2, 5, 3]);
    // 3 goes straight after the nearest placed note before it in its tab (1), even though 2 is after 1 there.
    expect(mergeNoteOrders([[1, 2], [2, 1, 3]])).toEqual([1, 3, 2]);
    expect(mergeNoteOrders([[1, 1, 2], [], [3]])).toEqual([1, 2, 3]);
  });

  it("sorts by a category's tag order, keeping the order within groups, with untagged notes last", () => {
    const colour: Category = { id: 1, name: "Colour", multiSelect: false, tags: [{ id: 10, name: "Red" }, { id: 11, name: "Blue" }] };
    const notes = [note({ id: 1 }), note({ id: 2, tagIds: [11] }), note({ id: 3, tagIds: [10] }), note({ id: 4, tagIds: [11] })];
    expect(sortByCategory(notes, colour).map((n) => n.id)).toEqual([3, 2, 4, 1]);
    expect(sortByCategory(notes, undefined)).toBe(notes);
  });

  it("sorts by Lifetime, counting a note with none as Active", () => {
    const notes = [note({ id: 1, tagIds: [LIFETIME_BIN] }), note({ id: 2 }), note({ id: 3, tagIds: [LIFETIME_NEW] })];
    expect(sortByCategory(notes, LIFETIME_CATEGORY).map((n) => n.id)).toEqual([3, 2, 1]);
  });
});

describe("tagsForTabMove", () => {
  const colour: Category = { id: 1, name: "Colour", multiSelect: false, tags: [{ id: 10, name: "Red" }, { id: 11, name: "Blue" }] };
  const place: Category = { id: 2, name: "Place", multiSelect: true, tags: [{ id: 20, name: "Home" }, { id: 21, name: "Work" }] };
  const categories = [LIFETIME_CATEGORY, colour, place];
  const tab = (id: number, name: string, categories: Tab["categories"]): Tab => ({ id, name, categories });
  const blue = tab(1, "Blue", [{ categoryId: 1, tagIds: [11] }]);
  const work = tab(2, "Work", [{ categoryId: 2, tagIds: [21] }]);

  it("replaces a single-select tag with the tab's, keeping Lifetime last", () => {
    expect(tagsForTabMove(note({ id: 1, tagIds: [10, LIFETIME_ACTIVE] }), categories, blue, undefined)).toEqual({
      ok: true,
      tagIds: [11, LIFETIME_ACTIVE],
      changes: [{ categoryId: 1, removed: [10], added: [11] }],
    });
  });

  it("keeps a tag the note already has, and takes off the tags of the tab it came from", () => {
    const moved = tagsForTabMove(note({ id: 1, tagIds: [21, 11, LIFETIME_ACTIVE] }), categories, blue, work);
    expect(moved).toEqual({ ok: true, tagIds: [11, LIFETIME_ACTIVE], changes: [{ categoryId: 2, removed: [21], added: [] }] });
  });

  it("adds to a multi-select category without removing what's there", () => {
    const moved = tagsForTabMove(note({ id: 1, tagIds: [20, LIFETIME_ACTIVE] }), categories, work, undefined);
    expect(moved).toMatchObject({ ok: true, tagIds: [20, 21, LIFETIME_ACTIVE] });
  });

  it("never makes a note New", () => {
    const newTab = tab(3, "Inbox", [{ categoryId: LIFETIME_CATEGORY_ID, tagIds: [LIFETIME_NEW] }]);
    expect(tagsForTabMove(note({ id: 1, tagIds: [LIFETIME_ACTIVE] }), categories, newTab, undefined)).toEqual({
      ok: false,
      error: `Notes can't be made New, so they can't be moved to "Inbox".`,
    });
  });

  it("refuses tabs that show tags shared with the user", () => {
    const shared: Category = { ...colour, id: -2, shared: true };
    const sharedTab = tab(4, "Theirs", [{ categoryId: -2, tagIds: [10] }]);
    expect(tagsForTabMove(note({ id: 1 }), [LIFETIME_CATEGORY, shared], sharedTab, undefined)).toMatchObject({ ok: false });
  });

  it("lets a shared note that already has the tab's shared tag take the tab's other tags", () => {
    const shared: Category = { id: -2, name: "Shared with me", multiSelect: true, shared: true, tags: [{ id: 30, name: "Shopping" }] };
    const sharedWork = tab(8, "Shopping work", [{ categoryId: -2, tagIds: [30] }, { categoryId: 2, tagIds: [21] }]);
    expect(tagsForTabMove(note({ id: 1, tagIds: [30, LIFETIME_ACTIVE] }), [LIFETIME_CATEGORY, colour, place, shared], sharedWork, undefined)).toMatchObject({
      ok: true,
      tagIds: [30, 21, LIFETIME_ACTIVE],
    });
  });

  it("takes off the tags the tab crosses", () => {
    const notWork = tab(5, "Not work", [{ categoryId: 2, tagIds: [], notTagIds: [21] }]);
    expect(tagsForTabMove(note({ id: 1, tagIds: [20, 21, LIFETIME_ACTIVE] }), categories, notWork, undefined)).toEqual({
      ok: true,
      tagIds: [20, LIFETIME_ACTIVE],
      changes: [{ categoryId: 2, removed: [21], added: [] }],
    });
    const redNotHome = tab(6, "Red", [{ categoryId: 1, tagIds: [10] }, { categoryId: 2, tagIds: [], notTagIds: [20] }]);
    expect(tagsForTabMove(note({ id: 1, tagIds: [11, 20, LIFETIME_ACTIVE] }), categories, redNotHome, undefined)).toMatchObject({
      ok: true,
      tagIds: [10, LIFETIME_ACTIVE],
    });
  });

  it("replaces a crossed Lifetime with Active, or failing that Waiting", () => {
    const notArchived = tab(7, "Current", [{ categoryId: LIFETIME_CATEGORY_ID, tagIds: [], notTagIds: [LIFETIME_ARCHIVED] }]);
    expect(tagsForTabMove(note({ id: 1, tagIds: [10, LIFETIME_ARCHIVED] }), categories, notArchived, undefined)).toMatchObject({
      ok: true,
      tagIds: [10, LIFETIME_ACTIVE],
    });
    const notActive = tab(8, "Quiet", [{ categoryId: LIFETIME_CATEGORY_ID, tagIds: [], notTagIds: [LIFETIME_ACTIVE, LIFETIME_ARCHIVED] }]);
    expect(tagsForTabMove(note({ id: 1, tagIds: [LIFETIME_ACTIVE] }), categories, notActive, undefined)).toMatchObject({
      ok: true,
      tagIds: [LIFETIME_WAITING],
    });
  });
});

describe("parentForTabMove", () => {
  const [one, two, three, four] = [note({ id: 1, detailsText: "" }), note({ id: 2, parentId: 1, detailsText: "" }), note({ id: 3, detailsText: "" }), note({ id: 4 })];
  const notebook = [one, two, three, four];

  it("leaves the parent alone when the tab has no parent notes, or the note is already under one", () => {
    expect(parentForTabMove(four, {}, notebook)).toBeUndefined();
    expect(parentForTabMove(two, { parents: [1] }, notebook)).toBeUndefined();
    expect(parentForTabMove(one, { parents: [1] }, notebook)).toBeUndefined();
    expect(parentForTabMove({ ...four, parentId: 2 }, { parents: [3, 1] }, notebook)).toBeUndefined();
  });

  it("gives the first of the tab's parent notes in the note's notebook otherwise", () => {
    expect(parentForTabMove(four, { parents: [3, 1] }, notebook)).toBe(3);
    expect(parentForTabMove(four, { parents: [99, 1] }, notebook)).toBe(1);
    expect(parentForTabMove(four, { parents: [99] }, notebook)).toBeUndefined();
  });

  it("never puts a note inside one of its own child notes", () => {
    expect(parentForTabMove(one, { parents: [2] }, notebook)).toBeUndefined();
    expect(parentForTabMove(one, { parents: [2, 3] }, notebook)).toBe(3);
  });
});

describe("the user's own tags on notes shared with them", () => {
  const colour: Category = { id: 1, name: "Colour", multiSelect: false, tags: [{ id: 10, name: "Red" }, { id: 11, name: "Blue" }] };
  const place: Category = { id: 2, name: "Place", multiSelect: true, tags: [{ id: 20, name: "Home" }, { id: 21, name: "Work" }] };
  const shared: Category = { id: -2, name: "Shared with me", multiSelect: true, shared: true, tags: [{ id: 30, name: "Shopping", ownerId: 7, ownerName: "Pat" }] };
  const categories = [colour, place, shared, LIFETIME_CATEGORY];

  it("splits a shared note's tags into the shared ones, the user's own and its Lifetime", () => {
    const sharedIds = sharedTagIdsOf(categories);
    expect([...sharedIds]).toEqual([30]);
    expect(splitSharedNoteTags([30, 21, 10, LIFETIME_WAITING], sharedIds)).toEqual({ shared: [30], own: [21, 10], lifetime: LIFETIME_WAITING });
    expect(splitSharedNoteTags([21], sharedIds)).toEqual({ shared: [], own: [21] });
  });

  it("checks a multi-select change: only the user's own tags, never both added and removed, one per single-select category", () => {
    expect(bulkTagsProblem([10], [21], categories)).toBeUndefined();
    expect(bulkTagsProblem([30], [], categories)).toBe("Tag 30 doesn't exist or can't be changed this way.");
    expect(bulkTagsProblem([LIFETIME_ACTIVE], [], categories)).toBe(`Tag ${LIFETIME_ACTIVE} doesn't exist or can't be changed this way.`);
    expect(bulkTagsProblem([20], [20], categories)).toBe("A tag can't be both added and removed.");
    expect(bulkTagsProblem([10, 11], [], categories)).toBe('Only one tag can be chosen from "Colour".');
  });

  it("applies a multi-select change, an added single-select tag replacing its category's other one, Lifetime last", () => {
    expect(withBulkTags([10, 20], [11, 21], [20], categories)).toEqual([11, 21]);
    expect(withBulkTags([10, LIFETIME_ACTIVE], [21], [], categories)).toEqual([10, 21, LIFETIME_ACTIVE]);
    expect(withBulkTags([], [], [], categories)).toEqual([]);
  });
});
