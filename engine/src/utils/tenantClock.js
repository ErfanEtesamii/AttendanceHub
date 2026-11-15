// «امروز» به وقت شرکت (R7c). فقط وقتی MULTI_TENANT روشن و شرکتِ جاری از نوع 'own' باشد منطقه‌ی زمانی شرکت اعمال می‌شود؛
// در حالت تک‌شرکتی و برای tenant قدیمی (legacy، Farazhonar) دقیقاً رفتار قبلی (تاریخ UTC / ساعت پروسه) حفظ می‌شود.
'use strict';

function tenantTimezone() {
  const config = require('../config');
  if (!config.multiTenant) return null;
  const t = require('../tenancy/context').currentTenant();
  if (!t || t.kind === 'legacy') return null;
  try { return require('../repositories/settingsRepository').getTimezone(); } catch (_) { return null; }
}

function ymdInTz(date, tz) {
  let zone = tz;
  try { new Intl.DateTimeFormat('en-CA', { timeZone: zone }); } catch (_) { zone = 'Asia/Tehran'; }
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

// YYYY-MM-DD «امروز» (یا لحظه‌ی داده‌شده)
function todayString(now = new Date()) {
  const tz = tenantTimezone();
  return tz ? ymdInTz(now, tz) : now.toISOString().slice(0, 10);
}

// Date که فیلدهای محلی‌اش (getFullYear/getMonth/getDate) برابر تاریخ شرکت است؛ برای توابعی مثل toJalaliFromDate که از getterهای محلی می‌خوانند.
function calendarDate(now = new Date()) {
  const tz = tenantTimezone();
  if (!tz) return now;
  const [y, m, d] = ymdInTz(now, tz).split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

module.exports = { todayString, calendarDate, ymdInTz, tenantTimezone };
