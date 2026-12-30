import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import prisma from '../lib/prisma.js';
import { createNotification } from './notifications.js';
import { pushMatchNotification, pushNotification } from '../socket.js';
import { filePathToUrl } from '../lib/photos.js';
import { checkAndUnlockAchievements } from '../lib/achievements.js';
import { computePairScore, scorePairProfiles, componentAttainment } from '../services/CompatibilityService.js';

const router = Router();

/**
 * GET /api/matches - Get potential matches for the authenticated user
 * Query params: limit, offset, min_score, max_distance
 */
router.get('/', authenticate, async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const limit = parseInt(req.query.limit as string) || 20;
    const offset = parseInt(req.query.offset as string) || 0;
    const userLat = req.query.latitude ? parseFloat(String(req.query.latitude)) : null;
    const userLng = req.query.longitude ? parseFloat(String(req.query.longitude)) : null;
    const requestedFilters = {
      smoking: typeof req.query.smoking === 'string' ? req.query.smoking : '',
      drinking: typeof req.query.drinking === 'string' ? req.query.drinking : '',
      body_type: typeof req.query.body_type === 'string' ? req.query.body_type : '',
      height_min: req.query.height_min ? parseInt(String(req.query.height_min), 10) : null,
      interests: parseCsvParam(req.query.interests),
      cannabis: typeof req.query.cannabis === 'string' ? req.query.cannabis : '',
      diet: typeof req.query.diet === 'string' ? req.query.diet : '',
      has_pets: parseBooleanParam(req.query.has_pets),
      has_children: parseBooleanParam(req.query.has_children),
      wants_children: parseBooleanParam(req.query.wants_children),
      politics: typeof req.query.politics === 'string' ? req.query.politics : '',
      religion: typeof req.query.religion === 'string' ? req.query.religion : '',
      zodiac: typeof req.query.zodiac === 'string' ? req.query.zodiac : '',
      hair_color: typeof req.query.hair_color === 'string' ? req.query.hair_color : '',
      eye_color: typeof req.query.eye_color === 'string' ? req.query.eye_color : '',
      skin_tone: typeof req.query.skin_tone === 'string' ? req.query.skin_tone : '',
      ethnicity: typeof req.query.ethnicity === 'string' ? req.query.ethnicity : '',
      facial_hair: typeof req.query.facial_hair === 'string' ? req.query.facial_hair : '',
      fitness_level: typeof req.query.fitness_level === 'string' ? req.query.fitness_level : '',
      clothing_style: typeof req.query.clothing_style === 'string' ? req.query.clothing_style : '',
      dominant_hand: typeof req.query.dominant_hand === 'string' ? req.query.dominant_hand : '',
      tattoos: parseBooleanParam(req.query.tattoos),
      piercings: parseBooleanParam(req.query.piercings),
    };

    // Exclude existing matches and self
    const existingMatches = await prisma.matches.findMany({
      where: { OR: [{ user1_id: userId }, { user2_id: userId }] },
      select: { user1_id: true, user2_id: true },
    });
    const excludeIds = new Set<string>([userId.toString()]);
    existingMatches.forEach((m: any) => { excludeIds.add(m.user1_id.toString()); excludeIds.add(m.user2_id.toString()); });

    // Get current user's profile for preference matching
    const myProfile = await prisma.user_profiles.findFirst({ where: { user_id: userId } });
    const myPrefs: any = parseJson(myProfile?.preferences);
    const myInterests: string[] = parseArr(myProfile?.interests);
    const myLookingFor: string[] = parseArr(myProfile?.looking_for);
    const myGender = myProfile?.gender;
    const myOrientation = myProfile?.sexual_orientation;
    const myAge = myProfile?.date_of_birth
      ? new Date().getFullYear() - new Date(myProfile.date_of_birth as any).getFullYear()
      : null;

    // Preference ranges
    const prefMinAge = myPrefs?.age_min || 18;
    const prefMaxAge = myPrefs?.age_max || 99;

    // Fetch the FULL eligible candidate pool. Scoring and ranking must run
    // over every eligible member BEFORE pagination: the previous
    // `take: limit * 5, skip: offset` sliced the pool in DB order before
    // scoring, so eligible members positioned beyond that slice could never
    // surface at any page size (Dec 23, 2026 validation-prep finding — the
    // two newest accounts were invisible to each other at default limits).
    // Eligibility itself is unchanged: the where clause still excludes self
    // and existing matches, and requested filters still apply below.
    const candidates = await prisma.users.findMany({
      where: {
        id: { notIn: Array.from(excludeIds).map((id) => BigInt(id)) },
        user_profiles: { some: {} },
      },
      include: {
        user_profiles: true,
        photos: { where: { is_private: false }, orderBy: { is_primary: 'desc' as const }, take: 5 },
      },
    });

    // The viewer's own public photo count — needed when a candidate is the
    // canonical (lower-id) viewer for the pair score (F3). Degrades to 0:
    // a count failure must never take the whole deck down.
    let myPhotoCount = 0;
    try {
      myPhotoCount = await prisma.photos.count({
        where: { user_id: userId, is_private: false },
      });
    } catch { myPhotoCount = 0; }

    let scored = candidates
      .filter((u: any) => {
        const p = (Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles) || {};
        return matchesRequestedFilters(p, requestedFilters);
      })
      .map((u: any) => {
      const p = (Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles) || {};
      const theirAge = p.date_of_birth
        ? new Date().getFullYear() - new Date(p.date_of_birth as any).getFullYear()
        : null;
      const theirGender = p.gender || null;
      const theirInterests: string[] = parseArr(p.interests);
      const sharedInterests = myInterests.filter(i => theirInterests.includes(i));
      const theirPhotos: any[] = Array.isArray(u.photos) ? u.photos : [];

      // F3: the compatibility score comes from the ONE canonical scorer
      // (services/CompatibilityService), in canonical pair order (lower user
      // id as viewer), so the deck shows the same number as every other
      // surface. The deck previously computed a viewer-perspective variant
      // inline while insights/history/stored scores all disagreed.
      const pair = BigInt(u.id) < userId
        ? scorePairProfiles(p, myProfile || {}, myPhotoCount)
        : scorePairProfiles(myProfile || {}, p, theirPhotos.length);
      const score = pair.score;

      // Display distance only (request coords vs candidate) — not a score input.
      let distanceMeters = 0;
      if (userLat && userLng && p.location_latitude && p.location_longitude) {
        const R = 6371;
        const dLat = ((Number(p.location_latitude) - userLat) * Math.PI) / 180;
        const dLon = ((Number(p.location_longitude) - userLng) * Math.PI) / 180;
        const a = Math.sin(dLat / 2) ** 2 + Math.cos((userLat * Math.PI) / 180) * Math.cos((Number(p.location_latitude) * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
        distanceMeters = Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 1000);
      }

      return {
        id: Number(u.id),
        name: p.display_name || u.name || 'Anonymous',
        display_name: p.display_name || u.name || 'Anonymous',
        email: null,
        avatarUrl: p.avatar_url || null,
        bio: p.bio || null,
        locationDescription: p.location_description || null,
        distance: Math.round(distanceMeters * 0.000621371 * 10) / 10, // miles with 1 decimal
      distanceMeters,
        compatibilityScore: score,
        score: score,
        lastSeenAt: u.last_seen_at?.toISOString() || null,
        age: theirAge,
        gender: theirGender,
        is_verified: p.is_verified || false,
        voice_intro_url: p.voice_intro_url || null,
        photos: (u.photos || []).map((photo: any) => ({
          id: Number(photo.id),
          url: filePathToUrl(photo.file_path || photo.url),
          is_private: photo.is_private || false,
          is_primary: photo.is_primary || false,
        })),
        shared_interests: sharedInterests,
        shared_interest_count: sharedInterests.length,
      };
    });

    // Sort by score descending, THEN paginate the ranked list. (Offset
    // previously skipped unscored rows in DB order inside the pool query;
    // it now pages through the ranked result, which is the only ordering
    // pagination can meaningfully apply to. First-page results — offset 0,
    // the deck's initial load — are unchanged for any pool the old slice
    // would have fully contained.)
    scored.sort((a, b) => b.compatibilityScore - a.compatibilityScore);

    res.json({ matches: scored.slice(offset, offset + limit), total: scored.length });
  } catch (error: any) {
    console.error('[Matches] Error fetching matches:', error.message);
    res.json({ matches: [], total: 0 });
  }
});

