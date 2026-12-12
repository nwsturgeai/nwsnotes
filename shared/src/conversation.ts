/**
 * The Conversation page (see Specs/conversation.md): what nwsnotes says back to what it heard. No imports,
 * so it can be tested on its own. The voice commands aren't agreed yet, so for now it only says what it heard.
 */

/** Who said a line of the conversation: me (recognised speech), or nwsnotes (spoken back). */
export type ConversationSpeaker = "me" | "nwsnotes";

/** nwsnotes's reply to `heard` (the recognised words, already trimmed and not empty). */
export function conversationReply(heard: string): string {
  return `I heard: ${heard}. Voice commands aren't set up yet.`;
}
