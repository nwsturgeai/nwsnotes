import { describe, expect, it } from "vitest";
import {
  CATEGORIES_MAX,
  isWhiteboardRectId,
  newWhiteboardItemId,
  validateWhiteboardRect,
  WHITEBOARD_RECT_MIN_HEIGHT,
  WHITEBOARD_RECT_MIN_WIDTH,
  DETAILS_TEXT_MAX_LENGTH,
  isValidLoginName,
  defaultInitials,
  initialsOf,
  validInitials,
  LIFETIME_ACTIVE,
  LIFETIME_ARCHIVED,
  LIFETIME_BIN,
  LIFETIME_CATEGORY,
  LIFETIME_CATEGORY_ID,
  MAX_DETAILS_PAGES,
  noteMatchesFilters,
  TITLE_IMAGE_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  validateCategory,
  validateDueDate,
  validateNoteTab,
  validateNoteDetails,
  validateNoteTitle,
  validateTab,
  sortByCategory,
  tabSortCategory,
  validateMenuTab,
  isMenuTab,
  isFilterTab,
  menuTabLabel,
  menuMembers,
  tabBarEntries,
  validateTagIds,
  validateTitle,
  validateTitleImage,
  isWhiteboardLabelId,
  validateWhiteboardLabel,
  validateWhiteboardPlace,
  WHITEBOARD_COORDINATE_MAX,
  WHITEBOARD_LABEL_MAX,
  WHITEBOARD_Z_MAX,
  type Category,
  type Tab,
} from "../src/index";
import { PROPERTY_DUE_SET, PROPERTY_LONG_FORM, PROPERTY_OVERDUE } from "../src/properties";
import { note, PNG } from "./helpers";

const colour: Category = { id: 1, name: "Colour", multiSelect: false, tags: [{ id: 10, name: "Red" }, { id: 11, name: "Blue" }] };
const place: Category = { id: 2, name: "Place", multiSelect: true, tags: [{ id: 20, name: "Home" }, { id: 21, name: "Work" }] };
const categories = [LIFETIME_CATEGORY, colour, place];

describe("login names", () => {
  it("must be email addresses", () => {
    expect(isValidLoginName("pat@example.com")).toBe(true);
    expect(isValidLoginName("pat@mail.example.co.uk")).toBe(true);
    for (const name of ["pat", "pat@example", "pat @example.com", "@example.com", "pat@.com", "pat@example..com", `${"p".repeat(250)}@example.com`]) {
      expect(isValidLoginName(name), name).toBe(false);
    }
  });
});

describe("initials", () => {
  it("are 1 to 3 letters, numbers or symbols, in capitals", () => {
    expect(validInitials("p")).toBe("P");
    expect(validInitials(" ab ")).toBe("AB");
    expect(validInitials("j-p")).toBe("J-P");
    expect(validInitials("é9&")).toBe("É9&");
    // As seen: an accent typed after its letter, or an emoji with a skin tone or joiners, is one character.
    expect(validInitials("e\u0301ab")).toBe("E\u0301AB");
    expect(validInitials("👍🏽")).toBe("👍🏽");
    expect(validInitials("👨‍👩‍👧x")).toBe("👨‍👩‍👧X");
    for (const initials of ["", "   ", "abcd", "a b", "a\tb", "a\u200bb", "a\u0007", 3, undefined]) {
      expect(validInitials(initials), String(initials)).toBeUndefined();
    }
  });

  it("start as the first character of the login email", () => {
    expect(defaultInitials("pat@example.com")).toBe("P");
    expect(defaultInitials("émile@example.com")).toBe("É");
    expect(defaultInitials("admin")).toBe("A");
    expect(defaultInitials("")).toBe("?");
    expect(initialsOf({ loginName: "pat@example.com" })).toBe("P");
    expect(initialsOf({ loginName: "pat@example.com", initials: "PS" })).toBe("PS");
  });
});

describe("note titles", () => {
  it("trims typed titles and checks their length", () => {
    expect(validateTitle("  Buy milk ")).toEqual({ ok: true, title: "Buy milk" });
    expect(validateTitle("   ")).toEqual({ ok: false, error: "The note title can't be empty." });
    expect(validateTitle(42)).toEqual({ ok: false, error: "The note title must be text." });
    expect(validateTitle("x".repeat(TITLE_MAX_LENGTH))).toMatchObject({ ok: true });
    expect(validateTitle("x".repeat(TITLE_MAX_LENGTH + 1))).toMatchObject({ ok: false });
  });

  it("checks handwritten titles are PNG images within the limit", () => {
    expect(validateTitleImage(PNG)).toEqual({ ok: true, value: PNG });
    expect(validateTitleImage("data:image/jpeg;base64,/9j/4AAQ")).toEqual({ ok: false, error: "The handwritten note must be a PNG image." });
    expect(validateTitleImage("data:image/png;base64,notapng")).toMatchObject({ ok: false });
    expect(validateTitleImage(`${PNG}!!`)).toMatchObject({ ok: false });
    expect(validateTitleImage(PNG + "A".repeat(TITLE_IMAGE_MAX_LENGTH))).toEqual({
      ok: false,
      error: "The handwritten note is too large (201 KB); the maximum is 200 KB.",
    });
  });

  it("needs exactly one of typed text or a handwritten image", () => {
    expect(validateNoteTitle({ titleText: " Hi " })).toEqual({ ok: true, title: { titleText: "Hi" } });
    expect(validateNoteTitle({ titleImage: PNG })).toEqual({ ok: true, title: { titleImage: PNG } });
    expect(validateNoteTitle({ titleText: "Hi", titleImage: PNG })).toMatchObject({ ok: false });
    expect(validateNoteTitle({})).toEqual({ ok: false, error: "A note needs typed text or a handwritten image." });
    expect(validateNoteTitle(null)).toMatchObject({ ok: false });
  });
});

