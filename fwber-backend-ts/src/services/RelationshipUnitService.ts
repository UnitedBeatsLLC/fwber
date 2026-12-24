import prisma from '../lib/prisma.js';

/**
 * RelationshipUnitService — Multi-party Stage 1 (design of record:
 * mining/multi-party-design-2026-12-23/report.md §3.2–§3.3).
 *
 * A unit is made of accounts, never instead of them. Every member keeps
 * their own account, DOB-gate standing, and veto. Consent is data, not
 * copy: no state transition is valid without the consent rows it requires,
 * and this service is the only writer of unit state.
 *
 * State machine:
 *   forming ── unanimous membership consent at the current consent_version ──► active
 *   active  ── any member pauses (self only) ──► paused ── that member unpauses ──► active
 *   any     ── a member withdraws ──► dissolving ── unanimous fresh reformation
 *   consent at a NEW consent_version ──► active; a 2-member unit that loses a
 *   member is dissolved, full stop; dissolving + another loss ──► dissolved.
 *
 * Structural rules (test-pinned in tests/RelationshipUnits.test.ts):
 *  - No member can be added, removed, paused, or unpaused by anyone but
 *    themselves (I2). There is no kick. Revoking membership consent IS
 *    withdrawal — one mechanism (I3).
 *  - An invitation resolves accepted only when the invitee accepts AND
 *    every standing member records an accept decision; an accept decision
 *    also writes that member's membership consent at the current version
 *    (the decision is the vote, the consent row is the attestation).
 *    Any single decline resolves the invitation and the service DELETES it
 *    and the invitee's invited-state row — decline = delete, the
 *    relationship_links precedent. No declined state is ever surfaced, and
 *    no notification is sent on a decline (Pillar 5, design §3.4).
 *  - Formation state is visible only inside the unit: reads by
 *    non-members answer 404 so existence itself does not leak.
 *  - consent_version increments on every membership-relevant change
 *    (invite issued, withdrawal into dissolving, reformation, seeking
 *    loosening). Consent recorded at an older version never activates a
 *    unit at a newer one (I1 version pinning).
 */

export const UNIT_TYPES = ['couple', 'triad', 'quad', 'group', 'custom'] as const;
export const UNIT_STATUSES = ['forming', 'active', 'paused', 'dissolving', 'dissolved'] as const;
export const MEMBERSHIP_STATES = ['invited', 'active', 'paused', 'left', 'withdrawn'] as const;
export const SEEKING_TARGETS = ['individuals', 'units'] as const;

export interface ConsentContext {
  ip?: string | null;
  userAgent?: string | null;
}

export class UnitServiceError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const notFound = () => new UnitServiceError(404, 'unit_not_found', 'Unit not found');
const conflict = (code: string, message: string) => new UnitServiceError(409, code, message);
const badRequest = (code: string, message: string) => new UnitServiceError(400, code, message);

type Tx = any; // Prisma transaction client (typed loosely, house style in services)

const STANDING = ['active', 'paused'];

export function defaultSeekingConfig(): any {
  return { seeks: ['individuals', 'units'], configurations: [], note: '' };
}

function normalizeSeekingConfig(input: any): any {
  if (input === undefined || input === null) return defaultSeekingConfig();
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw badRequest('invalid_seeking_config', 'seeking_config must be an object');
  }
  const seeks = input.seeks === undefined ? [] : input.seeks;
  if (!Array.isArray(seeks) || seeks.some((s: any) => !SEEKING_TARGETS.includes(s))) {
    throw badRequest('invalid_seeking_config', `seeking_config.seeks must be a subset of: ${SEEKING_TARGETS.join(', ')}`);
  }
  const configurations = input.configurations === undefined ? [] : input.configurations;
  if (!Array.isArray(configurations) || configurations.some((c: any) => typeof c !== 'string')) {
    throw badRequest('invalid_seeking_config', 'seeking_config.configurations must be an array of strings');
  }
  return {
    seeks: [...new Set(seeks)],
    configurations: [...new Set(configurations)],
    note: typeof input.note === 'string' ? input.note.slice(0, 500) : '',
  };
}

function isTightening(oldCfg: any, newCfg: any): boolean {
  const oldSeeks = new Set(oldCfg?.seeks ?? []);
  const newSeeks = new Set(newCfg?.seeks ?? []);
  const oldConf = new Set(oldCfg?.configurations ?? []);
  const newConf = new Set(newCfg?.configurations ?? []);
  // Adding a configuration where none were named is a loosening (the empty
  // set means "no restriction stated"); removing entries always tightens.
  const seeksOk = [...newSeeks].every((s) => oldSeeks.has(s));
  const confOk = oldConf.size === 0 ? newConf.size === 0 : [...newConf].every((c) => oldConf.has(c));
  return seeksOk && confOk;
}

