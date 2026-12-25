/**
 * The published mailbox state: service DOCUMENT_PRIVATE, identifier
 * `qmail_state_v1`, encrypted to the owner (https://github.com/SJQortal/Q-Apps-Plus/blob/main/docs/apps/Q-Mail%2B.md → Data
 * contract §10). The shape the original Q-Mail reads is binding:
 *
 *   { version: 1, updatedAt, ownerAddress, names: [...],
 *     messages: { "<id>": { read?: true, subject?: string, updatedAt?: number } } }
 *
 * Q-Mail 4 adds two top-level keys, which Q-Mail 3 ignores (it only
 * reads `messages`): the map `archived: { "<id>": { at } }` and the object
 * `settings: { uiTheme, textSize, watchedAliases, aliasReplyLinks, footer? }`.
 * Per-entry extras are not allowed: the original's normaliser drops them on
 * load.
 */
import {
  normalizeArchivedMap,
  withPublishedArchived,
  type ArchivedMap,
} from "./archiveState";
import { isUiThemeId, type UiThemeId } from "../hub-theme/tokens";
import {
  isMailFooterEmpty,
  normalizeMailFooter,
  type MailFooterSettings,
} from "./mailFooter";

export const MAIL_STATE_DOCUMENT_SERVICE = "DOCUMENT_PRIVATE";
export const MAIL_STATE_DOCUMENT_IDENTIFIER = "qmail_state_v1";

export interface QMailPublishedStateEntry {
  read?: boolean;
  updatedAt?: number;
  subject?: string;
}

export type MailStateTextSize = "small" | "medium" | "large";
const TEXT_SIZES: readonly MailStateTextSize[] = ["small", "medium", "large"];

/**
 * Additive (since Q-Mail 4): the device's appearance and alias lists at publish
 * time. Appearance is only ever applied on request (Settings → Sync →
 * Restore); the alias lists are unioned into the local ones on load; the
 * footer is applied on load only when the device has none.
 */
export interface QMailPublishedSettings {
  uiTheme?: UiThemeId;
  textSize?: MailStateTextSize;
  watchedAliases: string[];
  aliasReplyLinks: Record<string, string>;
  /** The mail footer (`qmail_footer_<address>`); omitted when there is no text. */
  footer?: MailFooterSettings;
}

export interface QMailPublishedStateDocument {
  version: number;
  updatedAt: number;
  ownerAddress: string;
  names: string[];
  messages: Record<string, QMailPublishedStateEntry>;
  /** Additive (since Q-Mail 4). */
  archived?: ArchivedMap;
  /** Additive (since Q-Mail 4). */
  settings?: QMailPublishedSettings;
}

/** Trimmed, non-empty, deduped case-insensitively; the first spelling wins. */
export const normalizeWatchedAliases = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const aliases: string[] = [];
  value.forEach(item => {
    const alias = typeof item === "string" ? item.trim() : "";
    const key = alias.toLowerCase();
    if (!alias || seen.has(key)) return;
    seen.add(key);
    aliases.push(alias);
  });
  return aliases;
};

/** Lower-cased alias → trimmed reply alias; empty keys and values dropped. */
export const normalizeAliasReplyLinks = (
  value: unknown
): Record<string, string> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const links: Record<string, string> = {};
  Object.entries(value as Record<string, unknown>).forEach(
    ([alias, replyAlias]) => {
      const key = typeof alias === "string" ? alias.trim().toLowerCase() : "";
      const reply = typeof replyAlias === "string" ? replyAlias.trim() : "";
      if (!key || !reply) return;
      links[key] = reply;
    }
  );
  return links;
};

/**
 * Accepts any value and keeps only what Q-Mail 4 writes: a known theme id, one
 * of the three text sizes, the two alias lists and a footer with text. Returns null when the
 * value is not an object (a document from the original app has no settings).
 */
export const normalizePublishedSettings = (
  value: unknown
): QMailPublishedSettings | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const settings: QMailPublishedSettings = {
    watchedAliases: normalizeWatchedAliases(raw.watchedAliases),
    aliasReplyLinks: normalizeAliasReplyLinks(raw.aliasReplyLinks),
  };
  if (isUiThemeId(raw.uiTheme)) settings.uiTheme = raw.uiTheme;
  if (
    typeof raw.textSize === "string" &&
    (TEXT_SIZES as readonly string[]).includes(raw.textSize)
  ) {
    settings.textSize = raw.textSize as MailStateTextSize;
  }
  const footer = normalizeMailFooter(raw.footer);
  if (footer && !isMailFooterEmpty(footer)) settings.footer = footer;
  return settings;
};

/**
 * What was removed on this device this session, lower-cased: aliases, and for
 * each alias the reply links that were cleared or replaced. Another reply link
 * set on another device is still accepted.
 */
export interface RemovedAliases {
  aliases: Set<string>;
  links: Map<string, Set<string>>;
}

