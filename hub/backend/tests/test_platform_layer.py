"""Three layers: system owner (everything), company owner/admin (own company), employees (own panel only)."""
from uuid import uuid4

import pytest

from tests.conftest import SAME_ORIGIN


def c(env, tail=""):
    return f"/api/v1/companies/{env.slug}{tail}"


def make_other_company(env, status="active"):
    from app.models import Company
    with env.SessionLocal() as s:
        co = Company(name="Other Co", slug=f"o-{uuid4().hex[:8]}", status=status)
        s.add(co)
        s.commit()
        return co.slug


@pytest.fixture()
def other(env):
    slug = make_other_company(env)
    yield slug
    from app.models import Company
    with env.SessionLocal() as s:
        s.query(Company).filter_by(slug=slug).delete()
        s.commit()


def test_platform_owner_acts_as_owner_in_every_company_without_becoming_a_member(env, other):
    from app.models import Membership
    env.login("platform")
    for slug in (env.slug, other):
        r = env.client.get(f"/api/v1/companies/{slug}/overview")
        assert r.status_code == 200, slug
    assert env.client.get(f"/api/v1/companies/{other}/members").status_code == 200
    assert env.client.get(f"/api/v1/companies/{other}/plan").status_code == 200
    with env.SessionLocal() as s:  # synthetic membership is never persisted
        assert s.query(Membership).filter_by(user_id=env.platform_admin_id).count() == 0
    names = [m["name"] for m in env.client.get(c(env, "/members")).json()]
    assert "pa" not in names


def test_platform_owner_reaches_even_suspended_and_pending_companies(env):
    from app.models import Company
    slug = make_other_company(env, status="suspended")
    try:
        env.login("platform")
        assert env.client.get(f"/api/v1/companies/{slug}/members").status_code == 200
        env.login("owner")  # a company owner has no access to someone else's company
        assert env.client.get(f"/api/v1/companies/{slug}/members").status_code == 404
    finally:
        with env.SessionLocal() as s:
            s.query(Company).filter_by(slug=slug).delete()
            s.commit()


def test_regular_users_never_get_platform_powers(env, other):
    for role in ("owner", "admin", "hr", "manager", "employee"):
        env.login(role)
        assert env.client.get(f"/api/v1/companies/{other}/overview").status_code == 404, role
        for path in ("/api/v1/platform/overview", "/api/v1/platform/companies", f"/api/v1/platform/companies/{other}"):
            assert env.client.get(path).status_code == 404, (role, path)
        assert env.client.patch(f"/api/v1/platform/companies/{other}/limits", json={"max_members": 99}, headers=SAME_ORIGIN).status_code == 404


def test_every_role_may_request_its_own_panel_link_but_strangers_may_not(env, other):
    for role in ("owner", "admin", "hr", "manager", "employee"):
        env.login(role)
        assert env.client.post(c(env, "/panel-link"), headers=SAME_ORIGIN).status_code == 503, role  # allowed; engine just isn't configured here
        assert env.client.post(f"/api/v1/companies/{other}/panel-link", headers=SAME_ORIGIN).status_code == 404, role
    env.logout()
    assert env.client.post(c(env, "/panel-link"), headers=SAME_ORIGIN).status_code == 401


def test_platform_owner_enters_company_panel_as_engine_admin(env, other, monkeypatch):
    from app.routers import companies

    pushed = []

    class FakeEngine:
        def sso_url(self, slug, company_id, user_id):
            return f"https://engine.example/admin/sso.html#token=t-{slug}"

    monkeypatch.setattr(companies, "get_engine_client", lambda settings: FakeEngine())
    monkeypatch.setattr(companies, "push_member", lambda settings, cid, user, role, active, **kw: pushed.append((user.email, role, active)) or True)
    env.login("platform")
    r = env.client.post(f"/api/v1/companies/{other}/panel-link", headers=SAME_ORIGIN)
    assert r.status_code == 200 and r.json()["url"].endswith(f"t-{other}")
    assert pushed == [(f"pa-{env.suffix}@example.com", "admin", True)]
    monkeypatch.setattr(companies, "push_member", lambda *a, **k: False)
    assert env.client.post(f"/api/v1/companies/{other}/panel-link", headers=SAME_ORIGIN).status_code == 502
    from sqlalchemy import select
    from app.models import AuditLog
    with env.SessionLocal() as s:
        assert s.scalar(select(AuditLog.id).where(AuditLog.action == "platform.panel_entered").limit(1)) is not None


