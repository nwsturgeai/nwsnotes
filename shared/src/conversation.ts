/**
 * The Conversation page's voice commands (see Specs/conversation.md): reading what was heard as a
 * command, and working out the reply to speak and the change to make. Pure functions: the page does the
 * saving and keeps the current tab and note.
 */
import { isLifetimeTag, LIFETIME_ACTIVE, LIFETIME_ARCHIVED, LIFETIME_BIN, LIFETIME_CATEGORY_ID, LIFETIME_NEW, LIFETIME_WAITING, type LifetimeChange, lifetimeOf } from "./lifetime";
import { isLongForm, type Note, orderNotes, TITLE_MAX_LENGTH } from "./notes";
import { SHARED_CATEGORY_ID } from "./sharing";
import { ALL_TAB_NAME, isMenuTab, noteMatchesTab, sortByCategory, sortGroupOf, type Tab } from "./tabs";
import type { Category, Tag } from "./tags";
import { linkParts, separatorOf, withoutMarkers } from "./text";
import { propertyContextOf } from "./properties";
import { hierarchyTree } from "./hierarchy";
import { filterRowCategories, filterRowFiltering, filterRowNotes, FILTER_ROW_NONE_ID, matchesSearch, searchWordsOf, type FilterRowChoices } from "./filterRow";
import { emailTabTarget, matchSpokenTab, normaliseSpoken } from "./sms";
import { spokenDueForSpeech } from "./alexa";
import { readSpokenDue } from "./spokenDue";
import { imageLineOf } from "./images";
import { templateBlocks } from "./templates";

/** Who said a line of the conversation: me (recognised speech), or nwsnotes (spoken back). */
export type ConversationSpeaker = "me" | "nwsnotes";

// ---- Reading the command ----------------------------------------------------------

/** A command, as read from what was heard (before looking at any notes). */
export type ConversationCommand =
  | { command: "list-tabs" }
  /** `named`: the words after "Tab" (or "Select tab" and so on), as heard. */
  | { command: "tab"; named: string }
  | { command: "current-tab" }
  | { command: "current" }
  /** "Repeat": while reading details, the page just read again; otherwise as "Current". */
  | { command: "repeat" }
  /** "Read details": from the start. `more`: "Read more", which carries on if a reading is under way. */
  | { command: "details"; more?: true }
  | { command: "continue" }
  /** "Back a section": while reading details, back to the start of the section before the one being read (or of the note). */
  | { command: "back-section" }
  | { command: "next" }
  | { command: "previous" }
  /**
   * "First" and "Last": the first or last note at the current note's level, with Show in hierarchy. `top`:
   * "Top", "Start", "End" and the like, the first or last note at the top level. Without Show in hierarchy,
   * both are the tab's first or last note.
   */
  | { command: "first"; top?: true }
  | { command: "last"; top?: true }
  /** With Show in hierarchy: "Down" to the current note's first child, "Up" to its parent, "Up and next" to its parent's next note. */
  | { command: "down" }
  | { command: "up" }
  | { command: "up-next" }
  /** With Show in hierarchy: the titles of the current note's children. */
  | { command: "list-children" }
  | { command: "position" }
  /** `title`: what follows "Insert note" or "Add note", as heard (first letter a capital); empty when nothing does. */
  | { command: "insert"; title: string }
  | { command: "add"; title: string }
  /** `title`: what follows "Add child", as heard (first letter a capital); empty when nothing does. */
  | { command: "add-child"; title: string }
  /** `title`: the new title after "Change title to" (and so on), as heard (first letter a capital); empty when nothing follows. */
  | { command: "title"; title: string }
  /** `when`: what follows "Set due date", as heard. */
  | { command: "due"; when: string }
  | { command: "clear-due" }
  | { command: "list-categories" }
  | { command: "tags-in-tab" }
  | { command: "clear-filters" }
  | { command: "reset-new" }
  /** "Add details": dictate details for the current (regular) note, making it a long note. */
  | { command: "add-details" }
  /** "Append to details": dictate more for the end of the current long note's typed details. */
  | { command: "append-details" }
  | { command: "count-new" }
  /** `words`: what follows "Search for" (and so on), as heard; empty when nothing does. */
  | { command: "search"; words: string }
  | { command: "clear-search" }
  /** `named`: the tag's name, as heard. "Filter out" (`out`) or "Filter down to" a tag. */
  | { command: "filter"; out: boolean; named: string }
  /** `named`: the category's name, as heard. */
  | { command: "tags-in"; named: string }
  /** `named`: the tag's name, as heard. */
  | { command: "set-tag"; named: string }
  | { command: "lifetime"; to: "Waiting" | "Archived" | "Active" }
  /**
   * `topic`: the words after "Help", normalised; empty for the short list. `onScreen`: "on screen" said
   * after them: the help is shown but not spoken.
   */
  | { command: "help"; topic: string; onScreen?: true }
  | { command: "stop" }
  /** `heard`: what was heard, as it was. */
  | { command: "unknown"; heard: string };

/** A word of what was heard, lower case ("&" as "and"), with where it starts and ends in the text. */
interface HeardWord {
  word: string;
  start: number;
  end: number;
}

function heardWords(text: string): HeardWord[] {
  return [...text.matchAll(/[\p{L}\p{N}]+|&/gu)].map((match) => ({
    word: match[0] === "&" ? "and" : match[0].toLowerCase(),
    start: match.index,
    end: match.index + match[0].length,
  }));
}

/** Speech recognition often hears "tab" as "tap". */
const HEARD_AS: Record<string, string> = { tap: "tab", taps: "tabs" };

/** The words, each also after "go to", and the words only said after "go to" ("go to the end"). */
function withGoTo(words: string[], afterGoToOnly: string[]): string[] {
  return [...words, ...[...words, ...afterGoToOnly].map((w) => `go to ${w}`)];
}

/** Commands with nothing after them, by their words (normalised, "tap" read as "tab"). */
const WHOLE_COMMANDS: [string[], ConversationCommand][] = [
  ...(["list tabs", "tabs", "what tabs are there", "which tabs", "show tabs"].map((words) => [words.split(" "), { command: "list-tabs" }]) as [string[], ConversationCommand][]),
  ...(["current tab", "which tab", "what tab", "which tab am i on"].map((words) => [words.split(" "), { command: "current-tab" }]) as [string[], ConversationCommand][]),
  ...(["read details", "read the details", "details", "read it", "read the note", "read it out"].map((words) => [words.split(" "), { command: "details" }]) as [string[], ConversationCommand][]),
  [["read", "more"], { command: "details", more: true }],
  ...(["back a section", "go back", "go back a section", "previous section", "go to previous section", "go to the previous section"].map((words) => [words.split(" "), { command: "back-section" }]) as [string[], ConversationCommand][]),
  ...(["continue", "carry on", "keep going", "more", "go on", "keep reading", "next page"].map((words) => [words.split(" "), { command: "continue" }]) as [string[], ConversationCommand][]),
  ...(["current", "current note", "read current", "read current note", "read"].map((words) => [words.split(" "), { command: "current" }]) as [string[], ConversationCommand][]),
  ...(["repeat", "say again", "say that again", "again", "repeat that", "read that again"].map((words) => [words.split(" "), { command: "repeat" }]) as [string[], ConversationCommand][]),
  ...(["next", "next note", "read next", "read next note", "forward", "move on", "go to next", "go to next note", "go to the next note"].map((words) => [words.split(" "), { command: "next" }]) as [string[], ConversationCommand][]),
  ...(["previous", "previous note", "read previous", "read previous note", "back", "back one", "go to previous", "go to previous note", "go to the previous note"].map((words) => [words.split(" "), { command: "previous" }]) as [string[], ConversationCommand][]),
  ...withGoTo(["first", "first note"], ["the first note"]).map((words) => [words.split(" "), { command: "first" }] as [string[], ConversationCommand]),
  ...withGoTo(["top", "start", "beginning", "start note"], ["the top", "the start", "the beginning"]).map(
    (words) => [words.split(" "), { command: "first", top: true }] as [string[], ConversationCommand],
  ),
  ...withGoTo(["last", "last note"], ["the last note"]).map((words) => [words.split(" "), { command: "last" }] as [string[], ConversationCommand]),
  ...withGoTo(["end", "end note"], ["the end"]).map((words) => [words.split(" "), { command: "last", top: true }] as [string[], ConversationCommand]),
  ...(["down", "go down", "children", "child", "first child", "go to first child", "go to the first child", "into", "go into"].map((words) => [words.split(" "), { command: "down" }]) as [string[], ConversationCommand][]),
  ...(["up", "go up", "parent", "parent note", "go to parent", "go to the parent", "go to parent note", "go to the parent note"].map((words) => [words.split(" "), { command: "up" }]) as [string[], ConversationCommand][]),
  ...(["up and next", "go up and next", "next parent"].map((words) => [words.split(" "), { command: "up-next" }]) as [string[], ConversationCommand][]),
  ...(["list children", "read children", "read the children", "what are the children", "which children"].map((words) => [words.split(" "), { command: "list-children" }]) as [string[], ConversationCommand][]),
  ...(["position", "remaining", "left", "how many notes left", "where am i", "which note", "how many notes", "how many notes are there"].map((words) => [words.split(" "), { command: "position" }]) as [string[], ConversationCommand][]),
  ...(["clear due date", "remove due date", "delete due date", "no due date"].map((words) => [words.split(" "), { command: "clear-due" }]) as [string[], ConversationCommand][]),
  ...(["tags in this tab", "tags in tab", "list tags in this tab"].map((words) => [words.split(" "), { command: "tags-in-tab" }]) as [string[], ConversationCommand][]),
  ...(["how many notes are new", "how many new notes", "how many new notes are there", "how many notes are new ones"].map((words) => [words.split(" "), { command: "count-new" }]) as [string[], ConversationCommand][]),
  ...(["append to details", "append to the details", "append details", "add to details", "add to the details", "add more details"].map((words) => [words.split(" "), { command: "append-details" }]) as [string[], ConversationCommand][]),
  ...(["add details", "add the details", "add some details"].map((words) => [words.split(" "), { command: "add-details" }]) as [string[], ConversationCommand][]),
  ...(["reset new", "reset new tags", "reset new tag"].map((words) => [words.split(" "), { command: "reset-new" }]) as [string[], ConversationCommand][]),
  ...(["clear search", "stop searching", "cancel search", "end search"].map((words) => [words.split(" "), { command: "clear-search" }]) as [string[], ConversationCommand][]),
  ...(["clear filters", "reset filters", "clear filter", "reset filter", "remove filters", "show all", "no filters"].map((words) => [words.split(" "), { command: "clear-filters" }]) as [string[], ConversationCommand][]),
  ...(["list categories", "categories"].map((words) => [words.split(" "), { command: "list-categories" }]) as [string[], ConversationCommand][]),
  ...(["set waiting", "make waiting", "set to waiting", "mark waiting", "mark as waiting"].map((words) => [words.split(" "), { command: "lifetime", to: "Waiting" }]) as [string[], ConversationCommand][]),
  ...(["set archived", "make archived", "set to archived", "mark archived", "mark as archived", "archive"].map((words) => [words.split(" "), { command: "lifetime", to: "Archived" }]) as [string[], ConversationCommand][]),
  ...(["set active", "make active", "set to active", "mark active", "mark as active"].map((words) => [words.split(" "), { command: "lifetime", to: "Active" }]) as [string[], ConversationCommand][]),
  ...(["what can i say", "commands"].map((words) => [words.split(" "), { command: "help", topic: "" }]) as [string[], ConversationCommand][]),
  // "That's all" is read as "that s all".
  ...(["stop", "cancel", "goodbye", "bye", "that s all", "thats all", "finished", "done", "quit", "exit", "that s it", "thats it"].map((words) => [words.split(" "), { command: "stop" }]) as [string[], ConversationCommand][]),
];

