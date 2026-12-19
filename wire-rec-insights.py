import sys

# --- use-recommendations.ts: make useRecommendationMetrics return the inner
# analytics (not the response wrapper) plus a real error, so the page can
# render honest numbers.
p1 = r'C:\Users\hyper\workspace\fwber\fwber-frontend\lib\hooks\use-recommendations.ts'
b1 = open(p1, 'rb').read()
E1 = '\r\n' if b'\r\n' in b1 else '\n'
t1 = b1.decode('utf-8')

old_hook = E1.join([
    'export function useRecommendationMetrics() {',
    '  const { data: analytics } = useRecommendationAnalytics({',
    "    timeframe: '7d',",
    '    enabled: true,',
    '  });',
    '  ',
    '  return {',
    '    analytics,',
    '    isLoading: !analytics,',
    '    error: null,',
    '  };',
    '}',
])
new_hook = E1.join([
    'export function useRecommendationMetrics() {',
    '  const { data, isLoading, error } = useRecommendationAnalytics({',
    "    timeframe: '7d',",
    '    enabled: true,',
    '  });',
    '',
    '  return {',
    '    analytics: data?.analytics,',
    '    timeframe: data?.timeframe,',
    '    generatedAt: data?.generated_at,',
    '    isLoading,',
    '    error,',
    '  };',
    '}',
])
if old_hook not in t1:
    print('FAIL hook-anchor not found')
    sys.exit(1)
t1 = t1.replace(old_hook, new_hook, 1)
open(p1, 'wb').write(t1.encode('utf-8'))
print('OK use-recommendations.ts metrics hook reshaped')

# --- app/recommendations/page.tsx: mount the metrics hook, render the
# insights panel, and stamp feedback rows with the recommendation type so the
# analytics top-types rollup is real.
p2 = r'C:\Users\hyper\workspace\fwber\fwber-frontend\app\recommendations\page.tsx'
b2 = open(p2, 'rb').read()
E = '\r\n' if b'\r\n' in b2 else '\n'
t2 = b2.decode('utf-8')

def must_replace(text, old, new, label):
    if old not in text:
        print('FAIL', label, 'anchor not found')
        sys.exit(1)
    if text.count(old) != 1:
        print('FAIL', label, 'count=', text.count(old))
        sys.exit(1)
    return text.replace(old, new, 1)

# 1. import useRecommendationMetrics
t2 = must_replace(
    t2,
    '  useRecommendationCache,',
    '  useRecommendationCache,' + E + '  useRecommendationMetrics,',
    'import useRecommendationMetrics',
)

# 2. import the insights panel
t2 = must_replace(
    t2,
    "import type { FeedItem, Recommendation, TrendingContent } from '@/lib/api/recommendations';",
    "import type { FeedItem, Recommendation, TrendingContent } from '@/lib/api/recommendations';"
    + E + "import { RecommendationInsights } from '@/components/RecommendationInsights';",
    'import RecommendationInsights',
)

# 3. mount the metrics hook
t2 = must_replace(
    t2,
    '  const feedbackMutation = useRecommendationFeedback();',
    '  const feedbackMutation = useRecommendationFeedback();' + E
    + '  const {' + E
    + '    analytics: recommendationAnalytics,' + E
    + '    timeframe: metricsTimeframe,' + E
    + '    generatedAt: metricsGeneratedAt,' + E
    + '    isLoading: isLoadingMetrics,' + E
    + '    error: metricsError,' + E
    + '  } = useRecommendationMetrics();',
    'mount useRecommendationMetrics',
)

# 4. handleRecommendationAction gains a type param and stamps the payload
t2 = must_replace(
    t2,
    '    contentId: string,' + E + '    rating?: number' + E + '  ) => {',
    '    contentId: string,' + E + '    rating?: number,' + E + '    type?: string' + E + '  ) => {',
    'handleRecommendationAction signature',
)
t2 = must_replace(
    t2,
    '        content_id: contentId,' + E + '        rating,',
    '        content_id: contentId,' + E + '        rating,' + E + '        type,',
    'feedback payload type',
)

# 5. call sites pass recommendation.type
t2 = must_replace(
    t2,
    "onClick={() => handleRecommendationAction(recommendation.id, 'like', contentId, 5)}",
    "onClick={() => handleRecommendationAction(recommendation.id, 'like', contentId, 5, recommendation.type)}",
    'like call site',
)
t2 = must_replace(
    t2,
    "onClick={() => handleRecommendationAction(recommendation.id, 'dislike', contentId, 1)}",
    "onClick={() => handleRecommendationAction(recommendation.id, 'dislike', contentId, 1, recommendation.type)}",
    'dislike call site',
)
t2 = must_replace(
    t2,
    "onClick={() => handleRecommendationAction(recommendation.id, 'share', contentId)}",
    "onClick={() => handleRecommendationAction(recommendation.id, 'share', contentId, undefined, recommendation.type)}",
    'share call site',
)

# 6. render the panel between the Context card and the tab strip
panel = E.join([
    '          <RecommendationInsights',
    '            analytics={recommendationAnalytics}',
    '            isLoading={isLoadingMetrics}',
    '            error={metricsError}',
    '            timeframe={metricsTimeframe}',
    '            generatedAt={metricsGeneratedAt}',
    '          />',
    '',
])
t2 = must_replace(
    t2,
    '          </Card>' + E + E + '          <div className="flex flex-wrap gap-3">' + E + '            {TAB_CONFIG.map',
    '          </Card>' + E + E + panel + '          <div className="flex flex-wrap gap-3">' + E + '            {TAB_CONFIG.map',
    'insights panel insert',
)

open(p2, 'wb').write(t2.encode('utf-8'))
print('OK app/recommendations/page.tsx wired')
