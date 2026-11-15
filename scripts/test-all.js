// همه‌ی تست‌ها را پشت‌سرهم اجرا می‌کند و در پایان خلاصه می‌دهد (اولین خطا متوقف نمی‌کند).
const { spawnSync } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const py = process.platform === 'win32' ? 'python' : 'python3';
const only = process.argv[2];
const fs = require('fs');
// فایل‌های قدیمی migration (نسخه‌های اولیه‌ی این پروژه) با شماره‌ی تکراری موتور را خراب می‌کنند؛ پاک می‌شوند.
for (const f of ['050_hub_user_id.js', '051_location_policy.js']) {
  const p = path.join(root, 'engine/src/db/migrations', f);
  if (fs.existsSync(p)) { fs.unlinkSync(p); console.log(`فایل قدیمی حذف شد: ${f}`); }
}
const need = (dir, what, fix) => { if (!fs.existsSync(path.join(root, dir, 'node_modules'))) { console.log(`\n✗ ${what}: وابستگی‌ها نصب نیست. اجرا کنید: ${fix}`); return false; } return true; };
const hasDeps = { engine: need('engine', 'engine', 'npm run install:all'), 'hub-frontend': need('hub/frontend', 'hub-frontend', 'npm run install:all') };
// متغیرهای لازم برای تست‌های بک‌اند (فقط برای تست؛ مقدار واقعی نیستند)
const env = { JWT_SECRET: 'test-jwt-secret-test-jwt-secret-1234', ENCRYPTION_KEY: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=', ENGINE_INTERNAL_SECRET: 'test-internal-secret-test-1234567890', ENGINE_SSO_SECRET: 'test-sso-secret-test-1234567890ab', ...process.env };
const steps = [
  ['engine', 'npm', ['test'], 'engine'],
  ['hub-backend', py, ['-m', 'pytest', '-q'], 'hub/backend'],
  ['hub-frontend-typecheck', 'npm', ['run', 'typecheck'], 'hub/frontend'],
  ['hub-frontend-lint', 'npm', ['run', 'lint'], 'hub/frontend'],
].filter(([n]) => !only || n.startsWith(only));
const results = steps.map(([name, cmd, args, cwd]) => {
  console.log(`\n=== ${name} ===`);
  const key = name.startsWith('hub-frontend') ? 'hub-frontend' : name;
  if (key in hasDeps && !hasDeps[key]) return [name, false];
  const r = spawnSync(cmd, args, { cwd: path.join(root, cwd), stdio: 'inherit', env, shell: process.platform === 'win32' });
  return [name, r.status === 0];
});
console.log('\nخلاصه:'); results.forEach(([n, ok]) => console.log(`  ${ok ? '✓' : '✗'} ${n}`));
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
