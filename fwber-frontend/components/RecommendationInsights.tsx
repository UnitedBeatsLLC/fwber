'use client';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { BarChart3 } from 'lucide-react';

import type { RecommendationAnalytics } from '@/lib/api/recommendations';
import { hasAnySignal, insightStats } from '@/lib/recommendation-insights';

/**
 * Presentational panel for the caller's own recommendation performance.
 * All numbers come from GET /recommendations/analytics (caller-scoped).
 * Unmeasured rates render as 0 with an explicit note — never a confident
 * percentage whose denominator was never recorded.
 */
export function RecommendationInsights({
  analytics,
  isLoading,
  error,
  timeframe,
  generatedAt,
}: {
  analytics?: RecommendationAnalytics;
  isLoading?: boolean;
  error?: unknown;
  timeframe?: string;
  generatedAt?: string;
}) {
  return (
    <Card className="border-border dark:border-border bg-card dark:dark:border-border dark:bg-background">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg text-foreground dark:text-foreground">
          <BarChart3 className="h-5 w-5 text-purple-500" />
          How your recommendations are doing
        </CardTitle>
        <CardDescription>
          {timeframe
            ? `Your signals over the last ${timeframe}. Only your own activity is counted.`
            : 'Your own signals only. Nothing here is shared with other members.'}
          {generatedAt ? ` Updated ${generatedAt}.` : ''}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {isLoading ? (
          <p className="text-sm text-muted-foreground dark:text-muted-foreground">Loading your signals…</p>
        ) : error ? (
          <p className="text-sm text-muted-foreground dark:text-muted-foreground">
            Signals are unavailable right now. Try again later.
          </p>
        ) : !analytics || !hasAnySignal(analytics) ? (
          <p className="text-sm text-muted-foreground dark:text-muted-foreground">
            No signals yet. Like, pass, or share a recommendation and this panel will fill in.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {insightStats(analytics).map((stat) => (
                <div
                  key={stat.key}
                  className="rounded-lg border border-border px-4 py-3 dark:border-border"
                >
                  <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground dark:text-muted-foreground">
                    {stat.label}
                  </div>
                  <div className="mt-1 text-2xl font-semibold text-foreground dark:text-foreground">
                    {stat.value}
                  </div>
                  {stat.note ? (
                    <div className="mt-1 text-xs text-muted-foreground dark:text-muted-foreground">
                      {stat.note}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>

            {analytics.top_performing_types.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground dark:text-muted-foreground">
                  Strongest types
                </span>
                {analytics.top_performing_types.map((type) => (
                  <Badge key={type} variant="secondary">
                    {type}
                  </Badge>
                ))}
              </div>
            ) : null}

            {analytics.improvement_suggestions.length > 0 ? (
              <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground dark:text-muted-foreground">
                {analytics.improvement_suggestions.map((suggestion) => (
                  <li key={suggestion}>{suggestion}</li>
                ))}
              </ul>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}
