#!/usr/bin/env bash
# Prints fresh random secrets. NEVER reuse values across environments; store the output only in .env.prod (git-ignored).
set -euo pipefail
r() { openssl rand -base64 48 | tr -d '\n=+/' | cut -c1-48; }
for k in POSTGRES_PASSWORD JWT_SECRET ENCRYPTION_KEY INTERNAL_API_SECRET SSO_SECRET ENGINE_ENCRYPTION_KEY SHARED_WEBHOOK_SECRET ADMIN_SESSION_SECRET; do echo "$k=$(r)"; done
