/**
 * Premium who-likes-you unblur (parity §7.5).
 *
 * WHY: the route used to ship every liker's name/avatar/bio to free callers and
 * let the client blur the photo — a free user could read the identity out of
 * the network response. Identity is now redacted server-side for non-premium
 * callers; `is_locked` is the authoritative per-entry flag the UI keys on.
 */
import request from 'supertest';
import { jest } from '@jest/globals';
import express from 'express';

const mockFindUnique = jest.fn();
const mockFindMany = jest.fn();

jest.unstable_mockModule('../src/lib/prisma.js', () => ({
  default: {
    users: { findUnique: mockFindUnique },
    match_actions: { findMany: mockFindMany },
  },
}));

jest.unstable_mockModule('../src/middleware/auth.js', () => ({
  authenticate: (req: any, _res: any, next: any) => {
    req.user = { id: 42 };
    next();
  },
}));

const { default: premiumRoutes } = await import('../src/routes/premium.js');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/premium', premiumRoutes);
  return app;
}

const likerRow = {
  action: 'like',
  created_at: new Date('2026-12-01T12:00:00Z'),
  users_match_actions_user_idTousers: {
    id: 7n,
    name: 'alice',
    avatar_url: '/uploads/alice.png',
    user_profiles: {
      bio: 'hi',
      avatar_url: '/uploads/alice.png',
      display_name: 'Alice',
      date_of_birth: new Date('1996-01-01T00:00:00Z'),
      gender: 'female',
    },
  },
};

describe('GET /api/premium/who-likes-you (unblur, parity §7.5)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFindMany.mockResolvedValue([likerRow] as any);
  });

  it('free caller gets count + is_locked entries with identity redacted', async () => {
    mockFindUnique.mockResolvedValue({ tier: 'free', unlimited_swipes: false } as any);

    const res = await request(buildApp()).get('/api/premium/who-likes-you');

    expect(res.status).toBe(200);
    expect(res.body.is_premium).toBe(false);
    expect(res.body.total).toBe(1);
    const u = res.body.users[0];
    expect(u.is_locked).toBe(true);
    expect(u.name).toBeNull();
    expect(u.avatar_url).toBeNull();
    expect(u.bio).toBeNull();
    // Age and timing stay visible — that is the teaser, not the identity.
    expect(typeof u.age).toBe('number');
    expect(u.action_type).toBe('like');
  });

  it('premium caller gets the unblurred identity', async () => {
    mockFindUnique.mockResolvedValue({ tier: 'gold', unlimited_swipes: true } as any);

    const res = await request(buildApp()).get('/api/premium/who-likes-you');

    expect(res.status).toBe(200);
    expect(res.body.is_premium).toBe(true);
    const u = res.body.users[0];
    expect(u.is_locked).toBe(false);
    expect(u.name).toBe('Alice');
    expect(u.avatar_url).toBe('/uploads/alice.png');
    expect(u.bio).toBe('hi');
    expect(u.gender).toBe('female');
  });

  it('unlimited_swipes alone unlocks even on a free tier', async () => {
    mockFindUnique.mockResolvedValue({ tier: 'free', unlimited_swipes: true } as any);

    const res = await request(buildApp()).get('/api/premium/who-likes-you');

    expect(res.body.is_premium).toBe(true);
    expect(res.body.users[0].is_locked).toBe(false);
    expect(res.body.users[0].name).toBe('Alice');
  });

  it('returns 500 on a DB throw', async () => {
    mockFindUnique.mockRejectedValue(new Error('db down') as any);

    const res = await request(buildApp()).get('/api/premium/who-likes-you');

    expect(res.status).toBe(500);
  });
});
