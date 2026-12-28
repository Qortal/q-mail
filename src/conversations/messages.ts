/**
 * One sent mail is one message, however many copies it was published as.
 *
 * Q-Mail publishes a copy per recipient (To, each Cc, each Bcc). The copies
 * differ in the recipient part of the identifier and share the publisher and
 * the send id after the last `_mail_`, so those two are the message's key.
 * A reply references the copy its writer received, which others don't have:
 * links between messages must use this key too, never the whole identifier.
 *
 * Pure: rows are what the mailbox searches return, bodies are what the app
 * decrypted. Until a body is there, only the publisher, the date and the
 * recipient part of the identifier are known.
 */
import { parseSentRecipientFromIdentifier } from "../pages/Mail/mailIdentifier";
import { conversationKey, normalizeName, uniqueNames } from "./participants";

export interface MailRow {
  id: string;
  user: string;
  createdAt?: number | string;
  [field: string]: unknown;
}

export type BodyStatus = "loading" | "retrying" | "loaded" | "deleted" | "unableToDecrypt" | "unavailable" | "failed";
/** Its text isn't here yet, but may still come. */
export const isWaitingStatus = (status: BodyStatus | null | undefined): boolean => !status || status === "loading" || status === "retrying";

export interface BodyEntry {
  status: BodyStatus;
  /** The decrypted mail, when loaded. */
  message?: any;
}

export interface ConversationMessage {
  key: string;
  publisher: string;
  /** Published by one of the user's names. */
  mine: boolean;
  createdAt: number;
  /** The rows of this mail the user has, oldest first; the first one is read. */
  copies: MailRow[];
  /** The identifiers of the copies that are in the inbox: what read marks and archiving use. */
  inboxIds: string[];
  /** Everyone else on it, To before Cc. Never a Bcc name once the body is known. */
  participants: string[];
  /** False while it is only guessed who is on it: some of its copies may be Bcc. */
  resolved: boolean;
  /**
   * The user's name that is on it for all to see, and the copy that name got:
   * what a reply to everyone is written from and links to. A Bcc'd name, or
   * its copy (the identifier holds the name), would give the Bcc away.
   */
  addressedTo: { name: string; row: MailRow } | null;
  body: any | null;
  status: BodyStatus | null;
  /** The message it replies to, from its history references. */
  parentKey: string | null;
}

const SEND_ID = /_mail_([^_]+)$/;

/** Publisher + send id: the same for every copy of one mail. */
export function messageKey(publisher: unknown, identifier: unknown): string {
  const id = typeof identifier === "string" ? identifier : "";
  return `${normalizeName(publisher)}|${id.match(SEND_ID)?.[1] || id}`;
}

/** Publisher + identifier: one copy. Two publishers can use the same identifier. */
export const copyKey = (publisher: unknown, identifier: unknown): string => `${normalizeName(publisher)}|${String(identifier || "")}`;

export const rowTime = (row: MailRow): number => {
  const at = Number(row.createdAt);
  return Number.isFinite(at) && at > 0 ? at : 0;
};

/**
 * The replied-to message: the last usable entry of `threadV2` (every version
 * appends it last). Entries are `{ reference }`, and before 4.0 also an
 * embedded copy in `data`, which stands in for a missing reference.
 */
export function parentKeyOf(body: any): string | null {
  const history: any[] = Array.isArray(body?.generalData?.threadV2) ? body.generalData.threadV2 : [];
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const entry = history[index];
    if (!entry || entry.data?.markedAsReadLocally) continue;
    const name = entry.reference?.name || entry.data?.user;
    const identifier = entry.reference?.identifier || entry.data?.id;
    if (typeof name === "string" && name && typeof identifier === "string" && identifier) return messageKey(name, identifier);
  }
  return null;
}

/** The registered name behind an identifier's first 20 characters and address suffix, when known. */
export type RecipientNameLookup = (prefix: string, suffix: string) => string | null | undefined;

const recipientOf = (row: MailRow, nameOf?: RecipientNameLookup): string => {
  const { recipientName, recipientAddress } = parseSentRecipientFromIdentifier(row.id);
  if (!recipientName) return "";
  return (recipientAddress && nameOf?.(recipientName, recipientAddress)) || recipientName;
};

/** Identifiers keep the first 20 characters of a name: from there on it may be cut. */
export const CUT_NAME_LENGTH = 20;

