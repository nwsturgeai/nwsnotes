import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faMicrophone, faStop, faVolumeHigh } from "@fortawesome/free-solid-svg-icons";
import { voiceErrorMessage, type ConversationSpeaker } from "@nwsnotes/shared";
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

type Activity = "idle" | "listening" | "speaking";

/** How often to check that speaking has finished, as Chrome on Android doesn't always fire `end`. */
const SPEAKING_CHECK_MS = 500;

let nextLineId = 1;

export function ConversationPage({
  lines,
  onLinesChange,
  offline,
}: {
  /** The conversation so far: kept by the app, so it's still there after going to the notes and back (until a reload). */
  lines: ConversationLine[];
  onLinesChange: Dispatch<SetStateAction<ConversationLine[]>>;
  offline: boolean;
}) {
  const [activity, setActivity] = useState<Activity>("idle");
  /** The words heard so far while listening, shown greyed as my newest line. */
  const [interim, setInterim] = useState("");
  const recognition = useRef<Recognition>(undefined);
  const utterance = useRef<SpeechSynthesisUtterance>(undefined);
  const supported = recognitionClass() !== undefined;
  const listRef = useRef<HTMLDivElement>(null);

  function addLine(speaker: ConversationSpeaker, text: string, error?: boolean) {
    const line: ConversationLine = { id: nextLineId++, speaker, text, ...(error && { error }) };
    onLinesChange((previous) => [...previous, line]);
  }

  /** Speaks `text` (already in the conversation), then goes back to idle. */
  function speak(text: string) {
    if (typeof window.speechSynthesis === "undefined") {
      setActivity("idle");
      return;
    }
    const current = new SpeechSynthesisUtterance(text);
    current.lang = "en-GB";
    const done = () => {
      if (utterance.current !== current) return;
      utterance.current = undefined;
      setActivity("idle");
    };
    current.onend = done;
    current.onerror = done;
    utterance.current = current;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(current);
    setActivity("speaking");
  }

  /** Stops speaking at once. */
  function stopSpeaking() {
    utterance.current = undefined;
    window.speechSynthesis?.cancel();
    setActivity("idle");
  }

  /** Stops listening at once, dropping what was heard. */
  function dropListening() {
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

  function startListening() {
    const Recognition = recognitionClass();
    if (!Recognition || recognition.current) return;
    const current = new Recognition();
    current.lang = "en-GB";
    current.interimResults = true;
    current.continuous = false;
    current.maxAlternatives = 1;
    let heard = "";
    let errorMessage: string | undefined;
    current.onresult = (event) => {
      heard = Array.from(event.results, (result) => result[0]?.transcript.trim() ?? "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      setInterim(heard);
    };
    current.onerror = (event) => {
      errorMessage = voiceErrorMessage(event.error);
    };
    current.onend = () => {
      if (recognition.current !== current) return;
      recognition.current = undefined;
      setInterim("");
      if (heard) {
        // Until the voice commands are wired in (stage 2), it says back what it heard.
        const reply = `I heard: ${heard}. Voice commands aren't set up yet.`;
        addLine("me", heard);
        addLine("nwsnotes", reply);
        speak(reply);
        return;
      }
      if (errorMessage) addLine("nwsnotes", errorMessage, true);
      setActivity("idle");
    };
    recognition.current = current;
    try {
      current.start();
      setActivity("listening");
    } catch (startError) {
      recognition.current = undefined;
      addLine("nwsnotes", `Voice input didn't work (${startError instanceof Error ? startError.message : String(startError)}).`, true);
    }
  }

  function onButton() {
    if (activity === "listening") recognition.current?.stop();
    else if (activity === "speaking") stopSpeaking();
    else startListening();
  }

  // Speaking has finished if the browser says it isn't speaking any more, even without an `end` event.
  useEffect(() => {
    if (activity !== "speaking") return;
    const timer = window.setInterval(() => {
      if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending) {
        utterance.current = undefined;
        setActivity("idle");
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
    activity === "listening" ? "Listening… tap to stop" : activity === "speaking" ? "Speaking… tap to stop" : (unavailable ?? "Tap to speak");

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
          disabled={activity === "idle" && unavailable !== undefined}
          onClick={onButton}
        >
          <FontAwesomeIcon icon={activity === "listening" ? faStop : activity === "speaking" ? faVolumeHigh : faMicrophone} />
          <span className="conversation-mic-label">{label}</span>
        </button>
      </div>
    </main>
  );
}
