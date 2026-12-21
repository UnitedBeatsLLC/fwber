/**
 * Redirect decision for components/ProtectedRoute.tsx — extracted as a
 * pure predicate so the guard's behavior is contract-testable in the
 * zero-dep lib harness (same pattern as lib/api/dob-gate-error.ts).
 *
 * The deletion-exemption defect (v2.3.153, browser live pass Dec 21,
 * 2026): the DOB-gate exemption opened /settings/account at the DobGate
 * guard and the API client, but the account page is wrapped in
 * ProtectedRoute with its default requireOnboarding — and a DOB-less
 * member who has not completed onboarding (production seed user 332:
 * onboarding_completed_at NULL, verified on the box) was pushed to
 * /onboarding, where DobGate (correctly, /onboarding is not a gated-
 * allowed surface) replaced to /dob-required. The page showed the
 * settings "Loading..." fallback for ~5s and bounced; the delete form
 * never rendered, 4/4 reproductions. Neither 153 prefix list was ever
 * consulted on that path — both shipped intact (verified in the
 * deployed chunks).
 *
 * The fix is at the producer: account management is not app usage, so
 * the account page opts out of the onboarding push
 * (requireOnboarding={false}) — Robert's ruling (Dec 20, 2026): "a
 * member can always delete their account." Every other page keeps the
 * default: a not-onboarded member heading anywhere else still gets
 * pushed to /onboarding, and the DOB gate still holds them there.
 */

export interface ProtectedRouteDecisionInput {
  isLoading: boolean
  isBanned: boolean
  isAuthenticated: boolean
  /** The wrapped page's own opt-in/out; ProtectedRoute defaults this to true. */
  requireOnboarding: boolean
  /** Whether an auth user object is present (the original guard's `user &&` condition). */
  hasUser: boolean
  onboardingCompletedAt?: string | null
  pathname: string
  redirectTo?: string
}

/**
 * The path ProtectedRoute should push to, or null to render the page.
 * Semantics copied verbatim from the guard's original inline effect:
 * loading settles nothing; banned users go to appeals (unless already
 * there); unauthenticated users go to redirectTo ('/login' by default);
 * a not-onboarded user on a page that requires onboarding goes to
 * /onboarding.
 */
export function protectedRouteRedirect(
  input: ProtectedRouteDecisionInput,
): string | null {
  if (input.isLoading) return null
  if (input.isBanned) {
    return input.pathname.startsWith('/council/appeals')
      ? null
      : '/council/appeals'
  }
  if (!input.isAuthenticated) return input.redirectTo ?? '/login'
  if (
    input.requireOnboarding &&
    input.hasUser &&
    !input.onboardingCompletedAt
  ) {
    return '/onboarding'
  }
  return null
}
