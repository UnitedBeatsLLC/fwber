# Submodule Dashboard — fwber

> **Last Updated:** 2026-12-29
> **Root Version:** 2.3.166 (production)

---

## 1. Repository & Submodule Topology

`fwber` is a unified multi-package monorepo (no nested `.gitmodules` inside `fwber`). When checked out inside the operator's parent superproject (`C:\Users\hyper\workspace`), `fwber` itself is tracked as a git submodule pointing to `github.com/UnitedBeatsLLC/fwber`.

| # | Component | Path | Kind | Version | Stack / Runtime | Remote / Origin | Status |
|---|-----------|------|------|---------|-----------------|-----------------|--------|
| 1 | **Root Monorepo** | `.` | Git Root (Submodule in parent workspace) | `2.3.166` | Unified orchestrator (`tray.bat`, `build.bat`, `start.bat`, `tools/check_api_contracts.py`), docs, ops & CI | `https://github.com/UnitedBeatsLLC/fwber.git` (transferred from `FWBerLLC/fwber` Dec 15, 2026; older paths redirect); legacy upstream `git@github.com:fwber-code/fwber.git` | ✅ Active (`main` — the only branch GitHub carries, plus release tags) |
| 2 | **Backend API & WS** | `fwber-backend-ts/` | Workspace Package | `2.3.166` | Node.js ESM, Express 5, TypeScript, Prisma, Socket.io, Ollama + Cloud LLMs | *(monorepo)* | ✅ Active, port `4003` (PM2) |
| 3 | **Web Frontend** | `fwber-frontend/` | Workspace Package | `2.3.166` | Next.js 16 (`.standalone-live` zero-downtime swap), React 19, TailwindCSS, Solana Wallet Adapter, Sentry | *(monorepo)* | ✅ Active, port `3000` (PM2) |
| 4 | **Geo Screener** | `fwber-geo/` | Rust Crate | *(tracks root)* | Rust `2024` edition, Actix-Web, `h3o` hexagonal spatial index, `dashmap` | *(monorepo)* | ⚪ Running, port `8081` (`systemd`) — no product callers at present |
| 5 | **WASM Crypto** | `fwber-wasm/` | Rust/WASM Crate | `0.1.0` | Rust `2021` edition, `wasm-bindgen`, `aes-gcm` client-side E2EE primitives | *(monorepo)* | ✅ Active library |
| 6 | **Mobile Client** | `mobile/` | Expo / RN App | `2.3.98` | Expo `~55.0.4`, React Native `0.83.2`, Expo Router `~3.5.0`, `react-native-nfc-manager`, WebRTC media permissions | *(monorepo)* | ✅ Active mobile shell |
| 7 | **Legacy PHP Archive** | `ARCHIVE_v1_8_php_legacy/` | Historical Archive | `1.8.x` | Retired Laravel 11 + Reverb monolith (kept for schema/feature provenance) | *(monorepo)* | 📦 Archived |

---

## 2. Port & Process Registry

| Port | Service | Dev Command (`start.bat` / Tray) | Production Manager (`5.161.250.43`) | Public Domain |
|------|---------|----------------------------------|-------------------------------------|---------------|
| `3000` | `fwber-frontend` (Next.js 16) | `npm run dev` | PM2 (`fwber-frontend`) | `https://fwber.online`, `https://www.fwber.online` |
| `4003` | `fwber-backend-ts` (Express + Socket.io) | `npm run dev` (`tsx watch`) | PM2 (`fwber-backend-ts`) | `https://api.fwber.online`; sockets via the apex `wss://fwber.online/socket.io/` (`ws.fwber.online` is idle) |
| `8081` | `fwber-geo` (Rust H3 Screener) | `cargo run --release` | `systemd` (`fwber-geo.service`) | internal only — `geo.fwber.online` is NXDOMAIN |
| `3306` | MySQL 8 | Local / Docker | `systemd` (`mysql.service`) | Localhost only |
| `6379` | Redis | Local / Docker | `systemd` (`redis-server.service`) | Localhost only |
| `11434` | Shared Local LLM (Ollama `gemma-4-heretic`) | Optional | `systemd` (`ollama.service`) | Localhost only (`AI_PREFER_LOCAL=true`) |

---

## 3. DNS & TLS Layout (`fwber.online`)

> **Domain Note:** `fwber.me` was retired as the primary domain on `2026-10-22`; it 301-redirects to `fwber.online` and stays registered. `fwber.online` is the canonical domain. Per the Dec 17, 2026 subdomain inventory, exactly one subdomain is load-bearing: `api.fwber.online`.

| Domain | Record | Value | TLS | Auto-Renew |
|--------|--------|-------|-----|------------|
| `fwber.online` | A | `5.161.250.43` | Let's Encrypt (Certbot) | ✅ |
| `www.fwber.online` | A | `5.161.250.43` | Let's Encrypt (Certbot) | ✅ |
| `api.fwber.online` | A | `5.161.250.43` | Let's Encrypt (Certbot) | ✅ |
| `ws.fwber.online` | A | `5.161.250.43` | Let's Encrypt (Certbot) | ⚪ Idle — record exists, nothing uses it |
| `geo.fwber.online` | — | **NXDOMAIN** (no record) | — | — |

---

## 4. Deploy Targets & Scripts

| Component | Production Path (`5.161.250.43`) | CI / Deploy Automation | Local Build Target (`build.bat`) |
|-----------|----------------------------------|------------------------|----------------------------------|
| Frontend | `/var/www/fwber/repo/fwber-frontend` (`.standalone-live`) | `ops/hetzner/scripts/deploy-frontend.sh` / `.github/workflows/deploy-frontend.yml` | `build.bat frontend` |
| Backend (TS) | `/var/www/fwber/repo/fwber-backend-ts` | `.github/workflows/deploy-backend.yml` / `ops/hetzner/scripts/deploy-backend-ts.sh` | `build.bat backend` |
| Geo (Rust) | `/var/www/fwber/repo/fwber-geo` | `ops/hetzner/scripts/deploy-backend-ts.sh` + `systemd` | `build.bat geo` |
| Mobile | N/A (EAS / native builds) | Expo CLI | `build.bat mobile` |

---

## 5. Branch state (Verified `2026-12-29`)

GitHub carries **only `main`** (Dec 13, 2026 lost-work inventory, finding
L5), plus the `release-v2.3.x` tags and one leftover empty branch,
`migration-check-2026-12-15` (deletion is a GitHub UI click — Robert's,
see `TODO.md`). The Nov 15, 2026 reconciliation matrix that used to live
here described feature branches that no longer exist on the remote; it is
preserved in git history. Releases are cut from the prior release tree +
cherry-picks from `main`; `main` itself is not moved by a release.
