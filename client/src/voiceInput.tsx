import { useEffect, useMemo, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faMicrophone, faStop } from "@fortawesome/free-solid-svg-icons";
import { joinSpokenWords, TITLE_MAX_LENGTH, voiceErrorMessage } from "@nwsnotes/shared";
import "./voiceInput.css";

/**
 * Voice input for a note's title (see Specs/voice.md), with the browser's own speech recognition (the
 * Web Speech API): Chrome and Edge have it, as `webkitSpeechRecognition` in Chrome. Chrome sends the
 * audio to Google's speech service, so it needs a connection. No audio reaches the nwsnotes server.
 */

/** The parts of the browser's SpeechRecognition the app uses. */
export interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionClass = new () => Recognition;

export function recognitionClass(): RecognitionClass | undefined {
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export const VOICE_OFFLINE_HINT = "Voice input needs an internet connection";

export interface VoiceInput {
  /** Whether this browser has speech recognition. Without it the microphone button isn't shown. */
  supported: boolean;
  listening: boolean;
  /** The message for the last recognition error, shown under the title. */
  error: string | undefined;
  clearError(): void;
  /** Starts listening. The words go after whatever is in the title box now. */
  start(): void;
  /** Stops listening once the words heard so far are recognised (they stay in the box). */
  stop(): void;
  /** Stops listening at once, keeping the words already in the box. Does nothing when not listening. */
  finish(): void;
  /** Stops listening at once and takes this time's words out of the box. Does nothing when not listening. */
  cancel(): void;
}

/**
 * Speech recognition into the title box: `title` is the box's text and `setTitle` changes it. Listening
 * is cancelled (its words taken out) when the page is hidden, and Escape stops it (keeping them).
 */
export function useVoiceInput(title: string, setTitle: (title: string) => void): VoiceInput {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string>();
  const titleRef = useRef(title);
  titleRef.current = title;
  const setTitleRef = useRef(setTitle);
  setTitleRef.current = setTitle;
  const recognition = useRef<Recognition>(undefined);
  /** The box's text when listening started: this time's words go after it, and cancelling goes back to it. */
  const base = useRef("");
  const supported = useMemo(() => recognitionClass() !== undefined, []);

  const actions = useMemo(() => {
    /** Ends this recognition without waiting: nothing more from it reaches the box. */
    function drop(): boolean {
      const current = recognition.current;
      if (!current) return false;
      current.onresult = null;
      current.onerror = null;
      current.onend = null;
      current.abort();
      recognition.current = undefined;
      setListening(false);
      return true;
    }

    return {
      start() {
        const Recognition = recognitionClass();
        if (!Recognition || recognition.current) return;
        const current = new Recognition();
        current.lang = "en-GB";
        current.interimResults = true;
        current.continuous = false;
        current.maxAlternatives = 1;
        base.current = titleRef.current;
        setError(undefined);
        // Each result has the latest guess (interim, then final) for its part of what was said.
        current.onresult = (event) => {
          const words = Array.from(event.results, (result) => result[0]?.transcript.trim() ?? "").join(" ");
          setTitleRef.current(joinSpokenWords(base.current, words, TITLE_MAX_LENGTH));
        };
        current.onerror = (event) => setError(voiceErrorMessage(event.error));
        current.onend = () => {
          if (recognition.current !== current) return;
          recognition.current = undefined;
          setListening(false);
        };
        recognition.current = current;
        try {
          current.start();
          setListening(true);
        } catch (startError) {
          recognition.current = undefined;
          setError(`Voice input didn't work (${startError instanceof Error ? startError.message : String(startError)}).`);
        }
      },
      stop() {
        recognition.current?.stop();
      },
      finish() {
        drop();
      },
      cancel() {
        if (drop()) setTitleRef.current(base.current);
      },
      clearError() {
        setError(undefined);
      },
    };
  }, []);

  // Switching app or tab cancels listening; Escape stops it (before Escape can cancel an edit).
  useEffect(() => {
    if (!listening) return;
    const onHide = () => {
      if (document.visibilityState === "hidden") actions.cancel();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      actions.stop();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [listening, actions]);

  // Leaving the page stops listening.
  useEffect(() => () => void actions.finish(), [actions]);

  return { supported, listening, error, ...actions };
}

/**
 * The microphone button: tap to start listening, tap again to stop. While listening it's red with a stop
 * icon, and a ring pulses out from it. The ring is drawn on the screen, centred on the button, so the
 * add area (which doesn't scroll or overflow) can't cut it off.
 */
export function MicButton({ voice, disabled, offline }: { voice: VoiceInput; disabled: boolean; offline: boolean }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [ring, setRing] = useState<{ x: number; y: number; size: number }>();

  // Follows the button while listening (e.g. if the area is dragged taller).
  useEffect(() => {
    if (!voice.listening) {
      setRing(undefined);
      return;
    }
    let frame = 0;
    const measure = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (rect) {
        const next = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, size: rect.width };
        setRing((previous) =>
          previous && previous.x === next.x && previous.y === next.y && previous.size === next.size ? previous : next,
        );
      }
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(frame);
  }, [voice.listening]);

  const label = voice.listening ? "Stop listening" : "Speak the note title";
  return (
    <>
      <button
        type="button"
        ref={buttonRef}
        className={voice.listening ? "icon-button mic-button listening" : "icon-button mic-button"}
        aria-label={label}
        aria-pressed={voice.listening}
        title={offline && !voice.listening ? VOICE_OFFLINE_HINT : label}
        disabled={!voice.listening && (disabled || offline)}
        // The focus stays where it was, so the Android keyboard neither opens nor closes.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => (voice.listening ? voice.stop() : voice.start())}
      >
        <FontAwesomeIcon icon={voice.listening ? faStop : faMicrophone} />
      </button>
      {ring && (
        <span className="mic-ring" style={{ left: ring.x, top: ring.y, width: ring.size, height: ring.size }} aria-hidden>
          <span className="mic-pulse" />
          <span className="mic-pulse second" />
        </span>
      )}
    </>
  );
}
