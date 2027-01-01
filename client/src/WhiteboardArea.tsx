/* A whiteboard tab's board, with its button bar, its bench and the copy of whatever is being dragged (Specs/whiteboard.md). */
import type { Note, Tab } from "@nwsnotes/shared";
import { BoardLabel } from "./BoardLabel";
import { BoardNote } from "./BoardNote";
import { BoardRect } from "./BoardRect";
import type { NoteItemContext, NoteListView } from "./NoteItem";
import type { WhiteboardTab } from "./useWhiteboardTab";
import { Whiteboard } from "./Whiteboard";
import { AddRectButton, AddTextButton, Bench, BenchToggle } from "./WhiteboardBench";
import { WhiteboardDrag } from "./WhiteboardDrag";
import "./WhiteboardArea.css";

interface Props {
  board: WhiteboardTab;
  tab: Tab;
  /** The notes the tab lists. */
  notes: Note[];
  list: NoteListView;
  ctx: NoteItemContext;
}

export function WhiteboardArea({ board, tab, notes, list, ctx }: Props) {
  const {
    boardHandle,
    boardDrag,
    benchShown,
    setBenchShown,
    tabPlaces,
    benched,
    tabLabels,
    tabRects,
    draftLabel,
    editingLabelId,
    drawingRect,
    setDrawingRect,
    addLabel,
    rectDrawn,
    dropOnBoard,
    dropLabel,
    dropRect,
    boardActions,
    labelActions,
    rectActions,
  } = board;
  return (
    <div className="whiteboard-area">
      <Whiteboard
        key={tab.id}
        tabId={tab.id}
        notes={notes}
        placed={tabPlaces}
        renderNote={(note) => <BoardNote note={note} list={list} ctx={ctx} board={boardActions} />}
        labels={tabLabels}
        renderLabel={(label) => <BoardLabel label={label} editing={label.id === editingLabelId} actions={labelActions} />}
        rects={tabRects}
        renderRect={(rect) => <BoardRect rect={rect} actions={rectActions} />}
        drawingRect={drawingRect}
        onDrawEnd={rectDrawn}
        handle={boardHandle}
        // The board draws the button bar over its bottom-left corner, with its zoom buttons after these.
        barStart={
          <>
            <BenchToggle shown={benchShown} onToggle={() => setBenchShown(!benchShown)} count={benched.length} />
            <AddTextButton onAdd={addLabel} disabled={draftLabel !== undefined} />
            <AddRectButton drawing={drawingRect} onToggle={() => setDrawingRect(!drawingRect)} />
          </>
        }
        pinchAllowed={() => boardDrag.current?.pinchAllowed() ?? true}
      />
      {/* Over the board's bottom-left corner: the bench (the shown notes with no place yet) above the button bar. */}
      {benchShown && <Bench notes={benched} categories={ctx.categories} onPress={(note, event) => boardDrag.current?.press(note, "bench", event)} />}
      {/* The copy of a note being dragged, following the pointer. */}
      <WhiteboardDrag
        ref={boardDrag}
        board={boardHandle}
        renderNote={(note) => <BoardNote note={note} list={list} ctx={ctx} />}
        renderLabel={(label) => <BoardLabel label={label} />}
        renderRect={(rect) => <BoardRect rect={rect} />}
        onDrop={dropOnBoard}
        onDropLabel={dropLabel}
        onDropRect={dropRect}
      />
    </div>
  );
}
