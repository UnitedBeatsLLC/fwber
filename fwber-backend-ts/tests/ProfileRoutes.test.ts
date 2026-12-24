/**
 * Profile Routes Contract Tests
 *
 * WHY: `src/routes/profile.ts` is the largest route file in the backend
 * (1369 lines, 14 endpoints) and had ZERO test coverage. It owns the most
 * security-sensitive writes in the product: password change, GDPR account
 * deletion/anonymisation, profile view recording (a privacy surface), and
 * the wallet address used for P2P SPL transfers. A regression in any of
 * these is either a lockout, a data leak, or a wrong-account payout.
 *
 * COVERAGE:
 * - POST /:id/view          live handler contract: self-views skipped,
 *                           X-Forwarded-For IP capture, duplicate tolerated,
 *                           error → recorded:false
 * - GET  /:id/views         403 cross-user (security boundary), row mapping,
 *                           error fallback
 * - GET  /:id/view-stats    403 cross-user, aggregation shape, error fallback
 * - PUT  /password          422 x3 (missing / too short / mismatch), 404,
 *                           422 wrong current, 200 with a REAL bcrypt
 *                           round-trip, 500
 * - POST /delete            422 missing password, 404, 422 wrong password,
 *                           200 anonymises + revokes + disposes of created
 *                           groups + runs the full user-keyed sweep +
 *                           deletes, clean 500 (never the raw ORM error)
 * - GET  /:id/wallet        `me` alias, 400 bad id, 404, 200 shape, 500
 * - GET  /completeness      empty summary when no profile, error fallback
 *
 * KNOWN DEFECT (asserted below, tracked in TODO.md):
 * `POST /:id/view` is registered TWICE (profile.ts lines ~995 and ~1136).
 * Express serves the FIRST registration, so the second — which carries the
 * 24-hour deduplication and the `reason: 'already_viewed'` response — is
 * unreachable dead code. Dedup therefore relies solely on a DB unique
 * constraint swallowing the insert.
 *
 * MOCKS: Prisma + auth + FederationService mocked (no MySQL needed).
 * bcryptjs is REAL so the password hashing contract is genuinely exercised.
 */

import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import os from 'os';
import path from 'path';

// lib/photos.ts resolves UPLOAD_DIR at module load; point it at a temp dir
// BEFORE the router (and the lib) is imported so the account-deletion file
// removal pins can use real files without touching the repo tree.
const TEST_UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fwber-test-uploads-'));
process.env.UPLOAD_DIR = TEST_UPLOAD_DIR;

// Explicit mock signature: a bare `jest.fn()` infers a `never` resolved type,
// which makes every `mockResolvedValue(...)` a TS2345. Typing the return as
// `Promise<any>` keeps the Prisma surface loose without lying about the call.
type MockFn = jest.Mock<(...args: any[]) => Promise<any>>;

const m: Record<string, MockFn> = {
  usersFindUnique: jest.fn(),
  usersUpdate: jest.fn(),
  usersDelete: jest.fn(),
  profileFindFirst: jest.fn(),
  profileFindMany: jest.fn(),
  profileUpdate: jest.fn(),
  profileDeleteMany: jest.fn(),
  photosDeleteMany: jest.fn(),
  photosFindMany: jest.fn(),
  matchesDeleteMany: jest.fn(),
  messagesDeleteMany: jest.fn(),
  blocksDeleteMany: jest.fn(),
  reportsDeleteMany: jest.fn(),
  tokensDeleteMany: jest.fn(),
  viewsCreate: jest.fn(),
  viewsFindMany: jest.fn(),
  viewsFindFirst: jest.fn(),
  viewsCount: jest.fn(),
  viewsGroupBy: jest.fn(),
  viewsDeleteMany: jest.fn(),
  groupsDeleteMany: jest.fn(),
  groupMembersDeleteMany: jest.fn(),
  groupPostsDeleteMany: jest.fn(),
  walletTxDeleteMany: jest.fn(),
  tokenTxDeleteMany: jest.fn(),
  giftsDeleteMany: jest.fn(),
  locationsDeleteMany: jest.fn(),
  notificationsDeleteMany: jest.fn(),
  notifPrefsDeleteMany: jest.fn(),
  achievementsDeleteMany: jest.fn(),
  publicKeysDeleteMany: jest.fn(),
  avatarJobsDeleteMany: jest.fn(),
  avatarConsentsDeleteMany: jest.fn(),
  trustScoresDeleteMany: jest.fn(),
  verificationTokensDeleteMany: jest.fn(),
  passwordResetTokensDeleteMany: jest.fn(),
  sessionsDeleteMany: jest.fn(),
  securityEventsUpdateMany: jest.fn(),
};

