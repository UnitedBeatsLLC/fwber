import LandingVariantA from '@/components/landing/LandingVariantA'

/**
 * Canonical landing (Robert's ruling, Dec 22, 2026): Variant A for every
 * visitor. The client-side A/B assignment that used to live here — a
 * per-browser coin flip kept sticky in local storage — is retired, and
 * the losing variant is removed from the build. One landing, no dice.
 */
export default function HomePage() {
  return <LandingVariantA />
}
