import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCheck, faChevronDown, faEllipsis, faUpRightAndDownLeftFromCenter } from "@fortawesome/free-solid-svg-icons";
import { BLOCKED_HINT, TabLabel, tabText, type TabEntry } from "./Header";

/*
 * Side-by-side tabs (see Specs/tabs.md): one column per tab, each with a header (the tab dropdown and
 * the expand button) over its own scrolling list of notes. There's no header strip above them: the first
 * column's header holds the Undo button, and the last one's the header icons and a "…" menu in place of
 * its expand button.
 */

/** The last column's "…" menu: expand, a third column (where it fits), edit order (for every column) and Settings. */
export interface ColumnMenu {
  /** Whether edit-order mode is on (ticked in the menu). */
  ordering: boolean;
  /** Why edit order can't be turned on just now, if it can't (offline, or a note being edited). */
  orderBlocked?: string;
  onToggleOrder: () => void;
  /** With two columns and room for a third: "Show a third tab" adds one. */
  onShowThird?: () => void;
  /** Why Settings can't be opened just now, if it can't (offline, or a note being edited). */
  settingsBlocked?: string;
  onSettings: () => void;
  /** The place for the header's icons (offline, stylus mode, accounts waiting), just left of the "…" button. */
  iconsRef: (element: HTMLElement | null) => void;
}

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
  /** How many notes it lists: when there are more (a note was added), the Active column jumps to the bottom. */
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
  /** A pseudo-tab's column: its pinned note's editor, in the place of the list (under the header, not covering it). */
  pinned?: ReactNode;
  /** Classes for the column while a note is dragged (a drop target, or one that can't take the note). */
  dropClass?: string;
  /** Why the column can't take the dragged note, as a hint. */
  dropHint?: string;
  /** The first column: the place for the Undo button, at the left of its header. */
  cornerRef?: (element: HTMLElement | null) => void;
  /** The last column: a "…" menu in place of the expand button. */
  menu?: ColumnMenu;
  /** The column has a long editor open over it (covering the header and the notes): they can't be used meanwhile. */
  covered?: boolean;
  /** A press on the column's notes makes it Active (not while a note is being edited). */
  onPressList?: (event: ReactPointerEvent<HTMLDivElement>) => void;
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
  pinned,
  dropClass,
  dropHint,
  cornerRef,
  menu,
  covered,
  onPressList,
}: ColumnProps) {
  const ownList = useRef<HTMLDivElement>(null);
  /** What the list last showed, and how many notes. */
  const shown = useRef<{ key: string; length: number }>(undefined);
  // Like the one-tab list: to the bottom when it opens, when its tab changes and (the Active column only)
  // when a note is added to it. The other columns stay where they are, e.g. a second copy of the Active
  // column's tab kept on older notes.
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = { key: tabKey, length };
    const list = ownList.current;
    const jump = !before || before.key !== tabKey || (active && length > before.length && !holdScroll.current);
    if (list && jump) list.scrollTop = scrollToTop?.current ? 0 : list.scrollHeight;
    // `active` isn't a dependency: becoming Active isn't a reason to jump.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabKey, length, scrollToTop, holdScroll]);

  const label = `Column ${index + 1}: ${entry.name}`;
  return (
    <section className={["side-column", active && "active", dropClass].filter(Boolean).join(" ")} aria-label={label} title={dropHint} data-column={index}>
      <div
        className={blocked ? "side-column-header blocked" : "side-column-header"}
        // Under the editor: what the header held can't be used until the editor closes.
        inert={covered ? true : undefined}
        data-saves-edit
        aria-disabled={blocked || undefined}
        title={blocked ? BLOCKED_HINT : undefined}
        onClick={() => {
          if (!blocked) onActivate();
        }}
      >
        {/* Kept when empty (offline, or nothing to undo), so the tab dropdown doesn't move. */}
        {cornerRef && <div className="side-column-corner" ref={cornerRef} onClick={(event) => event.stopPropagation()} />}
        <ColumnTabPicker entry={entry} tabEntries={tabEntries} blocked={blocked} active={active} onChoose={onChoose} />
        {menu ? (
          <>
            <div className="side-column-icons" ref={menu.iconsRef} />
            <ColumnMenuButton menu={menu} blocked={blocked} onExpand={onExpand} />
          </>
        ) : (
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
        )}
      </div>
      {pinned !== undefined ? (
        // Pressing in it makes the column Active, as pressing the list does.
        <div className="side-column-pinned" data-side-column={index} onPointerDownCapture={onPressList}>
          {pinned}
        </div>
      ) : (
      <div
        className="note-list side-column-list"
        data-side-column={index}
        inert={covered ? true : undefined}
        onPointerDownCapture={onPressList}
        ref={(element) => {
          ownList.current = element;
          listRef?.(element);
        }}
      >
        {empty ? <p className="empty">{emptyText}</p> : <ul>{children}</ul>}
      </div>
      )}
    </section>
  );
}