/** Notes that `alias` no longer has the reply link `previous`, and has `next` (if any) instead. */
export const noteReplyLinkChange = (
  removed: RemovedAliases,
  alias: string,
  previous: string | undefined,
  next?: string
): void => {
  const values = removed.links.get(alias) || new Set<string>();
  if (previous) values.add(previous.toLowerCase());
  if (next) values.delete(next.toLowerCase());
  removed.links.set(alias, values);
};

/**
 * Union of watched aliases: the local list first and its spellings kept. An
 * alias in `known` (the list last in sync) that the device no longer has was
 * removed here, so it is not added back; nor is one in `removed`, which still
 * holds after the removal was published and `known` no longer has the alias.
 */
export const mergeWatchedAliases = (
  local: string[],
  published: string[],
  known: string[] = [],
  removed?: RemovedAliases
): string[] => {
  const knownKeys = new Set(normalizeWatchedAliases(known).map(alias => alias.toLowerCase()));
  const added = normalizeWatchedAliases(published).filter(
    alias =>
      !knownKeys.has(alias.toLowerCase()) &&
      !removed?.aliases.has(alias.toLowerCase())
  );
  const merged = normalizeWatchedAliases([...local, ...added]);
  const localNormalized = normalizeWatchedAliases(local);
  if (merged.length === localNormalized.length) return local;
  return merged;
};

/**
 * Union of reply links: a link the device already has wins over the document's,
 * unless it is still the one in `known` (the links last in sync). A link in
 * `known` that the device no longer has was removed here and stays removed, as
 * does one in `removed` or of an alias in it.
 */
export const mergeAliasReplyLinks = (
  local: Record<string, string>,
  published: Record<string, string>,
  known: Record<string, string> = {},
  removed?: RemovedAliases
): Record<string, string> => {
  const merged = normalizeAliasReplyLinks(local);
  const knownNormalized = normalizeAliasReplyLinks(known);
  let changed = false;
  Object.entries(normalizeAliasReplyLinks(published)).forEach(
    ([alias, replyAlias]) => {
      if (merged[alias] === replyAlias) return;
      if (removed?.links.get(alias)?.has(replyAlias.toLowerCase()) || removed?.aliases.has(alias)) return;
      if (merged[alias] !== knownNormalized[alias]) return;
      merged[alias] = replyAlias;
      changed = true;
    }
  );
  return changed ? merged : local;
};

export const normalizePublishedStateEntry = (
  entry: QMailPublishedStateEntry | null | undefined
): QMailPublishedStateEntry => {
  const read = Boolean(entry?.read);
  const subject =
    typeof entry?.subject === "string" ? entry.subject.trim() : "";
  const updatedAt = Number(entry?.updatedAt || 0);
  const normalized: QMailPublishedStateEntry = {};
  if (read) normalized.read = true;
  if (subject) normalized.subject = subject;
  if (Number.isFinite(updatedAt) && updatedAt > 0) {
    normalized.updatedAt = updatedAt;
  }
  return normalized;
};

/** Merge rule: `read` OR, newer subject wins, max `updatedAt`. */
export const mergePublishedStateEntries = (
  base: QMailPublishedStateEntry | null | undefined,
  incoming: QMailPublishedStateEntry | null | undefined
): QMailPublishedStateEntry => {
  const normalizedBase = normalizePublishedStateEntry(base);
  const normalizedIncoming = normalizePublishedStateEntry(incoming);
  return {
    read: Boolean(normalizedBase.read || normalizedIncoming.read) || undefined,
    subject: normalizedIncoming.subject || normalizedBase.subject || undefined,
    updatedAt:
      Math.max(
        Number(normalizedBase.updatedAt || 0),
        Number(normalizedIncoming.updatedAt || 0)
      ) || undefined,
  };
};

export const arePublishedStateEntriesEqual = (
  a: QMailPublishedStateEntry | null | undefined,
  b: QMailPublishedStateEntry | null | undefined
): boolean => {
  const normalizedA = normalizePublishedStateEntry(a);
  const normalizedB = normalizePublishedStateEntry(b);
  return (
    Boolean(normalizedA.read) === Boolean(normalizedB.read) &&
    (normalizedA.subject || "") === (normalizedB.subject || "")
  );
};

/**
 * True when the published entry already carries everything the local one
 * says. The document cannot express "unread" (read is OR-merged), so a local
 * unread over a published read counts as published; a local read, or a
 * subject the document lacks, does not.
 */
export const isLocalEntryPublished = (
  local: QMailPublishedStateEntry | null | undefined,
  published: QMailPublishedStateEntry | null | undefined
): boolean => {
  const l = normalizePublishedStateEntry(local);
  const p = normalizePublishedStateEntry(published);
  return (!l.read || Boolean(p.read)) && (!l.subject || l.subject === (p.subject || ""));
};

