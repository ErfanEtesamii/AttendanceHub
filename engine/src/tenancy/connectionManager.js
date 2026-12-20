// مدیر اتصال‌های DB شرکت‌ها (R2): هر شرکت یک فایل SQLite، باز شدن تنبل + migration خودکار.
// ⚠️ better-sqlite3 همگام است؛ پس بستن اتصالِ «در حال استفاده» فقط وقتی رخ می‌دهد که از حد مجاز عبور کنیم
// و اتصال حداقل idleMs بیکار بوده باشد (handler طولانی‌تر از این بازه نباید db را نگه دارد).
const path = require('path');
const { isValidTenantId, TenantContextError } = require('./context');

function createConnectionManager({ openDatabase, migrate, tenantsDir, legacyDbPath, maxOpen = 200, idleMs = 30000, now = Date.now, log = () => {} }) {
  if (typeof openDatabase !== 'function') throw new TypeError('openDatabase لازم است.');
  const open = new Map(); // id -> { db, lastUsed }

  function fileFor(tenant) {
    if (!isValidTenantId(tenant.id)) throw new TenantContextError('شناسهٔ شرکت نامعتبر است.');
    if (tenant.kind === 'legacy') {
      if (!legacyDbPath) throw new TenantContextError('DB قدیمی برای این استقرار تعریف نشده است.');
      return legacyDbPath;
    }
    const resolved = path.resolve(tenantsDir, `${tenant.id}.db`);
    if (path.dirname(resolved) !== path.resolve(tenantsDir)) throw new TenantContextError('مسیر DB نامعتبر است.');
    return resolved;
  }

  function evictIfNeeded() {
    if (open.size <= maxOpen) return;
    const candidates = [...open.entries()].filter(([, v]) => now() - v.lastUsed >= idleMs).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [id, v] of candidates) {
      if (open.size <= maxOpen) break;
      try { v.db.close(); } catch (err) { log('close_failed', { tenant: id, error: err.message }); }
      open.delete(id);
    }
  }

  function get(tenant) {
    const hit = open.get(tenant.id);
    if (hit) {
      hit.lastUsed = now();
      return hit.db;
    }
    const file = fileFor(tenant);
    const db = openDatabase(file);
    try {
      if (typeof migrate === 'function') migrate(db, { backupDir: path.join(path.dirname(file), 'backups', tenant.id), log: (m) => log('migration', { tenant: tenant.id, message: m }) });
    } catch (err) {
      db.close();
      throw err;
    }
    open.set(tenant.id, { db, lastUsed: now() });
    evictIfNeeded();
    return db;
  }

  // نسخه‌ی غیرِ بازکننده‌ی get: اگر اتصال شرکت از قبل باز است برمی‌گرداند، وگرنه null (هرگز دیتابیس باز/ساخته نمی‌شود)
  function peek(tenant) {
    const hit = open.get(tenant.id);
    return hit ? hit.db : null;
  }

  function closeAll() {
    for (const [id, v] of open) {
      try { v.db.close(); } catch (err) { log('close_failed', { tenant: id, error: err.message }); }
    }
    open.clear();
  }

  return { get, peek, closeAll, openCount: () => open.size, fileFor };
}

module.exports = { createConnectionManager };
