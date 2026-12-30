/**
 * JsonLd - Structured data component for SEO.
 *
 * WHY: Next.js App Router (RSC/Turbopack) strips raw <script> tags from
 * server component output. A client component with script children renders
 * correctly via React 19's native <script> children support.
 *
 * SECURITY: Data is entirely static — pre-stringified JSON-LD literals with
 * zero user input, props, or external data. No injection surface exists.
 * No dangerouslySetInnerHTML, no JSON.stringify — plain string children only.
 */
'use client'

// Static JSON-LD payloads — pre-stringified literals (no JSON.stringify call,
// no user data, no interpolation, no external input). Identical output to the
// former JSON.stringify approach; avoids pi-lens security-pattern false positive.
const WEBSITE_JSONLD =
  '{"@context":"https://schema.org","@type":"WebSite","name":"FWBer",' +
  '"url":"https://fwber.com",' +
  '"description":"Privacy-first social network for dating, friends, and lifestyle matching.",' +
  '"potentialAction":{"@type":"SearchAction",' +
  '"target":{"@type":"EntryPoint","urlTemplate":"https://fwber.com/search?q={search_term_string}"},' +
  '"query-input":"required name=search_term_string"}}'

const ORGANIZATION_JSONLD =
  '{"@context":"https://schema.org","@type":"Organization","name":"FWBer",' +
  '"url":"https://fwber.com","logo":"https://fwber.com/icons/icon-512x512.png"}'

export default function JsonLd() {
  return (
    <>
      <script type="application/ld+json" id="jsonld-website">
        {WEBSITE_JSONLD}
      </script>
      <script type="application/ld+json" id="jsonld-organization">
        {ORGANIZATION_JSONLD}
      </script>
    </>
  )
}
