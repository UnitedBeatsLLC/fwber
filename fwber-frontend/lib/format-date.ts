/**
 * Null-safe date formatting (F2, validation fix train 2026-12-23).
 *
 * Several backend writers omitted created_at on models whose columns had
 * no database default, so rows reached the client with null/missing
 * timestamps and rendered as "Invalid Date" (or 1/1/1970 when a null was
 * coerced through `new Date(null)`). The write side is fixed at the
 * source; these helpers are the read-side guarantee: an absent or
 * unparseable timestamp renders as an empty string / caller fallback,
 * never as "Invalid Date" and never as the epoch.
 */

export function parseValidDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const d = value instanceof Date ? value : new Date(value as any);
  return Number.isFinite(d.getTime()) ? d : null;
}

/** Locale date+time, or '' when the value is missing/unparseable. */
export function formatDateTime(value: unknown): string {
  const d = parseValidDate(value);
  return d ? d.toLocaleString() : '';
}

/** Locale date, or '' when the value is missing/unparseable. */
export function formatDateOnly(value: unknown): string {
  const d = parseValidDate(value);
  return d ? d.toLocaleDateString() : '';
}

/**
 * Relative day label used by list surfaces ('Today', 'Yesterday',
 * 'N days ago', else a short date). Missing/unparseable → fallback.
 */
export function formatRelativeDay(value: unknown, fallback = ''): string {
  const d = parseValidDate(value);
  if (!d) return fallback;
  const now = new Date();
  const diffDays = Math.floor((now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}