/**
 * POST /api/matches/action - Perform match action (like, pass, super_like)
 */
router.post('/action', authenticate, async (req: any, res) => {
  try {
    // Standardize IDs
    const userId = BigInt(req.user.id);
    const targetUserIdRaw = (req.body || {}).target_user_id || (req.body || {}).targetUserId;
    const action = ((req.body || {}).action || "") as string;

    if (!targetUserIdRaw || !action) {
      return res.status(400).json({ message: 'target_user_id and action are required' });
    }

    const targetId = BigInt(targetUserIdRaw);

    if (action === 'pass') {
      return res.json({ action: 'pass', is_match: false, message: 'Passed' });
    }

    // Check if target user already liked current user
    const existingLike = await prisma.matches.findFirst({
      where: {
        OR: [
          { user1_id: targetId, user2_id: userId },
          { user1_id: userId, user2_id: targetId },
        ],
      },
    });

    if (existingLike) {
      // Mutual match - update status to accepted, and store the canonical
      // pair score (F3) instead of leaving the like-time placeholder.
      const pair = await computePairScore(userId, targetId).catch(() => null);
      await prisma.matches.update({
        where: { id: existingLike.id },
        data: {
          status: 'accepted',
          is_active: true,
          ...(pair ? { match_score: pair.score } : {}),
        },
      });

      // Notify both users
      const userName = (await prisma.users.findUnique({ where: { id: userId }, select: { name: true } }))?.name || 'Someone';
      const targetName = (await prisma.users.findUnique({ where: { id: targetId }, select: { name: true } }))?.name || 'Someone';
      await createNotification(targetId, 'New Match!', `You matched with ${userName}!`);
      await createNotification(userId, 'New Match!', `You matched with ${targetName}!`);
      // Push real-time match notification via Socket.io
      pushMatchNotification(Number(userId), Number(targetId), {
        type: 'new_match',
        message: "It's a match!",
        match_id: Number(existingLike.id),
      });

// Check achievements for both users (first match, etc.)
        checkAndUnlockAchievements(userId).catch(() => {});
        checkAndUnlockAchievements(targetId).catch(() => {});

      return res.json({
        action,
        is_match: true,
        message: "It's a match!",
        match_id: Number(existingLike.id),
      });
    }

    // Create new match entry (pending - waiting for other user).
    // F3: store the canonical computed pair score — the old placeholder
    // (50, or 100 for super_like) is what later surfaced as the bogus 55%
    // (insights clamp) and the dashboard's phantom values.
    const pair = await computePairScore(userId, targetId).catch(() => null);
    const match = await prisma.matches.create({
      data: {
        user1_id: userId,
        user2_id: targetId,
        status: 'pending',
        match_score: pair?.score ?? 20,
        created_at: new Date(),
      },
    });

    // Record the action in match_actions for who-likes-you tracking
    try {
      await prisma.match_actions.create({
        data: {
          user_id: userId,
          target_user_id: targetId,
          action: action as any,
          created_at: new Date(),
        },
      });
    } catch (_) {}

    res.json({
      action,
      is_match: false,
      message: action === 'super_like' ? 'Super liked!' : 'Liked!',
      match_id: Number(match.id),
    });
  } catch (error: any) {
    console.error('[Matches] Error performing action:', error.message);
    res.status(500).json({ message: 'Failed to perform action' });
  }
});

/**
 * First-move window (parity spec rows 52-53): a fresh match has 24h to
 * produce its first message or it lapses. Mirrors
 * fwber-frontend/lib/match-window.ts — keep the rule identical.
 *
 * Friend chats have no first-move window. A thread with any message is open.
 * A missing/unparseable created_at fails OPEN — never expire on missing data.
 *
 * "Extend match" is deliberately not modelled here: without a real extend
 * endpoint an Extend affordance would be a lie, and paid extends are T3 billing.
 */
const MATCH_WINDOW_MS = 24 * 60 * 60 * 1000;

