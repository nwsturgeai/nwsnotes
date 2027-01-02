/*
 * One note in the notes page's list (or a side-by-side column): its title and pills, its buttons (or,
 * in edit-order mode, its grip and move buttons), and its due or creation date.
 */
import type { PointerEvent as ReactPointerEvent } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faBellSlash, faCircle, faEye } from "@fortawesome/free-regular-svg-icons";
import {
  faAnglesDown,
  faAnglesUp,
  faBoxArchive,
  faCaretDown,
  faCaretRight,
  faCircleCheck,
  faClock,
  faGripVertical,
  faHourglass,
  faPen,
  faRotateLeft,
  faTrashCan,
} from "@fortawesome/free-solid-svg-icons";
import {
  allows,
  isLongForm,
  lifetimeOf,
  isActiveLifetime,
  LIFETIME_ARCHIVED,
  LIFETIME_BIN,
  LIFETIME_NEW,
  LIFETIME_WAITING,
  type Category,
  type LifetimeChange,
  type Note,
  type Tab,
} from "@nwsnotes/shared";
import { noteBackground, noteHue } from "./colours";
import { dueOf, dueTitle, formatNoteDate } from "./DueDateDialog";
import { FormattedText } from "./FormattedText";
import { HandwrittenTitle, IconButton } from "./NoteParts";
import { LongNoteEditButton } from "./LongNoteEditButton";
import { dueClass, HIERARCHY_INDENT } from "./notesPageHelpers";
import { shortTitle } from "./parents";
import type { BulkTagChanges } from "./TagPickers";
import { TagPills, type ExtraPill } from "./TagPills";
import "./NoteItem.css";

export const OPEN_ELSEWHERE_HINT = "Already open in another column";

/** A list of notes as `NoteItem` draws them: the one-tab list, or a side-by-side column. */
export interface NoteListView {
  /** The notes it lists, in order (for "Move to top" and "Move to bottom"). */
  listed: Note[];
  /** What its tab is sorted by, if it's sorted ("Move to top" and "Move to bottom" stay within the note's group). */
  sortCategory: Category | undefined;
  /** Its tab's own filters, Properties rules and parent notes (for the child-note counts). */
  tabFilters: Tab["categories"];
  tabProperties: number[];
  tabParents: number[];
  /** Tags left off its notes' pills: those its tab filters on alone in their category. */
  hideTagIds: number[];
  /** The note being dragged in this list, following the pointer. */
  drag?: { noteId: number; top: number; left: number; width: number; height: number };
  /** Whether any note is being dragged (the move buttons are greyed out meanwhile). */
  dragActive: boolean;
  /** Side by side: the column, which a long note's edit button opens its editor in. */
  column?: number;
  /** With Show in hierarchy: how far each listed note is indented (how many of its ancestors are listed above it). */
  depths?: Map<number, number>;
  /**
   * With Show in hierarchy (one-tab list only): the notes with notes under them in the list, each with a
   * caret that hides those notes (`collapsed`) or shows them again.
   */
  collapse?: { parents: ReadonlySet<number>; collapsed: ReadonlySet<number>; toggle: (noteId: number) => void };
  /** Handlers for a note's grip. */
  grip: (noteId: number) => Record<string, (event: ReactPointerEvent<HTMLElement>) => void>;
}

