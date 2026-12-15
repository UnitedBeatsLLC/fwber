import type { RecommendationAnalytics } from './api/recommendations';

/**
 * Pure presentation helpers for the recommendation analytics panel.
 * Kept free of React so the honesty rules below are unit-testable.
 *
 * Metrics honesty: a metric whose denominator is not measured must not be
 * rendered as a confident number. The backend returns 0 for unmeasured CTR /
 * satisfaction and says so in `improvement_suggestions`; these helpers mirror
 * that by attaching an explicit note rather than dressing 0 up as a result.
 */

export interface InsightStat {
  key: string;
  label: string;
  value: string;
  note?: string;
}

export function formatPercent(rate: number): string {
  if (!Number.isFinite(rate)) return '—';
  return `${(rate * 100).toFixed(1)}%`;
}

export function formatSatisfaction(satisfaction: number): string {
  if (!Number.isFinite(satisfaction)) return '—';
  return `${(satisfaction * 5).toFixed(1)} / 5`;
}

export function hasAnySignal(analytics: RecommendationAnalytics | null | undefined): boolean {
  if (!analytics) return false;
  return (
    analytics.total_recommendations > 0 ||
    analytics.click_through_rate > 0 ||
    analytics.user_satisfaction > 0 ||
    analytics.top_performing_types.length > 0
  );
}

export function insightStats(analytics: RecommendationAnalytics): InsightStat[] {
  return [
    {
      key: 'total',
      label: 'Tracked recommendations',
      value: String(analytics.total_recommendations),
      note: 'Impressions when recorded, otherwise recorded actions.',
    },
    {
      key: 'ctr',
      label: 'Click-through rate',
      value: formatPercent(analytics.click_through_rate),
      note: analytics.click_through_rate > 0 ? undefined : 'No measured clicks yet — see notes below.',
    },
    {
      key: 'satisfaction',
      label: 'Satisfaction',
      value: formatSatisfaction(analytics.user_satisfaction),
      note: analytics.user_satisfaction > 0 ? undefined : 'No ratings yet — see notes below.',
    },
  ];
}
