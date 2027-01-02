/* The one-tab list of notes, in columns, and the buttons between its pages when it has more notes than they hold. */
import type { RefObject } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faAnglesLeft, faAnglesRight, faChevronLeft, faChevronRight } from "@fortawesome/free-solid-svg-icons";
import type { Note } from "@nwsnotes/shared";
import { NoteItem, type NoteItemContext, type NoteListView } from "./NoteItem";
import { TreeGap, type TreeDropChoice } from "./treeDrop";
import type { ListColumns } from "./useListColumns";
import "./NoteList.css";
import { noteKey } from "./noteKey";

interface Props {
  listRef: RefObject<HTMLDivElement | null>;
  columns: ListColumns;
  /** The notes and, while dragging one, the gap where it would go (see useListReorder). */
  rows: ({ note: Note } | { gap: number })[];
  /** Drawn as a tree: where the dragged note would land (shown in the gap). */
  dropChoice: TreeDropChoice | undefined;
  list: NoteListView;
  ctx: NoteItemContext;
  /** There are no notes to list, and what to say then. */
  empty: boolean;
  emptyText: string;
}

export function NoteList({ listRef, columns, rows, dropChoice, list, ctx, empty, emptyText }: Props) {
  const { columnTotal, columnsRef, fitColumns, pages } = columns;
  return (
    <div className="note-list-area">
      <div className="note-list" ref={listRef}>
        {empty ? (
          <p className="empty">{emptyText}</p>
        ) : (
          // Notes run top to bottom down each column, then on to the next column to the right.
          // A handwritten note's picture loading can change how much fits, so the columns are worked out again.
          <ul ref={columnsRef} style={{ columnCount: columnTotal }} onLoadCapture={fitColumns}>
            {rows.map((row) => {
              if ("gap" in row) {
                return dropChoice ? (
                  <TreeGap key="drag-gap" height={row.gap} choice={dropChoice} />
                ) : (
                  <li key="drag-gap" className="drag-gap" style={{ height: row.gap }} aria-hidden />
                );
              }
              return <NoteItem key={noteKey(row.note)} note={row.note} list={list} ctx={ctx} />;
            })}
          </ul>
        )}
      </div>
      {/* Paging sideways (more notes than the columns hold): which page shows, and buttons to the others. */}
      {pages.count > 1 && <ListPager columns={columns} />}
    </div>
  );
}

function ListPager({ columns }: { columns: ListColumns }) {
  const { pages, goToPage } = columns;
  return (
    <div className="list-pager" role="group" aria-label="Pages of notes">
      <button type="button" className="icon-button" aria-label="First page" title="First page" disabled={pages.current === 0} onClick={() => goToPage(0)}>
        <FontAwesomeIcon icon={faAnglesLeft} />
      </button>
      <button type="button" className="icon-button" aria-label="Previous page" title="Previous page" disabled={pages.current === 0} onClick={() => goToPage(pages.current - 1)}>
        <FontAwesomeIcon icon={faChevronLeft} />
      </button>
      <span className="list-pager-count" aria-live="polite">
        {pages.current + 1} / {pages.count}
      </span>
      <button type="button" className="icon-button" aria-label="Next page" title="Next page" disabled={pages.current === pages.count - 1} onClick={() => goToPage(pages.current + 1)}>
        <FontAwesomeIcon icon={faChevronRight} />
      </button>
      <button type="button" className="icon-button" aria-label="Last page" title="Last page" disabled={pages.current === pages.count - 1} onClick={() => goToPage(pages.count - 1)}>
        <FontAwesomeIcon icon={faAnglesRight} />
      </button>
    </div>
  );
}