/** Commands followed by a name, a title or a date, by their words; the longest that fits is used. */
const LEADING_COMMANDS: [string[], (rest: string) => ConversationCommand][] = [
  ...["tab", "select tab", "set tab", "go to tab", "move to tab", "switch to tab", "open tab", "show tab"].map(
    (words) => [words.split(" "), (rest: string) => ({ command: "tab", named: rest })] as [string[], (rest: string) => ConversationCommand],
  ),
  [["insert", "note"], (rest) => ({ command: "insert", title: capitalised(rest) })],
  // "Change title to …": "to" is optional after "title", and "title" is optional before "to".
  ...["change", "update", "edit", "amend"].flatMap((verb) =>
    [`${verb} title to`, `${verb} title`, `${verb} to`].map(
      (words) => [words.split(" "), (rest: string) => ({ command: "title", title: capitalised(rest) })] as [string[], (rest: string) => ConversationCommand],
    ),
  ),
  ...["add note", "new note", "create note", "make a note"].map(
    (words) => [words.split(" "), (rest: string) => ({ command: "add", title: capitalised(rest) })] as [string[], (rest: string) => ConversationCommand],
  ),
  ...["add child", "add a child", "add child note", "add a child note", "new child", "new child note", "create child", "create child note"].map(
    (words) => [words.split(" "), (rest: string) => ({ command: "add-child", title: capitalised(rest) })] as [string[], (rest: string) => ConversationCommand],
  ),
  ...["set due date", "due", "due date", "make it due", "change due date to"].map(
    (words) => [words.split(" "), (rest: string) => ({ command: "due", when: rest })] as [string[], (rest: string) => ConversationCommand],
  ),
  ...["tags in category", "list tags in category", "tags in", "list tags in"].map(
    (words) => [words.split(" "), (rest: string) => ({ command: "tags-in", named: rest })] as [string[], (rest: string) => ConversationCommand],
  ),
  [["set", "tag"], (rest) => ({ command: "set-tag", named: rest })],
  ...["filter out", "exclude"].map(
    (words) => [words.split(" "), (rest: string) => ({ command: "filter", out: true, named: rest })] as [string[], (rest: string) => ConversationCommand],
  ),
  ...["search for", "search for notes containing", "find", "find notes containing", "search", "look for"].map(
    (words) => [words.split(" "), (rest: string) => ({ command: "search", words: rest })] as [string[], (rest: string) => ConversationCommand],
  ),
  ...["filter down to", "filter to keep"].map(
    (words) => [words.split(" "), (rest: string) => ({ command: "filter", out: false, named: rest })] as [string[], (rest: string) => ConversationCommand],
  ),
  [["help"], (rest) => helpCommand(normaliseSpoken(rest))],
];

/** "Help {topic}", with "on screen" (or "onscreen") allowed after it: shown but not spoken. */
function helpCommand(words: string): ConversationCommand {
  const topic = words.replace(/(^| )(on screen|onscreen)$/, "");
  return topic === words ? { command: "help", topic } : { command: "help", topic, onScreen: true };
}

/** The text with its first letter in upper case. */
function capitalised(text: string): string {
  const first = text.codePointAt(0);
  if (first === undefined) return text;
  const letter = String.fromCodePoint(first);
  return letter.toUpperCase() + text.slice(letter.length);
}

