// ورود دیتابیس یک استقرار تک‌شرکتی (مثلاً فراز هنر) به شرکتی که از Hub ثبت شده است.
//   موتور را متوقف کنید، سپس:
//   node src/scripts/importLegacyData.js <slug> <attendance.db> [--link-user <engineUserId>] [--hub-user-id <uuid>] [--dry-run]
//   اگر DB قبلی شرکت شناسه‌ی Hub نداشت، --hub-user-id (شناسه‌ی کاربر مالک در Hub) را بدهید.
// - DB فعلی شرکت قبل از جایگزینی پشتیبان‌گیری می‌شود (data/tenants/backups/<id>/pre-import-*.db).
// - تنظیمات «مدیریت‌شده توسط Hub» (allowed_network_cidr، سیاست مکان و محدوده‌ها) از DB قبلی حفظ می‌شود.
// - حساب مالک در Hub (hub_user_id) به یکی از کاربران واردشده وصل می‌شود تا «ورود به پنل» کار کند.
const fs = require('fs');
const os = require('os');
const path = require('path');

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const dryRun = args.includes('--dry-run');
const pos = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && ['--link-user', '--hub-user-id'].includes(args[i - 1])));
const { normalizeHubUserId, linkHubUser } = require('../tenancy/hubUserId');
const [slug, source] = pos;
if (!slug || !source) { console.error('استفاده: node src/scripts/importLegacyData.js <slug> <attendance.db> [--link-user <id>] [--hub-user-id <uuid>] [--dry-run]'); process.exit(1); }
if (!fs.existsSync(source)) { console.error(`فایل پیدا نشد: ${source}`); process.exit(1); }

const config = require('../config');
const { openDatabase } = require('../db/connection');
const { getRegistry, getManager } = require('../tenancy');

const tenant = getRegistry().getBySlug(slug);
if (!tenant || tenant.status === 'deleted') { console.error(`شرکتی با slug «${slug}» در موتور ثبت نشده است (ابتدا از Hub ثبت و فعال شود).`); process.exit(1); }
if (tenant.kind !== 'own') { console.error('این شرکت از نوع legacy است؛ ورود داده فقط برای شرکت‌های ساخته‌شده از Hub است.'); process.exit(1); }
const target = path.resolve(config.tenantsDir, `${tenant.id}.db`);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'import-'));

// ۱) کپی تمیز از مبدأ (WAL را در خودِ فایل ادغام می‌کند؛ فایل اصلی دست‌نخورده می‌ماند)
const copy = path.join(work, 'src.db');
for (const ext of ['', '-wal', '-shm']) if (fs.existsSync(source + ext)) fs.copyFileSync(source + ext, copy + ext);
const src = openDatabase(copy);
const integrity = src.pragma('integrity_check', { simple: true });
if (integrity !== 'ok') { console.error(`یکپارچگی DB مبدأ تأیید نشد: ${integrity}`); process.exit(1); }
const hasUsers = src.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('users','attendance_records','schema_migrations')").all().length === 3;
if (!hasUsers) { console.error('این فایل شبیه DB موتور حضور نیست (جدول users/attendance_records/schema_migrations ندارد).'); process.exit(1); }
const clean = path.join(work, 'clean.db');
src.exec(`VACUUM INTO '${clean.replace(/'/g, "''")}'`);
src.close();

// ۲) حالت فعلی شرکت در Hub: مالک، آدرس شبکه، سیاست مکان
let hubLinks = []; let keep = { cidr: null, policy: null, fences: [] };
if (fs.existsSync(target)) {
  const old = openDatabase(target);
  const cols = old.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (cols.includes('hub_user_id')) hubLinks = old.prepare('SELECT hub_user_id, role, full_name FROM users WHERE hub_user_id IS NOT NULL ORDER BY (role = \'owner\') DESC, id').all().map((r) => ({ ...r, hub_user_id: normalizeHubUserId(r.hub_user_id) })).filter((r) => r.hub_user_id);
  const c = old.prepare("SELECT value FROM settings WHERE key = 'allowed_network_cidr'").get(); keep.cidr = c ? c.value : null;
  try { keep.policy = old.prepare('SELECT * FROM location_policy WHERE id = 1').get() || null; keep.fences = old.prepare('SELECT name, lat, lng, radius_m, active FROM geofences').all(); } catch (_) { /* قدیمی */ }
  old.pragma('wal_checkpoint(TRUNCATE)'); old.close();
}
const preview = openDatabase(clean);
const users = preview.prepare('SELECT id, full_name, role, is_active, telegram_user_id FROM users ORDER BY id').all();
const counts = Object.fromEntries(['attendance_records', 'leave_requests', 'remote_work_sessions', 'plan_tasks'].map((t) => [t, preview.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c]));
preview.close();
console.log(`شرکت: ${tenant.slug} (${tenant.id})\nمبدأ: ${users.length} کاربر،`, counts);
console.log('کاربران مبدأ:'); users.forEach((u) => console.log(`  #${u.id} ${u.full_name} [${u.role}${u.is_active ? '' : ', غیرفعال'}]`));