export interface BuildPublishedStateInput {
  ownerAddress: string;
  names: string[];
  /** What was last loaded or published (the base of the merge). */
  publishedEntries: Record<string, QMailPublishedStateEntry>;
  /** What this device knows (read flags from the store, subjects from decrypted mail). */
  localEntries: Record<string, QMailPublishedStateEntry>;
  archived: ArchivedMap;
  /** This device's appearance and alias lists; omitted → no `settings` key. */
  settings?: QMailPublishedSettings;
  now?: number;
}

/** The exact document to publish, plus the merged entries to remember as "published". */
export const buildPublishedMailStateDocument = ({
  ownerAddress,
  names,
  publishedEntries,
  localEntries,
  archived,
  settings,
  now = Date.now(),
}: BuildPublishedStateInput): {
  document: QMailPublishedStateDocument;
  mergedEntries: Record<string, QMailPublishedStateEntry>;
} => {
  const mergedEntries: Record<string, QMailPublishedStateEntry> = {
    ...publishedEntries,
  };
  Object.entries(localEntries).forEach(([identifier, entry]) => {
    mergedEntries[identifier] = mergePublishedStateEntries(
      mergedEntries[identifier],
      { ...entry, updatedAt: now }
    );
  });
  const document: QMailPublishedStateDocument = {
    version: 1,
    updatedAt: now,
    ownerAddress,
    names,
    messages: mergedEntries,
    archived: { ...archived },
  };
  if (settings) {
    const normalizedSettings = normalizePublishedSettings(settings);
    if (normalizedSettings) document.settings = normalizedSettings;
  }
  return { document, mergedEntries };
};

export interface ParsedPublishedState {
  messages: Record<string, QMailPublishedStateEntry>;
  archived: ArchivedMap;
  /** null for a document without the additive `settings` object. */
  settings: QMailPublishedSettings | null;
}

/**
 * Read a decoded document. Only `messages`, `archived` and `settings` are
 * used; an entry survives when it has a truthy `read` or a non-empty subject
 * (as the original app does). Returns null when nothing usable is there.
 */
export const parsePublishedMailStateDocument = (
  decoded: unknown
): ParsedPublishedState | null => {
  if (!decoded || typeof decoded !== "object") return null;
  const doc = decoded as Record<string, unknown>;
  const archived = normalizeArchivedMap(doc.archived);
  const settings = normalizePublishedSettings(doc.settings);
  const maybeMessages = doc.messages;
  if (!maybeMessages || typeof maybeMessages !== "object") {
    return Object.keys(archived).length || settings
      ? { messages: {}, archived, settings }
      : null;
  }
  const messages: Record<string, QMailPublishedStateEntry> = {};
  Object.entries(maybeMessages as Record<string, unknown>).forEach(
    ([identifier, entry]) => {
      if (!identifier || typeof entry !== "object" || !entry) return;
      const normalizedEntry = normalizePublishedStateEntry(
        entry as QMailPublishedStateEntry
      );
      if (!normalizedEntry.read && !normalizedEntry.subject) return;
      messages[identifier] = normalizedEntry;
    }
  );
  return { messages, archived, settings };
};

export interface PublishBaseInput {
  /** What was loaded or published this session (empty when nothing was). */
  publishedEntries: Record<string, QMailPublishedStateEntry>;
  archived: ArchivedMap;
  /** Mail moved back to the inbox on this device (archiveState.ts). */
  unarchived?: ArchivedMap;
  watchedAliases: string[];
  aliasReplyLinks: Record<string, string>;
  /** The settings last loaded or published this session: what differs from them was changed here. */
  knownSettings?: QMailPublishedSettings | null;
  /** Aliases and reply links removed on this device this session. */
  removedAliases?: RemovedAliases;
}

/**
 * Fold the document already on QDN into the base of a publish, so a device
 * that never loaded it, or loaded an older one, cannot wipe what other devices
 * published. Messages are merged per id, archived ids and alias lists are
 * unioned, and what was changed on this device wins. `remote` null means there
 * is nothing to merge.
 */
export const mergeRemoteStateIntoPublishBase = (
  base: PublishBaseInput,
  remote: ParsedPublishedState | null
): PublishBaseInput => {
  if (!remote) return base;
  const publishedEntries: Record<string, QMailPublishedStateEntry> = {
    ...remote.messages,
  };
  Object.entries(base.publishedEntries).forEach(([identifier, entry]) => {
    publishedEntries[identifier] = mergePublishedStateEntries(
      publishedEntries[identifier],
      entry
    );
  });
  return {
    ...base,
    publishedEntries,
    archived: withPublishedArchived(
      base.archived,
      remote.archived,
      base.unarchived
    ),
    watchedAliases: mergeWatchedAliases(
      base.watchedAliases,
      remote.settings?.watchedAliases || [],
      base.knownSettings?.watchedAliases,
      base.removedAliases
    ),
    aliasReplyLinks: mergeAliasReplyLinks(
      base.aliasReplyLinks,
      remote.settings?.aliasReplyLinks || {},
      base.knownSettings?.aliasReplyLinks,
      base.removedAliases
    ),
  };
};