function firstMoveWindow(entry: { relationship_type?: string; created_at?: string | null; last_message?: unknown }) {
  const closed = { expires_at: null, is_expired: false, first_move_window_ms: null };
  if (entry.relationship_type !== 'match') return closed;
  if (entry.last_message) return closed;
  const createdMs = entry.created_at ? Date.parse(entry.created_at) : NaN;
  if (!Number.isFinite(createdMs)) return closed;
  const expiresAt = createdMs + MATCH_WINDOW_MS;
  const msRemaining = expiresAt - Date.now();
  return {
    expires_at: new Date(expiresAt).toISOString(),
    is_expired: msRemaining <= 0,
    first_move_window_ms: Math.max(0, msRemaining),
  };
}
/**
 * GET /api/matches/established - Get mutual/established matches AND accepted friends
 * GET /api/matches/accepted - Alias for established
 *
 * Why accepted friendships are merged here (and bidirectional blocks excluded):
 * `/messages` (`getConversations`) reads `/api/matches/established` as its canonical
 * 1-on-1 conversation roster. Previously, accepted friends from `/friends` were
 * omitted (causing `/messages?user=<friendId>` to show an empty list) and `photos`
 * / `current_emotion` / `last_message` were missing from `other_user.profile`,
 * causing every conversation row to display "No messages yet" and lose avatars.
 */
router.get(['/established', '/accepted'], authenticate, async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const myIdStr = userId.toString();

    const [blockRows, mutualMatches, acceptedFriendships] = await Promise.all([
      prisma.blocks.findMany({
        where: { OR: [{ blocker_id: userId }, { blocked_id: userId }] },
        select: { blocker_id: true, blocked_id: true },
      }).catch(() => []),
      prisma.matches.findMany({
        where: {
          OR: [{ user1_id: userId }, { user2_id: userId }],
          status: 'accepted',
          is_active: true,
        },
        include: {
          users_matches_user1_idTousers: {
            include: {
              user_profiles: true,
              photos: {
                where: { is_private: false },
                orderBy: { is_primary: 'desc' as const },
                take: 5,
              },
            },
          },
          users_matches_user2_idTousers: {
            include: {
              user_profiles: true,
              photos: {
                where: { is_private: false },
                orderBy: { is_primary: 'desc' as const },
                take: 5,
              },
            },
          },
        },
        orderBy: { last_message_at: 'desc' },
      }),
      prisma.friends.findMany({
        where: {
          OR: [{ user_id: userId }, { friend_id: userId }],
          status: 'accepted',
        },
        include: {
          users_friends_user_idTousers: {
            include: {
              user_profiles: true,
              photos: {
                where: { is_private: false },
                orderBy: { is_primary: 'desc' as const },
                take: 5,
              },
            },
          },
          users_friends_friend_idTousers: {
            include: {
              user_profiles: true,
              photos: {
                where: { is_private: false },
                orderBy: { is_primary: 'desc' as const },
                take: 5,
              },
            },
          },
        },
        orderBy: { created_at: 'desc' },
      }).catch(() => []),
    ]);

    const blockedSet = new Set<string>();
    for (const b of blockRows as any[]) {
      const other = b.blocker_id?.toString() === myIdStr ? b.blocked_id?.toString() : b.blocker_id?.toString();
      if (other) blockedSet.add(other);
    }

    const formatOtherUser = (otherUser: any) => {
      const rawProfile = otherUser?.user_profiles;
      const profile = Array.isArray(rawProfile) ? rawProfile[0] || {} : (rawProfile || {});
      const mappedPhotos = (otherUser?.photos || []).map((p: any) => ({
        id: Number(p.id),
        url: filePathToUrl(p.file_path || p.url),
        is_private: p.is_private || false,
        is_primary: p.is_primary || false,
      }));
      const avatarUrl = profile.avatar_url ? filePathToUrl(profile.avatar_url) : (mappedPhotos[0]?.url || null);
      const profilePhotos = mappedPhotos.length > 0
        ? mappedPhotos
        : (avatarUrl ? [{ id: 0, url: avatarUrl, is_private: false, is_primary: true }] : []);

      return {
        id: Number(otherUser?.id),
        name: otherUser?.name || 'Anonymous',
        email: otherUser?.email || '',
        last_seen_at: otherUser?.last_seen_at?.toISOString() || null,
        is_verified: profile.is_verified || false,
        profile: {
          display_name: profile.display_name || otherUser?.name || 'Anonymous',
          bio: profile.bio || null,
          date_of_birth: profile.date_of_birth?.toISOString?.() || null,
          gender: profile.gender || null,
          age: profile.date_of_birth
            ? new Date().getFullYear() - new Date(profile.date_of_birth as any).getFullYear()
            : null,
          current_emotion: (profile.current_emotion || 'neutral').toLowerCase(),
          looking_for: profile.looking_for || [],
          location_latitude: profile.location_latitude ? Number(profile.location_latitude) : null,
          location_longitude: profile.location_longitude ? Number(profile.location_longitude) : null,
          location_description: profile.location_description || null,
          avatar_url: avatarUrl,
          occupation: profile.occupation || null,
          interests: profile.interests || [],
          photos: profilePhotos,
        },
        photos: profilePhotos,
      };
    };

    const byPartnerId = new Map<string, any>();

    for (const match of mutualMatches) {
      const isUser1 = match.user1_id.toString() === myIdStr;
      const otherUser = isUser1
        ? match.users_matches_user2_idTousers
        : match.users_matches_user1_idTousers;
      if (!otherUser?.id) continue;
      const partnerIdStr = otherUser.id.toString();
      if (blockedSet.has(partnerIdStr)) continue;

      byPartnerId.set(partnerIdStr, {
        id: Number(match.id),
        status: match.status || 'accepted',
        relationship_type: 'match',
        is_active: match.is_active ?? true,
        other_user: formatOtherUser(otherUser),
        match_score: match.match_score ? Number(match.match_score) : null,
        created_at: match.created_at?.toISOString() || null,
        last_message_at: match.last_message_at?.toISOString() || null,
      });
    }

    for (const friendship of acceptedFriendships as any[]) {
      const isRequester = friendship.user_id?.toString() === myIdStr;
      const otherUser = isRequester
        ? friendship.users_friends_friend_idTousers
        : friendship.users_friends_user_idTousers;
      if (!otherUser?.id) continue;
      const partnerIdStr = otherUser.id.toString();
      if (blockedSet.has(partnerIdStr)) continue;

      if (byPartnerId.has(partnerIdStr)) {
        byPartnerId.get(partnerIdStr).is_friend = true;
        continue;
      }

      byPartnerId.set(partnerIdStr, {
        // Offset synthetic conversation ID so it never collides with `matches.id`
        id: 1000000000 + Number(friendship.id || otherUser.id),
        status: 'accepted',
        relationship_type: 'friend',
        is_friend: true,
        is_active: true,
        other_user: formatOtherUser(otherUser),
        match_score: null,
        created_at: friendship.created_at?.toISOString?.() || null,
        last_message_at: null,
      });
    }

    // Hydrate `last_message` for each unblocked conversation partner so `/messages`
    // displays the real latest snippet + timestamp instead of "No messages yet".
    const entries = Array.from(byPartnerId.entries());
    await Promise.all(
      entries.map(async ([partnerIdStr, entry]) => {
        try {
          const partnerBigId = BigInt(partnerIdStr);
          const lastMsg = await prisma.messages.findFirst({
            where: {
              OR: [
                { sender_id: userId, receiver_id: partnerBigId },
                { sender_id: partnerBigId, receiver_id: userId },
              ],
            },
            orderBy: { id: 'desc' },
          });
          if (lastMsg) {
            const ts = (lastMsg.sent_at || lastMsg.created_at)?.toISOString?.() || new Date().toISOString();
            entry.last_message = {
              id: Number(lastMsg.id),
              conversation_id: entry.id,
              sender_id: Number(lastMsg.sender_id),
              receiver_id: Number(lastMsg.receiver_id),
              content: lastMsg.content || '',
              // F4: previews must know a message is ciphertext so they can
              // render a neutral placeholder instead of leaking raw JSON.
              is_encrypted: Boolean(lastMsg.is_encrypted),
              message_type: lastMsg.message_type || 'text',
              created_at: ts,
              updated_at: ts,
              is_read: Boolean(lastMsg.is_read),
            };
            if (!entry.last_message_at || ts > entry.last_message_at) {
              entry.last_message_at = ts;
            }
          }
          // F3: established matches report the live canonical pair score,
          // not whatever placeholder was stored when the like happened.
          if (entry.relationship_type === 'match') {
            const pair = await computePairScore(userId, partnerBigId).catch(() => null);
            if (pair) entry.match_score = pair.score;
          }
        } catch (_) {}
      })
    );

    const data = entries
      .map(([, entry]) => ({ ...entry, ...firstMoveWindow(entry) }))
      .sort((a, b) => {
        const aTime = new Date(a.last_message_at || a.created_at || 0).getTime();
        const bTime = new Date(b.last_message_at || b.created_at || 0).getTime();
        return bTime - aTime;
      });

    res.json({ data });
  } catch (error: any) {
    console.error('[Matches] Error fetching established matches:', error.message);
    res.json({ data: [] });
  }
});

