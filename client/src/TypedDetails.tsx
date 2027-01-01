/* A long note's typed details: the text box, with the formatted text under it and the tickboxes and links above it. */
import { DETAILS_TEXT_MAX_LENGTH, detailsFromTextBox } from "@nwsnotes/shared";
import { DetailsTargets, FormattedText } from "./FormattedText";
import { TemplateMenu } from "./TemplateMenu";
import type { DetailsText } from "./useDetailsText";
import "./TypedDetails.css";

/** The formatting the details can use, shown under the first line of the empty text box's placeholder. */
const FORMATTING_HELP = [
  "",
  "Formatting:",
  "*text* for bold",
  "_text_ for underline",
  "/text/ for italic",
  "-text- for strikethrough",
  "#text# for a yellow highlight",
  "@text@ for a red highlight",
  "$text$ for a green highlight",
  "[ ] or [] at the start of a line for a tickbox",
  "--- or === on a line by itself for a separator",
  "",
  "Also:",
  "Ctrl+V to paste an image",
  "<Template at the start of a line to insert a template",
].join("\n");
const DETAILS_PLACEHOLDER = `Details\n${FORMATTING_HELP}`;
/** While the text box is locked, it says what to do first. */
const LOCKED_DETAILS_PLACEHOLDER = `Accept the title to write the details\n${FORMATTING_HELP}`;

/**
 * Exactly overlapping layers: the formatted text underneath, the real text box on top with
 * invisible text, so typing, the cursor and selection work as usual, and above that only the
 * tickboxes and links, to click on. Every letter is the same width in all three (see .lf-text in
 * TypedDetails.css), so the cursor lines up with what's shown.
 */
export function TypedDetails({
  details,
  detailsText,
  noteId,
  titleDone,
  editable,
  readOnly,
  onSelect,
}: {
  details: DetailsText;
  /** The details as the text box holds them. */
  detailsText: string;
  noteId: number | undefined;
  /** The title has been accepted, so there are details to show. */
  titleDone: boolean;
  editable: boolean;
  /** Locked by another window, or by the padlock in stylus mode. */
  readOnly: boolean;
  /** The selection may have changed. */
  onSelect: () => void;
}) {
  const { detailsRef, displayRef, targetsRef, templateMenu } = details;
  return (
    <div className="lf-text">
      <div className="lf-text-display" ref={displayRef} aria-hidden>
        <FormattedText text={detailsText} showMarkers details links noteId={noteId} />
        {/* A last empty line still takes its height, as it does in the text box. */}
        {detailsText.endsWith("\n") && " "}
      </div>
      <textarea
        ref={detailsRef}
        aria-label="Details"
        placeholder={titleDone ? DETAILS_PLACEHOLDER : LOCKED_DETAILS_PLACEHOLDER}
        value={detailsText}
        // The limit is on the details as saved: images' filler lines don't count.
        maxLength={DETAILS_TEXT_MAX_LENGTH + detailsText.length - detailsFromTextBox(detailsText).length}
        disabled={!titleDone}
        // Locked by another window, or by the padlock (stylus mode): it can't be typed in, so tapping it doesn't bring up the keyboard.
        readOnly={readOnly}
        onChange={(event) => details.onInput(event.currentTarget, event.nativeEvent as InputEvent)}
        onCompositionStart={details.onCompositionStart}
        onCompositionEnd={details.onCompositionEnd}
        onPaste={details.images.onPaste}
        onClick={details.images.onClick}
        onKeyDown={details.onKeyDown}
        onSelect={onSelect}
        onCopy={(event) => details.onCopy(event, false)}
        onCut={(event) => details.onCopy(event, true)}
        onScroll={(event) => {
          if (displayRef.current) displayRef.current.scrollTop = event.currentTarget.scrollTop;
          if (targetsRef.current) targetsRef.current.scrollTop = event.currentTarget.scrollTop;
          templateMenu.follow();
        }}
      />
      {/* Above the text box: the tickboxes (while the details can be changed) and links, to click on. */}
      {titleDone && (
        <div
          className="lf-text-targets"
          ref={(layer) => {
            targetsRef.current = layer;
            if (layer && detailsRef.current) layer.scrollTop = detailsRef.current.scrollTop;
          }}
          aria-hidden
        >
          <DetailsTargets
            text={detailsText}
            onToggle={editable ? details.toggleTickbox : undefined}
            onPick={templateMenu.canInsertTemplate ? templateMenu.openAtLine : undefined}
            anchorLine={templateMenu.open ? detailsText.slice(0, templateMenu.open.lineStart).split("\n").length - 1 : undefined}
          />
          {detailsText.endsWith("\n") && " "}
        </div>
      )}
      <TemplateMenu menu={templateMenu} />
    </div>
  );
}
