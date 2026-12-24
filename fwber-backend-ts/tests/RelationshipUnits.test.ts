/**
 * Relationship Units — Multi-party Stage 1 (design of record:
 * mining/multi-party-design-2026-12-23/report.md §3.2–§3.4).
 *
 * Pins the consent architecture, not just the happy path:
 *  - I1: a unit is active ⟺ ≥2 standing members, each with a LIVE
 *    membership consent at the CURRENT consent_version. Consent recorded
 *    at v1 never activates a unit whose terms moved to v2.
 *  - Unanimity: an invitation resolves only when the invitee accepts AND
 *    every standing member accepts; one holdout blocks it.
 *  - Decline = delete: the invitation, its decisions, and the invitee's
 *    invited-state row are removed; no trace is visible to either side
 *    and NO notification is written (Pillar 5).
 *  - I2/I3: pause/unpause/withdraw act only on the caller's own row;
 *    nobody can pause, unpause, or remove another member.
 *  - I4: a 2-member unit that loses a member is DISSOLVED; a ≥3 unit
 *    enters DISSOLVING and re-forms only on unanimous fresh reformation
 *    consent at a new version — never silently.
 *  - Formation state is invisible outside the unit (non-members get 404).
 *  - Boundaries resolve most-restrictive: hard_limits union, numeric
 *    caps min, boolean allows AND, string lists intersect — computed.
 *  - DOB gate: /api/units is NOT exempt; a DOB-less account gets
 *    403 dob_required from the real gate + router stack.
 *
 * MOCKS: Prisma is a small STATEFUL in-memory store (the AgesRulings
 * pattern) implementing just the surface the unit service + gate + auth
 * use. No MySQL needed.
 */

import request from 'supertest';
import { jest, describe, it, expect, beforeEach, beforeAll, afterAll } from '@jest/globals';
import jwt from 'jsonwebtoken';

(BigInt.prototype as any).toJSON = function () {
	return Number(this);
};

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = '<MASKED_SECRET_001>';
process.env.DATABASE_URL = 'mysql://user:pass@localhost:3306/fwber_test';
const SECRET = process.env.JWT_SECRET;

// ─── Stateful in-memory store ───────────────────────────────────────────────

function eq(a: any, b: any): boolean {
	if (a === null || a === undefined || b === null || b === undefined) return a === b;
	if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
	if (typeof a === 'bigint' || typeof b === 'bigint') return String(a) === String(b);
	return a === b;
}

function matchesWhere(row: any, where: any): boolean {
	if (!where) return true;
	for (const [key, cond] of Object.entries(where)) {
		if (key === 'OR') {
			if (!(cond as any[]).some((w) => matchesWhere(row, w))) return false;
			continue;
		}
		if (key === 'AND') {
			if (!(cond as any[]).every((w) => matchesWhere(row, w))) return false;
			continue;
		}
		// Compound-unique key (e.g. invitation_id_member_user_id): the value
		// is itself a set of column equalities.
		if (
			!(key in row) &&
			cond &&
			typeof cond === 'object' &&
			!(cond instanceof Date) &&
			!Array.isArray(cond) &&
			!('in' in (cond as any)) &&
			!('not' in (cond as any))
		) {
			if (!matchesWhere(row, cond)) return false;
			continue;
		}
		const val = row[key];
		if (cond && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond)) {
			if ('in' in (cond as any)) {
				if (!(cond as any).in.some((v: any) => eq(v, val))) return false;
				continue;
			}
			if ('not' in (cond as any)) {
				if (eq((cond as any).not, val)) return false;
				continue;
			}
			continue;
		}
		if (!eq(cond, val)) return false;
	}
	return true;
}

function applyData(row: any, data: any) {
	for (const [key, val] of Object.entries(data || {})) {
		if (val === undefined) continue;
		if (val && typeof val === 'object' && 'increment' in (val as any)) {
			row[key] = (row[key] ?? 0) + (val as any).increment;
		} else if (val && typeof val === 'object' && 'decrement' in (val as any)) {
			row[key] = (row[key] ?? 0) - (val as any).decrement;
		} else {
			row[key] = val;
		}
	}
	return row;
}

