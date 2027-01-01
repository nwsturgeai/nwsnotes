/*
 * The menu for inserting a template into a long note's typed details (see "Inserting a template" in
 * Specs/templates.md). It's drawn by TemplateMenu.tsx.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import {
  sortedTemplates,
  TEMPLATE_PICK_LINE,
  templateInsertText,
  templateMenuLine,
  templateTriggerAt,
  type Template,
  type TextEdit,
} from "@nwsnotes/shared";
import { useTemplates } from "./templatesContext";

export interface TemplateMenuInput {
  detailsRef: RefObject<HTMLTextAreaElement | null>;
  /** The layer above the text box, with the marker on the menu's line (see DetailsTargets). */
  targetsRef: RefObject<HTMLDivElement | null>;
  /** The details as the text box holds them. */
  detailsText: string;
  /** Text can be put into the details, in a note of this person's own. */
  canInsert: boolean;
  /** Makes a change as an edit of the text box. */
  replaceInBox: (edit: TextEdit) => void;
}

/** In the text area: under the menu's line, or above it when there's no room below. */
type MenuPlace = { left: number; top?: number; bottom?: number; maxHeight: number };

export type TemplateMenuState = ReturnType<typeof useTemplateMenu>;

export function useTemplateMenu({ detailsRef, targetsRef, detailsText, canInsert, replaceInBox }: TemplateMenuInput) {
  const templates = useTemplates();
  const sortedTemplateList = useMemo(() => sortedTemplates([...templates]), [templates]);
  /** The insert menu, while it's open: the start of the line it fills in, and the name picked out with Up and Down. */
  const [templateMenu, setTemplateMenu] = useState<{ lineStart: number; active: number }>();
  const templateMenuRef = useRef<HTMLDivElement>(null);
  /** Where the menu goes, in the text area: under its line, or above it when there's no room below. */
  const [templateMenuPlace, setTemplateMenuPlace] = useState<MenuPlace>();
  /** Templates can be put in: not in a note shared with this person, nor while the details can't be changed. */
  const canInsertTemplate = canInsert && sortedTemplateList.length > 0;

  /** After typing: the menu opens if the cursor's line is now just "<Template ". */
  function openTemplateMenuIfTyped(box: HTMLTextAreaElement) {
    if (!canInsertTemplate || box.readOnly || box.selectionStart !== box.selectionEnd) return;
    const lineStart = templateTriggerAt(box.value, box.selectionStart);
    if (lineStart !== undefined) setTemplateMenu({ lineStart, active: 0 });
  }

  /** "pick" on a "<Template pick>" line: the menu opens again for that line. */
  function openTemplateMenuAtLine(lineIndex: number) {
    const box = detailsRef.current;
    if (!box || !canInsertTemplate || box.readOnly) return;
    const text = box.value;
    const lineStart = text.split("\n").slice(0, lineIndex).reduce((at, line) => at + line.length + 1, 0);
    const line = templateMenuLine(text, lineStart);
    if (!line) return;
    box.focus({ preventScroll: true });
    box.setSelectionRange(line.to, line.to);
    setTemplateMenu({ lineStart, active: 0 });
  }

  /** A name chosen: its template goes in place of the line, as one change of the text box (one Undo takes it back). */
  function chooseTemplate(template: Template) {
    const menu = templateMenu;
    setTemplateMenu(undefined);
    const box = detailsRef.current;
    if (!menu || !box) return;
    const line = templateMenuLine(box.value, menu.lineStart);
    if (!line) return;
    if (document.activeElement !== box) box.focus({ preventScroll: true });
    replaceInBox({ from: line.from, to: line.to, insert: templateInsertText(template) });
  }

  /** The menu closed without a choice (Escape, clicking away, Back): the line becomes "<Template pick>". */
  function closeTemplateMenu() {
    const menu = templateMenu;
    setTemplateMenu(undefined);
    const box = detailsRef.current;
    if (!menu || !box) return;
    const line = templateMenuLine(box.value, menu.lineStart);
    if (!line || box.value.slice(line.from, line.to) === TEMPLATE_PICK_LINE) return;
    replaceInBox({ from: line.from, to: line.to, insert: TEMPLATE_PICK_LINE });
  }
  const closeTemplateMenuRef = useRef(closeTemplateMenu);
  closeTemplateMenuRef.current = closeTemplateMenu;

  /** Up, Down, Enter and Escape work the menu; other typing closes it (see Specs/templates.md). Returns whether it took the key. */
  function templateMenuKey(event: ReactKeyboardEvent<HTMLTextAreaElement>): boolean {
    if (!templateMenu || event.nativeEvent.isComposing) return false;
    const count = sortedTemplateList.length;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : count - 1;
        setTemplateMenu({ ...templateMenu, active: (templateMenu.active + step) % count });
        return true;
      }
      case "Enter": {
        event.preventDefault();
        const template = sortedTemplateList[templateMenu.active];
        if (template) chooseTemplate(template);
        return true;
      }
      case "Escape":
        event.preventDefault();
        event.stopPropagation();
        closeTemplateMenu();
        return true;
      case "Shift":
      case "Control":
      case "Alt":
      case "Meta":
        return true;
      case "Backspace":
        // Taking back the space: the line is left as typed.
        setTemplateMenu(undefined);
        return false;
      default:
        if (event.ctrlKey || event.metaKey) {
          setTemplateMenu(undefined);
          return false;
        }
        // Anything else typed closes the menu, leaving "<Template pick>"; what was typed doesn't go in.
        if (event.key.length === 1 || event.key === "Tab" || event.key === "Delete") event.preventDefault();
        closeTemplateMenu();
        return event.key.length === 1 || event.key === "Tab" || event.key === "Delete";
    }
  }

  // While the menu is open: a click or tap anywhere else, or Back, closes it.
  const templateMenuShown = templateMenu !== undefined;
  useEffect(() => {
    if (!templateMenuShown) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!templateMenuRef.current?.contains(event.target as Node)) closeTemplateMenuRef.current();
    };
    const onBack = () => closeTemplateMenuRef.current();
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("popstate", onBack);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("popstate", onBack);
    };
  }, [templateMenuShown]);

  // It closes, as it is, once templates can't be put in (the details locked, say).
  useEffect(() => {
    if (templateMenu && !canInsertTemplate) setTemplateMenu(undefined);
  }, [templateMenu, canInsertTemplate]);

  useLayoutEffect(() => {
    setTemplateMenuPlace(templateMenu && placeUnderLine(targetsRef.current));
  }, [templateMenu, detailsText, targetsRef]);

  // The picked-out name stays in view as Up and Down move through a long list.
  useEffect(() => {
    templateMenuRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [templateMenu?.active]);

  return {
    /** The open menu: the start of the line it fills in, and the name picked out. */
    open: templateMenu,
    ref: templateMenuRef,
    place: templateMenuPlace,
    templates: sortedTemplateList,
    canInsertTemplate,
    openIfTyped: openTemplateMenuIfTyped,
    openAtLine: openTemplateMenuAtLine,
    choose: chooseTemplate,
    /** Picks out the name the mouse is on. */
    pickOut: (active: number) => templateMenu && setTemplateMenu({ ...templateMenu, active }),
    onKey: templateMenuKey,
    /** The details were scrolled: the menu keeps to its line. */
    follow: () => {
      if (templateMenu) setTemplateMenuPlace(placeUnderLine(targetsRef.current));
    },
  };
}

/** Where the menu goes under its line (found from the marker DetailsTargets puts there), inside the text area. */
function placeUnderLine(targets: HTMLElement | null): MenuPlace | undefined {
  const anchor = targets?.querySelector("[data-template-anchor]");
  const area = targets?.parentElement;
  if (!anchor || !area) return undefined;
  const lineRect = anchor.getBoundingClientRect();
  const areaRect = area.getBoundingClientRect();
  const lineHeight = Number.parseFloat(getComputedStyle(area).lineHeight) || lineRect.height || 20;
  const lineTop = lineRect.top - areaRect.top;
  const below = areaRect.height - (lineTop + lineHeight);
  const left = Math.max(0, lineRect.left - areaRect.left);
  // Below the line if a few names fit there, otherwise above it.
  if (below >= Math.min(160, lineTop)) return { left, top: lineTop + lineHeight, maxHeight: Math.max(below - 4, 60) };
  return { left, bottom: areaRect.height - lineTop, maxHeight: Math.max(lineTop - 4, 60) };
}
