'use client'

import { useState, useEffect, useCallback } from 'react'
import Image from 'next/image';
import { getAvatarUrl } from '@/lib/utils/avatar';
import { useAuth } from '@/lib/auth-context'
import ProtectedRoute from '@/components/ProtectedRoute'
import { getMutualMatches, unmatchMatch, type Match } from '@/lib/api/matches'
import { RelationshipTier } from '@/lib/relationshipTiers'
import RelationshipTierBadge from '@/components/RelationshipTierBadge'
import { useConfirmDialog } from '@/components/ConfirmDialog'
import { MessageCircle, Heart, Calendar, MapPin, Search, UserMinus } from 'lucide-react'
import Link from 'next/link'

interface MatchWithTierData extends Match {
  tierData: {
    tier: RelationshipTier
    messagesExchanged: number
    daysConnected: number
    hasMetInPerson: boolean
    lastMessageAt: string | null
  }
}

export default function MatchesDashboardPage() {
  const { token } = useAuth()
  const [matches, setMatches] = useState<MatchWithTierData[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | RelationshipTier>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [unmatchingId, setUnmatchingId] = useState<number | null>(null)
  const { confirmAction, ConfirmDialog } = useConfirmDialog()

  const loadMatches = useCallback(async () => {
    if (!token) return

    try {
      setIsLoading(true)
      setError(null)
      const matchesData = await getMutualMatches()
      
      // Simulate tier data - in real app, fetch from backend
      const matchesWithTierData: MatchWithTierData[] = matchesData.map((match, index) => ({
        ...match,
        tierData: {
          tier: [
            RelationshipTier.MATCHED,
            RelationshipTier.MATCHED,
            RelationshipTier.CONNECTED,
            RelationshipTier.CONNECTED,
            RelationshipTier.ESTABLISHED,
            RelationshipTier.VERIFIED
          ][index % 6],
          messagesExchanged: [5, 8, 15, 25, 75, 150][index % 6],
          daysConnected: [1, 2, 3, 5, 10, 30][index % 6],
          hasMetInPerson: index % 6 === 5,
          lastMessageAt: new Date(Date.now() - (index * 3600000)).toISOString()
        }
      }))
      
      setMatches(matchesWithTierData)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load matches')
    } finally {
      setIsLoading(false)
    }
  }, [token])

  useEffect(() => {
    if (token) {
      loadMatches()
    }
  }, [token, loadMatches])

  const filteredMatches = matches.filter(match => {
    const matchesFilter = filter === 'all' || match.tierData.tier === filter
    const matchesSearch = !searchQuery || 
      (match.profile?.display_name?.toLowerCase().includes(searchQuery.toLowerCase()))
    return matchesFilter && matchesSearch
  })

  const handleUnmatch = (match: MatchWithTierData) => {
    if (match.matchId == null) return
    const name = match.profile?.display_name || 'this person'
    confirmAction({
      title: 'Unmatch?',
      message: `Remove your match with ${name}. They will disappear from your matches. You can match again later if you both like each other.`,
      confirmLabel: 'Unmatch',
      variant: 'destructive',
      onConfirm: async () => {
        try {
          setUnmatchingId(match.matchId!)
          await unmatchMatch(match.matchId!)
          setMatches(prev => prev.filter(m => m.matchId !== match.matchId))
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to unmatch')
        } finally {
          setUnmatchingId(null)
        }
      },
    })
  }

  const getTierCounts = () => {
    const counts = {
      [RelationshipTier.MATCHED]: 0,
      [RelationshipTier.CONNECTED]: 0,
      [RelationshipTier.ESTABLISHED]: 0,
      [RelationshipTier.VERIFIED]: 0
    }
    matches.forEach(match => {
      if (match.tierData.tier !== RelationshipTier.DISCOVERY) {
        counts[match.tierData.tier]++
      }
    })
    return counts
  }

  const tierCounts = getTierCounts()

  if (isLoading) {
    return (
      <ProtectedRoute>
        <div className="min-h-screen flex items-center justify-center">
          <div className="animate-spin rounded-full h-32 w-32 border-b-2 border-purple-500"></div>
        </div>
      </ProtectedRoute>
    )
  }

  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-muted dark:bg-background">
        {/* Header */}
        <header className="bg-card dark:bg-background border-b border-border dark:border-border dark:dark:border-border">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <h1 className="text-3xl font-bold text-foreground dark:text-foreground">
                  My Matches
                </h1>
                <p className="text-muted-foreground dark:text-muted-foreground mt-1">
                  {matches.length} {matches.length === 1 ? 'connection' : 'connections'}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <Link
                  href="/matches"
                  className="bg-purple-600 text-white px-4 py-2 rounded-lg hover:bg-purple-700 transition-colors flex items-center gap-2"
                >
                  <Heart className="w-4 h-4" />
                  <span>Find Matches</span>
                </Link>
              </div>
            </div>
          </div>
        </header>

        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          {/* Stats Overview */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
            <div className="bg-blue-100 dark:bg-blue-900/30 rounded-lg p-4 border border-blue-200 dark:border-blue-700">
              <div className="text-2xl font-bold text-blue-900 dark:text-blue-100">
                {tierCounts[RelationshipTier.MATCHED]}
              </div>
              <div className="text-sm text-blue-700 dark:text-blue-300">💫 Matched</div>
            </div>
            <div className="bg-purple-100 dark:bg-purple-900/30 rounded-lg p-4 border border-purple-200 dark:border-purple-700">
              <div className="text-2xl font-bold text-purple-900 dark:text-purple-100">
                {tierCounts[RelationshipTier.CONNECTED]}
              </div>
              <div className="text-sm text-purple-700 dark:text-purple-300">💬 Connected</div>
            </div>
            <div className="bg-pink-100 dark:bg-pink-900/30 rounded-lg p-4 border border-pink-200 dark:border-pink-700">
              <div className="text-2xl font-bold text-pink-900 dark:text-pink-100">
                {tierCounts[RelationshipTier.ESTABLISHED]}
              </div>
              <div className="text-sm text-pink-700 dark:text-pink-300">❤️ Established</div>
            </div>
            <div className="bg-green-100 dark:bg-green-900/30 rounded-lg p-4 border border-green-200 dark:border-green-700">
              <div className="text-2xl font-bold text-green-900 dark:text-green-100">
                {tierCounts[RelationshipTier.VERIFIED]}
              </div>
              <div className="text-sm text-green-700 dark:text-green-300">✅ Verified</div>
            </div>
          </div>

          {/* Filters */}
          <div className="bg-card dark:bg-background rounded-lg border border-border dark:border-border dark:dark:border-border p-4 mb-6">
            <div className="flex flex-col md:flex-row gap-4">
              {/* Search */}
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
                <input
                  type="text"
                  placeholder="Search matches..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 border border-border dark:border-border rounded-lg bg-card dark:bg-card text-foreground dark:text-foreground focus:ring-2 focus:ring-purple-500"
                />
              </div>

              {/* Tier Filter */}
              <div className="flex gap-2 flex-wrap">
                <button type="button"
                  onClick={() => setFilter('all')}
                  className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                    filter === 'all'
                      ? 'bg-purple-600 text-white'
                      : 'bg-muted dark:bg-card text-foreground dark:text-muted-foreground hover:bg-muted dark:hover:dark:bg-muted'
                  }`}
                >
                  All
                </button>
                <button type="button"
                  onClick={() => setFilter(RelationshipTier.MATCHED)}
                  className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                    filter === RelationshipTier.MATCHED
                      ? 'bg-blue-600 text-white'
                      : 'bg-muted dark:bg-card text-foreground dark:text-muted-foreground hover:bg-muted dark:hover:dark:bg-muted'
                  }`}
                >
                  💫 Matched
                </button>
                <button type="button"
                  onClick={() => setFilter(RelationshipTier.CONNECTED)}
                  className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                    filter === RelationshipTier.CONNECTED
                      ? 'bg-purple-600 text-white'
                      : 'bg-muted dark:bg-card text-foreground dark:text-muted-foreground hover:bg-muted dark:hover:dark:bg-muted'
                  }`}
                >
                  💬 Connected
                </button>
                <button type="button"
                  onClick={() => setFilter(RelationshipTier.ESTABLISHED)}
                  className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                    filter === RelationshipTier.ESTABLISHED
                      ? 'bg-pink-600 text-white'
                      : 'bg-muted dark:bg-card text-foreground dark:text-muted-foreground hover:bg-muted dark:hover:dark:bg-muted'
                  }`}
                >
                  ❤️ Established
                </button>
              </div>
            </div>
          </div>

          {/* Error State */}
          {error && (
            <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-700 rounded-lg p-4 mb-6">
              <div className="text-red-800 dark:text-red-200 font-medium">{error}</div>
            </div>
          )}

          {/* Matches Grid */}
          {filteredMatches.length === 0 ? (
            <div className="text-center py-12">
              <div className="text-muted-foreground text-6xl mb-4">💔</div>
              <h3 className="text-xl font-semibold text-foreground dark:text-foreground mb-2">
                No matches found
              </h3>
              <p className="text-muted-foreground dark:text-muted-foreground">
                {searchQuery ? 'Try adjusting your search' : 'Start swiping to find connections!'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredMatches.map((match) => (
                <div
                  key={match.id}
                  className="bg-card dark:bg-background rounded-lg border border-border dark:border-border dark:dark:border-border overflow-hidden hover:shadow-lg transition-shadow"
                >
                  {/* Photo */}
                  <div className="relative aspect-square bg-gradient-to-br from-blue-400 to-purple-500">
                    {match.profile?.photos?.[0] ? (
                      <Image
                        src={getAvatarUrl(match.profile.photos[0].url, match.profile.display_name)}
                        alt={match.profile.display_name || 'Profile'}
                        fill
                        className="object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-white text-4xl">
                        {match.profile?.display_name?.[0] || '?'}
                      </div>
                    )}
                    
                    {/* Tier Badge */}
                    <div className="absolute top-3 right-3">
                      <RelationshipTierBadge
                        tier={match.tierData.tier}
                        compact={true}
                      />
                    </div>
                  </div>

                  {/* Info */}
                  <div className="p-4">
                    <div className="flex items-start justify-between mb-3">
                      <div className="flex-1">
                        <h3 className="font-bold text-lg text-foreground dark:text-foreground">
                          {match.profile?.display_name || 'Anonymous'}
                        </h3>
                        {match.profile?.age && (
                          <p className="text-sm text-muted-foreground dark:text-muted-foreground">
                            {match.profile.age} years old
                          </p>
                        )}
                      </div>
                      <div className="text-sm font-semibold text-purple-600 dark:text-purple-400">
                        {/* F3: compatibilityScore is already 0–100 (the canonical
                            pair score). The old *100 assumed a 0–1 fraction and,
                            combined with the hardcoded 0 upstream, rendered 0%. */}
                        {Math.round(match.compatibilityScore)}%
                      </div>
                    </div>

                    {/* Location */}
                    {match.profile?.location?.city && (
                      <div className="flex items-center gap-1.5 text-sm text-muted-foreground dark:text-muted-foreground mb-3">
                        <MapPin className="w-4 h-4" />
                        <span>
                          {match.profile.location.city}
                          {match.profile.location.state && `, ${match.profile.location.state}`}
                        </span>
                      </div>
                    )}

                    {/* Stats */}
                    <div className="flex items-center gap-4 text-xs text-muted-foreground dark:text-muted-foreground mb-4">
                      <div className="flex items-center gap-1">
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>{match.tierData.messagesExchanged} msgs</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>{match.tierData.daysConnected}d</span>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex gap-2">
                      <Link
                        href={`/messages?userId=${match.id}`}
                        className="flex-1 bg-purple-600 text-white py-2 rounded-lg hover:bg-purple-700 transition-colors text-sm font-medium text-center"
                      >
                        Message
                      </Link>
                      <Link
                        href={`/profile/${match.id}`}
                        className="flex-1 bg-muted dark:bg-card text-foreground dark:text-muted-foreground py-2 rounded-lg hover:bg-muted dark:hover:dark:bg-muted transition-colors text-sm font-medium text-center"
                      >
                        View Profile
                      </Link>
                      {match.matchId != null && (
                        <button
                          type="button"
                          onClick={() => handleUnmatch(match)}
                          disabled={unmatchingId === match.matchId}
                          aria-label={`Unmatch ${match.profile?.display_name || 'match'}`}
                          className="bg-muted dark:bg-card text-red-600 dark:text-red-400 px-3 py-2 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors text-sm font-medium disabled:opacity-50"
                          title="Unmatch"
                        >
                          <UserMinus className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </main>
        {ConfirmDialog}
      </div>
    </ProtectedRoute>
  )
}
