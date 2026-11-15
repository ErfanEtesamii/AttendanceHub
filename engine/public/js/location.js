// R5 — ثبت موقعیت برای سیاست‌های مکان‌محور. فقط وقتی سرور حالتی غیر از «ip» بخواهد فعال می‌شود.
// تصمیم نهایی همیشه با سرور است؛ این فایل فقط مختصات را می‌گیرد و می‌فرستد. هیچ مختصاتی ذخیره یا لاگ نمی‌شود.
(function () {
  'use strict';
  const NEEDS_STRICT = ['location', 'ip_and_location'];
  const MESSAGES = {
    LOCATION_MISSING: 'برای ثبت تردد باید موقعیت مکانی شما ارسال شود.',
    LOCATION_INACCURATE: 'دقت موقعیت پایین است. به فضای باز نزدیک شوید و دوباره تلاش کنید.',
    LOCATION_STALE: 'موقعیت قدیمی است. دوباره تلاش کنید.',
    LOCATION_SUSPICIOUS: 'موقعیت شما تأیید نشد. اگر مشکل ادامه داشت به مدیر اطلاع دهید.',
    OUT_OF_GEOFENCE: 'شما خارج از محدوده‌ی مجاز شرکت هستید.',
    POLICY_ERROR: 'بررسی سیاست حضور ناموفق بود. دوباره تلاش کنید.',
  };
  const GEO_ERRORS = {
    1: 'دسترسی به موقعیت مکانی رد شد. در تنظیمات تلگرام/دستگاه اجازه بدهید.',
    2: 'موقعیت در دسترس نیست. GPS را روشن کنید.',
    3: 'دریافت موقعیت زمان‌بر شد. دوباره تلاش کنید.',
  };
  let cache = null; // { mode, at }

  function confirmOnce(tg) {
    let seen = false;
    try { seen = localStorage.getItem('locConsent') === '1'; } catch (_) { /* بدون storage ⇒ هر بار می‌پرسیم */ }
    if (seen) return Promise.resolve(true);
    const msg = 'برای ثبت تردد، موقعیت مکانی شما فقط در لحظه‌ی ثبت بررسی می‌شود (مسیر شما ردیابی نمی‌شود). ادامه می‌دهید؟';
    return new Promise((resolve) => {
      const done = (ok) => { if (ok) { try { localStorage.setItem('locConsent', '1'); } catch (_) { /* مهم نیست */ } } resolve(ok); };
      if (tg && typeof tg.showConfirm === 'function') tg.showConfirm(msg, done);
      else done(window.confirm(msg));
    });
  }

  async function getMode(api) {
    if (cache && Date.now() - cache.at < 60000) return cache.mode;
    let mode = 'ip';
    try { mode = (await api('/location-requirement')).mode || 'ip'; } catch (_) { /* خطا ⇒ ip؛ سرور خودش تصمیم می‌گیرد */ }
    cache = { mode, at: Date.now() };
    return mode;
  }

  function position() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) { reject({ code: 2 }); return; }
      navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
    });
  }

  // خروجی: { location } برای افزودن به بدنه | { skip: true } | { error: 'متن' }
  async function prepare(api, tg) {
    const mode = await getMode(api);
    if (mode === 'ip') return { skip: true };
    const strict = NEEDS_STRICT.includes(mode);
    if (!(await confirmOnce(tg))) return strict ? { error: 'بدون اجازه‌ی موقعیت امکان ثبت تردد وجود ندارد.' } : { skip: true };
    try {
      const p = await position();
      const c = p.coords;
      return { location: { lat: c.latitude, lng: c.longitude, accuracy: c.accuracy, altitude: c.altitude, timestamp: p.timestamp } };
    } catch (e) {
      return strict ? { error: GEO_ERRORS[e && e.code] || GEO_ERRORS[2] } : { skip: true };
    }
  }

  window.MiniLocation = { prepare, messageFor: (code) => MESSAGES[code] || null, isLocationCode: (code) => Object.prototype.hasOwnProperty.call(MESSAGES, code) && code !== 'OUT_OF_NETWORK' };
})();
