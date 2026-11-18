#!/usr/bin/env node
// خروجی: پایگاه دانش راهنمای پنل موتور برای چت‌بات Hub (hub/backend/app/knowledge/engine_panel.json).
// منبع حقیقت همان src/services/aiAgent/panelGuide.js است؛ نقش‌های دارای دسترسی در لحظه‌ی تولید از ماتریس مجوزها محاسبه می‌شود.
// اجرا:  node scripts/gen-guide-kb.js          (نوشتن فایل)
//        node scripts/gen-guide-kb.js --check  (خروجی ۱ اگر فایل قدیمی باشد؛ تست هم همین را می‌سنجد)
const fs = require('fs');
const path = require('path');
require('../test/helpers/testEnv');
const { ENTRIES } = require('../src/services/aiAgent/panelGuide');
const { hasPermission } = require('../src/middleware/permissions');
const ROLES = ['owner', 'admin', 'hr', 'manager', 'employee'];
const rolesOf = (perm) => ROLES.filter((r) => hasPermission(r, perm));

function build() {
  return {
    version: 1,
    source: 'engine/src/services/aiAgent/panelGuide.js',
    entries: ENTRIES.map((e) => ({ id: `engine.${e.id}`, kind: 'engine', title: e.title, ui: e.ui, path: e.path, perm: e.perm || null, roles: e.perm ? rolesOf(e.perm) : ROLES, what: e.what, how: e.how || [], kw: e.kw || [] })),
  };
}
const OUT = path.join(__dirname, '..', '..', 'hub', 'backend', 'app', 'knowledge', 'engine_panel.json');
const text = `${JSON.stringify(build(), null, 2)}\n`;
if (require.main === module) {
  if (process.argv.includes('--check')) { process.exit(fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8') === text ? 0 : 1); }
  fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, text); console.log(`wrote ${OUT}`);
}
module.exports = { build, OUT, text };
