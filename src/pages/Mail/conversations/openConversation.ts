import type { Conversation, ConversationIndex } from "../../../conversations/conversationIndex";
import { messageKey } from "../../../conversations/messages";

/** Which conversation is open. Mail.tsx keeps it. */
export interface OpenConversation {
  /** New for each opening, so the feed starts fresh. */
  token: number;
  key: string | null;
  /**
   * A message in it. Decrypting can show that a mail went to more people,
   * which moves it to another conversation: the feed follows this message
   * when its conversation is gone.
   */
  message: { user: string; id: string } | null;
  /**
   * Messages already marked read during this opening. A message is marked
   * once, so "Mark as unread" stays, also when the feed makes way for the
   * reader and comes back.
   */
  marked: Set<string>;
}

export function resolveOpen(open: OpenConversation | null, index: ConversationIndex): Conversation | null {
  if (!open) return null;
  const known = open.key === null ? undefined : index.byKey.get(open.key);
  if (known) return known;
  const moved = open.message && index.conversationOf.get(messageKey(open.message.user, open.message.id));
  return (moved && index.byKey.get(moved)) || null;
}
