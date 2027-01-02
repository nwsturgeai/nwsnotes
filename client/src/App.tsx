import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { ALL_TAB_NAME, LIFETIME_CATEGORY_ID, withNotesChanges, initialsOf, isMenuTab, tabBarEntries, noteMatchesFilters, noteMatchesTab, propertyContextOf, type Category, type Me, type Note, type NotesChanges, type NotesData, type Tab, type Template, type WhiteboardLabel, type WhiteboardNote, type WhiteboardRect } from "@nwsnotes/shared";
import { AppStatusContext, type AppStatus } from "./appStatusContext";
import { ApiError, api, cursorOf, setPageTeam } from "./api";
import { useUpdateReady } from "./appUpdate";
import { CategoryEditPage } from "./CategoryEditPage";
import { LifetimeStatesPage } from "./LifetimeStatesPage";
import { ConversationPage, type ConversationLine, type ConversationNote } from "./ConversationPage";
import { ErrorPage } from "./ErrorPage";
import { BLOCKED_HINT, barEntry, Header } from "./Header";
import { useLiveUpdates } from "./live";
import { LoginPage } from "./LoginPage";
import { NotesPage, type LayoutControl, type NotesSearch } from "./NotesPage";
import {
  allPendingCount,
  clearOfflineUser,
  forgetTeam,
  goOffline,
  isOffline,
  lastTeam,
  markOnline,
  offlineApi,
  probe,
  rememberData,
  savedData,
  savedUser,
  setOfflineHandlers,
  setOfflineUser,
  useOfflineState,
  withPending,
  canApplyChanges,
  loadedInFull,
} from "./offline";
import { NotebookContext, type Notebook } from "./notebookContext";
import { registerReminders, turnOffReminders } from "./reminders";
import { exactPathFor, isTeamPage, lastTabOf, pageFromAddress, pathFor, rememberLastTab, setShownTeam, usePage, type EntryLayout, type Page } from "./route";
import { HistoryPage } from "./HistoryPage";
import { PasswordPage } from "./PasswordPage";
import { AccountPage } from "./AccountPage";
import { UsersPage } from "./UsersPage";
import { TeamsPage } from "./TeamsPage";
import { ServerLogPage } from "./ServerLogPage";
import { SettingsPage, type SettingsSection } from "./SettingsPage";
import { takeShare } from "./shareTarget";
import { tabSharedOut } from "./sharingIcons";
import { applyZoom, useColumns, useConversationPlacement, useStylusMode, useTabCounts, useZoom } from "./stylusMode";
import { chooseColumnTab, columnTabs, sideBySideColumnCount, useAppWidth, useSideBySideSetting, type ColumnTab } from "./sideBySideSetting";
import type { TabEntry } from "./Header";
import { TabEditPage } from "./TabEditPage";
import { TemplateEditPage, TemplatesPage } from "./TemplatesPage";
import { TemplatesContext } from "./templatesContext";
import { mayNavigate } from "./unsavedWork";
import type { TagSelection } from "./TagPickers";
import { forgetTemporaryFilters, startTemporaryFilters } from "./extraFilters";
import { LONG_FORM_FILTER_ID } from "./parents";
import { isTemporaryTabId, newTemporaryTabId, temporaryTabAsTab, type TemporaryTab } from "./temporaryTabs";

/** The same empty list each time, so the editor isn't told the templates changed when there are none. */
const NO_TEMPLATES: readonly Template[] = [];
const NO_TABS: Tab[] = [];

type State =
  | { screen: "loading" }
  | { screen: "login"; notice?: string }
  | { screen: "notes"; data: NotesData; me: Me }
  /** The address names a team the person isn't in (see Specs/teams.md). */
  | { screen: "notMember"; me: Me }
  | { screen: "error"; error: unknown; when: Date };

/** A message to show once the app has opened afresh (it's kept for the reload, in this browser tab only). */
const NOTICE_KEY = "nwsnotes.notice";
/** Set once the app has opened in this browser tab, so later visits to "/" in it (Personal, Back) stay there. */
const TAB_OPENED_KEY = "nwsnotes.tabOpened";

/**
 * The account the app shows, decided once when it opens (switching account opens the app afresh: see
 * `navigate`): the team the address names, if it's a notebook's page, else the one last viewed on this
 * device. Opening plain "/" in a new browser tab (e.g. from the home screen icon) goes to the last account
 * viewed, on its last tab; within a tab, "/" is the person's own notes (choosing Personal, or Back to them).
 * `remembered`: it came from what this device last viewed, not from the address, so if the person is no
 * longer in that team, the app just opens on their Personal notes.
 */
/** The name of the page in the address (before the app has read it). */
function currentPageName(): Page["name"] {
  return pageFromAddress(window.location.pathname, window.location.search).name;
}

/** A team's Settings pages, which the site admin may open for any team (see Specs/teams.md). */
function isSettingsPage(name: Page["name"]): boolean {
  return name === "settings" || name === "category" || name === "tab";
}

function openingAccount(): { team: number | undefined; remembered: boolean } {
  const page = pageFromAddress(window.location.pathname, window.location.search);
  const last = lastTeam();
  let newTab = true;
  try {
    newTab = !sessionStorage.getItem(TAB_OPENED_KEY);
    sessionStorage.setItem(TAB_OPENED_KEY, "1");
  } catch {
    // Without session storage, every visit counts as a new tab's.
  }
  let opened: { team: number | undefined; remembered: boolean };
  if (!isTeamPage(page.name)) opened = { team: last, remembered: true };
  else if (newTab && page.team === undefined && window.location.pathname === "/" && !window.location.search && last !== undefined) {
    window.history.replaceState(window.history.state, "", pathFor({ name: "notes", team: last, tab: lastTabOf(last) }));
    opened = { team: last, remembered: true };
  } else opened = { team: page.team, remembered: false };
  setShownTeam(opened.team);
  setPageTeam(opened.team);
  return opened;
}

/** The longest logging out waits for this device's reminders to be turned off. */
const LOGOUT_REMINDERS_WAIT_MS = 3000;

/** No new-note tags chosen (one object, so it stays the same between renders). */
const NO_TAGS: TagSelection = {};

/** The pages a guest may open (see "Guests" in Specs/teams.md): others go back to the notes. */
const GUEST_PAGES: ReadonlySet<Page["name"]> = new Set(["notes", "conversation", "teams", "account"]);

/**
 * What changed in the notes since `cursor`, or undefined when everything must be loaded again: the server can't tell
 * (it restarted, say), or it answered with an error that isn't about reaching it, the login or the team, which the
 * full reload then deals with as it always has.
 */
async function noteChangesSince(cursor: string): Promise<Extract<NotesChanges, { cursor: string }> | undefined> {
  try {
    const changes = await api.getNoteChanges(cursor);
    return changes.full ? undefined : changes;
  } catch (error) {
    if (error instanceof ApiError && (error.isNetworkError || error.isUnauthorized || error.isNotFound)) throw error;
    return undefined;
  }
}

/** The `remembered` tabs beyond `columns`, for columns shown later (each once, and none `columns` show). */
function laterTabs(remembered: ColumnTab[], columns: ColumnTab[]): ColumnTab[] {
  return [...new Set(remembered.slice(columns.length))].filter((tab) => !columns.includes(tab));
}

