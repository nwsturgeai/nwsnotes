/* The extra pills after a note's tags: "Long (12)", its parent's title, and a long note's child count. */
import { faFile } from "@fortawesome/free-regular-svg-icons";
import { faChartDiagram } from "@fortawesome/free-solid-svg-icons";
import { isLongForm, lifetimeOf, LIFETIME_BIN, longNoteSize, noteMatchesTab, withoutMarkers, type Note } from "@nwsnotes/shared";
import type { NoteListView } from "./NoteItem";
import { mayChange } from "./notesPageHelpers";
import { childNotes, shortTitle } from "./parents";
import type { ExtraPill } from "./TagPills";
import type { LongFormEditors, OpenEditor } from "./useLongFormEditors";
import type { NoteListing } from "./useNoteListing";

export interface SpecialPillsInput
  extends Pick<LongFormEditors, "isHeld" | "toggleParent" | "openLongForm">,
    Pick<NoteListing, "longFormOptions" | "propertyContext"> {
  notes: Note[];
  sideBySide: boolean;
  editors: OpenEditor[];
  /** The long note new notes go inside, if one is open. */
  parentEditor: OpenEditor | undefined;
  /** The parent new notes get otherwise, choosing it, and the long notes it must be among on a tab with parent notes. */
  newParent: number | undefined;
  setNewParentChoice: (choice: number | null | undefined) => void;
  tabParentTree: ReadonlySet<number> | undefined;
  /** Ticks only this long note in the Long filter. */
  tickOnlyLongForm: (noteId: number) => void;
  /** Notes can be selected (edit-order mode on one tab), so a tap on a row selects it. */
  selecting: boolean;
  /** Edit-order mode is on. */
  ordering: boolean;
  /** A note is being edited in the add area. */
  editing: boolean;
  /** As in NoteItemContext. */
  blocked: boolean;
  rowBlocked: boolean;
  /** Something is being saved. */
  busy: boolean;
}

/** Gives each note's extra pills, in a list of notes. */
export function specialPills({
  notes,
  sideBySide,
  editors,
  parentEditor,
  isHeld,
  toggleParent,
  openLongForm,
  newParent,
  setNewParentChoice,
  tabParentTree,
  longFormOptions,
  tickOnlyLongForm,
  propertyContext,
  selecting,
  ordering,
  editing,
  blocked,
  rowBlocked,
  busy,
}: SpecialPillsInput) {
  return (note: Note, { tabFilters, tabProperties, tabParents, column }: NoteListView): ExtraPill[] => {
    const pills: ExtraPill[] = [];
    const size = longNoteSize(note);
    if (size) {
      // Red while it's the parent new notes go inside; tapping it makes it that parent (again to make it none).
      // Not while notes can be selected, which needs the row's taps.
      // Side by side the selected editor's note is red in every column showing it, or with none selected the
      // add area's Parent pill choice. Tapping the pill of a note open in an editor works its parent button;
      // tapping another's unselects any selected editor and makes it the Parent pill choice.
      const openEditor = sideBySide ? editors.find((editor) => editor.side && editor.id === note.id) : undefined;
      const selected = sideBySide && parentEditor ? parentEditor.id === note.id : newParent === note.id;
      const canChoose = !selecting && lifetimeOf(note) !== LIFETIME_BIN;
      const heldOpen = openEditor !== undefined && isHeld(openEditor);
      pills.push({
        kind: "long-form",
        // How long it is: typed lines, or handwritten pages with a page icon.
        ...(size.unit === "pages"
          ? { text: `Long (${size.count}`, endIcon: faFile, endText: ")" }
          : { text: `Long (${size.count})` }),
        label: `Long (${size.count} ${size.count === 1 ? size.unit.slice(0, -1) : size.unit})`,
        selected,
        ...(canChoose &&
          (openEditor
            ? {
                title: heldOpen
                  ? "Its editor's column is hidden"
                  : selected
                    ? "New notes go inside this note (its editor's parent button is on): tap to stop"
                    : "Tap to put new notes inside this note (as its editor's parent button does)",
                onClick: () => toggleParent(openEditor.key),
                disabled: rowBlocked || heldOpen,
              }
            : {
                title: selected ? "New notes go inside this note: tap to stop" : "Tap to put new notes inside this note",
                onClick: () => {
                  // Side by side, a selected editor would win over the Parent pill choice: unselect it.
                  if (parentEditor && sideBySide) toggleParent(parentEditor.key);
                  // On a tab with parent notes, a new note needs one, so tapping again goes back to the tab's.
                  setNewParentChoice(selected ? (tabParentTree ? undefined : null) : note.id);
                },
                disabled: rowBlocked,
              })),
      });
    }
    // A child whose parent has gone (or isn't shared with you) shows no parent pill.
    const parent = note.parentId === undefined ? undefined : notes.find((n) => n.id === note.parentId);
    if (parent?.titleText !== undefined) {
      const inside = `Inside "${withoutMarkers(parent.titleText)}"`;
      // Tapping it opens the parent in the long editor, as its Edit button does (in this list's column, side by side).
      // Not while notes can be selected, which needs the row's taps, nor while ordering; greyed out when its Edit button would be.
      const canOpen = isLongForm(parent) && mayChange(parent, "edit") && !selecting && !ordering;
      const alreadyOpen = editors.some((editor) => editor.id === parent.id);
      pills.push({
        kind: "parent",
        text: shortTitle(parent, 20),
        title: inside,
        ...(canOpen && {
          title: blocked ? `${inside}: finish or cancel the current edit first` : alreadyOpen ? `${inside}: it's already open` : `${inside}: tap to open it`,
          onClick: () => openLongForm(parent, { column }),
          disabled: blocked || busy || alreadyOpen,
        }),
      });
    }
    if (isLongForm(note)) {
      // Direct children only (not in the Bin): how many this tab shows (ignoring the filter row), of how many.
      const children = childNotes(notes, note.id);
      if (children.length > 0) {
        const shown = children.filter((child) => noteMatchesTab(child, { categories: tabFilters, properties: tabProperties, parents: tabParents }, propertyContext)).length;
        const text = shown === children.length ? `${children.length}` : `${shown} of ${children.length}`;
        const label = `${text} child ${children.length === 1 ? "note" : "notes"}`;
        // Tapping it ticks just this note in the Long filter (unticking any others), listing it and everything under it.
        // Not side by side, with no filter row.
        const canTick = !sideBySide && longFormOptions.some((option) => option.note.id === note.id) && !selecting && !ordering;
        pills.push({
          kind: "children",
          icon: faChartDiagram,
          text,
          label,
          ...(canTick && {
            title: `${label}: tap to show only this note and the notes inside it`,
            onClick: () => tickOnlyLongForm(note.id),
            // Not mid-edit: the note being edited could leave the list.
            disabled: rowBlocked || editing,
          }),
        });
      }
    }
    return pills;
  };
}
