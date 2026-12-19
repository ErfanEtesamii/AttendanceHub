// API داخلی Hub → Engine (R4). منطق خالص و تزریق‌پذیر؛ لایهٔ express در routes/internal.js.
// هر تابع { status, body } برمی‌گرداند. ورودی همیشه اعتبارسنجی سخت‌گیرانه می‌شود (Hub هم قابل‌اعتماد کامل نیست).
const { isValidTenantId, currentTenant } = require('./context');
const { normalizeHubUserId } = require('./hubUserId');
const { SLUG_RE } = require('./registry');

const ROLE_MAP = Object.freeze({ owner: 'owner', admin: 'admin', manager: 'manager', hr: 'hr', employee: 'employee' });
const SETTING_KEYS = Object.freeze({ timezone: 'timezone', work_day_start: 'workDayStart', work_day_end: 'workDayEnd' });
const CIDR_RE = /^(\d{1,3}\.){3}\d{1,3}\/(\d|[12]\d|3[0-2])$/;
// یک یا چند رنج (جداشده با کاما، حداکثر ۲۰)
const validCidrList = (v) => { const l = String(v).split(',').map((x) => x.trim()); return l.length >= 1 && l.length <= 20 && l.every((x) => CIDR_RE.test(x)); };
const POLICY_MODES = ['ip', 'location', 'ip_or_location', 'ip_and_location', 'any'];
const bad = (error) => ({ status: 400, body: { error } });

