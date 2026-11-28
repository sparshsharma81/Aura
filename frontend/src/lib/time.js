const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Short relative time for inbox previews: "now", "5m", "3h", "2d", "4w", or a date. */
export const formatShortAgo = (value) => {
  if (!value) return '';
  const diff = Date.now() - new Date(value).getTime();
  if (diff < MINUTE) return 'now';
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}m`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h`;
  if (diff < 7 * DAY) return `${Math.floor(diff / DAY)}d`;
  if (diff < 30 * DAY) return `${Math.floor(diff / (7 * DAY))}w`;
  return new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

/** Clock time, e.g. "14:05". */
export const formatClock = (value) =>
  new Date(value).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** Separator label between messages from different days: "Today", "Yesterday", or a date. */
export const formatDayLabel = (value) => {
  const date = new Date(value);
  const today = new Date();
  const startOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(today) - startOf(date)) / DAY);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return date.toLocaleDateString(undefined, {
    weekday: days < 7 ? 'long' : undefined,
    day: 'numeric',
    month: 'short',
    year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
  });
};

/** True when two timestamps fall on different calendar days. */
export const isDifferentDay = (a, b) => new Date(a).toDateString() !== new Date(b).toDateString();

/** True when two messages are far enough apart to show a time separator. */
export const isLongGap = (a, b, gapMs = HOUR) => Math.abs(new Date(b) - new Date(a)) > gapMs;
