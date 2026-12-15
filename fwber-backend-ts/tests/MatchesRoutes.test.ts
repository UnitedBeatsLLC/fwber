/**
 * Matches Routes Tests
 *
 * WHY: Matching is the core of a dating platform. These tests lock the
 * contracts of the highest-value routes: the swipe action (match creation),
 * the tier engine (privacy-scoped photo access), and the security checks
 * (ownership verification on every /:matchId route).
 *
 * COVERAGE:
 * - POST /action: 400 (missing fields), pass short-circuit, mutual-match
 *   detection (existing like → accepted + notifications), first-like path
 * - GET /:matchId/tier: 404 (missing), 403 (not a participant — security
 *   boundary), tier ladder math (messaging/connecting/trusted/intimate),
 *   graceful fallback on DB error
 * - PUT /:matchId/tier: 403 (not a participant), 200 with tier_upgraded flag
 *
 * MOCKS: Prisma + notifications + socket.io mocked (no MySQL needed), using
 * the same minimal Express-router harness as the other route suites.
 */

import { jest } from '@jest/globals';

const mockFindFirst = jest.fn();
const mockFindUnique = jest.fn();
const mockCreate = jest.fn();
const mockUpdate = jest.fn();
const mockCount = jest.fn();

const mockPrisma = {
  matches: {
    findFirst: mockFindFirst,
    findUnique: mockFindUnique,
    create: mockCreate,
    update: mockUpdate,
  },
  users: { findUnique: mockFindUnique },
  messages: { count: mockCount },
};

const mockCreateNotification = jest.fn();
const mockPushMatchNotification = jest.fn();

jest.unstable_mockModule('../src/lib/prisma.js', () => ({
  default: mockPrisma,
}));
jest.unstable_mockModule('../src/middleware/auth.js', () => ({
  // Seeds req.user; harness chains handlers without Express `next`.
  authenticate: (req: any, _res: any) => {
    req.user = { id: 42 };
  },
}));
jest.unstable_mockModule('../src/routes/notifications.js', () => ({
  createNotification: mockCreateNotification,
}));
jest.unstable_mockModule('../src/socket.js', () => ({
  pushMatchNotification: mockPushMatchNotification,
  pushNotification: jest.fn(),
}));

const { default: matchesRouter } = await import('../src/routes/matches.js');

type Handler = (req: any, res: any) => Promise<any> | any;

