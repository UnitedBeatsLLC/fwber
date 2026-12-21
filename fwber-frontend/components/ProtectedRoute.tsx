'use client'

import { useAuth } from '@/lib/auth-context'
import { useRouter, usePathname } from 'next/navigation'
import { useEffect, ReactNode } from 'react'
import { protectedRouteRedirect } from '@/lib/protected-route'

interface ProtectedRouteProps {
  children: ReactNode
  redirectTo?: string
  requireOnboarding?: boolean
}

export default function ProtectedRoute({
  children,
  redirectTo = '/login',
  requireOnboarding = true
}: ProtectedRouteProps) {
  const { isAuthenticated, isLoading, user, isBanned } = useAuth()
  const router = useRouter()
  const pathname = usePathname()

  useEffect(() => {
    // The decision itself is a pure predicate (lib/protected-route.ts)
    // so it is contract-tested; this effect only performs the push.
    const target = protectedRouteRedirect({
      isLoading,
      isBanned,
      isAuthenticated,
      requireOnboarding,
      hasUser: !!user,
      onboardingCompletedAt: user?.onboarding_completed_at,
      pathname:
        pathname ??
        (typeof window !== 'undefined' ? window.location.pathname : ''),
      redirectTo,
    })
    if (target) {
      router.push(target)
    }
  }, [isAuthenticated, isLoading, router, redirectTo, requireOnboarding, user, isBanned, pathname])

  // Show loading while checking authentication. Copy instead of a bare spinner: the audit's
  // "blank flash" finding was this gate resolving to a silent null between auth-check and redirect.
  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3">
        <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-blue-500"></div>
        <p className="text-sm text-muted-foreground">Checking your session…</p>
      </div>
    )
  }

  // Not authenticated: the router.replace above is in flight — say so instead of flashing empty.
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
        <p className="text-sm text-muted-foreground">Redirecting to sign-in…</p>
      </div>
    )
  }

  return <>{children}</>
}
