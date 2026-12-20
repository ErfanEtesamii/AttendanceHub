// نقطهٔ ورود لایهٔ چندشرکتی (R2). وابستگی به connection.js تنبل است تا require دایره‌ای نشود.
const path = require('path');
const config = require('../config');
const { runWithTenant, currentTenant, TenantContextError } = require('./context');
const { createConnectionManager } = require('./connectionManager');
const { createRegistry } = require('./registry');
const { createTelegramIndex } = require('./telegramIndex');

let manager = null;
let registry = null;
let telegramIndex = null;
let hub = null;
let bindings = null;
let ssoStore = null;

function getManager() {
  if (!manager) {
    const { openDatabase } = require('../db/connection');
    const { migrate } = require('../db/migrator');
    const logger = require('../utils/logger');
    manager = createConnectionManager({
      openDatabase,
      migrate,
      tenantsDir: config.tenantsDir,
      legacyDbPath: config.dbPath,
      maxOpen: config.tenantMaxOpenDbs,
      log: (event, data) => logger.info(`tenant_${event}`, data),
    });
  }
  return manager;
}

function getRegistry() {
  if (!registry) {
    const { openDatabase } = require('../db/connection');
    registry = createRegistry(openDatabase(config.registryPath));
  }
  return registry;
}

// اجرای تابع برای همهٔ شرکت‌های فعال، به‌ترتیب؛ خطای یک شرکت بقیه را متوقف نمی‌کند (برای jobها).
async function forEachTenant(fn, { onError } = {}) {
  const results = [];
  for (const tenant of getRegistry().listActive()) {
    try {
      results.push({ tenant: tenant.id, ok: true, value: await runWithTenant(tenant, () => fn(tenant)) });
    } catch (err) {
      if (onError) onError(tenant, err);
      results.push({ tenant: tenant.id, ok: false, error: err.message });
    }
  }
  return results;
}

function getTelegramIndex() {
  if (!telegramIndex) {
    const { openDatabase } = require('../db/connection');
    // همان فایل registry، اتصال مشترک از طریق getRegistry نمی‌شود؛ یک اتصال جدا و سبک
    telegramIndex = createTelegramIndex(openDatabase(config.registryPath));
  }
  return telegramIndex;
}

function getSsoStore() {
  if (!ssoStore) {
    const { openDatabase } = require('../db/connection');
    ssoStore = require('./ssoToken').createJtiStore(openDatabase(config.registryPath));
  }
  return ssoStore;
}

function getBindings() {
  if (!bindings) {
    const { openDatabase } = require('../db/connection');
    const { createBindings } = require('./botHub');
    bindings = createBindings(openDatabase(config.registryPath), require('./secretBox').encrypt, config.engineEncryptionKey);
  }
  return bindings;
}

// هاب بات چندشرکتی (تنبل؛ node-telegram-bot-api فقط هنگام ساخت بات لازم می‌شود)
function getBotHub() {
  if (!hub) {
    const { createBotHub } = require('./botHub');
    const { sha256 } = require('./secretBox');
    hub = createBotHub({
      registry: getRegistry(),
      index: getTelegramIndex(),
      bindings: getBindings(),
      createBot: (opts) => require('../bot').createBot(opts),
      sharedToken: config.telegramBotToken,
      sharedSecretHash: config.sharedWebhookSecret ? sha256(config.sharedWebhookSecret) : null,
      encryptionKey: config.engineEncryptionKey,
      hubClient: require('./hubClient').createHubClient({ baseUrl: config.hubBaseUrl, secret: config.internalApiSecret }),
      log: (e, d) => require('../utils/logger').warn(`tenant_bot_${e}`, d),
    });
  }
  return hub;
}

function reset() {
  if (manager) manager.closeAll();
  manager = null;
  registry = null;
  telegramIndex = null;
  bindings = null;
  ssoStore = null;
  if (hub) hub.closeAll();
  hub = null;
}

// اتصال فعلیِ شرکتِ زمینه، فقط اگر از قبل باز باشد (بدون باز کردن/ساختن دیتابیس)؛ برای خواندن‌های اختیاری مثل مجوزهای پویا
function peekCurrentDb() {
  const tenant = currentTenant();
  if (!tenant || !manager) return null;
  return manager.peek(tenant);
}

module.exports = { runWithTenant, currentTenant, TenantContextError, getManager, getRegistry, getTelegramIndex, getBindings, getSsoStore, getBotHub, forEachTenant, reset, peekCurrentDb };
