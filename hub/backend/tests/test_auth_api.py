"""Authentication checks against a migrated PostgreSQL test database."""

import os
from uuid import uuid4
from urllib.parse import parse_qs, urlsplit

import pytest


def test_register_verify_session_and_logout_all(monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture) -> None:
    if not os.getenv("TEST_DATABASE_URL"):
        pytest.skip("TEST_DATABASE_URL must point to a migrated PostgreSQL database")

    from fastapi.testclient import TestClient
    from sqlalchemy import delete, select

    from app.database import SessionLocal
    from app.config import get_settings
    from app.main import app
    from app.models import BotConfiguration, Company, Membership, OtpChallenge, PlatformSetting, User
    from app.security import hash_password, issue_access_token
    import app.routers.auth as auth_router
    import app.routers.companies as companies_router

    captured: list[str] = []

    class Sender:
        def send(self, email: str, code: str, purpose: str) -> None:
            captured.append(code)

    monkeypatch.setattr(auth_router, "get_otp_sender", lambda settings: Sender())
    suffix = uuid4().hex[:16]
    monkeypatch.setattr(auth_router, "resolve_client_ip", lambda *args: f"2001:db8:{suffix[:4]}::{suffix[4:8]}")
    monkeypatch.setattr(companies_router, "resolve_client_ip", lambda *args: f"2001:db8:{suffix[:4]}::{suffix[4:8]}")
    monkeypatch.setattr(companies_router, "telegram_get_me", lambda token: "test_bot" if token.startswith("123456789:") else None)
    email = f"test-{suffix}@example.com"
    username = f"test_{suffix}"
    slug = f"test-{suffix}"
    other_email = f"other-{suffix}@example.com"

    try:
        with TestClient(app, base_url="http://127.0.0.1") as client:
            registered = client.post(
                "/api/v1/auth/register",
                json={"name": "Test User", "username": username, "email": email, "password": "ValidPass1!"},
            )
            assert registered.status_code == 201, registered.text
            assert len(captured) == 1

            verified = client.post(
                "/api/v1/auth/otp/verify",
                json={"email": email, "purpose": "verify_email", "code": captured[0]},
            )
            assert verified.status_code == 200, verified.text
            assert client.get("/api/v1/auth/me").status_code == 200
            assert client.cookies.get("ah_session_hint") == "1"
            availability = client.get(f"/api/v1/companies/slug-available?slug={slug}")
            assert availability.status_code == 200
            assert availability.json() == {"available": True}
            assert client.get("/api/v1/companies/slug-available?slug=farazhonar").json() == {"available": False}
            saved_draft = client.put(
                "/api/v1/companies/draft",
                headers={"origin": "http://localhost:3000"},
                json={"payload": {"name": "Zero Point", "slug": slug}},
            )
            assert saved_draft.status_code == 200
            assert client.get("/api/v1/companies/draft").json()["payload"]["slug"] == slug
            refused_draft = client.put(
                "/api/v1/companies/draft",
                headers={"origin": "http://localhost:3000"},
                json={"payload": {"bot_token": "secret-value"}},
            )
            assert refused_draft.status_code == 422

            body = {"name": "Zero Point", "slug": slug, "mode": "location", "latitude": 0, "longitude": 0, "radius_meters": 20}
            blocked = client.post("/api/v1/companies", headers={"origin": "http://localhost:3000"}, json=body)
            assert blocked.status_code == 403 and blocked.json()["detail"] == "phone_verification_required", blocked.text  # §5: email alone is not enough
            import app.routers.phone as phone_router
            sms_codes: list[str] = []

            class FakeSms:
                def send_otp(self, phone: str, code: str) -> None:
                    sms_codes.append(code)

            monkeypatch.setattr(phone_router, "get_sms_provider", lambda settings: FakeSms())
            monkeypatch.setattr(phone_router, "sms_available", lambda settings: True)
            phone = "091" + str(int(suffix[:8], 16) % 10**8).zfill(8)
            assert client.post("/api/v1/auth/phone/request", headers={"origin": "http://localhost:3000"}, json={"phone": phone}).status_code == 202
            assert client.post("/api/v1/auth/phone/verify", headers={"origin": "http://localhost:3000"}, json={"phone": phone, "code": sms_codes[-1]}).status_code == 200
            company = client.post("/api/v1/companies", headers={"origin": "http://localhost:3000"}, json=body)
            assert company.status_code == 201, company.text
            assert client.get("/api/v1/companies/draft").json()["payload"] == {}
            policy = client.get(f"/api/v1/companies/{slug}/attendance-policy")
            assert policy.status_code == 200, policy.text
            assert float(policy.json()["latitude"]) == 0
            dedicated_token = "123456789:" + "A" * 24
            configured_bot = client.put(
                f"/api/v1/companies/{slug}/bot",
                headers={"origin": "http://localhost:3000"},
                json={"mode": "dedicated", "dedicated_token": dedicated_token},
            )
            assert configured_bot.status_code == 200, configured_bot.text
            bot_details = client.get(f"/api/v1/companies/{slug}/bot")
            assert bot_details.json()["username"] == "test_bot"
            assert bot_details.json()["token_last4"] == "****AAAA"
            assert dedicated_token not in bot_details.text + configured_bot.text + caplog.text
            with SessionLocal() as session:
                configuration = session.scalar(select(BotConfiguration).join(Company).where(Company.slug == slug))
                assert dedicated_token not in configuration.token_ciphertext
            assert client.get(f"/api/v1/companies/{slug}/bot/health").json()["status"] == "ready"
            rotated_bot = client.post(
                f"/api/v1/companies/{slug}/bot/rotate",
                headers={"origin": "http://localhost:3000"},
                json={"dedicated_token": "123456789:" + "B" * 24},
            )
            assert rotated_bot.status_code == 200, rotated_bot.text
            removed_bot = client.delete(f"/api/v1/companies/{slug}/bot", headers={"origin": "http://localhost:3000"})
            assert removed_bot.status_code == 204, removed_bot.text
            duplicate = client.post(
                "/api/v1/companies",
                headers={"origin": "http://localhost:3000"},
                json={"name": "Duplicate", "slug": slug, "mode": "ip", "allowed_cidr": "192.0.2.0/24"},
            )
            assert duplicate.status_code == 409, duplicate.text
            with SessionLocal() as session:
                registered_user = session.scalar(select(User).where(User.email == email))
                registered_user.platform_role = "platform_admin"
                session.commit()
            platform_settings = client.get("/api/v1/platform/settings")
            assert platform_settings.status_code == 200, platform_settings.text
            configured = client.patch(
                "/api/v1/platform/settings",
                headers={"origin": "http://localhost:3000"},
                json={"require_company_review": True, "max_companies_per_user": 3, "shared_bot_username": "sample_bot"},
            )
            assert configured.status_code == 200, configured.text
            pending_slug = f"pending-{suffix}"
            pending = client.post(
                "/api/v1/companies",
                headers={"origin": "http://localhost:3000"},
                json={"name": "Pending Company", "slug": pending_slug, "mode": "ip", "allowed_cidr": "192.0.2.0/24"},
            )
            assert pending.status_code == 201, pending.text
            assert pending.json()["status"] == "pending_review"
            assert client.get(f"/api/v1/companies/{pending_slug}/review-status").json()["status"] == "pending_review"
            assert client.get(f"/api/v1/companies/{pending_slug}").status_code == 404
            approved = client.patch(
                f"/api/v1/platform/companies/{pending_slug}/status",
                headers={"origin": "http://localhost:3000"},
                json={"status": "active"},
            )
            assert approved.status_code == 200, approved.text
            assert client.get(f"/api/v1/companies/{pending_slug}").status_code == 200
            client.patch(
                "/api/v1/platform/settings",
                headers={"origin": "http://localhost:3000"},
                json={"require_company_review": False, "max_companies_per_user": 3},
            )
            unrestricted = client.post(
                "/api/v1/companies",
                headers={"origin": "http://localhost:3000"},
                json={"name": "Unrestricted", "slug": f"open-{suffix}", "mode": "ip", "allowed_cidr": "0.0.0.0/0", "confirm_wide_range": True},
            )
            assert unrestricted.status_code == 422
            wide = client.post(
                "/api/v1/companies",
                headers={"origin": "http://localhost:3000"},
                json={"name": "Too Wide", "slug": f"wide-{suffix}", "mode": "ip", "allowed_cidr": "10.0.0.0/8"},
            )
            assert wide.status_code == 422

            with SessionLocal() as session:
                other = User(email=other_email, username=f"other_{suffix}", name="Other User", password_hash=hash_password("ValidPass1!"), email_verified=True)
                session.add(other)
                session.commit()
                other_id = str(other.id)
            with TestClient(app, base_url="http://127.0.0.1") as other_client:
                other_client.cookies.set("ah_access", issue_access_token(other_id, 0, get_settings()))
                assert other_client.get(f"/api/v1/companies/{slug}").status_code == 404
                assert other_client.get(f"/api/v1/companies/{slug}/members").status_code == 404
                assert other_client.patch(
                    f"/api/v1/companies/{slug}",
                    headers={"origin": "http://localhost:3000"},
                    json={"name": "Unauthorized change"},
                ).status_code == 404
                with SessionLocal() as session:
                    target_company = session.scalar(select(Company).where(Company.slug == slug))
                    membership = Membership(company_id=target_company.id, user_id=other.id, role="hr")
                    session.add(membership)
                    session.commit()
                forbidden_invite = other_client.post(
                    f"/api/v1/companies/{slug}/invitations",
                    headers={"origin": "http://localhost:3000"},
                    json={"email": "invitee@example.com", "role": "admin"},
                )
                assert forbidden_invite.status_code == 403, forbidden_invite.text
                with SessionLocal() as session:
                    membership = session.scalar(select(Membership).where(Membership.user_id == other.id, Membership.company_id == target_company.id))
                    membership.role = "manager"
                    session.commit()
                members = other_client.get(f"/api/v1/companies/{slug}/members")
                assert members.status_code == 200, members.text
                assert all("email" not in item for item in members.json())
                with SessionLocal() as session:  # an active member can no longer be invited again (round 3 §4): drop the membership so the real flow runs
                    session.query(Membership).filter_by(company_id=target_company.id, user_id=other.id).delete()
                    session.commit()
                invitation_links: list[str] = []

                class InvitationMailer:
                    def send(self, recipient: str, url: str, **context: object) -> None:
                        assert recipient == other_email
                        invitation_links.append(url)

                monkeypatch.setattr(companies_router, "get_invitation_sender", lambda settings: InvitationMailer())
                invited = client.post(
                    f"/api/v1/companies/{slug}/invitations",
                    headers={"origin": "http://localhost:3000"},
                    json={"email": other_email, "role": "employee"},
                )
                assert invited.status_code == 201, invited.text
                assert len(invitation_links) == 1
                invitation_token = parse_qs(urlsplit(invitation_links[0]).query)["token"][0]
                assert invitation_token not in invited.text + caplog.text
                accepted = other_client.post(
                    "/api/v1/companies/invitations/accept",
                    headers={"origin": "http://localhost:3000"},
                    json={"token": invitation_token},
                )
                assert accepted.status_code == 200, accepted.text
                with SessionLocal() as session:
                    primary_user = session.scalar(select(User).where(User.email == email))
                    owner_membership = session.scalar(select(Membership).where(Membership.company_id == target_company.id, Membership.user_id == primary_user.id))
                    other_membership = session.scalar(select(Membership).where(Membership.company_id == target_company.id, Membership.user_id == other.id))
                    owner_member_id = str(owner_membership.id)
                    other_member_id = str(other_membership.id)
                transferred = client.post(
                    f"/api/v1/companies/{slug}/transfer-ownership",
                    headers={"origin": "http://localhost:3000"},
                    json={"target_member_id": other_member_id, "confirmation_slug": slug, "current_password": "ValidPass1!"},
                )
                assert transferred.status_code == 200, transferred.text
                restored = other_client.post(
                    f"/api/v1/companies/{slug}/transfer-ownership",
                    headers={"origin": "http://localhost:3000"},
                    json={"target_member_id": owner_member_id, "confirmation_slug": slug, "current_password": "ValidPass1!"},
                )
                assert restored.status_code == 200, restored.text

            enabled = client.patch(
                "/api/v1/auth/two-factor",
                headers={"origin": "http://localhost:3000"},
                json={"enabled": True, "current_password": "ValidPass1!"},
            )
            assert enabled.status_code == 204, enabled.text
            assert client.get("/api/v1/auth/me").status_code == 401
            assert client.cookies.get("ah_session_hint") is None
            login = client.post("/api/v1/auth/login", json={"identifier": username, "password": "ValidPass1!"})
            assert login.status_code == 200, login.text
            assert login.json()["status"] == "two_factor_required"
            assert "login_token" not in login.json()
            assert client.get("/api/v1/auth/me").status_code == 401
            two_factor_verified = client.post(
                "/api/v1/auth/otp/verify",
                headers={"origin": "http://localhost:3000"},
                json={"email": email, "purpose": "login_2fa", "code": captured[-1]},
            )
            assert two_factor_verified.status_code == 200, two_factor_verified.text
            assert client.get("/api/v1/auth/me").status_code == 200

            logged_out = client.post("/api/v1/auth/logout-all", headers={"origin": "http://localhost:3000"})
            assert logged_out.status_code == 204, logged_out.text
            assert client.get("/api/v1/auth/me").status_code == 401
    finally:
        with SessionLocal() as session:
            user = session.scalar(select(User).where(User.email == email))
            company = session.scalar(select(Company).where(Company.slug == slug))
            if company is not None:
                session.delete(company)
            pending_company = session.scalar(select(Company).where(Company.slug == f"pending-{suffix}"))
            if pending_company is not None:
                session.delete(pending_company)
            for key in ("require_company_review", "max_companies_per_user", "shared_bot_username"):
                setting = session.get(PlatformSetting, key)
                if setting is not None:
                    setting.value = "3" if key == "max_companies_per_user" else "false" if key == "require_company_review" else ""
            session.execute(delete(OtpChallenge).where(OtpChallenge.email == email))
            if user is not None:
                session.delete(user)
            other = session.scalar(select(User).where(User.email == other_email))
            if other is not None:
                session.delete(other)
            session.commit()
