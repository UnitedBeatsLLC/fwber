import { useState, useEffect, useRef } from 'react'
import { useAuth } from '@/lib/auth-context'
import { apiClient } from '@/lib/api/client'

export interface Transaction {
  id: number
  amount: string
  type: string
  description: string
  created_at: string
}

export interface WalletData {
  balance: string
  referral_code: string
  wallet_address: string | null
  transactions: Transaction[]
  referral_count: number
  golden_tickets_remaining: number
  treasury_address?: string
  mint_address?: string
}

export function useWallet() {
  const [data, setData] = useState<WalletData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // account-scoped data — no fetch for anonymous visitors (401-avoidance, 2026-12-09)
  const { token } = useAuth()

  const fetchWallet = async () => {
    if (!token) {
      // anonymous: nothing to load — settle the spinner instead of 401ing /wallet
      setLoading(false)
      return
    }
    try {
      setLoading(true)
      const response = await apiClient.get<WalletData>('/wallet')
      setData(response.data)
    } catch (err) {
      setError('Failed to load wallet data')
    } finally {
      setLoading(false)
    }
  }

  const updateAddress = async (address: string) => {
    await apiClient.post('/wallet/address', { wallet_address: address })
    fetchWallet()
  }

  // R2: depend on the token. This effect used to fire exactly once on
  // mount; on a cold page load the auth context may not have restored
  // the token yet, fetchWallet settled empty, and the wallet NEVER
  // loaded for the life of the page (Council's "1 FWB" came from this
  // race). Refetch when the token arrives; skip if we already have data
  // for this token.
  const fetchedForTokenRef = useRef<string | null>(null)
  useEffect(() => {
    if (!token) {
      // Anonymous: settle the spinner (no fetch — 401-avoidance).
      setLoading(false)
      return
    }
    if (fetchedForTokenRef.current === token) return
    fetchedForTokenRef.current = token
    fetchWallet()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  return { data, loading, error, updateAddress, refresh: fetchWallet }
}
