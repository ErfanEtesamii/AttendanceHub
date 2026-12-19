require('../helpers/testEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const config = require('../../src/config');
const tenancy = require('../../src/tenancy');
const { sha256, encrypt, decrypt } = require('../../src/tenancy/secretBox');
const { createBotHub, webhookHandler } = require('../../src/tenancy/botHub');
const { getDb, closeDb } = require('../../src/db/connection');
const usersRepository = require('../../src/repositories/usersRepository');
const session = require('../../src/bot/session');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bothub-'));
Object.assign(config, { tenantsDir: path.join(tmp, 't'), registryPath: path.join(tmp, 'r.db'), dbPath: path.join(tmp, 'legacy.db') });
const KEY = 'k'.repeat(40);
config.engineEncryptionKey = KEY;

test.after(() => { config.multiTenant = false; tenancy.reset(); closeDb(); try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ویندوز: فایل SQLite هنوز قفل است؛ پوشه‌ی temp است */ }; });

function fakeBotFactory() {
  const made = [];
  const createBot = ({ token, polling }) => {
    const bot = { token, polling, sent: [], processed: [],
      sendMessage: async (chatId, text, extra) => { bot.sent.push({ chatId, text, extra }); },
      processUpdate: (u) => { bot.processed.push({ update: u, tenant: tenancy.currentTenant() && tenancy.currentTenant().id, dbUsers: getDb().prepare('SELECT COUNT(*) AS c FROM users').get().c }); } };
    made.push(bot);
    return bot;
  };
  return { createBot, made };
}

let n = 0;
function setup() {
  config.multiTenant = true;
  tenancy.reset();
  config.registryPath = path.join(tmp, `r${++n}.db`); // رجیستری تازه برای هر تست
  const registry = tenancy.getRegistry();
  const index = tenancy.getTelegramIndex();
  const bindings = tenancy.getBindings();
  const f = fakeBotFactory();
  const hub = createBotHub({ registry, index, bindings, createBot: f.createBot, sharedToken: 'SHARED:TOKEN', sharedSecretHash: sha256('shared-secret-0123456789'), encryptionKey: KEY });
  return { registry, index, bindings, hub, ...f };
}
const msg = (id, uid, text = '/start') => ({ update_id: id, message: { message_id: 1, from: { id: uid, is_bot: false }, chat: { id: uid, type: 'private' }, text } });

test('secretBox: رفت‌وبرگشت، دستکاری و کلید کوتاه', () => {
  const box = encrypt('123:ABC', KEY);
  assert.equal(decrypt(box, KEY), '123:ABC');
  assert.notEqual(box, encrypt('123:ABC', KEY), 'iv تصادفی');
  assert.throws(() => decrypt(box.slice(0, -2) + 'AA', KEY));
  assert.throws(() => decrypt(box, 'z'.repeat(40)));
  assert.throws(() => encrypt('x', 'short'));
});

test('hook: ذخیرهٔ کاربر در شرکت، ایندکس تلگرام را همگام می‌کند (تغییر آیدی/غیرفعال‌سازی)', () => {
  const { registry, index } = setup();
  registry.create({ id: 'co-a', slug: 'co-a' });
  tenancy.runWithTenant({ id: 'co-a' }, () => {
    const u = usersRepository.createUser({ telegramUserId: '555', fullName: 'الف', role: 'employee' });
    assert.deepEqual(index.tenantsOf(555), ['co-a']);
    usersRepository.updateUser(u.id, { telegram_user_id: '556' });
    assert.deepEqual(index.tenantsOf(555), []);
    assert.deepEqual(index.tenantsOf(556), ['co-a']);
    usersRepository.deactivateUser(u.id);
    assert.deepEqual(index.tenantsOf(556), []);
  });
  config.multiTenant = false;
  const before = index.tenantsOf(777).length;
  usersRepository.createUser({ telegramUserId: '777', fullName: 'تک‌شرکتی', role: 'employee' });
  assert.equal(index.tenantsOf(777).length, before, 'حالت تک‌شرکتی ایندکس را لمس نمی‌کند');
});

