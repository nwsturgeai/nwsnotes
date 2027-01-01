import { useCallback, useEffect, useState } from "react";

/*
 * Settings remembered on this device in local storage (each device has its own), such as stylus mode.
 * Storage can be unavailable (e.g. blocked site data); a setting then lasts until the page is reloaded.
 * Every place using a setting sees a change made in another straight away (e.g. the pen thickness,
 * chosen in the long editor while its canvas is drawing).
 */

/** Sent on the window when a device setting changes: its key and new stored value. */
const SETTING_CHANGED = "nwsnotes-setting-changed";

export function useDeviceSetting<T>(key: string, read: (stored: string | null) => T, write: (value: T) => string): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      return read(window.localStorage.getItem(key));
    } catch {
      return read(null);
    }
  });

  useEffect(() => {
    function changed(event: Event) {
      const { key: changedKey, stored } = (event as CustomEvent<{ key: string; stored: string }>).detail;
      if (changedKey === key) setValue(read(stored));
    }
    window.addEventListener(SETTING_CHANGED, changed);
    return () => window.removeEventListener(SETTING_CHANGED, changed);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` is a fresh function each render, but always reads the same way for a key.
  }, [key]);

  const set = useCallback(
    (next: T) => {
      const stored = write(next);
      try {
        window.localStorage.setItem(key, stored);
      } catch {
        // See above.
      }
      window.dispatchEvent(new CustomEvent(SETTING_CHANGED, { detail: { key, stored } }));
    },
    [key, write],
  );

  return [value, set];
}

const onOff = (on: boolean) => (on ? "on" : "off");

/** Whether stylus mode is on. */
export function useStylusMode(): [boolean, (on: boolean) => void] {
  return useDeviceSetting("nwsnotes.stylusMode", (stored) => stored === "on", onOff);
}

/** Whether the add/edit area shows every tag as a pill (full-tag-list mode) instead of dropdowns. */
export function useFullTagList(): [boolean, (on: boolean) => void] {
  // Expanded unless this device has chosen to collapse it.
  return useDeviceSetting("nwsnotes.fullTagList", (stored) => stored !== "off", onOff);
}

/** The add/edit area's two standard heights (px): short, and tall (full-tag-list mode). */
export const SHORT_AREA_HEIGHT = 150;
export const TALL_AREA_HEIGHT = 250;
/** From this height (px) up, the add/edit area is expanded (full-tag-list mode), with its extra buttons. */
export const EXPANDED_AREA_HEIGHT = 180;

/**
 * A height the add/edit area has been dragged to (px), or undefined while it's at one of the standard
 * heights (chosen by `useFullTagList`).
 */
export function useCustomAreaHeight(): [number | undefined, (height: number | undefined) => void] {
  return useDeviceSetting(
    "nwsnotes.addAreaHeight",
    (stored) => {
      const height = stored ? Number(stored) : NaN;
      return Number.isFinite(height) && height > 0 ? Math.round(height) : undefined;
    },
    (height) => (height === undefined ? "" : String(Math.round(height))),
  );
}

/** Whether the left tab strip is hidden (by the eye button above it). One setting for every tab. */
export function useLeftTabsHidden(): [boolean, (on: boolean) => void] {
  return useDeviceSetting("nwsnotes.leftTabsHidden", (stored) => stored === "on", onOff);
}

/** Whether the filter row is collapsed to its first line (when it wraps onto more). One setting for every tab. */
export function useFilterRowCollapsed(): [boolean, (on: boolean) => void] {
  return useDeviceSetting("nwsnotes.filterRowCollapsed", (stored) => stored === "on", onOff);
}

/** The Columns setting: always one column, or as many as fit at least this wide. */
export type ColumnsChoice = "single" | "wide" | "medium" | "narrow";

/** The Columns setting's choices, in the order Settings shows them, with each one's smallest column width (px). */
export const COLUMN_CHOICES: { value: ColumnsChoice; label: string; minWidth?: number }[] = [
  { value: "single", label: "Single" },
  { value: "wide", label: "Wide", minWidth: 500 },
  { value: "medium", label: "Medium", minWidth: 400 },
  { value: "narrow", label: "Narrow", minWidth: 300 },
];

/** Numbers saved before (1 to 5 columns), as the choice in the same place. */
const OLD_COLUMNS: Record<string, ColumnsChoice> = { "1": "single", "2": "wide", "3": "medium", "4": "narrow", "5": "narrow" };

/** The Columns setting (default Medium). */
export function useColumns(): [ColumnsChoice, (choice: ColumnsChoice) => void] {
  return useDeviceSetting<ColumnsChoice>(
    "nwsnotes.columns",
    (stored) => COLUMN_CHOICES.find((choice) => choice.value === stored)?.value ?? OLD_COLUMNS[stored ?? ""] ?? "medium",
    String,
  );
}

/**
 * How many columns a list this wide (px) is split into: one for Single; otherwise as many as fit at
 * the choice's smallest width (at least one, with no upper limit; the app is at most 1280px wide).
 * The smallest width grows with the Zoom setting, so bigger text gets fewer, wider columns.
 */
export function columnCount(choice: ColumnsChoice, width: number, zoom = 1): number {
  const minWidth = COLUMN_CHOICES.find((option) => option.value === choice)?.minWidth;
  return minWidth ? Math.max(1, Math.floor(width / (minWidth * zoom))) : 1;
}

/** The Zoom setting's range and step, in percent (default 100%). */
export const ZOOM_MIN = 80;
export const ZOOM_MAX = 160;
export const ZOOM_STEP = 10;
export const ZOOM_DEFAULT = 100;
const ZOOM_KEY = "nwsnotes.zoom";

/** A zoom (percent) rounded to the nearest step, within the range. */
export function steppedZoom(percent: number): number {
  const stepped = Math.round(percent / ZOOM_STEP) * ZOOM_STEP;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, stepped));
}

/**
 * The Zoom setting (percent, default 100): the size of the app's text, and so of everything measured
 * from it (rem). Changed in Settings or by pinching the notes page. See `applyZoom`.
 */
export function useZoom(): [number, (percent: number) => void] {
  return useDeviceSetting(
    ZOOM_KEY,
    (stored) => {
      const percent = Number(stored);
      return stored && Number.isFinite(percent) ? steppedZoom(percent) : ZOOM_DEFAULT;
    },
    (percent) => String(steppedZoom(percent)),
  );
}

/**
 * Sizes the app's text for a zoom (percent): the root font size, which everything sized in rem follows.
 * Unlike the browser's pinch-zoom, which magnifies the page so its edges go off the screen, the page is
 * laid out again at the new size, so every control stays in view.
 */
export function applyZoom(percent: number) {
  document.documentElement.style.fontSize = percent === ZOOM_DEFAULT ? "" : `${(16 * percent) / 100}px`;
}

/** The saved zoom, read straight from storage (before React has started, so the page never shows at the wrong size). */
export function storedZoom(): number {
  try {
    const percent = Number(window.localStorage.getItem(ZOOM_KEY));
    return percent ? steppedZoom(percent) : ZOOM_DEFAULT;
  } catch {
    return ZOOM_DEFAULT;
  }
}

/** Whether each tab shows its number of notes, e.g. "All (153)" (default off). */
export function useTabCounts(): [boolean, (on: boolean) => void] {
  return useDeviceSetting("nwsnotes.tabCounts", (stored) => stored === "on", onOff);
}

/** Where the link to the Conversation page goes: the tabs' "…" menu, or a tab of its own in the top or the left tab strip. */
export type ConversationPlacement = "menu" | "top" | "left";

/** The Conversation setting's choices, in the order Settings shows them. */
export const CONVERSATION_PLACEMENTS: { value: ConversationPlacement; label: string }[] = [
  { value: "menu", label: "Menu" },
  { value: "top", label: "Top" },
  { value: "left", label: "Left" },
];

/** The Conversation setting (default: in the "…" menu only). */
export function useConversationPlacement(): [ConversationPlacement, (placement: ConversationPlacement) => void] {
  return useDeviceSetting<ConversationPlacement>(
    "nwsnotes.conversationPlacement",
    (stored) => CONVERSATION_PLACEMENTS.find((choice) => choice.value === stored)?.value ?? "menu",
    String,
  );
}

/** The pen thicknesses to choose from, in CSS pixels. */
export const PEN_WIDTHS = [1.5, 2.5, 4.5] as const;
export const DEFAULT_PEN_WIDTH = 2.5;

/** The width new strokes are drawn with on every canvas (default 2.5; an unknown saved value counts as that). */
export function usePenWidth(): [number, (width: number) => void] {
  return useDeviceSetting(
    "nwsnotes.penWidth",
    (stored) => {
      const width = Number(stored);
      return (PEN_WIDTHS as readonly number[]).includes(width) ? width : DEFAULT_PEN_WIDTH;
    },
    String,
  );
}

/** The pen's usual colour. */
export const BLACK_PEN = "#000000";

/** The other pen colours to choose from (for long notes' handwriting): each dark enough to read on white. */
export const PEN_COLOURS = [
  { name: "Blue", value: "#1f5fd1" },
  { name: "Red", value: "#d0312d" },
  { name: "Green", value: "#1e8a3c" },
  { name: "Purple", value: "#7b3fbf" },
  { name: "Orange", value: "#d96a00" },
  { name: "Brown", value: "#8b5a2b" },
  { name: "Teal", value: "#0f8585" },
  { name: "Pink", value: "#d63384" },
] as const;

/**
 * The colour long notes' handwriting is drawn in, remembered on this device (default black; an
 * unknown saved value counts as black). Regular notes' handwritten titles are always black.
 */
export function usePenColour(): [string, (colour: string) => void] {
  return useDeviceSetting(
    "nwsnotes.penColour",
    (stored) => (PEN_COLOURS.some((colour) => colour.value === stored) ? stored! : BLACK_PEN),
    String,
  );
}

/** The highlighter colours to choose from: light, so writing stays readable over them. */
export const HIGHLIGHTER_COLOURS = [
  { name: "Yellow", value: "#fff176" },
  { name: "Green", value: "#b9f6ca" },
  { name: "Blue", value: "#b3e5fc" },
  { name: "Pink", value: "#f8bbd0" },
  { name: "Orange", value: "#ffd8a8" },
  { name: "Purple", value: "#e1bee7" },
  { name: "Grey", value: "#e0e0e0" },
  { name: "Teal", value: "#b2ebe4" },
] as const;

/** The last highlighter colour chosen, remembered on this device (default yellow). */
export function useHighlighterColour(): [string, (colour: string) => void] {
  return useDeviceSetting(
    "nwsnotes.highlighterColour",
    (stored) => (HIGHLIGHTER_COLOURS.some((colour) => colour.value === stored) ? stored! : HIGHLIGHTER_COLOURS[0].value),
    String,
  );
}

/** How the Parent pop-up lists the long notes: in the notes' own order, or by title. */
export type ParentSort = "order" | "alphabetical";

const asStored = (sort: ParentSort) => sort;

/** The Parent pop-up's sort order (default: the notes' order), remembered on this device. */
export function useParentSort(): [ParentSort, (sort: ParentSort) => void] {
  return useDeviceSetting<ParentSort>("nwsnotes.parentSort", (stored) => (stored === "alphabetical" ? "alphabetical" : "order"), asStored);
}

/** Whether the Parent pop-up's "Filter by tag" section is open (default closed), remembered on this device. */
export function useParentTagsOpen(): [boolean, (on: boolean) => void] {
  return useDeviceSetting("nwsnotes.parentTagsOpen", (stored) => stored === "on", onOff);
}

/**
 * The tags ticked in the Parent pop-up's "Filter by tag" section (category id → tag ids; default none),
 * remembered on this device. A saved value that isn't one is treated as none; tags since deleted are ignored.
 */
export function useParentTagSelection(): [Record<number, number[]>, (selection: Record<number, number[]>) => void] {
  return useDeviceSetting<Record<number, number[]>>(
    "nwsnotes.parentTagSelection",
    (stored) => {
      try {
        const parsed: unknown = JSON.parse(stored ?? "{}");
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
        const selection: Record<number, number[]> = {};
        for (const [categoryId, tagIds] of Object.entries(parsed)) {
          if (Array.isArray(tagIds)) selection[Number(categoryId)] = tagIds.filter((id): id is number => typeof id === "number");
        }
        return selection;
      } catch {
        return {};
      }
    },
    (selection) => JSON.stringify(selection),
  );
}
