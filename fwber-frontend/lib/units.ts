/**
 * Relationship units — shared vocabulary + pure display derivations.
 *
 * Multi-party Stage 1 (design of record:
 * mining/multi-party-design-2026-12-23/report.md §3.2–§3.4). The unit_type
 * list mirrors the backend's UNIT_TYPES in
 * fwber-backend-ts/src/services/RelationshipUnitService.ts — ONE canonical
 * vocabulary on both sides of the wire (the profile vocabulary sprawl the
 * Stage 0 inventory found — five inconsistent lists — is not repeated here).
 */

export const UNIT_TYPES = ['couple', 'triad', 'quad', 'group', 'custom'] as const;
export type UnitType = (typeof UNIT_TYPES)[number];

export const UNIT_TYPE_LABELS: Record<UnitType, string> = {
  couple: 'Couple',
  triad: 'Triad',
  quad: 'Quad',
  group: 'Group',
  custom: 'Custom',
};

export const UNIT_STATUSES = ['forming', 'active', 'paused', 'dissolving', 'dissolved'] as const;
export type UnitStatus = (typeof UNIT_STATUSES)[number];

export const UNIT_STATUS_LABELS: Record<UnitStatus, string> = {
  forming: 'Forming — waiting on every member\u2019s consent',
  active: 'Active',
  paused: 'Paused — a member has paused the unit',
  dissolving: 'Dissolving — a member withdrew; re-formation needs everyone\u2019s fresh consent',
  dissolved: 'Dissolved',
};

export const MEMBERSHIP_STATES = ['invited', 'active', 'paused', 'left', 'withdrawn'] as const;
export type MembershipState = (typeof MEMBERSHIP_STATES)[number];

export const MEMBERSHIP_STATE_LABELS: Record<MembershipState, string> = {
  invited: 'Invited — not yet consented',
  active: 'Member',
  paused: 'Paused',
  left: 'Left',
  withdrawn: 'Withdrawn',
};

export const SEEKING_TARGETS = ['individuals', 'units'] as const;
export type SeekingTarget = (typeof SEEKING_TARGETS)[number];

export const SEEKING_TARGET_LABELS: Record<SeekingTarget, string> = {
  individuals: 'Individuals',
  units: 'Other units',
};

export interface UnitMember {
  user_id: number;
  name: string | null;
  display_name: string | null;
  avatar_url: string | null;
  membership_state: MembershipState;
  role: string;
  joined_at: string | null;
  paused_at: string | null;
  has_current_consent: boolean;
}

export interface UnitInvitationDecision {
  member_user_id: number;
  decision: string;
}

export interface UnitPendingInvitation {
  id: number;
  invitee_user_id: number;
  invited_by_user_id: number;
  created_at?: string;
  decisions: UnitInvitationDecision[];
}

export interface Unit {
  id: number;
  unit_type: UnitType;
  display_name: string | null;
  bio: string | null;
  avatar_photo_id: number | null;
  status: UnitStatus;
  seeking_config: { seeks: SeekingTarget[]; configurations: string[]; note: string };
  consent_version: number;
  created_by_user_id: number;
  dissolved_at: string | null;
  dissolve_reason: string | null;
  created_at?: string;
  updated_at?: string;
  members: UnitMember[];
  pending_invitations: UnitPendingInvitation[];
  viewer_membership: {
    membership_state: MembershipState;
    role: string;
    has_current_consent: boolean;
  } | null;
}

export interface UnitMemberSummary {
  user_id: number;
  label: string;
  state: MembershipState;
  state_label: string;
  role: string;
  has_current_consent: boolean;
}

/**
 * One summary per member — ALWAYS the full set. A unit is its members;
 * a representative-only rendering (one face standing in for the unit) is
 * the single-operator pattern the design forbids, so this derivation is
 * pinned by lib/__tests__/units.test.ts.
 */
export function memberSummaries(unit: Pick<Unit, 'members'>): UnitMemberSummary[] {
  return (unit.members ?? []).map((m) => ({
    user_id: m.user_id,
    label: m.display_name || m.name || 'Member',
    state: m.membership_state,
    state_label: MEMBERSHIP_STATE_LABELS[m.membership_state] ?? m.membership_state,
    role: m.role,
    has_current_consent: m.has_current_consent,
  }));
}

export function unitDisplayName(unit: Pick<Unit, 'display_name' | 'members' | 'unit_type'>): string {
  if (unit.display_name) return unit.display_name;
  const names = memberSummaries(unit)
    .filter((m) => m.state !== 'withdrawn')
    .map((m) => m.label);
  if (names.length > 0) return names.join(' & ');
  return UNIT_TYPE_LABELS[unit.unit_type] ?? 'Unit';
}

export function myMembership(unit: Pick<Unit, 'members'>, userId: number): UnitMember | null {
  return (unit.members ?? []).find((m) => m.user_id === userId) ?? null;
}

/** True when the viewer is a standing member whose consent is stale at the unit's current consent_version. */
export function needsMyConsent(unit: Pick<Unit, 'members' | 'status'>, userId: number): boolean {
  if (unit.status === 'dissolved' || unit.status === 'dissolving') return false;
  const me = myMembership(unit, userId);
  if (!me) return false;
  if (me.membership_state !== 'active' && me.membership_state !== 'paused') return false;
  return !me.has_current_consent;
}

/** True when the viewer can invite: an active member of a non-dissolving unit. */
export function canInvite(unit: Pick<Unit, 'members' | 'status'>, userId: number): boolean {
  if (unit.status === 'dissolved' || unit.status === 'dissolving') return false;
  const me = myMembership(unit, userId);
  return !!me && me.membership_state === 'active';
}

/** Members whose acceptance is still outstanding for an invitation (inside-the-unit information only). */
export function outstandingAcceptances(
  unit: Pick<Unit, 'members'>,
  invitation: UnitPendingInvitation,
): UnitMemberSummary[] {
  const accepted = new Set(
    (invitation.decisions ?? [])
      .filter((d) => d.decision === 'accept')
      .map((d) => d.member_user_id),
  );
  return memberSummaries(unit).filter(
    (m) =>
      (m.state === 'active' || m.state === 'paused') && !accepted.has(m.user_id),
  );
}
