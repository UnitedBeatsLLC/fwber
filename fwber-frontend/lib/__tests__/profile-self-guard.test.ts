/**
 * Source-contract tests for the v2.3.158 own-profile self-guard.
 *
 * Zero-dep harness: Node's built-in `node --test` with native TypeScript
 * type stripping, same as lib/__tests__/landing-canon.test.ts. Run with:
 *   node --test --experimental-strip-types "lib/__tests__/*.test.ts"
 *
 * The defect these pins exist for (micro-diagnosis Q2, Dec 23, 2026):
 * app/profile/[id]/page.tsx is the visitor page for every id, including
 * the owner's own. It self-guarded the Message/Friend/Safety row but had
 * NO self branch on the Pass/Like/Send Gift block (a member is never
 * matched with themselves and has never acted, so all three buttons
 * rendered on their own profile) and NO owner branch on PhotoRevealGate
 * (which painted the DISCOVERY locked-photos state over the owner's own
 * photos). The owner's real owner view lives at /profile — this fix does
 * NOT redirect; it guards the two unguarded surfaces in place.
 *
 * Pinned contracts:
 *  - the page derives isSelf from profile.id === user.id;
 *  - the Pass/Like/Send Gift block renders only when !isSelf, and the
 *    visitor affordances themselves are still present in the source;
 *  - the page passes isOwner={isSelf} to PhotoRevealGate;
 *  - PhotoRevealGate declares the isOwner prop, forces full visibility
 *    for the owner, passes private photos through for the owner, and
 *    suppresses BOTH gate banners (unlock progress + all-unlocked) for
 *    the owner;
 *  - the pre-existing Message/Friend/Safety self-guard is untouched.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const frontendRoot = join(here, '..', '..')

const pageSource = readFileSync(
  join(frontendRoot, 'app', 'profile', '[id]', 'page.tsx'),
  'utf8',
)
const gateSource = readFileSync(
  join(frontendRoot, 'components', 'PhotoRevealGate.tsx'),
  'utf8',
)

test('profile page derives isSelf from profile.id === user.id', () => {
  assert.match(
    pageSource,
    /const isSelf = !!user && !!profile && profile\.id === user\.id/,
  )
})

test('Pass/Like/Send Gift block is visitor-only; visitor affordances still present', () => {
  assert.match(
    pageSource,
    /!isSelf && !actionPerformed && !isMatched && friendStatus !== 'blocked'/,
  )
  // Another's profile renders exactly as before: all three actions exist.
  assert.match(pageSource, /handleAction\('pass'\)/)
  assert.match(pageSource, /handleAction\('like'\)/)
  assert.match(pageSource, /Send Gift/)
})

test('profile page passes isOwner={isSelf} to PhotoRevealGate', () => {
  assert.match(pageSource, /isOwner={isSelf}/)
})

test('pre-existing Message/Friend/Safety self-guard is untouched', () => {
  assert.match(pageSource, /profile\.id !== user\.id/)
})

test('PhotoRevealGate declares isOwner and forces full visibility for the owner', () => {
  assert.match(gateSource, /isOwner\?: boolean/)
  assert.match(gateSource, /isOwner = false/)
  assert.match(gateSource, /if \(isOwner\) \{\s*visibility = \{ real: publicRealPhotos\.length/)
})

test('PhotoRevealGate passes private photos through for the owner, with no gate badge', () => {
  assert.match(gateSource, /photo\.isUnlocked \|\| isOwner/)
  assert.match(gateSource, /!isOwner && \(/)
})

test('PhotoRevealGate suppresses both gate banners for the owner', () => {
  // Unlock progress banner
  assert.match(
    gateSource,
    /!isOwner && currentTier !== RelationshipTier\.VERIFIED/,
  )
  // All-unlocked banner
  assert.match(
    gateSource,
    /!isOwner && \(currentTier === RelationshipTier\.VERIFIED \|\| isUnlockedViaShare\)/,
  )
})
