import type { Metadata, Viewport } from 'next'
import { headers } from 'next/headers'
import { Inter } from 'next/font/google'
import { Suspense } from 'react'
import './globals.css'
import { AuthProvider } from '@/lib/auth-context'
import QueryProvider from '@/lib/query-client'
import PerformanceMonitor from '@/components/PerformanceMonitor'
import { ToastProvider } from '@/components/ToastProvider'
import NotificationPermissionHandler from '@/components/NotificationPermissionHandler'
import SentryInitializer from '@/components/SentryInitializer'
import { ThemeProvider } from '@/components/ThemeProvider'
import { ParityProvider } from '@/components/ParityProvider'
import FeedbackModal from '@/components/FeedbackModal'
import DobGate from '@/components/DobGate'
// Legacy: Mercure provider removed, migrated to Reverb WebSocket
import { SolanaProvider } from '@/components/SolanaProvider'
import JsonLd from '@/components/JsonLd'
import NotificationListener from '@/components/realtime/NotificationListener'
import PWAInstallPrompt from '@/components/PWAInstallPrompt'
import AnalyticsProvider from '@/components/AnalyticsProvider'
import { AnimatedParticles } from '@/components/AnimatedParticles'
import SafeWalkTracker from '@/components/safety/SafeWalkTracker'
import AssetRecovery from '@/components/AssetRecovery'
import { AuthenticatedRealtimeProvider } from '@/components/AuthenticatedRealtimeProvider'
import { TooltipProvider } from '@/components/ui/tooltip'
import GlobalSubpageNav from '@/components/GlobalSubpageNav'
import NativeForegroundNotificationBridge from '@/components/NativeForegroundNotificationBridge'
import NativeExpoPushTokenBridge from '@/components/NativeExpoPushTokenBridge'

// Nonce-based CSP requires request-time rendering. Next only extracts the nonce from the
// incoming Content-Security-Policy request header during SSR; statically prerendered HTML
// is baked at build time with no headers, so its <script> tags can never carry the nonce.
// Without this, middleware/proxy can set the response CSP correctly and every page still
// serves 0 nonced scripts (the gap we chased across 2.3.132–2.3.141).
// Cost: no full-route static HTML cache. Acceptable — the app is auth-heavy and the
// landing/marketing surfaces still get CDN/HTML compression, just not build-time HTML.
export const dynamic = 'force-dynamic'

const inter = Inter({
  variable: '--font-inter',
  subsets: ['latin'],
  display: 'swap', // Optimize font loading
})

const faviconVersion =
  process.env.NEXT_PUBLIC_PROJECT_VERSION || process.env.NEXT_PUBLIC_FRONTEND_VERSION || '2.3.61'

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f97316' },
    { media: '(prefers-color-scheme: dark)', color: '#0f172a' },
  ],
}

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || 'https://fwber.online'),
  title: 'fwber.online - Social Network - Join the Revolution in Social Networking',
  description:
    'Social Network - Friends, Dating, Connect, Ads, Groups, Fun, Love, and More! Sign up now to get 50 Tokens for AI Avatars and 3 Days of Gold Premium! fwber is the definitive privacy-first social network for dating, friends, and lifestyle matching.',
  keywords: [
    'dating',
    'matching',
    'relationships',
    'connect',
    'friends',
    'groups',
    'ads',
    'free tokens',
    'premium dating',
    'ai avatars',
    'art',
  ],
  authors: [{ name: 'fwber.online Team' }],
  manifest: '/manifest.json',
  icons: {
    icon: [
      { url: `/favicon.svg?v=${faviconVersion}`, type: 'image/svg+xml' },
      { url: '/icons/icon-192x192.png', type: 'image/png', sizes: '192x192' },
      { url: '/icons/icon-512x512.png', type: 'image/png', sizes: '512x512' },
      { url: `/icon.svg?v=${faviconVersion}`, type: 'image/svg+xml', sizes: 'any' },
    ],
    apple: [{ url: '/icons/icon-192x192.png' }],
  },
  openGraph: {
    title: 'fwber.online - Social Network - Free Tokens for AI Avatars & Gold Premium!',
    description:
      'Sign up today with a referral link to unlock 50 Tokens for custom AI Avatars and 3 Days of Gold Premium instantly. Experience the best in social networking.',
    url: process.env.NEXT_PUBLIC_APP_URL || 'https://fwber.online',
    type: 'website',
    locale: 'en_US',
    siteName: 'FWBer',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'fwber.online - Social Network - Get Free Tokens & Gold Premium!',
    description:
      'Sign up today to unlock 50 Tokens for custom AI Avatars and 3 Days of Gold Premium instantly.',
  },
  alternates: {
    types: {
      'application/json+oembed': `${
        process.env.NEXT_PUBLIC_APP_URL || 'https://fwber.online'
      }/api/oembed`,
    },
  },
  robots: {
    index: true,
    follow: true,
  },
  // Performance optimizations
  other: {
    'X-DNS-Prefetch-Control': 'on',
    'mobile-web-app-capable': 'yes',
    'apple-mobile-web-app-status-bar-style': 'black-translucent',
    'msvalidate.01': '3687B14003662979659C80945D506F38',
    // JSON-LD structured data via metadata (Next.js App Router renders 'other' entries as <meta> tags)
    // For search engines, we also serve structured data via /api/og/route.ts and app/sitemap.ts
  },
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // x-nonce is set on the request by proxy/middleware alongside the CSP header.
  // next-themes emits a pre-hydration inline script that must carry the same nonce
  // or strict-dynamic CSP will block it (theme flash + no FOUC guard).
  const requestHeaders = await headers()
  const nonce = requestHeaders.get('x-nonce') ?? undefined

  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        {/* DNS prefetch for better performance */}
        <link rel="dns-prefetch" href="//api.fwber.online" />
        <link rel="preconnect" href="https://api.fwber.online" />
      </head>

      <body
        className="text-optimized min-h-screen bg-background font-sans antialiased"
        suppressHydrationWarning
      >
        <JsonLd />
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
          nonce={nonce}
        >
          <ParityProvider>
          <QueryProvider>
            <AuthProvider>
              <SolanaProvider>
                <DobGate />
                <AssetRecovery />
                <NotificationPermissionHandler />
                <SentryInitializer />
                <GlobalSubpageNav />
                <PWAInstallPrompt />
                <Suspense fallback={null}>
                  <AnalyticsProvider />
                </Suspense>
                <ToastProvider>
                  <AnimatedParticles />
                  <AuthenticatedRealtimeProvider>
                    <NativeForegroundNotificationBridge />
                    <NativeExpoPushTokenBridge />
                    <NotificationListener />
                    <SafeWalkTracker />
                    <TooltipProvider>
                      <div className="relative flex min-h-screen flex-col">
                        <div className="flex-1">{children}</div>
                      </div>
                    </TooltipProvider>
                    <FeedbackModal />
                    <PerformanceMonitor />
                    {/* Version badge — reads from centralized root VERSION file at build time via next.config.js */}
                    <div className="pointer-events-none fixed bottom-1 right-1 z-50 text-[10px] text-muted-foreground opacity-50">
                      v
                      {process.env.NEXT_PUBLIC_PROJECT_VERSION ||
                        process.env.NEXT_PUBLIC_FRONTEND_VERSION ||
                        '2.3.61'}
                    </div>
                  </AuthenticatedRealtimeProvider>
                </ToastProvider>
              </SolanaProvider>
            </AuthProvider>
          </QueryProvider>
          </ParityProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
