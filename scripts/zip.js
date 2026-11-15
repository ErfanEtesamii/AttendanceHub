// زیپ‌کردن پروژه (چندسکویی): خروجی ../attendhub-<تاریخ>.zip بدون node_modules، .env.local، داده‌ها و کش‌ها.
const { spawnSync } = require('child_process');
const path = require('path');
const root = path.resolve(__dirname, '..');
const d = new Date();
const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
const out = path.resolve(root, '..', `attendhub-${stamp}.zip`);
const skip = ['node_modules', '.next', '.git', '.verify', '__pycache__', '.pytest_cache', '.env.local', 'data-import', 'logs', '*.bak', '*.db', '*.db-wal', '*.db-shm'];
const useZip = process.platform === 'linux' || process.platform === 'darwin' && spawnSync('zip', ['-v']).status === 0;
const r = useZip
  ? spawnSync('zip', ['-qr', out, '.', ...skip.flatMap((s) => ['-x', `*/${s}/*`, `${s}/*`, `*${s}`])], { cwd: root, stdio: 'inherit' })
  : spawnSync('tar', ['-a', '-cf', out, ...skip.map((s) => `--exclude=${s}`), '.'], { cwd: root, stdio: 'inherit' }); // bsdtar ویندوز ۱۰+
if (r.status !== 0) { console.error('ساخت زیپ ناموفق بود. در ویندوز ۱۰+ دستور tar باید در دسترس باشد.'); process.exit(1); }
console.log(`ساخته شد: ${out}`);
