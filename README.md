# AttendanceHub

A multi-company layer around the [Attendance-System](https://github.com/ErfanEtesamii/Attendance-System) engine. It lets several companies use the attendance service, each with its own configuration, members and Telegram bot, behind one website.

This is a monorepo with two parts:

- `engine/`: the Attendance System (Node.js) plus the multi-company layer: tenancy, bot webhook, internal API and SSO.
- `hub/`: AttendHub, a Next.js frontend with a FastAPI backend, plus `engine_signing.py` and `engine_http.py` for talking to the engine.

> **Status: R1–R7 done**, including the Hub↔engine wiring (R4), the shared look and feel (R3), and the remaining per-company bot/storage polish (R7: bot menu button, display name, outbound Telegram proxy; per-company attachments/backups). Open: exposing the engine's `ai.*` settings in the Hub UI (R8 — the engine side is done). Details: `engine/docs/TENANT_CONFIG.md`. Known limits are listed honestly in `docs/LIMITATIONS.md`.

## What the Hub does

- **Company onboarding:** create a company, review an onboarding overview, manage the company profile and secure company logos, and verify a dedicated Telegram bot per company.
- **Members and roles:** invitations delivered by email, member management by tenant-scoped ids, protected member roles, and an SMS one-time-password flow.
- **Telegram linking:** link Telegram accounts through signed webhooks and QR codes, and a shared-bot join bridge for companies that do not run their own bot.
- **Attendance rules per company:** multiple attendance networks and geofences, location maps and advisory anomaly signals, and validation of attendance fixes.
- **Plans and administration:** plan upgrades, filtered and paged company administration data, and an audit of platform-level company status changes.
- **Help and onboarding:** an in-app help assistant and an onboarding flow for new companies.

## Security

- **Tenant isolation:** tenant authorization is centralized and covered by tests that enforce isolation between companies.
- **Sessions and auth:** hardened sessions with renewal of expired ones, database-backed rate limits, second-factor challenge protection and SSO.
- **Web protections:** a hardened frontend API proxy, CSRF origin checks, API request body size limits (including streamed bodies) and guarded private layouts.
- **Engine calls:** requests from the Hub to the engine are signed (`engine_signing.py`).
- **Documentation:** OWASP controls, deployment gaps and security decisions are documented, and `docs/LIMITATIONS.md` lists the inherent limits and risk mitigations.

## Quick start

Requires Docker.

```bash
./install.sh            # Linux / macOS
.\install.ps1           # Windows
```

The site runs at `http://localhost:3000`. Options: `--with-engine` / `-WithEngine` also starts the attendance engine, `--stop` stops it, `--logs` shows logs and `--reset` removes everything.

## Tests and quality gate

- Engine tests: run `npm ci && npm test` inside `engine/`.
- `./quality-gate.sh` runs every check whose tools are installed and lists the rest as **NOT VERIFIED** (never as passed). Before a demo, run `npm ci` in `engine/` and `hub/frontend/`, run `pip install -r hub/backend/requirements.txt`, and re-run until nothing is under NOT VERIFIED or FAILED.

## Notes

- The original working notes in this repository are written in Persian; the files under `docs/` and `engine/docs/` hold the detailed documentation.
- The Hub is designed to run in front of the Attendance-System engine; see that repository for the attendance features themselves (check-in, breaks, leave, payroll and so on).