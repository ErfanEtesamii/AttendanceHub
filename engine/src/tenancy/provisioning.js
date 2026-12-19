// ساخت شرکت جدید (R2): ثبت در registry + ساخت و migrate کردن DB. idempotent با همان (id, slug).
const { runWithTenant } = require('./context');

function provisionTenant({ registry, id, slug, kind = 'own', planLimits = null, name = null, getDb }) {
  const existing = registry.getById(id);
  if (existing) {
    if (existing.slug !== slug) throw new Error('شناسهٔ شرکت با slug دیگری ثبت شده است.');
    return { tenant: existing, created: false };
  }
  const tenant = registry.create({ id, slug, kind, planLimits, name });
  try {
    runWithTenant(tenant, () => getDb()); // باز شدن = ساخت فایل + migration
  } catch (err) {
    registry.setStatus(id, 'deleted'); // شرکت نیمه‌کاره فعال نماند
    throw err;
  }
  return { tenant, created: true };
}

module.exports = { provisionTenant };
