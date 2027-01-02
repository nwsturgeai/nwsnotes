/* Side by side (see Specs/tabs.md): a column per tab, each with its tab dropdown, and no filter row (or left strip). */
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import { columnRows } from "./columnDrag";
import { NoteItem, type NoteItemContext, type NoteListView } from "./NoteItem";
import type { SideBySideView } from "./NotesPage";
import { aloneTagIds } from "./notesPageHelpers";
import { PinnedNote } from "./PinnedNote";
import { PinnedSlot, type PinnedPlaces } from "./PinnedNotes";
import { SideColumn } from "./SideBySide";
import { TreeGap } from "./treeDrop";
import type { ColumnReorder } from "./useColumnReorder";
import type { LongFormEditors } from "./useLongFormEditors";
import type { LongNoteTags } from "./useLongNoteTags";
import type { NoteListing } from "./useNoteListing";
import type { NoteOrder } from "./useNoteOrder";
import type { SetNotice } from "./useNotice";
import "./SideColumns.css";
import { noteKey } from "./noteKey";

interface Props {
  sideBySide: SideBySideView;
  listing: NoteListing;
  order: NoteOrder;
  reorder: ColumnReorder;
  ctx: NoteItemContext;
  longForm: LongFormEditors;
  pinned: PinnedPlaces;
  longTags: LongNoteTags;
  /** While a note is being edited, the tabs can't be changed (see NotesPage's props). */
  tabsBlocked: boolean;
  /** A note was just added at the top, so the Active column scrolls there. */
  scrollToTop: RefObject<boolean>;
  /** Edit-order mode, why it can't be turned on now (if it can't), and turning it on or off. */
  ordering: boolean;
  orderBlocked: string | undefined;
  onToggleOrder: () => void;
  setNotice: SetNotice;
}