const TABLE_DEFAULTS: Record<string, any> = {
	relationship_units: { display_name: null, bio: null, avatar_photo_id: null, dissolved_at: null, dissolve_reason: null },
	relationship_unit_members: { joined_at: null, paused_at: null, left_at: null, consent_record_id: null },
	relationship_unit_invitations: { expires_at: null, resolved_at: null },
	relationship_unit_consents: { revoked_at: null, ip_address: null, user_agent: null },
};

interface Store {
	tables: Record<string, any[]>;
	nextIds: Record<string, bigint>;
}
const store: Store = { tables: {}, nextIds: {} };

function project(row: any, select: any, include: any, table: string): any {
	if (!row) return null;
	let out: any = { ...row };
	if (select) {
		out = {};
		for (const [key, spec] of Object.entries(select)) {
			if (spec === true) {
				out[key] = row[key];
			} else if (spec && typeof spec === 'object' && 'select' in (spec as any)) {
				const sub = row[key];
				out[key] = Array.isArray(sub)
					? sub.map((s: any) => project(s, (spec as any).select, undefined, key))
					: project(sub, (spec as any).select, undefined, key);
			}
		}
	}
	if (include) {
		for (const [rel, spec] of Object.entries(include)) {
			const relSelect = spec && typeof spec === 'object' ? (spec as any).select : undefined;
			out[rel] = attachRelation(table, row, rel, relSelect);
		}
	}
	return out;
}

function attachRelation(table: string, row: any, rel: string, select: any): any {
	// Some relations ride directly on the row in this store (user_profiles).
	if (rel in row) {
		const sub = row[rel];
		if (!select) return sub;
		return Array.isArray(sub)
			? sub.map((s: any) => project(s, select, undefined, rel))
			: project(sub, select, undefined, rel);
	}
	const users = store.tables.users || [];
	const findUser = (id: any) => {
		const u = users.find((x: any) => eq(x.id, id));
		return u ? project(u, select, undefined, 'users') : null;
	};
	if (table === 'relationship_unit_members' && rel === 'users') return findUser(row.user_id);
	if (table === 'relationship_unit_invitations') {
		if (rel === 'decisions') {
			return (store.tables.relationship_unit_invitation_decisions || [])
				.filter((d: any) => eq(d.invitation_id, row.id))
				.map((d: any) => project(d, select, undefined, 'relationship_unit_invitation_decisions'));
		}
		if (rel === 'unit') {
			const u = (store.tables.relationship_units || []).find((x: any) => eq(x.id, row.unit_id));
			return u ? project(u, select, undefined, 'relationship_units') : null;
		}
		if (rel === 'invitee') return findUser(row.invitee_user_id);
		if (rel === 'invited_by') return findUser(row.invited_by_user_id);
	}
	return null;
}

