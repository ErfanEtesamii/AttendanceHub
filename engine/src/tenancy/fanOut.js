// اجرای یک Job زمان‌بندی‌شده برای همهٔ شرکت‌های فعال (R7). مستقل از scheduler تا جداگانه تست‌پذیر باشد.
// هر شرکت پشت سر هم و داخل زمینهٔ خودش اجرا می‌شود؛ خطای یکی بقیه را متوقف نمی‌کند (wrapJob خودش خطا را نمی‌پرتاباند).
function createTenantFanOut({ forEachTenant, buildJobs, wrapJob, getBotProvider, onError }) {
  return function tenantFanOut(job) {
    return async function fanOut() {
      return forEachTenant(async (tenant) => {
        const provider = getBotProvider();
        const own = buildJobs(typeof provider === 'function' ? provider(tenant) : null).find((j) => j.name === job.name);
        if (!own) return undefined;
        return wrapJob(own.name, own.run, own.opts)();
      }, { onError });
    };
  };
}

module.exports = { createTenantFanOut };
