/* Small pieces of the note list: its icon buttons and handwritten titles. */
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/free-solid-svg-icons";
import { INK_SCALE } from "./StylusPad";
import "./NoteParts.css";

/** A small icon-only button (16px icon in a 24px tap area) for the note list and the filter row. */
export function IconButton({
  icon,
  label,
  disabled,
  onClick,
  pressed,
  wide,
  primary,
  savesEdit,
  href,
  elementRef,
  pressHandlers,
  onModifierClick,
  title,
  className: extraClass,
}: {
  icon: IconDefinition;
  label: string;
  disabled: boolean;
  /** The click (with its event, e.g. to tell a long press's following click apart). */
  onClick: (event: ReactMouseEvent) => void;
  /** For a toggle: filled in while it's on. */
  pressed?: boolean;
  /** For an icon wider than it is tall: the button grows to fit it. */
  wide?: boolean;
  /** Styled like the app's main buttons: white on the accent green. */
  primary?: boolean;
  /** Using it during an edit saves the note first (see `data-saves-edit`). */
  savesEdit?: boolean;
  /**
   * Makes it a real link too: a plain click still just runs `onClick`, but Ctrl/Cmd/Shift-click, middle-click
   * and the right-click menu open the address in a new tab or window. Ignored while it's disabled.
   */
  href?: string;
  /** The button (or link) element, e.g. to place a menu by it. */
  elementRef?: (element: HTMLElement | null) => void;
  /** Extra pointer handlers, such as a long press's (see longPress.tsx). */
  pressHandlers?: {
    onPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void;
    onPointerUp?: (event: ReactPointerEvent<HTMLElement>) => void;
    onPointerLeave?: (event: ReactPointerEvent<HTMLElement>) => void;
    onPointerCancel?: (event: ReactPointerEvent<HTMLElement>) => void;
    onContextMenu?: (event: ReactMouseEvent<HTMLElement>) => void;
  };
  /**
   * For a link (`href`): a Ctrl-click (Cmd-click on a Mac, without Shift or Alt) is offered here first. Returns
   * whether it took it; if not, the browser handles it as usual (a new tab).
   */
  onModifierClick?: (event: ReactMouseEvent) => boolean;
  /** For a link (`href`): its tooltip, if not `label`. */
  title?: string;
  /** More classes, as well as `note-button`. */
  className?: string;
}) {
  const className = ["note-button", pressed && "pressed", wide && "wide", primary && "primary", extraClass].filter(Boolean).join(" ");
  if (href !== undefined && !disabled) {
    return (
      <a
        ref={elementRef}
        {...pressHandlers}
        className={className}
        href={href}
        // Still announced as a button, like the others beside it; the address is for the browser's new-tab gestures.
        role="button"
        aria-label={label}
        title={title ?? label}
        onClick={(event) => {
          const modifier = event.ctrlKey || event.metaKey;
          if (event.button === 0 && modifier && !event.shiftKey && !event.altKey && onModifierClick?.(event)) {
            event.preventDefault();
            return;
          }
          // Let the browser handle anything but a plain left-click.
          if (event.button !== 0 || modifier || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onClick(event);
        }}
        onKeyDown={(event) => {
          // A button's Space key (a link only takes Enter).
          if (event.key !== " ") return;
          event.preventDefault();
          // A key press, like a click with no pointer (`detail` 0).
          onClick(event as unknown as ReactMouseEvent);
        }}
        data-saves-edit={savesEdit || undefined}
      >
        <FontAwesomeIcon icon={icon} />
      </a>
    );
  }
  return (
    <button
      ref={elementRef}
      {...pressHandlers}
      type="button"
      className={className}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      disabled={disabled}
      onClick={onClick}
      data-saves-edit={savesEdit || undefined}
    >
      <FontAwesomeIcon icon={icon} />
    </button>
  );
}

/** A handwritten note's image, shown at the size it was written. */
export function HandwrittenTitle({ image }: { image: string }) {
  const size = pngSize(image);
  return (
    <img
      className="note-image"
      src={image}
      alt="Handwritten note"
      // Sizing it before it loads keeps the list from jumping (and scrolled to the bottom).
      width={size ? size.width / INK_SCALE : undefined}
      height={size ? size.height / INK_SCALE : undefined}
    />
  );
}

/** Reads a PNG data URL's pixel size from its header (bytes 16-23), or undefined if it can't. */
function pngSize(dataUrl: string): { width: number; height: number } | undefined {
  try {
    const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1, dataUrl.indexOf(",") + 1 + 32);
    const bytes = atob(base64);
    const read = (at: number) =>
      ((bytes.charCodeAt(at) << 24) | (bytes.charCodeAt(at + 1) << 16) | (bytes.charCodeAt(at + 2) << 8) | bytes.charCodeAt(at + 3)) >>> 0;
    return { width: read(16), height: read(20) };
  } catch {
    return undefined;
  }
}