describe("validateNoteDetails", () => {
  it("allows no details, typed details or handwritten pages", () => {
    expect(validateNoteDetails({})).toEqual({ ok: true });
    expect(validateNoteDetails({ detailsText: "" })).toEqual({ ok: true, details: { detailsText: "" } });
    expect(validateNoteDetails({ detailsImage: "" })).toEqual({ ok: true, details: { detailsImage: "" } });
    expect(validateNoteDetails({ detailsImage: PNG, detailsMorePages: ["", PNG] })).toEqual({
      ok: true,
      details: { detailsImage: PNG, detailsMorePages: ["", PNG] },
    });
  });

  it("drops an empty list of more pages", () => {
    expect(validateNoteDetails({ detailsImage: PNG, detailsMorePages: [] })).toEqual({ ok: true, details: { detailsImage: PNG } });
  });

  it("refuses mixed, too long or too many details", () => {
    expect(validateNoteDetails({ detailsText: "", detailsImage: "" })).toMatchObject({ ok: false });
    expect(validateNoteDetails({ detailsText: "", detailsMorePages: [] })).toEqual({
      ok: false,
      error: "Only handwritten details can have more than one page.",
    });
    expect(validateNoteDetails({ detailsText: "x".repeat(DETAILS_TEXT_MAX_LENGTH + 1) })).toMatchObject({ ok: false });
    expect(validateNoteDetails({ detailsImage: PNG, detailsMorePages: Array(MAX_DETAILS_PAGES - 1).fill("") })).toMatchObject({ ok: true });
    expect(validateNoteDetails({ detailsImage: PNG, detailsMorePages: Array(MAX_DETAILS_PAGES).fill("") })).toEqual({
      ok: false,
      error: "The handwritten details have 11 pages; the most is 10.",
    });
    expect(validateNoteDetails({ detailsImage: PNG, detailsMorePages: ["", "nope"] })).toEqual({
      ok: false,
      error: "Page 3 of the handwritten details must be a PNG image.",
    });
  });
});

describe("validateDueDate", () => {
  it("normalises the date to UTC and keeps the flags only with a date", () => {
    expect(validateDueDate({ dueDateTime: "2026-12-25T15:00:00+01:00", noReminder: true, returnWhenDue: false })).toEqual({
      ok: true,
      dueDateTime: "2026-12-25T14:00:00.000Z",
      noReminder: true,
    });
    expect(validateDueDate({ noReminder: true })).toEqual({ ok: true });
    expect(validateDueDate({ dueDateTime: null })).toEqual({ ok: true });
  });

  it("refuses bad dates and flags", () => {
    expect(validateDueDate({ dueDateTime: "soon" })).toMatchObject({ ok: false });
    expect(validateDueDate({ dueDateTime: 5 })).toMatchObject({ ok: false });
    expect(validateDueDate({ noReminder: "yes" })).toEqual({ ok: false, error: '"noReminder" must be true or false.' });
  });

  it("keeps waitNow only with a due date that returns the note from Waiting", () => {
    const due = "2026-12-25T14:00:00.000Z";
    expect(validateDueDate({ dueDateTime: due, returnWhenDue: true, waitNow: true })).toEqual({ ok: true, dueDateTime: due, returnWhenDue: true, waitNow: true });
    expect(validateDueDate({ dueDateTime: due, waitNow: true })).toEqual({ ok: true, dueDateTime: due });
    expect(validateDueDate({ returnWhenDue: true, waitNow: true })).toEqual({ ok: true });
    expect(validateDueDate({ dueDateTime: due, waitNow: 1 })).toEqual({ ok: false, error: '"waitNow" must be true or false.' });
  });
});

