/*
 * The notes page's add/edit area height: the divider between the list and the area, dragged up or down
 * (or moved with the arrow keys), with chevron buttons over it to go back to the standard heights.
 */
import { useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faChevronDown, faChevronUp } from "@fortawesome/free-solid-svg-icons";
import { EXPANDED_AREA_HEIGHT, SHORT_AREA_HEIGHT, TALL_AREA_HEIGHT, useCustomAreaHeight, useFullTagList, useZoom } from "./stylusMode";
import "./AreaDivider.css";

/** The add/edit area can't be dragged shorter than this (px). */
const MIN_AREA_HEIGHT = 60;
/** Room (px) always left above the add/edit area for the list when it's dragged taller. */
const MIN_LIST_ROOM = 120;
/** Dragged to within this many px of a standard height, the area snaps to it. */
const AREA_SNAP = 8;
/** The collapsed area's top border and its padding above and below (0.6rem each, at 16px), round its contents (px). */
const COLLAPSED_AREA_FRAME = 1 + 2 * 9.6;
/** An add/edit area button's height and the gap between two of them (px). */
const BUTTON_SIZE = 40;
const BUTTON_GAP = 2;

/**
 * How many buttons fit one under another in the collapsed add/edit area at this height (at least one):
 * three at the standard 150px. The expanded area's buttons wrap into more columns instead, so all show.
 */
export function collapsedButtonSlots(areaHeight: number): number {
  return Math.max(1, Math.floor((areaHeight - COLLAPSED_AREA_FRAME + BUTTON_GAP) / (BUTTON_SIZE + BUTTON_GAP)));
}

export interface AreaHeight {
  /** The add/edit area's height just now (px). */
  areaHeight: number;
  /** Whether the add/edit area is expanded (full-tag-list mode, with its extra buttons) just now: 180px or taller. */
  fullTagList: boolean;
  /** Whether its height can't be changed just now. */
  resizeDisabled: boolean;
  /** Dragging the divider with a mouse or stylus. */
  startResize: (event: ReactPointerEvent<HTMLDivElement>) => void;
  /** Moves the area's height by `step` px (the arrow keys), snapping to a standard height when near one, and remembers it. */
  nudge: (step: number) => void;
  /** Remembers the area's height: a standard one as the full-tag-list setting, any other as a custom height. */
  save: (height: number) => void;
  /** The two standard heights just now (px): they grow with the Zoom setting, so the bigger text still fits. */
  shortHeight: number;
  tallHeight: number;
}

/**
 * The add/edit area's height: dragged to (remembered on this device), or one of the two standard heights.
 * While a long note with handwritten details is open (`handwrittenLongForm`), the area is collapsed
 * (more room for the canvas) and can't be expanded; the remembered setting isn't changed, so it comes back
 * afterwards. `pageRef`: the page, measured to keep the list some room when the area is dragged taller.
 */
