require('../helpers/testEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const config = require('../../src/config');
const tenancy = require('../../src/tenancy');
const tc = require('../../src/tenancy/tenantConfig');
const { sign, verifyRequest, createNonceStore } = require('../../src/tenancy/internalAuth');
const sso = require('../../src/tenancy/ssoToken');
const { createInternalApi } = require('../../src/tenancy/internalApi');
const { provisionTenant } = require('../../src/tenancy/provisioning');
const { createTenantResolver, hostSlug } = require('../../src/tenancy/tenantResolver');
const { getDb, openDatabase, closeDb } = require('../../src/db/connection');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hubint-'));
Object.assign(config, { tenantsDir: path.join(tmp, 't'), registryPath: path.join(tmp, 'r.db'), dbPath: path.join(tmp, 'legacy.db') });
const SECRET = 's'.repeat(40);
const KEY = 'k'.repeat(40);
config.engineEncryptionKey = KEY;
config.adminSessionSecret = 'a-test-secret-long-enough-0123456789-xyz';
test.after(() => { config.multiTenant = false; config.tenantBaseDomain = ''; tenancy.reset(); closeDb(); try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ویندوز: فایل SQLite هنوز قفل است؛ پوشه‌ی temp است */ }; });

// ---------- HMAC سرویس‌به‌سرویس ----------
function signedReq(over = {}, clock = { t: 1_700_000_000_000 }) {
  const method = over.method || 'POST', p = over.path || '/internal/v1/tenants', body = over.body === undefined ? '{"a":1}' : over.body;
  const timestamp = over.timestamp ?? Math.floor(clock.t / 1000), nonce = over.nonce || 'n'.repeat(20);
  const signature = over.signature || sign({ secret: SECRET, method, path: p, timestamp, nonce, body });
  return { method, path: p, rawBody: body, headers: { 'x-hub-timestamp': String(timestamp), 'x-hub-nonce': nonce, 'x-hub-signature': signature } };
}
test('internalAuth: معتبر، replay، قدیمی، دستکاری body/path، نبود راز', () => {
  const clock = { t: 1_700_000_000_000 };
  const store = createNonceStore(openDatabase(path.join(tmp, 'n.db')), () => clock.t);
  const ctx = { secret: SECRET, nonceStore: store, now: () => clock.t };
  assert.equal(verifyRequest(ctx, signedReq({}, clock)).ok, true);
  assert.equal(verifyRequest(ctx, signedReq({}, clock)).reason, 'replay');
  assert.equal(verifyRequest(ctx, signedReq({ nonce: 'm'.repeat(20), timestamp: 1_700_000_000 - 301 }, clock)).reason, 'stale');
  const r = signedReq({ nonce: 'p'.repeat(20) }, clock); r.rawBody = '{"a":2}';
  assert.equal(verifyRequest(ctx, r).reason, 'bad_signature');
  const r2 = signedReq({ nonce: 'q'.repeat(20) }, clock); r2.path = '/internal/v1/other';
  assert.equal(verifyRequest(ctx, r2).reason, 'bad_signature');
  assert.equal(verifyRequest(ctx, signedReq({ nonce: 'q'.repeat(20) }, clock)).ok, true, 'nonce امضای نامعتبر سوزانده نشد');
  assert.equal(verifyRequest({ ...ctx, secret: '' }, signedReq({}, clock)).code, 503);
  assert.equal(verifyRequest(ctx, { method: 'POST', path: '/x', headers: {}, rawBody: '' }).reason, 'bad_headers');
});