/**
 * Most-restrictive boundary merge (design §3.2): hard_limits union (a limit
 * held by ANY member binds the whole unit), numeric caps take the minimum,
 * boolean allows are ANDed, string lists intersect, plain strings survive
 * only when unanimous. Computed at read time — never stored — so a member
 * tightening a boundary takes effect immediately and silently.
 */
export function mergeBoundaries(all: any[]): any {
  const objects = (all || []).filter((b) => b && typeof b === 'object' && !Array.isArray(b));
  return mergeObjects(objects);
}

function mergeObjects(objects: any[]): any {
  const out: any = {};
  const hard = new Set<string>();
  for (const o of objects) {
    if (Array.isArray(o.hard_limits)) o.hard_limits.forEach((h: any) => hard.add(String(h)));
  }
  out.hard_limits = [...hard].sort();
  const keys = new Set<string>();
  objects.forEach((o) => Object.keys(o).forEach((k) => { if (k !== 'hard_limits') keys.add(k); }));
  for (const key of keys) {
    const values = objects.map((o) => o[key]).filter((v) => v !== undefined && v !== null);
    if (values.length === 0) continue;
    const merged = mergeValue(values);
    if (merged !== undefined) out[key] = merged;
  }
  return out;
}

function mergeValue(values: any[]): any {
  if (values.every((v) => typeof v === 'number')) return Math.min(...values);
  if (values.every((v) => typeof v === 'boolean')) return values.every(Boolean);
  if (values.every((v) => Array.isArray(v))) {
    return values.reduce((acc: any[], arr: any[]) => acc.filter((x) => arr.includes(x)), [...(values[0] as any[])]);
  }
  if (values.every((v) => v && typeof v === 'object')) return mergeObjects(values);
  return values.every((v) => v === values[0]) ? values[0] : undefined;
}

async function writeConsent(tx: Tx, unit: any, userId: bigint, scope: string, assertions: any, ctx: ConsentContext) {
  return tx.relationship_unit_consents.create({
    data: {
      unit_id: unit.id,
      user_id: userId,
      scope,
      assertions: assertions ?? {},
      consent_version: unit.consent_version,
      ip_address: ctx.ip ?? null,
      user_agent: ctx.userAgent ? String(ctx.userAgent).slice(0, 512) : null,
    },
  });
}

async function liveConsentUserIds(tx: Tx, unit: any, scope: string): Promise<Set<string>> {
  const rows = await tx.relationship_unit_consents.findMany({
    where: { unit_id: unit.id, scope, consent_version: unit.consent_version, revoked_at: null },
    select: { user_id: true },
  });
  return new Set(rows.map((r: any) => r.user_id.toString()));
}

async function dissolveUnit(tx: Tx, unit: any, reason: string) {
  return tx.relationship_units.update({
    where: { id: unit.id },
    data: { status: 'dissolved', dissolved_at: new Date(), dissolve_reason: reason, updated_at: new Date() },
  });
}

/**
 * Recompute a unit's status from its member rows + live consents (I1).
 * 'dissolving' is sticky here: it resolves only through reformation
 * (attestConsent) or further withdrawal (withdrawMember).
 */
export async function refreshUnitStatus(tx: Tx, unitId: bigint) {
  const unit = await tx.relationship_units.findUnique({ where: { id: unitId } });
  if (!unit || unit.status === 'dissolved') return unit;
  const members = await tx.relationship_unit_members.findMany({ where: { unit_id: unitId } });
  const standing = members.filter((m: any) => STANDING.includes(m.membership_state));

  if (unit.status === 'dissolving') {
    if (standing.length < 2) return dissolveUnit(tx, unit, unit.dissolve_reason || 'member_withdrew');
    return unit;
  }

  let next = 'forming';
  if (standing.length >= 2) {
    const consented = await liveConsentUserIds(tx, unit, 'membership');
    const allConsented = standing.every((m: any) => consented.has(m.user_id.toString()));
    if (allConsented) {
      next = standing.some((m: any) => m.membership_state === 'paused') ? 'paused' : 'active';
    }
  }
  if (next !== unit.status) {
    return tx.relationship_units.update({
      where: { id: unitId },
      data: { status: next, updated_at: new Date() },
    });
  }
  return unit;
}

