# AttendanceHub

A multi-company layer around the [Attendance-System](https://github.com/ErfanEtesamii/Attendance-System) engine. It lets several companies use the attendance service, each with its own configuration, behind one website.

This is a monorepo with two parts:

- `engine/`: the Attendance System (Node.js) plus the multi-company layer: tenancy, bot webhook, internal API and SSO.
- `hub/`: AttendHub, a Next.js frontend with a FastAPI backend, plus `engine_signing.py` and `engine_http.py` for talking to the engine.

> **Status: work in progress.** The next step is wiring `HttpEngineClient` into `hub/backend/app/routers/companies.py` (engine-side requests R1, R2, R4 and R7 are done; the Hub side of R4 and the shared look and feel, R3, are open). Details and open items: `engine/docs/TENANT_CONFIG.md`. The repository documents its own limits in `docs/LIMITATIONS.md`.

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

The original notes in this repository are written in Persian; the files under `docs/` and `engine/docs/` hold the detailed documentation.