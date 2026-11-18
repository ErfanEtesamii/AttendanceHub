"""Shared fixtures for DB-backed API tests. They need a migrated PostgreSQL (TEST_DATABASE_URL)."""
import os
from uuid import uuid4

import pytest

ROLES = ["owner", "admin", "hr", "manager", "employee"]
SAME_ORIGIN = {"sec-fetch-site": "same-origin"}


class Env:
    def __init__(self, client, settings, company_slug, user_ids, platform_admin_id, SessionLocal, issue):
        self.client, self.settings, self.slug = client, settings, company_slug
        self.suffix = company_slug[2:]
        self.user_ids, self.platform_admin_id, self.SessionLocal, self._issue = user_ids, platform_admin_id, SessionLocal, issue

    def login(self, who: str) -> None:
        uid = self.platform_admin_id if who == "platform" else self.user_ids[who]
        self.client.cookies.set("ah_access", self._issue(str(uid), 0, self.settings))

    def email(self, local: str) -> str:
        """Unique address per test run; the fixture deletes every user carrying this suffix on teardown."""
        return f"{local}.{self.suffix}@example.com"

    def logout(self) -> None:
        self.client.cookies.clear()


@pytest.fixture()
def env():
    if not os.getenv("TEST_DATABASE_URL"):
        pytest.skip("TEST_DATABASE_URL must point to a migrated PostgreSQL database")
    from fastapi.testclient import TestClient

    from app.config import Settings, get_settings
    from app.database import SessionLocal
    from app.main import app
    from app.models import AttendancePolicy, BotConfiguration, Company, Membership, User
    from app.security import hash_password, issue_access_token

    suffix = uuid4().hex[:10]
    company = Company(name="Test Co", slug=f"t-{suffix}")
    users = {r: User(email=f"{r}-{suffix}@example.com", name=r, password_hash=hash_password("ValidPass1!"), email_verified=True) for r in ROLES}
    padmin = User(email=f"pa-{suffix}@example.com", name="pa", password_hash=hash_password("ValidPass1!"), email_verified=True, platform_role="platform_admin")
    settings = Settings(jwt_secret="x" * 32, encryption_key="y" * 32)
    app.dependency_overrides[get_settings] = lambda: settings
    with SessionLocal() as s:
        s.add_all([company, padmin, *users.values()])
        s.flush()
        for r, u in users.items():
            s.add(Membership(company_id=company.id, user_id=u.id, role=r))
        s.add(AttendancePolicy(company_id=company.id, mode="ip", allowed_cidr="192.168.10.0/24"))
        s.add(BotConfiguration(company_id=company.id, mode="shared", status="not_configured"))
        s.commit()
        ids = {r: u.id for r, u in users.items()}
        pid, cid = padmin.id, company.id
    try:
        with TestClient(app, base_url="http://127.0.0.1") as client:
            yield Env(client, settings, company.slug, ids, pid, SessionLocal, issue_access_token)
    finally:
        app.dependency_overrides.pop(get_settings, None)
        with SessionLocal() as s:
            s.query(Company).filter_by(id=cid).delete()
            s.query(User).filter(User.id.in_([*ids.values(), pid])).delete(synchronize_session=False)
            s.query(User).filter(User.email.like(f"%.{suffix}@example.com")).delete(synchronize_session=False)
            s.commit()
