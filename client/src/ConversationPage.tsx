import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowTurnDown, faCheck, faMicrophone, faRotateLeft, faStop, faVolumeHigh } from "@fortawesome/free-solid-svg-icons";
import {
  appendedDetails,
  conversationReply,
  detailsAddedSpoken,
  detailsAppendedSpoken,
  dictatedDetails,
  readDictationCommand,
  conversationTabOrder,
  DETAILS_PAUSED,
  FILTER_ROW_COLLAPSED_ID,
  followCurrentNote,
  resetNewSpoken,
  voiceErrorMessage,
  type FilterRowChoices,
  type ConversationData,
  type ConversationSpeaker,
  type DictationStep,
  type NotesData,
} from "@nwsnotes/shared";
import { ApiError } from "./api";
import { useKeepScreenOn } from "./keepScreenOn";
import { loadExtraFilters, useExtraFilters } from "./extraFilters";
import type { NotesSearch } from "./NotesPage";
import { saveConversationChange, type SavedHandlers } from "./conversationSave";
import { recognitionClass, VOICE_OFFLINE_HINT, type Recognition } from "./voiceInput";
import "./ConversationPage.css";

/**
 * The Conversation page (see Specs/conversation.md): I speak to nwsnotes with the big microphone button
 * at the bottom, and it speaks its reply back. Above the button is everything said so far, the newest
 * line at the bottom. Speech recognition is the browser's own (as in voiceInput.tsx) and so is the
 * speaking (`speechSynthesis`, the phone's text-to-speech voice).
 */

/** One line of the conversation. `error`: a message from the app (e.g. the microphone is blocked), shown but not spoken. */
export interface ConversationLine {
  id: number;
  speaker: ConversationSpeaker;
  text: string;
  error?: boolean;
}

/** The current note (undefined when the tab has none), and the tab it's current on. */
export interface ConversationNote {
  tabId: number | undefined;
  noteId: number | undefined;
  /** While its details are being read a page at a time: how many lines have been read (for "Continue"). */
  detailsRead?: number;
  /** Where the page last read started (for "Repeat"). */
  detailsFrom?: number;
}

/** "Add details": the note the details are for, and what's been dictated so far. `append`: "Append to details", for the end of a long note's details. */
interface Dictation {
  noteId: number;
  append?: true;
  steps: DictationStep[];
}

/** A button tapped while a piece is still being heard: done once that piece is added. */
type AfterPiece = "new-line" | "finish";

/** "saving": a command's change is being saved, before its reply is spoken. */
type Activity = "idle" | "listening" | "saving" | "speaking";

/** What's said when a change couldn't be saved. */
function notSavedReply(error: unknown): string {
  if (error instanceof ApiError && error.isNoteChanged) return "Not saved: the note was changed somewhere else. Try again.";
  if (error instanceof ApiError && error.isNetworkError) return "Not saved: nwsnotes can't be reached right now. Try again.";
  return `Not saved: ${error instanceof Error ? error.message : String(error)}`;
}

/** How often to check that speaking has finished, as Chrome on Android doesn't always fire `end`. */
const SPEAKING_CHECK_MS = 500;

/**
 * The extra pause for a blank line in what's said (as between paragraphs of a long note's details):
 * the parts either side are spoken one after the other with this gap, longer than the pause at a line's
 * end. (The phone's voice has no other way to be told to pause.)
 */
const BLANK_LINE_PAUSE_MS = 900;

let nextLineId = 1;

