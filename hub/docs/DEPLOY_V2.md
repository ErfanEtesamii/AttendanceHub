# استقرار نسخه‌ی یکپارچه (R10)

## معماری
`app.<DOMAIN>` = Hub · `<slug>.<DOMAIN>` = پنل و Mini App شرکت · `tg.<DOMAIN>` = webhook تلگرام · Hub↔Engine فقط روی شبکه‌ی داخلی docker (`http://engine:3100`، امضای HMAC).

## پیش‌نیاز
1. دامنه + رکورد DNS: `A  @`, `A  *` به IP سرور.
2. TLS wildcard فقط با DNS-01 ممکن است؛ `deploy/Dockerfile.caddy` نمونه‌ی Cloudflare است (توکن با دسترسی Zone.DNS:Edit).
3. SMTP واقعی (OTP در production با console رد می‌شود) و یک بات تلگرام مشترک (BotFather).

## راه‌اندازی
```
cd deploy
cp .env.prod.example .env.prod && ./gen-secrets.sh >> .env.prod   # سپس مقادیر خالی را پر کنید
docker compose --env-file .env.prod -f docker-compose.prod.yml up -d --build
```
webhook بات مشترک هنگام بالا آمدن engine خودکار ثبت می‌شود (`getMe` سپس `setWebhook` روی `https://tg.<DOMAIN>/tg/webhook/shared`)؛ نتیجه در لاگ engine است (`webhook بات مشترک ثبت شد` یا علت شکست). شکست، بالا آمدن سرور را متوقف نمی‌کند. بات اختصاصی هر شرکت را Hub از طریق `PUT /internal/v1/tenants/:id/bot` به engine می‌سپارد؛ engine اول webhook را در تلگرام ثبت می‌کند و فقط در صورت موفقیت binding را ذخیره می‌کند.

## چک‌لیست قبل از ارائه
- [ ] `npm ci && npm test` در engine (۲٬۶۰۰+ تست اصلی) سبز
- [ ] `pip install -r requirements.txt && pytest` در hub/backend سبز؛ `npm ci && npm run lint && npm run build` در hub/frontend
- [ ] `hub/scripts/sync-tokens.sh --check`
- [ ] ثبت‌نام ← ساخت شرکت ← «ورود به پنل» (SSO) ← ثبت ورود با بات
- [ ] از اینترنت: `https://<slug>.<DOMAIN>/internal/v1/tenants` باید ۴۰۴ بدهد
- [ ] پشتیبان‌گیری: volumeهای `postgres_data`، `engine_data` (شامل data/tenants و registry.db)، `logos_data`
- [ ] دوران راز‌ها طبق برنامه؛ `ENGINE_ENCRYPTION_KEY` را گم نکنید (توکن‌های بات اختصاصی بدون آن بازیابی نمی‌شوند)

## تأییدنشده / باز
- هیچ‌کدام از فایل‌های این بخش اجرا نشده‌اند (docker و اینترنت در محیط توسعه نبود)؛ فقط YAML پارس شد.
- تأیید یا تعلیق شرکت توسط platform admin اکنون engine را هم همگام می‌کند (provision اگر نبود، سپس status/plan/members). بات اختصاصیِ شرکتی که در `pending_review` ساخته شده بعد از تأیید `broken` می‌شود تا مالک توکن را دوباره ذخیره کند (راز webhook هرگز خام نگه داشته نمی‌شود). وضعیت بات اکنون واقعی است: اگر ثبت webhook هنگام ساخت شکست بخورد وضعیت `broken` می‌شود (audit: `bot.webhook_failed`) و `GET /bot/health` هم اگر engine هنوز روی بات مشترک باشد `broken` می‌دهد؛ صفحه‌ی بات پیام «توکن را دوباره ذخیره کنید» نشان می‌دهد.
- بدون اینترنت خروجی به api.telegram.org، ثبت webhook شکست می‌خورد.
- Jobها و «تاریخ امروز» (از جمله تاریخ رکورد تردد) برای شرکت‌های `own` به وقت timezone همان شرکت‌اند؛ چند محل کم‌اهمیت (محاسبه‌ی «n روز قبل» در برخی مسیرهای ادمین) هنوز با ساعت سرور است.
- cron را برای reconcile تنظیم کنید: `docker compose exec backend python scripts/reconcile_engine.py` هر ۱۵ دقیقه (هنوز در compose زمان‌بندی نشده).
- پرداخت و صفحه‌ی تغییر پلن (تغییر پلن فعلاً مستقیم در DB + resync).