function makeTable(name: string) {
	const rows = () => store.tables[name];
	return {
		async create({ data, include, select }: any) {
			const id = store.nextIds[name]++;
			const row = {
				...(TABLE_DEFAULTS[name] || {}),
				id,
				created_at: new Date(),
				updated_at: new Date(),
				attested_at: new Date(),
				decided_at: new Date(),
				...data,
			};
			rows().push(row);
			return project(row, select, include, name);
		},
		async findUnique({ where, include, select }: any) {
			const row = rows().find((r: any) => matchesWhere(r, where));
			return row ? project(row, select, include, name) : null;
		},
		async findFirst({ where, include, select }: any) {
			const row = rows().find((r: any) => matchesWhere(r, where));
			return row ? project(row, select, include, name) : null;
		},
		async findMany({ where, include, select, orderBy }: any) {
			let found = rows().filter((r: any) => matchesWhere(r, where));
			if (orderBy?.created_at === 'asc') {
				found = [...found].sort((a: any, b: any) => Number(a.id - b.id));
			}
			return found.map((r: any) => project(r, select, include, name));
		},
		async update({ where, data, include, select }: any) {
			const row = rows().find((r: any) => matchesWhere(r, where));
			if (!row) throw new Error('Record to update not found (P2025)');
			applyData(row, data);
			return project(row, select, include, name);
		},
		async updateMany({ where, data }: any) {
			const found = rows().filter((r: any) => matchesWhere(r, where));
			found.forEach((r: any) => applyData(r, data));
			return { count: found.length };
		},
		async upsert({ where, create, update, include, select }: any) {
			const row = rows().find((r: any) => matchesWhere(r, where));
			if (row) {
				applyData(row, update);
				return project(row, select, include, name);
			}
			return this.create({ data: create, include, select });
		},
		async delete({ where }: any) {
			const idx = rows().findIndex((r: any) => matchesWhere(r, where));
			if (idx < 0) throw new Error('Record to delete does not exist (P2025)');
			const [row] = rows().splice(idx, 1);
			return row;
		},
		async deleteMany({ where }: any) {
			const before = rows().length;
			store.tables[name] = rows().filter((r: any) => !matchesWhere(r, where));
			return { count: before - store.tables[name].length };
		},
		async count({ where }: any) {
			return rows().filter((r: any) => matchesWhere(r, where)).length;
		},
	};
}

const TABLE_NAMES = [
	'relationship_units',
	'relationship_unit_members',
	'relationship_unit_invitations',
	'relationship_unit_invitation_decisions',
	'relationship_unit_consents',
	'unit_member_boundaries',
];

const delegates: Record<string, any> = {};
for (const name of TABLE_NAMES) delegates[name] = makeTable(name);

delegates.users = {
	async findUnique({ where, include, select }: any) {
		const row = (store.tables.users || []).find((r: any) => matchesWhere(r, where));
		if (!row) return null;
		// user_profiles rides on the row in this store.
		return project(row, select, include, 'users');
	},
	async findMany({ where }: any) {
		return (store.tables.users || []).filter((r: any) => matchesWhere(r, where));
	},
};

delegates.notifications = {
	async create({ data }: any) {
		const row = { id: BigInt(store.tables.notifications.length + 1), ...data };
		store.tables.notifications.push(row);
		return row;
	},
	async findMany({ where }: any) {
		return (store.tables.notifications || []).filter((r: any) => matchesWhere(r, where));
	},
	async count({ where }: any) {
		return (store.tables.notifications || []).filter((r: any) => matchesWhere(r, where)).length;
	},
};

const genericDelegate = (explicit: any = {}) =>
	new Proxy(explicit, {
		get: (target: any, prop) => {
			if (prop in target) return target[prop];
			if (typeof prop !== 'string') return undefined;
			if (prop === 'count') return jest.fn(async () => 0);
			if (prop === 'findMany') return jest.fn(async () => []);
			if (prop === 'deleteMany' || prop === 'updateMany') return jest.fn(async () => ({ count: 0 }));
			return jest.fn(async () => null);
		},
	});

// Every explicit delegate gets the same fallback armor: the full-app
// import in the DOB block touches Prisma surfaces this suite does not
// model, and an unimplemented method must read as "empty", never crash.
for (const name of Object.keys(delegates)) {
	delegates[name] = genericDelegate(delegates[name]);
}

const mockPrisma: any = new Proxy(
	{},
	{
		get: (_t, prop) => {
			if (typeof prop !== 'string') return undefined;
			if (prop === 'then') return undefined;
			if (prop === '$transaction') {
				return jest.fn(async (arg: any) =>
					typeof arg === 'function' ? arg(mockPrisma) : Promise.all(arg),
				);
			}
			if (prop.startsWith('$')) return jest.fn(async () => undefined);
			if (delegates[prop]) return delegates[prop];
			return genericDelegate();
		},
	},
);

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
	AutonomousDecisionEngine: { evaluateAction: jest.fn(async () => ({ decision: 'Allow' })) },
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

