/**
 * The decrypted bodies the conversation view needs: a subject, a snippet and
 * who else is on a mail are only known after decryption.
 *
 * It fetches through `loadEarlierMessage`, the reader's own loader for
 * earlier messages: same calls, two at a time, each message once per session,
 * nothing written to localStorage. Bodies stay here and never enter the Redux
 * hash of opened mail: the published mail state is built from that hash, and
 * mail the user has not opened must not end up in it.
 */
import { useSyncExternalStore } from "react";
import type { BodyEntry, MailRow } from "../../../conversations/messages";
import { copyKey } from "../../../conversations/messages";
import { EARLIER_FETCH_CONCURRENCY, loadEarlierMessage } from "../earlierMessages";
import { MAIL_SERVICE_TYPE } from "../../../constants/mail";

/** A body the node has not got yet is asked for again after these, then "Try again" shows. */
export const BODY_RETRY_DELAYS_MS = [10_000, 45_000];

interface Job {
  key: string;
  row: MailRow;
  ownNames: string[];
  attempt: number;
}

const entries = new Map<string, BodyEntry>();
let queue: Job[] = [];
// Asked for in this turn: rows ask one by one, top to bottom, and keep that order.
let incoming: Job[] = [];
const timers = new Map<string, ReturnType<typeof setTimeout>>();
let running = 0;
// Results of jobs started before a reset belong to another account.
let generation = 0;
// Raised when the view is turned off: jobs from before may finish, not retry.
let epoch = 0;
let version = 0;
let notifying = false;
const listeners = new Set<() => void>();

// Several bodies can settle together: tell the view once.
function changed(): void {
  if (notifying) return;
  notifying = true;
  queueMicrotask(() => {
    notifying = false;
    version += 1;
    listeners.forEach(listener => listener());
  });
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Changes whenever a body does; read them with `bodyOfRow`. */
export const useBodyVersion = (): number => useSyncExternalStore(subscribe, () => version, () => version);

const keyOf = (row: MailRow): string => copyKey(row.user, row.id);

export const bodyOfRow = (row: MailRow): BodyEntry | undefined => entries.get(keyOf(row));

const set = (key: string, entry: BodyEntry): void => {
  entries.set(key, entry);
  changed();
};

function pump(): void {
  while (running < EARLIER_FETCH_CONCURRENCY && queue.length) {
    const job = queue.shift()!;
    running += 1;
    void run(job, generation);
  }
}

async function run(job: Job, startedIn: number): Promise<void> {
  const epochAtStart = epoch;
  const outcome = await loadEarlierMessage(
    { name: job.row.user, identifier: job.row.id, service: MAIL_SERVICE_TYPE },
    // Waiting for peers happens here, outside the loader's two slots.
    { ownNames: job.ownNames, retries: 0, waitForDownload: false }
  );
  if (startedIn !== generation) return;
  running -= 1;
  const delay = BODY_RETRY_DELAYS_MS[job.attempt];
  const missing = outcome.status === "unavailable" || outcome.status === "failed";
  if (missing && epochAtStart !== epoch) {
    entries.delete(job.key);
    changed();
  } else if (missing && delay !== undefined) {
    set(job.key, { status: "retrying" });
    timers.set(
      job.key,
      setTimeout(() => {
        timers.delete(job.key);
        queue.push({ ...job, attempt: job.attempt + 1 });
        pump();
      }, delay)
    );
  } else {
    set(job.key, outcome);
  }
  pump();
}

function takeIncoming(): void {
  const first = new Set(incoming.map(job => job.key));
  queue = [...incoming, ...queue.filter(job => !first.has(job.key))];
  incoming = [];
  pump();
}

/** Fetches the bodies not known yet, the first row first, ahead of everything asked for before. */
export function requestBodies(rows: MailRow[], ownNames: string[]): void {
  const wanted: Job[] = [];
  const already = new Map(queue.map(job => [job.key, job]));
  rows.forEach(row => {
    const key = keyOf(row);
    const queued = already.get(key);
    if (queued) {
      wanted.push(queued);
    } else if (!entries.has(key)) {
      wanted.push({ key, row, ownNames, attempt: 0 });
      set(key, { status: "loading" });
    }
  });
  if (!wanted.length) return;
  if (!incoming.length) queueMicrotask(takeIncoming);
  const asked = new Set(incoming.map(job => job.key));
  incoming.push(...wanted.filter(job => !asked.has(job.key)));
}

/** "Try again" on a message that did not arrive. */
export function retryBody(row: MailRow, ownNames: string[]): void {
  const status = bodyOfRow(row)?.status;
  if (status !== "unavailable" && status !== "failed") return;
  entries.delete(keyOf(row));
  requestBodies([row], ownNames);
}

/** A body the app already has, e.g. of mail it has just sent. */
export function seedBody(row: MailRow, message: any): void {
  set(keyOf(row), { status: "loaded", message });
}

/** Stops what has not started yet; it can be asked for again. Finished bodies stay. */
export function stopBodies(): void {
  epoch += 1;
  const waiting = [...incoming, ...queue].map(job => job.key).concat([...timers.keys()]);
  timers.forEach(clearTimeout);
  timers.clear();
  queue = [];
  incoming = [];
  waiting.forEach(key => entries.delete(key));
  if (waiting.length) changed();
}

/** Forgets everything (another account signed in; tests). */
export function resetBodies(): void {
  stopBodies();
  generation += 1;
  running = 0;
  entries.clear();
  changed();
}
