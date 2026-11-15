import os
from pathlib import Path
from uuid import uuid4

import pytest


def test_logo_magic_size_and_tenant_access() -> None:
    if not os.getenv("TEST_DATABASE_URL"):
        pytest.skip("TEST_DATABASE_URL must point to a migrated PostgreSQL database")

    from fastapi.testclient import TestClient

    from app.config import Settings, get_settings
    from app.database import SessionLocal
    from app.main import app
    from app.models import Company, Membership, User
    from app.security import hash_password, issue_access_token

    suffix = uuid4().hex[:12]
    logo_dir = Path("uploads") / f"test-{suffix}"
    owner = User(email=f"logo-owner-{suffix}@example.com", name="Owner", password_hash=hash_password("ValidPass1!"), email_verified=True)
    outsider = User(email=f"logo-outsider-{suffix}@example.com", name="Outsider", password_hash=hash_password("ValidPass1!"), email_verified=True)
    company = Company(name="Logo Company", slug=f"logo-{suffix}")
    settings = Settings(jwt_secret="x" * 32, encryption_key="y" * 32, logo_storage_dir=str(logo_dir))
    app.dependency_overrides[get_settings] = lambda: settings
    try:
        with SessionLocal() as session:
            session.add_all([owner, outsider, company])
            session.flush()
            session.add(Membership(company_id=company.id, user_id=owner.id, role="owner"))
            session.commit()
            owner_id, outsider_id = owner.id, outsider.id
        with TestClient(app, base_url="http://127.0.0.1") as client:
            client.cookies.set("ah_access", issue_access_token(str(owner_id), 0, settings))
            endpoint = f"/api/v1/companies/{company.slug}/logo"
            headers = {"content-type": "image/png", "sec-fetch-site": "same-origin"}
            assert client.post(endpoint, content=b"<svg></svg>", headers=headers).status_code == 415
            assert client.post(endpoint, content=b"\x89PNG\r\n\x1a\n" + b"a" * 2_097_152, headers=headers).status_code == 413
            data = b"\x89PNG\r\n\x1a\n" + b"test-png-bytes"
            uploaded = client.post(endpoint, content=data, headers=headers)
            assert uploaded.status_code == 200, uploaded.text
            fetched = client.get(endpoint)
            assert fetched.status_code == 200 and fetched.content == data
            assert fetched.headers["content-type"].startswith("image/png")
            assert fetched.headers["x-content-type-options"] == "nosniff"
            assert len(list(logo_dir.iterdir())) == 1
            client.cookies.set("ah_access", issue_access_token(str(outsider_id), 0, settings))
            assert client.get(endpoint).status_code == 404
    finally:
        app.dependency_overrides.pop(get_settings, None)
        with SessionLocal() as session:
            session.query(Company).filter_by(id=company.id).delete()
            session.query(User).filter(User.id.in_([owner.id, outsider.id])).delete(synchronize_session=False)
            session.commit()
        if logo_dir.is_dir():
            for file in logo_dir.iterdir():
                file.unlink()
            logo_dir.rmdir()
