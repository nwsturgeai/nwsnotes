import { describe, expect, it } from "vitest";
import { conversationReply } from "../src/conversation";

describe("conversationReply", () => {
  it("says back what it heard, until the commands are set up", () => {
    expect(conversationReply("add milk to shopping")).toBe("I heard: add milk to shopping. Voice commands aren't set up yet.");
  });
});
