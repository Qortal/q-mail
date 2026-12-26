/**
 * Local compose drafts (https://github.com/SJQortal/Q-Apps-Plus/blob/main/docs/apps/Q-Mail%2B.md → Data contract §12).
 *
 * Storage key and shape are the original app's: `qmail_compose_drafts_<address>`
 * holds `{ [draftKey]: StoredComposeDraft }`, keyed `"<from>::<to>"` for a new
 * mail. Everything added here is additive: a reply draft gets its own key
 * (`…::reply:<id>`, and `…::replyall:<id>` for Reply all), a second draft for
 * the same key `<key>::copy:<token>`, a thread post `thread::<groupId>::<threadId|new>`, and
 * the optional fields below. Readers that know only the old fields keep
 * working; the sanitiser keeps unknown keys out and known ones typed.
 */
import type { NameChip } from "../../components/common/ChipInputComponent/ChipInputComponent";

export type ComposeDraftKind = "mail" | "thread";

export interface DraftAttachmentMeta {
  name: string;
  size: number;
  type: string | null;
}

export interface DraftReplyReference {
  id: string;
  user: string;
  subject?: string;
  createdAt?: number;
}

export interface StoredComposeDraft {
  draftId: string;
  fromName: string;
  toName: string;
  subject: string;
  value: string;
  aliasValue: string;
  showAlias: boolean;
  showBCC: boolean;
  bccNames: NameChip[];
  updatedAt: number;
  /** Additive: "mail" (default when absent) or "thread" (a group thread post). */
  kind?: ComposeDraftKind;
  /** Additive: names and sizes only; file bytes are never stored. */
  attachments?: DraftAttachmentMeta[];
  /** Additive: the message a reply draft answers. */
  replyTo?: DraftReplyReference | null;
  replyAll?: boolean;
  /** Additive: visible Cc names (each gets its own copy, like Bcc). */
  ccNames?: NameChip[];
  showCC?: boolean;
  /** Additive: people who belong in Cc but had not been looked up yet, or could not be. */
  ccPending?: string[];
  /** Additive, thread posts: where the post belongs. */
  groupId?: string;
  groupName?: string;
  threadId?: string | null;
  threadTitle?: string;
  /** Additive, thread posts: the text is more than the quote Reply puts in. */
  written?: boolean;
}

export interface ComposeDraftListItem {
  key: string;
  draft: StoredComposeDraft;
}

/** Fired on `window` after every write, so open lists refresh. */
export const COMPOSE_DRAFTS_CHANGED_EVENT = "qmail-compose-drafts-changed";

export const getComposeDraftsStorageKey = (address: string): string =>
  `qmail_compose_drafts_${address}`;

const normalize = (value: string): string => value.trim().toLowerCase();

export const composeDraftKey = (
  fromName: string,
  toName: string,
  replyToId?: string | null,
  replyAll = false
): string => {
  const base = `${normalize(fromName)}::${normalize(toName)}`;
  if (!replyToId) return base;
  return `${base}::${replyAll ? "replyall" : "reply"}:${replyToId}`;
};

/**
 * The key for one more draft where `key` already holds another one, so a mail
 * written before its recipient was picked never overwrites that draft.
 */
export const extraDraftKey = (key: string, token: string): string => `${key}::copy:${token}`;

/** Whether `candidate` is `key` itself or one more draft for it (extraDraftKey). */
export const isDraftKeyFor = (candidate: string | null, key: string): boolean =>
  candidate === key || Boolean(candidate?.startsWith(`${key}::copy:`));

const SCOPE_MARK = "::conversation:";

/** What a new mail written in a conversation adds to its key ("conversation:…"), or "". */
export const draftScopeOf = (key: string): string => {
  const at = key.indexOf(SCOPE_MARK);
  return at < 0 ? "" : key.slice(at + 2).replace(/::copy:[^:]+$/, "");
};

export const threadDraftKey = (groupId: string | number, threadId?: string | null): string =>
  `thread::${String(groupId).trim()}::${threadId ? String(threadId).trim() : "new"}`;

export const createComposeDraftId = (fromName: string, toName: string, updatedAt: number): string =>
  `${fromName}-${toName}-Draft-${updatedAt}`;