/** Punctuation left between a command's words and what follows them. */
const LEADING_PUNCTUATION = /^[\s,:;.\-–—'’]+/u;
/** Punctuation left at the end once a trailing "please" or "thanks" is taken off. */
const TRAILING_PUNCTUATION = /[\s,:;.\-–—!?]+$/u;

/**
 * Reads what was heard as a command (see "Voice commands" in Specs/conversation.md). Case and punctuation
 * are ignored, and a leading "please", or a trailing "please", "thanks" or "thank you", is allowed;
 * otherwise the whole of it must be a command. "Tab" may be heard as "tap".
 */
export function readConversationCommand(heard: string): ConversationCommand {
  const unknown: ConversationCommand = { command: "unknown", heard: heard.trim() };
  let words = heardWords(heard);
  let end = heard.length;
  if (words[0]?.word === "please") words = words.slice(1);
  const last = words[words.length - 1]?.word;
  if (last === "please" || last === "thanks") words = words.slice(0, -1);
  else if (last === "you" && words[words.length - 2]?.word === "thank") words = words.slice(0, -2);
  if (words.length === 0) return unknown;
  end = words[words.length - 1]!.end;
  const said = words.map(({ word }) => HEARD_AS[word] ?? word);

  for (const [commandWords, command] of WHOLE_COMMANDS) {
    if (commandWords.length === said.length && commandWords.every((word, i) => said[i] === word)) return command;
  }
  let best: { length: number; make: (rest: string) => ConversationCommand } | undefined;
  for (const [commandWords, make] of LEADING_COMMANDS) {
    if (commandWords.length > said.length || !commandWords.every((word, i) => said[i] === word)) continue;
    if (!best || commandWords.length > best.length) best = { length: commandWords.length, make };
  }
  if (!best) return unknown;
  const rest = heard
    .slice(words[best.length - 1]!.end, end)
    .replace(LEADING_PUNCTUATION, "")
    .replace(TRAILING_PUNCTUATION, "")
    .trim();
  return best.make(rest);
}

// ---- The notebook, as the commands see it -------------------------------------------

/** What the commands look at: the notes page's data, and the time. */
export interface ConversationData {
  tabs: Tab[];
  categories: Category[];
  notes: Note[];
  noteOrder: number[];
  now: Date;
  /** How many hours back "Created recently" looks (the user's setting). */
  recentHours?: number;
  /**
   * The filter row's choices for a tab (by its id; undefined for "All"), as the notes page has them on
   * this device. The tab's notes are then those the row lets through. Without it, the row is ignored.
   */
  filterChoices?: (tabId: number | undefined) => FilterRowChoices;
  /** The notes page's search, while it's on: the tab's notes are only those it finds. */
  searchText?: string;
  /** Whether the built-in "All" tab has Show in hierarchy on (other tabs have their own `hierarchy`). */
  allTabHierarchy?: boolean;
}

/** The current tab (undefined for "All") and note (undefined when the tab has none). */
export interface ConversationPlace {
  tabId: number | undefined;
  noteId: number | undefined;
  /**
   * While the current note's details are being read a page at a time: how many of their lines have been
   * read, for "Continue". Help, and anything not understood, keep it; any other command ends it.
   */
  detailsRead?: number;
  /** Where the page of the details last read started, for "Repeat" (none after "Back a section"). */
  detailsFrom?: number;
}

/** "1 note", "3 notes". */
function count(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** "A", "A and B", "A, B and C". */
function andList(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** Ends a sentence with a full stop, unless it already ends with one (or "?" or "!"). */
function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** The tab's name as replies say it ("All" for the built-in tab). */
function tabName(tab: Tab | undefined): string {
  return tab?.name ?? ALL_TAB_NAME;
}

/**
 * A tab's notes as the commands go through them: those its own filters and the filter row's choices (if
 * given) show, and the search; Bin notes only where they tick Bin. In the shared order, sorted by the
 * tab's category if it has one, as a flat list (see `conversationTabOrder` for the order with Show in
 * hierarchy).
 */
export function conversationTabNotes(data: ConversationData, tab: Tab | undefined, notes: Note[] = data.notes): Note[] {
  const choices = data.filterChoices?.(tab?.id);
  if (choices) return notesWithChoices(data, tab, choices, notes);
  const words = searchWordsOf(data.searchText ?? "");
  return tabOwnNotes(data, tab, notes).filter((note) => matchesSearch(note, words));
}

/** Whether the tab (undefined: "All") has Show in hierarchy on. */
function hierarchyOn(data: ConversationData, tab: Tab | undefined): boolean {
  return tab ? tab.hierarchy === true : data.allTabHierarchy === true;
}

/**
 * A tab's notes in the order the notes page lists them: with Show in hierarchy, each note followed by
 * the notes under it (collapsed notes are ignored: their notes are still listed); otherwise as
 * `conversationTabNotes`.
 */
export function conversationTabOrder(data: ConversationData, tab: Tab | undefined, notes: Note[] = data.notes): Note[] {
  const listed = conversationTabNotes(data, tab, notes);
  return hierarchyOn(data, tab) ? hierarchyTree(listed, notes, true).map((entry) => entry.note) : listed;
}

/** A tab's notes as a tree, with Show in hierarchy: each note's parent and children as the list shows them. */
export interface ConversationTree {
  /** The note's parent in the list (its nearest ancestor the list shows), or undefined at the top level. */
  parent(note: Note): Note | undefined;
  /** The notes straight under this one in the list (undefined: the top level), in the list's order. */
  children(note: Note | undefined): Note[];
  /** How many notes are above it in the tree: 0 at the top level. */
  depth(note: Note): number;
}

/** The tree of a tab's notes (`ordered`, from `conversationTabOrder`), or undefined without Show in hierarchy. */
function conversationTree(data: ConversationData, tab: Tab | undefined, ordered: Note[]): ConversationTree | undefined {
  if (!hierarchyOn(data, tab)) return undefined;
  const parents = new Map<number, Note | undefined>();
  const depths = new Map<number, number>();
  const children = new Map<number | undefined, Note[]>();
  const above: Note[] = [];
  for (const { note, depth } of hierarchyTree(ordered, data.notes, true)) {
    above.length = depth;
    const parent = above[depth - 1];
    parents.set(note.id, parent);
    depths.set(note.id, depth);
    children.set(parent?.id, [...(children.get(parent?.id) ?? []), note]);
    above.push(note);
  }
  return {
    parent: (note) => parents.get(note.id),
    children: (note) => children.get(note?.id) ?? [],
    depth: (note) => depths.get(note.id) ?? 0,
  };
}

/** "1 child", "3 children". */
function childCount(n: number): string {
  return n === 1 ? "1 child" : `${n} children`;
}

/** "1 parent in the tree", "2 parents in the tree". */
function parentsInTree(depth: number): string {
  return `${count(depth, "parent")} in the tree`;
}

/** A tab's notes with these filter-row choices, and the search. */
function notesWithChoices(data: ConversationData, tab: Tab | undefined, choices: FilterRowChoices, notes: Note[] = data.notes): Note[] {
  const words = searchWordsOf(data.searchText ?? "");
  return filterRowNotes(notes, data.categories, tab, choices, data.noteOrder, propertyContextOf(notes, data.now.getTime(), data.recentHours)).filter((note) =>
    matchesSearch(note, words),
  );
}

/** A tab's notes by its own filters alone (the filter row ignored): what its count in the tab strip counts. */
function tabOwnNotes(data: ConversationData, tab: Tab | undefined, notes: Note[] = data.notes): Note[] {
  const context = propertyContextOf(notes, data.now.getTime(), data.recentHours);
  const shown = orderNotes(
    notes.filter((note) => noteMatchesTab(note, tab, context)),
    data.noteOrder,
  );
  const sortCategory = tab?.sortCategoryId === undefined ? undefined : data.categories.find((category) => category.id === tab.sortCategoryId);
  return sortByCategory(shown, sortCategory);
}

/** Why a tab can't be used by voice yet (a whiteboard or a pinned long note), or undefined for a list tab. */
function notAList(tab: Tab | undefined): string | undefined {
  if (tab?.noteId !== undefined) return `Tab ${tab.name} is a pinned long note: voice commands only work on list tabs for now.`;
  if (tab?.layout === "whiteboard") return `Tab ${tab.name} is a whiteboard: voice commands only work on list tabs for now.`;
  return undefined;
}

/*
 * index.ts exports this module, and this module uses index.ts's constants, so they're only read inside
 * functions (at load time they may not be set yet).
 */

/** Lifetime tags the notes list doesn't show as pills (see TagPills). */
function lifetimeNotShown(): number[] {
  return [LIFETIME_ACTIVE, LIFETIME_WAITING, LIFETIME_ARCHIVED, LIFETIME_BIN];
}

/** A note's title as it's spoken: without formatting markers; "A handwritten note"; "Long note: …" for a long note. */
/** Text with each web address in it said as "a link to {domain}" (without "www."), rather than in full. */
function spokenLinks(text: string): string {
  return linkParts(text)
    .map((part) => {
      if (part.href === undefined) return part.text;
      let host: string;
      try {
        host = new URL(part.href).hostname;
      } catch {
        host = part.text.replace(/^(?:https?:\/\/)?/i, "").split(/[/?#:]/)[0] ?? "";
      }
      return `a link to ${host.replace(/^www\./i, "")}`;
    })
    .join("");
}

export function spokenNoteTitle(note: Note): string {
  const title = spokenTitleText(note);
  return isLongForm(note) ? `Long note: ${title}` : capitalised(title);
}

/** A note's title as it's spoken, without "Long note:" (as parents are named: only long notes have children). */
function spokenTitleText(note: Note): string {
  return note.titleImage !== undefined
    ? "a handwritten note"
    : withoutMarkers(note.titleText ?? "")
        .split("\n")
        .map((line) => spokenLinks(line).trim())
        .filter(Boolean)
        .join(". ");
}

/**
 * The tags the notes list shows as pills for a note on a tab, in category order then tag order: not
 * the tags the tab filters on alone in their category, and of Lifetime only New.
 */
export function shownTags(note: Note, tab: Tab | undefined, categories: Category[]): Tag[] {
  const alone = (tab?.categories ?? []).filter((filter) => filter.tagIds.length === 1).map((filter) => filter.tagIds[0]!);
  return categories.flatMap((category) =>
    category.tags.filter((tag) => note.tagIds.includes(tag.id) && !alone.includes(tag.id) && !lifetimeNotShown().includes(tag.id)),
  );
}

/**
 * "Tags in this tab": how many of the tab's notes show each tag (as pills, as when a note is read),
 * the tag on the most notes first; tags on as many notes keep the categories' order.
 */
function tagsInTab(listed: Note[], tab: Tab | undefined, categories: Category[]): string {
  if (listed.length === 0) return "There are no notes in this tab.";
  const counts = new Map<number, { tag: Tag; notes: number }>();
  for (const note of listed) {
    for (const tag of shownTags(note, tab, categories)) {
      const counted = counts.get(tag.id) ?? { tag, notes: 0 };
      counted.notes++;
      counts.set(tag.id, counted);
    }
  }
  const order = categories.flatMap((category) => category.tags.map((tag) => tag.id));
  const sorted = [...counts.values()].sort((a, b) => b.notes - a.notes || order.indexOf(a.tag.id) - order.indexOf(b.tag.id));
  if (sorted.length === 0) return "None of the notes in this tab have tags.";
  return sorted.map(({ tag, notes }) => `${count(notes, "note")} ${notes === 1 ? "has" : "have"} tag '${tag.name}'.`).join(" ");
}

/**
 * A note read out: its title, then the tags it shows on the tab ("Tagged with …"), then, with Show in
 * hierarchy (`tree`), how many children it has, then its due date. `ending`: said last, e.g. "Last child, 1
 * parent in the tree."
 */
export function readNoteAloud(note: Note, tab: Tab | undefined, data: ConversationData, tree?: ConversationTree, ending?: string): string {
  const parts = [sentence(spokenNoteTitle(note))];
  const tags = shownTags(note, tab, data.categories);
  if (tags.length > 0) parts.push(`Tagged with ${tags.map((tag) => tag.name).join(", ")}.`);
  const children = tree?.children(note).length ?? 0;
  if (children > 0) parts.push(`${childCount(children)}.`);
  // Waiting and Archived never show as pills, so they're said here.
  const lifetime = lifetimeOf(note);
  if (lifetime === LIFETIME_WAITING) parts.push("This note is Waiting.");
  else if (lifetime === LIFETIME_ARCHIVED) parts.push("This note is Archived.");
  if (note.dueDateTime) parts.push(`Due ${spokenDueForSpeech(note.dueDateTime, data.now)}.`);
  if (ending) parts.push(sentence(ending));
  return parts.join(" ");
}

/**
 * The current note after the tab's notes have changed (from `previousIds` to `ids`): `noteId` if it's
 * still there, else the next note after it that's still there, else the one before it, else the first.
 * Undefined when the tab has no notes.
 */
export function followCurrentNote(previousIds: number[], ids: number[], noteId: number | undefined): number | undefined {
  if (noteId !== undefined && ids.includes(noteId)) return noteId;
  const at = noteId === undefined ? -1 : previousIds.indexOf(noteId);
  if (at >= 0) {
    const after = previousIds.slice(at + 1).find((id) => ids.includes(id));
    if (after !== undefined) return after;
    const before = previousIds.slice(0, at).reverse().find((id) => ids.includes(id));
    if (before !== undefined) return before;
  }
  return ids[0];
}

// ---- Replies and changes ----------------------------------------------------------

/** A change for the page to save, as the reply says it was. */
export type ConversationChange =
  /**
   * A new note with these tags (and parent), New. `insertAbove`: put it straight above this note in the
   * tab (see `insertedNoteOrder`); `atTop`: at the top of the tab; neither: where new notes go (the
   * bottom). `becomesCurrent`: the tab shows it, so it becomes the current note once it's saved.
   */
  | { kind: "add"; title: string; tagIds: number[]; parentId?: number; insertAbove?: number; atTop?: true; becomesCurrent: boolean }
  /** The note's due date set (or cleared: null). */
  | { kind: "due"; noteId: number; dueDateTime: string | null }
  /** The note's tags (Lifetime left as it is) replaced with these. */
  | { kind: "tags"; noteId: number; tagIds: number[] }
  /** The note's typed title replaced with this. */
  | { kind: "title"; noteId: number; titleText: string }
  /**
   * Typed details given to a regular note, making it a long note (dictated with "Add details"), or a long
   * note's whole typed details with more at the end ("Append to details": see `appendedDetails`).
   */
  | { kind: "details"; noteId: number; detailsText: string }
  | { kind: "lifetime"; noteId: number; to: LifetimeChange }
  /** Every New note made Active, as the Settings "Reset New" button does (the server counts them). */
  | { kind: "reset-new" }
  /** The notes page's search set to this text (on), or turned off (""). */
  | { kind: "search"; text: string }
  /** The filter row's choices for the tab (by its id; undefined for "All") replaced with these. `clearSearch`: the search turned off too. */
  | { kind: "filter"; tabId: number | undefined; choices: FilterRowChoices; clearSearch?: true };

/** What a command comes to: the reply to speak, the place after it, and any change to save. */
export interface ConversationResult {
  reply: string;
  place: ConversationPlace;
  change?: ConversationChange;
  /** "Stop" (and the like): the page stops listening. */
  stop?: true;
  /** "Help … on screen": the reply is shown in the conversation but not spoken. */
  onScreen?: true;
  /** Help, or something not understood, while details are being read: the reply isn't a page of them, but the reading can go on. */
  keepsReading?: true;
  /** "Add details" (or, `append`, "Append to details"): the page starts dictating details for this note (see `dictatedDetails`). */
  dictate?: { noteId: number; append?: true };
}

const HELP_SHORT =
  "You can say: tab and a tab name, current, next, previous, and add note and a title. Say help topics to hear what help there is.";

/** "Help <topic>": the topic's words (normalised) and what's said for them. */
const HELP_TOPICS: [string[], string][] = [
  [["tab", "tabs", "list tabs"], 'Say "list tabs" to hear every tab. Say "tab" and a tab\'s name to make it the current tab, or "current tab" to hear which it is. You can also say "select tab", "go to tab" or "switch to tab".'],
  [["current", "current note", "read", "details", "read details", "continue", "repeat"], 'Say "current", "current note" or "read" to hear the current note: its title, its tags and its due date. For a long note, say "read details" to hear its details, a page at a time: say "continue" for the next page, "repeat" to hear the page just read again, or "back a section" (or "previous section" or "go back") to go back to the section before the one you\'ve just heard.'],
  [["next", "previous", "back", "first", "last", "top", "end", "start", "position", "remaining", "left", "moving"], 'Say "next" or "previous" to move to the next or previous note in the tab and hear it. Say "first" or "last", or "start" or "end", to move to the first or last note; you can say "go to" before them too, as in "go to the end". Say "position" to hear which note you are on, and how many notes the tab has. In a tab shown in hierarchy, say help hierarchy to hear how to move between levels.'],
  [["hierarchy", "down", "up", "parent", "children", "child", "up and next", "list children", "add child", "levels"], 'In a tab shown in hierarchy, "next" and "previous" stay among the notes at the current level, and "first" and "last" go to the first or last of them; "top" and "end" go to the first or last note at the top level. Say "down" (or "children") to go to the current note\'s first child, and "up" (or "parent") to go to its parent. Say "up and next" to go to the note after its parent. Say "list children" to hear the titles of its children, and "add child" and a title to add a note inside it, if it\'s a long note. "Position" says where the current note is in the tree.'],
  [["add", "add note", "insert", "insert note", "adding", "editing", "adding and editing", "title", "change title", "change", "edit", "update", "amend"], 'Say "add note" and a title to add a note at the end of the tab, or "insert note" and a title to put it above the current note. The new note becomes the current note. Say "change title to" and the new title to change the current note\'s title. You can also say "update", "edit" or "amend" instead of "change", and leave out "title" or "to", but not both. Say "add details" to speak details for the current note, making it a long note, or "append to details" to add to the end of a long note\'s details: what you say is added to the line, until you tap New line or say "new line". Say "comma", "full stop", "question mark", "exclamation mark" or "colon" for punctuation ("period" on its own works as "full stop"), and "new line" (or "new paragraph" or "line break") for a new line, and "separator" or "double separator" for a line across. Tap Undo last or say "undo that" to take out the last thing said, and tap Finish or say "finish details" to save them. Say "cancel details" to leave them out.'],
  [["due", "due date", "due dates", "set due date"], 'Say "set due date" and when, for example "set due date tomorrow at 3pm", to set the current note\'s due date. Say "clear due date" to take it off.'],
  [["tag", "tags", "set tag", "categories", "waiting", "archived", "archive", "active", "lifetime", "reset new", "new", "how many notes are new"], 'Say "set tag" and a tag\'s name to tag the current note. Say "list categories" to hear the categories, and "tags in" and a category\'s name to hear its tags. Say "tags in this tab" to hear how many of the tab\'s notes have each tag. Say "set waiting", "set archived" or "set active" to change the current note\'s lifetime. Say "how many notes are new" to hear how many there are, and "reset new" to make every New note Active.'],
  [["filter", "filters", "filter out", "exclude", "clear filters", "reset filters"], 'Say "filter down to" and a tag\'s name to list only the tab\'s notes with that tag, or "filter out" and a tag\'s name to leave out its notes (for single-select categories). Each adds to the filters already set, as the notes page\'s filter row does. Say "clear filters" to remove them all, and any search.'],
  [["search", "searching", "find", "search for", "clear search"], 'Say "search for" or "find" and some words to list only the notes with all of them in their title, or in a long note\'s details, as the notes page\'s search does. You can also say "search for notes containing" or "find notes containing". The search stays on as you change tab. Say "clear search" to turn it off.'],
  [["stop", "bye", "done", "stopping"], 'Say "stop", "bye" or "done" to stop listening.'],
];

/** "Help topics": each topic by a word that finds it. */
const HELP_TOPIC_NAMES = "tabs, current, moving, hierarchy, adding and editing, due dates, tags, filters, search and stopping";

function help(topic: string): string {
  if (topic === "") return HELP_SHORT;
  if (topic === "topics" || topic === "topic") return `Help topics: ${HELP_TOPIC_NAMES}. Say help and a topic, for example help filters. Add on screen to see any help without hearing it.`;
  const found = HELP_TOPICS.find(([words]) => words.includes(topic));
  return found ? found[1] : `There's no help for ${topic}. ${HELP_SHORT}`;
}

/** A category, or a tab, by its name as heard: the whole of `named`, slips allowed (exact matches first). */
function byName<T extends { id: number; name: string }>(named: string, items: T[]): T | undefined {
  if (normaliseSpoken(named) === "") return undefined;
  const { tab, title } = matchSpokenTab(named, items);
  return tab && normaliseSpoken(title) === "" ? tab : undefined;
}

/** The categories as "List categories" names them: "Shared with me" only when something is shared. */
function listedCategories(categories: Category[]): Category[] {
  return categories.filter((category) => category.id !== SHARED_CATEGORY_ID || category.tags.length > 0);
}

/** The tags a heard name could be, each with its category: exact matches if any, else slips. */
function tagsNamed(named: string, categories: Category[]): { tag: Tag; category: Category }[] {
  const all = categories.flatMap((category) => category.tags.map((tag) => ({ tag, category })));
  const said = normaliseSpoken(named);
  if (said === "") return [];
  const exact = all.filter(({ tag }) => normaliseSpoken(tag.name) === said);
  if (exact.length > 0) return exact;
  return all.filter(({ tag }) => byName(named, [tag]) !== undefined);
}

/** A Lifetime tag's name by its id. */
function lifetimeName(id: number): LifetimeChange | "New" | undefined {
  return ({ [LIFETIME_NEW]: "New", [LIFETIME_ACTIVE]: "Active", [LIFETIME_WAITING]: "Waiting", [LIFETIME_ARCHIVED]: "Archived", [LIFETIME_BIN]: "Bin" } as Record<number, LifetimeChange | "New">)[id];
}

/** Why a note can't be changed this way, or undefined if it can (`what`: the kind of change). */
function cantChange(note: Note, what: "lifetime" | "tags" | "due" | "title" | "details"): string | undefined {
  // "tags": the user's own tags, which they can put on any note shared with them (the owner's never change).
  if (!note.shared || what === "tags") return undefined;
  if (note.shared.permission === "read") return `You can't change this note: it's in ${note.shared.ownerName}'s notebook.`;
  if (what === "due") return `Only ${note.shared.ownerName} can change the due dates of their notes.`;
  return undefined;
}

/**
 * After a change to the current note: if the tab no longer shows it, what's added to the reply and the
 * new current note (the next one in the list, else the previous one).
 */
function afterChange(data: ConversationData, tab: Tab | undefined, before: Note, after: Note, place: ConversationPlace): { more: string; place: ConversationPlace } {
  const listed = conversationTabOrder(data, tab);
  const changed = data.notes.map((note) => (note.id === after.id ? after : note));
  const nowListed = conversationTabOrder(data, tab, changed);
  if (nowListed.some((note) => note.id === after.id)) return { more: "", place };
  const ids = nowListed.map((note) => note.id);
  const next = followCurrentNote(listed.map((note) => note.id), ids, before.id);
  const nextNote = nowListed.find((note) => note.id === next);
  return {
    more: nextNote
      ? ` The current note moved out of this tab. The new current note has title ${sentence(spokenNoteTitle(nextNote))}`
      : " The current note moved out of this tab. There are no notes left in this tab.",
    place: { tabId: place.tabId, noteId: nextNote?.id },
  };
}

/**
 * The parent a voice-added note gets with Show in hierarchy, to go beside note `beside`: the same parent,
 * if it's in the notebook the note goes into (none, if `beside` is at the top level); otherwise as
 * `parentForAdded`.
 */
function parentForAddedBeside(data: ConversationData, tab: Tab | undefined, ownerId: number | undefined, beside: Note): number | undefined {
  if (beside.parentId === undefined) return undefined;
  const parent = data.notes.find((note) => note.id === beside.parentId);
  if (parent !== undefined && isLongForm(parent) && parent.shared?.ownerId === ownerId) return parent.id;
  return parentForAdded(data, tab, ownerId);
}

/** The parent a voice-added note gets on a tab: its first parent note that's a long note in the notebook the note goes into. */
function parentForAdded(data: ConversationData, tab: Tab | undefined, ownerId: number | undefined): number | undefined {
  return tab?.parents?.find((id) => {
    const parent = data.notes.find((note) => note.id === id);
    return parent !== undefined && isLongForm(parent) && parent.shared?.ownerId === ownerId;
  });
}

/**
 * Works out the reply to what was heard, the place after it, and any change to save. `place` is the
 * current tab and note (the note one of the tab's, or undefined only when it has none).
 */
export function conversationReply(heard: string, data: ConversationData, given: ConversationPlace): ConversationResult {
  const command = readConversationCommand(heard);
  // A reading of the details goes on with "Continue" (or "Read more"), also after help or something not understood.
  const detailsRead = given.detailsRead;
  const place: ConversationPlace = { tabId: given.tabId, noteId: given.noteId };
  const tab = place.tabId === undefined ? undefined : data.tabs.find((t) => t.id === place.tabId);
  const same = (reply: string): ConversationResult => ({ reply, place });
  /** As `same`, but keeping the place in the details being read, if any. */
  const aside = (reply: string): ConversationResult => (detailsRead === undefined ? same(reply) : { reply, place: given, keepsReading: true });

  switch (command.command) {
    case "unknown":
      return aside(`Sorry, I didn't understand '${command.heard}'. Say help to hear the commands.`);
    case "stop":
      return { reply: "Bye.", place, stop: true };
    case "help":
      return { ...aside(help(command.topic)), ...(command.onScreen && { onScreen: true as const }) };
    case "list-tabs": {
      const names = [ALL_TAB_NAME, ...data.tabs.filter((t) => !isMenuTab(t)).map((t) => t.name)];
      return same(`${count(names.length, "tab")}: ${names.join(", ")}.`);
    }
    case "tab": {
      const target = emailTabTarget(command.named, data.tabs.filter((t) => !isMenuTab(t)));
      if (target === undefined) return same(`No tab ${command.named} found.`);
      const chosen = target === "all" ? undefined : target;
      const why = notAList(chosen);
      if (why) return same(why);
      const listed = conversationTabOrder(data, chosen);
      const noteId = chosen?.id === tab?.id && listed.some((note) => note.id === place.noteId) ? place.noteId : listed[0]?.id;
      return { reply: `Current tab is now ${tabName(chosen)}, ${howMany(data, chosen)}.`, place: { tabId: chosen?.id, noteId } };
    }
    case "current-tab":
      return same(`You are currently on tab ${tabName(tab)}, ${howMany(data, tab)}.`);
    case "reset-new":
      // The reply is said again with the server's count once it's done.
      return { reply: resetNewSpoken(resettableNew(data).length), place, change: { kind: "reset-new" } };
    case "count-new": {
      // The notes "Reset new" would change, and how many of them this tab lists.
      const all = resettableNew(data);
      if (all.length === 0) return same("No notes are New.");
      const total = all.length === 1 ? "1 note is New" : `${all.length} notes are New`;
      if (tab === undefined || notAList(tab)) return same(`${total}.`);
      const here = conversationTabNotes(data, tab).filter((note) => lifetimeOf(note) === LIFETIME_NEW).length;
      if (all.length === 1) return same(`${total}, ${here === 0 ? "not " : ""}in tab ${tab.name}.`);
      return same(`${total}, ${here === 0 ? "none" : here === all.length ? "all" : here} of them in tab ${tab.name}.`);
    }
    case "list-categories": {
      const categories = listedCategories(data.categories);
      return same(`${count(categories.length, "category").replace(/ys$/, "ies")}: ${categories.map((c) => c.name).join(", ")}.`);
    }
    case "tags-in": {
      const categories = listedCategories(data.categories);
      // "Tags in category Work": "category" may also start the name ("Tags in Category ideas").
      const withoutWord = command.named.replace(/^\s*category\b[\s,:;.]*/i, "");
      const category = (withoutWord !== command.named ? byName(withoutWord, categories) : undefined) ?? byName(command.named, categories);
      if (!category) return same(`Category ${withoutWord || command.named} not found.`);
      if (category.tags.length === 0) return same(`Category ${category.name} has no tags.`);
      return same(`Category ${category.name} contains tags ${category.tags.map((t) => t.name).join(", ")}.`);
    }
  }

  // The commands below are about the tab's notes.
  const why = notAList(tab);
  if (why) return same(why);
  const listed = conversationTabOrder(data, tab);
  const index = listed.findIndex((note) => note.id === place.noteId);
  const current = listed[index];
  const tree = conversationTree(data, tab, listed);

  if (command.command === "add" || command.command === "insert") {
    if (command.title === "") return same(`Say the note's title after "${command.command} note".`);
    // The tab's tags, as for text messages: the first ticked tag of each category (not Lifetime: new notes
    // are New). A tab of tags shared with me adds to their owner's notebook, which needs one shared tag; the
    // tab's own tags go on it too (mine, in my notebook).
    const shared = tab?.categories.find((filter) => filter.categoryId === SHARED_CATEGORY_ID && filter.tagIds.length > 0);
    if (shared && shared.tagIds.length > 1) {
      return same(`The tab ${tab!.name} has several tags shared with you, so voice commands can't choose one. Add it in the app.`);
    }
    const ownTagIds = (tab?.categories ?? [])
      .filter((filter) => filter.categoryId !== LIFETIME_CATEGORY_ID && filter.categoryId !== SHARED_CATEGORY_ID)
      .flatMap((filter) => filter.tagIds.slice(0, 1));
    const tagIds = shared ? [...shared.tagIds, ...ownTagIds] : ownTagIds;
    const ownerId = shared
      ? data.categories.find((category) => category.id === SHARED_CATEGORY_ID)?.tags.find((tag) => tag.id === shared.tagIds[0])?.ownerId
      : undefined;
    // With Show in hierarchy, beside the current note: inside the same note (if it's in the same notebook).
    const parentId = tree && current ? parentForAddedBeside(data, tab, ownerId, current) : parentForAdded(data, tab, ownerId);
    const atLevel = tree !== undefined && current !== undefined && parentId === current.parentId;
    const title = command.title.slice(0, TITLE_MAX_LENGTH).trim();
    const now = data.now.toISOString();
    const added: Note = {
      id: -1,
      titleText: title,
      tagIds: [...tagIds, LIFETIME_NEW],
      createdDateTime: now,
      lastModifiedDateTime: now,
      tagsChangedDateTime: now,
      ...(parentId !== undefined && { parentId }),
    };
    const shows = conversationTabNotes(data, tab, [...data.notes, added]).some((note) => note.id === added.id);
    const change: ConversationChange = { kind: "add", title, tagIds, ...(parentId !== undefined && { parentId }), becomesCurrent: shows };
    if (command.command === "insert" && shows) {
      if (current) change.insertAbove = current.id;
      else change.atTop = true;
    }
    const reply = !shows
      ? `Added a note with title ${title}, but it doesn't show in this tab.`
      : command.command === "insert"
        ? `Inserted a note with title ${sentence(title)} This is now the current note.`
        : `Added a note to the end of ${atLevel ? "this level" : "this tab"} with title ${sentence(title)} This is now the current note.`;
    return { reply, place, change };
  }

  if (command.command === "tags-in-tab") return same(tagsInTab(listed, tab, data.categories));
  if (command.command === "clear-filters" || command.command === "filter") return filterChange(command, data, tab, listed, place);
  if (command.command === "search" || command.command === "clear-search") return searchChange(command, data, tab, listed, place);

  if (!current) return same("There are no notes in this tab.");

  switch (command.command) {
    case "current":
      return same(readNoteAloud(current, tab, data, tree));
    case "repeat":
      // While reading details: the page just read, again. The reading then goes on from after it.
      if (detailsRead !== undefined && given.detailsFrom !== undefined) return readDetails(current, given.detailsFrom, place);
      if (detailsRead !== undefined) return { reply: 'Say "continue" to read on from here.', place: { ...place, detailsRead } };
      return same(readNoteAloud(current, tab, data, tree));
    case "add-details": {
      const refused = cantChange(current, "details");
      if (refused) return same(refused);
      if (current.detailsText !== undefined) return same('The current note is already a long note. Say "append to details" to add to its details.');
      if (current.detailsImage !== undefined) return same("The current note's details are handwritten, so they can't be added to by voice.");
      if (current.titleImage !== undefined) return same("The current note's title is handwritten, so details can't be added to it by voice.");
      return { reply: "Say the details. Tap Finish when you're done.", place, dictate: { noteId: current.id } };
    }
    case "append-details": {
      const refused = cantChange(current, "details");
      if (refused) return same(refused);
      if (current.detailsImage !== undefined) return same("The current note's details are handwritten, so they can't be added to by voice.");
      if (current.detailsText === undefined) return same('The current note isn\'t a long note. Say "add details" to give it details.');
      return { reply: "Say what to add to the end of the details. Tap Finish when you're done.", place, dictate: { noteId: current.id, append: true } };
    }
    case "details":
      return readDetails(current, command.more && detailsRead !== undefined ? detailsRead : 0, place);
    case "back-section":
      if (detailsRead === undefined) return same("Going back only works while reading a long note's details.");
      return backASection(current, detailsRead, given.detailsFrom !== undefined, place);
    case "continue":
      if (detailsRead === undefined) return same("There's nothing more to read.");
      return readDetails(current, detailsRead, place);
    case "next":
    case "previous":
    case "first":
    case "last":
    case "position":
    case "down":
    case "up":
    case "up-next":
    case "list-children":
      return tree ? moveInTree(command, data, tab, tree, current, place) : moveInList(command, data, tab, listed, index, place);
    case "add-child":
      return addChild(command.title, data, tab, current, place);
    case "due": {
      const refused = cantChange(current, "due");
      if (refused) return same(refused);
      if (command.when === "") return same('Say when it\'s due after "set due date", for example "set due date tomorrow at 3pm".');
      const due = readSpokenDue(command.when, data.now);
      if (!due.ok && due.reason === "unclear") return same(`Not set: I couldn't understand "${command.when}" as a date and time.`);
      if (!due.ok) return same(`Not set: ${spokenDueForSpeech(due.dueDateTime, data.now)} has already passed.`);
      const after = afterChange(data, tab, current, { ...current, dueDateTime: due.dueDateTime }, place);
      return {
        reply: `Due date for this note set to ${spokenDueForSpeech(due.dueDateTime, data.now)}.${after.more}`,
        place: after.place,
        change: { kind: "due", noteId: current.id, dueDateTime: due.dueDateTime },
      };
    }
    case "clear-due": {
      const refused = cantChange(current, "due");
      if (refused) return same(refused);
      if (!current.dueDateTime) return same("The current note has no due date.");
      const { dueDateTime: _cleared, ...without } = current;
      const after = afterChange(data, tab, current, without, place);
      return { reply: `Due date for this note cleared.${after.more}`, place: after.place, change: { kind: "due", noteId: current.id, dueDateTime: null } };
    }
    case "lifetime":
      return lifetimeChange(data, tab, current, command.to, place);
    case "title": {
      if (command.title === "") return same('Say the new title after "change title to".');
      const refused = cantChange(current, "title");
      if (refused) return same(refused);
      if (current.titleImage !== undefined) return same("The current note's title is handwritten, so it can't be changed by voice.");
      const titleText = command.title.slice(0, TITLE_MAX_LENGTH).trim();
      if (titleText === current.titleText) return same(`The current note already has title ${sentence(titleText)}`);
      const after = afterChange(data, tab, current, { ...current, titleText }, place);
      return {
        reply: `The current note's title is now ${sentence(titleText)}${after.more}`,
        place: after.place,
        change: { kind: "title", noteId: current.id, titleText },
      };
    }
    case "set-tag": {
      const found = tagsNamed(command.named, data.categories);
      if (found.length === 0) return same(`Tag ${command.named} not found.`);
      const categoryNames = [...new Set(found.map(({ category }) => category.name))];
      if (categoryNames.length > 1) return same(`Tag ${found[0]!.tag.name} is ambiguous between ${andList(categoryNames)}.`);
      const { tag, category } = found[0]!;
      if (category.id === LIFETIME_CATEGORY_ID) {
        const to = lifetimeName(tag.id);
        if (to === "Active" || to === "Waiting" || to === "Archived") return lifetimeChange(data, tab, current, to, place);
        return same(`The ${tag.name} tag can't be set by voice.`);
      }
      if (category.id === SHARED_CATEGORY_ID) return same("Tags shared with you can't be set by voice.");
      const refused = cantChange(current, "tags");
      if (refused) return same(refused);
      if (current.tagIds.includes(tag.id)) return same(`The current note is already tagged with ${tag.name}.`);
      const removed = category.multiSelect ? [] : category.tags.filter((other) => current.tagIds.includes(other.id));
      const tagIds = [...current.tagIds.filter((id) => !removed.some((other) => other.id === id)), tag.id];
      const after = afterChange(data, tab, current, { ...current, tagIds }, place);
      const removedText = removed.map((other) => ` Tag ${other.name} was removed.`).join("");
      return {
        reply: `The current note is now tagged with ${tag.name}.${removedText}${after.more}`,
        place: after.place,
        change: { kind: "tags", noteId: current.id, tagIds: tagIds.filter((id) => id !== lifetimeOf(current)) },
      };
    }
  }
  return same(`Sorry, I didn't understand '${heard.trim()}'. Say help to hear the commands.`);
}

/** The commands that move through the tab's notes (or say where the current note is). */
type MoveCommand = Extract<ConversationCommand, { command: "next" | "previous" | "first" | "last" | "position" | "down" | "up" | "up-next" | "list-children" }>;

/** The moving commands without Show in hierarchy: the notes are a flat list. */
function moveInList(command: MoveCommand, data: ConversationData, tab: Tab | undefined, listed: Note[], index: number, place: ConversationPlace): ConversationResult {
  const same = (reply: string): ConversationResult => ({ reply, place });
  const go = (note: Note): ConversationResult => ({ reply: readNoteAloud(note, tab, data), place: { tabId: place.tabId, noteId: note.id } });
  switch (command.command) {
    case "next": {
      const next = listed[index + 1];
      return next ? go(next) : same("There are no further notes.");
    }
    case "previous": {
      const previous = listed[index - 1];
      return previous ? go(previous) : same("There are no earlier notes.");
    }
    case "first":
      return { reply: `Moved to the start of ${count(listed.length, "note")} in this tab.`, place: { tabId: place.tabId, noteId: listed[0]!.id } };
    case "last":
      return { reply: `Moved to the end of ${count(listed.length, "note")} in this tab.`, place: { tabId: place.tabId, noteId: listed[listed.length - 1]!.id } };
    case "position":
      return same(`You are on ${index + 1} of ${count(listed.length, "note")} in tab ${tabName(tab)}.`);
    default:
      return same(`Tab ${tabName(tab)} isn't shown in hierarchy. Turn on Show in hierarchy in its settings to move between levels.`);
  }
}

/**
 * The moving commands with Show in hierarchy: "Next" and "Previous" (and "First" and "Last") stay at the
 * current note's level, "Down" and "Up" change level. A move onto the first or last note inside a note
 * says so at the end, with how many levels are above it.
 */
function moveInTree(command: MoveCommand, data: ConversationData, tab: Tab | undefined, tree: ConversationTree, current: Note, place: ConversationPlace): ConversationResult {
  const same = (reply: string): ConversationResult => ({ reply, place });
  const go = (note: Note, ending?: string): ConversationResult => ({ reply: readNoteAloud(note, tab, data, tree, ending), place: { tabId: place.tabId, noteId: note.id } });
  const indexIn = (notes: Note[], note: Note) => notes.findIndex((other) => other.id === note.id);
  const name = (note: Note) => sentence(spokenTitleText(note));
  /** "Last child, 1 parent in the tree": said after a move onto the first or last note inside a note. */
  const atEdge = (note: Note, edge: "First" | "Last"): string | undefined => {
    const depth = tree.depth(note);
    return depth > 0 ? `${edge} child, ${parentsInTree(depth)}` : undefined;
  };
  const parent = tree.parent(current);
  const level = tree.children(parent);
  const at = indexIn(level, current);
  switch (command.command) {
    case "next": {
      const next = level[at + 1];
      if (!next) return same(parent ? `There are no more notes at this level. Say up to go to ${name(parent)}` : "There are no further notes.");
      return go(next, at + 1 === level.length - 1 ? atEdge(next, "Last") : undefined);
    }
    case "previous": {
      const previous = level[at - 1];
      if (!previous) return same(parent ? `There are no earlier notes at this level. Say up to go to ${name(parent)}` : "There are no earlier notes.");
      return go(previous, at - 1 === 0 ? atEdge(previous, "First") : undefined);
    }
    case "first":
    case "last": {
      const first = command.command === "first";
      if (command.top || !parent) {
        const top = tree.children(undefined);
        const note = first ? top[0]! : top[top.length - 1]!;
        return { reply: `Moved to the ${first ? "start" : "end"} of ${count(top.length, "note")} at the top level.`, place: { tabId: place.tabId, noteId: note.id } };
      }
      const note = first ? level[0]! : level[level.length - 1]!;
      const which = level.length === 1 ? "only child" : `${first ? "first" : "last"} of ${childCount(level.length)}`;
      return { reply: `Moved to the ${which} of ${spokenTitleText(parent)}.`, place: { tabId: place.tabId, noteId: note.id } };
    }
    case "position": {
      if (!parent) return same(`You are on ${at + 1} of ${count(level.length, "note")} at the top level of tab ${tabName(tab)}.`);
      const path: string[] = [];
      for (let above: Note | undefined = parent; above; above = tree.parent(above)) path.push(`inside ${spokenTitleText(above)}`);
      return same(`You are on ${at + 1} of ${childCount(level.length)} ${path.join(", ")}, in tab ${tabName(tab)}.`);
    }
    case "down": {
      const children = tree.children(current);
      const child = children[0];
      if (!child) return same("This note has no children.");
      return go(child, `${children.length === 1 ? "Only child" : `First of ${childCount(children.length)}`}, ${parentsInTree(tree.depth(child))}`);
    }
    case "up":
      return parent ? go(parent) : same("This note is at the top level.");
    case "up-next": {
      if (!parent) return same("This note is at the top level.");
      const parentLevel = tree.children(tree.parent(parent));
      const from = indexIn(parentLevel, parent);
      const next = parentLevel[from + 1];
      if (!next) return same(`There are no more notes after ${name(parent)}`);
      return go(next, from + 1 === parentLevel.length - 1 ? atEdge(next, "Last") : undefined);
    }
    case "list-children": {
      const children = tree.children(current);
      if (children.length === 0) return same("This note has no children.");
      return same(`${childCount(children.length)}: ${children.map((child) => sentence(spokenNoteTitle(child))).join(" ")}`);
    }
  }
}

/**
 * "Add child": a new note inside the current note (a long note in my own notebook), with the tab's tags
 * as for "Add note". It goes where new notes go, so it's the last of the notes inside it.
 */
function addChild(heardTitle: string, data: ConversationData, tab: Tab | undefined, current: Note, place: ConversationPlace): ConversationResult {
  const same = (reply: string): ConversationResult => ({ reply, place });
  if (heardTitle === "") return same('Say the new note\'s title after "add child".');
  if (current.shared) return same(`You can't add a note inside this note: it's in ${current.shared.ownerName}'s notebook.`);
  if (!isLongForm(current)) return same("Only long notes can have notes inside them, and the current note isn't a long note.");
  const tagIds = (tab?.categories ?? [])
    .filter((filter) => filter.categoryId !== LIFETIME_CATEGORY_ID && filter.categoryId !== SHARED_CATEGORY_ID)
    .flatMap((filter) => filter.tagIds.slice(0, 1));
  const title = heardTitle.slice(0, TITLE_MAX_LENGTH).trim();
  const now = data.now.toISOString();
  const added: Note = {
    id: -1,
    titleText: title,
    tagIds: [...tagIds, LIFETIME_NEW],
    createdDateTime: now,
    lastModifiedDateTime: now,
    tagsChangedDateTime: now,
    parentId: current.id,
  };
  const shows = conversationTabNotes(data, tab, [...data.notes, added]).some((note) => note.id === added.id);
  const parentName = spokenTitleText(current);
  return {
    reply: shows
      ? `Added a child note to ${parentName} with title ${sentence(title)} This is now the current note.`
      : `Added a child note to ${parentName} with title ${title}, but it doesn't show in this tab.`,
    place,
    change: { kind: "add", title, tagIds, parentId: current.id, becomesCurrent: shows },
  };
}

/** Said when a tap stops the speaking part-way through a page of a long note's details. */
export const DETAILS_PAUSED = "Paused. For more, say Continue or Repeat.";

/** About how many words of a long note's details are read before "Say Continue for more". */
const DETAILS_PAGE_WORDS = 100;

/** A long note's typed details as they're read: each line with text, without formatting markers, links said as their domain. */
/**
 * A line of the details to say; `sectionEnd` when a separator ("---" or "===") follows it; `gapBefore`
 * when blank lines come before it (a longer pause).
 */
interface DetailsLine {
  text: string;
  sectionEnd: boolean;
  gapBefore?: true;
}

function detailsLines(note: Note): DetailsLine[] {
  const lines: DetailsLine[] = [];
  let blank = false;
  const detailsText = note.detailsText ?? "";
  // In an inserted template, its marker lines are said as "Template {name}" and "End Template", and the "~" ending
  // each line's template text isn't said (see Specs/templates.md).
  const blocks = templateBlocks(detailsText);
  const spokenLines = detailsText.split("\n").map((raw, index) => {
    const block = blocks.find((each) => each.startLine <= index && index <= each.endLine);
    if (!block) return raw;
    if (index === block.startLine) return `Template ${block.name}`;
    if (index === block.endLine) return "End Template";
    return raw.replace("~", "");
  });
  for (const raw of spokenLines) {
    // A pasted image is said as "Image".
    if (imageLineOf(raw)) {
      lines.push({ text: "Image", sectionEnd: false, ...(blank && lines.length > 0 && { gapBefore: true as const }) });
      blank = false;
      continue;
    }
    if (separatorOf(raw)) {
      if (lines.length > 0) lines[lines.length - 1]!.sectionEnd = true;
      blank = false;
      continue;
    }
    // A bullet ("- ", "* ", "• ") at the start of a line isn't said.
    const text = spokenLinks(withoutMarkers(raw, true)).trim().replace(/^[-*•]\s+/u, "");
    if (/[\p{L}\p{N}]/u.test(text)) {
      lines.push({ text, sectionEnd: false, ...(blank && lines.length > 0 && { gapBefore: true as const }) });
      blank = false;
    } else if (raw.trim() === "") blank = true;
  }
  return lines;
}

/**
 * "Read details" (from line `from`): a page of the current note's details, each line its own sentence so
 * it's followed by a pause. A page ends at the end of a line, once it has about DETAILS_PAGE_WORDS words;
 * then "Passed {n} of {total} lines. Say Continue for more." A separator line ends a page too, with
 * "End of section." before that (a separator after the last line, or with no line before it, is passed over).
 */
function readDetails(note: Note, from: number, place: ConversationPlace): ConversationResult {
  if (note.detailsImage !== undefined) return { reply: "The details of this note are handwritten, so they can't be read out.", place };
  if (note.detailsText === undefined) return { reply: "The current note isn't a long note, so it has no details.", place };
  const lines = detailsLines(note);
  if (lines.length === 0) return { reply: "This note has no details.", place };
  if (from >= lines.length) return { reply: "There's nothing more to read.", place };
  let end = from;
  let words = 0;
  while (end < lines.length && (end === from || words + wordCount(lines[end]!.text) <= DETAILS_PAGE_WORDS)) {
    words += wordCount(lines[end]!.text);
    end++;
    if (lines[end - 1]!.sectionEnd) break;
  }
  // At the end, the reading stays under way (with nothing left), so "Back a section" still works.
  // Each line on a line of its own in the conversation too (spoken, a pause), and a blank line where the
  // details have one (spoken, a longer pause: see the page's `speak`).
  const page = lines
    .slice(from, end)
    .map((line, index) => `${index > 0 && line.gapBefore ? "\n" : ""}${sentence(line.text)}`)
    .join("\n");
  if (end === lines.length) return { reply: page, place: { ...place, detailsRead: end, detailsFrom: from } };
  const sectionEnd = lines[end - 1]!.sectionEnd ? "\nEnd of section." : "";
  return {
    reply: `${page}${sectionEnd}\nPassed ${end} of ${lines.length} lines. Say Continue for more.`,
    place: { ...place, detailsRead: end, detailsFrom: from },
  };
}

/**
 * "Back a section": the reading goes back to the start of the section before the one last heard, all or
 * part of it (sections are split by separators), or to the start of the note. `heard`: a page has been
 * read since last going back; if not, the reading is at the start of a section, and goes to the one before.
 */
function backASection(note: Note, detailsRead: number, heard: boolean, place: ConversationPlace): ConversationResult {
  const lines = detailsLines(note);
  /** The first line of the section that line `at` is in. */
  const sectionStart = (at: number): number => {
    let start = at;
    while (start > 0 && !lines[start - 1]!.sectionEnd) start--;
    return start;
  };
  const read = Math.min(detailsRead, lines.length);
  const start = sectionStart((heard ? sectionStart(read - 1) : read) - 1);
  if (start <= 0) return { reply: "Now at the start of the note.", place: { ...place, detailsRead: 0 } };
  const words = lines[start]!.text.split(/\s+/).filter(Boolean);
  const opening = words.slice(0, 20).join(" ");
  return { reply: `Now at the start of the section starting ${sentence(opening)}`, place: { ...place, detailsRead: start } };
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** The New notes "Reset New" changes: the user's own, and those shared with them that they may edit. */
function resettableNew(data: ConversationData): Note[] {
  return data.notes.filter((note) => lifetimeOf(note) === LIFETIME_NEW && note.shared?.permission !== "read");
}

/** What "Reset New" says it did, as Alexa does. */
export function resetNewSpoken(count: number): string {
  return count === 0 ? "There were no New notes." : `${count === 1 ? "1 note" : `${count} notes`} made Active.`;
}

/** How many notes a tab has: "which has 5 notes", or "filtered to 2 from a total of 5 notes" while its filter row filters. */
function howMany(data: ConversationData, tab: Tab | undefined): string {
  const listed = conversationTabNotes(data, tab).length;
  const choices = data.filterChoices?.(tab?.id);
  if ((choices && filterRowFiltering(choices)) || searchWordsOf(data.searchText ?? "").length > 0) return `filtered to ${listed} from a total of ${count(tabOwnNotes(data, tab).length, "note")}`;
  return `which has ${count(listed, "note")}`;
}

/**
 * "Clear filters", "Filter out {tag}" and "Filter down to {tag}": the filter row's new choices for the tab,
 * as the notes page's row would hold them, and how many notes it then lists. Filtering out a tag ticks
 * every other tag of its category, and "(None)": only for single-select categories, where that leaves out
 * exactly the notes with the tag. Filtering down to a tag ticks it too (so with others ticked in its
 * category, a note can have any of them); if it's already ticked with others, it's left ticked alone.
 */
function filterChange(
  command: { command: "clear-filters" } | { command: "filter"; out: boolean; named: string },
  data: ConversationData,
  tab: Tab | undefined,
  listed: Note[],
  place: ConversationPlace,
): ConversationResult {
  const same = (reply: string): ConversationResult => ({ reply, place });
  const choices = data.filterChoices?.(tab?.id);
  if (!choices) return same("Filters can't be used here.");
  const name = tabName(tab);
  let next: FilterRowChoices;
  // "Clear filters" turns off the search too.
  const clearSearch = command.command === "clear-filters" && searchWordsOf(data.searchText ?? "").length > 0;
  if (command.command === "clear-filters") {
    if (!filterRowFiltering(choices) && !clearSearch) return same(`Tab ${name} has no filters. It has ${count(listed.length, "note")}.`);
    next = {};
  } else {
    const words = command.out ? "filter out" : "filter down to";
    if (normaliseSpoken(command.named) === "") return same(`Say a tag's name after "${words}".`);
    const found = tagsNamed(command.named, data.categories);
    if (found.length === 0) return same(`Tag ${command.named} not found.`);
    const categoryNames = [...new Set(found.map(({ category }) => category.name))];
    if (categoryNames.length > 1) return same(`Tag ${found[0]!.tag.name} is ambiguous between ${andList(categoryNames)}.`);
    const { tag, category } = found[0]!;
    const row = filterRowCategories(data.categories, tab).find((other) => other.id === category.id);
    if (!row) return same(`Tab ${name} already filters on ${category.name}, so its tags can't filter it further.`);
    const leftOut = `Tab ${name} already leaves out notes with tag ${tag.name}.`;
    if (!row.tags.some((other) => other.id === tag.id)) return same(leftOut);
    const ticked = choices[category.id] ?? [];
    let tags: number[];
    if (command.out) {
      if (category.multiSelect) return same(`Filter out is not supported for category ${category.name}.`);
      if (ticked.length === 0) {
        // Bin notes are hidden anyway, unless Bin is ticked.
        if (tag.id === LIFETIME_BIN) return same(leftOut);
        tags = [...row.tags.filter((other) => other.id !== tag.id && other.id !== LIFETIME_BIN).map((other) => other.id), ...(category.system ? [] : [FILTER_ROW_NONE_ID])];
      } else {
        if (!ticked.includes(tag.id)) return same(leftOut);
        tags = ticked.filter((id) => id !== tag.id);
        if (tags.length === 0) return same(`Tab ${name} is filtered to ${tag.name} only, so filtering it out would leave no notes.`);
      }
    } else {
      if (ticked.length === 1 && ticked[0] === tag.id) return same(`Tab ${name} is already filtered to ${tag.name}.`);
      tags = ticked.includes(tag.id) ? [tag.id] : [...ticked, tag.id];
    }
    next = { ...choices, [category.id]: tags };
  }

  const after = notesWithChoices(clearSearch ? { ...data, searchText: "" } : data, tab, next);
  const ids = after.map((note) => note.id);
  const noteId = followCurrentNote(
    listed.map((note) => note.id),
    ids,
    place.noteId,
  );
  let reply =
    command.command === "clear-filters"
      ? `${clearSearch ? "Filters and search cleared" : "Filters cleared"}. Tab ${name} has ${count(after.length, "note")}.`
      : `Tab ${name} now filtered to ${after.length} from a total of ${count(tabOwnNotes(data, tab).length, "note")}.`;
  if (place.noteId !== undefined && !ids.includes(place.noteId)) {
    const nextNote = after.find((note) => note.id === noteId);
    reply += nextNote
      ? ` The current note was filtered out. The new current note has title ${sentence(spokenNoteTitle(nextNote))}`
      : " The current note was filtered out. No notes are left.";
  }
  return { reply, place: { tabId: place.tabId, noteId }, change: { kind: "filter", tabId: tab?.id, choices: next, ...(clearSearch && { clearSearch: true as const }) } };
}

/**
 * "Search for {words}" and "Clear search": the notes page's search, as if the words were typed in its
 * box (or it was closed). It narrows the tab's notes, on top of its filters, on every tab until cleared.
 */
function searchChange(
  command: { command: "search"; words: string } | { command: "clear-search" },
  data: ConversationData,
  tab: Tab | undefined,
  listed: Note[],
  place: ConversationPlace,
): ConversationResult {
  const name = tabName(tab);
  const text = command.command === "search" ? command.words.trim() : "";
  if (command.command === "search" && searchWordsOf(text).length === 0) return { reply: 'Say the words to search for after "search for".', place };
  if (command.command === "clear-search" && searchWordsOf(data.searchText ?? "").length === 0) return { reply: "There's no search to clear.", place };
  const searched = { ...data, searchText: text };
  const after = conversationTabNotes(searched, tab);
  const ids = after.map((note) => note.id);
  const noteId = followCurrentNote(
    listed.map((note) => note.id),
    ids,
    place.noteId,
  );
  let reply =
    command.command === "search"
      ? `Searching for ${text}. Tab ${name} now ${howMany(searched, tab).replace(/^which has/, "has")}.`
      : `Search cleared. Tab ${name} now ${howMany(searched, tab).replace(/^which has/, "has")}.`;
  if (place.noteId !== undefined && !ids.includes(place.noteId)) {
    const nextNote = after.find((note) => note.id === noteId);
    reply += nextNote
      ? ` The current note isn't found by the search. The new current note has title ${sentence(spokenNoteTitle(nextNote))}`
      : " No notes are found.";
  }
  return { reply, place: { tabId: place.tabId, noteId }, change: { kind: "search", text } };
}

function lifetimeChange(data: ConversationData, tab: Tab | undefined, current: Note, to: "Waiting" | "Archived" | "Active", place: ConversationPlace): ConversationResult {
  const refused = cantChange(current, "lifetime");
  if (refused) return { reply: refused, place };
  const id = { Waiting: LIFETIME_WAITING, Archived: LIFETIME_ARCHIVED, Active: LIFETIME_ACTIVE }[to];
  if (lifetimeOf(current) === id) return { reply: `The current note is already ${to}.`, place };
  const tagIds = [...current.tagIds.filter((tagId) => !isLifetimeTag(tagId)), id];
  const after = afterChange(data, tab, current, { ...current, tagIds }, place);
  return { reply: `The current note is now ${to}.${after.more}`, place: after.place, change: { kind: "lifetime", noteId: current.id, to } };
}

/**
 * The shared order once a voice-added note (`added`, as saved) is put straight above note `aboveId` in
 * the tab, or at its top (`aboveId` undefined). On a tab sorted by a category it goes as near there as
 * its own group allows. Every note is then in the order, as when a note is moved on the notes page.
 */
export function insertedNoteOrder(data: ConversationData, tab: Tab | undefined, added: Note, aboveId: number | undefined): number[] {
  const notes = data.notes.some((note) => note.id === added.id) ? data.notes : [...data.notes, added];
  const full = orderNotes(notes, data.noteOrder)
    .map((note) => note.id)
    .filter((id) => id !== added.id);
  const listed = conversationTabNotes({ ...data, notes }, tab).filter((note) => note.id !== added.id);
  const wanted = aboveId === undefined ? 0 : Math.max(0, listed.findIndex((note) => note.id === aboveId));
  const sortCategory = tab?.sortCategoryId === undefined ? undefined : data.categories.find((category) => category.id === tab.sortCategoryId);
  let target = wanted;
  if (sortCategory) {
    const group = sortGroupOf(added, sortCategory);
    const groups = listed.map((note) => sortGroupOf(note, sortCategory));
    const first = groups.findIndex((g) => g >= group);
    const after = groups.findIndex((g) => g > group);
    target = Math.min(Math.max(wanted, first < 0 ? groups.length : first), after < 0 ? groups.length : after);
  }
  const above = listed[target - 1];
  const below = listed[target];
  const sameGroup = (note: Note) => !sortCategory || sortGroupOf(note, sortCategory) === sortGroupOf(added, sortCategory);
  let at: number;
  if (above && sameGroup(above)) at = full.indexOf(above.id) + 1;
  else if (below) at = full.indexOf(below.id);
  else if (above) at = full.indexOf(above.id) + 1;
  else at = full.length;
  return [...full.slice(0, at), added.id, ...full.slice(at)];
}

// ---- Dictating details ("Add details") -------------------------------------------------

/** What's been dictated so far: each piece heard (added to the line), a new line, or a separator line ("---" or "==="). */
export type DictationStep = { words: string } | { newLine: true } | { separator: "single" | "double" };

/** A command while dictating, said as the whole of a piece; anything else is words for the details. */
export type DictationCommand = "new-line" | "separator" | "double-separator" | "undo" | "finish" | "cancel";

const DICTATION_COMMANDS: [string, DictationCommand][] = [
  ["new line", "new-line"],
  ["next line", "new-line"],
  ["new paragraph", "new-line"],
  ["line break", "new-line"],
  ["separator", "separator"],
  ["double separator", "double-separator"],
  ["undo that", "undo"],
  ["undo last", "undo"],
  ["scratch that", "undo"],
  ["finish details", "finish"],
  ["save details", "finish"],
  ["cancel details", "cancel"],
];

export function readDictationCommand(heard: string): DictationCommand | undefined {
  const said = normaliseSpoken(heard);
  return DICTATION_COMMANDS.find(([words]) => words === said)?.[1];
}

/**
 * Spoken punctuation in a line: "comma", "full stop", "question mark", "exclamation mark" and "colon" said
 * anywhere become ",", ".", "?", "!" and ":" against the word before (as does punctuation the recogniser put
 * in itself), and a sentence after a full stop, question mark or exclamation mark starts with a capital.
 */
function punctuated(line: string): string {
  return line
    .replace(/\s*\bcomma\b/giu, ",")
    .replace(/\s*\bfull\s+stop\b/giu, ".")
    .replace(/\s*\bquestion\s+mark\b/giu, "?")
    .replace(/\s*\bexclamation\s+mark\b/giu, "!")
    .replace(/\s*\bcolon\b/giu, ":")
    .replace(/\s+([,.?!])/gu, "$1")
    .replace(/([,.?!])(?=[\p{L}\p{N}])/gu, "$1 ")
    .replace(/([.?!])\s+(\p{Ll})/gu, (_, mark: string, letter: string) => `${mark} ${letter.toUpperCase()}`)
    .trim();
}

/** The details the steps make: pieces joined with spaces on each line, with spoken punctuation, each line starting with a capital. */
export function dictatedDetails(steps: DictationStep[]): string {
  const lines = [""];
  for (const step of steps) {
    if ("newLine" in step) lines.push("");
    else if ("separator" in step) {
      // On a line of its own: a new line first (unless the line is still empty), and one after.
      if (lines[lines.length - 1] !== "") lines.push("");
      lines[lines.length - 1] = step.separator === "single" ? "---" : "===";
      lines.push("");
    } else {
      const last = lines.length - 1;
      // "Period" is a full stop only said as a piece by itself (it's a word too).
      const words = normaliseSpoken(step.words) === "period" ? "full stop" : step.words.trim();
      lines[last] = lines[last] === "" ? words : `${lines[last]} ${words}`;
    }
  }
  return lines.map((line) => capitalised(punctuated(line))).join("\n");
}

/** What's said once dictated details are saved: "Details added: 4 lines." */
export function detailsAddedSpoken(detailsText: string): string {
  return `Details added: ${count(detailsText.split("\n").filter((line) => line.trim() !== "").length, "line")}.`;
}

/** "Append to details": the dictated text on a line of its own after the details (straight after, if they end with a new line). */
export function appendedDetails(existing: string, dictated: string): string {
  if (existing.trim() === "") return dictated;
  return existing.endsWith("\n") ? `${existing}${dictated}` : `${existing}\n${dictated}`;
}

/** What's said once dictated text is added to a long note's details: "Added 2 lines to the details." */
export function detailsAppendedSpoken(dictated: string): string {
  return `Added ${count(dictated.split("\n").filter((line) => line.trim() !== "").length, "line")} to the details.`;
}

