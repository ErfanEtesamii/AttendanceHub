require('../helpers/testEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const config = require('../../src/config');
const tenancy = require('../../src/tenancy');
const { sha256 } = require('../../src/tenancy/secretBox');
const { createBotHub } = require('../../src/tenancy/botHub');
const { createHubClient } = require('../../src/tenancy/hubClient');
const { sign } = require('../../src/tenancy/internalAuth');
const { getDb, closeDb } = require('../../src/db/connection');
const usersRepository = require('../../src/repositories/usersRepository');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'botjoin-'));
Object.assign(config, { tenantsDir: path.join(tmp, 't'), registryPath: path.join(tmp, 'r.db'), dbPath: path.join(tmp, 'legacy.db') });
test.after(() => { config.multiTenant = false; tenancy.reset(); closeDb(); try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ویندوز */ } });

config.engineEncryptionKey = 'k'.repeat(40);
const SECRET = 'h'.repeat(40);
const TOKEN = 'T'.repeat(32);
let n = 0;
function setup(hubReply) {
  config.multiTenant = true; tenancy.reset(); config.registryPath = path.join(tmp, `r${++n}.db`);
  const registry = tenancy.getRegistry();
  const sent = [];
  const hubClient = { enabled: true, calls: [], redeemJoin: async (a) => { hubClient.calls.push(a); return typeof hubReply === 'function' ? hubReply(a) : hubReply; } };
  const hub = createBotHub({ registry, index: tenancy.getTelegramIndex(), bindings: tenancy.getBindings(), createBot: () => ({ sendMessage: async (c, t) => { sent.push({ c, t }); }, processUpdate() {} }), sharedToken: 'S:T', sharedSecretHash: sha256('shared-secret-0123456789'), encryptionKey: 'k'.repeat(40), hubClient });
  return { registry, hub, sent, hubClient };
}
const join = (id, uid, tok = TOKEN) => ({ update_id: id, message: { message_id: 1, from: { id: uid, is_bot: false }, chat: { id: uid, type: 'private' }, text: `/start join_${tok}` } });
const post = (hub, upd) => hub.handleUpdate('shared', upd, 'shared-secret-0123456789');
const mkUser = (id, hid) => tenancy.runWithTenant({ id }, () => { const u = usersRepository.createUser({ fullName: 'کارمند', role: 'employee' }); getDb().prepare('UPDATE users SET hub_user_id = ? WHERE id = ?').run(hid, u.id); return u.id; });

test('shared bot: لینک جوین کاربر ناشناس را به کاربر همان شرکت وصل می‌کند و از آن به بعد شناخته می‌شود', async () => {
  const { registry, hub, sent, hubClient } = setup({ status: 'linked', company_id: 'co-a', hub_user_id: 'hub-user-0001' });
  registry.create({ id: 'co-a', slug: 'co-a' });
  const uid = mkUser('co-a', 'hub-user-0001');
  const r = await post(hub, join(1, 777));
  assert.deepEqual({ status: r.status, tenant: r.tenant }, { status: 'joined', tenant: 'co-a' });
  assert.deepEqual(hubClient.calls[0], { token: TOKEN, telegramId: 777, botId: 'shared' });
  assert.match(sent[0].t, /وصل شد/);
  assert.equal(tenancy.runWithTenant({ id: 'co-a' }, () => usersRepository.findById(uid).telegram_user_id), '777');
  assert.deepEqual(tenancy.getTelegramIndex().tenantsOf(777), ['co-a']);
  const next = await post(hub, { update_id: 2, message: { message_id: 2, from: { id: 777, is_bot: false }, chat: { id: 777, type: 'private' }, text: '/start' } });
  assert.equal(next.status, 'dispatched');
});

test('خطاهای Hub پیام فارسی روشن می‌دهند و هیچ اتصالی ساخته نمی‌شود', async () => {
  for (const [status, re] of [['expired', /منقضی/], ['invalid_link', /معتبر نیست/], ['already_linked', /قبلاً به کاربر دیگری/], ['unavailable', /در حال حاضر ممکن نیست/]]) {
    const { registry, hub, sent } = setup({ status });
    registry.create({ id: 'co-a', slug: 'co-a' });
    const r = await post(hub, join(1, 888));
    assert.equal(r.status, `join_${status}`); assert.match(sent[0].t, re);
    assert.deepEqual(tenancy.getTelegramIndex().tenantsOf(888), []);
  }
});