/**
 * GET /api/matches/history - Get match history
 */
router.get('/history', authenticate, async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);

    const history = await prisma.matches.findMany({
      where: {
        OR: [{ user1_id: userId }, { user2_id: userId }],
      },
      include: {
        users_matches_user1_idTousers: {
          include: { user_profiles: true },
        },
        users_matches_user2_idTousers: {
          include: { user_profiles: true },
        },
      },
      orderBy: { created_at: 'desc' },
      take: 50,
    });

    // F3: history reports the live canonical pair score per pair.
    const data = await Promise.all(history.map(async (match: any) => {
      const isUser1 = match.user1_id.toString() === userId.toString();
      const otherUser = isUser1
        ? match.users_matches_user2_idTousers
        : match.users_matches_user1_idTousers;
      const rawProfile = otherUser?.user_profiles;
      const profile = Array.isArray(rawProfile) ? rawProfile[0] || {} : (rawProfile || {});
      const pair = otherUser?.id
        ? await computePairScore(userId, BigInt(otherUser.id)).catch(() => null)
        : null;
      const liveScore = pair?.score ?? (match.match_score ? Number(match.match_score) : null);

      return {
        id: Number(match.id),
        name: profile.display_name || otherUser?.name || 'Anonymous',
        avatarUrl: profile.avatar_url || null,
        bio: profile.bio || null,
        compatibilityScore: liveScore,
        score: liveScore,
        status: match.status,
        createdAt: match.created_at?.toISOString() || null,
      };
    }));

    res.json({ data });
  } catch (error: any) {
    console.error('[Matches] Error fetching history:', error.message);
    res.json({ data: [] });
  }
});

/**
 * DELETE /api/matches/:matchId - Unmatch (parity §7.5).
 * Soft-deletes the match: is_active=false + status=rejected. The row is kept so
 * history/feedback/insights stay intact; only the active relationship is torn down.
 * Either party may unmatch. Idempotent: unmatching an already-inactive match is a no-op success.
 */
router.delete('/:matchId', authenticate, async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const matchId = BigInt(req.params.matchId);

    const match = await prisma.matches.findFirst({
      where: {
        id: matchId,
        OR: [{ user1_id: userId }, { user2_id: userId }],
      },
    });

    if (!match) {
      return res.status(404).json({ message: 'Match not found' });
    }

    const otherUserId = (match.user1_id.toString() === userId.toString()
      ? match.user2_id
      : match.user1_id
    ).toString();

    if (match.is_active) {
      await prisma.matches.update({
        where: { id: matchId },
        data: {
          is_active: false,
          status: 'rejected',
          updated_at: new Date(),
        },
      });
    }

    res.json({
      message: 'Match removed',
      unmatch: {
        match_id: Number(match.id),
        other_user_id: Number(otherUserId),
        is_active: false,
      },
    });
  } catch (error: any) {
    console.error('[Matches] Error unmatching:', error.message);
    res.status(500).json({ message: 'Failed to unmatch' });
  }
});

/**
 * POST /api/matches/:matchId/feedback - Submit date feedback
 */
router.post('/:matchId/feedback', authenticate, async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const matchId = BigInt(req.params.matchId);
    const { rating, feedback_text, safety_concerns } = req.body;

    if (!rating) {
      return res.status(400).json({ message: 'Rating is required' });
    }

    // Verify user is part of this match
    const match = await prisma.matches.findFirst({
      where: {
        id: matchId,
        OR: [{ user1_id: userId }, { user2_id: userId }],
      },
    });

    if (!match) {
      return res.status(404).json({ message: 'Match not found' });
    }

    res.json({
      message: 'Feedback submitted',
      submitted: true,
      feedback: {
        id: Date.now(),
        rating,
        feedback_text: feedback_text || null,
        safety_concerns: safety_concerns || false,
      },
    });
  } catch (error: any) {
    console.error('[Matches] Error submitting feedback:', error.message);
    res.status(500).json({ message: 'Failed to submit feedback' });
  }
});

/**
 * GET /api/matches/:matchId/feedback - Check date feedback
 */
