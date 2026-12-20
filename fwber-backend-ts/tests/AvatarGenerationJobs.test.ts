import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';

(BigInt.prototype as any).toJSON = function () {
  return Number(this);
};

process.env.JWT_SECRET = '<redacted>';
const SECRET = process.env.JWT_SECRET;

// ─── In-memory Prisma ───────────────────────────────────────────────────────

function matchesWhere(row: any, where: any): boolean {
  for (const [key, cond] of Object.entries(where || {})) {
    if (key === 'OR') {
      if (!(cond as any[]).some((w) => matchesWhere(row, w))) return false;
      continue;
    }
    const val = row[key];
    if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
      const c = cond as any;
      if ('not' in c) {
        if (c.not === null) {
          if (val === null || val === undefined) return false;
        } else if (val === c.not) return false;
        continue;
      }
      if ('in' in c) {
        if (!c.in.includes(val)) return false;
        continue;
      }
      if ('gt' in c && !(val > c.gt)) return false;
      if ('lt' in c && !(val < c.lt)) return false;
      if ('lte' in c && !(val <= c.lte)) return false;
      if ('gte' in c && !(val >= c.gte)) return false;
      continue;
    }
    if (val !== cond) return false;
  }
  return true;
}

function applyData(row: any, data: any) {
  for (const [k, v] of Object.entries(data || {})) {
    if (v && typeof v === 'object' && 'increment' in (v as any)) {
      row[k] = (row[k] || 0) + (v as any).increment;
    } else {
      row[k] = v;
    }
  }
  row.updated_at = new Date();
}

let idSeq = 1000;
function makeDelegate(store: any[]) {
  return {
    create: jest.fn(async ({ data }: any) => {
      const row = { id: BigInt(++idSeq), created_at: new Date(), updated_at: new Date(), ...data };
      store.push(row);
      return row;
    }),
    findFirst: jest.fn(async (args: any = {}) => {
      const rows = store.filter((r) => matchesWhere(r, args.where));
      if (args.orderBy?.id === 'desc') rows.sort((a, b) => Number(b.id - a.id));
      return rows[0] ?? null;
    }),
    findUnique: jest.fn(async (args: any = {}) => store.find((r) => matchesWhere(r, args.where)) ?? null),
    findMany: jest.fn(async (args: any = {}) => {
      let rows = store.filter((r) => matchesWhere(r, args.where));
      if (args.orderBy?.created_at === 'asc') rows = [...rows].sort((a, b) => +a.created_at - +b.created_at);
      if (args.orderBy?.created_at === 'desc') rows = [...rows].sort((a, b) => +b.created_at - +a.created_at);
      if (args.take) rows = rows.slice(0, args.take);
      return rows;
    }),
    update: jest.fn(async ({ where, data }: any) => {
      const row = store.find((r) => matchesWhere(r, where));
      if (!row) throw new Error('Record not found');
      applyData(row, data);
      return row;
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const row of store) {
        if (matchesWhere(row, where)) {
          applyData(row, data);
          count++;
        }
      }
      return { count };
    }),
    count: jest.fn(async (args: any = {}) => store.filter((r) => matchesWhere(r, args.where)).length),
  };
}

const stores: Record<string, any[]> = {
  users: [],
  user_profiles: [],
  photos: [],
  avatar_generation_jobs: [],
  avatar_consent_records: [],
  security_events: [],
  failed_jobs: [],
  notifications: [],
  autonomous_actions: [],
};

const mockPrisma: any = Object.fromEntries(
  Object.entries(stores).map(([name, store]) => [name, makeDelegate(store)]),
);
mockPrisma.$transaction = jest.fn(async (cb: any) => cb(mockPrisma));

// The users delegate must honor `include: { user_profiles: true }` — both
// `authenticate` and the DOB gate read the profile through it.
for (const method of ['findUnique', 'findFirst'] as const) {
  const original = mockPrisma.users[method];
  mockPrisma.users[method] = jest.fn(async (args: any = {}) => {
    const row = await original(args);
    if (row && args.include?.user_profiles) {
      return {
        ...row,
        user_profiles: stores.user_profiles.filter((p) => p.user_id === row.id),
      };
    }
    return row;
  });
}

