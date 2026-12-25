/**
 * Settings → Mail → "Conversation view (beta)": whether the Inbox shows as
 * conversations per person instead of a list of mail.
 *
 * Local to this device, per account: `qmail_conversation_view_<address>` =
 * "true" while on; the key is removed when it is off (the default). Nothing
 * is published, and the mail itself is the same in both views.
 */
import { useCallback, useSyncExternalStore } from "react";

export const CONVERSATION_VIEW_STORAGE_PREFIX = "qmail_conversation_view_";
/** Fired on window when the setting changes, so an open mailbox follows at once. */
export const CONVERSATION_VIEW_CHANGED_EVENT = "qmail-conversation-view-changed";

export const conversationViewStorageKey = (address?: string | null): string => {
  const normalized = typeof address === "string" ? address.trim() : "";
  return normalized ? `${CONVERSATION_VIEW_STORAGE_PREFIX}${normalized}` : "";
};

// The choices of this session where storage is blocked (a private window,
// blocked site data): without it the switch would read back the default.
const sessionChoices = new Map<string, boolean>();

/** Tests only: forget this session's choices. */
export const resetConversationViewSession = (): void => sessionChoices.clear();

/** False (the default) unless this account turned the view on, on this device. */
export const readConversationView = (address?: string | null): boolean => {
  const key = conversationViewStorageKey(address);
  if (!key) return false;
  const chosen = sessionChoices.get(key);
  if (chosen !== undefined) return chosen;
  try {
    return localStorage.getItem(key) === "true";
  } catch {
    return false;
  }
};

export const writeConversationView = (address: string | null | undefined, on: boolean): void => {
  const key = conversationViewStorageKey(address);
  if (!key) return;
  try {
    if (on) localStorage.setItem(key, "true");
    else localStorage.removeItem(key);
    sessionChoices.delete(key);
  } catch {
    // Storage blocked: the choice lasts for this session only.
    sessionChoices.set(key, on);
  }
  window.dispatchEvent(new CustomEvent(CONVERSATION_VIEW_CHANGED_EVENT));
};

const subscribe = (listener: () => void): (() => void) => {
  window.addEventListener(CONVERSATION_VIEW_CHANGED_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CONVERSATION_VIEW_CHANGED_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
};

/** The setting for this account, following changes from Settings and other tabs. */
export function useConversationView(address?: string | null): boolean {
  const read = useCallback(() => readConversationView(address), [address]);
  return useSyncExternalStore(subscribe, read, () => false);
}
