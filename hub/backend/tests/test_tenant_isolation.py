"""Cross-tenant route checks against migrated PostgreSQL."""

import os
from datetime import time
from uuid import uuid4

import pytest


def test_cross_tenant_reads_and_writes_are_hidden() -> None:
    if not os.getenv("TEST_DATABASE_URL"):
        pytest.skip("TEST_DATABASE_URL must point to a migrated PostgreSQL database")

    from fastapi.testclient import TestClient

    from app.config import Settings, get_settings
    from app.database import SessionLocal
    from app.main import app
    from app.models import AttendancePolicy, BotConfiguration, Company, CompanyWorkCalendar, Membership, User
    from app.security import hash_password, issue_access_token

    suffix = uuid4().hex[:12]
    attacker = User(email=f"tenant-a-{suffix}@example.com", name="A", password_hash=hash_password("ValidPass1!"), email_verified=True)
    owner = User(email=f"tenant-b-{suffix}@example.com", name="B", password_hash=hash_password("ValidPass1!"), email_verified=True)
    first = Company(name="Company A", slug=f"a-{suffix}")
    second = Company(name="Company B", slug=f"b-{suffix}")
    settings = Settings(jwt_secret="x" * 32, encryption_key="y" * 32)
    app.dependency_overrides[get_settings] = lambda: settings
    try:
        with SessionLocal() as session:
            session.add_all([attacker, owner, first, second])
            session.flush()
            session.add_all([
                Membership(company_id=first.id, user_id=attacker.id, role="owner"),
                Membership(company_id=second.id, user_id=owner.id, role="owner"),
                CompanyWorkCalendar(company_id=second.id, weekend_days=[4], half_day_weekdays=[3], work_start=time(9), work_end=time(17), late_grace_minutes=15),
                AttendancePolicy(company_id=second.id, mode="ip", allowed_cidr="192.168.10.0/24"),
                BotConfiguration(company_id=second.id, mode="shared", status="not_configured"),
            ])
            session.commit()
            attacker_id, second_id = attacker.id, second.id
            member_id = str(session.query(Membership).filter_by(company_id=second_id).one().id)
        root = f"/api/v1/companies/{second.slug}"
        checks = [
            ("GET", root, None),
            ("GET", f"{root}/overview", None),
            ("GET", f"{root}/review-status", None),
            ("GET", f"{root}/work-calendar", None),
            ("GET", f"{root}/holidays", None),
            ("GET", f"{root}/attendance-policy", None),
            ("GET", f"{root}/audit", None),
            ("GET", f"{root}/members", None),
            ("GET", f"{root}/invitations", None),
            ("GET", f"{root}/bot", None),
            ("GET", f"{root}/bot/health", None),
            ("PATCH", root, {"name": "Unauthorized"}),
            ("PUT", f"{root}/work-calendar", {"weekend_days": [4], "half_day_weekdays": [3], "work_start": "09:00", "work_end": "17:00", "late_grace_minutes": 20}),
            ("POST", f"{root}/holidays", {"date": "2027-01-01", "title": "Wrong tenant"}),
            ("DELETE", f"{root}/holidays/{uuid4()}", None),
            ("PUT", f"{root}/attendance-policy", {"mode": "ip", "allowed_cidr": "192.168.20.0/24"}),
            ("POST", f"{root}/attendance-policy/test", {}),
            ("PATCH", f"{root}/members/{member_id}/status", {"status": "suspended"}),
            ("PATCH", f"{root}/members/id/{member_id}/role", {"role": "admin"}),
            ("PATCH", f"{root}/members/id/{member_id}/manager", {"manager_id": None}),
            ("DELETE", f"{root}/members/id/{member_id}", None),
            ("POST", f"{root}/invitations", {"email": "wrong@example.com", "role": "employee"}),
            ("DELETE", f"{root}/invitations/{uuid4()}", None),
            ("POST", f"{root}/transfer-ownership", {"target_member_id": member_id, "confirmation_slug": second.slug, "current_password": "ValidPass1!"}),
            ("POST", f"{root}/suspend", {"confirmation_slug": second.slug, "current_password": "ValidPass1!"}),
            ("DELETE", root, {"confirmation_slug": second.slug, "current_password": "ValidPass1!"}),
            ("PUT", f"{root}/bot", {"mode": "shared"}),
            ("DELETE", f"{root}/bot", None),
            ("POST", f"/api/v1/telegram/join-link/{second.slug}", None),
            ("DELETE", f"/api/v1/telegram/join-link/{second.slug}", None),
        ]
        with TestClient(app, base_url="http://127.0.0.1") as client:
            client.cookies.set("ah_access", issue_access_token(str(attacker_id), 0, settings))
            for method, path, body in checks:
                response = client.request(method, path, json=body, headers={"sec-fetch-site": "same-origin"})
                assert response.status_code == 404, (method, path, response.status_code, response.text)
        with SessionLocal() as session:
            unchanged = session.get(Company, second_id)
            assert unchanged is not None and unchanged.name == "Company B" and unchanged.status == "active"
            assert session.get(CompanyWorkCalendar, second_id).late_grace_minutes == 15
            assert session.get(AttendancePolicy, second_id).allowed_cidr == "192.168.10.0/24"
            assert session.query(Membership).filter_by(company_id=second_id).one().status == "active"
    finally:
        app.dependency_overrides.pop(get_settings, None)
        with SessionLocal() as session:
            session.query(Company).filter(Company.id.in_([first.id, second.id])).delete(synchronize_session=False)
            session.query(User).filter(User.id.in_([attacker.id, owner.id])).delete(synchronize_session=False)
            session.commit()
