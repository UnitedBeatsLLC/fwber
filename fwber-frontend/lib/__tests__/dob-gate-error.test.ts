/**
 * Contract tests for lib/api/dob-gate-error.ts — the DOB-gate carve-out
 * in the API client (Ruling 1c defect fix, Dec 18, 2026).
 *
 * Zero-dep harness: Node's built-in `node --test` with native TypeScript
 * type stripping, same as lib/__tests__/date-of-birth.test.ts. Run with:
 *   node --test --experimental-strip-types "lib/__tests__/*.test.ts"
 *
 * The defect: the backend dob-gate middleware answers gated endpoints
 * with 403 { error: 'dob_required' }, and the API client treated every
 * 401/403 as a dead session — clearing fwber_token/fwber_user/auth_token
 * and redirecting to /login?reason=session_expired. A DOB-less user's
 * first bootstrap call wiped their session (8/8 live attempts), so the
 * /dob-required gate page was unreachable with a living session.
 *
 * Pinned contracts (these predicates ARE the client's session decision —
 * ApiError.isAuthError delegates to shouldClearSession, and the request
 * handler's clearing branch is guarded by it, while the redirect branch
 * is driven by dobGateRedirectPath):
 *  - a 403 with the dob_required body: NOT a session-clearing error,
 *    and it routes to /dob-required from app surfaces;
 *  - a plain 403 without the marker: still session-clearing, no gate
 *    redirect (the old path, unchanged);
 *  - a 401: still session-clearing, no gate redirect (unchanged);
 *  - the marker on any other status, or a malformed body: not the gate;
 *  - no gate redirect from surfaces reachable while gated (the gate
 *    page itself, /login, /contact, /help, …) — no redirect loops.
 *
 * Reload defect (browser-verified on v2.3.149, Dec 18, 2026): a gated
 * user's session did not survive the bootstrap/reload path. The gate
 * middleware passes tokenless requests through, so a bootstrap call
 * that reaches the backend before the client's ambient token is
 * populated (usePhotos → GET /api/photos, the one bootstrap call that
 * passed no explicit token) is answered 401 { message: 'Authentication
 * required' } — the backend never saw a token. Origin logs show that
 * exact 401 in the gated bootstrap window in 3 of 4 live runs, each
 * followed by the session_expired wipe; the 4th run's call carried the
 * token, got the gate's 403, and survived. Additional pins below:
 *  - the no-token 401 shape: NOT session-clearing, and survivable on
 *    the restore path (auth-context falls back to the cached session);
 *  - genuine death shapes still clear: 401 'Session expired, please
 *    log in again' (revoked), 401 'User not found', 403 'Invalid or
 *    expired token';
 *  - restore survivability is exactly {gate 403, no-token 401}.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DOB_GATE_ERROR,
  DOB_REQUIRED_PATH,
  MISSING_TOKEN_MESSAGE,
  dobGateRedirectPath,
  isDobGateAllowedPath,
  isDobGateError,
  isMissingTokenError,
  isRestoreSurvivableResponse,
  shouldClearSession,
} from '../api/dob-gate-error.ts'

// The exact body shape src/middleware/dob-gate.ts returns.
const GATE_BODY = {
  error: 'dob_required',
  message: 'Please add your date of birth to continue — fwber is for adults 18 and over.',
}

test('the gate marker constant matches the backend body', () => {
  assert.equal(DOB_GATE_ERROR, 'dob_required')
  assert.equal(DOB_REQUIRED_PATH, '/dob-required')
})

test('403 + dob_required body is the gate — and must NOT clear the session', () => {
  assert.equal(isDobGateError(403, GATE_BODY), true)
  // This is the pin for the defect: the client's session-clearing branch
  // (guarded by shouldClearSession via ApiError.isAuthError) must stay
  // closed for the gate's 403, so fwber_token/fwber_user/auth_token and
  // the /login?reason=session_expired redirect are never touched.
  assert.equal(shouldClearSession(403, GATE_BODY), false)
})

test('403 + dob_required routes to /dob-required from app surfaces', () => {
  assert.equal(dobGateRedirectPath('/dashboard', 403, GATE_BODY), '/dob-required')
  assert.equal(dobGateRedirectPath('/onboarding', 403, GATE_BODY), '/dob-required')
  assert.equal(dobGateRedirectPath('/matches', 403, GATE_BODY), '/dob-required')
  assert.equal(dobGateRedirectPath('/', 403, GATE_BODY), '/dob-required')
})

test('plain 403 without the marker still follows the old session-expired path', () => {
  const bodies: unknown[] = [undefined, null, {}, { error: 'forbidden' }, { message: 'Forbidden' }, 'Forbidden']
  for (const body of bodies) {
    assert.equal(isDobGateError(403, body), false, `body ${JSON.stringify(body)} must not read as the gate`)
    assert.equal(shouldClearSession(403, body), true, 'a non-gate 403 still clears the session')
    assert.equal(dobGateRedirectPath('/dashboard', 403, body), null, 'a non-gate 403 never routes to the gate page')
  }
})

test('401 still follows the old session-expired path, marker or not', () => {
  assert.equal(shouldClearSession(401, undefined), true)
  assert.equal(shouldClearSession(401, GATE_BODY), true, 'the marker only counts on a 403')
  assert.equal(isDobGateError(401, GATE_BODY), false)
  assert.equal(dobGateRedirectPath('/dashboard', 401, GATE_BODY), null)
})

// The exact body src/middleware/auth.ts returns when no usable token
// arrived: { message: 'Authentication required' } (37 bytes on the wire).
const MISSING_TOKEN_BODY = { message: 'Authentication required' }

test('the missing-token message constant matches the backend body', () => {
  assert.equal(MISSING_TOKEN_MESSAGE, 'Authentication required')
})

test('401 + Authentication required is the no-token shape — and must NOT clear the session', () => {
  assert.equal(isMissingTokenError(401, MISSING_TOKEN_BODY), true)
  // THE pin for the reload defect: the client's session-clearing branch
  // (guarded by shouldClearSession via ApiError.isAuthError) must stay
  // closed for the no-token 401, so a bootstrap call that reached the
  // backend tokenless can never wipe a valid gated session.
  assert.equal(shouldClearSession(401, MISSING_TOKEN_BODY), false)
  assert.equal(dobGateRedirectPath('/dashboard', 401, MISSING_TOKEN_BODY), null, 'no gate redirect decision is made for this shape — DobGate routes on the restored session')
})

test('the no-token shape is exact: other 401s and other statuses are not it', () => {
  assert.equal(isMissingTokenError(401, { message: 'authentication required' }), false, 'message match is exact and case-sensitive')
  assert.equal(isMissingTokenError(401, { message: 'Authentication required ' }), false, 'no trimming')
  assert.equal(isMissingTokenError(401, {}), false)
  assert.equal(isMissingTokenError(401, undefined), false)
  assert.equal(isMissingTokenError(401, 'Authentication required'), false, 'a bare string body is not the shape')
  assert.equal(isMissingTokenError(403, MISSING_TOKEN_BODY), false, 'the shape only counts on a 401')
  assert.equal(isMissingTokenError(200, MISSING_TOKEN_BODY), false)
})

test('genuine session-death shapes still clear the session', () => {
  // Revoked token (logout in another context bumped token_valid_after).
  assert.equal(shouldClearSession(401, { message: 'Session expired, please log in again' }), true)
  // Token for a user that no longer exists.
  assert.equal(shouldClearSession(401, { message: 'User not found' }), true)
  // Expired or invalid JWT — authenticate's catch answers 403.
  assert.equal(shouldClearSession(403, { message: 'Invalid or expired token' }), true)
  // …and none of them are the survivable shapes.
  assert.equal(isMissingTokenError(401, { message: 'Session expired, please log in again' }), false)
  assert.equal(isRestoreSurvivableResponse(401, { message: 'User not found' }), false)
  assert.equal(isRestoreSurvivableResponse(403, { message: 'Invalid or expired token' }), false)
})

test('restore survivability is exactly the gate 403 and the no-token 401', () => {
  // A dob_required response during restore is not session death: the
  // cached session is restored and DobGate routes the user to the gate.
  assert.equal(isRestoreSurvivableResponse(403, GATE_BODY), true)
  // A no-token 401 during restore is not session death either.
  assert.equal(isRestoreSurvivableResponse(401, MISSING_TOKEN_BODY), true)
  // Everything else keeps the restore path's existing clear behavior.
  assert.equal(isRestoreSurvivableResponse(401, undefined), false)
  assert.equal(isRestoreSurvivableResponse(403, { message: 'Forbidden' }), false)
  assert.equal(isRestoreSurvivableResponse(200, GATE_BODY), false)
  assert.equal(isRestoreSurvivableResponse(500, GATE_BODY), false, 'server errors stay on the transient path, not this one')
})

test('the marker on other statuses or in malformed bodies is not the gate', () => {
  assert.equal(isDobGateError(200, GATE_BODY), false)
  assert.equal(isDobGateError(400, GATE_BODY), false)
  assert.equal(isDobGateError(403, { error: 'DOB_REQUIRED' }), false, 'marker match is exact and case-sensitive')
  assert.equal(isDobGateError(403, { error: 403 }), false)
  assert.equal(isDobGateError(403, 'dob_required'), false, 'a bare string body is not the gate body')
  assert.equal(shouldClearSession(500, GATE_BODY), false, 'server errors were never session-clearing')
})

test('no gate redirect from surfaces reachable while gated (no loops)', () => {
  const allowed = [
    '/dob-required',
    '/login',
    '/register',
    '/forgot-password',
    '/reset-password',
    '/contact',
    '/help',
    '/help/faq',
  ]
  for (const path of allowed) {
    assert.equal(isDobGateAllowedPath(path), true, `${path} is reachable while gated`)
    assert.equal(dobGateRedirectPath(path, 403, GATE_BODY), null, `no redirect away from ${path}`)
  }
  // Prefix matching must not swallow lookalike app routes.
  assert.equal(isDobGateAllowedPath('/helpful'), false)
  assert.equal(isDobGateAllowedPath('/loginish'), false)
  assert.equal(isDobGateAllowedPath('/dashboard'), false)
})

test('deletion exemption: the account page is reachable while gated, the rest of /settings is not', () => {
  // Robert, Dec 20, 2026: "a member can always delete their account."
  // The backend exempts the delete call itself; this list is what lets a
  // gated member stay ON /settings/account (where the delete form lives)
  // when the page's other calls answer dob_required — and what the
  // DobGate navigation guard mirrors.
  assert.equal(isDobGateAllowedPath('/settings/account'), true)
  assert.equal(dobGateRedirectPath('/settings/account', 403, GATE_BODY), null, 'no bounce off the delete form')
  // The allowance is exactly that one page — never widened to /settings.
  assert.equal(isDobGateAllowedPath('/settings'), false)
  assert.equal(isDobGateAllowedPath('/settings/privacy'), false)
  assert.equal(isDobGateAllowedPath('/settings/security'), false)
  assert.equal(isDobGateAllowedPath('/settings/accountant'), false, 'lookalike prefixes stay gated')
  assert.equal(dobGateRedirectPath('/settings/privacy', 403, GATE_BODY), '/dob-required')
  // And the gate itself is otherwise intact: app surfaces still route
  // to the gate page, and the gate page itself never loops.
  assert.equal(isDobGateAllowedPath('/matches'), false)
  assert.equal(dobGateRedirectPath('/matches', 403, GATE_BODY), '/dob-required')
  assert.equal(isDobGateAllowedPath('/dob-required'), true)
  assert.equal(dobGateRedirectPath('/dob-required', 403, GATE_BODY), null)
})
