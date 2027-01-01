import { useEffect, useRef, useState } from "react";
import type { Note } from "@nwsnotes/shared";
import { DuePlanner } from "./DuePlanner";
import "./DueDateDialog.css";

/**
 * A note's due date (ISO), whether it has no reminder ("Remind me?" unticked), and whether a Waiting note
 * goes back to Active when it's due ("Note returns from 'Waiting' when due?" ticked). `waitNow` ("Wait now"
 * ticked, only with `returnWhenDue`) isn't part of the note: it makes the note Waiting with the save that
 * sends it, and is then dropped, so later saves don't make it Waiting again.
 */
export interface Due {
  dueDateTime: string;
  noReminder?: true;
  returnWhenDue?: true;
  waitNow?: true;
}

/** A note's due date, if it has one. */
export function dueOf(note: Note | undefined): Due | undefined {
  if (note?.dueDateTime === undefined) return undefined;
  return {
    dueDateTime: note.dueDateTime,
    ...(note.noReminder && { noReminder: true as const }),
    ...(note.returnWhenDue && { returnWhenDue: true as const }),
  };
}

/** A due date's part of an add or edit (nothing for none, which clears it). */
export function dueRequest(due: Due | undefined): { dueDateTime?: string; noReminder?: boolean; returnWhenDue?: boolean; waitNow?: boolean } {
  return due
    ? {
        dueDateTime: due.dueDateTime,
        ...(due.noReminder && { noReminder: true }),
        ...(due.returnWhenDue && { returnWhenDue: true }),
        ...(due.returnWhenDue && due.waitNow && { waitNow: true }),
      }
    : {};
}

/** A due date without "Wait now", once the save that made the note Waiting has been sent. */
export function withoutWaitNow(due: Due | undefined): Due | undefined {
  if (!due?.waitNow) return due;
  const { waitNow: _waitNow, ...rest } = due;
  return rest;
}

/** Whether two due dates are the same, options included. */
export function sameDue(a: Due | undefined, b: Due | undefined): boolean {
  return (
    a?.dueDateTime === b?.dueDateTime &&
    (a?.noReminder === true) === (b?.noReminder === true) &&
    (a?.returnWhenDue === true) === (b?.returnWhenDue === true) &&
    (a?.waitNow === true) === (b?.waitNow === true)
  );
}

/** A due date's tooltip, e.g. "Due 12/11 20:00", or "Due 12/11 20:00 (no reminder)". */
export function dueTitle(due: Due, allDay = false): string {
  return `Due ${formatNoteDate(due.dueDateTime, allDay)}${due.noReminder ? " (no reminder)" : ""}`;
}

/** This device's last "Remind me?" choice for a new note's due date: "off" when it was unticked. */
const NEW_NOTE_REMIND_KEY = "nwsnotes.newNoteRemind";

function rememberedRemind(): boolean {
  try {
    return localStorage.getItem(NEW_NOTE_REMIND_KEY) !== "off";
  } catch {
    return true;
  }
}

function rememberRemind(remind: boolean) {
  try {
    if (remind) localStorage.removeItem(NEW_NOTE_REMIND_KEY);
    else localStorage.setItem(NEW_NOTE_REMIND_KEY, "off");
  } catch {
    // Not remembered (storage blocked): next time starts ticked.
  }
}

interface Props {
  /** The note's current due date, if it has one. */
  due: Due | undefined;
  /**
   * For a note being added: with no due date yet, "Remind me?" starts as it was last set for a new note on
   * this device, and the choice made here is remembered for the next one.
   */
  newNote?: boolean;
  /** A new due date, or undefined for "Clear Date". */
  onSet: (due: Due | undefined) => void;
  /**
   * For a regular note being added or edited: "Set & Save" sets the due date and saves the note straight
   * away (as Add or Update). Without it, there's no "Set & Save".
   */
  onSetAndSave?: (due: Due) => void;
  /** Whether the note has a title yet, so "Set & Save" can be used. */
  canSave?: boolean;
  /** The note is Waiting already, so there's no "Wait now". */
  waiting?: boolean;
  onCancel: () => void;
}

const two = (n: number) => String(n).padStart(2, "0");

/** With no due date yet: 20:00 today, or tomorrow if it's already 20:00 or later. */
function defaultDueDate(): Date {
  const date = new Date();
  if (date.getHours() >= 20) date.setDate(date.getDate() + 1);
  date.setHours(20, 0, 0, 0);
  return date;
}

/**
 * The due-date pop-up's tabs: "Planner" (first, shown when it opens: the next three days' hours, to tap a
 * time on) and "Picker" (the device's date and time pickers). Both show and change the same date and time.
 */
type DueTab = "planner" | "picker";

const DUE_TABS: { id: DueTab; label: string }[] = [
  { id: "planner", label: "Planner" },
  { id: "picker", label: "Picker" },
];

/**
 * The app's own pop-up for choosing a note's due date: a fixed size, with two tabs filling the room above
 * the options and buttons ("Planner", and "Picker" with the device's date and time pickers).
 */