const pick = flag('--link-user') ? users.find((u) => String(u.id) === String(flag('--link-user')))
  : users.find((u) => u.role === 'owner' && u.is_active) || users.find((u) => u.role === 'admin' && u.is_active);
if (!pick) { console.error('کاربر مالک/ادمین فعالی برای اتصال حساب Hub پیدا نشد؛ با --link-user <id> مشخص کنید.'); process.exit(1); }
console.log(`حساب مالک Hub به این کاربر وصل می‌شود: #${pick.id} ${pick.full_name} [${pick.role}]`);
if (dryRun) { console.log('--dry-run: هیچ تغییری اعمال نشد.'); process.exit(0); }

// ۳) پشتیبان و جایگزینی
fs.mkdirSync(path.join(path.dirname(target), 'backups', tenant.id), { recursive: true });
if (fs.existsSync(target)) fs.copyFileSync(target, path.join(path.dirname(target), 'backups', tenant.id, `pre-import-${stamp}.db`));
for (const ext of ['', '-wal', '-shm']) fs.rmSync(target + ext, { force: true });
fs.copyFileSync(clean, target);

// ۴) باز کردن با migration (۰۵۲ hub_user_id، ۰۵۳ سیاست مکان) و بازگرداندن حالت Hub
const db = getManager().get(tenant);
let linked = false;
db.transaction(() => {
  db.prepare('UPDATE users SET hub_user_id = NULL WHERE hub_user_id IS NOT NULL').run();
  const explicit = flag('--hub-user-id');
  const hubId = explicit ? normalizeHubUserId(explicit) : (hubLinks[0] && hubLinks[0].hub_user_id);
  if (explicit && !hubId) throw new Error('--hub-user-id نامعتبر است (۸ تا ۶۴ نویسه‌ی حرف/عدد/خط‌تیره).');
  if (hubId) {
    const r = linkHubUser(db, hubId, pick.id);
    if (!r.ok) throw new Error(`اتصال حساب Hub ناموفق بود (${r.reason}).`);
    linked = true;
  }
  if (keep.cidr !== null) db.prepare("INSERT INTO settings (key, value) VALUES ('allowed_network_cidr', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(keep.cidr);
  if (keep.policy) db.prepare('UPDATE location_policy SET mode=?, max_accuracy_m=?, max_age_sec=?, min_trust=? WHERE id=1').run(keep.policy.mode, keep.policy.max_accuracy_m, keep.policy.max_age_sec, keep.policy.min_trust);
  db.prepare('DELETE FROM geofences').run();
  keep.fences.forEach((g) => db.prepare('INSERT INTO geofences (name, lat, lng, radius_m, active) VALUES (?,?,?,?,?)').run(g.name, g.lat, g.lng, g.radius_m, g.active));
})();
// ایندکس بات مشترک تلگرام (کاربران فعال با آیدی تلگرام)
const idx = require('../tenancy').getTelegramIndex();
db.prepare('SELECT telegram_user_id FROM users WHERE is_active = 1 AND telegram_user_id IS NOT NULL').all().forEach((u) => idx.sync(tenant.id, { telegramUserId: u.telegram_user_id, isActive: true }));
console.log(`انجام شد. کاربران: ${db.prepare('SELECT COUNT(*) c FROM users').get().c}؛ رکوردهای حضور: ${db.prepare('SELECT COUNT(*) c FROM attendance_records').get().c}`);
if (!hubLinks.length) console.log('هشدار: حساب Hub برای وصل کردن پیدا نشد؛ «ورود به پنل» تا همگام‌سازی اعضا از Hub کار نمی‌کند.');
if (hubLinks.length > 1) console.log(`توجه: ${hubLinks.length - 1} عضو دیگر Hub به کاربران واردشده وصل نشدند؛ با «همگام‌سازی اعضا» از Hub دوباره ساخته می‌شوند.`);
fs.rmSync(work, { recursive: true, force: true });
if (!linked) console.warn('⚠ حساب Hub به هیچ کاربری وصل نشد؛ «ورود به پنل» ۴۰۳ می‌دهد. دوباره با --hub-user-id <شناسه‌ی مالک در Hub> اجرا کنید.');
