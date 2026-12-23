import prisma from '../lib/prisma.js';

/**
 * CompatibilityService — the ONE canonical pair-compatibility score (F3,
 * validation fix train 2026-12-23).
 *
 * Before this service the same pair read 76% → 55% → 81% on successive loads
 * and 79% for a user against himself, because four surfaces computed four
 * different numbers: the deck's inline formula, the insights endpoint's
 * invented subscores clamped over a placeholder stored score, the matching
 * heuristic engine, and the raw stored `match_score` (written as the
 * placeholder 50 at like time). This service extracts the deck formula —
 * the one surface whose value was stable and prep-verified — and every
 * surface now reads from it.
 *
 * Determinism contract:
 * - The score is a pure function of the two users' stored profiles and the
 *   other party's public photo count. No request-scoped inputs (no
 *   query-string coordinates), no randomness, no time-of-day terms.
 * - The formula is directional (it reads the viewer's preferences), so the
 *   canonical direction is fixed: the LOWER user id is always the viewer.
 *   Both members of the pair, and every surface, therefore see the same
 *   number for the pair.
 * - A user is never scored against themselves: computePairScore returns
 *   null for a self-pair and surfaces must render nothing.
 */

export interface PairProfileLike {
  interests?: unknown;
  preferences?: unknown;
  gender?: string | null;
  sexual_orientation?: string | null;
  date_of_birth?: Date | string | null;
  // Prisma Decimal at runtime — the scorer Number()s these before use.
  location_latitude?: unknown;
  location_longitude?: unknown;
  is_verified?: boolean | null;
  bio?: string | null;
  display_name?: string | null;
  location_city?: string | null;
}

export interface PairScoreComponents {
  base: number;
  shared_interests: number;
  age_preference: number;
  orientation_fit: number;
  proximity: number;
  verified: number;
  bio: number;
  photos: number;
  completeness: number;
}

export interface PairScore {
  score: number;
  components: PairScoreComponents;
  shared_interests: string[];
  distance_meters: number | null;
}

export const PAIR_SCORE_MAX: Record<keyof PairScoreComponents, number> = {
  base: 20,
  shared_interests: 40,
  age_preference: 15,
  orientation_fit: 10,
  proximity: 15,
  verified: 5,
  bio: 5,
  photos: 5,
  completeness: 5,
};

function parseJson(val: any): any {
  if (val == null) return null;
  if (typeof val === 'object') return val;
  if (typeof val === 'string') {
    try { return JSON.parse(val); } catch { return null; }
  }
  return null;
}

function parseArr(val: any): string[] {
  if (Array.isArray(val)) return val.map((v) => String(v));
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed.map((v) => String(v)) : [];
    } catch {
      return val.split(',').map((entry) => entry.trim()).filter(Boolean);
    }
  }
  return [];
}

function ageOf(profile: PairProfileLike): number | null {
  if (!profile.date_of_birth) return null;
  return new Date().getFullYear() - new Date(profile.date_of_birth as any).getFullYear();
}

function haversineMeters(
  lat1: number, lng1: number, lat2: number, lng2: number,
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lng2 - lng1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 1000);
}

/**
 * Pure pair score. `viewer` supplies the preferences/orientation/interests;
 * `other` supplies the attributes being scored. Callers must pass the pair
 * in canonical order (lower user id as viewer) — computePairScore does.
 * Extracted verbatim from the deck scorer in routes/matches.ts GET /.
 */
