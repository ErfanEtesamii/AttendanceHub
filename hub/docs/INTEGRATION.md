# Attendance-engine integration

AttendHub is the onboarding and tenant boundary, not the attendance-command engine.

1. Add a concrete implementation of `AttendanceEngineClient` in `backend/app/engine.py` for `provision_company`, `sync_policy`, `sync_members`, and `health`.
2. Resolve the company from a validated route and membership before calling it; never accept `company_id` from a request body.
3. Pass only the minimum necessary company-scoped data to the engine.
4. Keep the `MockEngineClient` as the development default until the external engine has an authenticated, audited contract.

Telegram bot tokens are never passed through browser APIs. Dedicated tokens are encrypted at rest; shared bots are configured with `SHARED_BOT_USERNAME`.

## Migration of the existing attendance engine

- Add `company_id` to every attendance, leave, mission, remote-work, and user-assignment table; backfill and validate tenant ownership before making the column required. Every engine query and unique key must include the tenant boundary.
- Move the global `ALLOWED_NETWORK_CIDR` into each company's attendance policy and IP range rows. Move the bot token from the engine's `.env` into the company's encrypted bot configuration (or the shared bot secret environment), and route Telegram updates by bot/company identity.
- Extend the old `networkRestriction` check to support `location` alongside IP: use the company geofence, radius, location accuracy, and fix freshness. A GPS reading is evidence provided by a client, not a tamper-proof proof of presence.
- Migrate SQLite data to PostgreSQL in a staged export/import with stable identifiers, timezone normalization, and tenant-scoped row-count reconciliation. Keep the engine behind `AttendanceEngineClient` while old and new systems are compared.
- The existing mission, remote-work, anti-fraud, and leave business rules may remain in the engine after tenant context is added. Their schema access, global configuration reads, and bot/network assumptions need adaptation; they are not copied into the onboarding service.
- Keep `MockEngineClient` until a real adapter has authentication, idempotent `provision_company`/`sync_policy`/`sync_members`, audit logs, failure handling, and per-company health.

# Telegram connection

For a shared bot, set `SHARED_BOT_USERNAME`, `SHARED_BOT_TOKEN`, and a random
`SHARED_WEBHOOK_SECRET` in the backend environment. Register its webhook with
Telegram at `https://<public-backend>/api/v1/telegram/webhook/shared`, passing
the same secret as `secret_token`. The public backend must use HTTPS. Do not
put the token or webhook secret in the frontend environment.

For dedicated bots, set `BACKEND_PUBLIC_URL` to the public HTTPS backend
origin. Creating or rotating a dedicated bot verifies its token with `getMe`,
generates a new webhook secret, and registers `setWebhook` before storing the
configuration. In production, missing public URL or failed registration
rejects the change.

An active member creates a 15-minute, single-use Telegram link from the
profile page. `/start join_<token>` in a private chat binds that Telegram user
to the member account. A new link revokes the previous unused link; the member
can also revoke it explicitly. `POST /api/v1/telegram/mini-app/discover` accepts
`bot_id` (`shared` or a dedicated company UUID) and Telegram `init_data`; it
returns active companies or `select_company` for multiple memberships.

The webhook and Mini App endpoints require Telegram credentials. Never expose
the raw bot token or webhook secret through an API response or log.

## R4 — wiring (Hub side)
- Env: ENGINE_BASE_URL, ENGINE_INTERNAL_SECRET (>=32), ENGINE_SSO_SECRET (>=32), TENANT_BASE_DOMAIN. All empty ⇒ Mock (old behaviour).
- Tenant id = str(company.id); slug = company.slug.
- `POST /companies` ⇒ best-effort provision (active companies only). Failure never blocks creation; audit `engine.provision_failed`; retry with `POST /companies/{slug}/engine/provision` (idempotent).
- `POST /companies/{slug}/panel-link` ⇒ `{url}` with SSO token in the fragment (<=60s, one-use). Requires company.read (employees get 404).
- Member accept / role change / status change / removal / ownership transfer ⇒ `push_member` (best-effort upsert; removal sends active=false). Suspend / delete company ⇒ `set_status`.
- Not yet: provisioning on pending_review approval, bulk re-sync job for drift (failed pushes are only logged), dedicated-bot webhook on engine, reactivation ⇒ set_status active.
- Verified here: py_compile only. fastapi/httpx/sqlalchemy are not installed in this sandbox, so run `pytest` locally (new tests: tests/test_engine_wiring.py).

## R6 — employee import
- `POST /companies/{slug}/members/import/preview` and `/commit` with `{csv_text}` (CSV only; export Excel as CSV UTF-8). Columns: email/ایمیل, name/نام, role/نقش; delimiter auto-detected; ≤500 rows, ≤256KB.
- Pure logic: `app/employee_import.py` (4 tests pass here). Endpoints are py_compile-checked only (no fastapi in sandbox).
- Commit re-validates, caps role at the caller's rank, skips existing members/pending invites, sends invitations per row (one failure doesn't roll back others), rate-limited 5/hour/company.
- Not yet: .xlsx upload, frontend UI (upload → preview table → confirm), template download.

## R8 — plans
- `app/plans.py` (free 10 اعضا/1 IP/1 geofence، team 50/5/5، business 500/50/20؛ پلن ناشناخته ⇒ free)، migration `0022_company_plan` (شرکت‌های seed ⇒ business)، `Company.plan`.
- اعمال در Hub: دعوت، ایمپورت (ردیف‌های اضافه `plan_limit`)، ساخت/ویرایش سیاست؛ `plan_limits` هنگام provision به engine می‌رود.
- تغییر پلن: `PATCH /platform/companies/{slug}/plan` (فقط platform admin؛ منوی «پلن» در `/platform`). تنزل پلنی که مصرف فعلی (اعضا + دعوت‌های باز، IP، محدوده) را نقض کند با 409 رد می‌شود؛ بعد از تغییر، reconcile سقف جدید را به engine می‌فرستد و در audit ثبت می‌شود.
- Not yet: پرداخت/صورتحساب، هشدار نزدیک سقف در UI.
- تأیید‌شده: تست‌های خالص plans (pytest) و تست engine. endpointهای Hub فقط py_compile.

## Reconcile (drift repair)
- `app/engine_reconcile.py`: برای هر شرکت active/suspended: اگر tenant در engine نیست ⇒ provision؛ سپس `PATCH {plan_limits, status}` و همگام‌سازی کامل اعضا (۲۰۰تایی؛ `active` از وضعیت عضویت). `pending_review` رد می‌شود؛ شرکت بدون owner فعال ⇒ خطا. یک شرکت خراب بقیه را متوقف نمی‌کند.
- اجرا: `POST /companies/{slug}/engine/resync` (owner/admin) یا cron: `python scripts/reconcile_engine.py` (مثلاً هر ۱۵ دقیقه؛ exit 1 اگر شرکتی خطا داشت؛ خروجی فقط slug و نام گام‌ها).
- تغییر پلن: ستون `companies.plan` را عوض کنید و resync بزنید؛ سقف جدید در engine هم اعمال می‌شود (engine: `PATCH plan_limits`، ۴۷ تست سبز).
- تأیید: منطق با stub تست شد (۳ تست)؛ اجرای واقعی با fastapi/sqlalchemy/httpx و engine زنده انجام نشده. نکته: حذف عضو در Hub فقط push غیرفعال می‌فرستد؛ عضو حذف‌شده‌ای که ردیفش در Hub نیست توسط reconcile غیرفعال نمی‌شود (لیست از Hub می‌آید).
