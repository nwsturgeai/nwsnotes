import { describe, expect, it } from "vitest";
import {
  isActiveLifetime,
  isCustomLifetime,
  isLifetimeTag,
  isLiveLifetime,
  LIFETIME_ACTIVE,
  LIFETIME_ARCHIVED,
  LIFETIME_BIN,
  LIFETIME_CATEGORY,
  LIFETIME_CATEGORY_ID,
  LIFETIME_NEW,
  LIFETIME_WAITING,
  lifetimeCategoryWith,
  lifetimeChoiceProblem,
  lifetimeIn,
  lifetimeStatesOf,
  noteMatchesFilters,
  portableLifetime,
  sortByCategory,
  tagsForTabMove,
  takesLifetimeChoice,
  validateLifetimeStates,
  withPortableLifetime,
  type Note,
  type Tab,
  type Tag,
} from "../src/index";

function note(id: number, lifetime: number, tagIds: number[] = []): Note {
  return {
    id,
    titleText: "Note",
    createdDateTime: "2026-01-01T00:00:00.000Z",
    lastModifiedDateTime: "2026-01-01T00:00:00.000Z",
    tagsChangedDateTime: "2026-01-01T00:00:00.000Z",
    tagIds: [...tagIds, lifetime],
  };
}

const URGENT: Tag = { id: -6, name: "Urgent", hue: 10 };
const SOON: Tag = { id: -7, name: "Soon" };

describe("custom Active state ids", () => {
  it("reserves -6 to -10 as Lifetime tags that behave as Active", () => {
    for (const id of [-6, -7, -8, -9, -10]) {
      expect(isCustomLifetime(id)).toBe(true);
      expect(isLifetimeTag(id)).toBe(true);
      expect(isActiveLifetime(id)).toBe(true);
      expect(isLiveLifetime(id)).toBe(true);
    }
    for (const id of [-11, -5, 0, 1, 6]) expect(isCustomLifetime(id)).toBe(false);
    expect(isLifetimeTag(-11)).toBe(false);
    expect(isActiveLifetime(LIFETIME_ACTIVE)).toBe(true);
    expect(isActiveLifetime(LIFETIME_NEW)).toBe(false);
    expect(isLiveLifetime(LIFETIME_WAITING)).toBe(true);
    expect(isLiveLifetime(LIFETIME_ARCHIVED)).toBe(false);
    expect(isLiveLifetime(LIFETIME_BIN)).toBe(false);
  });

  it("are Active outside their own notebook", () => {
    expect(portableLifetime(-8)).toBe(LIFETIME_ACTIVE);
    expect(portableLifetime(LIFETIME_WAITING)).toBe(LIFETIME_WAITING);
    expect(withPortableLifetime([3, -6])).toEqual([3, LIFETIME_ACTIVE]);
  });

  it("go between Active and Waiting in the Lifetime category, and come back out of it", () => {
    expect(lifetimeCategoryWith([])).toBe(LIFETIME_CATEGORY);
    const category = lifetimeCategoryWith([URGENT, SOON]);
    expect(category.tags.map((tag) => tag.id)).toEqual([LIFETIME_NEW, LIFETIME_ACTIVE, -6, -7, LIFETIME_WAITING, LIFETIME_ARCHIVED, LIFETIME_BIN]);
    expect(lifetimeStatesOf([category])).toEqual([URGENT, SOON]);
    expect(lifetimeStatesOf([])).toEqual([]);
  });

  it("can only be chosen, by editing, for New, Active or custom notes", () => {
    expect(takesLifetimeChoice(LIFETIME_NEW)).toBe(true);
    expect(takesLifetimeChoice(LIFETIME_ACTIVE)).toBe(true);
    expect(takesLifetimeChoice(-6)).toBe(true);
    expect(takesLifetimeChoice(LIFETIME_WAITING)).toBe(false);
    expect(takesLifetimeChoice(LIFETIME_ARCHIVED)).toBe(false);
    expect(lifetimeChoiceProblem(LIFETIME_ACTIVE, [])).toBeUndefined();
    expect(lifetimeChoiceProblem(-6, [URGENT])).toBeUndefined();
    expect(lifetimeChoiceProblem(-7, [URGENT])).toBeDefined();
    expect(lifetimeChoiceProblem(LIFETIME_WAITING, [URGENT])).toBeDefined();
    expect(lifetimeChoiceProblem(LIFETIME_NEW, [URGENT])).toBeDefined();
    expect(lifetimeChoiceProblem("Active", [URGENT])).toBeDefined();
  });
});

