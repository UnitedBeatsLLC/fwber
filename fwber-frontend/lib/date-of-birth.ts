/**
 * Date-of-birth value helpers for the profile/onboarding editors.
 *
 * THE DAY-DROP BUG (found in the Dec 18, 2026 ages verification): the
 * editors derived their Month/Day/Year dropdown values with
 * `formData.date_of_birth.split('-')`, but the profile API returns the
 * stored DOB as a full ISO datetime (`1990-06-15T00:00:00.000Z`). The
 * split produced the day token `15T00:00:00.000Z`, which matches no
 * <option value="15"> — month and year survived, the day silently
 * rendered blank (this is how Robert's own profile lost its day).
 *
 * These helpers are the single normalization point: every load path runs
 * the API value through `toDobInputValue` before it reaches form state,
 * and the dropdowns read/write through `splitDob`/`buildDob`, so a
 * datetime can never reach the split again. Pure + dependency-free (like
 * lib/parity.ts) so the contract tests run under plain `node --test`.
 */

const DATE_HEAD_RE = /^(\d{4})-(\d{2})-(\d{2})/

/**
 * Normalize any date-ish value to a strict `YYYY-MM-DD` string suitable
 * for form state and <input type="date">. Accepts a Date, a date-only
 * string, or an ISO datetime string (only its date part is the DOB).
 * Returns '' for null/garbage and for impossible dates (e.g. Feb 31).
 */
export function toDobInputValue(value: unknown): string {
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return ''
    return value.toISOString().split('T')[0] as string
  }
  if (typeof value !== 'string') return ''
  const match = value.match(DATE_HEAD_RE)
  if (!match) return ''
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const check = new Date(Date.UTC(year, month - 1, day))
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return ''
  }
  return `${match[1]}-${match[2]}-${match[3]}`
}

export interface DobParts {
  year: string
  month: string
  day: string
}

/** Split a DOB value into zero-padded dropdown parts ('' when unset). */
export function splitDob(value: unknown): DobParts {
  const normalized = toDobInputValue(value)
  if (!normalized) return { year: '', month: '', day: '' }
  const [year, month, day] = normalized.split('-') as [string, string, string]
  return { year, month, day }
}

/**
 * Reassemble a `YYYY-MM-DD` string from dropdown parts, filling any
 * still-unset component the way the editors always have: month/day
 * default to '01' and the year to `fallbackYear` (the editors pass
 * currentYear - 18, the oldest selectable year).
 */
export function buildDob(parts: Partial<DobParts>, fallbackYear: string): string {
  const year = parts.year || fallbackYear
  const month = parts.month || '01'
  const day = parts.day || '01'
  return `${year}-${month}-${day}`
}
