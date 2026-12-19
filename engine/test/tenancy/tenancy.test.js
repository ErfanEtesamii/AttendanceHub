// تست‌های لایهٔ چندشرکتی (R2). با better-sqlite3 واقعی یا شیم محلی اجرا می‌شوند.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const config = require('../../src/config');
const tenancy = require('../../src/tenancy');
const { isValidTenantId } = require('../../src/tenancy/context');
const { createConnectionManager } = require('../../src/tenancy/connectionManager');
const { createRegistry } = require('../../src/tenancy/registry');
const { createTenantResolver } = require('../../src/tenancy/tenantResolver');
const { getDb, openDatabase, closeDb } = require('../../src/db/connection');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenancy-'));
config.tenantsDir = path.join(tmp, 'tenants');
config.registryPath = path.join(tmp, 'registry.db');
config.dbPath = path.join(tmp, 'legacy.db');

test.after(() => {
  config.multiTenant = false;
  closeDb();
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ویندوز: فایل SQLite هنوز قفل است؛ پوشه‌ی temp است */ };
});

const countUsers = (db) => db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
const addUser = (db, name, tg) =>
  db.prepare("INSERT INTO users (telegram_user_id, full_name, role) VALUES (?, ?, 'employee')").run(tg, name);

test('شناسهٔ شرکت: مسیرهای خطرناک رد می‌شوند', () => {
  for (const bad of ['../x', 'a/b', 'A', '', '-a', 'a-', 'a'.repeat(70), null, undefined, 'a\\b', 'a.b']) {
    assert.equal(isValidTenantId(bad), false, String(bad));
  }
  for (const ok of ['farazhonar', '3f2b8c1e-1111-4222-8333-444455556666', 'ab']) assert.equal(isValidTenantId(ok), true, ok);
  assert.throws(() => tenancy.runWithTenant({ id: '../etc' }, () => 1), /نامعتبر/);
});

test('حالت تک‌شرکتی: getDb مثل قبل کار می‌کند', () => {
  config.multiTenant = false;
  const db = getDb();
  assert.ok(db.prepare('SELECT COUNT(*) AS c FROM users').get());
  assert.equal(getDb(), db);
  closeDb();
});

test('حالت چندشرکتی: بدون زمینه خطا (fail-closed)', () => {
  config.multiTenant = true;
  try {
    assert.throws(() => getDb(), (e) => e.code === 'TENANT_CONTEXT');
  } finally {
    config.multiTenant = false;
  }
});

test('ایزولیشن: داده شرکت A در B دیده نمی‌شود و migration خودکار اجرا می‌شود', () => {
  config.multiTenant = true;
  try {
    const A = { id: 'alpha-co', slug: 'alpha-co' };
    const B = { id: 'beta-co', slug: 'beta-co' };
    tenancy.runWithTenant(A, () => addUser(getDb(), 'کاربر الف', 1001));
    tenancy.runWithTenant(B, () => addUser(getDb(), 'کاربر ب', 2002));
    tenancy.runWithTenant(A, () => assert.equal(countUsers(getDb()), 1));
    tenancy.runWithTenant(B, () => {
      assert.equal(countUsers(getDb()), 1);
      assert.equal(getDb().prepare('SELECT COUNT(*) AS c FROM users WHERE telegram_user_id = 1001').get().c, 0);
    });
    assert.ok(fs.existsSync(path.join(config.tenantsDir, 'alpha-co.db')));
    assert.ok(fs.existsSync(path.join(config.tenantsDir, 'beta-co.db')));
  } finally {
    config.multiTenant = false;
    tenancy.reset();
  }
});

test('همزمانی: زمینه‌ها بین کارهای async مخلوط نمی‌شوند', async () => {
  config.multiTenant = true;
  try {
    const ids = ['t-one', 't-two', 't-three', 't-four'];
    await Promise.all(
      ids.map((id) =>
        tenancy.runWithTenant({ id }, async () => {
          for (let i = 0; i < 5; i++) {
            await new Promise((r) => setTimeout(r, Math.random() * 5));
            assert.equal(tenancy.currentTenant().id, id);
            assert.equal(getDb(), getDb());
          }
          addUser(getDb(), id, ids.indexOf(id) + 1);
        })
      )
    );
    for (const id of ids) tenancy.runWithTenant({ id }, () => assert.equal(countUsers(getDb()), 1));
  } finally {
    config.multiTenant = false;
    tenancy.reset();
  }
});

test('شرکت legacy از فایل DB قدیمی می‌خواند', () => {
  config.multiTenant = true;
  try {
    config.multiTenant = false;
    addUser(getDb(), 'قدیمی', 7);
    closeDb();
    config.multiTenant = true;
    tenancy.runWithTenant({ id: 'farazhonar', kind: 'legacy' }, () => assert.equal(countUsers(getDb()), 1));
  } finally {
    config.multiTenant = false;
    tenancy.reset();
  }
});