/** What the page is doing, and what a note's buttons do: the same for every note in a render. */
export interface NoteItemContext {
  /** All categories, including the built-in Lifetime one. */
  categories: Category[];
  /** Edit-order mode on one tab: the selected notes (maybe none) and the pills clicked so far. Undefined otherwise. */
  bulk: { noteIds: number[]; changes: BulkTagChanges; parent?: number | null } | undefined;
  /** The note being edited in the add area, if any. */
  editingNote: Note | undefined;
  /** Notes open in a long editor: a note can only be open in one column at a time. */
  openNoteIds: ReadonlySet<number>;
  /** An edit can't be saved just now (no title, or saving): other notes' buttons are greyed out. */
  blocked: boolean;
  /** The note whose button is being handled, if any (every note's buttons wait meanwhile). */
  busyNoteId: number | undefined;
  /** Edit-order mode. */
  ordering: boolean;
  /** The filter row and other tab-like controls are held still (an edit, or notes selected). */
  rowBlocked: boolean;
  /** The note being edited is being saved. */
  saving: boolean;
  offline: boolean;
  /** The New tags are being reset. */
  resettingNew: boolean;
  /** The time due dates are compared with (ms). */
  now: number;
  /** Notes with changes still waiting to be sent: they show a clock by their date. */
  pendingIds: ReadonlySet<number>;
  /** The extra pills after a note's tags in this list. */
  pillsFor: (note: Note, list: NoteListView) => ExtraPill[];
  /** Whether a note is already at the top (or bottom) of the list, or of its group in a sorted list. */
  atEndOfGroup: (note: Note, end: "top" | "bottom", list: NoteListView) => boolean;
  /** Edit-order mode's buttons: moves a note to the top or bottom of the listed notes (of its group). */
  moveToEnd: (noteId: number, end: "top" | "bottom", listed: Note[], category: Category | undefined) => void;
  /** The address of a long note's editor, so its Edit button can be opened in a new tab. */
  longFormHref: (note: Note) => string;
  /** Opens a long note's editor (side by side, in `column`). */
  openLongForm: (note: Note, options: { column?: number }) => void;
  /**
   * A long note's "Edit in new column" (its Edit button held down): side by side comes on, this tab in both
   * columns, the note open in the second. Undefined when it isn't possible (`newColumnHint` says why).
   */
  openInNewColumn: ((note: Note) => void) | undefined;
  newColumnHint: string;
  /** Side by side: how many columns show (0 in one tab), for a long note's "Edit in other column". */
  sideColumnCount: number;
  /** Starts editing a regular note in the add area. */
  startEdit: (note: Note) => void;
  changeLifetime: (note: Note, lifetime: LifetimeChange) => Promise<void>;
  /** The note being edited: its date opens the add area's due-date pop-up. */
  chooseEditingDueDate: () => void;
  /** Another note's date: opens the due-date pop-up for it. */
  chooseDueDate: (note: Note) => void;
  /** A New pill: asks whether to reset the New tags. */
  confirmResetNew: () => void;
  /** Edit-order mode on one tab: selects or unselects the note. */
  toggleBulkNote: (noteId: number) => void;
}

/**
 * One note in a list: the one-tab list, or a side-by-side column (`list` says which: its notes, its
 * tab's filters, and the drag). `ctx`: what the page is doing, and what the note's buttons do.
 */