/** A message from the server as a sentence: with a full stop unless it ends with one already (or "?" or "!"). */
function withFullStop(text: string): string {
  return /[.?!]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`;
}

export function App() {
  const [state, setState] = useState<State>({ screen: "loading" });
  // Before the page is read from the address, which this may change.
  const [opening] = useState(openingAccount);
  /** The team whose notes the app shows, or undefined for the person's own. */
  const team = opening.team;
  /** The team shown, as the person is in it (undefined for the site admin's view of a team they're not in). */
  const myTeam = state.screen === "notes" && team !== undefined ? state.me.teams?.find((other) => other.id === team) : undefined;
  /** The site admin is looking at the Settings of a team they're not in: nothing of its notes shows. */
  const outsider = state.screen === "notes" && team !== undefined && !myTeam;
  /** The team's name, kept for saying so if the person is taken out of it. */
  const teamName = useRef<string>(undefined);
  if (myTeam) teamName.current = myTeam.displayName;
  /** For the outsider (the site admin), the team's name, from the list of every team. */
  const [outsiderTeamName, setOutsiderTeamName] = useState<string>();
  useEffect(() => {
    if (!outsider || team === undefined) return;
    api
      .teams(true)
      .then((teams) => setOutsiderTeamName(teams.find((other) => other.id === team)?.displayName))
      .catch(() => undefined);
  }, [outsider, team]);
  /** Back and Forward do nothing while a note is being edited or notes selected (set below, once that's known). */
  const historyBlocked = useRef<boolean>(false);
  /** History entries to pass over (set by the notes page: long notes its Cancel deleted). */
  const historySkip = useRef<(page: Page) => boolean>(undefined);
  /** Back or Forward to an entry either side of "Open tab alongside" (set below, once side by side is known). */
  const historyLayout = useRef<(layout: EntryLayout, page: Page) => void>(undefined);
  const [page, navigate] = usePage(historyBlocked, historySkip, historyLayout);
  const [stylusMode, setStylusMode] = useStylusMode();
  const [columns, setColumns] = useColumns();
  const [showTabCounts, setShowTabCounts] = useTabCounts();
  const [conversationPlacement, setConversationPlacement] = useConversationPlacement();
  // The Zoom setting sizes the app's text (on every page; changed in Settings or by pinching the notes page).
  const [zoom] = useZoom();
  useLayoutEffect(() => applyZoom(zoom), [zoom]);
  const [refreshError, setRefreshError] = useState<string>();
  /**
   * The selected tab's id, or undefined for "All": the notes page's address says which ("/?tab=3"), so
   * each tab change is a history entry. On other pages (Settings) it's the tab the notes were last on.
   */
  const lastNotes = useRef<Page & { name: "notes" }>({ name: "notes" });
  if (page.name === "notes") lastNotes.current = page;
  // Each account's tab, for switching back to it.
  useEffect(() => {
    if (page.name === "notes" && state.screen === "notes" && !outsider) rememberLastTab(team, page.tab);
  }, [page, state.screen, outsider, team]);
  const selectedTabId = lastNotes.current.tab;
  /** The new-note tag dropdowns' selections, for the tab they were made on; kept until the page is reloaded or the tab changes. */
  const [tagState, setTagState] = useState<{ tabId: number | undefined; selection: TagSelection }>({ tabId: undefined, selection: {} });
  const tagSelection = tagState.tabId === selectedTabId ? tagState.selection : NO_TAGS;
  const setTagSelection = useCallback((selection: TagSelection) => setTagState({ tabId: selectedTabId, selection }), [selectedTabId]);
  // Changing tab (by Back too) resets them (the tab's locked tags are applied on top).
  useEffect(() => {
    setTagState((prev) => (prev.tabId === selectedTabId ? prev : { tabId: selectedTabId, selection: {} }));
  }, [selectedTabId]);
  /**
   * The note being edited, as it was when editing started (live updates don't change an open edit).
   * While set, the tabs, the account menu's Settings and the other notes' edit icons are blocked.
   */
  const [editingNote, setEditingNote] = useState<Note>();
  /** Tag changes for notes selected in edit-order mode wait to be accepted: the tabs and the account menu's Settings are blocked, as during an edit. */
  const [bulkPending, setBulkPending] = useState(false);
  /** The notes page has unsaved work, so the "new version" notice (whose Reload would lose it) is hidden. */
  const [notesUnsaved, setNotesUnsaved] = useState(false);
  /** A note or long note is open, or notes are being selected: the Undo button is greyed out. */
  const [undoBlocked, setUndoBlocked] = useState(false);
  /** The note being edited has no title (or is being saved), so nothing else can be used until it's finished. */
  const [editLocked, setEditLocked] = useState(false);
  /** The tabs and the account menu's Settings are blocked: while an edit can't be saved by using them (see NotesPage), or while tag changes for selected notes wait. */
  const tabsBlocked = (editingNote !== undefined && editLocked) || bulkPending;
  // While a note is being edited (whose tabs save it first) or tag changes for selected notes wait, Back and Forward
  // do nothing, rather than change tab under the edit or the selection.
  historyBlocked.current = page.name === "notes" && (editingNote !== undefined || bulkPending);
  const updateReady = useUpdateReady();
  /** Numbers each background reload, so only the newest one's result is used. */
  const latestRefresh = useRef(0);
  /** Whether the person is a guest, for callbacks that don't otherwise need who they are. */
  const guestRef = useRef(false);
  const refreshInProgress = useRef(false);
  /**
   * Where the notes shown are up to on the server, so a reload can ask for only what changed since (see
   * Specs/offline-and-updates.md, "Only what changed"). None when they came from this device's offline copy.
   */
  const notesCursor = useRef<string | undefined>(undefined);

  const offlineState = useOfflineState();
  /** The Conversation page's lines: kept while moving around the app, until the page is reloaded. */
  const [conversation, setConversation] = useState<ConversationLine[]>([]);
  /** The Conversation page's current note, with the tab it was current on: kept the same way. */
  const [conversationNote, setConversationNote] = useState<ConversationNote>();
  /** The notes page's search, kept here so a search by voice shows there too (not remembered after a reload). */
  const [search, setSearch] = useState<NotesSearch>({ on: false, text: "" });
  /** Redraws after the Conversation page changes the selected tab (kept in `lastNotes`, a ref). */
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  /** A short message for the notes page after a sync ("3 offline changes saved"). */
  const [syncNotice, setSyncNotice] = useState<{ text: string; error?: boolean; sticky?: boolean; key: number }>();

  /**
   * Loads everything at startup (and after logging in). If the server can't be reached, the app
   * opens offline from the copy saved on this device; only without one is the error page shown.
   * Changes still waiting to be sent are always laid over what's loaded.
   */
  const loadNotes = useCallback(async () => {
    setState({ screen: "loading" });
    setRefreshError(undefined);
    // Who is logged in decides which offline copy and outbox are this user's, so that comes first.
    const notesRequest = api.getNotes();
    notesRequest.catch(() => undefined);
    let me: Me | undefined;
    try {
      me = await api.me();
      // A guest has no notes of their own: they always see one of their teams (the one last viewed here, or the first).
      if (me.guest && (team === undefined || !me.teams?.some((other) => other.id === team))) {
        const teams = me.teams ?? [];
        const to = teams.find((other) => other.id === lastTeam())?.id ?? teams[0]?.id;
        if (to === undefined) {
          setState({ screen: "login" });
          return;
        }
        if (team !== undefined) await forgetTeam(team);
        window.location.replace(exactPathFor({ name: "notes", team: to, tab: lastTabOf(to) }));
        return;
      }
      // A team they're not in (the site admin may open any team's Settings, though not its notes).
      if (team !== undefined && !me.teams?.some((other) => other.id === team) && !(me.admin && isSettingsPage(currentPageName()))) {
        // Whatever this device kept of it goes (and so the app doesn't open on it again).
        await forgetTeam(team);
        if (opening.remembered) window.location.replace("/");
        else setState({ screen: "notMember", me });
        return;
      }
      await setOfflineUser(me, team);
      const data = await notesRequest;
      notesCursor.current = cursorOf(data);
      loadedInFull();
      setState({ screen: "notes", data: withPending(data), me });
      markOnline();
      // Guests don't get reminders (they have no Settings to turn them on in).
      if (!me.guest) registerReminders();
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        setState({ screen: "login" });
        return;
      }
      // The team has gone from under them (taken out between the two requests).
      if (team !== undefined && me && error instanceof ApiError && error.isNotFound) {
        setState({ screen: "notMember", me });
        return;
      }
      // Offline: the copy saved on this device for whoever was last logged in here.
      const user = me ?? savedUser();
      let saved: NotesData | undefined;
      if (user && error instanceof ApiError && error.isNetworkError) {
        await setOfflineUser(user, team);
        saved = await savedData();
      }
      if (user && saved) {
        notesCursor.current = undefined;
        goOffline();
        setState({ screen: "notes", data: withPending(saved), me: user });
      } else {
        setState({ screen: "error", error, when: new Date() });
      }
    }
    // Only when the app opens: switching account opens it afresh.
  }, [team, opening.remembered]);

  /**
   * Taken out of the team shown (or it can't be found any more): its copy goes from this device, and the
   * app opens afresh on the person's Personal notes, saying why.
   */
  const leftTeam = useCallback(
    async (name: string | undefined) => {
      if (team === undefined) return;
      await forgetTeam(team);
      try {
        // A guest goes to another of their teams (the app, opening on "/", chooses one).
        sessionStorage.setItem(
          NOTICE_KEY,
          guestRef.current ? `You're no longer in ${name ?? "that team"}.` : `You're no longer in ${name ?? "that team"}, so you're back in your Personal notes.`,
        );
      } catch {
        // Then it just switches.
      }
      window.location.replace(exactPathFor({ name: "notes", tab: lastTabOf(undefined) }));
    },
    [team],
  );

  /**
   * Reloads notes and categories in the background: no "Loading...", and a failure only shows a notice.
   * Offline there's nothing to reload, so it just lays the waiting changes over what's shown.
   */
  const refreshNotes = useCallback(async () => {
    if (isOffline()) {
      setState((prev) => (prev.screen === "notes" ? { ...prev, data: withPending(prev.data) } : prev));
      // A reload is also asked for when the live-update connection comes back, so check for the server.
      void probe();
      return;
    }
    const thisRefresh = ++latestRefresh.current;
    refreshInProgress.current = true;
    try {
      // Who is logged in too, as an admin's count of account requests waiting may have changed.
      const meRequest = api.me().catch(() => undefined);
      // Only what changed since the notes shown, when the server can tell; otherwise everything.
      const since = canApplyChanges() ? notesCursor.current : undefined;
      const changes = since === undefined ? undefined : await noteChangesSince(since);
      const data = changes ? undefined : await api.getNotes();
      const me = await meRequest;
      if (thisRefresh !== latestRefresh.current) return;
      if (team !== undefined && me && !me.admin && !me.teams?.some((other) => other.id === team)) {
        await leftTeam(teamName.current);
        return;
      }
      setRefreshError(undefined);
      if (data) {
        notesCursor.current = cursorOf(data);
        loadedInFull();
        setState((prev) => (prev.screen === "notes" ? { ...prev, data: withPending(data), me: me ?? prev.me } : prev));
      } else if (changes && notesCursor.current === since) {
        // (Not if the notes were loaded afresh meanwhile: these changes are from before.)
        notesCursor.current = changes.cursor;
        setState((prev) => (prev.screen === "notes" ? { ...prev, data: withPending(withNotesChanges(prev.data, changes)), me: me ?? prev.me } : prev));
      }
      markOnline();
    } catch (error) {
      if (thisRefresh !== latestRefresh.current) return;
      if (error instanceof ApiError && error.isUnauthorized) {
        setState({ screen: "login" });
      } else if (team !== undefined && error instanceof ApiError && error.isNotFound) {
        await leftTeam(teamName.current);
      } else if (error instanceof ApiError && error.isNetworkError) {
        // Not an error to report: the offline icon shows it, and the app checks for the server.
        goOffline();
      } else {
        setRefreshError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (thisRefresh === latestRefresh.current) refreshInProgress.current = false;
    }
  }, [team, leftTeam]);

  // What's shown is saved on this device, for opening the app offline.
  useEffect(() => {
    if (state.screen === "notes") rememberData(state.data);
  }, [state]);

  // Going offline clears any "couldn't load" notice: the offline icon says it instead.
  useEffect(() => {
    if (offlineState.offline) setRefreshError(undefined);
  }, [offlineState.offline]);

  // This device couldn't save its offline copy (or its waiting changes): said once each time it starts failing.
  useEffect(() => {
    if (offlineState.storageFailed) {
      setSyncNotice({
        text: "This device couldn't save its offline copy of your notes (its storage may be full). Notes opened offline may be out of date.",
        error: true,
        key: Date.now(),
      });
    }
  }, [offlineState.storageFailed]);

  // What syncing the offline changes does to what's shown.
  useEffect(() => {
    setOfflineHandlers({
      onSynced: (saved, lost, copies) => {
        // A change that was saved as a copy is told of below, not counted here.
        const plain = saved - copies.length;
        const savedText = plain > 0 ? `${plain} offline ${plain === 1 ? "change" : "changes"} saved.` : "";
        // Each refusal with the server's reason: a new note that wasn't saved isn't anywhere else, so its title is given in full.
        const lostText = lost
          .map((change) =>
            change.newNote
              ? ` ${change.what.startsWith('"') ? `Your new note ${change.what}` : `A new ${change.what.replace(/^an? /, "")}`} couldn't be saved${change.reason ? `: ${withFullStop(change.reason)}` : "."}`
              : ` The change to ${change.what} couldn't be saved and was dropped${change.reason ? `: ${withFullStop(change.reason)}` : "."}`,
          )
          .join("");
        const copiesText = copies
          .map((copy) =>
            copy.deleted
              ? ` "${copy.title}" was deleted elsewhere, so your offline changes were saved as a new note: "${copy.copyTitle}".`
              : ` Your offline changes to "${copy.title}" clashed with changes made elsewhere, so they were saved as a new note: "${copy.copyTitle}".`,
          )
          .join("");
        // A refusal stays until it's closed, so what was lost can still be read (and copied).
        setSyncNotice({ text: (savedText + lostText + copiesText).trim(), error: lost.length > 0, sticky: lost.length > 0, key: Date.now() });
        void refreshNotes();
      },
      onRemapped: (tempId, note) =>
        setState((prev) =>
          prev.screen === "notes"
            ? {
                ...prev,
                data: {
                  ...prev.data,
                  notes: prev.data.notes
                    // Already there (a reload brought it in first): the note with the temporary id just goes.
                    .filter((n) => !(n.id === tempId && prev.data.notes.some((other) => other.id === note.id)))
                    .map((n) => (n.id === tempId ? note : n.parentId === tempId ? { ...n, parentId: note.id } : n)),
                  // A note added at the top while it had its temporary id keeps its place (once, if it's in twice).
                  noteOrder: (prev.data.noteOrder ?? [])
                    .map((id) => (id === tempId ? note.id : id))
                    .filter((id, index, order) => order.indexOf(id) === index),
                  // A note placed on a whiteboard while it had its temporary id keeps its place.
                  whiteboards: (prev.data.whiteboards ?? []).map((row) => (row.noteId === tempId ? { ...row, noteId: note.id } : row)),
                },
              }
            : prev,
        ),
      onSessionExpired: () => setState({ screen: "login" }),
      // Another tab queued (or sent) changes: show them here too.
      onPendingChanged: () => setState((prev) => (prev.screen === "notes" ? { ...prev, data: withPending(prev.data) } : prev)),
      // Logged out in another tab: this one goes to the login page too.
      onLoggedOut: () => {
        navigate({ name: "notes" }, { replace: true });
        setState({ screen: "login" });
      },
    });
  }, [refreshNotes, navigate]);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes]);

  // A message left by the app before it opened afresh (e.g. on being taken out of a team).
  useEffect(() => {
    try {
      const text = sessionStorage.getItem(NOTICE_KEY);
      if (!text) return;
      sessionStorage.removeItem(NOTICE_KEY);
      setSyncNotice({ text, key: Date.now() });
    } catch {
      // Nothing to show.
    }
  }, []);

  /** How many times the server has said something may have changed: the Teams page reloads its list each time. */
  const [liveChanges, setLiveChanges] = useState(0);
  useLiveUpdates(
    state.screen === "notes",
    () => {
      setLiveChanges((count) => count + 1);
      return refreshNotes();
    },
    // The site admin's view of a team they're not in gets no live updates (it has no notes to update).
    myTeam ? team : undefined,
  );

  /** Applies a change this page just saved. */
  const applySaved = useCallback(
    (change: (data: NotesData) => NotesData) => {
      setState((prev) => (prev.screen === "notes" ? { ...prev, data: change(prev.data) } : prev));
      // A reload that started before this change was saved would leave it out, so start a fresh one.
      if (refreshInProgress.current) void refreshNotes();
    },
    [refreshNotes],
  );

  const addNote = useCallback(
    (note: Note) =>
      applySaved((data) =>
        data.notes.some((existing) => existing.id === note.id) ? data : { ...data, notes: [...data.notes, note] },
      ),
    [applySaved],
  );

  /**
   * Text shared from another app (see "Sharing to nwsnotes" in Specs/offline-and-updates.md): once the
   * notes have loaded (after logging in, if need be), it's saved as a new long note (offline too), which
   * then opens in the editor so its title and tags can be changed.
   */
  const notesLoaded = state.screen === "notes";
  useEffect(() => {
    if (!notesLoaded) return;
    const shared = takeShare();
    if (!shared) return;
    void (async () => {
      try {
        const note = await offlineApi.addNote({ titleText: shared.titleText, detailsText: shared.detailsText, tagIds: [] });
        addNote(note);
        navigate({ name: "notes", note: note.id }, { newEntry: true });
        setSyncNotice({
          text: shared.cut ? "The shared text was too long, so its end was cut off." : "The shared text was saved as a new long note.",
          error: shared.cut,
          key: Date.now(),
        });
      } catch (error) {
        setSyncNotice({
          text: `The shared text wasn't saved: ${error instanceof Error ? error.message : String(error)}`,
          error: true,
          key: Date.now(),
        });
      }
    })();
  }, [notesLoaded, addNote, navigate]);

  const saveCategory = useCallback(
    (category: Category) =>
      applySaved((data) => ({
        ...data,
        categories: data.categories.some((c) => c.id === category.id)
          ? data.categories.map((c) => (c.id === category.id ? category : c))
          : // New categories go before the built-in ones (Shared with me, then Lifetime), which the server always sends last.
            [...data.categories.filter((c) => !c.system && !c.shared), category, ...data.categories.filter((c) => c.system || c.shared)],
      })),
    [applySaved],
  );

  /** A deleted category's tags also came off notes and tabs on the server: those are reloaded. */
  const deleteCategory = useCallback(
    (id: number) => applySaved((data) => ({ ...data, categories: data.categories.filter((c) => c.id !== id) })),
    [applySaved],
  );

  const saveTab = useCallback(
    (tab: Tab) =>
      applySaved((data) => ({
        ...data,
        tabs: data.tabs.some((t) => t.id === tab.id) ? data.tabs.map((t) => (t.id === tab.id ? tab : t)) : [...data.tabs, tab],
      })),
    [applySaved],
  );

  const saveTemplate = useCallback(
    (template: Template) =>
      applySaved((data) => {
        const templates = data.templates ?? [];
        return {
          ...data,
          templates: templates.some((t) => t.id === template.id) ? templates.map((t) => (t.id === template.id ? template : t)) : [...templates, template],
        };
      }),
    [applySaved],
  );

  const deleteTemplate = useCallback(
    (id: number) => applySaved((data) => ({ ...data, templates: (data.templates ?? []).filter((t) => t.id !== id) })),
    [applySaved],
  );

  const deleteTab = useCallback(
    // Deleting a menu puts its tabs back in the tab bars, as the server does.
    (id: number) =>
      applySaved((data) => ({
        ...data,
        tabs: data.tabs
          .filter((t) => t.id !== id)
          .map((t) => {
            if (t.menuId !== id) return t;
            const { menuId: _menuId, ...rest } = t;
            return rest;
          }),
      })),
    [applySaved],
  );

  const updateNote = useCallback(
    (note: Note) => applySaved((data) => ({ ...data, notes: data.notes.map((n) => (n.id === note.id ? note : n)) })),
    [applySaved],
  );

  /** A note was placed on a whiteboard (or moved): its row replaces the note's old one on that tab. */
  const whiteboardPlaced = useCallback(
    (place: WhiteboardNote) =>
      applySaved((data) => ({
        ...data,
        whiteboards: [
          ...(data.whiteboards ?? []).filter((row) => row.tabId !== place.tabId || row.noteId !== place.noteId),
          place,
        ],
      })),
    [applySaved],
  );

  /** A note was taken off a whiteboard's board, back onto its bench. */
  const whiteboardBenched = useCallback(
    (tabId: number, noteId: number) =>
      applySaved((data) => ({
        ...data,
        whiteboards: (data.whiteboards ?? []).filter((row) => row.tabId !== tabId || row.noteId !== noteId),
      })),
    [applySaved],
  );

  /** A whiteboard's text label was added or changed: it replaces the label's old copy. */
  const whiteboardLabelSaved = useCallback(
    (label: WhiteboardLabel) =>
      applySaved((data) => {
        const labels = data.whiteboardLabels ?? [];
        // Changed in place, so a label being edited doesn't move to the top of the others.
        const index = labels.findIndex((other) => other.id === label.id);
        return { ...data, whiteboardLabels: index < 0 ? [...labels, label] : labels.map((other, at) => (at === index ? label : other)) };
      }),
    [applySaved],
  );

  /** A whiteboard's text label was deleted. */
  const whiteboardLabelDeleted = useCallback(
    (labelId: string) => applySaved((data) => ({ ...data, whiteboardLabels: (data.whiteboardLabels ?? []).filter((label) => label.id !== labelId) })),
    [applySaved],
  );

  /** A whiteboard's rectangle was added or changed: it replaces the rectangle's old copy (the board draws them in id order). */
  const whiteboardRectSaved = useCallback(
    (rect: WhiteboardRect) =>
      applySaved((data) => ({ ...data, whiteboardRects: [...(data.whiteboardRects ?? []).filter((other) => other.id !== rect.id), rect] })),
    [applySaved],
  );

  /** A whiteboard's rectangle was deleted. */
  const whiteboardRectDeleted = useCallback(
    (rectId: string) => applySaved((data) => ({ ...data, whiteboardRects: (data.whiteboardRects ?? []).filter((rect) => rect.id !== rectId) })),
    [applySaved],
  );

  const noteOrderChanged = useCallback((noteOrder: number[]) => applySaved((data) => ({ ...data, noteOrder })), [applySaved]);
  const notesChanged = useCallback(() => void refreshNotes(), [refreshNotes]);

  const endEdit = useCallback(() => setEditingNote(undefined), []);

  /**
   * Changing tab opens it as a new page in the browser's history, so Back goes to the tab before
   * (`replace`: changes the address in place instead, as side-by-side columns do).
   */
  const selectTab = useCallback(
    (id: number | undefined, replace = false) => {
      // An open long note stays open.
      if (id !== selectedTabId) navigate({ name: "notes", tab: id, note: lastNotes.current.note }, replace ? { replace: true } : { newEntry: true });
    },
    [selectedTabId, navigate],
  );

  /** Every tab, menu tabs included (for Settings and the tab bars). */
  const allTabs = state.screen === "notes" ? state.data.tabs : NO_TABS;
  /** The tabs that can be selected: every tab but the menu tabs, which only hold other tabs. */
  const tabs = useMemo(() => allTabs.filter((tab) => !isMenuTab(tab)), [allTabs]);
  /** What the tab bars show: tabs not in a menu, and each menu that holds some (see `tabBarEntries`). */
  const barTabs = useMemo(() => tabBarEntries(allTabs), [allTabs]);
  /** Temporary tabs (see temporaryTabs.ts): a long note's "View complete hierarchy" opens one; each goes once it isn't shown. */
  const [temporaryTabs, setTemporaryTabs] = useState<TemporaryTab[]>([]);
  /** Whether the built-in "All" tab is in the left strip (data saved offline before this existed counts as top). */
  const allOnLeft = state.screen === "notes" && state.data.allTabPlacement === "left";
  const notes = state.screen === "notes" ? state.data.notes : undefined;
  /** How many hours back the "Created recently" and "Modified recently" filters look. */
  const recentHours = state.screen === "notes" ? (myTeam ? myTeam.recentHours : state.me.recentHours) : undefined;
  /**
   * With the Tab counts setting on: each tab's number of notes, by its own filters only (the filter row
   * and search don't change them). Bin notes count only where a tab's own filters include Bin.
   */
  const tabCounts = useMemo(() => {
    if (!showTabCounts || !notes) return undefined;
    const counts = new Map<number | "all", number>([["all", notes.filter((note) => noteMatchesFilters(note, [])).length]]);
    const context = propertyContextOf(notes, Date.now(), recentHours);
    // A pinned note's tab lists no notes, so it has no count.
    for (const tab of tabs) if (tab.noteId === undefined) counts.set(tab.id, notes.filter((note) => noteMatchesTab(note, tab, context)).length);
    // A temporary tab has no filters of its own, so it has "All"'s count.
    for (const tab of temporaryTabs) counts.set(tab.id, counts.get("all")!);
    return counts;
  }, [showTabCounts, notes, tabs, recentHours, temporaryTabs]);

  // Side-by-side tabs (see Specs/tabs.md): the Active column is the selected tab.
  const [sideSetting, setSideSetting] = useSideBySideSetting();
  const appWidth = useAppWidth();
  const allColumnTabs: ColumnTab[] = [null, ...tabs.map((tab) => tab.id), ...temporaryTabs.map((tab) => tab.id)];
  /** How many columns fit (at least two for the mode to be available). Temporary tabs don't make room for more. */
  const fitCount = sideBySideColumnCount(appWidth, 1 + tabs.length);
  /**
   * Side by side always starts with two columns; the last column's "…" menu adds a third where it fits.
   * Not remembered: turning the mode on (or reloading) starts with two again.
   */
  const [thirdColumn, setThirdColumn] = useState(false);
  const sideCount = Math.min(fitCount, thirdColumn ? 3 : 2);
  /** Side by side is only offered with at least two tabs besides "All". */
  const sideBySideOffered = tabs.length >= 2;
  const sideBySideAvailable = sideBySideOffered && fitCount >= 2;
  /** Why "Side by side" can't be chosen just now, if it's offered but can't. */
  const sideBySideHint = sideBySideAvailable ? undefined : "Needs a wider window";
  /** Side by side just now: turned on, with room for two columns, and not while tag changes for selected notes wait (it waits until they're accepted or cancelled). */
  const sideBySide = state.screen === "notes" && sideSetting.on && sideBySideAvailable && !bulkPending;
  /**
   * The temporary tabs as tabs: after the top tabs in the strip, and in the side-by-side columns' dropdowns. Side by
   * side, with no filter row, each is limited to its note as a parent note instead of by its Long filter.
   */
  const temporaryAsTabs = useMemo(() => temporaryTabs.map((tab) => temporaryTabAsTab(tab, notes, sideBySide)), [temporaryTabs, notes, sideBySide]);
  const selectedTab = tabs.find((tab) => tab.id === selectedTabId) ?? temporaryAsTabs.find((tab) => tab.id === selectedTabId);
  // The browser tab's title: the open long note, else side by side, else the selected tab; Settings and History have their own.
  const openNote = page.name === "notes" && typeof page.note === "number" ? notes?.find((note) => note.id === page.note) : undefined;
  const pageTitle =
    state.screen !== "notes"
      ? undefined
      : page.name === "history"
        ? "History"
        : page.name === "conversation"
          ? "Conversation"
          : page.name !== "notes"
            ? "Settings"
            : page.note === "new"
              ? "New note"
              : openNote
                ? (openNote.titleText ?? "Note")
                : sideBySide
                  ? "Side-by-side"
                  : (selectedTab?.name ?? ALL_TAB_NAME);
  useEffect(() => {
    document.title = pageTitle ? `${pageTitle} - nwsnotes` : "nwsnotes";
  }, [pageTitle]);
  /** Set once side-by-side has been shown on this page load (when the page opens, the remembered Active column's tab is selected). */
  const sideOpened = useRef(false);
  const selectedColumnTab: ColumnTab = selectedTab?.id ?? null;
  const rememberedColumns = columnTabs(sideSetting.tabs, allColumnTabs, sideCount);
  const rememberedActive = Math.max(0, Math.min(sideSetting.active, rememberedColumns.length - 1));
  let shownColumns = rememberedColumns;
  // The remembered Active column, while it shows the selected tab (the same tab can be in several columns).
  let activeColumn = rememberedColumns[rememberedActive] === selectedColumnTab ? rememberedActive : rememberedColumns.indexOf(selectedColumnTab);
  if (activeColumn < 0) {
    activeColumn = rememberedActive;
    // A tab selected by other means (Back, a deleted tab) goes into the Active column.
    if (sideOpened.current) shownColumns = rememberedColumns.map((tab, index) => (index === activeColumn ? selectedColumnTab : tab));
  }
  /** Remembers `columns` (and the Active one): the columns beyond those shown keep their remembered tabs. */
  const rememberColumns = useCallback(
    (on: boolean, columns: ColumnTab[], active: number) => {
      setSideSetting({ on, tabs: [...columns, ...laterTabs(sideSetting.tabs, columns)], active });
    },
    [setSideSetting, sideSetting.tabs],
  );
  useEffect(() => {
    if (!sideBySide || page.name !== "notes") return;
    if (!sideOpened.current) {
      sideOpened.current = true;
      // "/" names no tab (rather than "All"), so it opens at the remembered Active column too.
      if (selectedTabId === undefined || !rememberedColumns.includes(selectedColumnTab)) {
        const tab = rememberedColumns[rememberedActive] ?? null;
        if (tab !== selectedColumnTab) {
          navigate({ name: "notes", tab: tab ?? undefined }, { replace: true });
          return;
        }
      }
    }
    // Side by side the address doesn't name an open long note: one in a link, or left by a reload, is
    // ignored and dropped (in place). Not while Back is going back to one tab from "Open tab alongside".
    if (leavingSide.current) return;
    if (page.note !== undefined) {
      navigate({ name: "notes", tab: page.tab }, { replace: true });
      return;
    }
    const remembered = [...shownColumns, ...laterTabs(sideSetting.tabs, shownColumns)];
    if (remembered.join() !== sideSetting.tabs.join() || activeColumn !== sideSetting.active) rememberColumns(true, shownColumns, activeColumn);
  });
  // ---- "Open tab alongside" (see Specs/long-form.md): from a one-tab long editor to side by side, and Back ----

  /** What the long editors do as Back or Forward goes over "Open tab alongside" (set by the notes page). */
  const layoutControl = useRef<LayoutControl>(undefined);
  /** Set while Back goes back to one tab from "Open tab alongside" (finishing the other editors first). */
  const leavingSide = useRef(false);
  /** "Open tab alongside": side by side, the selected tab (with its editor) in the first column and `tabId` in the second, as a new history entry. */
  function openAlongside(tabId: number | undefined) {
    const columns: ColumnTab[] = [selectedColumnTab, tabId ?? null];
    sideOpened.current = true;
    setThirdColumn(false);
    rememberColumns(true, columns, 0);
    navigate({ name: "notes", tab: selectedTab?.id }, { layout: { from: "one-tab", to: { columns } } });
  }
  /** Turns side by side off (Back to one tab), as it is when that's done. */
  const leaveSide = useRef<() => void>(() => {});
  leaveSide.current = () => {
    setThirdColumn(false);
    rememberColumns(false, shownColumns, activeColumn);
  };
  historyLayout.current = (layout, next) => {
    if (next.name !== "notes") return;
    if (layout === "one-tab") {
      // Back to the page before "Open tab alongside": back to one tab, the note's editor with it.
      if (!sideBySide || leavingSide.current) return;
      leavingSide.current = true;
      const leave = () => leaveSide.current();
      const done = () => {
        leavingSide.current = false;
      };
      if (layoutControl.current) void layoutControl.current.toOneTab(typeof next.note === "number" ? next.note : undefined, leave).finally(done);
      else {
        leave();
        done();
      }
      return;
    }
    // Forward to the page after it: side by side again, with the same columns, the one-tab editor going into the first.
    if (sideSetting.on || !sideBySideAvailable || bulkPending) return;
    layoutControl.current?.toSide();
    sideOpened.current = true;
    setThirdColumn(false);
    // A temporary tab has gone by then (it went with Back): its column shows "All".
    rememberColumns(true, layout.columns.map((tab) => (isTemporaryTabId(tab) ? null : tab)).filter((tab) => tab === null || tabs.some((other) => other.id === tab)), 0);
  };

  /** The tabs as the column dropdowns list them ("All" first), with their counts and sharing icons. */
  const tabEntries: TabEntry[] = [
    { id: undefined, name: ALL_TAB_NAME, count: tabCounts?.get("all") },
    ...tabs.map((tab) => ({
      id: tab.id,
      name: tab.name,
      count: tabCounts?.get(tab.id),
      sharedOut: state.screen === "notes" ? tabSharedOut(tab, state.data.categories) : undefined,
    })),
    ...temporaryAsTabs.map((tab) => ({ id: tab.id, name: tab.name, count: tabCounts?.get(tab.id), temporary: true })),
  ];
  /** Side by side there's no header strip: the first column's header holds the Undo button, the last one's the icons. */
  const [sideCorner, setSideCorner] = useState<HTMLElement | null>(null);
  const [sideIcons, setSideIcons] = useState<HTMLElement | null>(null);
  // A temporary tab goes as soon as it isn't shown: another tab chosen (by its tab, Back or Forward), or its column given another tab.
  const shownTabsKey = (sideBySide ? shownColumns : [selectedTabId ?? null]).join();
  useEffect(() => {
    const shown = sideBySide ? shownColumns : [selectedTabId ?? null];
    setTemporaryTabs((was) => {
      const kept = was.filter((tab) => shown.includes(tab.id));
      if (kept.length === was.length) return was;
      for (const tab of was) if (!kept.includes(tab)) forgetTemporaryFilters(tab.id);
      return kept;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `shownTabsKey` stands for the columns and the selected tab, which are fresh arrays each render.
  }, [shownTabsKey]);

  /**
   * A long note's "View complete hierarchy" (its editor has been finished, or it's a pinned note's): a new
   * temporary tab, just the note ticked in its Long filter. In one tab it's a new history entry, so Back goes
   * to the note's editor; side by side it goes in `column` (where the editor was).
   */
  function openHierarchy(note: Note, column: number | undefined) {
    const id = startHierarchyTab(note);
    if (sideBySide && column !== undefined) {
      rememberColumns(true, chooseColumnTab(shownColumns, column, id), column);
      selectTab(id, true);
    } else navigate({ name: "notes", tab: id }, { newEntry: true });
  }

  /** A new temporary tab for "View complete hierarchy": the note and everything under it. Returns its id. */
  function startHierarchyTab(note: Note): number {
    const id = newTemporaryTabId();
    startTemporaryFilters(id, { [LONG_FORM_FILTER_ID]: [note.id] });
    setTemporaryTabs((was) => [...was, { id, noteId: note.id, title: note.titleText ?? "" }]);
    return id;
  }

  /**
   * A long note's "View complete hierarchy alongside" (one tab, `column` undefined): as "Open tab alongside", with
   * the new temporary tab in the second column. Or "… in adjacent column" (side by side): the temporary tab goes
   * in `column`, and the Active column stays as it is (unless it's that one). The editor stays open either way.
   */
  function openHierarchyBeside(note: Note, column: number | undefined) {
    if (column === undefined) {
      if (sideBySide || !sideBySideAvailable || bulkPending) return;
      openAlongside(startHierarchyTab(note));
      return;
    }
    if (!sideBySide) return;
    const id = startHierarchyTab(note);
    rememberColumns(true, chooseColumnTab(shownColumns, column, id), activeColumn);
    if (column === activeColumn) selectTab(id, true);
  }

  // If the selected tab is deleted (here or on another page), or the address names one that isn't there, go back to "All".
  useEffect(() => {
    if (selectedTabId === undefined || state.screen !== "notes" || selectedTab) return;
    if (page.name === "notes") navigate({ name: "notes", note: page.note }, { replace: true });
    else lastNotes.current = { name: "notes", note: lastNotes.current.note };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `page.note` is only carried along: a note opening isn't a reason to check the tab.
  }, [selectedTabId, selectedTab, state.screen, page.name, navigate]);

  const logout = useCallback(async () => {
    try {
      // This device stops getting reminders (while the session still lets it tell the server). That waits
      // for the service worker, which never comes if it didn't install, so logging out doesn't wait long.
      await Promise.race([
        turnOffReminders().catch((error: unknown) => console.warn("Couldn't turn off reminders:", error)),
        new Promise((resolve) => setTimeout(resolve, LOGOUT_REMINDERS_WAIT_MS)),
      ]);
      await api.logout();
    } finally {
      // This user's offline copy (and any changes still waiting, which the settings page asked about) goes.
      await clearOfflineUser();
      navigate({ name: "notes" }, { replace: true });
      setState({ screen: "login" });
    }
  }, [navigate]);

  const sessionExpired = useCallback(() => setState({ screen: "login" }), []);

  /** A guest out of their last team: the server has logged them out, so this device's copy goes and the login page says why. */
  const loggedOutAsGuest = useCallback(
    async (notice: string) => {
      await clearOfflineUser();
      navigate({ name: "notes" }, { replace: true });
      setState({ screen: "login", notice });
    },
    [navigate],
  );

  const isGuest = state.screen === "notes" && state.me.guest === true;
  guestRef.current = isGuest;
  // A guest sees only their teams' notes, the Teams page and their name (see "Guests" in Specs/teams.md).
  useEffect(() => {
    if (isGuest && !GUEST_PAGES.has(page.name)) navigate({ name: "notes", tab: lastTabOf(team) }, { replace: true });
  }, [isGuest, page.name, navigate, team]);

  const notesData = state.screen === "notes" ? state.data : undefined;
  /** The notebook, for the notes page and its editors (see notebookContext.ts). */
  const notebook = useMemo<Notebook | undefined>(
    () =>
      notesData && {
        notes: notesData.notes,
        noteOrder: notesData.noteOrder ?? [],
        categories: notesData.categories,
        userCategories: notesData.categories.filter((category) => !category.system),
        tabs,
        allTabHierarchy: notesData.allTabHierarchy ?? false,
        recentHours,
        // Copies of the notes saved before whiteboards existed have none.
        whiteboards: notesData.whiteboards ?? [],
        whiteboardLabels: notesData.whiteboardLabels ?? [],
        whiteboardRects: notesData.whiteboardRects ?? [],
        onNoteAdded: addNote,
        onNoteUpdated: updateNote,
        onNoteOrderChanged: noteOrderChanged,
        onNotesChanged: notesChanged,
        reloadNotes: refreshNotes,
        onWhiteboardPlaced: whiteboardPlaced,
        onWhiteboardBenched: whiteboardBenched,
        onWhiteboardLabelSaved: whiteboardLabelSaved,
        onWhiteboardLabelDeleted: whiteboardLabelDeleted,
        onWhiteboardRectSaved: whiteboardRectSaved,
        onWhiteboardRectDeleted: whiteboardRectDeleted,
      },
    [
      notesData,
      tabs,
      recentHours,
      addNote,
      updateNote,
      noteOrderChanged,
      notesChanged,
      refreshNotes,
      whiteboardPlaced,
      whiteboardBenched,
      whiteboardLabelSaved,
      whiteboardLabelDeleted,
      whiteboardRectSaved,
      whiteboardRectDeleted,
    ],
  );
  /** The device's settings, the connection and the login, for the same (see appStatusContext.ts). */
  const { offline, pendingIds } = offlineState;
  const appStatus = useMemo<AppStatus>(
    () => ({ stylusMode, columns, offline, pendingIds, onSessionExpired: sessionExpired }),
    [stylusMode, columns, offline, pendingIds, sessionExpired],
  );

  /** A message for the settings page after coming back to it (e.g. after changing the password). */
  const [settingsNotice, setSettingsNotice] = useState<string>();
  /** The settings section to open at, after saving or cancelling a category or a tab. */
  const [settingsSection, setSettingsSection] = useState<SettingsSection>();
  useEffect(() => {
    if (page.name !== "settings" && page.name !== "password" && page.name !== "account") setSettingsNotice(undefined);
  }, [page.name]);

  /** Shows a team's notes, on the tab it was last on here, or the person's own (undefined). The app opens afresh on it. */
  const switchAccount = useCallback(
    (to: number | undefined) => navigate({ name: "notes", tab: lastTabOf(to) }, { account: to ?? "personal" }),
    [navigate],
  );
  /** The account button's initials, teams and switching (see Specs/teams.md). */
  const accountMenu =
    state.screen === "notes"
      ? {
          initials: myTeam ? myTeam.initials : initialsOf(state.me),
          teams: state.me.teams ?? [],
          team: myTeam?.id,
          onSwitch: switchAccount,
          guest: state.me.guest && { onYourName: () => navigate({ name: "account" }), onLogOut: () => void logout() },
        }
      : undefined;

  switch (state.screen) {
    case "loading":
      return <p className="loading">Loading...</p>;
    case "login":
      return <LoginPage onLoggedIn={loadNotes} notice={state.notice} />;
    case "error":
      return <ErrorPage error={state.error} when={state.when} onRetry={loadNotes} />;
    case "notMember":
      return <NotMemberPage />;
    case "notes":
      return (
        <AppStatusContext.Provider value={appStatus}>
        <NotebookContext.Provider value={notebook}>
        <TemplatesContext.Provider value={state.data.templates ?? NO_TEMPLATES}>
        <div className="app">
          <Header
            page={page}
            stylusMode={stylusMode}
            tabs={[...barTabs.filter((tab) => tab.placement !== "left"), ...temporaryAsTabs]}
            allTabs={allTabs}
            categories={state.data.categories}
            allOnTop={!allOnLeft}
            leftStrip={allOnLeft || barTabs.some((tab) => tab.placement === "left") || conversationPlacement === "left"}
            tabCounts={tabCounts}
            selectedTabId={selectedTab?.id}
            onSelectTab={selectTab}
            editing={tabsBlocked}
            sideBySide={sideBySide}
            sideBySideOffered={sideBySideOffered}
            sideBySideHint={sideBySideHint}
            onSideBySide={() => {
              sideOpened.current = true;
              setThirdColumn(false);
              rememberColumns(true, shownColumns, activeColumn);
            }}
            onConversation={() => navigate({ name: "conversation" })}
            conversationPlacement={conversationPlacement}
            sideSlots={{ corner: sideCorner, icons: sideIcons }}
            notesPage={lastNotes.current}
            // A page with unsaved work (a template being edited) asks first.
            onNavigate={(target, options) => {
              if (mayNavigate()) navigate(target, options);
            }}
            refreshError={refreshError}
            onRetryRefresh={() => void refreshNotes()}
            offline={offlineState.offline}
            account={accountMenu!}
            pendingCount={offlineState.pendingCount}
            showUpdateNotice={updateReady && !notesUnsaved}
            accountsWaiting={state.me.admin ? state.me.accountsWaiting : undefined}
            undoBlocked={undoBlocked}
            onUndone={() => void refreshNotes()}
            onSessionExpired={sessionExpired}
          />
          {page.name === "conversation" ? (
            <ConversationPage
              search={search}
              onSearchChange={setSearch}
              lines={conversation}
              onLinesChange={setConversation}
              offline={offlineState.offline}
              data={state.data}
              recentHours={recentHours}
              // A temporary tab lists what "All" lists: the Conversation reads it as "All".
              tabId={isTemporaryTabId(selectedTab?.id) ? undefined : selectedTab?.id}
              onTabChange={(id) => {
                // The notes page's tab changes too: "← Notes" goes to it.
                lastNotes.current = { name: "notes", tab: id };
                redraw();
              }}
              current={conversationNote}
              onCurrentChange={setConversationNote}
              saved={{
                onNoteAdded: addNote,
                onNoteUpdated: updateNote,
                onNoteOrderChanged: noteOrderChanged,
                onNotesChanged: notesChanged,
              }}
              onSessionExpired={sessionExpired}
            />
          ) : offlineState.offline && page.name !== "notes" ? (
            // Settings (and category and tab editing) need the server.
            <main className="settings-page">
              <h1>{page.name === "teams" ? "Teams" : "Settings"}</h1>
              <p>
                {page.name === "teams" ? "Teams aren't" : "Settings aren't"} available offline. They'll be back once there's a connection.
              </p>
              <a
                href="/"
                className="button"
                onClick={(event) => {
                  event.preventDefault();
                  navigate(lastNotes.current);
                }}
              >
                ← Notes
              </a>
            </main>
          ) : team !== undefined && (outsider || myTeam?.role === "member") && (outsider ? !isSettingsPage(page.name) : page.name !== "notes" && isTeamPage(page.name)) ? (
            // A member can't open the team's Settings or History, and the site admin, not in the team, sees only its Settings.
            <main className="settings-page">
              <h1>{outsider ? "Not in this team" : "Team admins only"}</h1>
              <p>{outsider ? "You're not a member of this team, so you can't see its notes." : "Only the team's admins can open its settings."}</p>
              <a
                href="/"
                className="button"
                onClick={(event) => {
                  event.preventDefault();
                  navigate({ name: "notes", tab: lastTabOf(undefined) }, { account: "personal" });
                }}
              >
                Go to your Personal notes
              </a>
            </main>
          ) : page.name === "settings" ? (
            <SettingsPage
              notes={state.data.notes}
              categories={state.data.categories}
              tabs={allTabs}
              allTabPlacement={state.data.allTabPlacement ?? "top"}
              stylusMode={stylusMode}
              onStylusModeChange={setStylusMode}
              columns={columns}
              onColumnsChange={setColumns}
              tabCounts={showTabCounts}
              onTabCountsChange={setShowTabCounts}
              conversationPlacement={conversationPlacement}
              onConversationPlacementChange={setConversationPlacement}
              onNavigate={navigate}
              onNotesChanged={() => void refreshNotes()}
              onCategoriesReordered={(categories) => applySaved((data) => ({ ...data, categories }))}
              onTabsReordered={(tabs) => applySaved((data) => ({ ...data, tabs }))}
              onSessionExpired={sessionExpired}
              onLogout={logout}
              me={myTeam ? { ...state.me, binDays: myTeam.binDays, newDays: myTeam.newDays, recentHours: myTeam.recentHours } : state.me}
              onMeChanged={(me) =>
                team === undefined
                  ? setState((prev) => (prev.screen === "notes" ? { ...prev, me: { ...prev.me, ...me } } : prev))
                  : // A team's setting changed: the answer is the team's (see TeamSummary), not the person.
                    setState((prev) =>
                      prev.screen === "notes"
                        ? {
                            ...prev,
                            me: {
                              ...prev.me,
                              teams: prev.me.teams?.map((other) =>
                                other.id === team
                                  ? { ...other, binDays: me.binDays ?? other.binDays, newDays: me.newDays ?? other.newDays, recentHours: me.recentHours ?? other.recentHours }
                                  : other,
                              ),
                            },
                          }
                        : prev,
                    )
              }
              team={team === undefined ? undefined : { id: team, displayName: myTeam?.displayName ?? outsiderTeamName ?? "the team", siteAdmin: outsider }}
              countPending={allPendingCount}
              notice={settingsNotice}
              scrollTo={settingsSection}
              onScrolled={() => setSettingsSection(undefined)}
            />
          ) : page.name === "password" ? (
            <PasswordPage
              onChanged={() => {
                setSettingsNotice("Password changed. Your other devices have been logged out.");
                navigate({ name: "settings" });
              }}
              onClose={() => navigate({ name: "settings" })}
              onSessionExpired={sessionExpired}
            />
          ) : page.name === "account" ? (
            <AccountPage
              me={state.me}
              onSaved={(me, changed) => {
                if (me) setState((prev) => (prev.screen === "notes" ? { ...prev, me: { ...prev.me, ...me } } : prev));
                setSettingsNotice(
                  changed.name && changed.initials ? "Name and initials changed." : changed.name ? "Name changed." : changed.initials ? "Initials changed." : undefined,
                );
                navigate({ name: "settings" });
              }}
              onEmailLinkSent={(loginName) => {
                setSettingsNotice(
                  `We've sent a link to ${loginName}. Your email will change once you open it (it works for 24 hours). Until then, keep logging in with ${state.me.loginName}.`,
                );
                navigate({ name: "settings" });
              }}
              onSessionExpired={sessionExpired}
            />
          ) : page.name === "users" && state.me.admin ? (
            <UsersPage
              me={state.me}
              onMeChanged={(me) => setState((prev) => (prev.screen === "notes" ? { ...prev, me: { ...prev.me, ...me } } : prev))}
              onClose={() => navigate({ name: "settings" })} onSessionExpired={sessionExpired} />
          ) : page.name === "teams" ? (
            <TeamsPage
              me={state.me}
              liveChanges={liveChanges}
              onOpen={switchAccount}
              onSettings={(id) => navigate({ name: "settings", team: id })}
              onSessionExpired={sessionExpired}
              onLeftLastTeam={(name) => void loggedOutAsGuest(`You've left ${name}. You're not in any teams now, so you've been logged out.`)}
            />
          ) : page.name === "serverLog" && state.me.admin ? (
            <ServerLogPage onClose={() => navigate({ name: "settings" })} onSessionExpired={sessionExpired} />
          ) : page.name === "history" ? (
            <HistoryPage onReverted={() => void refreshNotes()} onSessionExpired={sessionExpired} />
          ) : page.name === "category" && page.id === LIFETIME_CATEGORY_ID && team === undefined ? (
            // Lifetime's page: a Personal notebook's custom Active states.
            <LifetimeStatesPage
              categories={state.data.categories}
              notes={state.data.notes}
              onSaved={(lifetime) => {
                saveCategory(lifetime);
                // A deleted state's notes became Active, and it left the tabs' filters, on the server; reload to match.
                void refreshNotes();
              }}
              onClose={() => {
                setSettingsSection("categories");
                navigate({ name: "settings" });
              }}
              onSessionExpired={sessionExpired}
            />
          ) : page.name === "category" ? (
            <CategoryEditPage
              id={page.id}
              categories={state.data.categories}
              notes={state.data.notes}
              tabs={allTabs}
              onTabSaved={saveTab}
              onSaved={(category) => {
                saveCategory(category);
                // Deleted tags were also removed from notes and tabs on the server; reload to match.
                void refreshNotes();
              }}
              onDeleted={(id) => {
                deleteCategory(id);
                void refreshNotes();
              }}
              onClose={() => {
                setSettingsSection("categories");
                navigate({ name: "settings" });
              }}
              onSessionExpired={sessionExpired}
            />
          ) : page.name === "templates" ? (
            <TemplatesPage templates={state.data.templates ?? []} onNavigate={navigate} />
          ) : page.name === "template" ? (
            <TemplateEditPage
              id={page.id}
              templates={state.data.templates ?? []}
              onSaved={saveTemplate}
              onDeleted={deleteTemplate}
              onClose={() => navigate({ name: "templates" })}
              onSessionExpired={sessionExpired}
            />
          ) : page.name === "tab" ? (
            <TabEditPage
              id={page.id}
              tabs={allTabs}
              notes={state.data.notes}
              allTabPlacement={state.data.allTabPlacement ?? "top"}
              allTabHierarchy={state.data.allTabHierarchy ?? false}
              onAllTabSaved={({ placement, hierarchy }) =>
                applySaved((data) => ({ ...data, allTabPlacement: placement, allTabHierarchy: hierarchy }))
              }
              categories={state.data.categories}
              onSaved={saveTab}
              onDeleted={deleteTab}
              onClose={() => {
                setSettingsSection("tabs");
                navigate({ name: "settings" });
              }}
              onSessionExpired={sessionExpired}
            />
          ) : (
            <NotesPage
              search={search}
              onSearchChange={setSearch}
              selectedTab={selectedTab}
              leftTabs={[
                ...(allOnLeft ? [{ id: undefined, name: ALL_TAB_NAME, count: tabCounts?.get("all") }] : []),
                ...barTabs.filter((tab) => tab.placement === "left").map((tab) => barEntry(tab, allTabs, state.data.categories, tabCounts)),
              ]}
              onConversation={conversationPlacement === "left" ? () => navigate({ name: "conversation" }) : undefined}
              onSelectTab={selectTab}
              tabsBlocked={tabsBlocked}
              sideBySide={
                sideBySide
                  ? {
                      columns: shownColumns.map((id) => ({ tab: tabs.find((tab) => tab.id === id) ?? temporaryAsTabs.find((tab) => tab.id === id), entry: tabEntries.find((entry) => (entry.id ?? null) === id)! })),
                      active: activeColumn,
                      tabEntries,
                      onActivate: (index) => {
                        // With the same tab in two columns, the tab alone doesn't say which is Active: the column is remembered.
                        if (index !== activeColumn) rememberColumns(true, shownColumns, index);
                        selectTab(shownColumns[index] ?? undefined, true);
                      },
                      onChoose: (index, id) => {
                        rememberColumns(true, chooseColumnTab(shownColumns, index, id ?? null), index);
                        selectTab(id, true);
                      },
                      onExpand: (index, noteId) => {
                        setThirdColumn(false);
                        rememberColumns(false, shownColumns, index);
                        const id = shownColumns[index] ?? undefined;
                        // A long note's "Expand this note across all columns": its editor stays open in one tab, so the address names it.
                        if (noteId !== undefined) navigate({ name: "notes", tab: id, note: noteId }, { replace: true });
                        else selectTab(id, true);
                      },
                      account: {
                        ...accountMenu!,
                        offline: offlineState.offline,
                        settingsBlocked: tabsBlocked ? BLOCKED_HINT : undefined,
                        // Always the person's own Settings: a team's are opened from the Teams page.
                        onSettings: () => navigate({ name: "settings" }, { account: "personal" }),
                        onTeams: () => navigate({ name: "teams" }),
                      },
                      onShowThird: sideCount === 2 && fitCount >= 3 ? () => setThirdColumn(true) : undefined,
                      cornerRef: setSideCorner,
                      iconsRef: setSideIcons,
                    }
                  : undefined
              }
              alongside={sideBySideAvailable && !sideBySide && !bulkPending ? { tabEntries, onOpen: openAlongside } : undefined}
              layoutControl={layoutControl}
              onViewHierarchy={openHierarchy}
              onViewHierarchyBeside={openHierarchyBeside}
              openNote={page.name === "notes" ? page.note : undefined}
              onOpenNoteChange={(note, options) => navigate({ name: "notes", tab: selectedTab?.id, note }, options)}
              historySkip={historySkip}
              onEditLockChange={setEditLocked}
              tagSelection={tagSelection}
              onTagSelectionChange={setTagSelection}
              editingNote={editingNote}
              onEditStart={setEditingNote}
              onEditEnd={endEdit}
              onBulkChange={setBulkPending}
              onUnsavedChange={setNotesUnsaved}
              onUndoBlockedChange={setUndoBlocked}
              syncNotice={syncNotice}
            />
          )}
        </div>
        </TemplatesContext.Provider>
        </NotebookContext.Provider>
        </AppStatusContext.Provider>
      );
  }
}

/** The address names a team the person isn't in (or no longer in): see Specs/teams.md. */
function NotMemberPage() {
  return (
    <main className="settings-page">
      <h1>Not in this team</h1>
      <p>You're not a member of this team.</p>
      {/* A plain link: the app opens afresh on the person's own notes. */}
      <a href="/" className="button">
        Go to your Personal notes
      </a>
    </main>
  );
}
