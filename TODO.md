# TODO — FWBer action items

> **Last updated:** 2026-12-29 (full rewrite)
> **Production:** v2.3.166 · **Repo main:** `088bc641` + docs rewrite

This file was fully rewritten on Dec 29, 2026. The previous TODO (a running
ledger back to Oct 2026, 436 lines) is preserved in git history at commit
`088bc641`; completed work is summarized in `CHANGELOG.md`. What remains
below is only what is actually open.

---

## Rulings owed by Robert (nothing here moves without his word)

### Product rulings

- [ ] **Friends surface vs Pillar 5.** The live UI offers an "Add Friend"
  button that fails on every request; `/friends` shows Connections 0 /
  Interested 0 despite live mutual matches; profiles offer no follow
  control (verified Dec 23, 2026). Options presented Dec 23: retire
  Add Friend and wire `/friends` to mutual connections (the lane's
  recommendation — it is what Pillar 5 describes), repair the
  friend-request flow, or hide the button pending a decision. Related:
  `group_matches` still runs a pending → accepted | rejected machine — a
  pre-existing Pillar 5 tension, flagged, untouched.
- [ ] **Show-all-features audit (Dec 18, 2026) — remaining items.**
  A2 Gold tier ($19.99/mo exists; enforcement largely absent) ·
  A3 MatchFilter token gate (15 filters behind a frontend-only
  "Hold 100+ FWB" overlay) · A4 governance gate (≥100 FWB to create a
  Council proposal, backend-enforced) · A5 Who-Likes-You lock (production
  shows name + blurred photo; the unshipped drift version arms stricter
  server-side redaction — one ruling governs both) · A6 paid/share reveal
  bypasses. (A7 ruled KEEP, A8/A9 ruled SET and shipped, Dec 18, 2026.)
- [ ] **Drift behaviors** — only if the Dec 19 drift release is ever armed:
  the opening-move gate (a man's first message to a woman in a new thread
  403s) and the retroactive 24h match window (every production match
  >24h old with no messages becomes unmessageable on deploy day). The
  ship-safe drift features (unmatch, DM unsend, recommendations) are
  blocked behind these two calls.
- [ ] **Avatar rulings.** R4 retention (recommendation: prompts 90 days,
  outputs until deletion, audit metadata indefinite, no cross-user
  visibility) · R8 AGPL/GPL hosted posture (recommendation: legal review
  before any hosted deployment of reference-input generation) · R2
  metering numbers (free-quota size and token price — never ruled; do not
  invent). R1 as amended (self by attestation + attested-consent subjects
  + verified-photo comparison as the trajectory) and R3/R5/R6/R9/R10/R11
  are settled.
- [ ] **Multi-party Stage 2/3 go-ahead**, plus the design's open questions:
  multiple simultaneous units per member (schema permits), unit size
  ceiling (none in schema), standalone public unit profile URL.
- [ ] **Socket.io handshake vs the DOB gate.** The HTTP gate is total; the
  socket handshake authenticates outside it. Never ruled on.
- [ ] **Landing title/meta (HELD item).** Crawlers and first-time visitors
  get only "fwber.online - Social Network — Join the Revolution in Social
  Networking" + a version string (JS shell + 18+ gate). A real meta
  description + a pre-gate landing line were proposed in the Dec 29, 2026
  cross-agent merged list; this is Robert's pending ruling and no lane
  edits it unilaterally.

### Identity / hygiene rulings (from the Dec 29, 2026 cleanup pass)

- [ ] **Mail identity.** `FWBerLLC@gmail.com` is load-bearing: the backend's
  default `MAIL_FROM`, the public `/contact` email, the `SECURITY.md`
  reporting address, and the DMARC `rua=` target. Live and intended, or
  move mail identity to a UnitedBeatsLLC address? (Also open: is the box's
  `MAIL_FROM` env even set, making the default moot?)
- [ ] **WebFinger repository URL.** `webfinger.ts` returns
  `repository: https://github.com/FWBerLLC/fwber` in federation responses.
  The 301 covers humans; changing it alters federation output.
- [ ] **`lib/ab-testing.ts` retirement.** The v2.3.155 residual,
  reconfirmed Dec 29, 2026: nothing writes the variant key anymore, but
  `trackCTAClick` is still imported by the live canon landing page
  (`LandingVariantA.tsx`) and buffers CTA events to localStorage. Retire
  the module + tagging, keep, or strip only the dead variant read?
- [ ] **`tsconfig.tsbuildinfo` is tracked in git** and conflicted during
  the v2.3.166 cherry-pick. Untrack + gitignore it (and audit for sibling
  generated files)?
- [ ] **Repo-root lane files.** `report.md` / `prompts.txt` /
  `prompt-cycle.txt` (touched Dec 26, 2026) read as live inputs to an
  autonomous cycle using this checkout. Which lane owns them? If retired,
  they archive like the drift scripts did.
- [ ] **fwber.me primary flip.** Inventoried Dec 15, 2026 (8 breaks,
  12 update-at-flip items); the ground changed with the Dec 17–18
  Cloudflare migration — re-verify Stage 0 before acting. Federation
  identity is domain-bound and needs its own separate ruling in any flip.
