import request from 'supertest';
import { jest, describe, it, expect, beforeEach, afterAll } from '@jest/globals';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';

// ============================================================================
// Ages rulings — Robert, Dec 18, 2026 ("1c 2c 3a" + venue exclusion (a)):
//
//   1c HARD GATE — an account with no date of birth on file can use
//      nothing beyond the DOB form (and auth/session plumbing) until it
//      provides a DOB that passes the 18+ check. Enforced at the API
//      layer by src/middleware/dob-gate.ts (403 `dob_required`), with the
//      set-once submission at POST /api/profile/date-of-birth (also
//      /api/users/date-of-birth).
//   2c IMMUTABILITY — once set, a DOB cannot be changed through any
//      profile write path (409 + a pointer to support); the same date is
//      a no-op so whole-form saves keep working; set-when-null is
//      validated (parseable + 18+) and allowed exactly once.
//   3a EVERY CREATION PATH GATED — wallet auto-provisioning and federated
//      verify create DOB-less accounts; this suite proves their freshly
//      minted JWTs unlock only the gate's exempt routes. (Email
//      registration collects DOB up front — RegistrationAgeGate.test.ts.
//      Venue accounts are excluded by Robert's ruling (a).)
//
// The mock Prisma below is a small STATEFUL in-memory store (the
// RegistrationAgeGate suite's static mocks cannot express "submit DOB,
// then the gate opens"), implementing just the surface these flows use.
// ============================================================================

(BigInt.prototype as any).toJSON = function () { return Number(this); };

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'ages-rulings-test-secret';
const SECRET = process.env.JWT_SECRET;

// ─── Stateful in-memory store ───────────────────────────────────────────────

interface Store {
	users: Map<bigint, any>;
	profiles: Map<bigint, any>; // keyed by user_id
	nonces: Map<string, Date>; // nonce_hash -> expires_at
}
const store: Store = { users: new Map(), profiles: new Map(), nonces: new Map() };
let nextUserId = 1000n;
let nextProfileId = 5000n;

function attachProfile(user: any, include: any): any {
	if (!user) return null;
	if (include?.user_profiles) {
		return { ...user, user_profiles: store.profiles.get(user.id) ?? null };
	}
	return user;
}

function applyUpdate(row: any, data: any): any {
	for (const [key, val] of Object.entries(data || {})) {
		if (val && typeof val === 'object' && 'increment' in (val as any)) {
			row[key] = (row[key] ?? 0) + (val as any).increment;
		} else {
			row[key] = val;
		}
	}
	return row;
}

const usersMock = {
	findUnique: jest.fn(async (args: any) => {
		const where = args?.where || {};
		let user: any = null;
		if (where.id !== undefined) user = store.users.get(BigInt(where.id)) ?? null;
		else if (where.email) user = [...store.users.values()].find((u) => u.email === where.email) ?? null;
		return attachProfile(user ? { ...user } : null, args?.include);
	}),
	findFirst: jest.fn(async (args: any) => {
		const where = args?.where || {};
		let user: any = null;
		if (where.wallet_address) user = [...store.users.values()].find((u) => u.wallet_address === where.wallet_address) ?? null;
		else if (where.email) {
			user = [...store.users.values()].find(
				(u) => u.email === where.email && (where.id?.not === undefined ? u.id !== BigInt(where.id.not) : true),
			) ?? null;
		}
		return attachProfile(user ? { ...user } : null, args?.include);
	}),
	create: jest.fn(async (args: any) => {
		const data = { ...args.data };
		const nestedProfile = data.user_profiles?.create;
		delete data.user_profiles;
		const id = nextUserId++;
		const user: any = {
			token_balance: 0,
			token_valid_after: null,
			onboarding_completed_at: null,
			created_at: new Date(),
			updated_at: new Date(),
			...data,
			id,
		};
		store.users.set(id, user);
		if (nestedProfile) {
			const profile: any = {
				id: nextProfileId++,
				date_of_birth: null,
				birthdate: null,
				created_at: new Date(),
				updated_at: new Date(),
				...nestedProfile,
				user_id: id,
			};
			store.profiles.set(id, profile);
		}
		return attachProfile({ ...user }, args?.include);
	}),
	update: jest.fn(async (args: any) => {
		const user = store.users.get(BigInt(args.where.id));
		if (!user) throw new Error('Record to update not found');
		return { ...applyUpdate(user, args.data) };
	}),
	delete: jest.fn(async (args: any) => {
		const user = store.users.get(BigInt(args.where.id));
		if (!user) throw new Error('Record to delete not found');
		store.users.delete(user.id);
		return { ...user };
	}),
	count: jest.fn(async () => 0),
};

