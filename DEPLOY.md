# DEPLOY.md — The fwber Operations Guide

> **Last Updated:** 2026-12-29
> **Version:** 2.3.166

This document is the operational source of truth for deploying the active fwber stack on **`fwber.online`** (`fwber.me` was retired as the primary domain on 2026-10-22 and now 301-redirects to `fwber.online`).

## 0. Active Production Topology (All-Hetzner `fwber.online` — v2.3.166)

Since the v2.x TypeScript + Next.js 16 migration, **100% of production runs on Hetzner VPS `5.161.250.43`** (`/var/www/fwber/repo`):

| Public Host | Internal Target | Process Manager | Stack |
|---|---|---|---|
| `fwber.online` / `www.fwber.online` | `127.0.0.1:3000` | PM2 (`fwber-frontend` -> `.standalone-live`) | Next.js `16.4.3` + React `19.3.1` (`output: 'standalone'`, atomic swap) |
| `api.fwber.online` | `127.0.0.1:4003` | PM2 (`fwber-backend-ts`) | Express 5 + TypeScript 6 ESM + Prisma (`MySQL`) |
| `ws.fwber.online` | — | — | **Idle.** Production Socket.io runs via the apex (`wss://fwber.online/socket.io/` → `127.0.0.1:4003`); this subdomain serves nothing. |
| *(On-box internal)* | `127.0.0.1:8081` | `systemd` (`fwber-geo.service`) | Rust `2024` Actix-Web + `h3o` spatial index. `geo.fwber.online` is NXDOMAIN; the service currently has no product callers (Nearby is Postgres SQL). Geo rebuilds need the rustup toolchain. |
| *(On-box internal)* | `127.0.0.1:3306` / `:6379` / `:11434` | `systemd` | MySQL 8, Redis, shared local Ollama (`gemma-4-heretic`, `AI_PREFER_LOCAL=true`) |

### Critical Hetzner Co-Tenancy & Safety Rules

1. **CPU Scheduling (`nice -n 10`)**: Always prefix server-side builds with `nice -n 10` (e.g. `nice -n 10 npm run build`, `nice -n 10 cargo build --release`) so co-hosted sites (`bobsgame.com`, `robertpelloni.com`, `hypernexus.site`, `tormentnexus.site`) are never starved.
2. **Untracked Server Migrations**: Never run `git clean -fd` blindly over `/var/www/fwber/repo/fwber-backend-ts/prisma/migrations/` without preserving the baseline migration directory on the server.
3. **Zero-Downtime Standalone Swap (`ops/hetzner/scripts/deploy-frontend.sh`)**: PM2 `fwber-frontend` runs `.standalone-live/fwber-frontend/server.js` so `next build` can rebuild `.next/` without deleting the active `server.js` module; once `copy-standalone-assets.mjs` finishes (`verbatimSymlinks: true` + `public/uploads` link), `.standalone-next` swaps atomically into `.standalone-live` (`<5ms` `mv`) before `pm2 restart fwber-frontend`.
4. **Automated Backups & Disk Watchdog**: Nightly cron (`03:30`) writes DB + uploads + env + nginx archives to `/var/backups/fwber/` (14-day retention), monthly `/usr/local/bin/fwber-restore-drill.sh` validates all 134 tables, and hourly disk watchdog guards root disk usage.
5. **CI/CD Workflows**:
   - `.github/workflows/deploy-frontend.yml` — runs BOM, nav-coverage, and API-contract gates, tags `rollback/pre-deploy-*`, resets Hetzner `/var/www/fwber/repo` to `origin/main` (without touching untracked files), and invokes `ops/hetzner/scripts/deploy-frontend.sh` (`nice -n 10` build + atomic `.standalone-live` swap + PM2 reload).
   - `.github/workflows/backend-tests.yml` & `.github/workflows/frontend-build.yml` — run Node 24 (`fwber-backend-ts` & `fwber-frontend`), Rust (`fwber-geo`), `verify_no_bom.py`, `check_nav_coverage.py`, and `check_api_contracts.py` on PRs and pushes.
   - `.github/workflows/deploy-backend.yml` / `ops/hetzner/scripts/deploy-backend-ts.sh` — runs `npm install`, `npx prisma generate`, `nice -n 10 npm run build`, enforces `python3 ../tools/check_api_contracts.py` (`144/144` sub-route contracts across `92` Express prefixes), restarts PM2 `fwber-backend-ts`, rebuilds `fwber-geo` if needed, and reloads Nginx.