describe("validateLifetimeStates", () => {
  it("keeps existing ids, gives new states the lowest free ones, and trims names", () => {
    const check = validateLifetimeStates({ states: [{ name: " Later " }, { id: -7, name: "Soon-ish", hue: 200 }, { name: "Now" }] }, [URGENT, SOON]);
    expect(check).toEqual({
      ok: true,
      value: [
        { id: -6, name: "Later" },
        { id: -7, name: "Soon-ish", hue: 200 },
        { id: -8, name: "Now" },
      ],
    });
  });

  it("allows at most 5", () => {
    const six = ["A", "B", "C", "D", "E", "F"].map((name) => ({ name }));
    expect(validateLifetimeStates({ states: six.slice(0, 5) }, []).ok).toBe(true);
    expect(validateLifetimeStates({ states: six }, [])).toEqual({ ok: false, error: "You can have at most 5 custom Active states." });
  });

  it("refuses built-in names, repeats, empty names, bad colours and unknown ids", () => {
    expect(validateLifetimeStates({ states: [{ name: "active" }] }, []).ok).toBe(false);
    expect(validateLifetimeStates({ states: [{ name: "Lifetime" }] }, []).ok).toBe(false);
    expect(validateLifetimeStates({ states: [{ name: "Soon" }, { name: "SOON" }] }, []).ok).toBe(false);
    expect(validateLifetimeStates({ states: [{ name: "  " }] }, []).ok).toBe(false);
    expect(validateLifetimeStates({ states: [{ name: "A", hue: 360 }] }, []).ok).toBe(false);
    expect(validateLifetimeStates({ states: [{ id: -9, name: "A" }] }, [URGENT]).ok).toBe(false);
    expect(validateLifetimeStates({ states: [{ id: -6, name: "A" }, { id: -6, name: "B" }] }, [URGENT]).ok).toBe(false);
    expect(validateLifetimeStates({}, []).ok).toBe(false);
  });
});

describe("custom Active states in tabs", () => {
  const categories = [lifetimeCategoryWith([URGENT, SOON])];
  const filter = (tagIds: number[], notTagIds?: number[]) => [{ categoryId: LIFETIME_CATEGORY_ID, tagIds, ...(notTagIds && { notTagIds }) }];

  it("match a filter on Active, or on their own state", () => {
    const urgent = note(1, -6);
    expect(lifetimeIn([LIFETIME_ACTIVE], -6)).toBe(true);
    expect(lifetimeIn([-7], -6)).toBe(false);
    expect(noteMatchesFilters(urgent, filter([LIFETIME_ACTIVE]))).toBe(true);
    expect(noteMatchesFilters(urgent, filter([-6]))).toBe(true);
    expect(noteMatchesFilters(urgent, filter([-7]))).toBe(false);
    expect(noteMatchesFilters(note(2, LIFETIME_ACTIVE), filter([-6]))).toBe(false);
    // Crossing Active hides them too; crossing their own state hides only them.
    expect(noteMatchesFilters(urgent, filter([], [LIFETIME_ACTIVE]))).toBe(false);
    expect(noteMatchesFilters(urgent, filter([], [-6]))).toBe(false);
    expect(noteMatchesFilters(note(2, LIFETIME_ACTIVE), filter([], [-6]))).toBe(true);
  });

  it("sort after Active and before Waiting", () => {
    const notes = [note(1, LIFETIME_WAITING), note(2, -7), note(3, LIFETIME_ACTIVE), note(4, -6)];
    expect(sortByCategory(notes, categories[0]).map((n) => n.id)).toEqual([3, 4, 2, 1]);
  });

  it("are never given by moving a note onto a tab", () => {
    const tab = (tagIds: number[]): Tab => ({ id: 1, name: "T", categories: filter(tagIds) });
    // Already in it: Active stands for the custom states too.
    expect(tagsForTabMove(note(1, -6), categories, tab([LIFETIME_ACTIVE]), undefined)).toMatchObject({ ok: true, tagIds: [-6] });
    expect(tagsForTabMove(note(1, LIFETIME_WAITING), categories, tab([-6, LIFETIME_ACTIVE]), undefined)).toMatchObject({
      ok: true,
      tagIds: [LIFETIME_ACTIVE],
    });
    const refused = tagsForTabMove(note(1, LIFETIME_ACTIVE), categories, tab([-6]), undefined);
    expect(refused.ok).toBe(false);
    expect(!refused.ok && refused.error).toContain("only put in a custom Active state by editing");
  });
});
