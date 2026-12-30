# Feature Status Matrix — FWBer

> **Date:** 2026-12-29
> **Purpose:** Honest categorization of feature maturity, from verified
> evidence — not from code existence.
>
> The previous matrix (March 7, 2026, "v0.5.0-beta") graded the PHP
> codebase (Sanctum, PHPUnit, Reverb). That codebase was deleted in
> April 2026; the matrix below replaces it and is graded against the
> Dec 2026 verification record. It is deliberately shorter than the old
> one: features without current evidence are marked unverified instead
> of inheriting a grade.

## Legend

| Status | Meaning |
|--------|---------|
| ✅ **Production** | Deployed and verified working end-to-end |
| ⚠️ **Beta** | Deployed; works, with known defects or partial verification |
| 🔬 **Built, not live** | Code complete on main; not deployed |
| 📋 **Unverified** | Exists in code/UI; no current end-to-end evidence |
| ⛔ **Broken / held** | Verified broken, or blocked on a ruling |

## Core loop

| Feature | Status | Evidence |
|---------|--------|----------|
| Registration + 18+ DOB gate | ✅ Production | Gate browser pass 6/6 (Dec 18, 2026); under-18 refused verbatim; DOB immutable (409) |
| Account deletion (incl. DOB-gated accounts) | ✅ Production | Live pass 7/7 (Dec 21, 2026); creator-deletion fix + token revocation (v2.3.163) |
| Discovery / matching | ⚠️ Beta | Two-account validation (Dec 23, 2026): pair found both directions, canonical score 99. Known defect: pool truncation (`limit × 5`) can hide newest accounts |
| Like → mutual match | ✅ Production | Verified both directions, Dec 23, 2026 |
| Messaging (E2EE) + reactions | ✅ Production | Verified readable both accounts (v2.3.156/157); reactions persist via REST history; no live socket reaction broadcast |
| Who Likes You | ⚠️ Beta | Shows name + blurred photo pre-match ("Upgrade to see"); the lock's exact shape is Robert's open A5 ruling |
| Photo reveal (tiered) | ✅ Production | Message-count-based unlock verified; copy states the real requirement (v2.3.157) |
| Friends / Add Friend | ⛔ **Broken / held** | Add Friend fails on every request; `/friends` empty against live matches (Dec 23, 2026). Contradicts Pillar 5; ruling open |
| Groups | ✅ Production | Create/join/post verified two-account, Dec 23, 2026. Group *matching* candidates scored 0% (uninvestigated) |
| Multi-party relationship units (Stage 1) | ✅ Production | Live pass 5/5 (Dec 24, 2026): form/decline-traceless/pause/withdraw/DOB gate |
| Multi-party Stage 2 (party discovery) / Stage 3 (psych-AI) | 📋 Designed only | Design of record exists; not built; go-ahead is Robert's |

## Identity, avatars, media

| Feature | Status | Evidence |
|---------|--------|----------|
| Avatar generation (Phase 0 job spine) | ✅ Production | Consent → queue → generation → gallery verified Dec 19–23, 2026; only the local studio generates (cloud providers uncredentialed) |
| Avatar Phase 1 (screening, review hold, mirroring, `ai` typing) | 🔬 Built, not live | On main; SQL 0002 unapplied; metering dormant (R2 unruled) |
| Photo verification | ⛔ **Theater** | Moderation driver reports `mock`; verification auto-approves at similarity 1.0. Do not cite as a safety control |
| Local Media Vault | ⚠️ Beta | Live at `/settings/vault` since v2.3.150; browser-local IndexedDB by design (not server-canonical) |
| Photos / uploads | ⚠️ Beta | Grid/CORP class fixed (v2.3.158–161); the platform's historical photo store is mostly hot-linked external URLs |

## Economy

| Feature | Status | Evidence |
|---------|--------|----------|
| Wallet + token ledger | ✅ Production | Ledger integrity fixed and proven live (v2.3.156): every move writes rows in both ledgers |
| Gifts | ✅ Production | Send/receive/history verified two-account, Dec 23, 2026 |
| Premium ($19.99/mo) | ⚠️ Beta | Page + Stripe/FWB purchase paths load (nothing purchased in validation); Gold enforcement largely absent (A2 ruling open) |
| Stripe webhook crediting | ⛔ **Broken** | Flat 100 tokens per checkout regardless of price (open since Nov 16, 2026) |
| Quests / achievements / referrals / council | ✅ Production | Exercised in the Dec 23, 2026 validation; council voting power = wallet balance (v2.3.157) |
| Marketplace | ⚠️ Beta | Works; duplicate DB rows remain (API dedupes); seed images are dead external URLs |

## Platform

| Feature | Status | Evidence |
|---------|--------|----------|
| Landing (Variant A) | ✅ Production | Sole canon since v2.3.155; 7/7 cold loads. Title/meta crawler treatment is a HELD ruling item — see `TODO.md` |
| Realtime (Socket.io) | ⚠️ Beta | Handshake proven per deploy; intermittent "Reconnecting…" in real sessions since Dec 9, 2026, never root-caused |
| Federation (ActivityPub/WebFinger) | 📋 Unverified | Backend implemented; no current end-to-end evidence. WebFinger still advertises the old `FWBerLLC/fwber` repo URL (open question) |
| Geo service | ⚪ Running, unused | Zero callers; Nearby is Postgres SQL. Retirement is the domain program's call |
| Mobile app | 📋 Unverified | Expo WebView shell in-repo; no current store/verification record |
| TOTP 2FA | ✅ Production | Enforced at login (v2.3.93, ratified in Robert's v2.3.92–96 decisions) |
