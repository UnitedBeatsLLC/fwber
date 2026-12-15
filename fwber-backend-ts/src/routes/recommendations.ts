import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import prisma from '../lib/prisma.js';
import { filePathToUrl } from '../lib/photos.js';
import { MatchingHeuristicService } from '../services/MatchingHeuristicService.js';

const router = Router();
const matchingService = new MatchingHeuristicService();

// All recommendation routes require auth
router.use(authenticate);

/**
 * GET /api/recommendations — general recommendations (alias for mixed)
 */
router.get('/', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const limit = parseInt(req.query.limit as string) || 10;
    const types = (req.query.types as string)?.split(',') || [];
    const lat = req.query.latitude ? parseFloat(String(req.query.latitude)) : null;
    const lng = req.query.longitude ? parseFloat(String(req.query.longitude)) : null;
    const radius = parseInt(req.query.radius as string) || 50000; // 50km

    // Exclude existing matches and self
    const existing = await prisma.matches.findMany({
      where: { OR: [{ user1_id: userId }, { user2_id: userId }] },
      select: { user1_id: true, user2_id: true },
    });
    const exclude = new Set<string>([userId.toString()]);
    existing.forEach((m: any) => { exclude.add(m.user1_id.toString()); exclude.add(m.user2_id.toString()); });

    // Get current user's profile for scoring
    const myProfile = await prisma.user_profiles.findFirst({ where: { user_id: userId } });
    const myInterests: string[] = parseJsonArray(myProfile?.interests);
    const myLookingFor: string[] = parseJsonArray(myProfile?.looking_for);
    // NOTE: `gender`, `preferences` and `sexual_orientation` are deliberately NOT
    // read here. Nothing in the scoring consumes them yet; if orientation/gender
    // preference matching is ever wired into buildRecommendation, re-add the reads
    // alongside the `looking_for` overlap bonus. They were previously parsed into
    // unused locals (dead code) — see git history.

    // Fetch candidates
    const candidates = await prisma.users.findMany({
      where: {
        id: { notIn: Array.from(exclude).map((id) => BigInt(id)) },
        user_profiles: { some: {} },
      },
      include: {
        user_profiles: true,
        photos: { where: { is_private: false }, orderBy: { is_primary: 'desc' as const }, take: 5 },
      },
      take: limit * 3, // overfetch for scoring/filtering
    });

    let results = await Promise.all(candidates.map(async (u: any) => {
      const p = (Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles) || {};
      const rec = buildRecommendation(u, p, myInterests, myLookingFor, lat, lng);

      // Inject value-matching score
      try {
        const valueScoreFloat = await matchingService.calculateCompatibility(userId, u.id);
        const valueScore = Math.round(valueScoreFloat * 100);
        rec.compatibility_score = Math.round((rec.compatibility_score + valueScore) / 2);
        (rec as any).value_match_score = valueScore;
      } catch {
        // Deliberately swallowed: a value-match failure must not lose the whole
        // recommendation. We fall back to the interest-based score only, and the
        // client sees `value_match_score: null` rather than a partial number.
      }

      return rec;
    }));

    // Filter by distance if location provided
    if (lat && lng) {
      results = results.filter(r => r.distance_meters <= radius);
    }

    // Sort by score descending
    results.sort((a, b) => b.compatibility_score - a.compatibility_score);

    const recommendations = results.slice(0, limit).map((r: any) => ({
      id: String(r.id),
      type: r.type || 'ai',
      // Flat fields for easy frontend access
      display_name: r.user?.name || r.user?.display_name || 'Anonymous',
      name: r.user?.name || 'Anonymous',
      bio: r.user?.bio || null,
      gender: r.user?.gender || null,
      age: r.user?.age || null,
      location_description: r.user?.location_description || null,
      is_verified: r.user?.is_verified || false,
      avatar_url: r.user?.avatar_url || null,
      distance: r.distance_meters || 0,
      distance_miles: Math.round((r.distance_meters || 0) / 1609.34 * 10) / 10,
      distance_meters: r.distance_meters || 0,
      shared_interests: r.shared_interests || [],
      photos: r.user?.photos || [],
      // The blended score the user sees (heuristic averaged with the value-match
      // service), plus the raw value-match component so clients can explain WHY a
      // score is what it is. This was computed on `r` upstream and then silently
      // dropped here because this mapper rebuilds each item from a fixed field
      // list — see TODO.md.
      compatibility_score: r.compatibility_score || 0,
      value_match_score: typeof r.value_match_score === 'number' ? r.value_match_score : null,
      // Nested content for backward compat
      content: {
        id: String(r.id),
        name: r.user?.name || 'Anonymous',
        bio: r.user?.bio || null,
        gender: r.user?.gender || null,
        age: r.user?.age || null,
        location_description: r.user?.location_description || null,
        is_verified: r.user?.is_verified || false,
        avatar_url: r.user?.avatar_url || null,
        distance: r.distance_meters || 0,
        shared_interests: r.shared_interests || [],
        photos: r.user?.photos || [],
      },
      score: r.compatibility_score || 0,
      reason: r.reason || 'Recommended for you',
      source: 'mixed',
    }));

    logImpressions(userId, results, 'mixed');
    res.json({
      recommendations,
      metadata: {
        total: results.length,
        types,
        context: { latitude: lat, longitude: lng, radius },
        generated_at: new Date().toISOString(),
        cache_hit: false,
      },
    });
  } catch (err: any) {
    console.error('[GET /recommendations]', err.message);
    res.status(503).json({ recommendations: [], metadata: { total: 0, types: [], context: {}, generated_at: new Date().toISOString(), cache_hit: false, degraded: true, error: err.message } });
  }
});

