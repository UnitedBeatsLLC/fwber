/**
 * Pins for canonical balance resolution (R2, validation fix train 2).
 *
 * The fixture is the re-verification account: wallet balance 163 FWB.
 * Council's displayed voting power must equal that figure — never the
 * fabricated "1 FWB" the old `Math.max(1, collapsed-to-0)` produced,
 * and never a stale snapshot when the live wallet has loaded.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { resolveBalance } from '../wallet-balance.ts'

test('live wallet payload wins: voting power == wallet balance (163 fixture)', () => {
  assert.equal(resolveBalance({ balance: '163' }, { token_balance: 104 }), 163)
  assert.equal(resolveBalance({ balance: 163 }, null), 163)
})

test('auth snapshot is only a fallback while the wallet has not loaded', () => {
  assert.equal(resolveBalance(null, { token_balance: 163 }), 163)
  assert.equal(resolveBalance(undefined, { token_balance: '42' }), 42)
})

test('no source loaded → null (placeholder), never an invented figure', () => {
  assert.equal(resolveBalance(null, null), null)
  assert.equal(resolveBalance({ balance: '' }, {}), null)
  assert.equal(resolveBalance({ balance: 'not-a-number' }, undefined), null)
})

test('a genuinely empty wallet resolves to 0, not a floored 1', () => {
  assert.equal(resolveBalance({ balance: '0' }, { token_balance: 55 }), 0)
})

test('wiring: council display resolves through resolveBalance with no Math.max(1,…) fabrication', () => {
  const here = dirname(fileURLToPath(import.meta.url))
  const src = readFileSync(join(here, '..', '..', 'app', 'council', 'page.tsx'), 'utf8')
  assert.ok(src.includes('resolveBalance'), 'council page must resolve via lib/wallet-balance')
  assert.ok(
    !src.includes('Math.max(1, liveBalance)'),
    'the display must not floor a collapsed balance up to a fabricated 1 FWB',
  )
})

test('wiring: useWallet refetches when the auth token arrives (no one-shot race)', () => {
  const here = dirname(fileURLToPath(import.meta.url))
  const src = readFileSync(join(here, '..', '..', 'lib', 'hooks', 'useWallet.ts'), 'utf8')
  assert.ok(
    src.includes('[token]'),
    'useWallet effect must depend on token so a late-restored session still loads the wallet',
  )
})
