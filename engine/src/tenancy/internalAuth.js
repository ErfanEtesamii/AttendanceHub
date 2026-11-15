// احراز درخواست‌های سرویس‌به‌سرویس Hub → Engine (R4): HMAC-SHA256 روی (method, path, timestamp, nonce, sha256(body)).
// timestamp ≤ ۳۰۰ ثانیه انحراف؛ nonce یک‌بارمصرف (ضد replay).
const crypto = require('crypto');
const { sha256, safeEqualHex } = require('./secretBox');

const MAX_SKEW_S = 300;
const NONCE_RE = /^[A-Za-z0-9_-]{16,64}$/;

function sign({ secret, method, path, timestamp, nonce, body }) {
  const canonical = [String(method).toUpperCase(), path, String(timestamp), nonce, sha256(body || '')].join('\n');
  return crypto.createHmac('sha256', secret).update(canonical).digest('hex');
}

function createNonceStore(db, now = () => Date.now()) {
  db.exec('CREATE TABLE IF NOT EXISTS internal_nonces (nonce TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)');
  return {
    // true = تازه ثبت شد؛ false = قبلاً دیده شده
    use(nonce, ttlMs = (MAX_SKEW_S * 2 + 60) * 1000) {
      db.prepare('DELETE FROM internal_nonces WHERE expires_at < ?').run(now());
      const r = db.prepare('INSERT OR IGNORE INTO internal_nonces (nonce, expires_at) VALUES (?, ?)').run(nonce, now() + ttlMs);
      return r.changes === 1;
    },
  };
}

function verifyRequest({ secret, nonceStore, now = () => Date.now() }, { method, path, headers, rawBody }) {
  if (!secret || secret.length < 32) return { ok: false, code: 503, reason: 'not_configured' };
  const ts = Number(headers['x-hub-timestamp']);
  const nonce = headers['x-hub-nonce'];
  const sig = headers['x-hub-signature'];
  if (!Number.isInteger(ts) || !nonce || !NONCE_RE.test(nonce) || !sig) return { ok: false, code: 401, reason: 'bad_headers' };
  if (Math.abs(now() / 1000 - ts) > MAX_SKEW_S) return { ok: false, code: 401, reason: 'stale' };
  const expected = sign({ secret, method, path, timestamp: ts, nonce, body: rawBody });
  if (!safeEqualHex(expected, sig)) return { ok: false, code: 401, reason: 'bad_signature' };
  // nonce فقط بعد از امضای معتبر مصرف می‌شود (مهاجم نتواند nonceها را بسوزاند)
  if (!nonceStore.use(nonce)) return { ok: false, code: 401, reason: 'replay' };
  return { ok: true };
}

module.exports = { sign, verifyRequest, createNonceStore, MAX_SKEW_S };
