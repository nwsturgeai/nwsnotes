import { Fragment, type CSSProperties, type ReactNode } from "react";
import { IMAGE_FILLER, formatLine, imageLineOf, linkParts, separatorOf, tickboxOf, type FormattedRun, type ImageLine } from "@nwsnotes/shared";
import { useImageUrl } from "./images";

/**
 * Text with its *bold*, _underline_, /italic/, -strikethrough- and #highlight# markers applied (see
 * formatLine). The markers are hidden, or with `showMarkers` kept (dimmed), so the text matches what was
 * typed character for character (the long text box's display layer relies on that). With
 * `details` (long details only), @red@ and $green$ highlights count too, and a "[ ]" or "[x]" starting a line is drawn as a tickbox over its
 * characters, and the rest of a ticked line is struck through; and a line of just "---" or "===" is a
 * separator, its characters shown as typed and then one or two grey lines across the rest. With `links` (note titles, and
 * the long text box's display layer), web addresses are links that open in a new tab.
 *
 * A pasted image's line ("[image:<id> <lines>]", long details only) shows the image, as many lines high as it
 * says (`noteId`: the note it's in, whose notebook it's fetched from). In the long text box (`showMarkers`) its
 * line and its filler lines stay, invisible, and the image is drawn over them; elsewhere (Print) it takes the
 * line's place.
 */
export function FormattedText({
  text,
  showMarkers = false,
  details = false,
  links = false,
  noteId,
}: {
  text: string;
  showMarkers?: boolean;
  details?: boolean;
  links?: boolean;
  noteId?: number;
}) {
  const runs = (line: string) =>
    formatLine(line, details).map((run, runIndex) =>
      run.marker && !showMarkers ? null : (
        <span key={runIndex} className={runClass(run)}>
          {links && !run.marker ? withLinks(run.text) : run.text}
        </span>
      ),
    );
  const lines = text.split("\n");
  return (
    <>
      {lines.map((line, index) => {
        const image = details ? imageLineOf(line) : undefined;
        // In the text box, only an image with all its filler lines is one (an image's line being typed isn't).
        if (image && (!showMarkers || lines.slice(index + 1, index + image.lines).filter((next) => next === IMAGE_FILLER).length === image.lines - 1)) {
          return (
            <Fragment key={index}>
              {index > 0 && "\n"}
              {showMarkers ? (
                <span className="fmt-image-line">
                  <span className="fmt-image-anchor">
                    <PastedImage image={image} noteId={noteId} lineIndex={index} />
                  </span>
                  {line}
                </span>
              ) : (
                <PastedImage image={image} noteId={noteId} inline />
              )}
            </Fragment>
          );
        }
        const separator = details ? separatorOf(line) : undefined;
        if (separator) {
          // The characters as typed, unformatted, then the line(s) drawn after them (see .fmt-separator).
          return (
            <Fragment key={index}>
              {index > 0 && "\n"}
              <span className={`fmt-separator ${separator}`}>
                <span>{line}</span>
              </span>
            </Fragment>
          );
        }
        const tickbox = details ? tickboxOf(line) : undefined;
        const rest = tickbox ? line.slice(tickbox.indent.length + tickbox.box.length) : line;
        // On a ticked line, the struck-through text starts after the space following the tickbox.
        const gap = tickbox?.ticked ? /^[ \t]*/.exec(rest)![0] : "";
        return (
          <Fragment key={index}>
            {index > 0 && "\n"}
            {tickbox && (
              <>
                {tickbox.indent}
                <span className={tickbox.ticked ? "fmt-tickbox ticked" : "fmt-tickbox"}>{tickbox.box}</span>
              </>
            )}
            {tickbox?.ticked ? (
              <>
                {gap}
                <span className="fmt-ticked">{runs(rest.slice(gap.length))}</span>
              </>
            ) : (
              runs(rest)
            )}
          </Fragment>
        );
      })}
    </>
  );
}

/**
 * A pasted image, `image.lines` lines of text high, as wide as its shape allows up to the width there is (it's
 * made smaller to fit a narrower box, keeping its shape, against the left). `inline`: in a line of its own
 * (Print); otherwise placed over the text box's lines (see .fmt-image-anchor). Until it's loaded, or if it
 * can't be (offline, and never opened on this device), a box says so.
 */
