import os
from uuid import uuid4

import pytest


def test_role_read_matrix_and_suspension() -> None:
    if not os.getenv("TEST_DATABASE_URL"):
        pytest.skip("TEST_DATABASE_URL must point to a migrated PostgreSQL database")

    from fastapi.testclient import TestClient
    from sqlalchemy import select

    from app.config import Settings, get_settings
    from app.database import SessionLocal
    from app.main import app
    from app.models import AttendancePolicy, BotConfiguration, Company, Membership, User
    from app.security import hash_password, issue_access_token

    suffix = uuid4().hex[:12]
    company = Company(name="Role Matrix", slug=f"roles-{suffix}")
    roles = ["owner", "admin", "hr", "manager", "employee"]
    users = [User(email=f"{role}-{suffix}@example.com", name=role, password_hash=hash_password("ValidPass1!"), email_verified=True) for role in roles]
    outsider = User(email=f"outsider-{suffix}@example.com", name="outsider", password_hash=hash_password("ValidPass1!"), email_verified=True)
    settings = Settings(jwt_secret="x" * 32, encryption_key="y" * 32)
    app.dependency_overrides[get_settings] = lambda: settings
    try:
        with SessionLocal() as session:
            session.add_all([company, *users, outsider])
            session.flush()
            for user, role in zip(users, roles):
                session.add(Membership(company_id=company.id, user_id=user.id, role=role))
            session.add(AttendancePolicy(company_id=company.id, mode="ip", allowed_cidr="192.168.10.0/24"))
            session.add(BotConfiguration(company_id=company.id, mode="shared", status="not_configured"))
            session.commit()
            ids = {role: user.id for role, user in zip(roles, users)}
            outsider_id = outsider.id
        endpoints = {
            "company": ("owner", "admin", "hr", "manager"),
            "members": ("owner", "admin", "hr", "manager"),
            "attendance-policy": ("owner", "admin", "hr", "manager"),
            "bot": ("owner", "admin"),
            "audit": ("owner", "admin"),
        }
        with TestClient(app, base_url="http://127.0.0.1") as client:
            for role, user_id in [*ids.items(), ("outsider", outsider_id)]:
                client.cookies.set("ah_access", issue_access_token(str(user_id), 0, settings))
                for path, allowed in endpoints.items():
                    endpoint = f"/api/v1/companies/{company.slug}" + ("" if path == "company" else f"/{path}")
                    result = client.get(endpoint)
                    assert result.status_code == (200 if role in allowed else 404), (role, path, result.status_code)
            with SessionLocal() as session:
                employee = session.scalar(select(Membership).where(Membership.company_id == company.id, Membership.user_id == ids["employee"]))
                employee.status = "suspended"
                session.commit()
            client.cookies.set("ah_access", issue_access_token(str(ids["employee"]), 0, settings))
            assert client.post(f"/api/v1/telegram/join-link/{company.slug}", headers={"sec-fetch-site": "same-origin"}).status_code == 404
            with SessionLocal() as session:
                session.get(Company, company.id).status = "suspended"
                session.commit()
            client.cookies.set("ah_access", issue_access_token(str(ids["owner"]), 0, settings))
            assert client.get(f"/api/v1/companies/{company.slug}").status_code == 404
    finally:
        app.dependency_overrides.pop(get_settings, None)
        with SessionLocal() as session:
            session.query(Company).filter_by(id=company.id).delete()
            session.query(User).filter(User.id.in_([*[user.id for user in users], outsider.id])).delete(synchronize_session=False)
            session.commit()
