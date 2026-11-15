// ثبت DB فعلیِ تک‌شرکتی (مثلاً فراز هنر) به‌عنوان شرکت legacy در registry، بدون دست‌زدن به محتوای آن.
//   node src/scripts/registerLegacyTenant.js farazhonar farazhonar
const config = require('../config');
const fs = require('fs');
const { getRegistry } = require('../tenancy');

const [id, slug] = process.argv.slice(2);
if (!id || !slug) {
  console.error('استفاده: node src/scripts/registerLegacyTenant.js <id> <slug>');
  process.exit(1);
}
if (!fs.existsSync(config.dbPath)) {
  console.error(`فایل DB پیدا نشد: ${config.dbPath}`);
  process.exit(1);
}
const registry = getRegistry();
if (registry.getById(id)) {
  console.log('قبلاً ثبت شده است؛ تغییری داده نشد.');
} else {
  registry.create({ id, slug, kind: 'legacy' });
  console.log(`ثبت شد: ${id} (${slug}) ← ${config.dbPath}`);
}
