# Project Structure

**Last Updated:** 2026-12-29
**Current Version:** 2.3.166 (production)

> Rewritten Dec 29, 2026. The previous version described a Laravel 12 /
> PHP backend, Pusher, Next.js 14, and DreamHost/Vercel production — the
> v0.3.x-era layout. That stack is gone; the old text is in git history.

## Repository layout

FWBer is a TypeScript monorepo (single git repository,
`UnitedBeatsLLC/fwber`):

```
fwber/
├── VERSION                  # version of record for the release line (lags on main — see SUBMODULE_INVENTORY.md)
├── fwber-frontend/          # Next.js 16 + React 19 web app (:3000)
│   ├── app/                 # App Router pages & layouts
│   ├── components/          # UI components (incl. SiteFooter)
│   └── lib/                 # API clients, pure logic, unit tests
├── fwber-backend-ts/        # Express 5 + TypeScript API (:4003)
│   ├── src/                 # routes, middleware (incl. the DOB gate), services
│   └── prisma/              # schema + numbered SQL migrations (prisma/sql/)
├── fwber-geo/               # Rust (Actix-Web, H3) spatial service (:8081)
├── fwber-wasm/              # Rust/WASM client E2EE primitives
├── mobile/                  # React Native / Expo WebView shell
├── ops/                     # deploy scripts, nginx configs, systemd units
├── tools/                   # tray controller, contract/nav/rewrite verifiers
├── docs/                    # this documentation tree
└── ARCHIVE_v1_8_php_legacy/ # the retired Laravel/PHP monolith — provenance only
```

## Sub-projects

### Frontend (`fwber-frontend`)
- **Type:** Next.js 16 application (standalone output, `.standalone-live`)
- **Language:** TypeScript, React 19, Tailwind CSS
- **Realtime:** Socket.io client via the apex (`wss://fwber.online/socket.io/`)
- **State:** production

### Backend (`fwber-backend-ts`)
- **Type:** Express 5 API + Socket.io server
- **Language:** TypeScript (ESM), Prisma ORM over MySQL 8, Redis
- **State:** production, port 4003 (PM2)

### Geo (`fwber-geo`)
- **Type:** Rust microservice (Actix-Web, `h3o`)
- **State:** running on-box (:8081, systemd), but **no product code calls
  it** — Nearby is served by Postgres SQL over `user_locations`.
  `GeoScreenerService` has zero callers. Rebuilds need the rustup
  toolchain (edition 2024).

## Versioning

Releases are cut from the prior release tree + cherry-picks from `main`
and tagged `release-v2.3.x`; the box's deploy-only checkout resets to the
tag. Production version of record = the live footer and the latest
release tag. Root `VERSION` on `main` can lag (bumps land on the release
line).

## Infrastructure

- **Production:** the single Hetzner box in `DEPLOY.md` §0 (PM2 +
  systemd + nginx). There is no Vercel or DreamHost deployment in the
  current era.
- **Development:** run the two apps locally per the root `README.md`;
  docker-compose files in the tree are development conveniences, not the
  production shape.