const mockPrisma = {
  users: {
    findUnique: m.usersFindUnique,
    update: m.usersUpdate,
    delete: m.usersDelete,
  },
  user_profiles: {
    findFirst: m.profileFindFirst,
    findMany: m.profileFindMany,
    update: m.profileUpdate,
    deleteMany: m.profileDeleteMany,
  },
  photos: { deleteMany: m.photosDeleteMany, findMany: m.photosFindMany },
  matches: { deleteMany: m.matchesDeleteMany },
  messages: { deleteMany: m.messagesDeleteMany },
  blocks: { deleteMany: m.blocksDeleteMany },
  reports: { deleteMany: m.reportsDeleteMany },
  api_tokens: { deleteMany: m.tokensDeleteMany },
  profile_views: {
    create: m.viewsCreate,
    findMany: m.viewsFindMany,
    findFirst: m.viewsFindFirst,
    count: m.viewsCount,
    groupBy: m.viewsGroupBy,
    deleteMany: m.viewsDeleteMany,
  },
  groups: { deleteMany: m.groupsDeleteMany },
  group_members: { deleteMany: m.groupMembersDeleteMany },
  group_posts: { deleteMany: m.groupPostsDeleteMany },
  wallet_transactions: { deleteMany: m.walletTxDeleteMany },
  token_transactions: { deleteMany: m.tokenTxDeleteMany },
  user_gifts: { deleteMany: m.giftsDeleteMany },
  user_locations: { deleteMany: m.locationsDeleteMany },
  notifications: { deleteMany: m.notificationsDeleteMany },
  notification_preferences: { deleteMany: m.notifPrefsDeleteMany },
  user_achievements: { deleteMany: m.achievementsDeleteMany },
  user_public_keys: { deleteMany: m.publicKeysDeleteMany },
  avatar_generation_jobs: { deleteMany: m.avatarJobsDeleteMany },
  avatar_consent_records: { deleteMany: m.avatarConsentsDeleteMany },
  trust_scores: { deleteMany: m.trustScoresDeleteMany },
  verification_tokens: { deleteMany: m.verificationTokensDeleteMany },
  password_reset_tokens: { deleteMany: m.passwordResetTokensDeleteMany },
  sessions: { deleteMany: m.sessionsDeleteMany },
  security_events: { updateMany: m.securityEventsUpdateMany },
};

jest.unstable_mockModule('../src/lib/prisma.js', () => ({ default: mockPrisma }));
jest.unstable_mockModule('../src/middleware/auth.js', () => ({
  // Seeds req.user; the harness chains handlers without Express `next`.
  authenticate: (req: any, _res: any) => {
    req.user = { id: 42 };
  },
}));
// Instantiated at module load (`const federationService = new FederationService()`),
// so it must be stubbed before the router import or the suite pulls in the
// federation transport.
jest.unstable_mockModule('../src/services/FederationService.js', () => ({
  FederationService: class {
    async broadcastProfileUpdate() {}
    async publishUpdate() {}
  },
}));

const { default: profileRouter } = await import('../src/routes/profile.js');
const { uploadedFileDiskPath } = await import('../src/lib/photos.js');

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

function getHandler(method: string, path: string): Handler {
  const stack = (profileRouter as any).stack || [];
  for (const layer of stack) {
    if (layer.route && layer.route.path === path && layer.route.methods[method]) {
      const handlers = layer.route.stack.map((s: any) => s.handle);
      return async (req: any, res: any) => {
        for (const h of handlers) {
          await h(req, res);
          if (res.body !== null) {
            return;
          }
        }
      };
    }
  }
  throw new Error(`Route ${method.toUpperCase()} ${path} not found`);
}