function profileOf(user: any) {
  const profiles = user?.user_profiles;
  const profile = Array.isArray(profiles) ? profiles[0] : profiles;
  return {
    name: user?.name ?? null,
    display_name: profile?.display_name ?? user?.name ?? null,
    avatar_url: profile?.avatar_url ?? null,
  };
}

export class RelationshipUnitService {
  // ─── Reads ────────────────────────────────────────────────────────────────

  async getMembership(db: any, unitId: bigint, userId: bigint) {
    return db.relationship_unit_members.findFirst({ where: { unit_id: unitId, user_id: userId } });
  }

  canView(unit: any, memberRow: any): boolean {
    if (!memberRow) return false;
    if (unit.status === 'dissolved') return MEMBERSHIP_STATES.includes(memberRow.membership_state);
    return ['invited', 'active', 'paused'].includes(memberRow.membership_state);
  }

  async getUnit(unitId: bigint, viewerId: bigint) {
    const unit = await prisma.relationship_units.findUnique({ where: { id: unitId } });
    if (!unit) throw notFound();
    const viewerRow = await this.getMembership(prisma, unitId, viewerId);
    if (!this.canView(unit, viewerRow)) throw notFound();
    return this.toDTO(prisma, unit, viewerId);
  }

  async toDTO(db: any, unit: any, viewerId: bigint) {
    const members = await db.relationship_unit_members.findMany({
      where: { unit_id: unit.id },
      include: {
        users: {
          select: {
            id: true,
            name: true,
            user_profiles: { select: { display_name: true, avatar_url: true } },
          },
        },
      },
      orderBy: { created_at: 'asc' as const },
    });
    const consented = await liveConsentUserIds(db, unit, 'membership');
    const invitations = await db.relationship_unit_invitations.findMany({
      where: { unit_id: unit.id, status: 'pending' },
      include: { decisions: true },
      orderBy: { created_at: 'asc' as const },
    });
    const viewerRow = members.find((m: any) => m.user_id === viewerId) ?? null;
    return {
      id: Number(unit.id),
      unit_type: unit.unit_type,
      display_name: unit.display_name,
      bio: unit.bio,
      avatar_photo_id: unit.avatar_photo_id ? Number(unit.avatar_photo_id) : null,
      status: unit.status,
      seeking_config: unit.seeking_config ?? defaultSeekingConfig(),
      consent_version: unit.consent_version,
      created_by_user_id: Number(unit.created_by_user_id),
      dissolved_at: unit.dissolved_at?.toISOString() ?? null,
      dissolve_reason: unit.dissolve_reason,
      created_at: unit.created_at?.toISOString(),
      updated_at: unit.updated_at?.toISOString(),
      // Every member is rendered — never a representative-only view.
      members: members.map((m: any) => ({
        user_id: Number(m.user_id),
        ...profileOf(m.users),
        membership_state: m.membership_state,
        role: m.role,
        joined_at: m.joined_at?.toISOString() ?? null,
        paused_at: m.paused_at?.toISOString() ?? null,
        has_current_consent: consented.has(m.user_id.toString()),
      })),
      pending_invitations: invitations.map((inv: any) => ({
        id: Number(inv.id),
        invitee_user_id: Number(inv.invitee_user_id),
        invited_by_user_id: Number(inv.invited_by_user_id),
        created_at: inv.created_at?.toISOString(),
        decisions: (inv.decisions || []).map((d: any) => ({
          member_user_id: Number(d.member_user_id),
          decision: d.decision,
        })),
      })),
      viewer_membership: viewerRow
        ? {
            membership_state: viewerRow.membership_state,
            role: viewerRow.role,
            has_current_consent: consented.has(viewerRow.user_id.toString()),
          }
        : null,
    };
  }

  async listMyUnits(userId: bigint) {
    const rows = await prisma.relationship_unit_members.findMany({
      where: { user_id: userId },
      select: { unit_id: true },
    });
    const dtos: any[] = [];
    for (const row of rows) {
      try {
        dtos.push(await this.getUnit(row.unit_id, userId));
      } catch (err: any) {
        if (err?.status !== 404) throw err; // not viewable (e.g. withdrawn from a live unit) — skip
      }
    }
    return dtos;
  }

