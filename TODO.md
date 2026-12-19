# TODO — fwber Immediate Action Items

> **Version:** 2.3.136
> **Last Updated:** 2026-12-09

---

## 🔧 Open & Recently Closed Items (2026-12-09, v2.3.135–v2.3.136)

- [ ] **Backend decision: public-read policy for `GET /api/cats`** (rate-my-pussy viral leaderboard). The endpoint currently 401s anonymous reads, but the page is a public marketing surface — the frontend now degrades quietly (2.3.136) until the API decides anonymous read is safe. If approved server-side, drop the quiet-degrade and remove the guard comment in `app/rate-my-pussy/page.tsx`.
- [x] **P2 UX: soften geolocation-denial messaging on `/pulse` (DONE 2026-12-19)** — `/pulse` (ProximityFeed) already had the recovery empty-state (Try again + profile-location fallback). Same raw-error class found and fixed in `LocalPulse.tsx` (`/local-pulse`, `/topics/[slug]`): typed `GeoErrorCode`, explanatory empty-state with "Try again" re-prompt, permission guidance — no more `Location error: ${error.message}` dead-end banner. Frontend `tsc --noEmit` clean, `npm test` 35/35.
- [ ] **Parity program next slices** (COMPETITIVE_ELEMENT_AUDIT.md §7.4–7.6): deck/messages/likes surfaces + identity-hub per-card split (photo-verify parity vs ZK advanced).
- [x] **Dual-agent QA (Muse.ai verify of v2.3.141–144, DONE 2026-12-10)**: dispatched via `tools/muse-dispatch.mjs send --url-match 22216ffa` into the FWBer side chat; score **8 PASS / 1 FAIL / 1 not-verifiable** at v2.3.143. The one FAIL (`/rate-my-pussy` signed-out app chrome) fixed in **v2.3.144** (public header strip until real session). Open a Muse side chat with **keyboard Enter on the row** — click only opens the context menu. Console CSP item is covered by the lane's CDP sweep (0 violations).
- [x] **Public chrome family (`/help` `/contact` `/rate-my-pussy`, DONE v2.3.145)**: shared `components/PublicAwareHeader.tsx` — public strip until real session, then `AppHeader`. Same leak family as Muse A2.

---

## 🔧 Open & Recently Closed Items (2026-11-06 – 2026-11-15, v2.3.55–v2.3.98)

### High Priority

- **P1 DOCUMENTATION/ROUTE DRIFT (2026-12-10): 6 routes in the frontend manifest do not exist in code.**
  `docs/SUBMODULE_DASHBOARD.md` (section "Frontend — Next.js App Router") lists routes that are NOT present
  anywhere under `fwber-frontend/app/`, including inside route groups. Verified by `find app -type d -name <r>`
  and by live HTTP 404 on production:

  | Manifest route        | HTTP | `app/` dir |
  |-----------------------|------|------------|
  | `/about`              | 404  | missing    |
  | `/blog`               | 404  | missing    |
  | `/match`              | 404  | missing    |
  | `/relationship-quiz`  | 404  | missing    |
  | `/assessment`         | 404  | missing    |
  | `/diary`              | 404  | missing    |

  NOTE `/social/share` also 404s, but that one is LEGITIMATE — the real route is `/social/share/:token`,
  so a bare `/social/share` has no match. Do not "fix" that one.

  **Open question for Robert:** are these (a) pages that were lost in a refactor, (b) planned-but-never-built
  features, or (c) an aspirational manifest that drifted? The answer decides whether we build the pages or
  fix the manifest. I did NOT delete the manifest entries, since if they are planned features that would
  destroy the spec. Nothing else in TODO/ROADMAP mentions them.



- [x] **`POST /analytics/failed-jobs/retry-all` and `/:uuid/retry` DELETE instead of retrying (FIXED 2026-12-08, v2.3.132)**: both handlers in `src/routes/analytics.ts` call `deleteMany({})` / `delete()` and return `{ success: true, retried: n }`. Nothing is ever re-enqueued. An operator pressing "retry all" after a job failure silently destroys every failed-job payload while being told it succeeded — the payloads are unrecoverable. `retry-all` must re-publish `job.payload` to its queue and only delete on success. Pinned by `tests/AnalyticsRoutes.test.ts`.

- [x] **`POST /analytics/events` verifies tokens against a hardcoded `secret` fallback (FIXED 2026-12-08, v2.3.132)**: the unauthenticated beacon does `jwt.verify(token, process.env.JWT_SECRET || 'secret')`. If `JWT_SECRET` is ever unset, any token signed with the literal `secret` forges a `last_seen_at` heartbeat for an arbitrary user id. Fail closed when the env var is missing. Pinned by `tests/AnalyticsRoutes.test.ts`.

- [x] **`GET /analytics/moderation` reports invented AI quality metrics (FIXED 2026-12-08, v2.3.132)**: `ai_accuracy: 96.4`, `false_positive_rate: 2.1`, `average_review_time: 12` are hardcoded constants in `src/routes/analytics.ts`, rendered to admins alongside genuinely computed counters. Either measure them or label them as placeholders. Pinned by `tests/AnalyticsRoutes.test.ts`.

- [x] **`value_match_score` computed then dropped from the recommendations response (FIXED 2026-12-08, v2.3.132)**: `src/routes/recommendations.ts` GET `/` computes a value-match score via `MatchingHeuristicService`, averages it into `compatibility_score`, and assigns `(rec as any).value_match_score = valueScore`. But the response mapper immediately below rebuilds each recommendation from a fixed field list that never copies it, so the raw value-match score is invisible to every client. Either surface it in the mapper or delete the dead assignment. Pinned by `tests/RecommendationsRoutes.test.ts`.

- [x] **`POST /api/recommendations/feedback` and `GET /api/recommendations/analytics` are stubs (FIXED 2026-12-13)**: /feedback returned a fabricated `fb-<timestamp>` id and persisted nothing — a client that renders "thanks, recorded" had recorded nothing. /analytics was hardcoded to all zeros AND returned the wrong shape (flat, vs the frontend `RecommendationAnalyticsResponse` nested `analytics` object). Now: /feedback validates (`recommendation_id` required, `action` whitelisted to click/like/dislike/share/ignore, `rating` 0..5) and persists to `telemetry_events` (`event='recommendation_feedback'`, payload JSON), returning the REAL row id. /analytics computes caller-scoped numbers from `telemetry_events` (impressions + feedback): `total_recommendations`, `click_through_rate` (clicks/impressions, honest 0 + a suggestion when impressions are absent), `user_satisfaction` (mean rating / 5), `top_performing_types`, `improvement_suggestions`. Impression logging (`event='recommendation_impression'`, one row per request) is fire-and-forget on GET `/`, `/type/:type`, `/trending`, `/feed`. Pinned by `tests/RecommendationsRoutes.test.ts` (48/48).

- [x] **Recommendations/Feed error paths return HTTP 200 with an empty list (FIXED 2026-12-08, v2.3.132)**: every `catch` in `src/routes/recommendations.ts` answers 200 with `recommendations: []`, so a real backend outage is byte-identical to "no matches" — invisible to monitoring and indistinguishable to the user. Consider 503 (or at minimum a `degraded: true` metadata flag).

- [x] **Duplicate `POST /:id/view` registration in `profile.ts` (FIXED 2026-12-08, v2.3.132)**: the route is registered twice (lines ~995 and ~1136). Express serves only the FIRST, so the second handler — the one carrying 24-hour deduplication and the `reason: 'already_viewed'` response — is unreachable dead code. Consequences: profile-view dedup relies solely on the DB unique constraint silently swallowing the insert, and clients can never receive `already_viewed`. Fix by merging the dedup lookup into the live (first) handler and deleting the dead one, then update `tests/ProfileRoutes.test.ts` (which currently asserts the duplication as a documented defect).

- [x] **Visual QA & production hardening (SHIPPED 2026-12-03, v2.3.130)**: Comprehensive CDP visual audit of 9 public pages (Edge DevTools Protocol). Fixed TooltipProvider at root layout (Radix errors on all pages), CSP img-src for DiceBear avatars, logo branding fwber.me→fwber.online, SEO H1 tags on 4 pages, Nginx chunk preservation across builds (persistent dir outside .next/), full process restart on deploy. 163 missing photos→DiceBear URLs. Rust 1.75→1.100.1. Local LLM (Ollama) restored and enabled on boot. Prisma P2025 error noise suppressed. 6 debug console.log statements removed. Backend 246/246 tests green.