function call(method: string, path: string, req: any = {}) {
  const res = makeRes();
  return getHandler(method, path)(
    {
      params: {},
      query: {},
      body: {},
      headers: { 'user-agent': 'jest-agent', 'x-forwarded-for': '203.0.113.9, 10.0.0.1' },
      socket: { remoteAddress: '127.0.0.1' },
      ip: '127.0.0.1',
      get(h: string) {
        return this.headers[h];
      },
      ...req,
    },
    res,
  ).then(() => res);
}

const USER = 42n;
const OTHER = 7n;

beforeEach(() => {
  jest.clearAllMocks();
  m.usersFindUnique.mockResolvedValue(null);
  m.usersUpdate.mockResolvedValue({});
  m.usersDelete.mockResolvedValue({});
  m.profileFindFirst.mockResolvedValue(null);
  m.profileFindMany.mockResolvedValue([]);
  m.profileUpdate.mockResolvedValue({});
  m.profileDeleteMany.mockResolvedValue({ count: 0 });
  m.photosDeleteMany.mockResolvedValue({ count: 0 });
  m.photosFindMany.mockResolvedValue([]);
  m.matchesDeleteMany.mockResolvedValue({ count: 0 });
  m.messagesDeleteMany.mockResolvedValue({ count: 0 });
  m.blocksDeleteMany.mockResolvedValue({ count: 0 });
  m.reportsDeleteMany.mockResolvedValue({ count: 0 });
  m.tokensDeleteMany.mockResolvedValue({ count: 0 });
  m.viewsCreate.mockResolvedValue({});
  m.viewsFindMany.mockResolvedValue([]);
  m.viewsFindFirst.mockResolvedValue(null);
  m.viewsCount.mockResolvedValue(0);
  m.viewsGroupBy.mockResolvedValue([]);
  m.viewsDeleteMany.mockResolvedValue({ count: 0 });
  m.groupsDeleteMany.mockResolvedValue({ count: 0 });
  m.groupMembersDeleteMany.mockResolvedValue({ count: 0 });
  m.groupPostsDeleteMany.mockResolvedValue({ count: 0 });
  m.walletTxDeleteMany.mockResolvedValue({ count: 0 });
  m.tokenTxDeleteMany.mockResolvedValue({ count: 0 });
  m.giftsDeleteMany.mockResolvedValue({ count: 0 });
  m.locationsDeleteMany.mockResolvedValue({ count: 0 });
  m.notificationsDeleteMany.mockResolvedValue({ count: 0 });
  m.notifPrefsDeleteMany.mockResolvedValue({ count: 0 });
  m.achievementsDeleteMany.mockResolvedValue({ count: 0 });
  m.publicKeysDeleteMany.mockResolvedValue({ count: 0 });
  m.avatarJobsDeleteMany.mockResolvedValue({ count: 0 });
  m.avatarConsentsDeleteMany.mockResolvedValue({ count: 0 });
  m.trustScoresDeleteMany.mockResolvedValue({ count: 0 });
  m.verificationTokensDeleteMany.mockResolvedValue({ count: 0 });
  m.passwordResetTokensDeleteMany.mockResolvedValue({ count: 0 });
  m.sessionsDeleteMany.mockResolvedValue({ count: 0 });
  m.securityEventsUpdateMany.mockResolvedValue({ count: 0 });
});

