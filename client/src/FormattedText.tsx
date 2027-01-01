import { Fragment, type CSSProperties, type ReactNode } from "react";
import { IMAGE_FILLER, formatLine, imageLineOf, isTemplatePickLine, linkParts, separatorOf, templateTextLengths, tickboxOf, type FormattedRun, type ImageLine } from "@nwsnotes/shared";
import { useImageUrl } from "./images";
import "./FormattedText.css";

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
 *
 * Template text (long details only, see Specs/templates.md) is drawn in dark blue on light blue, keeping its formatting.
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
  const templateLengths = details ? templateTextLengths(text) : undefined;
  /** A line's text from `offset` on, formatted: its runs, each split where template text ends (see templatePieces). */
  const runs = (line: string, offset: number, template: number) =>
    formatLine(line, details).flatMap((run, runIndex) => {
      const start = offset;
      offset += run.text.length;
      if (run.marker && !showMarkers) return [];
      return templatePieces(run.text, start, template).map((piece, pieceIndex) => (
        <span key={`${runIndex}.${pieceIndex}`} className={joinClasses(runClass(run), piece.template && "fmt-template")}>
          {links && !run.marker ? withLinks(piece.text) : piece.text}
        </span>
      ));
    });
  /** Plain text at `offset` in its line, in a template span where it's template text. */
  const plain = (piece: string, offset: number, template: number) =>
    templatePieces(piece, offset, template).map((part, partIndex) =>
      part.template ? (
        <span key={partIndex} className="fmt-template">
          {part.text}
        </span>
      ) : (
        <Fragment key={partIndex}>{part.text}</Fragment>
      ),
    );
  const lines = text.split("\n");
  return (
    <>
      {lines.map((line, index) => {
        const template = templateLengths?.[index] ?? 0;
        // In the text box, the "pick" of a "<Template pick>" line looks like a link (DetailsTargets makes it one).
        if (details && links && isTemplatePickLine(line)) {
          return (
            <Fragment key={index}>
              {index > 0 && "\n"}
              {line.slice(0, 10)}
              <span className="fmt-pick">{line.slice(10, 14)}</span>
              {line.slice(14)}
            </Fragment>
          );
        }
        // Template text on a line ends with "~", except on a block's marker lines.
        if (template > 0 && template === line.length && !line.endsWith("~")) {
          // A "<Template Name>" or "<End Template>" line: all template text, as typed.
          return (
            <Fragment key={index}>
              {index > 0 && "\n"}
              <span className="fmt-template">{line}</span>
            </Fragment>
          );
        }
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
        const boxEnd = tickbox ? tickbox.indent.length + tickbox.box.length : 0;
        const rest = line.slice(boxEnd);
        // On a ticked line, the struck-through text starts after the space following the tickbox.
        const gap = tickbox?.ticked ? /^[ \t]*/.exec(rest)![0] : "";
        return (
          <Fragment key={index}>
            {index > 0 && "\n"}
            {tickbox && (
              <>
                {plain(tickbox.indent, 0, template)}
                <span className={joinClasses(tickbox.ticked ? "fmt-tickbox ticked" : "fmt-tickbox", template >= boxEnd && "fmt-template")}>{tickbox.box}</span>
              </>
            )}
            {tickbox?.ticked ? (
              <>
                {plain(gap, boxEnd, template)}
                <span className="fmt-ticked">{runs(rest.slice(gap.length), boxEnd + gap.length, template)}</span>
              </>
            ) : (
              runs(rest, boxEnd, template)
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

/**
 * Text at `offset` in its line, cut where the line's template text (its first `template` characters, ending with "~")
 * ends: before the "~" as well as after it, so a web address in template text never takes in the "~", nor one in the
 * person's own text after it start at the "~". DetailsTargets cuts the same way, so its links land on these.
 */
function templatePieces(text: string, offset: number, template: number): { text: string; template: boolean }[] {
  if (template === 0 || text === "") return [{ text, template: false }];
  const cuts = [template - 1, template].map((at) => at - offset).filter((at) => at > 0 && at < text.length);
  const pieces: { text: string; template: boolean }[] = [];
  let start = 0;
  for (const cut of [...cuts, text.length]) {
    if (cut > start) pieces.push({ text: text.slice(start, cut), template: offset + start < template });
    start = cut;
  }
  return pieces;
}

function joinClasses(...classes: (string | false | undefined)[]): string | undefined {
  const joined = classes.filter(Boolean).join(" ");
  return joined === "" ? undefined : joined;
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
 * With `onPick`, the "pick" of each "<Template pick>" line opens the template menu for that line. `anchorLine`
 * puts an empty marker (`data-template-anchor`) at the start of that line, for placing the template menu under it.
 */
export function DetailsTargets({
  text,
  onToggle,
  onPick,
  anchorLine,
}: {
  text: string;
  onToggle?: (lineIndex: number) => void;
  onPick?: (lineIndex: number) => void;
  anchorLine?: number;
}) {
  const templateLengths = templateTextLengths(text);
  return (
    <>
      {text.split("\n").map((line, index): ReactNode => (
        <Fragment key={index}>
          {index > 0 && "\n"}
          {index === anchorLine && <span data-template-anchor="" />}
          {targetLine(line, index)}
        </Fragment>
      ))}
    </>
  );

  function targetLine(line: string, index: number): ReactNode {
    if (onPick && isTemplatePickLine(line)) {
      return (
        <>
          {line.slice(0, 10)}
          <span
            className="fmt-pick-target"
            title="Choose a template"
            // Keep the text box focused (or not), as the tickboxes do.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPick(index)}
          >
            {line.slice(10, 14)}
          </span>
          {line.slice(14)}
        </>
      );
    }
    const template = templateLengths?.[index] ?? 0;
    // A marker line is drawn as typed, without links.
    if (template > 0 && template === line.length && !line.endsWith("~")) return line;
    const tickbox = tickboxOf(line);
    const boxEnd = tickbox ? tickbox.indent.length + tickbox.box.length : 0;
    const rest = line.slice(boxEnd);
    // Split as FormattedText splits it, so links are found in the same runs.
    const gap = tickbox?.ticked ? /^[ \t]*/.exec(rest)![0] : "";
    return (
      <>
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
        {linkTargets(rest.slice(gap.length), boxEnd + gap.length, template)}
      </>
    );
  }
}

/**
 * A line's text from `offset` on, plain, with its web addresses (found in each formatted run, cut where template text
 * ends, as FormattedText does) as links to click.
 */
function linkTargets(line: string, offset: number, template: number): ReactNode {
  if (!linkParts(line).some((part) => part.href)) return line;
  return formatLine(line, true).map((run, runIndex) => {
    const start = offset;
    offset += run.text.length;
    return run.marker ? (
      run.text
    ) : (
      <Fragment key={runIndex}>
        {templatePieces(run.text, start, template).flatMap((piece) => linkParts(piece.text)).map((part, partIndex) =>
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
    );
  });
}
