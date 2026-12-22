/**
 * Source-contract tests for the canonical landing (Robert's ruling,
 * Dec 22, 2026: "CANON = VARIANT A").
 *
 * Zero-dep harness: Node's built-in `node --test` with native TypeScript
 * type stripping, same as lib/__tests__/protected-route.test.ts. Run with:
 *   node --test --experimental-strip-types "lib/__tests__/*.test.ts"
 *
 * The defect these pins exist for: the homepage used to run a client-side
 * A/B assignment — a Math.random coin flip in app/page.tsx, made sticky
 * per browser profile via the fwber_ab_landing_variant localStorage key —
 * so two materially different landings ("Meet people for who they really
 * are" vs "Real Connections. Zero Trace." + a real-money referral pitch)
 * were live behind the same URL, decided per visitor by dice. Robert
 * ruled Variant A canonical: one landing for everyone, the coin flip and
 * Variant B retired from the build, and his Dec 15, 2026 ruled line
 * ("Join FWBer — no friend requests, no rejection", previously only in
 * B's bottom CTA) restored to A's bottom CTA verbatim.
 *
 * Pinned contracts:
 *  - app/page.tsx renders LandingVariantA directly: no Math.random
 *    variant assignment, no fwber_ab_landing_variant /
 *    fwber_ab_landing_assigned_at keys, no LandingVariantB reference;
 *  - LandingVariantB is gone from the tree (git history is the archive);
 *  - LandingVariantA carries the ruled line character-for-character;
 *  - the landing's GitHub footer link points at the post-transfer org
 *    (UnitedBeatsLLC/fwber), never the stale FWBerLLC/fwber.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const frontendRoot = join(here, '..', '..')

const pageSource = readFileSync(join(frontendRoot, 'app', 'page.tsx'), 'utf8')
const variantASource = readFileSync(
  join(frontendRoot, 'components', 'landing', 'LandingVariantA.tsx'),
  'utf8',
)

test('homepage renders the canonical variant directly — no coin flip, no stored variant', () => {
  assert.doesNotMatch(pageSource, /Math\.random/)
  assert.doesNotMatch(pageSource, /fwber_ab_landing_variant/)
  assert.doesNotMatch(pageSource, /fwber_ab_landing_assigned_at/)
  assert.doesNotMatch(pageSource, /LandingVariantB/)
  assert.match(pageSource, /LandingVariantA/)
})

test('Variant B is retired from the build', () => {
  assert.equal(
    existsSync(join(frontendRoot, 'components', 'landing', 'LandingVariantB.tsx')),
    false,
  )
})

test('Variant A carries the Dec 15 ruled line verbatim in its bottom CTA', () => {
  assert.ok(
    variantASource.includes('Join FWBer — no friend requests, no rejection'),
    'ruled line missing or altered on the canonical landing',
  )
})

test('landing GitHub link uses the post-transfer org', () => {
  assert.ok(variantASource.includes('https://github.com/UnitedBeatsLLC/fwber'))
  assert.doesNotMatch(variantASource, /FWBerLLC\/fwber/)
})