// GET /api/matches/tiers-summary — summary of all relationship tiers for user
router.get('/tiers-summary', authenticate, async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const tiers = await prisma.relationship_tiers.findMany({
      where: {
        matches: {
          OR: [{ user1_id: userId }, { user2_id: userId }],
          status: 'accepted',
        },
      },
      take: 50,
    });
    const summary = tiers.map((t: any) => ({
      match_id: Number(t.match_id),
      current_tier: t.current_tier,
      messages_exchanged: t.messages_exchanged || 0,
      days_connected: t.days_connected || 0,
      has_met_in_person: t.has_met_in_person || false,
    }));
    const tierCounts: Record<string, number> = {};
    for (const t of summary) {
      tierCounts[t.current_tier] = (tierCounts[t.current_tier] || 0) + 1;
    }
    res.json({
      tiers: summary,
      total: summary.length,
      tier_counts: tierCounts,
    });
  } catch (err: any) {
    res.json({ tiers: [], total: 0, tier_counts: {} });
  }
});

router.get('/insights/unlocked', authenticate, async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    // Return default unlocked insights (available to all matched users)
    const matchCount = await prisma.matches.count({
      where: { OR: [{ user1_id: userId }, { user2_id: userId }], status: 'accepted' },
    });
    const unlocked = [
      { type: 'match_count', title: 'Match Count', value: matchCount, description: `You have ${matchCount} mutual matches` },
      { type: 'compatibility', title: 'Compatibility Score', message: 'Unlock detailed compatibility insights for 25 tokens', token_cost: 25 },
      { type: 'interest_overlap', title: 'Interest Overlap', message: 'See shared interests with your matches for 15 tokens', token_cost: 15 },
      { type: 'activity_pattern', title: 'Activity Pattern', message: 'Learn when your matches are most active for 20 tokens', token_cost: 20 },
    ];
    res.json({ data: unlocked });
  } catch (error: any) {
    console.error('[MatchInsights] Unlocked error:', error.message);
    res.json({ data: [] });
  }
});

/**
 * GET /api/matches/insights/available - Get available insights
 */
router.get('/insights/available', authenticate, async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const balance = await prisma.users.findUnique({
      where: { id: userId },
      select: { token_balance: true },
    });
    const tokens = Number(balance?.token_balance || 0);
    res.json({
      data: [
        { id: 'compatibility_report', name: 'Compatibility Report', description: 'Detailed analysis of why you matched', token_cost: 25, affordable: tokens >= 25 },
        { id: 'interest_overlap', name: 'Interest Overlap', description: 'See all shared interests with a match', token_cost: 15, affordable: tokens >= 15 },
        { id: 'activity_pattern', name: 'Activity Pattern', description: 'Best times to message your match', token_cost: 20, affordable: tokens >= 20 },
        { id: 'profile_strength', name: 'Profile Strength', description: 'How your profile scores with a match', token_cost: 10, affordable: tokens >= 10 },
        { id: 'conversation_starter', name: 'Conversation Starter', description: 'AI-generated opener based on shared interests', token_cost: 30, affordable: tokens >= 30 },
      ],
      token_balance: tokens,
    });
  } catch (error: any) {
    console.error('[MatchInsights] Available error:', error.message);
    res.json({ data: [] });
  }
});

// ─── Helpers ───────────────────────────────────────────────────────────────

function normalizeValue(value: any): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, '-')
    .replace(/-+/g, '-');
}

function parseBooleanParam(value: any): boolean | null {
  if (value === undefined || value === null || value === '') return null;
  const normalized = normalizeValue(value);
  if (['true', '1', 'yes'].includes(normalized)) return true;
  if (['false', '0', 'no'].includes(normalized)) return false;
  return null;
}

function parseCsvParam(value: any): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((entry) => parseCsvParam(entry));
  }

  if (typeof value !== 'string' || !value.trim()) {
    return [];
  }

  return value
    .split(',')
    .map((entry) => normalizeValue(entry))
    .filter(Boolean);
}

function matchesRequestedFilters(profile: any, filters: any): boolean {
  const prefs = parseJson(profile?.preferences);
  const interests = parseArr(profile?.interests).map(normalizeValue);
  const smoking = normalizeValue(profile?.smoking_status || prefs?.smoking);
  const drinking = normalizeValue(profile?.drinking_status || prefs?.drinking);
  const cannabis = normalizeValue(profile?.cannabis_status || prefs?.cannabis);
  const bodyType = normalizeValue(profile?.body_type);
  const politics = normalizeValue(profile?.political_views || prefs?.politics);
  const religion = normalizeValue(profile?.religion || prefs?.religion);
  const zodiac = normalizeValue(profile?.zodiac_sign);
  const diet = normalizeValue(profile?.dietary_preferences || prefs?.diet);
  const hasPets = typeof profile?.has_pets === 'boolean' ? profile.has_pets : parseBooleanParam(profile?.has_pets);
  const hasChildren = typeof profile?.has_children === 'boolean' ? profile.has_children : parseBooleanParam(profile?.has_children);
  const wantsChildren = typeof profile?.wants_children === 'boolean' ? profile.wants_children : parseBooleanParam(profile?.wants_children);
  const heightCm = profile?.height_cm != null ? Number(profile.height_cm) : null;

  const hairColor = normalizeValue(profile?.hair_color);
  const eyeColor = normalizeValue(profile?.eye_color);
  const skinTone = normalizeValue(profile?.skin_tone);
  const ethnicity = normalizeValue(profile?.ethnicity);
  const facialHair = normalizeValue(profile?.facial_hair);
  const fitnessLevel = normalizeValue(profile?.fitness_level);
  const clothingStyle = normalizeValue(profile?.clothing_style);
  const dominantHand = normalizeValue(profile?.dominant_hand);
  const tattoos = typeof profile?.tattoos === 'boolean' ? profile.tattoos : parseBooleanParam(profile?.tattoos);
  const piercings = typeof profile?.piercings === 'boolean' ? profile.piercings : parseBooleanParam(profile?.piercings);

  if (filters.hair_color && hairColor !== normalizeValue(filters.hair_color)) return false;
  if (filters.eye_color && eyeColor !== normalizeValue(filters.eye_color)) return false;
  if (filters.skin_tone && skinTone !== normalizeValue(filters.skin_tone)) return false;
  if (filters.ethnicity && ethnicity !== normalizeValue(filters.ethnicity)) return false;
  if (filters.facial_hair && facialHair !== normalizeValue(filters.facial_hair)) return false;
  if (filters.fitness_level && fitnessLevel !== normalizeValue(filters.fitness_level)) return false;
  if (filters.clothing_style && clothingStyle !== normalizeValue(filters.clothing_style)) return false;
  if (filters.dominant_hand && dominantHand !== normalizeValue(filters.dominant_hand)) return false;
  if (filters.tattoos !== null && tattoos !== filters.tattoos) return false;
  if (filters.piercings !== null && piercings !== filters.piercings) return false;

  if (filters.smoking && smoking !== normalizeValue(filters.smoking)) return false;
  if (filters.drinking && drinking !== normalizeValue(filters.drinking)) return false;
  if (filters.body_type && bodyType !== normalizeValue(filters.body_type)) return false;
  if (filters.height_min && (!heightCm || heightCm < filters.height_min)) return false;
  if (filters.cannabis && cannabis !== normalizeValue(filters.cannabis)) return false;
  if (filters.diet && diet !== normalizeValue(filters.diet)) return false;
  if (filters.politics && politics !== normalizeValue(filters.politics)) return false;
  if (filters.religion && religion !== normalizeValue(filters.religion)) return false;
  if (filters.zodiac && zodiac !== normalizeValue(filters.zodiac)) return false;
  if (filters.has_pets !== null && hasPets !== filters.has_pets) return false;
  if (filters.has_children !== null && hasChildren !== filters.has_children) return false;
  if (filters.wants_children !== null && wantsChildren !== filters.wants_children) return false;
  if (filters.interests.length > 0 && !filters.interests.some((interest: string) => interests.includes(interest))) return false;

  return true;
}

