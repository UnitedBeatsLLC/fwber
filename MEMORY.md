# MEMORY.md — fwber Internal Architectural Observations

## Current Version: 2.3.166 (production, Dec 29, 2026)

**Last Updated:** 2026-12-29 (documentation rewrite)

### Corrections to older observations below (Dec 29, 2026)

The dated observations are kept as written; three of their claims are
superseded and are corrected here so nobody builds on them:

- **Domains:** it was **fwber.me** that was retired as the primary domain
  on 2026-10-22 (it now 301-redirects); `fwber.online` is and remains the
  canonical domain. Any line below saying "fwber.online retired" has the
  two domains swapped. Current subdomain state: `api.fwber.online`
  load-bearing; `ws.fwber.online` idle (sockets use the apex);
  `geo.fwber.online` NXDOMAIN (the geo service runs on-box but has no
  product callers).
- **Sentry:** the v2.3.88 observation ("DSN currently unset, Sentry
  intentionally dark") is stale — the DSN was wired on the box in
  v2.3.100.
- **Stack:** FWBer is all-TypeScript. References below to the PHP backend
  are historical (deleted April 2026).

### State since the last observation (Dec 2026, summary)

Ages/DOB hard gate live (v2.3.147–154, deletion exempt) · parity/mode
system deleted (v2.3.150) · avatar job spine live (v2.3.151), Phase 1
built on main but undeployed (SQL 0002 unapplied, metering dormant,
moderation driver still `mock`) · landing Variant A sole canon
(v2.3.155) · two-account validation + fix trains (v2.3.156–157) ·
self-deletion fixed for group creators (v2.3.163) · multi-party Stage 1
live (v2.3.164) · footer + warranty live (v2.3.165) · cleanup +
documentation rewrite (v2.3.166). Detail: `PROJECT_STATUS.md`,
`CHANGELOG.md`, `HANDOFF.md`.

### Observations (2026-12-10 session, v2.3.141–144)

- **CSP nonce root cause was static prerender**: Next extracts the nonce from the incoming CSP *request* header during SSR only. `export const dynamic = 'force-dynamic'` on `app/layout.tsx` is mandatory while nonce CSP is on; PPR/static generation will silently drop every nonce. `middleware.ts` → `proxy.ts` on Next 16. `next-themes` needs `nonce` on `ThemeProvider` or it emits an unnonced FOUC script.
- **`script[nonce]` oracle**: browsers clear `getAttribute('nonce')` after load. Count `document.querySelectorAll('script[nonce]').length` (prod measured 27).
- **Muse.ai side chats do not open on click**: `[data-testid="hatch-thread-row"]` is a Radix `context-menu-trigger` — left-click opens Unpin/Rename/Archive. **`row.focus()` + keydown `Enter`** fires the row `onClick` and navigates. Thread id is fiber `actionAnalyticsMetadata.thread_id`, not the transient tab URL.
- **Public pages must not mount `AppHeader` chrome signed-out**: the chip/Log out gates (v2.3.139) are not enough — ProfileSearch, accountLinks, NotificationBell and the sidebar render unconditionally. Use `components/PublicAwareHeader.tsx` (public strip until `!isLoading && isAuthenticated`, then `AppHeader`) on any public marketing/support surface. Live on `/rate-my-pussy`, `/help`, `/contact` since v2.3.145.

### Observations (2026-11-15 session, v2.3.98)

- **Auto-Minted Referral Codes & `reward_rules` Parity (`/api/referrals/summary`)**: `ReferralModal.tsx` and `/referrals` both call `GET /api/referrals/summary` immediately on mount; lazily minting and persisting a unique uppercase `referral_code` inside `ensureUserReferralCode()` and returning `reward_rules` alongside real Level-1/Level-2 `prisma.users` counts ensures fresh accounts never see an empty invite link or crash `ReferralModal`.
- **`api.get()` Unwrapping Contract (`fwber-frontend/lib/api/client.ts`)**: Unlike Axios (`res.data`), `fwber-frontend/lib/api/client.ts` `api.get<T>()` returns the parsed JSON body directly (`T`, not `{ data: T }`). Any page migrated from Axios or raw `fetch` (such as `/settings/hardware`) must read `res.token` rather than `res.data.token`.
- **Zero Residual `if (true)` / `if (false)` Codemod Locks**: Earlier automated `window.confirm()` codemod sweeps left `if (true) { return }` / `if (true) { ... }` remnants in `/settings/security` (fixed in `v2.3.91`), `/journal` (fixed in `v2.3.98`), and `/settings/hardware` (fixed in `v2.3.98`). Repo-wide `git grep` confirms `0` `if (true|false)` remnants remain anywhere in `fwber-frontend` or `fwber-backend-ts/src`.

### Observations (2026-11-15 session, v2.3.95)

- **Role-Scoped B2B Venue JWTs (`/api/venue/*` vs `/api/venues/*`)**: Venue Partner Portal accounts live in `prisma.venues` (authenticated via `venue_token` in `localStorage`), completely separate from member accounts in `prisma.users`. Signing venue session JWTs with `{ venueId, role: 'venue' }` and enforcing `decoded.role === 'venue'` in `authenticateVenue` prevents standard member JWTs from impersonating venue IDs without requiring a secondary secret or schema migration.
- **Daily Token Streak vs Venue Check-In Route Separation**: `GET /api/user/checkin` returns `{ checked_in: false, streak: 0 }` for daily token rewards; calling it from `lib/api/venues.ts` `getCurrentCheckin()` caused `/venues` to render a false `"Checked in at: [blank]"` banner because `{ checked_in: false }` is a truthy JS object. Serving active venue check-ins from `GET /api/venues/current-checkin` (`{ checkin: VenueCheckin | null }`) cleanly decouples the two subsystems.
- **Burner Bridge Ephemeral Chatroom Provisioning**: Both `POST /api/burner-links/:token/join` and `POST /api/burner-links/:token/scan` now idempotently create a `private` 24-hour `chatrooms` row + 2 `chatroom_members` rows (`admin` + `member`) on first claim and persist `chatroom_id` on `burner_links`, ensuring scanner redirects (`/chatrooms/${chatroom_id}`) and creator QR polling (`GET /api/burner-links/:token/status`) converge on the exact same private room.
- **Merchant POS Voucher Lifecycle (`inventory_redemptions`)**: `POST /api/marketplace/purchase/:itemId` must write an `inventory_redemptions` row (`redemption_code: "FWB-..."`, `status: 'pending'`) inside the purchase flow so `POST /api/merchant-portal/inventory/redeem` can look up `findFirst({ where: { redemption_code } })` (never `BigInt(code)`!), verify `item.merchant.user_id === req.user.id`, and atomically transition `'pending' -> 'redeemed'` (`409` on replay).

### Observations (2026-11-15 session, v2.3.94)

- **WebRTC `offer` + `onicecandidate` Render-Batch Race**: `pc.setLocalDescription(offer)` triggers `pc.onicecandidate` 3-10ms later. Any React component that reads only `videoSignals[videoSignals.length - 1]` will miss the `offer` whenever an ICE `candidate` arrives before `<VideoCallModal isIncoming={true} />` finishes mounting/opening. Stamping a monotonic `_seq` counter on every pushed signal in `use-socket-logic.ts` and draining signals strictly via `processedSeqRef` (`lastSeenCallSeqRef` in `MessagesPage`) guarantees zero dropped offers or candidates even across buffer ring shifts (`>100`).
- **Kept-Mounted Dialog State Reset (`VideoCallModal`)**: `MessagesPage` renders `<VideoCallModal isOpen={isVideoCallOpen} />` whenever `selectedConversation?.other_user` is truthy. Modal components kept mounted across open/close cycles must explicitly release media tracks, reset `RTCPeerConnection` refs, and return status to `'idle'` on `isOpen: true -> false`, and suppress echoing `'bye'` (`notifyPeer: false`) when closing in response to a remote `'bye'`/`'rejected'` signal.
- **GitHub Actions `.standalone-live` Parity**: PM2 `fwber-frontend` on Hetzner runs `.standalone-live/fwber-frontend/server.js`, NOT `.next/standalone/fwber-frontend/server.js`. Any CI/CD frontend deploy workflow (`.github/workflows/deploy-frontend.yml`) must delegate to `ops/hetzner/scripts/deploy-frontend.sh` rather than SCP-copying into `.next/standalone`.
- **Offline Sandbox Determinism in Jest**: Express ephemeral test servers (`app.listen(0, '127.0.0.1')`) must bind IPv4 `127.0.0.1` rather than `localhost` (which resolves to `::1` in dual-stack Windows sandboxes), and outbound federation tests must mock `src/lib/ssrf.ts` so `dns.resolve4()` never attempts live external DNS queries in air-gapped runners.

### Observations (2026-11-15 session, v2.3.93)

- **Domain-Separated Pre-2FA Challenge JWTs (`fwber-2fa-challenge-v1`)**: Never sign temporary 2FA login challenge tokens with the raw `JWT_SECRET` used by `authenticate` / `socket.ts` — otherwise a caller could pass the pre-2FA token as `Authorization: Bearer` to bypass the second factor. Signing `two_factor_token` with `HMAC-SHA256(JWT_SECRET, 'fwber-2fa-challenge-v1')` + `purpose: '2fa_challenge'` + a single-use `jti` replay set (`consumedTwoFactorJtis`) guarantees cryptographic domain separation without requiring a new `.env` variable.
- **`autonomous_settings.value` Width (`@db.VarChar(255)`)**: `prisma.autonomous_settings.value` is `VARCHAR(255)` in MySQL. Never serialize whole JSON config blobs (like a 25-key feature-flag map) into a single `autonomous_settings` row or MySQL will truncate/reject it; instead store one compact key per flag (`ff:<flag>` = `'true' | 'false'`, `ff_driver:moderation` = `'aws' | 'google' | 'mock'`).
- **Next.js 16 `useSearchParams()` Suspense Requirement**: Any App Router client page reading `?tab=` via `useSearchParams()` (`app/admin/system/page.tsx`) must wrap the inner component in `<Suspense>` so `next build` static generation succeeds cleanly.
- **Zero Remaining Unmatched Active Frontend API Calls**: Across all 553 frontend API call sites in `fwber-frontend` and 671 backend/Next handlers across 91 Express prefixes, `0` unmatched active calls remain (`112/112` enforced in `tools/check_api_contracts.py`; `/rate-my-pussy` `/api/cats` left untouched per Robert's standing rule).

### Observations (2026-11-15 session, v2.3.92)

- **Middleware Auth Cookie Parity (`fwber_auth=1`)**: `fwber-frontend/middleware.ts` (`PR #42`) enforces a lightweight `fwber_auth=1` presence cookie on protected routes (`/dashboard`, `/messages`, `/matches`, etc.) and 307-redirects to `/login` when absent. Any alternate login flow (`FederatedAuthModal.tsx`, Solana wallet login, passkey/magic-link flows) MUST set `document.cookie = 'fwber_auth=1; path=/; max-age=2592000; SameSite=Lax'` alongside `localStorage.setItem('fwber_token', ...)` or users will hit an immediate redirect loop back to `/login`.
- **Dual Match-ID / User-ID Resolution (`/api/matches/:matchId/insights` & `/api/location/aura/:matchId`)**: Discovery surfaces (`ProfileViewModal.tsx`) pass the viewed user's `users.id` into `/matches/${user.id}/insights`, whereas established-match hooks (`useMatchInsights`, `MatchARView`) pass `matches.id`. Resolving `matches.findUnique({ where: { id: paramId } })` first (verifying caller membership) and falling back to direct `user_id` lookup cleanly serves both call patterns with zero 404s.
- **Co-Tenant PM2 Log Isolation (`/api/admin/logs`)**: On shared Hetzner hosts (`5.161.250.43`), `~/.pm2/logs/` holds logs for multiple co-hosted properties. `src/routes/admin.ts` strictly enforces `entry.startsWith('fwber-')` on PM2 log directories plus `SAFE_FILENAME_RE` + `path.basename` so co-tenant logs can never be enumerated or read.
- **SSRF Pinning in Node.js (`federatedHttp`)**: Node's global `fetch` (undici) ignores `http.Agent` / `https.Agent` options! Outbound ActivityPub/WebFinger calls in `src/routes/auth.ts` use Node's `http`/`https.request` with `getHardenedFederationAgent(urlStr)` so DNS-rebinding IP pinning is genuinely enforced on the TCP socket.

### Observations (2026-11-15 session, v2.3.91)

- **Sub-Route Contract Auditing (`tools/check_api_contracts.py`)**: Top-level router prefix audits miss missing *sub-routes* inside mounted Express routers (e.g., `/api/wallet` was mounted, while `POST /api/wallet/transfer` and `/api/wallet/requests/*` fell through to the `200 []` catch-all; `/api/merchant` had `router.use(authenticate)` blocking `/pay/[id]`'s unauthenticated `GET /api/merchant/payment/:id`). `tools/check_api_contracts.py` now inspects every Express router file AST-style (`router.get/post/put/patch/delete`) and asserts `47/47` critical sub-routes in `<1s`.
- **Cloud-First + Local SVG Studio Fallback (`/api/avatar/*`)**: Wrapping `generateAvatarImage(userId, style)` in `try/catch` and validating `typeof cloudUrl === 'string' && cloudUrl.trim().length > 0` ensures expired or rate-limited `OPENAI_API_KEY` / `REPLICATE_API_TOKEN` values never cause a `500` — `/api/avatar/generate` and `/api/avatar/generate-from-photo` always fall back cleanly to deterministic style-aware local SVG studio portraits written to `uploads/avatars/` and `prisma.photos` (rendered with Next/Image `unoptimized` for `.svg`/`/uploads/`).
- **Split `users` vs `user_profiles` Writes (`PUT /api/profile`)**: `AccountSettingsPage` submits `{ email }` to `PUT /api/profile`, whereas `email` lives on `prisma.users` (not `user_profiles`), and `SecuritySettingsPage` submits `is_confessional_mode`, which lives in `user_profiles.preferences` JSON rather than a top-level column. Both are now explicitly handled and echoed back on `GET/POST/PUT /api/profile`.

### Observations (2026-11-15 session, v2.3.90)

- **Automated Frontend<->Backend Contract Auditing**: Scanning every `api.get/post/put/delete` call across `fwber-frontend/{app,components,lib,hooks}` against mounted routers in `fwber-backend-ts/src/index.ts` immediately caught five silent bugs hidden behind the terminal `200 []` catch-all or `try/catch` blocks: (1) unmounted `/api/economy` crashing `/wallet` -> `Bridge` tab (`[].swaps` -> `undefined`), (2) `share-unlocks.ts` querying a non-existent `share_unlocks` MySQL table (`ER_NO_SUCH_TABLE` swallowed while `content_unlocks` is the real table) plus singular `/api/share-unlock` calls from `ProfileViewModal`/`ShareToUnlock`, (3) unmounted `/api/content-unlocks` (`ContentUnlockGate`), (4) unmounted `/api/matchmaker/bounty/:slug` + missing `POST /api/bounties/:slug/suggest` + port `:3001` in `app/api/bounties/route.ts`, and (5) shape mismatches on `/api/deals` (missing nested `merchant`) and `/api/merchant-portal/promotions` (returning `{ promos, vibe_context }` instead of `{ data: Promotion[] }`, crashing `(promotions || []).map`).
- **JWT Fallback Secret Alignment**: `src/middleware/auth.ts` defaults `process.env.JWT_SECRET || 'secret'`. Any auxiliary route reading `Authorization` headers directly (like optional viewer checks on public routes) must use the same fallback (`'secret'`), never `'fallback_secret_not_for_prod'`, or Jest integration tests without `JWT_SECRET` set will diverge from `authenticateToken`.
- **Edge CDP `9222` Background-Tab Throttling**: Chromium throttles `setTimeout` inside occluded background tabs up to 60s when `Runtime.evaluate({ awaitPromise: true })` awaits browser-side timers. Always perform `sleep()` in Node.js between synchronous `Runtime.evaluate` calls, update React's `ta._valueTracker.setValue(prev)` before dispatching `input`, and click `button[aria-label="Send"]` explicitly rather than matching `.innerText === 'Send'`.

### Observations (2026-11-14 session, v2.3.89)

- **Catch-all `/api` scanner hazard & Governance gap**: Terminal `app.use('/api', ...)` returning `200 []` both invited follow-up fuzzing storms from automated vulnerability scanners probing `/api/v1/namespaces/default/secrets` + `/api/v3/.env` AND masked the fact that `/api/governance` was never mounted in `fwber-backend-ts` even though `governance_proposals`, `governance_votes`, and `governance_appeals` existed in MySQL! `src/lib/scanner-guard.ts` now returns `404` for scanner probes, and `src/routes/governance.ts` implements the full Community Council + SHA-256 Merkle proof API matching `VoteVerifier.tsx`'s WebCrypto SHA-256 tree format.
- **Zero-downtime Next.js standalone swap**: Running `next build` in-place wipes `.next/standalone/fwber-frontend/server.js` for ~75s. `ops/hetzner/scripts/deploy-frontend.sh` isolates live PM2 `fwber-frontend` inside `.standalone-live/fwber-frontend/server.js` and atomically swaps `.standalone-next` into `.standalone-live` via `mv` (`<5ms`) after `next build` + `copy-standalone-assets.mjs` succeed. Do NOT override Next's `distDir` for staging swaps because `next build` bakes `distDir` into `server.js`.
- **Windows System Tray handle safety**: Calling `& taskkill.exe /PID <id> /T /F` directly in PowerShell when child processes have `-RedirectStandardOutput` handles can hang waiting on inherited pipe closure. `Invoke-BoundedTaskkill` in `tools/fwber-tray.ps1` uses `Process.Start` + `WaitForExit(4000)` + `Process.Kill()` fallback so `Stop-AllServices` / Quit never blocks.

### Observations (2026-11-14 session, v2.3.88)

- **Honest `/api/health` contract**: `src/index.ts` mounts a catch-all `app.use('/api', ...)` returning `200 []` for unmounted GET routes so legacy frontend stubs don't crash. That also masked unmounted `GET /api/health` (`src/routes/health.ts` previously only defined `GET /metrics`)! Always assert payload shape (`status === 'ok'`, non-array JSON) in health probes (`tools/check_rewrites.py`), and read centralized `VERSION` via `src/lib/version.ts` (`getAppVersion()`) across `/health`, `/api/health`, `/api/health/metrics`, `/`, and `/nodeinfo/2.1`.
- **Deploy script migration-safety**: Both `.github/workflows/deploy-backend.yml` and `ops/hetzner/scripts/deploy-backend-ts.sh` are now sanitized to never invoke `git clean -fd` or `git stash --include-untracked` (protecting untracked server-side `prisma/migrations/` and `uploads/`), always create a `rollback/pre-deploy-*` tag before `git reset --hard`, and run full TypeScript installs/builds under `nice -n 10`.
- **Nginx `/api/` carve-outs**: On Hetzner, nginx proxies `location /api/` directly to `:4003` before Next.js sees it, with two exact-match carve-outs (`location = /api/oembed` and `location = /api/sentry-tunnel`) routed to `:3000`. Note: `NEXT_PUBLIC_SENTRY_DSN` is currently unset in `fwber-frontend/.env.production`, so Sentry remains intentionally dark until supplied by the operator.

### Observations (2026-11-13 session, v2.3.63–v2.3.87)

- **Realtime single-source rule**: header + dashboard connection badges must only ever read `PresenceContext` (fed by `AuthenticatedRealtimeProvider` from the singleton Socket.io in `use-socket-logic.ts`). Any new surface that spins its own socket state will resurrect the "Disconnected vs Connected" split. Echo/Reverb listeners remain legacy fallbacks only — the TS backend emits on Socket.io (`user:{id}` rooms; events `AudioRoomSignal`, `ParticipantJoined/Left`).
- **Discovery completeness rule**: every `next.config.js` rewrite target under `/.well-known/*` must exist in the backend. WebFinger (v2.3.78) and NodeInfo (v2.3.79) were both rewrite-to-404 until implemented; audit rewrites against `src/index.ts` mounts whenever either side changes.
- **Version-write hazard**: PowerShell `Set-Content -Encoding UTF8` writes a BOM that breaks Node JSON parsing. All version/manifest writes must use `UTF8Encoding($false)` (learned v2.3.63, fixed same turn).
- **Shared-Edge hazard**: Edge CDP 9222 is shared across lanes/tenants — tab focus can switch mid-automation (a click landed on another tenant's tab once). Verify the target tab's URL before every send/click batch; prefer per-target WebSocket evaluates over global active-tab drivers.
- **Deploy**: always-deploy authorized 2026-11-13. Manual path (fetch + `reset --hard`, nice -n 10 builds, PM2 restarts) — never `deploy-backend-ts.sh` blindly (its `--include-untracked` stash endangers server-side untracked Prisma migrations). Keep repo VERSION == prod version; deploy records don't bump.

## Current Version: 2.3.61 "Unified Social Graph & Production Synchronization"

**Last Updated:** 2026-11-12

### Architectural Observations: All-Hetzner Topology, Social Graph Safety & Version Governance (v2.3.61)

- **Production Hosting**: 100% hosted on Hetzner VPS `5.161.250.43` (`/var/www/fwber/repo`) serving canonical domain `fwber.online` (`api.fwber.online`, `ws.fwber.online`, `geo.fwber.online`; `fwber.online` retired 2026-10-22). Managed via PM2 (`fwber-frontend` on `:3000`, `fwber-backend-ts` on `:4003`) and `systemd` (`fwber-geo` Rust H3 service on `:8081`), plus shared local Ollama (`gemma-4-heretic`, `AI_PREFER_LOCAL=true`). All server builds use `nice -n 10` to respect co-hosted workloads.
- **Friends & Safety Contract**: `GET /api/friends/search` returns a bare JSON array (matching `GET /api/user/search` and the Friends UI `Array.isArray` consumer) while excluding self, bidirectional blocks, existing friends, and pending friend requests (`tests/FriendsSearchBlocks.test.ts`). Safety actions (`Block` / `Report` / `Unblock`) strictly follow the explicit-tap-only UX rule (never proactive popups).
- **Single Source of Truth Versioning**: `fwber-frontend/next.config.js` and `fwber-frontend/app/layout.tsx` read root `VERSION` first so build-time `NEXT_PUBLIC_PROJECT_VERSION` and `NEXT_PUBLIC_FRONTEND_VERSION` never drift from root `VERSION`.
- **Local Build Nuance**: Always run `npx prisma generate` in `fwber-backend-ts` before `tsc` (`build.bat` now automates this), and avoid running `npm install` blindly inside `fwber-frontend` on Windows when `node_modules` already exists.

### Architectural Shift: Unified High-Value Dashboard & Tooltip Standards (v2.3.53)

- The user dashboard at fwber-frontend/app/dashboard/page.tsx serves as the consolidated single pane of glass for all 10 platform domains.
- Every interactive FeatureTile enforces an explicit tooltip attribute explaining the workflow and purpose.
- Legacy or duplicate migration tools are categorized in tools/legacy/, maintaining non-destructive backups.
- Process control and server cleanup are managed through tools/fwber-tray.ps1 with port scoping (Backend 4003, Frontend 3000) and verified via tools/fwber-tray-check.py.

### Architectural Shift: Production Federation (v2.2.1)

The ActivityPub layer is now production-ready for external discovery and real-time interaction.

- **WebFinger**: Handles resolution of `@user@domain` handles to internal actor URIs.
- **Security Hardening**: DNS-level SSRF protection (`ssrf.ts`) for all outbound federation requests and XSS sanitization (`sanitize.ts`) for remote content.
- **Federated Interactions**: Support for outbound `Like` and `Announce` (Boost) activities, correctly targeting remote object URIs.
- **Activity Stream Ingestion**: `FederationService` now processes inbound `Create` activities for future global feed integration.

### Architectural Shift: Narrative Compatibility (v2.1.9)

The matching engine now produces "Narrative Reports" via `NarrativeService.ts`. This moves the platform away from raw percentages toward a more immersive "Cyber-Noir" discovery experience.

- **Signal Unification**: Compatibility scores are no longer just about question answers. They now incorporate real-time proximity (80/20 split) via `MatchingHeuristicService.ts`.

### Project Memory: Matching Engine (v2.1.5 - v2.1.8)

- The project implements an OkCupid-style matching engine using a geometric-mean compatibility heuristic: `Score = (Satisfaction A * Satisfaction B) ^ (1/2)`.
- It includes importance weighting: Irrelevant (0), A Little Important (1), Somewhat Important (10), Very Important (50), and Mandatory (250).
- The matching question frontend interface is at `/settings/matching`.
- As of v2.1.8, the dataset contains 95 broad personality questions. (v2.1.9: 108 questions including Cyber-Noir ethics).

### Federation Protocol (v2.0.11+)

- ActivityPub implementation with WebFinger support.
- Routes: `/api/federation/actors/:id`, `/api/federation/users/:id/inbox`, `/api/federation/users/:userId/outbox`.
- (Fixed v2.1.9): The actor detail route now handles non-numeric IDs gracefully.

### UI Standards

- High-fidelity "Cyber-Noir" aesthetic.
- Every backend feature must be comprehensively wired to the frontend with detailed tooltips and descriptions.

[... Historical observations ...]