test('کاربر هنوز همگام نشده (یا آیدی تلگرام دست دیگری است) ⇒ not_synced و پیام راهنما', async () => {
  const a = setup({ status: 'linked', company_id: 'co-a', hub_user_id: 'hub-user-9999' });
  a.registry.create({ id: 'co-a', slug: 'co-a' });
  assert.equal((await post(a.hub, join(1, 555))).status, 'join_not_synced');
  assert.match(a.sent[0].t, /همگام‌سازی/);
  const b = setup({ status: 'linked', company_id: 'co-a', hub_user_id: 'hub-user-0002' });
  b.registry.create({ id: 'co-a', slug: 'co-a' });
  mkUser('co-a', 'hub-user-0002');
  tenancy.runWithTenant({ id: 'co-a' }, () => usersRepository.createUser({ telegramUserId: '556', fullName: 'دیگری', role: 'employee' }));
  assert.equal((await post(b.hub, join(1, 556))).status, 'join_not_synced');
});

test('فقط چت خصوصیِ خودِ کاربر و بدون بات؛ توکن شکل‌نادرست به Hub نمی‌رسد؛ بدون کلاینت Hub پیام واضح می‌دهد', async () => {
  const { registry, hub, hubClient } = setup({ status: 'linked', company_id: 'co-a', hub_user_id: 'x' });
  registry.create({ id: 'co-a', slug: 'co-a' });
  const group = join(1, 5); group.message.chat = { id: -100, type: 'group' };
  const bot = join(2, 6); bot.message.from.is_bot = true;
  const other = join(3, 7); other.message.chat.id = 999;
  const short = join(4, 8, 'short');
  for (const u of [group, bot, other, short]) await post(hub, u);
  assert.equal(hubClient.calls.length, 0);
  const noClient = createBotHub({ registry, index: tenancy.getTelegramIndex(), bindings: tenancy.getBindings(), createBot: () => ({ sendMessage: async () => {}, processUpdate() {} }), sharedToken: 'S:T', sharedSecretHash: sha256('shared-secret-0123456789'), encryptionKey: 'k'.repeat(40) });
  assert.equal((await post(noClient, join(5, 9))).status, 'join_unavailable');
});

test('dedicated bot: botId همان شناسه‌ی شرکت به Hub داده می‌شود', async () => {
  const { registry, hub, hubClient, sent } = setup({ status: 'expired' });
  registry.create({ id: 'co-a', slug: 'co-a' });
  tenancy.getBindings().setDedicated('co-a', { token: ['123', 'DEDICATED'].join(':'), webhookSecret: ['ded', 'secret', '0123456789abcdef'].join('-') });
  const r = await hub.handleUpdate('co-a', join(1, 321), ['ded', 'secret', '0123456789abcdef'].join('-'));
  assert.equal(r.status, 'join_expired'); assert.equal(hubClient.calls[0].botId, 'co-a'); assert.equal(sent.length, 1);
});

test('hubClient: امضا با قالب internalAuth (هدرهای X-Engine-*)، timeout/خطا ⇒ unavailable بدون درز اطلاعات', async () => {
  let seen;
  const ok = createHubClient({ baseUrl: 'http://hub.local/', secret: SECRET, fetchImpl: async (url, o) => { seen = { url, o }; return { ok: true, json: async () => ({ status: 'linked', company_id: 'c', hub_user_id: 'u' }) }; } });
  assert.equal((await ok.redeemJoin({ token: TOKEN, telegramId: 5, botId: 'shared' })).status, 'linked');
  assert.equal(seen.url, 'http://hub.local/api/v1/internal/telegram/join');
  const h = seen.o.headers;
  assert.equal(h['x-engine-signature'], sign({ secret: SECRET, method: 'POST', path: '/api/v1/internal/telegram/join', timestamp: Number(h['x-engine-timestamp']), nonce: h['x-engine-nonce'], body: seen.o.body }));
  assert.deepEqual(JSON.parse(seen.o.body), { token: TOKEN, telegram_user_id: 5, bot_id: 'shared' });
  const down = createHubClient({ baseUrl: 'http://10.0.0.5:8000', secret: SECRET, fetchImpl: async () => { throw new Error('connect ECONNREFUSED 10.0.0.5:8000'); } });
  assert.deepEqual(await down.redeemJoin({ token: TOKEN, telegramId: 5, botId: 'shared' }), { status: 'unavailable' });
  assert.equal(createHubClient({ baseUrl: '', secret: SECRET }).enabled, false);
  assert.equal(createHubClient({ baseUrl: 'http://h', secret: 'short' }).enabled, false);
});
