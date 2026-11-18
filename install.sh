#!/usr/bin/env bash
# نصب و اجرای کامل AttendHub روی ماشین محلی (نیازمند Docker + Docker Compose v2).
#   ./install.sh                 Hub: PostgreSQL + بک‌اند + فرانت
#   ./install.sh --with-engine   همراه با موتور حضور (Attendance System) و اتصال Hub↔موتور
#   ./install.sh --stop | --logs | --reset
set -euo pipefail
cd "$(dirname "$0")"
C=(docker compose -f docker-compose.local.yml --env-file .env.local)
die() { echo "✗ $*" >&2; exit 1; }
command -v docker >/dev/null || die "Docker نصب نیست (https://docs.docker.com/get-docker/)"
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 لازم است"

case "${1:-}" in
  --stop)  [ -f .env.local ] || die "هنوز نصب نشده"; "${C[@]}" --profile engine down; exit 0 ;;
  --logs)  "${C[@]}" --profile engine logs -f --tail=100; exit 0 ;;
  --reset) read -r -p "همه داده‌ها (دیتابیس و آپلودها) پاک می‌شود. ادامه؟ [y/N] " a; [ "$a" = y ] || exit 0
           "${C[@]}" --profile engine down -v; rm -f .env.local; exit 0 ;;
esac
WITH_ENGINE=0; [ "${1:-}" = "--with-engine" ] && WITH_ENGINE=1

rnd() { if command -v openssl >/dev/null; then openssl rand -base64 48 | tr -d '\n=+/' | cut -c1-48; else head -c 64 /dev/urandom | base64 | tr -d '\n=+/' | cut -c1-48; fi; }

if [ ! -f .env.local ]; then
  echo "→ ساخت .env.local با رازهای تصادفی (فقط روی همین ماشین)"
  cat > .env.local <<ENV
ENVIRONMENT=development
OTP_PROVIDER=console
POSTGRES_PASSWORD=$(rnd)
JWT_SECRET=$(rnd)
ENCRYPTION_KEY=$(rnd)
CORS_ORIGINS=http://localhost:3000
APP_PUBLIC_URL=http://localhost:3000
FRONTEND_PORT=3000
BACKEND_PORT=8000
INTERNAL_API_SECRET=$(rnd)
SSO_SECRET=$(rnd)
ENGINE_ENCRYPTION_KEY=$(rnd)
ADMIN_SESSION_SECRET=$(rnd)
SHARED_WEBHOOK_SECRET=$(rnd)
# مالک سیستم: حسابی با این ایمیل (پس از تأیید ایمیل) مالک کل پلتفرم می‌شود و پنل مالک سیستم را می‌بیند.
PLATFORM_OWNER_EMAIL=etesami.er@gmail.com
# توکن بات تلگرام (اختیاری؛ برای کار بات مشترک لازم است): SHARED_BOT_TOKEN=... و SHARED_BOT_USERNAME=...
ENV
  chmod 600 .env.local
fi
grep -q "^PLATFORM_OWNER_EMAIL=" .env.local || echo "PLATFORM_OWNER_EMAIL=etesami.er@gmail.com" >> .env.local
if [ "$WITH_ENGINE" = 1 ]; then
  addenv() { grep -q "^$1=" .env.local || echo "$1=$2" >> .env.local; }
  addenv ENGINE_BASE_URL "http://engine:3100"
  addenv ENGINE_INTERNAL_SECRET "$(grep '^INTERNAL_API_SECRET=' .env.local | cut -d= -f2)"
  addenv ENGINE_SSO_SECRET "$(grep '^SSO_SECRET=' .env.local | cut -d= -f2)"
  addenv TENANT_BASE_DOMAIN localhost
  addenv ENGINE_PANEL_ORIGIN_TEMPLATE "http://{slug}.localhost:3100"
fi

PROFILE=(); [ "$WITH_ENGINE" = 1 ] && PROFILE=(--profile engine)
echo "→ ساخت ایمیج‌ها و اجرا (بار اول چند دقیقه طول می‌کشد)"
"${C[@]}" "${PROFILE[@]}" up -d --build

echo "→ منتظر آماده‌شدن سرویس‌ها…"
for _ in $(seq 1 60); do
  if curl -fsS http://localhost:3000 >/dev/null 2>&1; then ok=1; break; fi; sleep 3
done
[ "${ok:-0}" = 1 ] || { echo "⚠ فرانت هنوز بالا نیامد؛ لاگ‌ها: ./install.sh --logs"; exit 1; }
cat <<MSG

✓ آماده است
  سایت (Hub):        http://localhost:3000
  API بک‌اند:         http://localhost:8000/api/v1/health
$([ "$WITH_ENGINE" = 1 ] && echo "  موتور حضور:         http://localhost:3100")
  ایمیل‌های توسعه (دعوت‌نامه و ...) در Mailpit:  http://localhost:8025
  کد تأیید ایمیل (OTP) در حالت توسعه در لاگ بک‌اند چاپ می‌شود:
      ./install.sh --logs      (دنبال «OTP» بگردید)
  توقف: ./install.sh --stop     حذف کامل: ./install.sh --reset
MSG