const { relationshipUnitService, mergeBoundaries, UnitServiceError } = await import(
	'../src/services/RelationshipUnitService.js'
);
const { isDobGateExempt } = await import('../src/middleware/dob-gate.js');

// ─── Fixtures ───────────────────────────────────────────────────────────────

const A = 1n, B = 2n, C = 3n, D = 4n, E = 5n, F = 6n; // F = DOB-less
const CTX = { ip: '203.0.113.7', userAgent: 'jest' };

function seedUsers() {
	const mk = (id: bigint, name: string, dob: string | null) => ({
		id,
		name,
		email: `${name.toLowerCase()}@example.test`,
		password: 'hashed',
		token_valid_after: null,
		user_profiles: {
			user_id: id,
			display_name: name,
			avatar_url: null,
			date_of_birth: dob ? new Date(`${dob}T00:00:00Z`) : null,
		},
	});
	store.tables.users = [
		mk(A, 'Alice', '1990-01-01'),
		mk(B, 'Bob', '1992-02-02'),
		mk(C, 'Carol', '1988-03-03'),
		mk(D, 'Dan', '1995-04-04'),
		mk(E, 'Erin', '1991-05-05'),
		mk(F, 'Frank', null),
	];
}

function resetStore() {
	for (const name of TABLE_NAMES) {
		store.tables[name] = [];
		store.nextIds[name] = 1n;
	}
	store.tables.notifications = [];
	seedUsers();
}

beforeEach(() => {
	resetStore();
});

/** Drive a unit to ACTIVE for the given members: founder invites each, everyone accepts. */
async function formActiveUnit(founder: bigint, others: bigint[], unitType = 'couple') {
	const unit = await relationshipUnitService.createUnit(founder, { unit_type: unitType }, CTX);
	const unitId = BigInt(unit.id);
	for (const other of others) {
		const { invitation_id } = await relationshipUnitService.inviteMember(founder, unitId, other, CTX);
		// Invitee accepts first; then EVERY standing member must accept —
		// resolution waits for unanimity, not just the founder.
		await relationshipUnitService.respondToInvitation(other, BigInt(invitation_id), 'accept', {}, CTX);
		const now = await relationshipUnitService.getUnit(unitId, founder);
		const standing = now.members
			.filter((m: any) => ['active', 'paused'].includes(m.membership_state))
			.map((m: any) => BigInt(m.user_id));
		let res: any;
		for (const memberId of standing) {
			res = await relationshipUnitService.respondToInvitation(memberId, BigInt(invitation_id), 'accept', {}, CTX);
		}
		expect(res.resolved).toBe('accepted');
	}
	const dto = await relationshipUnitService.getUnit(unitId, founder);
	expect(dto.status).toBe('active');
	return dto;
}

// ─── mergeBoundaries (pure) ─────────────────────────────────────────────────

describe('mergeBoundaries — most-restrictive intersection', () => {
	it('unions hard_limits, mins numeric caps, ANDs boolean allows, intersects lists', () => {
		const merged = mergeBoundaries([
			{ hard_limits: ['no_smoking'], max_distance_km: 50, allow_overnight_guests: true, allowed_configurations: ['couples', 'singles'] },
			{ hard_limits: ['no_alcohol'], max_distance_km: 25, allow_overnight_guests: false, allowed_configurations: ['couples'] },
		]);
		expect(merged.hard_limits).toEqual(['no_alcohol', 'no_smoking']);
		expect(merged.max_distance_km).toBe(25);
		expect(merged.allow_overnight_guests).toBe(false);
		expect(merged.allowed_configurations).toEqual(['couples']);
	});

	it('drops a string value the members disagree on (unspecified beats wrong)', () => {
		const merged = mergeBoundaries([{ contact_preference: 'app_only' }, { contact_preference: 'any' }]);
		expect(merged.contact_preference).toBeUndefined();
	});

	it('treats an empty boundary set as no restriction beyond hard_limits', () => {
		expect(mergeBoundaries([{}, {}])).toEqual({ hard_limits: [] });
	});
});

