import LandingVariantA from '@/components/landing/LandingVariantA'

/**
 * Canonical landing (Robert's ruling, Dec 22, 2026): Variant A for every
 * visitor. The client-side A/B assignment that used to live here — a
 * per-browser coin flip kept sticky in local storage — is retired, and
 * the losing variant is removed from the build. One landing, no dice.
 *
 * Pre-gate landing line (cross-agent merged-improvements item 7, approved
 * by Robert Dec 30, 2026): the line below is rendered by this server
 * component so it is present in the raw HTML that crawlers and first-time
 * visitors receive — the canonical landing itself is a client component
 * whose hero only appears after hydration, so a line placed there would
 * never reach the served HTML. Same line as the meta description in
 * app/layout.tsx; both are pinned by lib/__tests__/landing-meta.test.ts.
 */
export default function HomePage() {
  return (
    <>
      <div className="border-b border-white/20 bg-white/70 px-4 py-2 text-center text-sm font-medium text-muted-foreground backdrop-blur dark:border-white/5 dark:bg-gray-950/70">
        FWBer — an 18+ consent-first social web app
      </div>
      <LandingVariantA />
    </>
  )
}