// ---------- SSO ----------
test('SSO: معتبر، یک‌بارمصرف، منقضی، شرکت اشتباه، امضا، عمر زیاد', () => {
  const clock = { t: 1_700_000_000_000 };
  const jtiStore = sso.createJtiStore(openDatabase(path.join(tmp, 'j.db')), () => clock.t);
  const ctx = (tid = 'acme') => ({ secret: SECRET, jtiStore, expectedTid: tid, now: () => clock.t });
  const tok = sso.issue({ secret: SECRET, tid: 'acme', hid: 'hub-user-0001', now: () => clock.t });
  assert.deepEqual(sso.verify(ctx(), tok), { ok: true, tid: 'acme', hid: 'hub-user-0001' });
  assert.equal(sso.verify(ctx(), tok).reason, 'replay');
  const t2 = sso.issue({ secret: SECRET, tid: 'acme', hid: 'hub-user-0001', now: () => clock.t });
  assert.equal(sso.verify(ctx('other'), t2).reason, 'wrong_tenant');
  clock.t += 61_000;
  assert.equal(sso.verify(ctx(), sso.issue({ secret: SECRET, tid: 'acme', hid: 'hub-user-0001', ttlSeconds: 10, now: () => clock.t - 61_000 })).reason, 'expired');
  clock.t = 1_700_000_000_000;
  assert.equal(sso.verify(ctx(), t2.slice(0, -2) + '00').reason, 'bad_signature');
  assert.throws(() => sso.issue({ secret: SECRET, tid: 'a', hid: 'h', ttlSeconds: 3600 }));
  assert.equal(sso.verify({ ...ctx(), secret: 'x' }, tok).reason, 'not_configured');
  assert.equal(sso.verify(ctx(), 'x'.repeat(5000)).reason, 'malformed');
});

// ---------- API داخلی ----------
function makeApi() {
  config.multiTenant = true;
  config.registryPath = path.join(tmp, `api-${Math.random().toString(36).slice(2)}.db`);
  tenancy.reset();
  const registry = tenancy.getRegistry(), bindings = tenancy.getBindings();
  return { registry, bindings, api: createInternalApi({
    registry, bindings, index: tenancy.getTelegramIndex(),
    provisionTenant: (a) => provisionTenant({ ...a, getDb }), runWithTenant: tenancy.runWithTenant, getDb,
    usersRepository: require('../../src/repositories/usersRepository'), settingsRepository: require('../../src/repositories/settingsRepository'), encryptionReady: true,
  }) };
}
const OWNER = { hub_user_id: 'hub-owner-0001', full_name: 'مالک نمونه', role: 'owner' };

test('provision: ساخت شرکت + owner + تنظیمات؛ idempotent؛ ورودی نامعتبر ۴۰۰', () => {
  const { api, registry } = makeApi();
  const body = { id: 'newco', slug: 'newco', owner: OWNER, settings: { timezone: 'Asia/Tehran', work_day_start: '09:00', work_day_end: '17:00', allowed_network_cidr: '203.0.113.0/24' } };
  const r = api.provision(body);
  assert.equal(r.status, 201);
  assert.equal(api.provision(body).status, 200, 'idempotent');
  tenancy.runWithTenant(registry.getById('newco'), () => {
    const u = getDb().prepare("SELECT role, is_active, hub_user_id FROM users WHERE hub_user_id = ?").get(OWNER.hub_user_id);
    assert.deepEqual({ ...u }, { role: 'owner', is_active: 1, hub_user_id: OWNER.hub_user_id });
    assert.equal(getDb().prepare('SELECT COUNT(*) AS c FROM users').get().c, 1, 'owner دوباره ساخته نشد');
    assert.equal(tc.allowedNetworkCidr(), '203.0.113.0/24');
    assert.equal(require('../../src/repositories/settingsRepository').getAll().workDayStart, '09:00');
  });
  for (const bad of [{ ...body, id: '../x' }, { ...body, id: 'okid', slug: 'Bad_Slug' }, { ...body, id: 'okid2', slug: 'okid2', owner: null },
    { ...body, id: 'okid3', slug: 'okid3', settings: { allowed_network_cidr: 'garbage' } }, { ...body, id: 'okid4', slug: 'okid4', settings: { evil: 1 } },
    { ...body, id: 'okid5', slug: 'okid5', bot: { mode: 'dedicated' } }, { ...body, id: 'okid6', slug: 'okid6', name: '  ' }, { ...body, id: 'okid7', slug: 'okid7', name: 'x'.repeat(161) }]) assert.equal(api.provision(bad).status, 400, JSON.stringify(bad).slice(0, 60));
  for (const id of ['okid', 'okid2', 'okid3', 'okid4', 'okid5', 'okid6', 'okid7']) assert.equal(registry.getById(id), null, `${id}: ورودی بد = هیچ شرکتی ساخته نمی‌شود`);
});

