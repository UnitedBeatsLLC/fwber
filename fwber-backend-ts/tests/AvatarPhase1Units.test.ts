/**
 * Avatar pipeline Phase 1 — unit coverage for the pure pieces:
 *  - avatar-safety: the Stage 5 prompt screen + output decision. These are
 *    narrow product safety checks built on provider-native checker
 *    signals; nothing here is, or claims to be, a general moderation
 *    service.
 *  - avatar-metering: the DORMANT token hook (R2's shape was ruled; no
 *    quota size or token price was ever numerically ruled, so the hook
 *    must stay inert until both a flag AND a price exist).
 *  - backfill-ai-photo-type: the deployable classification artifact —
 *    fixture-level proof it flips only metadata-marked AI photos, and
 *    that a dry run writes nothing. It is never run against production
 *    from this suite.
 */
import { jest, describe, it, expect } from '@jest/globals';

jest.unstable_mockModule('../src/lib/prisma.js', () => ({
  default: { $disconnect: jest.fn(async () => undefined) },
}));

const { screenAvatarPrompt, decideOutputSafety, safetySignalIndicatesUnsafe } = await import(
  '../src/lib/avatar-safety.js'
);
const { maybeChargeAvatarGeneration, avatarGenerationTokenPrice } = await import(
  '../src/lib/avatar-metering.js'
);
const { isAiGeneratedPhoto, backfillAiPhotoTypes } = await import(
  '../scripts/backfill-ai-photo-type.js'
);

describe('Stage 5 prompt screen', () => {
  it('passes an ordinary adult trait prompt', () => {
    const result = screenAvatarPrompt('A photorealistic portrait of a woman with curly hair.');
    expect(result.verdict).toBe('passed');
    expect(result.reasonCodes).toEqual([]);
  });

  it('blocks explicit minor references with named reason codes', () => {
    const result = screenAvatarPrompt('A portrait of a 12 year old child.');
    expect(result.verdict).toBe('blocked');
    expect(result.reasonCodes).toContain('minor_reference_child');
    expect(result.reasonCodes).toContain('minor_reference_stated_age');
  });

  it('does not block ordinary adult age statements', () => {
    const result = screenAvatarPrompt('A portrait of a 34 year old man.');
    expect(result.verdict).toBe('passed');
  });
});

describe('Stage 5 output decision', () => {
  it('a provider-flagged output is blocked', () => {
    const result = decideOutputSafety({
      mode: 'traits',
      safetySignals: { checker: 'native', has_nsfw_concepts: [true] },
    });
    expect(result.verdict).toBe('blocked');
    expect(result.reasonCodes).toContain('provider_safety_checker_flagged');
  });

  it('an unflagged traits output passes to the review gate', () => {
    const result = decideOutputSafety({
      mode: 'traits',
      safetySignals: { checker: 'native', has_nsfw_concepts: [false] },
    });
    expect(result.verdict).toBe('passed');
    expect(result.requiresHumanReview).toBe(false);
  });

  it('every reference-input (photo mode) output is held for human review (R5)', () => {
    const result = decideOutputSafety({ mode: 'photo', safetySignals: { checker: 'none' } });
    expect(result.verdict).toBe('review');
    expect(result.requiresHumanReview).toBe(true);
    expect(result.reasonCodes).toContain('reference_input_human_review');
  });

  it('safetySignalIndicatesUnsafe reads the known checker shapes only', () => {
    expect(safetySignalIndicatesUnsafe({ has_nsfw_concepts: [false, true] })).toBe(true);
    expect(safetySignalIndicatesUnsafe({ has_nsfw_concepts: [false] })).toBe(false);
    expect(safetySignalIndicatesUnsafe({ nsfw: true })).toBe(true);
    expect(safetySignalIndicatesUnsafe(null)).toBe(false);
    expect(safetySignalIndicatesUnsafe({})).toBe(false);
  });
});

