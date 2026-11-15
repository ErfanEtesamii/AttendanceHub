// سازگاری قالب امضا و SSO بین Hub (Python) و Engine (Node) در هر دو جهت.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const { verifyRequest, createNonceStore, sign } = require('../../src/tenancy/internalAuth');
const sso = require('../../src/tenancy/ssoToken');
const { openDatabase } = require('../../src/db/connection');

const PY = path.join(__dirname, '..', '..', '..', 'hub', 'backend', 'app', 'engine_signing.py');
const SECRET = 'x'.repeat(40);
const have = fs.existsSync(PY) && spawnSync('python3', ['--version']).status === 0;

test('Python → Node: درخواست امضاشده و توکن SSO پذیرفته می‌شوند', { skip: !have && 'hub/ یا python3 در دسترس نیست' }, () => {
  const r = spawnSync('python3', ['-I', PY, SECRET], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const fx = JSON.parse(r.stdout);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xl-'));
  try {
    const db = openDatabase(path.join(tmp, 'n.db'));
    const h = Object.fromEntries(Object.entries(fx.request.headers).map(([k, v]) => [k.toLowerCase(), v]));
    const v = verifyRequest({ secret: SECRET, nonceStore: createNonceStore(db) }, { method: fx.request.method, path: fx.request.path, headers: h, rawBody: fx.request.body });
    assert.deepEqual(v, { ok: true });
    const jtiStore = sso.createJtiStore(openDatabase(path.join(tmp, 'j.db')));
    assert.deepEqual(sso.verify({ secret: SECRET, jtiStore, expectedTid: 'newco' }, fx.sso), { ok: true, tid: 'newco', hid: 'hub-user-0001' });
  } finally { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ویندوز: فایل SQLite هنوز قفل است؛ پوشه‌ی temp است */ }; }
});

test('Node → Python: امضای Node با پیاده‌سازی Python یکسان است', { skip: !have && 'hub/ یا python3 در دسترس نیست' }, () => {
  const code = `
import sys, json
sys.path.insert(0, ${JSON.stringify(path.dirname(PY))})
from engine_signing import sign_internal_request
print(json.dumps(sign_internal_request(${JSON.stringify(SECRET)}, 'PUT', '/internal/v1/tenants/a/members', '{"members":[]}', timestamp=1700000000, nonce='abcdefghijklmnopqrstu')))`;
  const r = spawnSync('python3', ['-I', '-c', code], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const py = JSON.parse(r.stdout);
  const node = sign({ secret: SECRET, method: 'PUT', path: '/internal/v1/tenants/a/members', timestamp: 1700000000, nonce: 'abcdefghijklmnopqrstu', body: '{"members":[]}' });
  assert.equal(py['X-Hub-Signature'], node);
});
