/**
 * Contract tests for lib/protected-route.ts — the redirect decision
 * behind components/ProtectedRoute.tsx.
 *
 * Zero-dep harness: Node's built-in `node --test` with native TypeScript
 * type stripping, same as lib/__tests__/dob-gate-error.test.ts. Run with:
 *   node --test --experimental-strip-types "lib/__tests__/*.test.ts"
 *
 * The defect these pins exist for (v2.3.153, browser live pass Dec 21,
 * 2026): Robert's deletion exemption (Dec 20, 2026 — "a member can
 * always delete their account") opened /settings/account at the DOB
 * gate's two prefix lists, and both shipped intact in the deployed
 * bundle. The account still could not delete: the page is wrapped in
 * ProtectedRoute with the default requireOnboarding, and a DOB-less
 * member who has not completed onboarding (production seed user 332,
 * onboarding_completed_at NULL — verified on the box) was pushed to
 * /onboarding, where DobGate replaced to /dob-required. "Loading..."
 * for ~5s, bounce, delete form never rendered — 4/4 reproductions.
 * The 153 pins tested the gate predicates, which were fine; the gap
 * was this guard, which nobody had pinned.
 *
 * Pinned contracts:
 *  - the account page's configuration (requireOnboarding=false) lets a
 *    signed-in, not-onboarded member STAY — no redirect, the delete
 *    form renders (the regression pin);
 *  - the default configuration (requireOnboarding=true) still pushes a
 *    not-onboarded member to /onboarding — every other page unchanged;
 *  - an onboarded member is never pushed, under either configuration;
 *  - unauthenticated → the login redirect; banned → appeals (unless
 *    already there); loading → no decision yet.
 * Plus a source-contract pin: the account page must keep passing
 * requireOnboarding={false} — the wiring IS the fix, so it is pinned
 * where a future cleanup would silently revert it.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { protectedRouteRedirect } from '../protected-route.ts'

const base = {
  isLoading: false,
  isBanned: false,
  isAuthenticated: true,
  hasUser: true,
  onboardingCompletedAt: null as string | null,
  pathname: '/settings/account',
  redirectTo: '/login',
}

/** The gated seed's shape: signed in, no DOB (gate-held), never onboarded. */
const gatedNotOnboarded = { ...base }

test('account page configuration: a not-onboarded gated member is NOT redirected', () => {
  assert.equal(
    protectedRouteRedirect({ ...gatedNotOnboarded, requireOnboarding: false }),
    null,
  )
})

test('default configuration: a not-onboarded member is still pushed to /onboarding', () => {
  assert.equal(
    protectedRouteRedirect({ ...gatedNotOnboarded, requireOnboarding: true }),
    '/onboarding',
  )
})

test('an onboarded member is never pushed, under either configuration', () => {
  const onboarded = { ...base, onboardingCompletedAt: '2026-01-01T00:00:00.000Z' }
  assert.equal(protectedRouteRedirect({ ...onboarded, requireOnboarding: true }), null)
  assert.equal(protectedRouteRedirect({ ...onboarded, requireOnboarding: false }), null)
})

test('unauthenticated goes to the login redirect, whatever the onboarding state', () => {
  assert.equal(
    protectedRouteRedirect({
      ...gatedNotOnboarded,
      isAuthenticated: false,
      requireOnboarding: false,
    }),
    '/login',
  )
})

test('banned goes to appeals unless already there', () => {
  assert.equal(
    protectedRouteRedirect({ ...base, isBanned: true, requireOnboarding: false }),
    '/council/appeals',
  )
  assert.equal(
    protectedRouteRedirect({
      ...base,
      isBanned: true,
      requireOnboarding: false,
      pathname: '/council/appeals',
    }),
    null,
  )
})

test('loading settles nothing', () => {
  assert.equal(
    protectedRouteRedirect({ ...gatedNotOnboarded, isLoading: true, requireOnboarding: true }),
    null,
  )
})

test('source contract: the account page opts out of the onboarding push', () => {
  const here = dirname(fileURLToPath(import.meta.url))
  const pageSource = readFileSync(
    join(here, '..', '..', 'app', 'settings', 'account', 'page.tsx'),
    'utf8',
  )
  assert.match(pageSource, /<ProtectedRoute\s+requireOnboarding=\{false\}>/)
})
