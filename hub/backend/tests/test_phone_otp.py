"""§5: SMS OTP for mobile verification + the company-creation gate."""
from datetime import datetime, timedelta, timezone
import logging
from uuid import uuid4

import pytest

from tests.conftest import SAME_ORIGIN


class Sms:
    def __init__(self):
        self.sent = []
        self.fail = False

    def send_otp(self, phone, code):
        if self.fail:
            from app.sms import SmsError
            raise SmsError()
        self.sent.append((phone, code))


@pytest.fixture()
def sms(env, monkeypatch):
    import app.routers.phone as phone_router

    out = Sms()
    ip = f"2001:db8:{uuid4().hex[:4]}::{uuid4().hex[:4]}"
    monkeypatch.setattr(phone_router, "get_sms_provider", lambda settings: out)
    monkeypatch.setattr(phone_router, "sms_available", lambda settings: True)
    monkeypatch.setattr(phone_router, "_client_ip", lambda request, settings: ip)
    return out


def number() -> str:
    return "0912" + str(uuid4().int % 10**7).zfill(7)


def req(env, phone):
    return env.client.post("/api/v1/auth/phone/request", json={"phone": phone}, headers=SAME_ORIGIN)


def ver(env, phone, code):
    return env.client.post("/api/v1/auth/phone/verify", json={"phone": phone, "code": code}, headers=SAME_ORIGIN)


def rewind_challenges(env, seconds):
    from app.models import PhoneChallenge
    with env.SessionLocal() as s:
        for c in s.query(PhoneChallenge).all():
            c.created_at -= timedelta(seconds=seconds)
        s.commit()


def test_full_flow_stores_canonical_number_deletes_challenge_and_never_leaks_code(env, sms, caplog):
    env.login("owner")
    caplog.set_level(logging.DEBUG)
    ph = number()
    r = req(env, ph)
    assert r.status_code == 202 and r.json() == {"status": "sent", "resend_in": 60}
    (sent_to, code), = sms.sent
    assert sent_to == "+98" + ph[1:] and len(code) == 6 and code.isdigit()
    assert code not in r.text and code not in caplog.text
    st = env.client.get("/api/v1/auth/phone/status").json()
    assert st["phone_verified"] is False and st["email_verified"] is True
    ok = ver(env, "+98" + ph[1:], code)  # any accepted spelling of the same number
    assert ok.status_code == 200 and ok.json()["phone_masked"] == ph[:4] + "***" + ph[-4:]
    st = env.client.get("/api/v1/auth/phone/status").json()
    assert st["phone_verified"] is True and st["phone_masked"] == ph[:4] + "***" + ph[-4:]
    from app.models import PhoneChallenge, User
    with env.SessionLocal() as s:
        assert s.query(PhoneChallenge).filter_by(user_id=env.user_ids["owner"]).count() == 0
        assert s.get(User, env.user_ids["owner"]).phone == "+98" + ph[1:]
    assert ver(env, ph, code).status_code == 400  # a code cannot be reused


def test_only_digest_is_stored(env, sms):
    env.login("owner")
    req(env, number())
    code = sms.sent[-1][1]
    from app.models import PhoneChallenge
    with env.SessionLocal() as s:
        row = s.query(PhoneChallenge).one()
    assert row.code_hash != code and code not in row.code_hash and len(row.code_hash) == 64


def test_invalid_numbers_and_missing_provider(env, sms, monkeypatch):
    env.login("owner")
    for bad in ["12345", "08123456789", "+14155550123", "abcdefghij", "09 12"]:
        assert req(env, bad).status_code == 422, bad
    import app.routers.phone as phone_router
    monkeypatch.setattr(phone_router, "sms_available", lambda settings: False)
    assert req(env, number()).status_code == 503
    env.logout()
    assert req(env, number()).status_code == 401


def test_five_wrong_codes_lock_the_challenge_even_for_the_right_code(env, sms):
    env.login("owner")
    ph = number()
    req(env, ph)
    code = sms.sent[-1][1]
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(5):
        assert ver(env, ph, wrong).status_code == 400
    assert ver(env, ph, code).status_code == 400
    assert env.client.get("/api/v1/auth/phone/status").json()["phone_verified"] is False


def test_expired_code_is_rejected(env, sms):
    env.login("owner")
    ph = number()
    req(env, ph)
    from app.models import PhoneChallenge
    with env.SessionLocal() as s:
        for c in s.query(PhoneChallenge).all():
            c.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        s.commit()
    assert ver(env, ph, sms.sent[-1][1]).status_code == 400


def test_code_for_another_number_is_rejected(env, sms):
    env.login("owner")
    a, b = number(), number()
    req(env, a)
    assert ver(env, b, sms.sent[-1][1]).status_code == 400


