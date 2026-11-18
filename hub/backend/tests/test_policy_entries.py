"""Multiple attendance boundaries must survive API writes and reject bad input."""

import os
from uuid import uuid4

import pytest


def test_multiple_policy_entries_round_trip() -> None:
    if not os.getenv("TEST_DATABASE_URL"):
        pytest.skip("TEST_DATABASE_URL must point to a migrated PostgreSQL database")

    from fastapi.testclient import TestClient

    from app.config import Settings, get_settings
    from app.database import SessionLocal
    from app.main import app
    from app.models import AttendancePolicy, Company, Membership, User
    from app.security import hash_password, issue_access_token

    suffix = uuid4().hex[:12]
    owner = User(email=f"policy-{suffix}@example.com", name="Policy Owner", password_hash=hash_password("ValidPass1!"), email_verified=True)
    company = Company(name="Multiple locations", slug=f"policy-{suffix}", plan="team")
    settings = Settings(jwt_secret="x" * 32, encryption_key="y" * 32)
    app.dependency_overrides[get_settings] = lambda: settings

    try:
        with SessionLocal() as session:
            session.add_all([owner, company])
            session.flush()
            session.add_all([
                Membership(company_id=company.id, user_id=owner.id, role="owner"),
                AttendancePolicy(company_id=company.id, mode="ip", allowed_cidr="192.168.10.0/24"),
            ])
            session.commit()

        base = f"/api/v1/companies/{company.slug}/attendance-policy"
        with TestClient(app, base_url="http://127.0.0.1") as client:
            client.cookies.set("ah_access", issue_access_token(str(owner.id), 0, settings))
            ip_ranges = [
                {"cidr": "192.168.10.0/24", "label": "Main office"},
                {"cidr": "2001:db8:10::/64", "label": "IPv6 office"},
            ]
            response = client.put(base, json={"mode": "ip", "ip_ranges": ip_ranges}, headers={"sec-fetch-site": "same-origin"})
            assert response.status_code == 200, response.text
            assert sorted(client.get(base).json()["ip_ranges"], key=lambda item: item["cidr"]) == sorted(ip_ranges, key=lambda item: item["cidr"])
            duplicate = client.put(base, json={"mode": "ip", "ip_ranges": [ip_ranges[0], ip_ranges[0]]}, headers={"sec-fetch-site": "same-origin"})
            assert duplicate.status_code == 422
            assert sorted(client.get(base).json()["ip_ranges"], key=lambda item: item["cidr"]) == sorted(ip_ranges, key=lambda item: item["cidr"])

            geofences = [
                {"name": "Tehran", "latitude": 35.7, "longitude": 51.4, "radius_meters": 100},
                {"name": "Equator", "latitude": 0, "longitude": 0, "radius_meters": 150},
            ]
            response = client.put(base, json={"mode": "location", "geofences": geofences}, headers={"sec-fetch-site": "same-origin"})
            assert response.status_code == 200, response.text
            current = client.get(base).json()
            assert sorted(current["geofences"], key=lambda item: item["name"]) == sorted(geofences, key=lambda item: item["name"])
            assert current["ip_ranges"] == []
            assert client.put(base, json={"mode": "location", "geofences": [{**geofences[0], "latitude": 91}]}, headers={"sec-fetch-site": "same-origin"}).status_code == 422
            assert sorted(client.get(base).json()["geofences"], key=lambda item: item["name"]) == sorted(geofences, key=lambda item: item["name"])
    finally:
        app.dependency_overrides.pop(get_settings, None)
        with SessionLocal() as session:
            session.query(Company).filter_by(id=company.id).delete()
            session.query(User).filter_by(id=owner.id).delete()
            session.commit()
