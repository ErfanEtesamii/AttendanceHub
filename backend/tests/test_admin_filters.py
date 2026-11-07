import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest


def test_member_and_audit_filters_are_tenant_scoped() -> None:
    if not os.getenv("TEST_DATABASE_URL"):
        pytest.skip("TEST_DATABASE_URL must point to a migrated PostgreSQL database")

    from fastapi.testclient import TestClient

    from app.config import Settings, get_settings
    from app.database import SessionLocal
    from app.main import app
    from app.models import AuditLog, Company, Membership, User
    from app.security import hash_password, issue_access_token

    suffix = uuid4().hex[:12]
    owner = User(email=f"filter-owner-{suffix}@example.com", name="Filter Owner", password_hash=hash_password("ValidPass1!"), email_verified=True)
    worker = User(email=f"filter-worker-{suffix}@example.com", name="Unique Worker", password_hash=hash_password("ValidPass1!"), email_verified=True)
    company = Company(name="Filters", slug=f"filters-{suffix}")
    settings = Settings(jwt_secret="x" * 32, encryption_key="y" * 32)
    app.dependency_overrides[get_settings] = lambda: settings
    try:
        with SessionLocal() as session:
            session.add_all([owner, worker, company])
            session.flush()
            session.add_all([
                Membership(company_id=company.id, user_id=owner.id, role="owner"),
                Membership(company_id=company.id, user_id=worker.id, role="employee"),
                AuditLog(company_id=company.id, actor_id=owner.id, action="company.updated", created_at=datetime.now(timezone.utc) - timedelta(hours=1)),
                AuditLog(company_id=company.id, actor_id=owner.id, action="holiday.created", created_at=datetime.now(timezone.utc)),
            ])
            session.commit()
            owner_id = owner.id
        base = f"/api/v1/companies/{company.slug}"
        with TestClient(app, base_url="http://127.0.0.1") as client:
            client.cookies.set("ah_access", issue_access_token(str(owner_id), 0, settings))
            members = client.get(f"{base}/members?search=Unique&role=employee&member_status=active&limit=1")
            assert members.status_code == 200 and len(members.json()) == 1 and members.json()[0]["name"] == "Unique Worker"
            assert client.get(f"{base}/members?search=Unique&offset=1").json() == []
            audit = client.get(f"{base}/audit?action=company.updated&actor_id={owner_id}&limit=1")
            assert audit.status_code == 200 and len(audit.json()) == 1 and audit.json()[0]["action"] == "company.updated"
            assert client.get(f"{base}/audit?limit=1&offset=1").status_code == 200
            assert len(client.get(f"{base}/audit?limit=1&offset=1").json()) == 1
            assert client.get(f"{base}/audit?from_date=2026-11-07T00:00:00").status_code == 422
    finally:
        app.dependency_overrides.pop(get_settings, None)
        with SessionLocal() as session:
            session.query(Company).filter_by(id=company.id).delete()
            session.query(User).filter(User.id.in_([owner.id, worker.id])).delete(synchronize_session=False)
            session.commit()