describe("validateCategory", () => {
  it("trims names and drops empty new tag rows", () => {
    expect(validateCategory({ name: " Size ", multiSelect: false, tags: [{ name: " Big " }, { name: "  " }, { name: "Small", hue: 120 }] }, categories)).toEqual({
      ok: true,
      category: { name: "Size", multiSelect: false, tags: [{ name: "Big" }, { name: "Small", hue: 120 }] },
    });
  });

  it("renames existing tags, and refuses ones from elsewhere", () => {
    expect(validateCategory({ name: "Colour", multiSelect: false, tags: [{ id: 10, name: "Crimson" }] }, categories, colour)).toMatchObject({
      ok: true,
      category: { tags: [{ id: 10, name: "Crimson" }] },
    });
    expect(validateCategory({ name: "Colour", multiSelect: false, tags: [{ id: 20, name: "Home" }] }, categories, colour)).toEqual({
      ok: false,
      error: "Tag 20 isn't in this category.",
    });
    expect(validateCategory({ name: "Colour", multiSelect: false, tags: [{ id: 10, name: " " }] }, categories, colour)).toMatchObject({
      ok: false,
      error: expect.stringContaining("use its bin button"),
    });
  });

  it("refuses clashing names", () => {
    const check = (raw: object) => validateCategory(raw, categories);
    expect(check({ name: "lifetime", multiSelect: false, tags: [{ name: "a" }] })).toMatchObject({ ok: false, error: expect.stringContaining("built-in") });
    expect(check({ name: "COLOUR", multiSelect: false, tags: [{ name: "a" }] })).toEqual({ ok: false, error: 'There is already a category called "Colour".' });
    expect(check({ name: "Size", multiSelect: false, tags: [{ name: "Big" }, { name: "big" }] })).toMatchObject({ ok: false, error: expect.stringContaining("more than one tag") });
    expect(check({ name: "Size", multiSelect: false, tags: [{ name: "size" }] })).toMatchObject({ ok: false, error: expect.stringContaining("same name as the category") });
  });

  it("refuses bad shapes and limits", () => {
    const check = (raw: unknown) => validateCategory(raw, categories);
    expect(check(null)).toEqual({ ok: false, error: "The category is missing." });
    expect(check({ name: "Size", multiSelect: "no", tags: [{ name: "a" }] })).toMatchObject({ ok: false });
    expect(check({ name: "Size", multiSelect: false, tags: [] })).toEqual({ ok: false, error: "A category needs at least one tag." });
    expect(check({ name: "Size", multiSelect: false, tags: [{ name: "a", hue: 360 }] })).toMatchObject({ ok: false, error: expect.stringContaining("hue") });
    const many = Array.from({ length: CATEGORIES_MAX }, (_, i): Category => ({ id: 100 + i, name: `C${i}`, multiSelect: false, tags: [] }));
    expect(validateCategory({ name: "Size", multiSelect: false, tags: [{ name: "a" }] }, [LIFETIME_CATEGORY, ...many])).toMatchObject({ ok: false });
  });
});

describe("validateTagIds", () => {
  it("allows existing tags, at most one from a single-select category", () => {
    expect(validateTagIds(undefined, categories)).toEqual({ ok: true, value: [] });
    expect(validateTagIds([10, 20, 21], categories)).toEqual({ ok: true, value: [10, 20, 21] });
    expect(validateTagIds([10, 11], categories)).toEqual({ ok: false, error: 'Only one tag can be chosen from "Colour".' });
    expect(validateTagIds([99], categories)).toEqual({ ok: false, error: "Tag 99 doesn't exist." });
    expect(validateTagIds([20, 20], categories)).toEqual({ ok: false, error: "Tag 20 appears twice." });
    expect(validateTagIds(["10"], categories)).toMatchObject({ ok: false });
  });
});

describe("noteMatchesFilters", () => {
  it("needs a tag from every filter", () => {
    const n = note({ id: 1, tagIds: [10, 20, LIFETIME_ACTIVE] });
    expect(noteMatchesFilters(n, [])).toBe(true);
    expect(noteMatchesFilters(n, [{ categoryId: 1, tagIds: [10, 11] }, { categoryId: 2, tagIds: [20] }])).toBe(true);
    expect(noteMatchesFilters(n, [{ categoryId: 1, tagIds: [10] }, { categoryId: 2, tagIds: [21] }])).toBe(false);
  });

  it("hides Bin notes unless Bin is ticked or asked for", () => {
    const binned = note({ id: 1, tagIds: [10, LIFETIME_BIN] });
    expect(noteMatchesFilters(binned, [])).toBe(false);
    expect(noteMatchesFilters(binned, [], true)).toBe(true);
    expect(noteMatchesFilters(binned, [{ categoryId: LIFETIME_CATEGORY_ID, tagIds: [LIFETIME_BIN] }])).toBe(true);
    // Crossing other Lifetime tags doesn't show them.
    expect(noteMatchesFilters(binned, [{ categoryId: LIFETIME_CATEGORY_ID, tagIds: [], notTagIds: [LIFETIME_ARCHIVED] }])).toBe(false);
  });

  it("hides notes with a crossed tag, and a filter with only crosses passes notes with none of the category's tags", () => {
    const home = note({ id: 1, tagIds: [20, LIFETIME_ACTIVE] });
    const both = note({ id: 2, tagIds: [20, 21, LIFETIME_ACTIVE] });
    const none = note({ id: 3, tagIds: [LIFETIME_ACTIVE] });
    const notWork = [{ categoryId: 2, tagIds: [], notTagIds: [21] }];
    expect([home, both, none].filter((n) => noteMatchesFilters(n, notWork)).map((n) => n.id)).toEqual([1, 3]);
    const homeNotWork = [{ categoryId: 2, tagIds: [20], notTagIds: [21] }];
    expect([home, both, none].filter((n) => noteMatchesFilters(n, homeNotWork)).map((n) => n.id)).toEqual([1]);
    const notArchived = [{ categoryId: LIFETIME_CATEGORY_ID, tagIds: [], notTagIds: [LIFETIME_ARCHIVED] }];
    expect(noteMatchesFilters(note({ id: 4, tagIds: [LIFETIME_ARCHIVED] }), notArchived)).toBe(false);
    expect(noteMatchesFilters(home, notArchived)).toBe(true);
  });
});

