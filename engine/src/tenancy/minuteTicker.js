// زمان‌بندی چندشرکتی (R7b): یک tick در دقیقه؛ برای هر شرکت، cron و timezone «خودش» خوانده می‌شود و فقط Jobهایی که همین دقیقه
// (به وقت شرکت) سررسیدشان است اجرا می‌شوند. تغییر cron در پنل بدون reload اعمال می‌شود. tickهای هم‌پوشان در صف می‌مانند (حداکثر maxQueue)
// تا Job طولانی (بک‌آپ/گزارش) دقیقه‌ی بعد را نبلعد.
'use strict';
const { matches, partsInTz, isValid } = require('./cronMatch');

function createMinuteTicker({ forEachTenant, buildJobs, getBotProvider, wrapJob, getCronMap, getTimezone, onError = () => {}, maxQueue = 10, log = () => {} }) {
  const queue = [];
  let running = false;

  async function runMinute(minute) {
    await forEachTenant(async (tenant) => {
      const parts = partsInTz(minute, getTimezone(tenant));
      const exprs = getCronMap(tenant);
      const provider = getBotProvider();
      const jobs = buildJobs(typeof provider === 'function' ? provider(tenant) : null);
      for (const job of jobs) {
        if (job.enabled && !job.enabled()) continue;
        const expr = exprs[job.name];
        if (!isValid(expr)) { onError(tenant, new Error(`cron نامعتبر برای ${job.name}`)); continue; }
        if (matches(expr, parts)) await wrapJob(job.name, job.run, job.opts)();
      }
    }, { onError });
  }

  async function drain() {
    if (running) return;
    running = true;
    try {
      while (queue.length) await runMinute(queue.shift());
    } finally { running = false; }
  }

  return {
    // date را به ابتدای دقیقه گرد می‌کند؛ دقیقه‌ی تکراری دوباره صف نمی‌شود
    tick(date = new Date()) {
      const minute = new Date(Math.floor(date.getTime() / 60000) * 60000);
      if (queue.some((m) => m.getTime() === minute.getTime())) return drain();
      if (queue.length >= maxQueue) { const dropped = queue.shift(); log('minute_dropped', { minute: dropped.toISOString() }); }
      queue.push(minute);
      return drain();
    },
    pending: () => queue.length,
    isRunning: () => running,
  };
}

module.exports = { createMinuteTicker };