  async listMyInvitations(userId: bigint) {
    const standingRows = await prisma.relationship_unit_members.findMany({
      where: { user_id: userId, membership_state: { in: STANDING } },
      select: { unit_id: true },
    });
    const standingUnitIds = standingRows.map((r: any) => r.unit_id);
    const invitations = await prisma.relationship_unit_invitations.findMany({
      where: {
        status: 'pending',
        OR: [{ invitee_user_id: userId }, { unit_id: { in: standingUnitIds } }],
      },
      include: {
        decisions: true,
        unit: { select: { id: true, unit_type: true, display_name: true, status: true, consent_version: true } },
        invitee: { select: { id: true, name: true, user_profiles: { select: { display_name: true, avatar_url: true } } } },
        invited_by: { select: { id: true, name: true, user_profiles: { select: { display_name: true, avatar_url: true } } } },
      },
      orderBy: { created_at: 'asc' as const },
    });
    return invitations.map((inv: any) => ({
      id: Number(inv.id),
      unit: {
        id: Number(inv.unit.id),
        unit_type: inv.unit.unit_type,
        display_name: inv.unit.display_name,
        status: inv.unit.status,
        consent_version: inv.unit.consent_version,
      },
      invitee: { user_id: Number(inv.invitee_user_id), ...profileOf(inv.invitee) },
      invited_by: { user_id: Number(inv.invited_by_user_id), ...profileOf(inv.invited_by) },
      is_invitee: inv.invitee_user_id === userId,
      created_at: inv.created_at?.toISOString(),
      decisions: (inv.decisions || []).map((d: any) => ({
        member_user_id: Number(d.member_user_id),
        decision: d.decision,
      })),
    }));
  }

  // ─── Formation ────────────────────────────────────────────────────────────

  async createUnit(creatorId: bigint, input: any, ctx: ConsentContext) {
    const unitType = input?.unit_type ?? 'couple';
    if (!UNIT_TYPES.includes(unitType)) {
      throw badRequest('invalid_unit_type', `unit_type must be one of: ${UNIT_TYPES.join(', ')}`);
    }
    const seekingConfig = normalizeSeekingConfig(input?.seeking_config);
    const unitId = await prisma.$transaction(async (tx: Tx) => {
      const unit = await tx.relationship_units.create({
        data: {
          created_by_user_id: creatorId,
          unit_type: unitType,
          display_name: input?.display_name ? String(input.display_name).slice(0, 255) : null,
          bio: input?.bio ? String(input.bio).slice(0, 5000) : null,
          seeking_config: seekingConfig,
          status: 'forming',
          consent_version: 1,
        },
      });
      const member = await tx.relationship_unit_members.create({
        data: {
          unit_id: unit.id,
          user_id: creatorId,
          membership_state: 'active',
          role: 'founder',
          joined_at: new Date(),
        },
      });
      // Creation IS the creator's attestation — recorded as a consent row.
      const consent = await writeConsent(tx, unit, creatorId, 'membership', input?.assertions ?? { kind: 'unit_creation' }, ctx);
      await tx.relationship_unit_members.update({
        where: { id: member.id },
        data: { consent_record_id: consent.id },
      });
      return unit.id;
    });
    return this.getUnit(unitId, creatorId);
  }

  async inviteMember(inviterId: bigint, unitId: bigint, inviteeUserId: bigint, ctx: ConsentContext) {
    if (inviteeUserId === inviterId) throw badRequest('cannot_invite_self', 'You cannot invite yourself to a unit');
    const unit = await prisma.relationship_units.findUnique({ where: { id: unitId } });
    if (!unit) throw notFound();
    const inviterRow = await this.getMembership(prisma, unitId, inviterId);
    if (!inviterRow || !['invited', 'active', 'paused'].includes(inviterRow.membership_state)) throw notFound();
    if (inviterRow.membership_state !== 'active') {
      throw conflict('inviter_not_active', 'Only an active member can invite — unpause first if you are paused');
    }
    if (unit.status === 'dissolved' || unit.status === 'dissolving') {
      throw conflict('unit_not_forming', 'This unit is dissolving or dissolved and cannot take invitations');
    }
    const invitee = await prisma.users.findUnique({ where: { id: inviteeUserId }, select: { id: true } });
    if (!invitee) throw badRequest('invitee_not_found', 'That account does not exist');
    const existingRow = await this.getMembership(prisma, unitId, inviteeUserId);
    if (existingRow && ['invited', 'active', 'paused'].includes(existingRow.membership_state)) {
      throw conflict('already_member', 'That person is already part of this unit');
    }
    const pending = await prisma.relationship_unit_invitations.findFirst({
      where: { unit_id: unitId, invitee_user_id: inviteeUserId, status: 'pending' },
    });
    if (pending) throw conflict('invitation_already_pending', 'An invitation to that person is already outstanding for this unit');

    const invitationId = await prisma.$transaction(async (tx: Tx) => {
      // A new proposed member changes what everyone consented to: the
      // version moves, and prior membership consents go stale (I1) until
      // each member re-attests — their accept decision on this invitation
      // is that re-attestation.
      const bumped = await tx.relationship_units.update({
        where: { id: unitId },
        data: { consent_version: { increment: 1 }, updated_at: new Date() },
      });
      if (existingRow) {
        await tx.relationship_unit_members.update({
          where: { id: existingRow.id },
          data: { membership_state: 'invited', left_at: null, paused_at: null, updated_at: new Date() },
        });
      } else {
        await tx.relationship_unit_members.create({
          data: { unit_id: unitId, user_id: inviteeUserId, membership_state: 'invited', role: 'member' },
        });
      }
      const invitation = await tx.relationship_unit_invitations.create({
        data: { unit_id: unitId, invitee_user_id: inviteeUserId, invited_by_user_id: inviterId, status: 'pending' },
      });
      await refreshUnitStatus(tx, unitId);
      return invitation.id;
    });
    return { invitation_id: Number(invitationId), unit: await this.getUnit(unitId, inviterId) };
  }

