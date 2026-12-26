/**
 * Lets the mouse grab a row that scrolls sideways and slide it, as a finger
 * does: it follows the pointer and glides on when let go. The wheel moves it
 * too. A press that doesn't move stays a click. Touch scrolls by itself.
 */
import { useEffect, type RefObject } from "react";

/** Moving less than this is a click. */
export const DRAG_FROM_PX = 5;
/** The speed at letting go comes from the moves of the last moment. */
const SPEED_WINDOW_MS = 80;
/** The glide loses two thirds of its speed in this time. */
const GLIDE_MS = 260;
const SLOWEST_PX_PER_MS = 0.03;

export function useDragScroll(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    let press: { id: number; x: number; left: number; dragging: boolean; moves: Array<{ x: number; at: number }> } | null = null;
    let frame = 0;
    let wasDragged = false;
    let clickTimer = 0;

    const canSlide = () => row.scrollWidth > row.clientWidth;
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const glide = (start: number) => {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      let speed = start;
      let left = row.scrollLeft;
      let last = performance.now();
      const step = (now: number) => {
        const passed = Math.min(50, Math.max(0, now - last));
        last = now;
        left += speed * passed;
        speed *= Math.exp(-passed / GLIDE_MS);
        row.scrollLeft = left;
        const atEdge = left <= 0 || left >= row.scrollWidth - row.clientWidth;
        frame = !atEdge && Math.abs(speed) > SLOWEST_PX_PER_MS ? requestAnimationFrame(step) : 0;
      };
      if (Math.abs(speed) > SLOWEST_PX_PER_MS) frame = requestAnimationFrame(step);
    };

    const onEnter = () => row.toggleAttribute("data-can-slide", canSlide());
    const onDown = (event: PointerEvent) => {
      stop();
      wasDragged = false;
      press = null;
      if (event.pointerType !== "mouse" || event.button !== 0 || !canSlide()) return;
      press = { id: event.pointerId, x: event.clientX, left: row.scrollLeft, dragging: false, moves: [] };
    };
    const onMove = (event: PointerEvent) => {
      if (!press || event.pointerId !== press.id) return;
      // Let go outside the window before the drag had begun.
      if (!event.buttons) {
        onEnd(event);
        return;
      }
      const moved = event.clientX - press.x;
      if (!press.dragging) {
        if (Math.abs(moved) < DRAG_FROM_PX) return;
        press.dragging = true;
        row.setAttribute("data-sliding", "");
        // From here on the row gets the pointer, also outside of it.
        row.setPointerCapture?.(event.pointerId);
      }
      row.scrollLeft = press.left - moved;
      press.moves = [...press.moves.filter(move => event.timeStamp - move.at < SPEED_WINDOW_MS), { x: event.clientX, at: event.timeStamp }];
    };
    const onEnd = (event: PointerEvent) => {
      if (!press || event.pointerId !== press.id) return;
      const { dragging, moves } = press;
      press = null;
      if (!dragging) return;
      row.removeAttribute("data-sliding");
      // The click that ends a drag picks nothing. Some browsers send none.
      wasDragged = true;
      window.clearTimeout(clickTimer);
      clickTimer = window.setTimeout(() => {
        wasDragged = false;
      }, 0);
      if (event.type !== "pointerup") return;
      const recent = moves.filter(move => event.timeStamp - move.at < SPEED_WINDOW_MS);
      const first = recent[0];
      if (first && event.timeStamp > first.at) glide((first.x - event.clientX) / (event.timeStamp - first.at));
    };
    const onClick = (event: MouseEvent) => {
      if (!wasDragged) return;
      wasDragged = false;
      event.preventDefault();
      event.stopPropagation();
    };
    const onWheel = (event: WheelEvent) => {
      stop();
      // A mouse wheel only turns up and down.
      if (event.deltaX || !event.deltaY || !canSlide()) return;
      event.preventDefault();
      row.scrollLeft += event.deltaY;
    };

    row.addEventListener("pointerenter", onEnter);
    row.addEventListener("pointerdown", onDown);
    row.addEventListener("pointermove", onMove);
    row.addEventListener("pointerup", onEnd);
    row.addEventListener("pointercancel", onEnd);
    row.addEventListener("lostpointercapture", onEnd);
    row.addEventListener("click", onClick, true);
    row.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      stop();
      window.clearTimeout(clickTimer);
      row.removeEventListener("pointerenter", onEnter);
      row.removeEventListener("pointerdown", onDown);
      row.removeEventListener("pointermove", onMove);
      row.removeEventListener("pointerup", onEnd);
      row.removeEventListener("pointercancel", onEnd);
      row.removeEventListener("lostpointercapture", onEnd);
      row.removeEventListener("click", onClick, true);
      row.removeEventListener("wheel", onWheel);
    };
  }, [ref]);
}

/** Its look: a hand over the row, closed while it slides. */
export const dragScrollSx = {
  userSelect: "none",
  "&[data-can-slide]": { cursor: "grab" },
  "&[data-sliding], &[data-sliding] *": { cursor: "grabbing !important" },
} as const;