export function scorePairProfiles(
  viewer: PairProfileLike,
  other: PairProfileLike,
  otherPhotoCount: number,
): PairScore {
  const viewerPrefs: any = parseJson(viewer.preferences);
  const viewerInterests = parseArr(viewer.interests);
  const otherInterests = parseArr(other.interests);
  const sharedInterests = viewerInterests.filter((i) => otherInterests.includes(i));

  const prefMinAge = viewerPrefs?.age_min || 18;
  const prefMaxAge = viewerPrefs?.age_max || 99;
  const otherAge = ageOf(other);

  const components: PairScoreComponents = {
    base: 20,
    shared_interests: Math.min(sharedInterests.length * 10, 40),
    age_preference: otherAge && otherAge >= prefMinAge && otherAge <= prefMaxAge ? 15 : 0,
    orientation_fit: 0,
    proximity: 0,
    verified: other.is_verified ? 5 : 0,
    bio: other.bio && other.bio.length > 20 ? 5 : 0,
    photos: otherPhotoCount > 0 ? 5 : 0,
    completeness: 0,
  };

  const viewerGender = viewer.gender || null;
  const otherGender = other.gender || null;
  const orientation = viewer.sexual_orientation;
  if (orientation === 'straight' && otherGender && otherGender !== viewerGender) components.orientation_fit = 10;
  else if ((orientation === 'gay' || orientation === 'lesbian') && otherGender === viewerGender) components.orientation_fit = 10;
  else if (orientation === 'bisexual' || orientation === 'pansexual' || orientation === 'queer') components.orientation_fit = 10;

  let distanceMeters: number | null = null;
  const vLat = viewer.location_latitude != null ? Number(viewer.location_latitude) : null;
  const vLng = viewer.location_longitude != null ? Number(viewer.location_longitude) : null;
  const oLat = other.location_latitude != null ? Number(other.location_latitude) : null;
  const oLng = other.location_longitude != null ? Number(other.location_longitude) : null;
  if (vLat != null && vLng != null && oLat != null && oLng != null
    && Number.isFinite(vLat) && Number.isFinite(vLng) && Number.isFinite(oLat) && Number.isFinite(oLng)) {
    distanceMeters = haversineMeters(vLat, vLng, oLat, oLng);
    if (distanceMeters < 5000) components.proximity = 15;
    else if (distanceMeters < 25000) components.proximity = 8;
    else if (distanceMeters < 50000) components.proximity = 3;
  }

  let completeness = 0;
  if (other.display_name) completeness++;
  if (other.bio && other.bio.length > 20) completeness++;
  if (other.date_of_birth) completeness++;
  if (other.location_city) completeness++;
  if (otherInterests.length >= 3) completeness++;
  if (completeness >= 4) components.completeness = 5;

  const total = Object.values(components).reduce((a, b) => a + b, 0);
  return {
    score: Math.min(99, total),
    components,
    shared_interests: sharedInterests,
    distance_meters: distanceMeters,
  };
}

/** Component attainment as a 0–100 percentage of that component's maximum. */
export function componentAttainment(components: PairScoreComponents): Record<keyof PairScoreComponents, number> {
  const out = {} as Record<keyof PairScoreComponents, number>;
  (Object.keys(PAIR_SCORE_MAX) as (keyof PairScoreComponents)[]).forEach((key) => {
    out[key] = Math.round((components[key] / PAIR_SCORE_MAX[key]) * 100);
  });
  return out;
}

async function loadProfile(userId: bigint) {
  return prisma.user_profiles.findFirst({ where: { user_id: userId } });
}

async function loadPublicPhotoCount(userId: bigint): Promise<number> {
  // Defensive: a partial prisma surface (or a DB blip) must degrade the
  // photo component to 0, never throw the whole score away.
  try {
    return await prisma.photos.count({ where: { user_id: userId, is_private: false } });
  } catch {
    return 0;
  }
}

/**
 * Canonical pair score for two user ids. Returns null for a self-pair.
 * Loads both profiles and the canonical "other" party's public photo count.
 */
export async function computePairScore(userIdA: bigint, userIdB: bigint): Promise<PairScore | null> {
  if (userIdA === userIdB) return null;
  const [viewerId, otherId] = userIdA < userIdB ? [userIdA, userIdB] : [userIdB, userIdA];
  const [viewerProfile, otherProfile, otherPhotoCount] = await Promise.all([
    loadProfile(viewerId),
    loadProfile(otherId),
    loadPublicPhotoCount(otherId),
  ]);
  if (!viewerProfile || !otherProfile) {
    // A missing profile scores as the bare base on empty attributes rather
    // than failing the surface that asked.
    return scorePairProfiles((viewerProfile || {}) as PairProfileLike, (otherProfile || {}) as PairProfileLike, otherPhotoCount);
  }
  return scorePairProfiles(viewerProfile as PairProfileLike, otherProfile as PairProfileLike, otherPhotoCount);
}
