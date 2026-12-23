/**
 * Matches Routes — Extended Contract Tests
 *
 * WHY: `MatchesRoutes.test.ts` covers only 3 of the 15 endpoints in
 * `src/routes/matches.ts` (`POST /action`, `GET|PUT /:matchId/tier`).
 * The other 12 carry the rest of the matching surface: discovery scoring,
 * the conversation roster that `/messages` reads, NFC proximity matching,
 * and the paid AI-insights unlock (real token spend). Those are exactly the
 * paths where a regression silently breaks matching or moves money, so the
 * contracts are pinned here.
 *
 * COVERAGE (the previously untested 12):
 * - GET /                  discovery scoring, sort order, DB-error fallback
 * - GET /established       match+friend merge, block exclusion, last_message
 *                          hydration, synthetic friend ID offset, error fallback
 * - GET /history           row mapping, error fallback
 * - POST /:matchId/feedback  400 missing rating / 404 non-participant /
 *                            200 echo / 500 throw
 * - GET /:matchId/feedback   stub shape ({submitted:false})
 * - GET /tiers-summary     tier_counts aggregation, error fallback
 * - GET /insights/unlocked match_count value, error fallback
 * - GET /insights/available affordability vs token_balance, error fallback
 * - POST /nfc-exchange     400 x3 (missing / bad peer_id / self), 404 peer,
 *                          403 bidirectional block, 200 create, 200 update,
 *                          500 throw
 * - GET /:matchId/insights lock state via content_unlocks / creator_sub /
 *                          self, score clamp, 500 throw
 * - POST /:matchId/insights/unlock  idempotent already_unlocked, 402 on low
 *                          balance, 200 atomic 10-FWB charge, 500 throw
 * - GET /:matchId/photos   404 / 403 security boundary, URL mapping,
 *                          error fallback
 *
 * MOCKS: Prisma + auth + notifications + socket mocked (no MySQL needed),
 * same minimal Express-router harness as the sibling route suites.
 */

// `tsconfig.json` sets `"types": []`, so Jest's globals are NOT ambient here.
// Import them explicitly (the pattern the older suites use) rather than relying
// on describe/it/expect leaking in from the runtime.
import { jest, describe, it, expect, beforeEach } from '@jest/globals';

// ─── Per-model mocks ────────────────────────────────────────────────────────
// Deliberately NOT shared across models: several handlers call two different
// models with the same shape (e.g. matches.findUnique and users.findUnique),
// and a single shared fn makes the call-order assertions lie.

// Explicit mock signature: a bare `jest.fn()` infers a `never` resolved type,
// which makes every `mockResolvedValue(...)` a TS2345. Typing the return as
// `Promise<any>` keeps the Prisma surface loose without lying about the call.
type MockFn = jest.Mock<(...args: any[]) => Promise<any>>;
const m: Record<string, MockFn> = {
  matchesFindMany: jest.fn(),
  matchesFindFirst: jest.fn(),
  matchesFindUnique: jest.fn(),
  matchesCreate: jest.fn(),
  matchesUpdate: jest.fn(),
  matchesCount: jest.fn(),
  usersFindMany: jest.fn(),
  usersFindUnique: jest.fn(),
  usersUpdate: jest.fn(),
  profilesFindFirst: jest.fn(),
  photosFindMany: jest.fn(),
  blocksFindMany: jest.fn(),
  blocksFindFirst: jest.fn(),
  friendsFindMany: jest.fn(),
  tiersFindMany: jest.fn(),
  unlocksFindUnique: jest.fn(),
  unlocksCreate: jest.fn(),
  subsFindFirst: jest.fn(),
  messagesCount: jest.fn(),
  messagesFindFirst: jest.fn(),
  proofsCreate: jest.fn(),
  notificationsCreate: jest.fn(),
  walletCreate: jest.fn(),
};

const txMock = {
  users: { findUnique: m.usersFindUnique, update: m.usersUpdate },
  content_unlocks: { create: m.unlocksCreate },
  wallet_transactions: { create: m.walletCreate },
};

