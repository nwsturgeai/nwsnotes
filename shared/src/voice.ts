/**
 * Voice input (see Specs/voice.md): putting words from the browser's speech recognition into the title
 * box, and the messages for its errors. No imports, so it can be tested on its own.
 */

/**
 * The title box's text once `spoken` is added to what was already there (`existing`): after a space if
 * needed, with the first letter made a capital if the box was empty, and cut off at `maxLength`.
 */
export function joinSpokenWords(existing: string, spoken: string, maxLength: number): string {
  let words = spoken.trim().replace(/\s+/g, " ");
  if (!words) return existing;
  if (existing.trim() === "") {
    existing = "";
    words = words.charAt(0).toLocaleUpperCase("en-GB") + words.slice(1);
  }
  const gap = existing === "" || /\s$/.test(existing) ? "" : " ";
  return (existing + gap + words).slice(0, Math.max(maxLength, existing.length));
}

/**
 * The message to show for a speech recognition error code, or undefined for none (`aborted`: the app
 * cancelled recognition itself).
 */
export function voiceErrorMessage(code: string): string | undefined {
  switch (code) {
    case "aborted":
      return undefined;
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access is blocked. Allow it in the browser's site settings.";
    case "no-speech":
      return "Didn't catch anything. Try again.";
    case "audio-capture":
      return "No microphone was found.";
    case "network":
      return "Voice input needs an internet connection.";
    default:
      return `Voice input didn't work (${code}).`;
  }
}
