import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/**
 * The website's pages, each with its own address so the back button works. A page of a team's notebook
 * (its notes, Settings and so on: see `TEAM_PAGES`) has the team's id in `team`, and its address starts
 * `/team/<id>` (see Specs/teams.md). Without one, it's the person's own (Personal) notebook.
 */
export type Page = PageOf & { team?: number };

/** The pages that can show a team's notebook, rather than only the person's own. */
const TEAM_PAGES: ReadonlySet<string> = new Set(["notes", "settings", "history", "conversation", "category", "tab", "templates", "template"]);

/**
 * The team whose notebook the app shows (set by the app), so a page that doesn't say (a Settings link, or
 * "← Notes" from the Teams page) stays in it.
 */
let shownTeam: number | undefined;

export function setShownTeam(team: number | undefined) {
  shownTeam = team;
}

/** Each account's last tab in this browser, by account ("personal" or the team's id), for switching back to it. */
const LAST_TABS_KEY = "nwsnotes.lastTabs";

function lastTabs(): Record<string, number> {
  try {
    const stored = JSON.parse(localStorage.getItem(LAST_TABS_KEY) ?? "{}") as unknown;
    return stored && typeof stored === "object" ? (stored as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/** The tab an account's notes were last on in this browser ("All", undefined, the first time). */
export function lastTabOf(team: number | undefined): number | undefined {
  const tab = lastTabs()[team ?? "personal"];
  return typeof tab === "number" ? tab : undefined;
}

/** Remembers the tab an account's notes are on (a temporary tab, which won't be there later, as "All"). */
export function rememberLastTab(team: number | undefined, tab: number | undefined) {
  const tabs = lastTabs();
  const key = String(team ?? "personal");
  const next = tab !== undefined && tab > 0 ? tab : undefined;
  if (tabs[key] === next) return;
  if (next === undefined) delete tabs[key];
  else tabs[key] = next;
  try {
    localStorage.setItem(LAST_TABS_KEY, JSON.stringify(tabs));
  } catch {
    // Switching then opens on "All".
  }
}

/** Whether a page belongs to a notebook, and so can be a team's (the others are always the person's own: their password, the Teams page...). */
export function isTeamPage(name: Page["name"]): boolean {
  return TEAM_PAGES.has(name);
}

type PageOf =
  /**
   * The notes, on a tab (undefined for "All"), with the long note open in the editor, if any ("new"
   * for one whose title hasn't been accepted yet). Each tab change, and each long note opened, is a
   * new history entry, so Back goes to the tab, or out of the note, before.
   */
  | { name: "notes"; tab?: number; note?: number | "new" }
  | { name: "settings" }
  /** The history of changes, where earlier states can be gone back to. */
  | { name: "history" }
  /** The Conversation page: speaking commands to nwsnotes and hearing its replies (see Specs/conversation.md). */
  | { name: "conversation" }
  /** Changing your own password. */
  | { name: "password" }
  /** Your own display name, initials and login email (changed by a link emailed to the new one). */
  | { name: "account" }
  /** The admin's users page. */
  | { name: "users" }
  /** The teams you're in, creating one, and changing who is in them (see Specs/teams.md). */
  | { name: "teams" }
  /** The server's recent errors (admins only). */
  | { name: "serverLog" }
  /** Adding (id "new") or editing a category. */
  | { name: "category"; id: number | "new" }
  /**
   * Adding (id "new"), pinning a long note as a new tab (id "new-note") or editing a tab; "all" is the
   * built-in tab, whose only setting is where it shows.
   */
  | { name: "tab"; id: number | "new" | "new-note" | "new-menu" | "all" }
  /** The Manage Templates page: the list of templates (see Specs/templates.md). */
  | { name: "templates" }
  /** Adding (id "new") or editing a template. */
  | { name: "template"; id: number | "new" };

/**
 * A page's address, for links: a notebook's page that doesn't name its team is in the account the app
 * shows (so a tab's link in a team opens the team's tab in a new browser tab, too).
 */
export function pathFor(page: Page): string {
  return exactPathFor(page.team === undefined ? { ...page, team: shownTeam } : page);
}

/** A page's address, exactly as given: without `team`, the person's own (Personal) one. */
export function exactPathFor(page: Page): string {
  const path = personalPathFor(page);
  if (page.team === undefined || !isTeamPage(page.name)) return path;
  // "/" becomes "/team/5/", "/?tab=3" "/team/5/?tab=3" and "/settings" "/team/5/settings".
  return `/team/${page.team}${path}`;
}

function personalPathFor(page: Page): string {
  switch (page.name) {
    case "notes": {
      const query = [page.tab !== undefined && `tab=${page.tab}`, page.note !== undefined && `note=${page.note}`].filter(Boolean);
      return query.length > 0 ? `/?${query.join("&")}` : "/";
    }
    case "settings":
      return "/settings";
    case "history":
      return "/history";
    case "conversation":
      return "/conversation";
    case "password":
      return "/settings/password";
    case "account":
      return "/settings/account";
    case "users":
      return "/settings/users";
    case "teams":
      return "/teams";
    case "serverLog":
      return "/settings/server-errors";
    case "category":
      return `/settings/categories/${page.id}`;
    case "tab":
      return `/settings/tabs/${page.id}`;
    case "templates":
      return "/settings/templates";
    case "template":
      return `/settings/templates/${page.id}`;
  }
}

/** The page at an address (its path and query, e.g. "/?tab=3", or a team's "/team/5/?tab=3"). */
export function pageFromAddress(pathname: string, search: string): Page {
  const team = /^\/team\/(\d+)(\/.*)?$/.exec(pathname);
  if (team) {
    const page = personalPageFromAddress(team[2] ?? "/", search);
    // A page that isn't a notebook's (e.g. "/team/5/teams") is the team's notes.
    return isTeamPage(page.name) ? { ...page, team: Number(team[1]) } : { name: "notes", team: Number(team[1]) };
  }
  return personalPageFromAddress(pathname, search);
}

function personalPageFromAddress(pathname: string, search: string): Page {
  if (pathname === "/settings") return { name: "settings" };
  if (pathname === "/history") return { name: "history" };
  if (pathname === "/conversation") return { name: "conversation" };
  if (pathname === "/settings/password") return { name: "password" };
  // The account page's own address, and those of the pages it took the place of (changing the name, and the email).
  if (pathname === "/settings/account" || pathname === "/settings/name" || pathname === "/settings/email") return { name: "account" };
  if (pathname === "/settings/users") return { name: "users" };
  if (pathname === "/teams") return { name: "teams" };
  if (pathname === "/settings/server-errors") return { name: "serverLog" };
  if (pathname === "/settings/tabs/all") return { name: "tab", id: "all" };
  if (pathname === "/settings/templates") return { name: "templates" };
  const template = /^\/settings\/templates\/(new|\d+)$/.exec(pathname);
  if (template) return { name: "template", id: template[1] === "new" ? "new" : Number(template[1]) };
  // Category -2 is "Shared with me" (its tags' order and colours).
  const match = /^\/settings\/(categories|tabs)\/(new-note|new-menu|new|-?\d+)$/.exec(pathname);
  if (match) {
    const id = match[2] === "new-note" ? "new-note" : match[2] === "new-menu" ? "new-menu" : match[2] === "new" ? "new" : Number(match[2]);
    // Only tabs can pin a note.
    if (match[1] === "categories") return id === "new-note" || id === "new-menu" ? { name: "settings" } : { name: "category", id };
    return { name: "tab", id };
  }
  const params = new URLSearchParams(search);
  const tab = params.get("tab");
  const note = params.get("note");
  return {
    name: "notes",
    // A negative id is a temporary tab's (see temporaryTabs.ts).
    ...(tab !== null && /^-?\d+$/.test(tab) && { tab: Number(tab) }),
    ...(note === "new" ? { note: "new" as const } : note !== null && /^-?\d+$/.test(note) && { note: Number(note) }),
  };
}

function currentPage(): Page {
  return pageFromAddress(window.location.pathname, window.location.search);
}

function currentAddress(): string {
  return window.location.pathname + window.location.search;
}

/**
 * Each history entry we add remembers the address it was opened from, and its place in the history (0
 * for the first, counting up), so going back or forward can be undone while it's blocked.
 */
interface HistoryState {
  from?: string;
  index?: number;
  /**
   * Set on the two entries either side of "Open tab alongside" (see Specs/long-form.md): Back to the
   * one before goes back to one tab, and Forward to the one after goes side by side again, with its columns.
   */
  layout?: EntryLayout;
}

/** How an entry was shown, for going back or forward to it: one tab, or side by side with these columns ("All" is null). */
export type EntryLayout = "one-tab" | { columns: (number | null)[] };

/** Where `navigate` puts a page in the history. */
export interface NavigateOptions {
  /** In place of the current entry. */
  replace?: boolean;
  /** Always a new history entry (changing tab, opening a note), never going back to the page this one came from. */
  newEntry?: boolean;
  /**
   * A new entry shown this way, even at the same address, with the current entry marked as `from` (see
   * `HistoryState.layout`).
   */
  layout?: { from: EntryLayout; to: EntryLayout };
  /**
   * The account to show: a team's id, or "personal". Without it, a notebook's page stays in the account
   * the app shows (so a tab or a Settings link in a team stays in the team), unless the page names its team.
   */
  account?: number | "personal";
}

function historyState(): HistoryState {
  return (window.history.state as HistoryState | null) ?? {};
}

/**
 * The current page, and a function to go to another one. While `blocked` holds true (a note is being
 * edited, or notes are being selected, so the tabs can't be used), Back and Forward are undone: the page
 * stays as it is. Entries `skip` says are gone (a long note deleted by its Cancel) are passed over,
 * Back or Forward going on to the next; at the end of the history, the note is left out instead.
 */
export function usePage(
  blocked?: RefObject<boolean>,
  skip?: RefObject<((page: Page) => boolean) | undefined>,
  onLayout?: RefObject<((layout: EntryLayout, page: Page) => void) | undefined>,
): [Page, (page: Page, options?: NavigateOptions) => void] {
  const [page, setPage] = useState<Page>(currentPage);
  /** The current entry's place in the history. */
  const index = useRef(historyState().index ?? 0);
  /** Set while going back to where we were after a blocked Back or Forward. */
  const restoring = useRef(false);
  /** While passing over a gone entry: in case there's nothing beyond it, which the browser doesn't say. */
  const skipTimer = useRef<number>(undefined);

  useEffect(() => {
    // The entry the page opened on gets its place, so later ones count on from it.
    window.history.replaceState({ ...historyState(), index: index.current }, "");
    const onPopState = () => {
      window.clearTimeout(skipTimer.current);
      const now = historyState().index ?? 0;
      if (restoring.current) {
        restoring.current = false;
        index.current = now;
        return;
      }
      if (blocked?.current && now !== index.current) {
        restoring.current = true;
        window.history.go(index.current - now);
        return;
      }
      const next = currentPage();
      if (skip?.current?.(next)) {
        const step = now < index.current ? -1 : 1;
        index.current = now;
        // Nothing beyond it (the browser doesn't say, so no move soon): back to where we were, as if Back or
        // Forward did nothing.
        skipTimer.current = window.setTimeout(() => {
          restoring.current = true;
          window.history.go(-step);
        }, 500);
        window.history.go(step);
        return;
      }
      // Back or Forward to another account's page: the app opens afresh on it (see `navigate`).
      if (isTeamPage(next.name) && next.team !== shownTeam) {
        window.location.reload();
        return;
      }
      index.current = now;
      const layout = historyState().layout;
      if (layout) onLayout?.current?.(layout, next);
      setPage(next);
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.clearTimeout(skipTimer.current);
    };
  }, [blocked, skip, onLayout]);

  const navigate = useCallback((requested: Page, options?: NavigateOptions) => {
    const account = options?.account ?? requested.team ?? shownTeam;
    const { team: _team, ...rest } = requested;
    const next: Page = isTeamPage(requested.name) && typeof account === "number" ? { ...rest, team: account } : rest;
    const path = exactPathFor(next);
    // Another account's page (switching to a team, or back to Personal): the app opens afresh on it, so
    // nothing of one account's (what's shown, or changes waiting to be sent) can mix with another's.
    if (isTeamPage(next.name) && next.team !== shownTeam) {
      window.location.assign(path);
      return;
    }
    if (options?.layout) {
      window.history.replaceState({ ...historyState(), index: index.current, layout: options.layout.from } satisfies HistoryState, "");
      index.current += 1;
      window.history.pushState({ from: currentAddress(), index: index.current, layout: options.layout.to } satisfies HistoryState, "", path);
    } else if (options?.replace) {
      // Still remembering where it was opened from.
      window.history.replaceState({ ...historyState(), index: index.current } satisfies HistoryState, "", path);
    } else if (!options?.newEntry && historyState().from === path) {
      // Going back to the page this one was opened from: go back, as Android's back button would.
      window.history.back();
      return;
    } else if (currentAddress() !== path) {
      index.current += 1;
      window.history.pushState({ from: currentAddress(), index: index.current } satisfies HistoryState, "", path);
    }
    setPage(next);
  }, []);

  return [page, navigate];
}
