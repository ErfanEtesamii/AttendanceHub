// سنجش بار چندشرکتی (Phase 1 / 1.6): N شرکت واقعی (هرکدام فایل SQLite خودش، از طریق connectionManager واقعی)
// ساخته می‌شود؛ سپس دو چیز اندازه‌گیری می‌شود:
//   الف) ثبت تردد هم‌زمان در N شرکت با هم (شبیه N کارمند که هم‌زمان در شرکت‌های مختلف تردد می‌زنند)
//   ب) اجرای یک job سراسری روی همهٔ شرکت‌ها به‌ترتیب (forEachTenant واقعیِ src/tenancy/index.js؛ همان مسیری که
//      scheduler واقعی استفاده می‌کند) — این دقیقاً همان ادعای docs/LIMITATIONS.md را عدد می‌دهد:
//      «Jobها پشت سر هم اجرا می‌شوند؛ با رشد تعداد شرکت‌ها تأخیر بالا می‌رود».
//
//   node scripts/load-test-tenancy.js --tenants=10,50,100,200,300 [--json]
//
// ⚠️ هیچ‌چیز روی دادهٔ واقعی نوشته نمی‌شود: همه‌چیز در یک پوشهٔ موقتِ سیستم ساخته و در پایان حذف می‌شود.

const fs = require('fs');
const os = require('os');
const path = require('path');

const argv = process.argv.slice(2);
const opt = (name, fallback) => { const hit = argv.find((a) => a.startsWith(`--${name}=`)); return hit ? hit.split('=')[1] : fallback; };
const TENANT_COUNTS = opt('tenants', '10,50,100,200,300').split(',').map((n) => parseInt(n, 10));
const AS_JSON = argv.includes('--json');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'attendance-load-'));
const dataDir = path.join(tmp, 'data');
fs.mkdirSync(dataDir, { recursive: true });

Object.assign(process.env, {
  NODE_ENV: 'test',
  MULTI_TENANT: 'true',
  TENANTS_DIR: path.join(dataDir, 'tenants'),
  REGISTRY_PATH: path.join(dataDir, 'registry.db'),
  DB_PATH: path.join(dataDir, 'unused-legacy.db'), // هیچ شرکتی kind=legacy ندارد؛ فقط برای معتبر بودن config
  ADMIN_SESSION_SECRET: 'load-test-session-secret-0123456789abcdef0123456789abcdef', // secret-scan:allow (مقدار ساختگی)
  TELEGRAM_BOT_TOKEN: '',
  TELEGRAM_BOT_USERNAME: 'load_test_bot',
  ALLOWED_NETWORK_CIDR: '127.0.0.0/8,::1/128,192.168.10.0/24',
  TRUST_PROXY: 'false',
});

const tenancy = require('../src/tenancy');
const usersRepository = require('../src/repositories/usersRepository');
const attendanceRepository = require('../src/repositories/attendanceRepository');
const { zonedTimeToUtc } = require('../src/utils/time');
const { todayDateString } = require('../src/utils/serverTime');

const TZ = 'Asia/Tehran';
const ms = (ns) => Number(ns) / 1e6;
const stats = (arr) => {
  const s = [...arr].sort((a, b) => a - b);
  const at = (p) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
  return { min: s[0], p50: at(0.5), p95: at(0.95), max: s[s.length - 1] };
};

async function provisionTenants(count, startAt) {
  const registry = tenancy.getRegistry();
  const ids = [];
  for (let i = startAt; i < startAt + count; i += 1) {
    const id = `t-${String(i).padStart(6, '0')}`;
    registry.create({ id, slug: id, kind: 'own', name: `شرکت بار ${i}` });
    ids.push(id);
    // اولین getDb() هر شرکت را «تنبل» باز و migrate می‌کند؛ اینجا عمداً زودتر این هزینه را
    // جلو می‌کشیم و یک کارمند می‌سازیم تا اندازه‌گیریِ خودِ ثبت تردد با هزینهٔ باز شدن DB قاطی نشود.
    await tenancy.runWithTenant(registry.getById(id), async () => {
      usersRepository.createUser({ telegramUserId: `9${i}`, fullName: `کارمند ${i}`, personnelCode: `E${i}`, department: 'تست', role: 'employee' });
    });
  }
  return ids;
}

