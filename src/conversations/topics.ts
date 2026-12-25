/** The topics of one conversation. Pure. */
import type { ConversationMessage } from "./messages";
import { subjectKey, topicLabel } from "./subject";

export interface Topic {
  /** The normalised subject of the topic's first message; "" is "(no subject)". */
  key: string;
  label: string;
  count: number;
  latestAt: number;
}

export interface TopicAssignment {
  /** Newest activity first. */
  topics: Topic[];
  /** message key → topic key; messages that are not decrypted yet are missing. */
  topicOf: Map<string, string>;
}

/**
 * A reply belongs to its parent's topic when the parent is in the same
 * conversation, even if the subject was edited; otherwise its own subject
 * decides. `messages` are oldest first.
 */
export function assignTopics(messages: ConversationMessage[]): TopicAssignment {
  const byKey = new Map(messages.map(message => [message.key, message]));
  const roots = new Map<string, ConversationMessage>();

  const rootOf = (start: ConversationMessage): ConversationMessage => {
    const path = [start];
    const seen = new Set([start.key]);
    let root = start;
    for (;;) {
      const known = roots.get(root.key);
      if (known) {
        root = known;
        break;
      }
      const parent = root.parentKey ? byKey.get(root.parentKey) : undefined;
      // An unread parent has no subject yet, and references are the sender's
      // to write: a loop stops at the first repeat.
      if (!parent?.body || seen.has(parent.key)) break;
      seen.add(parent.key);
      path.push(parent);
      root = parent;
    }
    path.forEach(message => roots.set(message.key, root));
    return root;
  };

  const topics = new Map<string, Topic>();
  const topicOf = new Map<string, string>();
  messages.forEach(message => {
    if (!message.body) return;
    const root = rootOf(message);
    const key = subjectKey(root.body.subject);
    topicOf.set(message.key, key);
    const topic = topics.get(key);
    if (topic) {
      topic.count += 1;
      topic.latestAt = Math.max(topic.latestAt, message.createdAt);
    } else {
      topics.set(key, { key, label: topicLabel(root.body.subject), count: 1, latestAt: message.createdAt });
    }
  });
  return { topics: Array.from(topics.values()).sort((a, b) => b.latestAt - a.latestAt || (a.key < b.key ? -1 : 1)), topicOf };
}
