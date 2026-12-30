/**
 * Matches Discovery Pool — R2 regression pins (v2.3.169)
 *
 * WHY: GET /api/matches used to fetch its candidate pool with
 * `take: limit * 5, skip: offset` — a slice of the user table in DB order
 * taken BEFORE any scoring. Eligible members positioned beyond that slice
 * could never surface at any page size: the Dec 23, 2026 validation prep
 * found the platform's two newest accounts (ids 334/335, 262 users total)
 * invisible to each other at the default limit (20 → 100-user pool) and at
 * limit 50 (250-user pool); they only appeared at limit 300.
 *
 * The fix scores the FULL eligible pool, ranks, and only then paginates.
 * These pins lock that behavior:
 *  (a) an eligible member beyond the old limit×5 slice surfaces in a
 *      default-size response when their score ranks them in — and the
 *      candidate query itself no longer carries take/skip;
 *  (b) for a pool the old slice would have fully contained, first-page
 *      ordering/membership/total are unchanged, and offset pages through
 *      the RANKED list;
 *  (c) exclusions still apply beyond the slice: an existing-match partner
 *      and a requested-filter mismatch positioned past the old slice do
 *      NOT surface.
 *
 * The users.findMany mock EMULATES Prisma semantics (honors
 * where.id.notIn, take, skip) — with a plain stub that ignores its args,
 * pin (a) would pass against the old truncating code too, which would
 * make the pin worthless. Against the old code, pin (a) fails: the mock
 * returns only the first 100 rows and the target never reaches scoring.
 *
 * MOCKS: Prisma + auth + notifications + socket mocked (no MySQL needed),
 * same minimal Express-router harness as the sibling route suites.
 */

// `tsconfig.json` sets `"types": []`, so Jest's globals are NOT ambient here.
import { jest, describe, it, expect, beforeEach } from '@jest/globals';

type MockFn = jest.Mock<(...args: any[]) => Promise<any>>;
const m: Record<string, MockFn> = {
  matchesFindMany: jest.fn(),
  profilesFindFirst: jest.fn(),
  usersFindMany: jest.fn(),
  photosCount: jest.fn(),
};

const mockPrisma = {
  matches: { findMany: m.matchesFindMany },
  users: { findMany: m.usersFindMany },
  user_profiles: { findFirst: m.profilesFindFirst },
  photos: { count: m.photosCount },
};

