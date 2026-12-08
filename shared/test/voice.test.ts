import { describe, expect, it } from "vitest";
import { joinSpokenWords, voiceErrorMessage } from "../src/voice";

describe("joinSpokenWords", () => {
  it("capitalises the first letter when the box is empty", () => {
    expect(joinSpokenWords("", "buy milk", 500)).toBe("Buy milk");
    expect(joinSpokenWords("   ", "buy milk", 500)).toBe("Buy milk");
  });

  it("adds to the end of existing text with a space", () => {
    expect(joinSpokenWords("Shopping:", "buy milk", 500)).toBe("Shopping: buy milk");
    expect(joinSpokenWords("Shopping: ", "buy milk", 500)).toBe("Shopping: buy milk");
  });

  it("doesn't capitalise after existing text", () => {
    expect(joinSpokenWords("Call", "mum", 500)).toBe("Call mum");
  });

  it("tidies the spoken words' spaces", () => {
    expect(joinSpokenWords("", "  buy   milk  ", 500)).toBe("Buy milk");
  });

  it("leaves the text alone when nothing was said", () => {
    expect(joinSpokenWords("Call", "  ", 500)).toBe("Call");
    expect(joinSpokenWords("", "", 500)).toBe("");
  });

  it("cuts off words that would go past the maximum length", () => {
    expect(joinSpokenWords("abcd", "efgh", 7)).toBe("abcd ef");
    expect(joinSpokenWords("", "abcdefgh", 5)).toBe("Abcde");
  });

  it("never shortens text that was already in the box", () => {
    expect(joinSpokenWords("abcdefgh", "more", 5)).toBe("abcdefgh");
  });
});

describe("voiceErrorMessage", () => {
  it("has a message for each error the app explains", () => {
    expect(voiceErrorMessage("not-allowed")).toMatch(/Microphone access is blocked/);
    expect(voiceErrorMessage("service-not-allowed")).toMatch(/Microphone access is blocked/);
    expect(voiceErrorMessage("no-speech")).toBe("Didn't catch anything. Try again.");
    expect(voiceErrorMessage("audio-capture")).toBe("No microphone was found.");
    expect(voiceErrorMessage("network")).toBe("Voice input needs an internet connection.");
  });

  it("names any other error code", () => {
    expect(voiceErrorMessage("language-not-supported")).toBe("Voice input didn't work (language-not-supported).");
  });

  it("shows nothing when the app cancelled recognition itself", () => {
    expect(voiceErrorMessage("aborted")).toBeUndefined();
  });
});
