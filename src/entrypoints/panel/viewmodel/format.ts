/**
 * Presentation formatting shared by every view (M5 §1).
 *
 * All numerals render tabular so aligned columns do not jitter as they
 * update. Nothing here infers or rounds away a fact: an absent duration
 * renders as an honest blank, never as a zero or a spinner.
 */

/** Relative time buckets. `now` is injected so tests need no clock control. */
export function relativeTime(ts: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - ts) / 1000));
  if (seconds < 1) return 'now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

const two = (value: number): string => String(value).padStart(2, '0');

/** Wall clock, 24h, no locale surprises in an aligned column. */
export function absoluteTime(ts: number): string {
  const date = new Date(ts);
  return `${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
}

export function absoluteTimeMs(ts: number): string {
  return `${absoluteTime(ts)}.${String(new Date(ts).getMilliseconds()).padStart(3, '0')}`;
}

export type TimestampMode = 'relative' | 'absolute';

export function timestamp(ts: number | null, mode: TimestampMode, now: number): string {
  if (ts === null) return '';
  return mode === 'relative' ? relativeTime(ts, now) : absoluteTime(ts);
}

/** Durations keep one decimal below a second and drop to seconds above it —
 * `2.4 s` reads faster than `2412.0 ms` in a scanned column. */
export function duration(ms: number | null): string {
  if (ms === null) return '';
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  return `${ms.toFixed(ms < 10 ? 1 : 0)} ms`;
}

export function bytes(value: number | undefined): string {
  if (value === undefined) return '—';
  if (value < 1024) return `${value} B`;
  const kb = value / 1024;
  if (kb < 1024) return `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

/** Short identifier form used in every list; the full value stays in detail
 * headers with a copy affordance beside it. */
export const shortId = (id: string, length = 6): string => id.slice(0, length);

/**
 * A component's name in two parts, for a row too narrow to hold it: `tail` is
 * the last segment with the separator before it (`\ListOrders`, `.item`) and
 * `head` is everything before. The last segment is what tells two components
 * of one namespace apart, so a row cuts `head` and keeps `tail`. A name with
 * no separator inside it has no head. `head + tail` is always the name.
 */
export function splitName(name: string): { head: string; tail: string } {
  const at = Math.max(name.lastIndexOf('\\'), name.lastIndexOf('.'));
  if (at <= 0 || at === name.length - 1) return { head: '', tail: name };
  return { head: name.slice(0, at), tail: name.slice(at) };
}
