// تنظیمات مؤثر «شرکت جاری» (R2). در حالت تک‌شرکتی یا شرکت legacy همان config سراسری؛
// در شرکت معمولی مقدارها از DB همان شرکت می‌آیند و نبودنشان fail-closed است (هرگز پیش‌فرض شرکت دیگر نمی‌شود).
const crypto = require('crypto');
const path = require('path');
const config = require('../config');
const { currentTenant } = require('./context');

function activeTenant() {
  return config.multiTenant ? currentTenant() : null;
}

function rawSetting(key) {
  const { getDb } = require('../db/connection');
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}

// رنج شبکهٔ مجاز؛ null = تعریف نشده ⇒ هیچ IP‌ای داخل شبکه نیست (R5 این را به policy کامل ارتقا می‌دهد)
function allowedNetworkCidr() {
  const t = activeTenant();
  if (!t || t.kind === 'legacy') return config.allowedNetworkCidr;
  return rawSetting('allowed_network_cidr') || null;
}

function publicOrigin() {
  const base = config.publicBaseUrl || config.miniAppUrl;
  if (!base) return null;
  try { return new URL(base).origin; } catch (_) { return null; }
}

// آدرس Mini App شرکت: legacy/تک‌شرکتی = config.miniAppUrl؛ شرکت معمولی = <origin>/c/<slug>/
function miniAppUrl() {
  const t = activeTenant();
  if (!t || t.kind === 'legacy') return config.miniAppUrl || null;
  if (config.tenantBaseDomain) return `https://${t.slug}.${config.tenantBaseDomain}/`; // حالت زیردامنه (مسیر ریشه)
  const origin = publicOrigin();
  return origin ? `${origin}/c/${t.slug}/` : null;
}

// پیشوند مسیر شرکت برای ساخت لینک پنل ('' در حالت تک‌شرکتی)
function pathPrefix() {
  const t = activeTenant();
  if (config.tenantBaseDomain) return ''; // زیردامنه: مسیرها ریشه‌اند
  return t && t.kind !== 'legacy' ? `/c/${t.slug}` : '';
}

// راز امضای نشست پنل: در شرکت معمولی مشتق‌شده از (راز سراسری + شناسهٔ شرکت)؛
// پس کوکی یک شرکت هرگز در شرکت دیگر معتبر نیست (userId در هر DB از ۱ شروع می‌شود؛ بدون این جدا‌سازی ارتقای دسترسی ممکن بود).
function sessionSecret() {
  const t = activeTenant();
  if (!t) return config.adminSessionSecret;
  return crypto.createHmac('sha256', config.adminSessionSecret).update(`tenant-session:${t.id}`).digest('hex');
}

// مسیر کوکی: شرکت معمولی = /c/<slug> (کوکی بین شرکت‌ها ارسال نمی‌شود)
function sessionCookiePath() {
  return pathPrefix() || '/';
}

// توکن بات مؤثر شرکت: اختصاصی (رمزگشایی‌شده) یا مشترک؛ legacy/تک‌شرکتی = config
function botToken() {
  const t = activeTenant();
  if (!t || t.kind === 'legacy') return config.telegramBotToken;
  const { decrypt } = require('./secretBox');
  const b = require('./index').getBindings().get(t.id);
  if (b && b.mode === 'dedicated' && b.token_ciphertext) return decrypt(b.token_ciphertext, config.engineEncryptionKey);
  return config.telegramBotToken;
}

// زیرپوشه‌ی جدا به‌ازای هر tenant.id زیر یک مسیر پایه (مطابق الگوی backups/<tenant.id> در connectionManager.js)؛
// legacy/تک‌شرکتی = خودِ مسیر پایه، بدون تغییر (سازگار با استقرار موجود Farazhonar).
function tenantPath(baseDir) {
  if (!baseDir) return baseDir;
  const t = activeTenant();
  return !t || t.kind === 'legacy' ? baseDir : path.join(baseDir, t.id);
}

// پوشه‌ی پیوست‌ها/عکس‌های شرکت: تا پیوست‌های شرکت‌ها قاطی نشوند.
function attachmentsDir() {
  return tenantPath(config.attachmentsDir);
}

// پوشه‌ی بک‌آپ روزانه‌ی شرکت: وگرنه چند شرکت در یک دقیقه یک نام فایل یکسان می‌سازند و بک‌آپ هم‌دیگر را بازنویسی می‌کنند.
function backupDir() {
  return tenantPath(config.monitor.backupDir);
}

module.exports = { botToken, allowedNetworkCidr, miniAppUrl, pathPrefix, sessionSecret, sessionCookiePath, publicOrigin, tenantPath, attachmentsDir, backupDir };
