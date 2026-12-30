# Contributing to fwber

## 🚀 Project Overview
fwber is a consent-first social web app (18+) built with a **TypeScript backend (Express 5 API)** and a **Next.js 16 (Frontend)**. Live in production at https://fwber.online; see `PROJECT_STATUS.md` for current state. (This file previously described a Laravel 12 / Next.js 14 stack — that backend was deleted in April 2026; corrected Dec 29, 2026.)

## 🛠 Tech Stack
- **Backend**: Node.js 24, Express 5, TypeScript, Prisma ORM, MySQL 8, Redis.
- **Frontend**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS, Shadcn UI.
- **Real-time**: Socket.io via the apex (`wss://fwber.online/socket.io/`), WebRTC.
- **Testing**: Jest (backend suites + frontend library tests), Cypress (E2E).

## 📦 Versioning & Changelog
**Rule: Every build/task completion must have a new version number.**

### 1. Determine the Version Bump
We follow [Semantic Versioning](https://semver.org/):
- **Patch (`x.x.Z`)**: Bug fixes, small tweaks, refactors, config changes.
- **Minor (`x.Y.x`)**: New features, new routes, significant UI changes.
- **Major (`X.x.x`)**: Breaking changes to the API or core architecture.

### 2. Update Version Numbers
Update the version in the following files:
1.  `package.json` (Root)
2.  `fwber-frontend/package.json`
3.  `fwber-backend/composer.json` (optional, but good practice)

### 3. Update Changelog
Add an entry to `CHANGELOG.md` under the new version number.
- Format: `## [Version] - YYYY-MM-DD`
- Categories: `### Added`, `### Changed`, `### Fixed`, `### Removed`.

## 🧪 Testing Standards
- **Backend**: Run `php artisan test` for unit/feature tests.
- **Frontend**: Run `npm run lint` and `npm run type-check`.
- **E2E**: Run `npx cypress run` for critical flows.

## 📝 Workflow
1.  **Check Status**: Read `PROJECT_STATUS.md`.
2.  **Plan**: Create a checklist.
3.  **Implement**: Write code.
4.  **Verify**: Run tests.
5.  **Version**: Bump version & update Changelog.
6.  **Document**: Update `PROJECT_STATUS.md`.