// ─── Formation + unanimity + version pinning (I1) ───────────────────────────

describe('formation — consent core', () => {
	it('createUnit: forming, creator is founder+active, creation writes a v1 membership consent', async () => {
		const unit = await relationshipUnitService.createUnit(A, { unit_type: 'couple' }, CTX);
		expect(unit.status).toBe('forming');
		expect(unit.consent_version).toBe(1);
		expect(unit.members).toHaveLength(1);
		expect(unit.members[0]).toMatchObject({ user_id: 1, membership_state: 'active', role: 'founder', has_current_consent: true });
		const consents = store.tables.relationship_unit_consents;
		expect(consents).toHaveLength(1);
		expect(consents[0]).toMatchObject({ scope: 'membership', consent_version: 1, user_id: A, ip_address: CTX.ip });
	});

	it('rejects an unknown unit_type', async () => {
		await expect(relationshipUnitService.createUnit(A, { unit_type: 'harem' }, CTX)).rejects.toMatchObject({ status: 400 });
	});

	it('unanimity: invitee acceptance alone does NOT activate — the standing member must also accept', async () => {
		const unit = await relationshipUnitService.createUnit(A, {}, CTX);
		const unitId = BigInt(unit.id);
		const { invitation_id } = await relationshipUnitService.inviteMember(A, unitId, B, CTX);

		// The invite bumped the version: A's creation consent (v1) is stale at v2.
		const afterInvite = await relationshipUnitService.getUnit(unitId, A);
		expect(afterInvite.consent_version).toBe(2);
		expect(afterInvite.members.find((m: any) => m.user_id === 1)?.has_current_consent).toBe(false);
		expect(afterInvite.status).toBe('forming');

		const pending = await relationshipUnitService.respondToInvitation(B, BigInt(invitation_id), 'accept', {}, CTX);
		expect(pending.resolved).toBe('pending');
		const midState = await relationshipUnitService.getUnit(unitId, A);
		expect(midState.status).toBe('forming');
		expect(midState.members.find((m: any) => m.user_id === 2)?.membership_state).toBe('invited');

		const done = await relationshipUnitService.respondToInvitation(A, BigInt(invitation_id), 'accept', {}, CTX);
		expect(done.resolved).toBe('accepted');
		expect(done.unit.status).toBe('active');
		expect(done.unit.members.find((m: any) => m.user_id === 2)).toMatchObject({ membership_state: 'active', has_current_consent: true });
	});

	it('invite validation: self-invite 400, unknown account 400, duplicate member 409, non-member inviter 404', async () => {
		const unit = await relationshipUnitService.createUnit(A, {}, CTX);
		const unitId = BigInt(unit.id);
		await expect(relationshipUnitService.inviteMember(A, unitId, A, CTX)).rejects.toMatchObject({ status: 400 });
		await expect(relationshipUnitService.inviteMember(A, unitId, 999n, CTX)).rejects.toMatchObject({ status: 400 });
		await expect(relationshipUnitService.inviteMember(E, unitId, B, CTX)).rejects.toMatchObject({ status: 404 });
		await relationshipUnitService.inviteMember(A, unitId, B, CTX);
		await expect(relationshipUnitService.inviteMember(A, unitId, B, CTX)).rejects.toMatchObject({ status: 409 });
	});

	it('version pinning: loosening seeking bumps the version and stale consents stop counting until re-attested', async () => {
		const dto = await formActiveUnit(A, [B]);
		const unitId = BigInt(dto.id);
		expect(dto.consent_version).toBe(2);

		// Tightening (subset of seeks) is any-member, immediate, no bump.
		const tightened = await relationshipUnitService.updateSeekingConfig(A, unitId, { seeks: ['individuals'], configurations: [] }, CTX);
		expect(tightened.consent_version).toBe(2);
		expect(tightened.status).toBe('active');

		// Loosening back bumps to v3 — both members' v2 consents go stale.
		const loosened = await relationshipUnitService.updateSeekingConfig(A, unitId, { seeks: ['individuals', 'units'], configurations: [] }, CTX);
		expect(loosened.consent_version).toBe(3);
		expect(loosened.status).toBe('forming');
		expect(loosened.members.every((m: any) => !m.has_current_consent)).toBe(true);

		// One member re-attesting is not enough (unanimity at the version).
		const oneBack = await relationshipUnitService.attestConsent(B, unitId, 'membership', {}, CTX);
		expect(oneBack.status).toBe('forming');
		const bothBack = await relationshipUnitService.attestConsent(A, unitId, 'membership', {}, CTX);
		expect(bothBack.status).toBe('active');
	});
});

