import request from 'supertest';
import jwt from 'jsonwebtoken';
import { jest, describe, it, expect, afterAll } from '@jest/globals';

// ============================================================================
// Regression test: bare-root auth gate for /api/safety and /api/payments.
//
// WHY: every route inside routes/safety.ts and the checkout route in
// routes/payments.ts is individually gated with `authenticate`, but neither
// router defined a root GET handler. A bare GET /api/safety or
// GET /api/payments therefore fell through the router into the /api
// catch-all in src/index.ts, which answers unknown GETs with `200 []` —
// while sibling routers that DO define a gated root (matches, wallet)
// answer anonymous callers 401. Anonymous probes could not distinguish
// these user-data routers from unmounted paths, and the two routers broke
// the API's otherwise-uniform "401 when anonymous" contract (flagged since
// Nov 2026; before-state captured Dec 15, 2026: anon GET both -> 200 []).
//
// The fix adds `router.get('/', authenticate, ...)` to both routers. These
// tests pin: anonymous -> 401 with the sibling error shape, invalid token
// -> 403, valid token -> 200 [] (the payload authenticated clients already
// received via the catch-all), and the Stripe webhook stays reachable
// without a user JWT (it is protected by Stripe signature verification).
// ============================================================================

(BigInt.prototype as any).toJSON = function () { return Number(this); };

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'api-root-gate-test-secret';

const fakeUser: any = {
	id: BigInt(42),
	token_valid_after: null,
	// Since Robert's ruling 1c (Dec 18, 2026), an authenticated account
	// with no date of birth on file is hard-gated (403 `dob_required`) by
	// src/middleware/dob-gate.ts before any route runs. The authenticated
	// user this suite models is an ordinary member, so the fixture carries
	// an adult DOB; the DOB gate's own behaviour is pinned by
	// tests/AgesRulings.test.ts.
	user_profiles: {
		date_of_birth: new Date('1990-06-15T00:00:00.000Z'),
		birthdate: new Date('1990-06-15T00:00:00.000Z'),
	},
};

// Prisma stub: generic no-op models like ApiCatchAll.test.ts, except
// users.findUnique, which must resolve a real user so `authenticate` can
// pass for the valid-token cases.
const mockPrisma: any = new Proxy({}, {
	get: (_t, prop) => {
		if (prop === 'users') {
			return { findUnique: jest.fn(async () => fakeUser) };
		}
		return new Proxy({}, { get: () => jest.fn(async () => null) });
	},
});

/* eslint-disable @typescript-eslint/no-unused-vars */
// Mock factories must declare EVERY named export of the module they replace
// (same note as ApiCatchAll.test.ts): ESM link-time checks require it.
jest.unstable_mockModule('../src/lib/prisma.js', () => ({
	default: mockPrisma,
	withConnectionPool: jest.fn((url: string | undefined) => url),
	serialize: jest.fn((obj: any) => obj),
	sanitizeUser: jest.fn((obj: any) => obj),
}));
jest.unstable_mockModule('../src/socket.js', () => ({
	getIO: jest.fn(() => null),
	setupSocketIO: jest.fn(),
	pushToUser: jest.fn(),
	pushMatchNotification: jest.fn(),
	pushNotification: jest.fn(),
}));
jest.unstable_mockModule('../src/services/MaintenanceService.js', () => ({
	isTransientDatabaseConnectivityError: jest.fn(() => false),
	MaintenanceService: { performMaintenance: jest.fn(async () => undefined) },
}));

const { default: app } = await import('../src/index.js');

afterAll(() => {
	(app as any).close?.();
});

const validToken = jwt.sign({ id: 42 }, 'api-root-gate-test-secret');

describe('bare-root auth gate — /api/safety and /api/payments', () => {
	it.each(['/api/safety', '/api/payments'])(
		'anonymous GET %s returns 401 with the sibling error shape',
		async (path) => {
			const res = await (request(app) as any).get(path);
			expect(res.status).toBe(401);
			expect(res.body).toEqual({ message: 'Authentication required' });
		},
	);

	it.each(['/api/safety', '/api/payments'])(
		'GET %s with an invalid token returns 403',
		async (path) => {
			const res = await (request(app) as any)
				.get(path)
				.set('Authorization', 'Bearer not-a-real-token');
			expect(res.status).toBe(403);
		},
	);

	it.each(['/api/safety', '/api/payments'])(
		'authenticated GET %s still succeeds with the historical [] payload',
		async (path) => {
			const res = await (request(app) as any)
				.get(path)
				.set('Authorization', `Bearer ${validToken}`);
			expect(res.status).toBe(200);
			expect(res.body).toEqual([]);
		},
	);

	it('control: anonymous GET /api/matches still returns 401 (sibling unchanged)', async () => {
		const res = await (request(app) as any).get('/api/matches');
		expect(res.status).toBe(401);
	});

	it('subroute sanity: anonymous GET /api/safety/contacts still returns 401', async () => {
		const res = await (request(app) as any).get('/api/safety/contacts');
		expect(res.status).toBe(401);
	});

	it('Stripe webhook stays public: anonymous POST /api/payments/webhook is NOT auth-gated', async () => {
		const res = await (request(app) as any)
			.post('/api/payments/webhook')
			.send({});
		// 401/403 would mean the user-JWT gate swallowed the webhook. Any
		// other status (500 here: Stripe is unconfigured in the test env)
		// proves the request reached the webhook handler itself.
		expect([401, 403]).not.toContain(res.status);
	});
});