jest.unstable_mockModule('../src/lib/prisma.js', () => ({ default: mockPrisma }));
jest.unstable_mockModule('../src/middleware/auth.js', () => ({
  // Seeds req.user; harness chains handlers without Express `next`.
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

function getHandler(method: string, path: string) {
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

function call(req: any = {}) {
  const res = makeRes();
  return getHandler('get', '/')({ params: {}, query: {}, body: {}, ...req }, res).then(() => res);
}

// ─── Fixtures ───────────────────────────────────────────────────────────────

const LONG_BIO = 'a bio that is long enough to earn the bio bonus points';

function candidate(id: bigint, name: string, interests: string[] = [], extra: any = {}) {
  return {
    id,
    name,
    last_seen_at: null,
    user_profiles: {
      display_name: name,
      bio: LONG_BIO,
      interests,
      looking_for: [],
      date_of_birth: new Date('1995-01-01'),
      gender: 'female',
      is_verified: true,
      ...extra,
    },
    photos: [{ id: 1n, file_path: '/uploads/a.jpg', is_private: false, is_primary: true }],
  };
}

/** Emulates Prisma: applies where.id.notIn, then skip/take windowing. */
function emulatePrisma(rows: any[]) {
  return async (args: any = {}) => {
    let out = [...rows];
    const notIn: any[] | undefined = args?.where?.id?.notIn;
    if (Array.isArray(notIn)) {
      const excluded = new Set(notIn.map((v) => String(v)));
      out = out.filter((r) => !excluded.has(String(r.id)));
    }
    const skip = args?.skip ?? 0;
    if (args?.take !== undefined && args?.take !== null) {
      out = out.slice(skip, skip + args.take);
    } else if (skip) {
      out = out.slice(skip);
    }
    return out;
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  m.matchesFindMany.mockResolvedValue([]);
  m.photosCount.mockResolvedValue(1);
  m.profilesFindFirst.mockResolvedValue({
    interests: ['hiking', 'music'],
    looking_for: [],
    gender: 'male',
    sexual_orientation: 'straight',
    date_of_birth: new Date('1993-01-01'),
  });
});

describe('GET /api/matches — discovery pool (R2)', () => {
  it('(a) an eligible member beyond the old limit×5 slice surfaces at the default page size', async () => {
    // 120 zero-overlap fillers in DB order, then the best-matching member
    // LAST — position 121, beyond the old default slice (limit 20 × 5 = 100).
    const rows: any[] = [];
    for (let i = 0; i < 120; i++) rows.push(candidate(BigInt(100 + i), `Filler${i}`, []));
    rows.push(candidate(500n, 'BeyondSlice', ['hiking', 'music']));
    m.usersFindMany.mockImplementation(emulatePrisma(rows));

    const res = await call(); // no limit/offset → defaults (20 / 0)

    expect(res.body.total).toBe(121);
    expect(res.body.matches).toHaveLength(20);
    // Highest compatibility ranks first regardless of DB position.
    expect(res.body.matches[0].id).toBe(500);
    expect(res.body.matches[0].name).toBe('BeyondSlice');
    // The mechanism pin: the pool query itself must not truncate any more.
    const query = m.usersFindMany.mock.calls.at(-1)?.[0] ?? {};
    expect(query.take).toBeUndefined();
    expect(query.skip).toBeUndefined();
  });

  it('(b) in-slice pool: first page ordering/membership/total unchanged; offset pages the ranked list', async () => {
    const rows = [
      candidate(100n, 'Zero1', []),
      candidate(101n, 'TwoShared', ['hiking', 'music']),
      candidate(102n, 'Zero2', []),
      candidate(103n, 'OneShared', ['hiking']),
      candidate(104n, 'Zero3', []),
    ];
    m.usersFindMany.mockImplementation(emulatePrisma(rows));

    const page1 = await call({ query: { limit: '2', offset: '0' } });
    expect(page1.body.total).toBe(5);
    expect(page1.body.matches.map((x: any) => x.name)).toEqual(['TwoShared', 'OneShared']);

    // Offset pages through the ranked result (not through unscored DB rows).
    const page2 = await call({ query: { limit: '2', offset: '2' } });
    expect(page2.body.total).toBe(5);
    expect(page2.body.matches).toHaveLength(2);
    expect(page2.body.matches.map((x: any) => x.name)).not.toContain('TwoShared');
    expect(page2.body.matches.map((x: any) => x.name)).not.toContain('OneShared');
  });

  it('(c) exclusions hold beyond the slice: existing-match partner and filter mismatch never surface', async () => {
    const rows: any[] = [];
    // Fillers carry smoking_status 'never' so they PASS the smoking=never
    // filter below (a profile with no smoking value does not match an
    // explicit filter — exact-match semantics in matchesRequestedFilters).
    for (let i = 0; i < 30; i++) rows.push(candidate(BigInt(100 + i), `Filler${i}`, [], { smoking_status: 'never' }));
    // Both of these would rank #1 on score, and both sit beyond the slice
    // for limit=2 (old slice = 10). Neither may appear.
    rows.push(candidate(600n, 'AlreadyMatched', ['hiking', 'music']));
    rows.push(candidate(601n, 'FilterMismatch', ['hiking', 'music'], { smoking_status: 'daily' }));
    m.usersFindMany.mockImplementation(emulatePrisma(rows));
    m.matchesFindMany.mockResolvedValue([{ user1_id: 42n, user2_id: 600n }]);

    const res = await call({ query: { limit: '2', smoking: 'never' } });
    const ids = res.body.matches.map((x: any) => x.id);
    expect(ids).not.toContain(600);
    expect(ids).not.toContain(601);
    // 32 candidates − 1 existing-match exclusion − 1 filter exclusion.
    expect(res.body.total).toBe(30);
  });
});
