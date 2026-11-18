"""§4: email invitations — bulk, skips, failures shown (not silent), resend, revoke, expiry, account creation, engine sync."""
from datetime import timedelta
from urllib.parse import parse_qs, urlsplit

import pytest

from tests.conftest import SAME_ORIGIN


class Outbox:
    def __init__(self):
        self.sent, self.fail_for = [], set()

    def send(self, email, url, **ctx):
        if email in self.fail_for:
            raise OSError("smtp down")
        self.sent.append((email, url, ctx))

    def token(self, email):
        url = [u for e, u, _ in self.sent if e == email][-1]
        return parse_qs(urlsplit(url).query)["token"][0]


@pytest.fixture()
def box(env, monkeypatch):
    from app.routers import auth as auth_router, companies

    out = Outbox()
    monkeypatch.setattr(companies, "get_invitation_sender", lambda settings: out)
    monkeypatch.setattr(auth_router, "check_auth_rate_limit", lambda *a, **k: None)
    pushed = []
    monkeypatch.setattr(companies, "push_member", lambda settings, cid, user, role, active, **kw: pushed.append((user.email, role, active, kw)) or True)
    out.pushed = pushed
    return out


def u(env, tail):
    return f"/api/v1/companies/{env.slug}/{tail}"


def invite(env, emails, role="employee", **extra):
    return env.client.post(u(env, "invitations/bulk"), json={"emails": emails, "role": role, **extra}, headers=SAME_ORIGIN)


def test_bulk_reports_every_row_and_dedupes(env, box):
    env.login("owner")
    body = invite(env, ["a1@example.com", "A1@example.com", "bad-email", "employee-%s@example.com" % env.slug[2:], "b2@example.com"]).json()
    by = {r["email"]: r for r in body["results"]}
    assert by["a1@example.com"]["status"] == "sent" and by["b2@example.com"]["status"] == "sent"
    assert by["bad-email"] == {"email": "bad-email", "status": "skipped", "reason": "invalid_email"}
    assert [r["reason"] for r in body["results"] if r["status"] == "skipped"].count("already_member") == 1
    assert body["sent"] == 2 and len(box.sent) == 2
    again = invite(env, ["a1@example.com"]).json()
    assert again["results"][0]["reason"] == "already_invited"


def test_plan_limit_is_reported_per_row(env, box):
    env.login("owner")  # free plan: 10 members, 5 already active ⇒ 5 slots
    body = invite(env, [f"p{i}@example.com" for i in range(8)]).json()
    assert body["sent"] == 5 and [r["reason"] for r in body["results"] if r["status"] == "skipped"] == ["plan_limit"] * 3
    assert body["remaining_slots"] == 0
    single = env.client.post(u(env, "invitations"), json={"email": "late@example.com", "role": "employee"}, headers=SAME_ORIGIN)
    assert single.status_code == 403


def test_failed_delivery_is_kept_visible_and_flagged_not_swallowed(env, box):
    env.login("admin")
    box.fail_for.add("down@example.com")
    body = invite(env, ["down@example.com", "up@example.com"]).json()
    assert body["failed"] == 1 and body["sent"] == 1
    rows = {r["email"]: r for r in env.client.get(u(env, "invitations")).json()}
    assert rows["down@example.com"]["delivery_status"] == "failed" and rows["down@example.com"]["status"] == "pending"
    assert rows["up@example.com"]["delivery_status"] == "sent"
    assert env.client.get(u(env, "overview")).json()["invitations_failed"] == 1
    box.fail_for.clear()
    assert env.client.post(u(env, f"invitations/{rows['down@example.com']['id']}/resend"), headers=SAME_ORIGIN).json() == {"delivery": "sent"}
    assert env.client.get(u(env, "overview")).json()["invitations_failed"] == 0


def test_resend_rotates_token_with_cooldown(env, box):
    env.login("owner")
    invite(env, ["r@example.com"])
    old = box.token("r@example.com")
    inv_id = env.client.get(u(env, "invitations")).json()[0]["id"]
    assert env.client.post(u(env, f"invitations/{inv_id}/resend"), headers=SAME_ORIGIN).status_code == 429  # < 60 s
    from sqlalchemy import update
    from app.models import Invitation
    from datetime import datetime, timezone
    with env.SessionLocal() as s:
        s.execute(update(Invitation).values(last_sent_at=datetime.now(timezone.utc) - timedelta(minutes=5)))
        s.commit()
    assert env.client.post(u(env, f"invitations/{inv_id}/resend"), headers=SAME_ORIGIN).status_code == 200
    new = box.token("r@example.com")
    assert new != old
    env.logout()
    assert env.client.get("/api/v1/companies/invitations/preview", params={"token": old}).status_code == 404
    assert env.client.get("/api/v1/companies/invitations/preview", params={"token": new}).status_code == 200
    env.login("owner")
    assert env.client.get(u(env, "invitations")).json()[0]["send_count"] == 2