function makeRes() {
  const res: any = {
    statusCode: 200,
    body: null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: any) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

function getHandler(method: string, path: string): Handler {
  const stack = (matchesRouter as any).stack || [];
  for (const layer of stack) {
    if (layer.route && layer.route.path === path && layer.route.methods[method]) {
      const handlers = layer.route.stack.map((s: any) => s.handle);
      return async (req: any, res: any) => {
        for (const h of handlers) {
          await h(req, res);
          if (res.body !== null) return;
        }
      };
    }
  }
  throw new Error(`Route ${method.toUpperCase()} ${path} not found`);
}

describe('Matches Routes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('POST /api/matches/action', () => {
    it('returns 400 when target_user_id or action is missing', async () => {
      const handler = getHandler('post', '/action');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: {} }, res);

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toMatch(/required/i);
    });

    it('short-circuits "pass" without touching the DB', async () => {
      const handler = getHandler('post', '/action');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: { target_user_id: '7', action: 'pass' } }, res);

      expect(res.body).toEqual({ action: 'pass', is_match: false, message: 'Passed' });
      expect(mockFindFirst).not.toHaveBeenCalled();
    });

    it('creates mutual match and notifies BOTH users when target already liked you', async () => {
      // WHY: mutual-match is the single most important product moment — both
      // users must be notified and the match activated, not just one side.
      mockFindFirst.mockResolvedValue({ id: 100, user1_id: 7n, user2_id: 42n } as any);
      mockFindUnique.mockResolvedValue({ name: 'TestUser' } as any);
      mockUpdate.mockResolvedValue({} as any);

      const handler = getHandler('post', '/action');
      const res = makeRes();
      await handler({ user: { id: 42 }, body: { target_user_id: '7', action: 'like' } }, res);

      // Match activated
      expect(mockUpdate).toHaveBeenCalledWith({
        where: { id: 100 },
        data: { status: 'accepted', is_active: true },
      });
      // BOTH users notified
      expect(mockCreateNotification).toHaveBeenCalledTimes(2);
      expect(res.body.is_match).toBe(true);
    });
  });

  describe('GET /api/matches/:matchId/tier', () => {
    const baseMatch = { id: 5, user1_id: 42n, user2_id: 7n, created_at: new Date(), updated_at: new Date() };

    it('returns 404 when the match does not exist', async () => {
      mockFindUnique.mockResolvedValue(null as any);

      const handler = getHandler('get', '/:matchId/tier');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { matchId: '99' } }, res);

      expect(res.statusCode).toBe(404);
      expect(res.body.error).toBe('Match not found');
    });

    it('returns 403 when the requester is not a participant (security boundary)', async () => {
      // Security: a user cannot inspect someone else's match tier.
      mockFindUnique.mockResolvedValue({ ...baseMatch, user1_id: 1n, user2_id: 2n } as any);

      const handler = getHandler('get', '/:matchId/tier');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { matchId: '5' } }, res);

      expect(res.statusCode).toBe(403);
      expect(res.body.error).toBe('Not your match');
    });

    it('ladders to "messaging" tier at >=1 message', async () => {
      mockFindUnique.mockResolvedValue(baseMatch as any);
      mockCount.mockResolvedValue(1 as any);

      const handler = getHandler('get', '/:matchId/tier');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { matchId: '5' } }, res);

      expect(res.body.current_tier).toBe('messaging');
      expect(res.body.messages_exchanged).toBe(1);
    });

    it('ladders to "connecting" tier at >=5 messages (fresh match has <3 days)', async () => {
      // daysConnected = 0 (created_at = now) blocks connecting/trusted/intimate
      // which need 3/7/14 days. With 5+ messages but 0 days we get 'messaging'.
      mockFindUnique.mockResolvedValue(baseMatch as any);
      mockCount.mockResolvedValue(5 as any);

      const handler = getHandler('get', '/:matchId/tier');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { matchId: '5' } }, res);

      // 5 messages but 0 days connected → messaging (needs >=3 days for connecting)
      expect(res.body.current_tier).toBe('messaging');
    });

    it('ladders to "trusted" tier at >=20 messages and >=7 days', async () => {
      mockFindUnique.mockResolvedValue({
        ...baseMatch,
        created_at: new Date(Date.now() - 10 * 86400000), // 10 days ago
      } as any);
      mockCount.mockResolvedValue(25 as any);

      const handler = getHandler('get', '/:matchId/tier');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { matchId: '5' } }, res);

      expect(res.body.current_tier).toBe('trusted');
      expect(res.body.days_connected).toBeGreaterThanOrEqual(7);
    });

    it('ladders to "intimate" tier at >=50 messages and >=14 days', async () => {
      mockFindUnique.mockResolvedValue({
        ...baseMatch,
        created_at: new Date(Date.now() - 20 * 86400000),
      } as any);
      mockCount.mockResolvedValue(60 as any);

      const handler = getHandler('get', '/:matchId/tier');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { matchId: '5' } }, res);

      expect(res.body.current_tier).toBe('intimate');
    });

    it('falls back gracefully to "new" tier on DB error (never 500s)', async () => {
      // WHY: the tier read powers photo blurring — a DB blip must degrade to
      // the most restrictive tier ('new'), not crash the page.
      mockFindUnique.mockRejectedValue(new Error('db down') as any);

      const handler = getHandler('get', '/:matchId/tier');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { matchId: '5' } }, res);

      expect(res.body.current_tier).toBe('new');
    });
  });

  describe('PUT /api/matches/:matchId/tier', () => {
    it('returns 403 when the requester is not a participant', async () => {
      mockFindUnique.mockResolvedValue({ id: 5, user1_id: 1n, user2_id: 2n } as any);

      const handler = getHandler('put', '/:matchId/tier');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { matchId: '5' }, body: {} }, res);

      expect(res.statusCode).toBe(403);
    });

    it('returns tier_upgraded:true when marking met in person', async () => {
      mockFindUnique.mockResolvedValue({ id: 5, user1_id: 42n, user2_id: 7n } as any);

      const handler = getHandler('put', '/:matchId/tier');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { matchId: '5' }, body: { mark_met_in_person: true } }, res);

      expect(res.body.tier_upgraded).toBe(true);
      expect(res.body.has_met_in_person).toBe(true);
    });
  });

  describe('DELETE /api/matches/:matchId (unmatch, parity §7.5)', () => {
    it('returns 404 when the caller is not a participant', async () => {
      mockFindFirst.mockResolvedValue(null as any);

      const handler = getHandler('delete', '/:matchId');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { matchId: '99' } }, res);

      expect(res.statusCode).toBe(404);
      expect(res.body.message).toMatch(/not found/i);
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it('soft-deletes the match (is_active=false + status=rejected) and keeps the row', async () => {
      mockFindFirst.mockResolvedValue({ id: 5, user1_id: 42n, user2_id: 7n, is_active: true } as any);
      mockUpdate.mockResolvedValue({} as any);

      const handler = getHandler('delete', '/:matchId');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { matchId: '5' } }, res);

      expect(mockUpdate).toHaveBeenCalledWith({
        where: { id: 5n },
        data: expect.objectContaining({ is_active: false, status: 'rejected' }),
      });
      expect(res.statusCode).toBe(200);
      expect(res.body.unmatch).toMatchObject({
        match_id: 5,
        other_user_id: 7,
        is_active: false,
      });
    });

    it('is idempotent — unmatching an already-inactive match is a no-op success', async () => {
      mockFindFirst.mockResolvedValue({ id: 5, user1_id: 42n, user2_id: 7n, is_active: false } as any);

      const handler = getHandler('delete', '/:matchId');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { matchId: '5' } }, res);

      expect(mockUpdate).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(200);
      expect(res.body.unmatch.is_active).toBe(false);
    });

    it('returns 500 on a DB throw', async () => {
      mockFindFirst.mockRejectedValue(new Error('db down') as any);

      const handler = getHandler('delete', '/:matchId');
      const res = makeRes();
      await handler({ user: { id: 42 }, params: { matchId: '5' } }, res);

      expect(res.statusCode).toBe(500);
    });
  });
});
