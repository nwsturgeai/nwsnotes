/* The long editor's bottom-row buttons for handwritten details (the eraser, the pen menu and the page menu), and their pop-ups. */
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCopy } from "@fortawesome/free-regular-svg-icons";
import { faCheck, faEraser, faHighlighter } from "@fortawesome/free-solid-svg-icons";
import { useAppStatus } from "./appStatusContext";
import { ConfirmDialog } from "./ConfirmDialog";
import { NewNoteTitleDialog, PageTargetDialog, pageTargets } from "./ExtractPageDialogs";
import { ignoredTap, unlessIgnoredTap } from "./ignoredTap";
import { useNotebook } from "./notebookContext";
import { PenColourDialog } from "./PenColourDialog";
import { BLACK_PEN, HIGHLIGHTER_COLOURS, PEN_WIDTHS } from "./stylusMode";
import type { TagSelection } from "./TagPickers";
import { PAGE_LIMIT_HINT, type HandwrittenPagesState } from "./useHandwrittenPages";
import type { PageExtraction } from "./usePageExtraction";
import type { PenTools } from "./usePenTools";
import "./HandwritingTools.css";

export function HandwritingTools({
  pages,
  pen,
  extraction,
  busy,
  locked,
  titleDone,
}: {
  pages: HandwrittenPagesState;
  pen: PenTools;
  extraction: PageExtraction;
  busy: boolean;
  /** Another window has the note, or it can only be read here. */
  locked: boolean;
  /** The title has been accepted, so there are details to show. */
  titleDone: boolean;
}) {
  const { stylusMode, offline } = useAppStatus();
  const { erasing, penWidth, penColour, highlighterColour, highlighting } = pen;
  const { pageIndex, atPageLimit } = pages;
  const editable = titleDone && !locked;
  /** In stylus mode, finger and palm taps on the buttons and menu items are ignored, like Finish. */
  const menuAction = (action: () => void) => unlessIgnoredTap(stylusMode, action);
  return (
    <>
      <button
        type="button"
        className={erasing ? "icon-button primary lf-eraser" : "icon-button lf-eraser"}
        aria-label="Eraser"
        aria-pressed={erasing}
        title={erasing ? "Eraser on: tap to draw again" : "Eraser"}
        disabled={busy || !editable}
        onClick={menuAction(() => pen.setErasing(!erasing))}
      >
        <FontAwesomeIcon icon={faEraser} />
      </button>
      {/*
       * One button (a scribble, or a highlighter while that's in use) that opens the pen menu above it:
       * the pen thicknesses, then the pen colour, black, and the highlighter.
       */}
      <div className="lf-pen-menu" ref={pen.menu.ref}>
        <button
          ref={pen.menu.button}
          type="button"
          className={highlighting ? "icon-button lf-highlighting" : "icon-button"}
          style={highlighting ? { background: highlighterColour } : undefined}
          aria-label="Pen thickness"
          title={highlighting ? "Highlighter" : `Pen thickness: ${penWidth}px`}
          aria-haspopup="menu"
          aria-expanded={pen.menu.place !== undefined}
          disabled={busy || !editable}
          onClick={pen.menu.toggle}
        >
          {highlighting ? (
            <FontAwesomeIcon icon={faHighlighter} />
          ) : (
            <ScribbleIcon colour={penColour === BLACK_PEN ? undefined : penColour} />
          )}
        </button>
        {pen.menu.place && (
          <div className="tag-dropdown-list lf-pen-menu-list" role="menu" aria-label="Pen thickness" style={pen.menu.place}>
            {PEN_WIDTHS.map((width) => (
              <button
                key={width}
                type="button"
                role="menuitemradio"
                aria-checked={!highlighting && penWidth === width}
                aria-label={`Pen thickness ${width}px`}
                className={penWidth === width ? "tag-option chosen" : "tag-option"}
                onClick={menuAction(() => pen.choosePenWidth(width))}
              >
                <span className="lf-pen-check" aria-hidden>
                  {!highlighting && penWidth === width && <FontAwesomeIcon icon={faCheck} />}
                </span>
                <span className="lf-pen-sample" style={{ height: width }} />
                <span className="lf-pen-size">{width}px</span>
              </button>
            ))}
            <div className="lf-pen-menu-divider" role="separator" />
            <button
              type="button"
              role="menuitem"
              className="tag-option"
              onClick={menuAction(() => {
                pen.menu.close();
                pen.setChoosingPenColour(true);
              })}
            >
              <span className="lf-pen-check" aria-hidden />
              <span className="lf-pen-swatch" style={{ background: penColour }} aria-hidden />
              Pen colour…
            </button>
            <button
              type="button"
              role="menuitem"
              className="tag-option"
              disabled={!highlighting && penColour === BLACK_PEN}
              onClick={menuAction(() => pen.choosePenColour(BLACK_PEN))}
            >
              <span className="lf-pen-check" aria-hidden />
              <span className="lf-pen-swatch" style={{ background: BLACK_PEN }} aria-hidden />
              Black pen
            </button>
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={highlighting}
              className="tag-option"
              onClick={menuAction(() => {
                pen.menu.close();
                pen.setChoosingHighlighter(true);
              })}
            >
              <span className="lf-pen-check" aria-hidden>
                {highlighting && <FontAwesomeIcon icon={faCheck} />}
              </span>
              <span className="lf-pen-swatch light" style={{ background: highlighterColour }} aria-hidden />
              Highlighter…
            </button>
          </div>
        )}
      </div>
      <div className="lf-pages" role="group" aria-label="Pages">
        <span className="lf-page-count" title={`Page ${pageIndex + 1} of ${pages.pages.length}`}>
          {pageIndex + 1}/{pages.pages.length}
        </span>
        <div className="lf-page-menu" ref={pages.menu.ref}>
          <button
            ref={pages.menu.button}
            type="button"
            className="icon-button"
            aria-label="Page options"
            title="Page options"
            aria-haspopup="menu"
            aria-expanded={pages.menu.place !== undefined}
            disabled={busy || !titleDone}
            onClick={pages.menu.toggle}
          >
            <FontAwesomeIcon icon={faCopy} />
          </button>
          {pages.menu.place && (
            <div className="tag-dropdown-list lf-page-menu-list" role="menu" aria-label="Page options" style={pages.menu.place}>
              {/* Where the page counter goes when the row is too narrow for it. */}
              <div className="lf-page-menu-line" role="presentation">
                Page {pageIndex + 1} of {pages.pages.length}
              </div>
              <button type="button" role="menuitem" className="tag-option" disabled={pageIndex === 0} onClick={menuAction(() => pages.goToPage(pageIndex - 1))}>
                Previous page
              </button>
              <button
                type="button"
                role="menuitem"
                className="tag-option"
                disabled={(atPageLimit || locked) && pageIndex === pages.pages.length - 1}
                title={atPageLimit && pageIndex === pages.pages.length - 1 ? PAGE_LIMIT_HINT : undefined}
                onClick={menuAction(pages.goToNextPage)}
              >
                Next page
              </button>
              <button
                type="button"
                role="menuitem"
                className="tag-option"
                disabled={atPageLimit || locked}
                title={atPageLimit ? PAGE_LIMIT_HINT : undefined}
                onClick={menuAction(pages.addPage)}
              >
                Add page after this one
              </button>
              <button
                type="button"
                role="menuitem"
                className="tag-option"
                disabled={atPageLimit || locked}
                title={atPageLimit ? PAGE_LIMIT_HINT : undefined}
                onClick={menuAction(pages.addPageBefore)}
              >
                Add page before this one
              </button>
              {pages.pages.length > 1 && pageIndex < pages.pages.length - 1 && (
                <button type="button" role="menuitem" className="tag-option" disabled={locked} onClick={menuAction(() => pages.movePage(1))}>
                  Switch with next page
                </button>
              )}
              {pages.pages.length > 1 && pageIndex > 0 && (
                <button type="button" role="menuitem" className="tag-option" disabled={locked} onClick={menuAction(() => pages.movePage(-1))}>
                  Switch with previous page
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className="tag-option"
                disabled={locked}
                onClick={menuAction(() => {
                  pages.menu.close();
                  extraction.setExtracting("new");
                })}
              >
                Extract this page to a new note
              </button>
              <button
                type="button"
                role="menuitem"
                className="tag-option"
                // It changes another note already on the server, from this device's copy of it: not offline.
                disabled={locked || offline}
                title={offline ? "Not available offline" : undefined}
                onClick={menuAction(() => {
                  pages.menu.close();
                  extraction.setExtracting("existing");
                })}
              >
                Extract this page to another note
              </button>
              <button
                type="button"
                role="menuitem"
                className="tag-option"
                disabled={locked}
                onClick={menuAction(() => {
                  pages.menu.close();
                  pages.setConfirmingDeletePage(true);
                })}
              >
                Delete this page
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

/** The pop-ups for choosing the pen's and the highlighter's colours. */
export function PenColourDialogs({ pen }: { pen: PenTools }) {
  const { stylusMode } = useAppStatus();
  return (
    <>
      {pen.choosingPenColour && (
        <PenColourDialog
          colour={pen.penColour}
          onChoose={(colour, event) => {
            if (!ignoredTap(stylusMode, event)) pen.choosePenColour(colour);
          }}
          onCancel={() => pen.setChoosingPenColour(false)}
        />
      )}
      {pen.choosingHighlighter && (
        <PenColourDialog
          title="Highlighter colour"
          colours={HIGHLIGHTER_COLOURS}
          light
          colour={pen.highlighting ? pen.highlighterColour : undefined}
          onChoose={(colour, event) => {
            if (!ignoredTap(stylusMode, event)) pen.chooseHighlighter(colour);
          }}
          onCancel={() => pen.setChoosingHighlighter(false)}
        />
      )}
    </>
  );
}

/** The page menu's pop-ups: moving the current page to another note, and deleting it. */
export function PageDialogs({
  pages,
  extraction,
  noteId,
  selection,
}: {
  pages: HandwrittenPagesState;
  extraction: PageExtraction;
  noteId: number | undefined;
  /** The note's tags, which a new note starts with. */
  selection: TagSelection;
}) {
  const { notes, noteOrder, userCategories: categories } = useNotebook();
  return (
    <>
      {extraction.extracting === "new" && (
        <NewNoteTitleDialog
          categories={categories}
          initialSelection={selection}
          onCreate={(titleText, tagIds) => void extraction.extractToNewNote(titleText, tagIds)}
          onCreateAndSetParent={(titleText, tagIds) => void extraction.extractToNewNote(titleText, tagIds, true)}
          onCancel={() => extraction.setExtracting(undefined)}
        />
      )}
      {extraction.extracting === "existing" && (
        <PageTargetDialog
          targets={pageTargets(notes, noteOrder, noteId)}
          onChoose={(target) => void extraction.extractToNote(target)}
          onCancel={() => extraction.setExtracting(undefined)}
        />
      )}
      {pages.confirmingDeletePage && (
        <ConfirmDialog
          message="Delete this page?"
          confirmLabel="Yes"
          cancelLabel="No"
          onConfirm={pages.deletePage}
          onCancel={() => pages.setConfirmingDeletePage(false)}
        />
      )}
    </>
  );
}

/**
 * A scribble (like Font Awesome Pro's fa-scribble, which the free icons don't have): one rounded line
 * with two loops, rising from the bottom left and ending at the right. Sized like a Font Awesome icon;
 * drawn in the pen colour when it isn't black (black follows the text colour, for dark mode).
 */
function ScribbleIcon({ colour = "currentColor" }: { colour?: string }) {
  return (
    <svg className="svg-inline--fa" viewBox="0 0 512 512" aria-hidden focusable="false">
      <path
        fill="none"
        stroke={colour}
        strokeWidth={44}
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M40 400C110 360 190 250 190 150C190 70 110 90 120 190C130 300 230 380 300 300C350 240 340 150 290 170C240 190 280 330 360 360C420 380 450 330 472 300"
      />
    </svg>
  );
}
