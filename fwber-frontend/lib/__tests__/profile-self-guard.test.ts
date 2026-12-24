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
const faceRevealSource = readFileSync(
  join(frontendRoot, 'components', 'FaceReveal.tsx'),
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

/**
 * v2.3.159 pins — the owner's grid photo must actually PAINT.
 *
 * Diagnosis (Dec 24, 2026): the Next image optimizer passes SVG
 * sources through with `Content-Disposition: attachment` (verified in
 * the live optimizer response headers for the QA avatar SVG), and a
 * browser will not render an attachment-disposition response in an
 * <img> — the img errors and the gate's onError handlers hide it,
 * leaving the owner's Photos cell blank even though the photo is in
 * the visible branch with the correct URL. The /photos gallery has
 * bypassed the optimizer for .svg sources all along
 * (app/photos/page.tsx); the gate's direct photo branches must do the
 * same. The blurred branch renders through FaceReveal and is NOT part
 * of this fix — the visitor gate (blur veil, progress, copy) stays
 * byte-for-byte what it was.
 */
test('PhotoRevealGate bypasses the optimizer for SVG sources in its direct photo branches', () => {
  assert.match(
    gateSource,
    /const isSvgPhotoUrl = \(url: string\) => \/\\\.svg\(\$\|\[\?#\]\)\/i\.test\(url \|\| ''\)/,
  )
  // Exactly the three direct <Image> branches (AI, private, visible
  // real) carry the bypass — no more, no fewer.
  const applications = gateSource.match(/unoptimized=\{isSvgPhotoUrl\(photo\.url\)\}/g) || []
  assert.equal(applications.length, 3)
})

test('blurred branch still renders through FaceReveal, untouched by the SVG bypass', () => {
  assert.match(gateSource, /<FaceReveal/)
  assert.match(gateSource, /revealProgress=\{/)
  // FaceReveal itself gained no unoptimized handling in this fix.
  assert.doesNotMatch(faceRevealSource, /unoptimized/)
})

/**
 * v2.3.160 pins — the grid cell must have HEIGHT (round-2 diagnosis).
 *
 * The 159 diagnosis above was WRONG as the operative cause, and this
 * block exists so the record corrects itself where the next reader
 * will look. Round-2 verdict (Dec 24, 2026, proven from the box's
 * nginx log + the live CSS + a local A/B build — full evidence in
 * mining/validation-microfix3-2026-12-24/report.md):
 *
 *  - During the failed re-check, the owner's browser fetched the gate
 *    image's direct URL and got 304 (bytes served) on both the load
 *    and the reload — the image arrived and still did not paint.
 *  - The hero paints through the very optimizer response that carries
 *    `Content-Disposition: attachment`, in the same browser on the
 *    same page — Chromium ignores that header for <img> loads, so the
 *    disposition was never the operative cause for this cell.
 *  - The live production CSS contains NO `.aspect-square` rule. The
 *    gate's direct photo cells size themselves with `aspect-square`
 *    and have only absolutely-positioned children (the fill img, the
 *    badges), so the cell collapses to height 0 and overflow-hidden
 *    clips the fetched image into nothing. The visitor's blurred cell
 *    paints because it sizes with `pb-[100%]`, which IS in the CSS.
 *  - Cause of the missing utility: tailwind.config.ts loaded the
 *    Tailwind-v2-era @tailwindcss/aspect-ratio plugin (v0.4.2)
 *    against tailwindcss 3.4, which suppresses the core aspect-*
 *    utilities (A/B: same input, plugin off → .aspect-square
 *    generated; plugin on → absent). No source file uses the
 *    plugin's aspect-w-N / aspect-h-N classes.
 *
 * The fix removes the plugin from the config. These pins hold the
 * contract that failed: the gate's direct cells keep their
 * aspect-square sizing AND the config must actually generate it.
 */
const tailwindConfigSource = readFileSync(
  join(frontendRoot, 'tailwind.config.ts'),
  'utf8',
)

test('tailwind config does not register the @tailwindcss/aspect-ratio plugin (it suppresses core aspect-*)', () => {
  assert.doesNotMatch(
    tailwindConfigSource,
    /plugins:\s*\[[^\]]*@tailwindcss\/aspect-ratio/,
  )
})

test('PhotoRevealGate direct photo cells keep their aspect-square sizing', () => {
  // AI, private, visible-real, and locked cells are the four
  // aspect-square cells; the blurred cell deliberately uses the
  // pb-[100%] hack and must stay exactly as it is (the visitor's
  // blurred gate — veil, progress, copy — is byte-identical).
  const cells = gateSource.match(/relative aspect-square/g) || []
  assert.equal(cells.length, 4)
  assert.match(gateSource, /relative w-full pb-\[100\%\]/)
})
