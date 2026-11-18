"""§2: engine → Hub join-token redemption (shared and dedicated bots), signing and tenant isolation."""
from datetime import datetime, timedelta, timezone
import json
import secrets
import time
from uuid import uuid4

import pytest

from app.engine_signing import sign_internal_request
from app.security import token_digest

PATH = "/api/v1/internal/telegram/join"


def signed_post(env, body: dict, *, secret=None, ts=None, tamper=False):
    raw = json.dumps(body, separators=(",", ":"))
    h = sign_internal_request(secret or env.settings.engine_internal_secret, "POST", PATH, raw, timestamp=ts)
    headers = {k.replace("X-Hub-", "X-Engine-"): v for k, v in h.items()} | {"Content-Type": "application/json"}
    return env.client.post(PATH, content=(raw + " " if tamper else raw).encode(), headers=headers)


@pytest.fixture()
def jenv(env):
    env.settings.engine_internal_secret = "i" * 40
    return env


def make_token(env, role="employee", expires=timedelta(minutes=30)):
    from app.models import Company, TelegramJoinToken
    from sqlalchemy import select

    raw = secrets.token_urlsafe(32)
    with env.SessionLocal() as s:
        cid = s.scalar(select(Company.id).where(Company.slug == env.slug))
        s.add(TelegramJoinToken(user_id=env.user_ids[role], company_id=cid, token_hash=token_digest(raw), expires_at=datetime.now(timezone.utc) + expires))
        s.commit()
    return raw, str(cid)


def test_signature_is_required_and_checked(jenv):
    tok, _ = make_token(jenv)
    body = {"token": tok, "telegram_user_id": 700000001, "bot_id": "shared"}
    assert jenv.client.post(PATH, json=body).status_code == 403  # unsigned
    assert signed_post(jenv, body, secret="x" * 40).status_code == 403  # wrong key
    assert signed_post(jenv, body, ts=int(time.time()) - 3600).status_code == 403  # stale
    assert signed_post(jenv, body, tamper=True).status_code == 403  # body changed after signing
    jenv.settings.engine_internal_secret = None
    assert signed_post(jenv, body, secret="i" * 40).status_code == 403  # engine integration not configured


def test_shared_bot_redeem_links_once_and_names_the_company(jenv):
    from app.models import TelegramIdentity
    tok, cid = make_token(jenv)
    tg = 700000000 + uuid4().int % 10**6
    r = signed_post(jenv, {"token": tok, "telegram_user_id": tg, "bot_id": "shared"})
    assert r.status_code == 200 and r.json() == {"status": "linked", "company_id": cid, "hub_user_id": str(jenv.user_ids["employee"])}
    with jenv.SessionLocal() as s:
        assert s.get(TelegramIdentity, jenv.user_ids["employee"]).telegram_user_id == tg
    again = signed_post(jenv, {"token": tok, "telegram_user_id": tg, "bot_id": "shared"}).json()
    assert again == {"status": "expired"}  # single use, and failures reveal nothing about the company
    with jenv.SessionLocal() as s:
        s.query(TelegramIdentity).filter_by(user_id=jenv.user_ids["employee"]).delete()
        s.commit()


def test_expired_unknown_and_bad_bodies(jenv):
    tok, _ = make_token(jenv, expires=timedelta(seconds=-5))
    assert signed_post(jenv, {"token": tok, "telegram_user_id": 700000002, "bot_id": "shared"}).json() == {"status": "expired"}
    assert signed_post(jenv, {"token": secrets.token_urlsafe(32), "telegram_user_id": 700000002}).json() == {"status": "expired"}
    for bad in ({"token": "short", "telegram_user_id": 5}, {"token": secrets.token_urlsafe(32), "telegram_user_id": "x"}, {"token": secrets.token_urlsafe(32), "telegram_user_id": True}, {"telegram_user_id": 5}, {"token": secrets.token_urlsafe(32), "telegram_user_id": 5, "bot_id": "not-a-uuid"}):
        assert signed_post(jenv, bad).status_code == 422, bad


def test_telegram_account_cannot_be_bound_to_two_users(jenv):
    from app.models import TelegramIdentity
    tg = 700000000 + uuid4().int % 10**6
    a, _ = make_token(jenv, "employee")
    b, _ = make_token(jenv, "manager")
    assert signed_post(jenv, {"token": a, "telegram_user_id": tg}).json()["status"] == "linked"
    assert signed_post(jenv, {"token": b, "telegram_user_id": tg}).json() == {"status": "already_linked"}
    with jenv.SessionLocal() as s:
        s.query(TelegramIdentity).filter(TelegramIdentity.user_id.in_([jenv.user_ids["employee"], jenv.user_ids["manager"]])).delete(synchronize_session=False)
        s.commit()


def test_inactive_member_and_mode_mismatch_are_refused(jenv):
    from app.models import BotConfiguration, Company, Membership
    from sqlalchemy import select
    tok, cid = make_token(jenv, "employee")
    with jenv.SessionLocal() as s:
        s.query(Membership).filter_by(user_id=jenv.user_ids["employee"]).update({"status": "suspended"})
        s.commit()
    assert signed_post(jenv, {"token": tok, "telegram_user_id": 700000009}).json() == {"status": "invalid_link"}
    with jenv.SessionLocal() as s:
        s.query(Membership).filter_by(user_id=jenv.user_ids["employee"]).update({"status": "active"})
        s.query(BotConfiguration).filter_by(company_id=s.scalar(select(Company.id).where(Company.slug == jenv.slug))).update({"mode": "dedicated"})
        s.commit()
    # company runs a dedicated bot: the SHARED bot must not accept its join links; another company's dedicated bot neither
    assert signed_post(jenv, {"token": tok, "telegram_user_id": 700000009, "bot_id": "shared"}).json() == {"status": "invalid_link"}
    assert signed_post(jenv, {"token": tok, "telegram_user_id": 700000009, "bot_id": str(uuid4())}).json() == {"status": "invalid_link"}
    assert signed_post(jenv, {"token": tok, "telegram_user_id": 700000009, "bot_id": cid}).json()["status"] == "linked"
    from app.models import TelegramIdentity
    with jenv.SessionLocal() as s:
        s.query(TelegramIdentity).filter_by(user_id=jenv.user_ids["employee"]).delete()
        s.commit()


def test_python_verifier_accepts_a_signature_produced_by_the_node_engine():
    """Vector generated by engine/src/tenancy/internalAuth.js sign() — keeps both languages on one canonical form."""
    from app.engine_signing import verify_internal_request

    headers = {"x-engine-timestamp": "1800000000", "x-engine-nonce": "fixed-nonce-1", "x-engine-signature": "28c8d9663939f03f060a6944e8518a4facdf0a16c9f642eeb9e6f458aba2e166"}
    args = ("s" * 40, "POST", "/api/v1/internal/telegram/join", '{"a":1}', headers)
    assert verify_internal_request(*args, now=1800000010)
    assert not verify_internal_request(*args, now=1800009999)  # outside the 5-minute window
    assert not verify_internal_request("t" * 40, *args[1:], now=1800000010)