test('بات مشترک: secret غلط ۴۰۳؛ کاربر ناشناس پیام راهنما؛ کاربر شرکت‌دار در زمینهٔ درست پردازش می‌شود', async () => {
  const { registry, index, hub, made } = setup();
  registry.create({ id: 'co-b', slug: 'co-b' });
  tenancy.runWithTenant({ id: 'co-b' }, () => usersRepository.createUser({ telegramUserId: '900', fullName: 'ب', role: 'employee' }));
  assert.equal((await hub.handleUpdate('shared', msg(1, 900), 'wrong')).status, 'forbidden');
  assert.equal((await hub.handleUpdate('shared', msg(2, 123456), 'shared-secret-0123456789')).status, 'unknown_user');
  assert.match(made[0].sent[0].text, /ثبت نشده/);
  const r = await hub.handleUpdate('shared', msg(3, 900), 'shared-secret-0123456789');
  assert.equal(r.status, 'dispatched');
  const p = made[0].processed[0];
  assert.equal(p.tenant, 'co-b');
  assert.equal(p.dbUsers, 1, 'handler روی DB همان شرکت اجرا شد');
  assert.equal(made[0].polling, false);
  assert.equal((await hub.handleUpdate('shared', msg(3, 900), 'shared-secret-0123456789')).status, 'duplicate');
});

test('کاربر عضو دو شرکت: انتخاب شرکت، و رد انتخاب شرکت غیرعضو', async () => {
  const { registry, hub, made } = setup();
  registry.create({ id: 'co-x', slug: 'co-x' });
  registry.create({ id: 'co-y', slug: 'co-y' });
  registry.create({ id: 'co-z', slug: 'co-z' });
  for (const id of ['co-x', 'co-y']) tenancy.runWithTenant({ id }, () => usersRepository.createUser({ telegramUserId: '42', fullName: id, role: 'employee' }));
  const S = 'shared-secret-0123456789';
  assert.equal((await hub.handleUpdate('shared', msg(10, 42), S)).status, 'choose');
  const kb = made[0].sent.at(-1).extra.reply_markup.inline_keyboard.flat().map((b) => b.callback_data);
  assert.deepEqual(kb, ['tsel:co-x', 'tsel:co-y']);
  const cb = (id, data) => ({ update_id: id, callback_query: { id: 'q', data, from: { id: 42, is_bot: false }, message: { chat: { id: 42 } } } });
  assert.equal((await hub.handleUpdate('shared', cb(11, 'tsel:co-z'), S)).status, 'ignored');
  assert.equal((await hub.handleUpdate('shared', cb(12, 'tsel:co-y'), S)).status, 'selected');
  const r = await hub.handleUpdate('shared', msg(13, 42), S);
  assert.equal(r.tenant, 'co-y');
});

test('کیبورد انتخاب‌شرکت: نام نمایشی به‌جای slug؛ بدون نام ⇒ همان slug', async () => {
  const { registry, hub, made } = setup();
  registry.create({ id: 'co-named', slug: 'co-named', name: 'شرکت نمونه' });
  registry.create({ id: 'co-unnamed', slug: 'co-unnamed' });
  for (const id of ['co-named', 'co-unnamed']) tenancy.runWithTenant({ id }, () => usersRepository.createUser({ telegramUserId: '77', fullName: id, role: 'employee' }));
  const S = 'shared-secret-0123456789';
  assert.equal((await hub.handleUpdate('shared', msg(20, 77), S)).status, 'choose');
  const kb = made[0].sent.at(-1).extra.reply_markup.inline_keyboard.flat();
  assert.deepEqual(kb.map((b) => b.text), ['شرکت نمونه', 'co-unnamed']);
  const cb = (id, data) => ({ update_id: id, callback_query: { id: 'q', data, from: { id: 77, is_bot: false }, message: { chat: { id: 77 } } } });
  await hub.handleUpdate('shared', cb(21, 'tsel:co-named'), S);
  assert.match(made[0].sent.at(-1).text, /شرکت فعال: شرکت نمونه/);
});

