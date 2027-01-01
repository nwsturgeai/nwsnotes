/*
 * A text label on a whiteboard (Specs/whiteboard.md): plain text that belongs to the board, drawn under the notes,
 * with no border or background. Pressing its text and moving picks it up (see WhiteboardDrag.tsx); empty board
 * round the text still pans. A double-click (or two taps) edits it where it is. Its ellipsis button shows while the
 * pointer is over it, or once it's been tapped, and opens its menu: Edit, the four sizes, and Delete. As with a
 * note's, the menu is drawn in the page's body, not in the board's transformed layer.
 */
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCheck, faEllipsis, faPen, faTrashCan, type IconDefinition } from "@fortawesome/free-solid-svg-icons";
import { WHITEBOARD_LABEL_MAX, WHITEBOARD_LABEL_SIZES, WHITEBOARD_LABEL_MAX_WIDTH, type WhiteboardLabel, type WhiteboardLabelSize } from "@nwsnotes/shared";
import "./BoardLabel.css";

/** Two taps (or clicks) on a label this close together (ms) edit it. */
const DOUBLE_TAP_MS = 300;
/** The narrowest the box for editing a label's text is (board pixels), so an empty one has room to type in. */
const EDITOR_MIN_WIDTH = 160;

/** Whether the browser sizes a text box to its content (`field-sizing`), so it can grow as it's typed in. */
const GROWS = typeof CSS !== "undefined" && CSS.supports("field-sizing", "content");

const SIZE_NAMES: Record<WhiteboardLabelSize, string> = { title: "Title", heading: "Heading", normal: "Normal", small: "Small" };

/** What a label on the board can do there. */
export interface BoardLabelActions {
  /** A press on the text: the label may be picked up and moved. */
  press: (label: WhiteboardLabel, event: ReactPointerEvent<HTMLElement>) => void;
  /** Opens the label for editing its text. */
  startEdit: (label: WhiteboardLabel) => void;
  /** Editing ended: the text typed, or undefined when cancelled. */
  finishEdit: (label: WhiteboardLabel, text: string | undefined) => void;
  setSize: (label: WhiteboardLabel, size: WhiteboardLabelSize) => void;
  remove: (label: WhiteboardLabel) => void;
}

interface MenuItem {
  label: string;
  icon?: IconDefinition;
  checked?: boolean;
  action: () => void;
}

/** The label's look: its text at its size. Without `actions` (the copy following the pointer), only that. */
export function BoardLabel({ label, editing, actions }: { label: WhiteboardLabel; editing?: boolean; actions?: BoardLabelActions }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ top: number; right: number }>();
  /** Tapped (or clicked): its button shows until a press elsewhere. */
  const [selected, setSelected] = useState(false);
  const lastTap = useRef(0);

  // The menu closes on a press elsewhere, Escape, a resize, or the board (or page) scrolling under it.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(undefined);
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) close();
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

  // Selected until a press anywhere else (its menu included, which closes it as it's used).
  useEffect(() => {
    if (!selected) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setSelected(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [selected]);

  function toggleMenu() {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (menu || !rect) setMenu(undefined);
    else setMenu({ top: rect.bottom + 4, right: window.innerWidth - rect.right });
  }

  /** A click or a tap (not the end of a drag, whose click is swallowed): selects it; a second one soon after edits it. */
  function onTextClick() {
    if (!actions) return;
    const now = Date.now();
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0;
      setSelected(false);
      actions.startEdit(label);
      return;
    }
    lastTap.current = now;
    setSelected(true);
  }

  const groups: MenuItem[][] = actions
    ? [
        [{ label: "Edit", icon: faPen, action: () => actions.startEdit(label) }],
        WHITEBOARD_LABEL_SIZES.map((size) => ({
          label: SIZE_NAMES[size],
          icon: label.size === size ? faCheck : undefined,
          checked: label.size === size,
          action: () => actions.setSize(label, size),
        })),
        [{ label: "Delete", icon: faTrashCan, action: () => actions.remove(label) }],
      ]
    : [];

  const classes = ["board-label", `board-label-${label.size}`, selected && "selected", menu && "menu-open"].filter(Boolean);
  return (
    <div ref={rootRef} className={classes.join(" ")}>
      {editing && actions ? (
        <LabelEditor label={label} shownWidth={() => rootRef.current?.offsetWidth ?? 0} onDone={(text) => actions.finishEdit(label, text)} />
      ) : (
        <span
          className="board-label-text"
          onPointerDown={actions ? (event) => actions.press(label, event) : undefined}
          onClick={actions ? onTextClick : undefined}
        >
          {label.text}
        </span>
      )}
      {actions && !editing && (
        <button
          ref={buttonRef}
          type="button"
          className="note-button board-label-menu"
          aria-label="Label actions"
          title="Label actions"
          aria-haspopup="menu"
          aria-expanded={menu !== undefined}
          onClick={toggleMenu}
        >
          <FontAwesomeIcon icon={faEllipsis} />
        </button>
      )}
      {menu &&
        createPortal(
          <div className="tag-dropdown-list board-note-menu-list" role="menu" aria-label="Label actions" style={menu} ref={menuRef}>
            {groups.map((group, index) => (
              <div key={index} className="board-note-menu-group" role="group">
                {group.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    role={item.checked === undefined ? "menuitem" : "menuitemradio"}
                    aria-checked={item.checked}
                    className="tag-option"
                    onClick={() => {
                      setMenu(undefined);
                      setSelected(false);
                      item.action();
                    }}
                  >
                    <span className="board-note-menu-icon" aria-hidden>
                      {item.icon && <FontAwesomeIcon icon={item.icon} />}
                    </span>
                    {item.label}
                  </button>
                ))}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

/**
 * Editing a label's text where it is: a text box the size of the text (growing as it's typed), with the text
 * selected. Enter or leaving it saves; Escape cancels. It's one line of text, though it wraps.
 */
function LabelEditor({
  label,
  shownWidth,
  onDone,
}: {
  label: WhiteboardLabel;
  /** How wide the label's text is drawn (board pixels), read as editing starts, while the text is still there. */
  shownWidth: () => number;
  onDone: (text: string | undefined) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(label.text);
  /** Ended (by Enter or Escape): the blur that follows as it goes away doesn't end it again. */
  const done = useRef(false);
  /** The width it opens at: the text's, within limits. Where the browser can, it then grows with the text (up to the most). */
  const [width] = useState(() => Math.min(WHITEBOARD_LABEL_MAX_WIDTH, Math.max(EDITOR_MIN_WIDTH, shownWidth())));

  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  function finish(result: string | undefined) {
    if (done.current) return;
    done.current = true;
    onDoneRef.current(result);
  }

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.focus({ preventScroll: true });
    element.select();
  }, []);

  // A press anywhere else saves, even where it doesn't take the focus away (panning the board stops that).
  const textRef = useRef(text);
  textRef.current = text;
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (event.target !== ref.current) finish(textRef.current);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
    // `finish` only uses refs.
  }, []);

  // Tall enough for its text, however it wraps.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, [text]);

  return (
    <textarea
      ref={ref}
      className="board-label-editor"
      aria-label="Label text"
      rows={1}
      maxLength={WHITEBOARD_LABEL_MAX}
      value={text}
      style={GROWS ? { minWidth: width } : { width }}
      onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          finish(text);
        } else if (event.key === "Escape") {
          // Only the label's editing ends (not a note's edit, say).
          event.preventDefault();
          event.stopPropagation();
          finish(undefined);
        }
      }}
      onBlur={() => finish(text)}
    />
  );
}
