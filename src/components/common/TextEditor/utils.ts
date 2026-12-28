import { stripTrailingPunctuation } from "../../../utils/qortalLinks";

/**
 * An address typed as plain text: a qortal:// URL, or a web address that
 * starts with http://, https:// or www. A qortal:// URL ends at whitespace,
 * a comma (as upstream did), or any character that could close an HTML
 * attribute; a web address may hold commas. One pattern for both, so the
 * address that starts first keeps everything up to its end: a web address
 * inside a qortal:// URL, or the other way round, stays part of it. Case is
 * ignored, because phone keyboards write "Https://" at the start of a sentence.
 */
const TEXT_URL = /qortal:\/\/[^\s,<>"'`]+|https?:\/\/[^\s<>"'`]+|www\.[^\s<>"'`]+/gi;
const MAY_HOLD_URL = /qortal:\/\/|https?:\/\/|www\./i;

/** Text inside these is left as it is: it is already a link, or it is code or raw text. */
const NO_LINKS_INSIDE = new Set(["A", "PRE", "CODE", "STYLE", "SCRIPT", "TEXTAREA", "TITLE", "NOSCRIPT", "OPTION"]);

function insideNoLinkElement(node: Node, root: Node): boolean {
  for (let el = node.parentElement; el && el !== root; el = el.parentElement) {
    if (NO_LINKS_INSIDE.has(el.tagName)) return true;
  }
  return false;
}

const count = (value: string, char: string) => value.split(char).length - 1;

/**
 * Sentence punctuation after a web address is not part of it, and neither is
 * a closing bracket it never opened: "(see https://example.com)" ends at
 * ".com", while a Wikipedia link ending in "_(film)" keeps its bracket.
 */
function trimWebAddress(value: string): string {
  let end = value.length;
  // Counted once: a mail can hold any number of brackets.
  let round = count(value, ")") - count(value, "(");
  let square = count(value, "]") - count(value, "[");
  for (; end > 0; end--) {
    const last = value[end - 1];
    if (last === ")" && round > 0) round--;
    else if (last === "]" && square > 0) square--;
    else if (!".,;:!?*".includes(last)) break;
  }
  return value.slice(0, end);
}

/** The text a match links and the href it gets, or null to leave the match as text. */
function linkFor(value: string, match: RegExpMatchArray, web: boolean): { text: string; href: string } | null {
  const found = match[0];
  if (/^qortal:/i.test(found)) {
    // "Join qortal://APP/Q-Tube." links Q-Tube, not "Q-Tube.".
    const text = stripTrailingPunctuation(found);
    return text.length > "qortal://".length ? { text, href: text } : null;
  }
  if (!web) return null;
  const www = /^www\./i.test(found);
  // Part of a longer word ("xhttp://…"), or a www. inside an e-mail address or a path.
  const before = value[(match.index ?? 0) - 1] ?? "";
  if (before && (www ? /[\w.@/-]/ : /\w/).test(before)) return null;
  const text = trimWebAddress(found);
  const prefix = www ? "www." : found.slice(0, found.indexOf("//") + 2);
  if (text.length <= prefix.length) return null;
  return { text, href: www ? `http://${text}` : text };
}

/**
 * Turns qortal:// URLs and web addresses in the text under `root` into links,
 * in place, and returns the links it made. A qortal:// link gets
 * `class="qortal-link"`; a web link only its href (a www. address gets
 * http://, which browsers move to https:// themselves), and the caller
 * decides what it may do. Pass `web: false` to link qortal:// URLs only.
 *
 * The links are built with DOM calls on already-sanitised nodes, never by
 * pasting the URL into an HTML string, so text like `qortal://x"onclick="…`
 * can't become markup (docs/QORTAL.md → Hub & GO pitfalls 18; upstream had a
 * stored XSS hole from the regex version of this).
 */
export function linkifyText(root: Node, { web = true }: { web?: boolean } = {}): HTMLAnchorElement[] {
  const doc = root.ownerDocument ?? (root as Document);
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeValue && MAY_HOLD_URL.test(node.nodeValue) && !insideNoLinkElement(node, root)) texts.push(node as Text);
  }
  const made: HTMLAnchorElement[] = [];
  for (const text of texts) {
    const value = text.data;
    const pieces = doc.createDocumentFragment();
    let last = 0;
    for (const match of value.matchAll(TEXT_URL)) {
      const link = linkFor(value, match, web);
      if (!link) continue;
      const start = match.index ?? 0;
      if (start > last) pieces.append(value.slice(last, start));
      const a = doc.createElement("a");
      a.setAttribute("href", link.href);
      if (/^qortal:/i.test(link.href)) a.setAttribute("class", "qortal-link");
      a.textContent = link.text;
      pieces.append(a);
      made.push(a);
      last = start + link.text.length;
    }
    if (last === 0) continue;
    if (last < value.length) pieces.append(value.slice(last));
    text.replaceWith(pieces);
  }
  return made;
}

/**
 * The old string API, kept for callers that hold sanitised HTML: parses it
 * into an inert document, links the qortal:// text on the DOM and serialises
 * the body again. Pass sanitised HTML only; linking never adds markup beyond
 * the `<a>` it builds, but it does not sanitise either.
 */
export function convertQortalLinks(sanitizedHtml: string): string {
  if (!sanitizedHtml || !/qortal:\/\//i.test(sanitizedHtml)) return sanitizedHtml;
  const doc = new DOMParser().parseFromString(`<body>${sanitizedHtml}</body>`, "text/html");
  linkifyText(doc.body, { web: false });
  return doc.body.innerHTML;
}