test('provision: name نمایشی ذخیره می‌شود؛ patch می‌تواند آن را تغییر دهد', () => {
  const { api, registry } = makeApi();
  assert.equal(api.provision({ id: 'withname', slug: 'withname', owner: OWNER, name: 'شرکت الف' }).status, 201);
  assert.equal(registry.getById('withname').name, 'شرکت الف');
  assert.equal(api.patch('withname', { name: 'شرکت ب' }).status, 200);
  assert.equal(registry.getById('withname').name, 'شرکت ب');
  assert.equal(api.patch('withname', { name: null }).status, 200, 'پاک‌کردن نام با null مجاز است');
  assert.equal(registry.getById('withname').name, null);
  assert.equal(api.patch('withname', { name: '  ' }).status, 400, 'فقط فاصله رد می‌شود (برای پاک‌کردن name:null بفرستید)');
  assert.equal(api.patch('withname', { name: 'x'.repeat(161) }).status, 400);
});

test('ثبت بات اختصاصی: اول تلگرام، بعد binding؛ توکن رمز می‌شود و botToken() همان را برمی‌گرداند', async () => {
  const { api, bindings, registry } = makeApi();
  assert.equal(api.provision({ id: 'dedi', slug: 'dedi', owner: { ...OWNER, hub_user_id: 'hub-owner-0002' } }).status, 201);
  assert.equal(bindings.get('dedi').mode, 'shared', 'تا ثبت موفق webhook روی بات مشترک است');
  const { createBotRegistrar } = require('../../src/tenancy/botRegistrar');
  const { createTelegramApi } = require('../../src/tenancy/telegramApi');
  const TOKEN = '123456789:' + 'A'.repeat(35), SECRET = 'w'.repeat(24);
  const calls = [];
  const fetchOk = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true, json: async () => ({ ok: true, result: { username: 'acme_bot' } }) }; };
  const reg = createBotRegistrar({ api: createTelegramApi({ fetchImpl: fetchOk }), bindings, publicBaseUrl: 'https://tg.example.com/' });
  const r = await reg.registerDedicated('dedi', { token: TOKEN, secret: SECRET });
  assert.deepEqual(r, { ok: true, username: 'acme_bot' });
  assert.match(calls[0].url, /\/getMe$/);
  assert.match(calls[1].url, /\/setWebhook$/);
  assert.equal(calls[1].body.url, 'https://tg.example.com/tg/webhook/dedi');
  assert.equal(calls[1].body.secret_token, SECRET);
  assert.ok(!JSON.stringify(bindings.get('dedi')).includes(TOKEN), 'توکن خام ذخیره نمی‌شود');
  assert.equal(tenancy.runWithTenant(registry.getById('dedi'), () => (config.multiTenant = true, tc.botToken())), TOKEN);
  assert.equal(config.multiTenant && tenancy.runWithTenant({ id: 'fh', kind: 'legacy' }, () => tc.botToken()), config.telegramBotToken);
});

test('telegramApi: proxyUrl تنظیم‌شده ⇒ dispatcher به fetch می‌رسد؛ بدون آن ⇒ نه', async () => {
  const { createTelegramApi } = require('../../src/tenancy/telegramApi');
  const TOKEN = '222222222:' + 'E'.repeat(35);
  const seen = [];
  const f = async (url, init) => { seen.push(init.dispatcher); return { ok: true, json: async () => ({ ok: true, result: { username: 'x' } }) }; };
  await createTelegramApi({ fetchImpl: f }).getMe(TOKEN);
  assert.equal(seen.at(-1), undefined, 'بدون proxyUrl هیچ dispatcher‌ای تزریق نمی‌شود');
  await createTelegramApi({ fetchImpl: f, proxyUrl: 'http://127.0.0.1:38080' }).getMe(TOKEN);
  assert.ok(seen.at(-1), 'با proxyUrl، دیسپچر undici تزریق می‌شود');
  assert.equal(typeof seen.at(-1).dispatch, 'function', 'نمونه‌ی واقعی undici.ProxyAgent');
});

