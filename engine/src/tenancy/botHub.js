// هاب بات چندشرکتی (R7): webhook مشترک + اختصاصی، تشخیص شرکت، dedupe، و اجرای handlerهای موجود داخل زمینهٔ شرکت.
// handlerهای src/bot/** دست‌نخورده‌اند؛ فقط bot.processUpdate(update) داخل runWithTenant صدا زده می‌شود.
const { runWithTenant } = require('./context');
const { decrypt, sha256, safeEqualHex } = require('./secretBox');

const SELECT_PREFIX = 'tsel:';
const DEDUPE_MAX = 2000;

function createBotHub({ registry, index, bindings, createBot, sharedToken, sharedSecretHash, encryptionKey, log = () => {} }) {
  const bots = new Map(); // botId -> bot
  const seen = new Map(); // botId -> Set(update_id)

  function tokenFor(botId) {
    if (botId === 'shared') return sharedToken || null;
    const b = bindings.get(botId);
    return b && b.mode === 'dedicated' && b.token_ciphertext ? decrypt(b.token_ciphertext, encryptionKey) : null;
  }
  function secretHashFor(botId) {
    if (botId === 'shared') return sharedSecretHash || null;
    const b = bindings.get(botId);
    return b && b.mode === 'dedicated' ? b.webhook_secret_hash : null;
  }
  function getBot(botId) {
    let bot = bots.get(botId);
    if (!bot) {
      const token = tokenFor(botId);
      if (!token) return null;
      bot = createBot({ token, polling: false });
      bots.set(botId, bot);
    }
    return bot;
  }
  const botIdOf = (tenant) => { const b = bindings.get(tenant.id); return b && b.mode === 'dedicated' ? tenant.id : 'shared'; };
  const botForTenant = (tenant) => getBot(botIdOf(tenant));

  function isDuplicate(botId, updateId) {
    if (!Number.isInteger(updateId)) return false;
    let set = seen.get(botId);
    if (!set) { set = new Set(); seen.set(botId, set); }
    if (set.has(updateId)) return true;
    set.add(updateId);
    if (set.size > DEDUPE_MAX) set.delete(set.values().next().value);
    return false;
  }

  const fromOf = (u) => (u.message && u.message.from) || (u.callback_query && u.callback_query.from) || (u.edited_message && u.edited_message.from) || null;
  const chatOf = (u) => (u.message && u.message.chat && u.message.chat.id) || (u.callback_query && u.callback_query.message && u.callback_query.message.chat.id) || null;

  async function reply(bot, chatId, text, extra) {
    if (!bot || !chatId) return;
    try { await bot.sendMessage(chatId, text, extra); } catch (err) { log('reply_failed', { error: err.message }); }
  }

  // نتیجه: { status: 'forbidden'|'ignored'|'duplicate'|'unknown_user'|'choose'|'selected'|'dispatched'|'not_found' }
  async function handleUpdate(botId, update, secretHeader) {
    const expected = secretHashFor(botId);
    if (!expected || !secretHeader || !safeEqualHex(expected, sha256(secretHeader))) return { status: 'forbidden' };
    if (!update || typeof update !== 'object') return { status: 'ignored' };
    if (isDuplicate(botId, update.update_id)) return { status: 'duplicate' };
    const bot = getBot(botId);
    if (!bot) return { status: 'not_found' };

    let tenant;
    if (botId !== 'shared') {
      tenant = registry.getById(botId);
      if (!tenant || tenant.status !== 'active') return { status: 'not_found' };
    } else {
      const from = fromOf(update);
      if (!from || from.is_bot) return { status: 'ignored' };
      const chatId = chatOf(update);
      const active = index.tenantsOf(from.id).map((id) => registry.getById(id)).filter((t) => t && t.status === 'active');
      const cb = update.callback_query && update.callback_query.data;
      if (typeof cb === 'string' && cb.startsWith(SELECT_PREFIX)) {
        const chosen = active.find((t) => t.id === cb.slice(SELECT_PREFIX.length));
        if (!chosen) return { status: 'ignored' }; // انتخاب شرکتی که کاربر عضو آن نیست
        index.select(from.id, chosen.id);
        await reply(bot, chatId, `شرکت فعال: ${chosen.slug}\nبرای ادامه /start را بزنید.`);
        return { status: 'selected', tenant: chosen.id };
      }
      if (active.length === 0) {
        await reply(bot, chatId, 'شما در هیچ شرکتی ثبت نشده‌اید. لینک دعوت را از مدیر شرکت بگیرید.');
        return { status: 'unknown_user' };
      }
      if (active.length === 1) tenant = active[0];
      else {
        const picked = index.selected(from.id);
        tenant = active.find((t) => t.id === picked);
        if (!tenant) {
          await reply(bot, chatId, 'شرکت خود را انتخاب کنید:', { reply_markup: { inline_keyboard: active.map((t) => [{ text: t.slug, callback_data: SELECT_PREFIX + t.id }]) } });
          return { status: 'choose' };
        }
      }
    }
    await runWithTenant(tenant, () => bot.processUpdate(update));
    return { status: 'dispatched', tenant: tenant.id };
  }

  return { handleUpdate, getBot, botForTenant, botIdOf, closeAll: () => bots.clear() };
}

