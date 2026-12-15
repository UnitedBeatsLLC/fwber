/**
 * RecommendationsRoutes.test.ts — contract tests for `src/routes/recommendations.ts`
 *
 * WHY THIS FILE EXISTS: the recommendations router is the platform's primary
 * discovery surface (what a user sees first on /discover) and it carries the real
 * scoring algorithm in `buildRecommendation()`, yet it had zero test coverage.
 * Scoring maths is exactly the kind of logic that silently rots: nobody notices
 * when a bonus term drops out, but every user's experience shifts underneath them.
 *
 * WHAT IS PINNED HERE:
 *   - the candidate exclusion set (self + both sides of every existing match)
 *   - the `limit * 3` overfetch, so `limit` caps the SCORED set, not the raw fetch
 *   - the distance filter gating (only when BOTH lat and lng are supplied)
 *   - the descending score sort and the `slice(0, limit)` cap
 *   - the haversine distance maths
 *   - every scoring bonus term and its cap (the numeric contract)
 *   - the 7-day `last_seen_at` window behind /trending
 *
 * ONE DOCUMENTED DEFECT, pinned rather than papered over (see TODO.md):
 *   1. Every error path answers HTTP 200 with an empty `recommendations` array, so
 *      a real backend failure is byte-identical to "no matches" — invisible to
 *      monitoring and to the user. Asserted as-is so any change is deliberate.
 * (The `POST /feedback` + `GET /analytics` stubs are FIXED: feedback now
 * persists to `telemetry_events` and analytics computes real numbers. Those
 * contracts are pinned below.)
 *
 * ESM MOCKING GOTCHA (this drove the file's shape):
 *   `jest.mock` does NOT take effect under this repo's ESM setup. Static imports
 *   are evaluated before any module-body statement, so `router.use(authenticate)`
 *   binds the REAL JWT guard and every request 401s before touching a handler.
 *   The working pattern (matching ProfileRoutes.test.ts) is `jest.unstable_mockModule`
 *   followed by `await import(...)` of the unit under test.
 */
import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import request from 'supertest';
import express from 'express';

// Explicit mock signature: a bare `jest.fn()` infers a `never` resolved type, which
// makes every `mockResolvedValue(...)` a TS2345. Typing the return as `Promise<any>`
// keeps the Prisma surface loose without lying about the call.
type MockFn = jest.Mock<(...args: any[]) => Promise<any>>;

const m: Record<string, MockFn> = {
  matchesFindMany: jest.fn(),
  profileFindFirst: jest.fn(),
  usersFindMany: jest.fn(),
  telemetryCreate: jest.fn(),
  telemetryFindMany: jest.fn(),
};

const mockPrisma = {
  matches: { findMany: m.matchesFindMany },
  user_profiles: { findFirst: m.profileFindFirst },
  users: { findMany: m.usersFindMany },
  telemetry_events: {
    create: m.telemetryCreate,
    findMany: m.telemetryFindMany,
  },
};

jest.unstable_mockModule('../src/lib/prisma.js', () => ({ default: mockPrisma }));
jest.unstable_mockModule('../src/lib/photos.js', () => ({
  filePathToUrl: (p: any) => `https://cdn.test${p ?? ''}`,
}));
jest.unstable_mockModule('../src/middleware/auth.js', () => ({
  authenticate: (req: any, _res: any, next: any) => { req.user = { id: '1', role: 'user' }; next(); },
}));

// The router constructs MatchingHeuristicService at module load, so the stub must be
// registered before the router is imported. Stubbing the CLASS rather than spying the
// prototype is essential here: `calculateCompatibility` queries a Prisma surface this
// suite does not stub, so a prototype spy silently lets the real method throw and the
// router's catch swallows it — the tests would pass for the wrong reason and
// `value_match_score` would never be populated.
const compatibilityMock = jest.fn<(...args: any[]) => Promise<number>>();
jest.unstable_mockModule('../src/services/MatchingHeuristicService.js', () => ({
  MatchingHeuristicService: class {
    async calculateCompatibility(...args: any[]) { return compatibilityMock(...args); }
  },
}));

