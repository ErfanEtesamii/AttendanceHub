require('./helpers/testEnv');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { text, OUT } = require('../scripts/gen-guide-kb');

// فایل پایگاه دانش Hub باید همیشه از روی panelGuide تازه تولید شده باشد (وگرنه چت‌بات Hub به صفحه‌ی قدیمی راهنمایی می‌کند).
test('hub/backend/app/knowledge/engine_panel.json با panelGuide همگام است (node scripts/gen-guide-kb.js)', () => {
  assert.ok(fs.existsSync(OUT), 'فایل پایگاه دانش Hub وجود ندارد');
  assert.equal(fs.readFileSync(OUT, 'utf8'), text, 'قدیمی است: node scripts/gen-guide-kb.js را اجرا کنید');
});