const mockPrisma = {
  matches: {
    findMany: m.matchesFindMany,
    findFirst: m.matchesFindFirst,
    findUnique: m.matchesFindUnique,
    create: m.matchesCreate,
    update: m.matchesUpdate,
    count: m.matchesCount,
  },
  users: { findMany: m.usersFindMany, findUnique: m.usersFindUnique, update: m.usersUpdate },
  user_profiles: { findFirst: m.profilesFindFirst },
  photos: { findMany: m.photosFindMany },
  blocks: { findMany: m.blocksFindMany, findFirst: m.blocksFindFirst },
  friends: { findMany: m.friendsFindMany },
  relationship_tiers: { findMany: m.tiersFindMany },
  content_unlocks: { findUnique: m.unlocksFindUnique, create: m.unlocksCreate },
  creator_subscriptions: { findFirst: m.subsFindFirst },
  messages: { count: m.messagesCount, findFirst: m.messagesFindFirst },
  zk_proximity_proofs: { create: m.proofsCreate },
  notifications: { create: m.notificationsCreate },
  wallet_transactions: { create: m.walletCreate },
  // The unlock handler runs its 10-FWB charge inside a transaction so the
  // balance decrement and the two ledger writes are all-or-nothing.
  $transaction: (fn: any) => fn(txMock),
};

jest.unstable_mockModule('../src/lib/prisma.js', () => ({ default: mockPrisma }));
jest.unstable_mockModule('../src/middleware/auth.js', () => ({
  // Seeds req.user; the harness chains handlers without Express `next`.
  authenticate: (req: any, _res: any) => {
    req.user = { id: 42 };
  },
}));
jest.unstable_mockModule('../src/routes/notifications.js', () => ({
  createNotification: jest.fn(),
}));
jest.unstable_mockModule('../src/socket.js', () => ({
  pushMatchNotification: jest.fn(),
  pushNotification: jest.fn(),
}));

const { default: matchesRouter } = await import('../src/routes/matches.js');

// ─── Harness ────────────────────────────────────────────────────────────────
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

/**
 * Express stores multi-path routes (e.g. `['/established','/accepted']`) with
 * an ARRAY on `layer.route.path`, so a strict `===` lookup misses them.
 */
function getHandler(method: string, path: string): Handler {
  const stack = (matchesRouter as any).stack || [];
  for (const layer of stack) {
    if (!layer.route || !layer.route.methods[method]) continue;
    const p = layer.route.path;
    const matchesPath = Array.isArray(p) ? p.includes(path) : p === path;
    if (!matchesPath) continue;
    const handlers = layer.route.stack.map((s: any) => s.handle);
    return async (req: any, res: any) => {
      for (const h of handlers) {
        await h(req, res);
        if (res.body !== null) return;
      }
    };
  }
  throw new Error(`Route ${method.toUpperCase()} ${path} not found`);
}

function call(method: string, path: string, req: any = {}) {
  const res = makeRes();
  return getHandler(method, path)({ params: {}, query: {}, body: {}, ...req }, res).then(() => res);
}

const USER = 42n;
const PARTNER = 7n;

beforeEach(() => {
  jest.clearAllMocks();
  // Safe defaults so each test only stubs what it actually asserts on.
  m.matchesFindMany.mockResolvedValue([]);
  m.matchesFindFirst.mockResolvedValue(null);
  m.matchesFindUnique.mockResolvedValue(null);
  m.matchesCreate.mockResolvedValue({ id: 1n });
  m.matchesUpdate.mockResolvedValue({ id: 1n });
  m.matchesCount.mockResolvedValue(0);
  m.usersFindMany.mockResolvedValue([]);
  m.usersFindUnique.mockResolvedValue({ id: USER, name: 'Me', token_balance: 0 });
  m.usersUpdate.mockResolvedValue({ token_balance: 0 });
  m.profilesFindFirst.mockResolvedValue(null);
  m.photosFindMany.mockResolvedValue([]);
  m.blocksFindMany.mockResolvedValue([]);
  m.blocksFindFirst.mockResolvedValue(null);
  m.friendsFindMany.mockResolvedValue([]);
  m.tiersFindMany.mockResolvedValue([]);
  m.unlocksFindUnique.mockResolvedValue(null);
  m.unlocksCreate.mockResolvedValue({});
  m.subsFindFirst.mockResolvedValue(null);
  m.messagesCount.mockResolvedValue(0);
  m.messagesFindFirst.mockResolvedValue(null);
  m.proofsCreate.mockResolvedValue({ id: 99n });
  m.notificationsCreate.mockResolvedValue({});
  m.walletCreate.mockResolvedValue({});
});