function PastedImage({ image, noteId, inline = false, lineIndex }: { image: ImageLine; noteId?: number; inline?: boolean; lineIndex?: number }) {
  const url = useImageUrl(image.id, noteId);
  const style = { "--image-lines": image.lines } as CSSProperties;
  const className = inline ? "fmt-image inline" : "fmt-image";
  if (url === undefined || url === "missing") {
    return (
      <span className={`${className} fmt-image-waiting`} style={style}>
        {url === "missing" ? "Image not available" : "Loading image…"}
      </span>
    );
  }
  // `data-line`: which line it's on, so a tap on it in the text box can find it (to change its size).
  return <img className={className} style={style} src={url} alt="" draggable={false} data-line={lineIndex} />;
}

function withLinks(text: string): ReactNode {
  const parts = linkParts(text);
  if (!parts.some((part) => part.href)) return text;
  return parts.map((part, index) =>
    part.href ? (
      <a
        key={index}
        className="title-link"
        href={part.href}
        target="_blank"
        rel="noopener noreferrer"
        // Only the link opens: the click isn't also a click on the note.
        onClick={(event) => event.stopPropagation()}
      >
        {part.text}
      </a>
    ) : (
      part.text
    ),
  );
}

function runClass(run: FormattedRun): string | undefined {
  const classes = [...run.styles.map((style) => `fmt-${style}`), run.marker && "fmt-marker"].filter(Boolean);
  return classes.length > 0 ? classes.join(" ") : undefined;
}

/**
 * The long text box's tickboxes and web addresses as things to click, for a layer above the text box: the
 * text is plain and invisible (plain letters are the same widths as the formatted ones), so each tickbox and
 * link lands exactly over the one drawn underneath. Only they take clicks; everything else reaches the text
 * box. Without `onToggle` (the details can't be changed), the tickboxes are just text, but links still open.
 */
export function DetailsTargets({ text, onToggle }: { text: string; onToggle?: (lineIndex: number) => void }) {
  return (
    <>
      {text.split("\n").map((line, index): ReactNode => {
        const tickbox = tickboxOf(line);
        const rest = tickbox ? line.slice(tickbox.indent.length + tickbox.box.length) : line;
        // Split as FormattedText splits it, so links are found in the same runs.
        const gap = tickbox?.ticked ? /^[ \t]*/.exec(rest)![0] : "";
        return (
          <Fragment key={index}>
            {index > 0 && "\n"}
            {tickbox && (
              <>
                {tickbox.indent}
                {onToggle ? (
                  <span
                    className="fmt-tickbox-target"
                    title={tickbox.ticked ? "Untick" : "Tick"}
                    // Keep the text box focused (or not), so a tap on a phone doesn't bring up the keyboard.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onToggle(index)}
                  >
                    {tickbox.box}
                  </span>
                ) : (
                  tickbox.box
                )}
              </>
            )}
            {gap}
            {linkTargets(rest.slice(gap.length))}
          </Fragment>
        );
      })}
    </>
  );
}

/** A line's text, plain, with its web addresses (found in each formatted run, as FormattedText does) as links to click. */
function linkTargets(line: string): ReactNode {
  if (!linkParts(line).some((part) => part.href)) return line;
  return formatLine(line, true).map((run, runIndex) =>
    run.marker ? (
      run.text
    ) : (
      <Fragment key={runIndex}>
        {linkParts(run.text).map((part, partIndex) =>
          part.href ? (
            <a
              key={partIndex}
              className="title-link fmt-link-target"
              href={part.href}
              target="_blank"
              rel="noopener noreferrer"
              // Keep the text box focused (or not), so a tap on a phone doesn't bring up the keyboard.
              onMouseDown={(event) => event.preventDefault()}
              // Only the link opens: the click doesn't reach the details area.
              onClick={(event) => event.stopPropagation()}
            >
              {part.text}
            </a>
          ) : (
            part.text
          ),
        )}
      </Fragment>
    ),
  );
}