  async respondToInvitation(userId: bigint, invitationId: bigint, decision: string, assertions: any, ctx: ConsentContext) {
    if (decision !== 'accept' && decision !== 'decline') {
      throw badRequest('invalid_decision', "decision must be 'accept' or 'decline'");
    }
    const invitation = await prisma.relationship_unit_invitations.findUnique({ where: { id: invitationId } });
    if (!invitation || invitation.status !== 'pending') throw notFound();
    const unit = await prisma.relationship_units.findUnique({ where: { id: invitation.unit_id } });
    if (!unit || unit.status === 'dissolved') throw notFound();
    const isInvitee = invitation.invitee_user_id === userId;
    const memberRow = await this.getMembership(prisma, invitation.unit_id, userId);
    const isStandingMember = !!memberRow && STANDING.includes(memberRow.membership_state);
    if (!isInvitee && !isStandingMember) throw notFound();

    if (decision === 'decline') {
      // Decline = delete (relationship_links precedent). The invitation,
      // its decisions, and the invitee's invited-state row are removed;
      // nothing about the decline is surfaced to anyone, and no
      // notification is sent. The consent_version bump from the invite
      // stands — members re-attest via the consent endpoint.
      await prisma.$transaction(async (tx: Tx) => {
        await tx.relationship_unit_invitation_decisions.deleteMany({ where: { invitation_id: invitationId } });
        await tx.relationship_unit_invitations.delete({ where: { id: invitationId } });
        const inviteeRow = await tx.relationship_unit_members.findFirst({
          where: { unit_id: invitation.unit_id, user_id: invitation.invitee_user_id },
        });
        if (inviteeRow && inviteeRow.membership_state === 'invited') {
          await tx.relationship_unit_members.delete({ where: { id: inviteeRow.id } });
        }
        await refreshUnitStatus(tx, invitation.unit_id);
      });
      return { resolved: 'declined' as const, unit_id: Number(invitation.unit_id) };
    }

    // Accept: record the decision; the decision IS the member's
    // re-attestation, so a membership consent at the current version is
    // written alongside it.
    const resolved = await prisma.$transaction(async (tx: Tx) => {
      const freshUnit = await tx.relationship_units.findUnique({ where: { id: invitation.unit_id } });
      await tx.relationship_unit_invitation_decisions.upsert({
        where: { invitation_id_member_user_id: { invitation_id: invitationId, member_user_id: userId } },
        create: { invitation_id: invitationId, member_user_id: userId, decision: 'accept' },
        update: { decision: 'accept', decided_at: new Date() },
      });
      const consent = await writeConsent(
        tx,
        freshUnit,
        userId,
        'membership',
        { kind: 'invitation_acceptance', invitation_id: Number(invitationId), ...(assertions ?? {}) },
        ctx,
      );
      if (isInvitee) {
        await tx.relationship_unit_members.updateMany({
          where: { unit_id: invitation.unit_id, user_id: userId },
          data: { consent_record_id: consent.id },
        });
      }

      // Resolution: invitee accepted AND every standing member accepted.
      const decisions = await tx.relationship_unit_invitation_decisions.findMany({
        where: { invitation_id: invitationId },
      });
      const acceptedBy = new Set(
        decisions.filter((d: any) => d.decision === 'accept').map((d: any) => d.member_user_id.toString()),
      );
      const members = await tx.relationship_unit_members.findMany({ where: { unit_id: invitation.unit_id } });
      const standing = members.filter((m: any) => STANDING.includes(m.membership_state));
      const inviteeAccepted = acceptedBy.has(invitation.invitee_user_id.toString());
      const allMembersAccepted = standing.every((m: any) => acceptedBy.has(m.user_id.toString()));
      let didResolve = false;
      if (inviteeAccepted && allMembersAccepted) {
        await tx.relationship_unit_invitations.update({
          where: { id: invitationId },
          data: { status: 'accepted', resolved_at: new Date() },
        });
        await tx.relationship_unit_members.updateMany({
          where: { unit_id: invitation.unit_id, user_id: invitation.invitee_user_id },
          data: { membership_state: 'active', joined_at: new Date() },
        });
        didResolve = true;
      }
      await refreshUnitStatus(tx, invitation.unit_id);
      return didResolve;
    });

    return {
      resolved: resolved ? ('accepted' as const) : ('pending' as const),
      unit: await this.getUnit(invitation.unit_id, userId),
    };
  }

