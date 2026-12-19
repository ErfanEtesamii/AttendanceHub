"""Bootstrap the platform-owner account (with a password) for first-time setup.

Separate from scripts/create_platform_admin.py (which only promotes an
already-registered user and takes no password) because that one assumes the
account was created through the normal register+verify flow. This script
creates the row directly, bypassing email/phone verification, for exactly one
use: setting up the very first platform-owner login.

Never hardcodes the email/password: both come from the environment, so the
secret is never committed to git. Idempotent — safe to run again later
(e.g. only to reset the password).

Usage (from hub/backend, inside the backend's venv/container):

    PLATFORM_ADMIN_EMAIL="etesami.er@gmail.com" PLATFORM_ADMIN_PASSWORD="..." \
        python scripts/create_platform_admin.py

  Docker (matches the compose service name in docker-compose.local.yml):

    docker compose -f ../../docker-compose.local.yml exec \
        -e PLATFORM_ADMIN_EMAIL="etesami.er@gmail.com" \
        -e PLATFORM_ADMIN_PASSWORD="..." \
        hub-backend python scripts/create_platform_admin.py
"""

import os
import sys

from sqlalchemy import select

from app.database import SessionLocal
from app.models import User
from app.security import hash_password


def main() -> None:
    email = (os.environ.get("PLATFORM_ADMIN_EMAIL") or "").strip().lower()
    password = os.environ.get("PLATFORM_ADMIN_PASSWORD") or ""
    name = os.environ.get("PLATFORM_ADMIN_NAME") or "عرفان اعتصامی"
    if not email or "@" not in email:
        sys.exit("PLATFORM_ADMIN_EMAIL is required (a valid email).")
    if len(password) < 8:
        sys.exit("PLATFORM_ADMIN_PASSWORD is required (8+ characters).")

    with SessionLocal() as session:
        user = session.scalar(select(User).where(User.email == email))
        if user is None:
            user = User(email=email, name=name, password_hash=hash_password(password), email_verified=True, platform_role="platform_admin")
            session.add(user)
            print(f"created platform admin: {email}")
        else:
            user.password_hash = hash_password(password)
            user.email_verified = True
            user.platform_role = "platform_admin"
            print(f"updated existing user to platform admin: {email}")
        session.commit()


if __name__ == "__main__":
    main()