const { default: router } = await import('../src/routes/recommendations.js');

const app = express();
app.use(express.json());
app.use('/api/recommendations', router);

const call = (p: string) => request(app).get(`/api/recommendations${p}`);

beforeEach(() => {
  jest.clearAllMocks();
  m.matchesFindMany.mockResolvedValue([]);
  m.profileFindFirst.mockResolvedValue({ interests: '[]', looking_for: '[]', gender: 'female', preferences: '{}', sexual_orientation: 'straight' });
  m.usersFindMany.mockResolvedValue([]);
  compatibilityMock.mockResolvedValue(0.8);
});

describe('GET /api/recommendations', () => {
  it('excludes self and both sides of every existing match from the candidate pool', async () => {
    m.matchesFindMany.mockResolvedValue([{ user1_id: 1n, user2_id: 2n }, { user1_id: 3n, user2_id: 4n }]);

    await call('/');

    const where = m.usersFindMany.mock.calls[0][0].where;
    const excluded = where.id.notIn.map((v: any) => v.toString()).sort();
    expect(excluded).toEqual(['1', '2', '3', '4']);
  });

  it('overfetches limit*3 candidates so the limit caps the SCORED set, not the raw fetch', async () => {
    await call('/?limit=5');
    expect(m.usersFindMany.mock.calls[0][0].take).toBe(15);
  });

  it('caps the response at `limit` even when many candidates score', async () => {
    m.usersFindMany.mockResolvedValue(Array.from({ length: 12 }, (_, i) => ({
      id: BigInt(i + 10), name: `U${i}`, user_profiles: [{ interests: '[]', looking_for: '[]' }], photos: [],
    })));

    const res = await call('/?limit=5');

    expect(res.body.recommendations).toHaveLength(5);
    expect(res.body.metadata.total).toBe(12); // total reflects SCORED, not returned
  });

  it('sorts by compatibility_score descending before capping', async () => {
    m.usersFindMany.mockResolvedValue([
      { id: 10n, name: 'Low', user_profiles: [{ interests: '[]', looking_for: '[]', is_verified: false }], photos: [] },
      { id: 11n, name: 'High', user_profiles: [{ interests: '["hiking","music","art"]', looking_for: '["dating"]', is_verified: true, is_id_verified: true, bio: 'a long enough biography to score', avatar_url: 'x' }], photos: [] },
    ]);
    m.profileFindFirst.mockResolvedValue({ interests: '["hiking","music","art"]', looking_for: '["dating"]', gender: 'female', preferences: '{}' });

    const res = await call('/');

    expect(res.body.recommendations[0].name).toBe('High');
    expect(res.body.recommendations[0].score).toBeGreaterThan(res.body.recommendations[1].score);
  });

  it('computes haversine distance and exposes it in metres and miles', async () => {
    // 0.01 deg of latitude is ~1.111 km
    m.usersFindMany.mockResolvedValue([
      { id: 10n, name: 'Near', user_profiles: [{ interests: '[]', looking_for: '[]', location_latitude: '42.3400', location_longitude: '-83.0458' }], photos: [] },
    ]);

    const res = await call('/?latitude=42.3300&longitude=-83.0458');

    const rec = res.body.recommendations[0];
    expect(rec.distance_meters).toBeGreaterThan(1000);
    expect(rec.distance_meters).toBeLessThan(1250);
    expect(rec.distance_miles).toBeCloseTo(0.7, 1);
  });

  it('drops candidates outside the radius when a location is supplied', async () => {
    m.usersFindMany.mockResolvedValue([
      { id: 10n, name: 'Near', user_profiles: [{ interests: '[]', location_latitude: '42.3301', location_longitude: '-83.0458' }], photos: [] },
      { id: 11n, name: 'Far', user_profiles: [{ interests: '[]', location_latitude: '40.0000', location_longitude: '-83.0458' }], photos: [] },
    ]);

    const res = await call('/?latitude=42.3300&longitude=-83.0458&radius=5000');

    expect(res.body.recommendations.map((r: any) => r.name)).toEqual(['Near']);
    expect(res.body.metadata.context.radius).toBe(5000);
  });

  it('does NOT distance-filter when latitude or longitude is absent', async () => {
    m.usersFindMany.mockResolvedValue([
      { id: 10n, name: 'Far', user_profiles: [{ interests: '[]', location_latitude: '40.0000', location_longitude: '-83.0458' }], photos: [] },
    ]);

    const res = await call('/?radius=100');

    expect(res.body.recommendations).toHaveLength(1);
  });

  it('returns both flat fields and the nested `content` object (backward compat contract)', async () => {
    m.usersFindMany.mockResolvedValue([
      { id: 10n, name: 'Sam', bio: 'hi', user_profiles: [{ display_name: 'Sam D', bio: 'hello there', gender: 'nonbinary', interests: '[]' }], photos: [] },
    ]);

    const res = await call('/');

    const rec = res.body.recommendations[0];
    expect(rec.name).toBe('Sam D');          // display_name wins
    expect(rec.content.name).toBe('Sam D');
    expect(rec.source).toBe('mixed');
    expect(rec.id).toBe('10');               // stringified id
  });

  it('averages the value-match score into compatibility_score', async () => {
    compatibilityMock.mockResolvedValue(0.5); // -> 50
    m.usersFindMany.mockResolvedValue([
      { id: 10n, name: 'A', user_profiles: [{ interests: '[]' }], photos: [] },
    ]);

    const res = await call('/');

    const rec = res.body.recommendations[0];
    // base 30 (no bonuses) averaged with 50 -> 40, so the blend IS applied
    expect(rec.compatibility_score).toBe(40);
  });

  it('FIXED: value_match_score is surfaced alongside the blended score', async () => {
    compatibilityMock.mockResolvedValue(0.5); // -> 50
    m.usersFindMany.mockResolvedValue([
      { id: 10n, name: 'A', user_profiles: [{ interests: '[]' }], photos: [] },
    ]);

    const rec = (await call('/')).body.recommendations[0];

    expect(compatibilityMock).toHaveBeenCalled();
    // Previously the handler computed this and then dropped it, because the
    // response mapper rebuilds each item from a fixed field list.
    expect(rec.value_match_score).toBe(50);
    expect(rec.compatibility_score).toBe(40); // (30 base + 50) / 2
  });

  it('reports value_match_score as null when the matching service failed', async () => {
    compatibilityMock.mockRejectedValue(new Error('similarity service down'));
    m.usersFindMany.mockResolvedValue([
      { id: 10n, name: 'A', user_profiles: [{ interests: '[]' }], photos: [] },
    ]);

    const rec = (await call('/')).body.recommendations[0];

    // Explicit null rather than a missing key, so clients can tell "no value-match"
    // apart from "this field is not supported".
    expect(rec.value_match_score).toBeNull();
    expect(rec.compatibility_score).toBe(30);
  });

  it('falls back to the interest score when the matching service throws', async () => {
    compatibilityMock.mockRejectedValue(new Error('similarity service down'));
    m.usersFindMany.mockResolvedValue([
      { id: 10n, name: 'A', user_profiles: [{ interests: '[]' }], photos: [] },
    ]);

    const res = await call('/');

    expect(res.body.recommendations[0].compatibility_score).toBe(30); // untouched base
  });

  it('parses interests/looking_for that arrive as JSON STRINGS (legacy rows)', async () => {
    m.profileFindFirst.mockResolvedValue({ interests: '["hiking","music"]', looking_for: '["dating"]', gender: 'female', preferences: '{"x":1}' });
    m.usersFindMany.mockResolvedValue([
      { id: 10n, name: 'A', user_profiles: [{ interests: '["hiking"]', looking_for: '["dating"]' }], photos: [] },
    ]);

    const res = await call('/');

    expect(res.body.recommendations[0].shared_interests).toEqual(['hiking']);
    expect(res.body.recommendations[0].reason).toBe('Shares your love of hiking');
  });

  it('treats malformed JSON in a profile field as empty rather than 500ing', async () => {
    m.profileFindFirst.mockResolvedValue({ interests: 'not-json{', looking_for: 'also-bad[', gender: 'female', preferences: 'nope' });
    m.usersFindMany.mockResolvedValue([
      { id: 10n, name: 'A', user_profiles: [{ interests: '{broken', looking_for: '[bad' }], photos: [] },
    ]);

    const res = await call('/');

    expect(res.status).toBe(200);
    expect(res.body.recommendations[0].shared_interests).toEqual([]);
    expect(res.body.recommendations[0].reason).toBe('Recommended for you');
  });

  it('accepts user_profiles arriving as a single object rather than an array', async () => {
    m.usersFindMany.mockResolvedValue([
      { id: 10n, name: 'A', user_profiles: { interests: '[]' }, photos: [] },
    ]);

    const res = await call('/');

    expect(res.status).toBe(200);
    expect(res.body.recommendations).toHaveLength(1);
  });

  it('FIXED: answers 503 with a degraded flag when the query throws', async () => {
    m.usersFindMany.mockRejectedValue(new Error('db gone'));

    const res = await call('/');

    // This used to be 200 with an empty list, which made a real backend outage
    // byte-identical to "no matches" — invisible to monitoring and to the user.
    expect(res.status).toBe(503);
    expect(res.body.recommendations).toEqual([]);
    expect(res.body.metadata.total).toBe(0);
    expect(res.body.metadata.cache_hit).toBe(false);
    expect(res.body.metadata.degraded).toBe(true);
    expect(res.body.metadata.error).toBe('db gone');
  });

  it('always stamps generated_at as a valid ISO timestamp', async () => {
    const res = await call('/');
    expect(new Date(res.body.metadata.generated_at).toISOString()).toBe(res.body.metadata.generated_at);
  });
});

