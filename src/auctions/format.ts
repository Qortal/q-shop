import { formatDate } from "../i18n/format";
import { t, tn } from "../i18n/i18n";

const WHEN: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };

/** "Sun, Oct 25, 8:00 PM", in this device's time ("" for a time no date can show). */
export function whenText(ms: number): string {
  try {
    return formatDate(ms, WHEN);
  } catch {
    return "";
  }
}

/** "just now", "5 min ago", "3 h ago", then the date. */
export function agoText(ms: number, now: number): string {
  const s = Math.max(0, Math.floor((now - ms) / 1000));
  if (s < 60) return t("just now");
  if (s < 3600) return tn(Math.floor(s / 60), "{n} min ago", "{n} min ago");
  if (s < 86400) return tn(Math.floor(s / 3600), "{n} h ago", "{n} h ago");
  return whenText(ms);
}