*(Sections 1–8 below retain legacy Vercel + PHP/Laravel reference documentation for historical provenance; `ARCHIVE_v1_8_php_legacy/` houses the retired PHP monolith.)*

---

## 1. Historical Hybrid Topology Reference (Legacy Vercel + PHP)

### Frontend (`fwber.online`)

Deploy `fwber-frontend` to **Vercel**.

### Hetzner VPS

Host the following on a single production VPS initially:

- `api.fwber.online` → Laravel backend
- `ws.fwber.online` → Laravel Reverb websocket server
- `geo.fwber.online` → Rust `fwber-geo` microservice
- MySQL
- Redis
- queue workers
- scheduler / cron

### Suggested VPS Size

- **Preferred:** 4–8 vCPU, 8–16 GB RAM, 80–160+ GB NVMe
- **Best practical target:** 8 vCPU / 16 GB when sharing capacity with other projects like `bobsgame.com`
- **Minimum acceptable starter:** 2 vCPU / 8 GB, with the expectation that you may resize upward later

---

## 2. DNS Layout

Point domains as follows:

- `fwber.online` → Vercel
- `www.fwber.online` → Vercel
- `api.fwber.online` → Hetzner VPS public IP
- `ws.fwber.online` → Hetzner VPS public IP
- `geo.fwber.online` → Hetzner VPS public IP

---

## 3. Vercel Frontend Configuration

### Vercel Project

- **Root Directory:** `fwber-frontend`
- **Build Command:** `npm run build`
- **Output Directory:** `.next`

### Required Environment Variables

```env
NEXT_PUBLIC_APP_URL=https://fwber.online
NEXT_PUBLIC_API_URL=https://api.fwber.online
NEXT_PUBLIC_REVERB_HOST=ws.fwber.online
NEXT_PUBLIC_REVERB_SCHEME=https
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_live_...
NEXT_PUBLIC_FRONTEND_VERSION=<current frontend version>
NEXT_PUBLIC_PROJECT_VERSION=<current root version>
```

### Notes

- Do **not** append `/api` to `NEXT_PUBLIC_API_URL`
- Let Vercel own the apex/frontend DNS records
- Keep backend-only secrets out of Vercel

---

## 4. Hetzner Backend Stack

Install and configure the following on Ubuntu 24.04 LTS:

- Nginx
- PHP 8.4 + PHP-FPM
- Composer
- Node.js LTS (for build tooling where needed)
- MySQL
- Redis
- Rust toolchain (or deploy prebuilt geo binary)
- systemd services for workers/reverb/geo
- Certbot TLS certificates

### Directory Convention

Suggested path:

```bash
/var/www/fwber/repo/
```

Repository layout beneath it:

- `/var/www/fwber/repo/fwber-backend`
- `/var/www/fwber/repo/fwber-frontend`
- `/var/www/fwber/repo/fwber-geo`

---

## 5. Backend Environment (`fwber-backend/.env`)

Use a production-oriented shape like:

```env
APP_ENV=production
APP_DEBUG=false
APP_URL=https://api.fwber.online
FRONTEND_URL=https://fwber.online
SESSION_DOMAIN=.fwber.online
SANCTUM_STATEFUL_DOMAINS=fwber.online,www.fwber.online

DB_CONNECTION=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=fwber
DB_USERNAME=fwber
DB_PASSWORD=CHANGE_ME

CACHE_STORE=redis
QUEUE_CONNECTION=redis
SESSION_DRIVER=redis
REDIS_HOST=127.0.0.1
REDIS_PORT=6379

BROADCAST_CONNECTION=reverb
REVERB_APP_ID=fwber
REVERB_APP_KEY=CHANGE_ME
REVERB_APP_SECRET=CHANGE_ME
REVERB_HOST=ws.fwber.online
REVERB_PORT=443
REVERB_SCHEME=https

GEO_SCREENER_ENABLED=true
GEO_SCREENER_URL=https://geo.fwber.online

PAYMENT_DRIVER=stripe
STRIPE_KEY=sk_live_...
STRIPE_SECRET=sk_live_...
STRIPE_WEBHOOK_SECRET=whsec_...
```

