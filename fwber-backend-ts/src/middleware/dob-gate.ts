import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import prisma from "../lib/prisma.js";
import { getProfileDob } from "../lib/dob.js";

// ─── Ruling 1c: the hard DOB gate (Robert, Dec 18, 2026) ────────────────────
//
// An authenticated account with NO date of birth on file may use nothing
// beyond the DOB form until it provides one that passes the 18+ check.
// The old DobRetrofillBanner only *asked*; this gate *enforces*, at the
// API layer, because a frontend redirect alone is a sieve — the API would
// keep serving a DOB-less account to anything that asked.
//
// Mounted globally on /api BEFORE the route mounts (src/index.ts), because
// `authenticate` runs per-route, too late to hold the whole surface.
//
// Pass-through cases (the route's own auth then decides):
//   - no Bearer token, an invalid/expired token, or a token for a user
//     that no longer exists;
//   - a REVOKED token (issued before token_valid_after — logout bumps it):
//     `authenticate` answers 401, the gate must not mask that with a 403;
//   - non-member tokens (e.g. venue-portal JWTs, role 'venue'): venue
//     accounts are EXCLUDED from the DOB regime by Robert's ruling (a),
//     Dec 18, 2026, and are not rows in `users` at all.
//
// Exempt paths (reachable while gated) — the cure must stay reachable:
//   /auth/*                  sign-in, registration, logout, wallet login,
//                            federated verify, 2FA challenge initiation
//   /two-factor-challenge    mounted separately from /auth (index.ts)
//   /onboarding/status       the frontend DobGate reads has_dob from here
//   /profile/date-of-birth   the set-once DOB submission (this router is
//   /users/date-of-birth     mounted under both prefixes — same endpoint)
//   /profile/delete          account deletion — EXEMPT by Robert's ruling
//   /users/delete            (Dec 20, 2026): "a member can always delete
//                            their account." The exit must stay reachable
//                            even for an account that never provided a
//                            DOB; the route's own authentication +
//                            password confirmation still apply in full.
//   /config, /health, /public  anonymous/bootstrap surfaces
// EVERYTHING else authenticated is gated, including /onboarding/complete
// and profile POST/PUT: the dedicated endpoint above is the single
// set-once write path.
//
// Known boundary: the Socket.io handshake (src/socket.ts) authenticates
// over the websocket upgrade, not HTTP /api, so this middleware does not
// cover live socket connections for a DOB-less account. Documented here
// per the ruling's implementation report; closing it is a separate pass.

const EXEMPT_EXACT = new Set([
	"/onboarding/status",
	"/profile/date-of-birth",
	"/users/date-of-birth",
	"/profile/delete",
	"/users/delete",
	"/two-factor-challenge",
]);

const EXEMPT_PREFIXES = ["/auth", "/config", "/health", "/public"];

export function isDobGateExempt(path: string): boolean {
	if (EXEMPT_EXACT.has(path)) return true;
	return EXEMPT_PREFIXES.some(
		(prefix) => path === prefix || path.startsWith(prefix + "/"),
	);
}

export const requireDateOfBirth = async (
	req: Request,
	res: Response,
	next: NextFunction,
) => {
	try {
		if (isDobGateExempt(req.path)) return next();

		const authHeader = req.headers.authorization;
		const token = authHeader && authHeader.split(" ")[1];
		if (!token) return next();

		let decoded: { id?: number; role?: string; iat?: number };
		try {
			decoded = jwt.verify(
				token,
				process.env.JWT_SECRET || "secret",
			) as typeof decoded;
		} catch {
			return next(); // invalid/expired — route auth answers 401/403
		}
		if (!decoded?.id) return next();
		if (decoded.role && decoded.role !== "user" && decoded.role !== "admin") {
			return next(); // non-member token scopes (venues) — excluded by ruling
		}

		const user = await prisma.users.findUnique({
			where: { id: BigInt(decoded.id) },
			include: { user_profiles: true },
		});
		if (!user) return next();

		// Revocation pass-through, mirroring middleware/auth.ts.
		const cutoff = user.token_valid_after
			? new Date(user.token_valid_after).getTime()
			: 0;
		if ((decoded.iat ?? 0) * 1000 < cutoff) return next();

		const profile = Array.isArray(user.user_profiles)
			? user.user_profiles[0]
			: user.user_profiles;
		if (getProfileDob(profile)) return next();

		return res.status(403).json({
			error: "dob_required",
			message:
				"Please add your date of birth to continue — fwber is for adults 18 and over.",
		});
	} catch {
		// The gate must never take the API down with it; route auth and the
		// route handlers still run, and a DB failure surfaces there as it
		// would without the gate.
		return next();
	}
};