/**
 * GET /api/recommendations/type/:type — by recommendation type
 */
router.get('/type/:type', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const { type } = req.params;
    const limit = parseInt(req.query.limit as string) || 10;
    const lat = req.query.latitude ? parseFloat(String(req.query.latitude)) : null;
    const lng = req.query.longitude ? parseFloat(String(req.query.longitude)) : null;

    const existing = await prisma.matches.findMany({
      where: { OR: [{ user1_id: userId }, { user2_id: userId }] },
      select: { user1_id: true, user2_id: true },
    });
    const exclude = new Set<string>([userId.toString()]);
    existing.forEach((m: any) => { exclude.add(m.user1_id.toString()); exclude.add(m.user2_id.toString()); });

    const myProfile = await prisma.user_profiles.findFirst({ where: { user_id: userId } });
    const myInterests: string[] = parseJsonArray(myProfile?.interests);

    const candidates = await prisma.users.findMany({
      where: {
        id: { notIn: Array.from(exclude).map((id) => BigInt(id)) },
        user_profiles: { some: {} },
      },
      include: {
        user_profiles: true,
        photos: { where: { is_private: false }, orderBy: { is_primary: 'desc' as const }, take: 5 },
      },
      take: limit * 2,
    });

    let results = candidates.map((u: any) => {
      const p = (Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles) || {};
      return buildRecommendation(u, p, myInterests, [], lat, lng);
    });

    // Type-specific scoring adjustments
    switch (type) {
      case 'ai':
        results.sort((a, b) => b.compatibility_score - a.compatibility_score);
        break;
      case 'location':
        results.sort((a, b) => (a.distance_meters || Infinity) - (b.distance_meters || Infinity));
        break;
      case 'trending':
        results.sort((a, b) => (b as any).last_seen_score - (a as any).last_seen_score);
        break;
      case 'collaborative':
        results.sort((a, b) => b.shared_interest_count - a.shared_interest_count);
        break;
      default:
        results.sort((a, b) => b.compatibility_score - a.compatibility_score);
    }

    logImpressions(userId, results.slice(0, limit), type);
    res.json({
      recommendations: results.slice(0, limit).map((r: any) => ({
        id: String(r.id),
        type: type,
        content: {
          id: String(r.id),
          name: r.user?.name || 'Anonymous',
          bio: r.user?.bio || null,
          gender: r.user?.gender || null,
          age: r.user?.age || null,
          location_description: r.user?.location_description || null,
          is_verified: r.user?.is_verified || false,
          avatar_url: r.user?.avatar_url || null,
          distance: r.distance_meters || 0,
          shared_interests: r.shared_interests || [],
          photos: r.user?.photos || [],
        },
        score: r.compatibility_score || 0,
        reason: r.reason || 'Recommended for you',
        source: type,
      })),
      metadata: { total: results.length, types: [type], context: {}, generated_at: new Date().toISOString(), cache_hit: false },
    });
  } catch (err: any) {
    console.error(`[GET /recommendations/type/${req.params.type}]`, err.message);
    res.status(503).json({ recommendations: [], metadata: { total: 0, types: [req.params.type], context: {}, generated_at: new Date().toISOString(), cache_hit: false, degraded: true, error: err.message } });
  }
});