### Important Notes

- `QUEUE_CONNECTION=redis` is now preferred over older database-queue guidance
- `CACHE_STORE=redis` and `SESSION_DRIVER=redis` are the production recommendation
- backend production should assume active restored systems exist: AI, premium billing, merchant marketplace, websockets, geo

---

## 6. Deployment Commands

### Initial Backend Bring-Up

```bash
cd /var/www/fwber/repo/fwber-backend
composer install --no-dev --optimize-autoloader
php artisan key:generate
php artisan migrate --force
php artisan storage:link
php artisan optimize:clear
php artisan optimize
```

### Re-Deploy Sequence

Use the in-repo deploy script for the repeatable path. Note that there are separate scripts for the PHP and TypeScript backends.

#### TypeScript Backend (fwber-backend-ts)

GitHub Actions deployment for the TS backend targets Hetzner via `.github/workflows/deploy-backend.yml` (Main/Production) and `.github/workflows/deploy-staging.yml` (Staging).

To manually deploy the TS backend:

```bash
# Deploy main (Production)
/var/www/fwber/repo/ops/hetzner/scripts/deploy-backend-ts.sh main

# Deploy staging
/var/www/fwber/repo/ops/hetzner/scripts/deploy-backend-ts.sh staging
```

> **Standing practice (2026-11-13, always-deploy):** the lanes deploy manually instead — `ssh hetzner`, `git fetch && git reset --hard origin/main` in `/var/www/fwber/repo` (preserves untracked `prisma/migrations/`; the script's `git stash --include-untracked` endangers them), then per app `nice -n 10 npm install`, `npx prisma generate` (backend), `nice -n 10 npm run build`, `pm2 restart <app>`. Smoke: `fwber.online`, `/login`, `/dashboard`, `api.fwber.online/health` all 200. Federation discovery (`/.well-known/webfinger`, `/.well-known/nodeinfo`, `/nodeinfo/2.1`) is served by the backend at the root path and rewritten from the frontend domain — keep both sides mounted when touching rewrites or route mounts.
>
> **Rollback artifact (Verified standard, from 2026-11-13):** before the `reset --hard`, tag the server's current HEAD: `git tag rollback/pre-deploy-<yyyymmdd>-<shortsha> <sha>` (server-local tags; first: `rollback/pre-deploy-20261113-c725168`). Rollback = `git reset --hard <tag>` + rebuild + PM2 restarts. Framework upgrades and auth-layer changes still ship as SEPARATE deploys.

#### PHP Backend (fwber-backend)

GitHub Actions backend deployment should now target Hetzner as well, using `.github/workflows/deploy-backend.yml` plus repository secrets:

- note: the deploy script now explicitly sources rustup Cargo from `~/.cargo/env` / `~/.cargo/bin` so `fwber-geo` builds correctly in non-login CI SSH sessions as well as manual shells
- validated: the GitHub `Deploy Backend (Hetzner)` workflow has now completed successfully end-to-end after secrets setup and the rustup-path fix
- supporting CI workflows were also trimmed/aligned so backend/frontend verification no longer competes with stale duplicate pipelines
- frontend CI lockfile drift was resolved by resyncing `fwber-frontend/package-lock.json`, which should allow the dedicated frontend workflow to install/build cleanly again
- shared log write access on Hetzner is now handled via ACLs on `storage/logs` rather than Monolog chmod attempts, preventing deploy-time artisan failures against rotated `www-data` log files
- the dedicated frontend GitHub build now targets Node.js 24 so CI uses the same runtime family as the locally verified lockfile/build flow
- public discovery routes like `/nodeinfo/2.0` must also be guarded against optional federation-era schema drift, even when federation is not the active feature focus
- `HETZNER_HOST`
- `HETZNER_USERNAME`
- `HETZNER_SSH_KEY`
- optional `HETZNER_PROJECT_PATH`
- optional `HETZNER_REVERB_APP_KEY`

```bash
FWBER_RUN_SMOKE_CHECK=1 /var/www/fwber/repo/ops/hetzner/scripts/deploy-backend.sh
```

That path now writes timestamped smoke-check reports under:

```bash
/var/www/fwber/repo/logs/deploy-reports/<timestamp>/
```

Override the report root if needed:

```bash
FWBER_DEPLOY_REPORT_DIR=/var/log/fwber-deploy-reports \
FWBER_RUN_SMOKE_CHECK=1 /var/www/fwber/repo/ops/hetzner/scripts/deploy-backend.sh
```

If you need the manual equivalent, it remains:

```bash
cd /var/www/fwber/repo
git pull origin main

cd fwber-backend
composer install --no-dev --optimize-autoloader
php artisan migrate --force
php artisan optimize:clear
php artisan optimize
php artisan deploy:verify

cd ../fwber-geo
cargo build --release

sudo systemctl restart fwber-queue
sudo systemctl restart fwber-reverb
sudo systemctl restart fwber-geo
sudo systemctl reload nginx
/var/www/fwber/repo/ops/hetzner/scripts/smoke-check.sh
```

---

## 7. Long-Running Services

Run the following under `systemd`:

### Queue Worker

```bash
php artisan queue:work --sleep=3 --tries=3 --timeout=120
```

### Reverb

```bash
php artisan reverb:start --host=127.0.0.1 --port=8080
```

### Geo Service

```bash
/var/www/fwber/repo/fwber-geo/target/release/fwber-geo
```

### Scheduler

Use cron or a persistent scheduler process:

```cron
* * * * * cd /var/www/fwber/repo/fwber-backend && /usr/bin/php artisan schedule:run >> /var/log/fwber-scheduler.log 2>&1
```

---

## 8. Nginx Proxy Layout

### `api.fwber.online`

- Serve Laravel `public/`
- Pass PHP to `php8.4-fpm`

### `ws.fwber.online`

- Reverse proxy to Reverb on `127.0.0.1:8080`
- Ensure websocket upgrade headers are passed through

### `geo.fwber.online`

- Reverse proxy to Rust geo service on `127.0.0.1:8081`

The detailed Hetzner/Vercel production blueprint lives in:

- `docs/ai/deployment/hetzner-vercel-production.md`

Ready-to-copy infrastructure templates also live in:

- `ops/hetzner/nginx/`
- `ops/hetzner/systemd/`
- `ops/hetzner/scripts/`

---

## 9. Post-Deployment Verification

Always verify the following after a major version bump or infrastructure move:

Automation support now exists in:

- `ops/hetzner/scripts/smoke-check.sh`
- `ops/hetzner/scripts/deploy-backend.sh` (`FWBER_RUN_SMOKE_CHECK=1`)
- timestamped smoke-check report artifacts under `logs/deploy-reports/` (or `FWBER_DEPLOY_REPORT_DIR`)
- remediation-oriented diagnostics inside the generated smoke-check reports
- endpoint fingerprints inside the generated smoke-check reports (remote IP, server header, redirects, body excerpts)
- DNS resolution appendix inside the generated smoke-check reports (resolved addresses per public host)
- drift-diff artifacts comparing the newest smoke report with the previous one when available
- compact notification artifacts (and optional webhook publishing) summarizing smoke + drift state
- live Hetzner backend execution with local MySQL import and active queue/reverb/geo services
- privilege-safe deploy execution when run as `deploy` rather than only `root`
- corrected websocket smoke probing so post-cutover websocket validation no longer false-fails on an invalid test key

1. [ ] Frontend Vercel deploy is green
2. [ ] `php artisan deploy:verify` returns healthy or only expected non-critical degradations
3. [ ] `https://api.fwber.online/api/health` reports expected version and service state
4. [ ] `https://api.fwber.online/api/auth/login` returns expected validation/auth behavior
5. [ ] `/roast` works against the live API
6. [ ] `/premium` upgrade initiation works
7. [ ] `/merchant/register` and `/merchant/dashboard` work
8. [ ] Federation endpoints (`/api/federation/actors/:id`, `/api/federation/users/:id/inbox`) return expected WebFinger and signed JSON-LD responses
9. [ ] `wss://ws.fwber.online` accepts websocket traffic
10. [ ] `https://geo.fwber.online` responds successfully
11. [ ] queue workers are processing jobs
12. [ ] scheduler is firing recurring tasks
13. [ ] migrations complete without duplicate-index or missing-column drift failures

---

## 10. Stripe Billing Go-Live Checklist

Run this checklist before enabling live billing:

1. [ ] Confirm frontend Vercel env contains `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`
2. [ ] Confirm backend `.env` contains `PAYMENT_DRIVER=stripe`, `STRIPE_SECRET`, and `STRIPE_WEBHOOK_SECRET`
3. [ ] Register the production Stripe webhook endpoint: `https://api.fwber.online/api/stripe/webhook`
4. [ ] Subscribe to premium and commerce relevant events:
   - `payment_intent.succeeded`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
5. [ ] Verify `/premium` opens Stripe checkout when configured
6. [ ] Verify marketplace purchases stop using mock mode and require real payment confirmation in production
7. [ ] Complete one live/test premium purchase and one marketplace purchase
8. [ ] Verify webhook-driven state changes are reflected in premium status and merchant payment history

---

## 11. Legacy Note

Earlier DreamHost deployment guidance should now be treated as **legacy reference only**. fwber’s active production recommendation is **Hetzner VPS + Vercel frontend**.

### Autonomous Monitoring

To enable real-time monitoring of the autonomous protocol, ensure the `autonomous_actions` and `autonomous_settings` tables are migrated. The dashboard is available at `/admin/monitoring` for users with the `is_moderator` flag.

### OkCupid Matching Engine (v2.1.5+)

The new matching engine requires additional Prisma models. Ensure you run `npx prisma generate` in `fwber-backend-ts` after deployment.

- **Required Tables**: `matching_questions`, `matching_options`, `user_matching_answers`.
- **Seeding**: Run `node dist/lib/seeds/matching-questions.js` (or use the provided seed script via the backend maintenance console) to populate initial value-based questions.

### Staging Operations

The platform supports a dedicated staging environment for pre-production validation.

**Staging Deployment**:

1. Push changes to the `staging` branch.
2. The GitHub Action `Deploy Backend (Hetzner Staging)` will automatically trigger.
3. To manually deploy from the Hetzner terminal:

   ```bash
   /var/www/fwber/repo/ops/hetzner/scripts/deploy-backend-ts.sh staging
   ```

**Staging Validation**:

1. Check staging health: `https://api-staging.fwber.online/api/health`
2. Run automated regression: `cd fwber-backend-ts && npm run test`
3. Verify matching engine UI at `/settings/matching` on the staging frontend.

## 12. Local Developer Operations & System Tray Controller (v2.3.53)

For local development and debugging on Windows/local servers, FWBer provides a native Windows notification area controller:

- **Launcher**: `start.bat --tray` or `tools/fwber-tray.bat`
- **Script**: `tools/fwber-tray.ps1`
- **Managed Services**:
  - Backend API: port `4003` (`fwber-backend-ts`)
  - Frontend: port `3000` (`fwber-frontend`)
- **Teardown**: The **"Quit Servers & Tray"** action reclaims ports 4003 and 3000 and terminates child `npm.cmd` wrappers without killing unrelated Node processes.
- **Diagnostics Tool**: `python3 tools/fwber-tray-check.py` verifies port listeners and inspects service logs under `logs/`.

---
