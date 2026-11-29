import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCheck, faChevronDown, faUpRightAndDownLeftFromCenter } from "@fortawesome/free-solid-svg-icons";
import { BLOCKED_HINT, TabLabel, tabText, type TabEntry } from "./Header";

/*
 * Side-by-side tabs (see Specs/tabs.md): one column per tab, each with a header (the tab dropdown and
 * the expand button) over its own scrolling list of notes.
 */

interface ColumnProps {
  index: number;
  /** The column's tab. */
  entry: TabEntry;
  /** Every tab, for the dropdown ("All" first). */
  tabEntries: TabEntry[];
  /** The Active column: new notes go to its tab, and its header is highlighted. */
  active: boolean;
  /** While a note is being edited without a title (or saving), the headers can't be used, like the tabs. */
  blocked: boolean;
  onActivate: () => void;
  /** A tab chosen in the dropdown (one shown in another column swaps with it). */
  onChoose: (id: number | undefined) => void;
  onExpand: () => void;
  /** What the column lists, as it changes: when the tab changes it jumps to the bottom (the newest notes). */
  tabKey: string;
  /** How many notes it lists: when there are more (a note was added), it jumps to the bottom. */
  length: number;
  /** Set when a note was just added at the top: the jump goes to the top instead (only the Active column's). */
  scrollToTop?: RefObject<boolean>;
  /** Set while a note dragged into a column is dropped: it isn't a note added, so the column stays where it is. */
  holdScroll: RefObject<boolean>;
  /** Whether there's nothing to list (no notes, and no gap for a dragged one). */
  empty: boolean;
  /** The column's scrolling list, for dragging between columns. */
  listRef?: (element: HTMLDivElement | null) => void;
  /** Shown when the column lists no notes. */
  emptyText: string;
  /** The list's items (the notes, and while dragging a gap). */
  children: ReactNode;
  /** Classes for the column while a note is dragged (a drop target, or one that can't take the note). */
  dropClass?: string;
  /** Why the column can't take the dragged note, as a hint. */
  dropHint?: string;
}

/** One side-by-side column: its header, then its notes, which scroll on their own. */
export function SideColumn({
  index,
  entry,
  tabEntries,
  active,
  blocked,
  onActivate,
  onChoose,
  onExpand,
  tabKey,
  length,
  scrollToTop,
  holdScroll,
  empty,
  listRef,
  emptyText,
  children,
  dropClass,
  dropHint,
}: ColumnProps) {
  const ownList = useRef<HTMLDivElement>(null);
  /** What the list last showed, and how many notes. */
  const shown = useRef<{ key: string; length: number }>(undefined);
  // Like the one-tab list: to the bottom when it opens, when its tab changes and when a note is added to it.
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = { key: tabKey, length };
    const list = ownList.current;
    const jump = !before || before.key !== tabKey || (length > before.length && !holdScroll.current);
    if (list && jump) list.scrollTop = scrollToTop?.current ? 0 : list.scrollHeight;
  }, [tabKey, length, scrollToTop, holdScroll]);

  const label = `Column ${index + 1}: ${entry.name}`;
  return (
    <section className={["side-column", active && "active", dropClass].filter(Boolean).join(" ")} aria-label={label} title={dropHint}>
      <div
        className={blocked ? "side-column-header blocked" : "side-column-header"}
        data-saves-edit
        aria-disabled={blocked || undefined}
        title={blocked ? BLOCKED_HINT : undefined}
        onClick={() => {
          if (!blocked) onActivate();
        }}
      >
        <ColumnTabPicker entry={entry} tabEntries={tabEntries} blocked={blocked} active={active} onChoose={onChoose} />
        <button
          type="button"
          className="note-button"
          aria-label="Show only this tab"
          title={blocked ? BLOCKED_HINT : "Show only this tab"}
          disabled={blocked}
          onClick={(event) => {
            event.stopPropagation();
            onExpand();
          }}
        >
          <FontAwesomeIcon icon={faUpRightAndDownLeftFromCenter} />
        </button>
      </div>
      <div
        className="note-list side-column-list"
        data-side-column={index}
        ref={(element) => {
          ownList.current = element;
          listRef?.(element);
        }}
      >
        {empty ? <p className="empty">{emptyText}</p> : <ul>{children}</ul>}
      </div>
    </section>
  );
}

/** A column's tab dropdown: the tab's name (bold in the Active column), opening a list of every tab. */
function ColumnTabPicker({
  entry,
  tabEntries,
  blocked,
  active,
  onChoose,
}: {
  entry: TabEntry;
  tabEntries: TabEntry[];
  blocked: boolean;
  active: boolean;
  onChoose: (id: number | undefined) => void;
}) {
  /** Where the open list sits, on the window (below the button, lined up with its left edge). */
  const [position, setPosition] = useState<{ top: number; left: number }>();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Close when clicking elsewhere, pressing Escape or resizing.
  useEffect(() => {
    if (!position) return;
    const close = () => setPosition(undefined);
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", close);
    };
  }, [position]);

  return (
    <div className="side-column-picker" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={active ? "side-column-tab active" : "side-column-tab"}
        aria-haspopup="true"
        aria-expanded={position !== undefined}
        aria-label={`Tab: ${tabText(entry)}`}
        title={blocked ? BLOCKED_HINT : entry.name}
        disabled={blocked}
        onClick={() => {
          const rect = buttonRef.current?.getBoundingClientRect();
          setPosition(position || !rect ? undefined : { top: rect.bottom + 4, left: rect.left });
        }}
      >
        <span className="tab-name">
          <TabLabel tab={entry} />
        </span>
        <FontAwesomeIcon icon={faChevronDown} className="side-column-chevron" />
      </button>
      {position && (
        <div className="tag-dropdown-list side-column-list-menu" role="menu" aria-label="Tabs" style={{ top: position.top, left: position.left }}>
          {tabEntries.map((tab) => {
            const chosen = tab.id === entry.id;
            return (
              <button
                key={tab.id ?? "all"}
                type="button"
                role="menuitemradio"
                aria-checked={chosen}
                className="tag-option"
                onClick={(event) => {
                  // Not also a click on the header, which would make it Active with its old tab.
                  event.stopPropagation();
                  setPosition(undefined);
                  onChoose(tab.id);
                }}
              >
                <span className="tag-option-tick">{chosen && <FontAwesomeIcon icon={faCheck} />}</span>
                {tabText(tab)}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