/**
 * GET /api/recommendations/trending
 */
router.get('/trending', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const limit = parseInt(req.query.limit as string) || 5;

    // Trending = recently active users with profiles
    const trending = await prisma.users.findMany({
      where: {
        user_profiles: { some: {} },
        last_seen_at: { gte: new Date(Date.now() - 7 * 86400000) },
      },
      include: { user_profiles: true },
      orderBy: { last_seen_at: 'desc' },
      take: limit,
    });

    const results = trending.map((u: any) => {
      const p = (Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles) || {};
      return {
        id: Number(u.id),
        type: 'trending',
        user: {
          id: Number(u.id),
          name: p.display_name || u.name || 'Anonymous',
          bio: p.bio || null,
          gender: p.gender || null,
          age: p.date_of_birth ? new Date().getFullYear() - new Date(p.date_of_birth as any).getFullYear() : null,
          location_description: p.location_description || null,
          is_verified: p.is_verified || false,
          avatar_url: p.avatar_url || null,
        },
        reason: 'Recently active',
        compatibility_score: 0,
        last_seen_at: u.last_seen_at?.toISOString(),
      };
    });

    const recommendations = results.map((r: any) => ({
      id: String(r.id),
      type: 'trending',
      content: {
        id: String(r.id),
        name: r.user?.name || 'Anonymous',
        bio: r.user?.bio || null,
        gender: r.user?.gender || null,
        age: r.user?.age || null,
        location_description: r.user?.location_description || null,
        is_verified: r.user?.is_verified || false,
      },
      score: r.compatibility_score || 0,
      reason: r.reason || 'Trending',
      source: 'trending',
    }));

    logImpressions(userId, results, 'trending');
    res.json({ recommendations, metadata: { total: results.length, types: ['trending'], context: { timeframe: req.query.timeframe || '7d' }, generated_at: new Date().toISOString(), cache_hit: false } });
  } catch (err: any) {
    console.error('[GET /recommendations/trending]', err.message);
    res.status(503).json({ recommendations: [], metadata: { total: 0, types: ['trending'], context: { timeframe: '7d' }, generated_at: new Date().toISOString(), cache_hit: false, degraded: true, error: err.message } });
  }
});

/**
 * GET /api/recommendations/feed
 */
