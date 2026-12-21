'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Cake, LogOut } from 'lucide-react'
import { useAuth } from '@/lib/auth-context'
import { getOnboardingStatus, submitDateOfBirth } from '@/lib/api/profile'
import { ApiError } from '@/lib/api/client'

/**
 * The 1c gate page (Robert's ruling, Dec 18, 2026).
 *
 * Accounts with no date of birth on file land here and can go no further
 * into the app until they provide one that passes the 18+ check — the
 * DobGate guard redirects them here, and the backend refuses their API
 * calls with 403 `dob_required` in the meantime. This page is the cure:
 * one form, the set-once endpoint, then onward. Logout and the public
 * contact/help pages stay reachable from here by design — and so is the
 * exit: since the deletion exemption (Robert, Dec 20, 2026: "a member
 * can always delete their account"), the footer links straight to
 * /settings/account, where the delete form lives; the guard lets gated
 * users through to that one page.
 */
export default function DobRequiredPage() {
  const { token, isAuthenticated, isLoading, logout } = useAuth()
  const router = useRouter()
  const [dateOfBirth, setDateOfBirth] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // If a DOB turns out to be on file after all (e.g. set in another tab),
  // the gate is satisfied — send the user onward instead of trapping them.
  useEffect(() => {
    if (isLoading) return
    if (!isAuthenticated || !token) {
      router.replace('/login')
      return
    }
    let cancelled = false
    getOnboardingStatus(token)
      .then((status) => {
        if (!cancelled && status.profile?.has_dob) {
          router.replace('/dashboard')
        }
      })
      .catch(() => {
        /* stay on the form — submitting is still possible */
      })
    return () => {
      cancelled = true
    }
  }, [isLoading, isAuthenticated, token, router])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!token || !dateOfBirth || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      await submitDateOfBirth(token, dateOfBirth)
      router.replace('/dashboard')
    } catch (err) {
      if (err instanceof ApiError) {
        const serverMessage =
          (err.data as { message?: string } | undefined)?.message || err.message
        setError(serverMessage || 'Something went wrong. Please try again.')
      } else {
        setError('Something went wrong. Please try again.')
      }
      setSubmitting(false)
    }
  }

  const handleLogout = () => {
    logout()
    router.replace('/login')
  }

  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-lg border border-border bg-card p-6 shadow-sm">
        <div className="flex items-start gap-3">
          <Cake className="mt-0.5 h-6 w-6 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <h1 className="text-lg font-semibold text-foreground">
              One thing before you continue
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              fwber is for adults only, and your account doesn&apos;t have a
              date of birth on file yet. Add it to keep using fwber — other
              members see your age, never your exact birth date.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="dateOfBirth"
              className="block text-sm font-medium text-foreground dark:text-muted-foreground"
            >
              Date of Birth
            </label>
            <input
              id="dateOfBirth"
              name="dateOfBirth"
              type="date"
              autoComplete="bday"
              required
              max={new Date().toISOString().split('T')[0]}
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
              className="relative mt-1 block w-full appearance-none rounded-md border border-border px-3 py-2 text-foreground placeholder-gray-500 focus:border-blue-500 focus:outline-none focus:ring-blue-500 sm:text-sm dark:border-border dark:bg-card dark:text-foreground dark:placeholder-gray-400"
            />
            <p className="mt-1.5 text-xs text-muted-foreground">
              You must be 18 or older. Once set, your date of birth can only
              be corrected by support.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-200"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !dateOfBirth}
            className="w-full rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? 'Saving…' : 'Save and continue'}
          </button>
        </form>

        <div className="mt-6 flex items-center justify-between border-t border-border pt-4 text-sm">
          <div className="space-x-4">
            <Link href="/contact" className="text-blue-600 hover:underline dark:text-blue-400">
              Contact support
            </Link>
            <Link href="/help" className="text-blue-600 hover:underline dark:text-blue-400">
              Help
            </Link>
          </div>
          <div className="flex items-center gap-4">
            <Link
              href="/settings/account"
              className="text-red-600 hover:underline dark:text-red-400"
            >
              Delete my account
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground"
            >
              <LogOut className="h-4 w-4" />
              Log out
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
