# PROJECT_STATUS.md — FWBer current status

**Date:** 2026-12-29
**Production:** v2.3.166, live at https://fwber.online (Hetzner box `5.161.250.43`)
**Repo:** `UnitedBeatsLLC/fwber`, branch `main` (the only branch GitHub carries)
**Operator:** United Beats LLC (public display name: United Beats Technology Company)
**Money state:** no paying customers, external revenue $0 to date. Nothing in
this document claims otherwise.

This file is the current-state snapshot. History lives in `CHANGELOG.md` and
git; the session-by-session record through Dec 19, 2026 is in git history of
the previous `HANDOFF.md`. The previous version of this file (a Nov 15, 2026
snapshot at "v2.3.98") is likewise in git history.

---

## Platform snapshot

| Piece | State |
|---|---|
| Frontend (`fwber-frontend`, :3000, PM2) | Next.js 16 + React 19, standalone build in `.standalone-live`, atomic-swap deploys. Version footer reads the live version. |
| Backend (`fwber-backend-ts`, :4003, PM2) | Express 5 + TypeScript + Prisma over MySQL 8; Socket.io realtime on the same process. |
| Database | MySQL 8 (the app DB is MySQL, not Postgres) + Redis. Nightly backups to `/var/backups/fwber/`. |
| Geo (`fwber-geo`, :8081, systemd) | Rust/Actix/H3 service running on-box, but **no product code calls it** — Nearby is served by Postgres SQL over `user_locations`. `geo.fwber.online` is NXDOMAIN. |
| Realtime transport | Socket.io via the apex (`wss://fwber.online/socket.io/`). `ws.fwber.online` is idle. |
| Mobile (`mobile/`) | React Native / Expo WebView shell targeting `fwber.online`. |
| Domains | `fwber.online` primary; `api.fwber.online` load-bearing (session restore, backend `APP_URL`, federation identity). `fwber.me` 301-redirects to `.online` and stays registered; the `.me`-primary flip program is inventoried, not executed. `staging.fwber.online` exists (its `/api` proxies to the **production** backend — staging tests touch live data). |

## Test state (Dec 29, 2026)

- Main: backend Jest **88 suites / 832 tests, all passing**; frontend library
  **114/114**; frontend `tsc` = exactly the 3 known drift TS2307s (dead
  `ParityProvider` imports — the parity lane's repair; the release line is
  clean). Backend `tsc` on this VM shows 6 errors in
  `AvatarGenerationService.ts` proven to be a stale generated Prisma client
  on the VM (the sandbox proxy blocks the engine download), not a code defect.
- Release line (v2.3.166 cut tree): backend 776/776, frontend lib 88/88,
  `tsc` clean, production build clean.

## What is live and verified