test('ثبت بات اختصاصی: menuButtonUrl ⇒ دکمه‌ی منو هم تنظیم می‌شود؛ بدون آن یا شکستش ثبت webhook را خراب نمی‌کند', async () => {
  const { bindings } = makeApi();
  const { createBotRegistrar } = require('../../src/tenancy/botRegistrar');
  const { createTelegramApi } = require('../../src/tenancy/telegramApi');
  const TOKEN = '555555555:' + 'D'.repeat(35), SECRET = 'w'.repeat(24);
  const calls = [];
  const fetchOk = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true, json: async () => ({ ok: true, result: { username: 'acme_bot' } }) }; };
  const reg = createBotRegistrar({ api: createTelegramApi({ fetchImpl: fetchOk }), bindings, publicBaseUrl: 'https://tg.example.com' });
  const r = await reg.registerDedicated('withmenu', { token: TOKEN, secret: SECRET, menuButtonUrl: 'https://tg.example.com/c/withmenu/' });
  assert.equal(r.ok, true, 'شکست دکمه‌ی منو ثبت webhook را خراب نمی‌کند');
  assert.match(calls[2].url, /\/setChatMenuButton$/);
  assert.deepEqual(calls[2].body.menu_button, { type: 'web_app', text: 'حضور و غیاب', web_app: { url: 'https://tg.example.com/c/withmenu/' } });

  const fetchFailMenu = async (url, init) => {
    const body = JSON.parse(init.body);
    if (url.endsWith('/setChatMenuButton')) return { ok: false, status: 400, json: async () => ({ ok: false, error_code: 400 }) };
    return { ok: true, json: async () => ({ ok: true, result: { username: 'acme_bot' } }), body };
  };
  const reg2 = createBotRegistrar({ api: createTelegramApi({ fetchImpl: fetchFailMenu }), bindings, publicBaseUrl: 'https://tg.example.com' });
  const r2 = await reg2.registerDedicated('menufail', { token: TOKEN, secret: SECRET, menuButtonUrl: 'https://tg.example.com/c/menufail/' });
  assert.equal(r2.ok, true, 'شکست دکمه‌ی منو غیرحیاتی است و ثبت را موفق نشان می‌دهد');
  assert.equal(bindings.get('menufail').mode, 'dedicated');

  const calls3 = [];
  const fetchNoMenu = async (url) => { calls3.push(url); return { ok: true, json: async () => ({ ok: true, result: { username: 'acme_bot' } }) }; };
  await createBotRegistrar({ api: createTelegramApi({ fetchImpl: fetchNoMenu }), bindings, publicBaseUrl: 'https://tg.example.com' }).registerDedicated('nomenu', { token: TOKEN, secret: SECRET });
  assert.equal(calls3.length, 2, 'بدون menuButtonUrl فقط getMe/setWebhook صدا زده می‌شود');
});

test('ثبت بات اختصاصی: شکست تلگرام ⇒ binding قبلی دست‌نخورده و توکن در خطا نیست', async () => {
  const { api, bindings } = makeApi();
  api.provision({ id: 'dedi2', slug: 'dedi2', owner: { ...OWNER, hub_user_id: 'hub-owner-0009' } });
  const { createBotRegistrar } = require('../../src/tenancy/botRegistrar');
  const { createTelegramApi } = require('../../src/tenancy/telegramApi');
  const TOKEN = '987654321:' + 'B'.repeat(35);
  const boom = async (url) => { throw new Error('connect ECONNREFUSED ' + url); };
  const reject = async () => ({ ok: false, status: 401, json: async () => ({ ok: false, error_code: 401 }) });
  for (const f of [boom, reject]) {
    const reg = createBotRegistrar({ api: createTelegramApi({ fetchImpl: f }), bindings, publicBaseUrl: 'https://tg.example.com' });
    const r = await reg.registerDedicated('dedi2', { token: TOKEN, secret: 'w'.repeat(24) });
    assert.equal(r.ok, false);
    assert.ok(!r.error.includes(TOKEN), 'توکن در پیام خطا نیست');
    assert.equal(bindings.get('dedi2').mode, 'shared');
  }
  // ورودی نامعتبر قبل از هر درخواست شبکه رد می‌شود
  const never = async () => { throw new Error('نباید صدا زده شود'); };
  const reg = createBotRegistrar({ api: createTelegramApi({ fetchImpl: never }), bindings, publicBaseUrl: 'http://insecure.example.com' });
  assert.equal((await reg.registerDedicated('dedi2', { token: 'bad', secret: 'w'.repeat(24) })).ok, false);
  assert.equal((await reg.registerDedicated('dedi2', { token: TOKEN, secret: 'short' })).ok, false);
});