  async attestConsent(userId: bigint, unitId: bigint, scope: string, assertions: any, ctx: ConsentContext) {
    const unit = await prisma.relationship_units.findUnique({ where: { id: unitId } });
    if (!unit) throw notFound();
    const memberRow = await this.getMembership(prisma, unitId, userId);
    if (!memberRow) throw notFound();
    // A withdrawn member asking about their OWN state gets the honest 409
    // (it reveals nothing about the unit they no longer belong to); every
    // other non-viewer gets the existence-hiding 404.
    if (memberRow.membership_state === 'withdrawn') {
      throw conflict('membership_withdrawn', 'You have withdrawn from this unit; your consent cannot be re-attested');
    }
    if (!this.canView(unit, memberRow)) throw notFound();
    if (!scope || typeof scope !== 'string' || scope.length > 64) {
      throw badRequest('invalid_scope', 'scope is required (max 64 chars)');
    }

    if (scope === 'membership') {
      if (memberRow.membership_state === 'invited') {
        throw conflict('use_invitation_response', 'Respond to the invitation to attest your membership — joining requires every member\u2019s acceptance, not a solo attestation');
      }
      if (unit.status === 'dissolving') {
        throw conflict('unit_dissolving', 'This unit is dissolving — re-form it with a reformation consent, or it stays dissolved-bound');
      }
      await prisma.$transaction(async (tx: Tx) => {
        const freshUnit = await tx.relationship_units.findUnique({ where: { id: unitId } });
        const consent = await writeConsent(tx, freshUnit, userId, 'membership', assertions ?? { kind: 're_attestation' }, ctx);
        await tx.relationship_unit_members.update({
          where: { id: memberRow.id },
          data: { consent_record_id: consent.id },
        });
        await refreshUnitStatus(tx, unitId);
      });
      return this.getUnit(unitId, userId);
    }

    if (scope === 'reformation') {
      if (unit.status !== 'dissolving') {
        throw conflict('unit_not_dissolving', 'Reformation consent applies only while a unit is dissolving');
      }
      if (!STANDING.includes(memberRow.membership_state)) {
        throw conflict('not_a_member', 'Only a remaining member can re-form the unit');
      }
      await prisma.$transaction(async (tx: Tx) => {
        const freshUnit = await tx.relationship_units.findUnique({ where: { id: unitId } });
        await writeConsent(tx, freshUnit, userId, 'reformation', assertions ?? { kind: 'reformation' }, ctx);
        // Re-formation completes only when EVERY remaining standing member
        // has attested reformation at the current version (I4). On
        // completion their membership consents refresh at the same
        // version and the unit re-forms.
        const reformed = await liveConsentUserIds(tx, freshUnit, 'reformation');
        const members = await tx.relationship_unit_members.findMany({ where: { unit_id: unitId } });
        const standing = members.filter((m: any) => STANDING.includes(m.membership_state));
        const allReformed = standing.length >= 2 && standing.every((m: any) => reformed.has(m.user_id.toString()));
        if (allReformed) {
          for (const m of standing) {
            const consent = await writeConsent(tx, freshUnit, m.user_id, 'membership', { kind: 'reformation' }, ctx);
            await tx.relationship_unit_members.update({
              where: { id: m.id },
              data: { consent_record_id: consent.id },
            });
          }
          await tx.relationship_units.update({
            where: { id: unitId },
            data: { status: 'forming', updated_at: new Date() },
          });
        }
        await refreshUnitStatus(tx, unitId);
      });
      return this.getUnit(unitId, userId);
    }

    // Any other scope (unit_photo, seeking_change, interaction:<id>, …) is
    // recorded as attestation data with no state effect in Stage 1.
    await prisma.$transaction(async (tx: Tx) => {
      const freshUnit = await tx.relationship_units.findUnique({ where: { id: unitId } });
      await writeConsent(tx, freshUnit, userId, scope, assertions ?? {}, ctx);
    });
    return this.getUnit(unitId, userId);
  }

