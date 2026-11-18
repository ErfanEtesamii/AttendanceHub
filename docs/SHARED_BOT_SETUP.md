# راه‌اندازی بات مشترک (تلگرام)

1. در @BotFather بات بسازید (`/newbot`) و توکن را بگیرید.
2. در `.env.local` (یا `.env.prod`):
   - `SHARED_BOT_TOKEN=<توکن>` (در compose به `TELEGRAM_BOT_TOKEN` موتور می‌رسد)
   - `TELEGRAM_BOT_USERNAME=<نام بات بدون @>`
   - `PUBLIC_BASE_URL=https://<آدرس عمومی HTTPS موتور>` (در dev: tunnel مثل cloudflared؛ localhost کار نمی‌کند)
   - `SHARED_WEBHOOK_SECRET` (با `deploy/gen-secrets.sh`)
3. موتور را بالا بیاورید؛ webhook به‌صورت خودکار روی `PUBLIC_BASE_URL/tg/webhook/shared` ثبت می‌شود.
4. عیب‌یابی (توکن چاپ نمی‌شود):
   ```
   cd engine && node scripts/telegram-doctor.js          # فقط بررسی
   cd engine && node scripts/telegram-doctor.js --fix    # ثبت/اصلاح webhook
   ```
5. کارمند: در Hub از صفحه‌ی «حضور» لینک اتصال می‌گیرد؛ با باز کردن لینک، موتور آن را از Hub بازخرید می‌کند (`HUB_BASE_URL` در compose تنظیم شده) و تلگرام او به حساب شرکت وصل می‌شود.

اگر کارمند پیام «حساب شما در پنل هنوز ساخته نشده» دید: مدیر در Hub «همگام‌سازی مجدد» را بزند؛ آیدی تلگرام همان‌جا ترمیم می‌شود.