function createInternalApi({ registry, bindings, index, provisionTenant, runWithTenant, getDb, usersRepository, settingsRepository, encryptionReady }) {
  // اعتبارسنجی بدون اثر جانبی؛ قبل از ساخت شرکت اجرا می‌شود تا ورودی بد هیچ شرکت نیمه‌کاره‌ای نسازد
  function validateSettings(settings) {
    const settingsRegistry = require('../utils/settingsRegistry');
    for (const [k, v] of Object.entries(settings || {})) {
      if (k === 'allowed_network_cidr') {
        if (v !== null && !validCidrList(v)) throw new Error('allowed_network_cidr نامعتبر است.');
      } else if (SETTING_KEYS[k]) {
        const r = settingsRegistry.validate(SETTING_KEYS[k], v);
        if (!r.ok) throw new Error(`مقدار نامعتبر برای ${k}: ${r.error}`);
      } else {
        throw new Error(`کلید تنظیم ناشناخته: ${k}`);
      }
    }
  }

  function validateMember(m) {
    if (!ROLE_MAP[m && m.role]) throw new Error('نقش نامعتبر است.');
    if (!normalizeHubUserId(m && m.hub_user_id)) throw new Error('hub_user_id نامعتبر است.');
    const n = String(m.full_name || '').trim();
    if (!n || n.length > 120) throw new Error('نام نامعتبر است.');
  }

  // سیاست مکان‌محور (R5) از Hub: { mode, geofences: [{ name, lat, lng, radius_m }] } — جایگزین کامل محدوده‌ها
  function validateLocationPolicy(lp, planLimits) {
    if (lp === undefined) return;
    if (!lp || typeof lp !== 'object' || !POLICY_MODES.includes(lp.mode)) throw new Error('location_policy.mode نامعتبر است.');
    const fences = lp.geofences === undefined ? [] : lp.geofences;
    if (!Array.isArray(fences) || fences.length > 50) throw new Error('geofences نامعتبر است.');
    const max = planLimits && Number.isInteger(planLimits.max_geofences) ? planLimits.max_geofences : null;
    if (max !== null && fences.length > max) throw new Error('plan_limit: سقف محدوده‌های پلن.');
    for (const g of fences) {
      const nameOk = typeof g.name === 'string' && g.name.trim() && g.name.length <= 80;
      if (!nameOk || !(Math.abs(g.lat) <= 90) || !(Math.abs(g.lng) <= 180) || !(g.radius_m >= 10 && g.radius_m <= 5000)) throw new Error('محدوده‌ی جغرافیایی نامعتبر است.');
    }
    if (['location', 'ip_and_location'].includes(lp.mode) && fences.length === 0) throw new Error('این حالت حداقل یک محدوده لازم دارد.');
  }
  function applyLocationPolicy(lp) {
    if (lp === undefined) return;
    const repo = require('../repositories/locationPolicyRepository');
    const db = getDb();
    db.transaction(() => {
      repo.setPolicy({ mode: lp.mode });
      db.prepare('DELETE FROM geofences').run();
      (lp.geofences || []).forEach((g) => repo.addGeofence({ name: g.name.trim(), lat: g.lat, lng: g.lng, radiusM: Math.round(g.radius_m) }));
    })();
  }

  function applySettings(settings) {
    for (const [k, v] of Object.entries(settings || {})) {
      if (k === 'allowed_network_cidr') {
        if (v !== null && !validCidrList(v)) throw new Error('allowed_network_cidr نامعتبر است.');
        if (v === null) getDb().prepare("DELETE FROM settings WHERE key = 'allowed_network_cidr'").run();
        else getDb().prepare("INSERT INTO settings (key, value, updated_at) VALUES ('allowed_network_cidr', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')").run(String(v));
      } else if (SETTING_KEYS[k]) {
        settingsRepository.setValue(SETTING_KEYS[k], v);
      } else {
        throw new Error(`کلید تنظیم ناشناخته: ${k}`);
      }
    }
  }

  // upsert یک مدیر/عضو Hub در DB شرکت (داخل runWithTenant)
  function upsertMember(m) {
    const role = ROLE_MAP[m.role];
    if (!role) throw new Error('نقش نامعتبر است.');
    if (!normalizeHubUserId(m && m.hub_user_id)) throw new Error('hub_user_id نامعتبر است.');
    const fullName = String(m.full_name || '').trim();
    if (!fullName || fullName.length > 120) throw new Error('نام نامعتبر است.');
    const db = getDb();
    const hubId = normalizeHubUserId(m.hub_user_id);
    const existing = db.prepare('SELECT id, role, is_active FROM users WHERE hub_user_id = ?').get(hubId);
    const active = m.active === false ? 0 : 1;
    if (existing) {
      usersRepository.updateUser(existing.id, { full_name: fullName, role, is_active: active });
      // آیدی تلگرام از Hub (ترمیم اتصالی که جوین شده ولی bind در موتور ناقص مانده): فقط اگر معتبر و آزاد باشد
      const tg = /^\d{1,20}$/.test(String(m.telegram_user_id || '')) ? String(m.telegram_user_id) : null;
      if (tg) {
        const holder = db.prepare('SELECT id FROM users WHERE telegram_user_id = ?').get(tg);
        if (!holder || holder.id === existing.id) usersRepository.updateUser(existing.id, { telegram_user_id: tg });
      }
      return { id: existing.id, created: false };
    }
    // خط دفاع دوم پلن (R8): Hub سقف را اعمال می‌کند؛ اینجا حتی با Hub مخدوش هم از سقف رد نمی‌شویم.
    const maxMembers = (currentTenant() && currentTenant().planLimits || {}).max_members;
    if (Number.isInteger(maxMembers) && active && db.prepare('SELECT COUNT(*) AS c FROM users WHERE is_active = 1').get().c >= maxMembers) {
      throw new Error('plan_limit: سقف اعضای پلن پر شده است.');
    }
    // دپارتمان و مدیر مستقیم (اختیاری، فقط هنگام ساخت): از دعوت‌نامه می‌آید؛ مدیر با hub_user_id پیدا می‌شود.
    const department = typeof m.department === 'string' && m.department.trim() ? m.department.trim().slice(0, 80) : null;
    const mgrHid = normalizeHubUserId(m.manager_hub_user_id);
    const mgr = mgrHid ? db.prepare('SELECT id FROM users WHERE hub_user_id = ? AND is_active = 1').get(mgrHid) : null;
    const created = usersRepository.createUser({ telegramUserId: m.telegram_user_id || null, fullName, role, department, managerId: mgr ? mgr.id : null });
    db.prepare('UPDATE users SET hub_user_id = ? WHERE id = ?').run(hubId, created.id);
    if (!active) usersRepository.updateUser(created.id, { is_active: 0 });
    return { id: created.id, created: true };
  }

  const api = {
    provision(body) {
      if (!body || !isValidTenantId(body.id)) return bad('id نامعتبر');
      if (!SLUG_RE.test(String(body.slug || ''))) return bad('slug نامعتبر');
      if (body.name !== undefined && body.name !== null && (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 160)) return bad('name نامعتبر');
      const owner = body.owner;
      if (!owner || ROLE_MAP[owner.role || 'owner'] !== 'owner') return bad('owner لازم است');
      const bot = body.bot || { mode: 'shared' };
      if (!['shared', 'dedicated'].includes(bot.mode)) return bad('mode بات نامعتبر');
      if (bot.mode === 'dedicated' && (!encryptionReady || !bot.token || !bot.webhook_secret)) return bad('بات اختصاصی: token و webhook_secret و ENGINE_ENCRYPTION_KEY لازم است');
      try {
        validateSettings(body.settings);
        validateLocationPolicy(body.location_policy, body.plan_limits);
        validateMember({ ...owner, role: 'owner' });
      } catch (err) {
        return bad(err.message);
      }
      let res;
      try {
        res = provisionTenant({ registry, id: body.id, slug: body.slug, planLimits: body.plan_limits || null, name: body.name || null });
        runWithTenant(res.tenant, () => {
          applySettings(body.settings);
          applyLocationPolicy(body.location_policy);
          upsertMember({ ...owner, role: 'owner' });
        });
        // dedicated: binding بعد از ثبت موفق webhook توسط router نوشته می‌شود (botRegistrar)؛ تا آن موقع شرکت روی بات مشترک است.
        bindings.setShared(body.id);
      } catch (err) {
        return bad(err.message);
      }
      return { status: res.created ? 201 : 200, body: { id: res.tenant.id, slug: res.tenant.slug, created: res.created } };
    },

    patch(id, body) {
      const t = registry.getById(id);
      if (!t) return { status: 404, body: { error: 'not_found' } };
      try {
        if (body.name !== undefined) {
          if (body.name !== null && (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 160)) return bad('name نامعتبر');
          registry.setName(id, body.name);
        }
        if (body.plan_limits !== undefined) {
          const lim = body.plan_limits;
          const keys = ['max_members', 'max_geofences', 'max_ip_ranges'];
          if (lim !== null && (typeof lim !== 'object' || Array.isArray(lim) || Object.keys(lim).some((k) => !keys.includes(k) || !Number.isInteger(lim[k]) || lim[k] < 1 || lim[k] > 100000))) {
            return bad('plan_limits نامعتبر');
          }
          registry.setPlanLimits(id, lim);
        }
        if (body.status) registry.setStatus(id, body.status);
        if (body.location_policy !== undefined) validateLocationPolicy(body.location_policy, body.plan_limits !== undefined ? body.plan_limits : t.plan_limits);
        if (body.settings) runWithTenant(t, () => applySettings(body.settings));
        if (body.location_policy !== undefined) runWithTenant(t, () => applyLocationPolicy(body.location_policy));
      } catch (err) {
        return bad(err.message);
      }
      return { status: 200, body: { id, status: registry.getById(id).status } };
    },

    syncMembers(id, body) {
      const t = registry.getById(id);
      if (!t || t.status === 'deleted') return { status: 404, body: { error: 'not_found' } };
      if (!body || !Array.isArray(body.members) || body.members.length > 500) return bad('members نامعتبر');
      const results = [];
      try {
        runWithTenant(t, () => {
          const tx = getDb().transaction(() => body.members.forEach((m) => results.push(upsertMember(m))));
          tx();
        });
      } catch (err) {
        return bad(err.message);
      }
      return { status: 200, body: { synced: results.length, created: results.filter((r) => r.created).length } };
    },

    health(id) {
      const t = registry.getById(id);
      if (!t) return { status: 404, body: { error: 'not_found' } };
      try {
        const out = runWithTenant(t, () => ({
          users: getDb().prepare('SELECT COUNT(*) AS c FROM users WHERE is_active = 1').get().c,
          lastRecordAt: (getDb().prepare('SELECT MAX(created_at) AS m FROM attendance_records').get() || {}).m || null,
        }));
        const b = bindings.get(id);
        return { status: 200, body: { status: t.status, db: 'ok', bot: b ? b.mode : 'shared', ...out } };
      } catch (err) {
        return { status: 503, body: { status: t.status, db: 'error' } };
      }
    },
  };
  return api;
}

module.exports = { createInternalApi, ROLE_MAP };
