import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import prisma from '../lib/prisma.js';
import {
  relationshipUnitService,
  UnitServiceError,
} from '../services/RelationshipUnitService.js';
import { createNotification } from './notifications.js';

/**
 * /api/units — Multi-party Stage 1 (design §3.2–§3.4).
 *
 * Mounted behind the global DOB gate like every other /api surface — the
 * gate's exempt list is untouched, so a DOB-less account gets
 * 403 dob_required here exactly as everywhere else.
 *
 * Formation state is visible only inside a unit: the service answers 404
 * for non-members so a unit's existence never leaks. Declines delete the
 * invitation and are NEVER notified — the inviter's list simply no longer
 * shows it (relationship_links precedent, Pillar 5).
 */

const router = Router();
router.use(authenticate);

function ctxOf(req: any) {
  return {
    ip: (req.ip as string) || null,
    userAgent: (req.headers?.['user-agent'] as string) || null,
  };
}

function handleError(res: any, err: any) {
  if (err instanceof UnitServiceError) {
    return res.status(err.status).json({ error: err.code, message: err.message });
  }
  console.error('[units] error:', err?.message || err);
  return res.status(500).json({ error: 'internal_error', message: 'Something went wrong' });
}

function parseId(raw: any): bigint | null {
  try {
    const n = BigInt(raw);
    return n > 0n ? n : null;
  } catch {
    return null;
  }
}

async function displayName(userId: bigint): Promise<string> {
  const user = await prisma.users.findUnique({
    where: { id: userId },
    select: { name: true, user_profiles: { select: { display_name: true } } },
  });
  const profiles: any = (user as any)?.user_profiles;
  const profile = Array.isArray(profiles) ? profiles[0] : profiles;
  return profile?.display_name || user?.name || 'A member';
}

async function notify(userId: bigint, title: string, body: string) {
  await createNotification(userId, title, body).catch(() => {});
}

// ─── Literal routes first (before /:id) ─────────────────────────────────────

// GET /api/units/mine — my units + invitations awaiting my decision
router.get('/mine', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const [units, invitations] = await Promise.all([
      relationshipUnitService.listMyUnits(userId),
      relationshipUnitService.listMyInvitations(userId),
    ]);
    res.json({ units, invitations });
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/units/invitations/mine
router.get('/invitations/mine', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    res.json({ invitations: await relationshipUnitService.listMyInvitations(userId) });
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/units/invitations/:invitationId/respond { decision, assertions }
router.post('/invitations/:invitationId/respond', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const invitationId = parseId(req.params.invitationId);
    if (!invitationId) return res.status(400).json({ error: 'invalid_id', message: 'Invalid invitation id' });
    const before = await prisma.relationship_unit_invitations.findUnique({
      where: { id: invitationId },
      select: { unit_id: true, invitee_user_id: true, status: true },
    });
    const result = await relationshipUnitService.respondToInvitation(
      userId,
      invitationId,
      req.body?.decision,
      req.body?.assertions,
      ctxOf(req),
    );
    // An accepted invitation that activates (or re-activates) the unit is
    // visible to all members — notify them. A decline is never notified.
    if (result.resolved === 'accepted' && before) {
      const unit: any = result.unit;
      if (unit && (unit.status === 'active' || unit.status === 'paused')) {
        const label = unit.display_name || 'your relationship unit';
        for (const m of unit.members) {
          if (['active', 'paused'].includes(m.membership_state)) {
            await notify(BigInt(m.user_id), '💞 Unit membership complete', `Every member has consented — ${label} is now ${unit.status}.`);
          }
        }
      }
    }
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
});

// PUT /api/units/my-boundaries { unit_id?, boundaries }
router.put('/my-boundaries', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const row = await relationshipUnitService.setBoundaries(userId, {
      unit_id: req.body?.unit_id ?? null,
      boundaries: req.body?.boundaries,
    });
    res.json({ boundary: row });
  } catch (err) {
    handleError(res, err);
  }
});

// ─── Units ──────────────────────────────────────────────────────────────────

