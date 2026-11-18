// کلاینت امضاشده‌ی موتور → Hub (فقط بازخرید لینک جوین). قالب امضا همان internalAuth با هدرهای X-Engine-*.
'use strict';
const crypto = require('crypto');
const { sign } = require('./internalAuth');

const JOIN_PATH = '/api/v1/internal/telegram/join';

function createHubClient({ baseUrl, secret, fetchImpl = globalThis.fetch, timeoutMs = 8000 }) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  return {
    enabled: !!base && !!secret && secret.length >= 32,
    // → { status: 'linked'|'expired'|'invalid_link'|'already_linked'|'unavailable', company_id?, hub_user_id? }
    async redeemJoin({ token, telegramId, botId }) {
      const body = JSON.stringify({ token, telegram_user_id: Number(telegramId), bot_id: botId });
      const timestamp = Math.floor(Date.now() / 1000);
      const nonce = crypto.randomBytes(18).toString('base64url');
      const signature = sign({ secret, method: 'POST', path: JOIN_PATH, timestamp, nonce, body });
      try {
        const res = await fetchImpl(base + JOIN_PATH, {
          method: 'POST', body, signal: AbortSignal.timeout(timeoutMs),
          headers: { 'content-type': 'application/json', 'x-engine-timestamp': String(timestamp), 'x-engine-nonce': nonce, 'x-engine-signature': signature },
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data || typeof data.status !== 'string') return { status: 'unavailable' };
        return data;
      } catch (e) { return { status: 'unavailable' }; } // پیام خام fetch ممکن است آدرس داخلی را لو بدهد
    },
  };
}

module.exports = { createHubClient, JOIN_PATH };