describe('scoring maths (buildRecommendation contract)', () => {
  const one = async (profile: any, user: any = {}) => {
    // Isolate the raw heuristic: when calculateCompatibility throws, the router
    // keeps `compatibility_score` as the untouched base, so `score` below is
    // buildRecommendation's own arithmetic rather than an average with the
    // value-match service. (That average has its own dedicated tests above.)
    compatibilityMock.mockRejectedValue(new Error('isolated for scoring maths'));
    m.usersFindMany.mockResolvedValue([{ id: 10n, name: 'X', user_profiles: [profile], photos: [], ...user }]);
    const r = await call('/');
    return r.body.recommendations[0];
  };

  it('scores a bare profile at the documented base of 30', async () => {
    expect((await one({ interests: '[]' })).score).toBe(30);
  });

  it('awards 12 per shared interest, capped at 48', async () => {
    m.profileFindFirst.mockResolvedValue({ interests: '["a","b","c","d","e"]', looking_for: '[]', gender: 'female', preferences: '{}' });
    expect((await one({ interests: '["a","b","c","d","e"]' })).score).toBe(78); // 30 + 48

    m.profileFindFirst.mockResolvedValue({ interests: '["a","b"]', looking_for: '[]', gender: 'female', preferences: '{}' });
    expect((await one({ interests: '["a","b"]' })).score).toBe(54); // 30 + 24
  });

  it('awards +5 verified and +3 id-verified', async () => {
    expect((await one({ interests: '[]', is_verified: true })).score).toBe(35);
    expect((await one({ interests: '[]', is_id_verified: true })).score).toBe(33);
  });

  it('awards +8 for any looking_for overlap', async () => {
    m.profileFindFirst.mockResolvedValue({ interests: '[]', looking_for: '["dating","friends"]', gender: 'female', preferences: '{}' });
    expect((await one({ interests: '[]', looking_for: '["friends"]' })).score).toBe(38);
  });

  it('awards +3 for a bio longer than 20 chars and +3 for an avatar', async () => {
    expect((await one({ interests: '[]', bio: 'short' })).score).toBe(30);
    expect((await one({ interests: '[]', bio: 'this biography is definitely long' })).score).toBe(33);
    expect((await one({ interests: '[]', avatar_url: 'a.png' })).score).toBe(33);
  });

  it('awards +3 for activity within the last 24h and nothing when older', async () => {
    expect((await one({ interests: '[]' }, { last_seen_at: new Date() })).score).toBe(33);
    expect((await one({ interests: '[]' }, { last_seen_at: new Date(Date.now() - 3 * 86400000) })).score).toBe(30);
  });

  it('caps the total score at 99', async () => {
    m.profileFindFirst.mockResolvedValue({ interests: '["a","b","c","d","e"]', looking_for: '["dating"]', gender: 'female', preferences: '{}' });
    const rec = await one({
      interests: '["a","b","c","d","e"]', looking_for: '["dating"]', is_verified: true, is_id_verified: true,
      bio: 'a long biography that certainly exceeds twenty characters', avatar_url: 'a.png',
    }, { last_seen_at: new Date() });
    expect(rec.score).toBe(99);
  });

  it('picks the most specific reason available', async () => {
    // 3+ shared interests beats everything
    m.profileFindFirst.mockResolvedValue({ interests: '["a","b","c"]', looking_for: '[]', gender: 'female', preferences: '{}' });
    expect((await one({ interests: '["a","b","c"]', is_verified: true })).reason).toBe('3 shared interests');
    // exactly 1 shared interest
    m.profileFindFirst.mockResolvedValue({ interests: '["a"]', looking_for: '[]', gender: 'female', preferences: '{}' });
    expect((await one({ interests: '["a"]' })).reason).toBe('Shares your love of a');
    // verified, no interests
    expect((await one({ interests: '[]', is_verified: true })).reason).toBe('Verified profile');
  });

  it('maps photos through filePathToUrl and keeps privacy/primary flags', async () => {
    const rec = await one({ interests: '[]' }, {
      photos: [{ id: 7n, file_path: '/uploads/p.jpg', is_private: true, is_primary: true }],
    });
    expect(rec.photos).toEqual([{ id: 7, url: 'https://cdn.test/uploads/p.jpg', is_private: true, is_primary: true }]);
  });
});

