/**
 * Behaviour of the one-line composer (composeRow.tsx): when its buttons stack,
 * and keeping the line being written in view.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Quill } from "react-quill-new";
import { ONE_LINE_GUTTERS } from "./composeRow";

/** The buttons and the field have moved to their places by then. */
const SETTLED_MS = 220;
/** The file dialog of a phone is another app: focus given too early is dropped. */
const BACK_FROM_PICKER_MS = 700;
/** Shrinking back needs this much more room, so a word at the edge can't flip it to and fro. */
const SLACK_PX = 8;

export function useComposeBar(barRef: RefObject<HTMLElement | null>, { enabled, value, fill }: { enabled: boolean; value: string; fill?: "full" | "wide" }) {
  const [stacked, setStacked] = useState(false);
  const stackedRef = useRef(false);
  const [isTyping, setTyping] = useState(false);
  const timer = useRef(0);

  const editor = useCallback(() => {
    const container = barRef.current?.querySelector(".ql-container");
    return container ? (Quill.find(container) as Quill | null) : null;
  }, [barRef]);

  // The field changes height on its own (buttons move, the keyboard comes up,
  // full screen): none of that is an edit, so the editor doesn't scroll.
  const showCursor = useCallback(() => {
    const show = () => {
      const quill = editor();
      if (quill?.hasFocus()) quill.scrollSelectionIntoView();
    };
    show();
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(show, SETTLED_MS);
  }, [editor]);

  const measure = useCallback(() => {
    const root = barRef.current?.querySelector<HTMLElement>(".ql-editor");
    // Not laid out: any answer would be a guess.
    if (!root?.clientWidth) return;
    const [block] = root.children;
    let next = root.children.length > 1 || block?.tagName !== "P" || Boolean(block.querySelector("img"));
    if (!next) {
      const line = parseFloat(getComputedStyle(block).lineHeight) || 24;
      next = block.getBoundingClientRect().height > line * 1.5;
      if (!next && stackedRef.current) {
        const text = document.createRange();
        text.selectNodeContents(block);
        next = text.getBoundingClientRect().width > root.clientWidth - ONE_LINE_GUTTERS - SLACK_PX;
      }
    }
    if (next === stackedRef.current) return;
    stackedRef.current = next;
    setStacked(next);
  }, [barRef]);

  useLayoutEffect(() => {
    if (enabled) measure();
  }, [enabled, measure, value]);

  useEffect(() => {
    const bar = barRef.current;
    if (!enabled || !bar) return;
    // Typing on a phone reaches `value` only when the word ends.
    const onInput = (event: Event) => {
      measure();
      if ((event as InputEvent).isComposing) setTyping(Boolean(bar.querySelector(".ql-editor")?.textContent?.trim()));
    };
    let typed = 0;
    const onWordEnd = () => {
      typed = window.setTimeout(() => setTyping(false), 0);
    };
    bar.addEventListener("input", onInput);
    bar.addEventListener("compositionend", onWordEnd);
    let width = 0;
    const observer =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(() => {
            if (bar.clientWidth !== width) measure();
            width = bar.clientWidth;
            showCursor();
          })
        : null;
    observer?.observe(bar);
    // In full screen only the field gives way to the formatting bar.
    const field = bar.querySelector(".ql-container");
    if (field) observer?.observe(field);
    return () => {
      bar.removeEventListener("input", onInput);
      bar.removeEventListener("compositionend", onWordEnd);
      window.clearTimeout(typed);
      observer?.disconnect();
      window.clearTimeout(timer.current);
    };
  }, [barRef, enabled, measure, showCursor]);

  useEffect(() => {
    if (enabled) showCursor();
  }, [enabled, fill, showCursor, stacked]);

  /** Back from the file dialog: carry on writing where the cursor was. */
  const resumeWriting = useCallback(() => {
    if (!enabled) return;
    const focus = () => {
      const active = document.activeElement;
      // Something else was picked up meanwhile, or a dialog asks a question.
      if (active && active !== document.body && !barRef.current?.contains(active)) return;
      if (!document.querySelector('[role="dialog"]')) editor()?.focus();
    };
    focus();
    window.setTimeout(focus, BACK_FROM_PICKER_MS);
  }, [barRef, editor, enabled]);

  return { stacked: stacked && !fill, /** A word is being composed that `value` doesn't have yet. */ isTyping, resumeWriting };
}
