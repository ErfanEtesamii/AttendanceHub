// R5 — سیاست ثبت تردد: ip | location | ip_or_location | ip_and_location | any
// ماژول خالص (بدون DB/Express). ورودی‌ها صریح‌اند؛ هر ابهامی ⇒ رد (fail-closed).
'use strict';

const MODES = ['ip', 'location', 'ip_or_location', 'ip_and_location', 'any'];
const DEFAULTS = Object.freeze({
  mode: 'ip',
  maxAccuracyM: 100,     // دقت بدتر از این ⇒ نامعتبر
  maxAgeSec: 120,        // تازگی مختصات
  minTrust: 50,          // حداقل امتیاز اعتماد
});

const EARTH_R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;

function haversineM(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function normalizeLocation(raw, nowMs) {
  if (!raw || typeof raw !== 'object') return null;
  const lat = Number(raw.lat), lng = Number(raw.lng), accuracy = Number(raw.accuracy);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (!Number.isFinite(accuracy) || accuracy < 0) return null;
  const ts = raw.timestamp == null ? NaN : Number(raw.timestamp);
  return { lat, lng, accuracy, ageSec: Number.isFinite(ts) ? (nowMs - ts) / 1000 : null,
    mocked: raw.mocked === true, altitude: raw.altitude ?? null };
}

// امتیاز اعتماد ۰..۱۰۰ — heuristicهای ضد جعل (GPS از سمت کلاینت هرگز ۱۰۰٪ مطمئن نیست)
function trustScore(loc, prev, nowMs) {
  let s = 100; const flags = [];
  if (loc.mocked) { s -= 100; flags.push('mock_flag'); }
  if (loc.accuracy === 0) { s -= 40; flags.push('zero_accuracy'); }
  if (Number.isInteger(loc.lat) && Number.isInteger(loc.lng)) { s -= 30; flags.push('round_coords'); }
  if (prev && Number.isFinite(prev.lat) && Number.isFinite(prev.ts)) {
    const dt = Math.max(1, (nowMs - prev.ts) / 1000);
    const speed = haversineM(prev, loc) / dt; // m/s
    if (speed > 70) { s -= 60; flags.push('impossible_jump'); } // ≈ ۲۵۰ km/h
  }
  return { score: Math.max(0, s), flags };
}

function evalLocation(loc, geofences, cfg, prev, nowMs) {
  if (!loc) return { ok: false, reason: 'LOCATION_MISSING' };
  if (loc.accuracy > cfg.maxAccuracyM) return { ok: false, reason: 'LOCATION_INACCURATE' };
  if (loc.ageSec == null || loc.ageSec > cfg.maxAgeSec || loc.ageSec < -30) return { ok: false, reason: 'LOCATION_STALE' };
  const t = trustScore(loc, prev, nowMs);
  if (t.score < cfg.minTrust) return { ok: false, reason: 'LOCATION_SUSPICIOUS', trust: t };
  let best = null;
  for (const g of geofences || []) {
    if (g.active === false) continue;
    const d = haversineM(g, loc);
    // دقت کم نباید مرز را بازتر کند: فاصله‌ی بدبینانه = d + accuracy
    if (d + loc.accuracy <= g.radiusM && (!best || d < best.distanceM)) best = { id: g.id, name: g.name, distanceM: Math.round(d) };
  }
  if (!best) return { ok: false, reason: 'OUT_OF_GEOFENCE', trust: t };
  return { ok: true, geofence: best, trust: t };
}

// policy: { mode, allowedCidr-check نتیجه ipOk از بیرون, geofences, ... }
function decide({ policy, ipOk, location, geofences, prev, nowMs = Date.now() }) {
  const cfg = { ...DEFAULTS, ...(policy || {}) };
  if (!MODES.includes(cfg.mode)) return { allowed: false, code: 'POLICY_INVALID' };
  if (cfg.mode === 'ip') return ipOk ? { allowed: true, via: 'ip' } : { allowed: false, code: 'OUT_OF_NETWORK' };

  const loc = normalizeLocation(location, nowMs);
  const needLoc = cfg.mode !== 'any' || !ipOk; // any: اگر IP درست بود نیازی به مختصات نیست
  const L = needLoc ? evalLocation(loc, geofences, cfg, prev, nowMs) : { ok: false, reason: 'SKIPPED' };

  switch (cfg.mode) {
    case 'location':
      return L.ok ? { allowed: true, via: 'location', geofence: L.geofence } : { allowed: false, code: L.reason, trust: L.trust };
    case 'ip_and_location':
      if (!ipOk) return { allowed: false, code: 'OUT_OF_NETWORK' };
      return L.ok ? { allowed: true, via: 'ip+location', geofence: L.geofence } : { allowed: false, code: L.reason, trust: L.trust };
    case 'ip_or_location':
    case 'any':
      if (ipOk) return { allowed: true, via: 'ip' };
      return L.ok ? { allowed: true, via: 'location', geofence: L.geofence } : { allowed: false, code: L.reason, trust: L.trust };
  }
  return { allowed: false, code: 'POLICY_INVALID' };
}

module.exports = { MODES, DEFAULTS, haversineM, normalizeLocation, trustScore, evalLocation, decide };
