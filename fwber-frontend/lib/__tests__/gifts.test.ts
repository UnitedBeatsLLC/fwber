/**
 * F1 (validation fix train 2026-12-23): gift history normalization pins.
 * Run with the frontend lib harness: node --test lib/__tests__/*.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeReceivedGift,
  normalizeSentGift,
  unwrapGiftList,
} from '../gifts.ts';

const receivedRow = {
  id: 17,
  gift_id: 1,
  gift_name: 'Coffee',
  gift_emoji: '☕',
  cost_at_time: 5,
  message: 'hi',
  from_user_id: 335,
  from_name: 'QA Duo B',
  from_avatar_url: null,
  created_at: '2026-12-23T21:33:00.000Z',
};

const sentRow = {
  id: 16,
  gift_id: 1,
  gift_name: 'Coffee',
  gift_emoji: '☕',
  cost_at_time: 5,
  message: '',
  to_user_id: 335,
  to_name: 'QA Duo B',
  to_avatar_url: null,
  created_at: '2026-12-23T21:31:00.000Z',
};

test('received rows map onto the page record (names, cost, type)', () => {
  const r = normalizeReceivedGift(receivedRow);
  assert.equal(r.id, 17);
  assert.equal(r.gift_type, 'coffee');
  assert.equal(r.gift_name, 'Coffee');
  assert.equal(r.token_cost, 5);
  assert.equal(r.sender_id, 335);
  assert.equal(r.sender_name, 'QA Duo B');
  assert.equal(r.created_at, '2026-12-23T21:33:00.000Z');
});

test('sent rows map onto the page record', () => {
  const r = normalizeSentGift(sentRow);
  assert.equal(r.recipient_id, 335);
  assert.equal(r.recipient_name, 'QA Duo B');
  assert.equal(r.token_cost, 5);
});

test('a catalog-shaped row can no longer produce NaN or an undefined gift_type', () => {
  // The old crash: catalog rows ({id, name, cost, emoji}) rendered as
  // history records — gift_type undefined → toLowerCase() threw, and
  // token_cost undefined → totals summed to NaN.
  const catalogRow = { id: 3, name: 'Diamond', cost: 50, emoji: '💎' };
  const r = normalizeSentGift(catalogRow);
  assert.equal(typeof r.gift_type, 'string');
  assert.ok(r.gift_type.length > 0);
  assert.ok(Number.isFinite(r.token_cost));
});

test('garbage rows degrade to safe defaults instead of throwing', () => {
  for (const bad of [null, undefined, {}, { cost_at_time: 'abc' }, { gift_name: 42 }]) {
    const r = normalizeReceivedGift(bad as any);
    assert.equal(typeof r.gift_type, 'string');
    assert.ok(Number.isFinite(r.token_cost));
    assert.equal(r.token_cost, 0);
  }
});

test('multi-word gift names collapse to the icon key', () => {
  assert.equal(normalizeReceivedGift({ gift_name: 'Teddy Bear' }).gift_type, 'teddy');
});

test('unwrapGiftList accepts bare arrays and { data } wraps, rejects the rest', () => {
  assert.deepEqual(unwrapGiftList([1, 2]), [1, 2]);
  assert.deepEqual(unwrapGiftList({ data: [3] }), [3]);
  assert.deepEqual(unwrapGiftList({ data: { data: [] } }), []);
  assert.deepEqual(unwrapGiftList(null), []);
  assert.deepEqual(unwrapGiftList('nope'), []);
});
