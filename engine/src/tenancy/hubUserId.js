// شناسه‌ی کاربر Hub (hub_user_id): همیشه trim و validate می‌شود تا فاصله/خط‌جدید پنهان باعث ۴۰۳ در SSO نشود.
const RE = /^[A-Za-z0-9-]{8,64}$/;

// خروجی: رشته‌ی تمیز یا null (نامعتبر)
function normalizeHubUserId(v) {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return RE.test(t) ? t : null;
}

// اتصال مطمئن: شناسه را از هر کاربر دیگر برمی‌دارد، روی کاربر هدف می‌گذارد و با خواندن دوباره تأیید می‌کند.
function linkHubUser(db, hubUserId, userId) {
  const hid = normalizeHubUserId(hubUserId);
  if (!hid) return { ok: false, reason: 'invalid_hub_user_id' };
  db.transaction(() => {
    db.prepare('UPDATE users SET hub_user_id = NULL WHERE hub_user_id = ? AND id != ?').run(hid, userId);
    db.prepare('UPDATE users SET hub_user_id = ? WHERE id = ?').run(hid, userId);
  })();
  const row = db.prepare('SELECT hub_user_id FROM users WHERE id = ?').get(userId);
  return row && row.hub_user_id === hid ? { ok: true, hubUserId: hid } : { ok: false, reason: 'verify_failed' };
}

module.exports = { normalizeHubUserId, linkHubUser };
