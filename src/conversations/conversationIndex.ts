/**
 * All conversations, from the rows the mailbox already holds and the bodies
 * decrypted so far. Pure apart from its own memory: `update` keeps every
 * message and conversation object that did not change, so a new mail or one
 * more body rebuilds only the conversation it belongs to and React re-renders
 * only that.
 */
import {
  buildMessage,
  byTime,
  conversationKeyOf,
  copyKey,
  isAliasCopy,
  messageKey,
  rowTime,
  type BodyEntry,
  type ConversationMessage,
  type MailRow,
  type RecipientNameLookup,
} from "./messages";
import { assignTopics, type TopicAssignment } from "./topics";

export interface Conversation extends TopicAssignment {
  key: string;
  /** Empty for mail between the user's own names. */
  participants: string[];
  /** Oldest first, received and sent together. */
  messages: ConversationMessage[];
  latest: ConversationMessage;
  /** False while who takes part is only guessed: nothing may be sent to that guess. */
  resolved: boolean;
}

export interface ConversationIndex {
  /** Newest activity first, without what is archived. */
  conversations: Conversation[];
  byKey: ReadonlyMap<string, Conversation>;
  /** What is archived of each conversation, as a conversation of its own. */
  archivedByKey: ReadonlyMap<string, Conversation>;
  /** message key → conversation key. */
  conversationOf: ReadonlyMap<string, string>;
}

export interface ConversationInput {
  inboxRows: MailRow[];
  sentRows: MailRow[];
  /** Normalised names of the user. */
  ownNames: ReadonlySet<string>;
  bodyOf: (row: MailRow) => BodyEntry | undefined;
  nameOf?: RecipientNameLookup;
  /** Archived mail, received and sent, by identifier. */
  isArchived?: (id: string) => boolean;
}

export const EMPTY_INDEX: ConversationIndex = { conversations: [], byKey: new Map(), archivedByKey: new Map(), conversationOf: new Map() };

const sameList = <T>(a: T[], b: T[]): boolean => a.length === b.length && a.every((item, index) => item === b[index]);

/** Whether two maps hold the same objects under the same keys. */
const sameEntries = <T>(a: ReadonlyMap<string, T>, b: ReadonlyMap<string, T>): boolean =>
  a.size === b.size && [...a].every(([key, item]) => b.get(key) === item);

const sameMessage = (a: ConversationMessage, b: ConversationMessage): boolean =>
  a.body === b.body &&
  a.status === b.status &&
  a.mine === b.mine &&
  a.createdAt === b.createdAt &&
  a.resolved === b.resolved &&
  sameList(a.participants, b.participants) &&
  sameList(a.inboxIds, b.inboxIds) &&
  sameList(a.copies.map(row => row.id), b.copies.map(row => row.id));

function buildConversation(key: string, messages: ConversationMessage[]): Conversation {
  const latest = messages[messages.length - 1];
  // To before Cc as in the newest mail whose people are certain.
  const certain = [...messages].reverse().find(message => message.resolved);
  return {
    key,
    participants: (certain || latest).participants,
    messages,
    latest,
    resolved: Boolean(certain),
    ...assignTopics(messages),
  };
}

export const newestFirst = (byKey: ReadonlyMap<string, Conversation>): Conversation[] =>
  Array.from(byKey.values()).sort((a, b) => b.latest.createdAt - a.latest.createdAt || (a.key < b.key ? -1 : 1));

/**
 * The identifiers that archive `messages`, own mail included, so a topic goes
 * whole. One copy stands for own mail: the archive only keeps so many entries.
 */
export const archiveIdsOf = (messages: ConversationMessage[]): string[] =>
  messages.flatMap(message => (message.inboxIds.length ? message.inboxIds : [message.copies[0].id]));

/** Those that bring them back: any copy can be the archived one. */
export const unarchiveIdsOf = (messages: ConversationMessage[]): string[] =>
  Array.from(new Set(messages.flatMap(message => [...message.inboxIds, ...message.copies.map(row => row.id)])));

