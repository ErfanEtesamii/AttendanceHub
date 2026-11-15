# Security controls

| OWASP area | Implemented control | Verification | Remaining gap |
| --- | --- | --- | --- |
| Broken access control | Central tenant context, default-deny permissions, active company and membership checks | PostgreSQL cross-tenant and role-read route tests | Full write-role matrix and database RLS remain pending. |
| Cryptographic failures | Argon2id passwords, httpOnly cookies, encrypted dedicated bot tokens | Security and bot unit tests | Encryption key rotation/versioning remains pending. |
| Injection | Pydantic validation and SQLAlchemy parameterized queries | Schema and API tests | No independent fuzz suite yet. |
| Insecure design | Tenant-scoped routes, audit logging, invitation expiry, password and slug confirmation for company danger actions | Tenant and danger-action tests | Independent abuse review remains pending. |
| Security misconfiguration | Production startup validation, explicit Compose secrets, CSP, HSTS | Config tests and Compose config validation | CSP nonce and production browser verification remain pending. |
| Identification and authentication | OTP cooldown, session rotation and reuse revocation, PostgreSQL rate limits, optional OTP second factor | Auth, security and rate-limit tests | Full OTP boundary matrix remains pending. |
| Software and data integrity | Alembic migrations, secret scan, dependency audit gates in CI | Migration round trip and local secret scan | CI dependency audits need a networked run. |
| Logging and monitoring | Tenant audit records for sensitive operations | Route tests | Centralized monitoring and alerting remain pending. |
| SSRF | Telegram API calls use a fixed provider host and reject redirects | Mocked `getMe` and `setWebhook` tests | Live Telegram credentials are needed for a provider check. |

API responses use `no-store`, `nosniff`, frame protection, strict referrer policy, body-size limits, and CSRF origin checks. Secrets must never be committed; run `python scripts/secret_scan.py` before release.
