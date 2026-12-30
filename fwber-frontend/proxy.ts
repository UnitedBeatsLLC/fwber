import { NextRequest, NextResponse } from 'next/server'

/**
 * Per-request CSP nonce + auth gate. Next 16's `proxy` convention (Node runtime).
 *
 * WHY proxy.ts AND NOT middleware.ts
 *   Next 16 deprecates the `middleware` file convention and prints a migration
 *   warning. Official nonce docs are titled "Adding a nonce with Proxy". Staging
 *   already validated the proxy path end-to-end.
 *
 * WHY THE NONCE MUST BE ON THE *REQUEST* TOO
 *   Next extracts the nonce during SSR from the incoming
 *   `Content-Security-Policy` request header (parse-request-headers →
 *   getScriptNonceFromHeader) and stamps it onto the <script> tags it emits.
 *   Setting only the response header is what produced 0 nonced scripts for
 *   2.3.132–2.3.141. Both sides are required.
 *
 * WHY pages must be dynamic
 *   Statically prerendered HTML is baked at build time with no request headers,
 *   so it can never carry a nonce. Root layout forces `dynamic = 'force-dynamic'`
 *   for this reason. Do not re-enable static generation while nonce CSP is on.
 */

function mintNonce(): string {
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary)
}

function buildCspWithNonce(nonce: string): string {
  return [
    "default-src 'self'",
    // 'strict-dynamic': browser IGNORES 'self' and host allowlists in this directive.
    // Scripts the nonced bootstrap inserts at runtime are allowed as descendants.
    // Gate that unlocked this (2026-12-10 Edge/Playwright on prod after v2.3.142):
    //   document.querySelectorAll('script[nonce]').length === 27
    //   unnonced executable tags = 0 in SSR HTML (only application/ld+json remains)
    //   0 CSP violations in console
    // 'unsafe-eval' is dropped: Next docs state it is not required in production
    // (React/Next do not use eval in prod). 'unsafe-inline' is dropped because a
    // nonce causes the browser to ignore it in script-src anyway.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' blob: https://js.stripe.com`,
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob: https://api.fwber.online https://*.amazonaws.com https://*.cloudfront.net https://oaidalleapiprodscus.blob.core.windows.net https://*.googleapis.com https://api.dicebear.com https://*.dicebear.com",
    "font-src 'self' https://fonts.gstatic.com https://fonts.googleapis.com",
    "connect-src 'self' https://api.fwber.online https://*.sentry.io https://fwber.com https://www.fwber.com https://www.fwber.online https://api.stripe.com https://nominatim.openstreetmap.org",
    "frame-src 'self' https://js.stripe.com https://hooks.stripe.com",
    "frame-ancestors 'self' https://fwber.com https://www.fwber.com https://fwber.online https://www.fwber.online",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
}

export function proxy(request: NextRequest) {
  const nonce = mintNonce()
  const csp = buildCspWithNonce(nonce)

  const isTestMode = process.env.E2E_TEST_MODE === 'true'
  const protectedRoutes = ['/dashboard', '/achievements', '/messages', '/settings']
  const isProtectedRoute = protectedRoutes.some((route) =>
    request.nextUrl.pathname.startsWith(route)
  )

  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)
  requestHeaders.set('Content-Security-Policy', csp)

  if (isProtectedRoute && !isTestMode) {
    const hasToken = request.cookies.has('token') || request.cookies.has('fwber_auth')
    if (!hasToken) {
      return NextResponse.redirect(new URL('/login', request.url))
    }
  }

  if (isProtectedRoute && isTestMode) {
    console.log(`[Proxy] Test mode bypassing auth for: ${request.nextUrl.pathname}`)
    requestHeaders.set('x-mock-auth', 'true')
  }

  const res = NextResponse.next({
    request: { headers: requestHeaders },
  })
  res.headers.set('Content-Security-Policy', csp)
  return res
}

export const config = {
  // Cover every HTML page so the per-request nonce applies to every route that
  // emits inline scripts. Skip immutable static assets (no HTML, no CSP need).
  matcher: [
    {
      source: '/((?!_next/static|_next/image|favicon.ico|manifest.json|sw.js|robots.txt|sitemap.xml|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|woff2?)$).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
}
