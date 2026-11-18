// مسیرهای ورود/خروج پنل وب. چهار راه ورود، همه برای هر سه نقش (ادمین/سرپرست/کارمند):
//   1) webapp  — دکمه‌ی «پنل» داخل بات (Telegram Web App؛ امضای initData تأیید می‌شود)
//   2) token   — لینک یک‌بارمصرف «باز کردن در مرورگر» از بات
//   3) code    — کد ۸ رقمی یک‌بارمصرف از بات (منو ← «🖥 پنل»؛ دستور /panel هنوز کار می‌کند)
//   4) telegram — Telegram Login Widget (روی شبکه‌های فیلتر ممکن است لود نشود)

const express = require('express');
const router = express.Router();

const config = require('../../config');
const usersRepository = require('../../repositories/usersRepository');
const auditRepository = require('../../repositories/auditRepository');
const { verifyLoginWidgetData } = require('../../utils/telegramLoginAuth');
const { verifyInitData } = require('../../utils/telegramInitData');
const { createSessionToken } = require('../../utils/session');
const { consumeCode, consumeLinkToken } = require('../../utils/panelLoginCodes');
const { requireAdminAuth } = require('../../middleware/adminAuth');
const { ROLES } = require('../../middleware/permissions');
const settingsRepository = require('../../repositories/settingsRepository');
const tenantConfig = require('../../tenancy/tenantConfig');
const { buildSessionCookie, buildClearCookie } = require('../../utils/sessionCookie');
const { panelAutoLoginLimiter, failedLoginLimiter } = require('../../middleware/rateLimiter');

// sv = نسخه‌ی نشست کاربر، ge = epoch سراسری (بخش ۲-الف: امکان باطل‌کردن نشست‌ها)
function startSession(req, res, user) {
  const maxAgeSeconds = config.adminSessionMaxAgeDays * 24 * 60 * 60;
  const token = createSessionToken(
    { userId: user.id, sv: user.session_version || 0, ge: settingsRepository.getGlobalSessionEpoch() },
    require('../../tenancy/tenantConfig').sessionSecret(),
    maxAgeSeconds
  );
  res.setHeader('Set-Cookie', buildSessionCookie(token, maxAgeSeconds, req));
}

function finishLogin(req, res, user, source) {
  startSession(req, res, user);
  auditRepository.logEvent({
    userId: user.id,
    action: 'admin_panel_login',
    ipAddress: req.ip,
    details: { source, role: user.role },
  });
  res.json({
    ok: true,
    user: { id: user.id, fullName: user.full_name, role: user.role, department: user.department },
  });
}

function usableUser(user) {
  return !!user && !!user.is_active && ROLES.includes(user.role);
}

// R4: ورود یک‌بارمصرف از Hub (توکن SSO امضاشدهٔ کوتاه‌عمر). فقط در حالت چندشرکتی و داخل /c/:slug.
router.post('/admin/auth/sso', panelAutoLoginLimiter, (req, res) => {
  const tenant = config.multiTenant ? require('../../tenancy/context').currentTenant() : null;
  if (!tenant) return res.status(404).json({ error: 'not_found' });
  const tenancy = require('../../tenancy');
  const v = require('../../tenancy/ssoToken').verify(
    { secret: config.ssoSecret, jtiStore: tenancy.getSsoStore(), expectedTid: tenant.id },
    req.body && req.body.token
  );
  // پاسخ یکسان برای همهٔ دلایل رد (عدم افشا)؛ دلیل فقط در audit/لاگ
  if (!v.ok) {
    require('../../utils/logger').warn('sso_rejected', { tenant: tenant.id, reason: v.reason });
    return res.status(401).json({ error: 'ورود از طریق AttendHub نامعتبر یا منقضی است؛ دوباره از داشبورد وارد شوید.' });
  }
  const hid = require('../../tenancy/hubUserId').normalizeHubUserId(v.hid);
  const row = hid ? require('../../db/connection').getDb().prepare('SELECT id FROM users WHERE hub_user_id = ?').get(hid) : null;
  const user = row ? require('../../repositories/usersRepository').findById(row.id) : null;
  if (!usableUser(user)) {
    // دلیل دقیق فقط در لاگ (با هش کوتاه شناسه، نه خود شناسه)؛ به کاربر پیام یکسان می‌دهیم.
    const reason = !hid ? 'bad_hub_user_id' : !row ? 'no_linked_user' : !user.is_active ? 'inactive_user' : 'role_not_allowed';
    require('../../utils/logger').warn('sso_rejected', { tenant: tenant.id, reason, hid_hash: hid ? require('crypto').createHash('sha256').update(hid).digest('hex').slice(0, 8) : null });
    return res.status(403).json({ error: 'دسترسی به پنل این شرکت ندارید.' });
  }
  return finishLogin(req, res, user, 'hub_sso');
});