export function createConversationIndexer(): { update: (input: ConversationInput) => ConversationIndex } {
  let messages = new Map<string, ConversationMessage>();
  let index = EMPTY_INDEX;

  const update = ({ inboxRows, sentRows, ownNames, bodyOf, nameOf, isArchived = () => false }: ConversationInput): ConversationIndex => {
    // The rows of each mail. Mail between the user's own names is in both lists.
    const groups = new Map<string, { copies: MailRow[]; inboxIds: string[] }>();
    // A mail with one copy left in the inbox stays, without its archived copies.
    const inInbox = new Set(inboxRows.filter(row => !isArchived(row.id)).map(row => messageKey(row.user, row.id)));
    const seen = new Set<string>();
    const add = (row: MailRow, fromInbox: boolean) => {
      if (!row?.id || !row.user) return;
      const key = messageKey(row.user, row.id);
      if (fromInbox && inInbox.has(key) && isArchived(row.id)) return;
      const group = groups.get(key) || { copies: [], inboxIds: [] };
      groups.set(key, group);
      if (fromInbox && !group.inboxIds.includes(row.id)) group.inboxIds.push(row.id);
      const copy = copyKey(row.user, row.id);
      if (seen.has(copy)) return;
      seen.add(copy);
      group.copies.push(row);
    };
    inboxRows.forEach(row => add(row, true));
    sentRows.forEach(row => {
      if (!isAliasCopy(row)) add(row, false);
    });

    const nextMessages = new Map<string, ConversationMessage>();
    const members = new Map<string, ConversationMessage[]>();
    const archived = new Map<string, ConversationMessage[]>();
    const conversationOf = new Map<string, string>();
    groups.forEach(({ copies, inboxIds }, key) => {
      if (copies.length > 1) copies.sort((a, b) => rowTime(a) - rowTime(b) || (a.id < b.id ? -1 : 1));
      // Any copy has the whole mail; use one that is already decrypted.
      const entries = copies.map(bodyOf);
      const entry = entries.find(candidate => candidate?.status === "loaded") || entries.find(Boolean);
      if (entry?.status === "deleted") return;
      const built = buildMessage({ key, copies, inboxIds, entry, ownNames, nameOf });
      const previous = messages.get(key);
      const message = previous && sameMessage(previous, built) ? previous : built;
      nextMessages.set(key, message);
      const conversation = conversationKeyOf(message);
      conversationOf.set(key, conversation);
      const half = !inInbox.has(key) && copies.some(row => isArchived(row.id)) ? archived : members;
      const list = half.get(conversation);
      if (list) list.push(message);
      else half.set(conversation, [message]);
    });

    const build = (half: Map<string, ConversationMessage[]>, before: ReadonlyMap<string, Conversation>) => {
      const built = new Map<string, Conversation>();
      half.forEach((list, key) => {
        list.sort(byTime);
        const previous = before.get(key);
        built.set(key, previous && sameList(previous.messages, list) ? previous : buildConversation(key, list));
      });
      return built;
    };
    const byKey = build(members, index.byKey);
    const archivedByKey = build(archived, index.archivedByKey);
    const conversations = newestFirst(byKey);
    messages = nextMessages;
    if (!sameList(conversations, index.conversations) || !sameEntries(archivedByKey, index.archivedByKey)) {
      index = { conversations, byKey, archivedByKey, conversationOf };
    }
    return index;
  };

  return { update };
}

/** Conversations with someone whose name contains `query` (case and spaces around it ignored). */
export function filterConversations(conversations: Conversation[], query: string, ownLabel = ""): Conversation[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return conversations;
  return conversations.filter(({ participants }) =>
    (participants.length ? participants : [ownLabel]).some(name => name.toLowerCase().includes(wanted))
  );
}
