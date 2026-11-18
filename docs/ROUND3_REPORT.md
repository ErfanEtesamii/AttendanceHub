# گزارش دور سوم

## انجام‌شده و تست‌شده
| بند | وضعیت | شواهد |
|---|---|---|
| ۱ باگ پلن | ✅ ریشه: `PLANS` import نشده بود | `tests/test_plan_api.py` (۶ تست؛ با برداشتن import، ۴ تا شکست می‌خورند) |
| ۷ SSO ۴۰۳ | ✅ trim/تأیید اتصال/لاگ دلیل/`--hub-user-id` | `hubUserId.test.js`، `ssoReject.test.js`، دو تست در `hubIntegration.test.js` |
| ۷ مسیر پس از ثبت | ✅ چک‌لیست ۶مرحله‌ای + گام بعدی | `tests/test_overview.py`؛ UI فقط typecheck/lint/build شده |
| ۴ دعوت ایمیلی | ✅ | `tests/test_invitations.py` (۱۰ تست) |
| ۵ OTP | ✅ (پیامک: provider ها نادیده‌ی زنده) | `tests/test_phone_otp.py` (۱۴ تست) |
| ۶ چت‌بات | ✅ | `tests/test_assistant.py` (۲۸ تست) + `engine/test/guideKb.test.js` |
| ۲ بات مشترک | ✅ بخش اتصال کارمند و ابزار عیب‌یابی | `botJoin.test.js`، `telegramDoctor.test.js`، `tests/test_internal_join.py` |

## لایه‌های دسترسی (درخواست بعدی)
✅ پنل مالک سیستم، مالک مجازی در هر شرکت، سقف‌های سفارشی، ورود هر نقش به پنل خودش: `tests/test_platform_layer.py` (۱۱ تست) + تست SSO نقش‌ها در موتور. ⚠ UI در مرورگر دیده نشده؛ «بله» هنوز دکمه‌ی غیرفعال است؛ ورود مالک سیستم به موتور با زنجیره‌ی واقعی SSO آزموده نشده (فقط با engine جعلی).

## یافته‌ی مهم بند ۲
webhook هر بات (مشترک یا اختصاصی) به **موتور** ثبت می‌شود، ولی منطق «لینک جوین» فقط در Hub بود و telegram_user_id هرگز به موتور نمی‌رسید؛ یعنی کارمندِ متصل‌شده با لینک در موتور ناشناس می‌ماند. با پل امضاشده‌ی موتور←Hub (`HUB_BASE_URL` + `INTERNAL_API_SECRET`) رفع شد.

## انجام نشد
- **بله (§3):** پیاده نشد. طرح پیشنهادی: ستون `channel`/جدول هویت به‌ازای پلتفرم، `baseApiUrl=https://tapi.bale.ai` در `node-telegram-bot-api`، انتخاب کانال در Hub، و کلاینت جداگانه‌ی بات برای هر پلتفرم. باید جدا و با تست طراحی شود.
- بخش «بات مشترک» از Hub UI (فرم توکن مشترک، وضعیت webhook در صفحه‌ی بات) و ویجت چت در پنل موتور (اختیاری در پرامپت) انجام نشد.
- اسکرین‌شات/آزمون مرورگر (Playwright) انجام نشد؛ UI فقط با `tsc`، `eslint` و `next build` بررسی شد و در مرورگر دیده نشده است.

## تأییدنشده
- فراخوانی‌های **Kavenegar و Ghasedak** و ارسال به `api.telegram.org` از این محیط اجرا نشدند؛ پیش از production یک پیامک/webhook واقعی آزمایش شود.
- ارسال SMTP واقعی آزموده نشد (فقط sender جعلی و Mailpit در compose).
- LLM اختیاری چت‌بات فقط با mock آزموده شده است.

## تغییر رفتار
- دعوت عضو فعلی اکنون ۴۰۹ (`already_member`) می‌دهد؛ تست قدیمی `test_auth_api` متناسب شد.
- ساخت شرکت نیاز به موبایل تأییدشده دارد؛ production بدون `SMS_PROVIDER`/`SMS_API_KEY` بالا نمی‌آید.
- `DELETE /invitations/{id}` اکنون لغو نرم است (وضعیت `revoked`) نه حذف سطر.
- migrationهای جدید: `0023_invitation_lifecycle`، `0024_phone_verification`.
