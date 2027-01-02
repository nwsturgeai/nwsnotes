/*
 * A long note's Edit button in a list (the one-tab list or a side-by-side column; not on a whiteboard).
 * A click opens the note here, as before. Held down for a second (a long press), it shows a menu of where to
 * open it: "Edit here", "Edit in new column" (one tab, when side by side would fit: side by side comes on, this
 * tab in both columns and the note in the second) or "Edit in other column" (side by side). Ctrl-click (Cmd-click
 * on a Mac) does whichever of the last two can be done; if neither can, the browser opens a new tab as usual.
 * See Specs/long-form.md, "Choosing where a long note opens".
 */
import { useEffect, useRef, useState } from "react";
import { faPen } from "@fortawesome/free-solid-svg-icons";
import type { Note } from "@nwsnotes/shared";
import { useLongPress } from "./longPress";
import { IconButton } from "./NoteParts";

/**
 * Side by side, the column "Edit in other column" opens a note in, from `column` of `count`: the other one of
 * two; of three, the rightmost that isn't `column`.
 */
export function otherColumn(column: number, count: number): number {
  return column === count - 1 ? count - 2 : count - 1;
}

export function LongNoteEditButton({
  note,
  label,
  disabled,
  href,
  column,
  holdEnabled,
  openHere,
  openInColumn,
  openInNewColumn,
  newColumnHint,
  sideColumnCount,
}: {
  note: Note;
  label: string;
  disabled: boolean;
  href: string;
  /** Side by side: the column this list is in. */
  column: number | undefined;
  /** Whether holding the button shows the menu (not while a regular note is being edited). */
  holdEnabled: boolean;
  openHere: () => void;
  openInColumn: (column: number) => void;
  openInNewColumn: ((note: Note) => void) | undefined;
  newColumnHint: string;
  sideColumnCount: number;
}) {
  const button = useRef<HTMLElement | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  /** What the button was last pressed with ("mouse", "touch" or "pen"). */
  const pressedWith = useRef<string>(undefined);
  /** The open menu's place on the window: below the button, lined up with its right edge. */
  const [menu, setMenu] = useState<{ top: number; right: number }>();
  const hold = useLongPress(holdEnabled && !disabled, () => {
    const rect = button.current?.getBoundingClientRect();
    if (rect) setMenu({ top: rect.bottom + 4, right: window.innerWidth - rect.right });
  });

  // Closes on a press elsewhere, Escape, a resize, or the list scrolling under it.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(undefined);
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !button.current?.contains(target)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [menu]);
  // The note can't be opened any more (e.g. it's opened elsewhere meanwhile): the menu goes.
  useEffect(() => {
    if (disabled) setMenu(undefined);
  }, [disabled]);

  const sideBySide = column !== undefined && sideColumnCount > 1;
  const inNewColumn = openInNewColumn && (() => openInNewColumn(note));
  const inOtherColumn = sideBySide ? () => openInColumn(otherColumn(column, sideColumnCount)) : undefined;
  /** What Ctrl-click does: the column option that can be done, if any (not while a regular note is edited). */
  const modifierAction = holdEnabled ? (inNewColumn ?? inOtherColumn) : undefined;
  const items: { label: string; hint?: string; action: (() => void) | undefined }[] = [
    { label: "Edit here", action: openHere },
    { label: "Edit in new column", hint: newColumnHint, action: inNewColumn },
    { label: "Edit in other column", hint: "Only side by side", action: inOtherColumn },
  ];

  return (
    <>
      <IconButton
        icon={faPen}
        label={label}
        disabled={disabled}
        href={href}
        title={modifierAction ? `${label} (Ctrl+click: edit in ${inNewColumn ? "new" : "other"} column)` : undefined}
        className={hold.held ? "held" : undefined}
        elementRef={(element) => {
          button.current = element;
        }}
        pressHandlers={{
          ...hold.handlers,
          onPointerDown: (event) => {
            pressedWith.current = event.pointerType;
            hold.handlers.onPointerDown(event);
          },
          // The browser's own menu (e.g. "Open link in new tab") still comes up for a mouse's right button;
          // a finger or pen held down on the link shows this menu instead.
          onContextMenu: (event) => {
            if (pressedWith.current !== "mouse") event.preventDefault();
          },
        }}
        onModifierClick={(event) => {
          // The click after a long press made with Ctrl down: the long press has already acted.
          if (hold.isLongPressClick(event)) return true;
          if (!modifierAction) return false;
          setMenu(undefined);
          modifierAction();
          return true;
        }}
        onClick={(event) => {
          if (hold.isLongPressClick(event)) return;
          if (menu) {
            setMenu(undefined);
            return;
          }
          openHere();
        }}
      />
      {hold.rings}
      {menu && (
        <div className="tag-dropdown-list long-edit-menu-list" role="menu" aria-label="Where to edit" style={menu} ref={menuRef}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className="tag-option"
              disabled={item.action === undefined}
              title={item.action === undefined ? item.hint : undefined}
              onClick={() => {
                setMenu(undefined);
                item.action?.();
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