const profilesMock = {
	findFirst: jest.fn(async (args: any) => {
		const p = store.profiles.get(BigInt(args.where.user_id));
		return p ? { ...p } : null;
	}),
	findUnique: jest.fn(async (args: any) => {
		if (args?.where?.user_id !== undefined) {
			const p = store.profiles.get(BigInt(args.where.user_id));
			return p ? { ...p } : null;
		}
		if (args?.where?.id !== undefined) {
			const p = [...store.profiles.values()].find((x) => x.id === BigInt(args.where.id));
			return p ? { ...p } : null;
		}
		return null;
	}),
	create: jest.fn(async (args: any) => {
		const profile: any = {
			id: nextProfileId++,
			date_of_birth: null,
			birthdate: null,
			created_at: new Date(),
			updated_at: new Date(),
			...args.data,
		};
		store.profiles.set(BigInt(args.data.user_id), profile);
		return { ...profile };
	}),
	update: jest.fn(async (args: any) => {
		const p = [...store.profiles.values()].find((x) => x.id === BigInt(args.where.id));
		if (!p) throw new Error('Record to update not found');
		return { ...applyUpdate(p, args.data) };
	}),
	deleteMany: jest.fn(async (args: any) => {
		const uid = args?.where?.user_id !== undefined ? BigInt(args.where.user_id) : null;
		if (uid !== null && store.profiles.delete(uid)) return { count: 1 };
		return { count: 0 };
	}),
};

const noncesMock = {
	create: jest.fn(async (args: any) => {
		store.nonces.set(args.data.nonce_hash, args.data.expires_at);
		return { ...args.data };
	}),
	deleteMany: jest.fn(async (args: any) => {
		const where = args?.where || {};
		if (where.nonce_hash) {
			const exp = store.nonces.get(where.nonce_hash);
			if (exp && exp.getTime() > Date.now()) {
				store.nonces.delete(where.nonce_hash);
				return { count: 1 };
			}
			return { count: 0 };
		}
		return { count: 0 };
	}),
};

const mockPrisma: any = new Proxy({}, {
	get: (_t, prop) => {
		if (prop === 'users') return usersMock;
		if (prop === 'user_profiles') return profilesMock;
		if (prop === 'wallet_login_nonces') return noncesMock;
		if (prop === '$transaction') return jest.fn(async (ops: any[]) => Promise.all(ops));
		return new Proxy({}, { get: () => jest.fn(async () => null) });
	},
});

/* eslint-disable @typescript-eslint/no-unused-vars */
// Mock factories must declare EVERY named export of the module they replace.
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
jest.unstable_mockModule('../src/services/AutonomousDecisionEngine.js', () => ({
	AutonomousDecisionEngine: {
		evaluateAction: jest.fn(async () => ({ decision: 'Allow' })),
	},
	ProposedAction: {},
}));
jest.unstable_mockModule('../src/services/AutonomousService.js', () => ({
	AutonomousService: {
		logAction: jest.fn(async () => undefined),
		isAdjustmentEnabled: jest.fn(async () => true),
	},
}));
jest.unstable_mockModule('../src/lib/email.js', () => ({
	sendVerificationEmail: jest.fn(async () => undefined),
	sendPasswordResetEmail: jest.fn(async () => undefined),
	sendNotificationEmail: jest.fn(async () => undefined),
}));
jest.unstable_mockModule('../src/lib/verification-store.js', () => ({
	createVerificationToken: jest.fn(async () => 'test-verification-token'),
	consumeVerificationToken: jest.fn(async () => null),
	hasVerificationToken: jest.fn(async () => false),
}));

const { default: app } = await import('../src/index.js');
const { federatedChallenges, federatedHttp } = await import('../src/routes/auth.js');

afterAll(() => {
	(app as any).close?.();
});

beforeEach(() => {
	store.users.clear();
	store.profiles.clear();
	store.nonces.clear();
});

// ─── Helpers ────────────────────────────────────────────────────────────────

