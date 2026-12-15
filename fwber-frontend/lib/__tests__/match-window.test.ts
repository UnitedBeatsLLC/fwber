import test from 'node:test';
import assert from 'node:assert/strict';

import { MATCH_WINDOW_MS, formatWindowLabel, matchWindow } from '../match-window.ts';

const T0 = Date.parse('2026-12-13T12:00:00.000Z');

test('formatWindowLabel renders the spec literal in HH:MM when an hour or more remains', () => {
  assert.equal(formatWindowLabel(MATCH_WINDOW_MS), 'Expires in 24:00');
  assert.equal(formatWindowLabel(23 * 3600e3 + 59 * 60e3), 'Expires in 23:59');
  assert.equal(formatWindowLabel(3600e3), 'Expires in 01:00');
});

test('formatWindowLabel drops to MM:SS under an hour (urgency), and is Expired at zero', () => {
  assert.equal(formatWindowLabel(59 * 60e3 + 12e3), 'Expires in 59:12');
  assert.equal(formatWindowLabel(1500), 'Expires in 00:01');
  assert.equal(formatWindowLabel(0), 'Expired');
  assert.equal(formatWindowLabel(-5), 'Expired');
  assert.equal(formatWindowLabel(NaN), 'Expired');
});

test('matchWindow: a thread with any message is open — no countdown', () => {
  const w = matchWindow({ createdAt: T0, hasMessages: true, now: T0 + 1000 });
  assert.equal(w.state, 'open');
  assert.equal(w.msRemaining, 0);
  assert.equal(w.label, null);
});

test('matchWindow: fresh match with no messages sits in the window', () => {
  const w = matchWindow({ createdAt: T0, hasMessages: false, now: T0 + 3600e3 });
  assert.equal(w.state, 'window');
  assert.equal(w.msRemaining, MATCH_WINDOW_MS - 3600e3);
  assert.equal(w.label, 'Expires in 23:00');
});

test('matchWindow: past 24h with no messages the window is expired, not a stuck countdown', () => {
  const w = matchWindow({ createdAt: T0, hasMessages: false, now: T0 + MATCH_WINDOW_MS + 1 });
  assert.equal(w.state, 'expired');
  assert.equal(w.msRemaining, 0);
  assert.equal(w.label, 'Expired');
});

test('matchWindow: exactly at the boundary is still expired (<= 0)', () => {
  const w = matchWindow({ createdAt: T0, hasMessages: false, now: T0 + MATCH_WINDOW_MS });
  assert.equal(w.state, 'expired');
});

test('matchWindow: missing or unparseable createdAt fails OPEN', () => {
  for (const createdAt of [undefined, null, '', 'not-a-date']) {
    const w = matchWindow({ createdAt, hasMessages: false, now: T0 });
    assert.equal(w.state, 'open', `createdAt=${String(createdAt)}`);
    assert.equal(w.label, null);
  }
});

test('matchWindow accepts Date objects for createdAt and now', () => {
  const w = matchWindow({
    createdAt: new Date(T0),
    hasMessages: false,
    now: new Date(T0 + 60e3),
  });
  assert.equal(w.state, 'window');
  assert.equal(w.msRemaining, MATCH_WINDOW_MS - 60e3);
});

test('matchWindow: hasMessages beats a stale createdAt (opened threads never expire)', () => {
  const w = matchWindow({
    createdAt: T0 - 10 * MATCH_WINDOW_MS,
    hasMessages: true,
    now: T0,
  });
  assert.equal(w.state, 'open');
  assert.equal(w.label, null);
});