// POST /api/units — create a unit (creator attests membership at creation)
router.post('/', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const unit = await relationshipUnitService.createUnit(userId, req.body ?? {}, ctxOf(req));
    res.status(201).json({ unit });
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/units/:id — members only; non-members get 404
router.get('/:id', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const unitId = parseId(req.params.id);
    if (!unitId) return res.status(404).json({ error: 'unit_not_found', message: 'Unit not found' });
    res.json({ unit: await relationshipUnitService.getUnit(unitId, userId) });
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/units/:id/boundaries — per-member rows + computed effective set
router.get('/:id/boundaries', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const unitId = parseId(req.params.id);
    if (!unitId) return res.status(404).json({ error: 'unit_not_found', message: 'Unit not found' });
    res.json(await relationshipUnitService.getBoundaries(unitId, userId));
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/units/:id/invite { invitee_user_id }
router.post('/:id/invite', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const unitId = parseId(req.params.id);
    if (!unitId) return res.status(404).json({ error: 'unit_not_found', message: 'Unit not found' });
    const inviteeUserId = parseId(req.body?.invitee_user_id);
    if (!inviteeUserId) return res.status(400).json({ error: 'invalid_invitee', message: 'invitee_user_id is required' });
    const result = await relationshipUnitService.inviteMember(userId, unitId, inviteeUserId, ctxOf(req));
    const inviterName = await displayName(userId);
    const unitLabel = (result.unit as any)?.display_name || 'a relationship unit';
    await notify(inviteeUserId, '💞 Relationship unit invitation', `${inviterName} invited you to join ${unitLabel}. It forms only if every member agrees — including you.`);
    res.status(201).json(result);
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/units/:id/consent { scope, assertions }
router.post('/:id/consent', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const unitId = parseId(req.params.id);
    if (!unitId) return res.status(404).json({ error: 'unit_not_found', message: 'Unit not found' });
    const unit = await relationshipUnitService.attestConsent(
      userId,
      unitId,
      req.body?.scope ?? 'membership',
      req.body?.assertions,
      ctxOf(req),
    );
    res.json({ unit });
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/units/:id/reform — reformation consent while dissolving
router.post('/:id/reform', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const unitId = parseId(req.params.id);
    if (!unitId) return res.status(404).json({ error: 'unit_not_found', message: 'Unit not found' });
    const unit = await relationshipUnitService.attestConsent(
      userId,
      unitId,
      'reformation',
      req.body?.assertions,
      ctxOf(req),
    );
    res.json({ unit });
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/units/:id/pause — self only; takes the whole unit out of discovery
router.post('/:id/pause', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const unitId = parseId(req.params.id);
    if (!unitId) return res.status(404).json({ error: 'unit_not_found', message: 'Unit not found' });
    const unit = await relationshipUnitService.pauseMember(userId, unitId);
    res.json({ unit });
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/units/:id/unpause — only the paused member, only themselves
router.post('/:id/unpause', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const unitId = parseId(req.params.id);
    if (!unitId) return res.status(404).json({ error: 'unit_not_found', message: 'Unit not found' });
    const unit = await relationshipUnitService.unpauseMember(userId, unitId);
    res.json({ unit });
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/units/:id/withdraw — revoke membership consent = withdrawal
router.post('/:id/withdraw', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const unitId = parseId(req.params.id);
    if (!unitId) return res.status(404).json({ error: 'unit_not_found', message: 'Unit not found' });
    const before: any = await relationshipUnitService.getUnit(unitId, userId).catch(() => null);
    const unit: any = await relationshipUnitService.withdrawMember(userId, unitId, ctxOf(req));
    // Withdrawal is visible to the remaining members (nothing silently
    // continues); it is never signaled outside the unit.
    if (before) {
      for (const m of before.members) {
        if (m.user_id !== Number(userId) && ['active', 'paused'].includes(m.membership_state)) {
          await notify(
            BigInt(m.user_id),
            'A member has withdrawn',
            unit.status === 'dissolved'
              ? 'The unit has dissolved — a member withdrew and fewer than two members remain.'
              : 'The unit is dissolving. It can re-form only if every remaining member consents again.',
          );
        }
      }
    }
    res.json({ unit });
  } catch (err) {
    handleError(res, err);
  }
});

// PUT /api/units/:id/seeking { seeks, configurations, note }
router.put('/:id/seeking', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const unitId = parseId(req.params.id);
    if (!unitId) return res.status(404).json({ error: 'unit_not_found', message: 'Unit not found' });
    const unit = await relationshipUnitService.updateSeekingConfig(userId, unitId, req.body ?? {}, ctxOf(req));
    res.json({ unit });
  } catch (err) {
    handleError(res, err);
  }
});

export default router;
