const test = require('node:test');
const assert = require('node:assert/strict');
const { matches, partsInTz, isValid } = require('../../src/tenancy/cronMatch');
const { createMinuteTicker } = require('../../src/tenancy/minuteTicker');

const P = (minute, hour, dom = 1, month = 1, dow = 0) => ({ minute, hour, dom, month, dow });

test('cronMatch: ساده، step، بازه، لیست، نام‌ها', () => {
  assert.ok(matches('0 17 * * *', P(0, 17)));
  assert.ok(!matches('0 17 * * *', P(1, 17)));
  assert.ok(matches('*/5 8-12 * * *', P(35, 9)) && !matches('*/5 8-12 * * *', P(35, 13)) && !matches('*/5 8-12 * * *', P(36, 9)));
  assert.ok(matches('0,30 9 * * mon-fri', P(30, 9, 1, 1, 3)) && !matches('0,30 9 * * mon-fri', P(30, 9, 1, 1, 6)));
  assert.ok(matches('0 8 * * 7', P(0, 8, 1, 1, 0)), '۷ = یکشنبه');
  assert.ok(matches('5 10 0 * * *', P(10, 0)), 'شش‌بخشی: ثانیه نادیده');
});

test('cronMatch: dom و dow هر دو محدود ⇒ OR (cron کلاسیک)', () => {
  assert.ok(matches('0 3 1 * 6', P(0, 3, 1, 5, 2)), 'روز ۱ ماه');
  assert.ok(matches('0 3 1 * 6', P(0, 3, 9, 5, 6)), 'شنبه');
  assert.ok(!matches('0 3 1 * 6', P(0, 3, 9, 5, 2)));
});

test('cronMatch: نامعتبرها رد و partsInTz منطقه‌ی زمانی را رعایت می‌کند', () => {
  for (const bad of ['61 * * * *', '* * * *', 'a b c d e', '*/0 * * * *', '5-1 * * * *', '', null]) assert.equal(isValid(bad), false, String(bad));
  const d = new Date('2026-11-14T12:00:00Z');
  assert.deepEqual(partsInTz(d, 'Asia/Tehran'), { minute: 30, hour: 15, dom: 14, month: 11, dow: 6 });
  assert.equal(partsInTz(d, 'UTC').hour, 12);
  assert.equal(partsInTz(d, 'Not/AZone').hour, 15, 'منطقه‌ی نامعتبر ⇒ Asia/Tehran');
  assert.equal(partsInTz(new Date('2026-11-14T20:45:00Z'), 'Asia/Tehran').dom, 15, 'عبور از نیمه‌شب محلی');
});

function harness(tenants, { jobsFor } = {}) {
  const ran = [];
  const errors = [];
  const ticker = createMinuteTicker({
    forEachTenant: async (fn, { onError }) => { for (const t of tenants) { try { await fn(t); } catch (e) { onError(t, e); } } },
    buildJobs: () => jobsFor ? jobsFor() : [{ name: 'dailyReport', run: async () => 'x' }, { name: 'watchdog', run: async () => 'x' }],
    getBotProvider: () => null,
    wrapJob: (name, run) => async () => { ran.push(`${name}`); return run(); },
    getCronMap: (t) => t.cron, getTimezone: (t) => t.tz, onError: (t, e) => errors.push([t.id, e.message]),
  });
  return { ticker, ran, errors };
}

test('هر شرکت با cron و timezone خودش: فقط سررسیدها اجرا می‌شوند', async () => {
  const A = { id: 'a', tz: 'Asia/Tehran', cron: { dailyReport: '0 17 * * *', watchdog: '*/5 * * * *' } };
  const B = { id: 'b', tz: 'UTC', cron: { dailyReport: '0 17 * * *', watchdog: '1 1 1 1 *' } };
  // 13:30Z = 17:00 در تهران؛ برای UTC ساعت ۱۳:۳۰ است
  const h = harness([A, B]);
  await h.ticker.tick(new Date('2026-11-14T13:30:00Z'));
  assert.deepEqual(h.ran, ['dailyReport', 'watchdog'], 'تهران: گزارش (۱۷:۰۰) + watchdog (دقیقه‌ی ۳۰)؛ UTC: هیچ');
  h.ran.length = 0;
  await h.ticker.tick(new Date('2026-11-14T17:00:30Z')); // ثانیه‌ی میانی گرد می‌شود
  assert.deepEqual(h.ran, ['watchdog', 'dailyReport'], 'تهران ۲۰:۳۰: watchdog A؛ UTC ۱۷:۰۰: گزارش B');
});

test('cron نامعتبر یک شرکت گزارش می‌شود و بقیه‌ی Jobها/شرکت‌ها ادامه می‌دهند؛ Job خراب بقیه را نمی‌اندازد', async () => {
  const A = { id: 'a', tz: 'UTC', cron: { dailyReport: 'garbage', watchdog: '* * * * *' } };
  const B = { id: 'b', tz: 'UTC', cron: { dailyReport: '* * * * *', watchdog: '* * * * *' } };
  const h = harness([A, B]);
  await h.ticker.tick(new Date('2026-11-14T10:00:00Z'));
  assert.deepEqual(h.ran, ['watchdog', 'dailyReport', 'watchdog']);
  assert.equal(h.errors.length, 1);
  assert.match(h.errors[0][1], /dailyReport/);
});

test('tick هم‌پوشان: دقیقه‌ها در صف می‌مانند، تکراری یک‌بار، و صف محدود است', async () => {
  let release; const gate = new Promise((r) => { release = r; });
  const ran = [];
  const ticker = createMinuteTicker({
    forEachTenant: async (fn) => fn({ id: 'a' }),
    buildJobs: () => [{ name: 'j', run: async () => { ran.push(1); if (ran.length === 1) await gate; } }],
    getBotProvider: () => null, wrapJob: (n, run) => run, getCronMap: () => ({ j: '* * * * *' }), getTimezone: () => 'UTC', maxQueue: 2, log: () => {},
  });
  const p1 = ticker.tick(new Date('2026-11-14T10:00:00Z'));
  assert.equal(ticker.isRunning(), true);
  ticker.tick(new Date('2026-11-14T10:01:10Z'));
  ticker.tick(new Date('2026-11-14T10:01:50Z')); // همان دقیقه ⇒ دوباره صف نمی‌شود
  assert.equal(ticker.pending(), 1);
  ticker.tick(new Date('2026-11-14T10:02:00Z'));
  ticker.tick(new Date('2026-11-14T10:03:00Z')); // صف پر (۲) ⇒ قدیمی‌ترین حذف
  assert.equal(ticker.pending(), 2);
  release(); await p1;
  assert.equal(ran.length, 3, 'یکی در حال اجرا + دو دقیقه‌ی باقی‌مانده در صف');
});
