import { describe, expect, it } from "vitest";
import {
  conversationReply,
  appendedDetails,
  conversationTabNotes,
  detailsAddedSpoken,
  detailsAppendedSpoken,
  dictatedDetails,
  followCurrentNote,
  readDictationCommand,
  insertedNoteOrder,
  readConversationCommand,
  resetNewSpoken,
  spokenNoteTitle,
  type ConversationData,
  type ConversationPlace,
} from "../src/conversation";
import { FILTER_ROW_NONE_ID, type FilterRowChoices } from "../src/filterRow";
import {
  LIFETIME_ACTIVE,
  LIFETIME_ARCHIVED,
  LIFETIME_BIN,
  LIFETIME_CATEGORY,
  LIFETIME_CATEGORY_ID,
  LIFETIME_NEW,
  LIFETIME_WAITING,
  SHARED_CATEGORY_ID,
  SHARED_CATEGORY_NAME,
  type Category,
  type Note,
  type Tab,
} from "../src/index";
import { note, PNG } from "./helpers";

// Categories: Priority (single), Place (multi), Colour (single), Ideas (no tags), then the built-in ones.
const HIGH = 11;
const LOW = 12;
const URGENT_PRIORITY = 13;
const HOME = 21;
const WORK = 22;
const RED = 31;
const URGENT_COLOUR = 32;

const categories: Category[] = [
  { id: 1, name: "Priority", multiSelect: false, tags: [{ id: HIGH, name: "High" }, { id: LOW, name: "Low" }, { id: URGENT_PRIORITY, name: "Urgent" }] },
  { id: 2, name: "Place", multiSelect: true, tags: [{ id: HOME, name: "Home" }, { id: WORK, name: "Work" }] },
  { id: 3, name: "Colour", multiSelect: false, tags: [{ id: RED, name: "Red" }, { id: URGENT_COLOUR, name: "Urgent" }] },
  { id: 4, name: "Ideas", multiSelect: false, tags: [] },
  { id: SHARED_CATEGORY_ID, name: SHARED_CATEGORY_NAME, multiSelect: true, shared: true, tags: [] },
  LIFETIME_CATEGORY,
];

const tabs: Tab[] = [
  { id: 1, name: "Work", spokenName: "office", categories: [{ categoryId: 2, tagIds: [WORK] }] },
  // Shows only Active notes, so not new ones.
  { id: 2, name: "Home jobs", categories: [{ categoryId: 2, tagIds: [HOME] }, { categoryId: LIFETIME_CATEGORY_ID, tagIds: [LIFETIME_ACTIVE] }] },
  { id: 3, name: "Priority", categories: [{ categoryId: 1, tagIds: [HIGH, LOW] }], sortCategoryId: 1 },
  { id: 4, name: "Board", categories: [], layout: "whiteboard" },
  { id: 5, name: "Pinned", categories: [], noteId: 100 },
  { id: 6, name: "Red things", categories: [{ categoryId: 3, tagIds: [RED] }] },
];

const notes: Note[] = [
  note({ id: 1, titleText: "Buy milk", tagIds: [HOME, LIFETIME_NEW] }),
  note({ id: 2, titleText: "Email *Pat*", tagIds: [WORK, LIFETIME_ACTIVE, HIGH], dueDateTime: "2026-12-15T15:00:00.000Z" }),
  note({ id: 3, titleText: "Fix gate", tagIds: [HOME, LIFETIME_ACTIVE, LOW] }),
  note({ id: 4, titleText: "Report", tagIds: [WORK, LIFETIME_ACTIVE] }),
  note({ id: 5, titleText: undefined, titleImage: PNG, tagIds: [WORK, LIFETIME_NEW] }),
  note({ id: 6, titleText: "Plan", detailsText: "", tagIds: [WORK, LIFETIME_ACTIVE] }),
  note({ id: 7, titleText: "Old thing", tagIds: [WORK, LIFETIME_BIN] }),
  note({ id: 8, titleText: "Paint fence", tagIds: [HOME, LIFETIME_ACTIVE] }),
  note({ id: 100, titleText: "Pinned note", detailsText: "Details", tagIds: [LIFETIME_ACTIVE] }),
];

/** Saturday 12th December 2026, 10am (UK time is GMT in December). */
const now = new Date("2026-12-12T10:00:00.000Z");

const data: ConversationData = { tabs, categories, notes, noteOrder: [4, 2], now };

const at = (tabId: number | undefined, noteId: number | undefined): ConversationPlace => ({ tabId, noteId });
const reply = (heard: string, place: ConversationPlace, given: ConversationData = data) => conversationReply(heard, given, place);

describe("readConversationCommand", () => {
  it.each([
    ["List tabs", "list-tabs"],
    ["tabs", "list-tabs"],
    ["Current tab", "current-tab"],
    ["Clear filters", "clear-filters"],
    ["Reset filters", "clear-filters"],
    ["Tags in this tab", "tags-in-tab"],
    ["Tags in tab", "tags-in-tab"],
    ["List tags in this tab", "tags-in-tab"],
    ["Current", "current"],
    ["Current note", "current"],
    ["Read current", "current"],
    ["Read current note", "current"],
    ["Read", "current"],
    ["Next", "next"],
    ["Next note", "next"],
    ["Read next", "next"],
    ["Read next note", "next"],
    ["Previous", "previous"],
    ["Previous note", "previous"],
    ["Read previous", "previous"],
    ["Read previous note", "previous"],
    ["Back", "previous"],
    ["Top", "first"],
    ["Start", "first"],
    ["Beginning", "first"],
    ["First", "first"],
    ["First note", "first"],
    ["Start note", "first"],
    ["Go to start", "first"],
    ["Go to the start", "first"],
    ["Go to first", "first"],
    ["Go to the first note", "first"],
    ["Go to the top", "first"],
    ["End", "last"],
    ["Last", "last"],
    ["Last note", "last"],
    ["End note", "last"],
    ["Go to end", "last"],
    ["Go to the end", "last"],
    ["Go to last", "last"],
    ["Go to the last note", "last"],
    ["Position", "position"],
    ["Remaining", "position"],
    ["Left", "position"],
    ["How many notes left", "position"],
    ["Clear due date", "clear-due"],
    ["List categories", "list-categories"],
    ["Categories", "list-categories"],
    ["Stop", "stop"],
    ["Cancel", "stop"],
    ["Goodbye", "stop"],
    ["Bye", "stop"],
    ["That's all", "stop"],
    ["Finished", "stop"],
    ["Done", "stop"],
    ["What tabs are there", "list-tabs"],
    ["Which tabs", "list-tabs"],
    ["Show tabs", "list-tabs"],
    ["Which tab", "current-tab"],
    ["What tab", "current-tab"],
    ["Which tab am I on?", "current-tab"],
    ["Read it", "details"],
    ["Read the note", "details"],
    ["Read it out", "details"],
    ["More", "continue"],
    ["Go on", "continue"],
    ["Keep reading", "continue"],
    ["Next page", "continue"],
    ["Repeat", "repeat"],
    ["Say again", "repeat"],
    ["Say that again", "repeat"],
    ["Again", "repeat"],
    ["Forward", "next"],
    ["Move on", "next"],
    ["Go to next", "next"],
    ["Go to the next note", "next"],
    ["Down", "down"],
    ["Go down", "down"],
    ["Children", "down"],
    ["Child", "down"],
    ["First child", "down"],
    ["Go into", "down"],
    ["Up", "up"],
    ["Go up", "up"],
    ["Parent", "up"],
    ["Parent note", "up"],
    ["Go to the parent", "up"],
    ["Up and next", "up-next"],
    ["Next parent", "up-next"],
    ["List children", "list-children"],
    ["Read the children", "list-children"],
    ["Back one", "previous"],
    ["Go to previous", "previous"],
    ["Go to the previous note", "previous"],
    ["Where am I?", "position"],
    ["Which note", "position"],
    ["How many notes", "position"],
    ["How many notes are there", "position"],
    ["Remove due date", "clear-due"],
    ["Delete due date", "clear-due"],
    ["No due date", "clear-due"],
    ["Remove filters", "clear-filters"],
    ["Show all", "clear-filters"],
    ["No filters", "clear-filters"],
    ["What can I say?", "help"],
    ["Commands", "help"],
    ["Quit", "stop"],
    ["Exit", "stop"],
    ["That's it", "stop"],
  ])("reads %j", (heard, command) => {
    expect(readConversationCommand(heard).command).toBe(command);
  });

  it.each([
    ["Set waiting", "Waiting"],
    ["Make waiting", "Waiting"],
    ["Set to waiting", "Waiting"],
    ["Set archived", "Archived"],
    ["Make archived", "Archived"],
    ["Set to archived", "Archived"],
    ["Archive", "Archived"],
    ["Set active", "Active"],
    ["Make active", "Active"],
    ["Set to active", "Active"],
    ["Mark waiting", "Waiting"],
    ["Mark as archived", "Archived"],
    ["Mark active", "Active"],
    ["Mark as active", "Active"],
  ])("reads %j as a Lifetime change", (heard, to) => {
    expect(readConversationCommand(heard)).toEqual({ command: "lifetime", to });
  });

  it.each(["Tab Home jobs", "Select tab Home jobs", "Set tab Home jobs", "Go to tab Home jobs", "Move to tab Home jobs", "Switch to tab Home jobs", "Open tab Home jobs", "Show tab Home jobs"])(
    "reads %j as choosing a tab",
    (heard) => {
      expect(readConversationCommand(heard)).toEqual({ command: "tab", named: "Home jobs" });
    },
  );

  it("ignores case and punctuation", () => {
    expect(readConversationCommand("NEXT NOTE.")).toEqual({ command: "next" });
    expect(readConversationCommand("  read, current note!  ")).toEqual({ command: "current" });
  });

  it("allows a leading please, and a trailing please, thanks or thank you", () => {
    expect(readConversationCommand("Please next")).toEqual({ command: "next" });
    expect(readConversationCommand("next note please")).toEqual({ command: "next" });
    expect(readConversationCommand("Next, thanks.")).toEqual({ command: "next" });
    expect(readConversationCommand("next thank you")).toEqual({ command: "next" });
    expect(readConversationCommand("please add note buy milk please")).toEqual({ command: "add", title: "Buy milk" });
  });

  it('tells "first" and "last" (the level) from "top" and "end" (the top level)', () => {
    expect(readConversationCommand("first")).toEqual({ command: "first" });
    expect(readConversationCommand("go to the first note")).toEqual({ command: "first" });
    expect(readConversationCommand("top")).toEqual({ command: "first", top: true });
    expect(readConversationCommand("go to the beginning")).toEqual({ command: "first", top: true });
    expect(readConversationCommand("last note")).toEqual({ command: "last" });
    expect(readConversationCommand("go to the end")).toEqual({ command: "last", top: true });
  });

  it('reads "add child" and its title', () => {
    expect(readConversationCommand("add child note pool")).toEqual({ command: "add-child", title: "Pool" });
    expect(readConversationCommand("add a child sun cream")).toEqual({ command: "add-child", title: "Sun cream" });
    expect(readConversationCommand("add child")).toEqual({ command: "add-child", title: "" });
  });

  it("needs the whole of what was heard to be a command", () => {
    expect(readConversationCommand("read me the next note")).toEqual({ command: "unknown", heard: "read me the next note" });
    expect(readConversationCommand("next note now")).toEqual({ command: "unknown", heard: "next note now" });
    expect(readConversationCommand("skip")).toEqual({ command: "unknown", heard: "skip" });
    expect(readConversationCommand("")).toEqual({ command: "unknown", heard: "" });
    expect(readConversationCommand("please")).toEqual({ command: "unknown", heard: "please" });
  });

  it('reads "tap" as "tab"', () => {
    expect(readConversationCommand("Tap work")).toEqual({ command: "tab", named: "work" });
    expect(readConversationCommand("list taps")).toEqual({ command: "list-tabs" });
    expect(readConversationCommand("current tap")).toEqual({ command: "current-tab" });
  });

  it("keeps a new note's title as heard, with a capital first letter", () => {
    expect(readConversationCommand("Add note: buy milk, eggs & bread")).toEqual({ command: "add", title: "Buy milk, eggs & bread" });
    expect(readConversationCommand("insert note call Mum at 5")).toEqual({ command: "insert", title: "Call Mum at 5" });
    expect(readConversationCommand("add note")).toEqual({ command: "add", title: "" });
  });

  it("keeps the words after the other commands as heard", () => {
    expect(readConversationCommand("Set due date tomorrow at 3pm")).toEqual({ command: "due", when: "tomorrow at 3pm" });
    for (const heard of ["Due tomorrow at 3pm", "Due date tomorrow at 3pm", "Make it due tomorrow at 3pm", "Change due date to tomorrow at 3pm"])
      expect(readConversationCommand(heard)).toEqual({ command: "due", when: "tomorrow at 3pm" });
    for (const heard of ["New note buy milk", "Create note buy milk", "Make a note buy milk"]) expect(readConversationCommand(heard)).toEqual({ command: "add", title: "Buy milk" });
    expect(readConversationCommand("Set tag High")).toEqual({ command: "set-tag", named: "High" });
    expect(readConversationCommand("Tags in Priority")).toEqual({ command: "tags-in", named: "Priority" });
    expect(readConversationCommand("List tags in Priority")).toEqual({ command: "tags-in", named: "Priority" });
    expect(readConversationCommand("Tags in category Priority")).toEqual({ command: "tags-in", named: "Priority" });
    expect(readConversationCommand("List tags in category Priority")).toEqual({ command: "tags-in", named: "Priority" });
    expect(readConversationCommand("Help")).toEqual({ command: "help", topic: "" });
    expect(readConversationCommand("Help, tags.")).toEqual({ command: "help", topic: "tags" });
  });
});

