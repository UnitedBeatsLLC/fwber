# Project Status — fwber

**Current Version:** 2.3.166 (production)
**Status:** 🟢 LIVE at https://fwber.online
**Last Updated:** 2026-12-29

> This file is a pointer, not a second source of truth. The current-state
> document of record is the root **`PROJECT_STATUS.md`** (platform
> snapshot, test state, what's live, what's built-but-not-live, known
> defects, open rulings). The previous content here — a March 2026
> "v1.0.2 Launch Patch" snapshot from the PHP era, with `ws.fwber.online`
> marked "Connected" — was stale in every particular and is preserved in
> git history.

## Snapshot (Dec 29, 2026)

| Environment | Version | Status | URL |
| :--- | :--- | :--- | :--- |
| Production (Web) | 2.3.166 | 🟢 Active | https://fwber.online |
| Production (API) | 2.3.166 | 🟢 Active | https://api.fwber.online |
| Real-time (Socket.io) | 2.3.166 | 🟢 Active via the apex | wss://fwber.online/socket.io/ (`ws.fwber.online` is idle) |
| Geo service | — | ⚪ Running on-box, no product callers | internal :8081 (`geo.fwber.online` is NXDOMAIN) |
| Staging | — | ⚠️ Exists, but its `/api` proxies to the **production** backend | https://staging.fwber.online |

Headlines: 18+ DOB gate live and verified · one UI (modes deleted) ·
multi-party Stage 1 live · avatar Phase 0 live, Phase 1 built-not-deployed ·
friends surface broken with Robert's ruling open · no paying customers,
$0 revenue to date. Full detail in the root `PROJECT_STATUS.md`.
