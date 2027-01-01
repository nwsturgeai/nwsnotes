/*
 * A rectangle on a whiteboard (Specs/whiteboard.md): a plain outline that belongs to the board, drawn under the
 * labels and the notes. Inside it the board works as it does without one (a press pans), so the rectangle's own box
 * takes no presses; only its parts do:
 *  - an edge strip along each side, centred on the outline and 10px wide on screen: dragging it moves the rectangle
 *    (through WhiteboardDrag.tsx, as a label is moved);
 *  - a handle on each corner: dragging it resizes the rectangle, the opposite corner staying where it is;
 *  - a square area inside each corner, which takes no presses of its own (a press there still pans) but counts as
 *    the pointer being over the rectangle;
 *  - an ellipsis button just inside each corner, which opens the rectangle's menu. Only the button of the corner the
 *    pointer is near shows (or, on a touch screen, of the corner nearest where its outline was tapped). Its menu
 *    has the fill colours, then Delete.
 * A filled rectangle is drawn in its colour, slightly see-through, so a rectangle under it still shows.
 * Every part is the same size on screen at every zoom (`--board-zoom`, set on the board's scaled layer). As with a
 * label's, the menu is drawn in the page's body, not in the board's transformed layer.
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCheck, faEllipsis, faTrashCan } from "@fortawesome/free-solid-svg-icons";
import { WHITEBOARD_RECT_FILLS, WHITEBOARD_RECT_MIN_HEIGHT, WHITEBOARD_RECT_MIN_WIDTH, type WhiteboardRect, type WhiteboardRectFill } from "@nwsnotes/shared";
import { HIGHLIGHTER_COLOURS } from "./stylusMode";
import "./BoardRect.css";

/** How near a corner (screen pixels, across or down) the pointer must be for that corner's button to show. */
const CORNER_REACH = 40;
/** How far (screen pixels) a press on the outline can move and still count as a tap (as WhiteboardDrag's pick-up distance). */
const TAP_SLOP = 5;

/** A rectangle's place and size, in board pixels. */
export interface RectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How see-through a fill is drawn: a little, so a rectangle under a filled one still shows. */
const FILL_OPACITY = 0.7;

/** A fill's name as shown ("yellow" is "Yellow"), and its colour: the highlighter colour of that name. */
const FILLS: Record<WhiteboardRectFill, { name: string; colour: string }> = Object.fromEntries(
  WHITEBOARD_RECT_FILLS.map((fill) => {
    const name = fill.charAt(0).toUpperCase() + fill.slice(1);
    return [fill, { name, colour: HIGHLIGHTER_COLOURS.find((option) => option.name === name)!.value }];
  }),
) as Record<WhiteboardRectFill, { name: string; colour: string }>;

/** A fill as drawn on the board: its colour, slightly see-through. */
export function fillColour(fill: WhiteboardRectFill): string {
  const hex = FILLS[fill].colour;
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return `rgb(${r} ${g} ${b} / ${FILL_OPACITY})`;
}

type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
const CORNERS: readonly Corner[] = ["top-left", "top-right", "bottom-left", "bottom-right"];
const CORNER_NAMES: Record<Corner, string> = { "top-left": "top left", "top-right": "top right", "bottom-left": "bottom left", "bottom-right": "bottom right" };
const SIDES = ["top", "right", "bottom", "left"] as const;

/** What a rectangle on the board can do there. */
export interface BoardRectActions {
  /** A press on the outline: the rectangle may be picked up and moved. */
  press: (rect: WhiteboardRect, event: ReactPointerEvent<HTMLElement>) => void;
  /** A corner was dragged and let go: the rectangle's new place and size. */
  resize: (rect: WhiteboardRect, box: RectBox) => void;
  /** A fill colour was chosen (undefined for No fill). */
  setFill: (rect: WhiteboardRect, fill: WhiteboardRectFill | undefined) => void;
  remove: (rect: WhiteboardRect) => void;
  /** The board's zoom (1 is 100%), for turning the pointer's movement into board pixels. */
  zoom: () => number;
}

/** The corner of a box (screen pixels) nearest a point, and how far the point is from it, across or down (whichever is more). */
function nearestCorner(bounds: DOMRect, clientX: number, clientY: number): { corner: Corner; distance: number } {
  const left = clientX - bounds.left < bounds.right - clientX;
  const top = clientY - bounds.top < bounds.bottom - clientY;
  const corner: Corner = `${top ? "top" : "bottom"}-${left ? "left" : "right"}`;
  const distance = Math.max(left ? clientX - bounds.left : bounds.right - clientX, top ? clientY - bounds.top : bounds.bottom - clientY);
  return { corner, distance };
}

