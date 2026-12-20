/**
 * Avatar Studio pure helpers (Phase 0 live-pass defect fixes, Dec 19, 2026).
 *
 * Dependency-free mappings extracted from components/AvatarGenerationFlow.tsx
 * so the node --test harness can pin them (the codebase's testability
 * pattern — cf. lib/api/dob-gate-error.ts). Two defects lived in the
 * component's inline expressions:
 *
 *  1. DISCARDED SERVER MESSAGE. The generate mutations read the failure as
 *     `err.response?.data?.message` — the AXIOS error shape. The app does
 *     not use axios: lib/api/client.ts throws ApiError, which carries the
 *     server's message at `err.message` (client.ts builds it from
 *     `data.message || data.error`) and the raw body at `err.data`. There
 *     is no `.response` property, so the expression was always undefined
 *     and every creation refusal — including the backend's specific
 *     "Fal (Flux Pro) is not available right now. Choose another provider
 *     or try again later." (validateProviderSelection in
 *     fwber-backend-ts/src/lib/avatar-providers.ts, surfaced by
 *     routes/avatar.ts as `{ message }`) — collapsed into the generic
 *     "Failed to generate avatar" banner.
 *
 *  2. DEAD DEFAULT PROVIDER. The Studio initialized its selection to the
 *     hardcoded string 'dalle' and never consulted the `available` flag
 *     the /avatar/providers response already carries, so on any deployment
 *     without OpenAI credentials the first thing a user hit was an
 *     unavailable provider. The initial selection must resolve to an
 *     available provider; an unavailable one may still be picked
 *     explicitly, in which case defect 1's fix surfaces the server's
 *     specific refusal — the honest path.
 */

/** The /avatar/providers entry shape (fwber-backend-ts/src/routes/avatar.ts). */
export interface AvatarProviderInfo {
  model?: string
  label?: string
  available?: boolean
  capabilities?: Record<string, unknown>
}

/**
 * The user-visible message for a failed generation call: the server's own
 * message, verbatim, wherever the error carries one — the ApiError body
 * (`err.data.message`), the axios-shaped body (`err.response.data.message`,
 * kept for any caller still producing that shape), or the error's own
 * `message` (ApiError sets it from the server body). The generic fallback
 * is used ONLY when no message arrives at all.
 */
export function generationErrorMessage(err: unknown, fallback: string): string {
  const e = err as {
    data?: { message?: unknown }
    response?: { data?: { message?: unknown } }
    message?: unknown
  } | null | undefined
  const candidates: unknown[] = [e?.data?.message, e?.response?.data?.message, e?.message]
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim() !== '') return candidate
  }
  return fallback
}

/**
 * Resolve the Studio's provider selection against the /providers map:
 * keep the current selection while it names an AVAILABLE provider;
 * otherwise take the first available provider in response order; null
 * when nothing is available (nothing honest to pre-select).
 */
export function resolveProviderSelection(
  providers: Record<string, AvatarProviderInfo>,
  current?: string | null,
): string | null {
  if (current && providers[current]?.available) return current
  for (const [id, info] of Object.entries(providers)) {
    if (info?.available) return id
  }
  return null
}

/** True when `id` names a provider the /providers map reports available. */
export function isProviderAvailable(
  providers: Record<string, AvatarProviderInfo>,
  id?: string | null,
): boolean {
  if (!id) return false
  return providers[id]?.available === true
}
