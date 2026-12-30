/**
 * Source-contract tests for the landing meta description + pre-gate
 * landing line (cross-agent merged-improvements item 7, approved by
 * Robert Dec 30, 2026).
 *
 * Zero-dep harness: Node's built-in `node --test` with native TypeScript
 * type stripping, same as lib/__tests__/landing-canon.test.ts. Run with:
 *   node --test --experimental-strip-types "lib/__tests__/*.test.ts"
 *
 * The defect these pins exist for: crawlers and first-time visitors
 * received only the page title plus a version string — the old meta
 * description was keyword-stuffed promo copy, and the canonical landing
 * (LandingVariantA) is a client component whose hero renders only after
 * hydration, so no descriptive line existed in the served HTML at all.
 * Item 7 ruled exactly two additions, with this exact line:
 *   "FWBer — an 18+ consent-first social web app"
 *  - as the meta description in app/layout.tsx;
 *  - as a pre-gate landing line rendered by the server component in
 *    app/page.tsx (NOT inside the client landing, where it would never
 *    reach the raw HTML).
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const frontendRoot = join(here, '..', '..')

const LINE = 'FWBer — an 18+ consent-first social web app'

const layoutSource = readFileSync(join(frontendRoot, 'app', 'layout.tsx'), 'utf8')
const pageSource = readFileSync(join(frontendRoot, 'app', 'page.tsx'), 'utf8')

test('meta description is the item 7 line, exactly', () => {
  assert.ok(
    layoutSource.includes(`description: '${LINE}'`),
    'app/layout.tsx metadata.description must be the item 7 line verbatim',
  )
})

test('pre-gate landing line is server-rendered on the homepage, exactly', () => {
  assert.ok(
    pageSource.includes(LINE),
    'app/page.tsx must carry the item 7 line verbatim (server-rendered, pre-gate)',
  )
})
