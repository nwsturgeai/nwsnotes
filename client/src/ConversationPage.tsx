import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faMicrophone, faStop, faVolumeHigh } from "@fortawesome/free-solid-svg-icons";
import {
  conversationReply,
  conversationTabNotes,
  FILTER_ROW_COLLAPSED_ID,
  followCurrentNote,
  resetNewSpoken,
  voiceErrorMessage,
  type FilterRowChoices,
  type ConversationData,
  type ConversationSpeaker,
  type NotesData,
} from "@nwsnotes/shared";
import { ApiError } from "./api";
import { useKeepScreenOn } from "./keepScreenOn";
import { loadExtraFilters, useExtraFilters } from "./extraFilters";
import type { NotesSearch } from "./NotesPage";
import { saveConversationChange, type SavedHandlers } from "./conversationSave";
import { recognitionClass, VOICE_OFFLINE_HINT, type Recognition } from "./voiceInput";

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
}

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
  // notes it lets through. Collapsed notes are left out, as the hierarchy is ignored here.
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
      conversationTabNotes(
        { tabs: data.tabs, categories: data.categories, notes: data.notes, noteOrder: data.noteOrder ?? [], now: new Date(), recentHours, filterChoices, searchText },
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
  const respond = useRef<(heard: string) => Promise<{ reply: string; stop?: true } | undefined>>(async () => ({ reply: "" }));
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
    };
    const detailsRead = current && current.tabId === tabId && current.noteId === noteId ? current.detailsRead : undefined;
    const result = conversationReply(heard, conversationData, { tabId, noteId, ...(detailsRead !== undefined && { detailsRead }) });
    let place = result.place;
    let reply = result.reply;
    if (result.change?.kind === "search") {
      // The search is the app's, as for the notes page's box: on with the words, or closed.
      onSearchChange({ on: result.change.text !== "", text: result.change.text });
    } else if (result.change) {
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
    return { reply, ...(result.stop && { stop: true as const }) };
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

  /** After a reply: listens again (hands-free), or goes back to ready. */
  function afterReply() {
    if (handsFree.current && mounted.current && document.visibilityState !== "hidden") startListening(true);
    else {
      handsFree.current = false;
      setActivity("idle");
    }
  }

  /** Speaks `text` (already in the conversation), then listens again or goes back to ready. */
  function speak(text: string) {
    if (typeof window.speechSynthesis === "undefined") {
      afterReply();
      return;
    }
    const current = new SpeechSynthesisUtterance(text);
    current.lang = "en-GB";
    const done = () => {
      if (utterance.current !== current) return;
      utterance.current = undefined;
      afterReply();
    };
    current.onend = done;
    current.onerror = done;
    utterance.current = current;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(current);
    setActivity("speaking");
  }

  /** Stops speaking at once, and hands-free listening. */
  function stopSpeaking() {
    handsFree.current = false;
    utterance.current = undefined;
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
      if (heard) {
        addLine("me", heard);
        setActivity("saving");
        void respond.current(heard).then((answer) => {
          if (answer === undefined) return;
          addLine("nwsnotes", answer.reply);
          if (answer.stop) handsFree.current = false;
          // Saved after the page was left: the reply is in the conversation, but not spoken.
          if (mounted.current) speak(answer.reply);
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
    } else if (activity === "speaking") stopSpeaking();
    else if (activity === "idle") startListening();
  }

  // Speaking has finished if the browser says it isn't speaking any more, even without an `end` event.
  useEffect(() => {
    if (activity !== "speaking") return;
    const timer = window.setInterval(() => {
      if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending && utterance.current) {
        utterance.current = undefined;
        afterReply();
      }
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
          : (unavailable ?? "Tap to speak");

  return (
    <main className="conversation-page">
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
