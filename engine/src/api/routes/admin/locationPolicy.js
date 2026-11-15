// R5 — مدیریت سیاست حضور و geofenceها (فقط با دسترسی تنظیمات). اعتبارسنجی سخت‌گیرانه؛ هر تغییر audit می‌شود.
const express = require('express');
const router = express.Router();
const repo = require('../../../repositories/locationPolicyRepository');
const { MODES } = require('../../../policy/attendancePolicy');
const { requirePermission } = require('../../../middleware/permissions');
const { audit } = require('./common');

const num = (v) => (typeof v === 'number' ? v : NaN);

router.get('/admin/location-policy', requirePermission('settings.read'), (req, res) => {
  // yourIp: IP که «سرور» از همین درخواست می‌بیند؛ برای ثبت رنج IP عمومی شرکت (از داخل شبکه‌ی شرکت باز کنید)
  res.json({ policy: repo.getPolicy(), geofences: repo.listGeofences(), modes: MODES, yourIp: require('../../../middleware/networkRestriction').normalizeIp(req.ip) });
});

router.put('/admin/location-policy', requirePermission('settings.edit'), (req, res) => {
  const b = req.body || {};
  if (!MODES.includes(b.mode)) return res.status(400).json({ error: 'حالت نامعتبر است.', code: 'INVALID_MODE' });
  const p = { mode: b.mode, maxAccuracyM: b.maxAccuracyM ?? 100, maxAgeSec: b.maxAgeSec ?? 120, minTrust: b.minTrust ?? 50 };
  if (!(p.maxAccuracyM >= 5 && p.maxAccuracyM <= 500) || !(p.maxAgeSec >= 10 && p.maxAgeSec <= 600) || !(p.minTrust >= 0 && p.minTrust <= 100)) {
    return res.status(400).json({ error: 'مقادیر خارج از محدوده است.', code: 'INVALID_RANGE' });
  }
  // حالت‌های مکان‌محور بدون حداقل یک geofence فعال، همه را قفل می‌کنند ⇒ جلوگیری
  if (['location', 'ip_and_location'].includes(p.mode) && !repo.listGeofences().some((g) => g.active)) {
    return res.status(400).json({ error: 'ابتدا حداقل یک محدوده‌ی فعال تعریف کنید.', code: 'NO_GEOFENCE' });
  }
  repo.setPolicy(p);
  audit(req, 'location_policy_updated', p);
  res.json({ policy: repo.getPolicy() });
});

router.post('/admin/geofences', requirePermission('settings.edit'), (req, res) => {
  const b = req.body || {};
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  const lat = num(b.lat), lng = num(b.lng), radiusM = num(b.radiusM);
  if (!name || name.length > 80 || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180) || !(radiusM >= 10 && radiusM <= 5000)) {
    return res.status(400).json({ error: 'اطلاعات محدوده نامعتبر است.', code: 'INVALID_GEOFENCE' });
  }
  const maxFences = ((require('../../../tenancy/context').currentTenant() || {}).planLimits || {}).max_geofences;
  if (Number.isInteger(maxFences) && repo.listGeofences().length >= maxFences) {
    return res.status(403).json({ error: 'سقف تعداد محدوده‌های پلن پر شده است.', code: 'PLAN_LIMIT' });
  }
  const id = repo.addGeofence({ name, lat, lng, radiusM: Math.round(radiusM) });
  audit(req, 'geofence_added', { id, name });
  res.status(201).json({ id });
});

router.delete('/admin/geofences/:id', requirePermission('settings.edit'), (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'شناسه نامعتبر.' });
  const n = repo.removeGeofence(id);
  if (!n) return res.status(404).json({ error: 'پیدا نشد.' });
  audit(req, 'geofence_removed', { id });
  res.json({ ok: true });
});

module.exports = router;
