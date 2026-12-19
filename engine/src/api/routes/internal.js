// /internal/v1/* — فقط Hub (HMAC). فقط در حالت MULTI_TENANT و وقتی INTERNAL_API_SECRET تنظیم باشد نصب می‌شود.
const express = require('express');
const config = require('../../config');
const tenancy = require('../../tenancy');
const { verifyRequest, createNonceStore } = require('../../tenancy/internalAuth');
const { createInternalApi } = require('../../tenancy/internalApi');
const { provisionTenant } = require('../../tenancy/provisioning');
const { getDb } = require('../../db/connection');
const { miniAppUrl } = require('../../tenancy/tenantConfig');

// آدرس Mini App همین شرکت، بدون نیاز به ردیف واقعی registry (برای دکمه‌ی منوی بات هنگام ثبت/تعویض بات).
const miniAppUrlFor = (id, slug) => tenancy.runWithTenant({ id, slug, kind: 'own' }, () => miniAppUrl());

function createInternalRouter({ registrar = null } = {}) {
  const { openDatabase } = require('../../db/connection');
  const nonceStore = createNonceStore(openDatabase(config.registryPath));
  const api = createInternalApi({
    registry: tenancy.getRegistry(),
    bindings: tenancy.getBindings(),
    index: tenancy.getTelegramIndex(),
    provisionTenant: (args) => provisionTenant({ ...args, getDb }),
    runWithTenant: tenancy.runWithTenant,
    getDb,
    usersRepository: require('../../repositories/usersRepository'),
    settingsRepository: require('../../repositories/settingsRepository'),
    encryptionReady: !!config.engineEncryptionKey && config.engineEncryptionKey.length >= 32,
  });

  const router = express.Router();
  router.use((req, res, next) => {
    const r = verifyRequest(
      { secret: config.internalApiSecret, nonceStore },
      { method: req.method, path: req.originalUrl.split('?')[0], headers: req.headers, rawBody: req.rawBody ? req.rawBody.toString('utf8') : '' }
    );
    if (!r.ok) return res.status(r.code).json({ error: r.reason });
    return next();
  });
  const send = (res, out) => res.status(out.status).json(out.body);
  const reg = () => registrar || require('../../tenancy/botRegistrar').createBotRegistrar({
    api: require('../../tenancy/telegramApi').createTelegramApi({ proxyUrl: config.telegramProxyUrl }), bindings: tenancy.getBindings(), publicBaseUrl: config.publicBaseUrl });
  router.post('/tenants', async (req, res) => {
    const out = api.provision(req.body);
    const bot = req.body && req.body.bot;
    if (out.status < 300 && bot && bot.mode === 'dedicated') {
      const r = await reg().registerDedicated(req.body.id, { token: bot.token, secret: bot.webhook_secret, menuButtonUrl: miniAppUrlFor(req.body.id, req.body.slug) });
      out.body.webhook = r.ok ? { status: 'registered', username: r.username } : { status: 'failed', error: r.error };
    }
    send(res, out);
  });
  // تعویض/ثبت مجدد بات (همان ترتیب امن). shared ⇒ برگشت به بات مشترک.
  router.put('/tenants/:id/bot', async (req, res) => {
    const t = tenancy.getRegistry().getById(req.params.id);
    if (!t || t.status === 'deleted') return send(res, { status: 404, body: { error: 'not_found' } });
    const b = req.body || {};
    if (b.mode === 'shared') { tenancy.getBindings().setShared(t.id); return send(res, { status: 200, body: { mode: 'shared' } }); }
    if (b.mode !== 'dedicated') return send(res, { status: 400, body: { error: 'mode نامعتبر' } });
    const r = await reg().registerDedicated(t.id, { token: b.token, secret: b.webhook_secret, menuButtonUrl: miniAppUrlFor(t.id, t.slug) });
    return send(res, r.ok ? { status: 200, body: { mode: 'dedicated', username: r.username } } : { status: 502, body: { error: r.error } });
  });
  router.patch('/tenants/:id', (req, res) => send(res, api.patch(req.params.id, req.body || {})));
  router.put('/tenants/:id/members', (req, res) => send(res, api.syncMembers(req.params.id, req.body)));
  router.get('/tenants/:id/health', (req, res) => send(res, api.health(req.params.id)));
  return router;
}

module.exports = { createInternalRouter };