describe('GET /api/recommendations/trending', () => {
  it('scopes to profiles seen in the last 7 days, newest first', async () => {
    await call('/trending');

    const args = m.usersFindMany.mock.calls[0][0];
    const windowMs = args.where.last_seen_at.gte.getTime();
    expect(Date.now() - windowMs).toBeGreaterThan(6.9 * 86400000);
    expect(Date.now() - windowMs).toBeLessThan(7.1 * 86400000);
    expect(args.orderBy).toEqual({ last_seen_at: 'desc' });
  });

  it('defaults to 5 and honours ?limit', async () => {
    await call('/trending');
    expect(m.usersFindMany.mock.calls[0][0].take).toBe(5);

    await call('/trending?limit=2');
    expect(m.usersFindMany.mock.calls[1][0].take).toBe(2);
  });

  it('derives age from date_of_birth year and labels the reason "Recently active"', async () => {
    m.usersFindMany.mockResolvedValue([
      { id: 3n, name: 'T', last_seen_at: new Date('2020-01-01'), user_profiles: [{ date_of_birth: '1995-06-15' }] },
    ]);

    const res = await call('/trending');

    const rec = res.body.recommendations[0];
    expect(rec.type).toBe('trending');
    expect(rec.source).toBe('trending');
    expect(rec.content.age).toBe(new Date().getFullYear() - 1995);
    expect(rec.reason).toBe('Recently active');
  });

  it('returns age null when date_of_birth is absent', async () => {
    m.usersFindMany.mockResolvedValue([{ id: 3n, name: 'T', last_seen_at: new Date(), user_profiles: [{}] }]);
    const res = await call('/trending');
    expect(res.body.recommendations[0].content.age).toBeNull();
  });

  it('echoes the requested timeframe in metadata (defaulting to 7d)', async () => {
    expect((await call('/trending')).body.metadata.context.timeframe).toBe('7d');
    expect((await call('/trending?timeframe=30d')).body.metadata.context.timeframe).toBe('30d');
  });

  it('falls back to "Anonymous" when neither display_name nor name is present', async () => {
    m.usersFindMany.mockResolvedValue([{ id: 3n, last_seen_at: new Date(), user_profiles: [{}] }]);
    expect((await call('/trending')).body.recommendations[0].content.name).toBe('Anonymous');
  });
});