  // ─── Pause / withdraw (self only — I2/I3) ─────────────────────────────────

  async pauseMember(userId: bigint, unitId: bigint) {
    const unit = await prisma.relationship_units.findUnique({ where: { id: unitId } });
    if (!unit) throw notFound();
    const memberRow = await this.getMembership(prisma, unitId, userId);
    if (!memberRow || !this.canView(unit, memberRow)) throw notFound();
    if (memberRow.membership_state !== 'active') {
      throw conflict('not_active', 'Only an active membership can be paused');
    }
    await prisma.$transaction(async (tx: Tx) => {
      await tx.relationship_unit_members.update({
        where: { id: memberRow.id },
        data: { membership_state: 'paused', paused_at: new Date() },
      });
      await refreshUnitStatus(tx, unitId);
    });
    return this.getUnit(unitId, userId);
  }

  async unpauseMember(userId: bigint, unitId: bigint) {
    const unit = await prisma.relationship_units.findUnique({ where: { id: unitId } });
    if (!unit) throw notFound();
    const memberRow = await this.getMembership(prisma, unitId, userId);
    if (!memberRow || !this.canView(unit, memberRow)) throw notFound();
    // Only the paused member can unpause themselves — there is no path
    // here that touches another member's row (I2).
    if (memberRow.membership_state !== 'paused') {
      throw conflict('not_paused', 'Only your own paused membership can be unpaused, and only by you');
    }
    await prisma.$transaction(async (tx: Tx) => {
      await tx.relationship_unit_members.update({
        where: { id: memberRow.id },
        data: { membership_state: 'active', paused_at: null },
      });
      await refreshUnitStatus(tx, unitId);
    });
    return this.getUnit(unitId, userId);
  }

  async withdrawMember(userId: bigint, unitId: bigint, ctx: ConsentContext) {
    const unit = await prisma.relationship_units.findUnique({ where: { id: unitId } });
    if (!unit) throw notFound();
    const memberRow = await this.getMembership(prisma, unitId, userId);
    if (!memberRow || !this.canView(unit, memberRow)) throw notFound();
    if (memberRow.membership_state === 'withdrawn') {
      throw conflict('already_withdrawn', 'You have already withdrawn from this unit');
    }

    await prisma.$transaction(async (tx: Tx) => {
      if (memberRow.membership_state === 'invited') {
        // Withdrawing before joining = declining every outstanding
        // invitation for this user in this unit: delete, no trace.
        const invitations = await tx.relationship_unit_invitations.findMany({
          where: { unit_id: unitId, invitee_user_id: userId, status: 'pending' },
          select: { id: true },
        });
        for (const inv of invitations) {
          await tx.relationship_unit_invitation_decisions.deleteMany({ where: { invitation_id: inv.id } });
          await tx.relationship_unit_invitations.delete({ where: { id: inv.id } });
        }
        await tx.relationship_unit_members.delete({ where: { id: memberRow.id } });
        await refreshUnitStatus(tx, unitId);
        return;
      }
      // Revoking membership consent IS withdrawal — one mechanism.
      await tx.relationship_unit_consents.updateMany({
        where: { unit_id: unitId, user_id: userId, revoked_at: null, scope: { in: ['membership', 'reformation'] } },
        data: { revoked_at: new Date() },
      });
      await tx.relationship_unit_members.update({
        where: { id: memberRow.id },
        data: { membership_state: 'withdrawn', left_at: new Date() },
      });
      const members = await tx.relationship_unit_members.findMany({ where: { unit_id: unitId } });
      const standing = members.filter((m: any) => STANDING.includes(m.membership_state));
      const freshUnit = await tx.relationship_units.findUnique({ where: { id: unitId } });
      if (freshUnit.status !== 'dissolved') {
        if (standing.length < 2) {
          // A 2-member unit that loses a member is dissolved, full stop (I4).
          await dissolveUnit(tx, freshUnit, 'member_withdrew');
        } else {
          // ≥3: dissolving. Re-formation requires fresh consent from every
          // remaining member at a NEW consent_version (I4).
          await tx.relationship_units.update({
            where: { id: unitId },
            data: {
              status: 'dissolving',
              consent_version: { increment: 1 },
              updated_at: new Date(),
            },
          });
        }
      }
    });
    // The caller was a member when they made this call, so the response
    // describes the unit they just left — built via toDTO directly rather
    // than getUnit, whose visibility gate (correctly) shuts for a
    // withdrawn member of a still-live unit.
    const unitAfter = await prisma.relationship_units.findUnique({ where: { id: unitId } });
    if (!unitAfter) throw notFound();
    return this.toDTO(prisma, unitAfter, userId);
  }