jest.unstable_mockModule('../src/lib/prisma.js', () => ({
  default: mockPrisma,
  serialize: (val: any) => val,
  sanitizeUser: (user: any) => user,
}));

const mockPushToUser = jest.fn();
jest.unstable_mockModule('../src/socket.js', () => ({
  pushToUser: mockPushToUser,
  pushNotification: jest.fn(),
  pushMatchNotification: jest.fn(),
}));

jest.unstable_mockModule('../src/lib/wingman-ai.js', () => ({
  generateAvatarPrompt: jest.fn(async () => 'A test trait prompt.'),
  generateAvatarImage: jest.fn(async () => ''),
  generateText: jest.fn(async () => ''),
}));

// Provider SDKs are mocked; the provider IMPLEMENTATIONS under test are the
// real ones in src/lib/avatar-providers.ts (chain order, timeout wrapper,
// error classification, LoRA handling, labeling all execute for real).
const mockFalSubscribe = jest.fn();
jest.unstable_mockModule('@fal-ai/serverless-client', () => ({
  subscribe: mockFalSubscribe,
}));

const mockReplicateRun = jest.fn();
jest.unstable_mockModule('replicate', () => ({
  default: class MockReplicate {
    run = mockReplicateRun;
  },
}));

const mockOpenAiImages = jest.fn();
jest.unstable_mockModule('openai', () => ({
  default: class MockOpenAI {
    images = { generate: mockOpenAiImages };
  },
}));

const mockLocalStudio = jest.fn(async (userId: bigint, style: string) => ({
  avatar_url: `/uploads/avatars/avatar-${userId}.svg`,
  photo_id: 777,
  provider: 'fwber-studio' as const,
}));
jest.unstable_mockModule('../src/lib/avatar-studio.js', () => ({
  synthesizeAndStoreLocalAvatar: mockLocalStudio,
  buildStylizedAvatarSvg: jest.fn(() => '<svg/>'),
}));

const service = await import('../src/services/AvatarGenerationService.js');
const avatarRouter = (await import('../src/routes/avatar.js')).default;
const { requireDateOfBirth } = await import('../src/middleware/dob-gate.js');

// ─── Fixtures ───────────────────────────────────────────────────────────────

const TRAITS_CONSENT = { depicts_self_or_fictional: true, ai_marking_ack: true };
const PHOTO_CONSENT = {
  depicts_self_or_fictional: true,
  reference_subject_self: true,
  ai_marking_ack: true,
};

function seedUser(dob: string | null, id = 501) {
  const user = {
    id: BigInt(id),
    email: `user${id}@example.com`,
    name: 'Test User',
    role: 'user',
    token_valid_after: null,
  };
  stores.users.push(user);
  stores.user_profiles.push({
    id: BigInt(id + 9000),
    user_id: BigInt(id),
    date_of_birth: dob ? new Date(`${dob}T00:00:00.000Z`) : null,
    birthdate: dob ? new Date(`${dob}T00:00:00.000Z`) : null,
    avatar_status: 'pending',
    avatar_url: null,
  });
  return user;
}

function jobRow(id: bigint) {
  return stores.avatar_generation_jobs.find((j) => j.id === id);
}

function clearProviderEnv() {
  delete process.env.FAL_KEY;
  delete process.env.FAL_API_KEY;
  delete process.env.REPLICATE_API_TOKEN;
  delete process.env.OPENAI_API_KEY;
}

beforeEach(() => {
  for (const store of Object.values(stores)) store.length = 0;
  jest.clearAllMocks();
  clearProviderEnv();
  // Default local-studio behavior: succeeds and stores its own photo.
  mockLocalStudio.mockImplementation(async (userId: bigint) => ({
    avatar_url: `/uploads/avatars/avatar-${userId}.svg`,
    photo_id: 777,
    provider: 'fwber-studio' as const,
  }));
});

