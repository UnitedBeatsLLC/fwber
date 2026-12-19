'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useAuth } from '@/lib/auth-context'
import { Logo } from '@/components/Logo'
import { ProfileSearch } from '@/components/ProfileSearch'
import { ConnectionStatusBadge } from './realtime/PresenceComponents'
import { NotificationBell } from './NotificationBell'
import { ThemeToggle } from '@/components/ThemeToggle'
import {
  type LucideIcon,
  Menu,
  X,
  ArrowLeft,
  Home,
  Heart,
  MessageSquare,
  UserPlus,
  Calendar,
  Activity,
  MapPin,
  Shield,
  Settings,
  User,
  Bell,
  Plane,
  LogOut,
  CircleHelp,
  Wallet,
  Store,
  ShoppingBag,
  Gavel,
  Radio,
  Map,
  Award,
  Compass,
  Wand2,
  HeartHandshake,
} from 'lucide-react'

interface AppHeaderProps {
  title?: string
  showNav?: boolean
}

interface NavItem {
  href: string
  label: string
  icon: LucideIcon
}

interface ExploreSection {
  id: string
  label: string
  links: NavItem[]
}

const hardNavigationRoutes = new Set(['/help', '/nearby'])

function shouldDisablePrefetch(href: string) {
  return href !== '/dashboard' && href !== '/help'
}

function shouldUseHardNavigation(href: string) {
  return hardNavigationRoutes.has(href)
}

const navLinks: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', icon: Home },
  { href: '/matches', label: 'Matches', icon: Heart },
  { href: '/messages', label: 'Messages', icon: MessageSquare },
  { href: '/friends', label: 'Friends', icon: UserPlus },
  { href: '/activity', label: 'Activity', icon: Activity },
  { href: '/events', label: 'Events', icon: Calendar },
  { href: '/nearby', label: 'Nearby', icon: MapPin },
  { href: '/safety', label: 'Safety', icon: Shield },
]

const accountLinks: NavItem[] = [
  { href: '/settings', label: 'Settings', icon: Settings },
  { href: '/notifications', label: 'Notifications', icon: Bell },
  { href: '/settings/travel', label: 'Travel Mode', icon: Plane },
  { href: '/settings/account', label: 'Account', icon: User },
]

function getExploreLinks(user: { role?: string; is_moderator?: boolean } | null): NavItem[] {
  const links: NavItem[] = [
    { href: '/matching', label: 'Matching', icon: Heart },
    { href: '/scenes', label: 'Scenes', icon: Compass },
    { href: '/connections', label: 'Connections', icon: HeartHandshake },
    { href: '/places', label: 'Places', icon: Map },
    { href: '/plans', label: 'Plans', icon: Calendar },
    { href: '/identity', label: 'Identity', icon: User },
    { href: '/reputation', label: 'Reputation', icon: Award },
    { href: '/support', label: 'Support', icon: CircleHelp },
    { href: '/operations', label: 'Operations', icon: Shield },
    { href: '/economy', label: 'Economy', icon: Wallet },
    { href: '/studio', label: 'Studio', icon: Wand2 },
    { href: '/spaces', label: 'Spaces', icon: Radio },
    { href: '/commerce', label: 'Commerce', icon: Store },
    { href: '/marketplace', label: 'Marketplace', icon: ShoppingBag },
  ]

  if (user?.is_moderator) {
    links.push({ href: '/moderation', label: 'Moderation', icon: Gavel })
  }

  return links
}

function getExploreSections(
  user: { role?: string; is_moderator?: boolean } | null
): ExploreSection[] {
  const links = getExploreLinks(user)

  const hrefMap = new globalThis.Map(links.map((link) => [link.href, link]))

  const sections: Array<{ id: string; label: string; hrefs: string[] }> = [
    {
      id: 'dating',
      label: 'Dating loop',
      hrefs: ['/matching', '/scenes', '/connections', '/places', '/plans', '/marketplace'],
    },
    {
      id: 'trust',
      label: 'Identity & trust',
      hrefs: ['/identity', '/reputation', '/support', '/operations'],
    },
    {
      id: 'growth',
      label: 'Premium & growth',
      hrefs: ['/economy'],
    },
    {
      id: 'creative',
      label: 'Creative & live',
      hrefs: ['/studio', '/spaces'],
    },
    {
      id: 'local-business',
      label: 'Local business',
      hrefs: ['/commerce', '/moderation'],
    },
  ]

  return sections
    .map((section) => ({
      id: section.id,
      label: section.label,
      links: section.hrefs
        .map((href) => hrefMap.get(href))
        .filter((link): link is NavItem => Boolean(link)),
    }))
    .filter((section) => section.links.length > 0)
}

