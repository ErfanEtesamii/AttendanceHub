"""Database-backed Telegram linking checks, with no live Telegram calls."""

import os
from datetime import datetime, timezone
from uuid import uuid4

import pytest

from test_telegram_auth import signed_init_data


def test_join_link_webhook_and_company_discovery(monkeypatch: pytest.MonkeyPatch) -> None:
    if not os.getenv("TEST_DATABASE_URL"):
        pytest.skip("TEST_DATABASE_URL must point to a migrated PostgreSQL database")

    from fastapi.testclient import TestClient

    from app.config import Settings, get_settings
    from app.database import SessionLocal
    from app.main import app
    from app.models import BotConfiguration, Company, Membership, TelegramIdentity, TelegramJoinToken, User
    from app.security import hash_password, issue_access_token
    import app.routers.telegram as telegram_router

    suffix = uuid4().hex[:12]
    user = User(email=f"telegram-{suffix}@example.com", name="Telegram Test", password_hash=hash_password("ValidPass1!"), email_verified=True)
    company = Company(name="Telegram Company", slug=f"tg-{suffix}")
    token = "123456789:" + "A" * 24
    secret = "telegram_webhook_secret_test"
    settings = Settings(jwt_secret="x" * 32, encryption_key="y" * 32, shared_bot_username="AttendHubTestBot", shared_bot_token=token, shared_webhook_secret=secret)
    sent: list[tuple[int, str]] = []
    monkeypatch.setattr(telegram_router, "telegram_send_message", lambda _token, chat_id, message: sent.append((chat_id, message)) or True)
    app.dependency_overrides[get_settings] = lambda: settings
    try:
        with SessionLocal() as session:
            session.add_all([user, company])
            session.flush()
            session.add(Membership(company_id=company.id, user_id=user.id, role="employee"))
            session.add(BotConfiguration(company_id=company.id, mode="shared", username="AttendHubTestBot", status="ready"))
            session.commit()
            user_id, company_id = user.id, company.id
        with TestClient(app, base_url="http://127.0.0.1") as client:
            client.cookies.set("ah_access", issue_access_token(str(user_id), 0, settings))
            headers = {"sec-fetch-site": "same-origin"}
            created = client.post(f"/api/v1/telegram/join-link/{company.slug}", headers=headers)
            assert created.status_code == 200, created.text
            raw = created.json()["url"].split("join_", 1)[1]
            with SessionLocal() as session:
                join = session.query(TelegramJoinToken).filter_by(company_id=company_id).one()
                assert raw not in join.token_hash
            client.cookies.clear()
            webhook = {"message": {"from": {"id": 12345}, "chat": {"id": 12345, "type": "private"}, "text": f"/start join_{raw}"}}
            endpoint = "/api/v1/telegram/webhook/shared"
            assert client.post(endpoint, json=webhook).status_code == 403
            linked = client.post(endpoint, json=webhook, headers={"X-Telegram-Bot-Api-Secret-Token": secret})
            assert linked.status_code == 200 and linked.json()["status"] == "linked", linked.text
            assert sent and sent[-1][0] == 12345
            assert client.post(endpoint, json=webhook, headers={"X-Telegram-Bot-Api-Secret-Token": secret}).json()["status"] == "invalid_link"
            init_data = signed_init_data(token, int(datetime.now(timezone.utc).timestamp()), 12345)
            discovered = client.post("/api/v1/telegram/mini-app/discover", json={"bot_id": "shared", "init_data": init_data})
            assert discovered.status_code == 200 and discovered.json()["companies"][0]["slug"] == company.slug
            with SessionLocal() as session:
                assert session.get(TelegramIdentity, user_id).telegram_user_id == 12345
    finally:
        app.dependency_overrides.pop(get_settings, None)
        with SessionLocal() as session:
            session.query(TelegramIdentity).filter_by(user_id=user.id).delete()
            session.query(TelegramJoinToken).filter_by(user_id=user.id).delete()
            session.query(Company).filter_by(id=company.id).delete()
            session.query(User).filter_by(id=user.id).delete()
            session.commit()
