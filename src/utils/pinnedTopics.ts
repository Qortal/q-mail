/**
 * The topics pinned in the conversation view, on this device and per account:
 * `qmail_pinned_topics_<address>` = a list of pins, the last one pinned first
 * (src/conversations/pins.ts). The key is removed with the last pin. Nothing
 * is published.
 */
import { useCallback, useSyncExternalStore } from "react";
import type { TopicPin } from "../conversations/pins";

export const PINNED_TOPICS_STORAGE_PREFIX = "qmail_pinned_topics_";
const CHANGED_EVENT = "qmail-pinned-topics-changed";
const NONE: TopicPin[] = [];

const storageKey = (address?: string | null): string => {
  const normalized = typeof address === "string" ? address.trim() : "";
  return normalized ? `${PINNED_TOPICS_STORAGE_PREFIX}${normalized}` : "";
};

// The pins of this session where storage is blocked.
const sessionPins = new Map<string, TopicPin[]>();
// The same text gives the same list, as useSyncExternalStore needs.
let parsed: { raw: string; pins: TopicPin[] } = { raw: "", pins: NONE };

/** Tests only. */
export const resetPinnedTopicsSession = (): void => sessionPins.clear();

function parse(raw: string | null): TopicPin[] {
  if (!raw) return NONE;
  if (parsed.raw === raw) return parsed.pins;
  let pins = NONE;
  try {
    const value: unknown = JSON.parse(raw);
    if (Array.isArray(value)) {
      pins = value
        .map(pin => (Array.isArray(pin) ? pin.filter((key): key is string => typeof key === "string" && Boolean(key)) : []))
        .filter(pin => pin.length);
    }
  } catch {
    // Not ours to read: as if there were none.
  }
  parsed = { raw, pins };
  return pins;
}

export function readPinnedTopics(address?: string | null): TopicPin[] {
  const key = storageKey(address);
  if (!key) return NONE;
  const session = sessionPins.get(key);
  if (session) return session;
  try {
    return parse(localStorage.getItem(key));
  } catch {
    return NONE;
  }
}

export function writePinnedTopics(address: string | null | undefined, pins: TopicPin[]): void {
  const key = storageKey(address);
  if (!key) return;
  try {
    if (pins.length) localStorage.setItem(key, JSON.stringify(pins));
    else localStorage.removeItem(key);
    sessionPins.delete(key);
  } catch {
    // Storage blocked or full: they last for this session only.
    sessionPins.set(key, pins);
  }
  window.dispatchEvent(new CustomEvent(CHANGED_EVENT));
}

const subscribe = (listener: () => void): (() => void) => {
  window.addEventListener(CHANGED_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGED_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
};

/** The pins of this account, following changes here and in other tabs. */
export function usePinnedTopics(address?: string | null): TopicPin[] {
  const read = useCallback(() => readPinnedTopics(address), [address]);
  return useSyncExternalStore(subscribe, read, () => NONE);
}
