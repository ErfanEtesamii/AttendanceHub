# Changelog

All notable changes to this project are documented in this file.

## Round 3 — 2026-11-17

### Fixed
- **صفحه‌ی «پلن و ارتقا» (`fetch failed`/۵۰۰):** `PLANS` در `companies.py` import نشده بود (NameError). حالا import شده، `GET /plan` فقط owner/admin، درخواست ارتقای تکراری idempotent است. تست رگرسیون (با mutation-check) اضافه شد.
- **SSO ۴۰۳ پس از ایمپورت داده‌ی قدیمی:** `hub_user_id` بدون trim/اعتبارسنجی ذخیره می‌شد و اتصال بعد از نوشتن تأیید نمی‌شد. حالا `normalizeHubUserId` + `linkHubUser` (با خواندن دوباره)، پرچم `--hub-user-id` در `importLegacyData`، هشدار صریح اگر اتصال نشد، لاگ `sso_rejected` با دلیل دقیق (بدون شناسه‌ی خام) و پیام راهنما در صفحه‌ی SSO.
- تست قدیمی `test_policy_entries` با سقف پلن free ناسازگار بود (پلن team گرفت).

### Added
- **دعوت ایمیلی (§4):** دعوت گروهی (تا ۱۰۰ ایمیل) با نتیجه‌ی هر ردیف (ارسال/ارسال نشد/ردشد + دلیل)، دپارتمان و مدیر مستقیم، ایمیل HTML راست‌چین + متن ساده، وضعیت‌ها (ارسال‌شده/پذیرفته/منقضی/لغو/ارسال نشد)، ارسال مجدد (توکن جدید، cooldown ۶۰ ثانیه، ۵ بار در ساعت)، لغو نرم، جلوگیری از دعوت عضو فعلی/تکراری، ایندکس یکتای دعوت باز، صفحه‌ی عمومی `/invite` (ساخت حساب با ایمیل قفل‌شده، ورود خودکار، همگام‌سازی با موتور). Mailpit برای dev.
- **OTP اجباری (§5):** تأیید موبایل با پیامک (Kavenegar/Ghasedak/console)، فقط digest ذخیره می‌شود، انقضا ۵ دقیقه، ۵ تلاش، cooldown، سقف به‌ازای شماره/کاربر/IP، پاسخ یکسان (بدون enumeration)، ساخت شرکت بدون ایمیل **و** موبایل تأییدشده ۴۰۳ می‌دهد. سقف روزانه‌ی OTP ایمیل. production بدون SMS_PROVIDER بالا نمی‌آید.
- **چت‌بات راهنما (§6):** `POST /api/v1/assistant/ask` + ویجت شناور؛ پایگاه دانش نسخه‌دار (Hub دستی + پنل موتور تولیدشده از `panelGuide`)، فیلتر نقش، جست‌وجوی فارسی با تحمل غلط، «نمی‌دانم» صادقانه، LLM اختیاری، تست پوشش همه‌ی صفحه‌ها و منوها و تست همگام‌بودن فایل تولیدشده.
- **مسیر پس از ثبت (§7):** چک‌لیست ۶مرحله‌ای با نوار پیشرفت، «گام بعدی»، وضعیت‌های خطا و اتصال کارمندان.
- **پل لینک جوین بات (§2):** webhook بات فقط به موتور می‌رود، پس لینک `/start join_…` هرگز به Hub نمی‌رسید و telegram_user_id به موتور نمی‌رفت. حالا موتور توکن را با درخواست امضاشده به `POST /api/v1/internal/telegram/join` می‌دهد و کاربر همان شرکت را متصل می‌کند؛ resync آیدی تلگرام را هم ترمیم می‌کند. `scripts/telegram-doctor.js` برای عیب‌یابی.

### Access layers (Round 3b)
- **پنل مالک سیستم** (`/platform`): خوش‌آمدگویی، آمار، موارد نیازمند توجه، فهرست شرکت‌ها، صفحه‌ی مدیریت هر شرکت (پلن، سقف‌های سفارشی، بات‌ها، تعلیق، ورود به پنل حضور)، تنظیمات پلتفرم. مالک سیستم در هر شرکت نقش مالک دارد بدون عضو شدن. `PLATFORM_OWNER_EMAIL` ایمیل تأییدشده را مالک سیستم می‌کند.
- سقف‌های سفارشی هر شرکت (`limit_overrides`, migration `0025`) روی دعوت‌ها، سیاست و موتور اعمال می‌شود.
- هر نقش (مالک/مدیر/HR/سرپرست/کارمند) پنل مخصوص خودش را از داشبورد باز می‌کند (`panel.enter`). مستند: `docs/ACCESS_LAYERS.md`.

### Not done in this round
- **بله (§3)** پیاده نشد؛ جزئیات و طرح در `docs/ROUND3_REPORT.md`.

