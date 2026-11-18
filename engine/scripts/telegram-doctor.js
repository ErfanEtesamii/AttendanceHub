#!/usr/bin/env node
// عیب‌یابی بات مشترک: توکن، آدرس عمومی HTTPS، راز webhook و وضعیت واقعی webhook در تلگرام.
// هرگز توکن را چاپ نمی‌کند. اجرا:  node scripts/telegram-doctor.js [--fix]   (--fix: webhook را ثبت/اصلاح می‌کند)
'use strict';

const TOKEN_RE = /^\d{6,12}:[A-Za-z0-9_-]{30,50}$/;

async function diagnose({ env, fetchImpl = globalThis.fetch, fix = false }) {
  const out = [];
  const add = (level, msg) => out.push({ level, msg }); // level: ok | warn | fail
  const token = env.TELEGRAM_BOT_TOKEN || env.SHARED_BOT_TOKEN || '';
  const base = String(env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
  const secret = env.SHARED_WEBHOOK_SECRET || '';
  let ready = true;

  if (!token) { add('fail', 'TELEGRAM_BOT_TOKEN تنظیم نشده است (توکن را از @BotFather بگیرید).'); ready = false; }
  else if (!TOKEN_RE.test(token)) { add('fail', 'قالب TELEGRAM_BOT_TOKEN درست نیست (باید مثل 123456789:AAA… باشد؛ فاصله/کوتیشن اضافه نباشد).'); ready = false; }
  else add('ok', 'قالب توکن درست است.');
  if (!/^https:\/\/[^/\s]+/.test(base)) { add('fail', 'PUBLIC_BASE_URL باید آدرس عمومی با https باشد (تلگرام فقط به HTTPS معتبر webhook می‌فرستد؛ در توسعه از tunnel مثل cloudflared استفاده کنید).'); ready = false; }
  else if (/localhost|127\.0\.0\.1|\.local(\/|$)/.test(base)) { add('fail', 'PUBLIC_BASE_URL به localhost اشاره می‌کند؛ تلگرام آن را نمی‌بیند.'); ready = false; }
  else add('ok', 'آدرس عمومی HTTPS است.');
  if (secret.length < 24) { add('fail', 'SHARED_WEBHOOK_SECRET باید حداقل ۲۴ نویسه باشد (deploy/gen-secrets.sh بسازد).'); ready = false; }
  else add('ok', 'راز webhook به‌اندازه‌ی کافی بلند است.');
  if (!ready) return { ok: false, out };

  const call = async (method, body) => {
    try {
      const r = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(10000) });
      return await r.json();
    } catch (e) { return { ok: false, description: 'network' }; } // پیام خام fetch حاوی URL (=توکن) است؛ نمی‌گذاریم چاپ شود
  };
  const me = await call('getMe');
  if (!me.ok) { add('fail', me.description === 'network' ? 'اتصال به api.telegram.org برقرار نشد (فیلترینگ/پراکسی/DNS؟).' : 'تلگرام توکن را نپذیرفت (توکن اشتباه یا ابطال‌شده).'); return { ok: false, out }; }
  add('ok', `توکن معتبر است: @${me.result.username}`);
  if (env.TELEGRAM_BOT_USERNAME && env.TELEGRAM_BOT_USERNAME.replace(/^@/, '') !== me.result.username) add('warn', `TELEGRAM_BOT_USERNAME (${env.TELEGRAM_BOT_USERNAME}) با نام واقعی بات (@${me.result.username}) فرق دارد؛ لینک‌های شروع خراب می‌شوند.`);

  const want = `${base}/tg/webhook/shared`;
  let info = await call('getWebhookInfo');
  let good = info.ok && info.result.url === want;
  if (!good && fix) {
    const r = await call('setWebhook', { url: want, secret_token: secret, allowed_updates: ['message', 'callback_query', 'my_chat_member'], max_connections: 20 });
    if (r.ok) { add('ok', 'webhook ثبت/اصلاح شد.'); info = await call('getWebhookInfo'); good = info.ok && info.result.url === want; }
    else { add('fail', `ثبت webhook ناموفق بود: ${String(r.description || '').slice(0, 120)}`); return { ok: false, out }; }
  }
  if (!info.ok) { add('fail', 'خواندن وضعیت webhook ممکن نشد.'); return { ok: false, out }; }
  if (!good) { add('fail', info.result.url ? 'webhook روی آدرس دیگری ثبت شده است؛ با --fix اصلاح کنید.' : 'webhook ثبت نشده است؛ با --fix ثبت کنید (یا موتور را یک‌بار بالا بیاورید).'); return { ok: false, out }; }
  add('ok', 'webhook روی آدرس درست ثبت است.');
  if (info.result.last_error_message) add('warn', `آخرین خطای تلگرام هنگام تحویل: ${String(info.result.last_error_message).slice(0, 120)}`);
  if ((info.result.pending_update_count || 0) > 50) add('warn', `${info.result.pending_update_count} پیام در صف است؛ موتور یا مسیر شبکه کند/خاموش است.`);
  return { ok: !out.some((x) => x.level === 'fail'), out };
}

module.exports = { diagnose, TOKEN_RE };

if (require.main === module) {
  diagnose({ env: process.env, fix: process.argv.includes('--fix') }).then(({ ok, out }) => {
    for (const { level, msg } of out) console.log(`${{ ok: '✔', warn: '⚠', fail: '✘' }[level]} ${msg}`);
    process.exit(ok ? 0 : 1);
  });
}
