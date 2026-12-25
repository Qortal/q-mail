/**
 * What the composer opens with. A reply goes through the composer's own reply
 * path (it links the message it answers), and that path always writes to the
 * publisher of that message, so it can only answer received mail. A topic
 * with nothing but the user's own mail is continued with a new mail under the
 * same subject. Pure.
 */
import type { Conversation } from "../../../conversations/conversationIndex";
import type { ConversationMessage } from "../../../conversations/messages";
import { replyFromOwnName, withSubjectPrefix } from "../../../utils/mailCompose";

export type ComposePlan =
  | { kind: "reply"; topicKey: string; label: string; replyTo: any; replyAll: boolean }
  | {
      kind: "new";
      /** Null for a new topic. */
      topicKey: string | null;
      label: string;
      subject: string;
      to: string;
      cc: string[];
      fromName: string;
      /** Keeps its draft apart from other mail to the same first name. */
      draftScope: string;
    };

/** The own name used last in this conversation: written from, or written to. */
export function ownNameIn(conversation: Conversation, ownNames: string[]): string {
  for (let index = conversation.messages.length - 1; index >= 0; index -= 1) {
    const { mine, publisher, body, addressedTo } = conversation.messages[index];
    if (mine) return publisher;
    const addressed = replyFromOwnName(addressedTo ? { recipient: addressedTo.name } : body, ownNames);
    if (addressed) return addressed;
  }
  return ownNames[0] || "";
}

/** To and Cc of a new mail to everyone in the conversation. */
function recipientsOf(conversation: Conversation): { to: string; cc: string[] } {
  const [to, ...cc] = conversation.participants;
  if (to) return { to, cc };
  // Mail between the user's own names goes back to the one written to last.
  const { body, publisher } = conversation.latest;
  const listed = Array.isArray(body?.to) ? body.to[0] : body?.recipient;
  return { to: typeof listed === "string" && listed ? listed : publisher, cc: [] };
}

export function planNewTopic(conversation: Conversation, ownNames: string[]): ComposePlan {
  return {
    kind: "new",
    topicKey: null,
    label: "",
    subject: "",
    ...recipientsOf(conversation),
    fromName: ownNameIn(conversation, ownNames),
    draftScope: `conversation:${conversation.key}`,
  };
}

/** Answers one received message; everyone on it in a group. */
export function planReplyTo(conversation: Conversation, message: ConversationMessage): ComposePlan | null {
  if (message.mine || !message.body) return null;
  const topicKey = conversation.topicOf.get(message.key) ?? "";
  const label = conversation.topics.find(topic => topic.key === topicKey)?.label ?? "";
  const { body, addressedTo } = message;
  const replyAll = conversation.participants.length > 1;
  // Two of the user's names can have a copy: everyone gets the answer from
  // the one they know of, linked to that one's copy.
  const replyTo =
    replyAll && addressedTo && addressedTo.row.id !== body.id ? { ...body, id: addressedTo.row.id, recipient: addressedTo.name } : body;
  return { kind: "reply", topicKey, label, replyTo, replyAll };
}

/** Continues `topicKey`, or the newest topic. Null until there is one. */
export function planReply(conversation: Conversation, topicKey: string | null, ownNames: string[]): ComposePlan | null {
  const topic = topicKey === null ? conversation.topics[0] : conversation.topics.find(item => item.key === topicKey);
  if (!topic) return null;
  const inTopic = conversation.messages.filter(message => conversation.topicOf.get(message.key) === topic.key);
  const received = [...inTopic].reverse().find(message => !message.mine);
  if (received) return planReplyTo(conversation, received);
  const newest = inTopic[inTopic.length - 1];
  return {
    ...(planNewTopic(conversation, ownNames) as Extract<ComposePlan, { kind: "new" }>),
    topicKey: topic.key,
    label: topic.label,
    subject: withSubjectPrefix(newest?.body?.subject, "Re"),
    draftScope: `conversation:${conversation.key}:${topic.key}`,
  };
}