def test_resend_cooldown_and_new_code_replaces_old(env, sms):
    env.login("owner")
    ph = number()
    assert req(env, ph).status_code == 202
    assert req(env, ph).status_code == 429
    old = sms.sent[-1][1]
    rewind_challenges(env, 61)
    assert req(env, ph).status_code == 202
    new = sms.sent[-1][1]
    if old != new:
        assert ver(env, ph, old).status_code == 400
    assert ver(env, ph, new).status_code == 200


def test_per_number_hourly_cap(env, sms):
    env.login("owner")
    ph = number()
    for _ in range(5):
        assert req(env, ph).status_code == 202
        rewind_challenges(env, 61)
    assert req(env, ph).status_code == 429


def test_taken_number_gets_identical_answer_and_no_sms(env, sms):
    ph = number()
    env.login("admin")
    req(env, ph)
    assert ver(env, ph, sms.sent[-1][1]).status_code == 200
    sent_before = len(sms.sent)
    env.login("hr")
    r = req(env, ph)
    assert r.status_code == 202 and r.json() == {"status": "sent", "resend_in": 60}
    assert len(sms.sent) == sent_before  # nothing sent, nothing learned


def test_sms_failure_is_reported_and_leaves_no_challenge(env, sms):
    env.login("owner")
    sms.fail = True
    assert req(env, number()).status_code == 502
    from app.models import PhoneChallenge
    with env.SessionLocal() as s:
        assert s.query(PhoneChallenge).filter_by(user_id=env.user_ids["owner"]).count() == 0


def _company_body(slug):
    return {"name": "Gate Co", "slug": slug, "mode": "location", "latitude": 0, "longitude": 0, "radius_meters": 20}


def test_company_creation_requires_verified_phone_and_cannot_be_bypassed(env, sms):
    from app.models import Company, User
    slug = f"gate-{uuid4().hex[:8]}"
    env.login("owner")
    assert env.client.post("/api/v1/companies", json=_company_body(slug), headers=SAME_ORIGIN).json()["detail"] == "phone_verification_required"
    with env.SessionLocal() as s:  # a phone typed at registration but never verified does not count
        s.get(User, env.user_ids["owner"]).phone = "+989120000001"
        s.commit()
    assert env.client.post("/api/v1/companies", json=_company_body(slug), headers=SAME_ORIGIN).status_code == 403
    ph = number()
    req(env, ph)
    assert ver(env, ph, sms.sent[-1][1]).status_code == 200
    made = env.client.post("/api/v1/companies", json=_company_body(slug), headers=SAME_ORIGIN)
    try:
        assert made.status_code == 201, made.text
    finally:
        with env.SessionLocal() as s:
            s.query(Company).filter_by(slug=slug).delete()
            s.commit()


def test_unverified_email_cannot_create_company(env, sms):
    from app.models import User
    with env.SessionLocal() as s:
        s.get(User, env.user_ids["owner"]).email_verified = False
        s.commit()
    env.login("owner")
    r = env.client.post("/api/v1/companies", json=_company_body(f"g-{uuid4().hex[:8]}"), headers=SAME_ORIGIN)
    assert r.status_code in (401, 403)


def test_provider_key_never_reaches_logs(monkeypatch, caplog):
    import httpx
    from app.sms import KavenegarSmsProvider, SmsError

    key = "SECRET-KAVENEGAR-KEY-123"

    def boom(url, **kw):
        raise httpx.ConnectError(f"cannot reach {url}")

    monkeypatch.setattr(httpx, "post", boom)
    caplog.set_level(logging.DEBUG)
    with pytest.raises(SmsError) as e:
        KavenegarSmsProvider(key, "verify").send_otp("+989120000000", "123456")
    assert key not in caplog.text and key not in str(e.value) and key not in repr(e.value.__cause__)


def test_production_requires_real_sms_provider():
    from pydantic import ValidationError
    from app.config import Settings
    from app.sms import ConsoleSmsProvider, get_sms_provider, sms_available

    common = dict(jwt_secret="a" * 40 + "Zk9", encryption_key="b" * 40 + "Qm2", environment="production", otp_provider="smtp", smtp_host="h", smtp_username="u", smtp_password="p", smtp_from_email="a@b.co")
    with pytest.raises(ValidationError):
        Settings(**common)  # console SMS in production ⇒ the service refuses to start
    with pytest.raises(ValidationError):
        Settings(**common, sms_provider="kavenegar")  # provider without a key
    ok = Settings(**common, sms_provider="kavenegar", sms_api_key="k")
    assert sms_available(ok) and not isinstance(get_sms_provider(ok), ConsoleSmsProvider)
    dev = Settings(jwt_secret="x" * 32, encryption_key="y" * 32)
    assert isinstance(get_sms_provider(dev), ConsoleSmsProvider)
    assert not sms_available(Settings.model_construct(environment="production", sms_provider="console", sms_api_key=None))
