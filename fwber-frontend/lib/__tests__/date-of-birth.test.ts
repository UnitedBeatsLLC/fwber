/**
 * Contract tests for lib/date-of-birth.ts — the DOB normalization helpers
 * that fix the day-drop defect (Dec 18, 2026 ages verification).
 *
 * Zero-dep harness: Node's built-in `node --test` with native TypeScript
 * type stripping, same as lib/__tests__/parity.test.ts. Run with:
 *   node --test --experimental-strip-types "lib/__tests__/*.test.ts"
 *
 * Pinned contracts:
 *  - an ISO datetime from the API (`1990-06-15T00:00:00.000Z`) normalizes
 *    to `1990-06-15` and splits into year 1990 / month 06 / day 15 — the
 *    exact case that used to drop the day in the editors;
 *  - date-only strings pass through unchanged;
 *  - impossible dates and garbage normalize to '' (unset), never to a
 *    partial value a dropdown could half-match;
 *  - buildDob fills unset components the way the editors always have.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toDobInputValue, splitDob, buildDob } from '../date-of-birth.ts'

test('ISO datetime from the API normalizes to its date part (the day-drop regression)', () => {
  assert.equal(toDobInputValue('1990-06-15T00:00:00.000Z'), '1990-06-15')
  assert.deepEqual(splitDob('1990-06-15T00:00:00.000Z'), {
    year: '1990',
    month: '06',
    day: '15',
  })
})

test('date-only strings pass through unchanged', () => {
  assert.equal(toDobInputValue('1983-07-12'), '1983-07-12')
  assert.deepEqual(splitDob('1983-07-12'), { year: '1983', month: '07', day: '12' })
})

test('Date instances normalize via their UTC date', () => {
  assert.equal(toDobInputValue(new Date(Date.UTC(2000, 1, 29))), '2000-02-29')
  assert.equal(toDobInputValue(new Date('not a date')), '')
})

test('impossible dates and garbage normalize to unset', () => {
  assert.equal(toDobInputValue('2000-02-31'), '')
  assert.equal(toDobInputValue('1990-13-01'), '')
  assert.equal(toDobInputValue('15T00:00:00.000Z'), '')
  assert.equal(toDobInputValue(''), '')
  assert.equal(toDobInputValue(null), '')
  assert.equal(toDobInputValue(undefined), '')
  assert.equal(toDobInputValue(19900615), '')
  assert.deepEqual(splitDob('garbage'), { year: '', month: '', day: '' })
  assert.deepEqual(splitDob(null), { year: '', month: '', day: '' })
})

test('buildDob reassembles parts and fills unset components like the editors', () => {
  assert.equal(buildDob({ year: '1990', month: '06', day: '15' }, '2008'), '1990-06-15')
  assert.equal(buildDob({ month: '06' }, '2008'), '2008-06-01')
  assert.equal(buildDob({}, '2008'), '2008-01-01')
  // Round-trip: changing one dropdown keeps the others, day included.
  const parts = splitDob('1990-06-15T00:00:00.000Z')
  assert.equal(buildDob({ ...parts, month: '07' }, '2008'), '1990-07-15')
})