/** Where an open popup list sits on the window, closing it on a click outside `rootRef`, Escape or a resize. */
function usePopup<T>(rootRef: RefObject<HTMLElement | null>): [T | undefined, (position: T | undefined) => void] {
  const [position, setPosition] = useState<T>();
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
  }, [position, rootRef]);
  return [position, setPosition];
}

/**
 * The last column's "…" menu: "Expand this tab" (as the other columns' expand buttons), "Show a third tab"
 * (with two columns, where a third fits), "Reorder notes"
 * (edit-order mode for every column, ticked while on) and "Settings". The button is greyed out while a
 * note is being edited, like the rest of the header, but stays usable to finish ordering.
 */
function ColumnMenuButton({ menu, blocked, onExpand }: { menu: ColumnMenu; blocked: boolean; onExpand: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = usePopup<{ top: number; right: number }>(rootRef);
  const disabled = blocked && !menu.ordering;
  /** Closes the menu, then does `action`: not also a click on the header, which would make the column Active. */
  const choose = (action: () => void) => (event: ReactMouseEvent) => {
    event.stopPropagation();
    setPosition(undefined);
    action();
  };
  return (
    <div className="side-column-menu" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="note-button"
        aria-haspopup="true"
        aria-expanded={position !== undefined}
        aria-label="More options"
        title={disabled ? BLOCKED_HINT : "More options"}
        disabled={disabled}
        onClick={() => {
          const rect = buttonRef.current?.getBoundingClientRect();
          setPosition(position || !rect ? undefined : { top: rect.bottom + 4, right: window.innerWidth - rect.right });
        }}
      >
        <FontAwesomeIcon icon={faEllipsis} />
      </button>
      {position && (
        <div className="tag-dropdown-list side-column-more-list" role="menu" aria-label="More options" style={{ top: position.top, right: position.right }}>
          <button type="button" role="menuitem" className="tag-option" disabled={blocked} title={blocked ? BLOCKED_HINT : undefined} onClick={choose(onExpand)}>
            <span className="tag-option-tick" />
            Expand this tab
          </button>
          {menu.onShowThird && (
            <button type="button" role="menuitem" className="tag-option" data-saves-edit onClick={choose(menu.onShowThird)}>
              <span className="tag-option-tick" />
              Show a third tab
            </button>
          )}
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={menu.ordering}
            className="tag-option"
            data-saves-edit
            disabled={!menu.ordering && menu.orderBlocked !== undefined}
            title={menu.ordering ? undefined : menu.orderBlocked}
            onClick={choose(menu.onToggleOrder)}
          >
            <span className="tag-option-tick">{menu.ordering && <FontAwesomeIcon icon={faCheck} />}</span>
            Reorder notes
          </button>
          <button
            type="button"
            role="menuitem"
            className="tag-option"
            data-saves-edit
            disabled={menu.settingsBlocked !== undefined}
            title={menu.settingsBlocked}
            onClick={choose(menu.onSettings)}
          >
            <span className="tag-option-tick" />
            Settings
          </button>
        </div>
      )}
    </div>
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
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  /** Where the open list sits, on the window (below the button, lined up with its left edge). */
  const [position, setPosition] = usePopup<{ top: number; left: number }>(rootRef);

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