describe("conversationTabNotes", () => {
  it("lists a tab's notes by its own filters, in the shared order, without Bin notes", () => {
    expect(conversationTabNotes(data, tabs[0]).map((n) => n.id)).toEqual([4, 2, 5, 6]);
    expect(conversationTabNotes(data, undefined).map((n) => n.id)).toEqual([4, 2, 1, 3, 5, 6, 8, 100]);
  });

  it("follows the tab's category sort", () => {
    // Fix gate (Low) is before Email Pat (High) in neither order, but High comes first in Priority.
    const order: ConversationData = { ...data, noteOrder: [3, 2] };
    expect(conversationTabNotes(order, tabs[2]).map((n) => n.id)).toEqual([2, 3]);
  });
});

describe("tabs", () => {
  it("lists them, All first", () => {
    expect(reply("list tabs", at(undefined, 4)).reply).toBe("7 tabs: All, Work, Home jobs, Priority, Board, Pinned, Red things.");
  });

  it("chooses one by name, spoken name or a slip, its first note becoming current", () => {
    expect(reply("tab work", at(undefined, 4))).toEqual({ reply: "Current tab is now Work, which has 4 notes.", place: at(1, 4) });
    expect(reply("go to tab office", at(undefined, 1)).place).toEqual(at(1, 4));
    expect(reply("tab works", at(undefined, 1)).reply).toBe("Current tab is now Work, which has 4 notes.");
    expect(reply("switch to tab home jobs", at(1, 2))).toEqual({ reply: "Current tab is now Home jobs, which has 2 notes.", place: at(2, 3) });
    expect(reply("tab all", at(1, 2))).toEqual({ reply: "Current tab is now All, which has 8 notes.", place: at(undefined, 4) });
  });

  it("keeps the current note when the tab named is already the current one", () => {
    expect(reply("tab work", at(1, 5)).place).toEqual(at(1, 5));
  });

  it("says when no tab has the name", () => {
    expect(reply("tab garden", at(1, 4))).toEqual({ reply: "No tab garden found.", place: at(1, 4) });
  });

  it("says whiteboards and pinned notes can't be used yet", () => {
    expect(reply("tab board", at(1, 4))).toEqual({ reply: "Tab Board is a whiteboard: voice commands only work on list tabs for now.", place: at(1, 4) });
    expect(reply("tab pinned", at(1, 4)).reply).toBe("Tab Pinned is a pinned long note: voice commands only work on list tabs for now.");
    expect(reply("next", at(4, undefined)).reply).toBe("Tab Board is a whiteboard: voice commands only work on list tabs for now.");
  });

  it("says which tab is current", () => {
    expect(reply("current tab", at(1, 4)).reply).toBe("You are currently on tab Work, which has 4 notes.");
    expect(reply("current tab", at(6, undefined)).reply).toBe("You are currently on tab Red things, which has 0 notes.");
  });
});

describe("reading notes", () => {
  it("reads the current note's title, its tags as the list shows them, and its due date", () => {
    // On Work: the Work tag (the tab's only tag in Place) and Active aren't shown.
    expect(reply("read", at(1, 4)).reply).toBe("Report.");
    expect(reply("read", at(1, 2)).reply).toBe("Email Pat. Tagged with High. Due Tuesday 15th December at 3pm.");
    // On All every tag shows, but not Active.
    expect(reply("read", at(undefined, 2)).reply).toBe("Email Pat. Tagged with High, Work. Due Tuesday 15th December at 3pm.");
    expect(reply("read", at(1, 5)).reply).toBe("A handwritten note. Tagged with New.");
    expect(reply("read", at(1, 6)).reply).toBe("Long note: Plan.");
  });

  it("counts the tags the tab's notes show, the tag on the most notes first", () => {
    expect(reply("tags in this tab", at(undefined, 2)).reply).toBe(
      "4 notes have tag 'Work'. 3 notes have tag 'Home'. 2 notes have tag 'New'. 1 note has tag 'High'. 1 note has tag 'Low'.",
    );
    // On Work the Work tag isn't shown, so it isn't counted.
    expect(reply("tags in this tab", at(1, 4))).toEqual({ reply: "1 note has tag 'High'. 1 note has tag 'New'.", place: at(1, 4) });
    const untagged: ConversationData = { ...data, notes: [note({ id: 4, titleText: "Report", tagIds: [WORK, LIFETIME_ACTIVE] })] };
    expect(reply("tags in this tab", at(1, 4), untagged).reply).toBe("None of the notes in this tab have tags.");
    expect(reply("tags in this tab", at(1, undefined), { ...data, notes: [] }).reply).toBe("There are no notes in this tab.");
  });

  it("says a link in a title as a link to its domain", () => {
    expect(spokenNoteTitle(note({ id: 9, titleText: "Read https://www.bbc.co.uk/news/articles/abc123?x=1 today" }))).toBe("Read a link to bbc.co.uk today");
    expect(spokenNoteTitle(note({ id: 9, titleText: "www.example.com/page." }))).toBe("A link to example.com.");
    expect(spokenNoteTitle(note({ id: 9, titleText: "Docs (see *http://docs.github.com/en*)" }))).toBe("Docs (see a link to docs.github.com)");
  });

  it("says when the note is Waiting or Archived, after its tags and before its due date", () => {
    const later: ConversationData = {
      ...data,
      notes: [
        ...notes,
        note({ id: 9, titleText: "Chase invoice", tagIds: [WORK, LIFETIME_WAITING, HIGH], dueDateTime: "2026-12-15T15:00:00.000Z" }),
        note({ id: 10, titleText: "Old report", tagIds: [WORK, LIFETIME_ARCHIVED] }),
      ],
    };
    expect(reply("read", at(undefined, 9), later).reply).toBe("Chase invoice. Tagged with High, Work. This note is Waiting. Due Tuesday 15th December at 3pm.");
    expect(reply("read", at(undefined, 10), later).reply).toBe("Old report. Tagged with Work. This note is Archived.");
  });

  it("moves to the next and previous notes, reading them", () => {
    expect(reply("next", at(1, 4))).toEqual({ reply: "Email Pat. Tagged with High. Due Tuesday 15th December at 3pm.", place: at(1, 2) });
    expect(reply("previous", at(1, 2))).toEqual({ reply: "Report.", place: at(1, 4) });
  });

  it("stays put at either end of the list", () => {
    expect(reply("next", at(1, 6))).toEqual({ reply: "There are no further notes.", place: at(1, 6) });
    expect(reply("back", at(1, 4))).toEqual({ reply: "There are no earlier notes.", place: at(1, 4) });
  });

  it("moves to the first and last notes without reading them", () => {
    expect(reply("first", at(1, 6))).toEqual({ reply: "Moved to the start of 4 notes in this tab.", place: at(1, 4) });
    expect(reply("last note", at(1, 4))).toEqual({ reply: "Moved to the end of 4 notes in this tab.", place: at(1, 6) });
  });

  it("says where the current note is", () => {
    expect(reply("position", at(1, 5)).reply).toBe("You are on 3 of 4 notes in tab Work.");
    expect(reply("how many notes left", at(undefined, 4)).reply).toBe("You are on 1 of 8 notes in tab All.");
  });

  it("says when the tab has no notes", () => {
    for (const heard of ["read", "next", "previous", "first", "last", "position", "set waiting", "set tag high", "set due date tomorrow"]) {
      expect(reply(heard, at(6, undefined))).toEqual({ reply: "There are no notes in this tab.", place: at(6, undefined) });
    }
  });
});

