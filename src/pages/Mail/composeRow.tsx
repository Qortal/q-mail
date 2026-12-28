/**
 * The look shared by the bar under a conversation and the composer it turns
 * into: one rounded field with its buttons in the corners. On one line attach
 * and formatting stand side by side, and discard beside send; once the text
 * wraps they close ranks, one over the other, and the text gets the width.
 * Only offsets change, so every button slides to its place and the field never
 * jumps under the cursor. Its own file: the bar doesn't pull in the composer.
 */
import { Box, type Theme } from "@mui/material";

const BUTTON = 44;
const EDGE = 1;
const APP_HEIGHT = "var(--qmail-app-height, 100dvh)";
const MOVE = "180ms cubic-bezier(0.2, 0, 0, 1)";
export const FIELD_RADIUS = "23px";
/** Buttons on both sides of one line of text, with discard and send showing. */
export const ONE_LINE_GUTTERS = 4 * BUTTON + 16;

/** Room around the field, in the bar and in the composer alike. */
export const composeRowSx = {
  px: 1,
  pt: 1,
  pb: "calc(env(safe-area-inset-bottom, 0px) + 8px)",
} as const;

export const fieldSx = {
  minHeight: BUTTON + 2 * EDGE,
  borderRadius: FIELD_RADIUS,
  border: "1px solid var(--qmail-compose-divider)",
  backgroundColor: "var(--qmail-compose-surface)",
} as const;

/** `data-filled`: something to send. `data-stacked`: more than one line. `data-fill`: takes all the space there is. */
export const composeBarSx = (theme: Theme) => ({
  position: "relative",
  display: "flex",
  flexDirection: "column",
  minHeight: 0,
  "& .quill": {
    display: "flex",
    flexDirection: "column",
    flex: "0 1 auto",
    // Never lower than its buttons (over texteditor.css, which allows 0).
    minHeight: `${BUTTON + 2 * EDGE}px !important`,
    transition: `min-height ${MOVE}`,
  },
  "& .ql-container.ql-snow": { flex: "1 1 auto", height: "auto", minHeight: 0, display: "flex", flexDirection: "column", borderRadius: FIELD_RADIUS, backgroundColor: "var(--qmail-compose-surface)" },
  "& .ql-container.ql-snow:focus-within": { borderColor: `${theme.palette.primary.main} !important` },
  "& .ql-editor": {
    flex: "1 1 auto",
    height: "auto",
    minHeight: BUTTON,
    // Of the height above a phone's keyboard, which vh leaves out.
    maxHeight: `min(16rem, calc(${APP_HEIGHT} * 0.34))`,
    padding: `10px 16px 10px ${2 * BUTTON + 6}px !important`,
    fontSize: "1.0625rem",
    lineHeight: "24px",
    caretColor: "currentColor",
    scrollbarWidth: "thin",
    overscrollBehavior: "contain",
  },
  "& .ql-editor.ql-blank::before": {
    left: 2 * BUTTON + 6,
    right: 16,
    color: "var(--qmail-compose-placeholder)",
    fontStyle: "normal",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  "&[data-filled] .ql-editor": { paddingRight: `${2 * BUTTON + 6}px !important` },
  "&[data-stacked]": {
    "& .quill": { minHeight: `${2 * BUTTON + 2 * EDGE}px !important` },
    "& .ql-editor": { paddingLeft: `${BUTTON + 6}px !important`, paddingRight: `${BUTTON + 6}px !important` },
    "& .ql-editor.ql-blank::before": { left: BUTTON + 6 },
  },

  "& [data-slot]": {
    position: "absolute",
    zIndex: 1,
    bottom: EDGE,
    transition: ["left", "right", "bottom", "opacity", "transform"].map(name => `${name} ${MOVE}`).join(", "),
  },
  "& [data-slot=attach]": { left: EDGE },
  "& [data-slot=format]": { left: EDGE + BUTTON },
  "& [data-slot=discard]": { right: EDGE + BUTTON },
  "& [data-slot=send]": { right: EDGE },
  "&[data-stacked] [data-slot=attach]": { bottom: EDGE + BUTTON },
  "&[data-stacked] [data-slot=format]": { left: EDGE },
  "&[data-stacked] [data-slot=discard]": { right: EDGE, bottom: EDGE + BUTTON },
  // They come with the first character and leave with the last.
  "&:not([data-filled]) :is([data-slot=discard], [data-slot=send])": {
    opacity: 0,
    transform: "scale(0.4)",
    visibility: "hidden",
    transition: `opacity ${MOVE}, transform ${MOVE}, visibility 0s linear 180ms`,
  },

  "& .qmail-toolbar": {
    position: "relative",
    zIndex: 2,
    flexShrink: 0,
    maxHeight: `calc(${APP_HEIGHT} * 0.34)`,
    overflowY: "auto",
    overscrollBehavior: "contain",
  },
  // Fixed, or the bar would cut its lists off. No offsets: they open at their
  // own place, below their button, or above it where the text is at the bottom.
  "& .qmail-toolbar .ql-picker.ql-expanded .ql-picker-options": {
    position: "fixed",
    top: "auto",
    maxHeight: `min(240px, calc(${APP_HEIGHT} * 0.42))`,
    overflowY: "auto",
  },
  "&[data-fill=wide] .qmail-toolbar .ql-picker.ql-expanded .ql-picker-options": { bottom: 4 },
  "&:not([data-fill]) .qmail-toolbar .ql-picker.ql-expanded .ql-picker-options": { transform: `translateY(calc(-100% - ${BUTTON}px))` },

  "&[data-fill]": {
    flex: "1 1 auto",
    "& .quill": { flex: "1 1 0" },
    "& .ql-editor": { maxHeight: "none" },
  },
  "&[data-fill=full]": {
    "& .quill": { marginBottom: `${BUTTON + 8}px` },
    "& .ql-editor": { padding: "14px 16px !important" },
    "& .ql-editor.ql-blank::before": { left: 16 },
  },
  "@media (prefers-reduced-motion: reduce)": { "& .quill, & [data-slot]": { transition: "none !important" } },
}) as const;

/** The name of a new topic, as wide as the text below it. */
export const subjectFieldSx = { ...fieldSx, px: "16px", mt: 0.5, "&.Mui-focused": { borderColor: "primary.main" } } as const;

export const roundButtonSx = { width: BUTTON, height: BUTTON, color: "text.secondary" } as const;

export const sendButtonSx = (theme: Theme) => ({
  width: BUTTON,
  height: BUTTON,
  color: theme.palette.primary.contrastText,
  backgroundColor: theme.palette.primary.main,
  "&:hover": { backgroundColor: theme.palette.primary.dark },
  "&.Mui-disabled": { color: theme.palette.text.disabled, backgroundColor: theme.palette.action.disabledBackground },
});

/** Pressing a button of the composer keeps the cursor, and a phone's keyboard, where they are. */
export const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault();

export const FormattingIcon = () => (
  <Box component="span" aria-hidden sx={{ fontSize: "1.1rem", fontWeight: 600, lineHeight: 1 }}>
    Aa
  </Box>
);
