/**
 * What the conversation list and the open conversation both read: the index
 * (built by ConversationSync), how loading the sent mail went, and mail sent
 * during this session, which shows at once instead of after the next search.
 */
import { useSyncExternalStore } from "react";
import { EMPTY_INDEX, type ConversationIndex } from "../../../conversations/conversationIndex";
import type { MailRow } from "../../../conversations/messages";
import { MAIL_SERVICE_TYPE } from "../../../constants/mail";
import { base64ToUint8Array, uint8ArrayToObject } from "../../../utils/toBase64";
import { isSentMailIdentifier } from "../mailIdentifier";
import type { UndoToast } from "../../../components/common/UndoSnackbar";
import { resetBodies, seedBody } from "./bodyStore";
import type { TopicMove } from "./moves";

export interface ConversationState {
  index: ConversationIndex;
  /** False until the first index is built. */
  ready: boolean;
  sentStatus: "loading" | "ready" | "error";
  /** Newest first. */
  sentNow: MailRow[];
  /** Bumped by "Retry" on sent mail that did not load. */
  sentAttempt: number;
  /** Topics going to the archive or back, until all their mail is known (moves.tsx). */
  moves: ReadonlyMap<string, TopicMove>;
  toast: UndoToast | null;
}

const INITIAL: ConversationState = { index: EMPTY_INDEX, ready: false, sentStatus: "loading", sentNow: [], sentAttempt: 0, moves: new Map(), toast: null };
let state = INITIAL;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const getConversationState = (): ConversationState => state;

export function setConversationState(patch: Partial<ConversationState>): void {
  if ((Object.keys(patch) as Array<keyof ConversationState>).every(key => state[key] === patch[key])) return;
  state = { ...state, ...patch };
  listeners.forEach(listener => listener());
}

export const useConversationState = (): ConversationState => useSyncExternalStore(subscribe, getConversationState, getConversationState);

let account = "";
/** Another account signed in: nothing of the one before may show. */
export function switchAccount(address: string): void {
  if (account === address) return;
  const first = !account;
  account = address;
  if (first) return;
  resetBodies();
  setConversationState(INITIAL);
}

/** Tests only. */
export function resetConversations(): void {
  account = "";
  resetBodies();
  setConversationState(INITIAL);
}

/**
 * The mail of a publish request that went through (the composer's own
 * PUBLISH_MULTIPLE_QDN_RESOURCES), as rows and bodies. The request holds the
 * plain JSON; Hub encrypts it. Attachments and group posts are skipped.
 */
export function recordSentMail(request: any): void {
  const resources: any[] = Array.isArray(request?.resources) ? request.resources : [];
  const rows: MailRow[] = [];
  resources.forEach(resource => {
    if (resource?.service !== MAIL_SERVICE_TYPE || typeof resource.identifier !== "string" || !isSentMailIdentifier(resource.identifier)) return;
    try {
      const body = uint8ArrayToObject(base64ToUint8Array(resource.data64));
      const row: MailRow = { id: resource.identifier, user: resource.name, createdAt: body.createdAt };
      rows.push(row);
      seedBody(row, { ...body, id: row.id, user: row.user, isValid: true });
    } catch {
      // It arrives with the next look at the sent mail.
    }
  });
  if (rows.length) setConversationState({ sentNow: [...rows, ...state.sentNow] });
}
