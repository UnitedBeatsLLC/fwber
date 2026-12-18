'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Cake, X } from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import { getOnboardingStatus } from '@/lib/api/profile'

const DISMISS_KEY = 'fwber_dob_prompt_dismissed'

/**
 * Retrofill prompt (Robert's ages order, Dec 18, 2026).
 *
 * Accounts created before registration collected a date of birth have no
 * DOB on file. When a signed-in user without one reaches the dashboard,
 * ask them to add it in their profile. NON-BLOCKING by design for this
 * release: the banner is dismissible and never gates navigation. Whether
 * missing-DOB accounts should ever be restricted is Robert's call (see
 * the ages report) — this component deliberately does not enforce.
 */
export default function DobRetrofillBanner() {
  const { token, isAuthenticated } = useAuth()
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!isAuthenticated || !token) return
    let cancelled = false
    try {
      if (window.localStorage.getItem(DISMISS_KEY) === '1') return
    } catch {
      /* storage unavailable — fall through and show the prompt */
    }
    getOnboardingStatus(token)
      .then((status) => {
        if (!cancelled && status.profile && !status.profile.has_dob) {
          setVisible(true)
        }
      })
      .catch(() => {
        /* fail silent — this prompt must never break the dashboard */
      })
    return () => {
      cancelled = true
    }
  }, [isAuthenticated, token])

  if (!visible) return null

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISS_KEY, '1')
    } catch {
      /* ignore — dismissal is best-effort */
    }
    setVisible(false)
  }

  return (
    <div
      className="mb-6 flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-900/20"
      role="status"
    >
      <Cake className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-amber-900 dark:text-amber-100">
          Please add your date of birth
        </p>
        <p className="mt-0.5 text-sm text-amber-800 dark:text-amber-200">
          fwber is 18+, and your account doesn&apos;t have a date of birth on file
          yet. Adding it takes a few seconds — other members see your age, never
          your exact birth date.
        </p>
        <Link
          href="/profile"
          className="mt-2 inline-block rounded-md bg-amber-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-700"
        >
          Add date of birth
        </Link>
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss"
        className="shrink-0 rounded-md p-1 text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/40"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