function seedUser(dob: string | null): any {
	const id = nextUserId++;
	const user: any = {
		id,
		name: 'Seed User',
		email: `seed-${id}@example.com`,
		password: 'not-a-real-hash',
		role: 'user',
		tier: 'free',
		referral_code: 'SEED42',
		token_balance: 0,
		token_valid_after: null,
		onboarding_completed_at: null,
		created_at: new Date(),
		updated_at: new Date(),
	};
	store.users.set(id, user);
	const dobDate = dob ? new Date(`${dob}T00:00:00.000Z`) : null;
	store.profiles.set(id, {
		id: nextProfileId++,
		user_id: id,
		display_name: 'Seed User',
		date_of_birth: dobDate,
		birthdate: dobDate,
		created_at: new Date(),
		updated_at: new Date(),
	});
	return user;
}

function tokenFor(user: any): string {
	return jwt.sign({ id: Number(user.id), email: user.email, role: user.role }, SECRET, { expiresIn: '1h' });
}

const DELETE_PASSWORD = 'correct-horse-battery';

function seedDeletableUser(dob: string | null): any {
	const user = seedUser(dob);
	user.password = bcrypt.hashSync(DELETE_PASSWORD, 10);
	return user;
}

const ADULT_DOB = '1990-06-15';
const OTHER_DOB = '1991-01-01';
const UNDERAGE_DOB = '2012-06-15';

// ─── Ruling 1c: the hard gate ───────────────────────────────────────────────

describe('Ruling 1c — hard gate for accounts with no DOB on file', () => {
	it('answers 403 dob_required on an app endpoint for a DOB-less account', async () => {
		const user = seedUser(null);
		const res = await request(app)
			.get('/api/profile')
			.set('Authorization', `Bearer ${tokenFor(user)}`);
		expect(res.status).toBe(403);
		expect(res.body.error).toBe('dob_required');
	});

	it('keeps the exempt cure paths reachable while gated (onboarding status)', async () => {
		const user = seedUser(null);
		const res = await request(app)
			.get('/api/onboarding/status')
			.set('Authorization', `Bearer ${tokenFor(user)}`);
		expect(res.status).toBe(200);
		expect(res.body.profile?.has_dob).toBe(false);
	});

	it('keeps logout reachable while gated (auth is exempt)', async () => {
		const user = seedUser(null);
		const res = await request(app)
			.post('/api/auth/logout')
			.set('Authorization', `Bearer ${tokenFor(user)}`);
		expect(res.status).toBe(200);
	});

	it('adult DOB submitted at the gate is stored and opens the gate', async () => {
		const user = seedUser(null);
		const token = tokenFor(user);
		const submit = await request(app)
			.post('/api/profile/date-of-birth')
			.set('Authorization', `Bearer ${token}`)
			.send({ date_of_birth: ADULT_DOB });
		expect(submit.status).toBe(200);
		expect(submit.body.date_of_birth).toBe(ADULT_DOB);
		const stored = store.profiles.get(user.id);
		expect(stored.date_of_birth.toISOString().split('T')[0]).toBe(ADULT_DOB);
		expect(stored.birthdate.toISOString().split('T')[0]).toBe(ADULT_DOB);

		const after = await request(app)
			.get('/api/profile')
			.set('Authorization', `Bearer ${token}`);
		expect(after.status).not.toBe(403);
		expect(after.body?.error).not.toBe('dob_required');
	});

	it('the /api/users spelling of the submission endpoint works too', async () => {
		const user = seedUser(null);
		const res = await request(app)
			.post('/api/users/date-of-birth')
			.set('Authorization', `Bearer ${tokenFor(user)}`)
			.send({ date_of_birth: ADULT_DOB });
		expect(res.status).toBe(200);
		expect(store.profiles.get(user.id).date_of_birth).toBeInstanceOf(Date);
	});

	it('under-18 DOB at the gate is refused; DOB stays null and the gate stays shut', async () => {
		const user = seedUser(null);
		const token = tokenFor(user);
		const submit = await request(app)
			.post('/api/profile/date-of-birth')
			.set('Authorization', `Bearer ${token}`)
			.send({ date_of_birth: UNDERAGE_DOB });
		expect(submit.status).toBe(400);
		expect(JSON.stringify(submit.body)).toMatch(/18 or older/);
		expect(store.profiles.get(user.id).date_of_birth).toBeNull();

		const after = await request(app)
			.get('/api/profile')
			.set('Authorization', `Bearer ${token}`);
		expect(after.status).toBe(403);
		expect(after.body.error).toBe('dob_required');
	});

	it('a DOB-holding account is unaffected by the gate', async () => {
		const user = seedUser(ADULT_DOB);
		const res = await request(app)
			.get('/api/profile')
			.set('Authorization', `Bearer ${tokenFor(user)}`);
		expect(res.status).toBe(200);
		expect(res.body?.error).not.toBe('dob_required');
	});

	it('anonymous requests pass through to route auth (401, not the gate)', async () => {
		const res = await request(app).get('/api/profile');
		expect(res.status).toBe(401);
		expect(res.body?.error).not.toBe('dob_required');
	});
});

