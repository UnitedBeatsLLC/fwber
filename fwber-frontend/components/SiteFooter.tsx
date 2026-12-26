import Link from 'next/link'

// Canonical project-family cross-links (Robert's cross-property directive, Dec 19, 2026).
// Rendered from the root layout so the group appears site-wide, signed-out included.
// Plain visible links only — no expander, toggle, or hidden surface (one-UI rule).
const FAMILY_LINKS = [
  { href: 'https://unitedbeats.org', label: 'United Beats Technology Company' },
  { href: 'https://unitedbeats.org/unitedcore', label: 'United Core / AngelAgent' },
  { href: 'https://hypernexus.site', label: 'HyperNexus' },
  { href: 'https://bobsgame.com', label: "bob's game" },
  { href: 'https://robertpelloni.com', label: 'Robert Pelloni' },
] as const

// No-warranty notice (Robert's directive, Dec 26, 2026): the short form
// rides the site footer on every route, signed-in and out, and links to
// the full disclaimer text at /legal/warranty. Both strings are pinned
// verbatim by lib/__tests__/warranty-notice.test.ts.
const WARRANTY_NOTICE_SHORT =
  "All software here is provided 'as is', without warranty of any kind."

export default function SiteFooter() {
  return (
    <footer className="border-t border-border py-8">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-4 px-4 text-center">
        <nav aria-label="Family" className="flex flex-col items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Family
          </span>
          <div className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
            {FAMILY_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                className="transition-colors hover:text-foreground"
              >
                {link.label}
              </Link>
            ))}
          </div>
        </nav>
        <p className="text-xs text-muted-foreground">Operated by United Beats LLC</p>
        <p className="text-xs text-muted-foreground">
          <Link
            href="/legal/warranty"
            className="underline-offset-2 transition-colors hover:text-foreground hover:underline"
          >
            {WARRANTY_NOTICE_SHORT}
          </Link>
        </p>
      </div>
    </footer>
  )
}