describe("validateNoteTab", () => {
  const tabs: Tab[] = [
    { id: 1, name: "Reds", categories: [{ categoryId: 1, tagIds: [10] }], spokenName: "scarlet" },
    { id: 2, name: "Plans", categories: [], noteId: 7 },
  ];
  const pinnable = new Set([7, 8, 9]);
  const check = (raw: unknown, existing?: Tab, list: Tab[] = tabs) => validateNoteTab(raw, list, pinnable, existing);

  it("accepts a long note, keeping only its name, note and the Left placement", () => {
    expect(check({ name: " Trip ", categories: [], noteId: 8, placement: "top", spokenName: "journey" })).toEqual({
      ok: true,
      tab: { name: "Trip", categories: [], noteId: 8 },
    });
    expect(check({ name: "Trip", categories: [], noteId: 8, placement: "left" })).toEqual({
      ok: true,
      tab: { name: "Trip", categories: [], noteId: 8, placement: "left" },
    });
  });

  it("refuses a note that isn't a long note the user can see, and one that's already pinned", () => {
    expect(check({ name: "Trip", noteId: 2 })).toMatchObject({ ok: false, error: expect.stringContaining("isn't a long note") });
    expect(check({ name: "Trip", noteId: "8" })).toMatchObject({ ok: false });
    expect(check({ name: "Trip" })).toMatchObject({ ok: false });
    expect(check({ name: "Trip", noteId: 7 })).toMatchObject({ ok: false, error: expect.stringContaining('"Plans"') });
  });

  it("checks the name like any tab's", () => {
    expect(check({ name: "", noteId: 8 })).toMatchObject({ ok: false });
    expect(check({ name: "x".repeat(21), noteId: 8 })).toMatchObject({ ok: false });
    expect(check({ name: "all", noteId: 8 })).toMatchObject({ ok: false });
    expect(check({ name: "REDS", noteId: 8 })).toMatchObject({ ok: false });
    expect(check({ name: "Scarlet", noteId: 8 })).toMatchObject({ ok: false });
  });

  it("when editing, keeps the same note, and may keep its own name", () => {
    expect(check({ name: "Plans", noteId: 7, placement: "left" }, tabs[1])).toMatchObject({ ok: true });
    expect(check({ name: "Plans", noteId: 8 }, tabs[1])).toMatchObject({ ok: false, error: expect.stringContaining("can't be changed") });
  });

  it("refuses a whiteboard layout, and leaves a list out", () => {
    expect(check({ name: "Trip", noteId: 8, layout: "whiteboard" })).toEqual({ ok: false, error: "A pinned note's tab can't be a whiteboard." });
    expect(check({ name: "Trip", noteId: 8, layout: "list" })).toEqual({ ok: true, tab: { name: "Trip", categories: [], noteId: 8 } });
  });

  it("counts towards the limit on tabs", () => {
    const full: Tab[] = Array.from({ length: 40 }, (_, index) => ({ id: index + 1, name: `T${index}`, categories: [], noteId: 100 + index }));
    expect(check({ name: "One more", noteId: 8 }, undefined, full)).toMatchObject({ ok: false, error: expect.stringContaining("at most 40") });
  });
});

