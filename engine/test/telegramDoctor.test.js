require('./helpers/testEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const { diagnose } = require('../scripts/telegram-doctor');

const TOKEN = ['123456789', 'A'.repeat(35)].join(':');
const ENV = { TELEGRAM_BOT_TOKEN: TOKEN, PUBLIC_BASE_URL: 'https://tg.example.com/', SHARED_WEBHOOK_SECRET: 's'.repeat(32), TELEGRAM_BOT_USERNAME: '@my_bot' };
const fakeTg = (state) => async (url, o) => {
  const method = url.split('/').pop(); state.calls.push(method);
  const body = JSON.parse(o.body || '{}');
  const reply = (v) => ({ json: async () => v });
  if (method === 'getMe') return reply(state.me || { ok: true, result: { username: 'my_bot' } });
  if (method === 'getWebhookInfo') return reply({ ok: true, result: { url: state.url || '', pending_update_count: state.pending || 0, last_error_message: state.err } });
  if (method === 'setWebhook') { state.set = body; state.url = body.url; return reply({ ok: true }); }
};

test('پیکربندی ناقص: همه‌ی مشکل‌ها گزارش می‌شود و به تلگرام درخواستی نمی‌رود', async () => {
  const st = { calls: [] };
  const r = await diagnose({ env: { PUBLIC_BASE_URL: 'http://localhost:3100', SHARED_WEBHOOK_SECRET: 'short' }, fetchImpl: fakeTg(st) });
  assert.equal(r.ok, false); assert.equal(st.calls.length, 0);
  assert.equal(r.out.filter((x) => x.level === 'fail').length, 3);
});

test('webhook درست: ok؛ webhook نادرست: fail و با --fix اصلاح می‌شود (secret_token ارسال می‌شود)', async () => {
  const good = { calls: [], url: 'https://tg.example.com/tg/webhook/shared' };
  assert.equal((await diagnose({ env: ENV, fetchImpl: fakeTg(good) })).ok, true);
  const bad = { calls: [] };
  assert.equal((await diagnose({ env: ENV, fetchImpl: fakeTg(bad) })).ok, false);
  const fixed = { calls: [] };
  const r = await diagnose({ env: ENV, fetchImpl: fakeTg(fixed), fix: true });
  assert.equal(r.ok, true); assert.equal(fixed.set.secret_token, ENV.SHARED_WEBHOOK_SECRET); assert.equal(fixed.set.url, 'https://tg.example.com/tg/webhook/shared');
});

test('توکن نامعتبر/شبکه‌ی قطع/یوزرنیم ناهمخوان/خطای تحویل؛ و توکن هرگز در خروجی نیست', async () => {
  const rejected = await diagnose({ env: ENV, fetchImpl: fakeTg({ calls: [], me: { ok: false, description: 'Unauthorized' } }) });
  assert.equal(rejected.ok, false);
  const net = await diagnose({ env: ENV, fetchImpl: async (u) => { throw new Error(`fetch failed ${u}`); } });
  assert.equal(net.ok, false); assert.match(net.out.at(-1).msg, /api\.telegram\.org/);
  const warn = await diagnose({ env: { ...ENV, TELEGRAM_BOT_USERNAME: 'other_bot' }, fetchImpl: fakeTg({ calls: [], url: 'https://tg.example.com/tg/webhook/shared', err: 'Connection refused', pending: 99 }) });
  assert.equal(warn.ok, true); assert.equal(warn.out.filter((x) => x.level === 'warn').length, 3);
  for (const res of [rejected, net, warn]) assert.ok(!JSON.stringify(res).includes(TOKEN));
});