describe('Profile Routes', () => {
  // ── Profile view recording ───────────────────────────────────────────────
  describe('POST /:id/view', () => {
    it('FIXED: :id/view is registered exactly once (the duplicate is gone)', () => {
      // It used to be registered twice. Express serves only the FIRST, so the
      // second — which held the 24h dedup + `reason: 'already_viewed'` — was
      // unreachable dead code. The two handlers are now merged into one.
      const stack = (profileRouter as any).stack || [];
      const dupes = stack.filter(
        (l: any) => l.route && l.route.path === '/:id/view' && l.route.methods.post,
      );
      expect(dupes).toHaveLength(1);
    });

    it('skips self-views', async () => {
      const res = await call('post', '/:id/view', {
        params: { id: String(USER) },
      });
      expect(res.body.recorded).toBe(false);
      expect(res.body.message).toContain('Self-views');
      expect(m.viewsCreate).not.toHaveBeenCalled();
    });

    it('records a view using the leftmost X-Forwarded-For hop', async () => {
      m.viewsFindFirst.mockResolvedValue(null); // no view in the last 24h
      const res = await call('post', '/:id/view', { params: { id: String(OTHER) } });
      expect(res.body).toEqual({ recorded: true });
      // The first hop is the real client; later hops are our own proxies.
      expect(m.viewsCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            viewed_user_id: OTHER,
            viewer_user_id: USER,
            viewer_ip: '203.0.113.9',
            user_agent: 'jest-agent',
          }),
        }),
      );
    });

    it('FIXED: dedups explicitly within 24h and reports `already_viewed`', async () => {
      m.viewsFindFirst.mockResolvedValue({ id: 1n }); // a view exists inside the window

      const res = await call('post', '/:id/view', { params: { id: String(OTHER) } });

      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ recorded: false, reason: 'already_viewed' });
      expect(m.viewsCreate).not.toHaveBeenCalled();
    });

    it('FIXED: a unique-constraint race reports `already_viewed`, not a false success', async () => {
      m.viewsFindFirst.mockResolvedValue(null);
      m.viewsCreate.mockRejectedValue(new Error('Unique constraint failed'));

      const res = await call('post', '/:id/view', { params: { id: String(OTHER) } });

      // Previously this answered {recorded: true} even though no row was written,
      // because the inner catch swallowed the constraint violation.
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ recorded: false, reason: 'already_viewed' });
    });

    it('scopes the 24h dedup lookup to the exact viewer/viewed pair', async () => {
      m.viewsFindFirst.mockResolvedValue(null);

      await call('post', '/:id/view', { params: { id: String(OTHER) } });

      expect(m.viewsFindFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            viewed_user_id: OTHER,
            viewer_user_id: USER,
          }),
        }),
      );
    });

    it('returns recorded:false rather than 500 on an unexpected failure', async () => {
      m.viewsCreate.mockRejectedValue(new Error('boom'));
      // Force a path where the inner catch can't swallow it: bad param.
      const res = await call('post', '/:id/view', { params: { id: 'not-a-number' } });
      expect(res.statusCode).toBe(200);
      expect(res.body.recorded).toBe(false);
    });
  });

  // ── Profile view history (privacy boundary) ──────────────────────────────
  describe('GET /:id/views', () => {
    it('403s when requesting another user view history', async () => {
      const res = await call('get', '/:id/views', { params: { id: String(OTHER) } });
      expect(res.statusCode).toBe(403);
      // The query must never run for a forbidden request.
      expect(m.viewsFindMany).not.toHaveBeenCalled();
    });

    it('maps the caller own view history', async () => {
      m.viewsFindMany.mockResolvedValue([
        {
          id: 1n,
          created_at: new Date('2026-01-01'),
          users_profile_views_viewer_user_idTousers: {
            id: OTHER,
            name: 'Viewer',
            user_profiles: { display_name: 'V', avatar_url: '/uploads/v.jpg' },
          },
        },
      ]);

      const res = await call('get', '/:id/views', { params: { id: String(USER) } });
      expect(res.body.total).toBe(1);
      expect(res.body.views[0]).toMatchObject({ id: 1, viewer_name: 'V' });
    });

    it('degrades to an empty list on DB error', async () => {
      m.viewsFindMany.mockRejectedValue(new Error('boom'));
      const res = await call('get', '/:id/views', { params: { id: String(USER) } });
      expect(res.body).toEqual({ views: [], total: 0 });
    });
  });

  describe('GET /:id/view-stats', () => {
    it('403s when requesting another user stats', async () => {
      const res = await call('get', '/:id/view-stats', { params: { id: String(OTHER) } });
      expect(res.statusCode).toBe(403);
      expect(m.viewsCount).not.toHaveBeenCalled();
    });

    it('aggregates totals and unique viewers', async () => {
      m.viewsCount
        .mockResolvedValueOnce(100) // all-time
        .mockResolvedValueOnce(4) // today
        .mockResolvedValueOnce(21); // this week
      m.viewsGroupBy.mockResolvedValue([{ viewer_user_id: 1n }, { viewer_user_id: 2n }]);

      const res = await call('get', '/:id/view-stats', { params: { id: String(USER) } });
      expect(res.body).toEqual({ total_views: 100, unique_viewers: 2, today: 4, this_week: 21 });
    });

    it('degrades to zeros on DB error', async () => {
      m.viewsCount.mockRejectedValue(new Error('boom'));
      const res = await call('get', '/:id/view-stats', { params: { id: String(USER) } });
      expect(res.body).toEqual({ total_views: 0, unique_viewers: 0, today: 0, this_week: 0 });
    });
  });

  // ── Password change (security critical) ─────────────────────────────────
  describe('PUT /password', () => {
    const goodHash = () => bcrypt.hashSync('old-password', 10);

    it('422s when current or new password is missing', async () => {
      const res = await call('put', '/password', { body: { password: 'new-password' } });
      expect(res.statusCode).toBe(422);
    });

    it('422s when the new password is under 8 characters', async () => {
      const res = await call('put', '/password', {
        body: { current_password: 'x', password: 'short' },
      });
      expect(res.statusCode).toBe(422);
      expect(res.body.message).toContain('at least 8');
    });

    it('422s when confirmation does not match', async () => {
      const res = await call('put', '/password', {
        body: { current_password: 'x', password: 'new-password', password_confirmation: 'different' },
      });
      expect(res.statusCode).toBe(422);
      expect(res.body.message).toContain('do not match');
    });

    it('404s when the account cannot be loaded', async () => {
      m.usersFindUnique.mockResolvedValue(null);
      const res = await call('put', '/password', {
        body: { current_password: 'old-password', password: 'new-password' },
      });
      expect(res.statusCode).toBe(404);
    });

    it('422s when the current password is wrong', async () => {
      m.usersFindUnique.mockResolvedValue({ id: USER, password: goodHash() });
      const res = await call('put', '/password', {
        body: { current_password: 'WRONG', password: 'new-password' },
      });
      expect(res.statusCode).toBe(422);
      expect(res.body.message).toContain('incorrect');
      // A rejected change must never touch the stored hash.
      expect(m.usersUpdate).not.toHaveBeenCalled();
    });

    it('200s and stores a verifiable bcrypt hash (round-trip)', async () => {
      m.usersFindUnique.mockResolvedValue({ id: USER, password: goodHash() });

      const res = await call('put', '/password', {
        body: { current_password: 'old-password', password: 'brand-new-pass' },
      });

      expect(res.body).toMatchObject({ success: true });
      const written = m.usersUpdate.mock.calls[0][0].data.password;
      // The stored value must be a real hash, never the plaintext.
      expect(written).not.toBe('brand-new-pass');
      expect(written).toMatch(/^\$2/);
      expect(await bcrypt.compare('brand-new-pass', written)).toBe(true);
    });

    it('500s on a DB throw', async () => {
      m.usersFindUnique.mockRejectedValue(new Error('boom'));
      const res = await call('put', '/password', {
        body: { current_password: 'x', password: 'new-password' },
      });
      expect(res.statusCode).toBe(500);
    });
  });

  // ── GDPR account deletion ────────────────────────────────────────────────
  describe('POST /delete', () => {
    const hash = () => bcrypt.hashSync('correct-horse', 10);

    it('422s without a password', async () => {
      const res = await call('post', '/delete', { body: {} });
      expect(res.statusCode).toBe(422);
    });

    it('404s when the user cannot be loaded', async () => {
      m.usersFindUnique.mockResolvedValue(null);
      const res = await call('post', '/delete', { body: { password: 'correct-horse' } });
      expect(res.statusCode).toBe(404);
    });

    it('422s on a wrong password and deletes nothing', async () => {
      m.usersFindUnique.mockResolvedValue({ id: USER, password: hash() });
      const res = await call('post', '/delete', { body: { password: 'WRONG' } });
      expect(res.statusCode).toBe(422);
      expect(m.usersDelete).not.toHaveBeenCalled();
      expect(m.usersUpdate).not.toHaveBeenCalled();
    });

    it('anonymises the account, cleans dependents, then deletes the user', async () => {
      m.usersFindUnique.mockResolvedValue({ id: USER, password: hash() });

      const res = await call('post', '/delete', { body: { password: 'correct-horse' } });

      expect(res.body).toEqual({ message: 'Account deleted successfully' });

      // GDPR: identity is scrubbed before the row is removed.
      const anonymised = m.usersUpdate.mock.calls[0][0].data;
      expect(anonymised.name).toBe('Deleted User');
      expect(anonymised.email).toContain('deleted_');
      // The replacement password must be a random hash, never recoverable.
      expect(anonymised.password).not.toBe('correct-horse');
      expect(anonymised.password).toMatch(/^\$2/);

      // Every dependent table gets cleaned.
      expect(m.photosDeleteMany).toHaveBeenCalled();
      expect(m.profileDeleteMany).toHaveBeenCalled();
      expect(m.matchesDeleteMany).toHaveBeenCalled();
      expect(m.messagesDeleteMany).toHaveBeenCalled();
      expect(m.blocksDeleteMany).toHaveBeenCalled();
      expect(m.reportsDeleteMany).toHaveBeenCalled();
      expect(m.tokensDeleteMany).toHaveBeenCalled();

      // The account row is removed LAST, after scrubbing + cleanup.
      expect(m.usersDelete).toHaveBeenCalledWith({ where: { id: USER } });
      const delOrder = m.usersDelete.mock.invocationCallOrder[0];
      const updateOrder = m.usersUpdate.mock.invocationCallOrder[0];
      expect(updateOrder).toBeLessThan(delOrder);
    });

    it('still deletes when one cleanup table is missing (graceful skip)', async () => {
      m.usersFindUnique.mockResolvedValue({ id: USER, password: hash() });
      m.photosDeleteMany.mockRejectedValue(new Error('no such table'));

      const res = await call('post', '/delete', { body: { password: 'correct-horse' } });
      // One missing table must not abort the whole GDPR flow.
      expect(res.body.message).toContain('deleted');
      expect(m.usersDelete).toHaveBeenCalled();
    });

    it('500s on an unexpected throw before deletion', async () => {
      m.usersFindUnique.mockRejectedValue(new Error('boom'));
      const res = await call('post', '/delete', { body: { password: 'correct-horse' } });
      expect(res.statusCode).toBe(500);
      expect(m.usersDelete).not.toHaveBeenCalled();
    });

    // ── Completeness pins (2026-12-24 deletion fix) ─────────────────────
    // Regression specimen: QA user 334, a group creator, whose self-delete
    // 500'd on the groups.created_by_user_id FK AFTER anonymisation and
    // survived as a zombie owning its group, wallet, location and a still
    // valid pre-delete JWT (mining/validation-cleanup-2026-12-24).

    it('disposes of created groups BEFORE the user row is deleted', async () => {
      m.usersFindUnique.mockResolvedValue({ id: USER, password: hash() });

      const res = await call('post', '/delete', { body: { password: 'correct-horse' } });

      expect(res.statusCode).toBe(200);
      expect(m.groupsDeleteMany).toHaveBeenCalledWith({
        where: { created_by_user_id: USER },
      });
      const groupOrder = m.groupsDeleteMany.mock.invocationCallOrder[0];
      const delOrder = m.usersDelete.mock.invocationCallOrder[0];
      expect(groupOrder).toBeLessThan(delOrder);
    });

    it('revokes sessions and strips live assets in the anonymise write', async () => {
      m.usersFindUnique.mockResolvedValue({ id: USER, password: hash() });

      await call('post', '/delete', { body: { password: 'correct-horse' } });

      const anonymised = m.usersUpdate.mock.calls[0][0].data;
      // Same revocation mechanism logout uses: every JWT issued before now
      // dies at the auth middleware's token_valid_after cutoff.
      expect(anonymised.token_valid_after).toBeInstanceOf(Date);
      // The shell must hold nothing live.
      expect(anonymised.token_balance).toBe(0);
      expect(anonymised.referral_code).toBeNull();
    });

    it('sweeps every user-keyed table the old flow left behind', async () => {
      m.usersFindUnique.mockResolvedValue({ id: USER, password: hash() });

      const res = await call('post', '/delete', { body: { password: 'correct-horse' } });

      expect(res.statusCode).toBe(200);
      expect(m.groupMembersDeleteMany).toHaveBeenCalledWith({ where: { user_id: USER } });
      expect(m.groupPostsDeleteMany).toHaveBeenCalledWith({ where: { user_id: USER } });
      expect(m.walletTxDeleteMany).toHaveBeenCalledWith({ where: { user_id: USER } });
      expect(m.tokenTxDeleteMany).toHaveBeenCalledWith({ where: { user_id: USER } });
      expect(m.giftsDeleteMany).toHaveBeenCalledWith({ where: { sender_id: USER } });
      expect(m.giftsDeleteMany).toHaveBeenCalledWith({ where: { receiver_id: USER } });
      expect(m.locationsDeleteMany).toHaveBeenCalledWith({ where: { user_id: USER } });
      expect(m.notificationsDeleteMany).toHaveBeenCalledWith({ where: { user_id: USER } });
      expect(m.notifPrefsDeleteMany).toHaveBeenCalledWith({ where: { user_id: USER } });
      expect(m.achievementsDeleteMany).toHaveBeenCalledWith({ where: { user_id: USER } });
      expect(m.publicKeysDeleteMany).toHaveBeenCalledWith({ where: { user_id: USER } });
      expect(m.viewsDeleteMany).toHaveBeenCalledWith({ where: { viewed_user_id: USER } });
      expect(m.viewsDeleteMany).toHaveBeenCalledWith({ where: { viewer_user_id: USER } });
      expect(m.avatarJobsDeleteMany).toHaveBeenCalledWith({ where: { user_id: USER } });
      expect(m.avatarConsentsDeleteMany).toHaveBeenCalledWith({ where: { user_id: USER } });
      // No FK to users — these survive even a successful users.delete()
      // unless removed explicitly (user 335 kept a verification token).
      expect(m.trustScoresDeleteMany).toHaveBeenCalledWith({ where: { user_id: USER } });
      expect(m.verificationTokensDeleteMany).toHaveBeenCalledWith({ where: { user_id: USER } });
      expect(m.passwordResetTokensDeleteMany).toHaveBeenCalledWith({ where: { user_id: USER } });
      expect(m.sessionsDeleteMany).toHaveBeenCalledWith({ where: { user_id: USER } });
    });

    it('severs the security_events identity link but keeps the audit rows', async () => {
      m.usersFindUnique.mockResolvedValue({ id: USER, password: hash() });

      await call('post', '/delete', { body: { password: 'correct-horse' } });

      expect(m.securityEventsUpdateMany).toHaveBeenCalledWith({
        where: { user_id: USER },
        data: { user_id: null },
      });
    });

    it('aborts with a clean 500 when created-group disposal fails', async () => {
      m.usersFindUnique.mockResolvedValue({ id: USER, password: hash() });
      m.groupsDeleteMany.mockRejectedValue(
        new Error('Invalid prisma.groups.deleteMany() invocation: Foreign key constraint violated: created_by_user_id'),
      );

      const res = await call('post', '/delete', { body: { password: 'correct-horse' } });

      expect(res.statusCode).toBe(500);
      // The client gets a clean message — never the raw ORM error the old
      // handler returned verbatim.
      expect(res.body).toEqual({ message: 'Failed to delete account' });
      // And the flow does NOT proceed into a half-deleted zombie.
      expect(m.usersDelete).not.toHaveBeenCalled();
    });

    it('removes the uploaded files belonging to the account photos', async () => {
      const avatarDir = path.join(TEST_UPLOAD_DIR, 'avatars');
      fs.mkdirSync(avatarDir, { recursive: true });
      const file = path.join(avatarDir, 'delete-me.svg');
      fs.writeFileSync(file, '<svg/>');
      m.usersFindUnique.mockResolvedValue({ id: USER, password: hash() });
      m.photosFindMany.mockResolvedValue([
        { file_path: 'avatars/delete-me.svg', original_path: null, thumbnail_path: null },
      ]);

      const res = await call('post', '/delete', { body: { password: 'correct-horse' } });

      expect(res.statusCode).toBe(200);
      expect(fs.existsSync(file)).toBe(false);
    });
  });

  // ── Uploaded-file path resolution (account-deletion file removal) ────
  describe('uploadedFileDiskPath', () => {
    it('resolves every stored shape production uses', () => {
      const avatarsFile = path.join(TEST_UPLOAD_DIR, 'avatars', 'a.svg');
      expect(uploadedFileDiskPath('avatars/a.svg')).toBe(avatarsFile);
      expect(uploadedFileDiskPath('/uploads/avatars/a.svg')).toBe(avatarsFile);
      expect(uploadedFileDiskPath('uploads/avatars/a.svg')).toBe(avatarsFile);
      expect(uploadedFileDiskPath('https://api.fwber.online/uploads/avatars/a.svg')).toBe(avatarsFile);
      expect(uploadedFileDiskPath(avatarsFile)).toBe(avatarsFile);
      expect(uploadedFileDiskPath('1777435104230-hdia7o.jpg')).toBe(
        path.join(TEST_UPLOAD_DIR, '1777435104230-hdia7o.jpg'),
      );
    });

    it('returns null for external files and escapes', () => {
      expect(uploadedFileDiskPath('https://cdn.dicebear.com/avatars/x.svg')).toBeNull();
      expect(uploadedFileDiskPath('../outside.txt')).toBeNull();
      expect(uploadedFileDiskPath('/etc/passwd')).toBeNull();
      expect(uploadedFileDiskPath('')).toBeNull();
      expect(uploadedFileDiskPath(null)).toBeNull();
      expect(uploadedFileDiskPath(undefined)).toBeNull();
    });
  });

  // ── Wallet lookup (P2P transfer target) ─────────────────────────────────
  describe('GET /:id/wallet', () => {
    it('resolves the "me" alias to the caller', async () => {
      m.usersFindUnique.mockResolvedValue({ id: USER, wallet_address: 'Sol123' });
      const res = await call('get', '/:id/wallet', { params: { id: 'me' } });
      expect(m.usersFindUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: USER } }),
      );
      expect(res.body).toEqual({ user_id: 42, wallet_address: 'Sol123' });
    });

    it('400s on a non-numeric id', async () => {
      const res = await call('get', '/:id/wallet', { params: { id: 'nope' } });
      expect(res.statusCode).toBe(400);
    });

    it('404s when the user does not exist', async () => {
      m.usersFindUnique.mockResolvedValue(null);
      const res = await call('get', '/:id/wallet', { params: { id: '7' } });
      expect(res.statusCode).toBe(404);
    });

    it('returns null rather than an error when no wallet is configured', async () => {
      m.usersFindUnique.mockResolvedValue({ id: OTHER, wallet_address: null });
      const res = await call('get', '/:id/wallet', { params: { id: '7' } });
      expect(res.body).toEqual({ user_id: 7, wallet_address: null });
    });

    it('500s on a DB throw', async () => {
      m.usersFindUnique.mockRejectedValue(new Error('boom'));
      const res = await call('get', '/:id/wallet', { params: { id: '7' } });
      expect(res.statusCode).toBe(500);
    });
  });

  // ── Completeness ─────────────────────────────────────────────────────────
  describe('GET /completeness', () => {
    it('returns an empty summary when no profile exists', async () => {
      m.profileFindFirst.mockResolvedValue(null);
      const res = await call('get', '/completeness');
      expect(res.statusCode).toBe(200);
      // Shape is stable even for a brand-new account: the onboarding wizard
      // keys off `missing_required` to know what to prompt for next.
      expect(res.body).toMatchObject({
        percentage: 0,
        required_complete: false,
        missing_required: ['profile'],
      });
      expect(res.body.sections).toHaveProperty('basic');
    });

    it('degrades to the empty summary on DB error', async () => {
      m.profileFindFirst.mockRejectedValue(new Error('boom'));
      const res = await call('get', '/completeness');
      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({ percentage: 0, required_complete: false });
    });
  });
});