async function benchConcurrentCheckins(ids, round) {
  // یک تاریخ تازه برای هر دور (حتی وقتی شرکت‌های قبلی تکرار می‌شوند) تا UNIQUE(user_id, record_date) برخورد نکند.
  const today = (() => { const d = new Date(`${todayDateString()}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - round); return d.toISOString().slice(0, 10); })();
  const times = [];
  const t0 = process.hrtime.bigint();
  await Promise.all(ids.map((id) => (async () => {
    const t = process.hrtime.bigint();
    await tenancy.runWithTenant(tenancy.getRegistry().getById(id), async () => {
      const user = usersRepository.listUsers()[0];
      attendanceRepository.createManual({ userId: user.id, recordDate: today, checkInTime: zonedTimeToUtc(today, '09:00', TZ).toISOString(), checkOutTime: null, status: 'normal' });
    });
    times.push(ms(process.hrtime.bigint() - t));
  })()));
  return { totalMs: ms(process.hrtime.bigint() - t0), perTenant: stats(times) };
}

async function benchSequentialJobFanout(ids) {
  const t0 = process.hrtime.bigint();
  const perTenantTimes = [];
  const results = await tenancy.forEachTenant(async (tenant) => {
    const t = process.hrtime.bigint();
    const count = usersRepository.listUsers().length;
    perTenantTimes.push(ms(process.hrtime.bigint() - t));
    return count;
  });
  const failed = results.filter((r) => !r.ok).length;
  return { totalMs: ms(process.hrtime.bigint() - t0), perTenant: stats(perTenantTimes), failed, lastTenantFinishedAtMs: ms(process.hrtime.bigint() - t0) };
}

async function main() {
  const results = [];
  let provisioned = 0;
  for (const [round, count] of TENANT_COUNTS.entries()) {
    const toAdd = count - provisioned;
    if (toAdd > 0) {
      await provisionTenants(toAdd, provisioned);
      provisioned = count;
    }
    const ids = tenancy.getRegistry().listActive().map((t) => t.id);
    const checkins = await benchConcurrentCheckins(ids, round);
    const fanout = await benchSequentialJobFanout(ids);
    const openDbs = tenancy.getManager().openCount();
    results.push({ tenants: count, openDbs, concurrentCheckins: checkins, sequentialJobFanout: fanout });
  }

  if (AS_JSON) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    console.log(`\nTENANT_MAX_OPEN_DBS=${require('../src/config').tenantMaxOpenDbs} (پیش‌فرض اتصالِ هم‌زمان باز)\n`);
    console.log('| شرکت | DB باز | ثبت هم‌زمان کل (ms) | ثبت هم‌زمان p50/p95/max (ms) | job سراسری کل (ms) | job آخرین شرکت تا اینجا (ms) |');
    console.log('|---:|---:|---:|---:|---:|---:|');
    for (const r of results) {
      const c = r.concurrentCheckins.perTenant;
      console.log(`| ${r.tenants} | ${r.openDbs} | ${r.concurrentCheckins.totalMs.toFixed(0)} | ${c.p50.toFixed(1)}/${c.p95.toFixed(1)}/${c.max.toFixed(1)} | ${r.sequentialJobFanout.totalMs.toFixed(0)} | ${r.sequentialJobFanout.lastTenantFinishedAtMs.toFixed(0)} |`);
    }
    const last = results[results.length - 1];
    console.log(`\nدر ${last.tenants} شرکت: آخرین شرکت در صف job سراسری پس از ${(last.sequentialJobFanout.lastTenantFinishedAtMs / 1000).toFixed(1)} ثانیه از شروع اجرا می‌شود؛ ${last.openDbs} اتصال SQLite هم‌زمان باز است (سقف پیش‌فرض ${require('../src/config').tenantMaxOpenDbs}).`);
  }

  tenancy.getManager().closeAll();
  cleanup();
}

// حذف پوشهٔ موقت best-effort: روی ویندوز گاهی handle فایل‌های WAL/SHM بسته‌شده با تأخیرِ GC آزاد می‌شود؛
// این خودِ اندازه‌گیری را باطل نمی‌کند، فقط یعنی پوشهٔ موقت دیرتر (یا با پاکسازی دستی سیستم) حذف می‌شود.
function cleanup() {
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (err) { console.warn(`(پاکسازی پوشهٔ موقت ناموفق، بی‌اهمیت: ${err.message})`); }
}

main().catch((err) => { console.error(err); cleanup(); process.exit(1); });
