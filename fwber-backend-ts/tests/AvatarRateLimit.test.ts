import { jest, describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import { createRateLimiter, resetRateLimiter } from '../src/lib/rateLimit.js';

/**
 * Phase 0 applies rateLimit.ts to avatar job creation with a PER-USER key
 * (design §3 Stage 3: the creation quota is per user, not per IP — users
 * behind a shared NAT must not exhaust each other). The stock limiter is
 * IP-keyed; these tests pin the keyFn behavior the avatar routes rely on.
 * The limiter disables itself under NODE_ENV=test, so the tests run it
 * under a non-test env value and restore afterwards.
 */
describe('avatar job-creation limiter (per-user keyFn)', () => {
  const previousEnv = process.env.NODE_ENV;

  const app = express();
  app.use(express.json());
  const limiter = createRateLimiter({
    name: 'avatar-job-create-test',
    windowMs: 60 * 60 * 1000,
    max: 3,
    keyFn: (req) => `user:${req.headers['x-test-user'] || 'anon'}`,
  });
  app.post('/jobs', limiter, (_req, res) => res.status(202).json({ ok: true }));

  beforeEach(() => {
    process.env.NODE_ENV = 'development';
    resetRateLimiter();
  });

  afterEach(() => {
    process.env.NODE_ENV = previousEnv;
    resetRateLimiter();
  });

  it('throttles the same user after the quota, with 429 + Retry-After', async () => {
    for (let i = 0; i < 3; i++) {
      const res = await request(app).post('/jobs').set('x-test-user', 'alice');
      expect(res.status).toBe(202);
    }
    const blocked = await request(app).post('/jobs').set('x-test-user', 'alice');
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeTruthy();
  });

  it('does not let one user exhaust another user’s quota', async () => {
    for (let i = 0; i < 3; i++) {
      await request(app).post('/jobs').set('x-test-user', 'alice');
    }
    const bob = await request(app).post('/jobs').set('x-test-user', 'bob');
    expect(bob.status).toBe(202);
  });
});