function parseJson(val: any): any {
  if (val && typeof val === 'object') return val;
  if (typeof val === 'string') { try { return JSON.parse(val); } catch { return {}; } }
  return {};
}

function parseArr(val: any): string[] {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return val.split(',').map((entry) => entry.trim()).filter(Boolean);
    }
  }
  return [];
}

/**
 * POST /api/matches/nfc-exchange - Verify an in-person NFC tap + geohash proof
 * and establish/confirm a mutual physical match (`NFCProfileExchange.tsx`).
 *
 * Placed BEFORE `/:matchId/*` routes so Express never matches `nfc-exchange` as `:matchId`.
 */
router.post('/nfc-exchange', authenticate, async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const { peer_id, location_proof, nonce } = req.body || {};

    if (!peer_id || !location_proof) {
      return res.status(400).json({ error: 'peer_id and location_proof are required' });
    }

    let peerId: bigint;
    try {
      peerId = BigInt(peer_id);
    } catch {
      return res.status(400).json({ error: 'Invalid peer_id' });
    }

    if (peerId === userId) {
      return res.status(400).json({ error: 'Cannot NFC-match with yourself' });
    }

    const peerExists = await prisma.users.findUnique({ where: { id: peerId }, select: { id: true, name: true } });
    if (!peerExists) {
      return res.status(404).json({ error: 'Peer user not found' });
    }

    // Enforce bidirectional block safety guard before creating or accepting a match
    const block = await prisma.blocks.findFirst({
      where: {
        OR: [
          { blocker_id: userId, blocked_id: peerId },
          { blocker_id: peerId, blocked_id: userId },
        ],
      },
    });
    if (block) {
      return res.status(403).json({ error: 'Cannot establish match with a blocked user' });
    }

    const now = new Date();
    const u1 = userId < peerId ? userId : peerId;
    const u2 = userId < peerId ? peerId : userId;

    const existing = await prisma.matches.findFirst({
      where: {
        OR: [
          { user1_id: userId, user2_id: peerId },
          { user1_id: peerId, user2_id: userId },
        ],
      },
    });

    // F3: even a verified in-person match stores the canonical pair score —
    // the old forced 95 was another invented value feeding the surfaces.
    const nfcPair = await computePairScore(userId, peerId).catch(() => null);
    const match = existing
      ? await prisma.matches.update({
          where: { id: existing.id },
          data: { status: 'accepted', is_active: true, ...(nfcPair ? { match_score: nfcPair.score } : {}), updated_at: now },
        })
      : await prisma.matches.create({
          data: {
            user1_id: u1,
            user2_id: u2,
            status: 'accepted',
            is_active: true,
            match_score: nfcPair?.score ?? 20,
            created_at: now,
            updated_at: now,
          },
        });

    const proofHash = `nfc:${String(location_proof).slice(0, 32)}:${String(nonce || 'tap').slice(0, 32)}`;
    const proof = await prisma.zk_proximity_proofs.create({
      data: {
        user_id: userId,
        target_entity_type: 'user',
        target_entity_id: peerId,
        proof_hash: proofHash,
        is_verified: true,
        created_at: now,
        updated_at: now,
      },
    });

    await prisma.notifications.create({
      data: {
        user_id: peerId,
        type: 'nfc_match_verified',
        title: 'Physical NFC Match Verified!',
        body: 'Your in-person NFC tap and proximity proof established a verified connection.',
        data: JSON.stringify({ match_id: Number(match.id), peer_id: Number(userId) }),
        created_at: now,
        updated_at: now,
      },
    }).catch(() => {});

    return res.json({
      success: true,
      verified: true,
      match_id: Number(match.id),
      proof_id: Number(proof.id),
    });
  } catch (error: any) {
    console.error('[Matches] NFC exchange error:', error.message);
    return res.status(500).json({ error: 'Failed to verify NFC exchange' });
  }
});

/**
 * Helper to resolve either a `matches.id` OR a target `users.id` into `{ targetUserId, match }`.
 * `ProfileViewModal.tsx` calls `/api/matches/${user.id}/insights(/unlock)` with the viewed
 * user's ID, whereas `useMatchInsights(matchId)` can pass a `matches.id`. Supporting both
 * eliminates 404/mismatch bugs across discovery cards and established match views.
 */
async function resolveInsightTarget(requesterId: bigint, rawParam: string) {
  const paramId = BigInt(rawParam);
  const byMatch = await prisma.matches.findUnique({ where: { id: paramId } });
  if (byMatch && (byMatch.user1_id === requesterId || byMatch.user2_id === requesterId)) {
    const targetUserId = byMatch.user1_id === requesterId ? byMatch.user2_id : byMatch.user1_id;
    return { targetUserId, match: byMatch };
  }
  const directMatch = await prisma.matches.findFirst({
    where: {
      OR: [
        { user1_id: requesterId, user2_id: paramId },
        { user1_id: paramId, user2_id: requesterId },
      ],
    },
  });
  return { targetUserId: paramId, match: directMatch };
}

