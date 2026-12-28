/** One line about a message, for the conversation list and for labels read aloud. */
import type { ConversationMessage } from "../../../conversations/messages";
import { splitQuotedHtml } from "../../../conversations/quotes";
import { usableAttachments } from "../../../components/AttachmentPreview/AttachmentList";
import { extractTextFromSlate } from "../../../utils/extractTextFromSlate";
import { messageBodyLines } from "../../../utils/mailCompose";

const SNIPPET_LENGTH = 160;
const snippets = new WeakMap<object, string>();

/** The start of what the writer wrote, without quoted history; a file's name when there is no text. */
export function snippetOf(body: any): string {
  const known = snippets.get(body);
  if (known !== undefined) return known;
  let text = "";
  try {
    const own = typeof body.textContentV2 === "string" ? { ...body, textContentV2: splitQuotedHtml(body.textContentV2).visible } : body;
    text = messageBodyLines(own, extractTextFromSlate).join(" ").replace(/\s+/g, " ").trim().slice(0, SNIPPET_LENGTH);
  } catch {
    // A body someone wrote by hand can hold anything.
  }
  if (!text) {
    const [file] = usableAttachments(body.attachments);
    text = file ? `Attachment: ${file.originalFilename || file.filename || "file"}` : "No text";
  }
  snippets.set(body, text);
  return text;
}

/** What to say about a message whose text can't be shown (yet). */
export function statusText(status: ConversationMessage["status"]): string {
  if (status === "unableToDecrypt") return "Can't be decrypted with this account";
  if (status === "unavailable") return "Not available on your node right now";
  if (status === "failed") return "Could not be loaded";
  if (status === "loading") return "Loading…";
  if (status === "retrying") return "Waiting for peers…";
  return "Encrypted";
}
