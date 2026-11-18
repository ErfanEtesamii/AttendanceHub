// ورود SSO از AttendHub: توکن در fragment (#token=…) می‌آید (به سرور/لاگ/Referer نمی‌رود)، با POST ارسال و بلافاصله از آدرس پاک می‌شود.
(function () {
  var msg = document.getElementById('sso-msg');
  var m = /(?:^#|&)token=([^&]+)/.exec(location.hash);
  history.replaceState(null, '', location.pathname);
  if (!m) { msg.textContent = 'لینک ورود نامعتبر است. از داشبورد AttendHub دوباره وارد شوید.'; return; }
  fetch('/api/admin/auth/sso', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'AttendancePanel' }, credentials: 'same-origin', body: JSON.stringify({ token: decodeURIComponent(m[1]) }) })
    .then(function (r) {
      if (r.status === 403) { msg.textContent = 'حساب شما در این شرکت به پنل متصل نیست. در AttendHub به «نمای کلی شرکت» بروید، «همگام‌سازی با موتور» را بزنید و دوباره وارد شوید؛ اگر ادامه داشت از مالک شرکت بخواهید نقش شما را بررسی کند.'; return; }
      if (!r.ok) throw new Error('sso');
      location.replace('/admin/');
    })
    .catch(function () { msg.textContent = 'ورود ناموفق یا لینک منقضی شده است. از داشبورد AttendHub دوباره وارد شوید.'; });
})();
