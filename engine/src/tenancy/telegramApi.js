// کلاینت حداقلی Telegram Bot API (getMe / setWebhook). fetch تزریق‌پذیر برای تست. توکن هرگز در خطا/لاگ نمی‌آید.
'use strict';

const TOKEN_RE = /^\d{5,}:[A-Za-z0-9_-]{30,}$/;
const SECRET_RE = /^[A-Za-z0-9_-]{16,256}$/;

// dispatcher پروکسی فقط یک‌بار به‌ازای هر proxyUrl ساخته می‌شود (نه هر تماس)؛ undici فقط هنگام تنظیم پروکسی لازم است.
const proxyAgents = new Map();
function dispatcherFor(proxyUrl) {
  if (!proxyUrl) return null;
  if (!proxyAgents.has(proxyUrl)) {
    const { ProxyAgent } = require('undici');
    proxyAgents.set(proxyUrl, new ProxyAgent(proxyUrl));
  }
  return proxyAgents.get(proxyUrl);
}

function createTelegramApi({ fetchImpl = globalThis.fetch, timeoutMs = 8000, proxyUrl = '' } = {}) {
  const dispatcher = dispatcherFor(proxyUrl);
  async function call(token, method, payload) {
    if (!TOKEN_RE.test(token || '')) throw new Error('فرمت توکن بات نامعتبر است.');
    let res;
    try {
      res = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload || {}), signal: AbortSignal.timeout(timeoutMs),
        ...(dispatcher ? { dispatcher } : {}),
      });
    } catch (e) {
      throw new Error('اتصال به تلگرام ناموفق بود.'); // پیام خام fetch می‌تواند URL (=توکن) داشته باشد
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* خالی */ }
    if (!res.ok || !data || data.ok !== true) throw new Error(`تلگرام ${method} را نپذیرفت (${(data && data.error_code) || res.status}).`);
    return data.result;
  }
  return {
    getMe: (token) => call(token, 'getMe'),
    setWebhook: (token, { url, secret }) => {
      if (!/^https:\/\/[^\s]+$/.test(url || '')) throw new Error('آدرس webhook باید HTTPS باشد.');
      if (!SECRET_RE.test(secret || '')) throw new Error('راز webhook نامعتبر است (۱۶–۲۵۶ نویسه از A-Za-z0-9_-).');
      return call(token, 'setWebhook', { url, secret_token: secret, allowed_updates: ['message', 'callback_query', 'my_chat_member'], max_connections: 20 });
    },
    // دکمه‌ی منوی بات (باز کردن Mini App). menuButtonUrl نامعتبر/HTTPS نبودن ⇒ دکمه پیش‌فرض تلگرام (بدون خطا؛ غیرحیاتی است).
    setChatMenuButton: (token, menuButtonUrl) => call(token, 'setChatMenuButton', {
      menu_button: /^https:\/\/[^\s]+$/.test(menuButtonUrl || '')
        ? { type: 'web_app', text: 'حضور و غیاب', web_app: { url: menuButtonUrl } }
        : { type: 'default' },
    }),
  };
}

module.exports = { createTelegramApi, TOKEN_RE, SECRET_RE };