test('ConnectionManager: path traversal و حذف LRU فقط برای اتصال‌های بیکار', () => {
  let t = 0;
  const closed = [];
  const fakeDb = (f) => ({ f, close: () => closed.push(path.basename(f)) });
  const m = createConnectionManager({ openDatabase: fakeDb, migrate: null, tenantsDir: path.join(tmp, 'lru'), maxOpen: 2, idleMs: 100, now: () => t });
  assert.throws(() => m.fileFor({ id: '../x' }), /نامعتبر/);
  m.get({ id: 'a1' }); t = 10; m.get({ id: 'b1' }); t = 20; m.get({ id: 'c1' });
  assert.equal(m.openCount(), 3, 'هیچ‌کدام هنوز بیکار نیستند، نباید بسته شوند');
  t = 500; m.get({ id: 'd1' });
  assert.deepEqual(closed.sort(), ['a1.db', 'b1.db']);
  assert.equal(m.openCount(), 2);
  m.closeAll();
  assert.equal(m.openCount(), 0);
});

test('Registry: اعتبارسنجی، یکتایی، وضعیت', () => {
  const reg = createRegistry(openDatabase(path.join(tmp, 'reg-test.db')));
  assert.equal(reg.create({ id: 'acme', slug: 'acme' }).status, 'active');
  assert.throws(() => reg.create({ id: 'acme2', slug: 'acme' }));
  assert.throws(() => reg.create({ id: 'x1', slug: 'Bad_Slug' }), /slug/);
  assert.throws(() => reg.create({ id: '../x', slug: 'okay' }), /شناسه/);
  reg.setStatus('acme', 'suspended');
  assert.equal(reg.listActive().length, 0);
  assert.throws(() => reg.setStatus('acme', 'weird'));
});

test('Registry: نام نمایشی شرکت — ساخت، تغییر، خالی/فقط-فاصله ⇒ null (برگشت به slug)', () => {
  const reg = createRegistry(openDatabase(path.join(tmp, 'reg-name.db')));
  assert.equal(reg.create({ id: 'named', slug: 'named', name: 'شرکت نمونه' }).name, 'شرکت نمونه');
  assert.equal(reg.create({ id: 'unnamed', slug: 'unnamed' }).name, null, 'بدون name ⇒ null، نه رشته‌ی خالی');
  assert.equal(reg.create({ id: 'blank', slug: 'blank', name: '   ' }).name, null, 'فقط فاصله ⇒ null');
  reg.setName('unnamed', 'نام تازه');
  assert.equal(reg.getById('unnamed').name, 'نام تازه');
  reg.setName('unnamed', '  ');
  assert.equal(reg.getById('unnamed').name, null, 'پاک‌کردن نام با فاصله‌ی خالی');
});

test('tenantResolver: ۴۰۴ یکسان، ۴۰۳ تعلیق، بازنویسی URL و تزریق زمینه', () => {
  const reg = createRegistry(openDatabase(path.join(tmp, 'reg-mw.db')));
  reg.create({ id: 'acme', slug: 'acme' });
  reg.create({ id: 'gone', slug: 'gone' }); reg.setStatus('gone', 'deleted');
  reg.create({ id: 'frozen', slug: 'frozen' }); reg.setStatus('frozen', 'suspended');
  const mw = createTenantResolver({ registry: reg });
  const run = (url) => {
    const res = { code: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    const req = { url };
    let seen = null;
    mw(req, res, () => { seen = tenancy.currentTenant(); });
    return { req, res, seen };
  };
  assert.equal(run('/c/nope/admin/').res.code, 404);
  assert.deepEqual(run('/c/gone/admin/').res.body, run('/c/nope/admin/').res.body);
  assert.equal(run('/c/frozen/api/x').res.code, 403);
  const ok = run('/c/acme/api/admin/users?x=1');
  assert.equal(ok.req.url, '/api/admin/users?x=1');
  assert.equal(ok.seen.id, 'acme');
  assert.equal(run('/c/acme').req.url, '/');
  const other = run('/api/health');
  assert.equal(other.seen, null);
  assert.equal(other.req.url, '/api/health');
});

test('forEachTenant: خطای یک شرکت بقیه را متوقف نمی‌کند', async () => {
  const reg = tenancy.getRegistry();
  reg.create({ id: 'job-a', slug: 'job-a' });
  reg.create({ id: 'job-b', slug: 'job-b' });
  reg.create({ id: 'job-c', slug: 'job-c' });
  try {
    const errors = [];
    const res = await tenancy.forEachTenant(
      (t) => { if (t.id === 'job-b') throw new Error('boom'); return tenancy.currentTenant().id; },
      { onError: (t) => errors.push(t.id) }
    );
    assert.deepEqual(res.map((r) => [r.tenant, r.ok]), [['job-a', true], ['job-b', false], ['job-c', true]]);
    assert.equal(res[0].value, 'job-a');
    assert.deepEqual(errors, ['job-b']);
  } finally {
    tenancy.reset();
  }
});

test('provisionTenant: ساخت idempotent و DB مهاجرت‌شده', () => {
  const { provisionTenant } = require('../../src/tenancy/provisioning');
  const registry = tenancy.getRegistry();
  const first = provisionTenant({ registry, id: 'newco', slug: 'newco', getDb });
  assert.equal(first.created, true);
  assert.ok(fs.existsSync(path.join(config.tenantsDir, 'newco.db')));
  assert.equal(provisionTenant({ registry, id: 'newco', slug: 'newco', getDb }).created, false);
  assert.throws(() => provisionTenant({ registry, id: 'newco', slug: 'other', getDb }), /slug/);
  tenancy.reset();
});
