/* A long note's handwritten details: its pages' canvases, and the arrows at their edges. */
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faChevronLeft, faChevronRight } from "@fortawesome/free-solid-svg-icons";
import { useAppStatus } from "./appStatusContext";
import { unlessIgnoredTap } from "./ignoredTap";
import { StylusPad } from "./StylusPad";
import { PAGE_LIMIT_HINT, type HandwrittenPagesState } from "./useHandwrittenPages";
import type { PenTools } from "./usePenTools";
import "./HandwrittenPages.css";

export function HandwrittenPages({
  pages,
  pen,
  busy,
  locked,
  titleDone,
  created,
}: {
  pages: HandwrittenPagesState;
  pen: PenTools;
  busy: boolean;
  /** Another window has the note, or it can only be read here. */
  locked: boolean;
  /** The title has been accepted, so there are details to show. */
  titleDone: boolean;
  /** The note has been created: its title has been accepted at least once. */
  created: boolean;
}) {
  const { stylusMode } = useAppStatus();
  const { pageIndex, atPageLimit } = pages;
  const editable = titleDone && !locked;
  return (
    <>
      {pages.pages.map((page, index) => (
        // Every page's canvas stays, stacked; only the current one is shown (and can be written on).
        <div key={page.key} className={index === pageIndex ? "lf-page" : "lf-page hidden"}>
          <StylusPad
            ref={(handle) => {
              if (handle) pages.pads.current.set(page.key, handle);
              else pages.pads.current.delete(page.key);
            }}
            fill
            shown={index === pageIndex}
            label="Details of the long note"
            disabled={!editable || index !== pageIndex}
            colour={pen.penColour}
            highlighter={pen.highlighting ? pen.highlighterColour : undefined}
            erasing={pen.erasing}
            initialImage={page.image}
            onLoadError={() => pages.pageLoadFailed(index)}
            onInk={pages.edited}
            onInkChange={(inked) => pages.inkOnPage(page.key, inked)}
          />
        </div>
      ))}
      {/* Floating above the handwriting, at its left and right edges; the page menu has them too. */}
      <button
        type="button"
        className="lf-page-edge left"
        aria-label="Previous page"
        title="Previous page"
        disabled={busy || !titleDone || pageIndex === 0}
        onClick={unlessIgnoredTap(stylusMode, () => pages.goToPage(pageIndex - 1))}
      >
        <FontAwesomeIcon icon={faChevronLeft} />
      </button>
      <button
        type="button"
        className="lf-page-edge right"
        aria-label="Next page"
        title={atPageLimit && pageIndex === pages.pages.length - 1 ? PAGE_LIMIT_HINT : "Next page"}
        disabled={busy || !titleDone || ((atPageLimit || locked) && pageIndex === pages.pages.length - 1)}
        onClick={unlessIgnoredTap(stylusMode, pages.goToNextPage)}
      >
        <FontAwesomeIcon icon={faChevronRight} />
      </button>
      {!titleDone && (
        <p className="lf-locked-hint">{created ? "Accept the title to keep writing" : "Accept the title to write the details"}</p>
      )}
    </>
  );
}