// ورود با دکمه‌ی «پنل» داخل بات (Web App)
router.post('/admin/auth/webapp', panelAutoLoginLimiter, (req, res) => {
  if (!tenantConfig.botToken()) {
    return res.status(500).json({ error: 'TELEGRAM_BOT_TOKEN روی سرور تنظیم نشده است.' });
  }
  const verified = verifyInitData(req.get('X-Telegram-Init-Data'), tenantConfig.botToken(), config.initDataMaxAgeSeconds);
  if (!verified) {
    return res.status(401).json({ error: 'اطلاعات ورود تلگرام نامعتبر یا منقضی‌شده است. دکمه‌ی «پنل» را دوباره بزنید.' });
  }
  const telegramUserId = String(verified.telegramUser.id);
  const user = usersRepository.findByTelegramId(telegramUserId);
  if (!usableUser(user)) {
    return res.status(403).json({ error: 'این حساب تلگرام در سیستم ثبت نیست.', telegramUserId });
  }
  finishLogin(req, res, user, 'telegram_web_app');
});

// ورود با لینک یک‌بارمصرف بات (باز کردن در مرورگر)
router.post('/admin/auth/token', panelAutoLoginLimiter, (req, res) => {
  const userId = consumeLinkToken(req.body && req.body.token);
  const user = userId ? usersRepository.findById(userId) : null;
  if (!usableUser(user)) {
    return res.status(401).json({ error: 'لینک نامعتبر یا منقضی شده است. در بات از «📂 منو» پنل را دوباره باز کنید.' });
  }
  finishLogin(req, res, user, 'bot_one_time_link');
});

// ورود با کد ۸ رقمی (منوی بات ← «🖥 پنل»)
router.post('/admin/auth/code', (req, res) => {
  const userId = consumeCode(req.body && req.body.code);
  const user = userId ? usersRepository.findById(userId) : null;
  if (!usableUser(user)) {
    if (failedLoginLimiter(req, res, req.body && req.body.code)) return;
    return res.status(401).json({ error: 'کد نامعتبر یا منقضی شده است. در بات از «📂 منو» گزینه‌ی «🖥 پنل» را بزنید و کد تازه بگیرید.' });
  }
  finishLogin(req, res, user, 'bot_one_time_code');
});

router.get('/admin/public-config', (req, res) => {
  res.json({ botUsername: config.telegramBotUsername });
});

// فاز ۹: rate limiting روی لاگین (ضد brute-force)
router.post('/admin/auth/telegram', (req, res) => {
  if (!tenantConfig.botToken()) {
    return res.status(500).json({ error: 'TELEGRAM_BOT_TOKEN روی سرور تنظیم نشده است.' });
  }
  const verified = verifyLoginWidgetData(req.body, tenantConfig.botToken());
  if (!verified) {
    if (failedLoginLimiter(req, res, req.body && req.body.id)) return;
    return res.status(401).json({ error: 'اطلاعات ورود تلگرام نامعتبر یا منقضی‌شده است.' });
  }
  const telegramUserId = String(verified.id);
  const user = usersRepository.findByTelegramId(telegramUserId);
  if (!usableUser(user)) {
    if (failedLoginLimiter(req, res, verified.id)) return;
    return res.status(403).json({ error: 'این حساب تلگرام در سیستم ثبت نیست.', telegramUserId });
  }
  finishLogin(req, res, user, 'telegram_login_widget');
});

router.post('/admin/auth/logout', requireAdminAuth, (req, res) => {
  auditRepository.logEvent({ userId: req.adminUser.id, action: 'admin_panel_logout' });
  res.setHeader('Set-Cookie', buildClearCookie(req));
  res.json({ ok: true });
});

// استفاده‌ی مجدد در routeهای ابطال نشست (صدور کوکی تازه برای ادمینی که خودش نشست‌ها را باطل می‌کند)
router.startSession = startSession;

module.exports = router;