- [x] **Trust Score widget (SHIPPED 2026-11-30, v2.3.128)**: route-family orphan audit (86 families) — `/api/trust-score` was the only true backend-without-UI (contacts/venue families are consumed under other paths). Widget on /reputation with score/level/factors/next-level; battery 62 → 64; new `reputation.cy.js`.
- [x] **Daily check-in widget (SHIPPED 2026-11-30, v2.3.127)**: `/user/checkin` backend had zero frontend surface — new dashboard sidebar widget (status/streak/claim, invalidates achievements + wallet). Battery 57 → 62 pinning the claim money math (10 claim + 10 achievement = exactly 20, re-claim no-op).
- [x] **Trigger proof: photo unlock live + trigger tests (2026-11-30)**: battery 55 → 57 with a multipart photo-upload → `first_photo` unlock cycle (proves the third v2.3.126 wire live; email path pinned by `AchievementTriggers.test.ts` alongside matching). Backend suite 246.
- [x] **Achievement trigger audit (SHIPPED 2026-11-30, v2.3.126)**: every metric-producing route audited for the unlock call — photos, matching answers, and email verification were dead-wired (achievements only unlocked via later unrelated actions); all three now fire `checkAndUnlockAchievements`. Battery 52 → 55 with a live answers_10 cycle.
- [x] **Evergreen quests + quest achievement wiring (SHIPPED 2026-11-30, v2.3.125)**: prod's seeded quests had all expired (empty board for every user) — seeded 5 evergreen quests (2030, 15–50 FWB, `tools/migrations/2026-11-30-evergreen-quests.sql`, applied); `POST /quests/:id/complete` now triggers `checkAndUnlockAchievements` (quest achievements previously only unlocked via unrelated actions). Battery 48 → 52 with the full accept/complete/exact-credit/unlock cycle.
- [x] **Battery: journal lifecycle + quest catalog checks (2026-11-30)**: prod battery 42 → 48 checks (journal create/list/unlock-achievement/delete/gone + quests catalog array; unlock polled since it runs fire-and-forget). No standing quest catalog exists in prod — active quests are generated contextually by the vibe service, so the battery asserts the catalog shape rather than a seeded quest.
- [x] **lib/api shape sweep + dashboard achievements widget (SHIPPED 2026-11-30, v2.3.124)**: 21 array-typed API functions guarded against non-array returns (the v2.3.119–123 crash class); `AchievementsList` mounted in the dashboard sidebar (was dead code) with top-5 unlocked/closest-first order. Route contract test added (backend suite 244).
- [x] **Cypress batch 5 (FINAL): all 49 specs now executed green (2026-11-30)**: `proximity-chatroom-create` 1/1 (as-is), `proximity-chatroom-messaging` 2/2, `proximity-chatrooms` 4/4, `pwa` 5/5, `realtime-chat` 4/4, `safety-drills` 2/2, `token-gated-chatrooms` 3/3, `token-gated-events` 1/1, `video-chat` 2/2, `voice-messaging` 1/1, `zk-identity-and-ar` 3/3 — **102 tests executed, 49/49 specs, all green**. No new product defects (all spec drift; the sweep lane carried most refreshes in `39c1dc76c`).
- [x] **Cypress batch 4: 8 more specs executed green (2026-11-30)**: `face-blur` 2/2, `face-reveal` 2/2, `ml-content-generation` 4/4, `nfc-tap-to-pay` 2/2, `onboarding-flow` 1/1, `optional-attributes` 1/1, `presence-stability` 3/3, `proximity-feed` 2/2 (as-is). Two more real defects fixed: face-reveal gate frozen at 0% (v2.3.121, both call sites hardcoded `messagesExchanged={0}`) and merchant dashboard `.filter` crash on non-array promotions (v2.3.122). Executed Cypress total: **74 tests, 38 specs, all green**; ~12 specs remain.
- [x] **Cypress batch 3: 8 more specs executed green (2026-11-26)**: `messaging-flow` 1/1, `nearby-users` 3/3, `critical-flow` 1/1, `moderation` 1/1, `admin-analytics` 2/2, `event-group-invites` 2/2, `media-messaging` 1/1, `onboarding` 2/2. Two REAL product bugs found and fixed: `/analytics` page died whole on any non-array section response (v2.3.119 guards) and the event Invite modal crashed on the `{data}` envelope (v2.3.120). Executed Cypress total: **57 tests, 30 specs, all green**; ~20 specs remain syntax-only.
- [x] **Cypress batch: 8 more specs executed green (2026-11-25)**: `account-settings` 3/3, `bulletin-board` 4/4, `feedback` 2/2, `report-user` 2/2, `recommendations` 5/5, `venue-checkin` 1/1, `merchant-flow` 2/2, `onboarding-skip` 1/1 — all test-only refreshes to current contracts (seeded-visit pattern, slug bulletin hub, modal venue check-in replacing `prompt()`, merchant layout role gate via `/auth/me`, flat trending shape). Executed Cypress total: **44 tests, 22 specs, all green**. Remaining ~28 specs still syntax-verified only.
- [x] **Gamification: achievements v2 (SHIPPED 2026-11-24, v2.3.118)**: catalog 15 → 30 tiered achievements (code-defined in `src/lib/achievements.ts`, idempotently mirrored to the table), per-achievement progress + 10-level XP ladder in `GET /api/achievements`, unlock notifications, achievements-page level card/progress bars, and the dashboard list fixed to the real API fields (`earned`/`token_reward` — it had been reading fields the API never sent). Migration `tools/migrations/2026-11-24-achievements-catalog-v2.sql`; battery checks 37 → 42.
- [x] **Create-form input wipe (FIXED 2026-11-24, v2.3.117)**: root cause was the root layout's `AuthenticatedRealtimeProvider` swapping its wrapper element when auth resolved, remounting every page and discarding early typing. Provider now always renders `PresenceProvider` (disconnected default while unauthenticated). Events/groups Cypress specs type immediately and assert persistence instead of waiting out a settle.
- [x] **Three-roast round complete (CLOSED 2026-11-23)**: Bobbi, ChatGPT, and Gemini roasts all captured verbatim (Gemini via synthetic paste-event submission after four other mechanisms failed). Gemini's one unclosed engineering finding — no real-DB schema gate — is fixed by the new `schema-drift` CI job (MySQL 8 + `prisma db push` + `migrate diff --exit-code`). Remaining roast items are Robert-owned: credential rotation, flat-100 token credit, premium price point, shared-box disk.
- [x] **Stale Cypress specs refreshed (CLOSED 2026-11-17)**: executed green against prod — `friends-full` 3/3, `friends-nav` 1/1, `notifications` 2/2, `matching-flow` 2/2, `two-factor-auth` 1/1 (full register→enable→logout→challenge cycle). Refresh pattern (now in all five specs): `access_token` login shape + `/auth/me` intercept + `**/api/**` fallback beneath specifics + onboarded mock user + pre-visit `fwber_auth` cookie for middleware-gated routes + current selectors/copy.
- [x] **Stale Cypress specs (physical-profile, premium-features) (CLOSED 2026-11-17, v2.3.116)**: both refreshed and green (`physical-profile` 2/2 on the current `/settings/physical-profile` page, `premium-features` 1/1 through the real modal flow). The refresh also caught a real copy bug: `/premium` + `/settings/subscription` advertised 200 FWB against the backend's 500 charge — fixed in v2.3.116. Executed Cypress total: **13 tests, 8 specs, all green** (incl. `boosts` 1/1 on the v2.3.103 camelCase purchase contract).
- [x] **Stale Cypress specs (blocking, match-insights) (CLOSED 2026-11-17)**: both refreshed and green (`blocking` 2/2 with the real `{data:[{blocked_id,...}]}` record shape; `match-insights` 1/1 with `{matches}` normalization + Info-button modal open). Executed Cypress total: **14 tests, 9 specs, all green**. Remaining 43 specs stay syntax-verified until their own execution batches.
- [x] **Stale Cypress specs (events, gifts) (CLOSED 2026-11-17)**: `events` 3/3 (list/RSVP/create on current contracts; create form resets once on mount-load — fill after a settle wait) and `gifts` 3/3 (real modal title/payload, wallet-funded enable state, Mercure-era notification test replaced with the durable bell surface). Executed Cypress total: **20 tests, 11 specs, all green**.
- [x] **Stale Cypress specs (groups join/create) (CLOSED 2026-11-23)**: `groups` 3/3 green (Joined/Leave Group member state; create via id selectors + mount-settle wait — the form remounts when its group data lands, same wart class as events create). Executed Cypress total: **23 tests, 12 specs, all green**. No stale-spec backlog remains.
- [x] **Pillar 5 "No Rejection State" migration (SHIPPED v2.3.98, Robert "1 please do")**: unilateral private interest (`POST /friends/interest`), mutual-interest connection unlock with dual notify, silent withdraw, 410 tombs for request/accept/reject, `GET /requests` permanently empty, grandfathered accepted friendships kept as connections, pending→interested + rejected-erased data migration (`tools/migrate-pillar5.mjs`). Friends UI rebuilt (Connections + private Interested tabs). 193/193 tests. Follow-ups: relationship-links still use request/accept mechanics (separate feature — Robert call whether Pillar 5 extends there), `FriendRequestList.tsx` + `lib/api/friends.ts` deleted in v2.3.99 (Cypress friends spec rewritten to the interest flow; geo crate re-aligned 2.3.96→VERSION).
- [x] **Referrals & Vouches Hub + Modal Crash Fix, Bulletin Boards Hub + AI Post Suggester, BLE Hardware Tokens & Field Notes Delete Fix (`v2.3.98`)** — Fixed `ReferralModal.tsx` `reward_rules` `TypeError` crash, auto-minted persistent `referral_code` on `GET /api/referrals/summary`, added `GET /api/referrals` + atomic `prisma.$transaction` `POST /api/referrals/apply` (**50 FWB** referrer + **25 FWB** applicant + `token_transactions`), and rebuilt `/referrals` (Copy/Share Invite & Vouch links, Redeem Code form, Invited Members & Recent Vouches feeds); upgraded `/api/bulletin-boards` (`POST /boards`, author/moderator `DELETE /posts/:id`, idempotent `POST /:slug/follow`, real `post_count` & `topics.count()`) and rebuilt `/bulletin-boards` onto `<ProtectedRoute>` + `<AppHeader />` + authenticated `api` client + `<PostSuggester />`; persisted `/api/hardware-tokens` (`status`, `register` with `409` cross-account guard, `ping`, `DELETE /:id`) on MySQL `prisma.hardware_tokens` and fixed `/settings/hardware` `res.data.token` crash + Unpair stub; fixed `app/journal/page.tsx` `if (true) { return }` delete lock (`0` `if (true|false)` codemod remnants remaining repo-wide); polished `/nearby` Message CTA, `/groups/[id]` post delete & member toggle, `NFCProfileExchange` precision-8 geohash, 5 modal `sonner` toast upgrades, batched `POST /api/analytics/events` + 60s `last_seen_at` heartbeat, `/help/referrals-boards-and-field-notes`, **`92` prefixes / `144/144` contracts**, and `ReferralsBoardsHardware.test.ts` (**`39/39` suites, `185/185` tests** green).
- [x] **Venue Partner Portal (`/api/venue/*`), User Venue Check-Ins, Burner Bridge Chatrooms, Safety Reports Hub & Merchant POS Redemption (`v2.3.95`)** — Mounted `/api/venue` (`venue-portal.ts`: `POST /register`, `POST /login` with `$2y$`->`$2a$` normalization, role-scoped `authenticateVenue`, `GET/PUT /me`) and upgraded `/venue/{dashboard,login,register}`; added `GET /api/venues/current-checkin`, `GET /venues/:id/checkins`, `POST /venues/:id/{checkin,checkout}` + batch `active_checkins` & `distance_meters` on `GET /api/venues`, fixing the `/user/checkin` daily-streak collision and `prompt()` check-in modal on `/venues`; wired automatic private 24h `chatrooms` + `chatroom_members` provisioning + `GET /status` + `DELETE /:id` in `burner-links.ts` (fixing `/chatrooms/undefined` redirect and `/burner` QR polling) and rebuilt `/burner-links` & `/reports` (`GET /api/reports/:id`, self-report `400` guard, live member lookup, `String(report.id)` fix); fixed `price_tokens` creation, `DELETE /inventory/:id`, `inventory_redemptions` voucher persistence, and `FWB-...` POS redemption (`BigInt` crash fix + single-use `409` guard) across `merchant-portal.ts` + `marketplace.ts`; swept 8 interactive UI controls (`wingman/date-ideas`, `FederatedFeed`, `DigitalReceipt`, `ProximityPresenceView`, `proximity-chatrooms`, `chatrooms` pagination, `RealTimeChat`, `LocalPulse`), added `venues-burner-and-marketplace` `/help` guide, expanded `tools/check_api_contracts.py` to **`92` prefixes / `128/128` contracts**, and verified `VenueBurnerReportsInventory.test.ts` (**`38/38` suites, `182/182` tests** green).
- [x] **Ordered WebRTC Video Call Answering + TURN Config, Zero-Downtime CI/CD Workflows, Offline Jest Determinism, Port `:4003` Alignment & Mobile Hardening (`v2.3.94`)** — Fixed incoming 1-on-1 WebRTC race where `videoSignals[videoSignals.length - 1]` missed `offer` once ICE `candidate`s arrived (`_seq` cursor in `use-socket-logic.ts`, `MessagesPage`, and `VideoCallModal.tsx`, plus `video_call_incoming`/`video_call_status` listeners, `NEXT_PUBLIC_TURN_*` ICE config, `callIdRef`, `rejectCall()`, non-ping-pong `endCall()`, repeat-call reset, Radix `<Tooltip>` controls, and `caller`/`receiver` fields on `GET /api/video/history` fixing `"Unknown User"` in `CallHistory.tsx`); overhauled `.github/workflows/{deploy-frontend,backend-tests,frontend-build,deploy}.yml` (replacing broken `.next/standalone` SCP and retired PHP 8.4 CI with atomic `.standalone-live` SSH deploy + Node 24/Rust/Contract CI + multi-stage Dockerfiles); made `FederationBroadcast.test.ts` & `FederationInterop.test.ts` 100% offline-deterministic (`37/37` suites green in air-gapped sandbox); aligned all Next.js `/api/*` proxies & `lib/api/*.ts` SSR fallbacks to `:4003` and deduplicated `VouchLinkCard.tsx`; hardened `mobile/app/index.js` + `mobile/app.json` (subdomain-spoofing guard, `START_NFC_SCAN` bridge, RN 0.83 `BackHandler` fix, WebRTC camera/mic permissions).
- [x] **End-to-End TOTP 2FA Enforcement, Live WebRTC Video Signaling, Admin System/Settings Crash Fixes, Runtime Feature Flags & 100% Contract Parity (`v2.3.93`)** — Enforced `two_factor_confirmed_at` on password login via domain-separated 5-min `two_factor_token` + `POST /api/{auth/,}two-factor-challenge` (TOTP + single-use recovery code burn + JTI replay guard + `two_factor_enabled` derivation + `/settings/two-factor` UX); fixed `{ recipient_id }` `400` on `POST /api/video/initiate`, added block/participant `403` guards, and wired `POST /api/video/signal` + `socket.on('video_signal')` + live `use-websocket.ts` / `use-socket-logic.ts` `VideoCallSignal` state; fixed `/admin/system` & `/admin/settings` `TypeError` crashes, mounted `<LogViewer />` on `/admin/system?tab=logs`, persisted `GET/PUT /api/config/features` in `autonomous_settings`, mounted `GET /api/rate-limits/stats/:timeframe` & `/api/websocket/*`, upgraded `/api/analytics/*` (`PlatformAnalyticsResponse`), added `POST /generate-posts/:boardId` + `DELETE /content/:contentId` + paginated `GET /api/feedback?page=` + `PUT /api/feedback/:id`, fixed `/api/api/` OG bug in `app/share/[id]/opengraph-image.tsx`, expanded `tools/check_api_contracts.py` to **`91` prefixes / `112/112` contracts** (`0` unmatched active frontend API calls), added `two-factor-and-video-calls` `/help` manual, and verified `TwoFactorVideoAdminConfig.test.ts` (**`37/37` suites, `178/178` tests** green).
- [x] **Moderation/Admin Ops Suite, ZK Proximity Proofs, Federated Login, Creator Subscriptions, CRDT Chat Sync & CI Contract Gate (`v2.3.92`)** — Fixed `/moderation` `stats` crash and wired full `/api/moderation/*`, co-tenant-safe `/api/admin/logs/*` (`LogViewer.tsx`), and `/api/analytics/failed-jobs/*`; shipped `GET/POST /api/matches/:matchId/insights(/unlock)`, `GET/POST /api/subscriptions/creator/:creatorId`, `POST /api/matches/nfc-exchange`, `GET /api/proximity/zk-params` + `POST /zk-verify` + atomic `POST /artifacts/:id/claim`, `GET /api/public/pulse/node/:uuid` (fixing `/public/pulse/[uuid]` JSX & `.map()` bugs), `GET /api/location/aura/:matchId`, SSRF-hardened `POST /api/auth/federated/{challenge,verify}` + `fwber_auth` cookie fix in `FederatedAuthModal.tsx`, `/api/relationship-links` (`links`/`requests` + `respond` + `PUT`), `POST /api/messages/{translate,sync-batch}`, `GET /api/user` + `PUT /api/user/profile`, `GET /api/merchant-portal/analytics/export` CSV streaming, `zk-proximity-and-federated-login` `/help` manual, `86/86` contract gate in `.github/workflows/deploy-backend.yml`, and `ModerationProximityFederatedSync.test.ts` (`36/36` suites, `174/174` tests green).
- [x] **AI Avatar Studio, P2P Wallet/Requests, Merchant Checkout, Event Invites, Decoy Security & API Contract Gate (`v2.3.91`)** — Created `/api/avatar` (`providers`, `physical-traits`, `generate`, `generate-from-photo` with cloud + local SVG studio fallback) and wired **AI Avatar Studio** (`?tab=avatar`) into `/photos` + `/photos/reveals`; shipped `POST /api/wallet/transfer`, `/api/wallet/requests/*`, `GET /api/users/:id/wallet`, unauthenticated `GET /api/merchant/payment/:id` + atomic `/confirm` + `/keys`, `/api/notifications/:id/read` + `/read-all` + `/subscribe`, `/api/events/:id/invite` + `/invitations/:id/respond` (fixing missing `inviter.name` crash), `POST /api/public/vouch`, `POST /api/wingman/compatibility` + `/ice-breaker`, `PUT /api/profile/password` + `{ email }` + `is_confessional_mode`, `POST/DELETE /api/settings/decoy-profile`, `POST /api/safety/panic` + Safe Walk updates, fixed `/settings/security` `if (true) return;` E2EE dead code, added `tools/check_api_contracts.py` (`47/47`), `ai-avatars-and-security` `/help` manual, and `AvatarWalletEventsSecurity.test.ts` (`35/35` suites, `165/165` tests green).
- [x] **Token Economy Bridge, Matchmaker Bounties Hub, Canonical `content_unlocks` & Merchant Promotions Unification (`v2.3.90`)** — Mounted `/api/economy` (`rates`, `swaps`, atomic `swaps/initiate`), `/api/content-unlocks`, `/api/share-unlock` + `/api/share-unlocks` (rewritten onto live `prisma.content_unlocks` instead of missing `share_unlocks` table), `/api/matchmaker/bounty/:slug` + `POST /api/bounties/:slug/suggest` (`match_assists` + block check), and `/api/promotions/:id/track` (`promotion_events`); fixed `/wallet` Bridge tab crash, `/deals` missing `deal.merchant` crash, `/merchant/promotions` non-array `.map()` crash + full CRUD, `/share-unlock` mock no-op, and rebuilt `/bounties` into a 2-tab hub (`Community Bounties` + `My Bounties`) with `wallet-and-bounties` `/help` manual (`34/34` suites, `151/151` tests green).
- [x] **Community Council API, Unified Council/Integrations/Photos Hubs, Scanner `404` Guard, Atomic Frontend Deploy & Root Tray (`v2.3.89`)** — Ported `/api/governance` (`proposals`, `vote`, SHA-256 Merkle `proof`, `appeals`) against live MySQL tables; added `isScannerProbePath()` (`404` for `.env`/k8s/SQL probes) and `MaintenanceService` transient-DB outage guard; consolidated `/integrations` (live status, authenticated OAuth URLs, Microsoft callback, provider disconnect, `Synced Contacts` tab), `/council` (3-tab proposals/audit/appeals + array guards + tooltips), and `/photos` + `/photos/reveals` (fixed `otherUser` self-name bug); added zero-downtime `ops/hetzner/scripts/deploy-frontend.sh` (`.standalone-live` atomic swap), root `tray.bat` + dynamic `VERSION` across all `.bat`/`.ps1`/`.py`/Rust scripts, and `/help` articles (`council-governance`, `connected-contacts`). Verified `33/33` suites (`143/143` tests) green.
- [ ] **OAuth Client Credentials for Contact Sync (Operator-Optional)** — `/integrations` now queries live provider status and cleanly disables unconfigured buttons (`Server OAuth keys pending`) instead of redirecting to `client_id=undefined`; supply `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`, `MICROSOFT_CLIENT_ID`/`MICROSOFT_CLIENT_SECRET`, or `FACEBOOK_APP_ID`/`FACEBOOK_CLIENT_SECRET` in Hetzner `fwber-backend-ts/.env` whenever address-book import should go live.
- [x] **Real `/api/health` DB + Centralized Version Check, Deploy Script Safety & Event/Manual Polish (v2.3.88)** — Implemented `GET /api/health` (`SELECT 1` + `app_version` from `src/lib/version.ts`, `503` on failure) fixing silent `200 []` catch-all fallthrough; removed dead duplicate `app.get('/.well-known/webfinger')` from `src/index.ts`; hardened `tools/check_rewrites.py` payload check + `deploy-backend-ts.sh` / `deploy-backend.yml` (removed destructive `git clean -fd` & `git stash --include-untracked`); polished `/events/[id]` (`AppHeader`, Sign-In/Not-Found card, dark-mode badges, Share link, RSVP/Invite tooltips); added `audio-rooms-guide` & `events-guide` to `/help`; aligned `fwber-geo` crate to `2.3.88`.
- [x] **Inbound Fediverse Discovery, Strict CSP, Prisma Pool 20 & oEmbed/Sentry Carve-Outs (v2.3.78–v2.3.87)** — Shipped `/.well-known/webfinger`, `/.well-known/nodeinfo`, and `/nodeinfo/2.1`; removed duplicate `frame-ancestors *` header masking strict CSP; raised Prisma pool `3 -> 20`; carved out `/api/oembed` (allowlisted to `fwber.online`) and `/api/sentry-tunnel` in nginx + Next rewrites; zeroed all frontend `exhaustive-deps` lint warnings.
- [x] **Sentry DSN Configuration (DONE v2.3.100)** — Robert's `sntryu_` auth token fetched the `javascript-nextjs` DSN from Sentry (org `na-rby`); `NEXT_PUBLIC_SENTRY_DSN` + `SENTRY_DSN` wired on Hetzner and baked/redeployed. Token itself not stored.
- [x] **TURN Server Provisioning for Strict-NAT Voice (DONE 2026-11-16: self-hosted coturn on Hetzner, turn:fwber.online:3478 + TURNS 5349, env wired + baked, allocation verified)** — `useWebRTC` reads `NEXT_PUBLIC_TURN_URL` / `NEXT_PUBLIC_TURN_USERNAME` / `NEXT_PUBLIC_TURN_CREDENTIAL` (`v2.3.71`); choose self-hosted `coturn` on Hetzner vs managed Cloudflare/Twilio TURN for restrictive carrier/corporate NATs.
- [x] **Honest Dashboard Stats, Friend/Profile Direct Messaging & Block Hardening (v2.3.62)** — Fixed fresh-account `"7 Chats"` (`chatrooms.count()`) & `"17% Compatibility"` fallbacks in `dashboard.ts`; merged accepted friends + `last_message` + `profile.photos` into `/matches/established` & `/messages/conversations`; wired `?user=` compose selection in `/messages` and direct **Message** CTA + action tooltips on `/profile/[id]` (removing duplicate profile header); fixed `blocks.ts` `prisma.matches.deleteMany` cleanup and enforced `403` block checks on `POST /api/messages` & `GET /api/messages/:id`; covered by `14/14` Jest tests.
- [x] **Executive Protocol Sync, Merge Reconciliation & Version Alignment (v2.3.61)** — Audited all `-X ours`/`-X theirs` merges across Protocols #277–#281, restored dropped changelog/TODO records, fixed `.gitignore` session/archive rules, wired `build.bat` Prisma generation + `fwber-geo` build target, and synced version `2.3.61` across all manifests.
- [x] **Friends search endpoint & reconciliation (v2.3.55 + `b13c4cf9a` / `c9ea14d6e`)** — Canonical bare-array `GET /api/friends/search` excluding self, bidirectional blocks, existing friends, and pending requests; covered by `tests/FriendsSearchBlocks.test.ts` (8/8 passing).
- [x] **Block/Report & Profile Friend/Block UI (`v2.3.57`–`v2.3.58` + `b13c4cf9a`)** — Explicit-tap Block/Report actions in `ProfileViewModal`, Blocked Users list + Unblock on Safety page (`/safety`) and `/settings/blocked`, and Add Friend / Friend state / Block actions on `app/profile/[id]` (no proactive popups per operator directive).
- [x] **Unguarded `.map()` crash sites swept (v2.3.59)** — Patched `NemesisFinder` (`clashing_traits`) and Privacy settings (`available_groups`); audited 269 `.map()` candidates across frontend.
- [x] **Image-URL migration verified clean on prod + dry-run journal guard (v2.3.60)** — Hetzner dry-run reported `canonicalized=0 nulled=0`; `migrate-image-urls.mjs` fixed so dry-runs never overwrite `image-url-migration-journal.json`.
- [x] **Footer version badge wired to centralized `VERSION` (v2.3.61)** — Fixed `app/layout.tsx` and `next.config.js` so `NEXT_PUBLIC_PROJECT_VERSION` / `NEXT_PUBLIC_FRONTEND_VERSION` read root `VERSION` first (resolving the `v2.1.4` stale footer display seen in Bobbi's Nov 6 QA).
- [x] **Direct messaging initiation from `app/profile/[id]` (Bobbi QA 2026-11-06 — closed in v2.3.62)** — Enabled friend + mutual-match direct messaging end-to-end: `/matches/established` includes accepted friends, `/messages?user=<id>` auto-selects/bootstraps conversations, and `app/profile/[id]` exposes a prominent `Message` button (with tooltip guidance when not yet matched/friends).
- [x] **Dashboard Network "Syncing" vs header badge "Connected" disagreement (Bobbi QA 2026-11-06 — closed v2.3.63, verified in code)** — Both `AppHeader` and `/dashboard` render the same `ConnectionStatusBadge` from `PresenceContext` (fed by `AuthenticatedRealtimeProvider` from `websocket.connectionStatus`); no second "Syncing" source remains. Verified 2026-11-13 by tracing `connectionStatus` through provider → context → badge.
- [x] **Audio Rooms live voice transport (signaling shipped v2.3.70; media needs live prod test)** — `POST /api/audio-rooms/:id/signal` now validates (`src/lib/audio-signaling.ts`), requires both users to be room participants, and relays `AudioRoomSignal` over Socket.io `user:{id}` rooms; `audio_signal` socket event mirrors the same contract; frontend `useWebRTC` receives on the shared Socket.io socket (Echo kept as legacy fallback). Covered by `tests/AudioSignaling.test.ts` (9 cases; suite total 23/23). Remaining: two-browser live voice check on prod after deploy — TURN beyond the public STUN server may be needed for strict NATs.
- [x] **Backend-only modules audit (v2.3.69 / updated v2.3.98)** — `cats` (seed-data demo for untouched `/rate-my-pussy`) remains intentionally dashboard-free; `hardware-tokens` was persisted onto MySQL `prisma.hardware_tokens` and wired to `/settings/hardware` in `v2.3.98`.
- [x] **Fresh-account seeded stats (Bobbi QA 2026-11-06 — closed in v2.3.62)** — Fixed `/dashboard/stats` so new accounts report `0` private conversations and `0%` compatibility until real matches/friends/messages exist.

## 🔧 Open Items (2026-11-04, v2.3.53 session)

### High Priority

- [x] **Dashboard UI Reorganization & High-Value Consolidation (v2.3.53)** — Redesigned into 10 high-value categories, wired all standalone hub routes, and added descriptive tooltips to 100% of FeatureTiles (131 total).
- [x] **System Tray Controller Inspection & Status Checker (v2.3.53)** — Verified tools/fwber-tray.ps1 and tools/fwber-tray.bat, created cross-platform monitor tools/fwber-tray-check.py.
- [x] **Script Housekeeping & Non-Destructive Archiving (v2.3.53)** — Moved duplicate migration tools into tools/legacy/ and enhanced build.bat / start.bat.

## 🔧 Open Items (2026-10-31, v2.3.48 session)

### High Priority

- [x] **Frontend local install never completes (closed v2.3.66, verified stale)** — Toolchain now present (`node_modules/.bin/tsc`, `next` binary) and `fwber-frontend` `tsc --noEmit` exits 0 locally (2026-11-13). The Oct/Nov install failures no longer reproduce; prod-only rule still means local servers stay off by choice, not by breakage.
- [x] **`/rate-my-pussy` route — Robert decision: LEAVE AS-IS (2026-11-01)** — real page, stays unlinked from dashboard. No rename/gate/removal.
- [x] **Solana dual-adapter migration (v2.3.54)** — `PhantomWalletAdapter` + `SolflareWalletAdapter` both missing from installed wallets 0.19.40. Migrate `SolanaProvider.tsx` imports.
- [x] **Duplicate-surface merges — resolved via cross-links, no deletions (v2.3.53, Robert-approved)** — burner <-> burner-links, journals -> journal (canonical), unlocks ledger -> hub. `/home` kept as back-link target.

- [x] **131/179 coverage + create-subpage analysis (v2.3.51)** — Appeals, Synced Contacts, Venue Dashboard tiles; all create-subpages verified reachable in-page (no action needed).- [x] **Dead-link purge + 128/179 coverage (v2.3.50)** — 10 dead tiles removed (full 118-href scan now clean); burner/journals pairs disambiguated by retitle; hardware, federation-settings, business-profile, group-matching tiles added. Final 20 unlinked all intentional and listed in CHANGELOG.- [x] **Dashboard coverage 102 -> 124 of 179 routes (v2.3.49)** — 22 tiles with tooltips; `/burner` restored after route-group miss; create/venue/dev/policy intentionally unlinked.

- [x] **Coverage finalized 131/179 by design (v2.3.52)** — final 17 each verified (content read + wiring grepped); 0 tiles justified, all exclusions reasoned. Tile-level consolidation exhausted.- [x] **`@sentry/replay` declared + optional-require (v2.3.54)** — dep added to `fwber-frontend/package.json`; `tsc` TS2307 closed (frontend tsc 0 errors).

- [x] **Duplicate pairs merged via cross-links, no deletions (v2.3.53)** — burner <-> burner-links, journals -> journal, unlocks ledger -> hub. rate-my-pussy left as-is per Robert.- [x] **Solana wallet-adapter drift — duplicate entry, closed by v2.3.54 item above** (imports moved to `-phantom`/`-solflare` packages).

### Medium Priority

- [x] **dnd-kit / laravel-echo type declarations (v2.3.54 / v2.3.61)** — Consolidated into canonical `fwber-frontend/types/third-party-shims.d.ts` and typed `(photo: any)` in `app/photos/page.tsx`.
- [x] **Duplicate journal surfaces — merged upstream (Protocol #277)** — `/journals` server-side redirects to canonical `/journal`; cross-links preserved non-destructively.
- [x] **`nodemon` dropped (v2.3.53)** — backend `dev` runs on `tsx watch`; removed dead `nodemon` dependency from `fwber-backend-ts/package.json`.
- [x] **Socket "Disconnected" header badge — fixed upstream (Protocol #277, `9daad0440`)** — `useSocketLogic`/`useWebSocket` surface reconnect state to header badge (verified Connected on both QA accounts in Nov 6 live test).
- [x] **Off-site backup replication (CLOSED 2026-11-16: laptop pull to M:\\fwber-backups via tools/backup-pull.ps1, nightly task fwber-backup-pull)** — still BLOCKED on Robert (needs Storage Box / S3 / DreamHost SSH key target).

## 🟢 Completed: Dev-Boot Fix + Dashboard Cleanup (v2.3.48, 2026-10-31)

- [x] **Backend `npm run dev` crash-loop fixed** — `nodemon src/index.ts` could not resolve ESM `.js` imports under Node 26; now `tsx watch src/index.ts` (tsx 4.23.15). Health 200 verified.
- [x] **Wallet login UI wiring fixed** — `fetchWalletNonce` destructured in login page + declared on `AuthContextType`; TS2304 gone.
- [x] **Dashboard cleanup** — 4 dead tiles removed (`/chat-rooms`, `/burner`, `/icebreakers`, `/travel-mode` have no routes); Privacy dup removed; `/recommendations` + `/spaces` retitled; every tile now shows an info marker.
- [x] **Truncated `csstype` types restored** — index.d.ts was cut at line 14,335 of 21,806; re-fetched from registry. `tsc` 8 -> 7 errors, zero in touched files.
- [x] **`tools/README.md` corrected** — inventory now matches `tools/`, `tools/scripts/`, `tools/migrations/`, `tools/archive/` reality.

## 🔧 Open Items (2026-10-18)

### High Priority

- [x] **Image URL migration (verified clean 2026-11-12, v2.3.60)** (currently intercepted at UI layer via `getAvatarUrl` + `OptimizedImage` dead-host check)
- [x] **436 unguarded `.map()` calls (closed v2.3.65, verified)** — Full-frontend audit: 651 `.map(` sites, 131 `Array.isArray` guards, zero remaining `?.x.map(` optional-chain crash patterns (the v2.3.59 sweep fixed the last two: `NemesisFinder`, Privacy groups). Remainder are literal/state arrays. Re-open only if a new API-response `.map()` ships unguarded.

### Medium Priority

- [ ] **Uploads directory empty on Hetzner**: No uploaded images survived previous deployments. User avatars/photos from old deployments are permanently lost — users must re-upload.
- [x] **Login 401 transient failures (stale duplicate — root-caused & fixed v2.3.39)** — Autonomous governance layer dropped valid logins at health ≤70; auth is now fail-open with typed 401s. See the 2026-10-22 entry below.
- [ ] **`bigint: Failed to load bindings`**: Non-critical (pure JS fallback works). Could rebuild native bindings for performance.

### Low Priority

- [ ] **`CHANGELOG.md.new`** (182 KB): Leftover draft at repo root — historical record, leave as-is per policy.
- [x] **border-gray-900 (v2.3.59)** - already resolved upstream (theme tokens 100% done); stale item closed.

### Scoped Out (User Directive 2026-10-18)

- ~~Dashboard consolidation (combine all pages into one)~~ — User: "dont need to consolidate all"

## 🟢 Recently Completed (2026-10-18)

- [x] **Theme token migration**: 4,863 replacements across 825 files — only `text-white` (intentional) remains
- [x] **Dashboard nav coverage**: 104/180 routes directly linked (up from 88); admin panel links gated by `is_moderator`
- [x] **Loading/error state coverage**: 180 routes now have `loading.tsx` + `error.tsx`
- [x] **Button `type="button"`**: 452 buttons fixed across 141 files
- [x] **Prisma `matching_options` fix**: Corrected to `chosen_option` in `NarrativeService`
- [x] **Tools cleanup**: Archived 19 stale scripts/configs to `tools/archive/`

## 🟢 Recently Completed: Muse Agent Review Integration (v2.3.43-44, 2026-10-26)

- [x] **Sentry Replay restored** — the "removed in v10" conclusion came from a partial node_modules tree; `@sentry/replay` exists, import path fixed, privacy masking on (Muse caught it).
- [x] **Next-16 fetch/cache audit** (39 sites): 0 authenticated server-component fetches; 1 public fetch missing cache policy fixed to `revalidate: 3600`.
- [x] **Wallet login design adopted** from review (nonce + dual-proof linking, no mandatory SMS 2FA).

## 🟢 Recently Completed: Local LLM Integration (v2.3.42, 2026-10-26)

- [x] **Shared on-box Ollama (`gemma-4-heretic`) wired into fwber** — all AI features (wingman, roasts, icebreakers, narrative reports) now work with ZERO cloud keys and survive cloud outages. `AI_PREFER_LOCAL=true` in production per the box's centralized-LLM policy.
- [x] E2E verified on Hetzner (direct + full fallback chain).

## 🟢 Recently Completed: Next.js 16 + React 19 Migration (v2.3.41, 2026-10-25)

- [x] **next 15→16.4.3, react 18→19.3.1** — last critical dependency cluster cleared. Validated on isolated server test checkout first: build green, 0 TS errors, 0 lint errors, smoke 200s on test port.
- [x] **Redundant next-auth layer removed** (duplicate of the real auth-context flow; its v4 peers rejected Next 16).
- [x] **Turbopack default**, `images.qualities` configured, malformed `favicon.ico` regenerated (Turbopack rejects it), edge runtime dropped from OG-image routes, dead Sentry replay config removed.
- [x] **6 latent bugs fixed**: missing `cn` import (guaranteed crash), duplicate JSX attr, unguarded `other_user`, 3 stale interfaces, untyped query/axios results.

## 🟢 Recently Completed: Security & Dependency Pass (v2.3.40, 2026-10-25)

- [x] **SSRF bypasses closed**: IPv4-mapped IPv6 smuggling, fail-open DNS, redirect-pivot connections; blocklist extended (CGNAT, tunnels); 18 tests incl. regressions.
- [x] **Auth rate limiting**: zero-dep sliding-window limiter on all auth routes (was: none); trust-proxy fix for real client IPs; live-verified 429s.
- [x] **Dependency audit**: backend 18 → **0 vulns** (nodemailer 10.2.1, sharp 0.35.5, ws et al.); frontend 155 → **112** (protobufjs 7.6.5 override; criticals 2 → 1).
- [x] **78/78 tests** passing locally and on the server.

## 🟢 Recently Completed: Login Reliability & Restore Proof (v2.3.39, 2026-10-22)

- [x] **Transient 401 root cause fixed**: decision engine delegates low-impact actions under degraded health (3+ dangling tasks = score ≤70 = every login rejected); executor audit-log failures killed successful logins; controller dressed every error as "Invalid credentials".
- [x] **AuthError typed errors**: 401 only for deliberate auth failures; infra → generic 500 + server log.
- [x] **failOpen auth**: login/register never gated by the autonomous governance layer.
- [x] **7 new regression tests** (13 passing across decision engine + executor suites).
- [x] **Restore drill PASSED**: latest backup restored into scratch DB, 134/134 tables row-count consistent with production.

## 🟢 Recently Completed: Ops Hardening (v2.3.38, 2026-10-22)

- [x] **Automated fwber backups**: nightly 03:30 → `/var/backups/fwber/` (DB dump + uploads + envs + nginx configs, 14-day retention). First archive verified.
- [x] **Disk reclamation**: 93% → 87% root filesystem (stale `/tmp` backup copies, Docker cache, 2.4GB Next.js build cache).
- [x] **Disk watchdog**: hourly cron — warns ≥90%, auto-clears rebuildable build cache ≥95%.
- [x] **fwber.online retired permanently** (user decision 2026-10-22) — `fwber.online` is the only domain.

## 🟢 Recently Completed: Image Resilience & Cleanup (v2.3.37, 2026-10-22)

- [x] **Missing-upload placeholder**: backend serves neutral gray PNG (HTTP 200) for any missing `/uploads/` image — kills the `_next/image` 500 class permanently.
- [x] **Image-URL migration tool**: `fwber-backend-ts/scripts/migrate-image-urls.mjs` — canonicalizes legacy upload hosts (`fwber.online`/`fwber.site`/`api.*` spellings) → `api.fwber.online/uploads/`, journals every change, dry-run by default.
- [x] **Avatar dead-file cleanup**: avatar URLs pointing at missing files → NULL → DiceBear deterministic avatars (journaled).
- [x] **DEAD_HOSTS regex broadened**: all retired domain spellings intercepted; live `fwber.online` excluded.
- [x] **Theme tokens 100% done**: last `border-gray-900` → `border-foreground`.
- [x] **Root script cleanup**: reusable audit tools tracked in `tools/`, one-time migration/fix scripts tracked in `tools/migrations/` (all retained).

## 🟢 Recently Completed: Phase 9 - Social Velocity & Federation (v2.2.5)

- [x] **WebFinger Discovery**: Implement real handle-to-URI resolution in `FederationService`.
- [x] **ActivityPub Inbound**: Implement `handleCreate` to ingest remote posts.
- [x] **Federated Search**: Update Search UI/API to perform live remote lookups.
- [x] **Activity Center**: Polish unified feed for Likes, Boosts, and Posts.
- [x] **Federated Interactions**: Wire Like/Boost/Reply buttons to ActivityPub outbound triggers.
- [x] **Enhanced Actor Profiles**: Expose real profile data via the ActivityPub actor endpoint.
- [x] **Outbound Follow/Unfollow**: Complete the ActivityPub follow/unfollow handshake.
- [x] **Federated Mentions**: Notify users on remote @mentions.
- [x] **Following Feed**: Personalized feed filtered by outbound follow relationships.
- [x] **Outbox Persistence**: Track all delivered outbound activities.
- [x] **Federated Profiles**: Broadcast ActivityPub Update on profile changes.
- [x] **Inbound Reply Loop**: Auto-store remote replies as local artifact comments.
- [x] **Infrastructure Roadmap**: Finalize production Email setup guide.
- [x] **Activity Lifecycle**: Implement Delete/Undo/Update handlers for full sync.
- [x] **Outbound Undo**: Implement Unlike/Unboost ActivityPub triggers.
- [x] **Profile Handles**: Display federated IDs on public profile pages.
- [x] **Peer Discovery**: Auto-track and manage remote federation servers.

## 🟢 Recently Completed: Phase 8 - Intelligent Match Refinement (v2.1.9)

- [x] **Narrative Compatibility**: AI subagent explains match reasons based on question data.
- [x] **Proximity Unification**: Merged real-time proximity history with matching scores (80/20).
- [x] **Expansion**: Scaled value questions to 100+ (108 total) including Cyber-Noir ethics.
- [x] **UI Wiring**: Integrated narrative reports into MatchInsights and Profile pages.
- [x] **Bug Fix**: Resolved 500 error on federation actor detail endpoint.

## 🟢 Recently Completed: OkCupid Matching Engine (v2.1.5)

- [x] **Geometric-Mean Heuristic**: Implemented mutual-satisfaction matching logic.
- [x] **Value-Based Questions**: Launched `/settings/matching` and seeded Cyber-Noir questions.
- [x] **Discovery Integration**: Injected compatibility scores into the recommendation feed.
- [x] **Site Stability**: Verified full regression suite and resolved frontend build regressions.

## 🟢 Completed: v2.1.6-v2.1.7 Repository Reconciliation

- [x] **Branch Merge**: Forward-merged feat/okcupid-matching-engine and feat/federation-hardening into main.
- [x] **Prisma Regeneration**: Resolved 60 TS errors from new models not in generated client.
- [x] **Frontend Fixup**: Resolved 20 TS errors from merge artifacts (duplicate axios, missing imports, type mismatches).
- [x] **Production DB Sync**: Created 6 new tables (autonomous_actions, autonomous_settings, matching_questions, matching_options, user_matching_answers, user_integrations).
- [x] **Matching Questions Seeded**: 10 OkCupid-style questions live in production.
- [x] **start.bat Updated**: Monorepo-aware dev launcher (backend :4000, frontend :3000).

## 🟢 Recently Completed: Phase 10 - Aura Chat Finalization (v2.3.17)

- [x] **Aura Match Mode**: Toggle discovery based on emotional identity in the matches list.
- [x] **Avatar Real-time Sync**: Wire `EmotionalIdentityService` rendering flow to `EvolvingAvatar` on match cards.
- [x] **Aura-Matched Chat Endpoint**: Expose `/api/chat/aura` to initiate socket-driven atmospheric matches.
- [x] **End-to-End Tests**: Implement `AuraE2E.test.ts` to simulate emotional matching swaps and response handling.
- [x] **Vercel Config**: Add Cache-Control headers to invalidate stale front-end assets on push.

## 🟢 Recently Completed: Phase 10 - Dynamic Identity & Proximity Forum (v2.3.9)

- [x] **Quest Verification**: Use ZK-proofs or NFC tags to verify quest completion tasks.
- [x] **Group Aura**: Aggregate emotions of group chat participants to determine group-wide mood and theme.
- [ ] **Photo Migration**: 157 photos in DB but files missing from uploads directory — need backup restore. *Mitigations shipped in v2.3.37: backend serves a placeholder PNG for any missing `/uploads/` image (no more optimizer 500s), avatar URLs to missing files cleared to NULL (DiceBear fallback), and all nulled references journaled in `fwber-backend-ts/image-url-migration-journal.json` for easy re-pointing after restore. `fwber-backend-ts/scripts/migrate-image-urls.mjs` re-checks existence on demand.*
- [x] ~~**Next.js 15 → 16 major migration**~~ — DONE (2026-10-25, v2.3.41).
- [x] **Wallet login backend (Muse design — DONE v2.3.47, see hardening entry below)** — Server-issued single-use nonces + ed25519 verify shipped and prod-proven (replay → 401). Verified again 2026-11-13: `GET /api/auth/wallet-nonce` live on prod (32-char nonce, 600s TTL), `WalletLogin.test.ts` 15/15. Stale duplicate closed.
- [x] **"Verified" standard (Muse process) (DONE 2026-12-06)**: All three components shipped — rollback tags (pre-deploy-*), error/log watch (routine in loop iterations), and interactive prod checklist (`tools/prod_checklist.py`, 10/10 PASS on production). Original task text: future deploys = preserved rollback artifact + interactive prod checklist (login, map, matching, messages, upload, image optimizer) + error/log watch — not just test-port smoke. Framework upgrades and auth-layer changes ship as SEPARATE deploys. **Progress 2026-11-13:** rollback half DONE — server-local `rollback/pre-deploy-*` tags before every reset (first: `rollback/pre-deploy-20261113-c725168`; procedure in DEPLOY.md) + error/log watch is routine in loop iterations. Remaining: the interactive authed prod checklist (needs a reliable logged-in browser session; shared-Edge automation caveat).
- [x] ~~**RATIFY (Robert): runner-volume auto-prune**~~ — **RATIFIED 2026-10-26 ("enable it")**. Cron runs `AUTO_PRUNE_RUNNER_VOLUMES=1`; `runner-*-cache-*` volumes auto-prune at ≥95% (in-use volumes refused by `docker volume rm`). Tradeoff accepted: occasional full CI rebuilds vs disk-full crashes.
- [ ] **Rebuild-churn watch (commitment to Muse)**: if HyperNexus CI shows rebuild impact from pruned runner caches (job duration deltas vs baseline), report MEASURED numbers with timestamps (`/var/log/disk-watchdog.log` + docker events for correlation) — never impressions.
- [x] **Disk growth / `/tmp` sweep (done 2026-11-16, Robert-approved)**: swept `/tmp` entries older than 7 days (149 entries) — `/tmp` 6.2G → **2.0G**, root avail 12G → 13G (84%). **Kept** (recent, other projects' staged backups from Nov 13 — named, not deleted): `ercm-bak-064b` (985M), `contentplanner-api-backup-*` (329M), `ercm-backup-*` (324M), `legacyleads-*-backup-*`, `foreclosure-backup-*`, `leadcaller-backup-*`, `deploy-v3*.tar.gz` — Robert: say the word if those go too. Growth sources unchanged: `/opt` 16G, `/var/www` 8.3G. Watchdog mitigation active (last WARNING 2026-11-12).
- [x] **Dead cloud AI credentials (DONE 2026-12-05)**: Cleared dead NVIDIA and OpenAI keys from production `.env` (backup saved). `AI_PREFER_LOCAL=true` remains active. Ollama serving all AI features.
- [x] **Tooltip hover-out + tap quirks (stale duplicate — fixed v2.3.47)** — Root cause was popper offset trapping upward exits; `disableHoverableContent` at Root fixed it, verified live. Tap behavior was a desktop-viewport artifact. See DONE entry below.
- [x] ~~**React-19-native majors (Muse-reviewed plan)**~~ DONE (2026-10-26, v2.3.45 + v2.3.46): `@radix-ui/react-tooltip` 1.0.7→1.4.1 (deployed v2.3.45) and `react-leaflet` 4.2.1→5.0.0 (deployed v2.3.46, zero source changes needed — components were already v5-shaped). Evidence: `docs/branches/radix-tooltip-1.2-evidence.md` + `docs/branches/react-leaflet-5-evidence.md` (6/6 runtime battery incl. marker VISIBILITY + StrictMode-remount clean; live-prod proof: `/events/[id]` Live Map at 398px, 8/8 tiles, marker visible). **`fwber-frontend/.npmrc` DELETED — `legacy-peer-deps` retired; strict `npm install` measured exit 0 on the live box during deploy.** The React-19 peer migration is complete.
- [x] ~~**Tooltip hover-out/tap quirks ticket**~~ DONE (2026-10-26, v2.3.47): root cause = popper renders ~28px ABOVE the trigger, so a cursor exiting upward entered Radix's hoverable content. Fix: `disableHoverableContent` at Root (Radix 1.4.x moved the prop from Content to Root). Verified live: upward-out (old trap path) closes. Tap quirk = desktop-viewport CDP artifact (tooltips open on focus; taps focus on real devices) — no product change needed.
- [x] **Socket "Disconnected" header badge (closed v2.3.80 — unified source + live audit):** Root cause class was divergent state sources; header and dashboard now share the single `ConnectionStatusBadge` fed by `AuthenticatedRealtimeProvider → useSocketLogic` singleton socket (v2.3.63), with explicit `Reconnecting... (n)` recovery state. 2026-11-13 live audit: backend socket lifecycle inspected (connect/disconnect/reconnect setter fan-out correct), API auth verified end-to-end (QA user 197), and a prod browser login attempt was aborted by the *shared-Edge automation session itself* (server log shows the client-aborted POST) — not reproducible as a product defect. Reopen only with a logged-in screenshot showing persistent Disconnected while API/socket health is green.
- [x] **UI polish (visual pass 2026-10-26 — fully closed v2.3.76 + v2.3.77):** header crowding fixed (v2.3.76); discover/recommendations AI-compat bars added + normalized so fill always matches the % badge (v2.3.77); transient "Disconnected" badge addressed by the unified ConnectionStatusBadge with Reconnecting state (v2.3.63).
- [x] ~~**Wallet login hardening (Muse review flag)**~~ DONE (2026-10-26, v2.3.47): server-issued single-use nonces (16-byte hex, SHA-256 at rest, 10-min TTL, atomic deleteMany consumption) + required `Nonce:` line in the signed message + `users.wallet_address` UNIQUE KEY (duplicates scanned first: zero). E2E on prod: replay → 401 "Nonce invalid, expired, or already used". 15 wallet tests.
- [x] **Off-site backup replication — NEEDS ROBERT'S TARGET/CREDENTIAL (blocked):** checked 2026-10-26: the Hetzner box has NO SSH keypair or host alias for DreamHost (only authorized_keys/known_hosts present) — the "DreamHost SSH as interim, no new credentials" assumption is FALSE for the Hetzner→DreamHost path. Muse also flags an Oct 25 DreamHost password-expiry email affecting some users. Options: (a) provide DreamHost creds so I can install a key, (b) point me at a Storage Box/S3 target, or (c) a second host.
  **Muse's required evidence package (if review is directed)**: tooltip interaction results (hover, focus, keyboard, mobile tap, `asChild` ref behavior — not just build pass); clean `npm ci` log showing what `legacy-peer-deps` was hiding; `.npmrc` status after the tooltip bump (target: flag gone); rollback target commit; prod smoke results with ACTUAL outcomes; no secrets/PM2 env anywhere. **Branch builds are mine; DEPLOY is Robert's to authorize.**
- [x] **Sentry Session Replay (v2.3.54)**: re-added via `@sentry/replay` — was removed with SDK v10 (integration no longer exists) — re-add if Sentry ships a supported replacement.
- [x] **react-hooks/exhaustive-deps (closed v2.3.75)** — All 9 live warnings fixed with behavior-preserving `useCallback` wrapping (federation peers, synced contacts, quests, photos hook, onboarding auto-save chain) or correct dep additions (`ProtectedRoute` ban state, profile-view `user`, proximity `useMemo`). One intentional exception: `NFCProfileExchange` keeps render-scoped `processNfcData` with a documented eslint-disable (guarded by `lastScan` clearing). ESLint exhaustive-deps scan now reports **zero** warnings; frontend `tsc` 0.
- [x] **Wallet login backend (stale duplicate — route exists)** — `POST /api/auth/login-wallet` + `GET /api/auth/wallet-nonce` are mounted in `routes/auth.ts` via `AuthController`; verified live on prod 2026-11-13. See v2.3.47 hardening entry.
- [x] **Off-site backup replication**: `/var/backups/fwber/` is on the same disk as production — sync nightly to object storage or another box. Needs a target credential (Storage Box / S3 / second host). DreamHost SSH exists as an interim option.
- [x] ~~**Backup restore drill**~~ — DONE (2026-10-22): `/usr/local/bin/fwber-restore-drill.sh`, monthly cron, first run PASSED (134/134 tables consistent).
- [x] ~~**Transient login 401s**~~ — ROOT-CAUSED & FIXED (2026-10-22, v2.3.39): autonomous governance layer was delegating/dropping valid logins when system health score ≤70; also audit-ledger write failures killed successful logins. Auth now fail-open + typed 401s. See CHANGELOG 2.3.39.
- [x] ~~**fwber.online domain renewal**~~ — RESOLVED (2026-10-22): user retired the domain permanently; `fwber.online` is canonical. Stale nginx `api.fwber.online` server block is harmless (DNS dead) but can be deleted whenever nginx is next touched.
- [x] **Stripe Live Keys (DONE v2.3.100)**: live secret validated (charges/payouts enabled), webhook endpoint registered (`checkout.session.completed`), signing secret + publishable key wired on Hetzner. Raw-body verification bug fixed en route. Webhook dispatch fixed in v2.3.116 (premium grants tier, boosts activate; only generic token checkouts keep the flat 100 credit — that amount is Robert's call before real traffic).
- [x] **Email DNS (DONE 2026-12-05)**: MX + SPF + DKIM all verified and resolving. Resend API key configured. Test email delivered. Password reset returns 200 (fixed missing `token_valid_after` DB column). DMARC optional (not blocking).

## 🟢 Recently Completed: Phase 11 - 10,000x Shiny UI (v2.3.8)

- [x] **Glassmorphism Design System**: Complete globals.css rewrite with glass, glow, shimmer utilities.
- [x] **Animated Particles**: Canvas particle system with mouse tracking on all pages.
- [x] **PremiumEffects Components**: AmbientGlow, ShimmerBorder, GlowingDot, PremiumBadge, GradientIcon.
- [x] **3D Landing Hero**: Floating geometric shapes, shooting stars, framer-motion staggered reveals.
- [x] **Dashboard Overhaul**: Glass metric cards, gradient icons, shimmer loading states.
- [x] **UI Components Upgrade**: Card, Button, Badge, Dialog, Input, Skeleton — all glass/premium versions.
- [x] **Logo Reconstruction**: 5-layer 3D logo with outer glow, depth stroke, animated gradient, reflection.
- [x] **Custom Scrollbar**: Thin purple-tinted scrollbar across all pages.
- [x] **Port Migration**: Backend 4002→4003; removed crash-looping systemd service.
- [x] **Quest System**: Created quests table, seeded 5 demo quests, fixed 500 error.

## 🟢 Recently Completed: Phase 10 - Dynamic Identity & Proximity Forum (v2.3.7)

- [x] **Atmospheric Messaging**: Dynamic chat themes based on participant vibes.
- [x] **Conversation Vibe Heuristic**: Backend logic for combined mood detection.

## 🟢 Recently Completed: Phase 10 - Dynamic Identity & Proximity Forum (v2.3.6)

- [x] **Aura-Matched Chat**: Suggested partners based on current emotional headspace.
- [x] **Vibe Compatibility**: Heuristic to compute emotional affinity between users.

## 🟢 Recently Completed: Phase 10 - Dynamic Identity & Proximity Forum (v2.3.5)

- [x] **Community Quests**: Autonomous challenge generation based on neighborhood mood.
- [x] **Quest UI**: Integrated QuestBoard into the user dashboard for live tracking.
- [x] **Quest Rewards**: Automated token distribution upon quest completion.

## 🟢 Recently Completed: Phase 10 - Dynamic Identity & Proximity Forum (v2.3.4)

- [x] **Keyword Targeting**: Added granular matching between offers and sentiment keywords.
- [x] **Vibe ROI Tracking**: Metrics to measure conversion lift from autonomous nudges.
- [x] **Broadcast Attribution**: Link redemptions back to AI-triggered broadcasts.

## 🟢 Recently Completed: Phase 10 - Dynamic Identity & Proximity Forum (v2.3.3)

- [x] **Autonomous Nudging**: Background task to trigger deals based on neighborhood mood.
- [x] **Vibe Intelligence UI**: Dashboard for merchants to track sentiment trends.
- [x] **Historical Vibe API**: Backend support for sentiment logging and retrieval.

## 🟢 Recently Completed: Phase 10 - Dynamic Identity & Proximity Forum (v2.3.2)

- [x] **Aura Discovery**: Displayed user emotions in conversation list and proximity cards.
- [x] **Auto-Refresh**: Background sentiment updates for active users via heartbeat.

## 🟢 Recently Completed: Phase 10 - Dynamic Identity & Proximity Forum (v2.3.1)

- [x] **Threaded Comments**: Backend & Frontend support for nested replies in Local Pulse.
- [x] **AI Merchant Vibe**: Integrated SentimentAnalysisService into merchant APIs.
- [x] **Promotion Affinity**: Logic to match offers with neighborhood sentiment.

## 🟢 Recently Completed: Phase 10 - Dynamic Identity & Proximity Forum (v2.3.0)

- [x] **Sentiment Engine**: Service to analyze user emotion from posts/messages.
- [x] **Emotional Avatars**: Inject `current_emotion` into AI avatar generation prompts.
- [x] **Aura UI**: Expanded `EvolvingAvatar` with Excited, Thoughtful, Cynical styles.
- [x] **Pulse Topics**: Categorized topics (News, Help, Meetups) for neighborhood aid.
- [x] **Admin Federation UI**: Peer management and domain blocking tools.

## 🟢 Recently Completed: Phase 9 - Social Velocity & Federation (v2.2.9)

- [x] **ActivityPub Interop**: Bi-directional social actions and retractions.
- [x] **Hardened Security**: DNS-level SSRF protection and frontend XSS sanitization.
- [x] **AI Wingman Orchestration**: Proactive conversation analysis and social nudging.

## 🔴 Upcoming: Phase 9 - Finalization

- [ ] **ActivityPub Federation**: Inbound WebFinger discovery shipped (v2.3.78) + contract/interop suites green (broadcast, HTTP signatures, inbox, actor/outbox, discovery). Remaining: live-node interop test against a real Mastodon/Pleroma instance (external infra).
- [x] **Email Infrastructure**: Configure Resend DNS records (MX, SPF, DKIM, DMARC) for email delivery.
- [ ] **AI Provider Keys**: Configure OpenRouter/OpenAI API keys for Wingman AI features.
- [x] **Stripe Live Keys**: Switch from test to live Stripe keys for production payments.

[... Historical TODOs moved to ARCHIVE ...]

- Messaging stays match-gated by design (2026-11-08, v2.3.57 session) - not a defect. Do not resurface as FAIL; compose UI appears only in matched conversations.

- [x] **Blocked-users list + unblock UI (v2.3.58)** - Safety page Blocked Users card wired to GET /api/blocks; Unblock per row. Block creation already in ProfileViewModal (v2.3.57, explicit-tap only).

## 2026-12-09 — Backend/frontend gap sweep (verified)

Ran a full "backend features missing UI wiring" sweep (Section 3.1 of the directive). Result after five rounds of
verification: **the platform is essentially complete.** 90 backend API prefixes vs 81 frontend call segments; the
handful of apparent orphans resolved on inspection to aliases, dual api helpers, or legitimate non-frontend callers.

Verified non-gaps (do not "fix"):
- `/api/video-calls` — deliberate alias for `videoRoutes` ("alias for frontend compatibility", index.ts:271)
- `/api/relationship-tiers` — alias of `matchesRoutes` (index.ts:247)
- `/api/payments/webhook` — called by Stripe, correctly absent from the frontend

One genuine redundancy: `POST /api/payments/create-checkout-session` (fwber-backend-ts/src/routes/payments.ts) has no
caller anywhere in the repo. Premium card checkout actually flows through `POST /api/premium/initiate`, which calls
`stripe.checkout.sessions.create` and returns `checkoutUrl` (premium.ts:106-131) — verified end-to-end from
`PremiumUpgradeModal` -> `useInitiatePurchase`. So this endpoint is a second, superseded Stripe checkout implementation.

DECISION: deliberately NOT deleted. Intended to remove it as dead code, but the evidence is inconclusive —
`/var/log/nginx/access.log` shows ZERO hits for `/api/premium/*` despite premium being a live feature, which means
fwber API traffic is not captured in that log (the api vhost sets `access_log off`). We therefore cannot prove the
endpoint is unused in production, and removing a live payment endpoint on a false "0 hits" signal is unacceptable.
If Robert wants it gone: confirm no external client calls it, or enable API access logging and observe for a week.

## 2026-12-09 — Audit finding: mutation catch-all returns fake success (P1)

**Location:** `fwber-backend-ts/src/index.ts` ~line 335, the `app.use("/api", ...)` catch-all.

**Behaviour (verified live):**
| request | response |
|---|---|
| `POST /api/definitely-not-a-real-endpoint` body `{"amount":100}` | `200 {"success":true}` |
| `DELETE /api/another/fake/thing` | `200 {"success":true}` |
| `GET /api/thisdoesnotexist` | `200 []` |
| `GET /api/.env` (scanner probe) | `404 {"error":"Not found"}` (correct) |

**The design is deliberate** — the code comment says defaults are returned "for benign unmounted feature stubs so
experimental UI widgets do not crash", and the scanner-probe branch correctly 404s. Returning `[]` for unknown GETs
is defensible (read-only, empty result).

**But the mutation branch is a data-integrity hazard.** Any POST/PUT/PATCH/DELETE to a typo'd or removed endpoint
returns `{"success":true}` with HTTP 200. A client that calls a wrong path for a refund, subscription cancel,
delete-account, redeem, or token transfer will show "Success!" to the user while nothing occurred — a silent write
failure with no signal anywhere in logs, metrics, or monitoring (it is indistinguishable from a real 200).

This is also why static orphaned-endpoint analysis of this repo is unreliable: a mistyped call looks like it works.

**Recommended fix (minimal, preserves the stated goal):** keep `[]` for unknown GETs, but return `404` with a clear
error body for unknown *mutations*. A widget that renders empty data still works; a widget that silently fakes a
successful write is the thing that actually breaks users. If some experimental UI genuinely depends on the fake
mutation success, mount those stubs explicitly instead of defaulting every unknown write to success.
