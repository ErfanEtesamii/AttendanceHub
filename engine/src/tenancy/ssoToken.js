// توکن SSO کوتاه‌عمر Hub → Engine (R4). قالب: base64url(JSON).HMAC. یک‌بارمصرف با jti.
const crypto = require('crypto');
const { safeEqualHex } = require('./secretBox');

const MAX_LIFETIME_S = 120;
const b64 = (s) => Buffer.from(s).toString('base64url');
const mac = (body, secret) => crypto.createHmac('sha256', secret).update(`sso.v1.${body}`).digest('hex');

function issue({ secret, tid, hid, jti = crypto.randomUUID(), ttlSeconds = 60, now = () => Date.now() }) {
  if (ttlSeconds > MAX_LIFETIME_S) throw new Error('ttl بیش از حد مجاز');
  const iat = Math.floor(now() / 1000);
  const body = b64(JSON.stringify({ tid, hid, jti, iat, exp: iat + ttlSeconds }));
  return `${body}.${mac(body, secret)}`;
}

function createJtiStore(db, now = () => Date.now()) {
  db.exec('CREATE TABLE IF NOT EXISTS sso_used (jti TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)');
  return {
    use(jti, expiresAtMs) {
      db.prepare('DELETE FROM sso_used WHERE expires_at < ?').run(now());
      return db.prepare('INSERT OR IGNORE INTO sso_used (jti, expires_at) VALUES (?, ?)').run(jti, expiresAtMs).changes === 1;
    },
  };
}

// خروجی: { ok:true, tid, hid } | { ok:false, reason }
function verify({ secret, jtiStore, expectedTid, now = () => Date.now() }, token) {
  if (!secret || secret.length < 32) return { ok: false, reason: 'not_configured' };
  if (typeof token !== 'string' || token.length > 2048) return { ok: false, reason: 'malformed' };
  const [body, sig] = token.split('.');
  if (!body || !sig || !safeEqualHex(mac(body, secret), sig)) return { ok: false, reason: 'bad_signature' };
  let p;
  try { p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch (_) { return { ok: false, reason: 'malformed' }; }
  const t = Math.floor(now() / 1000);
  if (!p || typeof p.tid !== 'string' || typeof p.hid !== 'string' || typeof p.jti !== 'string') return { ok: false, reason: 'malformed' };
  if (!Number.isInteger(p.exp) || !Number.isInteger(p.iat) || p.exp - p.iat > MAX_LIFETIME_S) return { ok: false, reason: 'bad_lifetime' };
  if (t >= p.exp || t < p.iat - 30) return { ok: false, reason: 'expired' };
  if (p.tid !== expectedTid) return { ok: false, reason: 'wrong_tenant' };
  if (!jtiStore.use(p.jti, p.exp * 1000 + 60000)) return { ok: false, reason: 'replay' };
  return { ok: true, tid: p.tid, hid: p.hid };
}

module.exports = { issue, verify, createJtiStore, MAX_LIFETIME_S };
