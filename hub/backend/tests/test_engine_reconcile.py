import pytest

pytest.importorskip("httpx")
pytest.importorskip("sqlalchemy")

from types import SimpleNamespace as NS

from app import engine_reconcile as r
from app.engine_http import EngineError


class FakeEngine:
    def __init__(self, exists=True):
        self.exists, self.calls = exists, []

    def _call(self, method, path, payload=None):
        self.calls.append(("call", method, path))
        if not self.exists:
            raise EngineError(404, "nf")
        return {}

    def provision_company(self, *a, **k): self.calls.append(("provision", a[0])); self.exists = True
    def patch_tenant(self, tid, **f): self.calls.append(("patch", f))
    def sync_members(self, tid, ms): self.calls.append(("sync", len(ms)))


def rows(n, owner=True):
    out = [(NS(role="owner" if (i == 0 and owner) else "employee", status="suspended" if i % 7 == 3 else "active"), NS(id=f"uuid-{i:08d}", name=f"N{i}")) for i in range(n)]
    return out


def test_chunking_and_payloads():
    p = r.member_payloads(rows(450))
    assert [len(c) for c in r.chunked(p)] == [200, 200, 50]
    assert p[0] == {"hub_user_id": "uuid-00000000", "full_name": "N0", "role": "owner", "active": True}


def test_reconcile_provisions_missing_tenant_then_syncs(monkeypatch):
    eng = FakeEngine(exists=False)
    session = NS(execute=lambda q: rows(5), get=lambda model, key: None, scalars=lambda q: [])
    company = NS(id="c1", slug="acme", status="active", plan="team")
    res = r.reconcile_company(session, eng, company)
    assert res.ok and "provisioned" in res.steps
    kinds = [c[0] for c in eng.calls]
    assert kinds.index("provision") < kinds.index("patch") < kinds.index("sync")


def test_pending_review_skipped_and_no_owner_fails():
    eng = FakeEngine()
    session = NS(execute=lambda q: rows(3, owner=False))
    assert r.reconcile_company(session, eng, NS(id="c", slug="s", status="pending_review", plan="free")).steps == ["skipped:not_provisionable"]
    bad = r.reconcile_company(session, eng, NS(id="c", slug="s", status="active", plan="free"))
    assert not bad.ok and bad.error == "no_active_owner"
    assert eng.calls == []


def test_platform_approval_marks_dedicated_bot_for_resave(monkeypatch):
    pytest.importorskip("fastapi")
    from app.routers import platform

    eng = FakeEngine(exists=False)
    monkeypatch.setattr(platform, "get_engine_client", lambda s: eng)
    added = []
    bot = NS(mode="dedicated", status="ready")
    company = NS(id="c1", slug="acme", status="pending_review", plan="free")

    class Sess(NS):
        def scalar(self, q): return company
        def scalars(self, q): return []
        def add(self, row): added.append(row)
        def commit(self): pass
        def get(self, model, key):
            from app.models import AttendancePolicy
            return None if model is AttendancePolicy else bot
        def execute(self, q): return rows(3)

    out = platform.update_company_status("acme", NS(status="active"), NS(id="admin"), Sess(), NS())
    assert out == {"slug": "acme", "status": "active"}
    assert bot.status == "broken" and eng.exists is True
