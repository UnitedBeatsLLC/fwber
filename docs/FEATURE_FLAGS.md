# Feature Flags

> **Rewritten 2026-12-29.** The previous version documented the PHP
> backend's `fwber-backend/config/features.php` — that backend was
> deleted in April 2026. This is the flag system as it actually exists in
> the TypeScript stack.

## Backend flags (operator kill-switch)

The backend carries a 34-flag system persisted in the `autonomous_settings`
table — one compact row per flag (`ff:<flag>` = `'true' | 'false'`; the
255-char column width is why flags are stored per-key, never as one JSON
blob). It is read and written through:

- `GET /api/config/features` — current flag state (also the public config
  surface the frontend consumes: discovery, messaging, economy, and
  safety features report their state here).
- `PUT /api/config/features` — operator updates, persisted per flag.

This system is the operator's kill-switch layer (show-all-features audit
item A11). It is **not** a user-facing mode system: flags turn whole
features on or off for everyone; they never hide features from some users
behind a "Standard/Advanced" split. That split existed briefly as the
parity mode system and was **deleted** in v2.3.150 under Robert's one-UI
rule — its env vars (`NEXT_PUBLIC_UI_PARITY_MODE`,
`NEXT_PUBLIC_SUPERIOR_MODE`) died with the module that read them. Do not
reintroduce mode flags.

Driver selection rides the same store: e.g. `ff_driver:moderation`
selects the moderation driver (`'aws' | 'google' | 'mock'`). **The
production moderation driver currently reports `mock`** — photo
verification auto-approves; treat verification claims accordingly.

## Frontend flags (`NEXT_PUBLIC_FEATURE_*`)

Three build-time flags gate frontend features. `NEXT_PUBLIC_*` values
inline at build time, so they are set in the box's gitignored
`fwber-frontend/.env.production` **before** the frontend build:

| Flag | Production state | Effect |
|------|------------------|--------|
| `NEXT_PUBLIC_FEATURE_LOCAL_MEDIA_VAULT` | `true` (since v2.3.150) | Local Media Vault at `/settings/vault` (browser-local IndexedDB) |
| `NEXT_PUBLIC_FEATURE_FACE_REVEAL` | `true` (since v2.3.150) | Face Reveal UI |
| `NEXT_PUBLIC_FEATURE_CLIENT_FACE_BLUR` | `true` (since v2.3.150) | Client-side video face blur |

All three were ruled SET in the Dec 18, 2026 show-all-features audit
(A8/A9/A10) — they are enabled for all users, not tier-gated.

## Other operational switches

| Switch | State | Effect |
|--------|-------|--------|
| `AVATAR_GENERATION_METERING_ENABLED` | **off** (default) | Avatar generation metering hook (Phase 1). Stays off until Robert rules the R2 quota size and token price — do not invent numbers. |
| `AI_PREFER_LOCAL` | `true` | Prefer the shared on-box Ollama LLM over cloud providers for AI features. |

## How to change a flag

1. **Backend flags:** use `/admin/settings` or `PUT /api/config/features`;
   changes persist in `autonomous_settings` and take effect without a
   deploy.
2. **Frontend flags:** edit the box's `.env.production`, then rebuild and
   redeploy the frontend — a restart alone does nothing for
   build-time-inlined values.
