import os
from uuid import uuid4

import pytest


def test_owner_confirmation_and_seed_protection() -> None:
    if not os.getenv("TEST_DATABASE_URL"):
        pytest.skip("TEST_DATABASE_URL must point to a migrated PostgreSQL database")

    from fastapi.testclient import TestClient

    from app.config import Settings, get_settings
    from app.database import SessionLocal
    from app.main import app
    from app.models import Company, Membership, User
    from app.security import hash_password, issue_access_token

    suffix = uuid4().hex[:12]
    user = User(email=f"danger-{suffix}@example.com", name="Owner", password_hash=hash_password("ValidPass1!"), email_verified=True)
    ordinary = Company(name="Ordinary", slug=f"danger-{suffix}")
    seeded = Company(name="Seeded", slug=f"seed-{suffix}", is_system_seeded=True)
    settings = Settings(jwt_secret="x" * 32, encryption_key="y" * 32)
    app.dependency_overrides[get_settings] = lambda: settings
    try:
        with SessionLocal() as session:
            session.add_all([user, ordinary, seeded])
            session.flush()
            session.add_all([Membership(company_id=ordinary.id, user_id=user.id, role="owner"), Membership(company_id=seeded.id, user_id=user.id, role="owner")])
            session.commit()
            user_id, ordinary_id, seeded_id = user.id, ordinary.id, seeded.id
        with TestClient(app, base_url="http://127.0.0.1") as client:
            client.cookies.set("ah_access", issue_access_token(str(user_id), 0, settings))
            headers = {"sec-fetch-site": "same-origin"}
            wrong = client.request("DELETE", f"/api/v1/companies/{ordinary.slug}", json={"confirmation_slug": "wrong", "current_password": "ValidPass1!"}, headers=headers)
            assert wrong.status_code == 403
            protected = client.request("DELETE", f"/api/v1/companies/{seeded.slug}", json={"confirmation_slug": seeded.slug, "current_password": "ValidPass1!"}, headers=headers)
            assert protected.status_code == 403
            removed = client.request("DELETE", f"/api/v1/companies/{ordinary.slug}", json={"confirmation_slug": ordinary.slug, "current_password": "ValidPass1!"}, headers=headers)
            assert removed.status_code == 200 and removed.json()["status"] == "deleted", removed.text
            with SessionLocal() as session:
                assert session.get(Company, ordinary_id) is None
                assert session.get(Company, seeded_id) is not None
    finally:
        app.dependency_overrides.pop(get_settings, None)
        with SessionLocal() as session:
            session.query(Company).filter_by(id=ordinary.id).delete()
            session.query(Company).filter_by(id=seeded.id).delete()
            session.query(User).filter_by(id=user.id).delete()
            session.commit()