describe('Matches Routes — extended coverage', () => {
  // ── GET / — discovery scoring ─────────────────────────────────────────────
  describe('GET / (discovery)', () => {
    function candidate(id: bigint, name: string, interests: string[] = []) {
      return {
        id,
        name,
        last_seen_at: null,
        user_profiles: {
          display_name: name,
          bio: 'a bio that is long enough to earn the bio bonus points',
          interests,
          looking_for: [],
          date_of_birth: new Date('1995-01-01'),
          gender: 'female',
          is_verified: true,
        },
        photos: [{ id: 1n, file_path: '/uploads/a.jpg', is_private: false, is_primary: true }],
      };
    }

    it('scores, sorts descending, and reports total', async () => {
      m.profilesFindFirst.mockResolvedValue({
        // Two shared interests with partner A → A must outscore B (none).
        interests: ['hiking', 'music'],
        looking_for: [],
        gender: 'male',
        sexual_orientation: 'straight',
        date_of_birth: new Date('1993-01-01'),
      });
      m.usersFindMany.mockResolvedValue([
        candidate(10n, 'Low', []),
        candidate(11n, 'High', ['hiking', 'music']),
      ]);

      const res = await call('get', '/');
      expect(res.body.matches).toHaveLength(2);
      // Highest compatibility first regardless of DB order.
      expect(res.body.matches[0].name).toBe('High');
      expect(res.body.matches[1].name).toBe('Low');
      expect(res.body.total).toBe(2);
      // Shared-interest bonus must be reflected in the score.
      expect(res.body.matches[0].score).toBeGreaterThan(res.body.matches[1].score);
      expect(res.body.matches[0].shared_interest_count).toBe(2);
    });

    it('never 500s — returns an empty result set on DB error', async () => {
      m.matchesFindMany.mockRejectedValue(new Error('db down'));
      const res = await call('get', '/');
      expect(res.body).toEqual({ matches: [], total: 0 });
    });
  });

  // ── GET /established + /accepted ─────────────────────────────────────────
  describe('GET /established (conversation roster)', () => {
    function matchRow(id: bigint, partnerId: bigint) {
      return {
        id,
        user1_id: USER,
        user2_id: partnerId,
        status: 'accepted',
        is_active: true,
        match_score: 88,
        created_at: new Date('2026-01-01'),
        last_message_at: new Date('2026-02-01'),
        users_matches_user1_idTousers: null,
        users_matches_user2_idTousers: {
          id: partnerId,
          name: 'Partner',
          email: 'p@x.com',
          last_seen_at: null,
          user_profiles: { display_name: 'Partner', interests: [] },
          photos: [{ id: 5n, file_path: '/uploads/p.jpg', is_private: false, is_primary: true }],
        },
      };
    }

    it('merges matches and hydrates last_message', async () => {
      m.matchesFindMany.mockResolvedValue([matchRow(1n, PARTNER)]);
      m.messagesFindFirst.mockResolvedValue({
        id: 77n,
        sender_id: USER,
        receiver_id: PARTNER,
        content: 'hey there',
        message_type: 'text',
        sent_at: new Date('2026-02-02'),
        is_read: true,
      });

      const res = await call('get', '/established');
      expect(res.body.data).toHaveLength(1);
      const entry = res.body.data[0];
      expect(entry.other_user.id).toBe(Number(PARTNER));
      expect(entry.relationship_type).toBe('match');
      // The whole point of this route: /messages shows a real snippet.
      expect(entry.last_message.content).toBe('hey there');
      expect(entry.other_user.profile.photos[0].url).toContain('/uploads/p.jpg');
    });

    it('honours the /accepted alias identically', async () => {
      m.matchesFindMany.mockResolvedValue([matchRow(1n, PARTNER)]);
      const res = await call('get', '/accepted');
      expect(res.body.data).toHaveLength(1);
    });

    it('excludes blocked partners (bidirectional)', async () => {
      m.blocksFindMany.mockResolvedValue([{ blocker_id: USER, blocked_id: PARTNER }]);
      m.matchesFindMany.mockResolvedValue([matchRow(1n, PARTNER)]);
      const res = await call('get', '/established');
      expect(res.body.data).toHaveLength(0);
    });

    it('offsets synthetic friend IDs so they cannot collide with matches.id', async () => {
      m.friendsFindMany.mockResolvedValue([
        {
          id: 3n,
          user_id: USER,
          friend_id: PARTNER,
          status: 'accepted',
          created_at: new Date('2026-01-05'),
          users_friends_user_idTousers: null,
          users_friends_friend_idTousers: {
            id: PARTNER,
            name: 'Buddy',
            user_profiles: { display_name: 'Buddy', interests: [] },
            photos: [],
          },
        },
      ]);

      const res = await call('get', '/established');
      expect(res.body.data[0].id).toBe(1000000000 + 3);
      expect(res.body.data[0].relationship_type).toBe('friend');
      expect(res.body.data[0].is_friend).toBe(true);
    });

    it('degrades to an empty roster rather than 500 on DB error', async () => {
      m.matchesFindMany.mockRejectedValue(new Error('boom'));
      const res = await call('get', '/established');
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ data: [] });
    });
  });

  // ── GET /history ─────────────────────────────────────────────────────────
  describe('GET /history', () => {
    it('maps rows to the history shape', async () => {
      // F3: the score fields carry the live canonical pair score, not the
      // stored match_score (91). Profiles are unstubbed here (null), so the
      // canonical score is the bare base of 20.
      m.matchesFindMany.mockResolvedValue([
        {
          id: 5n,
          user1_id: USER,
          user2_id: PARTNER,
          status: 'accepted',
          match_score: 91,
          created_at: new Date('2026-01-01'),
          users_matches_user1_idTousers: null,
          users_matches_user2_idTousers: {
            id: PARTNER,
            name: 'Partner',
            user_profiles: { display_name: 'P', bio: 'hello', avatar_url: '/uploads/x.jpg' },
          },
        },
      ]);

      const res = await call('get', '/history');
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0]).toMatchObject({
        id: 5,
        name: 'P',
        compatibilityScore: 20,
        score: 20,
        status: 'accepted',
      });
    });

    it('returns an empty list on DB error', async () => {
      m.matchesFindMany.mockRejectedValue(new Error('boom'));
      const res = await call('get', '/history');
      expect(res.body).toEqual({ data: [] });
    });
  });

  // ── POST /:matchId/feedback + GET /:matchId/feedback ─────────────────────
  describe('date feedback', () => {
    it('400 when rating is missing', async () => {
      const res = await call('post', '/:matchId/feedback', { params: { matchId: '1' }, body: {} });
      expect(res.statusCode).toBe(400);
    });

    it('404 when the requester is not a participant', async () => {
      m.matchesFindFirst.mockResolvedValue(null);
      const res = await call('post', '/:matchId/feedback', {
        params: { matchId: '1' },
        body: { rating: 5 },
      });
      expect(res.statusCode).toBe(404);
    });

    it('200 and echoes the submitted payload', async () => {
      m.matchesFindFirst.mockResolvedValue({ id: 1n, user1_id: USER, user2_id: PARTNER });
      const res = await call('post', '/:matchId/feedback', {
        params: { matchId: '1' },
        body: { rating: 4, feedback_text: 'nice', safety_concerns: true },
      });
      expect(res.body.submitted).toBe(true);
      expect(res.body.feedback).toMatchObject({ rating: 4, feedback_text: 'nice', safety_concerns: true });
    });

    it('500 on a DB throw', async () => {
      m.matchesFindFirst.mockRejectedValue(new Error('boom'));
      const res = await call('post', '/:matchId/feedback', {
        params: { matchId: '1' },
        body: { rating: 5 },
      });
      expect(res.statusCode).toBe(500);
    });

    it('GET stub reports no feedback yet', async () => {
      const res = await call('get', '/:matchId/feedback', { params: { matchId: '1' } });
      expect(res.body).toEqual({ message: 'No feedback yet', submitted: false });
    });
  });

  // ── GET /tiers-summary ───────────────────────────────────────────────────
  describe('GET /tiers-summary', () => {
    it('aggregates tier counts', async () => {
      m.tiersFindMany.mockResolvedValue([
        { match_id: 1n, current_tier: 'trusted', messages_exchanged: 22, days_connected: 9, has_met_in_person: true },
        { match_id: 2n, current_tier: 'trusted', messages_exchanged: 25, days_connected: 10, has_met_in_person: false },
        { match_id: 3n, current_tier: 'messaging', messages_exchanged: 2, days_connected: 1, has_met_in_person: false },
      ]);

      const res = await call('get', '/tiers-summary');
      expect(res.body.total).toBe(3);
      expect(res.body.tier_counts).toEqual({ trusted: 2, messaging: 1 });
    });

    it('returns an empty summary on DB error', async () => {
      m.tiersFindMany.mockRejectedValue(new Error('boom'));
      const res = await call('get', '/tiers-summary');
      expect(res.body).toEqual({ tiers: [], total: 0, tier_counts: {} });
    });
  });

  // ── GET /insights/unlocked + /insights/available ─────────────────────────
  describe('match insights catalog', () => {
    it('unlocked list reports the live match count', async () => {
      m.matchesCount.mockResolvedValue(3);
      const res = await call('get', '/insights/unlocked');
      expect(res.body.data[0]).toMatchObject({ type: 'match_count', value: 3 });
    });

    it('unlocked list degrades to empty on DB error', async () => {
      m.matchesCount.mockRejectedValue(new Error('boom'));
      const res = await call('get', '/insights/unlocked');
      expect(res.body).toEqual({ data: [] });
    });

    it('available list gates affordability on token balance', async () => {
      m.usersFindUnique.mockResolvedValue({ token_balance: 20 });
      const res = await call('get', '/insights/available');
      expect(res.body.token_balance).toBe(20);
      const byId = Object.fromEntries(res.body.data.map((d: any) => [d.id, d.affordable]));
      // 20 FWB on hand: the 10/15/20 items are affordable, 25/30 are not.
      expect(byId).toMatchObject({
        profile_strength: true,
        interest_overlap: true,
        activity_pattern: true,
        compatibility_report: false,
        conversation_starter: false,
      });
    });

    it('available list degrades to empty on DB error', async () => {
      m.usersFindUnique.mockRejectedValue(new Error('boom'));
      const res = await call('get', '/insights/available');
      expect(res.body).toEqual({ data: [] });
    });
  });

  // ── POST /nfc-exchange ───────────────────────────────────────────────────
  describe('POST /nfc-exchange', () => {
    const body = { peer_id: String(PARTNER), location_proof: 'geo:abc', nonce: 'n1' };

    it('400 when peer_id or location_proof is missing', async () => {
      const res = await call('post', '/nfc-exchange', { body: { peer_id: '7' } });
      expect(res.statusCode).toBe(400);
    });

    it('400 on a non-numeric peer_id', async () => {
      const res = await call('post', '/nfc-exchange', { body: { ...body, peer_id: 'abc' } });
      expect(res.statusCode).toBe(400);
    });

    it('400 when matching with yourself', async () => {
      const res = await call('post', '/nfc-exchange', { body: { ...body, peer_id: String(USER) } });
      expect(res.statusCode).toBe(400);
    });

    it('404 when the peer does not exist', async () => {
      m.usersFindUnique.mockResolvedValue(null);
      const res = await call('post', '/nfc-exchange', { body });
      expect(res.statusCode).toBe(404);
    });

    it('403 when a block exists in either direction', async () => {
      m.usersFindUnique.mockResolvedValue({ id: PARTNER, name: 'Peer' });
      m.blocksFindFirst.mockResolvedValue({ blocker_id: PARTNER, blocked_id: USER });
      const res = await call('post', '/nfc-exchange', { body });
      expect(res.statusCode).toBe(403);
    });

    it('200 creates a match + proximity proof for a fresh peer', async () => {
      m.usersFindUnique.mockResolvedValue({ id: PARTNER, name: 'Peer' });
      m.matchesFindFirst.mockResolvedValue(null);
      m.matchesCreate.mockResolvedValue({ id: 42n });

      const res = await call('post', '/nfc-exchange', { body });
      expect(res.body).toMatchObject({ success: true, verified: true, match_id: 42, proof_id: 99 });
      // New matches are ordered so user1_id is always the smaller ID.
      expect(m.matchesCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ user1_id: USER < PARTNER ? USER : PARTNER, status: 'accepted' }),
        }),
      );
      expect(m.proofsCreate).toHaveBeenCalled();
    });

    it('200 upgrades an existing match instead of duplicating it', async () => {
      m.usersFindUnique.mockResolvedValue({ id: PARTNER, name: 'Peer' });
      m.matchesFindFirst.mockResolvedValue({ id: 8n, match_score: 50 });

      const res = await call('post', '/nfc-exchange', { body });
      expect(res.body.success).toBe(true);
      expect(m.matchesUpdate).toHaveBeenCalled();
      expect(m.matchesCreate).not.toHaveBeenCalled();
    });

    it('500 on a DB throw', async () => {
      m.usersFindUnique.mockRejectedValue(new Error('boom'));
      const res = await call('post', '/nfc-exchange', { body });
      expect(res.statusCode).toBe(500);
    });
  });

  // ── GET /:matchId/insights ───────────────────────────────────────────────
  describe('GET /:matchId/insights', () => {
    function match() {
      return { id: 1n, user1_id: USER, user2_id: PARTNER, status: 'accepted', match_score: 90 };
    }

    it('is locked with no unlock record and hides the explanation', async () => {
      m.matchesFindUnique.mockResolvedValue(match());
      m.profilesFindFirst.mockResolvedValueOnce({ interests: ['hiking'], looking_for: [] });
      m.profilesFindFirst.mockResolvedValueOnce({ interests: ['hiking'], looking_for: [], display_name: 'P' });

      const res = await call('get', '/:matchId/insights', { params: { matchId: '1' } });
      expect(res.body.success).toBe(true);
      expect(res.body.data.is_locked).toBe(true);
      expect(res.body.data.ai_explanation).toBeNull();
      // Locked views must not leak the shared-interest list.
      expect(res.body.data.shared_interests).toEqual([]);
    });

    it('unlocks via content_unlocks and reveals the breakdown', async () => {
      m.matchesFindUnique.mockResolvedValue(match());
      m.profilesFindFirst.mockResolvedValueOnce({ interests: ['hiking'], looking_for: ['casual'] });
      m.profilesFindFirst.mockResolvedValueOnce({
        interests: ['hiking'],
        looking_for: ['casual'],
        display_name: 'P',
      });
      m.unlocksFindUnique.mockResolvedValue({ id: 1n });

      const res = await call('get', '/:matchId/insights', { params: { matchId: '1' } });
      expect(res.body.data.is_locked).toBe(false);
      expect(typeof res.body.data.ai_explanation).toBe('string');
      expect(res.body.data.shared_interests).toEqual(['hiking']);
      expect(res.body.data.breakdown).toHaveProperty('base');
    });

    it('unlocks for an active creator subscription', async () => {
      m.matchesFindUnique.mockResolvedValue(match());
      m.subsFindFirst.mockResolvedValue({ id: 2n, status: 'active' });
      const res = await call('get', '/:matchId/insights', { params: { matchId: '1' } });
      expect(res.body.data.is_locked).toBe(false);
    });

    it('is always unlocked for a self-view', async () => {
      m.matchesFindUnique.mockResolvedValue(null);
      // Direct lookup where the target is the requester themself.
      m.matchesFindFirst.mockResolvedValue(null);
      m.profilesFindFirst.mockResolvedValue({ interests: [], looking_for: [] });
      const res = await call('get', '/:matchId/insights', {
        params: { matchId: String(USER) },
      });
      expect(res.body.data.is_locked).toBe(false);
    });

    it('ignores the persisted match_score — the total is the computed pair score (F3)', async () => {
      // Before the F3 fix this asserted the stored score clamped into
      // 55–99 (500 → 99). That stored-placeholder clamp was the defect:
      // insights must report the ONE canonical computed pair score. With
      // both profiles unstubbed (null → empty), the canonical score is the
      // bare base of 20, and the stored 500 must not leak through.
      m.matchesFindUnique.mockResolvedValue({ ...match(), match_score: 500 });
      const res = await call('get', '/:matchId/insights', { params: { matchId: '1' } });
      expect(res.body.data.total_score).toBe(20);
    });

    it('500 on a DB throw', async () => {
      m.matchesFindUnique.mockRejectedValue(new Error('boom'));
      const res = await call('get', '/:matchId/insights', { params: { matchId: '1' } });
      expect(res.statusCode).toBe(500);
      expect(res.body.success).toBe(false);
    });
  });

  // ── POST /:matchId/insights/unlock ───────────────────────────────────────
  describe('POST /:matchId/insights/unlock', () => {
    beforeEach(() => {
      m.matchesFindUnique.mockResolvedValue({ id: 1n, user1_id: USER, user2_id: PARTNER, status: 'accepted' });
    });

    it('is idempotent when already unlocked', async () => {
      m.unlocksFindUnique.mockResolvedValue({ id: 1n });
      const res = await call('post', '/:matchId/insights/unlock', { params: { matchId: '1' } });
      expect(res.body.already_unlocked).toBe(true);
      expect(m.usersUpdate).not.toHaveBeenCalled();
    });

    it('402 when the balance cannot cover the 10 FWB cost', async () => {
      m.usersFindUnique.mockResolvedValue({ token_balance: 5 });
      const res = await call('post', '/:matchId/insights/unlock', { params: { matchId: '1' } });
      expect(res.statusCode).toBe(402);
      expect(res.body.required).toBe(10);
      expect(res.body.token_balance).toBe(5);
      // No ledger writes may happen on a rejected charge.
      expect(m.unlocksCreate).not.toHaveBeenCalled();
      expect(m.walletCreate).not.toHaveBeenCalled();
    });

    it('200 charges 10 FWB and writes both ledger rows', async () => {
      m.usersFindUnique.mockResolvedValue({ token_balance: 50 });
      m.usersUpdate.mockResolvedValue({ token_balance: 40 });

      const res = await call('post', '/:matchId/insights/unlock', { params: { matchId: '1' } });
      expect(res.body).toMatchObject({ success: true, cost: 10, new_balance: 40 });
      expect(m.unlocksCreate).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ cost: 10 }) }),
      );
      expect(m.walletCreate).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ amount: -10 }) }),
      );
    });

    it('500 on a DB throw', async () => {
      m.unlocksFindUnique.mockRejectedValue(new Error('boom'));
      const res = await call('post', '/:matchId/insights/unlock', { params: { matchId: '1' } });
      expect(res.statusCode).toBe(500);
    });
  });

  // ── GET /:matchId/photos ─────────────────────────────────────────────────
  describe('GET /:matchId/photos', () => {
    it('404 when the match does not exist', async () => {
      m.matchesFindUnique.mockResolvedValue(null);
      const res = await call('get', '/:matchId/photos', { params: { matchId: '1' } });
      expect(res.statusCode).toBe(404);
    });

    it('403 when the requester is not a participant (security boundary)', async () => {
      m.matchesFindUnique.mockResolvedValue({ id: 1n, user1_id: 99n, user2_id: 88n });
      const res = await call('get', '/:matchId/photos', { params: { matchId: '1' } });
      expect(res.statusCode).toBe(403);
    });

    it('returns the partner photos mapped to URLs', async () => {
      m.matchesFindUnique.mockResolvedValue({ id: 1n, user1_id: USER, user2_id: PARTNER });
      m.photosFindMany.mockResolvedValue([
        { id: 3n, file_path: '/var/uploads/z.jpg', thumbnail_path: '/var/uploads/t.jpg', is_primary: true },
      ]);

      const res = await call('get', '/:matchId/photos', { params: { matchId: '1' } });
      const photo = res.body.real_photos.visible[0];
      expect(photo.url).toContain('/uploads/z.jpg');
      expect(photo.thumbnail_url).toContain('/uploads/t.jpg');
      expect(photo.type).toBe('real');
    });

    it('degrades to an empty set rather than 500 on DB error', async () => {
      m.matchesFindUnique.mockRejectedValue(new Error('boom'));
      const res = await call('get', '/:matchId/photos', { params: { matchId: '1' } });
      expect(res.statusCode).toBe(200);
      expect(res.body.real_photos.visible).toEqual([]);
    });
  });
});
