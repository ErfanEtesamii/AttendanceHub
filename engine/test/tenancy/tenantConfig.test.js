require('../helpers/testEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const config = require('../../src/config');
const tenancy = require('../../src/tenancy');
const tc = require('../../src/tenancy/tenantConfig');
const { getDb, closeDb } = require('../../src/db/connection');
const { createSessionToken, verifySessionToken } = require('../../src/utils/session');
const { buildSessionCookie } = require('../../src/utils/sessionCookie');
const panelLinks = require('../../src/bot/panelLinks');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tcfg-'));
Object.assign(config, { tenantsDir: path.join(tmp, 't'), registryPath: path.join(tmp, 'r.db'), dbPath: path.join(tmp, 'legacy.db') });
const SECRET = 'a-test-secret-long-enough-0123456789-xyz';
config.adminSessionSecret = SECRET;

test.after(() => { config.multiTenant = false; closeDb(); try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ویندوز: فایل SQLite هنوز قفل است؛ پوشه‌ی temp است */ }; });

const as = (t, fn) => { config.multiTenant = true; try { return tenancy.runWithTenant(t, fn); } finally { config.multiTenant = false; } };

test('تک‌شرکتی: همه‌چیز مثل قبل (راز، مسیر کوکی، CIDR، آدرس‌ها)', () => {
  config.multiTenant = false;
  assert.equal(tc.sessionSecret(), SECRET);
  assert.equal(tc.sessionCookiePath(), '/');
  assert.equal(tc.pathPrefix(), '');
  assert.equal(tc.allowedNetworkCidr(), config.allowedNetworkCidr);
  assert.match(buildSessionCookie('tok', 60, {}), /Path=\/;/);
});

test('کوکی نشست یک شرکت در شرکت دیگر معتبر نیست (هر دو userId=1)', () => {
  const tokenA = as({ id: 'alpha', slug: 'alpha' }, () => createSessionToken({ userId: 1 }, tc.sessionSecret(), 60));
  assert.equal(as({ id: 'alpha', slug: 'alpha' }, () => verifySessionToken(tokenA, tc.sessionSecret()).userId), 1);
  assert.equal(as({ id: 'beta', slug: 'beta' }, () => verifySessionToken(tokenA, tc.sessionSecret())), null);
  assert.equal(verifySessionToken(tokenA, SECRET), null, 'راز سراسری هم نباید بپذیرد');
});

test('مسیر کوکی = /c/<slug> برای شرکت معمولی، و / برای legacy', () => {
  assert.match(as({ id: 'alpha', slug: 'alpha' }, () => buildSessionCookie('t', 60, {})), /Path=\/c\/alpha;/);
  assert.match(as({ id: 'fh', slug: 'fh', kind: 'legacy' }, () => buildSessionCookie('t', 60, {})), /Path=\/;/);
});

test('CIDR: شرکت جدید بدون تنظیم = null (fail-closed)؛ با تنظیم همان؛ legacy = config', () => {
  assert.equal(as({ id: 'gamma', slug: 'gamma' }, () => tc.allowedNetworkCidr()), null);
  as({ id: 'gamma', slug: 'gamma' }, () => getDb().prepare("INSERT INTO settings (key, value) VALUES ('allowed_network_cidr', '203.0.113.0/24')").run());
  assert.equal(as({ id: 'gamma', slug: 'gamma' }, () => tc.allowedNetworkCidr()), '203.0.113.0/24');
  assert.equal(as({ id: 'delta', slug: 'delta' }, () => tc.allowedNetworkCidr()), null, 'تنظیم شرکت دیگر نشت نکند');
  assert.equal(as({ id: 'fh', slug: 'fh', kind: 'legacy' }, () => tc.allowedNetworkCidr()), config.allowedNetworkCidr);
});

test('isIpInCidr: رنج تعریف‌نشده = هیچ IPای داخل شبکه نیست', () => {
  const { isIpInCidr } = require('../../src/middleware/networkRestriction');
  const cidr = as({ id: 'epsilon', slug: 'epsilon' }, () => tc.allowedNetworkCidr());
  assert.equal(cidr, null);
  assert.equal(isIpInCidr('192.168.10.5', cidr), false);
  assert.equal(isIpInCidr('192.168.10.5', '192.168.10.0/24'), true);
});

test('آدرس Mini App و پنل شرکت از slug ساخته می‌شود', () => {
  config.publicBaseUrl = 'https://hub.example.com';
  try {
    assert.equal(as({ id: 'alpha', slug: 'alpha' }, () => tc.miniAppUrl()), 'https://hub.example.com/c/alpha/');
    assert.equal(as({ id: 'alpha', slug: 'alpha' }, () => panelLinks.panelUrl({ view: 'x' })), 'https://hub.example.com/c/alpha/admin/?go=x');
    assert.equal(as({ id: 'alpha', slug: 'alpha' }, () => panelLinks.miniAppLink({ view: 'plan' })), 'https://hub.example.com/c/alpha/?view=plan');
  } finally { config.publicBaseUrl = ''; }
});

test('پوشه‌ی پیوست/بک‌آپ: هر شرکت زیرپوشه‌ی جدا، legacy/تک‌شرکتی = مسیر سراسری بدون تغییر', () => {
  assert.equal(as({ id: 'alpha', slug: 'alpha' }, () => tc.attachmentsDir()), path.join(config.attachmentsDir, 'alpha'));
  assert.equal(as({ id: 'beta', slug: 'beta' }, () => tc.attachmentsDir()), path.join(config.attachmentsDir, 'beta'));
  assert.notEqual(as({ id: 'alpha', slug: 'alpha' }, () => tc.attachmentsDir()), as({ id: 'beta', slug: 'beta' }, () => tc.attachmentsDir()));
  assert.equal(as({ id: 'fh', slug: 'fh', kind: 'legacy' }, () => tc.attachmentsDir()), config.attachmentsDir);
  assert.equal(as({ id: 'alpha', slug: 'alpha' }, () => tc.backupDir()), path.join(config.monitor.backupDir, 'alpha'));
  assert.equal(as({ id: 'fh', slug: 'fh', kind: 'legacy' }, () => tc.backupDir()), config.monitor.backupDir);
  config.multiTenant = false;
  assert.equal(tc.attachmentsDir(), config.attachmentsDir, 'بدون tenant فعال (تک‌شرکتی) = مسیر سراسری');
  assert.equal(tc.backupDir(), config.monitor.backupDir);
});

test('tenantPath: مسیر خالی/پوشه‌ی غیرفعال دست‌نخورده می‌ماند', () => {
  assert.equal(as({ id: 'alpha', slug: 'alpha' }, () => tc.tenantPath('')), '');
  assert.equal(as({ id: 'alpha', slug: 'alpha' }, () => tc.tenantPath(null)), null);
  assert.equal(as({ id: 'alpha', slug: 'alpha' }, () => tc.tenantPath('/offsite')), path.join('/offsite', 'alpha'));
});
