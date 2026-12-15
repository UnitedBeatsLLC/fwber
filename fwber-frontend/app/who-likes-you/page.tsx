'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import ProtectedRoute from '@/components/ProtectedRoute';
import { apiClient } from '@/lib/api/client';
import Image from 'next/image';
import { getAvatarUrl } from '@/lib/utils/avatar';
import { Lock, Sparkles } from 'lucide-react';

interface LikedUser {
  id: number;
  display_name?: string | null;
  name?: string | null;
  age?: number | null;
  photo_url?: string | null;
  avatar_url?: string | null;
  avatarUrl?: string | null;
  liked_at?: string;
  created_at?: string;
  /** Server-authoritative premium unblur flag (parity §7.5). */
  is_locked?: boolean;
}

interface WhoLikesResponse {
  users: LikedUser[];
  total: number;
  is_premium: boolean;
}

export default function WhoLikesYouPage() {
  const { token } = useAuth();
  const [likedUsers, setLikedUsers] = useState<LikedUser[]>([]);
  const [isPremium, setIsPremium] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchLikedUsers = async () => {
      if (!token) return;
      try {
        const { data } = await apiClient.get<WhoLikesResponse | { users: LikedUser[] } | LikedUser[]>(
          '/premium/who-likes-you',
        );

        if (data && 'users' in data && Array.isArray(data.users)) {
          setLikedUsers(data.users);
          setIsPremium(Boolean((data as WhoLikesResponse).is_premium));
        } else if (Array.isArray(data)) {
          setLikedUsers(data);
          // Legacy shape: entries carry no lock flag — treat as locked (free default).
          setIsPremium(false);
        } else {
          setLikedUsers([]);
        }
      } catch (error) {
        console.error('Failed to fetch liked users', error);
        setLikedUsers([]);
      } finally {
        setIsLoading(false);
      }
    };

    fetchLikedUsers();
  }, [token]);

  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-muted dark:bg-background py-8">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <h1 className="text-3xl font-bold text-foreground dark:text-foreground mb-6">
            {likedUsers.length > 0
              ? `${likedUsers.length} ${likedUsers.length === 1 ? "person likes" : "people like"} you`
              : "People who liked you"}
          </h1>

          {isLoading ? (
            <div className="flex justify-center py-12">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
            </div>
          ) : likedUsers.length > 0 ? (
            <>
              {!isPremium && (
                <div className="mb-6 rounded-lg border border-yellow-200 dark:border-yellow-700/40 bg-yellow-50 dark:bg-yellow-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-yellow-900 dark:text-yellow-100">
                    {likedUsers.length} {likedUsers.length === 1 ? 'person likes' : 'people like'} you.
                    Upgrade to see who.
                  </p>
                  <Link
                    href="/premium"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-yellow-500 hover:bg-yellow-600 text-white text-sm font-semibold px-4 py-2"
                  >
                    <Sparkles className="w-4 h-4" />
                    Upgrade to see
                  </Link>
                </div>
              )}
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
                {Array.isArray(likedUsers) && likedUsers.map((user) => {
                  const locked = user.is_locked ?? !isPremium;
                  const displayName = user.display_name || user.name || null;
                  const photo = user.photo_url || user.avatar_url || user.avatarUrl;

                  return (
                    <div key={user.id} className="bg-card dark:bg-card rounded-lg shadow overflow-hidden">
                      <div className="relative h-48 w-full">
                        <Image
                          src={getAvatarUrl(photo, displayName || 'User')}
                          alt={displayName || 'User'}
                          fill
                          className={`object-cover ${locked ? 'blur-md scale-105' : ''}`}
                        />
                        {locked && (
                          <div className="absolute inset-0 bg-black/30 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2">
                            <Lock className="w-6 h-6 text-white/90" />
                            <Link
                              href="/premium"
                              className="text-white font-semibold text-sm bg-black/60 hover:bg-black/80 px-3 py-1 rounded-full"
                            >
                              Upgrade to see
                            </Link>
                          </div>
                        )}
                      </div>
                      <div className="p-4">
                        <h3 className="font-semibold text-foreground dark:text-foreground">
                          {locked ? 'Someone' : (displayName || 'User')}
                          {!locked && user.age ? `, ${user.age}` : ''}
                        </h3>
                        <p className="text-sm text-muted-foreground">Liked you recently</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="text-center py-12 bg-card dark:bg-card rounded-lg shadow">
              <p className="text-muted-foreground text-lg">No new likes yet. Keep your profile updated!</p>
            </div>
          )}
        </div>
      </div>
    </ProtectedRoute>
  );
}
