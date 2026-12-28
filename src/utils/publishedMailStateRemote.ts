/**
 * Reads the published `qmail_state_v1` document from QDN: on sign-in (the
 * load path), and for a publish when it changed since this session last read
 * or published it (the publish must merge it, not replace it). An exact-name search,
 * FETCH_QDN_RESOURCE, then DECRYPT_DATA with a plaintext fallback for old
 * unencrypted documents.
 *
 * Before the fetch, Core is asked for the resource's status with `build`,
 * which starts the download from peers, and the status is polled until the
 * document is READY (or the wait runs out). A copy that only a few peers
 * hold, such as one published through a public node, can take longer than
 * one fetch's timeout to arrive.
 */
import { searchResources } from "./qdnSearch";
import { base64ToUint8Array, uint8ArrayToObject } from "./toBase64";
import {
  MAIL_STATE_DOCUMENT_IDENTIFIER,
  MAIL_STATE_DOCUMENT_SERVICE,
  parsePublishedMailStateDocument,
  type ParsedPublishedState,
} from "./mailStateDocument";

export const REMOTE_STATE_FETCH_TIMEOUT_MS = 30_000;
/** How long to wait for peers to send the document before fetching anyway. */
export const REMOTE_STATE_DOWNLOAD_WAIT_MS = 60_000;
export const REMOTE_STATE_STATUS_INTERVAL_MS = 2_000;

/** `qortalGroupEncryptedData`, the prefix of Hub's encrypted payloads, in base64. */
const GROUP_ENCRYPTED_PREFIX_BASE64 = "cW9ydGFsR3JvdXBFbmNyeXB0ZWREYXRh";

/**
 * The published state exists but could not be read. `stage` says where it
 * failed: "fetch" (the node could not get it from peers in time) or
 * "decrypt" (it arrived, but could not be decrypted or decoded).
 */
export class PublishedStateReadError extends Error {
  readonly stage: "fetch" | "decrypt";
  /** The last QDN status Core reported, e.g. MISSING_DATA or DOWNLOADING. */
  readonly lastStatus: string;

  constructor(stage: "fetch" | "decrypt", message: string, lastStatus = "") {
    super(message);
    this.name = "PublishedStateReadError";
    this.stage = stage;
    this.lastStatus = lastStatus;
  }
}

