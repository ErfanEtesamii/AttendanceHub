// ثبت webhook بات‌ها. ترتیب مهم: اول getMe و setWebhook موفق شود، بعد binding ذخیره شود (شکست ⇒ وضعیت قبلی دست‌نخورده).
'use strict';

function createBotRegistrar({ api, bindings, publicBaseUrl, log = () => {} }) {
  const base = String(publicBaseUrl || '').replace(/\/+$/, '');
  const urlFor = (botId) => `${base}/tg/webhook/${encodeURIComponent(botId)}`;
  const fail = (e) => ({ ok: false, error: e.message });

  // دکمه‌ی منو غیرحیاتی است: شکست آن هرگز webhook به‌تازگی ثبت‌شده را ناموفق نشان نمی‌دهد، فقط لاگ می‌شود.
  async function trySetMenuButton(token, menuButtonUrl) {
    if (!menuButtonUrl) return;
    try { await api.setChatMenuButton(token, menuButtonUrl); } catch (e) { log('menu_button_failed', { error: e.message }); }
  }

  return {
    urlFor,
    async registerShared({ token, secret, menuButtonUrl }) {
      if (!base) return { ok: false, error: 'PUBLIC_BASE_URL تنظیم نشده است.' };
      try {
        const me = await api.getMe(token);
        await api.setWebhook(token, { url: urlFor('shared'), secret });
        await trySetMenuButton(token, menuButtonUrl);
        return { ok: true, username: me.username };
      } catch (e) { return fail(e); }
    },
    async registerDedicated(tenantId, { token, secret, menuButtonUrl }) {
      if (!base) return { ok: false, error: 'PUBLIC_BASE_URL تنظیم نشده است.' };
      try {
        const me = await api.getMe(token);
        await api.setWebhook(token, { url: urlFor(tenantId), secret });
        bindings.setDedicated(tenantId, { token, webhookSecret: secret });
        await trySetMenuButton(token, menuButtonUrl);
        return { ok: true, username: me.username };
      } catch (e) { return fail(e); }
    },
  };
}

module.exports = { createBotRegistrar };