function sanitizeAttachments(value: unknown): DraftAttachmentMeta[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value
    .map((item: any): DraftAttachmentMeta | null => {
      const name = typeof item?.name === "string" ? item.name : "";
      if (!name) return null;
      return {
        name,
        size: Number.isFinite(Number(item?.size)) ? Number(item.size) : 0,
        type: typeof item?.type === "string" ? item.type : null,
      };
    })
    .filter((item): item is DraftAttachmentMeta => Boolean(item));
  return items.length ? items : undefined;
}

function sanitizeNameChips(value: unknown): NameChip[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const chips = value.filter(
    (item: any): item is NameChip =>
      Boolean(item) &&
      typeof item.name === "string" &&
      Boolean(item.name.trim()) &&
      typeof item.publicKey === "string" &&
      Boolean(item.publicKey) &&
      typeof item.address === "string" &&
      Boolean(item.address)
  );
  return chips.length
    ? chips.map(item => ({ name: item.name, publicKey: item.publicKey, address: item.address }))
    : undefined;
}

function sanitizeReplyTo(value: unknown): DraftReplyReference | null | undefined {
  if (value === null) return null;
  if (!value || typeof value !== "object") return undefined;
  const anyValue = value as any;
  const id = typeof anyValue.id === "string" ? anyValue.id : "";
  const user = typeof anyValue.user === "string" ? anyValue.user : "";
  if (!id || !user) return undefined;
  return {
    id,
    user,
    subject: typeof anyValue.subject === "string" ? anyValue.subject : undefined,
    createdAt: Number.isFinite(Number(anyValue.createdAt)) ? Number(anyValue.createdAt) : undefined,
  };
}

export function sanitizeComposeDraft(value: unknown): StoredComposeDraft | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const draft = value as Partial<StoredComposeDraft>;
  const fromName = typeof draft.fromName === "string" ? draft.fromName.trim() : "";
  const toName = typeof draft.toName === "string" ? draft.toName.trim() : "";
  if (!fromName || !toName) return null;

  const sanitized: StoredComposeDraft = {
    draftId:
      typeof draft.draftId === "string" && draft.draftId.trim()
        ? draft.draftId.trim()
        : createComposeDraftId(fromName, toName, Date.now()),
    fromName,
    toName,
    subject: typeof draft.subject === "string" ? draft.subject : "",
    value: typeof draft.value === "string" ? draft.value : "",
    aliasValue: typeof draft.aliasValue === "string" ? draft.aliasValue : "",
    showAlias: Boolean(draft.showAlias),
    showBCC: Boolean(draft.showBCC),
    bccNames: Array.isArray(draft.bccNames) ? draft.bccNames : [],
    updatedAt: Number(draft.updatedAt || 0),
  };
  if (draft.kind === "thread") sanitized.kind = "thread";
  const attachments = sanitizeAttachments(draft.attachments);
  if (attachments) sanitized.attachments = attachments;
  const replyTo = sanitizeReplyTo(draft.replyTo);
  if (replyTo !== undefined) sanitized.replyTo = replyTo;
  if (draft.replyAll) sanitized.replyAll = true;
  const ccNames = sanitizeNameChips(draft.ccNames);
  if (ccNames) sanitized.ccNames = ccNames;
  if (draft.showCC) sanitized.showCC = true;
  const ccPending = Array.isArray(draft.ccPending)
    ? draft.ccPending.filter(name => typeof name === "string" && Boolean(name.trim()))
    : [];
  if (ccPending.length) sanitized.ccPending = ccPending;
  if (typeof draft.groupId === "string" && draft.groupId.trim()) sanitized.groupId = draft.groupId.trim();
  if (typeof draft.groupName === "string" && draft.groupName.trim()) sanitized.groupName = draft.groupName.trim();
  if (typeof draft.threadId === "string" && draft.threadId.trim()) sanitized.threadId = draft.threadId.trim();
  if (typeof draft.threadTitle === "string") sanitized.threadTitle = draft.threadTitle;
  if (draft.written) sanitized.written = true;
  return sanitized;
}