export function NoteItem({ note, list, ctx }: { note: Note; list: NoteListView; ctx: NoteItemContext }) {
  const {
    categories,
    bulk,
    editingNote,
    openNoteIds,
    blocked,
    busyNoteId,
    ordering,
    rowBlocked,
    saving,
    offline,
    resettingNew,
    now,
    pendingIds,
    pillsFor,
    atEndOfGroup,
    moveToEnd,
    openLongForm,
    openInNewColumn,
    newColumnHint,
    sideColumnCount,
    longFormHref,
    startEdit,
    changeLifetime,
    chooseEditingDueDate,
    chooseDueDate,
    confirmResetNew,
    toggleBulkNote,
  } = ctx;
  const bulkActive = bulk !== undefined;
  const dragging = note.id === list.drag?.noteId;
  const depth = list.depths?.get(note.id) ?? 0;
  const collapse = list.collapse;
  /** Carets only while some listed note has notes under it. */
  const carets = collapse !== undefined && collapse.parents.size > 0;
  const collapsed = collapse?.collapsed.has(note.id) === true;
  const selected = bulk?.noteIds.includes(note.id) ?? false;
  const lifetime = lifetimeOf(note);
  // A tag's colour tints the row, shaded by its Lifetime (never Bin notes). While a coloured note is
  // being edited it shows the edit highlight instead, whatever its Lifetime.
  const editing = note.id === editingNote?.id;
  const coloured = lifetime !== LIFETIME_BIN && noteHue(note, categories) !== undefined;
  const hue = coloured && !editing ? noteHue(note, categories) : undefined;
  const classes = [
    dragging && "dragging",
    editing && "editing",
    hue !== undefined && "tinted",
    !coloured && lifetime === LIFETIME_WAITING && "waiting",
    !coloured && lifetime === LIFETIME_ARCHIVED && "archived",
    lifetime === LIFETIME_BIN && "binned",
    selected && "selected",
    bulk && (bulk.changes.size > 0 || bulk.parent !== undefined ? "selection-locked" : "selectable"),
  ].filter(Boolean);
  /** A note can only be open in one column at a time: its copies in the others have every button greyed out. */
  const openElsewhere = openNoteIds.has(note.id);
  const busy = blocked || busyNoteId !== undefined || bulkActive || openElsewhere;
  // A note shared with you: its buttons follow what its owner lets you do.
  const canEdit = !note.shared || allows(note.shared.permission, "edit");
  const canBin = !note.shared || allows(note.shared.permission, "delete");
  const hint = bulkActive
    ? "Not while selecting notes"
    : blocked
      ? "Finish or cancel the current edit first"
      : openElsewhere
        ? OPEN_ELSEWHERE_HINT
        : undefined;
  return (
    <li
      data-note-id={note.id}
      className={classes.join(" ") || undefined}
      style={{
        ...(hue !== undefined && { background: noteBackground(note, hue) }),
        ...(dragging && list.drag && { top: list.drag.top, left: list.drag.left, width: list.drag.width, height: list.drag.height }),
      }}
      // Edit-order mode on one tab: tapping the row selects or unselects it, anywhere but its grip and its buttons.
      onClick={
        bulk
          ? (event) => {
              if ((event.target as Element).closest(".note-grip, .note-actions, .note-caret")) return;
              toggleBulkNote(note.id);
            }
          : undefined
      }
      aria-selected={bulk ? selected : undefined}
    >
      {bulk && (
        <span className="note-select" aria-hidden>
          <FontAwesomeIcon icon={selected ? faCircleCheck : faCircle} />
        </span>
      )}
      {ordering && (
        <span
          className="note-grip"
          title="Drag to reorder"
          {...list.grip(note.id)}
        >
          <FontAwesomeIcon icon={faGripVertical} />
        </span>
      )}
      <div
        className={carets ? "note-body note-tree" : "note-body"}
        style={depth ? { paddingLeft: `${depth * HIERARCHY_INDENT}rem` } : undefined}
      >
        {/* Show in hierarchy: a note with notes under it has a caret that hides them (and shows them again).
            The others keep its space, so titles at the same level line up. */}
        {carets &&
          (collapse.parents.has(note.id) ? (
            <button
              type="button"
              className="note-caret"
              aria-expanded={!collapsed}
              aria-label={`${collapsed ? "Show" : "Hide"} the notes inside ${note.titleText !== undefined ? shortTitle(note, 40) : "this note"}`}
              title={editingNote ? "Finish or cancel the edit first" : collapsed ? "Show the notes inside it" : "Hide the notes inside it"}
              disabled={rowBlocked || editingNote !== undefined}
              onClick={(event) => {
                event.stopPropagation();
                collapse.toggle(note.id);
              }}
            >
              <FontAwesomeIcon icon={collapsed ? faCaretRight : faCaretDown} />
            </button>
          ) : (
            <span className="note-caret" aria-hidden />
          ))}
        <div className="note-tree-content">
        {note.titleImage !== undefined ? (
          <HandwrittenTitle image={note.titleImage} />
        ) : (
          // While notes can be selected, a tap on a link selects the note, like a tap anywhere else on the row.
          <FormattedText text={note.titleText ?? ""} links={!bulk} />
        )}
        <TagPills
          tagIds={note.tagIds}
          categories={categories}
          extra={pillsFor(note, list)}
          hideTagIds={list.hideTagIds}
          showSharing
          // While notes can be selected the New pill is plain, so tapping it selects the note like the rest of the row.
          // Offline it's plain too: resetting the New tags needs the server.
          onNewClick={bulk || offline || !canEdit || openElsewhere ? undefined : confirmResetNew}
          newClickDisabled={resettingNew}
        />
        </div>
      </div>
      {/* Right-aligned; they don't need to line up between notes. The creation date sits below. */}
      <div className="note-side">
      <div className="note-actions" data-saves-edit>
        {ordering ? (
          // Edit-order mode: instead of the usual buttons, move the note to the top or bottom of the tab.
          <>
            <IconButton
              icon={faAnglesUp}
              label="Move to top"
              disabled={list.dragActive || atEndOfGroup(note, "top", list)}
              onClick={() => moveToEnd(note.id, "top", list.listed, list.sortCategory)}
            />
            <IconButton
              icon={faAnglesDown}
              label="Move to bottom"
              disabled={list.dragActive || atEndOfGroup(note, "bottom", list)}
              onClick={() => moveToEnd(note.id, "bottom", list.listed, list.sortCategory)}
            />
          </>
        ) : canEdit ? (
          <>
        {isLongForm(note) ? (
          // Held down, it offers where to open the note (here, a new column or the other column).
          <LongNoteEditButton
            note={note}
            label={hint ?? "Edit note"}
            disabled={busy || saving || openElsewhere}
            href={longFormHref(note)}
            column={list.column}
            holdEnabled={editingNote === undefined}
            openHere={() => openLongForm(note, { column: list.column })}
            openInColumn={(column) => openLongForm(note, { column })}
            openInNewColumn={openInNewColumn}
            newColumnHint={newColumnHint}
            sideColumnCount={sideColumnCount}
          />
        ) : (
          <IconButton
            icon={faPen}
            label={note.id === editingNote?.id ? "Editing this note" : (hint ?? "Edit note")}
            disabled={busy || saving || note.id === editingNote?.id || openElsewhere}
            onClick={() => startEdit(note)}
          />
        )}
        {/* New and Active notes can be put on hold; anything else can be reinstated to Active. */}
        {lifetime === LIFETIME_NEW || isActiveLifetime(lifetime) ? (
          <IconButton
            icon={faHourglass}
            label={hint ?? "Waiting"}
            disabled={busy}
            onClick={() => void changeLifetime(note, "Waiting")}
          />
        ) : (
          <IconButton
            icon={faRotateLeft}
            label={hint ?? "Reinstate"}
            disabled={busy}
            onClick={() => void changeLifetime(note, "Active")}
          />
        )}
        {/* Anything not yet Archived or in the Bin can be archived; Archived notes can be binned. */}
        {lifetime === LIFETIME_ARCHIVED ? (
          canBin && (
            <IconButton
              icon={faTrashCan}
              label={hint ?? "Move to bin"}
              disabled={busy}
              onClick={() => void changeLifetime(note, "Bin")}
            />
          )
        ) : (
          lifetime !== LIFETIME_BIN && (
            <IconButton
              icon={faBoxArchive}
              label={hint ?? "Archive"}
              disabled={busy}
              onClick={() => void changeLifetime(note, "Archived")}
            />
          )
        )}
          </>
        ) : (
          <>
            {/* Your own note, shared read-only: Edit is only for taking it back (taking off its last shared tag). */}
            {note.shared?.yours && !isLongForm(note) && (
              <IconButton
                icon={faPen}
                label={note.id === editingNote?.id ? "Editing this note" : (hint ?? "Edit note")}
                disabled={busy || saving || note.id === editingNote?.id || openElsewhere}
                onClick={() => startEdit(note)}
              />
            )}
            {/* Read-only: no buttons, just a reminder whose note it is. */}
            <span className="read-only-mark" title={`Shared by ${note.shared!.ownerName}, to read only`}>
              <FontAwesomeIcon icon={faEye} />
            </span>
          </>
        )}
      </div>
      {/* The due date if the note has one, otherwise when it was created. */}
      {(() => {
        // A Waiting note that goes back to Active when its due date (still to come) is reached.
        const returnsWhenDue =
          note.dueDateTime !== undefined && note.returnWhenDue === true && lifetimeOf(note) === LIFETIME_WAITING && Date.parse(note.dueDateTime) > now;
        const date = (
          <time
            className={["note-date", note.dueDateTime && dueClass(note.dueDateTime, now)].filter(Boolean).join(" ")}
            dateTime={note.dueDateTime ?? note.createdDateTime}
            title={`${note.dueDateTime ? "Due" : "Created"} ${new Date(note.dueDateTime ?? note.createdDateTime).toLocaleString()}${note.dueDateTime && note.noReminder ? " (no reminder)" : ""}${returnsWhenDue ? " (returns from Waiting)" : ""}`}
          >
            {pendingIds.has(note.id) && (
              <FontAwesomeIcon icon={faClock} className="note-pending" title={offline ? "Waiting to be saved (offline)" : "Waiting to be saved"} />
            )}
            {/* A due date with no reminder: a crossed-out bell before it. */}
            {note.dueDateTime && note.noReminder && (
              <FontAwesomeIcon icon={faBellSlash} className="note-no-reminder" title="No reminder" />
            )}
            {/* A Waiting note that goes back to Active when it's due. */}
            {returnsWhenDue && (
              <FontAwesomeIcon icon={faRotateLeft} className="note-returns" title="Returns from Waiting when due" />
            )}
            {note.dueDateTime ? "Due " : "Cr. "}
            {formatNoteDate(note.dueDateTime ?? note.createdDateTime, note.dueDateTime !== undefined && note.allDay === true)}
          </time>
        );
        // Tapping it sets, changes or clears the due date. Only a note's owner can; not while
        // selecting notes or ordering them.
        if (note.shared || bulk || ordering) return date;
        return (
          <button
            type="button"
            className="note-date-button"
            aria-label={
              note.dueDateTime
                ? `${dueTitle(dueOf(note)!, note.allDay === true)}${returnsWhenDue ? " (returns from Waiting)" : ""}: change due date`
                : "Set due date"
            }
            // Another note being edited is saved first, as with the note's other buttons.
            data-saves-edit={editing ? undefined : true}
            title={openElsewhere ? OPEN_ELSEWHERE_HINT : undefined}
            disabled={editing ? saving : busy}
            onClick={() => (editing ? chooseEditingDueDate() : chooseDueDate(note))}
          >
            {date}
          </button>
        );
      })()}
      </div>
    </li>
  );
}
