// Registry مرکزی شرکت‌ها (R2): فقط نگاشت slug ↔ id ↔ وضعیت؛ بدون داده‌ی شخصی.
const { isValidTenantId } = require('./context');

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])$/;
const STATUSES = ['active', 'suspended', 'deleted'];

function createRegistry(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS tenants (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleted')),
    kind TEXT NOT NULL DEFAULT 'own' CHECK (kind IN ('own','legacy')),
    plan_limits TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`);
  // نام نمایشی شرکت (برای کیبورد انتخاب‌شرکت بات مشترک و پیام‌های join؛ قبلاً فقط slug نشان داده می‌شد).
  // ردیف‌های قدیمی بدون این ستون: name = NULL ⇒ فراخوانی‌کننده‌ها به slug برمی‌گردند (نام نمایشی ارائه نشده).
  if (!db.prepare('PRAGMA table_info(tenants)').all().some((c) => c.name === 'name')) {
    db.exec('ALTER TABLE tenants ADD COLUMN name TEXT');
  }

  const row = (r) => (r ? { ...r, plan_limits: r.plan_limits ? JSON.parse(r.plan_limits) : null } : null);

  return {
    create({ id, slug, kind = 'own', planLimits = null, name = null }) {
      if (!isValidTenantId(id)) throw new Error('شناسهٔ شرکت نامعتبر است.');
      if (!SLUG_RE.test(slug)) throw new Error('slug نامعتبر است.');
      if (!['own', 'legacy'].includes(kind)) throw new Error('نوع شرکت نامعتبر است.');
      const trimmedName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 160) : null;
      db.prepare('INSERT INTO tenants (id, slug, kind, plan_limits, name) VALUES (?, ?, ?, ?, ?)').run(id, slug, kind, planLimits ? JSON.stringify(planLimits) : null, trimmedName);
      return this.getById(id);
    },
    getById: (id) => row(db.prepare('SELECT * FROM tenants WHERE id = ?').get(String(id))),
    getBySlug: (slug) => row(db.prepare('SELECT * FROM tenants WHERE slug = ?').get(String(slug))),
    setStatus(id, status) {
      if (!STATUSES.includes(status)) throw new Error('وضعیت نامعتبر است.');
      db.prepare("UPDATE tenants SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(status, id);
    },
    setPlanLimits(id, limits) {
      db.prepare("UPDATE tenants SET plan_limits = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(limits ? JSON.stringify(limits) : null, id);
    },
    setName(id, name) {
      const trimmedName = typeof name === 'string' && name.trim() ? name.trim().slice(0, 160) : null;
      db.prepare("UPDATE tenants SET name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(trimmedName, id);
    },
    listActive: () => db.prepare("SELECT * FROM tenants WHERE status = 'active' ORDER BY created_at").all().map(row),
  };
}

module.exports = { createRegistry, SLUG_RE };
