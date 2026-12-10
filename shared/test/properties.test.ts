import { describe, expect, it } from "vitest";
import {
  noteHasProperty,
  noteMatchesProperties,
  noteUnderParents,
  propertyContextOf,
  PROPERTY_CREATED_RECENTLY,
  PROPERTY_DUE_SET,
  PROPERTY_DUE_TODAY,
  PROPERTY_HAS_CHILDREN,
  PROPERTY_HAS_PARENT,
  PROPERTY_LONG_FORM,
  PROPERTY_MODIFIED_RECENTLY,
  PROPERTY_OVERDUE,
  validProperties,
  validRecentHours,
} from "../src/properties";
import { note } from "./helpers";

/** Midday today, local time: "due today" runs to local midnight. */
const now = new Date();
now.setHours(12, 0, 0, 0);
const at = (hours: number) => new Date(now.getTime() + hours * 3600_000).toISOString();

const parent = note({ id: 1, detailsText: "" });
const child = note({ id: 2, parentId: 1, dueDateTime: at(-1) });
const laterToday = note({ id: 3, dueDateTime: at(6) });
const tomorrow = note({ id: 4, dueDateTime: at(24) });
const plain = note({ id: 5 });
const context = propertyContextOf([parent, child, laterToday, tomorrow, plain], now.getTime());

describe("noteHasProperty", () => {
  it("checks each rule", () => {
    const having = (property: number) => [parent, child, laterToday, tomorrow, plain].filter((n) => noteHasProperty(n, property, context)).map((n) => n.id);
    expect(having(PROPERTY_LONG_FORM)).toEqual([1]);
    expect(having(PROPERTY_HAS_PARENT)).toEqual([2]);
    expect(having(PROPERTY_HAS_CHILDREN)).toEqual([1]);
    expect(having(PROPERTY_DUE_SET)).toEqual([2, 3, 4]);
    expect(having(PROPERTY_DUE_TODAY)).toEqual([2, 3]);
    expect(having(PROPERTY_OVERDUE)).toEqual([2]);
    expect(having(999)).toEqual([]);
  });
});

describe("Created recently and Modified recently", () => {
  const fresh = note({ id: 6, createdDateTime: at(-2), lastModifiedDateTime: at(-1) });
  const edited = note({ id: 7, createdDateTime: at(-48), lastModifiedDateTime: at(-23) });
  const old = note({ id: 8, createdDateTime: at(-48), lastModifiedDateTime: at(-25) });
  const all = [fresh, edited, old];
  const having = (property: number, recentHours?: number) =>
    all.filter((n) => noteHasProperty(n, property, propertyContextOf(all, now.getTime(), recentHours))).map((n) => n.id);

  it("look back 24 hours by default", () => {
    expect(having(PROPERTY_CREATED_RECENTLY)).toEqual([6]);
    expect(having(PROPERTY_MODIFIED_RECENTLY)).toEqual([6, 7]);
  });

  it("look back the user's number of hours", () => {
    expect(having(PROPERTY_CREATED_RECENTLY, 1)).toEqual([]);
    expect(having(PROPERTY_MODIFIED_RECENTLY, 1)).toEqual([6]);
    expect(having(PROPERTY_CREATED_RECENTLY, 48)).toEqual([6, 7, 8]);
  });

  it("a context without hours uses the default", () => {
    const { recentHours: _hours, ...withoutHours } = propertyContextOf(all, now.getTime());
    expect(all.filter((n) => noteHasProperty(n, PROPERTY_MODIFIED_RECENTLY, withoutHours)).map((n) => n.id)).toEqual([6, 7]);
  });
});

describe("validRecentHours", () => {
  it("allows whole numbers from 1 to 720", () => {
    expect([1, 24, 720].map(validRecentHours)).toEqual([1, 24, 720]);
    expect([0, 721, 1.5, "24", undefined].map(validRecentHours)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
});

describe("noteMatchesProperties", () => {
  const matching = (properties: number[]) =>
    [parent, child, laterToday, tomorrow, plain].filter((n) => noteMatchesProperties(n, properties, context)).map((n) => n.id);

  it("passes every note when nothing is chosen", () => {
    expect(matching([])).toEqual([1, 2, 3, 4, 5]);
  });

  it("passes notes with any ticked rule", () => {
    expect(matching([PROPERTY_LONG_FORM, PROPERTY_OVERDUE])).toEqual([1, 2]);
  });

  it("leaves out notes a crossed rule matches", () => {
    expect(matching([-PROPERTY_DUE_SET])).toEqual([1, 5]);
    expect(matching([PROPERTY_DUE_SET, -PROPERTY_OVERDUE])).toEqual([3, 4]);
  });
});

describe("validProperties", () => {
  it("keeps rules that exist, in the dropdown's order", () => {
    expect(validProperties(undefined)).toEqual([]);
    expect(validProperties([PROPERTY_OVERDUE, 999, -PROPERTY_LONG_FORM])).toEqual([-PROPERTY_LONG_FORM, PROPERTY_OVERDUE]);
  });
});

describe("noteUnderParents", () => {
  // 10 holds 11, which holds 12; 20 is separate.
  const tree = [note({ id: 10, detailsText: "" }), note({ id: 11, parentId: 10, detailsText: "" }), note({ id: 12, parentId: 11 }), note({ id: 20 })];
  const treeContext = propertyContextOf(tree);
  const under = (parents: number[] | undefined) => tree.filter((n) => noteUnderParents(n, parents, treeContext)).map((n) => n.id);

  it("passes every note when there are no parent notes", () => {
    expect(under(undefined)).toEqual([10, 11, 12, 20]);
    expect(under([])).toEqual([10, 11, 12, 20]);
  });

  it("passes the parent notes and everything under them, at any depth", () => {
    expect(under([10])).toEqual([10, 11, 12]);
    expect(under([11])).toEqual([11, 12]);
    expect(under([11, 20])).toEqual([11, 12, 20]);
  });

  it("ignores parent notes that no longer exist", () => {
    expect(under([99, 11])).toEqual([11, 12]);
    expect(under([99])).toEqual([10, 11, 12, 20]);
  });
});