test('ثبت بات مشترک: URL شامل shared و بدون PUBLIC_BASE_URL رد می‌شود', async () => {
  const { bindings } = makeApi();
  const { createBotRegistrar } = require('../../src/tenancy/botRegistrar');
  const { createTelegramApi } = require('../../src/tenancy/telegramApi');
  const urls = [];
  const f = async (url, init) => { urls.push(JSON.parse(init.body).url); return { ok: true, json: async () => ({ ok: true, result: { username: 'shared_bot' } }) }; };
  const TOKEN = '111111111:' + 'C'.repeat(35);
  const ok = await createBotRegistrar({ api: createTelegramApi({ fetchImpl: f }), bindings, publicBaseUrl: 'https://tg.example.com' }).registerShared({ token: TOKEN, secret: 's'.repeat(20) });
  assert.equal(ok.ok, true);
  assert.equal(urls.at(-1), 'https://tg.example.com/tg/webhook/shared');
  assert.equal((await createBotRegistrar({ api: createTelegramApi({ fetchImpl: f }), bindings, publicBaseUrl: '' }).registerShared({ token: TOKEN, secret: 's'.repeat(20) })).ok, false);
});

test('syncMembers: ایجاد/به‌روزرسانی/غیرفعال‌سازی و ابطال نشست؛ نقش نامعتبر رد', () => {
  const { api, registry } = makeApi();
  api.provision({ id: 'syn', slug: 'syn', owner: { ...OWNER, hub_user_id: 'hub-owner-0003' } });
  const m = { hub_user_id: 'hub-admin-0001', full_name: 'ادمین', role: 'admin' };
  assert.deepEqual(api.syncMembers('syn', { members: [m] }).body, { synced: 1, created: 1 });
  assert.deepEqual(api.syncMembers('syn', { members: [{ ...m, role: 'manager' }] }).body, { synced: 1, created: 0 });
  const t = registry.getById('syn');
  const sv = () => tenancy.runWithTenant(t, () => getDb().prepare('SELECT role, is_active, session_version AS sv FROM users WHERE hub_user_id = ?').get('hub-admin-0001'));
  assert.equal(sv().role, 'manager');
  const before = sv().sv;
  api.syncMembers('syn', { members: [{ ...m, role: 'manager', active: false }] });
  assert.equal(sv().is_active, 0);
  assert.ok(sv().sv > before, 'نشست‌های قبلی باطل شد');
  assert.equal(api.syncMembers('syn', { members: [{ ...m, role: 'root' }] }).status, 400);
  assert.equal(api.syncMembers('nope', { members: [] }).status, 404);
  assert.equal(api.syncMembers('syn', { members: new Array(501).fill(m) }).status, 400);
});

test('patch و health', () => {
  const { api } = makeApi();
  api.provision({ id: 'hlt', slug: 'hlt', owner: { ...OWNER, hub_user_id: 'hub-owner-0004' } });
  assert.deepEqual(api.health('hlt').body, { status: 'active', db: 'ok', bot: 'shared', users: 1, lastRecordAt: null });
  assert.equal(api.patch('hlt', { status: 'suspended' }).body.status, 'suspended');
  assert.equal(api.patch('hlt', { status: 'weird' }).status, 400);
  assert.equal(api.patch('nope', {}).status, 404);
  assert.equal(api.health('nope').status, 404);
});

// ---------- زیردامنه ----------
test('hostSlug و resolver زیردامنه‌ای', () => {
  assert.equal(hostSlug('acme.attend.example.com', 'attend.example.com'), 'acme');
  assert.equal(hostSlug('ACME.attend.example.com:8443', 'attend.example.com'), 'acme');
  for (const h of ['www.attend.example.com', 'attend.example.com', 'a.b.attend.example.com', 'x.evil.com', 'api.attend.example.com', 'ac.attend.example.com.evil.com']) assert.equal(hostSlug(h, 'attend.example.com'), null, h);
  assert.equal(hostSlug('acme.attend.example.com', ''), null);

  const { registry } = makeApi();
  registry.create({ id: 'acme', slug: 'acme' });
  const mw = createTenantResolver({ registry, baseDomain: 'attend.example.com' });
  const run = (host, url) => { const res = { code: null, status(c) { this.code = c; return this; }, json() { return this; } }; const req = { url, headers: { host } }; let seen; mw(req, res, () => { seen = tenancy.currentTenant(); }); return { res, req, seen }; };
  const ok = run('acme.attend.example.com', '/api/admin/users');
  assert.equal(ok.seen.id, 'acme'); assert.equal(ok.req.url, '/api/admin/users');
  assert.equal(run('ghost.attend.example.com', '/').res.code, 404);
  assert.equal(run('hub.attend.example.com', '/').seen, null, 'زیردامنهٔ رزرو شرکت نیست');
  config.tenantBaseDomain = 'attend.example.com';
  try {
    assert.equal(tenancy.runWithTenant({ id: 'acme', slug: 'acme' }, () => tc.miniAppUrl()), 'https://acme.attend.example.com/');
    assert.equal(tenancy.runWithTenant({ id: 'acme', slug: 'acme' }, () => tc.pathPrefix()), '');
    assert.equal(tenancy.runWithTenant({ id: 'acme', slug: 'acme' }, () => tc.sessionCookiePath()), '/');
    assert.equal(require('../../src/bot/panelLinks').panelUrl.call ? tenancy.runWithTenant({ id: 'acme', slug: 'acme' }, () => require('../../src/bot/panelLinks').panelUrl({ view: 'x' })) : '', 'https://acme.attend.example.com/admin/?go=x');
  } finally { config.tenantBaseDomain = ''; }
});

