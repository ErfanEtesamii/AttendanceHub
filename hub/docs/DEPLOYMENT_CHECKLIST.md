# Production deployment checklist

- [ ] Set strong, unique `JWT_SECRET` and `ENCRYPTION_KEY` values (at least 32 characters).
- [ ] Configure a real OTP provider; `OTP_PROVIDER=console` is rejected in production.
- [ ] Configure SMS (`SMS_PROVIDER=kavenegar|ghasedak`, `SMS_API_KEY`, `SMS_TEMPLATE`); the service refuses to start in production without it (company creation needs a verified mobile number). Send one real test SMS before launch: the provider calls are not verified against the live APIs.
- [ ] Configure SMTP for invitation emails; without it invitations return 503 in production (dev uses Mailpit).
- [ ] Set the public `CORS_ORIGINS`, `APP_PUBLIC_URL`, trusted reverse proxy and HTTPS termination.
- [ ] Run `alembic upgrade head`, then `python scripts/seed_farazhonar.py` if the default tenant is wanted.
- [ ] Run backend tests, frontend lint/typecheck/build and the CI secret scan.
- [ ] Verify registration → OTP → company onboarding and invitation acceptance on a production-like environment.
- [ ] Confirm API responses carry security headers and cross-origin state-changing requests return 403.
- [ ] Confirm Docker Desktop/daemon is running before `docker compose up --build`; the Compose file intentionally fails without explicit JWT/encryption secrets.
- [ ] Verify PostgreSQL backup and restore procedures before production traffic, and rotate JWT/encryption/SMTP secrets on a defined schedule.
# Logo files

- Back up and restore the `logos_data` volume together with PostgreSQL. `LOGO_STORAGE_DIR` must point to persistent storage writable by the backend's non-root user.