const THREAD_KEY_PATTERN = /^thread::(\d+)::(new|qortal_qmail_thread_group\S+)$/;
const REPLY_KEY_PATTERN = /::reply(all)?:(.+?)(?:::copy:[^:]+)?$/;

/**
 * The original Q-Mail rewrites every entry of the shared map with only its
 * ten base fields whenever it saves a draft, which strips `kind`, `groupId`,
 * `threadId` and `replyTo`. The map key survives, so the routing is rebuilt
 * from it: a thread post must never reopen as direct mail to the group's name.
 */
export function withRoutingFromKey(key: string, draft: StoredComposeDraft): StoredComposeDraft {
  const thread = THREAD_KEY_PATTERN.exec(key);
  if (thread) {
    const restored: StoredComposeDraft = { ...draft, kind: "thread" };
    if (!restored.groupId) restored.groupId = thread[1];
    if (!restored.groupName) restored.groupName = draft.toName;
    if (restored.threadId === undefined) restored.threadId = thread[2] === "new" ? null : thread[2];
    if (restored.threadTitle === undefined && thread[2] === "new") restored.threadTitle = draft.subject;
    return restored;
  }
  // A topic's name is part of a conversation's key and can hold anything.
  const reply = draftScopeOf(key) ? null : REPLY_KEY_PATTERN.exec(key);
  if (reply && draft.kind !== "thread") {
    let restored = draft;
    if (draft.replyTo === undefined) restored = { ...restored, replyTo: { id: reply[2], user: draft.toName } };
    if (reply[1] && !draft.replyAll) restored = { ...restored, replyAll: true };
    return restored;
  }
  return draft;
}

export function readComposeDrafts(address: string): Record<string, StoredComposeDraft> {
  try {
    const raw = localStorage.getItem(getComposeDraftsStorageKey(address));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const sanitized: Record<string, StoredComposeDraft> = {};
    Object.entries(parsed).forEach(([key, value]) => {
      if (!key) return;
      const draft = sanitizeComposeDraft(value);
      if (draft) sanitized[key] = withRoutingFromKey(key, draft);
    });
    return sanitized;
  } catch {
    return {};
  }
}

function notifyChanged(address: string): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(COMPOSE_DRAFTS_CHANGED_EVENT, { detail: { address } }));
  } catch {
    // Ignore: an old browser without CustomEvent still keeps the data.
  }
}

/** False when the browser did not store them (no room left, private mode): what was stored before is still there. */
export function writeComposeDrafts(address: string, drafts: Record<string, StoredComposeDraft>): boolean {
  let stored = true;
  try {
    localStorage.setItem(getComposeDraftsStorageKey(address), JSON.stringify(drafts));
  } catch {
    stored = false;
  }
  notifyChanged(address);
  return stored;
}

/** Asked before a message closes that could not be stored (useConfirmationModal). */
export const TOO_BIG_QUESTION = {
  title: "Close without keeping this message?",
  message:
    "It can't be kept as a draft: there is no room for it on this device, usually because of large pictures in the text. Attach those as files instead, or send the message now.",
  confirmLabel: "Close anyway",
  cancelLabel: "Keep editing",
  destructive: true,
};

/**
 * False when it could not be stored. `movedFrom` is its key so far, given up
 * in the same write: a large draft may not fit twice.
 */
export function saveComposeDraft(address: string, key: string, draft: StoredComposeDraft, movedFrom?: string | null): boolean {
  if (!address || !key) return false;
  const drafts = readComposeDrafts(address);
  if (movedFrom) delete drafts[movedFrom];
  drafts[key] = draft;
  return writeComposeDrafts(address, drafts);
}

/** Removes one draft. Returns true when something was deleted. */
export function deleteComposeDraft(address: string, key: string | null | undefined): boolean {
  const normalizedKey = typeof key === "string" ? key.trim() : "";
  if (!address || !normalizedKey) return false;
  const drafts = readComposeDrafts(address);
  if (!drafts[normalizedKey]) return false;
  delete drafts[normalizedKey];
  writeComposeDrafts(address, drafts);
  return true;
}

/** Every draft, newest first. */
export function listComposeDrafts(address: string): ComposeDraftListItem[] {
  if (!address) return [];
  return Object.entries(readComposeDrafts(address))
    .map(([key, draft]) => ({ key, draft }))
    .sort((a, b) => b.draft.updatedAt - a.draft.updatedAt);
}

