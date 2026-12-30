# FWBer

Open-source, consent-first social web app for adults (18+). Built around
proximity-based discovery and value-based matching instead of swipe-based
dating: AI avatars in place of profile photos until reveal, fuzzy location
instead of exact GPS, and a personality-question compatibility engine.
Governed by one design law above all: **no rejection state** — no friend
requests, no pending/decline signals; interest is unilateral and private, and
only mutual interest unlocks anything (see `VISION.md`, Pillar 5).

Live site: https://fwber.online
Operated by **United Beats LLC** (public display name: United Beats
Technology Company).

## Status

**Active development, live in production.** Production version: **2.3.166**
(Dec 29, 2026) on Hetzner (`https://fwber.online`). Main-branch test state at
the Dec 29, 2026 documentation rewrite: backend Jest **88 suites / 832 tests
passing**, frontend library tests **114/114**; frontend `tsc` on main carries
exactly 3 known errors (dead `ParityProvider` imports left by the Dec 19
drift merge — the release line is `tsc`-clean; the mode system itself is
deleted and is not coming back).

**No paying customers and no revenue to date.** FWBer is free to use while it
is built out in the open; nothing on the site or in these docs should be read
as claiming customers, members at scale, or income that does not exist.

## What it is

- **Discovery & matching** — compatibility scoring from personality
  questions (one canonical `CompatibilityService`), proximity-based Nearby
  and Local Pulse, recommendations.
- **Communication** — messaging (unlocked by mutual interest), chatrooms,
  bulletin boards, groups.
- **Relationship units (multi-party)** — couples/groups as real entities with
  per-member consent: Stage 1 (units + consent core) live since v2.3.164;
  discovery/matching for units (Stage 2) and the psychology/AI layer
  (Stage 3) are designed, not yet built.
- **Privacy & safety** — AI avatar mode, ghost mode, block/report, fuzzy
  location. A hard 18+ date-of-birth gate covers every member account:
  no DOB on file, no access beyond the DOB form; DOB is immutable once set.
- **Economy** — internal FWB token system, premium tier via Stripe, boosts,
  gifts, referrals.
- **Federation** — ActivityPub/WebFinger support in the backend.

## What's working (verified Dec 2026)

- Full-stack TypeScript: Express 5 + Prisma backend (`fwber-backend-ts`,
  `:4003`), Next.js 16 standalone frontend (`fwber-frontend`,
  `.standalone-live`, `:3000`), MySQL 8, Redis, Socket.io realtime via the
  apex (`wss://fwber.online/socket.io/`), all on one Hetzner box with
  zero-downtime atomic frontend swaps.
- Two-account live validation (Dec 23, 2026) verified end-to-end: discovery
  both directions, like → mutual match, encrypted messaging with reactions,
  groups, avatar generation through the consent-gated job pipeline, gifts,
  wallet, quests/achievements, referrals, council, premium page.
- The ages/DOB gate passed a full browser gate pass (Dec 18, 2026) and the
  account-deletion exemption passed 7/7 live (Dec 21, 2026): a member can
  always delete their account, DOB gate or not.
- Site footer on every route: Family links to the other United Beats
  properties, "Operated by United Beats LLC", and the no-warranty notice
  (full text at https://fwber.online/legal/warranty).

## What's not / known gaps (stated plainly)

- **Friends surface contradicts Pillar 5 and is broken.** The live UI offers
  an "Add Friend" button that fails on every request, `/friends` shows
  Connections 0 / Interested 0 despite live mutual matches, and profiles
  offer no follow control. Robert's ruling on the surface (retire it in
  favor of mutual connections, repair the request flow, or hide it) is
  **open** — see `TODO.md`.
- **Avatar pipeline Phase 1 is built but not deployed.** Prompt screening,
  safety-review hold, download-and-mirror storage, and honest `ai` photo
  classification sit on main; migration SQL 0002 is not yet applied in
  production and generation metering is dormant (quota/price never ruled).
  Cloud avatar providers (fal / Replicate / OpenAI) have no credentials on
  the box — only the local studio generates.
- **The moderation driver reports `mock`.** Photo verification auto-approves
  today; verification claims are flag-strength only until a real driver
  lands. This gates avatar reference-image mode.
