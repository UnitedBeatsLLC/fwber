# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| 2.3.x (current production: 2.3.166) | ✅ Current |
| < 2.3.0 | ❌ Legacy |

## Reporting a Vulnerability

If you discover a security vulnerability in fwber, please report it responsibly:

1. **Do NOT open a public issue.**
2. Email **FWBerLLC@gmail.com** with:
   - Description of the vulnerability
   - Steps to reproduce
   - Potential impact
3. You will receive a response within 48 hours.

> Note (Dec 29, 2026): the reporting address above is the project's
> long-standing mail identity — it is also the backend's default
> `MAIL_FROM` and the public `/contact` address. Whether mail identity
> moves to a UnitedBeatsLLC address is an open question for the operator
> (see `TODO.md`); the address is unchanged until he rules.

## Security Practices

- Authentication is JWT bearer sessions issued by the TypeScript backend
  (`fwber-backend-ts`); passwords are hashed with bcrypt. (This file
  previously described Laravel Sanctum and `config/features.php` — both
  belonged to the PHP backend deleted in April 2026 and have been
  corrected.)
- TOTP two-factor authentication is enforced at login for accounts that
  have confirmed it (domain-separated single-use challenge tokens,
  recovery-code burn, replay guard).
- A hard 18+ date-of-birth gate covers every member account; DOB is
  immutable once set (support-only corrections).
- Rate limiting on authentication endpoints; sliding-window limiter,
  fail-closed when its secret is unset.
- SSRF hardening on all outbound federation requests (DNS pinning,
  blocklists); content sanitization on user input; scanner-probe 404
  guard on the API.
- HTTPS/TLS enforced in production.
- No secrets are committed to version control.
- Experimental functionality is gated by the backend feature-flag system
  (`/api/config/features`, persisted per-flag) and documented in
  `docs/FEATURE_FLAGS.md`.

## Scope

This policy applies to the `fwber` repository and the `fwber.online` production deployment.