// bot_bindings در registry
function createBindings(db, encrypt, encryptionKey) {
  db.exec(`CREATE TABLE IF NOT EXISTS bot_bindings (
    tenant_id TEXT PRIMARY KEY,
    mode TEXT NOT NULL DEFAULT 'shared' CHECK (mode IN ('shared','dedicated')),
    token_ciphertext TEXT,
    webhook_secret_hash TEXT
  )`);
  return {
    get: (tenantId) => db.prepare('SELECT * FROM bot_bindings WHERE tenant_id = ?').get(String(tenantId)),
    setShared(tenantId) {
      db.prepare("INSERT INTO bot_bindings (tenant_id, mode) VALUES (?, 'shared') ON CONFLICT(tenant_id) DO UPDATE SET mode='shared', token_ciphertext=NULL, webhook_secret_hash=NULL").run(tenantId);
    },
    setDedicated(tenantId, { token, webhookSecret }) {
      if (!token || !webhookSecret || webhookSecret.length < 16) throw new Error('توکن و راز webhook (حداقل ۱۶ نویسه) لازم است.');
      db.prepare("INSERT INTO bot_bindings (tenant_id, mode, token_ciphertext, webhook_secret_hash) VALUES (?, 'dedicated', ?, ?) ON CONFLICT(tenant_id) DO UPDATE SET mode='dedicated', token_ciphertext=excluded.token_ciphertext, webhook_secret_hash=excluded.webhook_secret_hash")
        .run(tenantId, encrypt(token, encryptionKey), sha256(webhookSecret));
    },
  };
}

// handler ساده (قابل تست بدون express): (req,res) => Promise
function webhookHandler(hub) {
  return async function handler(req, res) {
    const botId = String(req.params.botId || '');
    if (!/^(shared|[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)$/.test(botId)) return res.status(404).json({ ok: false });
    const secret = req.get ? req.get('X-Telegram-Bot-Api-Secret-Token') : (req.headers || {})['x-telegram-bot-api-secret-token'];
    let result;
    try {
      result = await hub.handleUpdate(botId, req.body, secret);
    } catch (err) {
      // به تلگرام ۲۰۰ می‌دهیم تا update را بی‌نهایت دوباره نفرستد؛ خطا فقط لاگ می‌شود (بدون محتوای پیام)
      require('../utils/logger').error('webhook_dispatch_failed', { botId, error: err.message });
      return res.status(200).json({ ok: true });
    }
    if (result.status === 'forbidden') return res.status(403).json({ ok: false });
    if (result.status === 'not_found') return res.status(404).json({ ok: false });
    return res.status(200).json({ ok: true });
  };
}

module.exports = { createBotHub, createBindings, webhookHandler, SELECT_PREFIX };