describe("menu tabs", () => {
  const tabs: Tab[] = [
    { id: 1, name: "Reds", categories: [{ categoryId: 1, tagIds: [10] }], menuId: 3 },
    { id: 2, name: "Plans", categories: [], noteId: 7, menuId: 3 },
    { id: 3, name: "Projects", categories: [], menu: true },
    { id: 4, name: "Empty", categories: [], menu: true, placement: "left" },
    { id: 5, name: "Blues", categories: [{ categoryId: 1, tagIds: [11] }] },
  ];

  it("validateMenuTab keeps only the name, menu and the Left placement", () => {
    expect(validateMenuTab({ name: " Work ", categories: [], menu: true, placement: "left", spokenName: "x" }, tabs)).toEqual({
      ok: true,
      tab: { name: "Work", categories: [], menu: true, placement: "left" },
    });
    expect(validateMenuTab({ name: "Work", menu: true, placement: "top" }, tabs)).toEqual({ ok: true, tab: { name: "Work", categories: [], menu: true } });
  });

  it("validateMenuTab checks the name, refuses a menu in a menu, and counts towards the limit", () => {
    expect(validateMenuTab({ name: "", menu: true }, tabs)).toMatchObject({ ok: false });
    expect(validateMenuTab({ name: "All", menu: true }, tabs)).toMatchObject({ ok: false });
    expect(validateMenuTab({ name: "reds", menu: true }, tabs)).toMatchObject({ ok: false, error: expect.stringContaining('"Reds"') });
    expect(validateMenuTab({ name: "Projects", menu: true }, tabs, tabs[2])).toMatchObject({ ok: true });
    expect(validateMenuTab({ name: "Work", menu: true, menuId: 3 }, tabs)).toEqual({ ok: false, error: "A menu can't be put in another menu." });
    expect(validateMenuTab({ name: "Work" }, tabs)).toMatchObject({ ok: false });
    const full: Tab[] = Array.from({ length: 40 }, (_, index) => ({ id: index + 1, name: `T${index}`, categories: [], menu: true }));
    expect(validateMenuTab({ name: "One more", menu: true }, full)).toMatchObject({ ok: false, error: expect.stringContaining("at most 40") });
  });

  it("validateTab and validateNoteTab take a menuId that names a menu tab", () => {
    const filter = [{ categoryId: 1, tagIds: [10] }];
    expect(validateTab({ name: "Greens", categories: filter, menuId: 4 }, tabs, categories)).toEqual({
      ok: true,
      tab: { name: "Greens", categories: filter, menuId: 4 },
    });
    expect(validateTab({ name: "Greens", categories: filter, menuId: null }, tabs, categories)).toEqual({ ok: true, tab: { name: "Greens", categories: filter } });
    expect(validateTab({ name: "Greens", categories: filter, menuId: 5 }, tabs, categories)).toMatchObject({ ok: false, error: expect.stringContaining("isn't a menu") });
    expect(validateTab({ name: "Greens", categories: filter, menuId: 99 }, tabs, categories)).toMatchObject({ ok: false });
    expect(validateNoteTab({ name: "Trip", noteId: 8, menuId: 3 }, tabs, new Set([8]))).toEqual({
      ok: true,
      tab: { name: "Trip", categories: [], noteId: 8, menuId: 3 },
    });
    expect(validateNoteTab({ name: "Trip", noteId: 8, menuId: 1 }, tabs, new Set([8]))).toMatchObject({ ok: false });
  });

  it("helpers: kinds, members, bar entries and the selected label", () => {
    expect(tabs.map(isMenuTab)).toEqual([false, false, true, true, false]);
    expect(tabs.map(isFilterTab)).toEqual([true, false, false, false, true]);
    expect(menuMembers(tabs, 3).map((tab) => tab.id)).toEqual([1, 2]);
    // The tabs in a menu and the empty menu aren't entries of their own.
    expect(tabBarEntries(tabs).map((tab) => tab.id)).toEqual([3, 5]);
    expect(menuTabLabel("Projects", "Garden")).toBe("P → Garden");
  });
});

