/**
 * Source-contract tests for the no-warranty notice (Robert's directive,
 * Dec 26, 2026: the no-warranty license notice goes on everything
 * pertaining to him, published).
 *
 * Zero-dep harness: Node's built-in `node --test` with native TypeScript
 * type stripping, same as lib/__tests__/landing-canon.test.ts. Run with:
 *   node --test --experimental-strip-types "lib/__tests__/*.test.ts"
 *
 * Pinned contracts:
 *  - the site footer (components/SiteFooter.tsx, rendered from the root
 *    layout on every route, signed-in and out) carries the exact
 *    short-form notice, character for character;
 *  - the short form links to the legal page route /legal/warranty;
 *  - the legal page (app/legal/warranty/page.tsx) carries the exact
 *    full disclaimer text — the complete string, not fragments. The
 *    text is the standard MIT warranty disclaimer, reproduced verbatim:
 *    do not paraphrase, re-case, or re-punctuate it.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const frontendRoot = join(here, '..', '..')

const footerSource = readFileSync(
  join(frontendRoot, 'components', 'SiteFooter.tsx'),
  'utf8',
)
const warrantyPageSource = readFileSync(
  join(frontendRoot, 'app', 'legal', 'warranty', 'page.tsx'),
  'utf8',
)

const SHORT_FORM =
  "All software here is provided 'as is', without warranty of any kind."

const FULL_TEXT =
  "THE SOFTWARE IS PROVIDED 'AS IS', WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE."

test('site footer carries the exact no-warranty short form', () => {
  assert.ok(
    footerSource.includes(SHORT_FORM),
    'SiteFooter.tsx must contain the exact short-form notice string',
  )
})

test('footer short form links to the warranty legal page', () => {
  assert.match(footerSource, /href="\/legal\/warranty"/)
  // The notice text itself is the link's rendered content.
  assert.match(footerSource, /\{WARRANTY_NOTICE_SHORT\}/)
})

test('warranty legal page carries the exact full disclaimer text', () => {
  assert.ok(
    warrantyPageSource.includes(FULL_TEXT),
    'app/legal/warranty/page.tsx must contain the complete full-text disclaimer, verbatim',
  )
})