// ─── Decline = delete (Pillar 5) ────────────────────────────────────────────

describe('decline — no rejection state, ever', () => {
	it('invitee decline deletes the invitation, its decisions, and the invited row; nothing is notified', async () => {
		const unit = await relationshipUnitService.createUnit(A, {}, CTX);
		const unitId = BigInt(unit.id);
		const { invitation_id } = await relationshipUnitService.inviteMember(A, unitId, C, CTX);
		const notificationsBefore = store.tables.notifications.length;

		const res = await relationshipUnitService.respondToInvitation(C, BigInt(invitation_id), 'decline', {}, CTX);
		expect(res.resolved).toBe('declined');

		expect(store.tables.relationship_unit_invitations).toHaveLength(0);
		expect(store.tables.relationship_unit_invitation_decisions).toHaveLength(0);
		expect(
			store.tables.relationship_unit_members.filter((m: any) => m.user_id === C),
		).toHaveLength(0);
		// No trace on either side's lists.
		expect(await relationshipUnitService.listMyInvitations(A)).toHaveLength(0);
		expect(await relationshipUnitService.listMyInvitations(C)).toHaveLength(0);
		expect(await relationshipUnitService.listMyUnits(C)).toHaveLength(0);
		// The service itself never notifies on a decline.
		expect(store.tables.notifications.length).toBe(notificationsBefore);
	});

	it('a single member decline kills an invitation to an active unit', async () => {
		const dto = await formActiveUnit(A, [B]);
		const unitId = BigInt(dto.id);
		const { invitation_id } = await relationshipUnitService.inviteMember(A, unitId, C, CTX);
		await relationshipUnitService.respondToInvitation(C, BigInt(invitation_id), 'accept', {}, CTX);
		const res = await relationshipUnitService.respondToInvitation(B, BigInt(invitation_id), 'decline', {}, CTX);
		expect(res.resolved).toBe('declined');
		// The declined invitation is gone entirely. (B's own earlier
		// ACCEPTED invitation remains as history — only declines delete.)
		expect(
			store.tables.relationship_unit_invitations.filter((i: any) => i.invitee_user_id === C),
		).toHaveLength(0);
		expect(
			store.tables.relationship_unit_invitations.filter((i: any) => i.status === 'pending'),
		).toHaveLength(0);
		const after = await relationshipUnitService.getUnit(unitId, A);
		expect(after.members.find((m: any) => m.user_id === 3)).toBeUndefined();
		expect(after.pending_invitations).toHaveLength(0);
	});

	it('an outsider cannot respond to an invitation (404 — formation state does not leak)', async () => {
		const unit = await relationshipUnitService.createUnit(A, {}, CTX);
		const { invitation_id } = await relationshipUnitService.inviteMember(A, BigInt(unit.id), B, CTX);
		await expect(
			relationshipUnitService.respondToInvitation(E, BigInt(invitation_id), 'accept', {}, CTX),
		).rejects.toMatchObject({ status: 404 });
	});
});

// ─── Pause / unpause (I2, I3) ───────────────────────────────────────────────