describe("validateTab", () => {
  const tabs: Tab[] = [{ id: 1, name: "Reds", categories: [{ categoryId: 1, tagIds: [10] }], spokenName: "scarlet" }];
  const check = (raw: unknown, existing?: Tab) => validateTab(raw, tabs, categories, existing);

  it("cleans the request: filters in category order, tags in tag order, defaults left out", () => {
    expect(
      check({
        name: " Mixed ",
        categories: [{ categoryId: 2, tagIds: [21, 20] }, { categoryId: 1, tagIds: [10] }],
        placement: "top",
        spokenName: "  ",
        properties: [PROPERTY_OVERDUE, -PROPERTY_LONG_FORM],
        hierarchy: false,
      }),
    ).toEqual({
      ok: true,
      tab: {
        name: "Mixed",
        categories: [{ categoryId: 1, tagIds: [10] }, { categoryId: 2, tagIds: [20, 21] }],
        properties: [-PROPERTY_LONG_FORM, PROPERTY_OVERDUE],
      },
    });
  });

  it("keeps the optional settings that are set", () => {
    expect(check({ name: "Places", categories: [{ categoryId: 2, tagIds: [20, 21] }], placement: "left", spokenName: "where", sortCategoryId: 2, hierarchy: true })).toEqual({
      ok: true,
      tab: { name: "Places", categories: [{ categoryId: 2, tagIds: [20, 21] }], placement: "left", spokenName: "where", sortCategoryId: 2, hierarchy: true },
    });
  });

  it("stores the whiteboard layout, and leaves a list out", () => {
    const reds = { name: "Board", categories: [{ categoryId: 1, tagIds: [10] }] };
    expect(check({ ...reds, layout: "whiteboard" })).toEqual({ ok: true, tab: { ...reds, layout: "whiteboard" } });
    expect(check({ ...reds, layout: "list" })).toEqual({ ok: true, tab: reds });
    expect(check({ ...reds, layout: null })).toEqual({ ok: true, tab: reds });
    expect(check({ ...reds, layout: "grid" })).toEqual({ ok: false, error: '"layout" must be "list" or "whiteboard".' });
  });

  it("stores Similar notes while typing only when it's on", () => {
    const reds = { name: "Typing", categories: [{ categoryId: 1, tagIds: [10] }] };
    expect(check({ ...reds, similarNotes: true })).toEqual({ ok: true, tab: { ...reds, similarNotes: true } });
    expect(check({ ...reds, similarNotes: false })).toEqual({ ok: true, tab: reds });
    expect(check({ ...reds, similarNotes: "yes" })).toEqual({ ok: false, error: '"similarNotes" must be true or false.' });
  });

  it("stores untagged-first only when it's on and the tab is sorted", () => {
    const places = { name: "Places", categories: [{ categoryId: 2, tagIds: [20, 21] }] };
    expect(check({ ...places, sortCategoryId: 2, untaggedFirst: true })).toEqual({ ok: true, tab: { ...places, sortCategoryId: 2, untaggedFirst: true } });
    expect(check({ ...places, sortCategoryId: 2, untaggedFirst: false })).toEqual({ ok: true, tab: { ...places, sortCategoryId: 2 } });
    expect(check({ ...places, untaggedFirst: true })).toEqual({ ok: true, tab: places });
    expect(check({ ...places, sortCategoryId: 2, untaggedFirst: "yes" })).toEqual({ ok: false, error: '"untaggedFirst" must be true or false.' });
  });

  it("keeps Show in hierarchy and the sort on a whiteboard tab", () => {
    const places = { name: "Places", categories: [{ categoryId: 2, tagIds: [20, 21] }], sortCategoryId: 2, hierarchy: true, layout: "whiteboard" };
    expect(check(places)).toEqual({ ok: true, tab: places });
  });

  it("allows a tab with only properties", () => {
    expect(check({ name: "Due", categories: [], properties: [PROPERTY_DUE_SET] })).toMatchObject({ ok: true });
  });

  it("refuses clashing names", () => {
    expect(check({ name: "all", categories: [{ categoryId: 1, tagIds: [10] }] })).toMatchObject({ ok: false, error: expect.stringContaining("built-in tab") });
    expect(check({ name: "reds", categories: [{ categoryId: 1, tagIds: [10] }] })).toEqual({ ok: false, error: 'There is already a tab called "Reds".' });
    expect(check({ name: "Scarlet", categories: [{ categoryId: 1, tagIds: [10] }] })).toMatchObject({ ok: false, error: expect.stringContaining("spoken name") });
    expect(check({ name: "x".repeat(21), categories: [{ categoryId: 1, tagIds: [10] }] })).toMatchObject({ ok: false });
  });

  it("lets a tab keep its own name when edited", () => {
    expect(check({ name: "Reds", categories: [{ categoryId: 1, tagIds: [10] }], spokenName: "scarlet" }, tabs[0])).toMatchObject({ ok: true });
  });

  it("keeps parent notes in the order given, and allows a tab with only parent notes", () => {
    const longNotes = new Set([7, 8]);
    expect(validateTab({ name: "Trips", categories: [], parents: [8, 7] }, tabs, categories, undefined, longNotes)).toEqual({
      ok: true,
      tab: { name: "Trips", categories: [], parents: [8, 7] },
    });
    expect(validateTab({ name: "Trips", categories: [], parents: [] }, tabs, categories, undefined, longNotes)).toMatchObject({ ok: false });
  });

  it("refuses parent notes that aren't long notes the user can see, or appear twice", () => {
    const longNotes = new Set([7]);
    expect(validateTab({ name: "T", categories: [], parents: [9] }, tabs, categories, undefined, longNotes)).toMatchObject({
      ok: false,
      error: expect.stringContaining("isn't a long note you can see"),
    });
    expect(validateTab({ name: "T", categories: [], parents: [7, 7] }, tabs, categories, undefined, longNotes)).toMatchObject({
      ok: false,
      error: expect.stringContaining("twice"),
    });
    expect(validateTab({ name: "T", categories: [], parents: 7 }, tabs, categories, undefined, longNotes)).toMatchObject({ ok: false });
  });

  it("keeps crossed tags, in tag order, and allows a category with only crossed tags", () => {
    expect(check({ name: "Not red", categories: [{ categoryId: 2, tagIds: [], notTagIds: [21, 20] }] })).toEqual({
      ok: true,
      tab: { name: "Not red", categories: [{ categoryId: 2, tagIds: [], notTagIds: [20, 21] }] },
    });
    expect(check({ name: "T", categories: [{ categoryId: 2, tagIds: [20], notTagIds: [21] }] })).toMatchObject({ ok: true });
  });

  it("refuses a tag both ticked and crossed, or crossed from another category", () => {
    expect(check({ name: "T", categories: [{ categoryId: 2, tagIds: [20], notTagIds: [20] }] })).toMatchObject({ ok: false, error: expect.stringContaining("twice") });
    expect(check({ name: "T", categories: [{ categoryId: 2, tagIds: [], notTagIds: [10] }] })).toMatchObject({ ok: false, error: expect.stringContaining("isn't in the category") });
    expect(check({ name: "T", categories: [{ categoryId: 2, tagIds: [], notTagIds: [] }] })).toMatchObject({ ok: false });
  });

  it("refuses bad filters, properties and sorting", () => {
    expect(check({ name: "T", categories: [] })).toMatchObject({ ok: false, error: expect.stringContaining("at least one tag, property or parent note") });
    expect(check({ name: "T", categories: [{ categoryId: 9, tagIds: [1] }] })).toEqual({ ok: false, error: "Category 9 doesn't exist." });
    expect(check({ name: "T", categories: [{ categoryId: 1, tagIds: [] }] })).toMatchObject({ ok: false });
    expect(check({ name: "T", categories: [{ categoryId: 1, tagIds: [20] }] })).toEqual({ ok: false, error: 'Tag 20 isn\'t in the category "Colour".' });
    expect(check({ name: "T", categories: [{ categoryId: 1, tagIds: [10] }, { categoryId: 1, tagIds: [11] }] })).toMatchObject({ ok: false });
    expect(check({ name: "T", categories: [], properties: [99] })).toEqual({ ok: false, error: "Property 99 doesn't exist." });
    expect(check({ name: "T", categories: [], properties: [PROPERTY_LONG_FORM, -PROPERTY_LONG_FORM] })).toMatchObject({ ok: false, error: expect.stringContaining("appears twice") });
    expect(check({ name: "T", categories: [{ categoryId: 1, tagIds: [10] }], placement: "bottom" })).toMatchObject({ ok: false });
  });
});