/** Decrypts (or, for an old plaintext document, decodes) a fetched resource. */
export const decodeMailStateResource = async (
  encodedResource: string
): Promise<unknown> => {
  try {
    const decryptRequest: any = {
      action: "DECRYPT_DATA",
      encryptedData: encodedResource,
    };
    const decrypted = await qortalRequest(decryptRequest);
    return uint8ArrayToObject(base64ToUint8Array(decrypted));
  } catch (error) {
    // Encrypted data that would not decrypt is not plaintext either.
    if (encodedResource.startsWith(GROUP_ENCRYPTED_PREFIX_BASE64)) throw error;
    return uint8ArrayToObject(base64ToUint8Array(encodedResource));
  }
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Statuses that waiting longer will not change ("" means Core gave none). */
const STOP_WAITING = new Set([
  "",
  "READY",
  "NOT_PUBLISHED",
  "BLOCKED",
  "UNSUPPORTED",
  "BUILD_FAILED",
]);

const readStatus = async (name: string): Promise<string> => {
  try {
    const status = await qortalRequest({
      action: "GET_QDN_RESOURCE_STATUS",
      build: true,
      name,
      service: MAIL_STATE_DOCUMENT_SERVICE,
      identifier: MAIL_STATE_DOCUMENT_IDENTIFIER,
    });
    return typeof status?.status === "string" ? status.status : "";
  } catch {
    return "";
  }
};

/**
 * Starts the download and waits until the document is READY or the wait
 * runs out. Resolves to the last status seen ("" when Core gave none).
 */
const waitForDocument = async (
  name: string,
  waitMs: number,
  intervalMs: number
): Promise<string> => {
  const deadline = Date.now() + waitMs;
  let status = await readStatus(name);
  while (!STOP_WAITING.has(status) && Date.now() < deadline) {
    await sleep(intervalMs);
    status = await readStatus(name);
  }
  return status;
};

export type ReadPublishedStateOptions = {
  downloadWaitMs?: number;
  statusIntervalMs?: number;
  /**
   * When the document this session last read or published was published (ms).
   * One that is not newer is not read again. null or omitted: always read.
   */
  knownVersion?: number | null;
};

/** When a search row's document was last published (ms), null when Core does not say. */
export const publishedStateVersion = (row: unknown): number | null => {
  const { created, updated } = (row || {}) as Record<string, unknown>;
  const at = Number(updated ?? created);
  return Number.isFinite(at) && at > 0 ? at : null;
};

/**
 * Starts the download of `name`'s state document, waits for it, and fetches
 * it (base64). Throws a PublishedStateReadError ("fetch") when it does not
 * arrive. Call it only when the document is known (or assumed) to exist.
 */
export const fetchPublishedStateDocument = async (
  name: string,
  {
    downloadWaitMs = REMOTE_STATE_DOWNLOAD_WAIT_MS,
    statusIntervalMs = REMOTE_STATE_STATUS_INTERVAL_MS,
  }: ReadPublishedStateOptions = {}
): Promise<string> => {
  const lastStatus = await waitForDocument(name, downloadWaitMs, statusIntervalMs);
  let encodedResource: unknown;
  try {
    encodedResource = await qortalRequestWithTimeout(
      {
        action: "FETCH_QDN_RESOURCE",
        name,
        service: MAIL_STATE_DOCUMENT_SERVICE,
        identifier: MAIL_STATE_DOCUMENT_IDENTIFIER,
        encoding: "base64",
      },
      REMOTE_STATE_FETCH_TIMEOUT_MS
    );
  } catch {
    encodedResource = null;
  }
  if (typeof encodedResource !== "string" || !encodedResource) {
    throw new PublishedStateReadError(
      "fetch",
      "The published Q-Mail state could not be fetched",
      lastStatus
    );
  }
  return encodedResource;
};

/**
 * Decrypts and parses a fetched state document (null when it is not a state
 * document). Throws a PublishedStateReadError ("decrypt") when it cannot be
 * decrypted or decoded.
 */
export const decodePublishedStateDocument = async (
  encodedResource: string
): Promise<ParsedPublishedState | null> => {
  let decoded: unknown;
  try {
    decoded = await decodeMailStateResource(encodedResource);
  } catch {
    throw new PublishedStateReadError(
      "decrypt",
      "The published Q-Mail state could not be decrypted"
    );
  }
  return parsePublishedMailStateDocument(decoded);
};

/**
 * Resolves to the parsed document, or null when the name has never published
 * one, or none newer than `knownVersion`. Throws a PublishedStateReadError when the document exists but could
 * not be read, so the caller can refuse to overwrite it, or ask first.
 */
export const readPublishedMailStateFromQdn = async (
  name: string,
  options: ReadPublishedStateOptions = {}
): Promise<ParsedPublishedState | null> => {
  const rows = await searchResources(
    {
      mode: "ALL",
      service: MAIL_STATE_DOCUMENT_SERVICE,
      identifier: MAIL_STATE_DOCUMENT_IDENTIFIER,
      name,
      exactmatchnames: "true",
      limit: "1",
      includemetadata: "false",
      reverse: "true",
      excludeblocked: "true",
    },
    { force: true }
  );
  if (!rows.length) return null;
  const { knownVersion = null } = options;
  const version = publishedStateVersion(rows[0]);
  if (knownVersion !== null && version !== null && version <= knownVersion) {
    return null;
  }
  const encodedResource = await fetchPublishedStateDocument(name, options);
  return decodePublishedStateDocument(encodedResource);
};

/**
 * The question asked when the published state exists but could not be read
 * before a publish, which would then replace it instead of merging it.
 */
export const replacePublishedStateMessage = (
  failure: "fetch" | "decrypt" | null
): string => {
  const why =
    failure === "decrypt"
      ? "Your node downloaded your published Q-Mail state, but it could not be decrypted."
      : "Your node could not download your published Q-Mail state from QDN. It may still be looking for peers that have it, for example after a publish through a public node.";
  return `${why} Publishing now replaces it with this device's state: read marks, archived mail and settings saved only from another device would be lost. Cancel to try again later, or replace it now.`;
};

/**
 * The notice shown when the published state could not be loaded on sign-in,
 * so the user knows read marks and archived mail from other devices are
 * missing instead of finding out only when a publish stops.
 */
export const publishedStateLoadFailureMessage = (
  failure: "fetch" | "decrypt"
): string =>
  failure === "decrypt"
    ? "Your published Q-Mail state couldn't be decrypted, so read marks and archived mail from your other devices are missing."
    : "Your published Q-Mail state couldn't be downloaded yet, so read marks and archived mail from your other devices are missing."
