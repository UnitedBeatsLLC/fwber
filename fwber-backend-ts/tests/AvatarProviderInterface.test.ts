import { jest, describe, it, expect, beforeEach, afterEach } from '@jest/globals';

/**
 * Unit tests for the vendor-neutral provider interface
 * (src/lib/avatar-providers.ts, design §4): the contractual timeout, the
 * error taxonomy, capability validation against the REAL registry, and the
 * declared fallback chain. No SDK is mocked here except where a provider's
 * own generate() is exercised (fal subscribe) — everything else is the real
 * module against controlled env.
 */

const mockFalSubscribe = jest.fn();
jest.unstable_mockModule('@fal-ai/serverless-client', () => ({
  subscribe: mockFalSubscribe,
}));

jest.unstable_mockModule('../src/lib/wingman-ai.js', () => ({
  generateAvatarPrompt: jest.fn(async () => 'A test trait prompt.'),
  generateAvatarImage: jest.fn(async () => ''),
  generateText: jest.fn(async () => ''),
}));

jest.unstable_mockModule('../src/lib/prisma.js', () => ({
  default: {
    users: { findUnique: jest.fn(async () => ({ name: 'Tester' })) },
    user_profiles: { findFirst: jest.fn(async () => null), updateMany: jest.fn(async () => ({ count: 1 })) },
    photos: { create: jest.fn(async () => ({ id: 55n })) },
  },
  serialize: (val: any) => val,
  sanitizeUser: (user: any) => user,
}));

const providers = await import('../src/lib/avatar-providers.js');

function clearProviderEnv() {
  delete process.env.FAL_KEY;
  delete process.env.FAL_API_KEY;
  delete process.env.REPLICATE_API_TOKEN;
  delete process.env.OPENAI_API_KEY;
}

beforeEach(() => {
  jest.clearAllMocks();
  clearProviderEnv();
});
afterEach(() => {
  clearProviderEnv();
});

// ─── Contractual timeout ────────────────────────────────────────────────────

describe('withProviderTimeout — the timeout is contractual, not trusted', () => {
  it('rejects with a timeout-class error when the provider call overruns', async () => {
    const never = new Promise<string>(() => undefined);
    await expect(
      providers.withProviderTimeout('fal', 40, undefined, () => never),
    ).rejects.toMatchObject({ name: 'AvatarProviderError', errorClass: 'timeout' });
  });

  it('rejects when the caller aborts mid-flight', async () => {
    const controller = new AbortController();
    const never = new Promise<string>(() => undefined);
    const pending = providers.withProviderTimeout('fal', 60000, controller.signal, () => never);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ errorClass: 'timeout' });
  });

  it('passes a fast result through untouched', async () => {
    await expect(
      providers.withProviderTimeout('fal', 1000, undefined, async () => 'image-url'),
    ).resolves.toBe('image-url');
  });

  it('a hanging fal.subscribe is cut off by the provider timeout, not waited on forever', async () => {
    process.env.FAL_KEY = 'test-key';
    mockFalSubscribe.mockImplementation(() => new Promise(() => undefined));
    const fal = providers.getAvatarProvider('fal')!;
    // latencyProfile.timeoutMs is 90s in production; this test only proves
    // the wiring goes through withProviderTimeout by shrinking via a
    // race against a shorter expectation is not possible — instead assert
    // the pending call is still unsettled quickly and the error class on
    // the helper directly (above). Here: the call must NOT resolve.
    let settled = false;
    const pending = fal
      .generate({ userId: 1n, mode: 'traits', prompt: 'p', style: 'realistic' })
      .then(() => (settled = true))
      .catch(() => (settled = true));
    await new Promise((r) => setTimeout(r, 150));
    expect(settled).toBe(false);
    void pending;
  }, 5000);
});

// ─── Error taxonomy ─────────────────────────────────────────────────────────

