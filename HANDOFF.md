# HANDOFF.md — FWBer lane handoff

**Current as of:** 2026-12-29 (documentation rewrite)
**Production:** v2.3.166 — box tree `6a44c579`, tag `release-v2.3.166`
**Repo main:** `088bc641` + this docs rewrite
**Live:** https://fwber.online · **Repo:** https://github.com/UnitedBeatsLLC/fwber

This file was fully rewritten on Dec 29, 2026. The previous handoff (a
session log running back through v2.3.146, 2,200+ lines) is preserved in git
history at commit `088bc641`. Current project status lives in
`PROJECT_STATUS.md`; open work lives in `TODO.md`; version history in
`CHANGELOG.md`.

---

## Read this first

- **FWBer is all-TypeScript.** Next.js 16 frontend + Express/TypeScript
  backend + Prisma/MySQL. The Laravel/PHP backend was deleted in April
  2026. Any doc, script, or memory describing PHP/Laravel/Pusher/Reverb as
  current is stale (the PHP tree survives only in
  `ARCHIVE_v1_8_php_legacy/`, for provenance).
- **Ship-on-green is standing** (Robert, Dec 21, 2026): commit + push +
  deploy to production automatically whenever tests pass. Failures stop
  and report. Gates that remain Robert's: sends in his name, spending /
  billing / cards, credentials, deletions / irreversible actions.
- **No behavior changes disguised as cleanup, ever.** Renames that would
  break public URLs, routes, repo names, or handles are open questions,
  not actions.
- **The mode system stays deleted.** Parity/Standard/Advanced feature
  hiding was removed Dec 18, 2026 under Robert's one-UI rule. Do not
  resurrect `ParityProvider` or any mode toggle. (Main still carries 3
  dead `ParityProvider` imports from a drift merge — retiring those call
  sites is the parity lane's repair, and the fix is deletion, never
  resurrection.)
- **Verify live, or it didn't happen.** A rendering page, a PM2 "online",
  an API 200, or `/api/health` is not proof: `/api/health` reads its
  version from the code tree and will claim the new version *before* a
  deploy swap runs. Deploy proof = PM2 state + the new `BUILD_ID` in the
  live tree and on the public homepage + feature evidence in live chunks.

## How a release works here (deploy-only box discipline)

1. Build and test on the current release line (releases are cut from the
   prior release tree + cherry-picks from main; main itself is **not**
   moved by a release). Gates: backend Jest, frontend lib tests, `tsc`
   clean on the cut tree, production build clean.
2. Push the release branch + `release-v2.3.x` tag; read back both refs.
3. On the box (`/var/www/fwber/repo`, a **deploy-only checkout** — it moves
   only by fetch + `reset --hard` to a pushed ref; **no local commits on
   the box, ever**): create the rollback tag `rollback/pre-deploy-v2.3.x-<prev>`,
   check `df -h` (stop line ~3G free; 13G at the v2.3.166 deploy), reset.
4. Apply any SQL migrations **in-window, before** the backend restart, and
   verify the applied set against the box first (see SQL state below).
5. Backend: `npm ci` **before** any backend restart (restarting onto
   missing `node_modules` kills the API while PM2 claims "online" — the
   v2.3.147 lesson), then `prisma generate`, build, restart last.
   Frontend: `ops/hetzner/scripts/deploy-frontend.sh` (atomic swap).
   `pm2 save`.
6. Verify per the rule above. The deploy script's WS/Geo checklist FAILs
   are a known false-alarm class (public-hostname checks); disprove them
   individually (socket handshake on :4003 returns a sid with websocket
   upgrade; geo answers on `127.0.0.1:8081`) rather than trusting or
   panicking.

## SQL migration state (production)

Applied: **0001** (avatar generation jobs) · **0003** (message_reactions) ·
**0004** (avatar-path repair) · **0005 + 0006** (multi-party Stage 1).
**0002 (avatar Phase 1) is NOT applied.** Number-check against the box
before writing any new migration — the numbering has collided before.

## Where things stand (Dec 29, 2026)

- **Live and verified:** the 18+ DOB gate (hard gate, immutable DOB, every
  creation path, venue portal excluded, deletion exempt); one UI; landing
  Variant A as sole canon; multi-party Stage 1 (units + consent core,
  `/api/units`, `/connections/units`); avatar Phase 0 (job spine +
  consent); self-deletion for all members; the site footer + warranty
  page. Full detail in `PROJECT_STATUS.md`.
- **Built, not shipped:** avatar Phase 1 (on main; SQL 0002 unapplied;
  metering dormant); the drift's ship-safe features (unmatch, DM unsend,
  real-telemetry recommendations — on main, entangled with three unruled
  behaviors).
- **Designed, not built:** multi-party Stage 2 (party discovery/matching)
  and Stage 3 (psychology/AI). Design of record:
  `~/workspace/fwber-work/mining/multi-party-design-2026-12-23/report.md`.
- **Known-broken, ruling open:** the friends surface (Add Friend fails;
  `/friends` empty against live matches) — contradicts Pillar 5; Robert's
  ruling is the gate. Do not "fix" it into a friend-request flow: Pillar 5
  forbids pending/accept/decline mechanics anywhere in the product.
- **Money:** no paying customers; external revenue $0. Premium is
  $19.99/mo (ruled good permanently, Dec 15, 2026). The Stripe webhook
  still credits a flat 100 tokens per checkout regardless of price — an
  authorized, unexecuted fix (see `TODO.md`).

## Traps the next session should not relearn

- **Staging lies:** `staging.fwber.online` proxies `/api` to the
  **production** backend. "Staging" tests touch live data.
- **Two DOB columns:** profiles carry `date_of_birth` and the legacy
  `birthdate`; the gate reads the coalesced value. An account is DOB-less
  only when both are NULL.
- **Health lies during deploys:** see the verify-live rule above.
- **`NEXT_PUBLIC_*` flags bake at build time:** the three frontend feature
  flags (Local Media Vault, Face Reveal, Client Face Blur) live in the
  box's gitignored `fwber-frontend/.env.production`; set them *before* the
  frontend build or they ship unset.
- **Geo rebuilds need the rustup toolchain** (system cargo 1.75 cannot
  parse edition 2024).
- **The repo root accumulates junk** (other systems' runtime DBs, one-off
  scripts). The Dec 29, 2026 cleanup archived them under
  `archive/2026-12-29-cleanup/`; keep the root clean.
- **An autonomous agent churns production data** (5,265
  `autonomous_actions` rows at the Dec 21, 2026 export). Lane docs at the
  repo root (`report.md`, `prompts.txt`, `prompt-cycle.txt`, touched
  Dec 26) may be live inputs to it — the cleanup pass left them in place
  for that reason; ownership is an open question in `TODO.md`.

## Open questions for Robert

The full board is in `TODO.md` (rulings section). Headlines: friends
surface vs Pillar 5 · audit items A2–A6 · drift behaviors · avatar R4/R8/R2 ·
`lib/ab-testing.ts` retirement (it is **not** dead — `trackCTAClick` is
imported by the live landing page) · mail identity (`FWBerLLC@gmail.com`
is the backend's default `MAIL_FROM`, the `/contact` address, the
`SECURITY.md` address, and the DMARC `rua=` target) · WebFinger repository
URL (still `FWBerLLC/fwber` in federation responses) · Stage 2/3 go-ahead ·
Socket.io handshake vs the DOB gate · fwber.me flip · the held landing
title/meta item · L7 hollow-folder deletion · the empty
`migration-check-2026-12-15` branch · the 24 preserved box stashes.