router.get('/feed', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const page = parseInt(req.query.page as string) || 1;
    const perPage = parseInt(req.query.per_page as string) || 20;

    const existing = await prisma.matches.findMany({
      where: { OR: [{ user1_id: userId }, { user2_id: userId }] },
      select: { user1_id: true, user2_id: true },
    });
    const exclude = new Set<string>([userId.toString()]);
    existing.forEach((m: any) => { exclude.add(m.user1_id.toString()); exclude.add(m.user2_id.toString()); });

    const myProfile = await prisma.user_profiles.findFirst({ where: { user_id: userId } });
    const myInterests: string[] = parseJsonArray(myProfile?.interests);

    const candidates = await prisma.users.findMany({
      where: {
        id: { notIn: Array.from(exclude).map((id) => BigInt(id)) },
        user_profiles: { some: {} },
      },
      include: {
        user_profiles: true,
        photos: { where: { is_private: false }, orderBy: { is_primary: 'desc' as const }, take: 5 },
      },
      orderBy: { last_seen_at: 'desc' },
      skip: (page - 1) * perPage,
      take: perPage,
    });

    const items = candidates.map((u: any) => {
      const p = (Array.isArray(u.user_profiles) ? u.user_profiles[0] : u.user_profiles) || {};
      const theirInterests: string[] = parseJsonArray(p.interests);
      const shared = myInterests.filter(i => theirInterests.includes(i));

      return {
        id: Number(u.id),
        type: 'feed',
        user: {
          id: Number(u.id),
          name: p.display_name || u.name || 'Anonymous',
          bio: p.bio || null,
          gender: p.gender || null,
          age: p.date_of_birth ? new Date().getFullYear() - new Date(p.date_of_birth as any).getFullYear() : null,
          location_description: p.location_description || null,
          is_verified: p.is_verified || false,
          avatar_url: p.avatar_url || null,
          photos: (u.photos || []).map((ph: any) => ({
            id: Number(ph.id),
            url: filePathToUrl(ph.file_path || ph.url),
            is_private: ph.is_private || false,
            is_primary: ph.is_primary || false,
          })),
        },
        shared_interests: shared,
        shared_interest_count: shared.length,
        reason: shared.length > 0 ? `${shared.length} shared interest${shared.length > 1 ? 's' : ''}` : 'New in your area',
        compatibility_score: Math.min(100, 30 + shared.length * 10),
        last_seen_at: u.last_seen_at?.toISOString(),
      };
    });

    logImpressions(userId, items, 'feed');
    res.json({ items, page, per_page: perPage, total: items.length, total_pages: 1 });
  } catch (err: any) {
    console.error('[GET /recommendations/feed]', err.message);
    res.status(503).json({ items: [], page: 1, per_page: 20, total: 0, total_pages: 0, degraded: true, error: err.message });
  }
});

/**
 * POST /api/recommendations/feedback
 *
 * Persists a real feedback event (parity: a fabricated `feedback_id` is worse
 * than none — the client cannot correlate it with analytics). Stored on
 * `telemetry_events` so no schema change is required; the table is indexed on
 * (event, recorded_at) which is exactly what the analytics rollup needs.
 */
router.post('/feedback', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const { recommendation_id, content_id, action, rating, feedback_text, type } = req.body || {};

    const ALLOWED_ACTIONS = new Set(['click', 'like', 'dislike', 'share', 'ignore']);
    if (!recommendation_id || typeof recommendation_id !== 'string') {
      return res.status(400).json({ message: 'recommendation_id is required' });
    }
    if (!action || !ALLOWED_ACTIONS.has(action)) {
      return res.status(400).json({
        message: `action must be one of: ${[...ALLOWED_ACTIONS].join(', ')}`,
      });
    }
    if (rating !== undefined && (typeof rating !== 'number' || rating < 0 || rating > 5)) {
      return res.status(400).json({ message: 'rating must be a number between 0 and 5' });
    }

    const row = await prisma.telemetry_events.create({
      data: {
        user_id: userId,
        event: 'recommendation_feedback',
        payload: {
          recommendation_id,
          content_id: content_id ?? null,
          action,
          rating: rating ?? null,
          feedback_text: feedback_text ?? null,
          type: type ?? null,
        },
      },
    });

    res.json({ message: 'Feedback recorded', feedback_id: String(row.id) });
  } catch (error: any) {
    console.error('[Recommendations] Feedback error:', error.message);
    res.status(500).json({ message: 'Failed to record feedback' });
  }
});

/**
 * GET /api/recommendations/analytics
 *
 * Computed from `telemetry_events` for the CALLER only (privacy-first: never
 * leak other users' behavior). Metrics:
 *   - total_recommendations: impressions recorded in the window
 *   - click_through_rate:    clicks / impressions (0 when no impressions yet)
 *   - user_satisfaction:     mean of 0..5 ratings normalized to 0..1
 *   - top_performing_types:  types ranked by positive actions (click|like|share)
 *   - improvement_suggestions: strings derived from the numbers above
 */
