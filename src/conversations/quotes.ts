/**
 * Finds the previous message quoted inside a reply's own HTML, in the two
 * forms Q-Mail has published:
 *
 * - 3.1.0: one `<blockquote data-qmail-quote="true">` after the reply;
 * - Q-Mail+ 1.0.0: a line "On 2026-10-04 09:12:33, Alice wrote:" and then one
 *   `<blockquote>` per quoted line.
 *
 * Other versions don't quote in the body (the history is in `threadV2`).
 * Anything else stays visible: a blockquote the writer made, text below a
 * quote, and forwarded messages, which nothing else in the mail repeats.
 *
 * It needs DOMParser and nothing else. The halves are cut from an inert
 * document and are NOT sanitised: render both through DisplayHtml.
 */
export interface SplitBody {
  /** What the writer wrote. */
  visible: string;
  /** The quoted history, or "" when none was recognised. */
  quoted: string;
}

const QUOTE_INTRO = /^On (?:\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})?|-), .+ wrote:$/;
const FORWARD_HEADER = /^-{5,}\s*Forwarded message\s*-{5,}$/i;
const VISIBLE_MEDIA = "img, video, audio, iframe, hr, table";

const textOf = (node: Node): string => (node.textContent || "").replace(/[\s\u00a0]+/g, " ").trim();
const isElement = (node: Node | null | undefined, tag: string): node is Element =>
  Boolean(node && node.nodeType === 1 && (node as Element).tagName === tag);
const isBlank = (node: Node): boolean =>
  !textOf(node) && !(node.nodeType === 1 && ((node as Element).matches(VISIBLE_MEDIA) || (node as Element).querySelector(VISIBLE_MEDIA)));
const htmlOf = (nodes: Node[]): string =>
  nodes.map(node => (node.nodeType === 1 ? (node as Element).outerHTML : escapeText(node.textContent || ""))).join("");
const escapeText = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The nodes from `start` that are one recognised quote, or 0. */
function quoteLengthAt(nodes: Node[], start: number): number {
  const node = nodes[start];
  if (isElement(node, "BLOCKQUOTE") && node.getAttribute("data-qmail-quote") === "true") return 1;
  if (!isElement(node, "P") || !QUOTE_INTRO.test(textOf(node))) return 0;
  let end = start + 1;
  while (isElement(nodes[end], "BLOCKQUOTE")) end += 1;
  // The line alone is only something the writer typed.
  return end > start + 1 ? end - start : 0;
}

export function splitQuotedHtml(html: unknown): SplitBody {
  const whole = typeof html === "string" ? html : "";
  // Cheap test first: most mail has no blockquote at all.
  if (!/<blockquote/i.test(whole) || typeof DOMParser === "undefined") return { visible: whole, quoted: "" };
  const nodes = Array.from(new DOMParser().parseFromString(whole, "text/html").body.childNodes);
  const visible: Node[] = [];
  const quoted: Node[] = [];
  for (let index = 0; index < nodes.length; ) {
    // From a forwarded message on, everything is the forwarded content.
    if (FORWARD_HEADER.test(textOf(nodes[index]))) {
      visible.push(...nodes.slice(index));
      break;
    }
    const length = quoteLengthAt(nodes, index);
    if (length) {
      quoted.push(...nodes.slice(index, index + length));
      index += length;
    } else {
      visible.push(nodes[index]);
      index += 1;
    }
  }
  // Nothing recognised, or nothing left to read without it: show the mail as it is.
  if (!quoted.length || visible.every(isBlank)) return { visible: whole, quoted: "" };
  while (visible.length && isBlank(visible[visible.length - 1])) visible.pop();
  return { visible: htmlOf(visible), quoted: htmlOf(quoted) };
}
