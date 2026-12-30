import { describe, expect, it } from "vitest";
import { byCreation, withNotesChanges, type NotesData } from "../src/index";
import { note } from "./helpers";

const at = (minute: number) => `2026-01-01T00:${String(minute).padStart(2, "0")}:00.000Z`;

function data(notes: NotesData["notes"]): NotesData {
  return {
    notes,
    categories: [],
    tabs: [],
    allTabPlacement: "top",
    allTabHierarchy: false,
    noteOrder: [3, 1],
    whiteboards: [],
    whiteboardLabels: [],
    whiteboardRects: [],
  };
}

const changes = (fields: Partial<Parameters<typeof withNotesChanges>[1]>) => ({ cursor: "c", notes: [], removedNoteIds: [], ...fields });

describe("withNotesChanges", () => {
  const one = note({ id: 1, createdDateTime: at(1) });
  const two = note({ id: 2, createdDateTime: at(2) });
  const three = note({ id: 3, createdDateTime: at(3) });

  it("replaces a changed note where it is", () => {
    const edited = { ...two, titleText: "Edited" };
    expect(withNotesChanges(data([one, two, three]), changes({ notes: [edited] })).notes).toEqual([one, edited, three]);
  });

  it("takes out notes that have gone, and ignores ids it doesn't have", () => {
    expect(withNotesChanges(data([one, two, three]), changes({ removedNoteIds: [2, 99] })).notes).toEqual([one, three]);
  });

  it("puts new notes in by creation time, as the server orders them", () => {
    const early = note({ id: 4, createdDateTime: at(0) });
    const middle = note({ id: 5, createdDateTime: at(2) });
    const late = note({ id: 6, createdDateTime: at(9) });
    const result = withNotesChanges(data([one, two, three]), changes({ notes: [late, middle, early] })).notes;
    expect(result.map((n) => n.id)).toEqual([4, 1, 2, 5, 3, 6]);
    expect(result).toEqual(byCreation([one, two, three, early, middle, late]));
  });

  it("replaces only the parts sent, leaving the rest", () => {
    const before = data([one]);
    const result = withNotesChanges(before, changes({ noteOrder: [1], allTabHierarchy: true }));
    expect(result.noteOrder).toEqual([1]);
    expect(result.allTabHierarchy).toBe(true);
    expect(result.tabs).toBe(before.tabs);
    expect(result).not.toHaveProperty("cursor");
    expect(result).not.toHaveProperty("removedNoteIds");
  });

  it("doesn't change the data it's given", () => {
    const before = data([one, two]);
    withNotesChanges(before, changes({ notes: [note({ id: 7, createdDateTime: at(5) })], removedNoteIds: [1] }));
    expect(before.notes).toEqual([one, two]);
  });
});
