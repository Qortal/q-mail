/**
 * Alias scan (N9): finds aliases other people addressed mail to, by reading
 * the network's `qortal_qmail_` MAIL_PRIVATE index newest first and trying to
 * decrypt alias-mail candidates (identifiers with no address suffix, not to
 * an owned name).
 *
 * The original walked the whole index on every run (200 per page, to the
 * end) and fetched + decrypted every candidate after its checkpoint. This one
 * is paged and capped:
 *
 * - 50 resources per page, at most `maxPages` pages per run (10 = 500);
 *   "Scan more" runs again and continues where the last run stopped;
 * - pages go through `searchResources` with a session TTL, so re-running in
 *   the same session does not refetch a page;
 * - the checkpoint (localStorage, per address) keeps the stretches of the
 *   index already walked as created-time intervals with their resource
 *   counts. A run walks the gap above the newest interval (new mail), jumps
 *   over each interval by its count, then walks the next gap, and so on down
 *   to the end of the index. A finished scan is one interval and a later run
 *   costs one page;
 * - every candidate fetched + decrypted is remembered per address (capped),
 *   so nothing is fetched twice even when intervals are dropped or shift;
 * - a candidate whose data the node did not have goes on a retry list
 *   instead (localStorage, per address, capped), and each run tries some of
 *   those again after the walk;
 * - aliases found are handed over before the checkpoint that marks their mail
 *   as checked, so closing the app during a run loses none.
 *
 * Only localStorage changes; nothing is published (data contract §16).
 */
import { MAIL_SERVICE_TYPE } from "../../constants/mail";
import { base64ToUint8Array, uint8ArrayToObject } from "../../utils/toBase64";
import { parseSentRecipientFromIdentifier } from "./mailIdentifier";

export const ALIAS_SCAN_PAGE_SIZE = 50;
export const ALIAS_SCAN_MAX_PAGES = 10;
/** Session cache for scan pages: long enough that "Scan more" and re-runs reuse them. */
export const ALIAS_SCAN_SEARCH_TTL_MS = 15 * 60_000;
export const ALIAS_SCAN_SEEN_LIMIT = 3000;
export const ALIAS_SCAN_MAX_INTERVALS = 8;
export const ALIAS_SCAN_RETRY_LIMIT = 500;
/** Retries per run: a fetch the node can't answer may block for a while. */
export const ALIAS_SCAN_RETRIES_PER_RUN = 25;

/** A stretch of the newest-first index already walked: created times `hi` ≥ `lo`, `count` resources (−1 = unknown). */
export interface AliasScanInterval {
  hi: number;
  lo: number;
  count: number;
}

export interface AliasScanCheckpoint {
  /** Newest created time walked (kept for the "Last checkpoint" line and older builds). */
  lastProcessedTimestamp: number;
  lastProcessedIdentifier: string;
  updatedAt: number;
  /** Walked stretches, newest first, disjoint. */
  intervals: AliasScanInterval[];
  /** True when the last interval reaches the end of the index. */
  complete: boolean;
}

export const EMPTY_ALIAS_SCAN_CHECKPOINT: AliasScanCheckpoint = {
  lastProcessedTimestamp: 0,
  lastProcessedIdentifier: "",
  updatedAt: 0,
  intervals: [],
  complete: false,
};

export const getAliasScanCheckpointStorageKey = (address: string): string =>
  `qmail_alias_scan_checkpoint_${address}`;

export const getAliasScanSeenStorageKey = (address: string): string =>
  `qmail_alias_scan_seen_${address}`;

export const getAliasScanRetryStorageKey = (address: string): string =>
  `qmail_alias_scan_retry_${address}`;

const finiteNumber = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : NaN;
};

const sanitizeIntervals = (value: unknown): AliasScanInterval[] => {
  if (!Array.isArray(value)) return [];
  const intervals: AliasScanInterval[] = [];
  for (const item of value) {
    const hi = finiteNumber(item?.hi);
    const lo = finiteNumber(item?.lo);
    const count = finiteNumber(item?.count);
    if (!(hi >= 0) || !(lo >= 0) || lo > hi || !(count >= -1)) continue;
    const previous = intervals[intervals.length - 1];
    if (previous && hi >= previous.lo) continue;
    intervals.push({ hi, lo, count: Math.floor(count) });
  }
  return intervals;
};

