/* Small pieces of the note list: its icon buttons and handwritten titles. */
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/free-solid-svg-icons";
import { INK_SCALE } from "./StylusPad";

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
}: {
  icon: IconDefinition;
  label: string;
  disabled: boolean;
  onClick: () => void;
  /** For a toggle: filled in while it's on. */
  pressed?: boolean;
  /** For an icon wider than it is tall: the button grows to fit it. */
  wide?: boolean;
  /** Styled like the app's main buttons: white on the accent green. */
  primary?: boolean;
  /** Using it during an edit saves the note first (see `data-saves-edit`). */
  savesEdit?: boolean;
}) {
  return (
    <button
      type="button"
      className={["note-button", pressed && "pressed", wide && "wide", primary && "primary"].filter(Boolean).join(" ")}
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
