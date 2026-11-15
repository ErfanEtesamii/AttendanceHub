require('../helpers/testEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../../src/config');
const clock = require('../../src/utils/tenantClock');
const { runWithTenant } = require('../../src/tenancy/context');
const settingsRepository = require('../../src/repositories/settingsRepository');
const { todayDateString } = require('../../src/utils/serverTime');

// 23:30 UTC روز ۱۳ ⇒ توکیو (+۹) ۰۸:۳۰ روز ۱۴؛ تهران (+۳:۳۰) ۰۳:۰۰ روز ۱۴؛ نیویورک (−۵) ۱۸:۳۰ روز ۱۳
const NOW = new Date('2026-11-13T23:30:00Z');
const realGetTz = settingsRepository.getTimezone;
test.afterEach(() => { config.multiTenant = false; settingsRepository.getTimezone = realGetTz; });

test('ymdInTz: تاریخ محلی هر منطقه؛ منطقه‌ی نامعتبر ⇒ Asia/Tehran', () => {
  assert.equal(clock.ymdInTz(NOW, 'Asia/Tokyo'), '2026-11-14');
  assert.equal(clock.ymdInTz(NOW, 'Asia/Tehran'), '2026-11-14');
  assert.equal(clock.ymdInTz(NOW, 'America/New_York'), '2026-11-13');
  assert.equal(clock.ymdInTz(NOW, 'Bad/Zone'), '2026-11-14');
});

test('تک‌شرکتی: رفتار قبلی (UTC) بدون تغییر، حتی اگر timezone تنظیم باشد', () => {
  config.multiTenant = false;
  settingsRepository.getTimezone = () => 'Asia/Tokyo';
  assert.equal(clock.todayString(NOW), '2026-11-13');
  assert.equal(clock.calendarDate(NOW), NOW);
});

test('چندشرکتی: tenant از نوع own به وقت شرکت؛ legacy و بدون context ⇒ UTC', () => {
  config.multiTenant = true;
  settingsRepository.getTimezone = () => 'Asia/Tokyo';
  assert.equal(runWithTenant({ id: 'jp', kind: 'own' }, () => clock.todayString(NOW)), '2026-11-14');
  assert.equal(runWithTenant({ id: 'fh', kind: 'legacy' }, () => clock.todayString(NOW)), '2026-11-13', 'Farazhonar دست‌نخورده');
  assert.equal(clock.todayString(NOW), '2026-11-13', 'بدون context');
  settingsRepository.getTimezone = () => { throw new Error('db'); };
  assert.equal(runWithTenant({ id: 'jp', kind: 'own' }, () => clock.todayString(NOW)), '2026-11-13', 'خطا ⇒ رفتار قبلی، نه کرش');
});

test('calendarDate: فیلدهای محلی برابر تاریخ شرکت (برای تقویم شمسی)', () => {
  config.multiTenant = true;
  settingsRepository.getTimezone = () => 'Asia/Tokyo';
  const d = runWithTenant({ id: 'jp', kind: 'own' }, () => clock.calendarDate(NOW));
  assert.deepEqual([d.getFullYear(), d.getMonth() + 1, d.getDate()], [2026, 11, 14]);
});

test('todayDateString از serverTime همان منطق را دارد', () => {
  config.multiTenant = true;
  settingsRepository.getTimezone = () => 'Asia/Tokyo';
  const real = Date;
  global.Date = class extends real { constructor(...a) { super(...(a.length ? a : [NOW.getTime()])); } static now() { return NOW.getTime(); } };
  try { assert.equal(runWithTenant({ id: 'jp', kind: 'own' }, () => todayDateString()), '2026-11-14'); } finally { global.Date = real; }
});
