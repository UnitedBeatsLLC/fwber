// This file configures the initialization of Sentry for edge features (middleware, edge routes, and pages router).
// The config you add here will be used whenever one of the edge features is loaded.
// Note that this config is unrelated to the Vercel Edge Runtime and is also required when running locally.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

const fs = require('fs')
const path = require('path')

// Read versions
const getVersion = () => {
  try {
    return fs.readFileSync(path.join(__dirname, '../VERSION'), 'utf8').trim()
  } catch (e) {
    return '0.0.0-unknown'
  }
}

const getBackendVersion = () => {
  for (const candidate of [
    path.join(__dirname, '../fwber-backend-ts/VERSION'),
    path.join(__dirname, '../VERSION'),
  ]) {
    try {
      const v = fs.readFileSync(candidate, 'utf8').trim()
      if (v) return v
    } catch (e) {}
  }
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(__dirname, '../fwber-backend-ts/package.json'), 'utf8')
    )
    return pkg.version
  } catch (e) {
    return '0.0.0-unknown'
  }
}

const getFrontendVersion = () => {
  // Prefer centralized root VERSION first so footer/admin version badges never drift
  for (const candidate of [path.join(__dirname, '../VERSION'), path.join(__dirname, 'VERSION')]) {
    try {
      const v = fs.readFileSync(candidate, 'utf8').trim()
      if (v) return v
    } catch (e) {}
  }
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'))
    return pkg.version
  } catch (e) {
    return '0.0.0-unknown'
  }
}

const { withSentryConfig } = (() => {
  try {
    return require('@sentry/nextjs')
  } catch {
    return { withSentryConfig: (c) => c }
  }
})()
const withPWA = (config) => config // Passthrough until PWA is fixed

const withBundleAnalyzer = require('@next/bundle-analyzer')({
  enabled: process.env.ANALYZE === 'true',
})

const nextMajor = (() => {
  try {
    const nextPkg = require('next/package.json')
    return parseInt(String(nextPkg.version).split('.')[0], 10) || 16
  } catch {
    return 16
  }
})()

/** @type {import('next').NextConfig} */
const nextConfig = {
  // outputFileTracingRoot only works in monorepo; Vercel builds fwber-frontend/ as root
  ...(fs.existsSync(path.join(__dirname, '../VERSION'))
    ? { outputFileTracingRoot: path.join(__dirname, '../') }
    : {}),

  // Standalone output for self-contained Hetzner deployment
  output: 'standalone',

  // Performance optimizations
  compress: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,

  // Environment variables
  env: {
    NEXT_PUBLIC_PROJECT_VERSION: getVersion(),
    NEXT_PUBLIC_BACKEND_VERSION: getBackendVersion(),
    NEXT_PUBLIC_FRONTEND_VERSION: getFrontendVersion(),
  },

  // Experimental features for better performance
  experimental: {
    optimizeCss: false,
    optimizePackageImports: ['@tanstack/react-query', 'lucide-react'],
  },
  typescript: {
    ignoreBuildErrors: true,
  },

  // Image optimization
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'api.fwber.online' },
      { protocol: 'https', hostname: 'fwber.online' },
      { protocol: 'https', hostname: 'www.fwber.online' },
      { protocol: 'https', hostname: 'fwber.com' },
      { protocol: 'https', hostname: 'www.fwber.com' },
      { protocol: 'https', hostname: '**.amazonaws.com' },
      { protocol: 'https', hostname: '**.cloudfront.net' },
      { protocol: 'https', hostname: 'oaidalleapiprodscus.blob.core.windows.net' },
      { protocol: 'https', hostname: '**.googleapis.com' },
      { protocol: 'https', hostname: 'api.dicebear.com' },
      { protocol: 'http', hostname: '127.0.0.1', port: '8002', pathname: '/files/**' },
      { protocol: 'http', hostname: '127.0.0.1', port: '8002', pathname: '/storage/**' },
      { protocol: 'http', hostname: 'localhost', port: '8002', pathname: '/files/**' },
      { protocol: 'http', hostname: 'localhost', port: '8002', pathname: '/storage/**' },
      { protocol: 'http', hostname: 'localhost', port: '8002', pathname: '/images/**' },
      { protocol: 'http', hostname: '127.0.0.1', port: '4003', pathname: '/**' },
      { protocol: 'http', hostname: 'localhost', port: '4003', pathname: '/**' },
      { protocol: 'http', hostname: 'localhost', port: '8000', pathname: '/**' },
    ],
    formats: ['image/webp', 'image/avif'],
    minimumCacheTTL: 60,
    // Next 16 defaults qualities to [75] only — any other quality prop is
    // silently coerced. Guarded on nextMajor >= 16 so local Next 15 dev trees
    // do not emit an unrecognized-key warning.
    ...(nextMajor >= 16 ? { qualities: [75, 85, 90] } : {}),
    dangerouslyAllowSVG: true,
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
    unoptimized: process.env.NODE_ENV === 'development',
  },

  // Bundle optimization
  webpack: (config, { dev, isServer }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
        crypto: false,
        encoding: false,
      }
    }

    config.ignoreWarnings = [
      ...(config.ignoreWarnings || []),
      { module: /node_modules\/@vladmandic\/face-api/ },
      { module: /node_modules\/zustand/ },
    ]

    return config
  },

  // Unified Headers Method
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-DNS-Prefetch-Control', value: 'on' },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          // CSP IS INTENTIONALLY NOT SET HERE.
          //
          // next.config.js `headers()` emits a STATIC policy identical for every request, so it can
          // never carry a per-request nonce -- and it OVERRIDES whatever middleware sets, silently
          // defeating the nonce entirely. This was the hidden reason every nonce attempt in this repo
          // appeared to work in isolation but never reached the served HTML.
          //
          // The policy is now built per request in proxy.ts (buildCspWithNonce), which forwards
          // it on the request so Next stamps its <script> tags AND sets it on the response the browser
          // enforces. Do not reintroduce a static CSP here.

          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(self), microphone=(self), geolocation=(self)',
          },
        ],
      },
      {
        source: '/static/(.*)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/_next/static/(.*)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/fonts/(.*)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/images/(.*)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, must-revalidate' }],
      },
    ]
  },

  async rewrites() {
    return [
      {
        source: '/api/:path((?!sentry-tunnel|oembed).*)',
        destination: 'https://api.fwber.online/api/:path*',
      },
      {
        source: '/.well-known/webfinger',
        destination: 'https://api.fwber.online/.well-known/webfinger',
      },
      {
        source: '/.well-known/nodeinfo',
        destination: 'https://api.fwber.online/.well-known/nodeinfo',
      },
    ]
  },
}

const sentryWebpackPluginOptions = {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  silent: !process.env.CI,
  widenClientFileUpload: true,
  hideSourceMaps: true,
}

// Wrap config — Sentry only if available, bundle analyzer passthrough
const isProd = process.env.NODE_ENV === 'production'
let finalConfig = withPWA(withBundleAnalyzer(nextConfig))
if (isProd && withSentryConfig !== ((c) => c)) {
  try {
    finalConfig = withSentryConfig(finalConfig, sentryWebpackPluginOptions)
  } catch (e) {
    console.warn('[next.config] Sentry wrapping failed, using base config:', e.message)
  }
}

module.exports = finalConfig