describe("validateWhiteboardPlace", () => {
  it("accepts whole numbers, negative ones included", () => {
    expect(validateWhiteboardPlace({ x: -40, y: 0, z: 3, extra: true })).toEqual({ ok: true, place: { x: -40, y: 0, z: 3 } });
    expect(validateWhiteboardPlace({ x: WHITEBOARD_COORDINATE_MAX, y: -WHITEBOARD_COORDINATE_MAX, z: -WHITEBOARD_Z_MAX })).toMatchObject({ ok: true });
  });

  it("refuses missing, fractional, non-numeric and out-of-range values", () => {
    expect(validateWhiteboardPlace(undefined)).toMatchObject({ ok: false });
    expect(validateWhiteboardPlace({ x: 1, y: 2 })).toMatchObject({ ok: false, error: expect.stringContaining('"z"') });
    expect(validateWhiteboardPlace({ x: 1.5, y: 2, z: 0 })).toMatchObject({ ok: false, error: expect.stringContaining('"x"') });
    expect(validateWhiteboardPlace({ x: 1, y: "2", z: 0 })).toMatchObject({ ok: false, error: expect.stringContaining('"y"') });
    expect(validateWhiteboardPlace({ x: WHITEBOARD_COORDINATE_MAX + 1, y: 0, z: 0 })).toMatchObject({ ok: false });
    expect(validateWhiteboardPlace({ x: 0, y: 0, z: WHITEBOARD_Z_MAX + 1 })).toMatchObject({ ok: false });
  });
});

describe("validateWhiteboardLabel", () => {
  const label = { x: 10, y: -20, text: "Ideas", size: "heading" };

  it("accepts each size, with negative and extreme coordinates", () => {
    expect(validateWhiteboardLabel({ ...label, extra: true })).toEqual({ ok: true, label });
    for (const size of ["title", "normal", "small"]) expect(validateWhiteboardLabel({ ...label, size })).toMatchObject({ ok: true, label: { size } });
    expect(validateWhiteboardLabel({ ...label, x: -WHITEBOARD_COORDINATE_MAX, y: WHITEBOARD_COORDINATE_MAX })).toMatchObject({ ok: true });
  });

  it("trims the text and turns line breaks into spaces", () => {
    expect(validateWhiteboardLabel({ ...label, text: "  Next\r\n  sprint\nplans \n" })).toMatchObject({ ok: true, label: { text: "Next sprint plans" } });
  });

  it("checks the text's length once trimmed", () => {
    expect(validateWhiteboardLabel({ ...label, text: " \n " })).toMatchObject({ ok: false, error: "A label needs some text." });
    expect(validateWhiteboardLabel({ ...label, text: ` ${"a".repeat(WHITEBOARD_LABEL_MAX)} ` })).toMatchObject({ ok: true });
    expect(validateWhiteboardLabel({ ...label, text: "a".repeat(WHITEBOARD_LABEL_MAX + 1) })).toMatchObject({ ok: false });
    expect(validateWhiteboardLabel({ ...label, text: 5 })).toMatchObject({ ok: false, error: expect.stringContaining('"text"') });
  });

  it("refuses unknown sizes and bad coordinates", () => {
    expect(validateWhiteboardLabel(null)).toMatchObject({ ok: false });
    expect(validateWhiteboardLabel({ ...label, size: "huge" })).toMatchObject({ ok: false, error: expect.stringContaining('"size"') });
    expect(validateWhiteboardLabel({ ...label, size: undefined })).toMatchObject({ ok: false });
    expect(validateWhiteboardLabel({ ...label, x: 1.5 })).toMatchObject({ ok: false, error: expect.stringContaining('"x"') });
    expect(validateWhiteboardLabel({ ...label, y: WHITEBOARD_COORDINATE_MAX + 1 })).toMatchObject({ ok: false, error: expect.stringContaining('"y"') });
  });
});

