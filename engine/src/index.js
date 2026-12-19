// نقطه ورود اصلی فرآیند (از فاز ۳ به بعد): هم API بک‌اند (فاز ۱/۲) و هم بات تلگرام (فاز ۳)
// را در یک پروسه واحد بالا می‌آورد تا با NSSM به‌عنوان یک Windows Service ساده اجرا شود.
// اگر فقط API لازم است (بدون بات)، می‌توانید مستقیماً src/server.js را اجرا کنید.

const { start: startApiServer } = require('./server');
const { startBot, stopBot } = require('./bot');
const config = require('./config');
const logger = require('./utils/logger');
const { shutdown: shutdownLifecycle } = require('./utils/lifecycle');

function main() {
  const server = startApiServer({ manageSignals: false });
  let bot = null;

  if (config.multiTenant) {
    // R7: چندشرکتی = webhook (در server.js) + زمان‌بندی jobها برای همهٔ شرکت‌ها؛ polling تک‌بات استفاده نمی‌شود.
    const tenancy = require('./tenancy');
    require('./bot/scheduler').startSchedulers((tenant) => tenancy.getBotHub().botForTenant(tenant));
    // ثبت خودکار webhook بات مشترک (غیرمسدودکننده؛ شکست فقط لاگ می‌شود و سرور بالا می‌آید)
    if (config.telegramBotToken && config.sharedWebhookSecret && config.publicBaseUrl) {
      const { createBotRegistrar } = require('./tenancy/botRegistrar');
      createBotRegistrar({ api: require('./tenancy/telegramApi').createTelegramApi({ proxyUrl: config.telegramProxyUrl }), bindings: tenancy.getBindings(), publicBaseUrl: config.publicBaseUrl })
        .registerShared({ token: config.telegramBotToken, secret: config.sharedWebhookSecret, menuButtonUrl: config.miniAppUrl })
        .then((r) => (r.ok ? logger.info(`[main] webhook بات مشترک ثبت شد (@${r.username})`) : logger.warn(`[main] ثبت webhook بات مشترک ناموفق: ${r.error}`)));
    } else {
      logger.warn('[main] webhook بات مشترک ثبت نشد: TELEGRAM_BOT_TOKEN / SHARED_WEBHOOK_SECRET / PUBLIC_BASE_URL کامل نیست.');
    }
  } else if (!config.telegramBotToken) {
    logger.warn(
      '[main] TELEGRAM_BOT_TOKEN تنظیم نشده؛ بات تلگرام راه‌اندازی نشد (فقط API در حال اجراست).'
    );
  } else {
    bot = startBot();
  }
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    logger.info('application_shutdown_started');
    await shutdownLifecycle({ server, stopBot: () => stopBot(bot) });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return { server, bot };
}

main();