def test_owner_email_is_promoted_only_when_verified(env, monkeypatch):
    from app.models import User
    from app.routers.auth import promote_platform_owner

    env.settings.platform_owner_email = f"Boss.{env.suffix}@Example.com"
    u = User(email=f"boss.{env.suffix}@example.com", name="Boss", password_hash="x", email_verified=False)
    assert promote_platform_owner(u, env.settings) is False and u.platform_role != "platform_admin"
    u.email_verified = True
    assert promote_platform_owner(u, env.settings) is True and u.platform_role == "platform_admin"
    other_user = User(email="someone@example.com", name="S", password_hash="x", email_verified=True)
    assert promote_platform_owner(other_user, env.settings) is False
    env.settings.platform_owner_email = None
    assert promote_platform_owner(User(email="x@example.com", name="S", password_hash="x", email_verified=True), env.settings) is False


def test_overview_list_and_detail_give_the_system_owner_the_big_picture(env):
    env.login("platform")
    o = env.client.get("/api/v1/platform/overview").json()
    assert o["name"] == "pa" and o["companies"]["total"] >= 1 and set(o["plans"]) == {"free", "team", "business"} and "plan_requests" in o
    rows = {r["slug"]: r for r in env.client.get("/api/v1/platform/companies").json()}
    row = rows[env.slug]
    assert row["members"] == 5 and row["max_members"] == 10 and row["owner"]["email"].startswith("owner-") and row["bot"]["mode"] == "shared" and row["engine"] == "unknown"
    d = env.client.get(f"/api/v1/platform/companies/{env.slug}").json()
    assert d["usage"]["members"] == 5 and d["limits"]["effective"]["max_members"] == 10 and d["bot"]["mode"] == "shared"
    assert env.client.get("/api/v1/platform/companies/nope-nope").status_code == 404


def test_limits_can_be_granted_reduced_and_cleared_but_never_below_usage(env):
    p = lambda body: env.client.patch(f"/api/v1/platform/companies/{env.slug}/limits", json=body, headers=SAME_ORIGIN)  # noqa: E731
    env.login("platform")
    r = p({"max_members": 200, "max_ip_ranges": 7})
    assert r.status_code == 200 and r.json()["effective"] == {"max_members": 200, "max_ip_ranges": 7, "max_geofences": 1}
    env.login("owner")
    plan = env.client.get(c(env, "/plan")).json()
    assert plan["usage"]["members"]["max"] == 200 and plan["custom_limits"] is True and plan["plan"] == "free"  # plan unchanged, capacity granted
    env.login("platform")
    assert p({"max_members": 4}).status_code == 409  # 5 active members already
    assert p({"max_members": 0}).status_code == 422
    assert p({"max_members": None, "max_ip_ranges": None}).json()["overrides"] == {}
    assert env.client.get(f"/api/v1/platform/companies/{env.slug}").json()["limits"]["effective"]["max_members"] == 10


def test_granted_capacity_is_used_by_invitations(env, monkeypatch):
    from app.routers import auth as auth_router, companies

    class Box:
        def send(self, *a, **k): ...

    monkeypatch.setattr(companies, "get_invitation_sender", lambda s: Box())
    monkeypatch.setattr(auth_router, "check_auth_rate_limit", lambda *a, **k: None)
    env.login("platform")
    env.client.patch(f"/api/v1/platform/companies/{env.slug}/limits", json={"max_members": 6}, headers=SAME_ORIGIN)
    body = env.client.post(c(env, "/invitations/bulk"), json={"emails": [f"a.{env.suffix}@example.com", f"b.{env.suffix}@example.com"], "role": "employee"}, headers=SAME_ORIGIN).json()
    assert body["sent"] == 1 and [r["reason"] for r in body["results"] if r["status"] == "skipped"] == ["plan_limit"]


def test_plan_change_respects_overrides_and_audit_is_written(env):
    env.login("platform")
    r = env.client.patch(f"/api/v1/platform/companies/{env.slug}/plan", json={"plan": "team"}, headers=SAME_ORIGIN)
    assert r.status_code == 200
    d = env.client.get(f"/api/v1/platform/companies/{env.slug}").json()
    assert d["plan"] == "team" and any(e["action"] == "company.plan_changed" for e in d["events"])


def test_me_reports_platform_flag(env):
    env.login("platform")
    assert env.client.get("/api/v1/auth/me").json()["is_platform_admin"] is True
    env.login("owner")
    assert env.client.get("/api/v1/auth/me").json()["is_platform_admin"] is False
