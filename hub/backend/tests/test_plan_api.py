"""§1: GET /plan and POST /plan-request (regression for the NameError on PLANS ⇒ 500 / «fetch failed»)."""
from tests.conftest import SAME_ORIGIN


def _url(env, tail):
    return f"/api/v1/companies/{env.slug}/{tail}"


def test_owner_and_admin_can_read_plan_with_usage_and_table(env):
    for role in ("owner", "admin"):
        env.login(role)
        r = env.client.get(_url(env, "plan"))
        assert r.status_code == 200, (role, r.text)
        body = r.json()
        assert body["plan"] == "free" and body["requested"] is None
        assert set(body["plans"]) == {"free", "team", "business"}
        assert body["usage"]["members"]["max"] == 10 and body["usage"]["members"]["used"] >= 5
        assert {"ip_ranges", "geofences"} <= set(body["usage"])


def test_manager_hr_employee_and_outsider_cannot_read_or_request(env):
    for role in ("manager", "hr", "employee"):
        env.login(role)
        assert env.client.get(_url(env, "plan")).status_code == 404, role
        assert env.client.post(_url(env, "plan-request"), json={"plan": "team"}, headers=SAME_ORIGIN).status_code == 404, role
    env.logout()
    assert env.client.get(_url(env, "plan")).status_code == 401


def test_upgrade_request_is_returned_and_visible_to_platform(env):
    env.login("owner")
    r = env.client.post(_url(env, "plan-request"), json={"plan": "team"}, headers=SAME_ORIGIN)
    assert r.status_code == 200 and r.json() == {"requested": "team"}
    assert env.client.get(_url(env, "plan")).json()["requested"] == "team"
    env.login("platform")
    rows = env.client.get("/api/v1/platform/plan-requests").json()
    mine = [x for x in rows if x["slug"] == env.slug]
    assert mine and mine[0]["requested"] == "team" and mine[0]["current"] == "free"


def test_repeated_request_is_idempotent_and_does_not_spam_audit(env):
    from sqlalchemy import func, select

    from app.models import AuditLog, Company

    env.login("admin")
    for _ in range(3):
        assert env.client.post(_url(env, "plan-request"), json={"plan": "business"}, headers=SAME_ORIGIN).status_code == 200
    with env.SessionLocal() as s:
        cid = s.scalar(select(Company.id).where(Company.slug == env.slug))
        n = s.scalar(select(func.count()).select_from(AuditLog).where(AuditLog.company_id == cid, AuditLog.action == "plan.upgrade_requested:business"))
    assert n == 1


def test_invalid_targets_are_rejected(env):
    env.login("owner")
    assert env.client.post(_url(env, "plan-request"), json={"plan": "enterprise"}, headers=SAME_ORIGIN).status_code == 422
    assert env.client.post(_url(env, "plan-request"), json={"plan": "free"}, headers=SAME_ORIGIN).status_code == 422
    # not an upgrade once the company is already on that plan ⇒ 409
    from sqlalchemy import select

    from app.models import Company
    with env.SessionLocal() as s:
        s.execute(Company.__table__.update().where(Company.slug == env.slug).values(plan="team"))
        s.commit()
    assert env.client.post(_url(env, "plan-request"), json={"plan": "team"}, headers=SAME_ORIGIN).status_code == 409
    body = env.client.get(_url(env, "plan")).json()
    assert body["plan"] == "team" and body["requested"] is None


def test_request_without_csrf_header_is_refused(env):
    env.login("owner")
    r = env.client.post(_url(env, "plan-request"), json={"plan": "team"}, headers={"sec-fetch-site": "cross-site"})
    assert r.status_code in (400, 403)
