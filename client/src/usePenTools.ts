/* The long editor's pen, highlighter and eraser (handwritten details only). */
import { useState } from "react";
import { useEditorMenu } from "./editorMenu";
import { useHighlighterColour, usePenColour, usePenWidth } from "./stylusMode";

export type PenTools = ReturnType<typeof usePenTools>;

export function usePenTools() {
  /** The eraser button (handwritten details only): selected, a stylus or mouse erases. */
  const [erasing, setErasing] = useState(false);
  /** The device's pen thickness, also chosen with the buttons beside the eraser. */
  const [penWidth, setPenWidth] = usePenWidth();
  /** The device's pen colour for long notes, chosen from the pen menu. */
  const [penColour, setPenColour] = usePenColour();
  const [choosingPenColour, setChoosingPenColour] = useState(false);
  /** The highlighter's colour (remembered on this device), and whether it's in use instead of the pen. */
  const [highlighterColour, setHighlighterColour] = useHighlighterColour();
  const [highlighting, setHighlighting] = useState(false);
  const [choosingHighlighter, setChoosingHighlighter] = useState(false);
  const menu = useEditorMenu();

  /** A pen thickness: chosen for every canvas on this device. Back to the pen from the eraser or highlighter. */
  function choosePenWidth(width: number) {
    setPenWidth(width);
    setErasing(false);
    setHighlighting(false);
    menu.close();
  }

  /** A pen colour (from the dialog, or black from the menu): drawn with from now on, back to the pen. */
  function choosePenColour(colour: string) {
    setPenColour(colour);
    setErasing(false);
    setHighlighting(false);
    setChoosingPenColour(false);
    menu.close();
  }

  /** A highlighter colour (from its dialog): the highlighter is used from now on, instead of the pen or eraser. */
  function chooseHighlighter(colour: string) {
    setHighlighterColour(colour);
    setHighlighting(true);
    setErasing(false);
    setChoosingHighlighter(false);
    menu.close();
  }

  return {
    erasing,
    setErasing,
    penWidth,
    choosePenWidth,
    penColour,
    choosePenColour,
    choosingPenColour,
    setChoosingPenColour,
    highlighterColour,
    highlighting,
    chooseHighlighter,
    choosingHighlighter,
    setChoosingHighlighter,
    /** The pen menu: the thicknesses, then the pen colour, black, and the highlighter. */
    menu,
  };
}