/**
 * The stored checkpoint. A checkpoint written by the old full-walk scan (no
 * `intervals`) meant everything up to `lastProcessedTimestamp` was scanned,
 * so it reads as one finished interval from that time to the end.
 */
export const readAliasScanCheckpointFromStorage = (address: string): AliasScanCheckpoint | null => {
  try {
    const raw = localStorage.getItem(getAliasScanCheckpointStorageKey(address));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const lastProcessedTimestamp = finiteNumber(parsed?.lastProcessedTimestamp || 0);
    if (!(lastProcessedTimestamp >= 0)) return null;
    const lastProcessedIdentifier =
      typeof parsed?.lastProcessedIdentifier === "string" ? parsed.lastProcessedIdentifier : "";
    const updatedAt = finiteNumber(parsed?.updatedAt || 0);
    const base = {
      lastProcessedTimestamp,
      lastProcessedIdentifier,
      updatedAt: updatedAt >= 0 ? updatedAt : 0,
    };
    if (!Array.isArray(parsed?.intervals)) {
      return lastProcessedTimestamp > 0
        ? { ...base, intervals: [{ hi: lastProcessedTimestamp, lo: 0, count: -1 }], complete: true }
        : { ...base, intervals: [], complete: false };
    }
    const intervals = sanitizeIntervals(parsed.intervals);
    return { ...base, intervals, complete: Boolean(parsed.complete) && intervals.length > 0 };
  } catch {
    return null;
  }
};

export const writeAliasScanCheckpointToStorage = (
  address: string,
  checkpoint: AliasScanCheckpoint
): void => {
  try {
    localStorage.setItem(getAliasScanCheckpointStorageKey(address), JSON.stringify(checkpoint));
  } catch {
    // Ignore storage failures.
  }
};

