# FWBer Platform — External Service Setup Guide

> **Rewritten 2026-12-29.** The previous version of this guide described a
> Vercel-hosted frontend, test-mode Stripe, and non-functional email/AI
> providers. None of that describes the current deployment and it has been
> replaced wholesale; the old text is in git history. Where a service's
> state has not been re-verified, this guide says so instead of guessing.

## Current deployment (the short version)

Everything runs on one Hetzner box (`5.161.250.43`, `/var/www/fwber/repo`):
Next.js frontend (PM2, :3000), TypeScript backend (PM2, :4003), MySQL 8,
Redis, Rust geo service (:8081). There is **no Vercel deployment** in the
current era. Full topology: `DEPLOY.md` §0. Production: v2.3.166 at
https://fwber.online.

## Service states (verified where dated)

| Service | State |
|---|---|
| Email (Resend) | Sending domain is `fwber.online`; verification/reset links are minted from `FRONTEND_URL`. The backend's default `MAIL_FROM` is `FWBerLLC@gmail.com` (whether the box env overrides it is an open question — `TODO.md`). End-to-end mail delivery was not re-verified in the Dec 2026 passes. |
| Local LLM (Ollama) | Shared on-box `gemma-4-heretic`, `AI_PREFER_LOCAL=true`; Wingman/AI features run against it with zero cloud keys. |
| Cloud AI / avatar providers | **Not provisioned for avatars:** fal, Replicate, and OpenAI report unavailable on the box; only the local SVG studio generates avatars. |
| Stripe | Premium is $19.99/mo, offered via Stripe checkout or 500 FWB. **Known defect:** the live webhook credits a flat 100 tokens per completed checkout regardless of price (open since Nov 16, 2026 — `TODO.md`). No paying customers to date. |
| Sentry | DSN wired on the box since v2.3.100 (`NEXT_PUBLIC_SENTRY_DSN` / `SENTRY_DSN`). |
| TURN | Self-hosted coturn on the box (`turn:fwber.online:3478`, TURNS 5349) since Nov 16, 2026. |
| OAuth contact sync | **Not provisioned:** Google/Microsoft/Facebook client keys are unset; `/integrations` disables those buttons cleanly ("Server OAuth keys pending"). Operator-optional. |
| Solana wallet sign-in | Live (server-issued nonces + ed25519 verify, replay → 401). |

## DNS notes

- `fwber.online`, `www`, `api` → the box. `api.fwber.online` is
  load-bearing (session restore, backend `APP_URL`, federation identity).
- `fwber.me` 301-redirects to `fwber.online` and stays registered; it is
  not a sending domain (a flip would need it verified as one first).
- `ws.fwber.online` is idle (production sockets use the apex);
  `geo.fwber.online` is NXDOMAIN.
- DMARC for the domain points its `rua=` at the `FWBerLLC@gmail.com`
  mailbox (see the mail-identity open question in `TODO.md`).

## Provisioning a new external key (the pattern)

1. The operator (Robert) supplies the credential — credentials are his
   gate, never a lane's.
2. Set it in the box's `fwber-backend-ts/.env` (or
   `fwber-frontend/.env.production` for `NEXT_PUBLIC_*` values — those
   bake at build time, so a frontend rebuild must follow).
3. `npm ci` is **not** part of a key change; restart the backend last
   (`pm2 restart fwber-backend-ts --update-env`), then verify the feature
   end-to-end in a real browser — a config read-back is not proof.
