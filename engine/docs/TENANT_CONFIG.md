# تنظیمات سراسری ← به‌ازای شرکت (R2)

| کلید | وضعیت |
|---|---|
| timezone، workDayStart/End | ✅ از قبل در جدول `settings` هر DB (settingsRegistry) → خودکار به‌ازای شرکت |
| allowedNetworkCidr | ✅ `tenantConfig.allowedNetworkCidr()`؛ شرکت جدید بدون مقدار = هیچ IP داخل شبکه نیست؛ legacy = config. (R5 آن را به policy کامل ارتقا می‌دهد) |
| miniAppUrl، لینک پنل (`panelLinks`) | ✅ `<PUBLIC_BASE_URL>/c/<slug>/` برای شرکت معمولی |
| راز نشست پنل | ✅ مشتق از (راز سراسری + id شرکت)؛ کوکی شرکت A در B نامعتبر |
| مسیر کوکی | ✅ `Path=/c/<slug>` (legacy: `/`) |
| telegramBotToken (۱۶ مصرف) | ✅ بات مشترک از env؛ اختصاصی رمزنگاری‌شده (AES-256-GCM) در `registry.bot_bindings` (کلید `ENGINE_ENCRYPTION_KEY`) |
| menu button بات (`bot/index.js`) | ✅ `botRegistrar.js` هنگام ثبت webhook (provision/تعویض بات) با `tenantConfig.miniAppUrl()` همان شرکت تنظیم می‌شود؛ بات مشترک همچنان `config.miniAppUrl` سراسری |
| jobهای node-cron | ✅ fan-out روی همهٔ شرکت‌های فعال (`tenancy/fanOut.js`)؛ عبارت cron در حالت چندشرکتی **سراسری** (پیش‌فرض رجیستری/.env) و تنظیم cron هر شرکت اثری ندارد |
| ai.* | ⏳ R8 (engine کامل است؛ در Hub هنوز نمایش/تنظیم ندارد) |
| attachmentsDir، backup.* | ✅ `tenantConfig.attachmentsDir()`/`backupDir()`؛ هر شرکت زیرپوشه‌ی جدا (`<dir>/<tenant.id>`)، legacy/تک‌شرکتی بدون تغییر |

## ریسک‌های باز
- AsyncLocalStorage در callbackهای stream (آپلود پیوست): resolver عمداً بعد از `express.json()` است؛ مسیرهای multipart/stream باید با express واقعی تست شوند.
- 159 فایل تست قدیمی (نیازمند express/node-cron/…) در محیط ساخت اجرا نشدند؛ فقط روی سیستم شما با `npm ci && npm test`.

## R7 — بات چندشرکتی (پیاده‌شده و کامل)
- مسیر `POST /tg/webhook/:botId` (`shared` یا id شرکت). احراز با `X-Telegram-Bot-Api-Secret-Token` (هش + مقایسه ثابت‌زمان)، dedupe با `update_id`.
- بات مشترک: شرکت از `registry.telegram_index` (همگام با هر ذخیرهٔ کاربر)؛ بدون شرکت = پیام راهنما؛ چند شرکت = دکمهٔ انتخاب (`tsel:`) با **نام نمایشی شرکت** (`registry.name`؛ نبودنش = همان slug) و ذخیرهٔ انتخاب.
- handlerهای `src/bot/**` دست‌نخورده؛ `bot.processUpdate` داخل `runWithTenant`. session بات به‌ازای شرکت جدا.
- `setWebhook`+`getMe` هنگام provisioning (`botRegistrar.js`)، به‌دنبالش دکمهٔ منوی بات با Mini App همان شرکت (`setChatMenuButton`؛ شکستش غیرحیاتی است). جریان `/start join_<token>` برای کاربر ناشناس در `botHub.js` (`handleJoin`).
- پروکسی خروجی اختیاری برای `api.telegram.org`: `TELEGRAM_PROXY_URL` (فقط http/https؛ `undici.ProxyAgent` در `telegramApi.js`).
- باقی خارج از این بخش: wildcard DNS/TLS و پراکسی که `Host` را حفظ کند (زیرساخت استقرار، نه کد).

## R4 — اتصال Hub ↔ Engine (پیاده‌شده در موتور)
- **مسیر شرکت:** زیردامنه `<slug>.<TENANT_BASE_DOMAIN>` (الزامی برای UI، چون رابط‌ها مسیرهای مطلق `/api` و `/admin` دارند). حالت `/c/<slug>` فقط برای API/تست است. زیردامنه‌های رزرو: www، api، hub، app، admin، mail، static، assets، tg، internal، status، platform.
- **API داخلی** (`/internal/v1`، فقط با `INTERNAL_API_SECRET` ≥۳۲ نویسه): `POST /tenants` (ساخت + owner + تنظیمات + بات؛ idempotent، ورودی بد = هیچ شرکتی ساخته نمی‌شود)، `PATCH /tenants/:id`، `PUT /tenants/:id/members` (همگام‌سازی مدیران؛ غیرفعال‌سازی نشست‌ها را باطل می‌کند)، `GET /tenants/:id/health`. امضا: HMAC-SHA256 روی method/path/timestamp/nonce/sha256(body)، انحراف ≤۳۰۰ثانیه، nonce یک‌بارمصرف.
- **SSO:** Hub لینک `https://<slug>.<domain>/admin/sso.html#token=…` می‌سازد (توکن در fragment؛ ≤۶۰ثانیه، یک‌بارمصرف با jti، وابسته به شرکت). صفحهٔ `public-admin/sso.html` توکن را POST می‌کند؛ کاربر باید با `hub_user_id` در DB شرکت وجود داشته و فعال باشد. `SSO_SECRET` جدا از `INTERNAL_API_SECRET`.
- migration ۰۵۲: ستون `users.hub_user_id`.
- توکن بات هر شرکت (initData، ورود پنل، notifier) از `tenantConfig.botToken()`؛ notifier بدون زمینهٔ شرکت ارسال نمی‌کند.
- Hub: `hub/backend/app/engine_signing.py` (stdlib) و `engine_http.py` (`HttpEngineClient`). سازگاری Python↔Node در `test/tenancy/crossLang.test.js` در هر دو جهت تأیید شده.

### سیم‌کشی در Hub — انجام شده
`routers/companies.py` با `get_engine_client()`/`HttpEngineClient` واقعی کار می‌کند: ثبت شرکت → `provision_company` (+ نام نمایشی)، تغییر وضعیت/نقش عضو → `sync_members`/`push_member`، دکمهٔ «ورود به پنل» → `sso_url`، تغییر سیاست حضور → `patch_tenant`، تغییر نام شرکت → `patch_tenant(name=...)`. ثبت `setWebhook`/`getMe`/menu button هنگام provisioning هم در `botRegistrar.js` کامل است (بخش R7 بالا).

### ⏳ هنوز باقی
- wildcard DNS/TLS و پراکسی که `Host` را حفظ کند (زیرساخت استقرار).
