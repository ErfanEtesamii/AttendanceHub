// زمینهٔ شرکت (tenant) برای هر درخواست/job با AsyncLocalStorage (R2).
// getDb() در src/db/connection.js فقط از همین زمینه می‌فهمد کدام شرکت فعال است.
const { AsyncLocalStorage } = require('async_hooks');

const storage = new AsyncLocalStorage();
// شناسهٔ شرکت: حروف کوچک/عدد/خط‌تیره (UUID هم مجاز است). مانع path traversal در نام فایل DB.
const TENANT_ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

class TenantContextError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TenantContextError';
    this.code = 'TENANT_CONTEXT';
  }
}

function isValidTenantId(id) {
  return typeof id === 'string' && TENANT_ID_RE.test(id);
}

function runWithTenant(tenant, fn) {
  if (!tenant || !isValidTenantId(tenant.id)) throw new TenantContextError('شناسهٔ شرکت نامعتبر است.');
  if (typeof fn !== 'function') throw new TypeError('fn باید تابع باشد.');
  const frozen = Object.freeze({ id: tenant.id, slug: tenant.slug || tenant.id, kind: tenant.kind === 'legacy' ? 'legacy' : 'own',
    planLimits: tenant.plan_limits && typeof tenant.plan_limits === 'object' ? Object.freeze({ ...tenant.plan_limits }) : null });
  return storage.run(frozen, fn);
}

function currentTenant() {
  return storage.getStore() || null;
}

module.exports = { runWithTenant, currentTenant, isValidTenantId, TenantContextError, TENANT_ID_RE };
