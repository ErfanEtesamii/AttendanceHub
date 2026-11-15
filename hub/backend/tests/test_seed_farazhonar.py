import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import func, select


def test_seed_creates_pending_owner_and_preserves_edits() -> None:
    if not os.getenv("TEST_DATABASE_URL"):
        pytest.skip("TEST_DATABASE_URL must point to a migrated PostgreSQL database")

    from app.config import Settings
    from app.database import SessionLocal
    from app.models import Company, CompanyWorkCalendar, Invitation, Membership, User
    from app.security import hash_password
    from scripts.seed_farazhonar import seed

    email = f"faraz-owner-{uuid4().hex[:12]}@example.com"
    settings = Settings(jwt_secret="x" * 32, encryption_key="y" * 32, farazhonar_owner_email=email)
    with SessionLocal() as session:
        if session.scalar(select(Company.id).where(Company.slug.in_(["farazhonar", "faraz-honar"]))) is not None:
            pytest.skip("Test database already contains Faraz Honar")
    company_id = None
    try:
        with SessionLocal() as session:
            company = seed(session, settings)
            company_id = company.id
            assert company.slug == "farazhonar" and company.is_system_seeded
            assert session.scalar(select(func.count()).select_from(Invitation).where(Invitation.company_id == company_id, Invitation.role == "owner")) == 1
            calendar = session.get(CompanyWorkCalendar, company_id)
            assert calendar.weekend_days == [4] and calendar.half_day_weekdays == [3]
            calendar.late_grace_minutes = 25
            session.commit()
            seed(session, settings)
            assert session.get(CompanyWorkCalendar, company_id).late_grace_minutes == 25
            assert session.scalar(select(func.count()).select_from(Invitation).where(Invitation.company_id == company_id)) == 1
            user = User(email=email, name="Owner", password_hash=hash_password("ValidPass1!"), email_verified=True)
            session.add(user)
            session.commit()
            seed(session, settings)
            membership = session.scalar(select(Membership).where(Membership.company_id == company_id, Membership.user_id == user.id))
            assert membership is not None and membership.role == "owner"
            assert session.scalar(select(Invitation).where(Invitation.company_id == company_id)).accepted_at is not None
    finally:
        with SessionLocal() as session:
            company = session.scalar(select(Company).where(Company.slug == "farazhonar"))
            if company is not None and company.id == company_id:
                session.delete(company)
            session.query(User).filter_by(email=email).delete()
            session.commit()


def test_verified_registration_claims_seed_owner_invitation() -> None:
    if not os.getenv("TEST_DATABASE_URL"):
        pytest.skip("TEST_DATABASE_URL must point to a migrated PostgreSQL database")

    from fastapi.testclient import TestClient

    from app.config import Settings, get_settings
    from app.database import SessionLocal
    from app.main import app
    from app.models import Company, Invitation, Membership, OtpChallenge, User
    from app.security import hash_password, token_digest
    from scripts.seed_farazhonar import seed

    email = f"faraz-verify-{uuid4().hex[:12]}@example.com"
    settings = Settings(jwt_secret="x" * 32, encryption_key="y" * 32, farazhonar_owner_email=email)
    with SessionLocal() as session:
        if session.scalar(select(Company.id).where(Company.slug.in_(["farazhonar", "faraz-honar"]))) is not None:
            pytest.skip("Test database already contains Faraz Honar")
    company_id = None
    app.dependency_overrides[get_settings] = lambda: settings
    try:
        with SessionLocal() as session:
            company = seed(session, settings)
            company_id = company.id
            user = User(email=email, name="Pending Owner", password_hash=hash_password("ValidPass1!"), email_verified=False)
            session.add(user)
            session.add(OtpChallenge(email=email, purpose="verify_email", code_hash=token_digest("123456"), expires_at=datetime.now(timezone.utc) + timedelta(minutes=5)))
            session.commit()
            user_id = user.id
        with TestClient(app, base_url="http://127.0.0.1") as client:
            response = client.post("/api/v1/auth/otp/verify", json={"email": email, "purpose": "verify_email", "code": "123456"})
            assert response.status_code == 200, response.text
        with SessionLocal() as session:
            membership = session.scalar(select(Membership).where(Membership.company_id == company_id, Membership.user_id == user_id))
            assert membership is not None and membership.role == "owner"
            assert session.scalar(select(Invitation).where(Invitation.company_id == company_id)).accepted_at is not None
    finally:
        app.dependency_overrides.pop(get_settings, None)
        with SessionLocal() as session:
            company = session.scalar(select(Company).where(Company.slug == "farazhonar"))
            if company is not None and company.id == company_id:
                session.delete(company)
            session.query(OtpChallenge).filter_by(email=email).delete()
            session.query(User).filter_by(email=email).delete()
            session.commit()
