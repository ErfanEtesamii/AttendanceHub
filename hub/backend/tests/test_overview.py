"""§7: overview feeds the onboarding checklist with real state."""
from tests.conftest import SAME_ORIGIN  # noqa: F401


def test_overview_reports_onboarding_signals(env):
    from app.models import TelegramIdentity

    env.login("owner")
    o = env.client.get(f"/api/v1/companies/{env.slug}/overview").json()
    assert o["members_connected"] == 0 and o["invitations_failed"] == 0 and o["status"] == "active"
    with env.SessionLocal() as s:
        s.add(TelegramIdentity(user_id=env.user_ids["employee"], telegram_user_id=9_000_000_000 + env.user_ids["employee"].int % 10**6))
        s.commit()
    try:
        assert env.client.get(f"/api/v1/companies/{env.slug}/overview").json()["members_connected"] == 1
    finally:
        with env.SessionLocal() as s:
            s.query(TelegramIdentity).filter_by(user_id=env.user_ids["employee"]).delete()
            s.commit()
