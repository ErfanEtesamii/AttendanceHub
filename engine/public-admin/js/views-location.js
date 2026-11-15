// صفحه‌ی «سیاست حضور» (R5): انتخاب حالت IP/موقعیت و مدیریت محدوده‌های جغرافیایی. اعتبار نهایی و audit با سرور است.
(function () {
  'use strict';
  const AP = window.AP;
  const { $, esc, fmt } = AP;

  const MODES = {
    ip: ['فقط IP شرکت', 'ثبت فقط از شبکه‌ی مجاز (رفتار پیش‌فرض).'],
    location: ['فقط موقعیت', 'ثبت فقط داخل محدوده‌ی جغرافیایی؛ IP بررسی نمی‌شود.'],
    ip_or_location: ['IP یا موقعیت', 'یکی از دو کافی است؛ برای دورکاری میدانی و دفتر.'],
    ip_and_location: ['IP و موقعیت', 'هر دو لازم است؛ سخت‌گیرانه‌ترین حالت.'],
    any: ['هر کدام (IP مقدم)', 'اگر IP درست بود موقعیت لازم نیست.'],
  };

  AP.view('location', {
    skeleton: 'settings',
    perm: 'settings.edit',
    nav: { icon: 'settings', label: 'سیاست حضور', group: 'مدیریت' },
    async render() {
      const data = await AP.api('/admin/location-policy');
      const p = data.policy;
      const fences = data.geofences;
      const html = `
        <div class="view-header"><div><h2>سیاست حضور</h2>
          <div class="sub">تعیین کنید ثبت تردد با IP، موقعیت مکانی یا ترکیب آن‌ها مجاز باشد.</div></div></div>
        <div class="card"><form id="lp-form" class="form-grid">
          <label>حالت
            <select name="mode">${data.modes.map((m) => `<option value="${esc(m)}"${m === p.mode ? ' selected' : ''}>${esc((MODES[m] || [m])[0])}</option>`).join('')}</select>
          </label>
          <p class="muted small" id="lp-mode-help">${esc((MODES[p.mode] || ['', ''])[1])}</p>
          <label>حداکثر خطای دقت GPS (متر)<input name="maxAccuracyM" type="number" min="5" max="500" value="${esc(p.maxAccuracyM)}" /></label>
          <label>حداکثر عمر موقعیت (ثانیه)<input name="maxAgeSec" type="number" min="10" max="600" value="${esc(p.maxAgeSec)}" /></label>
          <label>حداقل امتیاز اعتماد (۰ تا ۱۰۰)<input name="minTrust" type="number" min="0" max="100" value="${esc(p.minTrust)}" /></label>
          <p class="form-msg" role="alert"></p>
          <div><button class="btn primary" type="submit">ذخیره</button></div>
        </form>
        <p class="muted small">IP عمومی که سرور از مرورگر شما می‌بیند: <b class="ltr">${esc(data.yourIp || '—')}</b> — اگر این صفحه را از داخل شبکه‌ی شرکت باز کرده‌اید، همین IP (یا رنج آن) را برای شبکه‌ی مجاز ثبت کنید. IPهای داخلی مثل 192.168.x.x از اینترنت دیده نمی‌شوند.</p>
        <p class="muted small">موقعیت GPS از دستگاه کارمند می‌آید و ۱۰۰٪ غیرقابل‌جعل نیست؛ این تنظیمات ریسک را کم می‌کنند، نه صفر. برای کنترل سخت‌گیرانه‌تر «IP و موقعیت» را انتخاب کنید. موقعیت فقط در لحظه‌ی ثبت بررسی می‌شود و مسیر کارمند ردیابی نمی‌شود.</p></div>

        <div class="view-header"><div><h2>محدوده‌های جغرافیایی</h2>
          <div class="sub">${fmt.num(fences.length)} محدوده تعریف شده است.</div></div></div>
        <div class="card flush">${fences.length ? `<div class="table-wrap"><table><thead><tr><th>نام</th><th>مختصات</th><th>شعاع</th><th></th></tr></thead><tbody>
          ${fences.map((g) => `<tr><td><b>${esc(g.name)}</b></td><td><span class="ltr">${esc(g.lat)}, ${esc(g.lng)}</span></td><td>${fmt.num(g.radiusM)} متر</td>
            <td><button class="btn danger small" data-del="${esc(g.id)}">حذف</button></td></tr>`).join('')}</tbody></table></div>`
          : '<div class="empty"><p>هنوز محدوده‌ای تعریف نشده است. برای حالت‌های مبتنی بر موقعیت حداقل یکی لازم است.</p></div>'}</div>
        <div class="card"><h3>افزودن محدوده</h3><form id="gf-form" class="form-grid">
          <label>نام<input name="name" maxlength="80" required /></label>
          <label>عرض جغرافیایی (lat)<input name="lat" type="number" step="any" min="-90" max="90" required class="ltr" /></label>
          <label>طول جغرافیایی (lng)<input name="lng" type="number" step="any" min="-180" max="180" required class="ltr" /></label>
          <label>شعاع (۱۰ تا ۵۰۰۰ متر)<input name="radiusM" type="number" min="10" max="5000" value="150" required /></label>
          <p class="form-msg" role="alert"></p>
          <div class="header-actions"><button class="btn ghost" type="button" id="gf-here">استفاده از موقعیت فعلی من</button><button class="btn primary" type="submit">افزودن</button></div>
        </form></div>`;
      return {
        html,
        mount(root) {
          const reload = () => AP.go('location');
          const num = (v) => Number(v);
          $('select[name="mode"]', root).addEventListener('change', (e) => { $('#lp-mode-help', root).textContent = (MODES[e.target.value] || ['', ''])[1]; });
          $('#lp-form', root).addEventListener('submit', async (e) => {
            e.preventDefault();
            const f = AP.formData(e.target);
            const ok = await AP.attempt(() => AP.api('/admin/location-policy', { method: 'PUT', body: { mode: f.mode, maxAccuracyM: num(f.maxAccuracyM), maxAgeSec: num(f.maxAgeSec), minTrust: num(f.minTrust) } }), 'سیاست ذخیره شد.');
            if (ok) reload();
          });
          $('#gf-here', root).addEventListener('click', () => {
            if (!navigator.geolocation) { AP.toast('مرورگر موقعیت را پشتیبانی نمی‌کند.', true); return; }
            navigator.geolocation.getCurrentPosition((pos) => {
              const form = $('#gf-form', root);
              form.elements.lat.value = pos.coords.latitude.toFixed(6);
              form.elements.lng.value = pos.coords.longitude.toFixed(6);
            }, () => AP.toast('دریافت موقعیت ممکن نشد؛ مختصات را دستی وارد کنید.', true), { enableHighAccuracy: true, timeout: 10000 });
          });
          $('#gf-form', root).addEventListener('submit', async (e) => {
            e.preventDefault();
            const f = AP.formData(e.target);
            const ok = await AP.attempt(() => AP.api('/admin/geofences', { method: 'POST', body: { name: f.name, lat: num(f.lat), lng: num(f.lng), radiusM: num(f.radiusM) } }), 'محدوده اضافه شد.');
            if (ok) reload();
          });
          root.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
            if (!(await AP.confirmBox({ title: 'حذف محدوده', message: 'این محدوده حذف شود؟ اگر آخرین محدوده‌ی فعال باشد و حالت مبتنی بر موقعیت باشد، ثبت تردد قفل می‌شود.', confirmText: 'حذف', danger: true }))) return;
            if (await AP.attempt(() => AP.api(`/admin/geofences/${b.dataset.del}`, { method: 'DELETE' }), 'حذف شد.', b)) reload();
          }));
        },
      };
    },
  });
})();