describe("Show in hierarchy", () => {
  // Holiday (long): Hotels (long; Book room inside it), Packing, Passports. Then Garden (long, High), and
  // Lawn (long; Mow inside it).
  const HOLIDAY = 50;
  const HOTELS = 51;
  const PACKING = 52;
  const BOOK = 53;
  const PASSPORTS = 54;
  const GARDEN = 60;
  const LAWN = 61;
  const MOW = 62;
  const treeNotes: Note[] = [
    note({ id: HOLIDAY, titleText: "Holiday", detailsText: "", tagIds: [LIFETIME_ACTIVE] }),
    note({ id: HOTELS, titleText: "Hotels", detailsText: "", parentId: HOLIDAY, tagIds: [LIFETIME_ACTIVE] }),
    note({ id: PACKING, titleText: "Packing", parentId: HOLIDAY, tagIds: [LIFETIME_ACTIVE] }),
    note({ id: BOOK, titleText: "Book room", parentId: HOTELS, tagIds: [LIFETIME_ACTIVE] }),
    note({ id: PASSPORTS, titleText: "Passports", parentId: HOLIDAY, tagIds: [LIFETIME_ACTIVE] }),
    note({ id: GARDEN, titleText: "Garden", detailsText: "", tagIds: [HIGH, LIFETIME_ACTIVE] }),
    note({ id: LAWN, titleText: "Lawn", detailsText: "", tagIds: [LIFETIME_ACTIVE] }),
    note({ id: MOW, titleText: "Mow", parentId: LAWN, tagIds: [LIFETIME_ACTIVE] }),
  ];
  const TREE = 7;
  const treeData: ConversationData = {
    tabs: [...tabs, { id: TREE, name: "Projects", categories: [], hierarchy: true }],
    categories,
    notes: treeNotes,
    // Book room comes before its parent in the shared order: the tree still lists it under Hotels.
    noteOrder: [BOOK, HOLIDAY, HOTELS, PACKING, PASSPORTS, GARDEN, LAWN, MOW],
    now,
  };
  const inTree = (heard: string, noteId: number) => reply(heard, at(TREE, noteId), treeData);

  it("lists the notes as the tree, the first top-level note first", () => {
    expect(reply("tab projects", at(1, 2), treeData)).toEqual({ reply: "Current tab is now Projects, which has 8 notes.", place: at(TREE, HOLIDAY) });
  });

  it("says how many children a note has, after its tags", () => {
    expect(inTree("read", HOLIDAY).reply).toBe("Long note: Holiday. 3 children.");
    expect(inTree("read", HOTELS).reply).toBe("Long note: Hotels. 1 child.");
    expect(inTree("read", GARDEN).reply).toBe("Long note: Garden. Tagged with High.");
  });

  it("moves along the top level with next and previous", () => {
    expect(inTree("next", HOLIDAY)).toEqual({ reply: "Long note: Garden. Tagged with High.", place: at(TREE, GARDEN) });
    expect(inTree("next", GARDEN)).toEqual({ reply: "Long note: Lawn. 1 child.", place: at(TREE, LAWN) });
    expect(inTree("next", LAWN)).toEqual({ reply: "There are no further notes.", place: at(TREE, LAWN) });
    expect(inTree("previous", HOLIDAY)).toEqual({ reply: "There are no earlier notes.", place: at(TREE, HOLIDAY) });
  });

  it("goes down to the first child, saying how many there are and how many parents are above", () => {
    expect(inTree("down", HOLIDAY)).toEqual({ reply: "Long note: Hotels. 1 child. First of 3 children, 1 parent in the tree.", place: at(TREE, HOTELS) });
    expect(inTree("children", HOTELS)).toEqual({ reply: "Book room. Only child, 2 parents in the tree.", place: at(TREE, BOOK) });
    expect(inTree("down", BOOK)).toEqual({ reply: "This note has no children.", place: at(TREE, BOOK) });
  });

  it("moves among the children, saying when it reaches the last, or (going back) the first", () => {
    expect(inTree("next", HOTELS)).toEqual({ reply: "Packing.", place: at(TREE, PACKING) });
    expect(inTree("next", PACKING)).toEqual({ reply: "Passports. Last child, 1 parent in the tree.", place: at(TREE, PASSPORTS) });
    expect(inTree("next", PASSPORTS)).toEqual({ reply: "There are no more notes at this level. Say up to go to Holiday.", place: at(TREE, PASSPORTS) });
    expect(inTree("back", PASSPORTS)).toEqual({ reply: "Packing.", place: at(TREE, PACKING) });
    expect(inTree("back", PACKING)).toEqual({ reply: "Long note: Hotels. 1 child. First child, 1 parent in the tree.", place: at(TREE, HOTELS) });
    expect(inTree("previous", HOTELS)).toEqual({ reply: "There are no earlier notes at this level. Say up to go to Holiday.", place: at(TREE, HOTELS) });
  });

  it("goes up to the parent", () => {
    expect(inTree("up", BOOK)).toEqual({ reply: "Long note: Hotels. 1 child.", place: at(TREE, HOTELS) });
    expect(inTree("parent", PACKING)).toEqual({ reply: "Long note: Holiday. 3 children.", place: at(TREE, HOLIDAY) });
    expect(inTree("up", HOLIDAY)).toEqual({ reply: "This note is at the top level.", place: at(TREE, HOLIDAY) });
  });

  it("goes up and on to the parent's next note", () => {
    expect(inTree("up and next", BOOK)).toEqual({ reply: "Packing.", place: at(TREE, PACKING) });
    expect(inTree("up and next", PASSPORTS)).toEqual({ reply: "Long note: Garden. Tagged with High.", place: at(TREE, GARDEN) });
    expect(inTree("up and next", MOW)).toEqual({ reply: "There are no more notes after Lawn.", place: at(TREE, MOW) });
    expect(inTree("up and next", GARDEN)).toEqual({ reply: "This note is at the top level.", place: at(TREE, GARDEN) });
  });

  it("goes to the first or last note at the level, or with top and end at the top level", () => {
    expect(inTree("first", PASSPORTS)).toEqual({ reply: "Moved to the first of 3 children of Holiday.", place: at(TREE, HOTELS) });
    expect(inTree("last", HOTELS)).toEqual({ reply: "Moved to the last of 3 children of Holiday.", place: at(TREE, PASSPORTS) });
    expect(inTree("last", BOOK)).toEqual({ reply: "Moved to the only child of Hotels.", place: at(TREE, BOOK) });
    expect(inTree("first", LAWN)).toEqual({ reply: "Moved to the start of 3 notes at the top level.", place: at(TREE, HOLIDAY) });
    expect(inTree("top", PASSPORTS)).toEqual({ reply: "Moved to the start of 3 notes at the top level.", place: at(TREE, HOLIDAY) });
    expect(inTree("end", BOOK)).toEqual({ reply: "Moved to the end of 3 notes at the top level.", place: at(TREE, LAWN) });
  });

  it("says where the current note is in the tree", () => {
    expect(inTree("position", BOOK).reply).toBe("You are on 1 of 1 child inside Hotels, inside Holiday, in tab Projects.");
    expect(inTree("where am i", PACKING).reply).toBe("You are on 2 of 3 children inside Holiday, in tab Projects.");
    expect(inTree("position", GARDEN).reply).toBe("You are on 2 of 3 notes at the top level of tab Projects.");
  });

  it("lists the current note's children", () => {
    expect(inTree("list children", HOLIDAY).reply).toBe("3 children: Long note: Hotels. Packing. Passports.");
    expect(inTree("list children", PACKING).reply).toBe("This note has no children.");
  });

  it("follows the All tab's own setting", () => {
    const all = { ...treeData, allTabHierarchy: true };
    expect(reply("read", at(undefined, HOLIDAY), all).reply).toBe("Long note: Holiday. 3 children.");
    expect(reply("next", at(undefined, HOLIDAY), all).place).toEqual(at(undefined, GARDEN));
    expect(reply("read", at(undefined, HOLIDAY), treeData).reply).toBe("Long note: Holiday.");
  });

  it("has help", () => {
    expect(inTree("help down", HOLIDAY).reply).toMatch(/^In a tab shown in hierarchy, "next" and "previous" stay among the notes at the current level/);
    expect(inTree("help moving", HOLIDAY).reply).toMatch(/say help hierarchy to hear how to move between levels\.$/);
  });

  it("says a tab without Show in hierarchy has no levels", () => {
    const flat: ConversationData = { ...treeData, tabs: [{ id: TREE, name: "Projects", categories: [] }] };
    for (const heard of ["down", "up", "up and next", "list children"]) {
      expect(reply(heard, at(TREE, HOLIDAY), flat)).toEqual({
        reply: "Tab Projects isn't shown in hierarchy. Turn on Show in hierarchy in its settings to move between levels.",
        place: at(TREE, HOLIDAY),
      });
    }
    expect(reply("next", at(TREE, HOLIDAY), flat).place).toEqual(at(TREE, HOTELS));
  });

  it("adds and inserts notes at the current note's level", () => {
    expect(inTree("add note sun cream", PACKING)).toEqual({
      reply: "Added a note to the end of this level with title Sun cream. This is now the current note.",
      place: at(TREE, PACKING),
      change: { kind: "add", title: "Sun cream", tagIds: [], parentId: HOLIDAY, becomesCurrent: true },
    });
    expect(inTree("insert note visas", PASSPORTS).change).toEqual({ kind: "add", title: "Visas", tagIds: [], parentId: HOLIDAY, insertAbove: PASSPORTS, becomesCurrent: true });
    expect(inTree("add note shed", GARDEN).change).toEqual({ kind: "add", title: "Shed", tagIds: [], becomesCurrent: true });
  });

  it("adds a child note inside the current long note", () => {
    expect(inTree("add child pool", HOTELS)).toEqual({
      reply: "Added a child note to Hotels with title Pool. This is now the current note.",
      place: at(TREE, HOTELS),
      change: { kind: "add", title: "Pool", tagIds: [], parentId: HOTELS, becomesCurrent: true },
    });
    // On a tab without Show in hierarchy too, with the tab's tags.
    expect(reply("add child note plan b", at(1, 6)).change).toEqual({ kind: "add", title: "Plan b", tagIds: [WORK], parentId: 6, becomesCurrent: true });
    expect(inTree("add child sun cream", PACKING).reply).toBe("Only long notes can have notes inside them, and the current note isn't a long note.");
    expect(inTree("add child", HOTELS).reply).toBe('Say the new note\'s title after "add child".');
    const shared: ConversationData = {
      ...treeData,
      notes: treeNotes.map((n) => (n.id === HOTELS ? { ...n, shared: { ownerId: 2, ownerName: "Sam", permission: "edit" as const } } : n)),
    };
    expect(reply("add child pool", at(TREE, HOTELS), shared).reply).toBe("You can't add a note inside this note: it's in Sam's notebook.");
  });
});