describe('dormant token metering hook (R2 shape, no ruled numbers)', () => {
  it('is disabled by default — no spend call, ever', async () => {
    const spend = jest.fn(async () => undefined);
    const result = await maybeChargeAvatarGeneration(1n, 2n, { env: {}, spendTokens: spend });
    expect(result).toEqual({ charged: false, amount: 0, reason: 'disabled' });
    expect(spend).not.toHaveBeenCalled();
  });

  it('stays inert when enabled without a configured price (no invented rate)', async () => {
    const spend = jest.fn(async () => undefined);
    const result = await maybeChargeAvatarGeneration(1n, 2n, {
      env: { AVATAR_GENERATION_METERING_ENABLED: 'true' },
      spendTokens: spend,
    });
    expect(result).toEqual({ charged: false, amount: 0, reason: 'no_price_configured' });
    expect(spend).not.toHaveBeenCalled();
  });

  it('charges only when BOTH the flag and an explicit price are configured', async () => {
    const spend = jest.fn(async () => undefined);
    const result = await maybeChargeAvatarGeneration(1n, 2n, {
      env: { AVATAR_GENERATION_METERING_ENABLED: 'true', AVATAR_GENERATION_TOKEN_PRICE: '25' },
      spendTokens: spend,
    });
    expect(result).toEqual({ charged: true, amount: 25, reason: 'charged' });
    expect(spend).toHaveBeenCalledWith(1n, 25, 'AI avatar generation (job 2)');
  });

  it('a non-positive or non-numeric price is treated as unconfigured', () => {
    expect(avatarGenerationTokenPrice({ AVATAR_GENERATION_TOKEN_PRICE: '0' })).toBeNull();
    expect(avatarGenerationTokenPrice({ AVATAR_GENERATION_TOKEN_PRICE: '-5' })).toBeNull();
    expect(avatarGenerationTokenPrice({ AVATAR_GENERATION_TOKEN_PRICE: 'abc' })).toBeNull();
    expect(avatarGenerationTokenPrice({})).toBeNull();
  });
});

describe('backfill artifact: classification criteria + dry-run discipline', () => {
  const fixtures = [
    { id: 1n, photo_type: 'real', metadata: { source: 'ai', provider: 'fal' } },
    { id: 2n, photo_type: 'real', metadata: { ai_generated: true } },
    { id: 3n, photo_type: 'real', metadata: { source: 'upload' } },
    { id: 4n, photo_type: 'real', metadata: null },
    { id: 5n, photo_type: 'real', metadata: {} },
    { id: 6n, photo_type: 'ai', metadata: { source: 'ai' } }, // already classified; excluded by the query
  ];

  it('isAiGeneratedPhoto matches only the metadata.source / ai_generated markers', () => {
    expect(fixtures.map(isAiGeneratedPhoto)).toEqual([true, true, false, false, false, true]);
  });

  function fakeClient(rows: any[]) {
    return {
      photos: {
        findMany: jest.fn(async () => rows.filter((r) => r.photo_type !== 'ai')),
        update: jest.fn(async ({ where, data }: any) => {
          const row = rows.find((r) => r.id === where.id);
          Object.assign(row, data);
          return row;
        }),
      },
    };
  }

  it('dry run counts matches and writes nothing', async () => {
    const rows = fixtures.map((f) => ({ ...f }));
    const client = fakeClient(rows);
    const result = await backfillAiPhotoTypes(client, {});
    expect(result).toEqual({ scanned: 5, matched: 2, updated: 0 });
    expect(client.photos.update).not.toHaveBeenCalled();
    expect(rows.every((r) => r.photo_type !== 'ai' || r.id === 6n)).toBe(true);
  });

  it('apply flips exactly the marked rows', async () => {
    const rows = fixtures.map((f) => ({ ...f }));
    const client = fakeClient(rows);
    const result = await backfillAiPhotoTypes(client, { apply: true });
    expect(result).toEqual({ scanned: 5, matched: 2, updated: 2 });
    expect(rows.filter((r) => r.photo_type === 'ai').map((r) => r.id)).toEqual([1n, 2n, 6n]);
  });
});
