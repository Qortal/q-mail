/** Short dates for the conversation list and the day lines in a feed. Pure. */
import { calendarDaysBetween, formatDatePattern } from "../utils/time";

const validDate = (timestamp: number): Date | null => {
  const date = new Date(timestamp);
  return timestamp > 0 && !Number.isNaN(date.getTime()) ? date : null;
};

/** One value per calendar day, local time. */
export const dayKey = (timestamp: number): string => {
  const date = validDate(timestamp);
  return date ? formatDatePattern(date, "YYYY-MM-DD") : "";
};

/** "Today", "Yesterday", "Sunday 2 August", with the year when it is another one. */
export function dayLabel(timestamp: number, now: number): string {
  const date = validDate(timestamp);
  if (!date) return "";
  const today = new Date(now);
  const days = calendarDaysBetween(date, today);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return formatDatePattern(date, date.getFullYear() === today.getFullYear() ? "dddd D MMMM" : "dddd D MMMM YYYY");
}

/** "14:03" today, "Yesterday", "Sun" this week, then "2 Aug" or "2 Aug 2025". */
export function listTime(timestamp: number, now: number): string {
  const date = validDate(timestamp);
  if (!date) return "";
  const today = new Date(now);
  const days = calendarDaysBetween(date, today);
  if (days <= 0) return formatDatePattern(date, "HH:mm");
  if (days === 1) return "Yesterday";
  if (days < 7) return formatDatePattern(date, "ddd");
  return formatDatePattern(date, date.getFullYear() === today.getFullYear() ? "D MMM" : "D MMM YYYY");
}
