/**
 * F2 (validation fix train 2026-12-23): date-guard pins. A null/missing
 * timestamp must never render "Invalid Date" or the 1970 epoch again.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseValidDate,
  formatDateTime,
  formatDateOnly,
  formatRelativeDay,
} from '../format-date.ts';

test('null, undefined, empty and garbage values are not dates', () => {
  for (const bad of [null, undefined, '', 'not-a-date', NaN]) {
    assert.equal(parseValidDate(bad), null);
    assert.equal(formatDateTime(bad), '');
    assert.equal(formatDateOnly(bad), '');
  }
});

test('the epoch is never produced from a missing value', () => {
  assert.equal(formatDateTime(null).includes('1970'), false);
  assert.equal(formatRelativeDay(null), '');
  assert.equal(formatRelativeDay(undefined, '—'), '—');
});

test('real timestamps format normally', () => {
  const iso = '2026-12-23T21:33:00.000Z';
  assert.ok(formatDateTime(iso).length > 0);
  assert.ok(formatDateOnly(iso).length > 0);
  assert.equal(formatRelativeDay(new Date().toISOString()), 'Today');
  const yesterday = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  assert.equal(formatRelativeDay(yesterday), 'Yesterday');
});