export function useAreaHeight({
  handwrittenLongForm,
  resizeDisabled,
  pageRef,
}: {
  handwrittenLongForm: boolean;
  resizeDisabled: boolean;
  pageRef: RefObject<HTMLElement | null>;
}): AreaHeight {
  const [fullTagListSetting, setFullTagList] = useFullTagList();
  // The standard heights, for the Zoom setting (a height dragged to stays as it was).
  const [zoom] = useZoom();
  const shortHeight = Math.round((SHORT_AREA_HEIGHT * zoom) / 100);
  const tallHeight = Math.round((TALL_AREA_HEIGHT * zoom) / 100);
  const expandedHeight = Math.round((EXPANDED_AREA_HEIGHT * zoom) / 100);
  /** A height the add/edit area has been dragged to (remembered on this device), if not a standard one. */
  const [customAreaHeight, setCustomAreaHeight] = useCustomAreaHeight();
  /** The height while the divider is being dragged (saved when it's let go). */
  const [dragAreaHeight, setDragAreaHeight] = useState<number>();
  /** The height chosen for the add/edit area: dragged to, or one of the two standard heights. */
  const chosenAreaHeight = dragAreaHeight ?? customAreaHeight ?? (fullTagListSetting ? tallHeight : shortHeight);
  /** The add/edit area's height just now (the short height, unless it's already lower, while a handwritten long note is open). */
  const areaHeight = handwrittenLongForm ? Math.min(shortHeight, chosenAreaHeight) : chosenAreaHeight;
  const fullTagList = !handwrittenLongForm && areaHeight >= expandedHeight;

  function clampAreaHeight(height: number) {
    const pageHeight = pageRef.current?.clientHeight ?? window.innerHeight;
    const max = Math.max(tallHeight, pageHeight - MIN_LIST_ROOM);
    return Math.round(Math.min(max, Math.max(MIN_AREA_HEIGHT, height)));
  }

  function snapAreaHeight(height: number) {
    for (const standard of [shortHeight, tallHeight]) {
      if (Math.abs(height - standard) <= AREA_SNAP) return standard;
    }
    return height;
  }

  function save(height: number) {
    if (height === shortHeight || height === tallHeight) {
      setFullTagList(height === tallHeight);
      setCustomAreaHeight(undefined);
    } else {
      setCustomAreaHeight(height);
    }
  }

  /**
   * Dragging the divider with a mouse or stylus (not a finger): up makes the area taller, down shorter.
   * Saved when it's let go.
   */
  function startResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (resizeDisabled || event.button !== 0 || event.pointerType === "touch") return;
    event.preventDefault();
    const handle = event.currentTarget;
    const pointerId = event.pointerId;
    const startY = event.clientY;
    const startHeight = areaHeight;
    let latest = startHeight;
    try {
      handle.setPointerCapture(pointerId);
    } catch {
      // Not capturable (e.g. the pointer already went): the drag still follows it over the handle.
    }
    function move(moveEvent: PointerEvent) {
      if (moveEvent.pointerId !== pointerId) return;
      latest = snapAreaHeight(clampAreaHeight(startHeight + startY - moveEvent.clientY));
      setDragAreaHeight(latest);
    }
    function end(endEvent: PointerEvent) {
      if (endEvent.pointerId !== pointerId) return;
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      if (latest !== startHeight) save(latest);
      setDragAreaHeight(undefined);
    }
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  return {
    areaHeight,
    fullTagList,
    resizeDisabled,
    startResize,
    nudge: (step) => save(snapAreaHeight(clampAreaHeight(areaHeight + step))),
    save,
    shortHeight,
    tallHeight,
  };
}

/**
 * The divider between the list and the add/edit area. `overEditor`: a one-tab long editor is open
 * above it.
 */
export function AreaDivider({ area, overEditor }: { area: AreaHeight; overEditor: boolean }) {
  const { areaHeight, resizeDisabled, shortHeight, tallHeight } = area;

  /**
   * The chevrons over the divider. At a standard height, one toggles to the other; dragged below the
   * short height or above the tall one, one goes back to it; dragged between them, one goes to each.
   */
  const areaToggle = (direction: "up" | "down", label: string, target: number, pressed?: boolean) => (
    <button
      key={direction}
      type="button"
      className="area-toggle"
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      // Not with a handwritten long note open (the area stays short for its canvas), nor in
      // while notes are selected, which needs the pills. With a typed long note it can be changed.
      disabled={resizeDisabled}
      onClick={() => area.save(target)}
    >
      <FontAwesomeIcon icon={direction === "up" ? faChevronUp : faChevronDown} />
    </button>
  );
  const areaToggles =
    areaHeight === shortHeight
      ? [areaToggle("up", "Show all tags", tallHeight, false)]
      : areaHeight === tallHeight
        ? [areaToggle("down", "Show tag dropdowns", shortHeight, true)]
        : areaHeight < shortHeight
          ? [areaToggle("up", "Grow to the short height", shortHeight)]
          : areaHeight > tallHeight
            ? [areaToggle("down", "Shrink to the tall height", tallHeight)]
            : [
                areaToggle("up", "Grow to the tall height", tallHeight),
                areaToggle("down", "Shrink to the short height", shortHeight),
              ];

  return (
    <div className={overEditor ? "area-divider over-editor" : "area-divider"}>
      <div
        className="area-resize"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize the add/edit area"
        aria-valuenow={areaHeight}
        aria-valuemin={MIN_AREA_HEIGHT}
        aria-disabled={resizeDisabled || undefined}
        tabIndex={resizeDisabled ? -1 : 0}
        onPointerDown={area.startResize}
        onKeyDown={(event) => {
          if (resizeDisabled) return;
          const step = event.key === "ArrowUp" ? 10 : event.key === "ArrowDown" ? -10 : 0;
          if (step === 0) return;
          event.preventDefault();
          area.nudge(step);
        }}
      />
      <div className="area-toggles">{areaToggles}</div>
    </div>
  );
}