// ─── Ruling 2c: immutability ────────────────────────────────────────────────

describe('Ruling 2c — date of birth is immutable once set', () => {
	it('PUT /api/profile changing the DOB is rejected 409 with the support pointer; stored value unchanged', async () => {
		const user = seedUser(ADULT_DOB);
		const res = await request(app)
			.put('/api/profile')
			.set('Authorization', `Bearer ${tokenFor(user)}`)
			.send({ date_of_birth: OTHER_DOB, bio: 'new bio' });
		expect(res.status).toBe(409);
		expect(JSON.stringify(res.body)).toMatch(/contact support/);
		expect(store.profiles.get(user.id).date_of_birth.toISOString().split('T')[0]).toBe(ADULT_DOB);
	});

	it('POST /api/profile changing the DOB is rejected the same way', async () => {
		const user = seedUser(ADULT_DOB);
		const res = await request(app)
			.post('/api/profile')
			.set('Authorization', `Bearer ${tokenFor(user)}`)
			.send({ date_of_birth: OTHER_DOB });
		expect(res.status).toBe(409);
		expect(JSON.stringify(res.body)).toMatch(/contact support/);
		expect(store.profiles.get(user.id).date_of_birth.toISOString().split('T')[0]).toBe(ADULT_DOB);
	});

	it('PUT /api/user/profile (the other editor path) rejects a DOB change too', async () => {
		const user = seedUser(ADULT_DOB);
		const res = await request(app)
			.put('/api/user/profile')
			.set('Authorization', `Bearer ${tokenFor(user)}`)
			.send({ date_of_birth: OTHER_DOB });
		expect(res.status).toBe(409);
		expect(JSON.stringify(res.body)).toMatch(/contact support/);
		expect(store.profiles.get(user.id).date_of_birth.toISOString().split('T')[0]).toBe(ADULT_DOB);
	});

	it('POST /api/onboarding/complete cannot change a set DOB either', async () => {
		const user = seedUser(ADULT_DOB);
		const res = await request(app)
			.post('/api/onboarding/complete')
			.set('Authorization', `Bearer ${tokenFor(user)}`)
			.send({ date_of_birth: OTHER_DOB, gender: 'other' });
		expect(res.status).toBe(409);
		expect(JSON.stringify(res.body)).toMatch(/contact support/);
		expect(store.profiles.get(user.id).date_of_birth.toISOString().split('T')[0]).toBe(ADULT_DOB);
	});

	it('re-submitting the SAME date is a no-op success (whole-form saves keep working)', async () => {
		const user = seedUser(ADULT_DOB);
		const res = await request(app)
			.put('/api/profile')
			.set('Authorization', `Bearer ${tokenFor(user)}`)
			.send({ date_of_birth: ADULT_DOB, bio: 'updated bio' });
		expect(res.status).toBe(200);
		expect(store.profiles.get(user.id).date_of_birth.toISOString().split('T')[0]).toBe(ADULT_DOB);
	});

	it('the gate endpoint itself refuses a second, different DOB (set exactly once)', async () => {
		const user = seedUser(null);
		const token = tokenFor(user);
		const first = await request(app)
			.post('/api/profile/date-of-birth')
			.set('Authorization', `Bearer ${token}`)
			.send({ date_of_birth: ADULT_DOB });
		expect(first.status).toBe(200);

		const second = await request(app)
			.post('/api/profile/date-of-birth')
			.set('Authorization', `Bearer ${token}`)
			.send({ date_of_birth: OTHER_DOB });
		expect(second.status).toBe(409);
		expect(JSON.stringify(second.body)).toMatch(/contact support/);
		expect(store.profiles.get(user.id).date_of_birth.toISOString().split('T')[0]).toBe(ADULT_DOB);
	});
});