describe('pause — self only, unit-effective', () => {
	it('a member pausing takes the unit to paused; only that member can unpause', async () => {
		const dto = await formActiveUnit(A, [B]);
		const unitId = BigInt(dto.id);

		const paused = await relationshipUnitService.pauseMember(B, unitId);
		expect(paused.status).toBe('paused');
		expect(paused.members.find((m: any) => m.user_id === 2)?.membership_state).toBe('paused');

		// A cannot unpause B: A's own row is not paused → 409, and B stays paused.
		await expect(relationshipUnitService.unpauseMember(A, unitId)).rejects.toMatchObject({ status: 409 });
		const still = await relationshipUnitService.getUnit(unitId, A);
		expect(still.status).toBe('paused');
		expect(still.members.find((m: any) => m.user_id === 2)?.membership_state).toBe('paused');

		const back = await relationshipUnitService.unpauseMember(B, unitId);
		expect(back.status).toBe('active');
	});

	it('pause hides the unit from outsiders and non-members cannot pause (404)', async () => {
		const dto = await formActiveUnit(A, [B]);
		const unitId = BigInt(dto.id);
		await relationshipUnitService.pauseMember(B, unitId);
		await expect(relationshipUnitService.getUnit(unitId, E)).rejects.toMatchObject({ status: 404 });
		await expect(relationshipUnitService.pauseMember(E, unitId)).rejects.toMatchObject({ status: 404 });
		await expect(relationshipUnitService.pauseMember(B, unitId)).rejects.toMatchObject({ status: 409 });
	});
});

// ─── Withdraw / dissolve / re-form (I3, I4) ─────────────────────────────────

describe('withdrawal — consent revocation is the only exit', () => {
	it('2-member unit: withdrawal revokes consent and DISSOLVES the unit, full stop', async () => {
		const dto = await formActiveUnit(A, [B]);
		const unitId = BigInt(dto.id);
		const after = await relationshipUnitService.withdrawMember(B, unitId, CTX);
		expect(after.status).toBe('dissolved');
		expect(after.dissolve_reason).toBe('member_withdrew');
		expect(after.dissolved_at).not.toBeNull();
		expect(after.members.find((m: any) => m.user_id === 2)?.membership_state).toBe('withdrawn');
		// B's membership consents are revoked, not deleted (audit trail).
		const bConsents = store.tables.relationship_unit_consents.filter((c: any) => c.user_id === B);
		expect(bConsents.length).toBeGreaterThan(0);
		expect(bConsents.every((c: any) => c.revoked_at !== null)).toBe(true);
		// The dissolved unit's record stays readable to its former members…
		await expect(relationshipUnitService.getUnit(unitId, A)).resolves.toBeTruthy();
		// …and invisible to everyone else.
		await expect(relationshipUnitService.getUnit(unitId, E)).rejects.toMatchObject({ status: 404 });
	});

	it('≥3 unit: withdrawal → dissolving; re-formation needs unanimous fresh consent at a new version', async () => {
		const dto = await formActiveUnit(A, [B, C], 'triad');
		const unitId = BigInt(dto.id);
		const versionBefore = dto.consent_version;

		const dissolving = await relationshipUnitService.withdrawMember(C, unitId, CTX);
		expect(dissolving.status).toBe('dissolving');
		expect(dissolving.consent_version).toBe(versionBefore + 1);

		// One remaining member re-forming is not enough.
		const partial = await relationshipUnitService.attestConsent(A, unitId, 'reformation', {}, CTX);
		expect(partial.status).toBe('dissolving');

		// The withdrawn member cannot re-form what they left.
		await expect(relationshipUnitService.attestConsent(C, unitId, 'reformation', {}, CTX)).rejects.toMatchObject({ status: 409 });

		const reformed = await relationshipUnitService.attestConsent(B, unitId, 'reformation', {}, CTX);
		expect(reformed.status).toBe('active');
		expect(reformed.members.find((m: any) => m.user_id === 3)?.membership_state).toBe('withdrawn');
		expect(
			reformed.members
				.filter((m: any) => ['active', 'paused'].includes(m.membership_state))
				.every((m: any) => m.has_current_consent),
		).toBe(true);
	});

	it('a second withdrawal while dissolving dissolves the unit', async () => {
		const dto = await formActiveUnit(A, [B, C], 'triad');
		const unitId = BigInt(dto.id);
		await relationshipUnitService.withdrawMember(C, unitId, CTX);
		const after = await relationshipUnitService.withdrawMember(B, unitId, CTX);
		expect(after.status).toBe('dissolved');
	});

	it('an invited (not yet joined) member withdrawing deletes the invitation — no trace', async () => {
		const unit = await relationshipUnitService.createUnit(A, {}, CTX);
		const unitId = BigInt(unit.id);
		await relationshipUnitService.inviteMember(A, unitId, B, CTX);
		await relationshipUnitService.withdrawMember(B, unitId, CTX);
		expect(store.tables.relationship_unit_invitations).toHaveLength(0);
		expect(store.tables.relationship_unit_members.filter((m: any) => m.user_id === B)).toHaveLength(0);
	});
});

