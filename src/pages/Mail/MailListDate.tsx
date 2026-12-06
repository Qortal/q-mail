/**
 * A message's date in a list (inbox, archive, sent, alias inboxes, search
 * results, sender groups, threads, drafts): the weekday, day, month and
 * time, with the year when it isn't this year (readerTime.ts), as in the
 * reader.
 *
 * Beside a row's two lines of text the date is `stacked`, the day over the
 * time, so the name and the subject keep their room on a phone; a row that
 * lays out as one line of columns (`inlineFrom`, a container query) puts it
 * back on one line.
 *
 * The detail, the full timestamp and how long ago, is the date's `title`:
 * the browser shows it on hover and hides it when the pointer leaves, so it
 * can't be left open, and a long list mounts nothing for it. A tap with a
 * finger or a pen shows how long ago and the time with seconds in place of
 * the date for a few seconds, instead of opening the row; nothing floats over
 * the list. A tap anywhere else in the row still opens it, and a mouse click
 * on the date opens the row too. Which it was is read from the press itself
 * (the pointer type), not from the device, so a touch laptop or a phone that
 * reports hover gets the right one. Keyboard and screen-reader users get the
 * date in the row's own label (spokenMailDate), so the date itself is not a
 * separate stop.
 */
import { useEffect, useRef, useState } from "react";
import type React from "react";
import { Typography, type SxProps, type Theme } from "@mui/material";
import { exactMailTime, mailDateAge, mailDateDetail, readerMailDateParts } from "./readerTime";
import { mailDateTime } from "./MessageDate";

/** How long a tapped date keeps its detail open. */
export const TAP_DETAIL_MS = 4000;

export interface MailListDateProps {
  timestamp: number | string | undefined | null;
  /** Unread: the theme's primary colour and a heavier weight. */
  emphasis?: boolean;
  /** Put before the detail, e.g. "Latest: " on a sender group, "Saved " on a draft. */
  detailPrefix?: string;
  /** The day above the time, right-aligned: a column beside two lines of text. */
  stacked?: boolean;
  /** A container or media query (`@container …`) in which a stacked date goes back on one line. */
  inlineFrom?: string;
  sx?: SxProps<Theme>;
}

const STACKED = {
  display: "inline-block",
  textAlign: "right",
  "& [data-date-day], & [data-date-time]": { display: "block" },
  // The day lines up with a row's first line (1rem text), the time with its second.
  "& [data-date-day]": { lineHeight: "1.3rem" },
  "& [data-date-time]": { lineHeight: "1.2rem" },
  "& [data-date-sep]": { display: "none" },
} as const;

const INLINE = {
  display: "inline",
  textAlign: "left",
  "& [data-date-day], & [data-date-time], & [data-date-sep]": { display: "inline", lineHeight: 1.3 },
} as const;

export function MailListDate({
  timestamp,
  emphasis = false,
  detailPrefix = "",
  stacked = false,
  inlineFrom,
  sx,
}: MailListDateProps) {
  // How long ago, worked out when the date was tapped ("" when not showing).
  const [age, setAge] = useState("");
  const timer = useRef<number | undefined>(undefined);
  // Whether the press that ends in the next click was a finger or a pen.
  const tapPress = useRef(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const parts = readerMailDateParts(timestamp);
  const dateTime = mailDateTime(timestamp);
  if (!parts || !dateTime) return null;

  const onPointerDown = (event: React.PointerEvent) => {
    tapPress.current = event.pointerType !== "mouse";
  };
  // A tap is the date's own: it neither starts the row's ripple or long-press
  // menu nor opens the row. A mouse press goes on to the row.
  const keepTapFromRow = (event: React.SyntheticEvent) => {
    if (tapPress.current) event.stopPropagation();
  };
  const onClick = (event: React.MouseEvent) => {
    if (!tapPress.current) return;
    tapPress.current = false;
    event.stopPropagation();
    event.preventDefault();
    window.clearTimeout(timer.current);
    if (age) {
      setAge("");
      return;
    }
    setAge(mailDateAge(timestamp, Date.now(), true) || exactMailTime(timestamp));
    timer.current = window.setTimeout(() => setAge(""), TAP_DETAIL_MS);
  };

  const day = age || parts.day;
  const time = age ? exactMailTime(timestamp) : parts.time;

  return (
    <Typography
      component="time"
      dateTime={dateTime}
      title={`${detailPrefix}${mailDateDetail(timestamp)}`}
      data-list-date=""
      data-showing-age={age ? "" : undefined}
      onPointerDown={onPointerDown}
      onMouseDown={keepTapFromRow}
      onTouchStart={event => {
        // Only a finger fires touchstart: the row's long press stays off the date.
        tapPress.current = true;
        event.stopPropagation();
      }}
      onClick={onClick}
      sx={[
        {
          flexShrink: 0,
          fontSize: "0.875rem",
          lineHeight: 1.3,
          whiteSpace: "nowrap",
          fontWeight: emphasis ? 600 : 400,
          color: emphasis ? "primary.main" : "text.secondary",
        },
        stacked ? STACKED : INLINE,
        stacked && inlineFrom ? { [inlineFrom]: INLINE } : {},
        ...(sx === undefined ? [] : Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {/* textContent reads "Sun 2 Aug, 08:58" in both forms; the comma only shows on one line. */}
      <span data-date-day="">
        {day}
        <span data-date-sep="">, </span>
      </span>
      <span data-date-time="">{time}</span>
    </Typography>
  );
}
