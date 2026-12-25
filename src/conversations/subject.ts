/**
 * Topics are normalised subjects: "Re: Fwd: RE[2]:  Plans " and "Plans" are
 * the same topic. Pure, no framework and no DOM.
 */

/** Reply and forward prefixes of common mail programs (English, German, Scandinavian, French, Polish). */
const PREFIX = /^(?:re|fwd|fw|aw|wg|sv|tr|odp|pd)\s*(?:\[\d{1,3}\]|\(\d{1,3}\))?\s*[:\uFF1A]\s*/i;
/** A counter such as "[2]" left in front of the subject. A year ("[2026] budget") is not one. */
const COUNTER = /^\[\d{1,3}\]\s*/;

/** The label of the topic for mail without a subject. */
export const NO_SUBJECT_LABEL = "(no subject)";

/** The subject without any reply or forward prefixes, counters and extra spaces; "" when nothing is left. */
export function stripSubject(subject: unknown): string {
  let text = typeof subject === "string" ? subject.normalize("NFC").replace(/\s+/g, " ").trim() : "";
  for (;;) {
    const next = text.replace(PREFIX, "").replace(COUNTER, "").trim();
    if (next === text) return text;
    text = next;
  }
}

/** What two subjects must share to be one topic; "" is the "(no subject)" topic. */
export const subjectKey = (subject: unknown): string => stripSubject(subject).toLowerCase();

/** The topic's name as shown, in the subject's own spelling. */
export const topicLabel = (subject: unknown): string => stripSubject(subject) || NO_SUBJECT_LABEL;
