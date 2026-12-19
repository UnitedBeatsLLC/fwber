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
 * page), and the public /contact + /help pages the gate page links to.
 */
const GATE_ALLOWED_PREFIXES = [
  '/dob-required',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/contact',
  '/help',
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