test('بات اختصاصی: توکن رمزشده ذخیره می‌شود؛ webhook فقط به همان شرکت می‌رود؛ شرکت معلق ۴۰۴', async () => {
  const { registry, bindings, hub, made } = setup();
  registry.create({ id: 'co-d', slug: 'co-d' });
  bindings.setDedicated('co-d', { token: '999:SECRET', webhookSecret: ['dedicated', 'secret', 'abcdef'].join('-') });
  assert.ok(!JSON.stringify(bindings.get('co-d')).includes('999:SECRET'), 'توکن خام ذخیره نشده');
  assert.equal((await hub.handleUpdate('co-d', msg(1, 5), 'shared-secret-0123456789')).status, 'forbidden', 'راز بات مشترک اینجا کار نمی‌کند');
  assert.equal((await hub.handleUpdate('co-d', msg(2, 5), 'dedicated-secret-abcdef')).status, 'dispatched');
  assert.equal(made[0].token, '999:SECRET');
  registry.setStatus('co-d', 'suspended');
  assert.equal((await hub.handleUpdate('co-d', msg(3, 5), 'dedicated-secret-abcdef')).status, 'not_found');
  assert.equal((await hub.handleUpdate('co-nope', msg(4, 5), 'x')).status, 'forbidden');
});

test('webhookHandler: کدهای HTTP و بلعیدن خطا با ۲۰۰', async () => {
  const mk = (botId, secret, body, hub) => {
    const res = { code: null, status(c) { this.code = c; return this; }, json() { return this; } };
    return webhookHandler(hub)({ params: { botId }, body, get: () => secret }, res).then(() => res.code);
  };
  const hub = { handleUpdate: async (id, u, s) => (s === 'ok' ? { status: 'dispatched' } : s === 'boom' ? Promise.reject(new Error('x')) : { status: 'forbidden' }) };
  assert.equal(await mk('shared', 'ok', {}, hub), 200);
  assert.equal(await mk('shared', 'bad', {}, hub), 403);
  assert.equal(await mk('shared', 'boom', {}, hub), 200);
  assert.equal(await mk('../x', 'ok', {}, hub), 404);
});

test('session بات: کلید شرکت‌محور؛ بدون زمینه مثل قبل', () => {
  config.multiTenant = true;
  tenancy.runWithTenant({ id: 'co-s1' }, () => session.start(1, 'leave'));
  tenancy.runWithTenant({ id: 'co-s2' }, () => assert.equal(session.get(1), null));
  tenancy.runWithTenant({ id: 'co-s1' }, () => assert.equal(session.get(1).flow, 'leave'));
  assert.equal(session.get(1), null, 'کلید ساده با کلید شرکت‌محور قاطی نمی‌شود');
  tenancy.runWithTenant({ id: 'co-s1' }, () => { session.clearAll(); assert.equal(session.get(1), null); });
  config.multiTenant = false;
  session.start(9, 'x'); assert.equal(session.get(9).flow, 'x'); session.clear(9);
});

test('fan-out jobها: همهٔ شرکت‌های فعال، با زمینه و بات خودشان؛ خطای یکی بقیه را نمی‌گیرد', async () => {
  const { createTenantFanOut } = require('../../src/tenancy/fanOut');
  const { registry } = setup();
  for (const id of ['job-a', 'job-b', 'job-c']) registry.create({ id, slug: id });
  registry.setStatus('job-c', 'suspended');
  const ran = [];
  const botsAsked = [];
  const fanOut = createTenantFanOut({
    forEachTenant: tenancy.forEachTenant,
    buildJobs: (bot) => [{ name: 'j1', run: async () => { const id = tenancy.currentTenant().id; if (id === 'job-a') throw new Error('boom'); ran.push([id, bot]); } }],
    wrapJob: (name, run) => async () => { try { await run(); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; } },
    getBotProvider: () => (t) => { botsAsked.push(t.id); return `bot-${t.id}`; },
    onError: () => {},
  });
  const res = await fanOut({ name: 'j1' })();
  assert.deepEqual(res.map((r) => r.tenant), ['job-a', 'job-b'], 'شرکت معلق اجرا نمی‌شود');
  assert.deepEqual(ran, [['job-b', 'bot-job-b']]);
  assert.deepEqual(botsAsked, ['job-a', 'job-b']);
  assert.equal(res[0].value.ok, false, 'خطای job-a ثبت شد ولی job-b اجرا شد');
  assert.deepEqual((await createTenantFanOut({ forEachTenant: tenancy.forEachTenant, buildJobs: () => [], wrapJob: () => async () => ({}), getBotProvider: () => null, onError() {} })({ name: 'zz' })()).map((r) => r.ok), [true, true]);
  config.multiTenant = false;
});