// ─── Consent gating (Stage 2) ───────────────────────────────────────────────

describe('consent gating', () => {
  it('a job created without consent waits in consent_pending and is never claimed', async () => {
    seedUser('1990-06-15');
    const { job, missingAssertions } = await service.createJob(501n, { mode: 'traits' });
    expect(job.status).toBe('consent_pending');
    expect(job.consent_record_id ?? null).toBeNull();
    expect(missingAssertions.map((m: any) => m.key)).toEqual(
      expect.arrayContaining(['depicts_self_or_fictional', 'ai_marking_ack']),
    );
    expect(await service.claimNextJob('w1')).toBeNull();
  });

  it('attachConsent refuses an incomplete assertion set, naming what is missing', async () => {
    seedUser('1990-06-15');
    const { job } = await service.createJob(501n, { mode: 'traits' });
    await expect(
      service.attachConsent(501n, job.id, { depicts_self_or_fictional: true }),
    ).rejects.toMatchObject({ status: 400 });
    expect(jobRow(job.id).status).toBe('consent_pending');
  });

  it('complete consent admits the job to the queue and writes the record + security event', async () => {
    seedUser('1990-06-15');
    const { job } = await service.createJob(501n, { mode: 'traits' });
    const updated = await service.attachConsent(501n, job.id, TRAITS_CONSENT, {
      ip: '127.0.0.1',
      userAgent: 'jest',
    });
    expect(updated.status).toBe('queued');
    expect(updated.consent_record_id).not.toBeNull();
    expect(stores.avatar_consent_records).toHaveLength(1);
    const ev = stores.security_events.find((e) => e.event === 'avatar.consent.attested');
    expect(ev).toBeTruthy();
    expect(ev.severity).toBe('low');
  });

  it('photo mode requires the likeness attestation and logs it at medium severity', async () => {
    seedUser('1990-06-15');
    stores.photos.push({ id: 42n, user_id: 501n, file_path: 'uploads/me.jpg', filename: 'me.jpg' });
    const { job, missingAssertions } = await service.createJob(501n, {
      mode: 'photo',
      referencePhotoId: 42,
      consent: TRAITS_CONSENT, // missing reference_subject_self
    });
    expect(job.status).toBe('consent_pending');
    expect(missingAssertions.map((m: any) => m.key)).toContain('reference_subject_self');

    const updated = await service.attachConsent(501n, job.id, PHOTO_CONSENT, {});
    expect(updated.status).toBe('queued');
    const ev = stores.security_events.find((e) => e.event === 'avatar.consent.attested');
    expect(ev.severity).toBe('medium');
  });

  it("photo mode refuses a reference photo owned by someone else", async () => {
    seedUser('1990-06-15');
    stores.photos.push({ id: 43n, user_id: 999n, file_path: 'uploads/theirs.jpg', filename: 'theirs.jpg' });
    await expect(
      service.createJob(501n, { mode: 'photo', referencePhotoId: 43, consent: PHOTO_CONSENT }),
    ).rejects.toMatchObject({ status: 404 });
    expect(stores.avatar_generation_jobs).toHaveLength(0);
  });

  it('inline consent at creation goes straight to queued', async () => {
    seedUser('1990-06-15');
    const { job, missingAssertions } = await service.createJob(501n, {
      mode: 'traits',
      consent: TRAITS_CONSENT,
    });
    expect(job.status).toBe('queued');
    expect(missingAssertions).toHaveLength(0);
  });
});

// ─── Capability honesty at creation ─────────────────────────────────────────