describe("validateWhiteboardRect", () => {
  const rect = { x: -10, y: 20, width: 300, height: 200 };

  it("accepts a rectangle at its smallest and at the limits", () => {
    expect(validateWhiteboardRect({ ...rect, extra: true, tabId: 4 })).toEqual({ ok: true, rect });
    expect(validateWhiteboardRect({ ...rect, width: WHITEBOARD_RECT_MIN_WIDTH, height: WHITEBOARD_RECT_MIN_HEIGHT })).toMatchObject({ ok: true });
    expect(validateWhiteboardRect({ x: -WHITEBOARD_COORDINATE_MAX, y: WHITEBOARD_COORDINATE_MAX, width: WHITEBOARD_COORDINATE_MAX, height: WHITEBOARD_COORDINATE_MAX })).toMatchObject({
      ok: true,
    });
  });

  it("takes a fill colour by name, and none when it's missing or null", () => {
    for (const fill of ["yellow", "green", "blue", "pink", "orange", "purple", "grey", "teal"]) {
      expect(validateWhiteboardRect({ ...rect, fill })).toEqual({ ok: true, rect: { ...rect, fill } });
    }
    expect(validateWhiteboardRect({ ...rect, fill: null })).toEqual({ ok: true, rect });
    expect(validateWhiteboardRect({ ...rect, fill: "red" })).toMatchObject({ ok: false, error: expect.stringContaining('"fill"') });
    expect(validateWhiteboardRect({ ...rect, fill: "" })).toMatchObject({ ok: false });
    expect(validateWhiteboardRect({ ...rect, fill: 3 })).toMatchObject({ ok: false });
  });

  it("refuses one smaller than the minimum, too big, or with bad numbers", () => {
    expect(validateWhiteboardRect(null)).toMatchObject({ ok: false, error: "The rectangle is missing." });
    expect(validateWhiteboardRect({ ...rect, width: WHITEBOARD_RECT_MIN_WIDTH - 1 })).toMatchObject({ ok: false, error: expect.stringContaining('"width"') });
    expect(validateWhiteboardRect({ ...rect, height: WHITEBOARD_RECT_MIN_HEIGHT - 1 })).toMatchObject({ ok: false, error: expect.stringContaining('"height"') });
    expect(validateWhiteboardRect({ ...rect, width: WHITEBOARD_COORDINATE_MAX + 1 })).toMatchObject({ ok: false });
    expect(validateWhiteboardRect({ ...rect, x: 1.5 })).toMatchObject({ ok: false, error: expect.stringContaining('"x"') });
    expect(validateWhiteboardRect({ ...rect, y: -WHITEBOARD_COORDINATE_MAX - 1 })).toMatchObject({ ok: false, error: expect.stringContaining('"y"') });
    expect(validateWhiteboardRect({ ...rect, height: "200" })).toMatchObject({ ok: false });
    expect(validateWhiteboardRect({ x: 0, y: 0, width: 100 })).toMatchObject({ ok: false, error: expect.stringContaining('"height"') });
  });
});

describe("newWhiteboardItemId", () => {
  const fill = (value: number) => (bytes: Uint8Array) => bytes.fill(value);

  it("makes a version 7 UUID starting with the time", () => {
    const id = newWhiteboardItemId(fill(0xff), 0x0123456789ab);
    expect(id).toBe("01234567-89ab-7fff-bfff-ffffffffffff");
    expect(isWhiteboardRectId(id)).toBe(true);
    expect(newWhiteboardItemId(fill(0), 0)).toBe("00000000-0000-7000-8000-000000000000");
  });

  it("sorts in the order the ids were made", () => {
    const random = (bytes: Uint8Array) => crypto.getRandomValues(bytes);
    const ids = [1_700_000_000_000, 1_700_000_000_001, 1_800_000_000_000, 4_000_000_000_000].map((time) => newWhiteboardItemId(random, time));
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids.map((id) => id[14]))).toEqual(new Set(["7"]));
  });
});

describe("isWhiteboardLabelId", () => {
  it("accepts UUIDs only", () => {
    expect(isWhiteboardLabelId("3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b")).toBe(true);
    expect(isWhiteboardLabelId("3F2B8C1E-9A4D-4E6F-8B2A-1C3D5E7F9A0B")).toBe(true);
    for (const id of ["", "12", "3f2b8c1e9a4d4e6f8b2a1c3d5e7f9a0b", "3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b ", 5, undefined]) {
      expect(isWhiteboardLabelId(id), String(id)).toBe(false);
    }
  });
});

describe("sorting a tab by a category", () => {
  const category: Category = { id: 2, name: "Priority", multiSelect: false, tags: [{ id: 20, name: "High" }, { id: 21, name: "Low" }] };
  const notes = [note({ id: 1, tagIds: [] }), note({ id: 2, tagIds: [21] }), note({ id: 3, tagIds: [20] }), note({ id: 4, tagIds: [] })];
  const sorted = (tab: Pick<Tab, "sortCategoryId" | "untaggedFirst">) => sortByCategory(notes, tabSortCategory(tab, [category])).map((n) => n.id);

  it("puts notes with no tag in the category last, or first with untaggedFirst", () => {
    expect(sorted({ sortCategoryId: 2 })).toEqual([3, 2, 1, 4]);
    expect(sorted({ sortCategoryId: 2, untaggedFirst: true })).toEqual([1, 4, 3, 2]);
    expect(sorted({})).toEqual([1, 2, 3, 4]);
    expect(sorted({ sortCategoryId: 99, untaggedFirst: true })).toEqual([1, 2, 3, 4]);
  });

  it("gives the category itself unless untagged notes go first", () => {
    expect(tabSortCategory({ sortCategoryId: 2 }, [category])).toBe(category);
    expect(tabSortCategory({ sortCategoryId: 2, untaggedFirst: true }, [category])).toEqual({ ...category, untaggedFirst: true });
  });
});
