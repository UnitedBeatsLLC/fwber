/**
 * avatar-metering.ts — the Phase 1 token-metering hook for avatar
 * generation (design §6 Phase 1, ruling R2).
 *
 * R2 ruled the SHAPE of pricing — a free quota, then FWB tokens beyond it —
 * but no quota size and no token price were ever numerically ruled, and
 * this lane does not invent rates. The hook therefore ships DORMANT:
 *
 *  - `AVATAR_GENERATION_METERING_ENABLED` defaults OFF; generation stays
 *    free under the Phase 0 per-user rate limit.
 *  - Even with the flag ON, no charge is made unless a positive
 *    `AVATAR_GENERATION_TOKEN_PRICE` is explicitly configured — enabling
 *    the flag alone can never invent a price.
 *
 * When Robert rules the numbers, setting the flag + price is the whole
 * activation; the charge point is here, in one place.
 */
import { TokenDistributionService } from '../services/TokenDistributionService.js';

export interface AvatarMeteringResult {
  charged: boolean;
  amount: number;
  reason: 'disabled' | 'no_price_configured' | 'charged';
}

export function avatarMeteringEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.AVATAR_GENERATION_METERING_ENABLED === 'true';
}

export function avatarGenerationTokenPrice(env: NodeJS.ProcessEnv = process.env): number | null {
  const raw = env.AVATAR_GENERATION_TOKEN_PRICE;
  if (raw === undefined || raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export async function maybeChargeAvatarGeneration(
  userId: bigint,
  jobId: bigint,
  deps: {
    env?: NodeJS.ProcessEnv;
    spendTokens?: (userId: bigint, amount: number, description: string) => Promise<void>;
  } = {},
): Promise<AvatarMeteringResult> {
  const env = deps.env ?? process.env;
  if (!avatarMeteringEnabled(env)) {
    return { charged: false, amount: 0, reason: 'disabled' };
  }
  const price = avatarGenerationTokenPrice(env);
  if (price === null) {
    return { charged: false, amount: 0, reason: 'no_price_configured' };
  }
  const spend =
    deps.spendTokens ??
    ((u: bigint, amount: number, description: string) =>
      new TokenDistributionService().spendTokens(u, amount, description));
  await spend(userId, price, `AI avatar generation (job ${jobId})`);
  return { charged: true, amount: price, reason: 'charged' };
}
