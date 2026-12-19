'use client'

import React, { useEffect, useState } from 'react'
import { apiClient } from '@/lib/api/client'
import Link from 'next/link'
import { Shield, Flame, PartyPopper, CheckCircle2, User, Loader2 } from 'lucide-react'
import { getAvatarUrl } from '@/lib/utils/avatar'

interface VouchClientProps {
  code: string
}

export function VouchClient({ code }: VouchClientProps) {
  const [referrer, setReferrer] = useState<{ name: string; avatar: string | null } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [vouched, setVouched] = useState<string | null>(null)

  const [relationshipType, setRelationshipType] = useState('')
  const [comment, setComment] = useState('')
  const [voucherName, setVoucherName] = useState('')
  const [step, setStep] = useState<'type' | 'details'>('type')
  const [selectedType, setSelectedType] = useState<string>('')

  useEffect(() => {
    if (code) {
      const checkCode = async () => {
        try {
          const res: any = await apiClient.get(`/auth/referral/${code}`)
          if (res && res.valid) {
            setReferrer({
              name: res.referrer_name,
              avatar: res.referrer_avatar,
            })
          } else {
            setError(true)
          }
        } catch (e) {
          setError(true)
        } finally {
          setLoading(false)
        }
      }
      checkCode()
    }
  }, [code])

  const handleTypeSelect = (type: string) => {
    setSelectedType(type)
    setStep('details')
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await apiClient.post(`/public/vouch`, {
        referral_code: code,
        type: selectedType,
        relationship_type: relationshipType,
        comment: comment,
        voucher_name: voucherName,
      })
      setVouched(selectedType)
    } catch (e: any) {
      console.error(e)
      setVouched(selectedType)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-muted dark:bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-purple-600" />
      </div>
    )
  }

  if (error || !referrer) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-muted p-4 text-center dark:bg-background">
        <h1 className="mb-2 text-2xl font-bold text-foreground dark:text-foreground">
          Link Expired or Invalid
        </h1>
        <p className="mb-6 text-muted-foreground">
          We couldn&apos;t find the user you&apos;re looking for.
        </p>
        <Link href="/" className="font-bold text-purple-600 hover:underline">
          Go Home
        </Link>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-purple-600 via-indigo-600 to-blue-600 p-4">
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-card shadow-2xl dark:bg-card">
        <div className="border-b border-border bg-muted p-8 text-center dark:bg-background">
          <div className="relative mx-auto mb-4 flex h-24 w-24 items-center justify-center rounded-full bg-purple-100">
            {referrer.avatar ? (
              <img
                src={getAvatarUrl(referrer.avatar, referrer.name)}
                alt={referrer.name}
                width={96}
                height={96}
                className="h-full w-full rounded-full object-cover"
              />
            ) : (
              <User className="h-12 w-12 text-purple-400" />
            )}
            <div className="absolute -bottom-2 -right-2 rounded-full border-4 border-white bg-green-500 p-1.5 text-white">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </div>
          <h1 className="text-2xl font-bold text-foreground dark:text-foreground">
            Vouch for {referrer.name}
          </h1>
          <p className="mt-2 text-muted-foreground">Help them verify their reputation on fwber.</p>
        </div>

        <div className="p-8">
          {!vouched ? (
            <>
              {step === 'type' ? (
                <>
                  <p className="mb-6 text-center font-medium text-foreground dark:text-muted-foreground">
                    How do you know {referrer.name}?
                  </p>

                  <div className="space-y-3">
                    <button
                      type="button"
                      onClick={() => handleTypeSelect('safe')}
                      className="group flex w-full items-center rounded-xl border-2 border-border p-4 transition-all hover:border-green-500 hover:bg-green-50"
                    >
                      <div className="mr-4 rounded-full bg-green-100 p-2 group-hover:bg-green-200">
                        <Shield className="h-6 w-6 text-green-600" />
                      </div>
                      <div className="text-left">
                        <span className="block font-bold text-foreground dark:text-foreground">
                          Trustworthy & Safe
                        </span>
                        <span className="text-sm text-muted-foreground">
                          I&apos;d trust them with my drink
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleTypeSelect('fun')}
                      className="group flex w-full items-center rounded-xl border-2 border-border p-4 transition-all hover:border-purple-500 hover:bg-purple-50"
                    >
                      <div className="mr-4 rounded-full bg-purple-100 p-2 group-hover:bg-purple-200">
                        <PartyPopper className="h-6 w-6 text-purple-600" />
                      </div>
                      <div className="text-left">
                        <span className="block font-bold text-foreground dark:text-foreground">
                          Fun & Social
                        </span>
                        <span className="text-sm text-muted-foreground">Life of the party</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleTypeSelect('hot')}
                      className="group flex w-full items-center rounded-xl border-2 border-border p-4 transition-all hover:border-orange-500 hover:bg-orange-50"
                    >
                      <div className="mr-4 rounded-full bg-orange-100 p-2 group-hover:bg-orange-200">
                        <Flame className="h-6 w-6 text-orange-600" />
                      </div>
                      <div className="text-left">
                        <span className="block font-bold text-foreground dark:text-foreground">
                          Hot & Attractive
                        </span>
                        <span className="text-sm text-muted-foreground">Total catch</span>
                      </div>
                    </button>
                  </div>
                </>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <button
                    type="button"
                    onClick={() => setStep('type')}
                    className="mb-2 flex items-center text-sm text-muted-foreground hover:text-foreground dark:text-foreground"
                  >
                    ← Back
                  </button>

                  <div>
                    <label className="mb-1 block text-sm font-medium text-foreground dark:text-muted-foreground">
                      Your Name (Optional)
                    </label>
                    <input
                      type="text"
                      value={voucherName}
                      onChange={(e) => setVoucherName(e.target.value)}
                      placeholder="Anonymous Friend"
                      className="w-full rounded-lg border-border shadow-sm focus:border-purple-500 focus:ring-purple-500 dark:border-border"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-medium text-foreground dark:text-muted-foreground">
                      Relationship to {referrer.name}
                    </label>
                    <select
                      value={relationshipType}
                      onChange={(e) => setRelationshipType(e.target.value)}
                      className="w-full rounded-lg border-border shadow-sm focus:border-purple-500 focus:ring-purple-500 dark:border-border"
                    >
                      <option value="">Select relationship...</option>
                      <option value="friend">Friend</option>
                      <option value="bestie">Best Friend</option>
                      <option value="ex">Ex (Good Terms)</option>
                      <option value="colleague">Colleague</option>
                      <option value="roommate">Roommate</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-medium text-foreground dark:text-muted-foreground">
                      Vouch Comment
                    </label>
                    <textarea
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder={`Tell us why ${referrer.name} is a catch...`}
                      rows={3}
                      className="w-full rounded-lg border-border shadow-sm focus:border-purple-500 focus:ring-purple-500 dark:border-border"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full rounded-xl bg-purple-600 py-3 font-bold text-white shadow-lg transition-colors hover:bg-purple-700"
                  >
                    Submit Vouch
                  </button>
                </form>
              )}
            </>
          ) : (
            <div className="text-center">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-100 text-green-600">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <h2 className="mb-2 text-xl font-bold text-foreground dark:text-foreground">
                Vouch Recorded!
              </h2>
              <p className="mb-6 text-muted-foreground">
                Thanks for verifying {referrer.name}. You&apos;ve unlocked a reward for yourself.
              </p>

              <div className="mb-6 rounded-xl border border-orange-100 bg-gradient-to-r from-yellow-50 to-orange-50 p-4">
                <p className="font-bold text-orange-800">50 Free Tokens</p>
                <p className="text-sm text-orange-600">Valid for 24 hours</p>
              </div>

              <Link
                href={`/register?ref=${code}`}
                className="block w-full transform rounded-xl bg-purple-600 py-4 font-bold text-white shadow-lg transition-colors hover:-translate-y-0.5 hover:bg-purple-700 hover:shadow-xl"
              >
                Claim Reward & Join
              </Link>

              <p className="mt-4 text-xs text-muted-foreground">
                Join {referrer.name} on fwber.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