function isActivePath(pathname: string, href: string) {
  if (href === '/dashboard') {
    return pathname === href
  }

  return pathname === href || pathname.startsWith(`${href}/`)
}

function getNavLinkClasses(isActive: boolean, compact = false) {
  return [
    'group flex items-center rounded-xl font-medium transition-colors',
    compact ? 'gap-2 px-3 py-2 text-sm' : 'gap-3 px-4 py-3 text-sm',
    isActive
      ? 'bg-gradient-to-r from-pink-500 to-orange-500 text-white shadow-sm'
      : 'text-foreground hover:bg-muted dark:text-muted-foreground dark:hover:dark:bg-card',
  ].join(' ')
}

function getUtilityLinkClasses(isActive: boolean) {
  return [
    'flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors',
    isActive
      ? 'dark:bg-background text-white dark:bg-card dark:text-foreground'
      : 'text-foreground hover:bg-muted dark:text-muted-foreground dark:hover:dark:bg-card',
  ].join(' ')
}

export default function AppHeader({ title = 'FWBer', showNav = true }: AppHeaderProps) {
  const { user, logout, isAuthenticated } = useAuth()
  const pathname = usePathname()
  const router = useRouter()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  useEffect(() => {
    const bodyClass = 'app-shell-sidebar'

    if (showNav) {
      document.body.classList.add(bodyClass)
    } else {
      document.body.classList.remove(bodyClass)
    }

    return () => {
      document.body.classList.remove(bodyClass)
    }
  }, [showNav])

  const userDisplayName = user?.display_name || user?.name || user?.email || 'User'
  const userInitial = (userDisplayName?.[0] || 'U').toUpperCase()
  const homeHref = user ? '/dashboard' : '/'
  const shouldShowBackButton = pathname !== homeHref
  const exploreSections = getExploreSections(
    user as { role?: string; is_moderator?: boolean } | null
  )

  const handleLogout = () => {
    logout()
  }

  // SAFETY (v2.3.132): `window.location.href` is an open-redirect sink. The redirect
  // target is chosen by LITERAL DISPATCH ONLY — the sink below is never assigned a
  // variable, so no runtime value can reach it by construction. This is stronger than
  // validating a computed value: it is provable from the source alone, and it stays
  // correct if homeHref is later derived from a query param, referrer or API payload.
  //
  // Why not just validate a computed path? A predicate like startsWith('/') is the
  // classic mistake here — '//evil.com' passes it, since protocol-relative URLs begin
  // with '//'. And a variable at the sink is invisible to static checks that see only
  // the assignment shape. Keeping every destination a literal removes both problems.
  //
  // Adding a destination means adding a case here, so the reachable redirect targets
  // stay explicit and reviewable.
  const navigateHome = () => {
    if (!homeHref) return

    switch (homeHref) {
      case '/dashboard':
        if (shouldUseHardNavigation('/dashboard')) {
          window.location.href = '/dashboard'
          return
        }
        router.push('/dashboard')
        return
      default:
        // Anything not explicitly listed resolves to the app root — never to the
        // unrecognised value itself.
        if (shouldUseHardNavigation('/')) {
          window.location.href = '/'
          return
        }
        router.push('/')
    }
  }

  const handleBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      router.back()
      return
    }

    navigateHome()
  }

  const renderNavLink = (
    link: NavItem,
    className: string,
    options?: {
      onClick?: () => void
    }
  ) => {
    const content = (
      <>
        <link.icon className="h-5 w-5" />
        <span>{link.label}</span>
      </>
    )

    if (shouldUseHardNavigation(link.href)) {
      return (
        <a key={link.href} href={link.href} onClick={options?.onClick} className={className}>
          {content}
        </a>
      )
    }

    return (
      <Link
        key={link.href}
        href={link.href}
        prefetch={!shouldDisablePrefetch(link.href)}
        onClick={options?.onClick}
        className={className}
      >
        {content}
      </Link>
    )
  }

  return (
    <>
      <header
        data-app-header="true"
        className={`sticky top-0 z-40 bg-card shadow dark:bg-background ${
          showNav ? 'app-header-with-sidebar' : ''
        }`}
      >
        <div className="mx-auto flex h-[4.625rem] max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            {shouldShowBackButton && (
              <button
                type="button"
                onClick={handleBack}
                className="rounded-full p-2 text-foreground transition-colors hover:bg-muted dark:bg-card dark:text-muted-foreground dark:hover:dark:bg-card"
                aria-label="Go back"
                title="Go back"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}
            <Link
              href={homeHref}
              className="flex items-center gap-2 pr-1 transition-opacity hover:opacity-90"
              aria-label="Go home"
            >
              <Logo className="text-3xl" />
            </Link>
            <div className="ml-4 mr-2 hidden min-w-0 max-w-md flex-1 md:flex">
              <ProfileSearch />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <ConnectionStatusBadge className="ml-5 shrink-0" />
                {title && title !== 'FWBer' && (
                  <span className="hidden truncate text-sm font-medium text-muted-foreground sm:inline dark:text-muted-foreground">
                    {title}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 lg:gap-3">
            <ThemeToggle />
            <NotificationBell />

            <div className="hidden items-center gap-2 lg:flex">
              {accountLinks.map((link) => {
                const active = isActivePath(pathname, link.href)

                return shouldUseHardNavigation(link.href) ? (
                  <a key={link.href} href={link.href} className={getUtilityLinkClasses(active)}>
                    <link.icon className="h-4 w-4" />
                    <span>{link.label}</span>
                  </a>
                ) : (
                  <Link
                    key={link.href}
                    href={link.href}
                    prefetch={!shouldDisablePrefetch(link.href)}
                    className={getUtilityLinkClasses(active)}
                  >
                    <link.icon className="h-4 w-4" />
                    <span>{link.label}</span>
                  </Link>
                )
              })}

{isAuthenticated && (
              <button
                type="button"
                onClick={handleLogout}
                className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium text-red-600 transition-colors hover:bg-red-50 dark:hover:bg-red-900/20"
                aria-label="Log out"
              >
                <LogOut className="h-4 w-4" />
                <span>Log out</span>
              </button>
)}
            </div>

{isAuthenticated && (
            <div className="hidden items-center gap-2 rounded-full border border-border bg-card px-2 py-1 sm:flex dark:border-border dark:bg-background">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-pink-500 to-orange-500 text-sm font-bold text-white">
                {userInitial}
              </div>
              <span className="max-w-32 truncate text-sm font-medium text-foreground dark:text-muted-foreground">
                {userDisplayName}
              </span>
            </div>
)}

            {showNav && (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="rounded-lg p-2 text-foreground transition-colors hover:bg-muted lg:hidden dark:bg-card dark:text-muted-foreground dark:hover:dark:bg-card"
                aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              >
                {mobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
              </button>
            )}
          </div>
        </div>

        {showNav && mobileMenuOpen && (
          <div className="border-t border-border px-4 py-4 lg:hidden dark:border-border">
            <nav className="space-y-1" aria-label="Mobile primary navigation">
              {navLinks.map((link) => {
                const active = isActivePath(pathname, link.href)
                return renderNavLink(link, getNavLinkClasses(active), {
                  onClick: () => setMobileMenuOpen(false),
                })
              })}
            </nav>

            <div className="mt-4 rounded-2xl border border-border bg-muted p-3 dark:border-border dark:dark:border-border dark:dark:bg-background/60">
              <p className="mb-2 px-1 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground dark:text-muted-foreground">
                Product map
              </p>
              <div className="space-y-3">
                {exploreSections.map((section) => (
                  <div key={section.id}>
                    <p className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground dark:text-muted-foreground">
                      {section.label}
                    </p>
                    <div className="space-y-1">
                      {section.links.map((link) => {
                        const active = isActivePath(pathname, link.href)
                        return renderNavLink(link, getNavLinkClasses(active, true), {
                          onClick: () => setMobileMenuOpen(false),
                        })
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

{isAuthenticated && (
            <div className="mt-4 border-t border-border pt-4 dark:border-border">
              <div className="mb-3 flex items-center gap-3 px-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-pink-500 to-orange-500 text-base font-bold text-white">
                  {userInitial}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground dark:text-foreground">
                    {userDisplayName}
                  </p>
                  <p className="truncate text-xs text-muted-foreground dark:text-muted-foreground">
                    {user?.email || 'Signed in'}
                  </p>
                </div>
              </div>

              <div className="space-y-1">
                {accountLinks.map((link) => {
                  const active = isActivePath(pathname, link.href)
                  return shouldUseHardNavigation(link.href) ? (
                    <a
                      key={link.href}
                      href={link.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className={getNavLinkClasses(active, true)}
                    >
                      <link.icon className="h-5 w-5" />
                      <span>{link.label}</span>
                    </a>
                  ) : (
                    <Link
                      key={link.href}
                      href={link.href}
                      prefetch={!shouldDisablePrefetch(link.href)}
                      onClick={() => setMobileMenuOpen(false)}
                      className={getNavLinkClasses(active, true)}
                    >
                      <link.icon className="h-5 w-5" />
                      <span>{link.label}</span>
                    </Link>
                  )
                })}

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false)
                    handleLogout()
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium text-red-600 transition-colors hover:bg-red-50 dark:hover:bg-red-900/20"
                >
                  <LogOut className="h-5 w-5" />
                  <span>Log out</span>
                </button>
              </div>
            </div>
)}
          </div>
        )}
      </header>

      {showNav && (
        <aside className="fixed bottom-0 left-0 top-[4.625rem] z-30 hidden w-72 border-r border-border bg-card/95 backdrop-blur lg:flex lg:flex-col dark:border-border dark:dark:border-border dark:dark:bg-background/95">
          <div className="flex-1 overflow-y-auto px-4 py-6">
{isAuthenticated && (
            <div className="glass shadow-premium mb-6 rounded-2xl border border-white/20 p-4 dark:border-white/5">
              <div className="mb-3 flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-pink-500 to-orange-500 text-base font-bold text-white">
                  {userInitial}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground dark:text-foreground">
                    {userDisplayName}
                  </p>
                  <p className="truncate text-xs text-muted-foreground dark:text-muted-foreground">
                    {user?.email || 'Signed in'}
                  </p>
                </div>
              </div>
            </div>
)}

            <nav className="space-y-1" aria-label="Primary navigation">
              {navLinks.map((link) => {
                const active = isActivePath(pathname, link.href)
                return renderNavLink(link, getNavLinkClasses(active))
              })}
            </nav>

            <div className="mt-6 rounded-2xl border border-border bg-muted p-4 dark:border-border dark:dark:border-border dark:dark:bg-background/60">
              <p className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground dark:text-muted-foreground">
                Product map
              </p>
              <div className="space-y-4">
                {exploreSections.map((section) => (
                  <div key={section.id}>
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground dark:text-muted-foreground">
                      {section.label}
                    </p>
                    <div className="space-y-1">
                      {section.links.map((link) => {
                        const active = isActivePath(pathname, link.href)
                        return renderNavLink(link, getNavLinkClasses(active, true))
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="glass mt-6 rounded-2xl border border-white/20 p-4 shadow-sm dark:border-white/5">
              <a
                href="/help"
                className="flex items-center gap-2 text-sm font-medium text-foreground transition-colors hover:text-purple-600 dark:text-muted-foreground dark:hover:text-purple-400"
              >
                <CircleHelp className="h-4 w-4" />
                <span>Need help?</span>
              </a>
            </div>
          </div>
        </aside>
      )}
    </>
  )
}
