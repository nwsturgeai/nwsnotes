import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type MouseEvent, type RefObject } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowDown, faArrowUp } from "@fortawesome/free-solid-svg-icons";
import { formatBytes } from "./sizes";
import {
  ALEXA_NAME,
  ALL_TAB_NAME,
  API_INGEST_PATH,
  API_TOKEN_NAME_MAX_LENGTH,
  API_TOKENS_MAX,
  type ApiTokenSummary,
  type CreatedApiToken,
  isFilterTab,
  isMenuTab,
  menuMembers,
  BIN_DAYS_DEFAULT,
  BIN_DAYS_MAX,
  BIN_DAYS_MIN,
  BIN_DAYS_RULE,
  NEW_DAYS_DEFAULT,
  NEW_DAYS_MAX,
  NEW_DAYS_MIN,
  NEW_DAYS_RULE,
  RECENT_HOURS_DEFAULT,
  RECENT_HOURS_MAX,
  RECENT_HOURS_MIN,
  RECENT_HOURS_RULE,
  formatPhoneNumber,
  lifetimeOf,
  CATEGORIES_MAX,
  LIFETIME_ARCHIVED,
  LIFETIME_BIN,
  LIFETIME_NEW,
  NOTE_LIMIT_SHOWN_FROM,
  TABS_MAX,
  allows,
  PROPERTIES_CATEGORY,
  tagLabel,
  validProperties,
  type Category,
  type Me,
  type Note,
  type NoteStats,
  type SmsLinkCode,
  withoutMarkers,
  type AlexaLinkCode,
  type AlexaStatus,
  type GoogleStatus,
  type SmsStatus,
  type Tab,
  type TabPlacement,
  LIFETIME_CATEGORY_ID,
  LIFETIME_STATES_MAX,
} from "@nwsnotes/shared";
import { ApiError, api } from "./api";
import { buildTime, checkForUpdate, reloadToUpdate, updatesAvailable, useUpdateReady } from "./appUpdate";
import { reminderState, turnOffReminders, turnOnReminders, type ReminderState } from "./reminders";
import { hueColour } from "./colours";
import { ConfirmDialog } from "./ConfirmDialog";
import { pathFor, type Page } from "./route";
import {
  COLUMN_CHOICES,
  CONVERSATION_PLACEMENTS,
  PEN_WIDTHS,
  ZOOM_DEFAULT,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_STEP,
  usePenWidth,
  useZoom,
  type ColumnsChoice,
  type ConversationPlacement,
} from "./stylusMode";
import { DragGrip, draggedStyle, rowsWithGap, useListDrag } from "./listDrag";
import { SettingsSharingIcon } from "./sharingIcons";
import { TagPills } from "./TagPills";
import { shortTitle } from "./parents";
import { ServerLogSection } from "./ServerLogPage";
import "./SettingsPage.css";

interface Props {
  notes: Note[];
  /** All categories, including the built-in Lifetime one. */
  categories: Category[];
  tabs: Tab[];
  /** Where the built-in "All" tab shows. */
  allTabPlacement: TabPlacement;
  stylusMode: boolean;
  onStylusModeChange: (on: boolean) => void;
  columns: ColumnsChoice;
  onColumnsChange: (columns: ColumnsChoice) => void;
  tabCounts: boolean;
  onTabCountsChange: (on: boolean) => void;
  /** Where the Conversation link goes: the tabs' "…" menu, or a tab in the top or left strip. */
  conversationPlacement: ConversationPlacement;
  onConversationPlacementChange: (placement: ConversationPlacement) => void;
  onNavigate: (page: Page) => void;
  /** Called after a Lifetime button changed notes, to reload them. */
  onNotesChanged: () => void;
  /** The categories or tabs were put in a new order (shown straight away, before it's saved). */
  onCategoriesReordered: (categories: Category[]) => void;
  onTabsReordered: (tabs: Tab[]) => void;
  onSessionExpired: () => void;
  onLogout: () => void;
  /** Who is logged in. */
  me: Me;
  /** Called with who is logged in after a setting of theirs changed (e.g. the Bin's number of days). */
  onMeChanged: (me: Me) => void;
  /**
   * Counts the changes made offline and not yet sent, in every account opened on this device (the person's own
   * and their teams'): logging out would lose them, so it asks first.
   */
  countPending: () => Promise<number>;
  /** A message to show at the top (e.g. after changing the password). */
  notice?: string;
  /** The section to show when the page opens: coming back from editing a category or a tab. */
  scrollTo?: SettingsSection;
  /** Called once it has been scrolled to, so the next visit opens at the top again. */
  onScrolled?: () => void;
  /**
   * Set for a team's Settings (see Specs/teams.md), opened by its team admins (or the site admin, who
   * isn't in it: `siteAdmin`, so nothing about its notes but their number). Only the notebook's own
   * settings show: nothing kept on this device, nothing of the person's own (reminders, Alexa, their account...).
   */
  team?: { id: number; displayName: string; siteAdmin: boolean };
}

/** The settings sections the page can open at. */
/** What a pinned-note tab's row says about its note, or that the note has gone (deleted, binned or no longer shared). */
function pinnedNoteText(notes: Note[], noteId: number): string {
  const note = notes.find((other) => other.id === noteId);
  return note && lifetimeOf(note) !== LIFETIME_BIN ? `Long note: ${note.titleText ?? ""}` : "Note no longer available (remove this tab)";
}

export type SettingsSection = "categories" | "tabs";

/** Up and down buttons, in the space at the right of a category's or tab's row. */
function OrderButtons({
  name,
  first,
  last,
  onMove,
  focusRef,
}: {
  name: string;
  first: boolean;
  last: boolean;
  onMove: (by: -1 | 1) => void;
  focusRef: (direction: "up" | "down") => (button: HTMLButtonElement | null) => void;
}) {
  return (
    <span className="order-buttons">
      <button
        type="button"
        className="note-button"
        ref={focusRef("up")}
        aria-label={`Move up ${name}`}
        title="Move up"
        disabled={first}
        onClick={() => onMove(-1)}
      >
        <FontAwesomeIcon icon={faArrowUp} />
      </button>
      <button
        type="button"
        className="note-button"
        ref={focusRef("down")}
        aria-label={`Move down ${name}`}
        title="Move down"
        disabled={last}
        onClick={() => onMove(1)}
      >
        <FontAwesomeIcon icon={faArrowDown} />
      </button>
    </span>
  );
}

/** `items` with the one with this id moved to `target`, its index among the others (a drop). */
function movedTo<T extends { id: number }>(items: T[], id: number, target: number): T[] | undefined {
  const moving = items.find((item) => item.id === id);
  if (!moving) return undefined;
  const others = items.filter((item) => item.id !== id);
  return [...others.slice(0, target), moving, ...others.slice(target)];
}

/** `items` with the one with this id swapped with its neighbour above (-1) or below (+1). */
function moved<T extends { id: number }>(items: T[], id: number, by: -1 | 1): T[] | undefined {
  const from = items.findIndex((item) => item.id === id);
  const moving = items[from];
  const other = items[from + by];
  if (!moving || !other) return undefined;
  const next = [...items];
  next[from] = other;
  next[from + by] = moving;
  return next;
}

