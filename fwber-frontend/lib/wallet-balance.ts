/**
 * Canonical wallet-balance resolution (R2, validation fix train 2).
 *
 * The one balance truth is the server's `users.token_balance`, served by
 * GET /api/wallet (the same payload /wallet renders). Surfaces that need
 * the balance (Council voting power above all) must resolve it from the
 * live wallet payload first and the auth-context snapshot second — and
 * must NEVER manufacture a number when neither source has loaded.
 *
 * The defect this pins: the Council page computed
 * `Math.max(1, liveBalance)` where liveBalance collapsed to 0 whenever
 * the wallet fetch lost its race (useWallet fired once with a null token
 * and never retried) — so a 163 FWB account was told "YOUR VOTING POWER
 * 1 FWB". The `Math.max(1, …)` floor belongs to the SERVER's recorded
 * vote weight (a 0-balance member's vote still counts 1); it is not a
 * display value. When no source has loaded, resolveBalance returns null
 * and the surface renders a placeholder, not an invented figure.
 */

export interface WalletBalanceLike {
  balance?: string | number | null;
}

export interface AuthBalanceLike {
  token_balance?: string | number | null;
}

function toBalance(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Resolve the display balance: live wallet payload wins, then the auth
 * snapshot, else null (not loaded yet — render a placeholder).
 */
export function resolveBalance(
  wallet: WalletBalanceLike | null | undefined,
  authUser: AuthBalanceLike | null | undefined,
): number | null {
  const live = toBalance(wallet?.balance);
  if (live !== null) return live;
  return toBalance(authUser?.token_balance);
}