test('notifier: چندشرکتی بدون زمینهٔ شرکت = ارسال نمی‌شود (fail-closed)', async () => {
  config.multiTenant = true;
  const notifier = require('../../src/bot/notifier');
  assert.equal(await notifier.sendMessage(123, 'x'), false);
  config.multiTenant = false;
});

test('plan_limits.max_members: سقف اعضا در engine هم اعمال می‌شود (R8)', () => {
  const { api } = makeApi();
  assert.equal(api.provision({ id: 'tiny', slug: 'tiny', owner: OWNER, plan_limits: { max_members: 2 } }).status, 201);
  const m = (n) => ({ hub_user_id: `hub-user-000${n}`, full_name: `عضو ${n}`, role: 'employee' });
  assert.equal(api.syncMembers('tiny', { members: [m(1)] }).status, 200);
  const over = api.syncMembers('tiny', { members: [m(2)] });
  assert.equal(over.status, 400);
  assert.match(over.body.error, /plan_limit/);
  assert.equal(api.syncMembers('tiny', { members: [{ ...m(1), full_name: 'تغییر نام' }] }).status, 200, 'ویرایش عضو موجود مجاز است');
});

test('PATCH plan_limits: تغییر پلن بعد از ساخت اعمال می‌شود؛ ورودی نامعتبر رد', () => {
  const { api, registry } = makeApi();
  api.provision({ id: 'upg', slug: 'upg', owner: { ...OWNER, hub_user_id: 'hub-owner-0077' }, plan_limits: { max_members: 1 } });
  const m = { hub_user_id: 'hub-user-0077', full_name: 'عضو', role: 'employee' };
  assert.equal(api.syncMembers('upg', { members: [m] }).status, 400, 'پلن پر است');
  for (const bad of [{ max_members: 0 }, { max_members: 'x' }, { evil: 5 }, [1], 'x']) assert.equal(api.patch('upg', { plan_limits: bad }).status, 400);
  assert.equal(api.patch('upg', { plan_limits: { max_members: 5 } }).status, 200);
  assert.equal(registry.getById('upg').plan_limits.max_members, 5);
  assert.equal(api.syncMembers('upg', { members: [m] }).status, 200, 'بعد از ارتقا مجاز است');
  assert.equal(api.patch('upg', { plan_limits: null }).status, 200);
});