- [ ] **Housekeeping only Robert can do:** delete the hollow local
  checkout `~/workspace/fwber` (lost-work item L7) · delete the empty
  GitHub branch `migration-check-2026-12-15` (one UI click; no connector
  delete tool) · rule on dropping the 24 preserved box stashes (triage:
  12 superseded / 8 partially unique / 3 unique-forensic / 1 empty;
  Robert said "ok thats fine" to leaving them in place, Dec 13, 2026).

## Authorized work not yet executed (no ruling needed — lane owes these)

- [ ] **Stripe webhook flat-100 fix** (open since Nov 16, 2026). The live
  webhook credits a flat 100 tokens per completed checkout regardless of
  price. Credit per actual product/amount using the token amounts already
  in code/Stripe metadata; if no mapping exists for a product, report the
  product list + missing mapping as the blocker — do not invent a rate.
  Proof required: signed test events at two price points crediting
  different correct amounts, unsigned still 400, idempotency held. (The
  idempotency leg was lane-claimed fixed in v2.3.116; never independently
  verified.)
- [ ] **Avatar Phase 1 release.** Composition choice: cherry-pick the
  Phase 1 stack onto the release line, or wait for repaired main. Window:
  apply SQL 0002 (number-checked) + `prisma generate` before the backend
  restart · backfill dry-run → counts → `--apply` in-window · metering
  env stays OFF pending R2 · live-pass list in the pipeline report §11
  (`~/workspace/fwber-work/mining/avatar-pipeline-2026-12-18/report.md`).
- [ ] **ParityProvider import repair** (the parity lane's step): retire
  the 3 dead `useParity` call sites on main (matches page, RealTimeChat,
  SwipeableCard) so main compiles. Prerequisite for any main-based
  release. Deletion only — never resurrect the mode system.
- [ ] **CDP console sweep** (owed since Dec 3, 2026): capture the live
  site's browser console via CDP; it is the only route to close sweep
  item B10 and several Dec 3 QA findings (logged-in shell shown to
  logged-out visitors on /help, /contact, /rate-my-pussy — partially
  addressed by the v2.3.144/145 public-chrome fixes; /forgot-password
  overlap; /feedback + /premium redirect flash). Bobbi's cloud browser
  cannot capture console.
- [ ] **Dec 5 latency correlation** (owed since Dec 5, 2026): /search +
  /safety gate requests hang for real browsers while curl returns 200 in
  0.5s; correlate against the box's ssh access logs.
- [ ] **Realtime root-cause.** Intermittent "Reconnecting…" since Dec 9,
  2026. Test the CSP `connect-src` wss thread first (the frontend CSP
  lists no `wss:` origins).
- [ ] **Discovery pool fix or ruling.** `/api/matches` pools only the
  first `limit × 5` users before scoring. Either fix the pooling or
  document the behavior as intended; it plausibly explains the Dec 9
  "dashboard 142 vs /matches 1" mismatch, never formally connected.
- [ ] **Marketplace duplicate rows** — data cleanup (API dedupe shipped
  in v2.3.156; the duplicate DB rows themselves remain). Seed item images
  are dead external URLs — replace or accept placeholder rendering.
- [ ] **Strategy Phases 0–3 execution report-backs** (owed since Nov 24,
  2026): secrets rotation, payment integrity, CI gates + cron caps,
  shared-box prune.
- [ ] **`/promotions` update-route proof** (Item 19, approved Dec 11,
  2026): build/prove the /promotions update route.
- [ ] **Staging CSP tightening** on staging.fwber.online (blob:,
  style-src 'unsafe-inline') — the work staging was stood up for.
- [ ] **Small named follow-ups:** the delete dialog's wrong-password error
  shows the generic "Failed to delete account" though the API returns
  "Incorrect password" (one-line mapping) · `is_encrypted` backfill for
  legacy message rows is moot (rows deleted in the Dec 24 cleanup) ·
  `injectMissedMessages` remains a stub (flagged in the v2.3.157 report —
  do not mistake it for fixed) · message-reaction badges have no live
  socket broadcast (REST-history only) · group-matching candidates scored
  0% / 0 shared interests in the Dec 23 sweep (observed, uninvestigated) ·
  one canonical photo-unlock wording everywhere (the owner-side and
  progress variants currently differ; both state the real requirement).

## Resolved by this rewrite (Dec 29, 2026)

- [x] **Six phantom routes — CLOSED: they never existed.** `/about`,
  `/blog`, `/match`, `/relationship-quiz`, `/assessment`, `/diaries` were
  carried in TODO/manifest drift; the Dec 15, 2026 six-route mining proved
  none of them ever existed in code or on the live site (the 404s are
  correct). The entries are struck from this file; no manifest in the repo
  lists them anymore (verified by repo-wide search in this rewrite). This
  discharges the long-owed docs-fix.
- [x] **`CHANGELOG.md.new`** — the leftover draft this file used to carry
  as "leave as-is" was archived in-repo by the Dec 29, 2026 cleanup pass
  (`archive/2026-12-29-cleanup/repo-root/`).