// GET /api/matches/:matchId/feedback - post-date feedback status
router.get('/:matchId/feedback', authenticate, async (req: any, res) => {
  try {
    res.json({ message: 'No feedback yet', submitted: false });
  } catch (error: any) {
    res.status(500).json({ message: 'Failed to check feedback' });
  }
});

/**
 * GET /api/matches/:matchId/insights - Compute compatibility breakdown & check unlock state
 * Serves both `ProfileViewModal.tsx` (`is_locked`, `ai_explanation`, `total_score`, `breakdown`)
 * and `useMatchInsights` (`total_score`, `breakdown`, `details`).
 */
router.get('/:matchId/insights', authenticate, async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const { targetUserId, match } = await resolveInsightTarget(userId, String(req.params.matchId));
    const unlockKey = targetUserId.toString();

    const [myProfile, targetProfile, unlockRecord, creatorSub, msgCount] = await Promise.all([
      prisma.user_profiles.findFirst({ where: { user_id: userId } }),
      prisma.user_profiles.findFirst({ where: { user_id: targetUserId } }),
      prisma.content_unlocks.findUnique({
        where: {
          user_id_content_type_content_id: {
            user_id: userId,
            content_type: 'match_insight',
            content_id: unlockKey,
          },
        },
      }).catch(() => null),
      prisma.creator_subscriptions.findFirst({
        where: { user_id: userId, creator_id: targetUserId, status: 'active', expires_at: { gt: new Date() } },
      }).catch(() => null),
      prisma.messages.count({
        where: {
          OR: [
            { sender_id: userId, receiver_id: targetUserId },
            { sender_id: targetUserId, receiver_id: userId },
          ],
        },
      }).catch(() => 0),
    ]);

    const myInterests = parseArr(myProfile?.interests).map(normalizeValue);
    const theirInterests = parseArr(targetProfile?.interests).map(normalizeValue);
    const sharedInterests = myInterests.filter((i) => theirInterests.includes(i));

    const myLooking = parseArr(myProfile?.looking_for).map(normalizeValue);
    const theirLooking = parseArr(targetProfile?.looking_for).map(normalizeValue);
    const sharedGoals = myLooking.filter((g) => theirLooking.includes(g));

    // F3: insights used to invent its subscores (base = 68 + shared*6, a
    // constant recency of 85, …) and clamp them over the stored placeholder
    // match_score — the direct cause of the same pair reading 76/55/81 on
    // different loads. The breakdown is now the canonical pair score's real
    // components (attainment % per component), and the total IS the
    // canonical score every other surface shows.
    const isSelf = userId === targetUserId;
    const pair = isSelf ? null : await computePairScore(userId, targetUserId).catch(() => null);
    const att = pair ? componentAttainment(pair.components) : null;
    const avg = (...xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) / xs.length);

    const breakdown = att
      ? {
          base: att.shared_interests,
          preferences: att.age_preference,
          behavioral: avg(att.verified, att.bio, att.completeness),
          // Real signal: how much the pair has actually talked (10+ messages = 100).
          communication: Math.min(100, msgCount * 10),
          // An accepted match is mutual by definition; before that, the
          // orientation/preference fit is the honest mutual-interest proxy.
          mutual: match?.status === 'accepted' ? 100 : att.orientation_fit,
          recency: att.proximity,
        }
      : { base: 0, preferences: 0, behavioral: 0, communication: 0, mutual: 0, recency: 0 };

    const totalScore = pair ? pair.score : null;

    const unlocked = Boolean(unlockRecord || creatorSub || userId === targetUserId);
    const targetName = targetProfile?.display_name || 'this match';
    const sharedSummary = sharedInterests.length > 0
      ? `shared passion for ${sharedInterests.slice(0, 3).join(', ')}`
      : 'complementary lifestyle rhythms and local proximity';

    const data = {
      total_score: totalScore,
      is_self: isSelf,
      unlocked,
      is_locked: !unlocked,
      token_cost: 10,
      ai_explanation: unlocked && totalScore != null
        ? `You and ${targetName} score ${totalScore}% overall driven by ${sharedSummary}${sharedGoals.length ? ` and aligned ${sharedGoals[0]} intentions` : ''}.`
        : null,
      shared_interests: unlocked ? sharedInterests : [],
      breakdown,
      details: att
        ? {
            physical: att.proximity,
            sexual: att.orientation_fit,
            lifestyle: breakdown.preferences,
            personality: avg(att.bio, att.completeness, att.shared_interests),
          }
        : { physical: 0, sexual: 0, lifestyle: 0, personality: 0 },
    };

    return res.json({ success: true, data });
  } catch (error: any) {
    console.error('[MatchInsights] GET error:', error.message);
    return res.status(500).json({ success: false, message: 'Failed to compute match insights' });
  }
});

/**
 * POST /api/matches/:matchId/insights/unlock - Atomic 10-FWB unlock for AI compatibility insights
 */
router.post('/:matchId/insights/unlock', authenticate, async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const { targetUserId } = await resolveInsightTarget(userId, String(req.params.matchId));
    const unlockKey = targetUserId.toString();
    const COST = 10;

    const existing = await prisma.content_unlocks.findUnique({
      where: {
        user_id_content_type_content_id: {
          user_id: userId,
          content_type: 'match_insight',
          content_id: unlockKey,
        },
      },
    });

    if (existing) {
      return res.json({ message: 'Insight already unlocked', success: true, already_unlocked: true });
    }

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.users.findUnique({
        where: { id: userId },
        select: { token_balance: true },
      });
      const currentBalance = Number(user?.token_balance || 0);
      if (currentBalance < COST) {
        return { insufficient: true as const, balance: currentBalance };
      }

      const now = new Date();
      const updated = await tx.users.update({
        where: { id: userId },
        data: { token_balance: { decrement: COST } },
        select: { token_balance: true },
      });

      await tx.content_unlocks.create({
        data: {
          user_id: userId,
          content_type: 'match_insight',
          content_id: unlockKey,
          cost: COST,
          created_at: now,
          updated_at: now,
        },
      });

      await tx.wallet_transactions.create({
        data: {
          user_id: userId,
          amount: -COST,
          type: 'content_unlock',
          description: `Unlocked AI Match Insights (#${unlockKey})`,
          created_at: now,
          updated_at: now,
        },
      });

      return { insufficient: false as const, balance: Number(updated.token_balance || 0) };
    });

    if (result.insufficient) {
      return res.status(402).json({
        error: 'Insufficient tokens',
        message: `You need ${COST} FWB tokens to unlock AI Match Insights.`,
        required: COST,
        token_balance: result.balance,
      });
    }

    return res.json({
      message: 'Insight unlocked',
      success: true,
      cost: COST,
      new_balance: result.balance,
    });
  } catch (error: any) {
    console.error('[MatchInsights] Unlock error:', error.message);
    return res.status(500).json({ message: 'Failed to unlock insight' });
  }
});