// ─── Boundaries (service) ───────────────────────────────────────────────────

describe('boundaries — per-member rows, computed effective set', () => {
	it('per-unit row wins over the global default; effective set is most-restrictive', async () => {
		const dto = await formActiveUnit(A, [B]);
		const unitId = BigInt(dto.id);
		await relationshipUnitService.setBoundaries(A, {
			unit_id: null,
			boundaries: { hard_limits: ['no_smoking'], max_distance_km: 50 },
		});
		await relationshipUnitService.setBoundaries(B, {
			unit_id: Number(unitId),
			boundaries: { hard_limits: ['no_alcohol'], max_distance_km: 25 },
		});
		const result = await relationshipUnitService.getBoundaries(unitId, A);
		expect(result.effective.hard_limits).toEqual(['no_alcohol', 'no_smoking']);
		expect(result.effective.max_distance_km).toBe(25);
		expect(result.members.find((m: any) => m.user_id === 1)?.source).toBe('global');
		expect(result.members.find((m: any) => m.user_id === 2)?.source).toBe('unit');
	});

	it('boundaries are invisible to non-members (404)', async () => {
		const dto = await formActiveUnit(A, [B]);
		await expect(relationshipUnitService.getBoundaries(BigInt(dto.id), E)).rejects.toMatchObject({ status: 404 });
	});
});

// ─── DOB gate (HTTP, real stack) ────────────────────────────────────────────

describe('DOB gate — /api/units is not exempt', () => {
	it('the exempt list does not cover units paths', () => {
		expect(isDobGateExempt('/units')).toBe(false);
		expect(isDobGateExempt('/units/mine')).toBe(false);
		expect(isDobGateExempt('/units/invitations/mine')).toBe(false);
	});

	describe('over HTTP', () => {
		let app: any;
		beforeAll(async () => {
			({ default: app } = await import('../src/index.js'));
		});
		afterAll(() => {
			(app as any)?.close?.();
		});

		const tokenFor = (id: bigint) =>
			jwt.sign({ id: Number(id) }, SECRET, { expiresIn: '1h' });

		it('a DOB-less account gets 403 dob_required from /api/units/mine', async () => {
			const res = await request(app)
				.get('/api/units/mine')
				.set('Authorization', `Bearer ${tokenFor(F)}`);
			expect(res.status).toBe(403);
			expect(res.body.error).toBe('dob_required');
		});

		it('an adult account passes the gate and reaches the units surface', async () => {
			const res = await request(app)
				.get('/api/units/mine')
				.set('Authorization', `Bearer ${tokenFor(A)}`);
			expect(res.status).toBe(200);
			expect(res.body).toMatchObject({ units: [], invitations: [] });
		});
	});
});

// Re-export guard: UnitServiceError is part of the service surface.
describe('service surface', () => {
	it('exposes UnitServiceError with status + code', () => {
		const err = new UnitServiceError(409, 'x', 'y');
		expect(err.status).toBe(409);
		expect(err.code).toBe('x');
	});
});