/** `box` resized by dragging `corner` this far (board pixels), the opposite corner fixed, never below the smallest size. */
function resized(box: RectBox, corner: Corner, dx: number, dy: number): RectBox {
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  const width = Math.max(WHITEBOARD_RECT_MIN_WIDTH, Math.round(corner.endsWith("left") ? box.width - dx : box.width + dx));
  const height = Math.max(WHITEBOARD_RECT_MIN_HEIGHT, Math.round(corner.startsWith("top") ? box.height - dy : box.height + dy));
  return {
    x: corner.endsWith("left") ? right - width : box.x,
    y: corner.startsWith("top") ? bottom - height : box.y,
    width,
    height,
  };
}

/** The rectangle's look: its outline. Without `actions` (the copy following the pointer), only that. */
export function BoardRect({ rect, actions }: { rect: WhiteboardRect; actions?: BoardRectActions }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  /** The corner whose button shows (the pointer is near it, or the outline was tapped nearest it). */
  const [near, setNear] = useState<Corner>();
  /** Tapped (or clicked) on its outline: its handles and a button show until a press elsewhere. */
  const [selected, setSelected] = useState(false);
  /** The open menu: which corner's button opened it, and where it's drawn on the screen. */
  const [menu, setMenu] = useState<{ corner: Corner; top: number; left?: number; right?: number }>();
  /** Being resized: its place and size as drawn meanwhile, and the drag that's doing it. */
  const [live, setLive] = useState<RectBox>();
  /** A press on the outline: where it started, so letting go without moving counts as a tap. */
  const edgePress = useRef<{ pointerId: number; x: number; y: number } | undefined>(undefined);
  const resizing = useRef<{ pointerId: number; corner: Corner; startX: number; startY: number; box: RectBox; latest: RectBox; element: HTMLElement } | undefined>(
    undefined,
  );

  // The menu closes on a press elsewhere, Escape, a resize, or the board (or page) scrolling under it.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(undefined);
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !rootRef.current?.querySelector(".board-rect-menu.open")?.contains(target)) close();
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
      if (!rootRef.current?.contains(event.target as Node)) {
        setSelected(false);
        setNear(undefined);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [selected]);

  // Escape while resizing puts it back as it was.
  const isResizing = live !== undefined;
  useEffect(() => {
    if (!isResizing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") endResize(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `endResize` is a fresh function each render; putting the size back only uses refs.
  }, [isResizing]);

  const fillStyle = rect.fill && { background: fillColour(rect.fill) };
  if (!actions) return <div className="board-rect" style={fillStyle || undefined} />;

  /**
   * A mouse or pen moving over any of its parts: the button of the corner it's near shows (none away from the corners,
   * unless it's selected, when the last one stays).
   */
  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "touch" || !rootRef.current) return;
    const { corner, distance } = nearestCorner(rootRef.current.getBoundingClientRect(), event.clientX, event.clientY);
    if (distance <= CORNER_REACH) setNear(corner);
    else if (!selected) setNear(undefined);
  }

  /**
   * A press on the outline let go where it started (a click or a tap, not the end of a move): selects it, showing its
   * handles and the nearest corner's button. Worked out from the pointer, not `click`, which a browser doesn't always
   * send for a tap (just after a finger has drawn a rectangle, say).
   */
  function onEdgeUp(event: ReactPointerEvent<HTMLElement>) {
    const press = edgePress.current;
    edgePress.current = undefined;
    if (!press || press.pointerId !== event.pointerId || !rootRef.current) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) >= TAP_SLOP) return;
    setSelected(true);
    setNear(nearestCorner(rootRef.current.getBoundingClientRect(), event.clientX, event.clientY).corner);
  }

  function startResize(corner: Corner, event: ReactPointerEvent<HTMLElement>) {
    if (resizing.current || !event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    event.stopPropagation();
    const box = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    const element = event.currentTarget;
    element.setPointerCapture(event.pointerId);
    resizing.current = { pointerId: event.pointerId, corner, startX: event.clientX, startY: event.clientY, box, latest: box, element };
    setLive(box);
  }

  function moveResize(event: ReactPointerEvent<HTMLElement>) {
    const current = resizing.current;
    if (!current || event.pointerId !== current.pointerId) return;
    event.preventDefault();
    const zoom = actions!.zoom();
    current.latest = resized(current.box, current.corner, (event.clientX - current.startX) / zoom, (event.clientY - current.startY) / zoom);
    setLive(current.latest);
  }

  /** Letting go saves the new size (if it changed); Escape, or a cancelled pointer, puts it back. */
  function endResize(save: boolean) {
    const current = resizing.current;
    if (!current) return;
    resizing.current = undefined;
    if (current.element.hasPointerCapture(current.pointerId)) current.element.releasePointerCapture(current.pointerId);
    setLive(undefined);
    const { box, latest } = current;
    if (save && (latest.x !== box.x || latest.y !== box.y || latest.width !== box.width || latest.height !== box.height)) actions!.resize(rect, latest);
  }

  function toggleMenu(corner: Corner, button: HTMLElement) {
    if (menu) {
      setMenu(undefined);
      return;
    }
    const bounds = button.getBoundingClientRect();
    const top = bounds.bottom + 4;
    setMenu(corner.endsWith("left") ? { corner, top, left: bounds.left } : { corner, top, right: window.innerWidth - bounds.right });
  }

  const shown = live ?? rect;
  const shownCorner = menu?.corner ?? near;
  const classes = ["board-rect", (selected || live) && "selected", menu && "menu-open", live && "resizing"].filter(Boolean);
  return (
    <div
      ref={rootRef}
      className={classes.join(" ")}
      // While being resized it's drawn at its new place and size, from where the board has it.
      style={{ ...fillStyle, ...(live && { left: shown.x - rect.x, top: shown.y - rect.y, width: shown.width, height: shown.height }) }}
      onPointerMove={onPointerMove}
      onPointerLeave={() => {
        if (!selected) setNear(undefined);
      }}
    >
      {CORNERS.map((corner) => (
        <div key={corner} className={`board-rect-corner ${corner}`} aria-hidden />
      ))}
      {SIDES.map((side) => (
        <div
          key={side}
          className={`board-rect-edge ${side}`}
          title="Drag to move"
          onPointerDown={(event) => {
            if (live) return;
            edgePress.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
            actions.press(rect, event);
          }}
          onPointerUp={onEdgeUp}
        />
      ))}
      {CORNERS.map((corner) => (
        <div
          key={corner}
          className={`board-rect-handle ${corner}`}
          title="Drag to resize"
          onPointerDown={(event) => startResize(corner, event)}
          onPointerMove={moveResize}
          onPointerUp={() => endResize(true)}
          onPointerCancel={() => endResize(false)}
        />
      ))}
      {CORNERS.map((corner) => (
        <button
          key={corner}
          type="button"
          className={["note-button", "board-rect-menu", corner, shownCorner === corner && !live && "shown", menu?.corner === corner && "open"].filter(Boolean).join(" ")}
          aria-label={`Rectangle actions (${CORNER_NAMES[corner]})`}
          title="Rectangle actions"
          aria-haspopup="menu"
          aria-expanded={menu?.corner === corner}
          tabIndex={shownCorner === corner ? 0 : -1}
          onClick={(event) => toggleMenu(corner, event.currentTarget)}
        >
          <FontAwesomeIcon icon={faEllipsis} />
        </button>
      ))}
      {menu &&
        createPortal(
          <div
            className="tag-dropdown-list board-note-menu-list"
            role="menu"
            aria-label="Rectangle actions"
            style={{ top: menu.top, left: menu.left, right: menu.right }}
            ref={menuRef}
          >
            <div className="board-note-menu-group board-rect-fills" role="group" aria-label="Fill">
              <span className="board-rect-fills-label" aria-hidden>
                Fill
              </span>
              <div className="board-rect-swatches">
                {[undefined, ...WHITEBOARD_RECT_FILLS].map((fill) => {
                  const current = rect.fill === fill;
                  return (
                    <button
                      key={fill ?? "none"}
                      type="button"
                      role="menuitemradio"
                      aria-checked={current}
                      aria-label={fill ? FILLS[fill].name : "No fill"}
                      title={fill ? FILLS[fill].name : "No fill"}
                      className={fill ? "board-rect-swatch" : "board-rect-swatch none"}
                      style={fill && { background: FILLS[fill].colour }}
                      onClick={() => {
                        setMenu(undefined);
                        setSelected(false);
                        setNear(undefined);
                        if (!current) actions.setFill(rect, fill);
                      }}
                    >
                      {current && <FontAwesomeIcon icon={faCheck} />}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="board-note-menu-group" role="group">
              <button
                type="button"
                role="menuitem"
                className="tag-option"
                onClick={() => {
                  setMenu(undefined);
                  setSelected(false);
                  setNear(undefined);
                  actions.remove(rect);
                }}
              >
                <span className="board-note-menu-icon" aria-hidden>
                  <FontAwesomeIcon icon={faTrashCan} />
                </span>
                Delete
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