describe("categories", () => {
  it('lists them, leaving out "Shared with me" while nothing is shared', () => {
    expect(reply("categories", at(1, 4)).reply).toBe("5 categories: Priority, Place, Colour, Ideas, Lifetime.");
  });

  it("lists a category's tags", () => {
    expect(reply("tags in priority", at(1, 4)).reply).toBe("Category Priority contains tags High, Low, Urgent.");
    expect(reply("list tags in category place", at(1, 4)).reply).toBe("Category Place contains tags Home, Work.");
    expect(reply("tags in lifetime", at(1, 4)).reply).toBe("Category Lifetime contains tags New, Active, Waiting, Archived, Bin.");
    expect(reply("tags in ideas", at(1, 4)).reply).toBe("Category Ideas has no tags.");
    expect(reply("tags in category garden", at(1, 4)).reply).toBe("Category garden not found.");
  });
});

describe("adding notes", () => {
  it("adds a note with the tab's tags, which becomes the current note", () => {
    expect(reply("add note buy stamps", at(1, 2))).toEqual({
      reply: "Added a note to the end of this tab with title Buy stamps. This is now the current note.",
      place: at(1, 2),
      change: { kind: "add", title: "Buy stamps", tagIds: [WORK], becomesCurrent: true },
    });
    // On All it has no tags.
    expect(reply("add note buy stamps", at(undefined, 2)).change).toEqual({ kind: "add", title: "Buy stamps", tagIds: [], becomesCurrent: true });
    // The first of the tab's ticked tags in a category.
    expect(reply("add note call the bank", at(3, 2)).change).toMatchObject({ tagIds: [HIGH] });
  });

  it("inserts a note above the current one, or at the top of an empty tab", () => {
    expect(reply("insert note buy stamps", at(1, 2))).toEqual({
      reply: "Inserted a note with title Buy stamps. This is now the current note.",
      place: at(1, 2),
      change: { kind: "add", title: "Buy stamps", tagIds: [WORK], insertAbove: 2, becomesCurrent: true },
    });
    expect(reply("insert note paint it", at(6, undefined)).change).toEqual({ kind: "add", title: "Paint it", tagIds: [RED], atTop: true, becomesCurrent: true });
  });

  it("still adds a note the tab doesn't show, without making it current", () => {
    // Home jobs shows only Active notes, and new notes are New.
    expect(reply("insert note mow lawn", at(2, 3))).toEqual({
      reply: "Added a note with title Mow lawn, but it doesn't show in this tab.",
      place: at(2, 3),
      change: { kind: "add", title: "Mow lawn", tagIds: [HOME], becomesCurrent: false },
    });
  });

  it("gives the note the tab's first parent note that's a long note", () => {
    const withParents: ConversationData = { ...data, tabs: [{ id: 9, name: "Plans", categories: [], parents: [4, 6] }] };
    expect(reply("add note step one", at(9, 6), withParents).change).toEqual({ kind: "add", title: "Step one", tagIds: [], parentId: 6, becomesCurrent: true });
  });

  it("needs a title", () => {
    expect(reply("add note", at(1, 2))).toEqual({ reply: 'Say the note\'s title after "add note".', place: at(1, 2) });
    expect(reply("insert note", at(1, 2)).reply).toBe('Say the note\'s title after "insert note".');
  });

  it("can't choose between several tags shared with me", () => {
    const shared: Category = { ...categories[4]!, tags: [{ id: 91, name: "Garden", ownerId: 7, ownerName: "Pat" }, { id: 92, name: "Car", ownerId: 7, ownerName: "Pat" }] };
    const sharedData: ConversationData = {
      ...data,
      categories: categories.map((category) => (category.id === SHARED_CATEGORY_ID ? shared : category)),
      tabs: [{ id: 9, name: "Pat's", categories: [{ categoryId: SHARED_CATEGORY_ID, tagIds: [91, 92] }] }],
    };
    expect(reply("add note weed", at(9, undefined), sharedData).reply).toBe(
      "The tab Pat's has several tags shared with you, so voice commands can't choose one. Add it in the app.",
    );
  });
});

describe("due dates", () => {
  it("sets the current note's due date, saying the date understood", () => {
    expect(reply("set due date tomorrow at 3pm", at(1, 4))).toEqual({
      reply: "Due date for this note set to Sunday 13th December at 3pm.",
      place: at(1, 4),
      change: { kind: "due", noteId: 4, dueDateTime: "2026-12-13T15:00:00.000Z" },
    });
    // A long note can have one too.
    expect(reply("set due date friday", at(1, 6)).change).toEqual({ kind: "due", noteId: 6, dueDateTime: "2026-12-18T20:00:00.000Z" });
  });

  it("says why a due date wasn't set", () => {
    expect(reply("set due date", at(1, 4)).reply).toBe('Say when it\'s due after "set due date", for example "set due date tomorrow at 3pm".');
    expect(reply("set due date whenever", at(1, 4))).toEqual({ reply: 'Not set: I couldn\'t understand "whenever" as a date and time.', place: at(1, 4) });
    expect(reply("set due date today at 9am", at(1, 4)).reply).toBe("Not set: Saturday 12th December at 9am has already passed.");
  });

  it("clears a due date", () => {
    expect(reply("clear due date", at(1, 2))).toEqual({ reply: "Due date for this note cleared.", place: at(1, 2), change: { kind: "due", noteId: 2, dueDateTime: null } });
    expect(reply("clear due date", at(1, 4))).toEqual({ reply: "The current note has no due date.", place: at(1, 4) });
  });
});

describe("tags", () => {
  it("tags the current note", () => {
    expect(reply("set tag high", at(1, 4))).toEqual({
      reply: "The current note is now tagged with High.",
      place: at(1, 4),
      change: { kind: "tags", noteId: 4, tagIds: [WORK, HIGH] },
    });
    // A slip is allowed.
    expect(reply("set tag highs", at(1, 4)).change).toEqual({ kind: "tags", noteId: 4, tagIds: [WORK, HIGH] });
  });

  it("says which tag a single-select category's new tag replaced", () => {
    expect(reply("set tag low", at(1, 2))).toEqual({
      reply: "The current note is now tagged with Low. Tag High was removed.",
      place: at(1, 2),
      change: { kind: "tags", noteId: 2, tagIds: [WORK, LOW] },
    });
  });

  it("says when the tag isn't found, is ambiguous, or is already there", () => {
    expect(reply("set tag garden", at(1, 4)).reply).toBe("Tag garden not found.");
    expect(reply("set tag urgent", at(1, 4)).reply).toBe("Tag Urgent is ambiguous between Priority and Colour.");
    expect(reply("set tag work", at(1, 4)).reply).toBe("The current note is already tagged with Work.");
  });

  it("sets Lifetime tags as the Lifetime commands do, except New and Bin", () => {
    expect(reply("set tag waiting", at(1, 4)).change).toEqual({ kind: "lifetime", noteId: 4, to: "Waiting" });
    expect(reply("set tag new", at(1, 4)).reply).toBe("The New tag can't be set by voice.");
    expect(reply("set tag bin", at(1, 4)).reply).toBe("The Bin tag can't be set by voice.");
  });

  it("moves to the next note when the tag takes the current one out of the tab", () => {
    const red: ConversationData = { ...data, notes: [...notes, note({ id: 9, titleText: "Paint shed", tagIds: [RED, LIFETIME_ACTIVE] }), note({ id: 10, titleText: "Red car", tagIds: [RED, LIFETIME_ACTIVE] })] };
    expect(reply("set tag urgent", at(6, 9), { ...red, categories: categories.map((c) => (c.id === 1 ? { ...c, tags: c.tags.slice(0, 2) } : c)) })).toEqual({
      reply: "The current note is now tagged with Urgent. Tag Red was removed. The current note moved out of this tab. The new current note has title Red car.",
      place: at(6, 10),
      change: { kind: "tags", noteId: 9, tagIds: [URGENT_COLOUR] },
    });
  });
});