describe('capability validation', () => {
  it('rejects a LoRA scale for a provider without LoRA support (never silently ignored)', async () => {
    seedUser('1990-06-15');
    process.env.OPENAI_API_KEY = 'sk-test';
    await expect(
      service.createJob(501n, {
        mode: 'traits',
        provider: 'dalle',
        loraScale: 0.5,
        consent: TRAITS_CONSENT,
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(stores.avatar_generation_jobs).toHaveLength(0);
  });

  it('rejects an unknown provider by name', async () => {
    seedUser('1990-06-15');
    await expect(
      service.createJob(501n, { mode: 'traits', provider: 'midjourney', consent: TRAITS_CONSENT }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects an explicitly requested provider that is not available', async () => {
    seedUser('1990-06-15');
    await expect(
      service.createJob(501n, { mode: 'traits', provider: 'fal', consent: TRAITS_CONSENT }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

// ─── Queue admission rules ──────────────────────────────────────────────────

describe('queue admission', () => {
  it('re-checks DOB at admission: a DOB-less account’s job is not claimed', async () => {
    seedUser(null);
    const { job } = await service.createJob(501n, { mode: 'traits', consent: TRAITS_CONSENT });
    expect(job.status).toBe('queued');
    expect(await service.claimNextJob('w1')).toBeNull();
    expect(jobRow(job.id).user_message).toBe('Add your date of birth to continue.');
  });

  it('enforces per-user concurrency of 1 while a claim is live', async () => {
    seedUser('1990-06-15');
    await service.createJob(501n, { mode: 'traits', consent: TRAITS_CONSENT });
    await service.createJob(501n, { mode: 'traits', consent: TRAITS_CONSENT });
    const first = await service.claimNextJob('w1');
    expect(first).not.toBeNull();
    expect(await service.claimNextJob('w1')).toBeNull();
  });
});

// ─── Processing through the REAL provider chain ─────────────────────────────

describe('processing', () => {
  it('completes through the requested provider and emits avatar_generated + a notification', async () => {
    seedUser('1990-06-15');
    process.env.FAL_KEY = 'test-fal-key';
    mockFalSubscribe.mockResolvedValue({
      images: [{ url: 'https://cdn.example/avatar.webp' }],
      request_id: 'fal-req-1',
    });
    const { job } = await service.createJob(501n, {
      mode: 'traits',
      provider: 'fal',
      consent: TRAITS_CONSENT,
    });
    const claimed = await service.claimNextJob('w1');
    await service.processClaimedJob(claimed, 'w1');

    const row = jobRow(job.id);
    expect(row.status).toBe('completed');
    expect(row.provider_actual).toBe('fal');
    expect(row.output_url).toBe('https://cdn.example/avatar.webp');
    expect(row.output_photo_id).not.toBeNull();
    expect(stores.photos.find((p) => p.id === row.output_photo_id)?.metadata?.source).toBe('ai');
    // The provider received the built prompt (honored routing, real call).
    expect(mockFalSubscribe).toHaveBeenCalledWith(
      'fal-ai/flux-pro',
      expect.objectContaining({ input: expect.objectContaining({ enable_safety_checker: true }) }),
    );

    expect(mockPushToUser).toHaveBeenCalledWith(
      501,
      'avatar_generated',
      expect.objectContaining({ type: 'avatar_generated', url: 'https://cdn.example/avatar.webp' }),
    );
    expect(stores.notifications).toHaveLength(1);
    expect(stores.notifications[0].title).toBe('Your AI avatar is ready');
  });

  it('a completed generation is visible through the notifications panel contract', async () => {
    // Phase 0 live-pass defect (Dec 19, 2026): the completion row WAS
    // written (asserted in the fal test above) yet the panel read "No
    // notifications yet" — GET /api/notifications returned a bare array
    // while the panel reads `data.notifications`. This drives a job to
    // completion and asserts what the panel endpoint actually returns
    // for it: envelope, designed copy, panel fields.
    seedUser('1990-06-15');
    const { job } = await service.createJob(501n, {
      mode: 'traits',
      provider: 'local_studio',
      consent: TRAITS_CONSENT,
    });
    const claimed = await service.claimNextJob('w1');
    await service.processClaimedJob(claimed, 'w1');
    expect(jobRow(job.id).status).toBe('completed');
    expect(stores.notifications).toHaveLength(1);
    // The real read_at column defaults to NULL (unread); the in-memory
    // delegate leaves it undefined, which its where-matcher treats as
    // "not null". Model the column default explicitly.
    stores.notifications[0].read_at = null;

    const notifRouter = (await import('../src/routes/notifications.js')).default;
    const app = express();
    app.use(express.json());
    app.use('/api/notifications', notifRouter);
    const user = stores.users.find((u) => u.id === 501n);
    const token = jwt.sign(
      { id: 501, email: user.email, role: user.role },
      SECRET,
      { expiresIn: '1h' },
    );
    const res = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(false);
    expect(res.body.unread_count).toBe(1);
    expect(res.body.notifications).toHaveLength(1);
    expect(res.body.notifications[0]).toMatchObject({
      title: 'Your AI avatar is ready',
      read: false,
    });
    expect(typeof res.body.notifications[0].timestamp).toBe('string');
    expect(res.body.notifications[0].body).toContain('finished generating your avatar');
  });

  it('labels a local-studio substitution instead of silently swapping providers', async () => {
    seedUser('1990-06-15');
    process.env.FAL_KEY = 'test-fal-key';
    mockFalSubscribe.mockRejectedValue(new Error('socket hang up'));
    const { job } = await service.createJob(501n, {
      mode: 'traits',
      provider: 'fal',
      consent: TRAITS_CONSENT,
    });
    const claimed = await service.claimNextJob('w1');
    await service.processClaimedJob(claimed, 'w1');

    const row = jobRow(job.id);
    expect(row.status).toBe('completed');
    expect(row.provider_actual).toBe('local_studio');
    expect(row.user_message).toContain('instead of');
    expect(row.provider_attempts).toHaveLength(2);
    expect(row.provider_attempts[0].outcome).toBe('failed');
    expect(row.provider_attempts[0].error_class).toBe('network');
    expect(row.provider_attempts[1].outcome).toBe('completed');
  });

  it('a provider policy refusal is terminal, plain-language, and never falls back', async () => {
    seedUser('1990-06-15');
    process.env.FAL_KEY = 'test-fal-key';
    mockFalSubscribe.mockRejectedValue(new Error('Content policy violation: prompt rejected'));
    const { job } = await service.createJob(501n, {
      mode: 'traits',
      provider: 'fal',
      consent: TRAITS_CONSENT,
    });
    const claimed = await service.claimNextJob('w1');
    await service.processClaimedJob(claimed, 'w1');

    const row = jobRow(job.id);
    expect(row.status).toBe('failed_terminal');
    expect(row.user_message).toContain('content policy');
    expect(stores.security_events.some((e) => e.event === 'avatar.provider.policy_refusal')).toBe(true);
    // The local fallback must NOT run after a policy refusal.
    expect(mockLocalStudio).not.toHaveBeenCalled();
    expect(row.provider_attempts).toHaveLength(1);
  });

  it('honors provider/model/lora selections end-to-end (Replicate receives them)', async () => {
    seedUser('1990-06-15');
    process.env.REPLICATE_API_TOKEN = 'test-token';
    mockReplicateRun.mockResolvedValue(['https://rep.example/a.webp']);
    const { job } = await service.createJob(501n, {
      mode: 'traits',
      provider: 'replicate',
      model: 'some/lora-model',
      loraScale: 0.7,
      consent: TRAITS_CONSENT,
    });
    const claimed = await service.claimNextJob('w1');
    await service.processClaimedJob(claimed, 'w1');

    expect(jobRow(job.id).status).toBe('completed');
    expect(mockReplicateRun).toHaveBeenCalledTimes(1);
    const [model, opts] = mockReplicateRun.mock.calls[0] as any[];
    expect(model).toBe('some/lora-model');
    expect(opts.input.lora_scale).toBe(0.7);
  });

  it('reports (does not hide) a LoRA scale the chosen Replicate model cannot apply', async () => {
    seedUser('1990-06-15');
    process.env.REPLICATE_API_TOKEN = 'test-token';
    mockReplicateRun.mockResolvedValue(['https://rep.example/a.webp']);
    const { job } = await service.createJob(501n, {
      mode: 'traits',
      provider: 'replicate',
      model: 'black-forest-labs/flux-schnell', // no LoRA support
      loraScale: 0.7,
      consent: TRAITS_CONSENT,
    });
    const claimed = await service.claimNextJob('w1');
    await service.processClaimedJob(claimed, 'w1');

    const row = jobRow(job.id);
    expect(row.status).toBe('completed');
    const [, opts] = mockReplicateRun.mock.calls[0] as any[];
    expect(opts.input.lora_scale).toBeUndefined();
    expect(row.user_message).toContain('LoRA scale is not supported');
  });
});

// ─── Retry, dead-letter, worker death ───────────────────────────────────────

describe('retry and dead-letter', () => {
  it('a fully failed chain lands in failed_retryable with a backoff, then dead-letters at the attempt budget', async () => {
    seedUser('1990-06-15');
    process.env.FAL_KEY = 'test-fal-key';
    mockFalSubscribe.mockRejectedValue(Object.assign(new Error('Service Unavailable'), { status: 503 }));
    mockLocalStudio.mockRejectedValue(new Error('disk full'));
    const { job } = await service.createJob(501n, {
      mode: 'traits',
      provider: 'fal',
      consent: TRAITS_CONSENT,
    });

    // Attempt 1 → failed_retryable with a future retry time and a visible message.
    let claimed = await service.claimNextJob('w1');
    await service.processClaimedJob(claimed, 'w1');
    let row = jobRow(job.id);
    expect(row.status).toBe('failed_retryable');
    expect(row.next_attempt_at.getTime()).toBeGreaterThan(Date.now());
    expect(row.user_message).toContain('retry automatically');

    // Attempts 2 and 3: force the backoff open each time.
    for (let i = 0; i < 2; i++) {
      row.next_attempt_at = new Date(Date.now() - 1000);
      claimed = await service.claimNextJob('w1');
      expect(claimed).not.toBeNull();
      await service.processClaimedJob(claimed, 'w1');
      row = jobRow(job.id);
    }

    expect(row.status).toBe('dead_lettered');
    expect(row.attempts).toBe(service.MAX_JOB_ATTEMPTS);
    // failed_jobs invariant: payload + exception preserved, job row kept.
    expect(stores.failed_jobs).toHaveLength(1);
    expect(stores.failed_jobs[0].queue).toBe('avatar_generation');
    expect(JSON.parse(stores.failed_jobs[0].payload).job_id).toBe(Number(job.id));
    expect(jobRow(job.id)).toBeTruthy();
  });

  it('kill-the-worker: an expired lease is swept back to queued, never a stuck spinner', async () => {
    seedUser('1990-06-15');
    process.env.FAL_KEY = 'test-fal-key';
    mockFalSubscribe.mockResolvedValue({ images: [{ url: 'https://cdn.example/avatar.webp' }] });
    const { job } = await service.createJob(501n, {
      mode: 'traits',
      provider: 'fal',
      consent: TRAITS_CONSENT,
    });
    const claimed = await service.claimNextJob('dead-worker');
    expect(claimed.status).toBe('routing');

    // The worker dies mid-generation: its lease expires with the job unprocessed.
    const row = jobRow(job.id);
    row.claim_expires_at = new Date(Date.now() - 1000);
    row.status = 'generating';

    await service.sweepStaleClaims();
    const after = jobRow(job.id);
    expect(after.status).toBe('queued');
    expect(after.claimed_by).toBeNull();
    expect(after.last_error).toContain('re-queued automatically');

    // And the job can be claimed and completed by a healthy worker.
    const reclaimed = await service.claimNextJob('w2');
    expect(reclaimed.id).toBe(job.id);
    await service.processClaimedJob(reclaimed, 'w2');
    expect(jobRow(job.id).status).toBe('completed');
  });

  it('kill-the-worker at the attempt budget dead-letters instead of re-queueing forever', async () => {
    seedUser('1990-06-15');
    const { job } = await service.createJob(501n, { mode: 'traits', consent: TRAITS_CONSENT });
    const row = jobRow(job.id);
    row.status = 'generating';
    row.claimed_by = 'dead-worker';
    row.attempts = service.MAX_JOB_ATTEMPTS;
    row.claim_expires_at = new Date(Date.now() - 1000);

    await service.sweepStaleClaims();
    expect(jobRow(job.id).status).toBe('dead_lettered');
    expect(stores.failed_jobs).toHaveLength(1);
  });
});

// ─── Routes + the inherited DOB gate ────────────────────────────────────────

describe('routes behind the DOB gate', () => {
  const app = express();
  app.use(express.json());
  app.use('/api', requireDateOfBirth);
  app.use('/api/avatar', avatarRouter);

  function tokenFor(user: any): string {
    return jwt.sign({ id: Number(user.id), email: user.email, role: user.role }, SECRET, {
      expiresIn: '1h',
    });
  }

  it('a DOB-less token gets 403 dob_required on job creation (the gate is inherited)', async () => {
    const user = seedUser(null, 601);
    const res = await request(app)
      .post('/api/avatar/generate')
      .set('Authorization', `Bearer ${tokenFor(user)}`)
      .send({ style: 'realistic', consent: TRAITS_CONSENT });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('dob_required');
    expect(stores.avatar_generation_jobs).toHaveLength(0);
  });

  it('an adult creates a job (202), sees it wait for consent, then admits it via the consent endpoint', async () => {
    const user = seedUser('1990-06-15', 602);
    const created = await request(app)
      .post('/api/avatar/generate')
      .set('Authorization', `Bearer ${tokenFor(user)}`)
      .send({ style: 'realistic', provider: 'local_studio' });
    expect(created.status).toBe(202);
    expect(created.body.status).toBe('consent_pending');
    expect(created.body.missing_assertions.map((a: any) => a.key)).toContain('ai_marking_ack');

    const jobId = created.body.job_id;
    const consented = await request(app)
      .post(`/api/avatar/jobs/${jobId}/consent`)
      .set('Authorization', `Bearer ${tokenFor(user)}`)
      .send({ assertions: TRAITS_CONSENT });
    expect(consented.status).toBe(200);
    expect(consented.body.job.status).toBe('queued');

    const fetched = await request(app)
      .get(`/api/avatar/jobs/${jobId}`)
      .set('Authorization', `Bearer ${tokenFor(user)}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.job.job_id).toBe(jobId);
  });

  it('an unsupported provider selection is a synchronous 400, not a silent ignore', async () => {
    const user = seedUser('1990-06-15', 603);
    const res = await request(app)
      .post('/api/avatar/generate')
      .set('Authorization', `Bearer ${tokenFor(user)}`)
      .send({ provider: 'midjourney', consent: TRAITS_CONSENT });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('Unknown AI provider');
    expect(stores.avatar_generation_jobs).toHaveLength(0);
  });

  it('the physical-profile path now creates a job instead of firing an unawaited call', async () => {
    const physicalRouter = (await import('../src/routes/physical-profile.js')).default;
    const app2 = express();
    app2.use(express.json());
    app2.use('/api/physical-profile', physicalRouter);
    const user = seedUser('1990-06-15', 604);
    const res = await request(app2)
      .post('/api/physical-profile/avatar/request')
      .set('Authorization', `Bearer ${tokenFor(user)}`)
      .send({ style: 'realistic' });
    expect(res.status).toBe(202);
    expect(res.body.job.status).toBe('consent_pending');
    expect(stores.avatar_generation_jobs).toHaveLength(1);
  });
});