  // ─── Seeking config + boundaries ──────────────────────────────────────────

  async updateSeekingConfig(userId: bigint, unitId: bigint, input: any, ctx: ConsentContext) {
    const unit = await prisma.relationship_units.findUnique({ where: { id: unitId } });
    if (!unit) throw notFound();
    const memberRow = await this.getMembership(prisma, unitId, userId);
    if (!memberRow || !this.canView(unit, memberRow)) throw notFound();
    if (memberRow.membership_state !== 'active') {
      throw conflict('not_active', 'Only an active member can change what the unit is seeking');
    }
    const next = normalizeSeekingConfig(input);
    const tightening = isTightening(unit.seeking_config ?? defaultSeekingConfig(), next);
    await prisma.$transaction(async (tx: Tx) => {
      if (tightening) {
        // Any member can tighten, effective immediately (most-restrictive).
        await tx.relationship_units.update({
          where: { id: unitId },
          data: { seeking_config: next, updated_at: new Date() },
        });
      } else {
        // Loosening changes the terms everyone consented to: version bump,
        // and the unit re-forms only on unanimous re-attestation.
        await tx.relationship_units.update({
          where: { id: unitId },
          data: { seeking_config: next, consent_version: { increment: 1 }, updated_at: new Date() },
        });
        const freshUnit = await tx.relationship_units.findUnique({ where: { id: unitId } });
        await writeConsent(tx, freshUnit, userId, 'seeking_change', { kind: 'seeking_loosened', seeking_config: next }, ctx);
      }
      await refreshUnitStatus(tx, unitId);
    });
    return this.getUnit(unitId, userId);
  }

  async setBoundaries(userId: bigint, input: { unit_id?: number | null; boundaries: any }) {
    if (!input?.boundaries || typeof input.boundaries !== 'object' || Array.isArray(input.boundaries)) {
      throw badRequest('invalid_boundaries', 'boundaries must be an object');
    }
    const unitId = input.unit_id ? BigInt(input.unit_id) : null;
    if (unitId !== null) {
      const memberRow = await this.getMembership(prisma, unitId, userId);
      if (!memberRow || memberRow.membership_state === 'withdrawn') throw notFound();
    }
    const existing = await prisma.unit_member_boundaries.findFirst({
      where: { user_id: userId, unit_id: unitId },
    });
    const row = existing
      ? await prisma.unit_member_boundaries.update({
          where: { id: existing.id },
          data: { boundaries: input.boundaries, updated_at: new Date() },
        })
      : await prisma.unit_member_boundaries.create({
          data: { user_id: userId, unit_id: unitId, boundaries: input.boundaries },
        });
    return {
      id: Number(row.id),
      user_id: Number(row.user_id),
      unit_id: row.unit_id ? Number(row.unit_id) : null,
      boundaries: row.boundaries,
      updated_at: row.updated_at?.toISOString(),
    };
  }

  async getBoundaries(unitId: bigint, viewerId: bigint) {
    const unit = await prisma.relationship_units.findUnique({ where: { id: unitId } });
    if (!unit) throw notFound();
    const viewerRow = await this.getMembership(prisma, unitId, viewerId);
    if (!this.canView(unit, viewerRow)) throw notFound();
    const members = await prisma.relationship_unit_members.findMany({ where: { unit_id: unitId } });
    const standing = members.filter((m: any) => STANDING.includes(m.membership_state));
    const perMember: any[] = [];
    const applicable: any[] = [];
    for (const m of standing) {
      const perUnit = await prisma.unit_member_boundaries.findFirst({
        where: { user_id: m.user_id, unit_id: unitId },
      });
      const global = perUnit
        ? null
        : await prisma.unit_member_boundaries.findFirst({ where: { user_id: m.user_id, unit_id: null } });
      const row = perUnit ?? global;
      perMember.push({
        user_id: Number(m.user_id),
        source: perUnit ? 'unit' : global ? 'global' : 'none',
        boundaries: row?.boundaries ?? {},
      });
      applicable.push(row?.boundaries ?? {});
    }
    return {
      unit_id: Number(unitId),
      members: perMember,
      // The effective boundary is the most-restrictive intersection across
      // members, computed here at read time — never stored stale.
      effective: mergeBoundaries(applicable),
    };
  }
}

export const relationshipUnitService = new RelationshipUnitService();
