# تنظیمات سراسری ← به‌ازای شرکت (R2)

| کلید | وضعیت |
|---|---|
| timezone، workDayStart/End | ✅ از قبل در جدول `settings` هر DB (settingsRegistry) → خودکار به‌ازای شرکت |
| allowedNetworkCidr | ✅ `tenantConfig.allowedNetworkCidr()`؛ شرکت جدید بدون مقدار = هیچ IP داخل شبکه نیست؛ legacy = config. (R5 آن را به policy کامل ارتقا می‌دهد) |
| miniAppUrl، لینک پنل (`panelLinks`) | ✅ `<PUBLIC_BASE_URL>/c/<slug>/` برای شرکت معمولی |
| راز نشست پنل | ✅ مشتق از (راز سراسری + id شرکت)؛ کوکی شرکت A در B نامعتبر |
| مسیر کوکی | ✅ `Path=/c/<slug>` (legacy: `/`) |
| telegramBotToken (۱۶ مصرف) | ✅ بات مشترک از env؛ اختصاصی رمزنگاری‌شده (AES-256-GCM) در `registry.bot_bindings` (کلید `ENGINE_ENCRYPTION_KEY`) |
| menu button بات (`bot/index.js`) | ⏳ هنوز `config.miniAppUrl` سراسری (باید هنگام setWebhook/provision به‌ازای شرکت تنظیم شود) |
| jobهای node-cron | ✅ fan-out روی همهٔ شرکت‌های فعال (`tenancy/fanOut.js`)؛ عبارت cron در حالت چندشرکتی **سراسری** (پیش‌فرض رجیستری/.env) و تنظیم cron هر شرکت اثری ندارد |
| ai.* | ⏳ R8 |
| attachmentsDir، backup.* | ⏳ مسیر به‌ازای شرکت |

## ریسک‌های باز
- AsyncLocalStorage در callbackهای stream (آپلود پیوست): resolver عمداً بعد از `express.json()` است؛ مسیرهای multipart/stream باید با express واقعی تست شوند.
- 159 فایل تست قدیمی (نیازمند express/node-cron/…) در محیط ساخت اجرا نشدند؛ فقط روی سیستم شما با `npm ci && npm test`.

## R7 — بات چندشرکتی (پیاده‌شده)
- مسیر `POST /tg/webhook/:botId` (`shared` یا id شرکت). احراز با `X-Telegram-Bot-Api-Secret-Token` (هش + مقایسه ثابت‌زمان)، dedupe با `update_id`.
- بات مشترک: شرکت از `registry.telegram_index` (همگام با هر ذخیرهٔ کاربر)؛ بدون شرکت = پیام راهنما؛ چند شرکت = دکمهٔ انتخاب (`tsel:`) و ذخیرهٔ انتخاب.
- handlerهای `src/bot/**` دست‌نخورده؛ `bot.processUpdate` داخل `runWithTenant`. session بات به‌ازای شرکت جدا.
- ⏳ باقی: ثبت webhook در تلگرام (setWebhook) و `getMe` هنگام provisioning (R4)؛ نام نمایشی شرکت در دکمهٔ انتخاب (فعلاً slug)؛ جریان `/start join_<token>` برای کاربر ناشناس (R4)؛ پروکسی خروجی برای Telegram API.

## R4 — اتصال Hub ↔ Engine (پیاده‌شده در موتور)
- **مسیر شرکت:** زیردامنه `<slug>.<TENANT_BASE_DOMAIN>` (الزامی برای UI، چون رابط‌ها مسیرهای مطلق `/api` و `/admin` دارند). حالت `/c/<slug>` فقط برای API/تست است. زیردامنه‌های رزرو: www، api، hub، app، admin، mail، static، assets، tg، internal، status، platform.
- **API داخلی** (`/internal/v1`، فقط با `INTERNAL_API_SECRET` ≥۳۲ نویسه): `POST /tenants` (ساخت + owner + تنظیمات + بات؛ idempotent، ورودی بد = هیچ شرکتی ساخته نمی‌شود)، `PATCH /tenants/:id`، `PUT /tenants/:id/members` (همگام‌سازی مدیران؛ غیرفعال‌سازی نشست‌ها را باطل می‌کند)، `GET /tenants/:id/health`. امضا: HMAC-SHA256 روی method/path/timestamp/nonce/sha256(body)، انحراف ≤۳۰۰ثانیه، nonce یک‌بارمصرف.
- **SSO:** Hub لینک `https://<slug>.<domain>/admin/sso.html#token=…` می‌سازد (توکن در fragment؛ ≤۶۰ثانیه، یک‌بارمصرف با jti، وابسته به شرکت). صفحهٔ `public-admin/sso.html` توکن را POST می‌کند؛ کاربر باید با `hub_user_id` در DB شرکت وجود داشته و فعال باشد. `SSO_SECRET` جدا از `INTERNAL_API_SECRET`.
- migration ۰۵۲: ستون `users.hub_user_id`.
- توکن بات هر شرکت (initData، ورود پنل، notifier) از `tenantConfig.botToken()`؛ notifier بدون زمینهٔ شرکت ارسال نمی‌کند.
- Hub: `hub/backend/app/engine_signing.py` (stdlib) و `engine_http.py` (`HttpEngineClient`). سازگاری Python↔Node در `test/tenancy/crossLang.test.js` در هر دو جهت تأیید شده.

### ⏳ هنوز باقی
- **سیم‌کشی در Hub:** `routers/companies.py` هنوز `MockEngineClient` را صدا می‌زند؛ باید پس از ثبت شرکت `HttpEngineClient.provision_company` و پس از تغییر عضو/نقش `sync_members` و دکمهٔ «ورود به پنل» `sso_url` را صدا بزنند. (این بخش بدون fastapi/pytest در محیط ساخت قابل اجرا نبود؛ عمداً دست نخورد.)
- ثبت `setWebhook` تلگرام و `getMe` هنگام provisioning؛ تنظیم menu button بات به‌ازای شرکت.
- wildcard DNS/TLS و پراکسی که `Host` را حفظ کند.
