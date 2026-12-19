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
 */

/** The `error` marker the dob-gate middleware puts in its 403 body. */
export const DOB_GATE_ERROR = 'dob_required'

/** Where a gated user belongs: the set-once DOB form. */
export const DOB_REQUIRED_PATH = '/dob-required'

/**
 * Surfaces a gated user may legitimately be on when a gated call fails —
 * no forced redirect to the gate page from these. Mirrors the
 * GATE_ALLOWED_PREFIXES in components/DobGate.tsx (the gate page itself,
 * the signed-out auth surfaces, and the public support pages the gate
 * page links to).
 */
export const DOB_GATE_ALLOWED_PREFIXES: readonly string[] = [
  '/dob-required',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/contact',
  '/help',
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
 * Whether an error of this status/body means the session is dead and the
 * stored credentials should be cleared (the session_expired flow).
 * Genuine 401s and non-gate 403s: yes. The gate's 403: never.
 */
export function shouldClearSession(status: number, data: unknown): boolean {
  if (isDobGateError(status, data)) return false
  return status === 401 || status === 403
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