type BulkAction = "reset-new" | "archived-to-bin" | "empty-bin";

/**
 * A Lifetime section setting with a number of days in its sentence, e.g. "Notes in the Bin are deleted after
 * [30] days.": a whole number from `min` to `max`, saved with its Save button (or Enter), which shows once
 * the number has been changed.
 */
function DaysSetting({
  id,
  label,
  saved,
  min,
  max,
  rule,
  send,
  done,
  unit = "days",
  onMeChanged,
  onSessionExpired,
}: {
  id: string;
  /** The sentence up to the number, which labels the box. */
  label: string;
  saved: number;
  min: number;
  max: number;
  /** Shown when the number isn't allowed. */
  rule: string;
  send: (days: number) => Promise<Me>;
  /** Shown once it's saved. */
  done: (days: number) => string;
  /** The word after the box: "days" unless it's another unit, e.g. "hours". */
  unit?: string;
  onMeChanged: (me: Me) => void;
  onSessionExpired: () => void;
}) {
  const [days, setDays] = useState(String(saved));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  // Changed on another page: show the new number, unless this one is being changed.
  const [shown, setShown] = useState(saved);
  if (shown !== saved) {
    setShown(saved);
    if (Number(days) === shown) setDays(String(saved));
  }
  const changed = days.trim() !== String(saved);

  async function save(event: FormEvent) {
    event.preventDefault();
    const number = Number(days.trim() === "" ? Number.NaN : days);
    if (!Number.isInteger(number) || number < min || number > max) {
      setMessage({ text: rule, error: true });
      return;
    }
    setBusy(true);
    setMessage(undefined);
    try {
      onMeChanged(await send(number));
      setDays(String(number));
      setMessage({ text: done(number) });
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setMessage({ text: `Not saved: ${error instanceof Error ? error.message : String(error)}`, error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="lifetime-days" onSubmit={(event) => void save(event)}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        required
        value={days}
        disabled={busy}
        onChange={(event) => {
          setDays(event.target.value);
          setMessage(undefined);
        }}
      />
      {unit}.
      {changed && (
        <button type="submit" className="button" disabled={busy}>
          Save
        </button>
      )}
      {message && (
        <p className={message.error ? "save-error" : "lifetime-result"} role="status">
          {message.text}
        </p>
      )}
    </form>
  );
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export function SettingsPage({
  notes,
  categories,
  tabs,
  allTabPlacement,
  stylusMode,
  onStylusModeChange,
  columns,
  onColumnsChange,
  tabCounts,
  onTabCountsChange,
  conversationPlacement,
  onConversationPlacementChange,
  onNavigate,
  onNotesChanged,
  onCategoriesReordered,
  onTabsReordered,
  onSessionExpired,
  onLogout,
  me,
  onMeChanged,
  countPending,
  notice,
  scrollTo,
  onScrolled,
  team,
}: Props) {
  /** Who the note counts are about. */
  const owner = team ? { has: "The team has", its: "of its" } : { has: "You have", its: "of your" };
  const categoriesRef = useRef<HTMLElement>(null);
  const tabsRef = useRef<HTMLElement>(null);
  const systemRef = useRef<HTMLElement>(null);
  const pageRef = useRef<HTMLElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);

  /**
   * A jump link: scrolls the page so that the section is at the top. Near the end of the page there may
   * not be enough below it to scroll that far, so space is added at the bottom first, just enough.
   */
  function jumpTo(section: HTMLElement | null) {
    const page = pageRef.current;
    const spacer = spacerRef.current;
    if (!section || !page || !spacer) return;
    const wanted = page.scrollTop + section.getBoundingClientRect().top - page.getBoundingClientRect().top;
    const short = wanted - (page.scrollHeight - page.clientHeight);
    if (short > 0) spacer.style.height = `${spacer.offsetHeight + Math.ceil(short)}px`;
    page.scrollTop = wanted;
  }
  // Back from editing a category or a tab: open at that section, not at the top of the page.
  useLayoutEffect(() => {
    if (!scrollTo) return;
    (scrollTo === "tabs" ? tabsRef : categoriesRef).current?.scrollIntoView({ block: "start" });
    onScrolled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only when the page opens.
  }, []);
  /** Asking before logging out: how many changes would be lost. */
  const [confirmingLogout, setConfirmingLogout] = useState<number>();
  const [confirming, setConfirming] = useState<{ action: BulkAction; message: string; label: string }>();
  /** A failed reorder, shown under that section's list. */
  const [orderError, setOrderError] = useState<{ section: "categories" | "tabs"; text: string }>();

  /** The arrow to focus after a move, so pressing it again keeps moving the same row. */
  const focusArrow = useRef<string>(undefined);
  function focusRef(key: string) {
    return (direction: "up" | "down") => (button: HTMLButtonElement | null) => {
      if (button && focusArrow.current === `${key}-${direction}`) {
        focusArrow.current = undefined;
        button.focus();
      }
    };
  }
  /** After a move, the same arrow keeps the focus; at the top or bottom that one is greyed out, so the other does. */
  function focusAfterMove(key: string, by: -1 | 1, index: number, count: number) {
    const atEdge = by < 0 ? index === 0 : index === count - 1;
    focusArrow.current = `${key}-${(by < 0) !== atEdge ? "up" : "down"}`;
  }

  /** Moves a user category up or down with its arrows. */
  function moveCategory(id: number, by: -1 | 1) {
    const next = moved(categories.filter((category) => !builtIn(category)), id, by);
    if (!next) return;
    focusAfterMove(`category-${id}`, by, next.findIndex((c) => c.id === id), next.length);
    void saveCategoryOrder(next);
  }

  /** The user categories in a new order (arrows or a drop): shown at once, and saved straight away (reverted if that fails). */
  async function saveCategoryOrder(next: Category[]) {
    setOrderError(undefined);
    onCategoriesReordered([...next, ...categories.filter(builtIn)]);
    try {
      await api.reorderCategories(next.map((category) => category.id));
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setOrderError({ section: "categories", text: `The new order wasn't saved: ${error instanceof Error ? error.message : String(error)}` });
      onNotesChanged();
    }
  }

  /** Moves a tab up or down with its arrows. */
  function moveTab(id: number, by: -1 | 1) {
    const next = moved(tabs, id, by);
    if (!next) return;
    focusAfterMove(`tab-${id}`, by, next.findIndex((t) => t.id === id), next.length);
    void saveTabOrder(next);
  }

  /** The tabs in a new order (arrows or a drop): shown at once, and saved straight away (reverted if that fails). */
  async function saveTabOrder(next: Tab[]) {
    setOrderError(undefined);
    onTabsReordered(next);
    try {
      await api.reorderTabs(next.map((tab) => tab.id));
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setOrderError({ section: "tabs", text: `The new order wasn't saved: ${error instanceof Error ? error.message : String(error)}` });
      onNotesChanged();
    }
  }
  /** Dragging categories and tabs by their grips (the shared list drag); a drop is saved straight away. */
  const userCategories = categories.filter((category) => !builtIn(category));
  const systemCategories = categories.filter(builtIn);
  const categoryListRef = useRef<HTMLUListElement>(null);
  const tabListRef = useRef<HTMLUListElement>(null);
  const { drag: categoryDrag, gripHandlers: categoryGrip } = useListDrag(categoryListRef, (id, target) => {
    const next = movedTo(userCategories, id, target);
    if (next) void saveCategoryOrder(next);
  });
  const { drag: tabDrag, gripHandlers: tabGrip } = useListDrag(tabListRef, (id, target) => {
    const next = movedTo(tabs, id, target);
    if (next) void saveTabOrder(next);
  });
  /** Your number of notes and their size, fetched when the page opens and whenever the notes change. */
  const [stats, setStats] = useState<NoteStats | "failed">();
  useEffect(() => {
    let current = true;
    api
      .myStats()
      .then((found) => current && setStats(found))
      .catch(() => current && setStats("failed"));
    return () => {
      current = false;
    };
  }, [notes]);
  const [busy, setBusy] = useState(false);
  /** Read by each canvas when it opens, so there's no need to pass it around. */
  const [penWidth, setPenWidth] = usePenWidth();
  const [zoom, setZoom] = useZoom();
  /** The result of the last Lifetime button, shown under the buttons. */
  const [result, setResult] = useState<{ text: string; error?: boolean }>();

  function go(event: MouseEvent, target: Page) {
    event.preventDefault();
    onNavigate(target);
  }

  // Each Lifetime button shows how many notes it would change, e.g. "Empty Bin (4)".
  // Reset New also covers notes shared with you that you may edit; the others are only your own notes.
  const newCount = notes.filter((note) => lifetimeOf(note) === LIFETIME_NEW && (!note.shared || allows(note.shared.permission, "edit"))).length;
  const archivedCount = notes.filter((note) => !note.shared && lifetimeOf(note) === LIFETIME_ARCHIVED).length;
  const binCount = notes.filter((note) => !note.shared && lifetimeOf(note) === LIFETIME_BIN).length;

  async function run(action: BulkAction, done: (count: number) => string) {
    setConfirming(undefined);
    setBusy(true);
    setResult(undefined);
    try {
      const { count } = await api.bulkLifetime(action);
      setResult({ text: done(count) });
      if (count > 0) onNotesChanged();
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setResult({ text: `Nothing was changed: ${error instanceof Error ? error.message : String(error)}`, error: true });
    } finally {
      setBusy(false);
    }
  }

  /** "Archived to Bin" and "Empty Bin" ask first, giving the count; with nothing to do, they just say so. */
  function confirmFirst(action: BulkAction, count: number, nothing: string, message: string, label: string) {
    setResult(undefined);
    if (count === 0) setResult({ text: nothing });
    else setConfirming({ action, message, label });
  }

  const doneMessages: Record<BulkAction, (count: number) => string> = {
    "reset-new": (count) => (count === 0 ? "There are no New notes." : `${plural(count, "note")} changed to Active.`),
    "archived-to-bin": (count) => `${plural(count, "note")} moved to the bin.`,
    "empty-bin": (count) => `${plural(count, "note")} permanently deleted.`,
  };

  return (
    <main className="settings-page" ref={pageRef}>
      <div className="settings-heading">
        <h1>{team ? `Settings for ${team.displayName}` : "Settings"}</h1>
        {/* Jump links: each scrolls the page so that its section is at the top. */}
        <nav className="settings-jump" aria-label="Jump to section">
          {(
            [
              ["Categories", categoriesRef],
              ["Tabs", tabsRef],
              ["System", systemRef],
            ] as const
          )
            // A team's Settings have no System section.
            .filter(([label]) => !team || label !== "System")
            .map(([label, ref]) => (
            <button key={label} type="button" onClick={() => jumpTo(ref.current)}>
              {label}
            </button>
          ))}
        </nav>
      </div>

      {/* The help pages are their own pages (not part of the app), so this is a plain link. */}
      <section>
        <h2>Help</h2>
        <p>How to use nwsnotes, from the basics to every feature.</p>
        <a className="button" href="/docs/">
          Help pages
        </a>
      </section>

      {/* How many notes you have and the space they take; nothing if it can't be found out. */}
      {stats !== "failed" && (
        <p className="note-stats">
          {stats ? (
            <>
              {/* The limit only shows once they're near it. */}
              {stats.noteCount >= stats.noteLimit * NOTE_LIMIT_SHOWN_FROM ? (
                <>
                  {owner.has} <strong>{stats.noteCount}</strong> {owner.its}{" "}
                  <strong>{plural(stats.noteLimit, "note")}</strong>
                </>
              ) : (
                <>
                  {owner.has} <strong>{plural(stats.noteCount, "note")}</strong>
                </>
              )}
              , taking up <strong>{formatBytes(stats.noteBytes)}</strong>, plus <strong>{formatBytes(stats.historyBytes)}</strong> for
              their History.
              {/* Likewise the stylus-note limit. */}
              {stats.stylusNoteCount >= stats.stylusNoteLimit * NOTE_LIMIT_SHOWN_FROM && (
                <>
                  {" "}
                  {owner.has} <strong>{stats.stylusNoteCount}</strong> {owner.its} <strong>{plural(stats.stylusNoteLimit, "stylus note")}</strong>.
                </>
              )}
            </>
          ) : (
            `${owner.has} … notes, taking up …`
          )}
        </p>
      )}
      {notice && (
        <p className="lifetime-result" role="status">
          {notice}
        </p>
      )}

      {/* Stylus mode, Columns, Tab counts, Conversation and Zoom side by side; all are remembered on this device only. */}
      {!team && (
        <section className="device-settings">
          <div>
            <label className="switch">
              <input
                type="checkbox"
                role="switch"
                checked={stylusMode}
                onChange={(event) => onStylusModeChange(event.target.checked)}
              />
              <span className="switch-track" aria-hidden="true" />
              <span className="switch-label">Stylus mode</span>
            </label>
            <p>Write new notes with a stylus instead of typing them.</p>
          </div>
          <div className="columns-cell">
            <div className="columns-setting" role="radiogroup" aria-labelledby="columns-label">
              <span id="columns-label" className="switch-label">
                Columns
              </span>
              {COLUMN_CHOICES.map((choice) => (
                <button
                  key={choice.value}
                  type="button"
                  role="radio"
                  aria-checked={columns === choice.value}
                  className={columns === choice.value ? "column-choice chosen" : "column-choice"}
                  onClick={() => onColumnsChange(choice.value)}
                >
                  {choice.label}
                </button>
              ))}
            </div>
            <p>One column, or as many as fit at that width.</p>
          </div>
          <div>
            <label className="switch">
              <input type="checkbox" role="switch" checked={tabCounts} onChange={(event) => onTabCountsChange(event.target.checked)} />
              <span className="switch-track" aria-hidden="true" />
              <span className="switch-label">Tab counts</span>
            </label>
            <p>Show each tab's number of notes beside its name.</p>
          </div>
          <div className="columns-cell">
            <div className="columns-setting" role="radiogroup" aria-labelledby="conversation-placement-label">
              <span id="conversation-placement-label" className="switch-label">
                Conversation
              </span>
              {CONVERSATION_PLACEMENTS.map((choice) => (
                <button
                  key={choice.value}
                  type="button"
                  role="radio"
                  aria-checked={conversationPlacement === choice.value}
                  className={conversationPlacement === choice.value ? "column-choice chosen" : "column-choice"}
                  onClick={() => onConversationPlacementChange(choice.value)}
                >
                  {choice.label}
                </button>
              ))}
            </div>
            <p>Open Conversation from the tabs' "…" menu, or from a tab of its own in the top or left tab strip.</p>
          </div>
          <div className="columns-cell">
            <div className="zoom-setting" role="group" aria-labelledby="zoom-label">
              <span id="zoom-label" className="switch-label">
                Zoom
              </span>
              <button
                type="button"
                className="column-choice"
                aria-label="Zoom out"
                disabled={zoom <= ZOOM_MIN}
                onClick={() => setZoom(zoom - ZOOM_STEP)}
              >
                −
              </button>
              <span className="zoom-value">{zoom}%</span>
              <button
                type="button"
                className="column-choice"
                aria-label="Zoom in"
                disabled={zoom >= ZOOM_MAX}
                onClick={() => setZoom(zoom + ZOOM_STEP)}
              >
                +
              </button>
              <button type="button" className="column-choice" disabled={zoom === ZOOM_DEFAULT} onClick={() => setZoom(ZOOM_DEFAULT)}>
                Reset
              </button>
            </div>
            <p>The size of the text. You can also pinch the notes page to change it.</p>
          </div>
          <p className="device-note">These settings are remembered on this device only.</p>
        </section>
      )}

      {/* Only in stylus mode, which is when there's writing to do. */}
      {stylusMode && !team && (
        <section>
          <h2 id="pen-label">Pen</h2>
          <div className="pen-widths" role="radiogroup" aria-labelledby="pen-label">
            {PEN_WIDTHS.map((width) => (
              <button
                key={width}
                type="button"
                role="radio"
                aria-checked={penWidth === width}
                aria-label={`Pen thickness ${width}px`}
                className={penWidth === width ? "pen-width chosen" : "pen-width"}
                onClick={() => setPenWidth(width)}
              >
                {/* A sample line at this thickness. */}
                <span className="pen-sample" style={{ height: width }} />
                <span className="pen-size">{width}px</span>
              </button>
            ))}
          </div>
          <p>The thickness of lines drawn with the stylus. Remembered on this device only.</p>
        </section>
      )}

      {/* Nothing of a team's notes for the site admin, who isn't in it. */}
      {!team?.siteAdmin && (
        <>
          <section>
            <h2>History</h2>
            <p>See your last 500 changes from the past 30 days, and go back to how things were after any of them.</p>
            <a className="button" href={pathFor({ name: "history" })} onClick={(event) => go(event, { name: "history" })}>
              History
            </a>
          </section>

          <section>
            <h2>Backup</h2>
            <p>Download a file with all your notes, categories, tags and tabs.</p>
            {/* A plain link: the session cookie is sent with it, and the server names the file. A team's names the team (it can't send a header). */}
            <a className="button" href={team ? `/api/notes/download?account=${team.id}` : "/api/notes/download"} download>
              Download backup
            </a>
          </section>
        </>
      )}

      <section>
        <h2>Lifetime</h2>
        <p>Every note is New, Active, Waiting, Archived or in the Bin.</p>
        {team === undefined && (
          <p>
            You can also have up to {LIFETIME_STATES_MAX} custom Active states, which behave like Active:{" "}
            <a
              href={pathFor({ name: "category", id: LIFETIME_CATEGORY_ID })}
              onClick={(event) => go(event, { name: "category", id: LIFETIME_CATEGORY_ID })}
            >
              custom Active states
            </a>
            .
          </p>
        )}
        {/* The site admin can change a team's settings, but not its notes. */}
        {!team?.siteAdmin && (
          <div className="lifetime-buttons">
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => void run("reset-new", doneMessages["reset-new"])}
            >
              Reset New ({newCount})
            </button>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() =>
                confirmFirst(
                  "archived-to-bin",
                  archivedCount,
                  "There are no archived notes.",
                  `Move ${plural(archivedCount, "archived note")} to the bin?`,
                  "Move to bin",
                )
              }
            >
              Archived to Bin ({archivedCount})
            </button>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() =>
                confirmFirst(
                  "empty-bin",
                  binCount,
                  "The bin is empty.",
                  `Permanently delete ${plural(binCount, "note")} in the bin?`,
                  "Delete",
                )
              }
            >
              Empty Bin ({binCount})
            </button>
          </div>
        )}
        {result && (
          <p className={result.error ? "save-error" : "lifetime-result"} role="status">
            {result.text}
          </p>
        )}
        <DaysSetting
          id="new-days"
          label="New notes become Active after"
          saved={me.newDays ?? NEW_DAYS_DEFAULT}
          min={NEW_DAYS_MIN}
          max={NEW_DAYS_MAX}
          rule={NEW_DAYS_RULE}
          send={(newDays) => api.setNewDays({ newDays })}
          done={(days) => `New notes will become Active after ${plural(days, "day")}.`}
          onMeChanged={onMeChanged}
          onSessionExpired={onSessionExpired}
        />
        <DaysSetting
          id="bin-days"
          label="Notes in the Bin are deleted after"
          saved={me.binDays ?? BIN_DAYS_DEFAULT}
          min={BIN_DAYS_MIN}
          max={BIN_DAYS_MAX}
          rule={BIN_DAYS_RULE}
          send={(binDays) => api.setBinDays({ binDays })}
          done={(days) => `Notes will be deleted after ${plural(days, "day")} in the bin.`}
          onMeChanged={onMeChanged}
          onSessionExpired={onSessionExpired}
        />
        {confirming && (
          <ConfirmDialog
            message={confirming.message}
            confirmLabel={confirming.label}
            onConfirm={() => void run(confirming.action, doneMessages[confirming.action])}
            onCancel={() => setConfirming(undefined)}
          />
        )}
      </section>

      <section>
        <h2>Filters</h2>
        <p>How far back the &quot;Created recently&quot; and &quot;Modified recently&quot; Properties filters look.</p>
        <DaysSetting
          id="recent-hours"
          label="Recently means within the last"
          unit="hours"
          saved={me.recentHours ?? RECENT_HOURS_DEFAULT}
          min={RECENT_HOURS_MIN}
          max={RECENT_HOURS_MAX}
          rule={RECENT_HOURS_RULE}
          send={(recentHours) => api.setRecentHours({ recentHours })}
          done={(hours) => `Recently now means within the last ${plural(hours, "hour")}.`}
          onMeChanged={onMeChanged}
          onSessionExpired={onSessionExpired}
        />
      </section>

      <section ref={categoriesRef}>
        <h2>Categories</h2>
        <p>Tags are arranged into categories. Click a category to rename it or its tags, or to add tags.</p>
        {categories.length > 0 && (
          <ul className="category-list" ref={categoryListRef}>
            {[...rowsWithGap(userCategories, (c) => c.id, categoryDrag), ...systemCategories.map((item) => ({ item }))].map((row) => {
              if ("gap" in row) return <li key="drag-gap" className="drag-gap" style={{ height: row.gap }} aria-hidden />;
              const category = row.item;
              const details = (
                <>
                  <span className="category-name">{category.name}</span>
                  {builtIn(category) && <span className="category-kind">built-in</span>}
                  {category.multiSelect && <span className="category-kind">multi-select</span>}
                  <span className="category-tags">
                    {category.tags.map((tag, index) => (
                      <span key={tag.id}>
                        {index > 0 && ", "}
                        {/* A tag with a colour has a small box of it before its name. */}
                        {tag.hue !== undefined && (
                          <span className="hue-dot" style={{ background: hueColour(tag.hue, "swatch") }} aria-hidden />
                        )}
                        {tagLabel(tag)}
                        <SettingsSharingIcon tag={tag} />
                      </span>
                    ))}
                  </span>
                </>
              );
              const page: Page = { name: "category", id: category.id };
              const index = userCategories.findIndex((c) => c.id === category.id);
              const dragging = categoryDrag?.id === category.id;
              return (
                <li
                  key={category.id}
                  {...(!builtIn(category) && { "data-drag-id": category.id })}
                  className={dragging ? "dragging" : undefined}
                  style={dragging ? draggedStyle(categoryDrag) : undefined}
                >
                  {builtIn(category) ? (
                    <span className="drag-grip-space" aria-hidden />
                  ) : (
                    <DragGrip label={`Drag ${category.name}`} handlers={categoryGrip(category.id)} />
                  )}
                  {/* The built-in categories can't be moved. Lifetime is a link in a Personal notebook, for its custom Active
                      states (a team's can't be edited, so it isn't); "Shared with me" is, for the order and colours of its tags. */}
                  {category.system && (team !== undefined || category.id !== LIFETIME_CATEGORY_ID) ? (
                    <span className="tab-entry">{details}</span>
                  ) : (
                    <a href={pathFor(page)} onClick={(event) => go(event, page)}>
                      {details}
                    </a>
                  )}
                  {builtIn(category) ? (
                    <span className="order-buttons" aria-hidden />
                  ) : (
                    <OrderButtons
                      name={category.name}
                      first={index === 0}
                      last={index === userCategories.length - 1}
                      onMove={(by) => void moveCategory(category.id, by)}
                      focusRef={focusRef(`category-${category.id}`)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {orderError?.section === "categories" && (
          <p className="save-error" role="alert">
            {orderError.text}
          </p>
        )}
        {userCategories.length >= CATEGORIES_MAX ? (
          <p className="hint">You have the most categories you can ({CATEGORIES_MAX}). Delete one to add another.</p>
        ) : (
          <a
            className="button"
            href={pathFor({ name: "category", id: "new" })}
            onClick={(event) => go(event, { name: "category", id: "new" })}
          >
            Add category
          </a>
        )}
      </section>

      <section ref={tabsRef}>
        <h2>Tabs</h2>
        <p>A tab shows only the notes with the tags it lists. A pinned long note opens its editor instead. Click a tab to change or delete it.</p>
        <ul className="category-list" ref={tabListRef}>
          <li>
            {/* "All" is always the first tab, so it can't be moved. */}
            <span className="drag-grip-space" aria-hidden />
            {/* The built-in tab: its page only sets where it shows. */}
            <a href={pathFor({ name: "tab", id: "all" })} onClick={(event) => go(event, { name: "tab", id: "all" })}>
              <span className="category-name">{ALL_TAB_NAME}</span>
              {allTabPlacement === "left" && <span className="category-kind">left</span>}
              <span className="category-tags">Always shows every note</span>
            </a>
            {/* "All" is always the first tab, so it can't be moved. */}
            <span className="order-buttons" aria-hidden />
          </li>
          {rowsWithGap(tabs, (tab) => tab.id, tabDrag).map((row) => {
            if ("gap" in row) return <li key="drag-gap" className="drag-gap" style={{ height: row.gap }} aria-hidden />;
            const tab = row.item;
            const index = tabs.indexOf(tab);
            const page: Page = { name: "tab", id: tab.id };
            const dragging = tabDrag?.id === tab.id;
            return (
              <li
                key={tab.id}
                data-drag-id={tab.id}
                className={dragging ? "dragging" : undefined}
                style={dragging ? draggedStyle(tabDrag) : undefined}
              >
                <DragGrip label={`Drag ${tab.name}`} handlers={tabGrip(tab.id)} />
                <a href={pathFor(page)} onClick={(event) => go(event, page)}>
                  <span className="category-name">{tab.name}</span>
                  {tab.spokenName && <span className="spoken-name">({tab.spokenName})</span>}
                  {tab.placement === "left" && tab.menuId === undefined && <span className="category-kind">left</span>}
                  {tab.noteId !== undefined && <span className="category-kind">note</span>}
                  {isMenuTab(tab) && <span className="category-kind">menu</span>}
                  {tab.menuId !== undefined && (
                    <span className="category-kind">in {tabs.find((menu) => menu.id === tab.menuId)?.name ?? "a menu"}</span>
                  )}
                  <div className="category-tags">
                    {isMenuTab(tab) ? (
                      <span className="menu-tab-members">
                        {menuMembers(tabs, tab.id)
                          .map((member) => member.name)
                          .join(", ") || "No tabs yet"}
                      </span>
                    ) : tab.noteId !== undefined ? (
                      <span className="pinned-note-title">{pinnedNoteText(notes, tab.noteId)}</span>
                    ) : (
                    <TagPills
                      tagIds={tab.categories.flatMap((filter) => filter.tagIds)}
                      crossedTagIds={tab.categories.flatMap((filter) => filter.notTagIds ?? [])}
                      categories={categories}
                      allLifetime
                      showSharing
                      extra={[
                        ...validProperties(tab.properties).map((id) => ({
                          kind: "property" as const,
                          text: `${id < 0 ? "not " : ""}${PROPERTIES_CATEGORY.tags.find((rule) => rule.id === Math.abs(id))!.name}`,
                          title: PROPERTIES_CATEGORY.name,
                        })),
                        // Its parent notes, purple like a child note's parent pill (notes since deleted are left out).
                        ...(tab.parents ?? []).flatMap((id) => {
                          const parent = notes.find((note) => note.id === id);
                          return parent
                            ? [{ kind: "parent" as const, text: shortTitle(parent, 20), title: `Parent note: ${withoutMarkers(parent.titleText ?? "")}` }]
                            : [];
                        }),
                      ]}
                    />
                    )}
                  </div>
                </a>
                <OrderButtons
                  name={tab.name}
                  first={index === 0}
                  last={index === tabs.length - 1}
                  onMove={(by) => void moveTab(tab.id, by)}
                  focusRef={focusRef(`tab-${tab.id}`)}
                />
              </li>
            );
          })}
        </ul>
        {orderError?.section === "tabs" && (
          <p className="save-error" role="alert">
            {orderError.text}
          </p>
        )}
        {tabs.length >= TABS_MAX ? (
          <p className="hint">You have the most tabs you can ({TABS_MAX}). Delete one to add another.</p>
        ) : (
          <div className="form-buttons">
            <a
              className="button"
              href={pathFor({ name: "tab", id: "new" })}
              onClick={(event) => go(event, { name: "tab", id: "new" })}
            >
              Add tab
            </a>
            <a
              className="button"
              href={pathFor({ name: "tab", id: "new-note" })}
              onClick={(event) => go(event, { name: "tab", id: "new-note" })}
            >
              Pin a long note
            </a>
            <a
              className="button"
              href={pathFor({ name: "tab", id: "new-menu" })}
              onClick={(event) => go(event, { name: "tab", id: "new-menu" })}
            >
              Add menu
            </a>
          </div>
        )}
      </section>

      {/* A notebook's templates: not for the site admin, who isn't in the team. */}
      {!team?.siteAdmin && (
        <section>
          <h2>Templates</h2>
          <p>Text you can insert into the details of any long note.</p>
          <a className="button" href={pathFor({ name: "templates" })} onClick={(event) => go(event, { name: "templates" })}>
            Templates
          </a>
        </section>
      )}

      {/* The rest is about the person and this device, not a notebook: not in a team's Settings. */}
      {!team && (
        <>
          <AppVersion sectionRef={systemRef} />

          <Reminders />

          <TextMessages notes={notes} tabs={tabs.filter(isFilterTab)} onSessionExpired={onSessionExpired} />

          <Alexa notes={notes} tabs={tabs.filter(isFilterTab)} onSessionExpired={onSessionExpired} />

          <GoogleCalendarSection notes={notes} onSessionExpired={onSessionExpired} />

          <ConnectedApps onSessionExpired={onSessionExpired} />

          {me.admin && (
            <section>
              <h2>Users</h2>
              <p>Add people, reset their passwords, and turn accounts off and on.</p>
              <a className="button" href={pathFor({ name: "users" })} onClick={(event) => go(event, { name: "users" })}>
                Manage users
              </a>
            </section>
          )}

          {me.admin && <ServerLogSection onNavigate={onNavigate} onSessionExpired={onSessionExpired} />}

          <section>
            <h2>Account</h2>
            <p>
              Logged in as {me.displayName} ({me.loginName})
            </p>
            <div className="lifetime-buttons">
              <button type="button" className="button" onClick={() => onNavigate({ name: "account" })}>
                Change name, initials or email
              </button>
              <button type="button" className="button" onClick={() => onNavigate({ name: "password" })}>
                Change password
              </button>
              <button
                type="button"
                className="button"
                onClick={() =>
                  void countPending()
                    .catch(() => 0)
                    .then((count) => (count > 0 ? setConfirmingLogout(count) : onLogout()))
                }
              >
                Log out
              </button>
            </div>
            {confirmingLogout !== undefined && (
              <ConfirmDialog
                message={`${confirmingLogout} ${confirmingLogout === 1 ? "change hasn't" : "changes haven't"} been saved to the server yet. Log out anyway and lose them?`}
                confirmLabel="Log out"
                onConfirm={() => {
                  setConfirmingLogout(undefined);
                  onLogout();
                }}
                onCancel={() => setConfirmingLogout(undefined)}
              />
            )}
          </section>
        </>
      )}
      {/* Room for the jump links to bring the last sections to the top (see jumpTo). */}
      <div ref={spacerRef} aria-hidden />
    </main>
  );
}

const REMINDER_TEXT: Record<ReminderState, string> = {
  unavailable: "Reminders aren't available in development.",
  blocked: "This browser blocks notifications from this site. Allow them in the browser's site settings to get reminders.",
  on: "This device gets a notification when a note falls due.",
  off: "This device doesn't get reminders when notes fall due.",
};

/** Whether this device gets due-date reminders, with buttons to turn them on or off and to send a test. */
function Reminders() {
  const [state, setState] = useState<ReminderState>();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; error?: boolean }>();

  useEffect(() => {
    let current = true;
    reminderState()
      .then((next) => current && setState(next))
      .catch(() => current && setState("off"));
    return () => {
      current = false;
    };
  }, []);

  async function run(action: () => Promise<string | void>) {
    setBusy(true);
    setResult(undefined);
    try {
      const text = await action();
      if (text) setResult({ text });
    } catch (error) {
      setResult({ text: error instanceof Error ? error.message : String(error), error: true });
    } finally {
      setBusy(false);
    }
  }

  // "unavailable" in development: the browser in other cases may still lack push support.
  const text = state === "unavailable" && !import.meta.env.DEV ? "This browser can't show reminders." : state && REMINDER_TEXT[state];

  return (
    <section>
      <h2>Reminders</h2>
      <p>{text ?? "Checking…"}</p>
      <div className="lifetime-buttons">
        {(state === "on" || state === "off") && (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => void run(async () => setState(await (state === "on" ? turnOffReminders() : turnOnReminders())))}
          >
            {state === "on" ? "Turn off" : "Turn on"}
          </button>
        )}
        {state === "on" && (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const { count } = await api.pushTest();
                return `Test reminder sent to ${plural(count, "device")}.`;
              })
            }
          >
            Send test
          </button>
        )}
      </div>
      {result && (
        <p className={result.error ? "save-error" : "lifetime-result"} role="status">
          {result.text}
        </p>
      )}
    </section>
  );
}

/**
 * Adding notes by text message: link this person's phone to their account with a code texted to the
 * nwsnotes number. Hidden when the server doesn't have text messages set up (it answers 404).
 */
function TextMessages({ notes, tabs, onSessionExpired }: { notes: Note[]; tabs: Tab[]; onSessionExpired: () => void }) {
  const [status, setStatus] = useState<SmsStatus | "off">();
  const [code, setCode] = useState<SmsLinkCode>();
  const [confirmingUnlink, setConfirmingUnlink] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [devicesNotified, setDevicesNotified] = useState<boolean>();

  // Fetched when the page opens, and again whenever the notes change: a phone being linked tells this page
  // to reload (a live update), so it then shows as linked.
  useEffect(() => {
    let current = true;
    api
      .smsStatus()
      .then((found) => {
        if (!current) return;
        setStatus(found);
        if (found.linked) setCode(undefined);
      })
      .catch((err: unknown) => {
        if (!current) return;
        if (err instanceof ApiError && err.isUnauthorized) onSessionExpired();
        else if (err instanceof ApiError && err.status === 404) setStatus("off");
      });
    return () => {
      current = false;
    };
  }, [notes, onSessionExpired]);

  useEffect(() => {
    reminderState()
      .then((state) => setDevicesNotified(state === "on"))
      .catch(() => setDevicesNotified(false));
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (err) {
      if (err instanceof ApiError && err.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (status === undefined || status === "off") return null;
  const smsNumber = formatPhoneNumber(status.smsNumber);
  const exampleTab = tabs[0]?.spokenName ?? tabs[0]?.name ?? "Shopping";

  return (
    <section className="text-messages">
      <h2>Text messages</h2>
      <p>
        Add notes by texting them to {smsNumber}, e.g. by saying "Hey Google, send a text to nwsnotes: Add {exampleTab}, buy
        milk" in the car. Start a text with "Add" and a tab's name (or its spoken name) to put the note in that tab, or
        with "New" for a note with no tags.
      </p>
      {status.linked ? (
        <>
          <p>
            Linked to <strong>{formatPhoneNumber(status.phoneNumber)}</strong>. Save {smsNumber} in that phone's contacts as
            "nwsnotes".
          </p>
          <button type="button" className="button" disabled={busy} onClick={() => setConfirmingUnlink(true)}>
            Unlink
          </button>
        </>
      ) : code ? (
        <p className="sms-code" role="status">
          Text <strong className="sms-code-digits">{code.code}</strong> to{" "}
          <a href={`sms:${code.smsNumber}?body=${code.code}`}>{smsNumber}</a> from your phone. The code works for 15
          minutes.
        </p>
      ) : (
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => void run(async () => setCode(await api.smsLinkCode()))}
        >
          Link my phone
        </button>
      )}
      {devicesNotified === false && (
        <p className="hint">Turn on reminders on this device to be told about each note you text.</p>
      )}
      {error && (
        <p className="save-error" role="alert">
          {error}
        </p>
      )}
      {confirmingUnlink && status.linked && (
        <ConfirmDialog
          message={`Unlink ${formatPhoneNumber(status.phoneNumber)}? Texts from it will no longer add notes.`}
          confirmLabel="Unlink"
          onConfirm={() => {
            setConfirmingUnlink(false);
            void run(async () => setStatus(await api.smsUnlink()));
          }}
          onCancel={() => setConfirmingUnlink(false)}
        />
      )}
    </section>
  );
}

/**
 * Adding notes by Alexa (see Specs/alexa.md): link this person's Alexa account to their nwsnotes account
 * with a code said to Alexa. Hidden when the server doesn't have Alexa set up (it answers 404).
 */
function Alexa({ notes, tabs, onSessionExpired }: { notes: Note[]; tabs: Tab[]; onSessionExpired: () => void }) {
  const [status, setStatus] = useState<AlexaStatus | "off">();
  const [code, setCode] = useState<AlexaLinkCode>();
  const [confirmingUnlink, setConfirmingUnlink] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  // Fetched when the page opens, and again whenever the notes change: Alexa being linked tells this page
  // to reload (a live update), so it then shows as linked.
  useEffect(() => {
    let current = true;
    api
      .alexaStatus()
      .then((found) => {
        if (!current) return;
        setStatus(found);
        if (found.linked) setCode(undefined);
      })
      .catch((err: unknown) => {
        if (!current) return;
        if (err instanceof ApiError && err.isUnauthorized) onSessionExpired();
        else if (err instanceof ApiError && err.status === 404) setStatus("off");
      });
    return () => {
      current = false;
    };
  }, [notes, onSessionExpired]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (err) {
      if (err instanceof ApiError && err.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (status === undefined || status === "off") return null;
  const exampleTab = tabs[0]?.spokenName ?? tabs[0]?.name ?? "Shopping";

  return (
    <section className="alexa">
      <h2>Alexa</h2>
      <p>
        Add notes by saying them to an Echo, e.g. "Alexa, ask {ALEXA_NAME} to add {exampleTab} oat milk". Start with
        "add" and a tab's name (or its spoken name) to put the note in that tab, or with "new" for a note with no tags.
        Alexa reads each note back.
      </p>
      {status.linked ? (
        <>
          <p>
            Linked to Alexa. If Alexa says it isn't linked, press Link Alexa again.
          </p>
          <div className="lifetime-buttons">
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => void run(async () => setCode(await api.alexaLinkCode()))}
            >
              Link Alexa
            </button>
            <button type="button" className="button" disabled={busy} onClick={() => setConfirmingUnlink(true)}>
              Unlink
            </button>
          </div>
        </>
      ) : (
        !code && (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => void run(async () => setCode(await api.alexaLinkCode()))}
          >
            Link Alexa
          </button>
        )
      )}
      {code && (
        <p className="alexa-code" role="status">
          Say "Alexa, ask {ALEXA_NAME} to link <strong className="alexa-code-digits">{code.code}</strong>". The code
          works for 15 minutes.
        </p>
      )}
      {error && (
        <p className="save-error" role="alert">
          {error}
        </p>
      )}
      {confirmingUnlink && status.linked && (
        <ConfirmDialog
          message="Unlink Alexa? It will no longer add notes."
          confirmLabel="Unlink"
          onConfirm={() => {
            setConfirmingUnlink(false);
            void run(async () => setStatus(await api.alexaUnlink()));
          }}
          onCancel={() => setConfirmingUnlink(false)}
        />
      )}
    </section>
  );
}

/** A token's date in its list: e.g. "3 Jan 2027". */
function tokenDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/**
 * Connected apps (see Specs/api.md): the tokens the person's own apps and scripts add notes with. A new
 * token is shown once, in a pop-up with a Copy button; after that only its name and last 4 characters.
 */
function ConnectedApps({ onSessionExpired }: { onSessionExpired: () => void }) {
  const [tokens, setTokens] = useState<ApiTokenSummary[]>();
  const [name, setName] = useState("");
  const [created, setCreated] = useState<CreatedApiToken>();
  const [deleting, setDeleting] = useState<ApiTokenSummary>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  /** The tokens couldn't be fetched (offline, say). */
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let current = true;
    api
      .apiTokens()
      .then((found) => {
        if (current) setTokens(found);
      })
      .catch((err: unknown) => {
        if (!current) return;
        if (err instanceof ApiError && err.isUnauthorized) onSessionExpired();
        else setLoadFailed(true);
      });
    return () => {
      current = false;
    };
  }, [onSessionExpired]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await action();
    } catch (err) {
      if (err instanceof ApiError && err.isUnauthorized) {
        onSessionExpired();
        return;
      }
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function make(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const made = await api.createApiToken(name);
      setTokens((before) => [...(before ?? []), made.summary]);
      setName("");
      setCreated(made);
    });
  }

  const address = `${window.location.origin}${API_INGEST_PATH}`;

  return (
    <section className="connected-apps">
      <h2>Connected apps</h2>
      <p>
        Your own apps and scripts, such as an Outlook macro, can add notes to nwsnotes. Make a token for each one, and
        have it send notes to <code>{address}</code>. <a href="/docs/api/">How to use it</a>
      </p>
      {loadFailed && <p className="hint">Your tokens can't be shown right now. They can be once nwsnotes can be reached.</p>}
      {tokens && tokens.length > 0 && (
        <ul className="api-token-list" aria-label="Tokens">
          {tokens.map((token) => (
            <li key={token.id}>
              <span className="api-token-name">{token.name}</span>
              <span className="hint">
                ending {token.hint} · made {tokenDate(token.createdDateTime)} ·{" "}
                {token.lastUsedDateTime ? `last used ${tokenDate(token.lastUsedDateTime)}` : "not used yet"}
              </span>
              <button type="button" className="button" disabled={busy} onClick={() => setDeleting(token)} aria-label={`Delete ${token.name}`}>
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
      {tokens && tokens.length >= API_TOKENS_MAX ? (
        <p className="hint">You have {API_TOKENS_MAX} tokens, the most there can be. Delete one to make another.</p>
      ) : (
        tokens && (
          <form className="api-token-form" onSubmit={make}>
            <label htmlFor="api-token-name">New token's name</label>
            <input
              id="api-token-name"
              type="text"
              maxLength={API_TOKEN_NAME_MAX_LENGTH}
              placeholder="e.g. Outlook macro"
              value={name}
              disabled={busy}
              onChange={(event) => {
                setName(event.target.value);
                setError(undefined);
              }}
            />
            <button type="submit" className="button" disabled={busy || name.trim() === ""}>
              Make token
            </button>
          </form>
        )
      )}
      {error && (
        <p className="save-error" role="alert">
          {error}
        </p>
      )}
      {created && <NewTokenDialog created={created} onDone={() => setCreated(undefined)} />}
      {deleting && (
        <ConfirmDialog
          message={`Delete the token "${deleting.name}"? Apps using it will no longer be able to add notes.`}
          confirmLabel="Delete"
          onConfirm={() => {
            const token = deleting;
            setDeleting(undefined);
            void run(async () => setTokens(await api.deleteApiToken(token.id)));
          }}
          onCancel={() => setDeleting(undefined)}
        />
      )}
    </section>
  );
}

/** A new token, shown once, with a Copy button. */
function NewTokenDialog({ created, onDone }: { created: CreatedApiToken; onDone: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState<string>();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(created.token);
      setCopied("Copied.");
    } catch {
      setCopied("Couldn't copy it: select it and copy it instead.");
    }
  }

  return (
    <dialog
      ref={ref}
      className="confirm-dialog new-token-dialog"
      aria-label="New token"
      onCancel={(event) => {
        event.preventDefault();
        onDone();
      }}
    >
      <p>
        The token for "{created.summary.name}". Copy it into your app now: it won't be shown again. Anyone who has it can
        add notes to your notebook, so keep it private.
      </p>
      <p className="new-token" data-testid="new-token">
        {created.token}
      </p>
      {copied && (
        <p className="hint" role="status">
          {copied}
        </p>
      )}
      <div className="form-buttons">
        <button type="button" className="button" onClick={() => void copy()}>
          Copy
        </button>
        <button type="button" className="button primary" onClick={onDone} autoFocus>
          Done
        </button>
      </div>
    </dialog>
  );
}

/** Where the Connect button goes: the server sends the browser on to Google's sign-in, and back to Settings. */
const GOOGLE_CONNECT_PATH = "/api/google/connect";

/** What Settings says on coming back from Google's sign-in (`?google=...`). */
const GOOGLE_RESULTS: Record<string, { text: string; error?: boolean }> = {
  connected: { text: "Google Calendar is connected." },
  declined: { text: "Google Calendar wasn't connected, as access wasn't allowed.", error: true },
  failed: { text: "Google Calendar couldn't be connected. Please try again.", error: true },
};

/**
 * Syncing notes with Google Calendar (see Specs/google-calendar.md): connect, disconnect, and any problem
 * that has stopped the sync. Hidden when the server doesn't have it set up (it answers 404).
 */
function GoogleCalendarSection({ notes, onSessionExpired }: { notes: Note[]; onSessionExpired: () => void }) {
  const [status, setStatus] = useState<GoogleStatus | "off">();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  // Back from Google's sign-in: says how it went, once, and tidies the address.
  const [result] = useState(() => GOOGLE_RESULTS[new URLSearchParams(window.location.search).get("google") ?? ""]);
  useEffect(() => {
    if (!result) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("google");
    window.history.replaceState(window.history.state, "", url.toString());
  }, [result]);

  // Again whenever the notes change, so a problem found by a sync shows.
  useEffect(() => {
    let current = true;
    api
      .googleStatus()
      .then((found) => current && setStatus(found))
      .catch((err: unknown) => {
        if (!current) return;
        if (err instanceof ApiError && err.isUnauthorized) onSessionExpired();
        else if (err instanceof ApiError && err.status === 404) setStatus("off");
      });
    return () => {
      current = false;
    };
  }, [notes, onSessionExpired]);

  async function disconnect() {
    setConfirmingDisconnect(false);
    setBusy(true);
    setError(undefined);
    try {
      setStatus(await api.googleDisconnect());
    } catch (err) {
      if (err instanceof ApiError && err.isUnauthorized) return onSessionExpired();
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (status === undefined || status === "off") return null;
  return (
    <section className="google-calendar">
      <h2>Google Calendar</h2>
      {result && (
        <p className={result.error ? "save-error" : "hint"} role="status">
          {result.text}
        </p>
      )}
      {status.connected ? (
        <>
          <p>
            Connected. Notes with a due date are in the <strong>nwsnotes</strong> calendar in your Google account, and
            events you add to it become notes. Their alerts come from Google Calendar.
          </p>
          <p>
            To give an event tags, put hashtags on the first line of its description, or in its title, e.g. #Shopping
            (with _ for a space: #Garden_ideas).
          </p>
          {status.problem && (
            <p className="save-error" role="alert">
              {status.problem}
            </p>
          )}
          <div className="form-buttons">
            {status.problem && (
              <a className="button primary" href={GOOGLE_CONNECT_PATH}>
                Connect again
              </a>
            )}
            <button type="button" className="button" disabled={busy} onClick={() => setConfirmingDisconnect(true)}>
              Disconnect
            </button>
          </div>
        </>
      ) : (
        <>
          <p>
            Show your notes with a due date in Google Calendar, and add notes from it. nwsnotes makes a calendar called
            "nwsnotes" in your Google account.
          </p>
          <a className="button" href={GOOGLE_CONNECT_PATH}>
            Connect Google Calendar
          </a>
        </>
      )}
      {error && (
        <p className="save-error" role="alert">
          {error}
        </p>
      )}
      {confirmingDisconnect && (
        <ConfirmDialog
          message="Disconnect Google Calendar? The nwsnotes calendar stays in your Google account, but stops being updated."
          confirmLabel="Disconnect"
          onConfirm={() => void disconnect()}
          onCancel={() => setConfirmingDisconnect(false)}
        />
      )}
    </section>
  );
}

// E.g. "30 Oct 2026, 14:05", in this device's time zone.
const buildTimeText = buildTime.toLocaleString("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** Which version is running (when it was built), and a button to check for a new one straight away. */
/** `sectionRef`: the System jump link at the top of the page scrolls to it. */
function AppVersion({ sectionRef }: { sectionRef: RefObject<HTMLElement | null> }) {
  const updateReady = useUpdateReady();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<{ upToDate: true } | { error: string }>();

  async function check() {
    setChecking(true);
    setResult(undefined);
    try {
      // A new version shows its own line below, via useUpdateReady.
      if (!(await checkForUpdate())) setResult({ upToDate: true });
    } catch (error) {
      setResult({ error: error instanceof Error ? error.message : String(error) });
    } finally {
      setChecking(false);
    }
  }

  return (
    <section ref={sectionRef}>
      <h2>App version</h2>
      <p>Version: {buildTimeText}</p>
      <button type="button" className="button" disabled={!updatesAvailable || checking} onClick={() => void check()}>
        {checking ? "Checking…" : "Check for updates"}
      </button>
      {!updatesAvailable ? (
        <p className="lifetime-result">Updates aren't available in development.</p>
      ) : updateReady ? (
        <p className="lifetime-result update-ready">
          A new version is ready.
          <button type="button" className="button" onClick={() => void reloadToUpdate()}>
            Reload
          </button>
        </p>
      ) : result && "error" in result ? (
        <p className="save-error" role="alert">
          Couldn't check for updates: {result.error}
        </p>
      ) : result ? (
        <p className="lifetime-result">You have the latest version.</p>
      ) : null}
    </section>
  );
}

/** The built-in categories: Lifetime, and "Shared with me" (when anything is shared with you). They can't be moved. */
function builtIn(category: Category): boolean {
  return category.system === true || category.shared === true;
}
