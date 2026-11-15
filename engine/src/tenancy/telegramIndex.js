// ایندکس «کاربر تلگرام ↔ شرکت» برای بات مشترک (R7). فقط نگاشت؛ بدون نام/داده‌ی شخصی دیگر.
// جدول‌ها در registry.db هستند و با هر ذخیرهٔ کاربر (hook در usersRepository) همگام می‌شوند.
const config = require('../config');
const { currentTenant } = require('./context');

function ensureSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS telegram_index (
    telegram_user_id TEXT NOT NULL,
    tenant_id TEXT NOT NULL,
    PRIMARY KEY (telegram_user_id, tenant_id)
  );
  CREATE INDEX IF NOT EXISTS idx_telegram_index_tenant ON telegram_index(tenant_id);
  CREATE TABLE IF NOT EXISTS telegram_selection (
    telegram_user_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL
  );`);
}

function createTelegramIndex(db) {
  ensureSchema(db);
  const tid = (v) => String(v);
  return {
    // کاربر فعال با آیدی تلگرام = ردیف؛ غیرفعال/بدون آیدی = حذف ردیف همان شرکت
    sync(tenantId, { telegramUserId, isActive }) {
      if (telegramUserId == null || telegramUserId === '' || !isActive) return;
      db.prepare('INSERT OR IGNORE INTO telegram_index (telegram_user_id, tenant_id) VALUES (?, ?)').run(tid(telegramUserId), tenantId);
    },
    remove(tenantId, telegramUserId) {
      if (telegramUserId == null || telegramUserId === '') return;
      db.prepare('DELETE FROM telegram_index WHERE telegram_user_id = ? AND tenant_id = ?').run(tid(telegramUserId), tenantId);
      db.prepare('DELETE FROM telegram_selection WHERE telegram_user_id = ? AND tenant_id = ?').run(tid(telegramUserId), tenantId);
    },
    tenantsOf(telegramUserId) {
      return db.prepare('SELECT tenant_id FROM telegram_index WHERE telegram_user_id = ? ORDER BY tenant_id').all(tid(telegramUserId)).map((r) => r.tenant_id);
    },
    select(telegramUserId, tenantId) {
      db.prepare('INSERT INTO telegram_selection (telegram_user_id, tenant_id) VALUES (?, ?) ON CONFLICT(telegram_user_id) DO UPDATE SET tenant_id = excluded.tenant_id').run(tid(telegramUserId), tenantId);
    },
    selected(telegramUserId) {
      const r = db.prepare('SELECT tenant_id FROM telegram_selection WHERE telegram_user_id = ?').get(tid(telegramUserId));
      return r ? r.tenant_id : null;
    },
  };
}

// hook برای usersRepository: فقط در حالت چندشرکتی و داخل زمینهٔ شرکت؛ هرگز استثنا پرتاب نمی‌کند (ایندکس کمکی است).
function onUserSaved(before, after) {
  if (!config.multiTenant) return;
  const tenant = currentTenant();
  if (!tenant) return;
  try {
    const idx = require('./index').getTelegramIndex();
    if (before && before.telegram_user_id != null && String(before.telegram_user_id) !== String(after && after.telegram_user_id)) idx.remove(tenant.id, before.telegram_user_id);
    if (after) {
      if (after.is_active) idx.sync(tenant.id, { telegramUserId: after.telegram_user_id, isActive: true });
      else idx.remove(tenant.id, after.telegram_user_id);
    }
  } catch (err) {
    require('../utils/logger').warn('telegram_index_sync_failed', { error: err.message });
  }
}

module.exports = { createTelegramIndex, onUserSaved };
