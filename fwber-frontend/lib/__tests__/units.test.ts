/**
 * Relationship units — Stage 1 display-derivation pins.
 * Run with the frontend lib harness: node --test lib/__tests__/*.test.ts
 *
 * Pins:
 *  - the canonical unit vocabulary matches the backend's UNIT_TYPES
 *    (one list, both sides of the wire);
 *  - memberSummaries returns EVERY member — a unit is never rendered
 *    through a single representative (the single-operator pattern the
 *    Stage 0 design forbids);
 *  - consent-state derivations (needsMyConsent / canInvite /
 *    outstandingAcceptances) follow the service's state machine;
 *  - the units page source renders the member list from memberSummaries
 *    and wires the pause/withdraw/re-form controls (source contract).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  UNIT_TYPES,
  UNIT_TYPE_LABELS,
  MEMBERSHIP_STATE_LABELS,
  memberSummaries,
  unitDisplayName,
  needsMyConsent,
  canInvite,
  outstandingAcceptances,
  type Unit,
} from '../units.ts';

const here = dirname(fileURLToPath(import.meta.url));

function makeUnit(overrides: Partial<Unit> = {}): Unit {
  return {
    id: 7,
    unit_type: 'triad',
    display_name: null,
    bio: null,
    avatar_photo_id: null,
    status: 'active',
    seeking_config: { seeks: ['individuals', 'units'], configurations: [], note: '' },
    consent_version: 3,
    created_by_user_id: 1,
    dissolved_at: null,
    dissolve_reason: null,
    members: [
      { user_id: 1, name: 'Alice', display_name: 'Alice', avatar_url: null, membership_state: 'active', role: 'founder', joined_at: null, paused_at: null, has_current_consent: true },
      { user_id: 2, name: 'Bob', display_name: 'Bob', avatar_url: null, membership_state: 'active', role: 'member', joined_at: null, paused_at: null, has_current_consent: true },
      { user_id: 3, name: 'Carol', display_name: 'Carol', avatar_url: null, membership_state: 'paused', role: 'member', joined_at: null, paused_at: null, has_current_consent: false },
    ],
    pending_invitations: [],
    viewer_membership: null,
    ...overrides,
  };
}

test('canonical unit vocabulary — one list, labelled', () => {
  assert.deepEqual([...UNIT_TYPES], ['couple', 'triad', 'quad', 'group', 'custom']);
  for (const t of UNIT_TYPES) assert.ok(UNIT_TYPE_LABELS[t], `label for ${t}`);
  for (const s of ['invited', 'active', 'paused', 'left', 'withdrawn'] as const) {
    assert.ok(MEMBERSHIP_STATE_LABELS[s], `label for state ${s}`);
  }
});

test('memberSummaries returns every member — no representative-only view', () => {
  const unit = makeUnit();
  const summaries = memberSummaries(unit);
  assert.equal(summaries.length, unit.members.length);
  assert.deepEqual(summaries.map((s) => s.user_id), [1, 2, 3]);
  assert.equal(summaries[2].state_label, MEMBERSHIP_STATE_LABELS.paused);
});

test('unitDisplayName falls back to ALL member names, not the founder alone', () => {
  assert.equal(unitDisplayName(makeUnit()), 'Alice & Bob & Carol');
  assert.equal(unitDisplayName(makeUnit({ display_name: 'The Three' })), 'The Three');
});

test('needsMyConsent: standing member with stale consent at the current version', () => {
  const unit = makeUnit();
  assert.equal(needsMyConsent(unit, 3), true); // paused + no current consent
  assert.equal(needsMyConsent(unit, 1), false); // consented
  assert.equal(needsMyConsent(unit, 99), false); // not a member
  assert.equal(needsMyConsent(makeUnit({ status: 'dissolving' }), 3), false); // dissolving uses reformation, not membership consent
});

test('canInvite: only an active member of a live unit', () => {
  const unit = makeUnit();
  assert.equal(canInvite(unit, 1), true);
  assert.equal(canInvite(unit, 3), false); // paused members cannot invite
  assert.equal(canInvite(makeUnit({ status: 'dissolved' }), 1), false);
});

test('outstandingAcceptances names who has not yet accepted — inside the unit only', () => {
  const unit = makeUnit();
  const invitation = {
    id: 5,
    invitee_user_id: 9,
    invited_by_user_id: 1,
    decisions: [{ member_user_id: 1, decision: 'accept' }],
  };
  const outstanding = outstandingAcceptances(unit, invitation);
  assert.deepEqual(outstanding.map((m) => m.user_id), [2, 3]);
});

test('source contract: the units surface renders all members and the self-only controls', () => {
  const page = readFileSync(join(here, '../../app/connections/units/page.tsx'), 'utf8');
  assert.match(page, /memberSummaries\(/, 'member list must derive from memberSummaries (all members)');
  assert.match(page, /pauseUnit\(/, 'pause control wired');
  assert.match(page, /unpauseUnit\(/, 'unpause control wired');
  assert.match(page, /withdrawFromUnit\(/, 'withdraw control wired');
  assert.match(page, /attestReformationConsent\(/, 're-formation control wired');
  assert.match(page, /respondToInvitation\(/, 'invitation responses wired');
});