def test_revoke_and_expiry_block_the_link_and_show_status(env, box):
    env.login("owner")
    invite(env, ["rev@example.com", "exp@example.com"])
    rows = {r["email"]: r for r in env.client.get(u(env, "invitations")).json()}
    assert env.client.delete(u(env, f"invitations/{rows['rev@example.com']['id']}"), headers=SAME_ORIGIN).status_code == 204
    from sqlalchemy import update
    from app.models import Invitation
    from datetime import datetime, timezone
    with env.SessionLocal() as s:
        s.execute(update(Invitation).where(Invitation.email == "exp@example.com").values(expires_at=datetime.now(timezone.utc) - timedelta(minutes=1)))
        s.commit()
    rows = {r["email"]: r for r in env.client.get(u(env, "invitations")).json()}
    assert rows["rev@example.com"]["status"] == "revoked" and rows["exp@example.com"]["status"] == "expired"
    env.logout()
    for mail in ("rev@example.com", "exp@example.com"):
        assert env.client.get("/api/v1/companies/invitations/preview", params={"token": box.token(mail)}).status_code == 404
        assert env.client.post("/api/v1/companies/invitations/accept-new", json={"token": box.token(mail), "name": "نام", "password": "ValidPass1!"}, headers=SAME_ORIGIN).status_code == 404
    env.login("owner")  # a revoked/expired address can be invited again
    assert invite(env, ["rev@example.com"]).json()["sent"] == 1


def test_new_person_creates_account_joins_company_and_syncs_engine(env, box):
    env.login("owner")
    mgr = [m for m in env.client.get(u(env, "members")).json() if m.get("role") == "manager"][0]
    invite(env, [env.email("new.person")], role="employee", department="مالی", manager_member_id=mgr["id"])
    token = box.token(env.email("new.person"))
    assert token not in str(env.client.get(u(env, "invitations")).json())
    from sqlalchemy import select
    from app.models import Invitation
    with env.SessionLocal() as s:
        stored = s.scalar(select(Invitation.token_hash).where(Invitation.email == env.email("new.person")))
    assert stored and stored != token and token not in stored  # only a digest is stored
    env.logout()
    pv = env.client.get("/api/v1/companies/invitations/preview", params={"token": token}).json()
    assert pv["has_account"] is False and pv["email"] == env.email("new.person") and pv["company_name"] == "Test Co" and pv["inviter_name"] == "owner"
    assert env.client.post("/api/v1/companies/invitations/accept-new", json={"token": token, "name": "علی", "password": "weak"}, headers=SAME_ORIGIN).status_code in (422,)
    ok = env.client.post("/api/v1/companies/invitations/accept-new", json={"token": token, "name": "علی رضایی", "password": "ValidPass1!"}, headers=SAME_ORIGIN)
    assert ok.status_code == 201 and ok.json()["slug"] == env.slug
    assert "ah_access" in ok.cookies  # signed in
    email, role, active, kw = box.pushed[-1]
    assert (email, role, active, kw["department"]) == (env.email("new.person"), "employee", True, "مالی") and kw["manager_user"].email.startswith("manager-")
    assert env.client.post("/api/v1/companies/invitations/accept-new", json={"token": token, "name": "علی", "password": "ValidPass1!"}, headers=SAME_ORIGIN).status_code == 404  # single use
    env.login("owner")
    assert {r["email"]: r["status"] for r in env.client.get(u(env, "invitations")).json()}[env.email("new.person")] == "accepted"


def test_existing_account_must_sign_in_and_email_is_locked(env, box):
    env.login("owner")
    from app.models import User
    from app.security import hash_password
    with env.SessionLocal() as s:
        s.add(User(email=env.email("has.acct"), name="x", password_hash=hash_password("ValidPass1!"), email_verified=True))
        s.commit()
    invite(env, [env.email("has.acct")])
    token = box.token(env.email("has.acct"))
    env.logout()
    assert env.client.get("/api/v1/companies/invitations/preview", params={"token": token}).json()["has_account"] is True
    assert env.client.post("/api/v1/companies/invitations/accept-new", json={"token": token, "name": "هر کس", "password": "ValidPass1!"}, headers=SAME_ORIGIN).status_code == 409
    # logged-in as someone else ⇒ cannot accept (email mismatch)
    env.login("employee")
    assert env.client.post("/api/v1/companies/invitations/accept", json={"token": token}, headers=SAME_ORIGIN).status_code == 404


def test_roles_and_role_ceiling(env, box):
    for role in ("manager", "employee"):
        env.login(role)
        assert invite(env, ["x@example.com"]).status_code == 404, role
    env.login("hr")
    assert invite(env, ["x@example.com"], role="admin").status_code == 403
    assert invite(env, ["x@example.com"], role="employee").status_code == 200
    env.login("owner")
    assert invite(env, ["y@example.com"], manager_member_id="00000000-0000-0000-0000-000000000000").status_code == 422


def test_invitation_email_is_rtl_html_with_text_alternative_and_escaped():
    from datetime import datetime, timezone
    from app.config import Settings
    from app.mail import render_invitation

    s = Settings(jwt_secret="x" * 32, encryption_key="y" * 32)
    subject, text, html = render_invitation(s, "https://app.example/invite?token=abc", company_name='<script>x</script>\nBcc: evil', inviter_name="علی", role="manager", expires_at=datetime(2026, 11, 24, tzinfo=timezone.utc))
    assert 'dir="rtl"' in html and "پذیرش دعوت" in html and "2026-11-24" in html
    assert "<script>" not in html and "&lt;script&gt;" in html
    assert "\n" not in subject and "https://app.example/invite?token=abc" in text and "سرپرست" in text


def test_production_without_smtp_refuses_instead_of_logging_links():
    from app.config import Settings
    from app.mail import ConsoleInvitationSender, get_invitation_sender

    dev = Settings(jwt_secret="x" * 32, encryption_key="y" * 32)
    assert isinstance(get_invitation_sender(dev), ConsoleInvitationSender)
    prod = Settings.model_construct(environment="production", smtp_host=None, smtp_from_email=None, app_name="AttendHub")
    with pytest.raises(RuntimeError):
        get_invitation_sender(prod)
