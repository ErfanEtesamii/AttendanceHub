// رمزنگاری توکن‌های اختصاصی بات در حالت سکون (AES-256-GCM). کلید: ENGINE_ENCRYPTION_KEY (حداقل ۳۲ نویسه).
const crypto = require('crypto');

function keyFrom(secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('ENGINE_ENCRYPTION_KEY باید حداقل ۳۲ نویسه باشد.');
  return crypto.createHash('sha256').update(secret).digest();
}

function encrypt(plain, secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${enc.toString('base64url')}`;
}

function decrypt(box, secret) {
  const [v, iv, tag, data] = String(box).split('.');
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('قالب داده رمزشده نامعتبر است.');
  const d = crypto.createDecipheriv('aes-256-gcm', keyFrom(secret), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
}

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
function safeEqualHex(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

module.exports = { encrypt, decrypt, sha256, safeEqualHex };
