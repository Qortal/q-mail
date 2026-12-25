/** Who a conversation is with: names compared without case, the user's own names left out. Pure. */

export const normalizeName = (name: unknown): string => (typeof name === "string" ? name.trim().toLowerCase() : "");

/** Names once each, first spelling kept, without empty ones and without `exclude` (normalised names). */
export function uniqueNames(names: unknown[], exclude: ReadonlySet<string> = new Set()): string[] {
  const seen = new Map<string, string>();
  names.forEach(name => {
    const key = normalizeName(name);
    if (!key || exclude.has(key) || seen.has(key)) return;
    seen.set(key, (name as string).trim());
  });
  return Array.from(seen.values());
}

/** The key of mail that only went between the user's own names. */
export const SELF_CONVERSATION_KEY = "[]";

/**
 * The sorted set of participants without the user. JSON, because names may
 * contain any separator (commas, "|", spaces).
 */
export function conversationKey(participants: unknown[], ownNames: ReadonlySet<string> = new Set()): string {
  return JSON.stringify(uniqueNames(participants, ownNames).map(normalizeName).sort());
}

/** "Alice", "Alice, Bob", "Alice, Bob +2". */
export function conversationLabel(names: string[], shown = 2): string {
  const rest = names.length - shown;
  return rest > 0 ? `${names.slice(0, shown).join(", ")} +${rest}` : names.join(", ");
}
