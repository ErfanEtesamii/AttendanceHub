# Changelog

All notable changes to this project are documented in this file.

## [Unreleased]

### Added
- Authentication foundation: cookie-only sessions, Argon2id passwords, refresh-token rotation, OTP provider abstraction, password reset path, rate limiting, migrations, and initial auth UI.
- Public landing page and initial about, contact, terms, and privacy pages.
- Public SEO routes and global loading, error, and not-found states.
- Initial company onboarding wizard, multi-tenant company models, memberships, and attendance-policy API.
- CIDR/IP and location-radius attendance policy primitives with boundary tests.
- Tenant-scoped attendance-policy test endpoint and initial administrator test screen.
- Shared and dedicated bot configuration, with server-side encryption of dedicated tokens and redacted bot-health status.
- Faraz Honar idempotent seed, platform-admin CLI/API, and an explicit mock attendance-engine adapter boundary.
- Company member role management, audit-log view, and a dashboard that lists a signed-in user's companies.
- Default security headers and no-store caching for backend API responses.
- OTP cooldown/hourly limits, verified-email sessions, refresh reuse revocation, logout-all, profile preferences, and username login.
- Trusted-proxy client-IP resolution, CSRF origin fallback checks, request body limits, frontend CSP, normalized policy targets, invitation revocation, and member status controls.
- PostgreSQL-backed authentication rate limits, second-factor OTP login, a short-lived httpOnly login challenge, and PostgreSQL migration round-trip checks.
- Legacy attendance policy backfill, CIDR width checks, real-IP policy test, and location fix freshness checks.
- Company onboarding drafts, slug availability, persisted work calendars, platform review controls, a five-step registration flow, and dedicated bot identity checks through Telegram `getMe`.
- Automatic session renewal through a short-lived access cookie and a non-authorizing session hint; server-side guards for dashboard, company admin, and platform pages; platform search and settings UI.
- Role-ceiling checks for invitations and role changes, tenant-scoped manager assignment, ownership transfer with password confirmation, and SMTP invitation delivery without token logging.
- Telegram Mini App signature verification, hashed single-use account links, signed webhook processing, company discovery, and production dedicated-bot webhook registration.
- Client-side QR for Telegram linking, editable work calendars and holidays, and a company setup checklist backed by stored activity.
- Company settings with ownership transfer and confirmed suspension/deletion; system-seeded companies remain protected from ordinary owners.
- Idempotent Faraz Honar seeding with calendar, pending verified-email owner invitation, and safe legacy slug migration.
- Company logo upload with server-side size and magic-byte checks, private file serving, and a persistent Compose volume.
- Leaflet location selection in the onboarding and policy screens, clearer privacy details, and pure advisory location-anomaly rules.
- PostgreSQL-backed cross-tenant route and role-read matrix checks, plus streamed request-body size enforcement.
- Server-side member search, role/status filters and pagination, Telegram connection indicator, and audit action/actor/date filters with pagination.

### Known gaps
- The onboarding map and logo upload, comprehensive tenant and browser E2E tests, and production deployment validation are still pending.
- Database row-level security is not enabled. A trusted ingress must sanitize forwarded IP headers before `TRUSTED_PROXIES` is enabled.

## [0.1.0] - 2026-10-24

### Added
- Phase 1 monorepo scaffold with Next.js, FastAPI, PostgreSQL, Docker Compose, health checks, startup validation, i18n message catalogues, theme foundation, lint/type/test commands, and CI.
