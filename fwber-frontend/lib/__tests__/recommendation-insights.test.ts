import test from 'node:test';
import assert from 'node:assert/strict';

import {
  formatPercent,
  formatSatisfaction,
  hasAnySignal,
  insightStats,
} from '../recommendation-insights.ts';
import type { RecommendationAnalytics } from '../api/recommendations.ts';

function analytics(overrides: Partial<RecommendationAnalytics> = {}): RecommendationAnalytics {
  return {
    total_recommendations: 0,
    click_through_rate: 0,
    user_satisfaction: 0,
    top_performing_types: [],
    improvement_suggestions: [],
    ...overrides,
  };
}

test('formatPercent renders a ratio as a percentage', () => {
  assert.equal(formatPercent(0.0345), '3.5%');
  assert.equal(formatPercent(0), '0.0%');
  assert.equal(formatPercent(1), '100.0%');
});

test('formatPercent renders non-finite input as an em dash, not NaN%', () => {
  assert.equal(formatPercent(NaN), '—');
  assert.equal(formatPercent(Infinity), '—');
});

test('formatSatisfaction renders the 0..1 mean as a 5-point score', () => {
  assert.equal(formatSatisfaction(0.6), '3.0 / 5');
  assert.equal(formatSatisfaction(0), '0.0 / 5');
  assert.equal(formatSatisfaction(1), '5.0 / 5');
});

test('hasAnySignal is false for empty and undefined analytics', () => {
  assert.equal(hasAnySignal(undefined), false);
  assert.equal(hasAnySignal(null), false);
  assert.equal(hasAnySignal(analytics()), false);
});

test('hasAnySignal is true when any one field is populated', () => {
  assert.equal(hasAnySignal(analytics({ total_recommendations: 1 })), true);
  assert.equal(hasAnySignal(analytics({ click_through_rate: 0.1 })), true);
  assert.equal(hasAnySignal(analytics({ user_satisfaction: 0.4 })), true);
  assert.equal(hasAnySignal(analytics({ top_performing_types: ['ai'] })), true);
});

test('insightStats attaches an honesty note to unmeasured rates', () => {
  const stats = insightStats(analytics({ total_recommendations: 12 }));
  const ctr = stats.find((s) => s.key === 'ctr');
  const satisfaction = stats.find((s) => s.key === 'satisfaction');
  assert.ok(ctr);
  assert.equal(ctr.value, '0.0%');
  assert.match(ctr.note ?? '', /No measured clicks yet/);
  assert.ok(satisfaction);
  assert.match(satisfaction.note ?? '', /No ratings yet/);
});

test('insightStats omits the note once the rate is actually measured', () => {
  const stats = insightStats(
    analytics({ total_recommendations: 40, click_through_rate: 0.125, user_satisfaction: 0.8 })
  );
  const ctr = stats.find((s) => s.key === 'ctr');
  const satisfaction = stats.find((s) => s.key === 'satisfaction');
  assert.equal(ctr?.value, '12.5%');
  assert.equal(ctr?.note, undefined);
  assert.equal(satisfaction?.value, '4.0 / 5');
  assert.equal(satisfaction?.note, undefined);
});

test('insightStats always labels the mixed denominator honestly', () => {
  const stats = insightStats(analytics({ total_recommendations: 3 }));
  const total = stats.find((s) => s.key === 'total');
  assert.equal(total?.value, '3');
  assert.match(total?.note ?? '', /Impressions when recorded/);
});
