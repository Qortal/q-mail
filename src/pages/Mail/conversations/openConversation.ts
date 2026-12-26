import type { Conversation, ConversationIndex } from "../../../conversations/conversationIndex";
import { messageKey } from "../../../conversations/messages";

/** The topic showing alone, with a message of it: its key changes when the mail it answers turns out to be another topic. */
export interface PickedTopic {
  key: string;
  message: string | undefined;
}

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
  /** Opens on what is archived of it. */
  archived?: boolean;
  /** Where the reader was when the full message was opened, to come back to. */
  view?: { archived: boolean; topic: PickedTopic | null; since: number; pages: number; message: string; at: number };
  /** Its key once `message` is decrypted: from then on it stays this one. */
  settled?: string;
}

const isWaiting = (status: string | null | undefined) => !status || status === "loading" || status === "retrying";

/** One conversation for both halves, live and archived. */
function keyOf(open: OpenConversation, index: ConversationIndex): string | null {
  const known = (key: string | null | undefined): key is string => typeof key === "string" && (index.byKey.has(key) || index.archivedByKey.has(key));
  if (known(open.settled)) return open.settled;
  const half = open.archived ? index.archivedByKey : index.byKey;
  const message = open.message && messageKey(open.message.user, open.message.id);
  const moved = message ? index.conversationOf.get(message) : undefined;
  const key = open.key !== null && half.has(open.key) ? open.key : known(moved) ? moved : known(open.key) ? open.key : null;
  if (key === null) return null;
  const messages = [index.byKey, index.archivedByKey].flatMap(part => part.get(key)?.messages || []);
  if (!messages.some(item => item.key === message && isWaiting(item.status))) open.settled = key;
  return key;
}

const resolve = (open: OpenConversation | null, index: ConversationIndex, half: ConversationIndex["byKey"]): Conversation | null => {
  const key = open && keyOf(open, index);
  return (key !== null && half.get(key)) || null;
};

export const resolveOpen = (open: OpenConversation | null, index: ConversationIndex): Conversation | null => resolve(open, index, index.byKey);

/** What is archived of the open conversation. */
export const resolveArchived = (open: OpenConversation | null, index: ConversationIndex): Conversation | null =>
  resolve(open, index, index.archivedByKey);
