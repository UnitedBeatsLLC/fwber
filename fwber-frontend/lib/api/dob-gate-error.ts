/**
 * DOB-gate error discrimination for the API client (Ruling 1c defect fix,
 * Dec 18, 2026).
 *
 * The backend's hard DOB gate (fwber-backend-ts/src/middleware/dob-gate.ts)
 * answers gated endpoints for a DOB-less account with:
 *     403 { error: 'dob_required', message: '…' }
 * That 403 is NOT an auth failure — the session is valid; the account is
 * simply held at the gate until it provides a date of birth. The API
 * client historically treated EVERY 401/403 as a dead session (clearing
 * fwber_token/fwber_user/auth_token and redirecting to
 * /login?reason=session_expired), so a gated user's first bootstrap call
 * wiped their session and bounced them to login — the gate page could
 * never be reached with a living session. This module is the carve-out:
 * pure, dependency-free predicates the client (and its tests) use to tell
 * the gate's 403 apart from genuine auth death.
 *
 * Second shape (reload defect, browser-verified on v2.3.149, Dec 18,
 * 2026): the gate's middleware PASSES THROUGH any request that carries
 * no usable token, so a bootstrap call that reaches the backend before
 * the API client's ambient token is populated (module-level token /
 * localStorage fallback — e.g. usePhotos → photoAPI.getPhotos, which,
 * unlike its sibling bootstrap calls, passes no explicit token) is
 * answered by `authenticate` with 401 { message: 'Authentication
 * required' } — the backend never saw a token at all. Origin logs from
 * the live pass show exactly that 401 (37-byte body) in the gated
 * bootstrap window in 3 of 4 runs, each followed within seconds by the
 * session_expired wipe; in the 4th run the same call carried the token,
 * got the gate's 403, and no wipe occurred. A token the backend never
 * received is a transport/bootstrap timing failure, NOT session death:
 * when the client DID attach a token and the backend reports none
 * arrived, clearing the session destroys a valid login. That shape is
 * carved out below alongside the gate's 403. Genuine death shapes keep
 * clearing: 401 'Session expired, please log in again' (revoked),
 * 401 'User not found', 403 'Invalid or expired token' (expired/bad JWT).
 */

/** The `error` marker the dob-gate middleware puts in its 403 body. */
export const DOB_GATE_ERROR = 'dob_required'

/**
 * The `message` in the backend `authenticate` middleware's no-token 401
 * (fwber-backend-ts/src/middleware/auth.ts): the request arrived with
 * no usable Authorization token, so the dob-gate passed it through and
 * route auth answered before any session validation happened.
 */
export const MISSING_TOKEN_MESSAGE = 'Authentication required'

/** Where a gated user belongs: the set-once DOB form. */
export const DOB_REQUIRED_PATH = '/dob-required'

/**
 * Surfaces a gated user may legitimately be on when a gated call fails —
 * no forced redirect to the gate page from these. Mirrors the
 * GATE_ALLOWED_PREFIXES in components/DobGate.tsx (the gate page itself,
 * the signed-out auth surfaces, and the public support pages the gate
 * page links to).
 *
 * '/settings/account' joined the list with the deletion exemption
 * (Robert, Dec 20, 2026: "a member can always delete their account").
 * The backend exempts POST /api/profile/delete + /api/users/delete from
 * the gate, but the account page's own bootstrap calls still answer
 * dob_required — without this entry the client would bounce a gated
 * member off the very page that holds the delete form. Only the account
 * page is allowed; the rest of /settings stays gated.
 */
export const DOB_GATE_ALLOWED_PREFIXES: readonly string[] = [
  '/dob-required',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/contact',
  '/help',
  '/settings/account',
]

/**
 * True only for the gate's own 403: status 403 AND a body whose `error`
 * field is exactly 'dob_required'. A bare 403, a 403 with any other
 * body, or a dob_required marker on any other status is NOT the gate.
 */
export function isDobGateError(status: number, data: unknown): boolean {
  if (status !== 403) return false
  if (!data || typeof data !== 'object') return false
  return (data as { error?: unknown }).error === DOB_GATE_ERROR
}

/**
 * True only for the backend's no-token 401: status 401 AND a body whose
 * `message` is exactly 'Authentication required' — `authenticate`
 * answering before any session validation because no usable token
 * arrived. Any other 401 (revoked, user-not-found) is NOT this shape.
 */
export function isMissingTokenError(status: number, data: unknown): boolean {
  if (status !== 401) return false
  if (!data || typeof data !== 'object') return false
  return (data as { message?: unknown }).message === MISSING_TOKEN_MESSAGE
}

/**
 * Whether an error of this status/body means the session is dead and the
 * stored credentials should be cleared (the session_expired flow).
 * Genuine session-death 401s (revoked, user-not-found) and non-gate
 * 403s (invalid/expired JWT): yes. The gate's dob_required 403: never.
 * The no-token 401 ('Authentication required'): never — the backend
 * never received a token, so the response says nothing about the
 * session's validity (see the reload-defect note at the top).
 */
export function shouldClearSession(status: number, data: unknown): boolean {
  if (isDobGateError(status, data)) return false
  if (isMissingTokenError(status, data)) return false
  return status === 401 || status === 403
}

/**
 * Whether a session-RESTORE response (auth-context's /auth/me check on
 * a hard load) should fall back to the cached session instead of
 * clearing stored auth: exactly the two non-death shapes above — the
 * gate's dob_required 403 and the no-token 401. A gated user's restore
 * must survive both so DobGate can route the restored session to
 * /dob-required; genuine death shapes return false here and the caller
 * keeps the existing clear path.
 */
export function isRestoreSurvivableResponse(status: number, data: unknown): boolean {
  return isDobGateError(status, data) || isMissingTokenError(status, data)
}

/** True when `pathname` is one of the surfaces reachable while gated. */
export function isDobGateAllowedPath(pathname: string): boolean {
  return DOB_GATE_ALLOWED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  )
}

/**
 * The redirect the client should perform for this error, if any:
 * '/dob-required' for a gate 403 seen anywhere outside the allowed
 * surfaces; null otherwise (already gated-page/auth/support, or not the
 * gate at all — the caller then follows its normal error path).
 */
export function dobGateRedirectPath(
  pathname: string,
  status: number,
  data: unknown,
): string | null {
  if (!isDobGateError(status, data)) return null
  if (isDobGateAllowedPath(pathname)) return null
  return DOB_REQUIRED_PATH
}
