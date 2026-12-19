// Age computation and the 18+ registration gate.
//
// Robert's order, Dec 18, 2026: "FWBer needs ages! add them!"
//
// Before this module, fwber collected no date of birth at registration at
// all, and the age figures shown in profiles/matching were computed ad hoc
// from the optional profile field `user_profiles.date_of_birth` (crude
// year-subtraction in matches.ts/location.ts, a 365.25-day divisor in
// user.ts/profile.ts). This module is the single exact implementation used
// by the registration gate; dates are handled in UTC because DOB is stored
// as a date-only column (@db.Date).

/** Minimum age required to hold a fwber account. */
export const MINIMUM_AGE = 18;

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Parse a strict YYYY-MM-DD date of birth into a UTC-midnight Date.
 * Accepts a Date instance as-is. Returns null for anything else, for
 * malformed strings, and for overflow dates (e.g. 2000-02-31).
 */
export function parseDateOfBirth(value: unknown): Date | null {
  if (value instanceof Date) {
    return isNaN(value.getTime()) ? null : value;
  }
  if (typeof value !== 'string' || !DATE_ONLY_RE.test(value)) {
    return null;
  }
  const parts = value.split('-').map(Number);
  const year = parts[0] as number;
  const month = parts[1] as number;
  const day = parts[2] as number;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

/**
 * Exact age in whole years on `now` (defaults to the current instant).
 * Birthday-aware: the age increments on the birthday itself, not on
 * January 1st and not by a 365.25-day approximation.
 */
export function computeAge(dateOfBirth: Date, now: Date = new Date()): number {
  let age = now.getUTCFullYear() - dateOfBirth.getUTCFullYear();
  const monthDiff = now.getUTCMonth() - dateOfBirth.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < dateOfBirth.getUTCDate())) {
    age -= 1;
  }
  return age;
}

/** True when the person born on `dateOfBirth` is at least `minimumAge` old. */
export function isAtLeastAge(
  dateOfBirth: Date,
  minimumAge: number = MINIMUM_AGE,
  now: Date = new Date()
): boolean {
  return computeAge(dateOfBirth, now) >= minimumAge;
}
