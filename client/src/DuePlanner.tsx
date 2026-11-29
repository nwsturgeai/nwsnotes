import { useState, type MouseEvent as ReactMouseEvent } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faChevronLeft, faChevronRight } from "@fortawesome/free-solid-svg-icons";

/** The planner's first and last hours: 06:00 at the top, 21:00 at the bottom. */
const FIRST_HOUR = 6;
const LAST_HOUR = 21;
/** Quarter hours from the top to the bottom (60). */
const SLOTS = (LAST_HOUR - FIRST_HOUR) * 4;
const HOURS = Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, i) => FIRST_HOUR + i);
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const two = (n: number) => String(n).padStart(2, "0");

/** How far down the planner a time of day is: 0 at 06:00, 1 at 21:00 (outside that range, beyond 0 to 1). */
function fractionOf(date: Date): number {
  return (date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60 - FIRST_HOUR * 60) / ((LAST_HOUR - FIRST_HOUR) * 60);
}

/** The time a quarter-hour slot (0 for 06:00 to 60 for 21:00) is on the given day. */
function slotTime(day: Date, slot: number): Date {
  const date = new Date(day);
  date.setHours(FIRST_HOUR, slot * 15, 0, 0);
  return date;
}

const percent = (fraction: number) => `${fraction * 100}%`;

interface Props {
  /** The chosen due date, if the Picker's boxes hold a whole one. */
  chosen: Date | undefined;
  /** A time tapped on the planner. */
  onPick: (date: Date) => void;
}

/** The day a date is on, as midnight. */
const dayOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** Whole days from one day to another (midnights, so a clock change in between doesn't matter). */
const daysBetween = (from: Date, to: Date) => Math.round((dayOf(to).getTime() - dayOf(from).getTime()) / 86_400_000);

/**
 * The due-date pop-up's Planner tab: three days as columns (today, tomorrow and the day after at first),
 * from 06:00 at the top to 21:00 at the bottom with a line at each hour. Arrows either side of the headers
 * move the days one back (not before today) or one forward. Tapping a column picks that day at the nearest
 * quarter hour (not one already gone). The chosen time is a line with its day and time on it.
 */
export function DuePlanner({ chosen, onPick }: Props) {
  // When the pop-up opened: the three days, and how much of today has gone. Not updated while it's open.
  const [now] = useState(() => new Date());
  /**
   * How many days after today the first column is. It starts at today, or, for a due date further ahead
   * than the day after tomorrow, at the due date's day, so it's in view.
   */
  const [first, setFirst] = useState(() => {
    const ahead = chosen ? daysBetween(now, chosen) : 0;
    return ahead > 2 ? ahead : 0;
  });
  const days = [0, 1, 2].map((column) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + first + column));
  /** With a mouse or pen over a column: the slot the pointer is nearest, shown as a faint line with its time. */
  const [hover, setHover] = useState<{ column: number; slot: number } | undefined>();

  /** The slot nearest the pointer in a column, or undefined for one already gone. */
  function slotAt(event: ReactMouseEvent<HTMLDivElement>, column: number): number | undefined {
    const box = event.currentTarget.getBoundingClientRect();
    const slot = Math.min(SLOTS, Math.max(0, Math.round(((event.clientY - box.top) / box.height) * SLOTS)));
    return slotTime(days[column]!, slot) < now ? undefined : slot;
  }

  const chosenColumn = chosen ? days.findIndex((day) => day.toDateString() === chosen.toDateString()) : -1;
  const chosenFraction = chosen ? fractionOf(chosen) : -1;
  const showChosen = chosenColumn >= 0 && chosenFraction >= 0 && chosenFraction <= 1;
  /** How much of each column has gone: none for days to come, part of today. */
  const goneIn = (day: Date) => (daysBetween(now, day) > 0 ? 0 : Math.min(1, Math.max(0, fractionOf(now))));

  return (
    <div className="due-planner">
      <div className="due-planner-head">
        <button
          type="button"
          className="due-planner-move"
          aria-label="Earlier days"
          title="One day earlier"
          disabled={first === 0}
          onClick={() => setFirst(first - 1)}
        >
          <FontAwesomeIcon icon={faChevronLeft} />
        </button>
        {days.map((day) => (
          <span key={day.getTime()} className="due-planner-day-name">
            {WEEKDAYS[day.getDay()]} {two(day.getDate())}/{two(day.getMonth() + 1)}
          </span>
        ))}
        <button type="button" className="due-planner-move" aria-label="Later days" title="One day later" onClick={() => setFirst(first + 1)}>
          <FontAwesomeIcon icon={faChevronRight} />
        </button>
      </div>
      <div className="due-planner-body">
        <div className="due-planner-hours" aria-hidden>
          {HOURS.map((hour) => (
            <span key={hour} style={{ top: percent((hour - FIRST_HOUR) / (LAST_HOUR - FIRST_HOUR)) }}>
              {hour}
            </span>
          ))}
        </div>
        {days.map((day, column) => {
          const name = WEEKDAYS[day.getDay()]!;
          return (
            <div
              key={day.getTime()}
              className="due-planner-day"
              role="group"
              aria-label={`${name}: tap a time from 06:00 to 21:00`}
              onClick={(event) => {
                const slot = slotAt(event, column);
                if (slot !== undefined) onPick(slotTime(day, slot));
              }}
              onPointerMove={(event) => {
                if (event.pointerType === "touch") return;
                const slot = slotAt(event, column);
                setHover(slot === undefined ? undefined : { column, slot });
              }}
              onPointerLeave={() => setHover(undefined)}
            >
              {/* Time already gone (part of today) is greyed and can't be picked. */}
              {goneIn(day) > 0 && <div className="due-planner-gone" style={{ height: percent(goneIn(day)) }} />}
              {Array.from({ length: SLOTS / 2 + 1 }, (_, half) => (
                <div
                  key={half}
                  className={half % 2 === 0 ? "due-planner-line" : "due-planner-line half"}
                  style={{ top: percent(half / (SLOTS / 2)) }}
                />
              ))}
              {hover?.column === column && (
                <Marker className="hover" fraction={hover.slot / SLOTS} label={timeText(slotTime(day, hover.slot))} />
              )}
              {showChosen && chosenColumn === column && (
                <Marker className="chosen" fraction={chosenFraction} label={`${name} ${timeText(chosen!)}`} />
              )}
            </div>
          );
        })}
        {/* Under the right arrow: empty. */}
        <span />
      </div>
    </div>
  );
}

const timeText = (date: Date) => `${two(date.getHours())}:${two(date.getMinutes())}`;

/** A line across a column at a time, with a label on it (under the line near the top, so it isn't cut off). */
function Marker({ className, fraction, label }: { className: string; fraction: number; label: string }) {
  return (
    <div className={`due-planner-marker ${className}`} style={{ top: percent(fraction) }}>
      <span className={fraction < 0.08 ? "below" : undefined}>{label}</span>
    </div>
  );
}