router.get('/analytics', async (req: any, res) => {
  try {
    const userId = BigInt(req.user.id);
    const timeframe = String(req.query.timeframe || '30d');
    const window: Record<string, number> = { '24h': 24 * 3600e3, '7d': 7 * 86400e3, '30d': 30 * 86400e3 };
    const cutoff = window[timeframe] ? new Date(Date.now() - window[timeframe]) : new Date(0);

    const rows = await prisma.telemetry_events.findMany({
      where: {
        user_id: userId,
        event: { in: ['recommendation_feedback', 'recommendation_impression'] },
        recorded_at: { gte: cutoff },
      },
      select: { event: true, payload: true, recorded_at: true },
      take: 2000,
    });

    let impressions = 0;
    let clicks = 0;
    let positive = 0;
    let actions = 0;
    let ratingSum = 0;
    let ratingCount = 0;
    const byType = new Map<string, { positive: number; total: number; ignore: number }>();

    for (const row of rows as any[]) {
      const payload = (row.payload && typeof row.payload === 'object' ? row.payload : {}) as any;
      const typeKey = String(payload.type || 'unknown');
      const bucket = byType.get(typeKey) || { positive: 0, total: 0, ignore: 0 };

      if (row.event === 'recommendation_impression') {
        const n = Number(payload.count) || (Array.isArray(payload.ids) ? payload.ids.length : 1);
        impressions += n;
        bucket.total += n;
        byType.set(typeKey, bucket);
        continue;
      }

      // recommendation_feedback
      actions += 1;
      bucket.total += 1;
      const act = String(payload.action || '');
      if (act === 'click') clicks += 1;
      if (act === 'click' || act === 'like' || act === 'share') {
        positive += 1;
        bucket.positive += 1;
      }
      if (act === 'ignore' || act === 'dislike') bucket.ignore += 1;
      byType.set(typeKey, bucket);

      const r = payload.rating;
      if (typeof r === 'number' && r >= 0 && r <= 5) {
        ratingSum += r;
        ratingCount += 1;
      }
    }

    const total_recommendations = impressions > 0 ? impressions : actions;
    const click_through_rate = impressions > 0 ? Number((clicks / impressions).toFixed(4)) : 0;
    const user_satisfaction = ratingCount > 0 ? Number((ratingSum / ratingCount / 5).toFixed(4)) : 0;

    const top_performing_types = [...byType.entries()]
      .filter(([, b]) => b.positive > 0)
      .sort((a, b) => b[1].positive - a[1].positive)
      .slice(0, 3)
      .map(([type]) => type);

    const improvement_suggestions: string[] = [];
    if (impressions === 0) {
      improvement_suggestions.push(
        'Impressions are not recorded yet — click-through rate cannot be measured. Log a recommendation_impression event when serving recs.'
      );
    } else if (click_through_rate < 0.05) {
      improvement_suggestions.push('Click-through rate is under 5% — review ranking relevance.');
    }
    if (ratingCount === 0) {
      improvement_suggestions.push('No satisfaction ratings yet — surface a rating prompt after a click.');
    } else if (user_satisfaction < 0.5) {
      improvement_suggestions.push('Average rating is below 2.5/5 — review recommendation quality.');
    }
    const ignored = [...byType.values()].reduce((sum, b) => sum + b.ignore, 0);
    if (actions > 0 && ignored / actions > 0.5) {
      improvement_suggestions.push('Over half of recorded actions were ignore/dislike — tighten the candidate filter.');
    }
    for (const t of top_performing_types) {
      improvement_suggestions.push(`Lean more into '${t}' recommendations.`);
    }
    if (improvement_suggestions.length === 0) {
      improvement_suggestions.push('No action needed — signals look healthy.');
    }

    res.json({
      analytics: {
        total_recommendations,
        click_through_rate,
        user_satisfaction,
        top_performing_types,
        improvement_suggestions,
      },
      timeframe,
      generated_at: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error('[Recommendations] Analytics error:', error.message);
    res.status(500).json({ message: 'Failed to compute analytics' });
  }
});

// ─── Helpers ───────────────────────────────────────────────────────────────

/**
 * Best-effort impression log so `GET /analytics` can compute a real
 * click-through rate. Fire-and-forget: a telemetry blip must never break a
 * recommendation fetch, and we record one row per request (not per rec).
 */
function logImpressions(userId: bigint, recs: any[], type: string) {
  try {
    const ids = (recs || []).map((r: any) => String(r?.id ?? r?.content?.id ?? '')).filter(Boolean);
    if (ids.length === 0) return;
    void prisma.telemetry_events
      .create({
        data: {
          user_id: userId,
          event: 'recommendation_impression',
          payload: { count: ids.length, ids, type },
        },
      })
      .catch(() => {});
  } catch {
    // never throw from a telemetry side-channel
  }
}

function parseJsonArray(val: any): string[] {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') { try { return JSON.parse(val); } catch { return []; } }
  return [];
}

// NOTE: a `parseJsonObject` helper used to live here. It became dead when the
// unused `preferences` read was removed from GET / (nothing else consumed it),
// so it was deleted rather than left as an unused function. Reintroduce it only
// alongside real preference-aware scoring.

function buildRecommendation(u: any, p: any, myInterests: string[], myLookingFor: string[], lat: number | null, lng: number | null) {
  const theirInterests: string[] = parseJsonArray(p.interests);
  const shared = myInterests.filter(i => theirInterests.includes(i));

  let distanceMeters = 0;
  if (lat && lng && p.location_latitude && p.location_longitude) {
    const R = 6371;
    const dLat = ((Number(p.location_latitude) - lat) * Math.PI) / 180;
    const dLon = ((Number(p.location_longitude) - lng) * Math.PI) / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat * Math.PI) / 180) * Math.cos((Number(p.location_latitude) * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
    distanceMeters = Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 1000);
  }

  // Score: base 30 + shared interests (12 each, max 48) + distance + verified + looking_for + profile completeness
  let score = 30;

  // In a real async loop we'd fetch these earlier, but for this recommendation builder,
  // we might want to just incorporate the matching score if it's already calculated or
  // do a quick check. Since calculateCompatibility is async, we'll keep it as a secondary
  // adjustment or assume it's part of the 'ai' type results.

  score += Math.min(shared.length * 12, 48); // shared interests
  if (distanceMeters > 0 && distanceMeters < 5000) score += 8;
  if (distanceMeters > 0 && distanceMeters < 1000) score += 5;
  if (p.is_verified) score += 5;
  if (p.is_id_verified) score += 3;
  // Looking-for overlap bonus
  const theirLookingFor: string[] = parseJsonArray(p.looking_for);
  const lookingOverlap = myLookingFor.filter(lf => theirLookingFor.includes(lf));
  if (lookingOverlap.length > 0) score += 8;
  // Profile completeness bonus
  if (p.bio && p.bio.length > 20) score += 3;
  if (p.avatar_url) score += 3;
  // Activity bonus (recently active)
  if (u.last_seen_at && (Date.now() - new Date(u.last_seen_at).getTime()) < 86400000) score += 3;
  score = Math.min(99, score);

  let reason = 'Recommended for you';
  if (shared.length >= 3) reason = `${shared.length} shared interests`;
  else if (shared.length > 0) reason = `Shares your love of ${shared[0]}`;
  else if (distanceMeters > 0 && distanceMeters < 5000) reason = 'Nearby';
  else if (p.is_verified) reason = 'Verified profile';

  return {
    id: Number(u.id),
    type: 'recommendation',
    user: {
      id: Number(u.id),
      name: p.display_name || u.name || 'Anonymous',
      bio: p.bio || null,
      gender: p.gender || null,
      age: p.date_of_birth ? new Date().getFullYear() - new Date(p.date_of_birth as any).getFullYear() : null,
      location_description: p.location_description || null,
      is_verified: p.is_verified || false,
      avatar_url: p.avatar_url || null,
      photos: (u.photos || []).map((ph: any) => ({
        id: Number(ph.id),
        url: filePathToUrl(ph.file_path || ph.url),
        is_private: ph.is_private || false,
        is_primary: ph.is_primary || false,
      })),
    },
    shared_interests: shared,
    shared_interest_count: shared.length,
    reason,
    compatibility_score: score,
    distance_meters: distanceMeters,
    last_seen_at: u.last_seen_at?.toISOString(),
    last_seen_score: u.last_seen_at ? Date.now() - new Date(u.last_seen_at).getTime() : Infinity,
  };
}

export default router;