export function SideColumns({ sideBySide, listing, order, reorder, ctx, longForm, pinned, longTags, tabsBlocked, scrollToTop, ordering, orderBlocked, onToggleOrder, setNotice }: Props) {
  const { columnNotes, columnDepths, columnCollapse, sortCategoryOf } = listing;
  const { treeChoiceAt } = order;
  const { columnLists, columnsAtDrag, columnDragDepth, holdColumnScroll, columnDrag, columnGripHandlers, columnMoving, toggleColumnCollapsed } = reorder;
  const { editors, finishAllThen, pressColumn } = longForm;
  const { pinnedPlaces, pinnedHost } = pinned;
  const { tagsPinned, tagsPanel } = longTags;
  return (
    <div className="side-columns" style={{ gridTemplateColumns: `repeat(${sideBySide.columns.length}, minmax(0, 1fr))` }}>
      {sideBySide.columns.map((column, index) => {
        const listedAtDrag = (columnDrag && columnsAtDrag.current?.[index]) || (columnNotes?.[index] ?? []);
        const tree = columnCollapse?.[index]?.on === true;
        const listed =
          columnDrag && tree && columnMoving
            ? listedAtDrag.filter((note) => note.id === columnDrag.noteId || !columnMoving.has(note.id))
            : listedAtDrag;
        const filters = column.tab?.categories ?? [];
        const list: NoteListView = {
          listed,
          sortCategory: sortCategoryOf(column.tab),
          tabFilters: filters,
          tabProperties: column.tab?.properties ?? [],
          tabParents: column.tab?.parents ?? [],
          hideTagIds: aloneTagIds(filters),
          depths: columnDepths?.[index],
          ...(columnCollapse?.[index] && {
            collapse: {
              parents: columnCollapse[index].parents,
              collapsed: columnCollapse[index].collapsed,
              toggle: (noteId: number) => toggleColumnCollapsed(index, noteId),
            },
          }),
          drag: columnDrag?.from === index ? columnDrag : undefined,
          dragActive: columnDrag !== undefined,
          column: index,
          grip: (noteId) => ({
            ...columnGripHandlers(noteId, index),
            onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
              // What's shown stays as it is until the drop, whatever live updates arrive.
              if (!columnDrag) {
                columnsAtDrag.current = columnNotes;
                columnDragDepth.current = columnDepths?.[index]?.get(noteId) ?? 0;
              }
              columnGripHandlers(noteId, index).onPointerDown(event);
            },
          }),
        };
        const dropHere = columnDrag !== undefined && columnDrag.over === index && columnDrag.from !== index;
        const rows = columnRows(listed, index, columnDrag);
        /** Drawn as a tree: where the dragged note would land here (shown in the gap). */
        const choice =
          columnDrag && tree && columnDrag.over === index
            ? treeChoiceAt(columnDrag.noteId, listed, columnDepths?.[index], columnDrag.target, columnDragDepth.current + columnDrag.shift)?.choice
            : undefined;
        return (
          <SideColumn
            // By place, so a column keeps its list when its tab changes.
            key={index}
            index={index}
            entry={column.entry}
            tabEntries={sideBySide.tabEntries}
            active={index === sideBySide.active}
            blocked={tabsBlocked}
            onActivate={() => sideBySide.onActivate(index)}
            onChoose={(id) => sideBySide.onChoose(index, id)}
            onExpand={() => void finishAllThen(() => sideBySide.onExpand(index))}
            tabKey={String(column.entry.id ?? "all")}
            // As listed without a drag (which leaves out the notes inside the dragged one): their coming back isn't notes added.
            length={listedAtDrag.length}
            scrollToTop={index === sideBySide.active ? scrollToTop : undefined}
            holdScroll={holdColumnScroll}
            empty={rows.length === 0}
            listRef={(element) => {
              columnLists.current[index] = element;
            }}
            dropClass={dropHere ? (columnDrag.refused ? "drop-refused" : "drop-target") : undefined}
            dropHint={dropHere ? columnDrag.refused : undefined}
            cornerRef={index === 0 ? sideBySide.cornerRef : undefined}
            covered={editors.some((open) => open.side && open.column === index)}
            onPressList={
              ctx.editingNote === undefined
                ? (event) => {
                    // The Long pill of a note open in an editor works that editor's parent button, which
                    // makes the editor's column Active itself (unselecting it leaves the Active column as it is).
                    const target = event.target as Element;
                    const row = target.closest?.("li.special.long-form") ? target.closest("[data-note-id]") : null;
                    if (row && editors.some((editor) => editor.side && editor.id === Number(row.getAttribute("data-note-id")))) return;
                    pressColumn(index);
                  }
                : undefined
            }
            menu={
              index === sideBySide.columns.length - 1
                ? {
                    ordering,
                    orderBlocked,
                    onToggleOrder,
                    onShowThird: sideBySide.onShowThird,
                    // Settings finishes every open editor first.
                    account: {
                      ...sideBySide.account,
                      onSettings: () => void finishAllThen(sideBySide.account.onSettings),
                      onTeams: () => void finishAllThen(sideBySide.account.onTeams),
                    },
                    iconsRef: sideBySide.iconsRef,
                  }
                : undefined
            }
            emptyText={column.tab ? "No notes in this tab yet." : "No notes yet. Add your first one below."}
            pinned={
              column.tab?.noteId === undefined ? undefined : pinnedPlaces.get(column.tab.noteId) === index ? (
                <PinnedSlot host={pinnedHost(column.tab.noteId)} />
              ) : (
                <PinnedNote
                  noteId={column.tab.noteId}
                  tagsPanel={tagsPinned === column.tab.noteId && index === sideBySide.active ? tagsPanel : undefined}
                  onNotice={(text) => setNotice({ text })}
                />
              )
            }
          >
            {rows.map((row) =>
              "gap" in row ? (
                choice ? (
                  <TreeGap key="drag-gap" height={row.gap} choice={choice} />
                ) : (
                  <li key="drag-gap" className="drag-gap" style={{ height: row.gap }} aria-hidden />
                )
              ) : (
                <NoteItem key={noteKey(row.note)} note={row.note} list={list} ctx={ctx} />
              ),
            )}
          </SideColumn>
        );
      })}
    </div>
  );
}
