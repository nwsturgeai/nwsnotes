import { useEffect, useState } from "react";
import { useDeviceSetting } from "./stylusMode";

/*
 * Side-by-side tabs (see Specs/tabs.md): on a wide window, several tabs at once, one per column.
 * Here: the remembered setting, how many columns fit, and which tab goes in each column.
 */

/** A tab as a column holds it: its id, or null for "All". */
export type ColumnTab = number | null;

/** What's remembered on this device: whether the mode is on, the tab in each column, and which column is Active. */
export interface SideBySideSetting {
  on: boolean;
  tabs: ColumnTab[];
  active: number;
}

const OFF: SideBySideSetting = { on: false, tabs: [], active: 0 };

function read(stored: string | null): SideBySideSetting {
  if (!stored) return OFF;
  try {
    const value = JSON.parse(stored) as Partial<SideBySideSetting>;
    const tabs = Array.isArray(value.tabs) ? value.tabs.filter((tab): tab is ColumnTab => tab === null || Number.isInteger(tab)) : [];
    const active = Number.isInteger(value.active) && (value.active as number) >= 0 ? (value.active as number) : 0;
    return { on: value.on === true, tabs, active };
  } catch {
    return OFF;
  }
}

function write(value: SideBySideSetting): string {
  return JSON.stringify(value);
}

/** The side-by-side setting, remembered on this device (`nwsnotes.sideBySide`). */
export function useSideBySideSetting(): [SideBySideSetting, (value: SideBySideSetting) => void] {
  return useDeviceSetting("nwsnotes.sideBySide", read, write);
}

/** The narrowest a side-by-side column can be (px), like the Narrow Columns setting. */
export const SIDE_BY_SIDE_COLUMN_PX = 300;
/** The app is never wider than this (px), however wide the window (see --app-max-width). */
const APP_MAX_WIDTH_PX = 1280;

/** The app's width: the window's, up to 1280px. Worked out again whenever the window is resized. */
export function useAppWidth(): number {
  const measure = () => Math.min(document.documentElement.clientWidth, APP_MAX_WIDTH_PX);
  const [width, setWidth] = useState(measure);
  useEffect(() => {
    const resized = () => setWidth(measure());
    window.addEventListener("resize", resized);
    return () => window.removeEventListener("resize", resized);
  }, []);
  return width;
}

/** How many side-by-side columns fit in `width`, with `tabCount` tabs ("All" included): under 2, the mode isn't available. */
export function sideBySideColumnCount(width: number, tabCount: number): number {
  return Math.min(Math.floor(width / SIDE_BY_SIDE_COLUMN_PX), tabCount);
}

/**
 * The tab in each of `count` columns: the remembered ones, in order, leaving out tabs that are gone
 * (the same tab can be in several columns), then the first tabs not already shown (in `allTabs`' order,
 * "All" first) for the rest.
 */
export function columnTabs(remembered: ColumnTab[], allTabs: ColumnTab[], count: number): ColumnTab[] {
  const shown: ColumnTab[] = [];
  for (const tab of remembered) {
    if (shown.length >= count) break;
    if (allTabs.includes(tab)) shown.push(tab);
  }
  for (const tab of allTabs) {
    if (shown.length >= count) break;
    if (!shown.includes(tab)) shown.push(tab);
  }
  // With fewer tabs than columns (can't happen, as the count is limited by the tabs), repeat the first.
  while (shown.length < count && allTabs.length > 0) shown.push(allTabs[0]!);
  return shown;
}

/** Shows `tab` in column `index`, whether or not another column shows it too. */
export function chooseColumnTab(tabs: ColumnTab[], index: number, tab: ColumnTab): ColumnTab[] {
  const next = [...tabs];
  next[index] = tab;
  return next;
}