describe('GET /api/recommendations/feed', () => {
  it('returns a flat items/pagination envelope', async () => {
    m.usersFindMany.mockResolvedValue(Array.from({ length: 3 }, (_, i) => ({
      id: BigInt(i + 1), name: `U${i}`, user_profiles: [{ interests: '[]' }], photos: [],
    })));

    const res = await call('/feed?page=2&per_page=3');

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.items)).toBe(true);
    // Pagination is flattened onto the top level (no nested `meta`).
    expect(res.body).toMatchObject({ page: 2, per_page: 3, total: 3, total_pages: 1 });
    expect(res.body.items[0]).toHaveProperty('type', 'feed');
    expect(res.body.items[0]).toHaveProperty('reason', 'New in your area');
  });

  it('FIXED: answers 503 with a degraded flag when the query throws', async () => {
    m.usersFindMany.mockRejectedValue(new Error('boom'));
    const res = await call('/feed');
    expect(res.status).toBe(503);
    expect(res.body.items).toEqual([]);
    expect(res.body.degraded).toBe(true);
    expect(res.body.error).toBe('boom');
  });
});

describe('POST /api/recommendations/feedback (FIXED: persists a real event)', () => {
  it('persists to telemetry_events and returns the REAL row id, not a fabricated one', async () => {
    m.telemetryCreate.mockResolvedValue({ id: 4242n } as any);

    const res = await request(app)
      .post('/api/recommendations/feedback')
      .send({ recommendation_id: '10', content_id: '10', action: 'like', rating: 4, type: 'content' });

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Feedback recorded');
    // Real persisted id (stringified BigInt) — NOT `fb-<timestamp>`.
    expect(res.body.feedback_id).toBe('4242');

    expect(m.telemetryCreate).toHaveBeenCalledTimes(1);
    const args = m.telemetryCreate.mock.calls[0][0] as any;
    expect(args.data.event).toBe('recommendation_feedback');
    expect(Number(args.data.user_id)).toBe(1);
    expect(args.data.payload).toMatchObject({
      recommendation_id: '10',
      content_id: '10',
      action: 'like',
      rating: 4,
      type: 'content',
    });
  });

  it('400s when recommendation_id is missing', async () => {
    const res = await request(app).post('/api/recommendations/feedback').send({ action: 'like' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/recommendation_id/i);
    expect(m.telemetryCreate).not.toHaveBeenCalled();
  });

  it('400s on an unknown action (whitelist, not free text)', async () => {
    const res = await request(app)
      .post('/api/recommendations/feedback')
      .send({ recommendation_id: '10', action: 'explode' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/action/i);
    expect(m.telemetryCreate).not.toHaveBeenCalled();
  });

  it('400s on an out-of-range rating', async () => {
    const res = await request(app)
      .post('/api/recommendations/feedback')
      .send({ recommendation_id: '10', action: 'like', rating: 9 });
    expect(res.status).toBe(400);
    expect(m.telemetryCreate).not.toHaveBeenCalled();
  });

  it('returns 500 when the write throws', async () => {
    m.telemetryCreate.mockRejectedValue(new Error('db down') as any);
    const res = await request(app)
      .post('/api/recommendations/feedback')
      .send({ recommendation_id: '10', action: 'click' });
    expect(res.status).toBe(500);
  });
});

describe('GET /api/recommendations/analytics (FIXED: computed, caller-scoped)', () => {
  const feedbackRow = (action: string, payload: any = {}) => ({
    event: 'recommendation_feedback',
    payload: { action, type: 'content', ...payload },
    recorded_at: new Date(),
  });

  it('returns the nested RecommendationAnalyticsResponse shape', async () => {
    m.telemetryFindMany.mockResolvedValue([
      { event: 'recommendation_impression', payload: { count: 10, ids: ['1', '2'], type: 'content' }, recorded_at: new Date() },
      feedbackRow('click'),
      feedbackRow('click'),
      feedbackRow('ignore'),
    ] as any);

    const res = await call('/analytics');

    expect(res.status).toBe(200);
    expect(res.body.timeframe).toBe('30d');
    expect(typeof res.body.generated_at).toBe('string');
    const a = res.body.analytics;
    expect(a.total_recommendations).toBe(10);
    expect(a.click_through_rate).toBe(0.2); // 2 clicks / 10 impressions
    expect(Array.isArray(a.top_performing_types)).toBe(true);
    expect(Array.isArray(a.improvement_suggestions)).toBe(true);
    expect(a.improvement_suggestions.length).toBeGreaterThan(0);
  });

  it('scopes the query to the CALLER and the requested timeframe', async () => {
    m.telemetryFindMany.mockResolvedValue([] as any);

    await call('/analytics?timeframe=24h');

    const where = (m.telemetryFindMany.mock.calls[0][0] as any).where;
    expect(Number(where.user_id)).toBe(1);
    expect(where.event.in).toEqual(['recommendation_feedback', 'recommendation_impression']);
    expect(where.recorded_at.gte).toBeInstanceOf(Date);
    // 24h window is ~now, not epoch.
    expect(where.recorded_at.gte.getTime()).toBeGreaterThan(Date.now() - 25 * 3600e3);
  });

  it('reports click_through_rate 0 (and says why) when no impressions exist', async () => {
    m.telemetryFindMany.mockResolvedValue([feedbackRow('click'), feedbackRow('like')] as any);

    const res = await call('/analytics');

    expect(res.body.analytics.click_through_rate).toBe(0);
    expect(res.body.analytics.improvement_suggestions.join(' ')).toMatch(/impression/i);
  });

  it('averages ratings into user_satisfaction on a 0..1 scale', async () => {
    m.telemetryFindMany.mockResolvedValue([
      feedbackRow('like', { rating: 5 }),
      feedbackRow('like', { rating: 4 }),
    ] as any);

    const res = await call('/analytics');

    // mean(5,4)=4.5 -> 4.5/5 = 0.9
    expect(res.body.analytics.user_satisfaction).toBe(0.9);
  });

  it('ranks top_performing_types by positive actions', async () => {
    m.telemetryFindMany.mockResolvedValue([
      feedbackRow('click', { type: 'ai' }),
      feedbackRow('click', { type: 'ai' }),
      feedbackRow('share', { type: 'ai' }),
      feedbackRow('ignore', { type: 'location' }),
      feedbackRow('click', { type: 'location' }),
    ] as any);

    const res = await call('/analytics');

    expect(res.body.analytics.top_performing_types[0]).toBe('ai');
  });

  it('returns 500 when the rollup query throws', async () => {
    m.telemetryFindMany.mockRejectedValue(new Error('db down') as any);
    const res = await call('/analytics');
    expect(res.status).toBe(500);
  });
});

describe('input hardening', () => {
  it('defaults limit to 10 when absent', async () => {
    await call('/');
    expect(m.usersFindMany.mock.calls[0][0].take).toBe(30);
  });

  it('does not blow up on a non-numeric limit/latitude (graceful NaN handling)', async () => {
    m.usersFindMany.mockResolvedValue([
      { id: 10n, name: 'A', user_profiles: [{ interests: '[]', location_latitude: 'not-a-number', location_longitude: 'NaN' }], photos: [] },
    ]);

    const res = await call('/?limit=abc&latitude=xyz&longitude=xyz');

    expect(res.status).toBe(200);
    expect(res.body.recommendations).toHaveLength(1); // distance stayed 0, so no filter applied
    expect(res.body.recommendations[0].distance_meters).toBe(0);
  });

  it('mounts `authenticate` as a router-level guard (all endpoints behind auth)', () => {
    // The router uses `router.use(authenticate)` rather than per-route guards, so the
    // honest assertion is structural: the outermost layer is the middleware itself,
    // registered before any route handler.
    const layers = (router as any).stack;
    expect(layers.length).toBeGreaterThan(0);
    expect(layers[0].name).toBe('authenticate');
    expect(layers[0].route).toBeUndefined();
  });
});