## Unreleased — UI بازطراحی بر پایه‌ی موتور
- CSS واقعی موتور (۶۵ فایل) و کیت کامپوننت مشترک (AppShell، Card، Stat، Badge، Modal/ConfirmDialog، Tabs، Toast، Skeleton) جایگزین Tailwind شد.
- همه‌ی صفحات داشبورد، پنل شرکت، ویزارد ثبت شرکت (خطای هر فیلد، ویرایش در بازبینی)، پلتفرم، ورود/ثبت‌نام و خطا/۴۰۴ با UI موتور بازنویسی شدند؛ لندینگ از نو طراحی شد: هیرو با تابلوی زنده‌ی حضور، انتخاب روش ثبت حضور، امکانات، پلن‌ها، نشان و آیکن برند.
- ایمپورت: مراحل، drag-and-drop، `.xlsx`. CSP: `script-src 'unsafe-inline'` (قبل از production باید nonce شود).
- نصب: `install.sh` / `install.ps1`، fallback به `npm install` در Dockerfileها، `ENGINE_PANEL_ORIGIN_TEMPLATE`.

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

## R3 — طراحی مشترک
- `app/tokens.css` کپی یکسان `engine/public/css/tokens.css` (منبع واحد؛ `hub/scripts/sync-tokens.sh [--check]`)، فونت Vazirmatn self-hosted، `globals.css` جدید (فرم/دکمه/کارت/جدول)، تم تیره/روشن با `public/theme-init.js` (CSP اسکریپت inline را نمی‌پذیرد) و `ThemeToggle`.
- تأیید نشده: build و e2e (node_modules در محیط نبود)؛ ظاهر در مرورگر دیده نشد.
- R9: صفحه‌ی لندینگ جدید (hero، امکانات، گام‌ها، پلن‌ها، FAQ صادقانه). متن‌ها بدون مشتری/نظر ساختگی؛ قیمت وجود ندارد. در مرورگر دیده نشد.

## R3b — پوسته‌ی داشبورد
- سایدبار (`components/shell/sidebar.tsx`)، چیدمان `app/dashboard/layout.tsx` + `shell.css`، داشبورد جدید با کاشی آماری و کارت شرکت. دکمه‌ی «ورود به پنل حضور و غیاب» `POST /companies/{slug}/panel-link` را می‌زند و با آدرس SSO (token در fragment) به engine می‌رود؛ با ۵۰۳ (engine نبود) به پنل داخلی Hub برمی‌گردد. کارمند عادی دکمه ندارد.
- تأیید نشده: build/lint/ظاهر در مرورگر (node_modules نبود). صفحه‌های profile/settings/invitations/new هنوز با همان محتوای قبلی داخل پوسته نمایش داده می‌شوند.

## R6 — UI ایمپورت
- `/c/{slug}/admin/import`: انتخاب فایل CSV یا چسباندن متن، دانلود نمونه، پیش‌نمایش با خطای هر ردیف (فارسی)، تأیید و ارسال دعوت‌ها، گزارش ردیف‌های ایمیل‌ناموفق. لینک در منوی پنل شرکت.
- تأیید نشده: build و نمایش در مرورگر؛ پشتیبان نیازمند اجرای واقعی با سرور (فقط py_compile و تست منطق خالص).
- وضعیت واقعی بات: ساخت با webhook ناموفق ⇒ BotConfiguration.status=broken؛ bot/health با engine تطبیق داده می‌شود؛ صفحه‌ی بات پیام راهنما نشان می‌دهد. تأیید نشده (فقط py_compile و تست‌های MockTransport که با deps اجرا نشدند).
- platform: PATCH /platform/companies/{slug}/status ⇒ reconcile با engine (provision/suspend)؛ dedicated bot بعد از provision با تأیید ⇒ broken (re-save). تأیید نشده (py_compile؛ تست skip بدون deps).
- تغییر پلن توسط platform admin (endpoint + منوی پلن در /platform)، با رد تنزلِ نقض‌کننده و همگام‌سازی سقف با engine. تأیید نشده (py_compile؛ build نشده).

## Unreleased — small fixes
- Attendance policy (mode, all IP ranges, geofences) is pushed to the engine on company creation, policy update and reconcile (best-effort; reconcile repairs). Mode `any` is not representable in the Hub.
- Company overview shows plan usage vs. limits with a near-limit warning.
- Employee import accepts `.xlsx` (first sheet, values only, strict size/zip-bomb limits; legacy `.xls` unsupported).
- Dashboard pages: removed double padding; registration form has a progress bar.
- UI: new `app/ui.css` ports the engine panel look (cards, buttons, fields, badges, two-panel login card, floating rail, topbar for company/platform pages) and restyles legacy Tailwind markup; `bg-white` forms no longer break in dark theme. Not built/visually checked in a real Next build.
- CSP: allow script-src 'self' 'unsafe-inline' (Next hydration/streaming needs inline scripts; without it pages stay on the loading skeleton).