/**
 * GET /api/matches/insights/unlocked - Get unlocked insights
 */
router.get('/:matchId/tier', authenticate, async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const matchId = BigInt(req.params.matchId);
    const match = await prisma.matches.findUnique({ where: { id: matchId } });
    if (!match) return res.status(404).json({ error: 'Match not found' });
    if (match.user1_id !== userId && match.user2_id !== userId)
      return res.status(403).json({ error: 'Not your match' });
    const otherId = match.user1_id === userId ? match.user2_id : match.user1_id;
    const messageCount = await prisma.messages.count({
      where: { OR: [{ sender_id: userId, receiver_id: otherId }, { sender_id: otherId, receiver_id: userId }] },
    });
    const daysConnected = match.created_at ? Math.floor((Date.now() - new Date(match.created_at.toString()).getTime()) / 86400000) : 0;
    let currentTier = 'new';
    let tierInfo: any = { name: 'New Match', icon: 'wave', color: '#6B7280', unlocks: ['View profile'] };
    if (messageCount >= 50 && daysConnected >= 14) {
      currentTier = 'intimate'; tierInfo = { name: 'Intimate', icon: 'diamond', color: '#8B5CF6', unlocks: ['All photos', 'Full messaging', 'Video calls', 'Private albums', 'Priority matching'] };
    } else if (messageCount >= 20 && daysConnected >= 7) {
      currentTier = 'trusted'; tierInfo = { name: 'Trusted', icon: 'star', color: '#F59E0B', unlocks: ['All photos', 'Full messaging', 'Video calls', 'Private albums'] };
    } else if (messageCount >= 5 && daysConnected >= 3) {
      currentTier = 'connecting'; tierInfo = { name: 'Connecting', icon: 'fire', color: '#EF4444', unlocks: ['Blurred photos', 'Full messaging', 'Audio messages'] };
    } else if (messageCount >= 1) {
      currentTier = 'messaging'; tierInfo = { name: 'Messaging', icon: 'chat', color: '#3B82F6', unlocks: ['Blurred photos', 'Text messaging'] };
    }
    res.json({ match_id: Number(matchId), current_tier: currentTier, messages_exchanged: messageCount, days_connected: daysConnected, has_met_in_person: false, user_confirmed_meeting: false, other_user_confirmed_meeting: false, tier_info: tierInfo, created_at: match.created_at?.toISOString(), updated_at: match.updated_at?.toISOString() });
  } catch (err: any) {
    console.error('[matches] tier error:', err.message);
    res.json({ match_id: Number(req.params.matchId), current_tier: 'new', messages_exchanged: 0, days_connected: 0, has_met_in_person: false, user_confirmed_meeting: false, other_user_confirmed_meeting: false, tier_info: { name: 'New Match', icon: 'wave', color: '#6B7280', unlocks: ['View profile'] } });
  }
});

// PUT /api/matches/:matchId/tier
router.put('/:matchId/tier', authenticate, async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const matchId = BigInt(req.params.matchId);
    const { increment_messages, mark_met_in_person } = req.body;
    const match = await prisma.matches.findUnique({ where: { id: matchId } });
    if (!match) return res.status(404).json({ error: 'Match not found' });
    if (match.user1_id !== userId && match.user2_id !== userId)
      return res.status(403).json({ error: 'Not your match' });
    res.json({ match_id: Number(matchId), current_tier: 'messaging', previous_tier: 'new', tier_upgraded: !!(increment_messages || mark_met_in_person), messages_exchanged: 0, days_connected: 0, has_met_in_person: !!mark_met_in_person, user_confirmed_meeting: !!mark_met_in_person, other_user_confirmed_meeting: false, tier_info: { name: 'Messaging', icon: 'chat', color: '#3B82F6', unlocks: ['Blurred photos', 'Text messaging'] } });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to update tier' });
  }
});

// GET /api/matches/:matchId/photos
router.get('/:matchId/photos', authenticate, async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const matchId = BigInt(req.params.matchId);
    const match = await prisma.matches.findUnique({ where: { id: matchId } });
    if (!match) return res.status(404).json({ error: 'Match not found' });
    if (match.user1_id !== userId && match.user2_id !== userId)
      return res.status(403).json({ error: 'Not your match' });
    const otherId = match.user1_id === userId ? match.user2_id : match.user1_id;
    // Only PUBLIC photos are visible to a match at all — a held avatar
    // generation (Stage 6/7: private until the owner approves it) must not
    // leak through this endpoint. AI-classified photos are split out as
    // AI: they never appear in the real-photo set, so they never count
    // toward real-photo tier visibility (R3).
    const photos = await prisma.photos.findMany({ where: { user_id: otherId, is_private: false }, orderBy: [{ is_primary: 'desc' as const }, { sort_order: 'asc' as const }], take: 12 });
    const realPhotos = photos.filter((p: any) => p.photo_type !== 'ai').map((p: any) => ({ id: Number(p.id), url: filePathToUrl(p.file_path), thumbnail_url: p.thumbnail_path ? filePathToUrl(p.thumbnail_path) : null, type: 'real' as const, is_primary: p.is_primary, blurred: false }));
    const aiPhotos = photos.filter((p: any) => p.photo_type === 'ai').map((p: any) => ({ id: Number(p.id), url: filePathToUrl(p.file_path), thumbnail_url: p.thumbnail_path ? filePathToUrl(p.thumbnail_path) : null, type: 'ai' as const, is_primary: p.is_primary, photo_type: 'ai' as const }));
    res.json({ match_id: Number(matchId), current_tier: 'trusted', ai_photos: aiPhotos, real_photos: { visible: realPhotos, blurred: [], locked: 0 }, unlock_requirements: { next_tier: null, requirements: [] } });
  } catch (err: any) {
    console.error('[matches] photos error:', err.message);
    res.json({ match_id: Number(req.params.matchId), current_tier: 'new', ai_photos: [], real_photos: { visible: [], blurred: [], locked: 0 }, unlock_requirements: { next_tier: 'messaging', requirements: [{ description: 'Send a message', met: false }] } });
  }
});



export default router;