/** False when only the start of a long name is known: somebody else may be registered under just that. */
const isRecipientCertain = (row: MailRow, nameOf?: RecipientNameLookup): boolean => {
  const { recipientName, recipientAddress } = parseSentRecipientFromIdentifier(row.id);
  if (!recipientName) return false;
  return recipientName.length < CUT_NAME_LENGTH || Boolean(recipientAddress && nameOf?.(recipientName, recipientAddress));
};

const isCopyFor = (row: MailRow, name: string): boolean =>
  normalizeName(parseSentRecipientFromIdentifier(row.id).recipientName) === normalizeName(name.slice(0, CUT_NAME_LENGTH));

/** The own name in To or Cc whose copy is here; the one the open copy was sent to first. */
function addressedOwnName(body: any, listed: unknown[], copies: MailRow[], ownNames: ReadonlySet<string>): ConversationMessage["addressedTo"] {
  const mine = listed.filter((name): name is string => typeof name === "string" && ownNames.has(normalizeName(name)));
  const opened = mine.find(name => normalizeName(name) === normalizeName(body.recipient));
  for (const name of opened ? [opened, ...mine] : mine) {
    const row = copies.find(copy => isCopyFor(copy, name));
    if (row) return { name, row };
  }
  // No recipient to go by: the list is all there is.
  return mine.length && !body.recipient ? { name: mine[0], row: copies[0] } : null;
}

/** Mail sent to an alias inbox: it belongs to the alias, not to a person. */
export const isAliasCopy = (row: MailRow): boolean => !parseSentRecipientFromIdentifier(row.id).recipientAddress;

interface MessageInput {
  key: string;
  copies: MailRow[];
  inboxIds: string[];
  entry: BodyEntry | undefined;
  ownNames: ReadonlySet<string>;
  nameOf?: RecipientNameLookup;
}

/** Everyone else on a mail, and whether that is certain. */
export function participantsOf(input: Pick<MessageInput, "copies" | "entry" | "ownNames" | "nameOf">): {
  participants: string[];
  resolved: boolean;
  addressedTo: ConversationMessage["addressedTo"];
} {
  const { copies, entry, ownNames, nameOf } = input;
  const publisher = copies[0].user;
  const mine = ownNames.has(normalizeName(publisher));
  const body = entry?.status === "loaded" ? entry.message : null;
  // `to` and `cc` are lists in Q-Mail 4 mail. Older mail has neither, and an
  // opened copy of it can carry a plain-text `to` the app added itself.
  const listed: unknown[] | null = Array.isArray(body?.to) ? [...body.to, ...(Array.isArray(body.cc) ? body.cc : [])] : null;
  if (mine) {
    if (listed) return { participants: uniqueNames(listed, ownNames), resolved: true, addressedTo: null };
    const certain = isRecipientCertain(copies[0], nameOf);
    if (body) {
      // Before `to` lists, each Bcc copy carried its own recipient. The To
      // copy was published first.
      const only = copies.length === 1;
      const first = only || rowTime(copies[0]) < rowTime(copies[1]);
      const person = (only || body.id === copies[0].id) && body.recipient;
      return { participants: uniqueNames([person || recipientOf(copies[0], nameOf)], ownNames), resolved: first && (Boolean(person) || certain), addressedTo: null };
    }
    return { participants: uniqueNames(copies.map(row => recipientOf(row, nameOf)), ownNames), resolved: copies.length === 1 && certain, addressedTo: null };
  }
  // A Bcc copy names the others in `to` and `cc` but not the user. It is
  // between the sender and the user: answering everyone would give that away.
  const addressedTo = listed && addressedOwnName(body, listed, copies, ownNames);
  if (listed && addressedTo) return { participants: uniqueNames([publisher, ...listed], ownNames), resolved: true, addressedTo };
  return { participants: [publisher], resolved: true, addressedTo: null };
}

export function buildMessage(input: MessageInput): ConversationMessage {
  const { key, copies, inboxIds, entry, ownNames } = input;
  const body = entry?.status === "loaded" ? entry.message : null;
  return {
    key,
    publisher: copies[0].user,
    mine: ownNames.has(normalizeName(copies[0].user)),
    createdAt: rowTime(copies[0]),
    copies,
    inboxIds,
    ...participantsOf(input),
    body,
    status: entry?.status ?? null,
    parentKey: body ? parentKeyOf(body) : null,
  };
}

/** The conversation a message belongs to (its participants never include the user). */
export const conversationKeyOf = (message: ConversationMessage): string => conversationKey(message.participants);

/** Oldest first; equal times keep a fixed order. */
export const byTime = (a: ConversationMessage, b: ConversationMessage): number =>
  a.createdAt - b.createdAt || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
