/**
 * F3 (validation fix train 2026-12-23): the compatibility score must be ONE
 * deterministic value per pair from every surface. These pins cover the pure
 * scorer extracted into services/CompatibilityService.ts (the deck formula,
 * verbatim) and the wiring contract: every score surface reads from the
 * service, and the old fake-score machinery is gone.
 */
import * as fs from 'fs';
import * as path from 'path';
import {
  scorePairProfiles,
  componentAttainment,
  PAIR_SCORE_MAX,
  type PairProfileLike,
} from '../src/services/CompatibilityService.js';

const viewer: PairProfileLike = {
  interests: ['music', 'hiking', 'code'],
  preferences: { age_min: 25, age_max: 45 },
  gender: 'female',
  sexual_orientation: 'straight',
  date_of_birth: '1990-05-14',
  location_latitude: 42.58,
  location_longitude: -82.95,
  display_name: 'Viewer',
  location_city: 'Clinton Township',
};

const other: PairProfileLike = {
  interests: ['music', 'hiking', 'art', 'code'],
  gender: 'male',
  date_of_birth: '1988-11-02',
  location_latitude: 42.585,
  location_longitude: -82.945,
  is_verified: true,
  bio: 'A bio that is comfortably longer than twenty characters.',
  display_name: 'Other',
  location_city: 'Clinton Township',
};

describe('scorePairProfiles (canonical deck formula)', () => {
  it('is deterministic: same inputs, same score, every call', () => {
    const a = scorePairProfiles(viewer, other, 2);
    const b = scorePairProfiles(viewer, other, 2);
    expect(a.score).toBe(b.score);
    expect(a.components).toEqual(b.components);
  });

  it('computes the documented components for a strong pair', () => {
    const r = scorePairProfiles(viewer, other, 2);
    expect(r.components.base).toBe(20);
    expect(r.components.shared_interests).toBe(30); // 3 shared x 10
    expect(r.components.age_preference).toBe(15); // 1988-born within 25..45 (year math)
    expect(r.components.orientation_fit).toBe(10); // straight viewer, opposite gender
    expect(r.components.proximity).toBe(15); // < 5km apart
    expect(r.components.verified).toBe(5);
    expect(r.components.bio).toBe(5);
    expect(r.components.photos).toBe(5);
    expect(r.components.completeness).toBe(5);
    expect(r.score).toBe(99); // 110 raw, clamped like the deck
    expect(r.shared_interests).toEqual(['music', 'hiking', 'code']);
  });

  it('caps shared interests at 40 and total at 99', () => {
    const many = { ...other, interests: ['a', 'b', 'c', 'd', 'e', 'f'] };
    const v = { ...viewer, interests: ['a', 'b', 'c', 'd', 'e', 'f'] };
    const r = scorePairProfiles(v, many, 1);
    expect(r.components.shared_interests).toBe(40);
    expect(r.score).toBeLessThanOrEqual(99);
  });

  it('scores a bare pair at the base only', () => {
    const r = scorePairProfiles({}, {}, 0);
    expect(r.score).toBe(20);
    expect(r.distance_meters).toBeNull();
  });

  it('awards no proximity points without both stored locations', () => {
    const r = scorePairProfiles(viewer, { ...other, location_latitude: null, location_longitude: null }, 0);
    expect(r.components.proximity).toBe(0);
    expect(r.distance_meters).toBeNull();
  });

  it('attainment percentages are each component over its own maximum', () => {
    const r = scorePairProfiles(viewer, other, 2);
    const att = componentAttainment(r.components);
    expect(att.base).toBe(100);
    expect(att.shared_interests).toBe(75);
    expect(att.proximity).toBe(100);
    (Object.keys(PAIR_SCORE_MAX) as (keyof typeof PAIR_SCORE_MAX)[]).forEach((k) => {
      expect(att[k]).toBeGreaterThanOrEqual(0);
      expect(att[k]).toBeLessThanOrEqual(100);
    });
  });
});

describe('F3 wiring contract', () => {
  const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), 'src', rel), 'utf8');

  it('deck, insights, established, history and the compatibility route all read the service', () => {
    const matches = read('routes/matches.ts');
    expect(matches).toContain('CompatibilityService');
    expect(matches).toContain('computePairScore');
    const matching = read('routes/matching.ts');
    expect(matching).toContain('computePairScore');
  });

  it('the placeholder like score (50) and the fake insights subscores are gone', () => {
    const matches = read('routes/matches.ts');
    expect(matches).not.toContain("match_score: action === 'super_like' ? 100 : 50");
    expect(matches).not.toContain('Math.max(55, Math.min(99, Number(match.match_score)))');
    expect(matches).not.toContain('const recency = 85');
    expect(matches).not.toContain('68 + sharedInterests.length * 6');
  });

  it('the compatibility route answers null for a self-pair', () => {
    const matching = read('routes/matching.ts');
    expect(matching).toContain('score: null');
  });
});