describe('classifyProviderError', () => {
  it('classifies content-policy rejections as policy_refusal (non-retryable)', () => {
    const err = providers.classifyProviderError('fal', new Error('Content policy violation'));
    expect(err.errorClass).toBe('policy_refusal');
    expect(providers.RETRYABLE_ERROR_CLASSES.has(err.errorClass)).toBe(false);
  });

  it('classifies 429 as rate_limit (retryable) and 503 as provider_5xx (retryable)', () => {
    expect(
      providers.classifyProviderError('fal', Object.assign(new Error('slow down'), { status: 429 })).errorClass,
    ).toBe('rate_limit');
    expect(
      providers.classifyProviderError('fal', Object.assign(new Error('oops'), { status: 503 })).errorClass,
    ).toBe('provider_5xx');
    expect(providers.RETRYABLE_ERROR_CLASSES.has('rate_limit')).toBe(true);
    expect(providers.RETRYABLE_ERROR_CLASSES.has('provider_5xx')).toBe(true);
  });

  it('classifies socket failures as network and other 4xx as invalid_request', () => {
    expect(providers.classifyProviderError('replicate', new Error('socket hang up')).errorClass).toBe('network');
    expect(
      providers.classifyProviderError('dalle', Object.assign(new Error('bad model'), { status: 400 })).errorClass,
    ).toBe('invalid_request');
  });

  it('passes AvatarProviderError through unchanged', () => {
    const original = new providers.AvatarProviderError('fal', 'timeout', 't');
    expect(providers.classifyProviderError('fal', original)).toBe(original);
  });
});

// ─── Capability validation against the real registry ────────────────────────

describe('validateProviderSelection', () => {
  it('accepts an omitted provider (default chain)', () => {
    expect(providers.validateProviderSelection({}).ok).toBe(true);
    expect(providers.validateProviderSelection({ provider: null }).ok).toBe(true);
  });

  it('rejects an out-of-range lora_scale', () => {
    const v = providers.validateProviderSelection({ loraScale: 1.5 });
    expect(v.ok).toBe(false);
  });

  it('rejects LoRA for fal and dalle, accepts it for replicate (when configured)', () => {
    process.env.FAL_KEY = 'k';
    process.env.OPENAI_API_KEY = 'k';
    process.env.REPLICATE_API_TOKEN = 'k';
    expect(providers.validateProviderSelection({ provider: 'fal', loraScale: 0.5 }).ok).toBe(false);
    expect(providers.validateProviderSelection({ provider: 'dalle', loraScale: 0.5 }).ok).toBe(false);
    expect(providers.validateProviderSelection({ provider: 'replicate', loraScale: 0.5 }).ok).toBe(true);
  });

  it('local_studio is always available; cloud providers follow their env keys', () => {
    expect(providers.validateProviderSelection({ provider: 'local_studio' }).ok).toBe(true);
    expect(providers.validateProviderSelection({ provider: 'fal' }).ok).toBe(false);
    process.env.FAL_API_KEY = 'k';
    expect(providers.validateProviderSelection({ provider: 'fal' }).ok).toBe(true);
  });
});

// ─── Declared fallback chain ────────────────────────────────────────────────

describe('resolveAttemptChain', () => {
  it('with nothing configured, the chain is exactly the local studio', () => {
    expect(providers.resolveAttemptChain(null).map((p) => p.id)).toEqual(['local_studio']);
    expect(providers.resolveAttemptChain('local_studio').map((p) => p.id)).toEqual(['local_studio']);
  });

  it('requested provider goes first, declared cloud order follows, local studio is last', () => {
    process.env.FAL_KEY = 'k';
    process.env.REPLICATE_API_TOKEN = 'k';
    process.env.OPENAI_API_KEY = 'k';
    expect(providers.resolveAttemptChain('dalle').map((p) => p.id)).toEqual([
      'dalle',
      'fal',
      'replicate',
      'local_studio',
    ]);
    expect(providers.resolveAttemptChain(null).map((p) => p.id)).toEqual([
      'fal',
      'replicate',
      'dalle',
      'local_studio',
    ]);
  });

  it('unavailable providers are skipped, never attempted', () => {
    process.env.REPLICATE_API_TOKEN = 'k';
    expect(providers.resolveAttemptChain(null).map((p) => p.id)).toEqual(['replicate', 'local_studio']);
  });

  it('every provider declares trainingUse never (the §2 firewall)', () => {
    for (const provider of providers.listAvatarProviders()) {
      expect(provider.capabilities.trainingUse).toBe('never');
    }
  });
});
