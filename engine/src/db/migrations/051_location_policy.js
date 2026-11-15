// migration ۰۵۱ — R5: سیاست مکان‌محور. جدول geofence + آخرین مختصات معتبر هر کاربر (برای تشخیص جهش غیرممکن).
module.exports = {
  name: '051_location_policy',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS geofences (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        lat REAL NOT NULL CHECK (lat BETWEEN -90 AND 90),
        lng REAL NOT NULL CHECK (lng BETWEEN -180 AND 180),
        radius_m INTEGER NOT NULL CHECK (radius_m BETWEEN 10 AND 5000),
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS location_policy (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        mode TEXT NOT NULL DEFAULT 'ip' CHECK (mode IN ('ip','location','ip_or_location','ip_and_location','any')),
        max_accuracy_m INTEGER NOT NULL DEFAULT 100,
        max_age_sec INTEGER NOT NULL DEFAULT 120,
        min_trust INTEGER NOT NULL DEFAULT 50,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT OR IGNORE INTO location_policy (id, mode) VALUES (1, 'ip');
      CREATE TABLE IF NOT EXISTS last_location (
        user_id INTEGER PRIMARY KEY,
        lat REAL NOT NULL, lng REAL NOT NULL, ts INTEGER NOT NULL
      );
    `);
  },
};