// ─── Ruling 3a: every creation path lands in the gate ───────────────────────

const B58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58Encode(buf: Buffer): string {
	const digits: number[] = [0];
	for (const byte of buf) {
		let carry = byte;
		for (let i = 0; i < digits.length; i++) {
			carry += (digits[i] as number) << 8;
			digits[i] = carry % 58;
			carry = Math.floor(carry / 58);
		}
		while (carry > 0) {
			digits.push(carry % 58);
			carry = Math.floor(carry / 58);
		}
	}
	let out = '';
	for (const byte of buf) {
		if (byte === 0) out += '1';
		else break;
	}
	return out + digits.reverse().map((d) => B58_ALPHABET[d]).join('');
}

describe('Ruling 3a — wallet auto-provisioning lands in the gate', () => {
	it('a wallet login creates a DOB-less account whose token is gated until the gate clears it', async () => {
		const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
		const spki = publicKey.export({ format: 'der', type: 'spki' }) as Buffer;
		const rawPub = spki.subarray(spki.length - 32);
		const address = base58Encode(rawPub);

		const nonceRes = await request(app).get('/api/auth/wallet-nonce');
		expect(nonceRes.status).toBe(200);
		const nonce = nonceRes.body.nonce as string;

		const message = [
			'Sign this message to login to fwber.',
			'',
			`Wallet: ${address}`,
			`Timestamp: ${Date.now()}`,
			`Nonce: ${nonce}`,
		].join('\n');
		const signature = base58Encode(crypto.sign(null, Buffer.from(message, 'utf8'), privateKey));

		const login = await request(app)
			.post('/api/auth/login-wallet')
			.send({ wallet_address: address, signature, message });
		expect(login.status).toBe(200);
		const token = login.body.access_token as string;
		expect(token).toBeTruthy();

		// The account exists with NO date of birth…
		const created = [...store.users.values()].find((u) => u.wallet_address === address);
		expect(created).toBeTruthy();
		expect(store.profiles.get(created.id)?.date_of_birth ?? null).toBeNull();

		// …and its fresh JWT is held by the gate on app endpoints…
		const gated = await request(app)
			.get('/api/profile')
			.set('Authorization', `Bearer ${token}`);
		expect(gated.status).toBe(403);
		expect(gated.body.error).toBe('dob_required');

		// …until an adult DOB is submitted at the gate.
		const submit = await request(app)
			.post('/api/profile/date-of-birth')
			.set('Authorization', `Bearer ${token}`)
			.send({ date_of_birth: ADULT_DOB });
		expect(submit.status).toBe(200);
		const open = await request(app)
			.get('/api/profile')
			.set('Authorization', `Bearer ${token}`);
		expect(open.body?.error).not.toBe('dob_required');
	});
});

// ─── Deletion exemption — Robert, Dec 20, 2026 ──────────────────────────────
//
// "Exempt account deletion from the DOB gate — a member can always delete
// their account." A DOB-less (gated) account — including one whose only
// DOB submission was refused as under-18 — can still leave. The carve-out
// is from the gate ONLY: the route's own authentication and password
// confirmation apply in full, and every other route stays gated.

