'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useAuth } from '@/lib/auth-context'
import { getOnboardingStatus } from '@/lib/api/profile'

/**
 * Ruling 1c hard gate — frontend half (Robert, Dec 18, 2026).
 *
 * A signed-in account with NO date of birth on file is held at
 * /dob-required: on every navigation this guard checks the onboarding
 * status (the pattern DobRetrofillBanner pioneered) and redirects
 * DOB-less users to the DOB form. The banner only *asked* and could be
 * dismissed forever; the gate cannot — and the API enforces the same
 * rule server-side (src/middleware/dob-gate.ts in the backend), so this
 * redirect is the visible half of an enforced boundary, not the boundary
 * itself.
 *
 * Reachable while gated: the DOB form itself, sign-in/registration and
 * password recovery (signed-out surfaces), logout (rendered on the gate
 * page), the public /contact + /help pages the gate page links to, and —
 * since the deletion exemption (Robert, Dec 20, 2026: "a member can
 * always delete their account") — /settings/account, the page holding
 * the delete form, which the gate page now links to directly. Only that
 * one settings page is reachable; the rest of /settings stays gated.
 * Mirrors DOB_GATE_ALLOWED_PREFIXES in lib/api/dob-gate-error.ts.
 */
const GATE_ALLOWED_PREFIXES = [
  '/dob-required',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/contact',
  '/help',
  '/settings/account',
]

export default function DobGate() {
  const { token, isAuthenticated, isLoading } = useAuth()
  const pathname = usePathname()
  const router = useRouter()

  useEffect(() => {
    if (isLoading || !isAuthenticated || !token || !pathname) return
    if (
      GATE_ALLOWED_PREFIXES.some(
        (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
      )
    ) {
      return
    }
    let cancelled = false
    getOnboardingStatus(token)
      .then((status) => {
        if (!cancelled && status.profile && !status.profile.has_dob) {
          router.replace('/dob-required')
        }
      })
      .catch(() => {
        /* fail silent — the API gate still enforces server-side */
      })
    return () => {
      cancelled = true
    }
  }, [isLoading, isAuthenticated, token, pathname, router])

  return null
}
