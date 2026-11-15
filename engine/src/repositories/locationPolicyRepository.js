'use strict';
const { getDb } = require('../db/connection');

function getPolicy() {
  const r = getDb().prepare('SELECT * FROM location_policy WHERE id = 1').get();
  if (!r) return { mode: 'ip' };
  return { mode: r.mode, maxAccuracyM: r.max_accuracy_m, maxAgeSec: r.max_age_sec, minTrust: r.min_trust };
}
function setPolicy(p) {
  getDb().prepare(`UPDATE location_policy SET mode=@mode, max_accuracy_m=@a, max_age_sec=@s, min_trust=@t, updated_at=datetime('now') WHERE id=1`)
    .run({ mode: p.mode, a: p.maxAccuracyM ?? 100, s: p.maxAgeSec ?? 120, t: p.minTrust ?? 50 });
}
function listGeofences() {
  return getDb().prepare('SELECT id, name, lat, lng, radius_m AS radiusM, active FROM geofences ORDER BY id').all()
    .map((g) => ({ ...g, active: g.active === 1 }));
}
function addGeofence({ name, lat, lng, radiusM }) {
  return getDb().prepare('INSERT INTO geofences (name, lat, lng, radius_m) VALUES (?,?,?,?)').run(name, lat, lng, radiusM).lastInsertRowid;
}
function removeGeofence(id) { return getDb().prepare('DELETE FROM geofences WHERE id=?').run(id).changes; }
function getLast(userId) { return getDb().prepare('SELECT lat, lng, ts FROM last_location WHERE user_id=?').get(userId) || null; }
function saveLast(userId, loc, ts) {
  getDb().prepare('INSERT INTO last_location (user_id, lat, lng, ts) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET lat=excluded.lat, lng=excluded.lng, ts=excluded.ts')
    .run(userId, loc.lat, loc.lng, ts);
}
module.exports = { getPolicy, setPolicy, listGeofences, addGeofence, removeGeofence, getLast, saveLast };