- **18+ DOB gate** (v2.3.147–154): DOB required at registration with exact
  server-side 18+ math; DOB-less member accounts get `403 dob_required` from
  global API middleware (exempt: auth/session, two-factor challenge,
  onboarding status, DOB submission, config, health, public, and — since
  Robert's Dec 20, 2026 ruling — account deletion). DOB is **immutable** once
  set (409; support-only corrections). Every creation path is gated; the
  venue portal is excluded by ruling. Documented boundary: the Socket.io
  handshake is **not** covered by the gate (unruled).
- **One UI** (v2.3.150): the parity/mode system is deleted. One surface,
  nothing hidden under Advanced; Simple/Advanced splits only case-by-case
  on Robert's ruling. Standing rule, not a preference.
- **Landing** (v2.3.155): Variant A is the sole canon. The per-request A/B
  coin flip and Variant B were retired Dec 22, 2026. Bottom CTA carries the
  ruled line "Join FWBer — no friend requests, no rejection".
- **Two-account validation** (Dec 23, 2026) + fix trains v2.3.156/157:
  discovery, mutual matching, encrypted messaging with reactions, groups,
  gifts, wallet ledger, quests, referrals, council, avatar generation all
  verified working between two accounts; the defects found were fixed and
  re-verified (gift history, date defaults, one canonical compatibility
  score, chat-history loading, wallet ledger integrity).
- **Multi-party Stage 1** (v2.3.164): relationship units as real entities —
  `relationship_units`, members, invitations + per-member decisions,
  consent records, per-member boundaries (most-restrictive wins). Unanimous
  consent at the current consent version activates a unit; a decline deletes
  the invitation with no trace; any member's pause hides the whole unit;
  withdrawal dissolves a 2-member unit outright. API at `/api/units` (behind
  the DOB gate); UI at `/connections/units`. Live pass 5/5, Dec 24, 2026.
- **Avatar pipeline Phase 0** (v2.3.151): DB-backed generation job spine
  (leases/heartbeats, per-user 1 / global 3 concurrency, dead-lettering),
  consent records as the only path to queued, DOB re-check at queue
  admission, vendor-neutral provider interface with honest `provider_actual`
  labeling, `trainingUse: never`, 20 jobs/hour/user rate limit.
- **Self-deletion** (v2.3.163): works for every member including group
  creators; deletion revokes tokens (`token_valid_after`), zeroes the
  wallet, and sweeps residue. The Dec 20, 2026 ruling ("a member can always
  delete their account") is closed end-to-end.
- **Footer + warranty** (v2.3.165): site-wide footer with Family links to
  the other United Beats properties, "Operated by United Beats LLC", and
  the no-warranty notice; full text at `/legal/warranty` (verified live
  Dec 29, 2026).

## Built but NOT live

- **Avatar pipeline Phase 1** (on main): prompt screening at queue
  admission, `safety_review` hold with moderator decision endpoint,
  download-and-mirror storage (SHA-256, EXIF strip, no hot-links), new
  generations classified `photo_type: 'ai'` and private/non-primary,
  human-review approval flow, `AiGeneratedBadge`, dormant metering hook.
  Migration **SQL 0002 is not applied** in production; the Phase 1 release
  has never been cut. A backfill script for historical AI photos exists
  (dry-run default) and has not been run against production.
- **Drift ship-safe features** (on main, from the Dec 19 autonomous drift):
  unmatch, DM unsend, real-telemetry recommendations. Built and tested;
  never shipped, because they arrived entangled with three behaviors that
  need Robert's ruling (see Open rulings).
- **Multi-party Stage 2** (party discovery/matching) and **Stage 3**
  (psychology/AI layer): fully designed
  (`~/workspace/fwber-work/mining/multi-party-design-2026-12-23/report.md`),
  not built. Build go-ahead is Robert's.

## Known defects and open problems (honest list)

1. **Friends surface** — Add Friend fails on every request; `/friends`
   shows Connections 0 / Interested 0 despite mutual matches; no follow
   control on profiles. Contradicts Pillar 5 twice. Ruling open.
2. **Stripe webhook flat-100** — live webhook credits a flat 100 tokens per
   completed checkout regardless of price (open since Nov 16, 2026).
3. **Moderation driver is `mock`** — photo verification auto-approves with
   hardcoded similarity 1.0. Nothing consumes the driver label.
4. **Realtime flakiness** — intermittent "Reconnecting…" in real sessions
   since Dec 9, 2026; never root-caused. CSP `connect-src` lists no `wss:`
   origins (an unproven thread).
5. **Discovery pool truncation** — `/api/matches` pools the first
   `limit × 5` users before scoring; newest accounts can be invisible at
   default page sizes.
6. **Marketplace data** — duplicate item rows remain in the DB (API dedupes
   since v2.3.156); seed item images are dead external URLs and don't paint.
7. **Console state unknown** — the production site's browser console has
   never been captured (the lane's CDP sweep has been owed since Dec 3,
   2026); several Dec 3 QA findings remain unverified either way.
8. **Cloud avatar providers uncredentialed** — fal / Replicate / OpenAI all
   report unavailable on the box; only the local studio generates.
9. **Box disk** — 13G free at the v2.3.166 deploy (improved from 5.4G at
   v2.3.165 by the cleanup pass); the standing stop line is ~3G. The box
   has hit 0 bytes before (Dec 18, 2026) — watch it.

## Open rulings (Robert's — see TODO.md for the full board)

Friends surface vs Pillar 5 · show-all-features audit A2 (Gold tier
enforcement), A3 (MatchFilter token gate), A4 (governance ≥100 FWB gate),
A5 (Who-Likes-You lock / premium unblur), A6 (paid/share reveal bypasses) ·
the drift behaviors (opening-move gender gate; retroactive 24h match
window) · avatar R4 (retention), R8 (AGPL/GPL hosted posture), R2 (metering
quota + price) · `lib/ab-testing.ts` retirement · mail identity
(`FWBerLLC@gmail.com` is load-bearing) · WebFinger repository URL ·
multi-party Stage 2/3 go-ahead and its design questions · Socket.io
handshake vs the DOB gate · fwber.me flip · the held landing title/meta
item (crawlers see almost nothing; Robert's pending ruling — not changed
by any lane).

## Pointers

- Deploy discipline and current ops state: `HANDOFF.md`, `DEPLOY.md` §0.
- Version history: `CHANGELOG.md`.
- Design law: `VISION.md` (Pillar 5 is Robert's text; do not edit it away).
- Lane evidence (mining reports, validation records, deploy reports):
  `~/workspace/fwber-work/mining/` on the operator's machine.