describe("Lifetime", () => {
  it("changes the current note's Lifetime", () => {
    expect(reply("set waiting", at(1, 4))).toEqual({ reply: "The current note is now Waiting.", place: at(1, 4), change: { kind: "lifetime", noteId: 4, to: "Waiting" } });
    expect(reply("archive", at(1, 4)).reply).toBe("The current note is now Archived.");
    expect(reply("set active", at(1, 5)).reply).toBe("The current note is now Active.");
    expect(reply("set active", at(1, 4))).toEqual({ reply: "The current note is already Active.", place: at(1, 4) });
  });

  it("moves to the next note (else the previous) when the current one leaves the tab", () => {
    expect(reply("set waiting", at(2, 3))).toEqual({
      reply: "The current note is now Waiting. The current note moved out of this tab. The new current note has title Paint fence.",
      place: at(2, 8),
      change: { kind: "lifetime", noteId: 3, to: "Waiting" },
    });
    expect(reply("set waiting", at(2, 8)).place).toEqual(at(2, 3));
    const one: ConversationData = { ...data, notes: notes.filter((n) => n.id !== 8) };
    expect(reply("set archived", at(2, 3), one).reply).toBe(
      "The current note is now Archived. The current note moved out of this tab. There are no notes left in this tab.",
    );
    expect(reply("set archived", at(2, 3), one).place).toEqual(at(2, undefined));
  });
});

describe("notes shared with me", () => {
  const sharedNote = (permission: "read" | "edit") =>
    note({ id: 50, titleText: "Pat's note", tagIds: [LIFETIME_ACTIVE], dueDateTime: "2026-12-20T09:00:00.000Z", shared: { ownerId: 7, ownerName: "Pat", permission } });
  const withShared = (permission: "read" | "edit"): ConversationData => ({ ...data, notes: [sharedNote(permission)] });

  it("can't be changed without permission to edit", () => {
    for (const heard of ["set waiting", "set due date tomorrow", "clear due date", "change title to Hello"]) {
      expect(reply(heard, at(undefined, 50), withShared("read")).reply).toBe("You can't change this note: it's in Pat's notebook.");
    }
  });

  it("can be given my own tags at any level", () => {
    for (const permission of ["read", "edit"] as const) {
      expect(reply("set tag high", at(undefined, 50), withShared(permission)).change).toEqual({ kind: "tags", noteId: 50, tagIds: [HIGH] });
    }
  });

  it("can have its Lifetime changed with permission to edit, but not its due date", () => {
    expect(reply("set waiting", at(undefined, 50), withShared("edit")).change).toEqual({ kind: "lifetime", noteId: 50, to: "Waiting" });
    expect(reply("clear due date", at(undefined, 50), withShared("edit")).reply).toBe("Only Pat can change the due dates of their notes.");
    expect(reply("change title to Hello", at(undefined, 50), withShared("edit")).change).toEqual({ kind: "title", noteId: 50, titleText: "Hello" });
  });
});