export function DueDateDialog({ due, newNote = false, onSet, onSetAndSave, canSave = false, waiting = false, onCancel }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const start = due ? new Date(due.dueDateTime) : defaultDueDate();
  // The pickers work in local time: "2026-11-09" and "20:00".
  const [day, setDay] = useState(`${start.getFullYear()}-${two(start.getMonth() + 1)}-${two(start.getDate())}`);
  const [time, setTime] = useState(`${two(start.getHours())}:${two(start.getMinutes())}`);
  // As the note has it; for a new due date ticked, or for a note being added as last time on this device.
  const [remind, setRemind] = useState(() => (due ? due.noReminder !== true : !newNote || rememberedRemind()));
  // As the note has it; ticked for a new due date.
  const [returnWhenDue, setReturnWhenDue] = useState(due ? due.returnWhenDue === true : true);
  // As chosen for this due date (until the note is saved); otherwise unticked.
  const [waitNow, setWaitNow] = useState(due?.waitNow === true);
  const showWaitNow = returnWhenDue && !waiting;
  const [tab, setTab] = useState<DueTab>("planner");

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  // A date and time typed in local time; invalid while either box is empty or half-filled.
  const chosen = new Date(`${day}T${time}`);
  const valid = day !== "" && time !== "" && !Number.isNaN(chosen.getTime());

  /** The due date chosen, with its options (remembering "Remind me?" for a note being added). */
  function chosenDue(): Due {
    if (newNote) rememberRemind(remind);
    return {
      dueDateTime: chosen.toISOString(),
      ...(!remind && { noReminder: true as const }),
      ...(returnWhenDue && { returnWhenDue: true as const }),
      ...(showWaitNow && waitNow && { waitNow: true as const }),
    };
  }

  return (
    <dialog
      ref={ref}
      className="confirm-dialog due-date-dialog"
      aria-label="Due date"
      // Escape (or the browser's own close) counts as Cancel.
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <div className="due-date-tabs" role="tablist" aria-label="Ways to choose the date">
        {DUE_TABS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`due-date-tab-${id}`}
            className="due-date-tab"
            aria-selected={tab === id}
            aria-controls={`due-date-panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            onKeyDown={(event) => {
              // Left and right arrows move between the tabs, as in any tab control.
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
              event.preventDefault();
              const index = DUE_TABS.findIndex((each) => each.id === tab);
              const next = DUE_TABS[(index + (event.key === "ArrowRight" ? 1 : DUE_TABS.length - 1)) % DUE_TABS.length]!;
              setTab(next.id);
              document.getElementById(`due-date-tab-${next.id}`)?.focus();
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="due-date-panel" role="tabpanel" id={`due-date-panel-${tab}`} aria-labelledby={`due-date-tab-${tab}`}>
        {tab === "planner" && (
          <DuePlanner
            chosen={valid ? chosen : undefined}
            onPick={(date) => {
              setDay(`${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`);
              setTime(`${two(date.getHours())}:${two(date.getMinutes())}`);
            }}
          />
        )}
        {tab === "picker" && (
          <div className="due-date-fields">
            <input type="date" aria-label="Due date" value={day} onChange={(event) => setDay(event.target.value)} />
            <input type="time" aria-label="Due time" value={time} onChange={(event) => setTime(event.target.value)} />
          </div>
        )}
      </div>
      <div className="due-date-options">
        <label>
          <input type="checkbox" checked={remind} onChange={(event) => setRemind(event.target.checked)} />
          Remind me?
        </label>
        <label>
          <input type="checkbox" checked={returnWhenDue} onChange={(event) => setReturnWhenDue(event.target.checked)} />
          Note returns from 'Waiting' when due?
        </label>
        {showWaitNow && (
          <label className="due-date-wait-now">
            <input type="checkbox" checked={waitNow} onChange={(event) => setWaitNow(event.target.checked)} />
            Wait now
          </label>
        )}
      </div>
      <div className="form-buttons">
        <button
          type="button"
          className="button primary"
          disabled={!valid}
          onClick={() => onSet(chosenDue())}
          autoFocus
        >
          Set Date
        </button>
        {onSetAndSave && (
          <button
            type="button"
            className="button"
            disabled={!valid || !canSave}
            title={canSave ? "Set the due date and save the note" : "Give the note a title first"}
            onClick={() => onSetAndSave(chosenDue())}
          >
            Set &amp; Save
          </button>
        )}
        {due && (
          <button type="button" className="button" onClick={() => onSet(undefined)}>
            Clear Date
          </button>
        )}
        <button type="button" className="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </dialog>
  );
}

/**
 * A note's creation or due time in the device's local time, as "dd/MM HH:mm" (e.g. "26/10 14:05"),
 * with the year as "dd/MM/yy" when it isn't this year (e.g. "12/01/27 20:00").
 */
export function formatNoteDate(iso: string, allDay = false): string {
  const date = new Date(iso);
  const year = date.getFullYear() === new Date().getFullYear() ? "" : `/${two(date.getFullYear() % 100)}`;
  // An all-day note (from Google Calendar) shows "all day" in place of its 20:00.
  const time = allDay ? "all day" : `${two(date.getHours())}:${two(date.getMinutes())}`;
  return `${two(date.getDate())}/${two(date.getMonth() + 1)}${year} ${time}`;
}