- **Stripe webhook token crediting is wrong.** The live webhook credits a
  flat 100 tokens per completed checkout regardless of price (open since
  Nov 16, 2026; fix authorized, not yet done).
- **Realtime is intermittently flaky.** The socket layer occasionally sits in
  "Reconnecting…" in real sessions; never root-caused (Dec 23 validation
  sessions connected cleanly). The DOB gate does not cover the Socket.io
  handshake — a documented boundary Robert has not ruled on.
- **Discovery pool truncation.** `GET /api/matches` pools only the first
  `limit × 5` users before scoring, so the newest accounts may not surface
  at default page sizes.
- Optional operator credentials remain unset (OAuth contact-sync keys;
  a dedicated TURN relay beyond the self-hosted coturn). Unconfigured
  integrations degrade cleanly in the UI.

## Stack

| Layer | Technology |
|-------|-----------|
| Backend API | Node.js 24, Express 5, TypeScript, Prisma ORM |
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS |
| Database | MySQL 8 + Redis (production) |
| Real-time | Socket.io (apex) + WebRTC |
| Geo service | Rust (Actix-Web, H3) on-box `:8081` — running, but currently has no product callers; Nearby is served by Postgres SQL |
| Mobile | React Native / Expo WebView shell (in `mobile/`) |
| Payments | FWB internal ledger, Solana wallet sign-in, Stripe |

FWBer is **all-TypeScript**. The Laravel/PHP backend was deleted in
April 2026; it survives only as the archived v1.8 tree
(`ARCHIVE_v1_8_php_legacy/`) kept for provenance. Any document describing
PHP/Laravel/Pusher/Reverb as the current stack is stale — file it against
`TODO.md`'s docs-drift item.

## Layout

```
fwber/
├── fwber-backend-ts/     Node.js + Express + TypeScript API (:4003)
├── fwber-frontend/       Next.js 16 + React 19 web app (:3000)
├── fwber-geo/            Rust microservice — H3 spatial indexing (:8081)
├── fwber-wasm/           WebAssembly E2E encryption module
├── mobile/               React Native + Expo mobile app
├── ops/                  Deployment scripts, nginx configs, systemd units
├── tools/                System tray controller, contract/nav/rewrite verifiers
├── docs/                 Architecture and design docs
└── ARCHIVE_v1_8_php_legacy/  Archived Laravel/PHP codebase (provenance only)
```

## Getting started (development)

Prerequisites: Node.js 24+, MySQL, Redis. Rust toolchain optional
(for the geo service).

```bash
# Backend
cd fwber-backend-ts && npm install
cp .env.example .env   # edit with your database credentials
npx prisma generate && npx prisma db push
npm run dev            # http://127.0.0.1:4003

# Frontend
cd fwber-frontend && npm install
cp .env.example .env.local
npm run dev            # http://127.0.0.1:3000
```

See `SETUP_GUIDE.md` and `DEPLOY.md` for full setup and deployment details.
Production deploys follow the deploy-only box discipline in `HANDOFF.md`.

## Last significant activity

- **2026-12-29** — v2.3.166 cleanup pass (repo-root junk and Dec 19 drift
  scripts archived in-repo; stale `FWBerLLC/fwber` path strings corrected)
  and this documentation rewrite.
- **2026-12-26** — v2.3.165: no-warranty notice on every route (full text at
  `/legal/warranty`); the site footer (Family links + operator line) reached
  production for the first time.
- **2026-12-24** — v2.3.164 multi-party Stage 1 (relationship units +
  consent core); v2.3.163 self-deletion fix (group creators can delete;
  tokens revoked at deletion); v2.3.158–161 profile/photo-grid fix chain.
- **2026-12-23** — full two-account validation of every major feature;
  fix trains v2.3.156 / v2.3.157 closed the defects it found.
- **2026-12-22** — v2.3.155: landing Variant A is sole canon; the A/B coin
  flip and Variant B retired.
- **2026-12-18** — v2.3.147–v2.3.150: the 18+ DOB gate (hard gate, immutable
  DOB, every creation path) and the one-UI change (mode/parity system
  deleted — one surface, nothing hidden under "Advanced").

## Links

- Live site: https://fwber.online
- Source repo (this repo): https://github.com/UnitedBeatsLLC/fwber
  (transferred from FWBerLLC/fwber Dec 15, 2026; old URLs redirect)
- License: MIT (see `LICENSE`)
