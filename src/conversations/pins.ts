/**
 * Pinned topics. A pin holds the keys of the topic's newest messages, not its
 * name: subjects are only readable once decrypted, and are not to be written
 * down in the clear. The topic is the one those messages are in. Pure.
 */
import type { Conversation } from "./conversationIndex";
import type { ConversationMessage } from "./messages";
import type { Topic } from "./topics";

/** Message keys, newest first. */
export type TopicPin = string[];

/** So the topic is still found when some of them are deleted or archived. */
export const PIN_MESSAGES = 10;

type Source = Pick<Conversation, "messages" | "topicOf">;

const topicOfPin = (pin: TopicPin, { topicOf }: Source): string | undefined => {
  const known = pin.find(key => topicOf.has(key));
  return known === undefined ? undefined : topicOf.get(known);
};

/** The first message of a thread as far as it can be followed, and whether what it answers is still locked. */
function threadStart(key: string, byKey: ReadonlyMap<string, ConversationMessage>, { topicOf }: Source): { key: string; isLocked: boolean } {
  const seen = new Set<string>();
  for (let at = key; ; ) {
    seen.add(at);
    const parent = byKey.get(at)?.parentKey;
    if (!parent || !byKey.has(parent) || seen.has(parent)) return { key: at, isLocked: false };
    if (!topicOf.has(parent)) return { key: at, isLocked: true };
    at = parent;
  }
}

/** The pinned topics of a conversation, in the order of the pins, as far as they are known yet. */
export function pinnedTopicKeys(source: Source, pins: TopicPin[]): string[] {
  const keys = pins.map(pin => topicOfPin(pin, source)).filter((key): key is string => key !== undefined);
  return Array.from(new Set(keys));
}

/** Pinned topics first, the others in their own order. */
export function pinnedFirst(topics: Topic[], pinned: string[]): Topic[] {
  if (!pinned.length) return topics;
  const isPinned = new Set(pinned);
  const front = pinned.map(key => topics.find(topic => topic.key === key)).filter((topic): topic is Topic => Boolean(topic));
  return [...front, ...topics.filter(topic => !isPinned.has(topic.key))];
}

const newestOf = ({ messages, topicOf }: Source, topic: string): TopicPin =>
  messages
    .filter(message => topicOf.get(message.key) === topic)
    .slice(-PIN_MESSAGES)
    .reverse()
    .map(message => message.key);

/** Pins `topic` in front of the others, or takes its pin away. */
export function togglePin(pins: TopicPin[], source: Source, topic: string): TopicPin[] {
  const others = pins.filter(pin => topicOfPin(pin, source) !== topic);
  if (others.length < pins.length) return others;
  const pin = newestOf(source, topic);
  return pin.length ? [pin, ...pins] : pins;
}

/**
 * Pins follow their topic to its newer messages; the same list when there is
 * nothing new. Only the newest message counts, and the pin's own newest one
 * stays: two open tabs that don't know the same mail yet would otherwise keep
 * correcting each other.
 */
export function refreshPins(pins: TopicPin[], source: Source): TopicPin[] {
  if (!pins.length) return pins;
  let changed = false;
  const byKey = new Map(source.messages.map(message => [message.key, message]));
  const next = pins.map(pin => {
    const known = pin.find(key => source.topicOf.has(key));
    if (known === undefined) return pin;
    const newest = newestOf(source, source.topicOf.get(known)!);
    if (pin.includes(newest[0])) return pin;
    // A reply with a subject of its own counts as that topic until the mail it
    // answers is decrypted: don't follow it there.
    const start = threadStart(known, byKey, source);
    const newestStart = threadStart(newest[0], byKey, source);
    if ((start.isLocked || newestStart.isLocked) && newestStart.key !== start.key) return pin;
    changed = true;
    return Array.from(new Set([newest[0], pin[0], ...newest, ...pin])).slice(0, PIN_MESSAGES);
  });
  return changed ? next : pins;
}

/** Asked for, and not coming. */
export const HAS_FAILED: ReadonlyArray<ConversationMessage["status"]> = ["deleted", "unableToDecrypt", "unavailable", "failed"];

/**
 * The messages to decrypt so pinned topics show although their mail is
 * further back than what is loaded: the newest one of each, and all a pin
 * knows of the topic that is open.
 */
export function lockedPinMessages(source: Source, pins: TopicPin[], openTopic: string | null): ConversationMessage[] {
  if (!pins.length) return [];
  const byKey = new Map(source.messages.map(message => [message.key, message]));
  return pins.flatMap(pin => {
    const here = pin.map(key => byKey.get(key)).filter((message): message is ConversationMessage => Boolean(message));
    const topic = topicOfPin(pin, source);
    const wanted = topic !== undefined && topic === openTopic ? here : topic === undefined ? here.filter(message => !HAS_FAILED.includes(message.status)).slice(0, 1) : [];
    return wanted.filter(message => !message.status);
  });
}
