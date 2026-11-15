# AttendHub monorepo
- engine/ : Attendance System (Node) + لایهٔ چندشرکتی: tenancy، بات webhook، API داخلی، SSO (R1، R2، R4، R7 — سمت موتور)
- hub/    : AttendHub (Next.js + FastAPI)، پاکسازی‌شده؛ + engine_signing.py / engine_http.py (R4)
گام بعدی: سیم‌کشی HttpEngineClient در hub/backend/app/routers/companies.py (R4 سمت Hub) و ظاهر مشترک (R3).
جزئیات و موارد باز: engine/docs/TENANT_CONFIG.md. تست‌ها: در engine/ دستور `npm ci && npm test`.

## Quality gate (R11)
`./quality-gate.sh` runs every check whose tools are installed and lists the rest as NOT VERIFIED (never as passed). Before a demo, run `npm ci` in `engine/` and `hub/frontend/`, `pip install -r hub/backend/requirements.txt`, and re-run until nothing is under NOT VERIFIED or FAILED.

## محدودیت‌ها
فهرست کامل و صادقانه‌ی محدودیت‌های ذاتی و کاهش ریسک: `docs/LIMITATIONS.md`.

## اجرای محلی با یک دستور
`./install.sh` (لینوکس/مک) یا `.\install.ps1` (ویندوز) — نیازمند Docker. سایت روی http://localhost:3000. با `--with-engine` / `-WithEngine` موتور حضور هم بالا می‌آید. توقف: `--stop`، لاگ: `--logs`، حذف کامل: `--reset`.
