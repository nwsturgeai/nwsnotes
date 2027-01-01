/*
 * Keeping template text as it is in a long note's typed details (see "Keeping template text locked" in
 * Specs/templates.md): a change to it is refused, or put back if it couldn't be stopped.
 */
import { useLayoutEffect, useRef, type RefObject } from "react";
import { templateRepairEdit, templateSafeEdit, type TextEdit } from "@nwsnotes/shared";

export interface TemplateLockInput {
  detailsRef: RefObject<HTMLTextAreaElement | null>;
  /** The details as the text box holds them. */
  detailsText: string;
  /** A phone's keyboard is working on a word. */
  composing: RefObject<boolean>;
  /** The editor is changing the text box's text itself. */
  editing: RefObject<boolean>;
  /** Makes a change as an edit of the text box. */
  replaceInBox: (edit: TextEdit) => void;
}

export function useTemplateLock({ detailsRef, detailsText, composing, editing, replaceInBox }: TemplateLockInput) {
  /** The text box's text as it was after the last change that kept template text as it was, for putting it back. */
  const templateGood = useRef(detailsText);
  /** Set when beforeInput has checked the coming change exactly, so it needn't be checked again afterwards. */
  const templateChecked = useRef(false);
  /** Set while a change that altered template text is waiting to be put right. */
  const templateRepairPending = useRef(false);
  useLayoutEffect(() => {
    if (!composing.current && !templateRepairPending.current) templateGood.current = detailsText;
  }, [detailsText, composing]);

  /**
   * Before typing, Enter, Backspace or Delete changes the text box: a change to template text is refused, and "~" typed
   * or pasted inside a template is left out (see templateSafeEdit). Returns whether it dealt with the change.
   */
  function beforeInput(event: InputEvent): boolean {
    const box = detailsRef.current;
    if (!box || event.isComposing || editing.current) return false;
    const text = box.value;
    if (!/<template/i.test(text)) return false;
    const { selectionStart: start, selectionEnd: end } = box;
    const type = event.inputType;
    let change: TextEdit | undefined;
    let exact = true;
    if (type === "insertText" || type === "insertReplacementText") {
      const insert = event.data ?? event.dataTransfer?.getData("text/plain");
      exact = event.data !== null;
      change = { from: start, to: end, insert: insert ?? "" };
    } else if (type === "insertLineBreak" || type === "insertParagraph") {
      change = { from: start, to: end, insert: "\n" };
    } else if (type.startsWith("delete")) {
      if (start !== end) change = { from: start, to: end, insert: "" };
      else if (type === "deleteContentBackward") change = start > 0 ? { from: start - 1, to: start, insert: "" } : undefined;
      else if (type === "deleteContentForward") change = start < text.length ? { from: start, to: start + 1, insert: "" } : undefined;
      else {
        // A word or line deleted: about how much it will be, checked again afterwards (see checkAfterInput).
        exact = false;
        change = roughDeletion(text, start, type);
      }
    }
    if (!change) return false;
    const safe = templateSafeEdit(text, change);
    if (safe === change) {
      templateChecked.current = exact;
      return false;
    }
    templateChecked.current = false;
    event.preventDefault();
    if (safe) replaceInBox(safe);
    return true;
  }

  /** After a change the text box made: if it altered template text in a way that couldn't be foreseen, it's put back. */
  function checkAfterInput(box: HTMLTextAreaElement, input: InputEvent | undefined) {
    const checked = templateChecked.current;
    templateChecked.current = false;
    // A phone's keyboard working on a word is checked once it has finished (see repairAfterComposing).
    if (input?.isComposing || composing.current || checked) return;
    if (input?.inputType === "historyUndo" || input?.inputType === "historyRedo") return;
    if (!templateRepairEdit(templateGood.current, box.value, box.selectionStart)) return;
    templateRepairPending.current = true;
    queueMicrotask(repair);
  }

  /** Puts back template text altered by a change that couldn't be stopped (a phone keyboard's, say). */
  function repair() {
    templateRepairPending.current = false;
    const box = detailsRef.current;
    if (!box || composing.current) return;
    const edit = templateRepairEdit(templateGood.current, box.value, box.selectionStart);
    if (edit) {
      const restored = box.value.slice(0, edit.from) + edit.insert + box.value.slice(edit.to);
      replaceInBox(edit);
      templateGood.current = restored;
    } else {
      templateGood.current = box.value;
    }
  }

  /** The phone's keyboard has finished a word: what it did to template text while it was working on it is put back. */
  function repairAfterComposing() {
    templateRepairPending.current = true;
    queueMicrotask(repair);
  }

  return { templateChecked, beforeInput, checkAfterInput, repairAfterComposing };
}

/**
 * About what a word or line deletion (Ctrl+Backspace, say) at `caret` will take out, for checking it against template
 * text before it's made. It's checked again once made, so this needn't be exact.
 */
function roughDeletion(text: string, caret: number, type: string): TextEdit | undefined {
  const backward = type.endsWith("Backward");
  if (type.includes("Line")) {
    if (backward) {
      const lineStart = text.lastIndexOf("\n", caret - 1) + 1;
      return caret > lineStart ? { from: lineStart, to: caret, insert: "" } : caret > 0 ? { from: caret - 1, to: caret, insert: "" } : undefined;
    }
    const lineEnd = text.indexOf("\n", caret) === -1 ? text.length : text.indexOf("\n", caret);
    return lineEnd > caret ? { from: caret, to: lineEnd, insert: "" } : caret < text.length ? { from: caret, to: caret + 1, insert: "" } : undefined;
  }
  if (!type.includes("Word")) return undefined;
  let at = caret;
  if (backward) {
    while (at > 0 && /\s/.test(text[at - 1]!)) at--;
    while (at > 0 && /\S/.test(text[at - 1]!)) at--;
    return at < caret ? { from: at, to: caret, insert: "" } : undefined;
  }
  while (at < text.length && /\s/.test(text[at]!)) at++;
  while (at < text.length && /\S/.test(text[at]!)) at++;
  return at > caret ? { from: caret, to: at, insert: "" } : undefined;
}