test('سیاست حضور از Hub: چند رنج CIDR + حالت + محدوده‌ها (جایگزینی کامل)، اعتبارسنجی و سقف پلن', () => {
  const { api, registry } = makeApi();
  const lp = { mode: 'ip_or_location', geofences: [{ name: 'دفتر', lat: 35.7, lng: 51.4, radius_m: 150 }, { name: 'انبار', lat: 35.8, lng: 51.3, radius_m: 200 }] };
  const body = { id: 'polco', slug: 'polco', owner: { ...OWNER, hub_user_id: 'hub-owner-0042' }, settings: { allowed_network_cidr: '203.0.113.0/24, 10.1.0.0/16' }, location_policy: lp };
  assert.equal(api.provision(body).status, 201);
  const repo = require('../../src/repositories/locationPolicyRepository');
  const { isIpInCidr } = require('../../src/middleware/networkRestriction');
  tenancy.runWithTenant(registry.getById('polco'), () => {
    assert.equal(repo.getPolicy().mode, 'ip_or_location');
    assert.equal(repo.listGeofences().length, 2);
    const cidr = tc.allowedNetworkCidr();
    assert.equal(isIpInCidr('10.1.9.9', cidr), true);
    assert.equal(isIpInCidr('203.0.113.7', cidr), true);
    assert.equal(isIpInCidr('8.8.8.8', cidr), false);
  });
  // PATCH: جایگزینی کامل محدوده‌ها
  assert.equal(api.patch('polco', { location_policy: { mode: 'location', geofences: [lp.geofences[0]] } }).status, 200);
  tenancy.runWithTenant(registry.getById('polco'), () => assert.equal(repo.listGeofences().length, 1));
  // نامعتبر: مود ناشناس، location بدون محدوده، شعاع خارج از بازه، بیش از سقف پلن، CIDR خراب در لیست
  for (const bad of [{ mode: 'x', geofences: [] }, { mode: 'location', geofences: [] }, { mode: 'location', geofences: [{ ...lp.geofences[0], radius_m: 5 }] }]) {
    assert.equal(api.patch('polco', { location_policy: bad }).status, 400);
  }
  assert.equal(api.patch('polco', { plan_limits: { max_geofences: 1 }, location_policy: lp }).status, 400);
  assert.equal(api.patch('polco', { settings: { allowed_network_cidr: '10.0.0.0/8,garbage' } }).status, 400);
  tenancy.runWithTenant(registry.getById('polco'), () => assert.equal(repo.listGeofences().length, 1, 'درخواست رد‌شده چیزی را عوض نکرد'));
});

test('syncMembers: hub_user_id با فاصله/خط‌جدید trim می‌شود و دوباره‌ارسال کاربر تکراری نمی‌سازد', () => {
  const { api, registry } = makeApi();
  api.provision({ id: 'trm', slug: 'trm', owner: { ...OWNER, hub_user_id: ' hub-owner-0009\n' } });
  const m = { hub_user_id: '\thub-staff-0001 ', full_name: 'کارمند', role: 'manager' };
  assert.deepEqual(api.syncMembers('trm', { members: [m] }).body, { synced: 1, created: 1 });
  assert.deepEqual(api.syncMembers('trm', { members: [{ ...m, hub_user_id: 'hub-staff-0001' }] }).body, { synced: 1, created: 0 });
  assert.equal(api.syncMembers('trm', { members: [{ ...m, hub_user_id: 'bad id' }] }).status, 400);
  tenancy.runWithTenant(registry.getById('trm'), () => {
    const rows = getDb().prepare('SELECT hub_user_id FROM users WHERE hub_user_id IS NOT NULL ORDER BY hub_user_id').all().map((r) => r.hub_user_id);
    assert.deepEqual(rows, ['hub-owner-0009', 'hub-staff-0001']);
  });
});

test('syncMembers: department و مدیر مستقیم (manager_hub_user_id) هنگام ساخت اعمال می‌شود؛ مدیر ناشناس نادیده گرفته می‌شود', () => {
  const { api, registry } = makeApi();
  api.provision({ id: 'dpt', slug: 'dpt', owner: { ...OWNER, hub_user_id: 'hub-owner-0010' } });
  api.syncMembers('dpt', { members: [{ hub_user_id: 'hub-mgr-00001', full_name: 'سرپرست', role: 'manager' }] });
  api.syncMembers('dpt', { members: [
    { hub_user_id: 'hub-emp-00001', full_name: 'کارمند ۱', role: 'employee', department: '  مالی ', manager_hub_user_id: 'hub-mgr-00001' },
    { hub_user_id: 'hub-emp-00002', full_name: 'کارمند ۲', role: 'employee', manager_hub_user_id: 'hub-nobody-01' },
  ] });
  tenancy.runWithTenant(registry.getById('dpt'), () => {
    const db = getDb();
    const mgrId = db.prepare("SELECT id FROM users WHERE hub_user_id = 'hub-mgr-00001'").get().id;
    const e1 = db.prepare("SELECT department, manager_id FROM users WHERE hub_user_id = 'hub-emp-00001'").get();
    const e2 = db.prepare("SELECT department, manager_id FROM users WHERE hub_user_id = 'hub-emp-00002'").get();
    assert.deepEqual({ ...e1 }, { department: 'مالی', manager_id: mgrId });
    assert.deepEqual({ ...e2 }, { department: null, manager_id: null });
  });
});
