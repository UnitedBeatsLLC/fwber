# Submodule Inventory — UnitedBeatsLLC/fwber

> **Last Updated:** 2026-12-29
> **Root Version:** 2.3.166 (production)

Monorepo layout — zero nested `.gitmodules` inside `fwber` (tracked as a single git repository at `https://github.com/UnitedBeatsLLC/fwber.git`, transferred from `FWBerLLC/fwber` on Dec 15, 2026 with automatic GitHub redirect; historical fork parent `fwber-code/fwber`). GitHub carries only the `main` branch (plus release tags); releases are cut from the prior release tree, not from separate branches.

| # | Component | Path | Branch | Version | Remote | Status |
|---|-----------|------|--------|---------|--------|--------|
| 1 | fwber (root) | `.` | `main` | `2.3.166` | `UnitedBeatsLLC/fwber` | active; production ships from release tags cut off this line |
| 2 | fwber-backend-ts | `fwber-backend-ts/` | *(root)* | `2.3.166` | *(same repo)* | active, port `4003` (PM2) |
| 3 | fwber-frontend | `fwber-frontend/` | *(root)* | `2.3.166` | *(same repo)* | active, port `3000` (PM2) |
| 4 | fwber-geo | `fwber-geo/` | *(root)* | *(tracks root)* | *(same repo)* | running on-box, port `8081` (`systemd`); no product callers at present |
| 5 | fwber-wasm | `fwber-wasm/` | *(root)* | `0.1.0` | *(same repo)* | active, client E2EE WASM crate |
| 6 | mobile | `mobile/` | *(root)* | `1.0.0` | *(same repo)* | active, Expo / RN WebView shell targeting fwber.online |
| 7 | ARCHIVE_v1_8_php_legacy | `ARCHIVE_v1_8_php_legacy/` | *(root)* | `1.8.x` | *(same repo)* | archived legacy PHP monolith — provenance only; the PHP backend was deleted from the live tree in April 2026 |

> The root `VERSION` file on `main` lags production (it read 2.3.151 at this
> writing): version bumps land on the release line during a cut. Production
> version of record is the live footer / the latest `release-v2.3.x` tag.