export function countComposeDrafts(address: string): number {
  return listComposeDrafts(address).length;
}

/** A one-line text preview of the draft body (no DOM needed). */
export function draftSnippet(value: unknown, maxLength = 120): string {
  if (typeof value !== "string" || !value) return "";
  const text = value
    .replace(/<\s*br\s*\/?\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

/** The visible text of a body without any spacing, to compare what the editor rewrote. */
const bareText = (html: string): string =>
  (new DOMParser().parseFromString(html, "text/html").body.textContent || "").replace(/\s+/g, "");

/** Whether a thread post's body is only the quote Reply put in, nothing added. */
export const isOnlyQuote = (value: string, quoteHtml: string): boolean =>
  Boolean(quoteHtml) && !/<img\b/i.test(value) && bareText(value) === bareText(quoteHtml);

/**
 * The body when Reply opens a thread that has a stored draft: the draft, then
 * the new quote unless the draft has it already. An earlier quote that was
 * stored without an answer makes way for the new one.
 */
export function threadDraftWithQuote(draft: StoredComposeDraft, quoteHtml: string): string {
  if (!quoteHtml || bareText(draft.value).includes(bareText(quoteHtml))) return draft.value;
  const outsideQuotes = draft.value.replace(/<blockquote[^>]*>[\s\S]*?<\/blockquote>/gi, "");
  const isUnansweredQuote =
    !draft.written &&
    !draft.attachments?.length &&
    /^\s*<blockquote[^>]*>On [^<]* wrote:<\/blockquote>/i.test(draft.value) &&
    !/<img\b/i.test(outsideQuotes) &&
    !bareText(outsideQuotes);
  return isUnansweredQuote ? quoteHtml : `${draft.value}${quoteHtml}`;
}

/** Calls `listener` whenever drafts change in this tab or another one. */
export function subscribeToComposeDrafts(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith("qmail_compose_drafts_")) listener();
  };
  window.addEventListener(COMPOSE_DRAFTS_CHANGED_EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(COMPOSE_DRAFTS_CHANGED_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}

export interface ComposerContentInput {
  subject: string;
  /** The subject the composer started with ("Re: …", "Fwd: …", a prefill). */
  initialSubject: string;
  value: string;
  /** The body the composer started with, as the editor normalised it. */
  initialValue: string;
  aliasValue: string;
  attachmentCount: number;
  bccNames: { name: string }[];
  ccNames: { name: string }[];
  /** Cc names Reply all filled in by itself. */
  initialCcNames: string[];
  /** Visible text of an HTML body. */
  textOf: (html: string) => string;
}

const sameNameSet = (chips: { name: string }[], names: string[]): boolean => {
  const a = new Set(chips.map(chip => normalize(chip?.name || "")).filter(Boolean));
  const b = new Set(names.map(normalize).filter(Boolean));
  if (a.size !== b.size) return false;
  for (const name of a) if (!b.has(name)) return false;
  return true;
};

/**
 * Whether the composer holds something the user wrote, which is what makes
 * a draft worth saving and Discard worth confirming. What the composer
 * filled in by itself (the footer or forward header, the Re:/Fwd:
 * subject, Reply all's Cc names) does not count.
 */
/** A pasted picture is something to lose, also without a word next to it. */
const mediaIn = (html: string): number => (html.match(/<(?:img|video|iframe)\b/gi) || []).length;

export function hasComposerContent(input: ComposerContentInput): boolean {
  const subjectChanged = Boolean(input.subject.trim()) && input.subject !== input.initialSubject;
  const bodyChanged =
    input.value !== input.initialValue &&
    (Boolean(input.textOf(input.value).trim()) || mediaIn(input.value) > mediaIn(input.initialValue));
  const ccChanged = input.ccNames.length > 0 && !sameNameSet(input.ccNames, input.initialCcNames);
  return Boolean(
    subjectChanged ||
      bodyChanged ||
      ccChanged ||
      input.aliasValue.trim() ||
      input.bccNames.length ||
      input.attachmentCount
  );
}
