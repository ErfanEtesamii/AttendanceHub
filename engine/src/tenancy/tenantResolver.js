// middleware تشخیص شرکت (R2): اول از Host (<slug>.<TENANT_BASE_DOMAIN>)، بعد از مسیر /c/:slug/...
// ⚠️ باید «بعد از» body parser و «قبل از» مسیرهای static/api ثبت شود: کانتکست AsyncLocalStorage
// در callbackهای stream (مثل خواندن body) از اتصال می‌آید، نه از این middleware.
const { runWithTenant } = require('./context');

const PREFIX_RE = /^\/c\/([a-z0-9][a-z0-9-]{1,62}[a-z0-9])(\/.*)?$/;
// نام‌هایی که نباید slug شرکت باشند (زیردامنهٔ سرویس‌های خود پلتفرم)
const RESERVED_SUBDOMAINS = Object.freeze(['www', 'api', 'hub', 'app', 'admin', 'mail', 'static', 'assets', 'tg', 'internal', 'status', 'platform']);

function hostSlug(hostHeader, baseDomain) {
  if (!baseDomain || typeof hostHeader !== 'string') return null;
  const host = hostHeader.split(':')[0].toLowerCase();
  if (!host.endsWith(`.${baseDomain}`)) return null;
  const sub = host.slice(0, -(baseDomain.length + 1));
  return /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(sub) && !RESERVED_SUBDOMAINS.includes(sub) ? sub : null;
}

function createTenantResolver({ registry, baseDomain = '' }) {
  function enter(tenant, req, res, next) {
    // پاسخ یکسان برای «نیست» و «حذف‌شده» (عدم افشا)
    if (!tenant || tenant.status === 'deleted') return res.status(404).json({ error: 'not_found' });
    if (tenant.status === 'suspended') return res.status(403).json({ error: 'tenant_suspended' });
    req.tenant = tenant;
    return runWithTenant(tenant, () => next());
  }
  return function tenantResolver(req, res, next) {
    const slug = hostSlug(req.headers && req.headers.host, baseDomain);
    if (slug) return enter(registry.getBySlug(slug), req, res, next);
    const m = PREFIX_RE.exec(req.url.split('?')[0]);
    if (!m) return next();
    const tenant = registry.getBySlug(m[1]);
    if (tenant && tenant.status === 'active') {
      const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
      req.url = (m[2] || '/') + query;
    }
    return enter(tenant, req, res, next);
  };
}

module.exports = { createTenantResolver, hostSlug, PREFIX_RE, RESERVED_SUBDOMAINS };