describe("help, stopping and not understood", () => {
  it("reads the short list of commands, or one command's help", () => {
    expect(reply("help", at(1, 4)).reply).toBe("You can say: tab and a tab name, current, next, previous, and add note and a title. Say help topics to hear what help there is.");
    expect(reply("help topics", at(1, 4)).reply).toBe(
      "Help topics: tabs, current, moving, hierarchy, adding and editing, due dates, tags, filters, search and stopping. Say help and a topic, for example help filters. Add on screen to see any help without hearing it.",
    );
    // Each topic named there finds its help.
    for (const topic of ["tabs", "current", "moving", "adding", "editing", "adding and editing", "due dates", "tags", "filters", "search", "stopping"]) {
      expect(reply(`help ${topic}`, at(1, 4)).reply).not.toMatch(/^There's no help/);
    }
    expect(reply("help tags", at(1, 4)).reply).toMatch(/^Say "set tag" and a tag's name/);
    expect(reply("help due date", at(1, 4)).reply).toMatch(/^Say "set due date" and when/);
    // Moving through the notes is one topic, and so are tags and Lifetime.
    expect(reply("help position", at(1, 4)).reply).toBe(reply("help next", at(1, 4)).reply);
    expect(reply("help first", at(1, 4)).reply).toMatch(/^Say "next" or "previous".* Say "first" or "last".* Say "position"/);
    expect(reply("help waiting", at(1, 4)).reply).toBe(reply("help tags", at(1, 4)).reply);
    expect(reply("help tags", at(1, 4)).reply).toMatch(/"set tag".*"set waiting"/);
    expect(reply("help me", at(1, 4)).reply).toMatch(/^There's no help for me\. You can say:/);
  });

  it('shows help without speaking it after "on screen"', () => {
    expect(readConversationCommand("Help on screen")).toEqual({ command: "help", topic: "", onScreen: true });
    expect(readConversationCommand("Help tags on screen, please")).toEqual({ command: "help", topic: "tags", onScreen: true });
    expect(readConversationCommand("Help topics onscreen")).toEqual({ command: "help", topic: "topics", onScreen: true });
    expect(reply("help on screen", at(1, 4))).toEqual({ ...reply("help", at(1, 4)), onScreen: true });
    expect(reply("help filters on screen", at(1, 4))).toEqual({ ...reply("help filters", at(1, 4)), onScreen: true });
    expect(reply("help topics on screen", at(1, 4)).reply).toBe(reply("help topics", at(1, 4)).reply);
    expect(reply("help tags", at(1, 4)).onScreen).toBeUndefined();
  });

  it("stops", () => {
    expect(reply("that's all, thanks", at(1, 4))).toEqual({ reply: "Bye.", place: at(1, 4), stop: true });
  });

  it("says when it didn't understand", () => {
    expect(reply("what's the weather", at(1, 4))).toEqual({ reply: "Sorry, I didn't understand 'what's the weather'. Say help to hear the commands.", place: at(1, 4) });
  });
});

describe("followCurrentNote", () => {
  it("keeps the note while it's there, else the next one still there, else the previous, else the first", () => {
    expect(followCurrentNote([1, 2, 3], [1, 2, 3], 2)).toBe(2);
    expect(followCurrentNote([1, 2, 3, 4], [1, 4], 2)).toBe(4);
    expect(followCurrentNote([1, 2, 3], [1], 3)).toBe(1);
    expect(followCurrentNote([1, 2], [5, 6], 2)).toBe(5);
    expect(followCurrentNote([1, 2], [], 2)).toBeUndefined();
    expect(followCurrentNote([], [7, 8], undefined)).toBe(7);
  });
});

describe("insertedNoteOrder", () => {
  const added = note({ id: 60, titleText: "New one", tagIds: [WORK, LIFETIME_NEW], createdDateTime: now.toISOString() });

  it("puts the note straight above the current one, every note then in the order", () => {
    // Work lists 4, 2, 5, 6; the full order is 4, 2, then the rest by creation.
    expect(insertedNoteOrder(data, tabs[0], added, 2)).toEqual([4, 60, 2, 1, 3, 5, 6, 7, 8, 100]);
  });

  it("puts it at the top of the tab", () => {
    expect(insertedNoteOrder(data, tabs[0], added, undefined)).toEqual([60, 4, 2, 1, 3, 5, 6, 7, 8, 100]);
    expect(insertedNoteOrder(data, tabs[0], added, 4)).toEqual([60, 4, 2, 1, 3, 5, 6, 7, 8, 100]);
  });

  it("on a sorted tab, keeps it among its own group", () => {
    // Priority lists Email Pat (High) then Fix gate (Low): a Low note above Email Pat goes first among the Low ones.
    const low = { ...added, tagIds: [LOW, LIFETIME_NEW] };
    expect(insertedNoteOrder(data, tabs[2], low, 2)).toEqual([4, 2, 1, 60, 3, 5, 6, 7, 8, 100]);
    // A High note above Fix gate goes last among the High ones.
    const high = { ...added, tagIds: [HIGH, LIFETIME_NEW] };
    expect(insertedNoteOrder(data, tabs[2], high, 3)).toEqual([4, 2, 60, 1, 3, 5, 6, 7, 8, 100]);
  });
});

describe("filters", () => {
  /** The data with these filter-row choices for tabs (by id; "all" for All). */
  const withChoices = (choices: Record<string, FilterRowChoices>): ConversationData => ({ ...data, filterChoices: (tabId) => choices[tabId ?? "all"] ?? {} });

  it("reads the filter commands", () => {
    expect(readConversationCommand("Filter out high")).toEqual({ command: "filter", out: true, named: "high" });
    expect(readConversationCommand("Exclude, high.")).toEqual({ command: "filter", out: true, named: "high" });
    expect(readConversationCommand("Filter down to high")).toEqual({ command: "filter", out: false, named: "high" });
    expect(readConversationCommand("filter to keep High please")).toEqual({ command: "filter", out: false, named: "High" });
  });

  it("filters down to a tag, moving the current note if it's filtered out", () => {
    expect(reply("filter down to high", at(1, 4), withChoices({}))).toEqual({
      reply: "Tab Work now filtered to 1 from a total of 4 notes. The current note was filtered out. The new current note has title Email Pat.",
      place: at(1, 2),
      change: { kind: "filter", tabId: 1, choices: { 1: [HIGH] } },
    });
    // Ticked with others: a note can have any of them, as in the filter row.
    expect(reply("filter down to low", at(1, 2), withChoices({ 1: { 1: [HIGH] } }))).toEqual({
      reply: "Tab Work now filtered to 1 from a total of 4 notes.",
      place: at(1, 2),
      change: { kind: "filter", tabId: 1, choices: { 1: [HIGH, LOW] } },
    });
    expect(reply("filter down to high", at(1, 2), withChoices({ 1: { 1: [HIGH] } })).reply).toBe("Tab Work is already filtered to High.");
    // Already ticked with others: left ticked alone.
    expect(reply("filter down to low", at(1, 4), withChoices({ 1: { 1: [LOW, URGENT_PRIORITY, FILTER_ROW_NONE_ID] } }))).toEqual({
      reply: "Tab Work now filtered to 0 from a total of 4 notes. The current note was filtered out. No notes are left.",
      place: at(1, undefined),
      change: { kind: "filter", tabId: 1, choices: { 1: [LOW] } },
    });
  });

  it("filters out a tag of a single-select category by ticking its other tags and (None)", () => {
    expect(reply("filter out high", at(1, 4), withChoices({}))).toEqual({
      reply: "Tab Work now filtered to 3 from a total of 4 notes.",
      place: at(1, 4),
      change: { kind: "filter", tabId: 1, choices: { 1: [LOW, URGENT_PRIORITY, FILTER_ROW_NONE_ID] } },
    });
    // Lifetime: no (None), and Bin isn't ticked.
    expect(reply("exclude new", at(1, 4), withChoices({})).change).toEqual({ kind: "filter", tabId: 1, choices: { [LIFETIME_CATEGORY_ID]: [LIFETIME_ACTIVE, LIFETIME_WAITING, LIFETIME_ARCHIVED] } });
    // With tags ticked, it's unticked.
    expect(reply("filter out high", at(1, 2), withChoices({ 1: { 1: [HIGH, LOW] } })).change).toEqual({ kind: "filter", tabId: 1, choices: { 1: [LOW] } });
    expect(reply("filter out low", at(1, 2), withChoices({ 1: { 1: [HIGH] } })).reply).toBe("Tab Work already leaves out notes with tag Low.");
    expect(reply("filter out high", at(1, 2), withChoices({ 1: { 1: [HIGH] } })).reply).toBe("Tab Work is filtered to High only, so filtering it out would leave no notes.");
    expect(reply("filter out bin", at(1, 2), withChoices({})).reply).toBe("Tab Work already leaves out notes with tag Bin.");
  });

  it("says why a tag can't filter the tab", () => {
    expect(reply("filter out home", at(undefined, 1), withChoices({})).reply).toBe("Filter out is not supported for category Place.");
    expect(reply("filter down to home", at(1, 4), withChoices({})).reply).toBe("Tab Work already filters on Place, so its tags can't filter it further.");
    expect(reply("filter out urgent", at(1, 4), withChoices({})).reply).toBe("Tag Urgent is ambiguous between Priority and Colour.");
    expect(reply("filter out purple", at(1, 4), withChoices({})).reply).toBe("Tag purple not found.");
    expect(reply("filter out", at(1, 4), withChoices({})).reply).toBe('Say a tag\'s name after "filter out".');
    expect(reply("clear filters", at(1, 4)).reply).toBe("Filters can't be used here.");
  });

  it("clears the filters", () => {
    expect(reply("reset filters", at(1, 2), withChoices({ 1: { 1: [HIGH] } }))).toEqual({
      reply: "Filters cleared. Tab Work has 4 notes.",
      place: at(1, 2),
      change: { kind: "filter", tabId: 1, choices: {} },
    });
    expect(reply("clear filters", at(1, 2), withChoices({}))).toEqual({ reply: "Tab Work has no filters. It has 4 notes.", place: at(1, 2) });
  });

  it("clears the search too", () => {
    const searching = (choices: Record<string, FilterRowChoices>) => ({ ...withChoices(choices), searchText: "report" });
    expect(reply("clear filters", at(1, 4), searching({ 1: { 1: [HIGH] } }))).toEqual({
      reply: "Filters and search cleared. Tab Work has 4 notes.",
      place: at(1, 4),
      change: { kind: "filter", tabId: 1, choices: {}, clearSearch: true },
    });
    // A search on its own is cleared as well.
    expect(reply("reset filters", at(1, 4), searching({}))).toEqual({
      reply: "Filters and search cleared. Tab Work has 4 notes.",
      place: at(1, 4),
      change: { kind: "filter", tabId: 1, choices: {}, clearSearch: true },
    });
  });

  it("goes through the filtered notes, and says when a tab is filtered", () => {
    const filtered = withChoices({ 1: { 1: [HIGH, LOW] } });
    expect(reply("tab office", at(undefined, 1), filtered)).toEqual({ reply: "Current tab is now Work, filtered to 1 from a total of 4 notes.", place: at(1, 2) });
    expect(reply("current tab", at(1, 2), filtered).reply).toBe("You are currently on tab Work, filtered to 1 from a total of 4 notes.");
    expect(reply("next", at(1, 2), filtered).reply).toBe("There are no further notes.");
    expect(reply("tab office", at(undefined, 1), withChoices({})).reply).toBe("Current tab is now Work, which has 4 notes.");
  });
});

describe("changing the title", () => {
  it.each([
    ["Change title to buy bread", "Buy bread"],
    ["change title buy bread", "Buy bread"],
    ["Update title to buy bread", "Buy bread"],
    ["update title: buy bread", "Buy bread"],
    ["Edit title to buy bread", "Buy bread"],
    ["Amend title to buy bread please", "Buy bread"],
    // Without "title", "to" is needed.
    ["Change to buy bread", "Buy bread"],
    ["edit to buy bread", "Buy bread"],
    // "to" after "title" is taken as the command's, so a title starting "to" says it twice.
    ["change title to to do list", "To do list"],
    ["change title", ""],
  ])('reads "%s"', (heard, title) => {
    expect(readConversationCommand(heard)).toEqual({ command: "title", title });
  });

  it("needs \"title\" or \"to\"", () => {
    expect(readConversationCommand("change buy bread").command).toBe("unknown");
    expect(readConversationCommand("amend buy bread").command).toBe("unknown");
  });

  it("changes the current note's typed title", () => {
    expect(reply("change title to report for Pat", at(1, 4))).toEqual({
      reply: "The current note's title is now Report for Pat.",
      place: at(1, 4),
      change: { kind: "title", noteId: 4, titleText: "Report for Pat" },
    });
    expect(reply("change title to report", at(1, 4)).reply).toBe("The current note already has title Report.");
    expect(reply("change title to", at(1, 4)).reply).toBe('Say the new title after "change title to".');
    expect(reply("change title to scribbles", at(1, 5)).reply).toBe("The current note's title is handwritten, so it can't be changed by voice.");
    expect(reply("change title to anything", at(1, undefined), { ...data, notes: [] }).reply).toBe("There are no notes in this tab.");
  });

  it("has help", () => {
    // With adding notes.
    expect(reply("help title", at(1, 4)).reply).toMatch(/^Say "add note" .* Say "change title to" and the new title/);
    expect(reply("help edit", at(1, 4)).reply).toBe(reply("help add", at(1, 4)).reply);
  });
});

describe("search", () => {
  it.each([
    ["Search for report", "report"],
    ["search for notes containing quarterly report", "quarterly report"],
    ["Find report please", "report"],
    ["find notes containing: Pat", "Pat"],
    ["search for", ""],
    ["Search report", "report"],
    ["Look for report", "report"],
  ])('reads "%s"', (heard, words) => {
    expect(readConversationCommand(heard)).toEqual({ command: "search", words });
  });

  it("searches the tab's notes as the notes page does, moving the current note if it isn't found", () => {
    expect(reply("search for report", at(1, 4))).toEqual({
      reply: "Searching for report. Tab Work now filtered to 1 from a total of 4 notes.",
      place: at(1, 4),
      change: { kind: "search", text: "report" },
    });
    // Every word, in any order, ignoring case; a handwritten title is never found.
    expect(reply("find notes containing PAT email", at(1, 4))).toEqual({
      reply: "Searching for PAT email. Tab Work now filtered to 1 from a total of 4 notes. The current note isn't found by the search. The new current note has title Email Pat.",
      place: at(1, 2),
      change: { kind: "search", text: "PAT email" },
    });
    expect(reply("find nothing like this", at(1, 4)).reply).toBe(
      "Searching for nothing like this. Tab Work now filtered to 0 from a total of 4 notes. No notes are found.",
    );
    expect(reply("search for", at(1, 4)).reply).toBe('Say the words to search for after "search for".');
  });

  it("goes through the notes found, on every tab, until it's cleared", () => {
    const searching: ConversationData = { ...data, searchText: "pat" };
    expect(reply("tab office", at(undefined, 1), searching)).toEqual({ reply: "Current tab is now Work, filtered to 1 from a total of 4 notes.", place: at(1, 2) });
    expect(reply("next", at(1, 2), searching).reply).toBe("There are no further notes.");
    expect(reply("clear search", at(1, 2), searching)).toEqual({
      reply: "Search cleared. Tab Work now has 4 notes.",
      place: at(1, 2),
      change: { kind: "search", text: "" },
    });
    expect(reply("stop searching", at(1, 4)).reply).toBe("There's no search to clear.");
  });
});

describe("reset new", () => {
  it("makes every New note Active, as the Settings button does", () => {
    for (const heard of ["Reset new", "reset new tags", "Reset New tag please"]) expect(readConversationCommand(heard)).toEqual({ command: "reset-new" });
    // The reply is said again with the server's count once it's done.
    expect(reply("reset new", at(1, 4))).toEqual({ reply: "2 notes made Active.", place: at(1, 4), change: { kind: "reset-new" } });
    expect(resetNewSpoken(1)).toBe("1 note made Active.");
    expect(resetNewSpoken(0)).toBe("There were no New notes.");
    expect(reply("help reset new", at(1, 4)).reply).toMatch(/Say "how many notes are new" to hear how many there are, and "reset new" to make every New note Active\.$/);
  });

  it("says how many notes are New, and how many of them the tab lists", () => {
    for (const heard of ["How many notes are new?", "how many new notes", "How many new notes are there?"]) expect(readConversationCommand(heard)).toEqual({ command: "count-new" });
    expect(reply("how many notes are new?", at(undefined, 1)).reply).toBe("2 notes are New.");
    expect(reply("how many notes are new?", at(1, 4)).reply).toBe("2 notes are New, 1 of them in tab Work.");
    expect(reply("how many notes are new?", at(2, 3)).reply).toBe("2 notes are New, none of them in tab Home jobs.");
    expect(reply("how many notes are new?", at(1, 4), { ...data, notes: notes.filter((n) => n.id !== 5) }).reply).toBe("1 note is New, not in tab Work.");
    expect(reply("how many notes are new?", at(1, 4), { ...data, notes: notes.filter((n) => n.id !== 1) }).reply).toBe("1 note is New, in tab Work.");
    expect(reply("how many notes are new?", at(1, 4), { ...data, notes: [...notes, note({ id: 9, titleText: "Call", tagIds: [WORK, LIFETIME_NEW] })].filter((n) => n.id !== 1) }).reply).toBe(
      "2 notes are New, all of them in tab Work.",
    );
    expect(reply("how many notes are new?", at(1, 4), { ...data, notes: [] }).reply).toBe("No notes are New.");
  });
});

describe("reading a long note's details", () => {
  /** Line n: ten words. */
  const line = (n: number) => `Line ${n} has some words in it to make ten`;
  const long = (detailsText: string) => ({ ...data, notes: [...notes, note({ id: 9, titleText: "Trip", detailsText, tagIds: [WORK, LIFETIME_ACTIVE] })] });

  it("reads the commands", () => {
    for (const heard of ["Read details", "read the details", "Details"]) expect(readConversationCommand(heard)).toEqual({ command: "details" });
    expect(readConversationCommand("Read more")).toEqual({ command: "details", more: true });
    for (const heard of ["Continue", "carry on", "keep going please"]) expect(readConversationCommand(heard)).toEqual({ command: "continue" });
  });

  it("reads short details whole, a pause after each line", () => {
    const given = long("*Pack* the bags\n\n- Book https://www.trains.co.uk/tickets\nDone");
    expect(reply("read details", at(1, 9), given)).toEqual({ reply: "Pack the bags.\n\nBook a link to trains.co.uk.\nDone.", place: { ...at(1, 9), detailsRead: 3, detailsFrom: 0 } });
  });

  it("reads an inserted template's marker lines as Template and End Template, without its ~ characters", () => {
    const given = long("Service\n<Template Car check>\nOil~ topped up\nTyres~\nMy own line\n<End Template>\nDone ~ almost");
    expect(reply("read details", at(1, 9), given).reply).toBe("Service.\nTemplate Car check.\nOil topped up.\nTyres.\nMy own line.\nEnd Template.\nDone ~ almost.");
    // Lines that only look like a template are read as typed.
    expect(reply("read details", at(1, 9), long("<Template pick>\nOil~")).reply).toBe("<Template pick>.\nOil~.");
  });

  it("keeps one blank line where the details have blank lines, for a longer pause", () => {
    const given = long("Flights\n\n\nHotel\nTaxi\n  \nDinner\n---\n\nMuseum");
    expect(reply("read details", at(1, 9), given).reply).toBe("Flights.\n\nHotel.\nTaxi.\n\nDinner.\nEnd of section.\nPassed 4 of 5 lines. Say Continue for more.");
    // Not at the start of a page.
    expect(reply("continue", { ...at(1, 9), detailsRead: 4 }, given).reply).toBe("Museum.");
  });

  it("reads long details a page at a time, each page ending at the end of a line", () => {
    const given = long(Array.from({ length: 25 }, (_, i) => line(i + 1)).join("\n"));
    const first = reply("read details", at(1, 9), given);
    expect(first.reply).toBe(`${Array.from({ length: 10 }, (_, i) => `${line(i + 1)}.`).join("\n")}\nPassed 10 of 25 lines. Say Continue for more.`);
    expect(first.place).toEqual({ ...at(1, 9), detailsRead: 10, detailsFrom: 0 });
    const second = reply("continue", first.place, given);
    expect(second.reply).toMatch(/^Line 11 [^]*\nLine 20 has some words in it to make ten\.\nPassed 20 of 25 lines\. Say Continue for more\.$/);
    // "Read more" carries on too.
    const last = reply("read more", second.place, given);
    expect(last).toEqual({ reply: Array.from({ length: 5 }, (_, i) => `${line(i + 21)}.`).join("\n"), place: { ...at(1, 9), detailsRead: 25, detailsFrom: 20 } });
    expect(reply("continue", last.place, given).reply).toBe("There's nothing more to read.");
    // Any other command ends the reading; "Read details" starts again.
    expect(reply("current", first.place, given).place).toEqual(at(1, 9));
    expect(reply("read details", second.place, given).reply).toMatch(/^Line 1 has/);
  });

  it("ends a page at a separator, saying it's the end of a section", () => {
    const given = long("===\nPacking\nBags\n---\nTrains\n  =====  \n\n-----\nHotel\n---");
    const first = reply("read details", at(1, 9), given);
    expect(first).toEqual({ reply: "Packing.\nBags.\nEnd of section.\nPassed 2 of 4 lines. Say Continue for more.", place: { ...at(1, 9), detailsRead: 2, detailsFrom: 0 } });
    // Separators one after another make one break; one after the last line isn't said.
    const second = reply("continue", first.place, given);
    expect(second.reply).toBe("Trains.\nEnd of section.\nPassed 3 of 4 lines. Say Continue for more.");
    expect(reply("continue", second.place, given)).toEqual({ reply: "Hotel.", place: { ...at(1, 9), detailsRead: 4, detailsFrom: 3 } });
  });

  it("keeps the place in the details after help or something not understood", () => {
    const given = long("Packing\n---\nTrains\n---\nHotel");
    const read = (heard: string, place: ConversationPlace) => reply(heard, place, given);
    const second = read("continue", read("read details", at(1, 9)).place);
    for (const heard of ["help", "help details", "help on screen", "what can I say", "banana split"]) {
      const aside = read(heard, second.place);
      expect(aside).toMatchObject({ place: second.place, keepsReading: true });
      expect(read("continue", aside.place).reply).toBe("Hotel.");
      expect(read("repeat", aside.place)).toEqual(second);
      expect(read("go back", aside.place)).toEqual(read("go back", second.place));
    }
    // Several in a row, and after "back a section".
    expect(read("continue", read("help", read("banana split", second.place).place).place).reply).toBe("Hotel.");
    const back = read("go back", second.place);
    expect(read("help", back.place).place).toEqual(back.place);
    // With nothing being read, there's no place to keep.
    expect(read("help", at(1, 9))).toEqual({ reply: read("help", at(1, 9)).reply, place: at(1, 9) });
  });

  it('"repeat" reads the page just read again, then the reading goes on from after it', () => {
    const given = long(`Packing\nBags\n---\n${Array.from({ length: 12 }, (_, i) => line(i + 1)).join("\n")}\n---\nHotel`);
    const read = (heard: string, place: ConversationPlace) => reply(heard, place, given);
    const first = read("read details", at(1, 9));
    expect(first.reply).toBe("Packing.\nBags.\nEnd of section.\nPassed 2 of 15 lines. Say Continue for more.");
    expect(read("repeat", first.place)).toEqual(first);
    const second = read("continue", first.place);
    expect(second.reply).toMatch(/^Line 1 has [^]*\nLine 10 has some words in it to make ten\.\nPassed 12 of 15 lines\. Say Continue for more\.$/);
    for (const heard of ["repeat", "say that again", "again", "repeat that", "read that again"]) expect(read(heard, second.place)).toEqual(second);
    // Then "continue" goes on from after the page repeated.
    expect(read("continue", read("repeat", second.place).place).reply).toMatch(/^Line 11 has/);
    // After the last page, that page again.
    const last = read("continue", read("continue", second.place).place);
    expect(last.reply).toBe("Hotel.");
    expect(read("repeat", last.place)).toEqual(last);
    // After "back a section" nothing has been read from there yet.
    const back = read("go back", second.place);
    expect(read("repeat", back.place)).toEqual({ reply: 'Say "continue" to read on from here.', place: back.place });
    // Not while reading: the current note, as "current" reads it.
    expect(read("repeat", at(1, 9))).toEqual(read("current", at(1, 9)));
    expect(reply("repeat", at(1, 2)).reply).toBe("Email Pat. Tagged with High. Due Tuesday 15th December at 3pm.");
  });

  it('goes back to the section before the one just heard, then the one before that, with "back a section"', () => {
    for (const heard of ["Back a section", "go back", "Go back a section please", "Previous section", "go to previous section", "go to the previous section"])
      expect(readConversationCommand(heard)).toEqual({ command: "back-section" });
    expect(readConversationCommand("previous")).toEqual({ command: "previous" });
    const given = long(`Packing\nBags\n---\n${"word ".repeat(30).trim()}\nTrains\n---\nHotel`);
    const read = (heard: string, place: ConversationPlace) => reply(heard, place, given);
    const toStart = { reply: "Now at the start of the note.", place: { ...at(1, 9), detailsRead: 0 } };
    const toSecond = { reply: `Now at the start of the section starting ${"word ".repeat(20).trim()}.`, place: { ...at(1, 9), detailsRead: 2 } };
    const first = read("read details", at(1, 9));
    expect(read("go back", first.place)).toEqual(toStart);
    // Just heard section 2: back to section 1.
    const second = read("continue", first.place);
    expect(second.place.detailsRead).toBe(4);
    expect(read("previous section", second.place)).toEqual(toStart);
    // Just heard section 3 (the last): back to section 2, then section 1, and no further.
    const end = read("continue", second.place);
    expect(end.reply).toBe("Hotel.");
    const back = read("go back", end.place);
    expect(back).toEqual(toSecond);
    expect(read("back a section", back.place)).toEqual(toStart);
    expect(read("back a section", toStart.place)).toEqual(toStart);
    // "Continue" reads the section gone back to; going back from there goes to the one before it.
    const again = read("continue", back.place);
    expect(again.reply).toMatch(/^(word ){29}word\.\nTrains\.\nEnd of section\./);
    expect(read("go back", again.place)).toEqual(toStart);
    // Only while reading.
    expect(read("go back", at(1, 9)).reply).toBe("Going back only works while reading a long note's details.");
  });

  it('"back a section" part-way through a section goes to the section before it', () => {
    const given = long(`Packing\n---\nTrains\n---\n${Array.from({ length: 25 }, (_, i) => line(i + 1)).join("\n")}`);
    const read = (heard: string, place: ConversationPlace) => reply(heard, place, given);
    // Two pages into section 3.
    let place = read("read details", at(1, 9)).place;
    for (let i = 0; i < 3; i++) place = read("continue", place).place;
    expect(place.detailsRead).toBe(22);
    expect(read("previous section", place)).toEqual({ reply: "Now at the start of the section starting Trains.", place: { ...at(1, 9), detailsRead: 1 } });
    // With no separators, the start of the note.
    const whole = long(Array.from({ length: 25 }, (_, i) => line(i + 1)).join("\n"));
    expect(reply("go back", { ...at(1, 9), detailsRead: 20, detailsFrom: 10 }, whole).reply).toBe("Now at the start of the note.");
  });

  it("reads a line longer than a page whole", () => {
    const given = long(`${"word ".repeat(150).trim()}\nSecond line`);
    expect(reply("read details", at(1, 9), given).reply).toMatch(/^(word ){149}word\.\nPassed 1 of 2 lines\. Say Continue for more\.$/);
  });

  it("says why there's nothing to read", () => {
    expect(reply("read details", at(1, 4)).reply).toBe("The current note isn't a long note, so it has no details.");
    expect(reply("read details", at(1, 6)).reply).toBe("This note has no details.");
    const drawn = { ...data, notes: [...notes, note({ id: 9, titleText: "Map", detailsImage: PNG, tagIds: [WORK, LIFETIME_ACTIVE] })] };
    expect(reply("read details", at(1, 9), drawn).reply).toBe("The details of this note are handwritten, so they can't be read out.");
    expect(reply("continue", at(1, 4)).reply).toBe("There's nothing more to read.");
    expect(reply("help details", at(1, 4)).reply).toMatch(/say "read details" to hear its details, a page at a time: say "continue" for the next page, "repeat" to hear the page just read again, or "back a section" \(or "previous section" or "go back"\) to go back to the section before the one you've just heard\.$/);
  });
});

describe("dictating details", () => {
  it("starts on a regular note with a typed title", () => {
    for (const heard of ["Add details", "add the details please", "Add some details"]) expect(readConversationCommand(heard)).toEqual({ command: "add-details" });
    expect(reply("add details", at(1, 4))).toEqual({ reply: "Say the details. Tap Finish when you're done.", place: at(1, 4), dictate: { noteId: 4 } });
  });

  it("says why it can't", () => {
    expect(reply("add details", at(1, 6)).reply).toBe('The current note is already a long note. Say "append to details" to add to its details.');
    expect(reply("add details", at(1, 5)).reply).toBe("The current note's title is handwritten, so details can't be added to it by voice.");
    expect(reply("add details", at(1, 5)).dictate).toBeUndefined();
    const shared = (permission: "read" | "edit"): ConversationData => ({
      ...data,
      notes: [note({ id: 9, titleText: "Theirs", tagIds: [LIFETIME_ACTIVE], shared: { ownerId: 7, ownerName: "Pat", permission } })],
    });
    expect(reply("add details", at(undefined, 9), shared("read")).reply).toBe("You can't change this note: it's in Pat's notebook.");
    expect(reply("add details", at(undefined, 9), shared("edit")).dictate).toEqual({ noteId: 9 });
  });

  it('"append to details" adds to the end of a long note\'s typed details', () => {
    for (const heard of ["Append to details", "append to the details", "Add to details", "add more details please"]) expect(readConversationCommand(heard)).toEqual({ command: "append-details" });
    expect(reply("append to details", at(1, 6))).toEqual({
      reply: "Say what to add to the end of the details. Tap Finish when you're done.",
      place: at(1, 6),
      dictate: { noteId: 6, append: true },
    });
    expect(reply("append to details", at(1, 4)).reply).toBe('The current note isn\'t a long note. Say "add details" to give it details.');
    const drawn = { ...data, notes: [...notes, note({ id: 9, titleText: "Map", detailsImage: PNG, tagIds: [WORK, LIFETIME_ACTIVE] })] };
    for (const heard of ["append to details", "add details"]) expect(reply(heard, at(1, 9), drawn).reply).toBe("The current note's details are handwritten, so they can't be added to by voice.");
    // On a line of its own after what's there.
    expect(appendedDetails("Flights\nHotel", "Taxi")).toBe("Flights\nHotel\nTaxi");
    expect(appendedDetails("Flights\n\n", "Taxi")).toBe("Flights\n\nTaxi");
    expect(appendedDetails("", "Taxi")).toBe("Taxi");
    expect(detailsAppendedSpoken("Taxi\n\nDinner")).toBe("Added 2 lines to the details.");
  });

  it("reads the commands said while dictating, only as the whole of a piece", () => {
    expect(readDictationCommand("New line")).toBe("new-line");
    expect(readDictationCommand("next line.")).toBe("new-line");
    expect(readDictationCommand("Separator")).toBe("separator");
    expect(readDictationCommand("double separator.")).toBe("double-separator");
    expect(readDictationCommand("New paragraph")).toBe("new-line");
    expect(readDictationCommand("line break")).toBe("new-line");
    expect(readDictationCommand("Undo that")).toBe("undo");
    expect(readDictationCommand("scratch that")).toBe("undo");
    expect(readDictationCommand("Finish details")).toBe("finish");
    expect(readDictationCommand("cancel details")).toBe("cancel");
    for (const heard of ["stop", "done", "bye", "finish", "a new line of text", "undo"]) expect(readDictationCommand(heard)).toBeUndefined();
  });

  it("joins the pieces on a line, a new line where asked, each line with a capital", () => {
    expect(dictatedDetails([])).toBe("");
    expect(dictatedDetails([{ words: "pack the" }, { words: "bags " }, { newLine: true }, { words: "book trains" }])).toBe("Pack the bags\nBook trains");
    expect(dictatedDetails([{ words: "one" }, { newLine: true }, { newLine: true }, { words: "two" }])).toBe("One\n\nTwo");
  });

  it('turns "comma" and "full stop" into punctuation, a capital after a full stop', () => {
    expect(dictatedDetails([{ words: "buy milk comma eggs" }, { words: "comma" }, { words: "and bread full stop" }, { words: "then go home full stop" }])).toBe(
      "Buy milk, eggs, and bread. Then go home.",
    );
    // Said at the start of a line, or put in by the recogniser itself.
    expect(dictatedDetails([{ words: "one" }, { newLine: true }, { words: "Full Stop" }, { newLine: true }, { words: "two ," }, { words: "three ." }])).toBe("One\n.\nTwo, three.");
    // Only whole words.
    expect(dictatedDetails([{ words: "commas and full stops" }])).toBe("Commas and full stops");
  });

  it('turns "question mark", "exclamation mark" and "colon" into punctuation, a capital after "?" and "!"', () => {
    expect(dictatedDetails([{ words: "is it ready question mark" }, { words: "yes exclamation mark" }, { words: "list colon eggs" }])).toBe("Is it ready? Yes! List: eggs");
  });

  it('takes "period" as a full stop only said as a piece by itself', () => {
    expect(dictatedDetails([{ words: "buy milk" }, { words: "Period." }, { words: "then go home" }])).toBe("Buy milk. Then go home");
    expect(dictatedDetails([{ words: "the trial period ends" }, { words: "period ends" }])).toBe("The trial period ends period ends");
  });

  it('puts "separator" and "double separator" on a line of their own', () => {
    expect(dictatedDetails([{ words: "packing" }, { separator: "single" }, { words: "trains" }, { separator: "double" }, { words: "hotel" }])).toBe("Packing\n---\nTrains\n===\nHotel");
    // No blank line when the line is still empty: at the start, or after a new line.
    expect(dictatedDetails([{ separator: "double" }, { words: "one" }, { newLine: true }, { separator: "single" }])).toBe("===\nOne\n---\n");
  });

  it("says how many lines were added", () => {
    expect(detailsAddedSpoken("Pack the bags\nBook trains")).toBe("Details added: 2 lines.");
    expect(detailsAddedSpoken("One\n\n")).toBe("Details added: 1 line.");
  });
});

