import { Fragment, type ReactNode } from "react";
import { formatLine, linkParts, separatorOf, tickboxOf, type FormattedRun } from "@nwsnotes/shared";

/**
 * Text with its *bold*, _underline_, /italic/, -strikethrough- and #highlight# markers applied (see
 * formatLine). The markers are hidden, or with `showMarkers` kept (dimmed), so the text matches what was
 * typed character for character (the long text box's display layer relies on that). With
 * `details` (long details only), @red@ and $green$ highlights count too, and a "[ ]" or "[x]" starting a line is drawn as a tickbox over its
 * characters, and the rest of a ticked line is struck through; and a line of just "---" or "===" is a
 * separator, its characters shown as typed and then one or two grey lines across the rest. With `links` (note titles), web
 * addresses are links that open in a new tab.
 */
export function FormattedText({
  text,
  showMarkers = false,
  details = false,
  links = false,
}: {
  text: string;
  showMarkers?: boolean;
  details?: boolean;
  links?: boolean;
}) {
  const runs = (line: string) =>
    formatLine(line, details).map((run, runIndex) =>
      run.marker && !showMarkers ? null : (
        <span key={runIndex} className={runClass(run)}>
          {links && !run.marker ? withLinks(run.text) : run.text}
        </span>
      ),
    );
  return (
    <>
      {text.split("\n").map((line, index) => {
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
 * The long text box's tickboxes as things to click, for a layer above the text box: the text is
 * plain and invisible (plain letters are the same widths as the formatted ones), so each tickbox lands
 * exactly over the one drawn underneath. Only the tickboxes take clicks; everything else reaches the text box.
 */
export function TickboxTargets({ text, onToggle }: { text: string; onToggle: (lineIndex: number) => void }) {
  return (
    <>
      {text.split("\n").map((line, index): ReactNode => {
        const tickbox = tickboxOf(line);
        return (
          <Fragment key={index}>
            {index > 0 && "\n"}
            {tickbox ? (
              <>
                {tickbox.indent}
                <span
                  className="fmt-tickbox-target"
                  title={tickbox.ticked ? "Untick" : "Tick"}
                  // Keep the text box focused (or not), so a tap on a phone doesn't bring up the keyboard.
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onToggle(index)}
                >
                  {tickbox.box}
                </span>
                {line.slice(tickbox.indent.length + tickbox.box.length)}
              </>
            ) : (
              line
            )}
          </Fragment>
        );
      })}
    </>
  );
}