export function ConversationPage({
  search,
  onSearchChange,
  lines,
  onLinesChange,
  offline,
  data,
  recentHours,
  tabId,
  onTabChange,
  current,
  onCurrentChange,
  saved,
  onSessionExpired,
}: {
  /** The notes page's search, which the commands follow and "Search for" sets. */
  search: NotesSearch;
  onSearchChange: (search: NotesSearch) => void;
  /** The conversation so far: kept by the app, so it's still there after going to the notes and back (until a reload). */
  lines: ConversationLine[];
  onLinesChange: Dispatch<SetStateAction<ConversationLine[]>>;
  offline: boolean;
  /** The notes, as the notes page has them. */
  data: NotesData;
  /** How many hours back "Created recently" looks. */
  recentHours: number | undefined;
  /** The current tab: the app's selected tab (undefined for "All"). */
  tabId: number | undefined;
  /** A command chose another tab: it becomes the app's selected tab. */
  onTabChange: (id: number | undefined) => void;
  /** The current note, kept by the app (in memory only, like the conversation). */
  current: ConversationNote | undefined;
  onCurrentChange: (current: ConversationNote) => void;
  /** What the app does with a change a command saved, as for changes made on the notes page. */
  saved: SavedHandlers;
  onSessionExpired: () => void;
}) {
  const [activity, setActivity] = useState<Activity>("idle");
  /** The words heard so far while listening, shown greyed as my newest line. */
  const [interim, setInterim] = useState("");
  const recognition = useRef<Recognition>(undefined);
  const utterance = useRef<SpeechSynthesisUtterance>(undefined);
  const supported = recognitionClass() !== undefined;
  const listRef = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  /**
   * While dictating details ("Add details"): each piece heard goes into the details instead of being a
   * command. Kept in a ref too, for recognition's events. Only on this page: leaving it drops the draft.
   */
  const [dictation, setDictationState] = useState<Dictation>();
  const dictationRef = useRef<Dictation>(undefined);
  function setDictation(next: Dictation | undefined) {
    dictationRef.current = next;
    setDictationState(next);
  }
  const afterPiece = useRef<AfterPiece>(undefined);
  useKeepScreenOn();
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // ---- The current note: the tab's first, until a command moves it; it follows the tab's notes as they change ----
  const tab = data.tabs.find((t) => t.id === tabId);
  // The filter row's choices, as the notes page has them on this device: the commands go through the
  // notes it lets through. Collapsed notes are left out: with Show in hierarchy, voice commands still go
  // into a collapsed note.
  const [rowChoices] = useExtraFilters(tabId);
  const filterChoices = useCallback(
    (id: number | undefined): FilterRowChoices => {
      const { [FILTER_ROW_COLLAPSED_ID]: _collapsed, ...choices } = id === tabId ? rowChoices : loadExtraFilters(id);
      return choices;
    },
    [tabId, rowChoices],
  );
  /** The search's text, when it's on (an open box with nothing typed doesn't narrow the list). */
  const searchText = search.on ? search.text : "";
  const listedIds = useMemo(
    () =>
      conversationTabOrder(
        {
          tabs: data.tabs,
          categories: data.categories,
          notes: data.notes,
          noteOrder: data.noteOrder ?? [],
          now: new Date(),
          recentHours,
          filterChoices,
          searchText,
          allTabHierarchy: data.allTabHierarchy ?? false,
        },
        tab,
      ).map((note) => note.id),
    [data, tab, recentHours, filterChoices, searchText],
  );
  /** The tab's notes as they were last time, to find the next one when the current note goes. */
  const previousIds = useRef(listedIds);
  const noteId = current && current.tabId === tabId ? followCurrentNote(previousIds.current, listedIds, current.noteId) : listedIds[0];
  useEffect(() => {
    previousIds.current = listedIds;
    if (!current || current.tabId !== tabId || current.noteId !== noteId) onCurrentChange({ tabId, noteId });
  });

  /**
   * Works out the reply to what was heard, saves any change it makes, and moves to the tab and note it
   * says (read at the time, as recognition ends later). Undefined when the session has expired.
   */
  const respond = useRef<(heard: string) => Promise<{ reply: string; stop?: true; onScreen?: true; details?: true } | undefined>>(async () => ({ reply: "" }));
  respond.current = async (heard) => {
    const conversationData: ConversationData = {
      tabs: data.tabs,
      categories: data.categories,
      notes: data.notes,
      noteOrder: data.noteOrder ?? [],
      now: new Date(),
      recentHours,
      filterChoices,
      searchText,
      allTabHierarchy: data.allTabHierarchy ?? false,
    };
    const reading = current && current.tabId === tabId && current.noteId === noteId ? current : undefined;
    const detailsRead = reading?.detailsRead;
    const detailsFrom = reading?.detailsFrom;
    const result = conversationReply(heard, conversationData, {
      tabId,
      noteId,
      ...(detailsRead !== undefined && { detailsRead }),
      ...(detailsFrom !== undefined && { detailsFrom }),
    });
    let place = result.place;
    let reply = result.reply;
    if (result.change?.kind === "search") {
      // The search is the app's, as for the notes page's box: on with the words, or closed.
      onSearchChange({ on: result.change.text !== "", text: result.change.text });
    } else if (result.change) {
      if (result.change.kind === "filter" && result.change.clearSearch) onSearchChange({ on: false, text: "" });
      try {
        const outcome = await saveConversationChange(result.change, conversationData, tab, saved);
        if (outcome.added && result.change.kind === "add" && result.change.becomesCurrent) place = { tabId: place.tabId, noteId: outcome.added.id };
        if (outcome.count !== undefined) reply = resetNewSpoken(outcome.count);
        if (outcome.notPlaced) reply += ` It's at the end of the tab, as it couldn't be moved there: ${outcome.notPlaced}`;
      } catch (error) {
        if (error instanceof ApiError && error.isUnauthorized) {
          onSessionExpired();
          return undefined;
        }
        return { reply: notSavedReply(error) };
      }
    }
    if (place.tabId !== tabId) onTabChange(place.tabId);
    onCurrentChange(place);
    if (result.dictate !== undefined) setDictation({ ...result.dictate, steps: [] });
    return {
      reply,
      ...(result.stop && { stop: true as const }),
      ...(result.onScreen && { onScreen: true as const }),
      // A page of a long note's details (where it started is kept for "Repeat"), not help said part-way through them.
      ...(result.place.detailsFrom !== undefined && !result.keepsReading && { details: true as const }),
    };
  };

  /** Saves the dictated details (if anything was said) and goes back to commands. Undefined when the session has expired. */
  const finish = useRef<(dictated: Dictation) => Promise<{ reply: string; saved: boolean } | undefined>>(async () => undefined);
  finish.current = async (dictated) => {
    // Not ending with an empty line (as after a separator said last).
    const said = dictatedDetails(dictated.steps).replace(/\n+$/, "");
    if (said.trim() === "") return { reply: dictated.append ? "Nothing was said, so nothing was added to the details." : "Nothing was said, so no details were added.", saved: true };
    const conversationData: ConversationData = { tabs: data.tabs, categories: data.categories, notes: data.notes, noteOrder: data.noteOrder ?? [], now: new Date() };
    // Appended to the details as they are now (they may have changed since the dictating started).
    const existing = data.notes.find((note) => note.id === dictated.noteId)?.detailsText;
    if (dictated.append && existing === undefined) return { reply: "Not saved: the note isn't a long note with typed details any more.", saved: false };
    const detailsText = dictated.append ? appendedDetails(existing ?? "", said) : said;
    try {
      await saveConversationChange({ kind: "details", noteId: dictated.noteId, detailsText }, conversationData, tab, saved);
      addLine("me", said);
      return { reply: dictated.append ? detailsAppendedSpoken(said) : detailsAddedSpoken(said), saved: true };
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthorized) {
        onSessionExpired();
        return undefined;
      }
      return { reply: notSavedReply(error), saved: false };
    }
  };

  /**
   * Hands-free: after each reply it listens again by itself, until a listen hears nothing, a stop word
   * ("stop", "bye" and so on) is said, the button is tapped, or the page is hidden or left.
   */
  const handsFree = useRef(false);

  function addLine(speaker: ConversationSpeaker, text: string, error?: boolean) {
    const line: ConversationLine = { id: nextLineId++, speaker, text, ...(error && { error }) };
    onLinesChange((previous) => [...previous, line]);
  }

  /** Adds a step to the dictated details (or takes the last one out: `undo`). */
  function dictate(step: DictationStep | "undo") {
    const current = dictationRef.current;
    if (!current) return;
    setDictation({ ...current, steps: step === "undo" ? current.steps.slice(0, -1) : [...current.steps, step] });
  }

  /** Finish: saves the details and says so; if they couldn't be saved, says why and keeps them to try again. */
  function finishDictation() {
    const dictated = dictationRef.current;
    if (!dictated) return;
    setActivity("saving");
    void finish.current(dictated).then((answer) => {
      if (answer === undefined) return;
      if (answer.saved) setDictation(undefined);
      else handsFree.current = false;
      addLine("nwsnotes", answer.reply);
      if (mounted.current) speak(answer.reply);
      else setActivity("idle");
    });
  }

  /** "Cancel details": leaves the details out and goes back to commands. */
  function cancelDictation() {
    setDictation(undefined);
    const reply = "Details not added.";
    addLine("nwsnotes", reply);
    speak(reply);
  }

  /** A piece heard while dictating: a command, or words for the details. Then listens on (hands-free). */
  function dictationHeard(heard: string) {
    const after = afterPiece.current;
    afterPiece.current = undefined;
    const command = heard ? readDictationCommand(heard) : undefined;
    if (command === "finish" || (after === "finish" && command !== "cancel")) {
      if (heard && command === undefined) dictate({ words: heard });
      finishDictation();
      return;
    }
    if (command === "cancel") {
      cancelDictation();
      return;
    }
    if (command === "new-line") dictate({ newLine: true });
    else if (command === "separator" || command === "double-separator") dictate({ separator: command === "separator" ? "single" : "double" });
    else if (command === "undo") dictate("undo");
    else if (heard) dictate({ words: heard });
    if (after === "new-line") dictate({ newLine: true });
    afterReply();
  }

  /** After a reply: listens again (hands-free), or goes back to ready. */
  function afterReply() {
    if (handsFree.current && mounted.current && document.visibilityState !== "hidden") startListening(true);
    else {
      handsFree.current = false;
      setActivity("idle");
    }
  }

  /** Whether what's being spoken is a page of a long note's details (a tap then says it's paused). */
  const speakingDetails = useRef(false);
  /** What finishes the part being spoken (also called if the browser stops speaking without saying so). */
  const partDone = useRef<() => void>(undefined);
  /** The gap before the next part, while there is one. */
  const gapTimer = useRef<number>(undefined);

  /**
   * Speaks `text` (already in the conversation), then listens again or goes back to ready. A blank line
   * in it is a longer pause: the parts either side are spoken in turn, BLANK_LINE_PAUSE_MS apart.
   */
  function speak(text: string, details = false) {
    speakingDetails.current = details;
    if (typeof window.speechSynthesis === "undefined") {
      afterReply();
      return;
    }
    const parts = text.split(/\n[ \t]*\n\s*/).filter((part) => part.trim() !== "");
    window.speechSynthesis.cancel();
    setActivity("speaking");
    const speakPart = (index: number) => {
      const current = new SpeechSynthesisUtterance(parts[index] ?? "");
      current.lang = "en-GB";
      const done = () => {
        if (utterance.current !== current) return;
        partDone.current = undefined;
        if (index + 1 >= parts.length) {
          utterance.current = undefined;
          afterReply();
          return;
        }
        gapTimer.current = window.setTimeout(() => {
          gapTimer.current = undefined;
          if (utterance.current === current) speakPart(index + 1);
        }, BLANK_LINE_PAUSE_MS);
      };
      current.onend = done;
      current.onerror = done;
      utterance.current = current;
      partDone.current = done;
      window.speechSynthesis.speak(current);
    };
    speakPart(0);
  }

  /** Stops speaking at once, and hands-free listening. */
  function stopSpeaking() {
    handsFree.current = false;
    utterance.current = undefined;
    partDone.current = undefined;
    window.clearTimeout(gapTimer.current);
    gapTimer.current = undefined;
    window.speechSynthesis?.cancel();
    setActivity("idle");
  }

  /** Stops listening at once, dropping what was heard, and hands-free listening. */
  function dropListening() {
    handsFree.current = false;
    const current = recognition.current;
    if (!current) return;
    current.onresult = null;
    current.onerror = null;
    current.onend = null;
    current.abort();
    recognition.current = undefined;
    afterPiece.current = undefined;
    setInterim("");
    setActivity("idle");
  }

  /** Listens for a command. `again`: by itself after a reply (hands-free), so hearing nothing ends quietly. */
  function startListening(again = false) {
    const Recognition = recognitionClass();
    if (!Recognition || recognition.current) return;
    handsFree.current = true;
    const current = new Recognition();
    current.lang = "en-GB";
    current.interimResults = true;
    current.continuous = false;
    current.maxAlternatives = 1;
    let heard = "";
    let errorCode: string | undefined;
    current.onresult = (event) => {
      heard = Array.from(event.results, (result) => result[0]?.transcript.trim() ?? "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      setInterim(heard);
    };
    current.onerror = (event) => {
      errorCode = event.error;
    };
    current.onend = () => {
      if (recognition.current !== current) return;
      recognition.current = undefined;
      setInterim("");
      if (dictationRef.current && (heard || afterPiece.current)) {
        dictationHeard(heard);
        return;
      }
      if (heard) {
        addLine("me", heard);
        setActivity("saving");
        void respond.current(heard).then((answer) => {
          if (answer === undefined) return;
          addLine("nwsnotes", answer.reply);
          if (answer.stop) handsFree.current = false;
          // Saved after the page was left: the reply is in the conversation, but not spoken.
          // "Help … on screen": shown, not spoken, then listening goes on as after a spoken reply.
          if (mounted.current && answer.onScreen) afterReply();
          else if (mounted.current) speak(answer.reply, answer.details);
          else setActivity("idle");
        });
        return;
      }
      // Nothing heard: back to ready. Listening again by itself, hearing nothing isn't an error to show.
      handsFree.current = false;
      const message = errorCode === undefined || (again && errorCode === "no-speech") ? undefined : voiceErrorMessage(errorCode);
      if (message) addLine("nwsnotes", message, true);
      setActivity("idle");
    };
    recognition.current = current;
    try {
      current.start();
      setActivity("listening");
    } catch (startError) {
      recognition.current = undefined;
      handsFree.current = false;
      setActivity("idle");
      addLine("nwsnotes", `Voice input didn't work (${startError instanceof Error ? startError.message : String(startError)}).`, true);
    }
  }

  /** A tap: starts listening, or ends hands-free listening (a command already being heard is still answered). */
  function onButton() {
    if (activity === "listening") {
      handsFree.current = false;
      recognition.current?.stop();
    } else if (activity === "speaking") {
      const pausedDetails = speakingDetails.current;
      stopSpeaking();
      // Part-way through a page of details: says how to go on, then listens for it (hands-free).
      if (pausedDetails) {
        addLine("nwsnotes", DETAILS_PAUSED);
        handsFree.current = true;
        speak(DETAILS_PAUSED);
      }
    } else if (activity === "idle") startListening();
  }

  /** New line or Finish: at once, or (while a piece is being heard) once it's added. */
  function onDictationButton(action: AfterPiece) {
    if (activity === "listening") {
      afterPiece.current = action;
      recognition.current?.stop();
    } else if (action === "finish") finishDictation();
    else dictate({ newLine: true });
  }

  /** Undo last: drops the piece being heard, if any (and listens again), else takes out the last step. */
  function onUndoButton() {
    if (activity === "listening" && interim) {
      dropListening();
      startListening(true);
    } else dictate("undo");
  }

  // Speaking has finished if the browser says it isn't speaking any more, even without an `end` event.
  useEffect(() => {
    if (activity !== "speaking") return;
    const timer = window.setInterval(() => {
      // (Not in the gap between parts, when nothing is being spoken on purpose.)
      if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending && gapTimer.current === undefined) partDone.current?.();
    }, SPEAKING_CHECK_MS);
    return () => window.clearInterval(timer);
  }, [activity]);

  // Switching app or tab, or leaving the page, stops listening (dropping its words) and speaking.
  const stopAll = useRef(() => {});
  stopAll.current = () => {
    dropListening();
    if (utterance.current) stopSpeaking();
  };
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") stopAll.current();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      stopAll.current();
    };
  }, []);

  // The newest line is always in view, just above the button.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [lines, interim]);

  const unavailable = !supported ? "This browser can't recognise speech" : offline ? VOICE_OFFLINE_HINT : undefined;
  const label =
    activity === "listening"
      ? "Listening… tap to stop"
      : activity === "saving"
        ? "Saving…"
        : activity === "speaking"
          ? "Speaking… tap to stop"
          : (unavailable ?? (dictation ? "Tap to carry on" : "Tap to speak"));
  const dictatedText = dictation ? dictatedDetails(dictation.steps) : "";
  const dictatedNote = dictation ? data.notes.find((note) => note.id === dictation.noteId) : undefined;
  const dictationBusy = activity === "saving" || activity === "speaking";

  return (
    <main className="conversation-page">
      {dictation ? (
        <div className="conversation-lines" ref={listRef}>
          <section className="conversation-dictation" aria-label="Details being dictated">
            <h2>
              {dictation.append ? "Adding to the details of" : "Details for"} {dictatedNote?.titleText ?? "the note"}
            </h2>
            <p className="conversation-dictated">
              {dictatedText}
              {interim && (
                <span className="interim">
                  {dictatedText && !dictatedText.endsWith("\n") ? " " : ""}
                  {interim}
                </span>
              )}
              {!dictatedText && !interim && <span className="conversation-empty">Nothing yet</span>}
            </p>
          </section>
        </div>
      ) : (
      <div className="conversation-lines" ref={listRef} role="log" aria-label="Conversation" aria-live="polite">
        {lines.length === 0 && !interim && <p className="conversation-empty">Tap the microphone and speak to nwsnotes.</p>}
        {lines.map((line) => (
          <p key={line.id} className={["conversation-line", line.speaker, line.error && "error"].filter(Boolean).join(" ")}>
            <span className="visually-hidden">{line.speaker === "me" ? "You: " : "nwsnotes: "}</span>
            {line.text}
          </p>
        ))}
        {interim && (
          <p className="conversation-line me interim">
            <span className="visually-hidden">You: </span>
            {interim}
          </p>
        )}
      </div>
      )}
      {dictation && (
        <div className="conversation-dictation-buttons">
          <button type="button" disabled={dictationBusy} onClick={() => onDictationButton("new-line")}>
            <FontAwesomeIcon icon={faArrowTurnDown} /> New line
          </button>
          <button type="button" disabled={dictationBusy} onClick={onUndoButton}>
            <FontAwesomeIcon icon={faRotateLeft} /> Undo last
          </button>
          <button type="button" className="finish" disabled={dictationBusy} onClick={() => onDictationButton("finish")}>
            <FontAwesomeIcon icon={faCheck} /> Finish
          </button>
        </div>
      )}
      <div className="conversation-controls">
        <button
          type="button"
          className={`conversation-mic ${activity}`}
          aria-label={label}
          title={label}
          disabled={activity === "saving" || (activity === "idle" && unavailable !== undefined)}
          onClick={onButton}
        >
          <FontAwesomeIcon icon={activity === "listening" ? faStop : activity === "speaking" ? faVolumeHigh : faMicrophone} />
          <span className="conversation-mic-label">{label}</span>
        </button>
      </div>
    </main>
  );
}
