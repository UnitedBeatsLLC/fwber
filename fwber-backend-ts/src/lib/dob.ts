// Date-of-birth gate + immutability helpers.
//
// Robert's ages rulings, Dec 18, 2026:
//   1c — an account with NO date of birth on file is hard-gated: it can
//        reach only the DOB form (and auth/session plumbing) until an
//        adult DOB is set. Enforced by src/middleware/dob-gate.ts.
//   2c — a date of birth, once set, is IMMUTABLE through the API. Every
//        profile write path runs enforceDobImmutability(): a different
//        date is rejected with a pointer to support; the same date is a
//        no-op (whole-form saves keep working); setting a DOB where none
//        exists is validated (parseable + 18+) and allowed exactly once.
//   3a — every account-creation path is gated: email registration collects
//        and checks DOB up front (Dec 18 build); wallet auto-provisioning
//        and federated verify create DOB-less accounts, which the 1c gate
//        then holds. Venue accounts are excluded by Robert's ruling (a).

import { parseDateOfBirth, isAtLeastAge } from "./age.js";

/** Shown when a user tries to change a DOB that is already on file (2c). */
export const DOB_IMMUTABLE_MESSAGE =
	"Your date of birth is set and can't be changed here — please contact support if it needs correcting.";

/** Same wording as the registration gate (AuthService.registerUser). */
export const DOB_UNDERAGE_MESSAGE = "You must be 18 or older to join fwber";

export const DOB_INVALID_MESSAGE = "Please provide a valid date of birth.";

/**
 * Normalize a DOB-ish value to a Date. Accepts a Date, a strict YYYY-MM-DD
 * string, or an ISO datetime string (the profile API returns
 * `1990-06-15T00:00:00.000Z`; only its date part is the DOB). Returns null
 * for anything else and for impossible dates.
 */
export function normalizeDob(value: unknown): Date | null {
	if (value instanceof Date) {
		return isNaN(value.getTime()) ? null : value;
	}
	if (typeof value === "string") {
		const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
		if (match) return parseDateOfBirth(match[1] as string);
	}
	return null;
}

/**
 * The stored DOB for a profile row: the canonical `date_of_birth` column,
 * falling back to the legacy `birthdate` mirror (profile.ts keeps the two
 * in sync on every write).
 */
export function getProfileDob(profile: any): Date | null {
	if (!profile || typeof profile !== "object") return null;
	return normalizeDob(profile.date_of_birth) ?? normalizeDob(profile.birthdate);
}

/** YYYY-MM-DD rendering of a normalized DOB (UTC — DOB is a date-only value). */
export function dobToDateString(dob: Date): string {
	return dob.toISOString().split("T")[0] as string;
}

export type DobEnforcement =
	| { ok: true; strip: boolean }
	| { ok: false; status: number; message: string };

/**
 * Apply ruling 2c to a pending profile write.
 *
 * `data` is the sanitized update payload a route is about to persist; the
 * DOB may arrive under `date_of_birth` and/or its `birthdate` mirror.
 * Returns:
 *   { ok: true, strip: false } — no DOB in the payload, or a first-time
 *     set that passed validation; the route proceeds (and should persist
 *     the normalized value under both columns).
 *   { ok: true, strip: true } — the payload repeats the stored DOB (or
 *     carries a null): the route must delete both DOB keys from `data`
 *     and proceed with the rest of the write as a no-op for DOB.
 *   { ok: false, status, message } — reject the whole write: 409 with the
 *     support pointer for a change attempt against a set DOB, 400 for an
 *     invalid or under-18 first-time set.
 */
export function enforceDobImmutability(
	existingProfile: any,
	data: Record<string, any>,
): DobEnforcement {
	const hasDobKey = "date_of_birth" in data || "birthdate" in data;
	if (!hasDobKey) return { ok: true, strip: false };

	const rawIncoming = data.date_of_birth ?? data.birthdate;
	if (rawIncoming === undefined || rawIncoming === null) {
		// A null/absent DOB never clears or changes anything.
		return { ok: true, strip: true };
	}

	const existingDob = getProfileDob(existingProfile);
	const incomingDob = normalizeDob(rawIncoming);

	if (existingDob) {
		if (
			incomingDob &&
			dobToDateString(incomingDob) === dobToDateString(existingDob)
		) {
			return { ok: true, strip: true };
		}
		return { ok: false, status: 409, message: DOB_IMMUTABLE_MESSAGE };
	}

	// Set-when-null: the one permitted write. Validate like registration.
	if (!incomingDob) {
		return { ok: false, status: 400, message: DOB_INVALID_MESSAGE };
	}
	if (!isAtLeastAge(incomingDob)) {
		return { ok: false, status: 400, message: DOB_UNDERAGE_MESSAGE };
	}
	return { ok: true, strip: false };
}
