// migration ۰۵۲ (قبلاً ۰۵۰؛ شماره‌ها بعد از ادغام با موتور جدید جابه‌جا شد) — ستون hub_user_id (AttendHub R4): شناسهٔ حساب مدیر در Hub برای SSO. یکتا (در صورت وجود).
module.exports = {
  name: '052_hub_user_id',
  up(db) {
    const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
    if (!cols.includes('hub_user_id')) db.exec('ALTER TABLE users ADD COLUMN hub_user_id TEXT');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_hub_user_id ON users(hub_user_id) WHERE hub_user_id IS NOT NULL');
  },
};