export const readAliasScanSeenFromStorage = (address: string): string[] => {
  try {
    const raw = localStorage.getItem(getAliasScanSeenStorageKey(address));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
};

/** Keeps the newest `limit` keys (insertion order, oldest first). */
export const writeAliasScanSeenToStorage = (
  address: string,
  seen: Iterable<string>,
  limit = ALIAS_SCAN_SEEN_LIMIT
): void => {
  try {
    const list = Array.from(seen);
    localStorage.setItem(
      getAliasScanSeenStorageKey(address),
      JSON.stringify(list.slice(Math.max(0, list.length - limit)))
    );
  } catch {
    // Ignore storage failures.
  }
};

/** An alias mail the node had no data for yet. */
export interface AliasScanRetry {
  name: string;
  identifier: string;
}

export const readAliasScanRetryFromStorage = (address: string): AliasScanRetry[] => {
  try {
    const raw = localStorage.getItem(getAliasScanRetryStorageKey(address));
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(item => typeof item?.name === "string" && typeof item?.identifier === "string")
      .map(({ name, identifier }) => ({ name, identifier }));
  } catch {
    return [];
  }
};

export const writeAliasScanRetryToStorage = (address: string, retry: AliasScanRetry[]): void => {
  try {
    localStorage.setItem(getAliasScanRetryStorageKey(address), JSON.stringify(retry));
  } catch {
    // Ignore storage failures.
  }
};

/** The search params of one scan page: the original's query, 50 at a time. */
export const aliasScanSearchParams = (offset: number, limit = ALIAS_SCAN_PAGE_SIZE): URLSearchParams =>
  new URLSearchParams({
    mode: "ALL",
    service: MAIL_SERVICE_TYPE,
    query: "qortal_qmail_",
    limit: String(limit),
    includemetadata: "false",
    offset: String(offset),
    reverse: "true",
    excludeblocked: "true",
  });

/** Created time of a search row (the index is ordered by it), falling back to `updated`. */
export const aliasScanResourceTime = (resource: any): number => {
  const created = Number(resource?.created || 0);
  if (Number.isFinite(created) && created > 0) return created;
  const updated = Number(resource?.updated || 0);
  return Number.isFinite(updated) && updated > 0 ? updated : 0;
};

export interface AliasScanCandidate {
  name: string;
  identifier: string;
  /** The alias from the identifier. */
  recipientHint: string;
  key: string;
}

/** An alias-mail candidate, or null for direct mail, mail to or from an owned name, threads and junk. */
export const toAliasScanCandidate = (
  resource: any,
  ownedNames: Set<string>
): AliasScanCandidate | null => {
  const identifier = typeof resource?.identifier === "string" ? resource.identifier.trim() : "";
  const name = typeof resource?.name === "string" ? resource.name.trim() : "";
  if (!identifier || !name) return null;
  // The user's own sent mail names the recipient, not an alias of the user.
  if (ownedNames.has(name.toLowerCase())) return null;
  const { recipientName, recipientAddress } = parseSentRecipientFromIdentifier(identifier);
  // Mail with an address segment went to a registered name, not an alias.
  if (recipientAddress) return null;
  const alias = typeof recipientName === "string" ? recipientName.trim() : "";
  if (!alias || ownedNames.has(alias.toLowerCase())) return null;
  return { name, identifier, recipientHint: alias, key: `${name}|${identifier}` };
};

/**
 * FETCH_QDN_RESOURCE + DECRYPT_DATA for one candidate: the decoded body, or
 * null when it is not encrypted to this account. Throws when the fetch fails.
 */
export const inspectAliasScanCandidate = async (candidate: AliasScanCandidate): Promise<any | null> => {
  const encryptedData = await qortalRequest({
    action: "FETCH_QDN_RESOURCE",
    name: candidate.name,
    service: MAIL_SERVICE_TYPE,
    identifier: candidate.identifier,
    encoding: "base64",
  });
  try {
    const decryptRequestBody: any = {
      action: "DECRYPT_DATA",
      encryptedData,
    };
    const decryptedData = await qortalRequest(decryptRequestBody);
    return uint8ArrayToObject(base64ToUint8Array(decryptedData));
  } catch {
    return null;
  }
};

/**
 * Names a decrypted alias mail reveals: its `recipient` and `to`, else the
 * alias from the identifier; owned names never count. `body` null = the
 * decrypt failed, which reveals nothing.
 */
export const aliasNamesFromBody = (
  body: any,
  recipientHint: string,
  ownedNames: Set<string>
): Map<string, string> => {
  const names = new Map<string, string>();
  if (body === null || body === undefined) return names;
  const add = (value: unknown) => {
    if (typeof value !== "string") return;
    const trimmed = value.trim();
    const normalized = trimmed.toLowerCase();
    if (trimmed && !ownedNames.has(normalized)) names.set(normalized, trimmed);
  };
  add(body?.recipient);
  add(body?.to);
  if (names.size === 0) add(recipientHint);
  return names;
};

/** The Aliases page's scan button label. */
export const aliasScanButtonLabel = (
  state: { isRunning: boolean; isCancelRequested?: boolean; complete?: boolean },
  hasCheckpoint: boolean
): string => {
  if (state.isRunning) return state.isCancelRequested ? "Cancel requested" : "Cancel scan";
  if (!hasCheckpoint) return "Start alias scan";
  return state.complete ? "Check new mail" : "Scan more";
};

export interface AliasScanProgress {
  pagesFetched: number;
  maxPages: number;
  resourcesWalked: number;
  candidatesChecked: number;
  discovered: number;
  /** Mail of earlier runs still to be tried again in this run; 0 during the walk. */
  retriesLeft: number;
}

/** The status line of a running scan. */
export const aliasScanStatusText = (progress: AliasScanProgress): string =>
  progress.retriesLeft > 0
    ? `Trying ${progress.retriesLeft} ${
        progress.retriesLeft === 1 ? "message that was" : "messages that were"
      } not on your node`
    : `Page ${progress.pagesFetched} of ${progress.maxPages}: ${progress.resourcesWalked} resources read, ${progress.candidatesChecked} alias messages checked`;

export interface AliasScanPassOptions {
  checkpoint: AliasScanCheckpoint | null;
  seen: Iterable<string>;
  /** Mail earlier runs could not fetch, oldest try first. */
  retry?: AliasScanRetry[];
  ownedNames: Set<string>;
  /** Normalised aliases already saved; not reported again. */
  knownAliases?: Set<string>;
  search: (offset: number, limit: number) => Promise<any[]>;
  /** Resolves to the decoded body, or null when it can't be decrypted; throws when the data can't be fetched. */
  inspect: (candidate: AliasScanCandidate) => Promise<any | null>;
  isCancelled?: () => boolean;
  onProgress?: (progress: AliasScanProgress) => void;
  /** Called with newly found aliases, once each, before the checkpoint that marks their mail as checked. */
  onDiscovered?: (aliases: string[]) => void;
  /** Called after each page, after the walk and after each retry with what is safe to store. */
  onCheckpoint?: (checkpoint: AliasScanCheckpoint, seen: string[], retry: AliasScanRetry[]) => void;
  pageSize?: number;
  maxPages?: number;
  now?: () => number;
}

export interface AliasScanPassResult extends AliasScanProgress {
  checkpoint: AliasScanCheckpoint;
  seen: string[];
  /** Mail still to be tried again by a later run. */
  retry: AliasScanRetry[];
  /** Newly found aliases, normalised → display. */
  discoveredAliases: Map<string, string>;
  stoppedBy: "complete" | "cap" | "cancel";
}

/** One capped run of the alias scan. Never throws for a failed candidate; a failed search rejects. */
export async function runAliasScanPass(options: AliasScanPassOptions): Promise<AliasScanPassResult> {
  const pageSize = options.pageSize ?? ALIAS_SCAN_PAGE_SIZE;
  const maxPages = options.maxPages ?? ALIAS_SCAN_MAX_PAGES;
  const now = options.now ?? Date.now;
  const start = options.checkpoint ?? EMPTY_ALIAS_SCAN_CHECKPOINT;
  const oldIntervals = start.intervals.map(interval => ({ ...interval }));
  const seenSet = new Set<string>(options.seen);
  const retryMap = new Map<string, AliasScanRetry>();
  const dueRetries: AliasScanCandidate[] = [];
  for (const item of options.retry ?? []) {
    const candidate = toAliasScanCandidate(item, options.ownedNames);
    if (!candidate || seenSet.has(candidate.key) || retryMap.has(candidate.key)) continue;
    retryMap.set(candidate.key, { name: candidate.name, identifier: candidate.identifier });
    if (dueRetries.length < ALIAS_SCAN_RETRIES_PER_RUN) dueRetries.push(candidate);
  }
  const knownAliases = options.knownAliases ?? new Set<string>();
  const discoveredAliases = new Map<string, string>();
  let handedOver = 0; // how many of discoveredAliases onDiscovered has had
  let retriesLeft = 0;

  let pagesFetched = 0;
  let resourcesWalked = 0;
  let candidatesChecked = 0;
  let nextIndex = 0; // next old interval below the walk
  let current: AliasScanInterval | null = null; // contiguous stretch walked from the top
  let newestIdentifier = start.lastProcessedIdentifier;
  let complete = start.complete;
  let position = 0;
  let buffer: any[] = [];
  let bufferStart = 0;
  let reachedEnd = false;

  const progress = (): AliasScanProgress => ({
    pagesFetched,
    maxPages,
    resourcesWalked,
    candidatesChecked,
    discovered: discoveredAliases.size,
    retriesLeft,
  });

  const snapshot = (finished: boolean): AliasScanCheckpoint => {
    const intervals = [...(current ? [current] : []), ...oldIntervals.slice(nextIndex)];
    const kept = intervals.slice(0, ALIAS_SCAN_MAX_INTERVALS);
    const isComplete = finished || (complete && kept.length === intervals.length && nextIndex < oldIntervals.length);
    return {
      lastProcessedTimestamp: kept[0]?.hi ?? 0,
      lastProcessedIdentifier: newestIdentifier,
      updatedAt: now(),
      intervals: kept,
      complete: isComplete && kept.length > 0,
    };
  };

  const report = () => options.onProgress?.(progress());
  /** The newest ALIAS_SCAN_RETRY_LIMIT entries. */
  const retryList = () => Array.from(retryMap.values()).slice(-ALIAS_SCAN_RETRY_LIMIT);
  const save = (finished = false) => {
    const found = Array.from(discoveredAliases.values()).slice(handedOver);
    handedOver = discoveredAliases.size;
    if (found.length > 0) options.onDiscovered?.(found);
    const checkpoint = snapshot(finished);
    const seen = Array.from(seenSet);
    const retry = retryList();
    options.onCheckpoint?.(checkpoint, seen, retry);
    return { checkpoint, seen, retry };
  };

  const check = async (candidate: AliasScanCandidate): Promise<void> => {
    // Off the list first, so another failure puts it at the end.
    retryMap.delete(candidate.key);
    let body: any = null;
    try {
      body = await options.inspect(candidate);
    } catch {
      retryMap.set(candidate.key, { name: candidate.name, identifier: candidate.identifier });
      return;
    }
    candidatesChecked += 1;
    seenSet.add(candidate.key);
    aliasNamesFromBody(body, candidate.recipientHint, options.ownedNames).forEach((display, normalized) => {
      if (knownAliases.has(normalized) || discoveredAliases.has(normalized)) return;
      discoveredAliases.set(normalized, display);
    });
  };

  type Next = { kind: "item"; item: any } | { kind: "end" } | { kind: "cap" } | { kind: "cancel" };
  const next = async (): Promise<Next> => {
    const index = position - bufferStart;
    if (index >= 0 && index < buffer.length) return { kind: "item", item: buffer[index] };
    if (reachedEnd && position >= bufferStart + buffer.length) return { kind: "end" };
    if (options.isCancelled?.()) return { kind: "cancel" };
    if (pagesFetched >= maxPages) return { kind: "cap" };
    if (pagesFetched > 0) save();
    const page = await options.search(position, pageSize);
    pagesFetched += 1;
    buffer = Array.isArray(page) ? page : [];
    bufferStart = position;
    if (buffer.length < pageSize) reachedEnd = true;
    report();
    return buffer.length > 0 ? { kind: "item", item: buffer[0] } : { kind: "end" };
  };

  let stoppedBy: AliasScanPassResult["stoppedBy"] = "cap";
  report();

  for (;;) {
    const target = oldIntervals[nextIndex];
    const step = await next();
    if (step.kind === "cap" || step.kind === "cancel") {
      stoppedBy = step.kind;
      break;
    }
    if (step.kind === "end") {
      // The bottom of the index: everything walked is one finished stretch.
      // Older intervals still listed (deleted resources) are dropped.
      nextIndex = oldIntervals.length;
      complete = true;
      stoppedBy = "complete";
      break;
    }

    const resource = step.item;
    const time = aliasScanResourceTime(resource);

    if (target && time <= target.hi) {
      // Reached a stretch walked before: merge and jump over it.
      const above = current as AliasScanInterval | null;
      current = {
        hi: above ? above.hi : target.hi,
        lo: target.lo,
        count: target.count < 0 ? -1 : (above ? above.count : 0) + target.count,
      };
      nextIndex += 1;
      const isLast = nextIndex >= oldIntervals.length;
      if ((isLast && complete) || target.count < 0) {
        nextIndex = oldIntervals.length;
        complete = true;
        stoppedBy = "complete";
        break;
      }
      position += target.count;
      continue;
    }

    // A resource in a gap: walk it.
    if (!current) newestIdentifier = typeof resource?.identifier === "string" ? resource.identifier : "";
    const candidate = toAliasScanCandidate(resource, options.ownedNames);
    if (candidate && !seenSet.has(candidate.key) && !retryMap.has(candidate.key)) {
      if (options.isCancelled?.()) {
        stoppedBy = "cancel";
        break;
      }
      await check(candidate);
    }
    current = current
      ? { hi: current.hi, lo: Math.min(current.lo, time), count: current.count + 1 }
      : { hi: time, lo: time, count: 1 };
    resourcesWalked += 1;
    position += 1;
    report();
  }

  const finished = stoppedBy === "complete";
  // Before the retries: each may block for a while, and the app may be closed meanwhile.
  let saved = save(finished);
  if (stoppedBy !== "cancel") {
    retriesLeft = dueRetries.length;
    for (const candidate of dueRetries) {
      if (options.isCancelled?.()) {
        stoppedBy = "cancel";
        break;
      }
      report();
      await check(candidate);
      retriesLeft -= 1;
      saved = save(finished);
    }
    retriesLeft = 0;
  }

  report();
  return { ...progress(), ...saved, discoveredAliases, stoppedBy };
}
