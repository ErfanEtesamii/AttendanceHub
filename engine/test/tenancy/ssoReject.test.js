require('../helpers/testEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const express = require('express');

const config = require('../../src/config');
const tenancy = require('../../src/tenancy');
const sso = require('../../src/tenancy/ssoToken');
const { provisionTenant } = require('../../src/tenancy/provisioning');
const { createInternalApi } = require('../../src/tenancy/internalApi');
const { getDb, closeDb } = require('../../src/db/connection');
const logger = require('../../src/utils/logger');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ssorej-'));
const SSO_SECRET = 's'.repeat(40);
Object.assign(config, { multiTenant: true, tenantsDir: path.join(tmp, 't'), registryPath: path.join(tmp, 'r.db'), dbPath: path.join(tmp, 'legacy.db'), ssoSecret: SSO_SECRET, engineEncryptionKey: 'k'.repeat(40), adminSessionSecret: 'a-test-secret-long-enough-0123456789-xyz' });
test.after(() => { config.multiTenant = false; tenancy.reset(); closeDb(); try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ویندوز */ } });

function post(server, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({ port: server.address().port, path: '/admin/auth/sso', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => { let t = ''; res.on('data', (c) => (t += c)); res.on('end', () => resolve({ status: res.statusCode, body: t })); });
    req.on('error', reject); req.end(data);
  });
}

test('SSO: ۴۰۳ پیام یکسان به کاربر می‌دهد و دلیل دقیق را در لاگ sso_rejected ثبت می‌کند؛ کاربر درست وارد می‌شود', async () => {
  tenancy.reset();
  const registry = tenancy.getRegistry();
  const api = createInternalApi({ registry, bindings: tenancy.getBindings(), index: tenancy.getTelegramIndex(), provisionTenant: (a) => provisionTenant({ ...a, getDb }), runWithTenant: tenancy.runWithTenant, getDb, usersRepository: require('../../src/repositories/usersRepository'), settingsRepository: require('../../src/repositories/settingsRepository'), encryptionReady: true });
  assert.ok(api.provision({ id: 'co1', slug: 'co1', owner: { hub_user_id: 'hub-owner-0001', full_name: 'مالک', role: 'owner' } }).status < 300);
  api.syncMembers('co1', { members: [{ hub_user_id: 'hub-gone-0001', full_name: 'غیرفعال', role: 'manager', active: false }] });

  api.syncMembers('co1', { members: [{ hub_user_id: 'hub-mgr-00001', full_name: 'سرپرست', role: 'manager' }, { hub_user_id: 'hub-emp-00001', full_name: 'کارمند', role: 'employee' }, { hub_user_id: 'hub-hr-000001', full_name: 'منابع', role: 'hr' }] });
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => tenancy.runWithTenant(registry.getById('co1'), next));
  app.use('/', require('../../src/api/routes/adminAuth'));
  const server = http.createServer(app).listen(0);
  const warns = [];
  const orig = logger.warn; logger.warn = (m, x) => { warns.push([m, x]); };
  try {
    const tok = (hid) => sso.issue({ secret: SSO_SECRET, tid: 'co1', hid });
    const unknown = await post(server, { token: tok('hub-nobody-0001') });
    const inactive = await post(server, { token: tok('hub-gone-0001') });
    assert.equal(unknown.status, 403); assert.equal(inactive.status, 403);
    assert.equal(unknown.body, inactive.body, 'پیام به کاربر یکسان است');
    const reasons = warns.filter(([m]) => m === 'sso_rejected').map(([, x]) => x.reason);
    assert.deepEqual(reasons, ['no_linked_user', 'inactive_user']);
    assert.ok(warns.every(([, x]) => !JSON.stringify(x).includes('hub-nobody-0001')), 'شناسه‌ی خام در لاگ نیست');
    const ok = await post(server, { token: tok('hub-owner-0001') });
    assert.equal(ok.status, 200);
    // هر نقش (سرپرست/کارمند/منابع انسانی) با SSO به پنل خودش وارد می‌شود؛ بخش‌هایش را middleware نقش محدود می‌کند
    for (const hid of ['hub-mgr-00001', 'hub-emp-00001', 'hub-hr-000001']) assert.equal((await post(server, { token: tok(hid) })).status, 200, hid);
  } finally { logger.warn = orig; server.close(); }
});