describe('Deletion exemption — a member can always delete their account (Dec 20, 2026)', () => {
	it('a gated token reaches the deletion route — the route, not the gate, answers (422 without a password)', async () => {
		const user = seedDeletableUser(null);
		const res = await request(app)
			.post('/api/profile/delete')
			.set('Authorization', `Bearer ${tokenFor(user)}`)
			.send({});
		expect(res.status).toBe(422);
		expect(res.body?.error).not.toBe('dob_required');
		expect(JSON.stringify(res.body)).toMatch(/Password is required/);
		expect(store.users.has(user.id)).toBe(true);
	});

	it('the route\u2019s own password check still governs: a wrong password deletes nothing', async () => {
		const user = seedDeletableUser(null);
		const res = await request(app)
			.post('/api/profile/delete')
			.set('Authorization', `Bearer ${tokenFor(user)}`)
			.send({ password: 'not-the-password' });
		expect(res.status).toBe(422);
		expect(JSON.stringify(res.body)).toMatch(/Incorrect password/);
		expect(store.users.has(user.id)).toBe(true);
	});

	it('a gated member deletes end-to-end with the correct password; the account is gone', async () => {
		const user = seedDeletableUser(null);
		const token = tokenFor(user);
		const res = await request(app)
			.post('/api/profile/delete')
			.set('Authorization', `Bearer ${token}`)
			.send({ password: DELETE_PASSWORD });
		expect(res.status).toBe(200);
		expect(JSON.stringify(res.body)).toMatch(/Account deleted successfully/);
		expect(store.users.has(user.id)).toBe(false);
		expect(store.profiles.has(user.id)).toBe(false);

		// The dead account's token no longer resolves to a user anywhere:
		// the gate passes it through (no user row) and route auth answers.
		const after = await request(app)
			.get('/api/profile')
			.set('Authorization', `Bearer ${token}`);
		expect(after.body?.error).not.toBe('dob_required');
	});

	it('an account refused at the gate as under-18 can also delete', async () => {
		const user = seedDeletableUser(null);
		const token = tokenFor(user);
		const refused = await request(app)
			.post('/api/profile/date-of-birth')
			.set('Authorization', `Bearer ${token}`)
			.send({ date_of_birth: UNDERAGE_DOB });
		expect(refused.status).toBe(400);
		expect(store.profiles.get(user.id).date_of_birth).toBeNull();

		const res = await request(app)
			.post('/api/profile/delete')
			.set('Authorization', `Bearer ${token}`)
			.send({ password: DELETE_PASSWORD });
		expect(res.status).toBe(200);
		expect(store.users.has(user.id)).toBe(false);
	});

	it('the /api/users spelling of the deletion route is exempt too', async () => {
		const user = seedDeletableUser(null);
		const res = await request(app)
			.post('/api/users/delete')
			.set('Authorization', `Bearer ${tokenFor(user)}`)
			.send({ password: DELETE_PASSWORD });
		expect(res.status).toBe(200);
		expect(store.users.has(user.id)).toBe(false);
	});

	it('the gate is otherwise intact: the same gated token still gets 403 dob_required on a non-exempt route', async () => {
		const user = seedDeletableUser(null);
		const res = await request(app)
			.get('/api/profile')
			.set('Authorization', `Bearer ${tokenFor(user)}`);
		expect(res.status).toBe(403);
		expect(res.body.error).toBe('dob_required');
	});

	it('a DOB-holding member deletes exactly as before (no behavior change)', async () => {
		const user = seedDeletableUser(ADULT_DOB);
		const res = await request(app)
			.post('/api/profile/delete')
			.set('Authorization', `Bearer ${tokenFor(user)}`)
			.send({ password: DELETE_PASSWORD });
		expect(res.status).toBe(200);
		expect(store.users.has(user.id)).toBe(false);
	});
});

describe('Ruling 3a — federated verify lands in the gate', () => {
	it('a federated-verify account is created DOB-less and its token is gated', async () => {
		const actorUri = 'https://mastodon.example/users/alice';
		const challenge = 'fwber-verify-agesrulings';
		federatedChallenges.set(actorUri, {
			challenge,
			handle: 'alice@mastodon.example',
			expiresAt: Date.now() + 15 * 60 * 1000,
		});
		const originalGetJson = federatedHttp.getJson;
		(federatedHttp as any).getJson = async () => ({
			preferredUsername: 'alice',
			name: 'Alice Example',
			summary: `<p>hello — ${challenge}</p>`,
			attachment: [],
		});
		try {
			const verify = await request(app)
				.post('/api/auth/federated/verify')
				.send({ actor_uri: actorUri });
			expect(verify.status).toBe(200);
			const token = verify.body.access_token as string;
			expect(token).toBeTruthy();

			const created = [...store.users.values()].find((u) => u.email === 'alice@mastodon.example.fediverse.fwber.local');
			expect(created).toBeTruthy();
			expect(store.profiles.get(created.id)?.date_of_birth ?? null).toBeNull();

			const gated = await request(app)
				.get('/api/profile')
				.set('Authorization', `Bearer ${token}`);
			expect(gated.status).toBe(403);
			expect(gated.body.error).toBe('dob_required');
		} finally {
			(federatedHttp as any).getJson = originalGetJson;
			federatedChallenges.delete(actorUri);
		}
	});
});
